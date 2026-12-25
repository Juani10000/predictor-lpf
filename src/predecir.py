from datetime import datetime
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from scipy.stats import poisson

ARCHIVO_MODELO = Path("models/modelo_lpf.joblib")
ARCHIVO_ESTADO = Path("models/estado_equipos.json")
ARCHIVO_PROXIMOS = Path("data/proximos_partidos.csv")
ARCHIVO_SALIDA = Path("web/predicciones.json")

MAX_GOLES = 8
KS = np.arange(MAX_GOLES + 1)


def matriz_dixon_coles(lam_l: float, lam_v: float, rho: float):
    pl = poisson.pmf(KS, lam_l)
    pv = poisson.pmf(KS, lam_v)
    mat = np.outer(pl, pv)
    if rho != 0.0:
        mat[0, 0] *= max(0.05, 1.0 - lam_l * lam_v * rho)
        mat[0, 1] *= max(0.05, 1.0 + lam_l * rho)
        mat[1, 0] *= max(0.05, 1.0 + lam_v * rho)
        mat[1, 1] *= max(0.05, 1.0 - rho)
    mat = np.clip(mat, 0.0, None)
    suma = float(mat.sum())
    if suma > 0:
        mat = mat / suma

    p_loc = float(np.tril(mat, k=-1).sum())
    p_emp = float(np.trace(mat))
    p_vis = float(np.triu(mat, k=1).sum())
    vec = np.array([p_vis, p_emp, p_loc], dtype=float)
    vec = np.clip(vec, 1e-6, 1.0)
    vec = vec / vec.sum()

    idx = np.unravel_index(int(np.argmax(mat)), mat.shape)
    marcador = f"{int(idx[0])}-{int(idx[1])}"
    prob_marcador = float(mat[idx]) * 100.0
    return vec, marcador, prob_marcador


def estado_equipo_en_fecha(eq: str, fecha: pd.Timestamp, estado: dict):
    elo_base = float(estado["elo_inicial"])
    if eq not in estado["elo"]:
        print(f"Aviso: '{eq}' no esta en el historial; uso valores promedio.")

    elo_val = float(estado["elo"].get(eq, elo_base))
    atk_val = float(estado["log_atk"].get(eq, 0.0))
    def_val = float(estado["log_def"].get(eq, 0.0))
    dg_val = float(estado["ema_dg"].get(eq, 0.0))
    pts_val = float(estado["ema_pts"].get(eq, 1.3))
    mom_dg = float(estado["ema_dg_s"].get(eq, 0.0)) - float(estado["ema_dg_l"].get(eq, 0.0))
    mom_pts = float(estado["ema_pts_s"].get(eq, 1.3)) - float(estado["ema_pts_l"].get(eq, 1.3))

    ult = estado["ultimo_partido"].get(eq)
    if ult:
        dias = (fecha - pd.to_datetime(ult)).days
        if dias > 45:
            elo_val = elo_val * 0.92 + elo_base * 0.08
            atk_val *= 0.85
            def_val *= 0.85
        descanso = max(1, min(dias, 30))
    else:
        descanso = 7

    return elo_val, atk_val, def_val, dg_val, pts_val, mom_dg, mom_pts, descanso


def redondear_porcentajes(p_loc: float, p_emp: float, p_vis: float):
    vals = [round(p_loc * 100.0, 1), round(p_emp * 100.0, 1), round(p_vis * 100.0, 1)]
    diff = round(100.0 - sum(vals), 1)
    if diff != 0:
        idx_max = int(np.argmax(vals))
        vals[idx_max] = round(vals[idx_max] + diff, 1)
    return vals[0], vals[1], vals[2]


def predecir():
    if not ARCHIVO_MODELO.exists() or not ARCHIVO_ESTADO.exists():
        raise SystemExit(
            "Faltan archivos en models/. Corre primero: "
            r".\.venv\Scripts\python.exe src/entrenar_modelo.py"
        )

    bundle = joblib.load(ARCHIVO_MODELO)
    estado = json.loads(ARCHIVO_ESTADO.read_text(encoding="utf-8"))
    features = bundle["features"]
    rho = float(bundle.get("rho_dc", estado.get("rho_dc", 0.0)))

    if ARCHIVO_PROXIMOS.exists():
        proximos = pd.read_csv(ARCHIVO_PROXIMOS, parse_dates=["fecha"])
    else:
        proximos = pd.DataFrame()

    es_prueba = False
    if proximos.empty:
        es_prueba = True
        print("No hay partidos futuros en data/proximos_partidos.csv. Uso ejemplos de prueba.")
        proximos = pd.DataFrame([
            {"fecha": pd.Timestamp("2027-01-24"), "equipo_local": "River Plate", "equipo_visitante": "Boca Juniors"},
            {"fecha": pd.Timestamp("2027-01-24"), "equipo_local": "Racing Club", "equipo_visitante": "Independiente"},
            {"fecha": pd.Timestamp("2027-01-25"), "equipo_local": "Rosario Central", "equipo_visitante": "Newells Old Boys"},
            {"fecha": pd.Timestamp("2027-01-25"), "equipo_local": "Velez Sarsfield", "equipo_visitante": "San Lorenzo"},
        ])

    prom_l = float(estado["prom_l"])
    prom_v = float(estado["prom_v"])
    ventaja = float(estado["ventaja_local_elo"])
    peso_rl = float(bundle["peso_reglog"])
    peso_dc = float(bundle["peso_dc"])

    resultados = []
    for row in proximos.itertuples(index=False):
        elo_l, atk_l, def_l, dg_l, pts_l, mdg_l, mpts_l, desc_l = estado_equipo_en_fecha(
            row.equipo_local, row.fecha, estado
        )
        elo_v, atk_v, def_v, dg_v, pts_v, mdg_v, mpts_v, desc_v = estado_equipo_en_fecha(
            row.equipo_visitante, row.fecha, estado
        )

        lam_l = float(np.clip(prom_l * np.exp(atk_l + def_v), 0.2, 4.5))
        lam_v = float(np.clip(prom_v * np.exp(atk_v + def_l), 0.2, 4.5))
        p_dc, marcador, prob_marcador = matriz_dixon_coles(lam_l, lam_v, rho)

        feat = {
            "elo_diff": (elo_l + ventaja) - elo_v,
            "lam_l": lam_l,
            "lam_v": lam_v,
            "log_lam_diff": float(np.log(lam_l / lam_v)),
            "ema_dg_diff": dg_l - dg_v,
            "ema_pts_diff": pts_l - pts_v,
            "mom_dg_diff": mdg_l - mdg_v,
            "mom_pts_diff": mpts_l - mpts_v,
            "desc_log_diff": float(np.log1p(desc_l) - np.log1p(desc_v)),
        }
        X = pd.DataFrame([feat])[features]
        p_rl = bundle["modelo_reglog"].predict_proba(X)[0]

        p_final = peso_rl * p_rl + peso_dc * p_dc
        p_final = np.clip(p_final, 1e-6, 1.0)
        p_final = p_final / p_final.sum()
        p_vis, p_emp, p_loc = p_final

        pct_l, pct_e, pct_v = redondear_porcentajes(p_loc, p_emp, p_vis)

        resultados.append({
            "fecha": row.fecha.strftime("%Y-%m-%d"),
            "local": row.equipo_local,
            "visitante": row.equipo_visitante,
            "prob_local": pct_l,
            "prob_empate": pct_e,
            "prob_visitante": pct_v,
            "xg_local": round(lam_l, 2),
            "xg_visitante": round(lam_v, 2),
            "marcador_probable": marcador,
            "prob_marcador": round(prob_marcador, 1),
        })

    salida = {
        "generado_en": datetime.now().strftime("%Y-%m-%d %H:%M"),
        "datos_hasta": estado["actualizado_hasta"],
        "modelo": bundle["nombre"],
        "es_ejemplo": es_prueba,
        "partidos": resultados,
    }

    ARCHIVO_SALIDA.parent.mkdir(parents=True, exist_ok=True)
    ARCHIVO_SALIDA.write_text(json.dumps(salida, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"OK ({bundle['nombre']} | rho={rho:+.3f}): {len(resultados)} predicciones en {ARCHIVO_SALIDA}\n")
    for p in resultados:
        print(
            f"  {p['local']} vs {p['visitante']} -> "
            f"L {p['prob_local']}% | E {p['prob_empate']}% | V {p['prob_visitante']}% "
            f"(xG: {p['xg_local']}-{p['xg_visitante']}, mas probable: {p['marcador_probable']} [{p['prob_marcador']}%])"
        )


if __name__ == "__main__":
    predecir()
