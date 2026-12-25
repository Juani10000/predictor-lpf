from collections import defaultdict, deque
import json
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.stats import poisson
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, log_loss
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

ARCHIVO_LIMPIO = Path("data/partidos_arg.csv")
ARCHIVO_REPORTE = Path("models/resultado_experimentos.json")

ELO_INICIAL = 1500.0
ALPHA_EMA_BASE = 0.10
MAX_GOLES = 8
KS = np.arange(MAX_GOLES + 1)

MASK_LOC = np.tril(np.ones((MAX_GOLES + 1, MAX_GOLES + 1), dtype=bool), k=-1)
MASK_EMP = np.eye(MAX_GOLES + 1, dtype=bool)
MASK_VIS = np.triu(np.ones((MAX_GOLES + 1, MAX_GOLES + 1), dtype=bool), k=1)

FEATURES_V2 = [
    "elo_diff",
    "lam_l",
    "lam_v",
    "log_lam_diff",
    "ema_dg_diff",
    "ema_pts_diff",
]

CANDIDATOS_FEATURES = {
    "lam_total": ["lam_total"],
    "asimetria_fuerza": ["abs_elo_diff", "abs_log_lam_diff"],
    "momentum_ema": ["mom_dg_diff", "mom_pts_diff"],
    "tendencia_empate": ["ema_emp_sum", "ema_tot_gol_sum"],
    "localia_equipo": ["pts_casa_vs_fuera", "home_bonus_l"],
    "ataque_defensa_ema": ["ema_atk_l_vs_v", "ema_atk_v_vs_l"],
    "elo_sin_mov": ["elo_puro_diff"],
    "h2h_suavizado": ["h2h_score"],
    "descanso": ["desc_log_diff"],
    "incertidumbre": ["incert_diff", "incert_sum"],
}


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


def ajustar_rho_dc(lam_l: np.ndarray, lam_v: np.ndarray, y_true: np.ndarray):
    mejor_rho = 0.0
    mejor_ll = 999.0
    for rho in np.linspace(-0.25, 0.15, 41):
        p = probs_dc_batch(lam_l, lam_v, float(rho))
        ll = log_loss(y_true, p, labels=[0, 1, 2])
        if ll < mejor_ll:
            mejor_ll = ll
            mejor_rho = float(rho)
    return round(mejor_rho, 3), float(mejor_ll)


def calcular_rps(y_true: np.ndarray, probas: np.ndarray) -> float:
    o0 = (y_true == 0).astype(float)
    o2 = (y_true == 2).astype(float)
    return float(np.mean(0.5 * ((probas[:, 0] - o0) ** 2 + (probas[:, 2] - o2) ** 2)))


def metricas(y_true: np.ndarray, probas: np.ndarray):
    p = np.clip(probas, 1e-6, 1.0)
    p = p / p.sum(axis=1, keepdims=True)
    return (
        float(log_loss(y_true, p, labels=[0, 1, 2])),
        calcular_rps(y_true, p),
        float(accuracy_score(y_true, np.argmax(p, axis=1))),
    )


def construir_dataset(
    df: pd.DataFrame,
    k_elo: float = 20.0,
    ventaja_local_elo: float = 60.0,
    lr_poisson: float = 0.035,
    reg_poisson: float = 0.08,
):
    elo = {}
    elo_puro = {}
    log_atk = {}
    log_def = {}
    home_bonus = {}
    ema_dg = {}
    ema_pts = {}
    ema_dg_s, ema_dg_l = {}, {}
    ema_pts_s, ema_pts_l = {}, {}
    ema_emp = {}
    ema_tot = {}
    ema_gf = {}
    ema_ga = {}
    ema_pts_casa = {}
    ema_pts_fuera = {}
    h2h = defaultdict(lambda: deque(maxlen=6))
    jugados = defaultdict(int)
    ultimo_partido = {}

    prom_l = 1.28
    prom_v = 0.95
    filas = []

    def pausa_larga(eq, fecha):
        if eq in ultimo_partido and (fecha - ultimo_partido[eq]).days > 45:
            elo[eq] = elo.get(eq, ELO_INICIAL) * 0.92 + ELO_INICIAL * 0.08
            elo_puro[eq] = elo_puro.get(eq, ELO_INICIAL) * 0.92 + ELO_INICIAL * 0.08
            log_atk[eq] = log_atk.get(eq, 0.0) * 0.85
            log_def[eq] = log_def.get(eq, 0.0) * 0.85

    for row in df.itertuples(index=False):
        local = row.equipo_local
        vis = row.equipo_visitante
        gl = int(row.goles_local)
        gv = int(row.goles_visitante)
        fecha = row.fecha

        pausa_larga(local, fecha)
        pausa_larga(vis, fecha)

        # 1. Leer estado PREVIO (0% fuga de datos)
        elo_l = elo.get(local, ELO_INICIAL)
        elo_v = elo.get(vis, ELO_INICIAL)
        elop_l = elo_puro.get(local, ELO_INICIAL)
        elop_v = elo_puro.get(vis, ELO_INICIAL)
        atk_l = log_atk.get(local, 0.0)
        def_l = log_def.get(local, 0.0)
        atk_v = log_atk.get(vis, 0.0)
        def_v = log_def.get(vis, 0.0)
        hb_l = home_bonus.get(local, 0.0)

        dg_l = ema_dg.get(local, 0.0)
        dg_v = ema_dg.get(vis, 0.0)
        pts_l_e = ema_pts.get(local, 1.3)
        pts_v_e = ema_pts.get(vis, 1.3)

        mom_dg_l = ema_dg_s.get(local, 0.0) - ema_dg_l.get(local, 0.0)
        mom_dg_v = ema_dg_s.get(vis, 0.0) - ema_dg_l.get(vis, 0.0)
        mom_pts_l = ema_pts_s.get(local, 1.3) - ema_pts_l.get(local, 1.3)
        mom_pts_v = ema_pts_s.get(vis, 1.3) - ema_pts_l.get(vis, 1.3)

        emp_l = ema_emp.get(local, 0.30)
        emp_v = ema_emp.get(vis, 0.30)
        tot_l = ema_tot.get(local, 2.20)
        tot_v = ema_tot.get(vis, 2.20)
        gf_l = ema_gf.get(local, 1.10)
        ga_l = ema_ga.get(local, 1.10)
        gf_v = ema_gf.get(vis, 1.10)
        ga_v = ema_ga.get(vis, 1.10)
        pts_c_l = ema_pts_casa.get(local, 1.60)
        pts_f_v = ema_pts_fuera.get(vis, 1.00)

        desc_l = max(1, min((fecha - ultimo_partido[local]).days, 30)) if local in ultimo_partido else 7
        desc_v = max(1, min((fecha - ultimo_partido[vis]).days, 30)) if vis in ultimo_partido else 7

        par = (local, vis) if local < vis else (vis, local)
        signo = 1.0 if local == par[0] else -1.0
        hist_par = h2h[par]
        h2h_score = float(signo * sum(hist_par) / (len(hist_par) + 3.0)) if hist_par else 0.0

        jl, jv = jugados[local], jugados[vis]
        inc_l = 1.0 / np.sqrt(jl + 1.0)
        inc_v = 1.0 / np.sqrt(jv + 1.0)

        lam_l = float(np.clip(prom_l * np.exp(atk_l + def_v), 0.2, 4.5))
        lam_v = float(np.clip(prom_v * np.exp(atk_v + def_l), 0.2, 4.5))
        elo_diff = (elo_l + ventaja_local_elo) - elo_v
        log_lam_diff = float(np.log(lam_l / lam_v))

        listo = jl >= 3 and jv >= 3

        if gl > gv:
            target, res_l, pts_l, pts_v, es_emp = 2, 1.0, 3.0, 0.0, 0.0
        elif gl == gv:
            target, res_l, pts_l, pts_v, es_emp = 1, 0.5, 1.0, 1.0, 1.0
        else:
            target, res_l, pts_l, pts_v, es_emp = 0, 0.0, 0.0, 3.0, 0.0

        filas.append({
            "fecha": fecha,
            "elo_diff": elo_diff,
            "lam_l": lam_l,
            "lam_v": lam_v,
            "log_lam_diff": log_lam_diff,
            "ema_dg_diff": dg_l - dg_v,
            "ema_pts_diff": pts_l_e - pts_v_e,
            "lam_total": lam_l + lam_v,
            "abs_elo_diff": abs(elo_diff),
            "abs_log_lam_diff": abs(log_lam_diff),
            "mom_dg_diff": mom_dg_l - mom_dg_v,
            "mom_pts_diff": mom_pts_l - mom_pts_v,
            "ema_emp_sum": emp_l + emp_v,
            "ema_tot_gol_sum": tot_l + tot_v,
            "pts_casa_vs_fuera": pts_c_l - pts_f_v,
            "home_bonus_l": hb_l,
            "ema_atk_l_vs_v": gf_l - ga_v,
            "ema_atk_v_vs_l": gf_v - ga_l,
            "elo_puro_diff": (elop_l + ventaja_local_elo) - elop_v,
            "h2h_score": h2h_score,
            "desc_log_diff": float(np.log1p(desc_l) - np.log1p(desc_v)),
            "incert_diff": float(inc_l - inc_v),
            "incert_sum": float(inc_l + inc_v),
            "listo": listo,
            "target": target,
        })

        # 2. Actualizar estado DESPUES del partido
        exp_l = 1.0 / (1.0 + 10.0 ** ((elo_v - (elo_l + ventaja_local_elo)) / 400.0))
        diff_gol = abs(gl - gv)
        mult_mov = 1.0 if diff_gol <= 1 else (1.5 if diff_gol == 2 else 1.75 + (diff_gol - 3) / 8.0)
        d_elo = k_elo * mult_mov * (res_l - exp_l)
        elo[local] = elo_l + d_elo
        elo[vis] = elo_v - d_elo

        expp_l = 1.0 / (1.0 + 10.0 ** ((elop_v - (elop_l + ventaja_local_elo)) / 400.0))
        dp = k_elo * (res_l - expp_l)
        elo_puro[local] = elop_l + dp
        elo_puro[vis] = elop_v - dp

        err_l = float(np.clip(gl - lam_l, -3.0, 3.0))
        err_v = float(np.clip(gv - lam_v, -3.0, 3.0))
        log_atk[local] = float(np.clip(atk_l + lr_poisson * (err_l - reg_poisson * atk_l), -1.0, 1.0))
        log_def[vis] = float(np.clip(def_v + lr_poisson * (err_l - reg_poisson * def_v), -1.0, 1.0))
        log_atk[vis] = float(np.clip(atk_v + lr_poisson * (err_v - reg_poisson * atk_v), -1.0, 1.0))
        log_def[local] = float(np.clip(def_l + lr_poisson * (err_v - reg_poisson * def_l), -1.0, 1.0))

        err_hb = float(np.clip((gl - gv) - (lam_l - lam_v), -3.0, 3.0))
        home_bonus[local] = float(np.clip(hb_l + 0.02 * (err_hb - 0.15 * hb_l), -0.6, 0.6))

        prom_l = 0.997 * prom_l + 0.003 * gl
        prom_v = 0.997 * prom_v + 0.003 * gv

        a = ALPHA_EMA_BASE
        ema_dg[local] = (1 - a) * dg_l + a * (gl - gv)
        ema_dg[vis] = (1 - a) * dg_v + a * (gv - gl)
        ema_pts[local] = (1 - a) * pts_l_e + a * pts_l
        ema_pts[vis] = (1 - a) * pts_v_e + a * pts_v

        ema_dg_s[local] = 0.75 * ema_dg_s.get(local, 0.0) + 0.25 * (gl - gv)
        ema_dg_s[vis] = 0.75 * ema_dg_s.get(vis, 0.0) + 0.25 * (gv - gl)
        ema_dg_l[local] = 0.96 * ema_dg_l.get(local, 0.0) + 0.04 * (gl - gv)
        ema_dg_l[vis] = 0.96 * ema_dg_l.get(vis, 0.0) + 0.04 * (gv - gl)

        ema_pts_s[local] = 0.75 * ema_pts_s.get(local, 1.3) + 0.25 * pts_l
        ema_pts_s[vis] = 0.75 * ema_pts_s.get(vis, 1.3) + 0.25 * pts_v
        ema_pts_l[local] = 0.96 * ema_pts_l.get(local, 1.3) + 0.04 * pts_l
        ema_pts_l[vis] = 0.96 * ema_pts_l.get(vis, 1.3) + 0.04 * pts_v

        ema_emp[local] = 0.94 * emp_l + 0.06 * es_emp
        ema_emp[vis] = 0.94 * emp_v + 0.06 * es_emp
        ema_tot[local] = 0.92 * tot_l + 0.08 * (gl + gv)
        ema_tot[vis] = 0.92 * tot_v + 0.08 * (gl + gv)

        ema_gf[local] = 0.92 * gf_l + 0.08 * gl
        ema_ga[local] = 0.92 * ga_l + 0.08 * gv
        ema_gf[vis] = 0.92 * gf_v + 0.08 * gv
        ema_ga[vis] = 0.92 * ga_v + 0.08 * gl

        ema_pts_casa[local] = 0.90 * pts_c_l + 0.10 * pts_l
        ema_pts_fuera[vis] = 0.90 * pts_f_v + 0.10 * pts_v

        hist_par.append(signo * (res_l - 0.5))
        jugados[local] += 1
        jugados[vis] += 1
        ultimo_partido[local] = fecha
        ultimo_partido[vis] = fecha

    df_all = pd.DataFrame(filas)
    return df_all[df_all["listo"]].reset_index(drop=True)


def crear_reglog(alpha: float = 2.0):
    return Pipeline([
        ("scaler", StandardScaler()),
        ("clf", LogisticRegression(alpha=alpha, max_iter=1000, random_state=42)),
    ])


def evaluar_rl_val(df_m, feats, c_val, c_test, alpha=2.0):
    X_tr, y_tr = df_m[feats].iloc[:c_val], df_m["target"].iloc[:c_val].to_numpy()
    X_va, y_va = df_m[feats].iloc[c_val:c_test], df_m["target"].iloc[c_val:c_test].to_numpy()
    mod = crear_reglog(alpha)
    mod.fit(X_tr, y_tr)
    p = mod.predict_proba(X_va)
    return metricas(y_va, p), p


def ejecutar():
    if not ARCHIVO_LIMPIO.exists():
        raise SystemExit(f"No encontre {ARCHIVO_LIMPIO}.")

    df = (
        pd.read_csv(ARCHIVO_LIMPIO, parse_dates=["fecha"], encoding="utf-8")
        .sort_values(["fecha", "equipo_local"])
        .reset_index(drop=True)
    )

    df_base = construir_dataset(df)
    n = len(df_base)
    c_val = int(n * 0.6)
    c_test = int(n * 0.8)

    y_tr = df_base["target"].iloc[:c_val].to_numpy()
    y_va = df_base["target"].iloc[c_val:c_test].to_numpy()
    y_te = df_base["target"].iloc[c_test:].to_numpy()

    print(f"Total: {n} | Train: {c_val} | Validacion: {c_test - c_val} | Test bloqueado: {n - c_test}\n")

    # Baseline constante
    dist_tr = pd.Series(y_tr).value_counts(normalize=True).reindex([0, 1, 2], fill_value=0.0).to_numpy()
    ll_b_va, rps_b_va, acc_b_va = metricas(y_va, np.tile(dist_tr, (len(y_va), 1)))
    print(f"Referencia Baseline (Val) -> LogLoss: {ll_b_va:.4f} | RPS: {rps_b_va:.4f} | Acc: {acc_b_va:.3f}")

    # Referencia V2 en Validacion
    (ll_v2_va, rps_v2_va, acc_v2_va), _ = evaluar_rl_val(df_base, FEATURES_V2, c_val, c_test, alpha=2.0)
    print(f"Referencia V2 RL    (Val) -> LogLoss: {ll_v2_va:.4f} | RPS: {rps_v2_va:.4f} | Acc: {acc_v2_va:.3f}\n")

    # --- ETAPA 1: Dixon-Coles y ajuste fino de Poisson / Elo ---
    print("=== ETAPA 1: DIXON-COLES Y PARAMETROS POISSON / ELO (Validacion) ===")
    ll_p_v2, rps_p_v2, _ = metricas(
        y_va,
        probs_dc_batch(df_base["lam_l"].iloc[c_val:c_test].to_numpy(),
                       df_base["lam_v"].iloc[c_val:c_test].to_numpy(), 0.0),
    )
    rho_opt, _ = ajustar_rho_dc(
        df_base["lam_l"].iloc[:c_val].to_numpy(),
        df_base["lam_v"].iloc[:c_val].to_numpy(),
        y_tr,
    )
    ll_dc_v2, rps_dc_v2, _ = metricas(
        y_va,
        probs_dc_batch(df_base["lam_l"].iloc[c_val:c_test].to_numpy(),
                       df_base["lam_v"].iloc[c_val:c_test].to_numpy(), rho_opt),
    )
    print(f"Poisson V2 (rho=0.000)       -> LogLoss: {ll_p_v2:.4f} | RPS: {rps_p_v2:.4f}")
    print(f"Dixon-Coles (rho={rho_opt:+.3f})     -> LogLoss: {ll_dc_v2:.4f} | RPS: {rps_dc_v2:.4f} (delta: {ll_dc_v2 - ll_p_v2:+.4f})")

    configs = [
        {"nombre": "V2 default", "k_elo": 20.0, "ventaja_local_elo": 60.0, "lr_poisson": 0.035, "reg_poisson": 0.08},
        {"nombre": "Pois rapido", "k_elo": 20.0, "ventaja_local_elo": 60.0, "lr_poisson": 0.055, "reg_poisson": 0.08},
        {"nombre": "Pois lento", "k_elo": 20.0, "ventaja_local_elo": 60.0, "lr_poisson": 0.025, "reg_poisson": 0.06},
        {"nombre": "Pois mas reg", "k_elo": 20.0, "ventaja_local_elo": 60.0, "lr_poisson": 0.035, "reg_poisson": 0.14},
        {"nombre": "Elo K=15 V=60", "k_elo": 15.0, "ventaja_local_elo": 60.0, "lr_poisson": 0.035, "reg_poisson": 0.08},
        {"nombre": "Elo K=25 V=50", "k_elo": 25.0, "ventaja_local_elo": 50.0, "lr_poisson": 0.035, "reg_poisson": 0.08},
        {"nombre": "Elo K=20 V=45", "k_elo": 20.0, "ventaja_local_elo": 45.0, "lr_poisson": 0.035, "reg_poisson": 0.08},
        {"nombre": "Elo K=20 V=75", "k_elo": 20.0, "ventaja_local_elo": 75.0, "lr_poisson": 0.035, "reg_poisson": 0.08},
    ]

    mejor_cfg = configs[0]
    mejor_cfg_ll = ll_dc_v2
    for cfg in configs:
        df_c = construir_dataset(
            df,
            k_elo=cfg["k_elo"],
            ventaja_local_elo=cfg["ventaja_local_elo"],
            lr_poisson=cfg["lr_poisson"],
            reg_poisson=cfg["reg_poisson"],
        )
        r_c, _ = ajustar_rho_dc(
            df_c["lam_l"].iloc[:c_val].to_numpy(),
            df_c["lam_v"].iloc[:c_val].to_numpy(),
            y_tr,
        )
        ll_c, _, _ = metricas(
            y_va,
            probs_dc_batch(
                df_c["lam_l"].iloc[c_val:c_test].to_numpy(),
                df_c["lam_v"].iloc[c_val:c_test].to_numpy(),
                r_c,
            ),
        )
        (ll_rl_c, _, _), _ = evaluar_rl_val(df_c, FEATURES_V2, c_val, c_test, alpha=2.0)
        tag = ""
        if ll_c < mejor_cfg_ll - 0.0002:
            mejor_cfg_ll = ll_c
            mejor_cfg = cfg
            tag = " <- mejora DC"
        print(f"  {cfg['nombre']:<14} | DC LL: {ll_c:.4f} (rho={r_c:+.3f}) | RL V2 LL: {ll_rl_c:.4f}{tag}")

    df_m = construir_dataset(
        df,
        k_elo=mejor_cfg["k_elo"],
        ventaja_local_elo=mejor_cfg["ventaja_local_elo"],
        lr_poisson=mejor_cfg["lr_poisson"],
        reg_poisson=mejor_cfg["reg_poisson"],
    )
    rho_val, _ = ajustar_rho_dc(
        df_m["lam_l"].iloc[:c_val].to_numpy(),
        df_m["lam_v"].iloc[:c_val].to_numpy(),
        y_tr,
    )
    print(f"-> Config elegida Etapa 1: {mejor_cfg['nombre']} (rho={rho_val:+.3f})\n")

    # --- ETAPA 2: Ablacion feature por feature ---
    print("=== ETAPA 2: ABLACION DE VARIABLES (una por una vs base V2) ===")
    (ll_ref, rps_ref, _), _ = evaluar_rl_val(df_m, FEATURES_V2, c_val, c_test, alpha=2.0)
    print(f"Base V2 -> LogLoss: {ll_ref:.4f} | RPS: {rps_ref:.4f}")

    resultados_abl = []
    for nombre, cols in CANDIDATOS_FEATURES.items():
        feats_try = FEATURES_V2 + cols
        (ll_t, rps_t, acc_t), _ = evaluar_rl_val(df_m, feats_try, c_val, c_test, alpha=2.0)
        delta = ll_t - ll_ref
        if delta < -0.0002:
            veredicto = "DEJAR"
        elif delta <= 0.0002:
            veredicto = "NEUTRO"
        else:
            veredicto = "SACAR"
        resultados_abl.append((nombre, cols, ll_t, delta, rps_t, acc_t, veredicto))
        print(f"  + {nombre:<20} -> LL: {ll_t:.4f} (delta: {delta:+.4f}) | RPS: {rps_t:.4f} | {veredicto}")

    # --- ETAPA 3: Forward Selection sobre las que mejoraron ---
    print("\n=== ETAPA 3: COMBINACION INCREMENTAL (Forward Selection) ===")
    ganadoras = sorted([r for r in resultados_abl if r[6] == "DEJAR"], key=lambda x: x[3])
    feats_actual = list(FEATURES_V2)
    ll_actual = ll_ref
    grupos_dejados = []
    grupos_sacados_combo = []

    if not ganadoras:
        print("Ningun grupo individual supero el umbral; nos quedamos con FEATURES_V2.")
    else:
        for nombre, cols, _, _, _, _, _ in ganadoras:
            cand = feats_actual + cols
            (ll_t, rps_t, _), _ = evaluar_rl_val(df_m, cand, c_val, c_test, alpha=2.0)
            delta = ll_t - ll_actual
            if delta < -0.0001:
                feats_actual = cand
                ll_actual = ll_t
                grupos_dejados.append(nombre)
                print(f"  MANTENER + {nombre:<20} -> LL: {ll_t:.4f} (delta acum: {delta:+.4f}) | RPS: {rps_t:.4f}")
            else:
                grupos_sacados_combo.append(nombre)
                print(f"  DESCARTAR  {nombre:<20} -> LL: {ll_t:.4f} (delta acum: {delta:+.4f}) [redundante]")

    # --- ETAPA 4: Regularizacion, HGB y Mezcla optima en Validacion ---
    print("\n=== ETAPA 4: ALGORITMO, ALPHA Y MEZCLA EN VALIDACION ===")
    mejor_alpha = 2.0
    mejor_ll_rl = 999.0
    mejor_p_rl_va = None
    for alpha in [0.5, 1.0, 2.0, 5.0, 10.0, 20.0, 50.0, 100.0]:
        (ll_a, rps_a, acc_a), p_a = evaluar_rl_val(df_m, feats_actual, c_val, c_test, alpha=alpha)
        print(f"  RL (alpha={alpha:<5}) -> LL: {ll_a:.4f} | RPS: {rps_a:.4f} | Acc: {acc_a:.3f}")
        if ll_a < mejor_ll_rl:
            mejor_ll_rl = ll_a
            mejor_alpha = alpha
            mejor_p_rl_va = p_a

    hgb = HistGradientBoostingClassifier(
        max_depth=2, learning_rate=0.03, max_iter=150,
        min_samples_leaf=80, l2_regularization=10.0, random_state=42
    )
    hgb.fit(df_m[feats_actual].iloc[:c_val], y_tr)
    p_hgb_va = hgb.predict_proba(df_m[feats_actual].iloc[c_val:c_test])
    ll_hgb_va, rps_hgb_va, acc_hgb_va = metricas(y_va, p_hgb_va)
    print(f"  HGB reg         -> LL: {ll_hgb_va:.4f} | RPS: {rps_hgb_va:.4f} | Acc: {acc_hgb_va:.3f}")

    p_dc_va = probs_dc_batch(
        df_m["lam_l"].iloc[c_val:c_test].to_numpy(),
        df_m["lam_v"].iloc[c_val:c_test].to_numpy(),
        rho_val,
    )
    mejor_w_rl = 1.0
    mejor_ll_mix = 999.0
    for w in np.linspace(0.0, 1.0, 11):
        ll_w, _, _ = metricas(y_va, w * mejor_p_rl_va + (1.0 - w) * p_dc_va)
        if ll_w < mejor_ll_mix:
            mejor_ll_mix = ll_w
            mejor_w_rl = round(float(w), 2)
    print(f"  Mezcla optima   -> w_RL={mejor_w_rl:.1f} / w_DC={1-mejor_w_rl:.1f} | LL: {mejor_ll_mix:.4f}")

    # --- ETAPA 5: Verificacion FINAL en Test bloqueado (entrenando en Train+Val = 5112 partidos) ---
    print("\n=== ETAPA 5: TEST FINAL BLOQUEADO (mismos 1279 partidos de V2) ===")
    y_trval = df_base["target"].iloc[:c_test].to_numpy()
    dist_trval = pd.Series(y_trval).value_counts(normalize=True).reindex([0, 1, 2], fill_value=0.0).to_numpy()
    ll_b_te, rps_b_te, acc_b_te = metricas(y_te, np.tile(dist_trval, (len(y_te), 1)))

    # V2 exacto en Test
    mod_v2 = crear_reglog(2.0)
    mod_v2.fit(df_base[FEATURES_V2].iloc[:c_test], y_trval)
    p_v2_te = mod_v2.predict_proba(df_base[FEATURES_V2].iloc[c_test:])
    ll_v2_te, rps_v2_te, acc_v2_te = metricas(y_te, p_v2_te)

    # Poisson V2 vs Dixon-Coles final (rho reajustado en Train+Val)
    rho_final, _ = ajustar_rho_dc(
        df_m["lam_l"].iloc[:c_test].to_numpy(),
        df_m["lam_v"].iloc[:c_test].to_numpy(),
        y_trval,
    )
    p_p_v2_te = probs_dc_batch(
        df_base["lam_l"].iloc[c_test:].to_numpy(),
        df_base["lam_v"].iloc[c_test:].to_numpy(),
        0.0,
    )
    p_dc_te = probs_dc_batch(
        df_m["lam_l"].iloc[c_test:].to_numpy(),
        df_m["lam_v"].iloc[c_test:].to_numpy(),
        rho_final,
    )
    ll_p2_te, rps_p2_te, acc_p2_te = metricas(y_te, p_p_v2_te)
    ll_dc_te, rps_dc_te, acc_dc_te = metricas(y_te, p_dc_te)

    # V3 RL y V3 Mezcla en Test
    mod_v3 = crear_reglog(mejor_alpha)
    mod_v3.fit(df_m[feats_actual].iloc[:c_test], y_trval)
    p_v3_rl_te = mod_v3.predict_proba(df_m[feats_actual].iloc[c_test:])
    p_v3_mix_te = mejor_w_rl * p_v3_rl_te + (1.0 - mejor_w_rl) * p_dc_te

    ll_v3r_te, rps_v3r_te, acc_v3r_te = metricas(y_te, p_v3_rl_te)
    ll_v3m_te, rps_v3m_te, acc_v3m_te = metricas(y_te, p_v3_mix_te)

    print(f"Baseline historico   -> LL: {ll_b_te:.4f} | RPS: {rps_b_te:.4f} | Acc: {acc_b_te:.3f}")
    print(f"V2 RL (anterior)     -> LL: {ll_v2_te:.4f} | RPS: {rps_v2_te:.4f} | Acc: {acc_v2_te:.3f}")
    print(f"Poisson V2 (rho=0)   -> LL: {ll_p2_te:.4f} | RPS: {rps_p2_te:.4f} | Acc: {acc_p2_te:.3f}")
    print(f"Dixon-Coles (r={rho_final:+.3f}) -> LL: {ll_dc_te:.4f} | RPS: {rps_dc_te:.4f} | Acc: {acc_dc_te:.3f}")
    print(f"V3 RL (alpha={mejor_alpha})    -> LL: {ll_v3r_te:.4f} | RPS: {rps_v3r_te:.4f} | Acc: {acc_v3r_te:.3f}")
    print(f"V3 Mezcla ({mejor_w_rl:.1f}/{1-mejor_w_rl:.1f})  -> LL: {ll_v3m_te:.4f} | RPS: {rps_v3m_te:.4f} | Acc: {acc_v3m_te:.3f}")

    diff_test = ll_v3m_te - ll_v2_te
    print(f"\nDiferencia V3 Mezcla vs V2 en Test -> LogLoss: {diff_test:+.4f} ({'MEJORA CONFIRMADA' if diff_test < 0 else 'NO MEJORA'})")

    reporte = {
        "config_etapa1": mejor_cfg,
        "rho_val": rho_val,
        "rho_final_trval": rho_final,
        "features_finales": feats_actual,
        "grupos_dejados": grupos_dejados,
        "grupos_descartados_en_combo": grupos_sacados_combo,
        "alpha_rl": mejor_alpha,
        "peso_rl": mejor_w_rl,
        "peso_dc": round(1.0 - mejor_w_rl, 2),
        "test_metrics": {
            "v2_ll": round(ll_v2_te, 4),
            "v3_rl_ll": round(ll_v3r_te, 4),
            "v3_mix_ll": round(ll_v3m_te, 4),
            "v3_mix_rps": round(rps_v3m_te, 4),
            "v3_mix_acc": round(acc_v3m_te, 3),
        },
    }
    ARCHIVO_REPORTE.write_text(json.dumps(reporte, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Reporte guardado en {ARCHIVO_REPORTE}")


if __name__ == "__main__":
    ejecutar()
