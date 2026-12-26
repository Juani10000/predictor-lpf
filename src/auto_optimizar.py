from __future__ import annotations

from collections import defaultdict
import copy
import json
import math
from pathlib import Path
import re
import sys
import time
import warnings

import numpy as np
import pandas as pd
from scipy.optimize import minimize, minimize_scalar
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, log_loss
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

warnings.filterwarnings("ignore")

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ / "src"))
try:
    from normalizar_equipos import clave_canonica, buscar_coincidencia
except Exception:
    def clave_canonica(s: str) -> str:
        return re.sub(r"[^a-z0-9]+", " ", str(s or "").lower()).strip()
    def buscar_coincidencia(n: str, conocidos):
        return None

ARCHIVO_LIMPIO = RAIZ / "data" / "partidos_arg.csv"
ARCHIVO_RAW = RAIZ / "data" / "raw_arg.csv"
ARCHIVO_SALIDA = RAIZ / "models" / "auto_optimizacion.json"

ELO_BASE = 1500.0
MIN_JUGADOS_LISTO = 3
LOG_FACT = np.array([math.lgamma(k + 1) for k in range(9)], dtype=np.float64)
G_GRID = np.arange(9, dtype=np.float64)
TRI_L = np.tril(np.ones((9, 9), dtype=bool), k=-1)
TRI_E = np.eye(9, dtype=bool)
TRI_V = np.triu(np.ones((9, 9), dtype=bool), k=1)

# Tolerancia para decidir DEJAR vs SACAR
MIN_MEJORA_LL = 0.00015   # tiene que bajar LogLoss al menos esto
MAX_EMPEORA_RPS = 0.00035 # sin empeorar RPS mas que esto
TOL_PODA = 0.00005        # si al sacarla no empeora mas que esto, se poda


def calcular_rps(y_true: np.ndarray, probs: np.ndarray) -> float:
    # Columnas: [0=Visitante, 1=Empate, 2=Local]
    y_v = (y_true == 0).astype(np.float64)
    y_l = (y_true == 2).astype(np.float64)
    return float(np.mean(0.5 * ((probs[:, 0] - y_v) ** 2 + (probs[:, 2] - y_l) ** 2)))


def metricas(y_true: np.ndarray, probs: np.ndarray) -> tuple[float, float, float]:
    p = np.clip(probs, 1e-6, 1.0)
    p = p / p.sum(axis=1, keepdims=True)
    ll = float(log_loss(y_true, p, labels=[0, 1, 2]))
    rps = calcular_rps(y_true, p)
    acc = float(accuracy_score(y_true, np.argmax(p, axis=1)))
    return ll, rps, acc


def probs_dc_matrix(lam_l: np.ndarray, lam_v: np.ndarray, rho: float) -> np.ndarray:
    lh = np.clip(np.asarray(lam_l, dtype=np.float64), 0.12, 4.8)
    la = np.clip(np.asarray(lam_v, dtype=np.float64), 0.12, 4.8)
    pmf_h = np.exp(G_GRID[None, :] * np.log(lh[:, None]) - lh[:, None] - LOG_FACT[None, :])
    pmf_a = np.exp(G_GRID[None, :] * np.log(la[:, None]) - la[:, None] - LOG_FACT[None, :])
    mat = pmf_h[:, :, None] * pmf_a[:, None, :]
    if rho != 0.0:
        mat[:, 0, 0] *= np.maximum(1e-6, 1.0 - lh * la * rho)
        mat[:, 0, 1] *= np.maximum(1e-6, 1.0 + lh * rho)
        mat[:, 1, 0] *= np.maximum(1e-6, 1.0 + la * rho)
        mat[:, 1, 1] *= np.maximum(1e-6, 1.0 - rho)
    s = np.maximum(1e-12, mat.sum(axis=(1, 2), keepdims=True))
    mat /= s
    return np.column_stack([
        mat[:, TRI_V].sum(axis=1),
        mat[:, TRI_E].sum(axis=1),
        mat[:, TRI_L].sum(axis=1),
    ])


def aplicar_temp_y_empate(probs: np.ndarray, temp: float, draw_bias: float) -> np.ndarray:
    z = np.log(np.clip(probs, 1e-6, 1.0)) / max(0.4, float(temp))
    if draw_bias != 0.0:
        z = z.copy()
        z[:, 1] += float(draw_bias)
    z -= z.max(axis=1, keepdims=True)
    e = np.exp(z)
    return e / e.sum(axis=1, keepdims=True)


def cargar_datos_con_raw():
    df = pd.read_csv(ARCHIVO_LIMPIO, parse_dates=["fecha"], encoding="utf-8")
    df = df.sort_values("fecha", kind="mergesort").reset_index(drop=True)
    df["goles_local"] = df["goles_local"].astype(int)
    df["goles_visitante"] = df["goles_visitante"].astype(int)
    df["target"] = np.where(
        df["goles_local"] > df["goles_visitante"], 2,
        np.where(df["goles_local"] == df["goles_visitante"], 1, 0)
    ).astype(int)

    info_raw = {
        "existe": ARCHIVO_RAW.exists(),
        "columnas": [],
        "odds_usadas": None,
        "odds_cobertura_total": 0.0,
        "tiros_disponibles": False,
        "tiros_cobertura_total": 0.0,
    }
    for col in ("p_mkt_v", "p_mkt_e", "p_mkt_l", "hs", "as", "hst", "ast"):
        df[col] = np.nan

    if not ARCHIVO_RAW.exists():
        return df, info_raw

    raw = pd.read_csv(ARCHIVO_RAW, encoding="utf-8-sig")
    info_raw["columnas"] = list(raw.columns)

    col_date = next((c for c in ("Date", "date", "Fecha") if c in raw.columns), None)
    col_h = next((c for c in ("Home", "HomeTeam", "equipo_local") if c in raw.columns), None)
    col_a = next((c for c in ("Away", "AwayTeam", "equipo_visitante") if c in raw.columns), None)
    if not (col_date and col_h and col_a):
        return df, info_raw

    s_date = raw[col_date].dropna().astype(str).head(50)
    iso_frac = float(s_date.str.match(r"^\d{4}-\d{2}-\d{2}").mean()) if len(s_date) else 0.0
    raw_fechas = pd.to_datetime(raw[col_date], dayfirst=(iso_frac < 0.5), errors="coerce")

    conocidos = sorted(set(df["equipo_local"].astype(str)) | set(df["equipo_visitante"].astype(str)))
    canon_conocidos = {clave_canonica(c): c for c in conocidos}
    alias_cache = {}

    def map_eq(nombre):
        n = str(nombre or "").strip()
        if n in alias_cache:
            return alias_cache[n]
        ck = clave_canonica(n)
        res = canon_conocidos.get(ck)
        if res is None:
            res = buscar_coincidencia(n, conocidos)
            if res is not None:
                res = clave_canonica(res)
            else:
                res = ck
        else:
            res = ck
        alias_cache[n] = res
        return res

    tripletes = [
        ("PSCH", "PSCD", "PSCA"),
        ("AvgCH", "AvgCD", "AvgCA"),
        ("B365CH", "B365CD", "B365CA"),
        ("PSH", "PSD", "PSA"),
        ("AvgH", "AvgD", "AvgA"),
        ("B365H", "B365D", "B365A"),
    ]
    tripletes_presentes = [t for t in tripletes if all(c in raw.columns for c in t)]
    tiene_hs = "HS" in raw.columns and "AS" in raw.columns
    tiene_hst = "HST" in raw.columns and "AST" in raw.columns

    lookup = {}
    usados = defaultdict(int)
    for i in range(len(raw)):
        f = raw_fechas.iloc[i]
        if pd.isna(f):
            continue
        kh = map_eq(raw[col_h].iloc[i])
        ka = map_eq(raw[col_a].iloc[i])
        key = (f.strftime("%Y-%m-%d"), kh, ka)
        rec = {}
        for t in tripletes_presentes:
            oh = pd.to_numeric(raw[t[0]].iloc[i], errors="coerce")
            od = pd.to_numeric(raw[t[1]].iloc[i], errors="coerce")
            oa = pd.to_numeric(raw[t[2]].iloc[i], errors="coerce")
            if pd.notna(oh) and pd.notna(od) and pd.notna(oa) and min(oh, od, oa) > 1.01:
                qh, qd, qa = 1.0 / float(oh), 1.0 / float(od), 1.0 / float(oa)
                tot = qh + qd + qa
                rec["odds"] = (qa / tot, qd / tot, qh / tot) # [V, E, L]
                usados[t[0]] += 1
                break
        if tiene_hs:
            v_hs = pd.to_numeric(raw["HS"].iloc[i], errors="coerce")
            v_as = pd.to_numeric(raw["AS"].iloc[i], errors="coerce")
            if pd.notna(v_hs) and pd.notna(v_as):
                rec["hs"] = float(v_hs)
                rec["as"] = float(v_as)
        if tiene_hst:
            v_hst = pd.to_numeric(raw["HST"].iloc[i], errors="coerce")
            v_ast = pd.to_numeric(raw["AST"].iloc[i], errors="coerce")
            if pd.notna(v_hst) and pd.notna(v_ast):
                rec["hst"] = float(v_hst)
                rec["ast"] = float(v_ast)
        if rec:
            lookup[key] = rec

    p_v = np.full(len(df), np.nan)
    p_e = np.full(len(df), np.nan)
    p_l = np.full(len(df), np.nan)
    arr_hs = np.full(len(df), np.nan)
    arr_as = np.full(len(df), np.nan)
    arr_hst = np.full(len(df), np.nan)
    arr_ast = np.full(len(df), np.nan)

    for idx, row in enumerate(df.itertuples(index=False)):
        key = (row.fecha.strftime("%Y-%m-%d"), clave_canonica(row.equipo_local), clave_canonica(row.equipo_visitante))
        rec = lookup.get(key)
        if not rec:
            continue
        if "odds" in rec:
            p_v[idx], p_e[idx], p_l[idx] = rec["odds"]
        if "hs" in rec:
            arr_hs[idx], arr_as[idx] = rec["hs"], rec["as"]
        if "hst" in rec:
            arr_hst[idx], arr_ast[idx] = rec["hst"], rec["ast"]

    df["p_mkt_v"], df["p_mkt_e"], df["p_mkt_l"] = p_v, p_e, p_l
    df["hs"], df["as"], df["hst"], df["ast"] = arr_hs, arr_as, arr_hst, arr_ast

    info_raw["odds_cobertura_total"] = float(np.isfinite(p_l).mean())
    if usados:
        info_raw["odds_usadas"] = dict(usados)
    cov_tiros = float(np.isfinite(arr_hs).mean()) if tiene_hs else 0.0
    info_raw["tiros_cobertura_total"] = cov_tiros
    info_raw["tiros_disponibles"] = cov_tiros >= 0.40
    return df, info_raw


# Cache global para Dixon-Coles MLE (evita refits repetidos en seleccion/poda)
_MLE_CACHE: dict[tuple, tuple[np.ndarray, np.ndarray, np.ndarray]] = {}


def _fit_rho_dc(gh: np.ndarray, ga: np.ndarray, lh: np.ndarray, la: np.ndarray, w: np.ndarray) -> float:
    m00 = (gh == 0) & (ga == 0)
    m01 = (gh == 0) & (ga == 1)
    m10 = (gh == 1) & (ga == 0)
    m11 = (gh == 1) & (ga == 1)
    if (m00.sum() + m01.sum() + m10.sum() + m11.sum()) < 50:
        return -0.06

    def nll(rho: float) -> float:
        s = 0.0
        for mask, vals in (
            (m00, 1.0 - lh[m00] * la[m00] * rho),
            (m01, 1.0 + lh[m01] * rho),
            (m10, 1.0 + la[m10] * rho),
            (m11, 1.0 - rho),
        ):
            if np.any(vals <= 1e-4):
                return 1e9
            s -= float(np.sum(w[mask] * np.log(vals)))
        return s + 1.0 * ((rho + 0.06) ** 2)

    res = minimize_scalar(nll, bounds=(-0.22, 0.05), method="bounded")
    return float(res.x) if res.success else -0.06


def calcular_dixon_coles_mle_walkforward(
    df: pd.DataFrame,
    xi: float,
    l2: float,
    prior_deb: bool,
    tope_goles: bool,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    key = (round(float(xi), 4), round(float(l2), 4), bool(prior_deb), bool(tope_goles))
    if key in _MLE_CACHE:
        return _MLE_CACHE[key]

    n = len(df)
    lam_l_out = np.full(n, 1.28, dtype=np.float64)
    lam_v_out = np.full(n, 0.95, dtype=np.float64)
    rho_out = np.full(n, -0.08, dtype=np.float64)

    fechas_d = (df["fecha"] - df["fecha"].iloc[0]).dt.days.to_numpy(dtype=np.float64)
    gl_raw = df["goles_local"].to_numpy(dtype=np.float64)
    gv_raw = df["goles_visitante"].to_numpy(dtype=np.float64)
    gl_fit = np.minimum(gl_raw, 4.0) if tope_goles else gl_raw
    gv_fit = np.minimum(gv_raw, 4.0) if tope_goles else gv_raw

    # Asignacion de IDs de equipo en orden de aparicion para warm-start limpio
    locales = df["equipo_local"].astype(str).tolist()
    visitas = df["equipo_visitante"].astype(str).tolist()
    team_to_id: dict[str, int] = {}
    id_l = np.empty(n, dtype=np.int32)
    id_v = np.empty(n, dtype=np.int32)
    for i in range(n):
        if locales[i] not in team_to_id:
            team_to_id[locales[i]] = len(team_to_id)
        if visitas[i] not in team_to_id:
            team_to_id[visitas[i]] = len(team_to_id)
        id_l[i] = team_to_id[locales[i]]
        id_v[i] = team_to_id[visitas[i]]

    # Ventanas mensuales estrictamente causales (refit usando solo partidos previos al bloque)
    periodos = df["fecha"].dt.to_period("M").to_numpy()
    cambios = np.flatnonzero(periodos[1:] != periodos[:-1]) + 1
    inicios = np.concatenate([[0], cambios])
    fines = np.concatenate([cambios, [n]])

    prev_x = None
    prev_nt = 0
    for ini, fin in zip(inicios, fines):
        if ini < 250:
            continue
        t_ref = fechas_d[ini]
        sl = slice(0, ini)
        ih = id_l[sl]
        ia = id_v[sl]
        gh = gl_fit[sl]
        ga = gv_fit[sl]
        w = np.exp(-xi * (t_ref - fechas_d[sl]) / 365.25)
        n_t = int(max(ih.max(), ia.max())) + 1

        # Prior de piso para debutantes / pocos partidos (si esta activo)
        cnt_t = np.bincount(ih, minlength=n_t) + np.bincount(ia, minlength=n_t)
        x0 = np.zeros(2 * n_t + 2, dtype=np.float64)
        if prev_x is not None:
            x0[0] = prev_x[0]
            x0[1] = prev_x[1]
            x0[2 : 2 + prev_nt] = prev_x[2 : 2 + prev_nt]
            x0[2 + n_t : 2 + n_t + prev_nt] = prev_x[2 + prev_nt : 2 + 2 * prev_nt]
        else:
            x0[0] = math.log(max(0.5, float(np.average(ga, weights=w))))
            x0[1] = math.log(max(0.5, float(np.average(gh, weights=w)))) - x0[0]

        def loss_and_grad(x: np.ndarray):
            mu = x[0]
            hfa = x[1]
            atk = x[2 : 2 + n_t]
            dfn = x[2 + n_t : 2 + 2 * n_t]
            eta_h = np.clip(mu + hfa + atk[ih] + dfn[ia], -3.0, 2.5)
            eta_a = np.clip(mu + atk[ia] + dfn[ih], -3.0, 2.5)
            lh = np.exp(eta_h)
            la = np.exp(eta_a)
            loss = float(np.sum(w * (lh - gh * eta_h + la - ga * eta_a)))
            loss += 0.5 * l2 * float(np.sum(atk * atk) + np.sum(dfn * dfn))
            eh = w * (lh - gh)
            ea = w * (la - ga)
            g = np.empty_like(x)
            g[0] = float(np.sum(eh + ea))
            g[1] = float(np.sum(eh))
            g[2 : 2 + n_t] = np.bincount(ih, weights=eh, minlength=n_t) + np.bincount(ia, weights=ea, minlength=n_t) + l2 * atk
            g[2 + n_t : 2 + 2 * n_t] = np.bincount(ia, weights=eh, minlength=n_t) + np.bincount(ih, weights=ea, minlength=n_t) + l2 * dfn
            return loss, g

        res = minimize(loss_and_grad, x0, jac=True, method="L-BFGS-B", options={"maxiter": 60, "ftol": 1e-8})
        x = res.x
        prev_x = x
        prev_nt = n_t

        mu, hfa = float(x[0]), float(x[1])
        atk = x[2 : 2 + n_t]
        dfn = x[2 + n_t : 2 + 2 * n_t]

        # Ajustar rho en el mismo historial previo (sin fuga)
        lh_tr = np.exp(np.clip(mu + hfa + atk[ih] + dfn[ia], -3.0, 2.5))
        la_tr = np.exp(np.clip(mu + atk[ia] + dfn[ih], -3.0, 2.5))
        rho_val = _fit_rho_dc(gl_raw[sl], gv_raw[sl], lh_tr, la_tr, w)

        est = cnt_t >= 10
        atk_deb = float(np.percentile(atk[est], 12)) if (prior_deb and est.sum() >= 10) else 0.0
        dfn_deb = float(np.percentile(dfn[est], 88)) if (prior_deb and est.sum() >= 10) else 0.0

        for j in range(ini, fin):
            jl, jv = int(id_l[j]), int(id_v[j])
            a_l = float(atk[jl]) if jl < n_t and cnt_t[jl] >= 3 else (atk_deb if prior_deb else 0.0)
            d_l = float(dfn[jl]) if jl < n_t and cnt_t[jl] >= 3 else (dfn_deb if prior_deb else 0.0)
            a_v = float(atk[jv]) if jv < n_t and cnt_t[jv] >= 3 else (atk_deb if prior_deb else 0.0)
            d_v = float(dfn[jv]) if jv < n_t and cnt_t[jv] >= 3 else (dfn_deb if prior_deb else 0.0)
            lam_l_out[j] = float(np.clip(math.exp(mu + hfa + a_l + d_v), 0.15, 4.5))
            lam_v_out[j] = float(np.clip(math.exp(mu + a_v + d_l), 0.15, 4.5))
            rho_out[j] = rho_val

    _MLE_CACHE[key] = (lam_l_out, lam_v_out, rho_out)
    return _MLE_CACHE[key]


def construir_features(df: pd.DataFrame, cfg: dict) -> tuple[pd.DataFrame, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    n = len(df)
    k_elo = float(cfg["k_elo"])
    hfa_elo = float(cfg["hfa_elo"])
    ema_a = float(cfg["ema_alpha"])
    ema_s = min(0.45, ema_a * 2.0)
    ema_l = max(0.03, ema_a * 0.5)
    eta_rate = 0.04
    rate_l2 = 0.005

    use_prom_din = bool(cfg["prom_dinamico"])
    use_mov_log = bool(cfg["elo_margen_log"])
    use_tope = bool(cfg["tope_goles_upd"])
    use_deb = bool(cfg["prior_debutante"])
    use_split = bool(cfg["split_local_visita"])
    use_desc_rel = bool(cfg["descanso_relativo"])
    use_forma_opp = bool(cfg["forma_rival_ponderada"])
    use_mle = bool(cfg["dixon_coles_mle"])
    use_tiros = bool(cfg["stats_tiros_ema"])

    if use_mle:
        mle_lh, mle_la, mle_rho = calcular_dixon_coles_mle_walkforward(
            df, cfg["xi_mle"], cfg["l2_mle"], use_deb, use_tope
        )
    else:
        mle_lh = mle_la = mle_rho = None

    elo = {}
    elo_h = {}
    elo_a = {}
    log_atk = {}
    log_def = {}
    log_atk_h, log_def_h = {}, {}
    log_atk_a, log_def_a = {}, {}
    ema_dg, ema_pts = {}, {}
    ema_dg_s, ema_dg_l = {}, {}
    ema_pts_s, ema_pts_l = {}, {}
    ema_dg_opp, ema_pts_opp = {}, {}
    ema_sh_diff, ema_sot_diff = {}, {}
    jugados = defaultdict(int)
    ultimo_partido = {}

    prom_l = 1.28
    prom_v = 0.95
    prom_alpha = 0.008

    rows_feat = []
    listo_arr = np.zeros(n, dtype=bool)
    dc_lh = np.empty(n, dtype=np.float64)
    dc_la = np.empty(n, dtype=np.float64)
    dc_rho = np.full(n, float(cfg["rho_dc"]), dtype=np.float64)

    def elo_piso_establecidos(fecha):
        est = [
            elo[k] for k in elo
            if jugados.get(k, 0) >= 10
            and k in ultimo_partido
            and (fecha - ultimo_partido[k]).days <= 400
        ]
        if len(est) >= 15:
            return min(est) - 100.0
        return ELO_BASE

    def priors_deb(fecha):
        est_eq = [
            k for k in elo
            if jugados.get(k, 0) >= 10
            and k in ultimo_partido
            and (fecha - ultimo_partido[k]).days <= 400
        ]
        if len(est_eq) < 15:
            return ELO_BASE, 0.0, 0.0, 0.0, 1.3
        e_piso = min(elo[k] for k in est_eq) - 100.0
        a_piso = float(np.percentile([log_atk.get(k, 0.0) for k in est_eq], 12))
        d_piso = float(np.percentile([log_def.get(k, 0.0) for k in est_eq], 88))
        dg_piso = float(np.percentile([ema_dg.get(k, 0.0) for k in est_eq], 12))
        pts_piso = float(np.percentile([ema_pts.get(k, 1.3) for k in est_eq], 12))
        return e_piso, a_piso, d_piso, dg_piso, pts_piso

    def aplicar_pausa(eq, fecha):
        if eq not in ultimo_partido:
            return
        gap = (fecha - ultimo_partido[eq]).days
        if gap <= 45:
            return
        if use_deb and gap > 250:
            # Regreso tras descenso / ausencia larga: anclar mas fuerte hacia piso
            e_p, a_p, d_p, dg_p, pts_p = priors_deb(fecha)
            elo[eq] = elo.get(eq, e_p) * 0.60 + e_p * 0.40
            log_atk[eq] = log_atk.get(eq, a_p) * 0.55 + a_p * 0.45
            log_def[eq] = log_def.get(eq, d_p) * 0.55 + d_p * 0.45
            ema_dg[eq] = ema_dg.get(eq, dg_p) * 0.55 + dg_p * 0.45
            ema_pts[eq] = ema_pts.get(eq, pts_p) * 0.55 + pts_p * 0.45
        else:
            elo[eq] = elo.get(eq, ELO_BASE) * 0.92 + ELO_BASE * 0.08
            log_atk[eq] = log_atk.get(eq, 0.0) * 0.85
            log_def[eq] = log_def.get(eq, 0.0) * 0.85

    fechas = df["fecha"].tolist()
    locales = df["equipo_local"].astype(str).tolist()
    visitas = df["equipo_visitante"].astype(str).tolist()
    gls = df["goles_local"].to_numpy(dtype=np.int32)
    gvs = df["goles_visitante"].to_numpy(dtype=np.int32)
    hs_arr = df["hs"].to_numpy(dtype=np.float64)
    as_arr = df["as"].to_numpy(dtype=np.float64)
    hst_arr = df["hst"].to_numpy(dtype=np.float64)
    ast_arr = df["ast"].to_numpy(dtype=np.float64)

    for i in range(n):
        fecha = fechas[i]
        local = locales[i]
        vis = visitas[i]
        gl = int(gls[i])
        gv = int(gvs[i])

        aplicar_pausa(local, fecha)
        aplicar_pausa(vis, fecha)

        if use_deb and (local not in elo or vis not in elo):
            e_p, a_p, d_p, dg_p, pts_p = priors_deb(fecha)
            if local not in elo:
                elo[local] = e_p
                log_atk[local] = a_p
                log_def[local] = d_p
                ema_dg[local] = ema_dg_s[local] = ema_dg_l[local] = dg_p
                ema_pts[local] = ema_pts_s[local] = ema_pts_l[local] = pts_p
            if vis not in elo:
                elo[vis] = e_p
                log_atk[vis] = a_p
                log_def[vis] = d_p
                ema_dg[vis] = ema_dg_s[vis] = ema_dg_l[vis] = dg_p
                ema_pts[vis] = ema_pts_s[vis] = ema_pts_l[vis] = pts_p

        elo_l = elo.get(local, ELO_BASE)
        elo_v = elo.get(vis, ELO_BASE)
        atk_l = log_atk.get(local, 0.0)
        def_l = log_def.get(local, 0.0)
        atk_v = log_atk.get(vis, 0.0)
        def_v = log_def.get(vis, 0.0)

        dg_l = ema_dg.get(local, 0.0)
        dg_v = ema_dg.get(vis, 0.0)
        pts_l_e = ema_pts.get(local, 1.3)
        pts_v_e = ema_pts.get(vis, 1.3)

        mom_dg_l = ema_dg_s.get(local, 0.0) - ema_dg_l.get(local, 0.0)
        mom_dg_v = ema_dg_s.get(vis, 0.0) - ema_dg_l.get(vis, 0.0)
        mom_pts_l = ema_pts_s.get(local, 1.3) - ema_pts_l.get(local, 1.3)
        mom_pts_v = ema_pts_s.get(vis, 1.3) - ema_pts_l.get(vis, 1.3)

        desc_l = max(1, min((fecha - ultimo_partido[local]).days, 30)) if local in ultimo_partido else 7
        desc_v = max(1, min((fecha - ultimo_partido[vis]).days, 30)) if vis in ultimo_partido else 7

        lam_l_inc = float(np.clip(prom_l * math.exp(atk_l + def_v), 0.2, 4.5))
        lam_v_inc = float(np.clip(prom_v * math.exp(atk_v + def_l), 0.2, 4.5))

        if use_mle:
            dc_lh[i] = mle_lh[i]
            dc_la[i] = mle_la[i]
            dc_rho[i] = mle_rho[i]
            lam_feat_l, lam_feat_v = mle_lh[i], mle_la[i]
        else:
            dc_lh[i] = lam_l_inc
            dc_la[i] = lam_v_inc
            lam_feat_l, lam_feat_v = lam_l_inc, lam_v_inc

        listo_arr[i] = (jugados[local] >= MIN_JUGADOS_LISTO and jugados[vis] >= MIN_JUGADOS_LISTO)

        rec = {
            "elo_diff": (elo_l + hfa_elo) - elo_v,
            "elo_l": elo_l,
            "elo_v": elo_v,
            "lam_diff": math.log(max(0.15, lam_feat_l)) - math.log(max(0.15, lam_feat_v)),
            "lam_tot": lam_feat_l + lam_feat_v,
            "atk_def_l": atk_l - def_v,
            "atk_def_v": atk_v - def_l,
            "dg_diff": dg_l - dg_v,
            "pts_diff": pts_l_e - pts_v_e,
            "mom_dg_diff": mom_dg_l - mom_dg_v,
            "mom_pts_diff": mom_pts_l - mom_pts_v,
        }
        if use_desc_rel:
            rec["log_desc_diff"] = math.log1p(desc_l) - math.log1p(desc_v)
            rec["corto_l"] = 1.0 if desc_l <= 4 else 0.0
            rec["corto_v"] = 1.0 if desc_v <= 4 else 0.0
        else:
            rec["desc_l"] = float(desc_l)
            rec["desc_v"] = float(desc_v)

        if use_split:
            # Shrinkage hacia rating global
            rec["elo_ha_edge"] = elo_h.get(local, 0.0) - elo_a.get(vis, 0.0)
            rec["atk_ha_diff"] = (log_atk_h.get(local, atk_l) - atk_l) - (log_atk_a.get(vis, atk_v) - atk_v)
            rec["def_ha_diff"] = (log_def_a.get(vis, def_v) - def_v) - (log_def_h.get(local, def_l) - def_l)

        if use_forma_opp:
            rec["ema_dg_opp_diff"] = ema_dg_opp.get(local, 0.0) - ema_dg_opp.get(vis, 0.0)
            rec["ema_pts_opp_diff"] = ema_pts_opp.get(local, 1.3) - ema_pts_opp.get(vis, 1.3)

        if use_tiros:
            rec["sh_diff"] = ema_sh_diff.get(local, 0.0) - ema_sh_diff.get(vis, 0.0)
            rec["sot_diff"] = ema_sot_diff.get(local, 0.0) - ema_sot_diff.get(vis, 0.0)

        rows_feat.append(rec)

        # ---- UPDATES POST-PARTIDO (100% causal) ----
        if gl > gv:
            res_l, pts_l, pts_v = 1.0, 3.0, 0.0
        elif gl == gv:
            res_l, pts_l, pts_v = 0.5, 1.0, 1.0
        else:
            res_l, pts_l, pts_v = 0.0, 0.0, 3.0

        exp_l = 1.0 / (1.0 + 10.0 ** ((elo_v - (elo_l + hfa_elo)) / 400.0))
        if use_mov_log and gl != gv:
            adg = abs(gl - gv)
            w_diff = (elo_l + hfa_elo - elo_v) if gl > gv else (elo_v - (elo_l + hfa_elo))
            w_diff = max(-400.0, w_diff)
            mov_mult = (math.log1p(adg) / math.log(2.0)) * (2.2 / ((w_diff * 0.001) + 2.2))
            mov_mult = max(0.75, min(2.5, mov_mult))
        else:
            mov_mult = 1.0

        delta_elo = k_elo * mov_mult * (res_l - exp_l)
        elo[local] = elo_l + delta_elo
        elo[vis] = elo_v - delta_elo

        if use_split:
            elo_h[local] = elo_h.get(local, 0.0) * 0.90 + 0.10 * (delta_elo * 0.5)
            elo_a[vis] = elo_a.get(vis, 0.0) * 0.90 - 0.10 * (delta_elo * 0.5)

        gl_u = min(gl, 4) if use_tope else gl
        gv_u = min(gv, 4) if use_tope else gv
        dg_l_raw = float(gl - gv)
        dg_l_u = max(-3.0, min(3.0, dg_l_raw)) if use_tope else dg_l_raw
        dg_v_u = -dg_l_u

        err_l = gl_u - lam_l_inc
        err_v = gv_u - lam_v_inc
        log_atk[local] = float(np.clip((1.0 - rate_l2) * atk_l + eta_rate * err_l, -1.2, 1.2))
        log_def[vis] = float(np.clip((1.0 - rate_l2) * def_v + eta_rate * err_l, -1.2, 1.2))
        log_atk[vis] = float(np.clip((1.0 - rate_l2) * atk_v + eta_rate * err_v, -1.2, 1.2))
        log_def[local] = float(np.clip((1.0 - rate_l2) * def_l + eta_rate * err_v, -1.2, 1.2))

        if use_split:
            eta_s = 0.03
            log_atk_h[local] = float(np.clip(log_atk_h.get(local, atk_l) * 0.97 + eta_s * err_l, -1.2, 1.2))
            log_def_h[local] = float(np.clip(log_def_h.get(local, def_l) * 0.97 + eta_s * err_v, -1.2, 1.2))
            log_atk_a[vis] = float(np.clip(log_atk_a.get(vis, atk_v) * 0.97 + eta_s * err_v, -1.2, 1.2))
            log_def_a[vis] = float(np.clip(log_def_a.get(vis, def_v) * 0.97 + eta_s * err_l, -1.2, 1.2))

        ema_dg[local] = (1.0 - ema_a) * dg_l + ema_a * dg_l_u
        ema_dg[vis] = (1.0 - ema_a) * dg_v + ema_a * dg_v_u
        ema_pts[local] = (1.0 - ema_a) * pts_l_e + ema_a * pts_l
        ema_pts[vis] = (1.0 - ema_a) * pts_v_e + ema_a * pts_v

        ema_dg_s[local] = (1.0 - ema_s) * ema_dg_s.get(local, 0.0) + ema_s * dg_l_u
        ema_dg_s[vis] = (1.0 - ema_s) * ema_dg_s.get(vis, 0.0) + ema_s * dg_v_u
        ema_dg_l[local] = (1.0 - ema_l) * ema_dg_l.get(local, 0.0) + ema_l * dg_l_u
        ema_dg_l[vis] = (1.0 - ema_l) * ema_dg_l.get(vis, 0.0) + ema_l * dg_v_u

        ema_pts_s[local] = (1.0 - ema_s) * ema_pts_s.get(local, 1.3) + ema_s * pts_l
        ema_pts_s[vis] = (1.0 - ema_s) * ema_pts_s.get(vis, 1.3) + ema_s * pts_v
        ema_pts_l[local] = (1.0 - ema_l) * ema_pts_l.get(local, 1.3) + ema_l * pts_l
        ema_pts_l[vis] = (1.0 - ema_l) * ema_pts_l.get(vis, 1.3) + ema_l * pts_v

        if use_forma_opp:
            pts_adj_l = float(np.clip(pts_l + (elo_v - ELO_BASE) / 600.0, 0.0, 3.5))
            pts_adj_v = float(np.clip(pts_v + (elo_l - ELO_BASE) / 600.0, 0.0, 3.5))
            dg_adj_l = dg_l_u + (elo_v - ELO_BASE) / 400.0
            dg_adj_v = dg_v_u + (elo_l - ELO_BASE) / 400.0
            ema_pts_opp[local] = (1.0 - ema_a) * ema_pts_opp.get(local, 1.3) + ema_a * pts_adj_l
            ema_pts_opp[vis] = (1.0 - ema_a) * ema_pts_opp.get(vis, 1.3) + ema_a * pts_adj_v
            ema_dg_opp[local] = (1.0 - ema_a) * ema_dg_opp.get(local, 0.0) + ema_a * dg_adj_l
            ema_dg_opp[vis] = (1.0 - ema_a) * ema_dg_opp.get(vis, 0.0) + ema_a * dg_adj_v

        if use_tiros:
            if np.isfinite(hs_arr[i]) and np.isfinite(as_arr[i]):
                d_sh = max(-15.0, min(15.0, hs_arr[i] - as_arr[i]))
                ema_sh_diff[local] = (1.0 - ema_a) * ema_sh_diff.get(local, 0.0) + ema_a * d_sh
                ema_sh_diff[vis] = (1.0 - ema_a) * ema_sh_diff.get(vis, 0.0) - ema_a * d_sh
            if np.isfinite(hst_arr[i]) and np.isfinite(ast_arr[i]):
                d_sot = max(-8.0, min(8.0, hst_arr[i] - ast_arr[i]))
                ema_sot_diff[local] = (1.0 - ema_a) * ema_sot_diff.get(local, 0.0) + ema_a * d_sot
                ema_sot_diff[vis] = (1.0 - ema_a) * ema_sot_diff.get(vis, 0.0) - ema_a * d_sot

        if use_prom_din:
            prom_l = (1.0 - prom_alpha) * prom_l + prom_alpha * gl_u
            prom_v = (1.0 - prom_alpha) * prom_v + prom_alpha * gv_u

        jugados[local] += 1
        jugados[vis] += 1
        ultimo_partido[local] = fecha
        ultimo_partido[vis] = fecha

    return pd.DataFrame(rows_feat), listo_arr, dc_lh, dc_la, dc_rho


def evaluar_walkforward(
    df: pd.DataFrame,
    cfg: dict,
    anios_eval: list[int],
    incluir_odds_feature: bool = False,
) -> dict:
    X_df, listo, dc_lh, dc_la, dc_rho = construir_features(df, cfg)
    if incluir_odds_feature:
        mkt_mat = df[["p_mkt_v", "p_mkt_e", "p_mkt_l"]].to_numpy(dtype=np.float64)
        mask_ok_odds = np.all(np.isfinite(mkt_mat), axis=1)
        log_mkt = np.log(np.clip(mkt_mat, 1e-4, 1.0))
        X_df = X_df.copy()
        X_df["log_mkt_v"] = np.where(mask_ok_odds, log_mkt[:, 0], 0.0)
        X_df["log_mkt_e"] = np.where(mask_ok_odds, log_mkt[:, 1], 0.0)
        X_df["log_mkt_l"] = np.where(mask_ok_odds, log_mkt[:, 2], 0.0)
        X_df["has_mkt"] = mask_ok_odds.astype(np.float64)

    X_all = X_df.to_numpy(dtype=np.float64)
    y_all = df["target"].to_numpy(dtype=np.int32)
    years = df["fecha"].dt.year.to_numpy(dtype=np.int32)

    all_y, all_p = [], []
    por_anio = {}
    pesos_dc_usados = []
    temps_usados = []
    biases_usados = []

    for yr in anios_eval:
        tr_idx = np.flatnonzero(listo & (years < yr))
        te_idx = np.flatnonzero(years == yr)
        if incluir_odds_feature:
            tr_idx = np.flatnonzero(listo & (years < yr) & np.all(np.isfinite(df[["p_mkt_v", "p_mkt_e", "p_mkt_l"]].to_numpy()), axis=1))
            te_idx = np.flatnonzero((years == yr) & np.all(np.isfinite(df[["p_mkt_v", "p_mkt_e", "p_mkt_l"]].to_numpy()), axis=1))
        if len(tr_idx) < 300 or len(te_idx) < 30:
            continue

        # Split interno cronologico para elegir pesos y calibracion sin fuga hacia yr
        corte = int(len(tr_idx) * 0.75)
        sub_tr, sub_va = tr_idx[:corte], tr_idx[corte:]

        def probs_dc_slice(idxs):
            if cfg["dixon_coles_mle"]:
                # Agrupar por rho redondeado (rapido y exacto)
                rhos = np.round(dc_rho[idxs], 3)
                out = np.empty((len(idxs), 3), dtype=np.float64)
                for r_val in np.unique(rhos):
                    m = rhos == r_val
                    out[m] = probs_dc_matrix(dc_lh[idxs[m]], dc_la[idxs[m]], float(r_val))
                return out
            return probs_dc_matrix(dc_lh[idxs], dc_la[idxs], float(cfg["rho_dc"]))

        p_dc_va = probs_dc_slice(sub_va)
        p_dc_te = probs_dc_slice(te_idx)

        lr_sub = make_pipeline(
            StandardScaler(),
            LogisticRegression(C=float(cfg["lr_C"]), max_iter=500),
        )
        lr_sub.fit(X_all[sub_tr], y_all[sub_tr])
        p_lr_va = lr_sub.predict_proba(X_all[sub_va])

        # Blend opcional con HistGradientBoosting regularizado
        w_hgb = 0.0
        if cfg["blend_hgb"]:
            hgb_sub = HistGradientBoostingClassifier(
                max_depth=3,
                max_iter=120,
                learning_rate=0.04,
                min_samples_leaf=80,
                l2_regularization=5.0,
                random_state=42,
            )
            hgb_sub.fit(X_all[sub_tr], y_all[sub_tr])
            p_hgb_va = hgb_sub.predict_proba(X_all[sub_va])
            mejor_wh, mejor_llh = 0.0, log_loss(y_all[sub_va], p_lr_va, labels=[0, 1, 2])
            for cand_wh in (0.10, 0.20, 0.30, 0.40):
                pb = (1.0 - cand_wh) * p_lr_va + cand_wh * p_hgb_va
                ll_c = log_loss(y_all[sub_va], pb, labels=[0, 1, 2])
                if ll_c < mejor_llh:
                    mejor_llh = ll_c
                    mejor_wh = cand_wh
            w_hgb = mejor_wh
            p_ml_va = (1.0 - w_hgb) * p_lr_va + w_hgb * p_hgb_va
        else:
            p_ml_va = p_lr_va

        # Elegir peso de Dixon-Coles en sub_va
        if cfg["peso_dc_mode"] == "auto":
            mejor_wdc, mejor_ll = 0.0, 99.0
            for cand_w in (0.0, 0.15, 0.30, 0.45, 0.60, 0.75, 0.90, 1.0):
                pb = (1.0 - cand_w) * p_ml_va + cand_w * p_dc_va
                ll_c = log_loss(y_all[sub_va], np.clip(pb, 1e-6, 1.0), labels=[0, 1, 2])
                if ll_c < mejor_ll:
                    mejor_ll = ll_c
                    mejor_wdc = cand_w
            w_dc = mejor_wdc
        else:
            w_dc = float(cfg["peso_dc_mode"])

        p_blend_va = (1.0 - w_dc) * p_ml_va + w_dc * p_dc_va

        # Calibracion post-hoc (fit estricto en sub_va)
        temp_val = 1.0
        bias_val = 0.0
        if cfg["calibracion_temp"]:
            def obj_t(t):
                return log_loss(y_all[sub_va], aplicar_temp_y_empate(p_blend_va, t, 0.0), labels=[0, 1, 2])
            res_t = minimize_scalar(obj_t, bounds=(0.6, 1.8), method="bounded")
            if res_t.success:
                temp_val = float(res_t.x)
        if cfg["calibracion_empate"]:
            def obj_b(b):
                return log_loss(y_all[sub_va], aplicar_temp_y_empate(p_blend_va, temp_val, b), labels=[0, 1, 2])
            res_b = minimize_scalar(obj_b, bounds=(-0.45, 0.45), method="bounded")
            if res_b.success:
                bias_val = float(res_b.x)

        # Reentrenar en 100% del pasado para predecir yr
        lr_full = make_pipeline(
            StandardScaler(),
            LogisticRegression(C=float(cfg["lr_C"]), max_iter=500),
        )
        lr_full.fit(X_all[tr_idx], y_all[tr_idx])
        p_ml_te = lr_full.predict_proba(X_all[te_idx])
        if cfg["blend_hgb"] and w_hgb > 0.0:
            hgb_full = HistGradientBoostingClassifier(
                max_depth=3,
                max_iter=120,
                learning_rate=0.04,
                min_samples_leaf=80,
                l2_regularization=5.0,
                random_state=42,
            )
            hgb_full.fit(X_all[tr_idx], y_all[tr_idx])
            p_ml_te = (1.0 - w_hgb) * p_ml_te + w_hgb * hgb_full.predict_proba(X_all[te_idx])

        p_te = (1.0 - w_dc) * p_ml_te + w_dc * p_dc_te
        if cfg["calibracion_temp"] or cfg["calibracion_empate"]:
            p_te = aplicar_temp_y_empate(p_te, temp_val, bias_val)

        ll_y, rps_y, acc_y = metricas(y_all[te_idx], p_te)
        por_anio[int(yr)] = {"n": int(len(te_idx)), "ll": ll_y, "rps": rps_y, "acc": acc_y}
        all_y.append(y_all[te_idx])
        all_p.append(p_te)
        pesos_dc_usados.append(w_dc)
        temps_usados.append(temp_val)
        biases_usados.append(bias_val)

    y_cat = np.concatenate(all_y)
    p_cat = np.concatenate(all_p)
    ll, rps, acc = metricas(y_cat, p_cat)
    return {
        "n": int(len(y_cat)),
        "ll": ll,
        "rps": rps,
        "acc": acc,
        "por_anio": por_anio,
        "peso_dc_medio": float(np.mean(pesos_dc_usados)) if pesos_dc_usados else 0.0,
        "temp_media": float(np.mean(temps_usados)) if temps_usados else 1.0,
        "bias_empate_medio": float(np.mean(biases_usados)) if biases_usados else 0.0,
        "features": list(X_df.columns),
        "y": y_cat,
        "p": p_cat,
    }


def folds_mejorados(res_cand: dict, res_base: dict) -> tuple[int, int]:
    mej, tot = 0, 0
    for yr, mc in res_cand["por_anio"].items():
        if yr in res_base["por_anio"]:
            tot += 1
            if mc["ll"] < res_base["por_anio"][yr]["ll"]:
                mej += 1
    return mej, tot


def main():
    t0 = time.time()
    df, info_raw = cargar_datos_con_raw()
    print("=== INSPECCION DE DATOS ===")
    print(f"partidos_arg.csv: {len(df)} partidos ({df['fecha'].min().date()} -> {df['fecha'].max().date()})")
    if info_raw["existe"]:
        print(f"raw_arg.csv: {len(info_raw['columnas'])} columnas -> {info_raw['columnas']}")
        print(f"Cuotas detectadas: {info_raw['odds_usadas']} (cobertura total: {info_raw['odds_cobertura_total']*100:.1f}%)")
        print(f"Remates/Tiros (HS/AS): {'SI' if info_raw['tiros_disponibles'] else 'NO'} (cobertura: {info_raw['tiros_cobertura_total']*100:.1f}%)")
    else:
        print("raw_arg.csv: NO ENCONTRADO")

    conteo = df["fecha"].dt.year.value_counts().sort_index()
    anios_validos = [int(y) for y, c in conteo.items() if c >= 120]
    if len(anios_validos) < 4:
        raise SystemExit(f"ERROR: pocos anos validos para walk-forward: {anios_validos}")
    holdout_year = anios_validos[-1]
    cv_years = anios_validos[-6:-1] if len(anios_validos) >= 6 else anios_validos[-4:-1]
    print(f"\nWalk-forward CV (seleccion y poda): {cv_years}")
    print(f"Holdout intacto (prueba final):     [{holdout_year}]\n")

    cfg_base = {
        "prom_dinamico": False,
        "elo_margen_log": False,
        "tope_goles_upd": False,
        "prior_debutante": False,
        "dixon_coles_mle": False,
        "split_local_visita": False,
        "descanso_relativo": False,
        "forma_rival_ponderada": False,
        "stats_tiros_ema": False,
        "blend_hgb": False,
        "calibracion_temp": False,
        "calibracion_empate": False,
        "k_elo": 20.0,
        "hfa_elo": 60.0,
        "lr_C": 0.3,
        "ema_alpha": 0.12,
        "rho_dc": -0.08,
        "xi_mle": 0.45,
        "l2_mle": 3.0,
        "peso_dc_mode": "auto",
    }

    res_base_cv = evaluar_walkforward(df, cfg_base, cv_years)
    print(
        f"BASELINE CV ({cv_years[0]}-{cv_years[-1]}, n={res_base_cv['n']}): "
        f"LogLoss={res_base_cv['ll']:.5f} | RPS={res_base_cv['rps']:.5f} | Acc={res_base_cv['acc']*100:.2f}% "
        f"(peso_dc={res_base_cv['peso_dc_medio']:.2f})"
    )

    candidatas = [
        ("prom_dinamico", "Promedio goles dinamico (en vez de 1.28/0.95)"),
        ("elo_margen_log", "Elo margen de goles amortiguado (log)"),
        ("tope_goles_upd", "Tope goleadas en updates (DG<=3, goles<=4)"),
        ("prior_debutante", "Prior coherente debutante (Elo -100 + atk/def piso)"),
        ("dixon_coles_mle", "Dixon-Coles MLE conjunto con time-decay + rho auto"),
        ("split_local_visita", "Split ataque/defensa/Elo local vs visitante"),
        ("descanso_relativo", "Descanso relativo log + congestion <=4d"),
        ("forma_rival_ponderada", "Forma EMA ponderada por Elo rival"),
    ]
    if info_raw["tiros_disponibles"]:
        candidatas.append(("stats_tiros_ema", "EMA de remates y tiros al arco previos"))
    candidatas.extend([
        ("blend_hgb", "Mezcla con HistGradientBoosting regularizado"),
        ("calibracion_temp", "Calibracion de temperatura (T)"),
        ("calibracion_empate", "Calibracion de sesgo de empate"),
    ])

    # 1. SELECCION HACIA ADELANTE (greedy): deja lo que sube, saca lo que baja
    print("\n=== FASE 1: PRUEBA INDIVIDUAL Y SELECCION (FORWARD) ===")
    cfg_act = copy.deepcopy(cfg_base)
    res_act = res_base_cv
    historial_ablacion = []

    for clave, desc in candidatas:
        cfg_try = copy.deepcopy(cfg_act)
        cfg_try[clave] = True
        res_try = evaluar_walkforward(df, cfg_try, cv_years)
        d_ll = res_try["ll"] - res_act["ll"]
        d_rps = res_try["rps"] - res_act["rps"]
        mej_f, tot_f = folds_mejorados(res_try, res_act)
        dejar = (d_ll < -MIN_MEJORA_LL) and (d_rps <= MAX_EMPEORA_RPS)
        estado = "DEJAR" if dejar else "SACAR"
        print(
            f"  [{estado}] {clave:<22} | LL={res_try['ll']:.5f} ({d_ll:+.5f}) "
            f"| RPS={res_try['rps']:.5f} ({d_rps:+.5f}) | folds {mej_f}/{tot_f} | {desc}"
        )
        historial_ablacion.append({
            "fase": "forward",
            "cambio": clave,
            "descripcion": desc,
            "decision": estado,
            "ll": round(res_try["ll"], 6),
            "delta_ll": round(d_ll, 6),
            "rps": round(res_try["rps"], 6),
            "delta_rps": round(d_rps, 6),
            "acc": round(res_try["acc"], 6),
            "folds_mejorados": f"{mej_f}/{tot_f}",
        })
        if dejar:
            cfg_act = cfg_try
            res_act = res_try

    # 2. AJUSTE DE HIPERPARAMETROS (solo deja lo que mejora el CV LogLoss)
    print("\n=== FASE 2: TUNING DE HIPERPARAMETROS ===")
    grillas = [
        ("k_elo", [14.0, 18.0, 20.0, 24.0, 28.0]),
        ("hfa_elo", [45.0, 60.0, 75.0, 90.0]),
        ("ema_alpha", [0.07, 0.12, 0.18]),
        ("lr_C", [0.03, 0.1, 0.3, 1.0, 3.0]),
        ("peso_dc_mode", ["auto", 0.0, 0.25, 0.45, 0.65, 0.85, 1.0]),
    ]
    if cfg_act["dixon_coles_mle"]:
        grillas.extend([
            ("xi_mle", [0.20, 0.45, 0.75, 1.15]),
            ("l2_mle", [1.0, 3.0, 6.0, 10.0]),
        ])
    else:
        grillas.append(("rho_dc", [-0.14, -0.10, -0.08, -0.04, 0.0]))

    for param, valores in grillas:
        mejor_val = cfg_act[param]
        mejor_res = res_act
        for v in valores:
            if v == cfg_act[param]:
                continue
            cfg_try = copy.deepcopy(cfg_act)
            cfg_try[param] = v
            res_try = evaluar_walkforward(df, cfg_try, cv_years)
            if (res_try["ll"] < mejor_res["ll"] - 0.00010) and (res_try["rps"] <= mejor_res["rps"] + MAX_EMPEORA_RPS):
                mejor_val = v
                mejor_res = res_try
        if mejor_val != cfg_act[param]:
            d_ll = mejor_res["ll"] - res_act["ll"]
            print(f"  [CAMBIO] {param:<14}: {cfg_act[param]} -> {mejor_val} (LL={mejor_res['ll']:.5f}, {d_ll:+.5f})")
            historial_ablacion.append({
                "fase": "tuning",
                "cambio": f"{param}={mejor_val}",
                "descripcion": f"{cfg_act[param]} -> {mejor_val}",
                "decision": "DEJAR",
                "ll": round(mejor_res["ll"], 6),
                "delta_ll": round(d_ll, 6),
                "rps": round(mejor_res["rps"], 6),
            })
            cfg_act[param] = mejor_val
            res_act = mejor_res
        else:
            print(f"  [IGUAL]  {param:<14}: se mantiene {cfg_act[param]}")

    # 3. PODA HACIA ATRAS (BACKWARD PRUNING): saca cualquier feature que ya no aporte
    print("\n=== FASE 3: PODA HACIA ATRAS (BACKWARD PRUNING) ===")
    claves_bool = [c[0] for c in candidatas]
    hubo_poda = True
    poda_total = []
    while hubo_poda:
        hubo_poda = False
        activas = [k for k in claves_bool if cfg_act.get(k)]
        for k in activas:
            cfg_try = copy.deepcopy(cfg_act)
            cfg_try[k] = False
            res_try = evaluar_walkforward(df, cfg_try, cv_years)
            d_ll_sin = res_try["ll"] - res_act["ll"]
            if d_ll_sin <= TOL_PODA:
                print(f"  [PODAR] {k:<22} -> sin ella LL={res_try['ll']:.5f} ({d_ll_sin:+.5f}) -> SE SACA")
                historial_ablacion.append({
                    "fase": "poda",
                    "cambio": k,
                    "descripcion": "No aporta mejora neta combinada",
                    "decision": "SACAR",
                    "ll": round(res_try["ll"], 6),
                    "delta_ll": round(d_ll_sin, 6),
                })
                poda_total.append(k)
                cfg_act = cfg_try
                res_act = res_try
                hubo_poda = True
                break
    if not poda_total:
        print("  (Ninguna mejora activa empeoro ni sobro en la combinacion final.)")

    # 4. EVALUACION FINAL EN HOLDOUT INTACTO (ej. 2026)
    res_base_ho = evaluar_walkforward(df, cfg_base, [holdout_year])
    res_win_ho = evaluar_walkforward(df, cfg_act, [holdout_year])

    kept = [k for k in claves_bool if cfg_act.get(k)]
    dropped = [k for k in claves_bool if not cfg_act.get(k)]

    print("\n=== RESUMEN FINAL (MODELO PURO) ===")
    print(f"DEJADAS ({len(kept)}):   {kept}")
    print(f"SACADAS ({len(dropped)}): {dropped}")
    print(f"Params ganadores: k_elo={cfg_act['k_elo']}, hfa_elo={cfg_act['hfa_elo']}, "
          f"ema_alpha={cfg_act['ema_alpha']}, lr_C={cfg_act['lr_C']}, "
          f"peso_dc={cfg_act['peso_dc_mode']} (medio={res_act['peso_dc_medio']:.2f}), "
          f"rho_dc={cfg_act['rho_dc']}, xi_mle={cfg_act['xi_mle']}, l2_mle={cfg_act['l2_mle']}")
    print(f"\n  CV ({cv_years[0]}-{cv_years[-1]}, n={res_act['n']}):")
    print(f"    Baseline -> LL={res_base_cv['ll']:.5f} | RPS={res_base_cv['rps']:.5f} | Acc={res_base_cv['acc']*100:.2f}%")
    print(f"    Ganador  -> LL={res_act['ll']:.5f} ({res_act['ll']-res_base_cv['ll']:+.5f}) | "
          f"RPS={res_act['rps']:.5f} ({res_act['rps']-res_base_cv['rps']:+.5f}) | Acc={res_act['acc']*100:.2f}%")
    print(f"\n  HOLDOUT INTACTO ({holdout_year}, n={res_win_ho['n']}):")
    print(f"    Baseline -> LL={res_base_ho['ll']:.5f} | RPS={res_base_ho['rps']:.5f} | Acc={res_base_ho['acc']*100:.2f}%")
    print(f"    Ganador  -> LL={res_win_ho['ll']:.5f} ({res_win_ho['ll']-res_base_ho['ll']:+.5f}) | "
          f"RPS={res_win_ho['rps']:.5f} ({res_win_ho['rps']-res_base_ho['rps']:+.5f}) | Acc={res_win_ho['acc']*100:.2f}%")

    # Comparativa contra mercado (si raw_arg.csv trae cuotas)
    res_mercado = None
    if info_raw["odds_cobertura_total"] >= 0.40:
        mkt_cols = ["p_mkt_v", "p_mkt_e", "p_mkt_l"]
        m_ho = (df["fecha"].dt.year == holdout_year) & df[mkt_cols].notna().all(axis=1)
        if m_ho.sum() >= 50:
            p_mkt_ho = df.loc[m_ho, mkt_cols].to_numpy(dtype=np.float64)
            y_mkt_ho = df.loc[m_ho, "target"].to_numpy(dtype=np.int32)
            ll_m, rps_m, acc_m = metricas(y_mkt_ho, p_mkt_ho)
            res_hyb_ho = evaluar_walkforward(df, cfg_act, [holdout_year], incluir_odds_feature=True)
            print(f"\n=== BENCHMARK MERCADO ({holdout_year}, n={int(m_ho.sum())}) ===")
            print(f"    Cuotas mercado (de-vig) -> LL={ll_m:.5f} | RPS={rps_m:.5f} | Acc={acc_m*100:.2f}%")
            print(f"    Ganador + Cuotas (hib.) -> LL={res_hyb_ho['ll']:.5f} | RPS={res_hyb_ho['rps']:.5f} | Acc={res_hyb_ho['acc']*100:.2f}%")
            res_mercado = {
                "n_holdout": int(m_ho.sum()),
                "mercado_ll": round(ll_m, 6),
                "mercado_rps": round(rps_m, 6),
                "mercado_acc": round(acc_m, 6),
                "hibrido_ll": round(res_hyb_ho["ll"], 6),
                "hibrido_rps": round(res_hyb_ho["rps"], 6),
                "hibrido_acc": round(res_hyb_ho["acc"], 6),
            }

    out = {
        "cv_years": cv_years,
        "holdout_year": holdout_year,
        "raw_info": info_raw,
        "dejadas": kept,
        "sacadas": dropped,
        "config_ganadora": cfg_act,
        "baseline_cv": {"n": res_base_cv["n"], "ll": round(res_base_cv["ll"], 6), "rps": round(res_base_cv["rps"], 6), "acc": round(res_base_cv["acc"], 6)},
        "ganador_cv": {"n": res_act["n"], "ll": round(res_act["ll"], 6), "rps": round(res_act["rps"], 6), "acc": round(res_act["acc"], 6), "peso_dc_medio": round(res_act["peso_dc_medio"], 4), "temp_media": round(res_act["temp_media"], 4), "bias_empate_medio": round(res_act["bias_empate_medio"], 4)},
        "baseline_holdout": {"n": res_base_ho["n"], "ll": round(res_base_ho["ll"], 6), "rps": round(res_base_ho["rps"], 6), "acc": round(res_base_ho["acc"], 6)},
        "ganador_holdout": {"n": res_win_ho["n"], "ll": round(res_win_ho["ll"], 6), "rps": round(res_win_ho["rps"], 6), "acc": round(res_win_ho["acc"], 6)},
        "mercado": res_mercado,
        "historial": historial_ablacion,
        "duracion_seg": round(time.time() - t0, 1),
    }
    ARCHIVO_SALIDA.parent.mkdir(parents=True, exist_ok=True)
    ARCHIVO_SALIDA.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\nGuardado reporte y config ganadora en {ARCHIVO_SALIDA} ({out['duracion_seg']}s)")


if __name__ == "__main__":
    main()