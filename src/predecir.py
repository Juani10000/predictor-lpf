from collections import defaultdict
from datetime import datetime
import json
from pathlib import Path
import re
import unicodedata

import joblib
import numpy as np
import pandas as pd
from scipy.stats import poisson

try:
    from normalizar_equipos import clave_canonica, buscar_coincidencia
except ImportError:
    from src.normalizar_equipos import clave_canonica, buscar_coincidencia


ARCHIVO_MODELO = Path("models/modelo_lpf.joblib")
ARCHIVO_ESTADO = Path("models/estado_equipos.json")
ARCHIVO_PARTIDOS = Path("data/partidos_arg.csv")
ARCHIVO_HISTORIAL = Path("models/historial_entrenamiento.json")
ARCHIVO_PROXIMOS = Path("data/proximos_partidos.csv")
ARCHIVO_SALIDA = Path("web/predicciones.json")
ARCHIVO_DATOS_WEB = Path("web/datos_web.json")
CARPETA_ESCUDOS = Path("web/escudos")
EXTENSIONES_ESCUDOS = [".svg", ".png", ".webp"]

MAX_GOLES = 8
KS = np.arange(MAX_GOLES + 1)

ETIQUETAS_FEATURES = {
    "elo_diff": "Diferencia Elo (+ localia)",
    "lam_l": "Goles esperados Local (lambda L)",
    "lam_v": "Goles esperados Visitante (lambda V)",
    "log_lam_diff": "Ratio ofensivo/defensivo",
    "ema_dg_diff": "Dif. de gol reciente (EMA)",
    "ema_pts_diff": "Puntos recientes (EMA)",
    "mom_dg_diff": "Momentum dif. de gol",
    "mom_pts_diff": "Momentum de puntos",
    "desc_log_diff": "Diferencia de descanso",
    "h2h_gd": "Historial directo (ult. 5 pond.)",
    "elo_abs": "Brecha de nivel (|Elo diff|)",
    "viaje_log_v": "Distancia viajada (visitante)",
    "desc_corto_diff": "Descanso corto (<=4 dias)",
    "cong14_diff": "Congestion (PJ ult. 14 dias)",
    "lv_dg_diff": "Forma local vs visitante (DG)",
    "novato_diff": "Rodaje en 1ra (recien ascendido)",
}


def slug_equipo(nombre: str) -> str:
    txt = unicodedata.normalize("NFD", str(nombre).lower())
    txt = "".join(c for c in txt if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9]+", "-", txt).strip("-")


def mapear_escudos() -> dict:
    mapa = {}
    if not CARPETA_ESCUDOS.exists():
        return mapa
    prioridad = {ext: idx for idx, ext in enumerate(EXTENSIONES_ESCUDOS)}
    for archivo in sorted(CARPETA_ESCUDOS.iterdir()):
        if not archivo.is_file():
            continue
        ext = archivo.suffix.lower()
        if ext not in prioridad:
            continue
        slug = archivo.stem.lower()
        actual = mapa.get(slug)
        if actual is None or prioridad[ext] < actual[0]:
            mapa[slug] = (prioridad[ext], f"./escudos/{archivo.name}")
    return {slug: ruta for slug, (_, ruta) in mapa.items()}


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

    marcadores = []
    for i in range(MAX_GOLES + 1):
        for j in range(MAX_GOLES + 1):
            marcadores.append((f"{i}-{j}", float(mat[i, j]) * 100.0))
    marcadores.sort(key=lambda x: x[1], reverse=True)

    marcador = marcadores[0][0]
    prob_marcador = marcadores[0][1]
    top_marcadores = [{"m": m, "p": round(p, 1)} for m, p in marcadores[:5]]

    over25 = sum(
        float(mat[i, j])
        for i in range(MAX_GOLES + 1)
        for j in range(MAX_GOLES + 1)
        if i + j >= 3
    ) * 100.0
    btts = sum(
        float(mat[i, j])
        for i in range(1, MAX_GOLES + 1)
        for j in range(1, MAX_GOLES + 1)
    ) * 100.0

    return vec, marcador, prob_marcador, top_marcadores, over25, btts


def estado_equipo_en_fecha(eq: str, fecha: pd.Timestamp, estado: dict):
    elo_base = float(estado["elo_inicial"])
    p_deb = estado.get("prior_debutante") or {}
    elo_piso = float(p_deb.get("elo", elo_base))
    atk_piso = float(p_deb.get("log_atk", 0.0))
    def_piso = float(p_deb.get("log_def", 0.0))
    dg_piso = float(p_deb.get("ema_dg", 0.0))
    pts_piso = float(p_deb.get("ema_pts", 1.3))

    if eq not in estado["elo"]:
        print(f"Aviso: '{eq}' no esta en el historial; uso prior de debutante (Elo {elo_piso:.1f}).")
        return elo_piso, atk_piso, def_piso, dg_piso, pts_piso, 0.0, 0.0, 7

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
        if dias > 250 and p_deb:
            elo_val = elo_val * 0.60 + elo_piso * 0.40
            atk_val = atk_val * 0.55 + atk_piso * 0.45
            def_val = def_val * 0.55 + def_piso * 0.45
            dg_val = dg_val * 0.55 + dg_piso * 0.45
            pts_val = pts_val * 0.55 + pts_piso * 0.45
        elif dias > 45:
            elo_val = elo_val * 0.92 + elo_base * 0.08
            atk_val *= 0.85
            def_val *= 0.85
        descanso = max(1, min(dias, 30))
    else:
        descanso = 7

    return elo_val, atk_val, def_val, dg_val, pts_val, mom_dg, mom_pts, descanso


def estado_dc_en_fecha(eq: str, fecha: pd.Timestamp, estado: dict):
    """Ataque/defensa para Dixon-Coles (xG en V5, fallback automatico a goles en V4)."""
    if not estado.get("dc_usa_xg") or "log_atk_dc" not in estado or "log_def_dc" not in estado:
        _, atk_val, def_val, *_ = estado_equipo_en_fecha(eq, fecha, estado)
        return atk_val, def_val

    p_deb = estado.get("prior_debutante") or {}
    atk_piso = float(p_deb.get("log_atk_dc", p_deb.get("log_atk", 0.0)))
    def_piso = float(p_deb.get("log_def_dc", p_deb.get("log_def", 0.0)))
    if eq not in estado["log_atk_dc"]:
        return atk_piso, def_piso

    atk_val = float(estado["log_atk_dc"].get(eq, 0.0))
    def_val = float(estado["log_def_dc"].get(eq, 0.0))
    ult = estado["ultimo_partido"].get(eq)
    if ult:
        dias = (fecha - pd.to_datetime(ult)).days
        if dias > 250 and p_deb:
            atk_val = atk_val * 0.55 + atk_piso * 0.45
            def_val = def_val * 0.55 + def_piso * 0.45
        elif dias > 45:
            atk_val *= 0.85
            def_val *= 0.85
    return atk_val, def_val


def redondear_porcentajes(p_loc: float, p_emp: float, p_vis: float):
    vals = [round(p_loc * 100.0, 1), round(p_emp * 100.0, 1), round(p_vis * 100.0, 1)]
    diff = round(100.0 - sum(vals), 1)
    if diff != 0:
        idx_max = int(np.argmax(vals))
        vals[idx_max] = round(vals[idx_max] + diff, 1)
    return vals[0], vals[1], vals[2]


def construir_estadisticas_historicas(estado: dict, escudos_map: dict):
    stats = defaultdict(lambda: {"pj": 0, "g": 0, "e": 0, "p": 0, "gf": 0, "ga": 0, "ult": []})
    ultimos_partidos = []
    df_hist = None
    total_partidos = 0
    fecha_inicio = ""

    if ARCHIVO_PARTIDOS.exists():
        df_hist = (
            pd.read_csv(ARCHIVO_PARTIDOS, parse_dates=["fecha"], encoding="utf-8")
            .sort_values(["fecha", "equipo_local"])
            .reset_index(drop=True)
        )
        total_partidos = len(df_hist)
        if not df_hist.empty:
            fecha_inicio = df_hist["fecha"].min().strftime("%Y-%m-%d")

        for row in df_hist.itertuples(index=False):
            loc = str(row.equipo_local)
            vis = str(row.equipo_visitante)
            gl = int(row.goles_local)
            gv = int(row.goles_visitante)
            f_str = row.fecha.strftime("%Y-%m-%d")

            sl = stats[loc]
            sv = stats[vis]
            sl["pj"] += 1
            sv["pj"] += 1
            sl["gf"] += gl
            sl["ga"] += gv
            sv["gf"] += gv
            sv["ga"] += gl

            if gl > gv:
                sl["g"] += 1
                sv["p"] += 1
                res_l, res_v = "G", "P"
            elif gl == gv:
                sl["e"] += 1
                sv["e"] += 1
                res_l, res_v = "E", "E"
            else:
                sl["p"] += 1
                sv["g"] += 1
                res_l, res_v = "P", "G"

            sl["ult"].append({"f": f_str, "r": res_l, "rival": vis, "m": f"{gl}-{gv}", "c": "L"})
            sv["ult"].append({"f": f_str, "r": res_v, "rival": loc, "m": f"{gv}-{gl}", "c": "V"})
            if len(sl["ult"]) > 5:
                sl["ult"].pop(0)
            if len(sv["ult"]) > 5:
                sv["ult"].pop(0)

        rec = df_hist.tail(20).iloc[::-1]
        for row in rec.itertuples(index=False):
            ultimos_partidos.append({
                "fecha": row.fecha.strftime("%Y-%m-%d"),
                "local": str(row.equipo_local),
                "visitante": str(row.equipo_visitante),
                "gl": int(row.goles_local),
                "gv": int(row.goles_visitante),
            })

    fecha_ref = pd.to_datetime(estado["actualizado_hasta"])
    anio_ref = int(fecha_ref.year)
    equipos_ultimo_anio = {
        _eq for _eq, _uf in estado["ultimo_partido"].items()
        if _uf and pd.to_datetime(_uf).year == anio_ref
    }
    usar_filtro_anio = len(equipos_ultimo_anio) >= 26
    excluir_claves = set()
    incluir_map = {}
    elo_debut_offset = -100.0
    ruta_temp = Path(__file__).resolve().parent.parent / "data" / "temporada_actual.json"
    if ruta_temp.exists():
        try:
            cfg_temp = json.loads(ruta_temp.read_text(encoding="utf-8"))
            if int(cfg_temp.get("anio", 0)) >= anio_ref:
                elo_debut_offset = float(cfg_temp.get("elo_debut_offset", -100.0))
                for _n in cfg_temp.get("excluir", []):
                    excluir_claves.add(clave_canonica(_n))
                for _n in cfg_temp.get("incluir", []):
                    incluir_map[clave_canonica(_n)] = str(_n).strip()
        except Exception as _exc:
            print(f"AVISO: no se pudo leer {ruta_temp}: {_exc}")
    nombres_ordenados = sorted(
        estado["elo"].keys(), key=lambda eq: float(estado["elo"][eq]), reverse=True
    )

    equipos = []
    name_to_id = {}
    activos_total = 0
    activos_con_escudo = 0
    for idx, eq in enumerate(nombres_ordenados):
        name_to_id[eq] = idx
        st = stats[eq]
        ult_f = estado["ultimo_partido"].get(eq, "")
        _clave_eq = clave_canonica(eq)
        if usar_filtro_anio:
            activo = eq in equipos_ultimo_anio
        else:
            activo = bool(ult_f and (fecha_ref - pd.to_datetime(ult_f)).days <= 200)
        if _clave_eq in excluir_claves:
            activo = False
        elif _clave_eq in incluir_map:
            activo = True
        slug = slug_equipo(eq)
        escudo = escudos_map.get(slug)
        if activo:
            activos_total += 1
            if escudo:
                activos_con_escudo += 1
        _coord_eq_fn, _ = _geo_helpers()
        _c_eq = estado.get("coords", {}).get(eq) or list(_coord_eq_fn(eq))
        _mu_gdh_w = float(estado.get("mu_gdh", 0.27))
        pj = st["pj"]
        equipos.append({
            "id": idx,
            "nombre": eq,
            "slug": slug,
            "escudo": escudo,
            "activo": activo,
            "elo": round(float(estado["elo"][eq]), 2),
            "atk": round(float(estado["log_atk"].get(eq, 0.0)), 5),
            "def": round(float(estado["log_def"].get(eq, 0.0)), 5),
            "atk_dc": round(float(estado.get("log_atk_dc", estado["log_atk"]).get(eq, 0.0)), 5),
            "def_dc": round(float(estado.get("log_def_dc", estado["log_def"]).get(eq, 0.0)), 5),
            "ema_dg": round(float(estado["ema_dg"].get(eq, 0.0)), 5),
            "ema_pts": round(float(estado["ema_pts"].get(eq, 1.3)), 5),
            "ema_dg_s": round(float(estado["ema_dg_s"].get(eq, 0.0)), 5),
            "ema_dg_l": round(float(estado["ema_dg_l"].get(eq, 0.0)), 5),
            "ema_pts_s": round(float(estado["ema_pts_s"].get(eq, 1.3)), 5),
            "ema_pts_l": round(float(estado["ema_pts_l"].get(eq, 1.3)), 5),
            "ultimo_partido": ult_f,
            "pj": pj,
            "g": st["g"],
            "e": st["e"],
            "p": st["p"],
            "gf_prom": round(st["gf"] / pj, 2) if pj > 0 else 0.0,
            "ga_prom": round(st["ga"] / pj, 2) if pj > 0 else 0.0,
            "ultimos_5": st["ult"],
            "lat": round(float(_c_eq[0]), 4),
            "lon": round(float(_c_eq[1]), 4),
            "ema_gd_h": round(float(estado.get("ema_gd_h", {}).get(eq, _mu_gdh_w)), 5),
            "ema_gd_a": round(float(estado.get("ema_gd_a", {}).get(eq, -_mu_gdh_w)), 5),
            "pj_eff": round(float(estado.get("pj_eff", {}).get(eq, 0.0)), 4),
            "fechas_recientes": list(estado.get("fechas_recientes", {}).get(eq, [])),
        })

    # Inyectar debutantes de temporada_actual.json (Elo = ultimo activo con historial + offset)
    _claves_exist = {clave_canonica(_e["nombre"]) for _e in equipos}
    _nombres_exist = [_e["nombre"] for _e in equipos]
    _act_hist = [_e for _e in equipos if _e["activo"] and _e.get("pj", 0) > 0]
    for _c_inc, _n_inc in incluir_map.items():
        if _c_inc in _claves_exist:
            continue
        _m_fuz = buscar_coincidencia(_n_inc, _nombres_exist)
        if _m_fuz is not None:
            for _e in equipos:
                if _e["nombre"] == _m_fuz:
                    _e["activo"] = True
                    break
            continue
        _elo_piso = min(_e["elo"] for _e in _act_hist) if _act_hist else 1400.0
        _elo_deb = round(float(_elo_piso) + elo_debut_offset, 2)
        _atk_deb = round(min(_e["atk"] for _e in _act_hist), 5) if _act_hist else -0.25
        _def_deb = round(max(_e["def"] for _e in _act_hist), 5) if _act_hist else 0.25
        _atk_deb_dc = round(min(_e.get("atk_dc", _e["atk"]) for _e in _act_hist), 5) if _act_hist else -0.25
        _def_deb_dc = round(max(_e.get("def_dc", _e["def"]) for _e in _act_hist), 5) if _act_hist else 0.25
        _ema_dg_deb = round(min(_e["ema_dg"] for _e in _act_hist), 5) if _act_hist else -0.35
        _ema_pts_deb = round(min(_e["ema_pts"] for _e in _act_hist), 5) if _act_hist else 0.85
        _coord_eq_fn_d, _ = _geo_helpers()
        _c_deb = _coord_eq_fn_d(_n_inc)
        _mu_gdh_d = float(estado.get("mu_gdh", 0.27))
        _slug_deb = slug_equipo(_n_inc)
        equipos.append({
            "id": len(equipos),
            "nombre": _n_inc,
            "slug": _slug_deb,
            "escudo": escudos_map.get(_slug_deb),
            "activo": True,
            "debutante": True,
            "elo": _elo_deb,
            "atk": _atk_deb,
            "def": _def_deb,
            "atk_dc": _atk_deb_dc,
            "def_dc": _def_deb_dc,
            "ema_dg": _ema_dg_deb,
            "ema_pts": _ema_pts_deb,
            "ema_dg_s": _ema_dg_deb,
            "ema_dg_l": _ema_dg_deb,
            "ema_pts_s": _ema_pts_deb,
            "ema_pts_l": _ema_pts_deb,
            "ultimo_partido": "",
            "pj": 0,
            "g": 0,
            "e": 0,
            "p": 0,
            "gf_prom": 0.0,
            "ga_prom": 0.0,
            "ultimos_5": [],
            "lat": round(float(_c_deb[0]), 4),
            "lon": round(float(_c_deb[1]), 4),
            "ema_gd_h": round(_mu_gdh_d, 5),
            "ema_gd_a": round(-_mu_gdh_d, 5),
            "pj_eff": 0.0,
            "fechas_recientes": [],
        })
        _claves_exist.add(_c_inc)
        _nombres_exist.append(_n_inc)

    # Reordenar por Elo y reconstruir ids y contadores activos
    equipos.sort(key=lambda _e: float(_e["elo"]), reverse=True)
    name_to_id = {}
    activos_total = 0
    activos_con_escudo = 0
    for _new_idx, _e in enumerate(equipos):
        _e["id"] = _new_idx
        name_to_id[_e["nombre"]] = _new_idx
        if _e["activo"]:
            activos_total += 1
            if _e.get("escudo"):
                activos_con_escudo += 1

    partidos_compactos = []
    if df_hist is not None and not df_hist.empty:
        for row in df_hist.itertuples(index=False):
            id_l = name_to_id.get(str(row.equipo_local))
            id_v = name_to_id.get(str(row.equipo_visitante))
            if id_l is not None and id_v is not None:
                partidos_compactos.append([
                    row.fecha.strftime("%Y-%m-%d"),
                    id_l,
                    id_v,
                    int(row.goles_local),
                    int(row.goles_visitante),
                ])

    return (
        equipos,
        partidos_compactos,
        ultimos_partidos,
        total_partidos,
        fecha_inicio,
        activos_con_escudo,
        activos_total,
    )


def leer_proximos() -> pd.DataFrame:
    if not ARCHIVO_PROXIMOS.exists():
        return pd.DataFrame()
    try:
        df = pd.read_csv(ARCHIVO_PROXIMOS, parse_dates=["fecha"], encoding="utf-8")
    except pd.errors.EmptyDataError:
        return pd.DataFrame()
    req = {"fecha", "equipo_local", "equipo_visitante"}
    if not req.issubset(df.columns):
        return pd.DataFrame()
    return df.dropna(subset=["fecha", "equipo_local", "equipo_visitante"]).reset_index(drop=True)


def clave_h2h(eq_a: str, eq_b: str) -> str:
    a, b = str(eq_a), str(eq_b)
    return f"{a}|||{b}" if a < b else f"{b}|||{a}"


def _geo_helpers():
    import sys as _sys
    _dir = str(Path(__file__).resolve().parent)
    if _dir not in _sys.path:
        _sys.path.insert(0, _dir)
    from entrenar_modelo import coord_equipo, haversine_km
    return coord_equipo, haversine_km


def calcular_h2h_gd(cruces, equipo_local: str, decay: float = 0.65, shrink: float = 1.5, max_p: int = 5) -> float:
    if not cruces:
        return 0.0
    loc = str(equipo_local)
    ult = list(cruces)[-max_p:] if max_p > 0 else list(cruces)
    sw = 0.0
    sg = 0.0
    for r, item in enumerate(reversed(ult)):
        lm = item[1]
        glm = int(item[3])
        gvm = int(item[4])
        gf, ga = (glm, gvm) if lm == loc else (gvm, glm)
        gd = max(-3.0, min(3.0, float(gf - ga)))
        w = decay ** r
        sw += w
        sg += w * gd
    return float(sg / (sw + shrink))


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
    h2h_hist = estado.get("h2h_hist", {})
    h2h_max = int(bundle.get("h2h_max_partidos", estado.get("h2h_max_partidos", 5)))
    h2h_decay = float(bundle.get("h2h_decay", estado.get("h2h_decay", 0.65)))
    h2h_shrink = float(bundle.get("h2h_shrink", estado.get("h2h_shrink", 1.5)))

    proximos = leer_proximos()
    prom_l = float(estado["prom_l"])
    prom_v = float(estado["prom_v"])
    prom_l_dc = float(estado.get("prom_l_dc", prom_l))
    prom_v_dc = float(estado.get("prom_v_dc", prom_v))
    ventaja = float(estado["ventaja_local_elo"])
    peso_rl = float(bundle["peso_reglog"])
    peso_dc = float(bundle["peso_dc"])
    rl_usa_xg = bool(bundle.get("rl_usa_xg", estado.get("rl_usa_xg", False)))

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
        atk_l_dc, def_l_dc = estado_dc_en_fecha(row.equipo_local, row.fecha, estado)
        atk_v_dc, def_v_dc = estado_dc_en_fecha(row.equipo_visitante, row.fecha, estado)
        lam_l_dc = float(np.clip(prom_l_dc * np.exp(atk_l_dc + def_v_dc), 0.15, 4.5))
        lam_v_dc = float(np.clip(prom_v_dc * np.exp(atk_v_dc + def_l_dc), 0.15, 4.5))
        p_dc, marcador, prob_marcador, top_marcadores, over25, btts = matriz_dixon_coles(lam_l_dc, lam_v_dc, rho)

        h2h_cruces = h2h_hist.get(clave_h2h(row.equipo_local, row.equipo_visitante), [])
        h2h_gd_val = calcular_h2h_gd(h2h_cruces, row.equipo_local, h2h_decay, h2h_shrink, h2h_max)
        elo_diff_val = (elo_l + ventaja) - elo_v
        _coord_fn_p, _hav_fn_p = _geo_helpers()
        _cl_p = estado.get("coords", {}).get(row.equipo_local) or list(_coord_fn_p(row.equipo_local))
        _cv_p = estado.get("coords", {}).get(row.equipo_visitante) or list(_coord_fn_p(row.equipo_visitante))
        _viaje_val = float(np.log1p(_hav_fn_p(tuple(_cl_p), tuple(_cv_p))))
        _desc_corto_val = (1.0 if desc_l <= 4 else 0.0) - (1.0 if desc_v <= 4 else 0.0)
        _c14_l = sum(1 for _f in estado.get("fechas_recientes", {}).get(row.equipo_local, []) if 0 <= (row.fecha - pd.to_datetime(_f)).days <= 14)
        _c14_v = sum(1 for _f in estado.get("fechas_recientes", {}).get(row.equipo_visitante, []) if 0 <= (row.fecha - pd.to_datetime(_f)).days <= 14)
        _cong14_val = float(_c14_l - _c14_v)
        _mu_gdh_p = float(estado.get("mu_gdh", 0.27))
        _lv_dg_val = float(estado.get("ema_gd_h", {}).get(row.equipo_local, _mu_gdh_p)) - float(estado.get("ema_gd_a", {}).get(row.equipo_visitante, -_mu_gdh_p))
        _ult_l_p = estado.get("ultimo_partido", {}).get(row.equipo_local)
        _ult_v_p = estado.get("ultimo_partido", {}).get(row.equipo_visitante)
        _pje_l = float(estado.get("pj_eff", {}).get(row.equipo_local, 0.0))
        _pje_v = float(estado.get("pj_eff", {}).get(row.equipo_visitante, 0.0))
        if _ult_l_p and (row.fecha - pd.to_datetime(_ult_l_p)).days > 250:
            _pje_l *= 0.5
        if _ult_v_p and (row.fecha - pd.to_datetime(_ult_v_p)).days > 250:
            _pje_v *= 0.5
        _novato_val = float(np.exp(-_pje_l / 15.0) - np.exp(-_pje_v / 15.0))
        lam_l_rl = lam_l_dc if rl_usa_xg else lam_l
        lam_v_rl = lam_v_dc if rl_usa_xg else lam_v
        feat = {
            "elo_diff": elo_diff_val,
            "lam_l": lam_l_rl,
            "lam_v": lam_v_rl,
            "log_lam_diff": float(np.log(lam_l_rl / lam_v_rl)),
            "ema_dg_diff": dg_l - dg_v,
            "ema_pts_diff": pts_l - pts_v,
            "mom_dg_diff": mdg_l - mdg_v,
            "mom_pts_diff": mpts_l - mpts_v,
            "desc_log_diff": float(np.log1p(desc_l) - np.log1p(desc_v)),
            "h2h_gd": h2h_gd_val,
            "elo_abs": abs(elo_diff_val),
            "viaje_log_v": _viaje_val,
            "desc_corto_diff": _desc_corto_val,
            "cong14_diff": _cong14_val,
            "lv_dg_diff": _lv_dg_val,
            "novato_diff": _novato_val,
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
            "local": str(row.equipo_local),
            "visitante": str(row.equipo_visitante),
            "prob_local": pct_l,
            "prob_empate": pct_e,
            "prob_visitante": pct_v,
            "xg_local": round(lam_l_dc, 2),
            "xg_visitante": round(lam_v_dc, 2),
            "marcador_probable": marcador,
            "prob_marcador": round(prob_marcador, 1),
            "over25": round(over25, 1),
            "btts": round(btts, 1),
            "elo_local": round(elo_l, 1),
            "elo_visitante": round(elo_v, 1),
            "h2h_gd": round(h2h_gd_val, 3),
            "top_marcadores": top_marcadores,
        })

    ahora_str = datetime.now().strftime("%Y-%m-%d %H:%M")
    salida = {
        "generado_en": ahora_str,
        "datos_hasta": estado["actualizado_hasta"],
        "modelo": bundle["nombre"],
        "es_ejemplo": False,
        "sin_partidos": len(resultados) == 0,
        "partidos": resultados,
    }

    ARCHIVO_SALIDA.parent.mkdir(parents=True, exist_ok=True)
    ARCHIVO_SALIDA.write_text(json.dumps(salida, ensure_ascii=False, indent=2), encoding="utf-8")

    # Exportar bundle ligero para el simulador interactivo y el dashboard en web/
    pipe = bundle["modelo_reglog"]
    scaler = pipe.named_steps["scaler"]
    clf = pipe.named_steps["clf"]
    coef_mat = np.asarray(clf.coef_, dtype=float)
    importancia_raw = np.mean(np.abs(coef_mat), axis=0)
    suma_imp = float(importancia_raw.sum()) or 1.0
    importancias = sorted(
        [
            {
                "key": f,
                "label": ETIQUETAS_FEATURES.get(f, f),
                "peso": round(float(val / suma_imp) * 100.0, 1),
            }
            for f, val in zip(features, importancia_raw)
        ],
        key=lambda x: x["peso"],
        reverse=True,
    )

    historial = []
    if ARCHIVO_HISTORIAL.exists():
        try:
            historial = json.loads(ARCHIVO_HISTORIAL.read_text(encoding="utf-8"))
        except Exception:
            historial = []

    aceptados = [h for h in historial if h.get("acepto_modelo") and h.get("logloss_test") is not None]
    ultimo_h = aceptados[-1] if aceptados else {}

    escudos_map = mapear_escudos()
    (
        equipos,
        partidos_compactos,
        ultimos_partidos,
        total_partidos,
        fecha_inicio,
        activos_con_escudo,
        activos_total,
    ) = construir_estadisticas_historicas(estado, escudos_map)

    fecha_defecto_sim = (
        proximos.iloc[0]["fecha"].strftime("%Y-%m-%d")
        if not proximos.empty
        else datetime.now().strftime("%Y-%m-%d")
    )

    datos_web = {
        "generado_en": ahora_str,
        "datos_hasta": estado["actualizado_hasta"],
        "fecha_inicio": fecha_inicio,
        "fecha_defecto_sim": fecha_defecto_sim,
        "total_partidos": total_partidos,
        "modelo": {
            "nombre": bundle["nombre"],
            "features": list(features),
            "rho_dc": rho,
            "peso_rl": peso_rl,
            "peso_dc": peso_dc,
            "prom_l": round(prom_l, 5),
            "prom_v": round(prom_v, 5),
            "dc_usa_xg": bool(bundle.get("dc_usa_xg", estado.get("dc_usa_xg", False))),
            "rl_usa_xg": rl_usa_xg,
            "prom_l_dc": round(prom_l_dc, 5),
            "prom_v_dc": round(prom_v_dc, 5),
            "xi_mle_dc": float(estado.get("xi_mle_dc", estado.get("xi_mle", 0.25))),
            "l2_mle_dc": float(estado.get("l2_mle_dc", estado.get("l2_mle", 22.0))),
            "elo_inicial": float(estado["elo_inicial"]),
            "ventaja_local_elo": ventaja,
            "h2h_max_partidos": h2h_max,
            "h2h_decay": h2h_decay,
            "h2h_shrink": h2h_shrink,
            "mu_gdh": round(float(estado.get("mu_gdh", 0.27)), 5),
            "scaler_mean": [round(float(x), 8) for x in scaler.mean_],
            "scaler_scale": [round(float(x), 8) for x in scaler.scale_],
            "clf_classes": [int(c) for c in clf.classes_],
            "clf_coef": [[round(float(v), 8) for v in fila] for fila in coef_mat],
            "clf_intercept": [round(float(v), 8) for v in clf.intercept_],
            "importancias": importancias,
        },
        "metricas": {
            "logloss_test": ultimo_h.get("logloss_test"),
            "rps_test": ultimo_h.get("rps_test"),
            "logloss_baseline": ultimo_h.get("logloss_baseline"),
        },
        "historial_entrenamiento": historial,
        "equipos": equipos,
        "ultimos_partidos": ultimos_partidos,
        "partidos_compactos": partidos_compactos,
    }

    ARCHIVO_DATOS_WEB.write_text(
        json.dumps(datos_web, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )

    print(
        f"OK ({bundle['nombre']} | rho={rho:+.3f}): {len(resultados)} predicciones en {ARCHIVO_SALIDA} "
        f"y dashboard exportado en {ARCHIVO_DATOS_WEB}"
    )
    print(f"Escudos locales detectados (clubes activos): {activos_con_escudo}/{activos_total}\n")
    if not resultados:
        print("No hay partidos futuros en data/proximos_partidos.csv. La web mostrara el aviso de sin partidos.")
    for p in resultados:
        print(
            f"  {p['local']} vs {p['visitante']} -> "
            f"L {p['prob_local']}% | E {p['prob_empate']}% | V {p['prob_visitante']}% "
            f"(xG: {p['xg_local']}-{p['xg_visitante']}, mas probable: {p['marcador_probable']} [{p['prob_marcador']}%])"
        )


if __name__ == "__main__":
    predecir()