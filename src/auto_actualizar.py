import argparse
from datetime import datetime, timedelta
import json
import os
from pathlib import Path
import re
import subprocess
import sys

import pandas as pd

RAIZ = Path(__file__).resolve().parent.parent
if str(RAIZ / "src") not in sys.path:
    sys.path.insert(0, str(RAIZ / "src"))

from parsear_pitchapi import norm_eq  # noqa: E402

ARCHIVO_RAW = RAIZ / "data" / "raw_arg.csv"
ARCHIVO_LIMPIO = RAIZ / "data" / "partidos_arg.csv"
ARCHIVO_STATS = RAIZ / "data" / "stats_arg.csv"
ARCHIVO_PROXIMOS = RAIZ / "data" / "proximos_partidos.csv"
ARCHIVO_MODELO = RAIZ / "models" / "modelo_lpf.joblib"
ARCHIVO_ESTADO = RAIZ / "models" / "estado_equipos.json"
ARCHIVO_PRED = RAIZ / "web" / "predicciones.json"
ARCHIVO_DATOS_WEB = RAIZ / "web" / "datos_web.json"
ARCHIVO_EFECTIVIDAD = RAIZ / "web" / "efectividad.json"
ARCHIVO_HISTORIAL = RAIZ / "models" / "historial_entrenamiento.json"

RUTAS_PROTEGIDAS = [
    ARCHIVO_RAW,
    ARCHIVO_LIMPIO,
    ARCHIVO_STATS,
    ARCHIVO_PROXIMOS,
    ARCHIVO_MODELO,
    ARCHIVO_ESTADO,
    ARCHIVO_PRED,
    ARCHIVO_DATOS_WEB,
    ARCHIVO_EFECTIVIDAD,
]


def correr_script(ruta_relativa: str, extra_args=None) -> str:
    env = os.environ.copy()
    env["PYTHONIOENCODING"] = "utf-8"
    res = subprocess.run(
        [sys.executable, ruta_relativa, *(extra_args or [])],
        cwd=RAIZ,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
    )
    salida = (res.stdout or "") + (res.stderr or "")
    if res.returncode != 0:
        raise RuntimeError(f"Fallo {ruta_relativa} (codigo {res.returncode}):\n{salida}")
    return salida


def hacer_backup():
    return {ruta: ruta.read_bytes() if ruta.exists() else None for ruta in RUTAS_PROTEGIDAS}


def restaurar_backup(backup: dict):
    for ruta, contenido in backup.items():
        if contenido is None:
            if ruta.exists():
                ruta.unlink()
        else:
            ruta.parent.mkdir(parents=True, exist_ok=True)
            ruta.write_bytes(contenido)


def leer_resumen_dataset():
    if not ARCHIVO_LIMPIO.exists():
        return 0, pd.NaT
    df = pd.read_csv(ARCHIVO_LIMPIO, parse_dates=["fecha"], encoding="utf-8")
    if df.empty:
        return 0, pd.NaT
    return len(df), df["fecha"].max()


def merge_sin_perder(prev_df: pd.DataFrame, nuevo_df: pd.DataFrame) -> pd.DataFrame:
    """Conserva partidos previos que football-data aun no tenga (ej. ya bajados desde PitchAPI)."""
    if prev_df.empty:
        return nuevo_df
    claves_nuevo = set()
    for r in nuevo_df.itertuples(index=False):
        claves_nuevo.add((r.fecha.strftime("%Y-%m-%d"), norm_eq(r.equipo_local), norm_eq(r.equipo_visitante)))

    extras = []
    for r in prev_df.itertuples(index=False):
        nl, nv = norm_eq(r.equipo_local), norm_eq(r.equipo_visitante)
        existe = any(
            ((r.fecha + timedelta(days=off)).strftime("%Y-%m-%d"), nl, nv) in claves_nuevo
            for off in (0, -1, 1)
        )
        if not existe:
            extras.append({
                "fecha": r.fecha,
                "equipo_local": r.equipo_local,
                "equipo_visitante": r.equipo_visitante,
                "goles_local": r.goles_local,
                "goles_visitante": r.goles_visitante,
            })

    if not extras:
        return nuevo_df
    comb = pd.concat([nuevo_df, pd.DataFrame(extras)], ignore_index=True)
    comb = comb.sort_values(["fecha", "equipo_local", "equipo_visitante"]).reset_index(drop=True)
    return comb


def validar_dataset(filas_previas: int):
    req = {"fecha", "equipo_local", "equipo_visitante", "goles_local", "goles_visitante"}
    df = pd.read_csv(ARCHIVO_LIMPIO, parse_dates=["fecha"], encoding="utf-8")
    faltan = req - set(df.columns)
    if faltan:
        raise RuntimeError(f"Faltan columnas en partidos_arg.csv: {sorted(faltan)}")
    if df.empty:
        raise RuntimeError("partidos_arg.csv quedo vacio.")
    if len(df) < filas_previas:
        raise RuntimeError(
            f"El archivo nuevo tiene menos partidos ({len(df)}) que el anterior ({filas_previas})."
        )
    prom_goles = float((df["goles_local"] + df["goles_visitante"]).mean())
    if not (1.5 <= prom_goles <= 3.5):
        raise RuntimeError(f"Promedio de goles sospechoso ({prom_goles:.2f}). Aborto por seguridad.")
    return len(df), df["fecha"].max()


def registrar_historial(entrada: dict):
    ARCHIVO_HISTORIAL.parent.mkdir(parents=True, exist_ok=True)
    if ARCHIVO_HISTORIAL.exists():
        hist = json.loads(ARCHIVO_HISTORIAL.read_text(encoding="utf-8"))
    else:
        hist = []
    hist.append(entrada)
    ARCHIVO_HISTORIAL.write_text(
        json.dumps(hist, ensure_ascii=False, indent=2), encoding="utf-8"
    )


def ejecutar(forzar: bool = False):
    backup = hacer_backup()
    filas_previas, fecha_previa = leer_resumen_dataset()
    prev_df = (
        pd.read_csv(ARCHIVO_LIMPIO, parse_dates=["fecha"], encoding="utf-8")
        if ARCHIVO_LIMPIO.exists()
        else pd.DataFrame()
    )
    print(f"Estado previo: {filas_previas} partidos (hasta {fecha_previa.date() if pd.notna(fecha_previa) else 'N/A'})")

    try:
        # 1. FUENTE PRINCIPAL: PitchAPI (resultados nuevos + proximos + stats xG)
        pitchapi_ok = False
        proximos_cambiaron = False
        stats_nuevos = 0
        fuente_usada = "pitchapi"

        try:
            salida_api = correr_script("src/sync_pitchapi.py")
            print(salida_api.strip())
            m_ok = re.search(r"PITCHAPI_OK=(\d+)", salida_api)
            m_prox = re.search(r"PROXIMOS_CAMBIARON=(\d+)", salida_api)
            m_stats = re.search(r"STATS_NUEVOS=(\d+)", salida_api)
            pitchapi_ok = bool(m_ok and int(m_ok.group(1)) == 1)
            proximos_cambiaron = bool(m_prox and int(m_prox.group(1)) == 1)
            stats_nuevos = int(m_stats.group(1)) if m_stats else 0
        except Exception as api_err:
            print(f"Aviso: fallo PitchAPI ({api_err}).")
            pitchapi_ok = False

        # 2. RESPALDO (solo si PitchAPI no respondio / sin clave / vacio): football-data.co.uk
        if not pitchapi_ok:
            fuente_usada = "football-data (respaldo)"
            print("Activando respaldo: football-data.co.uk...")
            salida_dl = correr_script("src/obtener_datos.py")
            if "No se pudo descargar" in salida_dl:
                print("Aviso: tampoco respondio el respaldo football-data. Conservo datos actuales.")
                restaurar_backup(backup)
                return
            correr_script("src/limpiar_datos.py")
            if not prev_df.empty and ARCHIVO_LIMPIO.exists():
                nuevo_df = pd.read_csv(ARCHIVO_LIMPIO, parse_dates=["fecha"], encoding="utf-8")
                combinado = merge_sin_perder(prev_df, nuevo_df)
                if len(combinado) > len(nuevo_df):
                    combinado_out = combinado.copy()
                    combinado_out["fecha"] = combinado_out["fecha"].dt.strftime("%Y-%m-%d")
                    combinado_out.to_csv(ARCHIVO_LIMPIO, index=False, encoding="utf-8")

        # 2b. Mapa de tiros incremental (PitchAPI -> web/mapa_tiros.json)
        tiros_nuevos = 0
        if pitchapi_ok and (RAIZ / "src" / "actualizar_mapa_tiros.py").exists():
            try:
                salida_tiros = correr_script("src/actualizar_mapa_tiros.py")
                print(salida_tiros.strip())
                m_tiros = re.search(r"TIROS_PARTIDOS_NUEVOS=(\d+)", salida_tiros)
                tiros_nuevos = int(m_tiros.group(1)) if m_tiros else 0
            except Exception as tiros_err:
                print(f"Aviso: fallo actualizacion de mapa de tiros ({tiros_err}). Continuo igual.")

        # 2c. Planteles y once inicial probable (PitchAPI -> web/planteles_xi.json)
        planteles_nuevos = 0
        if pitchapi_ok and (RAIZ / "src" / "actualizar_planteles_xi.py").exists():
            try:
                salida_xi = correr_script("src/actualizar_planteles_xi.py")
                print(salida_xi.strip())
                m_xi = re.search(r"PLANTELES_NUEVOS=(\d+)", salida_xi)
                planteles_nuevos = int(m_xi.group(1)) if m_xi else 0
            except Exception as xi_err:
                print(f"Aviso: fallo actualizacion de planteles XI ({xi_err}). Continuo igual.")

        # 3. Validar integridad del dataset final
        filas_nuevas, fecha_nueva = validar_dataset(filas_previas)
        partidos_nuevos = filas_nuevas - filas_previas
        hay_novedad = partidos_nuevos > 0 or (
            pd.notna(fecha_nueva) and (pd.isna(fecha_previa) or fecha_nueva > fecha_previa)
        )

        if not hay_novedad and not forzar and ARCHIVO_MODELO.exists():
            m_gol = re.search(r"GOLEADORES_NUEVOS=(\d+)", salida_api) if "salida_api" in locals() else None
            goles_nuevos = int(m_gol.group(1)) if m_gol else 0
            if goles_nuevos > 0:
                try:
                    print(correr_script("src/generar_goleadores.py").strip())
                except Exception as gol_err:
                    print(f"Aviso: no se pudieron actualizar goleadores ({gol_err}). Continuo igual.")
            if proximos_cambiaron:
                print("Proximos partidos actualizados desde PitchAPI. Regenero predicciones sin reentrenar.")
                salida_pred = correr_script("src/predecir.py")
                print(salida_pred.strip())
                try:
                    print(correr_script("src/generar_prob_goleadores.py").strip())
                except Exception as pg_err:
                    print(f"Aviso: no se pudieron actualizar prob. goleadores ({pg_err}). Continuo igual.")
                try:
                    print(correr_script("src/generar_penales.py").strip())
                except Exception as pen_err:
                    print(f"Aviso: no se pudieron actualizar penales ({pen_err}). Continuo igual.")
                return
            if stats_nuevos > 0 or tiros_nuevos > 0 or planteles_nuevos > 0 or goles_nuevos > 0:
                print(f"Novedades sin partidos nuevos (stats=+{stats_nuevos}, mapa_tiros=+{tiros_nuevos}, planteles=+{planteles_nuevos}). No hace falta reentrenar hoy.")
                try:
                    print(correr_script("src/generar_prob_goleadores.py").strip())
                except Exception as pg_err:
                    print(f"Aviso: no se pudieron actualizar prob. goleadores ({pg_err}). Continuo igual.")
                try:
                    print(correr_script("src/generar_penales.py").strip())
                except Exception as pen_err:
                    print(f"Aviso: no se pudieron actualizar penales ({pen_err}). Continuo igual.")
                return
            print(
                f"Sin partidos nuevos desde {fecha_nueva.date()} ({filas_nuevas} partidos) [{fuente_usada}]. "
                "No hace falta reentrenar."
            )
            restaurar_backup(backup)
            return

        motivo = "ejecucion forzada" if (forzar and not hay_novedad) else f"+{partidos_nuevos} partidos nuevos ({fuente_usada})"
        print(f"Reentrenando modelo ({motivo})...")

        # 3b. Actualizar goleadores antes de reentrenar
        try:
            print(correr_script("src/generar_goleadores.py").strip())
        except Exception as gol_err:
            print(f"Aviso: no se pudieron actualizar goleadores ({gol_err}). Continuo igual.")

        # 4. Reentrenar
        salida_ent = correr_script("src/entrenar_modelo.py")
        print(salida_ent.strip())

        m_base = re.search(r"Baseline historico\s*->\s*LogLoss:\s*([0-9.]+)", salida_ent)
        m_v3 = (
            re.search(r"V6 Mezcla.*?LogLoss:\s*([0-9.]+)\s*\|\s*RPS:\s*([0-9.]+)", salida_ent)
            or re.search(r"V[345] Mezcla.*?LogLoss:\s*([0-9.]+)\s*\|\s*RPS:\s*([0-9.]+)", salida_ent)
        )

        ll_base = float(m_base.group(1)) if m_base else None
        ll_v3 = float(m_v3.group(1)) if m_v3 else None
        rps_v3 = float(m_v3.group(2)) if m_v3 else None

        modelo_ok = True
        if ll_base is not None and ll_v3 is not None:
            modelo_ok = (ll_v3 < ll_base) and (ll_v3 < 1.15)
        elif not ARCHIVO_MODELO.exists():
            modelo_ok = False

        if not modelo_ok:
            print(
                f"Rechazado: el nuevo modelo (LL={ll_v3}) no supero el control contra Baseline (LL={ll_base}). "
                "Restauro el modelo anterior."
            )
            restaurar_backup(backup)
            registrar_historial({
                "fecha_corrida": datetime.now().strftime("%Y-%m-%d %H:%M"),
                "datos_hasta": fecha_nueva.strftime("%Y-%m-%d"),
                "partidos_totales": filas_nuevas,
                "partidos_nuevos": partidos_nuevos,
                "fuente": fuente_usada,
                "logloss_test": ll_v3,
                "rps_test": rps_v3,
                "logloss_baseline": ll_base,
                "acepto_modelo": False,
            })
            return

        # 5. Regenerar predicciones y dashboard web
        salida_pred = correr_script("src/predecir.py")
        print(salida_pred.strip())
        try:
            print(correr_script("src/generar_prob_goleadores.py").strip())
        except Exception as pg_err:
            print(f"Aviso: no se pudieron actualizar prob. goleadores ({pg_err}). Continuo igual.")
        try:
            print(correr_script("src/generar_penales.py").strip())
        except Exception as pen_err:
            print(f"Aviso: no se pudieron actualizar penales ({pen_err}). Continuo igual.")

        # 5b. Descargar escudos faltantes sin frenar el pipeline
        try:
            salida_esc = correr_script("src/gestionar_escudos.py", ["--auto"])
            print(salida_esc.strip())
            if re.search(r"Descargados/actualizados:\s*[1-9]\d*", salida_esc):
                salida_pred = correr_script("src/predecir.py")
                print(salida_pred.strip())
        except Exception as esc_err:
            print(f"Aviso: no se pudieron actualizar escudos ({esc_err}). Continuo igual.")

        # 6. Actualizar efectividad historica sin fuga de datos
        salida_eff = correr_script("src/evaluar_efectividad.py")
        print(salida_eff.strip())

        registrar_historial({
            "fecha_corrida": datetime.now().strftime("%Y-%m-%d %H:%M"),
            "datos_hasta": fecha_nueva.strftime("%Y-%m-%d"),
            "partidos_totales": filas_nuevas,
            "partidos_nuevos": partidos_nuevos,
            "fuente": fuente_usada,
            "logloss_test": ll_v3,
            "rps_test": rps_v3,
            "logloss_baseline": ll_base,
            "acepto_modelo": True,
        })
        print(f"OK: pipeline automatico completado ({fuente_usada}).")

    except Exception as err:
        print(f"ERROR en auto-actualizacion: {err}")
        print("Restaurando backup para no romper el modelo actual.")
        restaurar_backup(backup)
        sys.exit(1)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--forzar", action="store_true", help="Reentrena aunque no haya partidos nuevos")
    args = parser.parse_args()
    ejecutar(forzar=args.forzar)