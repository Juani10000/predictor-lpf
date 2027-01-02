from collections import defaultdict, deque
import json
import math
import re
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from scipy.optimize import minimize
from scipy.stats import poisson
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, log_loss
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

ARCHIVO_LIMPIO = Path("data/partidos_arg.csv")
ARCHIVO_STATS = Path("data/stats_arg.csv")
CARPETA_MODELS = Path("models")
ARCHIVO_MODELO = CARPETA_MODELS / "modelo_lpf.joblib"
ARCHIVO_ESTADO = CARPETA_MODELS / "estado_equipos.json"

ELO_INICIAL = 1500.0
VENTAJA_LOCAL_ELO = 10.0
HFA_MULT_DC = 1.0
K_ELO = 24.0

# Ganadores confirmados en auto_optimizar.py + grilla conjunta (CV LogLoss 1.07107 -> 1.06198)
XI_MLE = 0.25
L2_MLE = 22.0
XI_MLE_XG = 2.50
L2_MLE_XG = 3.0
RL_USA_XG = True
MIN_STATS_DC_XG = 30
RED_FLOOR_XG = 0.25
ALPHA_EMA_BASE = 0.06
ALPHA_EMA_S = min(0.45, ALPHA_EMA_BASE * 2.0)
ALPHA_EMA_L = max(0.03, ALPHA_EMA_BASE * 0.5)
C_RL = 0.006
PESO_RL = 0.35
PESO_DC = 0.65

# Fallback incremental para primeros partidos (<250) antes del primer bloque MLE
ETA_FALLBACK = 0.04
L2_FALLBACK = 0.005

MAX_GOLES = 8
KS = np.arange(MAX_GOLES + 1)
MASK_LOC = np.tril(np.ones((MAX_GOLES + 1, MAX_GOLES + 1), dtype=bool), k=-1)
MASK_EMP = np.eye(MAX_GOLES + 1, dtype=bool)
MASK_VIS = np.triu(np.ones((MAX_GOLES + 1, MAX_GOLES + 1), dtype=bool), k=1)

H2H_MAX_PARTIDOS = 5
H2H_DECAY = 0.65
H2H_SHRINK = 1.5

# Mismos 16 nombres que consume el simulador interactivo en web/
FEATURES = [
    "elo_diff",
    "lam_l",
    "lam_v",
    "log_lam_diff",
    "ema_dg_diff",
    "ema_pts_diff",
    "mom_dg_diff",
    "mom_pts_diff",
    "desc_log_diff",
    "h2h_gd",
    "elo_abs",
    "viaje_log_v",
    "desc_corto_diff",
    "cong14_diff",
    "lv_dg_diff",
    "novato_diff",
]


ALPHA_LV = 0.12

REGLAS_COORD = [
    (["independiente riv", "indep riv", "rivadavia"], (-32.89, -68.84)),
    (["gimnasia mza", "gimnasia mendoza", "gimnasia y esgrima m"], (-32.89, -68.84)),
    (["gimnasia jujuy", "gimnasia j"], (-24.19, -65.30)),
    (["gimnasia"], (-34.92, -57.95)),
    (["estudiantes rc", "rio cuarto"], (-33.13, -64.35)),
    (["estudiantes caseros", "estudiantes ba"], (-34.60, -58.56)),
    (["estudiantes"], (-34.92, -57.95)),
    (["san martin t"], (-26.82, -65.21)),
    (["san martin s"], (-31.54, -68.54)),
    (["central cordoba"], (-27.79, -64.26)),
    (["rosario central", "newell"], (-32.95, -60.65)),
    (["atletico tucuman", "atl tucuman", "atletico tuc"], (-26.82, -65.21)),
    (["atletico rafaela", "atl rafaela", "rafaela"], (-31.25, -61.49)),
    (["independiente", "racing", "arsenal"], (-34.67, -58.37)),
    (["lanus", "banfield", "temperley"], (-34.74, -58.39)),
    (["quilmes"], (-34.73, -58.25)),
    (["defensa"], (-34.82, -58.29)),
    (["tigre"], (-34.45, -58.54)),
    (["platense"], (-34.54, -58.48)),
    (["chacarita"], (-34.57, -58.54)),
    (["colon", "union"], (-31.63, -60.70)),
    (["talleres", "belgrano", "instituto"], (-31.42, -64.18)),
    (["godoy cruz"], (-32.89, -68.84)),
    (["aldosivi"], (-38.01, -57.55)),
    (["olimpo"], (-38.72, -62.27)),
    (["sarmiento"], (-34.59, -60.95)),
    (["patronato"], (-31.73, -60.53)),
    (["crucero"], (-27.48, -55.83)),
    (["madryn"], (-42.77, -65.04)),
    (["boca", "river", "san lorenzo", "huracan", "velez", "argentinos",
      "barracas", "riestra", "chicago", "all boys", "ferro", "atlanta", "almagro"], (-34.60, -58.43)),
]


def _norm_eq_coord(nombre: str) -> str:
    import unicodedata as _ud
    s = _ud.normalize("NFKD", str(nombre))
    s = "".join(c for c in s if not _ud.combining(c))
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


def coord_equipo(nombre: str) -> tuple[float, float]:
    nm = _norm_eq_coord(nombre)
    for pats, coord in REGLAS_COORD:
        if any(p in nm for p in pats):
            return coord
    return (-34.60, -58.43)


def haversine_km(c1: tuple[float, float], c2: tuple[float, float]) -> float:
    lat1, lon1 = map(math.radians, c1)
    lat2, lon2 = map(math.radians, c2)
    a = math.sin((lat2 - lat1) / 2.0) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2.0) ** 2
    return 6371.0 * 2.0 * math.asin(min(1.0, math.sqrt(a)))


def clave_h2h(eq_a: str, eq_b: str) -> str:
    a, b = str(eq_a), str(eq_b)
    return f"{a}|||{b}" if a < b else f"{b}|||{a}"


def calcular_h2h_gd(
    cruces,
    equipo_local: str,
    decay: float = H2H_DECAY,
    shrink: float = H2H_SHRINK,
    max_p: int = H2H_MAX_PARTIDOS,
) -> float:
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


def probs_dc_batch(lam_l: np.ndarray, lam_v: np.ndarray, rho: float = 0.0) -> np.ndarray:
    pl = poisson.pmf(KS[None, :], lam_l[:, None])
    pv = poisson.pmf(KS[None, :], lam_v[:, None])
    mat = pl[:, :, None] * pv[:, None, :]
    if rho != 0.0:
        mat[:, 0, 0] *= np.maximum(0.05, 1.0 - lam_l * lam_v * rho)
        mat[:, 0, 1] *= np.maximum(0.05, 1.0 + lam_l * rho)
        mat[:, 1, 0] *= np.maximum(0.05, 1.0 + lam_v * rho)
        mat[:, 1, 1] *= np.maximum(0.05, 1.0 - rho)
    mat = np.clip(mat, 0.0, None)
    sums = mat.sum(axis=(1, 2), keepdims=True)
    mat = np.divide(mat, sums, out=mat, where=sums > 0)

    p_loc = mat[:, MASK_LOC].sum(axis=1)
    p_emp = mat[:, MASK_EMP].sum(axis=1)
    p_vis = mat[:, MASK_VIS].sum(axis=1)
    vec = np.stack([p_vis, p_emp, p_loc], axis=1)
    vec = np.clip(vec, 1e-6, 1.0)
    return vec / vec.sum(axis=1, keepdims=True)


def ajustar_rho_dc(lam_l: np.ndarray, lam_v: np.ndarray, y_true: np.ndarray) -> float:
    mejor_rho = 0.0
    mejor_ll = 999.0
    for rho in np.linspace(-0.25, 0.15, 41):
        p = probs_dc_batch(lam_l, lam_v, float(rho))
        ll = log_loss(y_true, p, labels=[0, 1, 2])
        if ll < mejor_ll:
            mejor_ll = ll
            mejor_rho = float(rho)
    return round(mejor_rho, 3)


def calcular_rps(y_true: np.ndarray, probas: np.ndarray) -> float:
    o0 = (y_true == 0).astype(float)
    o2 = (y_true == 2).astype(float)
    return float(np.mean(0.5 * ((probas[:, 0] - o0) ** 2 + (probas[:, 2] - o2) ** 2)))


def evaluar(nombre: str, y_true: np.ndarray, probas: np.ndarray):
    p = np.clip(probas, 1e-6, 1.0)
    p = p / p.sum(axis=1, keepdims=True)
    ll = float(log_loss(y_true, p, labels=[0, 1, 2]))
    rps = calcular_rps(y_true, p)
    acc = float(accuracy_score(y_true, np.argmax(p, axis=1)))
    print(f"{nombre:<24} -> LogLoss: {ll:.4f} | RPS: {rps:.4f} | Acc: {acc:.3f}")
    return ll, rps, acc


def _ajustar_poisson_l2(
    ih: np.ndarray,
    ia: np.ndarray,
    gh: np.ndarray,
    ga: np.ndarray,
    w: np.ndarray,
    n_t: int,
    l2: float,
    x0: np.ndarray,
    maxiter: int = 80,
    a0=None,
    d0=None,
) -> np.ndarray:
    def loss_and_grad(x: np.ndarray):
        mu = x[0]
        hfa = x[1]
        atk = x[2 : 2 + n_t]
        dfn = x[2 + n_t : 2 + 2 * n_t]
        atk_p = atk if a0 is None else (atk - a0)
        dfn_p = dfn if d0 is None else (dfn - d0)
        eta_h = np.clip(mu + hfa + atk[ih] + dfn[ia], -3.0, 2.5)
        eta_a = np.clip(mu + atk[ia] + dfn[ih], -3.0, 2.5)
        lh = np.exp(eta_h)
        la = np.exp(eta_a)
        loss = float(np.sum(w * (lh - gh * eta_h + la - ga * eta_a)))
        loss += 0.5 * l2 * float(np.sum(atk_p * atk_p) + np.sum(dfn_p * dfn_p))
        eh = w * (lh - gh)
        ea = w * (la - ga)
        g = np.empty_like(x)
        g[0] = float(np.sum(eh + ea))
        g[1] = float(np.sum(eh))
        g[2 : 2 + n_t] = (
            np.bincount(ih, weights=eh, minlength=n_t)
            + np.bincount(ia, weights=ea, minlength=n_t)
            + l2 * atk_p
        )
        g[2 + n_t : 2 + 2 * n_t] = (
            np.bincount(ia, weights=eh, minlength=n_t)
            + np.bincount(ih, weights=ea, minlength=n_t)
            + l2 * dfn_p
        )
        return loss, g

    res = minimize(
        loss_and_grad,
        x0,
        jac=True,
        method="L-BFGS-B",
        options={"maxiter": maxiter, "ftol": 1e-8},
    )
    return res.x


def _aplicar_mult_hfa(mu: float, hfa: float, mult: float) -> tuple[float, float]:
    hfa_eff = hfa * mult
    mu_eff = mu + math.log((math.exp(hfa) + 1.0) / (math.exp(hfa_eff) + 1.0))
    return mu_eff, hfa_eff


def calcular_dixon_coles_mle(df: pd.DataFrame, xi: float = XI_MLE, l2: float = L2_MLE):
    """
    Devuelve:
    - lam_l_wf, lam_v_wf, valido_wf: lambdas mensuales 100% causales (solo partidos previos al mes)
    - estado_mle: parametros finales ajustados con el 100% de df para prediccion y dashboard
    """
    n = len(df)
    lam_l_wf = np.full(n, 1.28, dtype=np.float64)
    lam_v_wf = np.full(n, 0.95, dtype=np.float64)
    valido_wf = np.zeros(n, dtype=bool)

    fechas_d = (df["fecha"] - df["fecha"].iloc[0]).dt.days.to_numpy(dtype=np.float64)
    gl_fit = np.minimum(df["goles_local"].to_numpy(dtype=np.float64), 4.0)
    gv_fit = np.minimum(df["goles_visitante"].to_numpy(dtype=np.float64), 4.0)

    locales = df["equipo_local"].astype(str).tolist()
    visitas = df["equipo_visitante"].astype(str).tolist()
    team_to_id = {}
    id_l = np.empty(n, dtype=np.int32)
    id_v = np.empty(n, dtype=np.int32)
    for i in range(n):
        if locales[i] not in team_to_id:
            team_to_id[locales[i]] = len(team_to_id)
        if visitas[i] not in team_to_id:
            team_to_id[visitas[i]] = len(team_to_id)
        id_l[i] = team_to_id[locales[i]]
        id_v[i] = team_to_id[visitas[i]]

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
        ih, ia = id_l[sl], id_v[sl]
        gh, ga = gl_fit[sl], gv_fit[sl]
        w = np.exp(-xi * (t_ref - fechas_d[sl]) / 365.25)
        n_t = int(max(ih.max(), ia.max())) + 1

        x0 = np.zeros(2 * n_t + 2, dtype=np.float64)
        if prev_x is not None:
            x0[0], x0[1] = prev_x[0], prev_x[1]
            x0[2 : 2 + prev_nt] = prev_x[2 : 2 + prev_nt]
            x0[2 + n_t : 2 + n_t + prev_nt] = prev_x[2 + prev_nt : 2 + 2 * prev_nt]
        else:
            x0[0] = math.log(max(0.5, float(np.average(ga, weights=w))))
            x0[1] = math.log(max(0.5, float(np.average(gh, weights=w)))) - x0[0]

        x = _ajustar_poisson_l2(ih, ia, gh, ga, w, n_t, l2, x0)
        prev_x = x
        prev_nt = n_t

        mu, hfa = _aplicar_mult_hfa(float(x[0]), float(x[1]), HFA_MULT_DC)
        atk = x[2 : 2 + n_t]
        dfn = x[2 + n_t : 2 + 2 * n_t]

        cnt_t = np.bincount(ih, minlength=n_t) + np.bincount(ia, minlength=n_t)
        last_day = np.full(n_t, -1e9, dtype=np.float64)
        np.maximum.at(last_day, ih, fechas_d[sl])
        np.maximum.at(last_day, ia, fechas_d[sl])
        est = (cnt_t >= 10) & ((t_ref - last_day) <= 400.0)
        if est.sum() < 10:
            est = cnt_t >= 10
        atk_deb = float(np.percentile(atk[est], 12)) if est.sum() >= 10 else 0.0
        dfn_deb = float(np.percentile(dfn[est], 88)) if est.sum() >= 10 else 0.0

        for j in range(ini, fin):
            jl, jv = int(id_l[j]), int(id_v[j])
            a_l = float(atk[jl]) if (jl < n_t and cnt_t[jl] >= 3) else atk_deb
            d_l = float(dfn[jl]) if (jl < n_t and cnt_t[jl] >= 3) else dfn_deb
            a_v = float(atk[jv]) if (jv < n_t and cnt_t[jv] >= 3) else atk_deb
            d_v = float(dfn[jv]) if (jv < n_t and cnt_t[jv] >= 3) else dfn_deb
            lam_l_wf[j] = float(np.clip(math.exp(mu + hfa + a_l + d_v), 0.15, 4.5))
            lam_v_wf[j] = float(np.clip(math.exp(mu + a_v + d_l), 0.15, 4.5))
            valido_wf[j] = True

    # Ajuste final sobre el 100% de los datos para prediccion y mapa Ataque vs. Defensa
    n_t_all = len(team_to_id)
    t_end = float(fechas_d[-1])
    w_all = np.exp(-xi * (t_end - fechas_d) / 365.25)
    x0_all = np.zeros(2 * n_t_all + 2, dtype=np.float64)
    if prev_x is not None:
        x0_all[0], x0_all[1] = prev_x[0], prev_x[1]
        x0_all[2 : 2 + prev_nt] = prev_x[2 : 2 + prev_nt]
        x0_all[2 + n_t_all : 2 + n_t_all + prev_nt] = prev_x[2 + prev_nt : 2 + 2 * prev_nt]
    else:
        x0_all[0] = math.log(max(0.5, float(np.average(gv_fit, weights=w_all))))
        x0_all[1] = math.log(max(0.5, float(np.average(gl_fit, weights=w_all)))) - x0_all[0]

    x_final = _ajustar_poisson_l2(id_l, id_v, gl_fit, gv_fit, w_all, n_t_all, l2, x0_all)
    mu_f, hfa_f = _aplicar_mult_hfa(float(x_final[0]), float(x_final[1]), HFA_MULT_DC)
    atk_f = x_final[2 : 2 + n_t_all]
    dfn_f = x_final[2 + n_t_all : 2 + 2 * n_t_all]

    id_to_team = {idx: eq for eq, idx in team_to_id.items()}
    estado_mle = {
        "prom_l": float(math.exp(mu_f + hfa_f)),
        "prom_v": float(math.exp(mu_f)),
        "log_atk": {id_to_team[i]: float(atk_f[i]) for i in range(n_t_all)},
        "log_def": {id_to_team[i]: float(dfn_f[i]) for i in range(n_t_all)},
    }
    return lam_l_wf, lam_v_wf, valido_wf, estado_mle


def cargar_xg_alineado(df: pd.DataFrame):
    """Alinea xg_l / xg_v desde data/stats_arg.csv (capa opcional; fallback seguro)."""
    n = len(df)
    xg_l = np.full(n, np.nan, dtype=np.float64)
    xg_v = np.full(n, np.nan, dtype=np.float64)
    if not ARCHIVO_STATS.exists():
        return xg_l, xg_v, 0
    try:
        st = pd.read_csv(ARCHIVO_STATS, encoding="utf-8-sig")
    except Exception as exc:
        print(f"AVISO: no se pudo leer {ARCHIVO_STATS} ({exc}); uso fallback V4 (goles).")
        return xg_l, xg_v, 0
    req = {"fecha", "equipo_local", "equipo_visitante", "xg_l", "xg_v"}
    if st.empty or not req.issubset(st.columns):
        return xg_l, xg_v, 0

    st["fecha_iso"] = pd.to_datetime(st["fecha"], errors="coerce").dt.strftime("%Y-%m-%d")
    st_map = {}
    for rec in st.to_dict("records"):
        f_iso = rec.get("fecha_iso")
        if not isinstance(f_iso, str) or not f_iso:
            continue
        st_map[(f_iso, str(rec["equipo_local"]), str(rec["equipo_visitante"]))] = rec

    fechas_iso = df["fecha"].dt.strftime("%Y-%m-%d").tolist()
    locales = df["equipo_local"].astype(str).tolist()
    visitas = df["equipo_visitante"].astype(str).tolist()
    cruzados = 0
    for i in range(n):
        rec = st_map.get((fechas_iso[i], locales[i], visitas[i]))
        if rec is None:
            continue
        try:
            fl = float(rec.get("xg_l"))
            fv = float(rec.get("xg_v"))
        except (TypeError, ValueError):
            continue
        if math.isfinite(fl) and math.isfinite(fv) and fl >= 0.0 and fv >= 0.0 and (fl + fv) > 0.0:
            xg_l[i] = fl
            xg_v[i] = fv
            cruzados += 1
    return xg_l, xg_v, cruzados



def cargar_stats_roja_alineado(df: pd.DataFrame) -> np.ndarray:
    """Devuelve minuto de la primera roja por partido (90.0 si no hubo)."""
    n = len(df)
    min_roja = np.full(n, 90.0, dtype=np.float64)
    if not ARCHIVO_STATS.exists():
        return min_roja
    try:
        st = pd.read_csv(ARCHIVO_STATS, encoding="utf-8-sig")
    except Exception:
        return min_roja
    req = {"fecha", "equipo_local", "equipo_visitante"}
    if st.empty or not req.issubset(st.columns):
        return min_roja

    st["fecha_iso"] = pd.to_datetime(st["fecha"], errors="coerce").dt.strftime("%Y-%m-%d")
    st_map = {}
    for rec in st.to_dict("records"):
        f_iso = rec.get("fecha_iso")
        if not isinstance(f_iso, str) or not f_iso:
            continue
        st_map[(f_iso, str(rec["equipo_local"]), str(rec["equipo_visitante"]))] = rec

    fechas_iso = df["fecha"].dt.strftime("%Y-%m-%d").tolist()
    locales = df["equipo_local"].astype(str).tolist()
    visitas = df["equipo_visitante"].astype(str).tolist()
    for i in range(n):
        rec = st_map.get((fechas_iso[i], locales[i], visitas[i]))
        if rec is None:
            continue
        try:
            rl = float(rec.get("rojas_l", 0.0))
        except (TypeError, ValueError):
            rl = 0.0
        try:
            rv = float(rec.get("rojas_v", 0.0))
        except (TypeError, ValueError):
            rv = 0.0
        if not math.isfinite(rl):
            rl = 0.0
        if not math.isfinite(rv):
            rv = 0.0
        if rl > 0.0 or rv > 0.0:
            cands = []
            for k in ("min_roja_l", "min_roja_v"):
                try:
                    mv = float(rec.get(k))
                except (TypeError, ValueError):
                    continue
                if math.isfinite(mv) and mv > 0.0:
                    cands.append(min(90.0, mv))
            min_roja[i] = min(cands) if cands else 60.0
    return min_roja


def calcular_dixon_coles_xg_mle(
    df: pd.DataFrame,
    xg_l: np.ndarray,
    xg_v: np.ndarray,
    xi: float = XI_MLE_XG,
    l2: float = L2_MLE_XG,
    min_roja=None,
    xi_prior: float = XI_MLE,
    l2_prior: float = L2_MLE,
):
    """
    V7: Quasi-Poisson causal mensual entrenado solo en partidos con xG escalado al
    promedio real de goles, con prior Bayesiano L2 hacia el MLE de goles del mes
    para evitar encogimiento hacia cero en equipos con poca muestra xG.
    Cuando aun hay menos de MIN_STATS_DC_XG partidos con xG, deja valido_wf=False
    para usar fallback a goles sin fuga temporal.
    """
    n = len(df)
    lam_l_wf = np.full(n, 1.28, dtype=np.float64)
    lam_v_wf = np.full(n, 0.95, dtype=np.float64)
    valido_wf = np.zeros(n, dtype=bool)

    ok_all = np.isfinite(xg_l) & np.isfinite(xg_v)
    if int(ok_all.sum()) < MIN_STATS_DC_XG:
        return lam_l_wf, lam_v_wf, valido_wf, None

    w_red = np.ones(n, dtype=np.float64)
    if min_roja is not None and len(min_roja) == n:
        mr = np.asarray(min_roja, dtype=np.float64)
        w_red = np.where(np.isfinite(mr), np.clip(mr / 90.0, RED_FLOOR_XG, 1.0), 1.0)

    fechas_d = (df["fecha"] - df["fecha"].iloc[0]).dt.days.to_numpy(dtype=np.float64)
    gl_raw = df["goles_local"].to_numpy(dtype=np.float64)
    gv_raw = df["goles_visitante"].to_numpy(dtype=np.float64)

    locales = df["equipo_local"].astype(str).tolist()
    visitas = df["equipo_visitante"].astype(str).tolist()
    team_to_id = {}
    id_l = np.empty(n, dtype=np.int32)
    id_v = np.empty(n, dtype=np.int32)
    for i in range(n):
        if locales[i] not in team_to_id:
            team_to_id[locales[i]] = len(team_to_id)
        if visitas[i] not in team_to_id:
            team_to_id[visitas[i]] = len(team_to_id)
        id_l[i] = team_to_id[locales[i]]
        id_v[i] = team_to_id[visitas[i]]

    periodos = df["fecha"].dt.to_period("M").to_numpy()
    cambios = np.flatnonzero(periodos[1:] != periodos[:-1]) + 1
    inicios = np.concatenate([[0], cambios])
    fines = np.concatenate([cambios, [n]])

    prev_g = None
    prev_nt_g = 0
    prev_x = None
    prev_nt_x = 0
    for ini, fin in zip(inicios, fines):
        if ini < 250:
            continue
        sl = slice(0, ini)
        ok_s = np.isfinite(xg_l[sl]) & np.isfinite(xg_v[sl])
        if int(ok_s.sum()) < MIN_STATS_DC_XG:
            continue
        idx_x = np.flatnonzero(ok_s)
        sum_xg = float(xg_l[idx_x].sum() + xg_v[idx_x].sum())
        if sum_xg <= 0.0:
            continue

        t_ref = fechas_d[ini]
        ih_all, ia_all = id_l[sl], id_v[sl]
        n_t = int(max(ih_all.max(), ia_all.max())) + 1

        # 1) Prior causal de goles hasta ini-1
        wg = np.exp(-xi_prior * (t_ref - fechas_d[sl]) / 365.25)
        x0_g = np.zeros(2 * n_t + 2, dtype=np.float64)
        if prev_g is not None:
            x0_g[0], x0_g[1] = prev_g[0], prev_g[1]
            x0_g[2 : 2 + prev_nt_g] = prev_g[2 : 2 + prev_nt_g]
            x0_g[2 + n_t : 2 + n_t + prev_nt_g] = prev_g[2 + prev_nt_g : 2 + 2 * prev_nt_g]
        else:
            x0_g[0] = math.log(max(0.5, float(np.average(gv_raw[sl], weights=wg))))
            x0_g[1] = math.log(max(0.5, float(np.average(gl_raw[sl], weights=wg)))) - x0_g[0]

        xg_fit = _ajustar_poisson_l2(ih_all, ia_all, gl_raw[sl], gv_raw[sl], wg, n_t, l2_prior, x0_g, maxiter=120)
        prev_g = xg_fit
        prev_nt_g = n_t
        a0 = xg_fit[2 : 2 + n_t]
        d0 = xg_fit[2 + n_t : 2 + 2 * n_t]

        # 2) Fit solo en partidos con xG, prior Bayesiano L2 hacia (a0, d0)
        rat = float(gl_raw[idx_x].sum() + gv_raw[idx_x].sum()) / sum_xg
        ih_x, ia_x = id_l[idx_x], id_v[idx_x]
        gh_x = xg_l[idx_x] * rat
        ga_x = xg_v[idx_x] * rat
        wx = np.exp(-xi * (t_ref - fechas_d[idx_x]) / 365.25) * w_red[idx_x]

        x0_x = np.zeros(2 * n_t + 2, dtype=np.float64)
        if prev_x is not None:
            x0_x[0], x0_x[1] = prev_x[0], prev_x[1]
            x0_x[2 : 2 + prev_nt_x] = prev_x[2 : 2 + prev_nt_x]
            x0_x[2 + n_t : 2 + n_t + prev_nt_x] = prev_x[2 + prev_nt_x : 2 + 2 * prev_nt_x]
            if n_t > prev_nt_x:
                x0_x[2 + prev_nt_x : 2 + n_t] = a0[prev_nt_x:n_t]
                x0_x[2 + n_t + prev_nt_x : 2 + 2 * n_t] = d0[prev_nt_x:n_t]
        else:
            x0_x[0] = xg_fit[0]
            x0_x[1] = xg_fit[1]
            x0_x[2 : 2 + n_t] = a0
            x0_x[2 + n_t : 2 + 2 * n_t] = d0

        x = _ajustar_poisson_l2(ih_x, ia_x, gh_x, ga_x, wx, n_t, l2, x0_x, maxiter=120, a0=a0, d0=d0)
        prev_x = x
        prev_nt_x = n_t

        mu, hfa = _aplicar_mult_hfa(float(x[0]), float(x[1]), HFA_MULT_DC)
        atk = x[2 : 2 + n_t]
        dfn = x[2 + n_t : 2 + 2 * n_t]

        cnt_t = np.bincount(ih_all, minlength=n_t) + np.bincount(ia_all, minlength=n_t)
        last_day = np.full(n_t, -1e9, dtype=np.float64)
        np.maximum.at(last_day, ih_all, fechas_d[sl])
        np.maximum.at(last_day, ia_all, fechas_d[sl])
        est = (cnt_t >= 10) & ((t_ref - last_day) <= 400.0)
        if est.sum() < 10:
            est = cnt_t >= 10
        atk_deb = float(np.percentile(atk[est], 12)) if est.sum() >= 10 else 0.0
        dfn_deb = float(np.percentile(dfn[est], 88)) if est.sum() >= 10 else 0.0

        for j in range(ini, fin):
            jl, jv = int(id_l[j]), int(id_v[j])
            a_l = float(atk[jl]) if (jl < n_t and cnt_t[jl] >= 3) else atk_deb
            d_l = float(dfn[jl]) if (jl < n_t and cnt_t[jl] >= 3) else dfn_deb
            a_v = float(atk[jv]) if (jv < n_t and cnt_t[jv] >= 3) else atk_deb
            d_v = float(dfn[jv]) if (jv < n_t and cnt_t[jv] >= 3) else dfn_deb
            lam_l_wf[j] = float(np.clip(math.exp(mu + hfa + a_l + d_v), 0.15, 4.5))
            lam_v_wf[j] = float(np.clip(math.exp(mu + a_v + d_l), 0.15, 4.5))
            valido_wf[j] = True

    idx_x_all = np.flatnonzero(ok_all)
    sum_xg_all = float(xg_l[idx_x_all].sum() + xg_v[idx_x_all].sum())
    if sum_xg_all <= 0.0:
        return lam_l_wf, lam_v_wf, valido_wf, None

    n_t_all = len(team_to_id)
    t_end = float(fechas_d[-1])

    w_g_all = np.exp(-xi_prior * (t_end - fechas_d) / 365.25)
    x0_g_all = np.zeros(2 * n_t_all + 2, dtype=np.float64)
    if prev_g is not None:
        x0_g_all[0], x0_g_all[1] = prev_g[0], prev_g[1]
        x0_g_all[2 : 2 + prev_nt_g] = prev_g[2 : 2 + prev_nt_g]
        x0_g_all[2 + n_t_all : 2 + n_t_all + prev_nt_g] = prev_g[2 + prev_nt_g : 2 + 2 * prev_nt_g]
    else:
        x0_g_all[0] = math.log(max(0.5, float(np.average(gv_raw, weights=w_g_all))))
        x0_g_all[1] = math.log(max(0.5, float(np.average(gl_raw, weights=w_g_all)))) - x0_g_all[0]

    xg_final = _ajustar_poisson_l2(id_l, id_v, gl_raw, gv_raw, w_g_all, n_t_all, l2_prior, x0_g_all, maxiter=120)
    a0_all = xg_final[2 : 2 + n_t_all]
    d0_all = xg_final[2 + n_t_all : 2 + 2 * n_t_all]

    rat_all = float(gl_raw[idx_x_all].sum() + gv_raw[idx_x_all].sum()) / sum_xg_all
    gh_x_all = xg_l[idx_x_all] * rat_all
    ga_x_all = xg_v[idx_x_all] * rat_all
    w_x_all = np.exp(-xi * (t_end - fechas_d[idx_x_all]) / 365.25) * w_red[idx_x_all]

    x0_all = np.zeros(2 * n_t_all + 2, dtype=np.float64)
    if prev_x is not None:
        x0_all[0], x0_all[1] = prev_x[0], prev_x[1]
        x0_all[2 : 2 + prev_nt_x] = prev_x[2 : 2 + prev_nt_x]
        x0_all[2 + n_t_all : 2 + n_t_all + prev_nt_x] = prev_x[2 + prev_nt_x : 2 + 2 * prev_nt_x]
        if n_t_all > prev_nt_x:
            x0_all[2 + prev_nt_x : 2 + n_t_all] = a0_all[prev_nt_x:n_t_all]
            x0_all[2 + n_t_all + prev_nt_x : 2 + 2 * n_t_all] = d0_all[prev_nt_x:n_t_all]
    else:
        x0_all[0] = xg_final[0]
        x0_all[1] = xg_final[1]
        x0_all[2 : 2 + n_t_all] = a0_all
        x0_all[2 + n_t_all : 2 + 2 * n_t_all] = d0_all

    x_final = _ajustar_poisson_l2(
        id_l[idx_x_all],
        id_v[idx_x_all],
        gh_x_all,
        ga_x_all,
        w_x_all,
        n_t_all,
        l2,
        x0_all,
        maxiter=120,
        a0=a0_all,
        d0=d0_all,
    )
    mu_f, hfa_f = _aplicar_mult_hfa(float(x_final[0]), float(x_final[1]), HFA_MULT_DC)
    atk_f = x_final[2 : 2 + n_t_all]
    dfn_f = x_final[2 + n_t_all : 2 + 2 * n_t_all]

    id_to_team = {idx: eq for eq, idx in team_to_id.items()}
    estado_mle_xg = {
        "prom_l": float(math.exp(mu_f + hfa_f)),
        "prom_v": float(math.exp(mu_f)),
        "log_atk": {id_to_team[i]: float(atk_f[i]) for i in range(n_t_all)},
        "log_def": {id_to_team[i]: float(dfn_f[i]) for i in range(n_t_all)},
    }
    return lam_l_wf, lam_v_wf, valido_wf, estado_mle_xg


def construir_variables_y_estado(df: pd.DataFrame):
    lam_l_wf, lam_v_wf, valido_wf, estado_mle = calcular_dixon_coles_mle(df)
    xg_l_arr, xg_v_arr, cobertura_xg = cargar_xg_alineado(df)
    min_roja_arr = cargar_stats_roja_alineado(df)
    lam_l_xg_wf, lam_v_xg_wf, valido_xg_wf, estado_mle_xg = calcular_dixon_coles_xg_mle(df, xg_l_arr, xg_v_arr, min_roja=min_roja_arr)

    elo = {}
    log_atk_inc = {}
    log_def_inc = {}
    ema_dg = {}
    ema_pts = {}
    ema_dg_s, ema_dg_l = {}, {}
    ema_pts_s, ema_pts_l = {}, {}
    jugados = defaultdict(int)
    ultimo_partido = {}
    h2h_hist = defaultdict(lambda: deque(maxlen=H2H_MAX_PARTIDOS))
    fechas_q = defaultdict(lambda: deque(maxlen=10))
    pj_eff = defaultdict(float)
    ema_gd_h = {}
    ema_gd_a = {}
    sum_gd_all = 0.0
    n_all = 0

    prom_l_inc = 1.28
    prom_v_inc = 0.95
    filas = []

    def equipos_establecidos(fecha):
        return [
            k for k in elo
            if jugados.get(k, 0) >= 10
            and k in ultimo_partido
            and (fecha - ultimo_partido[k]).days <= 400
        ]

    def priors_deb(fecha):
        est_eq = equipos_establecidos(fecha)
        if len(est_eq) < 15:
            return ELO_INICIAL, 0.0, 0.0, 0.0, 1.3
        e_piso = min(elo[k] for k in est_eq) - 100.0
        a_piso = float(np.percentile([log_atk_inc.get(k, 0.0) for k in est_eq], 12))
        d_piso = float(np.percentile([log_def_inc.get(k, 0.0) for k in est_eq], 88))
        dg_piso = float(np.percentile([ema_dg.get(k, 0.0) for k in est_eq], 12))
        pts_piso = float(np.percentile([ema_pts.get(k, 1.3) for k in est_eq], 12))
        return e_piso, a_piso, d_piso, dg_piso, pts_piso

    def aplicar_pausa_larga(eq, fecha):
        if eq not in ultimo_partido:
            return
        gap = (fecha - ultimo_partido[eq]).days
        if gap <= 45:
            return
        if gap > 250:
            pj_eff[eq] *= 0.5
            e_p, a_p, d_p, dg_p, pts_p = priors_deb(fecha)
            elo[eq] = elo.get(eq, e_p) * 0.60 + e_p * 0.40
            log_atk_inc[eq] = log_atk_inc.get(eq, a_p) * 0.55 + a_p * 0.45
            log_def_inc[eq] = log_def_inc.get(eq, d_p) * 0.55 + d_p * 0.45
            ema_dg[eq] = ema_dg.get(eq, dg_p) * 0.55 + dg_p * 0.45
            ema_pts[eq] = ema_pts.get(eq, pts_p) * 0.55 + pts_p * 0.45
        else:
            elo[eq] = elo.get(eq, ELO_INICIAL) * 0.92 + ELO_INICIAL * 0.08
            log_atk_inc[eq] = log_atk_inc.get(eq, 0.0) * 0.85
            log_def_inc[eq] = log_def_inc.get(eq, 0.0) * 0.85

    fechas = df["fecha"].tolist()
    locales = df["equipo_local"].astype(str).tolist()
    visitas = df["equipo_visitante"].astype(str).tolist()
    gls = df["goles_local"].to_numpy(dtype=np.int32)
    gvs = df["goles_visitante"].to_numpy(dtype=np.int32)

    for i in range(len(df)):
        fecha = fechas[i]
        local = locales[i]
        vis = visitas[i]
        gl = int(gls[i])
        gv = int(gvs[i])

        aplicar_pausa_larga(local, fecha)
        aplicar_pausa_larga(vis, fecha)

        if local not in elo or vis not in elo:
            e_p, a_p, d_p, dg_p, pts_p = priors_deb(fecha)
            if local not in elo:
                elo[local] = e_p
                log_atk_inc[local] = a_p
                log_def_inc[local] = d_p
                ema_dg[local] = ema_dg_s[local] = ema_dg_l[local] = dg_p
                ema_pts[local] = ema_pts_s[local] = ema_pts_l[local] = pts_p
            if vis not in elo:
                elo[vis] = e_p
                log_atk_inc[vis] = a_p
                log_def_inc[vis] = d_p
                ema_dg[vis] = ema_dg_s[vis] = ema_dg_l[vis] = dg_p
                ema_pts[vis] = ema_pts_s[vis] = ema_pts_l[vis] = pts_p

        elo_l = elo.get(local, ELO_INICIAL)
        elo_v = elo.get(vis, ELO_INICIAL)
        atk_l_inc = log_atk_inc.get(local, 0.0)
        def_l_inc = log_def_inc.get(local, 0.0)
        atk_v_inc = log_atk_inc.get(vis, 0.0)
        def_v_inc = log_def_inc.get(vis, 0.0)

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

        lam_l_inc = float(np.clip(prom_l_inc * math.exp(atk_l_inc + def_v_inc), 0.2, 4.5))
        lam_v_inc = float(np.clip(prom_v_inc * math.exp(atk_v_inc + def_l_inc), 0.2, 4.5))

        if valido_wf[i]:
            lam_l = float(lam_l_wf[i])
            lam_v = float(lam_v_wf[i])
        else:
            lam_l = lam_l_inc
            lam_v = lam_v_inc
        if valido_xg_wf[i]:
            lam_l_dc = float(lam_l_xg_wf[i])
            lam_v_dc = float(lam_v_xg_wf[i])
            dc_xg_row = True
        else:
            lam_l_dc = lam_l
            lam_v_dc = lam_v
            dc_xg_row = False
        lam_l_rl = lam_l_dc if (RL_USA_XG and dc_xg_row) else lam_l
        lam_v_rl = lam_v_dc if (RL_USA_XG and dc_xg_row) else lam_v

        listo = jugados[local] >= 3 and jugados[vis] >= 3

        if gl > gv:
            target, res_l, pts_l, pts_v = 2, 1.0, 3.0, 0.0
        elif gl == gv:
            target, res_l, pts_l, pts_v = 1, 0.5, 1.0, 1.0
        else:
            target, res_l, pts_l, pts_v = 0, 0.0, 0.0, 3.0

        h2h_gd_val = calcular_h2h_gd(h2h_hist[clave_h2h(local, vis)], local)
        cong14_l = sum(1 for f_prev in fechas_q[local] if (fecha - f_prev).days <= 14)
        cong14_v = sum(1 for f_prev in fechas_q[vis] if (fecha - f_prev).days <= 14)
        cong14_diff_val = float(cong14_l - cong14_v)
        desc_corto_diff_val = (1.0 if desc_l <= 4 else 0.0) - (1.0 if desc_v <= 4 else 0.0)
        mu_gdh_cur = (sum_gd_all / n_all) if n_all > 0 else 0.27
        lv_dg_diff_val = ema_gd_h.get(local, mu_gdh_cur) - ema_gd_a.get(vis, -mu_gdh_cur)
        viaje_log_v_val = float(math.log1p(haversine_km(coord_equipo(local), coord_equipo(vis))))
        novato_diff_val = float(math.exp(-pj_eff[local] / 15.0) - math.exp(-pj_eff[vis] / 15.0))

        elo_diff_val = (elo_l + VENTAJA_LOCAL_ELO) - elo_v

        filas.append({
            "fecha": fecha,
            "elo_diff": elo_diff_val,
            "lam_l": lam_l_rl,
            "lam_v": lam_v_rl,
            "lam_l_g": lam_l,
            "lam_v_g": lam_v,
            "lam_l_dc": lam_l_dc,
            "lam_v_dc": lam_v_dc,
            "dc_xg_row": dc_xg_row,
            "log_lam_diff": float(math.log(lam_l_rl / lam_v_rl)),
            "ema_dg_diff": dg_l - dg_v,
            "ema_pts_diff": pts_l_e - pts_v_e,
            "mom_dg_diff": mom_dg_l - mom_dg_v,
            "mom_pts_diff": mom_pts_l - mom_pts_v,
            "desc_log_diff": float(math.log1p(desc_l) - math.log1p(desc_v)),
            "h2h_gd": h2h_gd_val,
            "elo_abs": abs(elo_diff_val),
            "viaje_log_v": viaje_log_v_val,
            "desc_corto_diff": desc_corto_diff_val,
            "cong14_diff": cong14_diff_val,
            "lv_dg_diff": lv_dg_diff_val,
            "novato_diff": novato_diff_val,
            "listo": listo,
            "target": target,
        })

        # Actualizacion post-partido (100% causal, tope de goleadas activo)
        exp_l = 1.0 / (1.0 + 10.0 ** ((elo_v - (elo_l + VENTAJA_LOCAL_ELO)) / 400.0))
        d_elo = K_ELO * (res_l - exp_l)
        elo[local] = elo_l + d_elo
        elo[vis] = elo_v - d_elo

        gl_u = min(gl, 4)
        gv_u = min(gv, 4)
        dg_l_u = max(-3.0, min(3.0, float(gl - gv)))
        dg_v_u = -dg_l_u

        err_l = gl_u - lam_l_inc
        err_v = gv_u - lam_v_inc
        log_atk_inc[local] = float(np.clip((1.0 - L2_FALLBACK) * atk_l_inc + ETA_FALLBACK * err_l, -1.2, 1.2))
        log_def_inc[vis] = float(np.clip((1.0 - L2_FALLBACK) * def_v_inc + ETA_FALLBACK * err_l, -1.2, 1.2))
        log_atk_inc[vis] = float(np.clip((1.0 - L2_FALLBACK) * atk_v_inc + ETA_FALLBACK * err_v, -1.2, 1.2))
        log_def_inc[local] = float(np.clip((1.0 - L2_FALLBACK) * def_l_inc + ETA_FALLBACK * err_v, -1.2, 1.2))

        ema_dg[local] = (1.0 - ALPHA_EMA_BASE) * dg_l + ALPHA_EMA_BASE * dg_l_u
        ema_dg[vis] = (1.0 - ALPHA_EMA_BASE) * dg_v + ALPHA_EMA_BASE * dg_v_u
        ema_pts[local] = (1.0 - ALPHA_EMA_BASE) * pts_l_e + ALPHA_EMA_BASE * pts_l
        ema_pts[vis] = (1.0 - ALPHA_EMA_BASE) * pts_v_e + ALPHA_EMA_BASE * pts_v

        ema_dg_s[local] = (1.0 - ALPHA_EMA_S) * ema_dg_s.get(local, 0.0) + ALPHA_EMA_S * dg_l_u
        ema_dg_s[vis] = (1.0 - ALPHA_EMA_S) * ema_dg_s.get(vis, 0.0) + ALPHA_EMA_S * dg_v_u
        ema_dg_l[local] = (1.0 - ALPHA_EMA_L) * ema_dg_l.get(local, 0.0) + ALPHA_EMA_L * dg_l_u
        ema_dg_l[vis] = (1.0 - ALPHA_EMA_L) * ema_dg_l.get(vis, 0.0) + ALPHA_EMA_L * dg_v_u

        ema_pts_s[local] = (1.0 - ALPHA_EMA_S) * ema_pts_s.get(local, 1.3) + ALPHA_EMA_S * pts_l
        ema_pts_s[vis] = (1.0 - ALPHA_EMA_S) * ema_pts_s.get(vis, 1.3) + ALPHA_EMA_S * pts_v
        ema_pts_l[local] = (1.0 - ALPHA_EMA_L) * ema_pts_l.get(local, 1.3) + ALPHA_EMA_L * pts_l
        ema_pts_l[vis] = (1.0 - ALPHA_EMA_L) * ema_pts_l.get(vis, 1.3) + ALPHA_EMA_L * pts_v

        jugados[local] += 1
        jugados[vis] += 1
        ultimo_partido[local] = fecha
        ultimo_partido[vis] = fecha
        gd_raw_val = float(gl - gv)
        fechas_q[local].append(fecha)
        fechas_q[vis].append(fecha)
        pj_eff[local] += 1.0
        pj_eff[vis] += 1.0
        ema_gd_h[local] = (1.0 - ALPHA_LV) * ema_gd_h.get(local, mu_gdh_cur) + ALPHA_LV * gd_raw_val
        ema_gd_a[vis] = (1.0 - ALPHA_LV) * ema_gd_a.get(vis, -mu_gdh_cur) + ALPHA_LV * (-gd_raw_val)
        sum_gd_all += gd_raw_val
        n_all += 1
        h2h_hist[clave_h2h(local, vis)].append(
            [fecha.strftime("%Y-%m-%d"), str(local), str(vis), int(gl), int(gv)]
        )

    fecha_max = df["fecha"].max()
    est_final = equipos_establecidos(fecha_max)
    if len(est_final) >= 15:
        prior_deb_final = {
            "elo": round(float(min(elo[k] for k in est_final) - 100.0), 2),
            "log_atk": round(float(np.percentile([estado_mle["log_atk"].get(k, 0.0) for k in est_final], 12)), 5),
            "log_def": round(float(np.percentile([estado_mle["log_def"].get(k, 0.0) for k in est_final], 88)), 5),
            "ema_dg": round(float(np.percentile([ema_dg.get(k, 0.0) for k in est_final], 12)), 5),
            "ema_pts": round(float(np.percentile([ema_pts.get(k, 1.3) for k in est_final], 12)), 5),
        }
    else:
        prior_deb_final = {
            "elo": ELO_INICIAL - 100.0,
            "log_atk": -0.25,
            "log_def": 0.25,
            "ema_dg": -0.35,
            "ema_pts": 0.85,
        }

    if estado_mle_xg is not None:
        if len(est_final) >= 15:
            prior_deb_final["log_atk_dc"] = round(
                float(np.percentile([estado_mle_xg["log_atk"].get(k, 0.0) for k in est_final], 12)), 5
            )
            prior_deb_final["log_def_dc"] = round(
                float(np.percentile([estado_mle_xg["log_def"].get(k, 0.0) for k in est_final], 88)), 5
            )
        else:
            prior_deb_final["log_atk_dc"] = -0.25
            prior_deb_final["log_def_dc"] = 0.25

    dc_usa_xg = estado_mle_xg is not None
    estado_final = {
        "modelo_version": "V7" if dc_usa_xg else "V4",
        "dc_usa_xg": dc_usa_xg,
        "rl_usa_xg": bool(dc_usa_xg and RL_USA_XG),
        "prom_l_dc": estado_mle_xg["prom_l"] if dc_usa_xg else estado_mle["prom_l"],
        "prom_v_dc": estado_mle_xg["prom_v"] if dc_usa_xg else estado_mle["prom_v"],
        "log_atk_dc": estado_mle_xg["log_atk"] if dc_usa_xg else estado_mle["log_atk"],
        "log_def_dc": estado_mle_xg["log_def"] if dc_usa_xg else estado_mle["log_def"],
        "xi_mle_dc": XI_MLE_XG if dc_usa_xg else XI_MLE,
        "l2_mle_dc": L2_MLE_XG if dc_usa_xg else L2_MLE,
        "cobertura_xg": int(cobertura_xg),
        "elo_inicial": ELO_INICIAL,
        "ventaja_local_elo": VENTAJA_LOCAL_ELO,
        "hfa_mult_dc": HFA_MULT_DC,
        "k_elo": K_ELO,
        "alpha_ema": ALPHA_EMA_BASE,
        "xi_mle": XI_MLE,
        "l2_mle": L2_MLE,
        "prom_l": estado_mle["prom_l"],
        "prom_v": estado_mle["prom_v"],
        "elo": elo,
        "log_atk": estado_mle["log_atk"],
        "log_def": estado_mle["log_def"],
        "ema_dg": ema_dg,
        "ema_pts": ema_pts,
        "ema_dg_s": ema_dg_s,
        "ema_dg_l": ema_dg_l,
        "ema_pts_s": ema_pts_s,
        "ema_pts_l": ema_pts_l,
        "prior_debutante": prior_deb_final,
        "h2h_max_partidos": H2H_MAX_PARTIDOS,
        "h2h_decay": H2H_DECAY,
        "h2h_shrink": H2H_SHRINK,
        "h2h_hist": {k: list(v) for k, v in h2h_hist.items() if v},
        "ultimo_partido": {eq: f.strftime("%Y-%m-%d") for eq, f in ultimo_partido.items()},
        "mu_gdh": float(sum_gd_all / n_all) if n_all > 0 else 0.27,
        "ema_gd_h": {eq: float(v) for eq, v in ema_gd_h.items()},
        "ema_gd_a": {eq: float(v) for eq, v in ema_gd_a.items()},
        "pj_eff": {eq: float(v) for eq, v in pj_eff.items()},
        "fechas_recientes": {eq: [f.strftime("%Y-%m-%d") for f in q] for eq, q in fechas_q.items() if q},
        "coords": {eq: list(coord_equipo(eq)) for eq in elo},
        "actualizado_hasta": fecha_max.strftime("%Y-%m-%d"),
    }
    return pd.DataFrame(filas), estado_final


def crear_reglog():
    return Pipeline([
        ("scaler", StandardScaler()),
        ("clf", LogisticRegression(alpha=1.0 / C_RL, max_iter=1000, random_state=42)),
    ])


def entrenar():
    if not ARCHIVO_LIMPIO.exists():
        raise SystemExit(
            f"No encontre {ARCHIVO_LIMPIO}. Corre primero: "
            r".\.venv\Scripts\python.exe src/limpiar_datos.py"
        )

    CARPETA_MODELS.mkdir(parents=True, exist_ok=True)
    df = (
        pd.read_csv(ARCHIVO_LIMPIO, parse_dates=["fecha"], encoding="utf-8")
        .sort_values(["fecha", "equipo_local"])
        .reset_index(drop=True)
    )

    df_feat, estado_final = construir_variables_y_estado(df)
    df_modelo = df_feat[df_feat["listo"]].reset_index(drop=True)

    corte = int(len(df_modelo) * 0.8)
    X_train = df_modelo[FEATURES].iloc[:corte]
    y_train = df_modelo["target"].iloc[:corte].to_numpy()
    X_test = df_modelo[FEATURES].iloc[corte:]
    y_test = df_modelo["target"].iloc[corte:].to_numpy()

    dc_usa_xg = bool(estado_final.get("dc_usa_xg", False))
    dist = pd.Series(y_train).value_counts(normalize=True).reindex([0, 1, 2], fill_value=0.0).to_numpy()

    rho_eval_v4 = ajustar_rho_dc(
        df_modelo["lam_l_g"].iloc[:corte].to_numpy(),
        df_modelo["lam_v_g"].iloc[:corte].to_numpy(),
        y_train,
    )
    p_dc_v4_test = probs_dc_batch(
        df_modelo["lam_l_g"].iloc[corte:].to_numpy(),
        df_modelo["lam_v_g"].iloc[corte:].to_numpy(),
        rho_eval_v4,
    )

    rho_eval = ajustar_rho_dc(
        df_modelo["lam_l_dc"].iloc[:corte].to_numpy(),
        df_modelo["lam_v_dc"].iloc[:corte].to_numpy(),
        y_train,
    )
    p_dc_test = probs_dc_batch(
        df_modelo["lam_l_dc"].iloc[corte:].to_numpy(),
        df_modelo["lam_v_dc"].iloc[corte:].to_numpy(),
        rho_eval,
    )

    mod_eval = crear_reglog()
    mod_eval.fit(X_train, y_train)
    p_rl_test = mod_eval.predict_proba(X_test)
    p_mix_v4_test = PESO_RL * p_rl_test + PESO_DC * p_dc_v4_test
    p_mix_test = PESO_RL * p_rl_test + PESO_DC * p_dc_test

    print(f"Partidos usados: {len(df_modelo)} | Train: {len(X_train)} | Test: {len(X_test)}")
    print(f"Goles esperados liga (MLE goles) -> Local: {estado_final['prom_l']:.2f} | Visitante: {estado_final['prom_v']:.2f}")
    if dc_usa_xg:
        print(
            f"Goles esperados liga (MLE xG, n={estado_final['cobertura_xg']}) -> "
            f"Local: {estado_final['prom_l_dc']:.2f} | Visitante: {estado_final['prom_v_dc']:.2f} "
            f"(xi={XI_MLE_XG}, l2={L2_MLE_XG})"
        )
    print(f"Dixon-Coles rho (train): {rho_eval:+.3f} | xi={XI_MLE} | l2={L2_MLE} | K={K_ELO} | ema={ALPHA_EMA_BASE}\n")

    evaluar("Baseline historico", y_test, np.tile(dist, (len(y_test), 1)))
    evaluar("DC goles (V4)", y_test, p_dc_v4_test)
    if dc_usa_xg:
        evaluar("DC xG Roja (V6)", y_test, p_dc_test)
    evaluar(f"RL (C={C_RL})", y_test, p_rl_test)
    evaluar(f"V4 Mezcla ({PESO_RL:.2f}/{PESO_DC:.2f})", y_test, p_mix_v4_test)
    if dc_usa_xg:
        evaluar(f"V7 Mezcla ({PESO_RL:.2f}/{PESO_DC:.2f})", y_test, p_mix_test)
        m_xg = df_modelo["dc_xg_row"].iloc[corte:].to_numpy(dtype=bool)
        if int(m_xg.sum()) >= 30:
            p4s = np.clip(p_mix_v4_test[m_xg], 1e-6, 1.0)
            p4s = p4s / p4s.sum(axis=1, keepdims=True)
            p5s = np.clip(p_mix_test[m_xg], 1e-6, 1.0)
            p5s = p5s / p5s.sum(axis=1, keepdims=True)
            ys = y_test[m_xg]
            c4 = p4s.max(axis=1) >= 0.50
            c5 = p5s.max(axis=1) >= 0.50
            a4c = f"{accuracy_score(ys[c4], np.argmax(p4s[c4], axis=1))*100:.1f}%({int(c4.sum())})" if c4.sum() else "n/a"
            a5c = f"{accuracy_score(ys[c5], np.argmax(p5s[c5], axis=1))*100:.1f}%({int(c5.sum())})" if c5.sum() else "n/a"
            print(f"\nSubconjunto test con xG activo (n={int(m_xg.sum())}):")
            print(f"  V4 -> LL: {log_loss(ys, p4s, labels=[0,1,2]):.5f} | Acc: {accuracy_score(ys, np.argmax(p4s, axis=1))*100:.2f}% | C50: {a4c}")
            print(f"  V6 -> LL: {log_loss(ys, p5s, labels=[0,1,2]):.5f} | Acc: {accuracy_score(ys, np.argmax(p5s, axis=1))*100:.2f}% | C50: {a5c}")

    top5 = sorted(estado_final["elo"].items(), key=lambda x: x[1], reverse=True)[:5]
    print("\nTop 5 Elo actual:")
    for eq, pts in top5:
        print(f"  {eq}: {pts:.1f}")

    # Reentrenar modelo final y rho_dc con el 100% de los datos
    y_all = df_modelo["target"].to_numpy()
    rho_final = ajustar_rho_dc(
        df_modelo["lam_l_dc"].to_numpy(),
        df_modelo["lam_v_dc"].to_numpy(),
        y_all,
    )
    modelo_final = crear_reglog()
    modelo_final.fit(df_modelo[FEATURES], y_all)

    estado_final["rho_dc"] = rho_final
    nombre_bundle = (
        f"V7 Mezcla RL-xG + DC-xG Prior (xi={XI_MLE_XG}, l2={L2_MLE_XG}, rf={RED_FLOOR_XG})"
        if dc_usa_xg
        else "V4 Mezcla RL+Dixon-Coles MLE + H2H + Opt + 5f"
    )
    bundle = {
        "nombre": nombre_bundle,
        "features": FEATURES,
        "modelo_reglog": modelo_final,
        "peso_reglog": PESO_RL,
        "peso_dc": PESO_DC,
        "rho_dc": rho_final,
        "dc_usa_xg": dc_usa_xg,
        "rl_usa_xg": bool(dc_usa_xg and RL_USA_XG),
        "h2h_max_partidos": H2H_MAX_PARTIDOS,
        "h2h_decay": H2H_DECAY,
        "h2h_shrink": H2H_SHRINK,
    }

    joblib.dump(bundle, ARCHIVO_MODELO)
    ARCHIVO_ESTADO.write_text(
        json.dumps(estado_final, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    tag_v = "V7" if dc_usa_xg else "V4"
    print(f"\nGuardado {tag_v} (rho_final={rho_final:+.3f}) en {ARCHIVO_MODELO} y {ARCHIVO_ESTADO}")


if __name__ == "__main__":
    entrenar()