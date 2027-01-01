from __future__ import annotations

from datetime import timedelta
import json
import math
import os
from pathlib import Path
import sys
import time

import numpy as np
import pandas as pd
from sklearn.metrics import accuracy_score, log_loss

RAIZ = Path(__file__).resolve().parent.parent
os.chdir(RAIZ)
if str(RAIZ / "src") not in sys.path:
    sys.path.insert(0, str(RAIZ / "src"))

import entrenar_modelo as em  # noqa: E402
from parsear_pitchapi import norm_eq  # noqa: E402

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

OUT_JSON = RAIZ / "models" / "evaluar_v6_real.json"


def num(x, default=np.nan) -> float:
    if x is None or isinstance(x, bool):
        return default
    try:
        v = float(x)
        return v if math.isfinite(v) else default
    except (TypeError, ValueError):
        return default


def rps_score(y_true: np.ndarray, probs: np.ndarray) -> float:
    p = np.clip(probs, 1e-6, 1.0)
    p = p / p.sum(axis=1, keepdims=True)
    cp0 = p[:, 0]
    cp1 = p[:, 0] + p[:, 1]
    co0 = (y_true == 0).astype(np.float64)
    co1 = (y_true <= 1).astype(np.float64)
    return float(np.mean(0.5 * ((cp0 - co0) ** 2 + (cp1 - co1) ** 2)))


def metricas(y_true: np.ndarray, probs: np.ndarray) -> dict:
    p = np.clip(probs, 1e-6, 1.0)
    p = p / p.sum(axis=1, keepdims=True)
    return {
        "ll": float(log_loss(y_true, p, labels=[0, 1, 2])),
        "rps": rps_score(y_true, p),
        "acc": float(accuracy_score(y_true, np.argmax(p, axis=1)) * 100.0),
    }


def cargar_stats_enriquecido(df: pd.DataFrame) -> dict[str, np.ndarray]:
    n = len(df)
    cols = ("xg_l", "xg_v", "sib_l", "sib_v", "box_l", "box_v", "min_roja")
    arr = {c: np.full(n, np.nan, dtype=np.float64) for c in cols}
    arr["min_roja"][:] = 90.0

    st = pd.read_csv(em.ARCHIVO_STATS, encoding="utf-8-sig")
    st["fecha_dt"] = pd.to_datetime(st["fecha"], errors="coerce")
    idx_norm = {}
    for rec in st.to_dict("records"):
        dt = rec["fecha_dt"]
        if pd.isna(dt):
            continue
        key = (dt.strftime("%Y-%m-%d"), norm_eq(rec.get("equipo_local", "")), norm_eq(rec.get("equipo_visitante", "")))
        idx_norm[key] = rec

    cruz_norm = 0
    for i, r in enumerate(df.itertuples(index=False)):
        nl, nv = norm_eq(r.equipo_local), norm_eq(r.equipo_visitante)
        rec = None
        for off in (0, -1, 1):
            fk = (r.fecha + timedelta(days=off)).strftime("%Y-%m-%d")
            if (fk, nl, nv) in idx_norm:
                rec = idx_norm[(fk, nl, nv)]
                break
        if rec is None:
            continue
        xgl, xgv = num(rec.get("xg_l")), num(rec.get("xg_v"))
        if not (math.isfinite(xgl) and math.isfinite(xgv) and xgl >= 0 and xgv >= 0 and (xgl + xgv) > 0):
            continue
        arr["xg_l"][i] = xgl
        arr["xg_v"][i] = xgv
        arr["sib_l"][i] = num(rec.get("sib_l"))
        arr["sib_v"][i] = num(rec.get("sib_v"))
        arr["box_l"][i] = num(rec.get("box_l"))
        arr["box_v"][i] = num(rec.get("box_v"))

        rl, rv = num(rec.get("rojas_l"), 0.0), num(rec.get("rojas_v"), 0.0)
        ml, mv = num(rec.get("min_roja_l")), num(rec.get("min_roja_v"))
        if rl > 0 or rv > 0:
            cands = []
            if math.isfinite(ml) and ml > 0:
                cands.append(min(90.0, ml))
            if math.isfinite(mv) and mv > 0:
                cands.append(min(90.0, mv))
            arr["min_roja"][i] = min(cands) if cands else 60.0
        cruz_norm += 1

    arr["n_cruz"] = cruz_norm
    return arr


def correr_dc_xg_v6(
    df: pd.DataFrame,
    meta: dict,
    st: dict,
    xi: float,
    l2: float,
    red_mode: str = "none",
    cap_xg: float | None = None,
    w_sb: float = 0.0,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    n = len(df)
    lam_l_wf = np.full(n, 1.28, dtype=np.float64)
    lam_v_wf = np.full(n, 0.95, dtype=np.float64)
    valido_wf = np.zeros(n, dtype=bool)

    xg_l = st["xg_l"]
    xg_v = st["xg_v"]
    sib_l, sib_v = st["sib_l"], st["sib_v"]
    box_l, box_v = st["box_l"], st["box_v"]
    min_roja = st["min_roja"]

    # Construir senal cruda (cap_xg -> blend opcional con SIB + Box)
    sig_l = xg_l.copy()
    sig_v = xg_v.copy()
    ok_base = np.isfinite(sig_l) & np.isfinite(sig_v)
    if cap_xg is not None:
        sig_l[ok_base] = np.minimum(sig_l[ok_base], cap_xg)
        sig_v[ok_base] = np.minimum(sig_v[ok_base], cap_xg)
    if w_sb > 0.0:
        ok_sb = ok_base & np.isfinite(sib_l) & np.isfinite(sib_v) & np.isfinite(box_l) & np.isfinite(box_v)
        aux_l = 0.625 * (0.12 * sib_l[ok_sb]) + 0.375 * (0.045 * box_l[ok_sb])
        aux_v = 0.625 * (0.12 * sib_v[ok_sb]) + 0.375 * (0.045 * box_v[ok_sb])
        sig_l[ok_sb] = (1.0 - w_sb) * sig_l[ok_sb] + w_sb * aux_l
        sig_v[ok_sb] = (1.0 - w_sb) * sig_v[ok_sb] + w_sb * aux_v

    # Multiplicador de peso por roja
    w_red = np.ones(n, dtype=np.float64)
    if red_mode == "cliff70":
        w_red = np.where(min_roja < 70.0, 0.45, 1.0)
    elif red_mode == "smooth25":
        w_red = np.clip(min_roja / 90.0, 0.25, 1.0)
    elif red_mode == "smooth50":
        w_red = np.clip(min_roja / 90.0, 0.50, 1.0)
    elif red_mode == "exp_soft":
        # Menor castigo para rojas muy tardias, fuerte para expulsiones tempranas
        w_red = np.where(min_roja < 90.0, np.clip((min_roja / 90.0) ** 1.3, 0.20, 1.0), 1.0)

    fechas_d = meta["fechas_d"]
    gl_raw = meta["gl_raw"]
    gv_raw = meta["gv_raw"]
    id_l = meta["id_l"]
    id_v = meta["id_v"]
    inicios = meta["inicios"]
    fines = meta["fines"]
    min_stats = int(getattr(em, "MIN_STATS_DC_XG", 250))
    hfa_mult = float(getattr(em, "HFA_MULT_DC", 1.0))

    prev_x = None
    prev_nt = 0
    for ini, fin in zip(inicios, fines):
        if ini < 250:
            continue
        sl = slice(0, ini)
        ok_s = np.isfinite(sig_l[sl]) & np.isfinite(sig_v[sl])
        if int(ok_s.sum()) < min_stats:
            continue
        sum_sig = float(sig_l[sl][ok_s].sum() + sig_v[sl][ok_s].sum())
        if sum_sig <= 0.0:
            continue

        t_ref = fechas_d[ini]
        ih, ia = id_l[sl], id_v[sl]
        rat = float(gl_raw[sl][ok_s].sum() + gv_raw[sl][ok_s].sum()) / sum_sig
        gh = gl_raw[sl].copy()
        ga = gv_raw[sl].copy()
        gh[ok_s] = sig_l[sl][ok_s] * rat
        ga[ok_s] = sig_v[sl][ok_s] * rat

        w = np.exp(-xi * (t_ref - fechas_d[sl]) / 365.25) * w_red[sl]
        n_t = int(max(ih.max(), ia.max())) + 1

        x0 = np.zeros(2 * n_t + 2, dtype=np.float64)
        if prev_x is not None:
            x0[0], x0[1] = prev_x[0], prev_x[1]
            x0[2 : 2 + prev_nt] = prev_x[2 : 2 + prev_nt]
            x0[2 + n_t : 2 + n_t + prev_nt] = prev_x[2 + prev_nt : 2 + 2 * prev_nt]
        else:
            x0[0] = math.log(max(0.5, float(np.average(ga, weights=w))))
            x0[1] = math.log(max(0.5, float(np.average(gh, weights=w)))) - x0[0]

        x = em._ajustar_poisson_l2(ih, ia, gh, ga, w, n_t, l2, x0, maxiter=120)
        prev_x = x
        prev_nt = n_t

        mu, hfa = em._aplicar_mult_hfa(float(x[0]), float(x[1]), hfa_mult)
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

    return lam_l_wf, lam_v_wf, valido_wf


def main() -> None:
    xi0 = float(em.XI_MLE_XG)
    l20 = float(em.L2_MLE_XG)
    peso_rl = float(em.PESO_RL)
    peso_dc = float(em.PESO_DC)
    print(f"=== CONSTANTES ACTUALES V5 ===")
    print(
        f"XI_MLE={em.XI_MLE} | L2_MLE={em.L2_MLE} | XI_MLE_XG={xi0} | L2_MLE_XG={l20} | "
        f"MIN_STATS_DC_XG={em.MIN_STATS_DC_XG} | HFA_MULT_DC={em.HFA_MULT_DC} | "
        f"PESO_RL={peso_rl} | PESO_DC={peso_dc} | C_RL={em.C_RL}"
    )

    df = (
        pd.read_csv(em.ARCHIVO_LIMPIO, parse_dates=["fecha"], encoding="utf-8")
        .sort_values(["fecha", "equipo_local"])
        .reset_index(drop=True)
    )
    df_feat, estado = em.construir_variables_y_estado(df)
    if len(df_feat) != len(df):
        raise SystemExit(f"Mismatch len(df_feat)={len(df_feat)} != len(df)={len(df)}")
    mask_listo = df_feat["listo"].to_numpy(dtype=bool)
    df_modelo = df_feat[mask_listo].reset_index(drop=True)
    fechas_m = df["fecha"].to_numpy()[mask_listo]

    # Verificar cobertura exacta vs +/-1 dia + norm_eq
    xg_exact_l, _, cob_exact = em.cargar_xg_alineado(df)
    st_enr = cargar_stats_enriquecido(df)
    print(f"Partidos totales: {len(df)} | listos: {len(df_modelo)} | cobertura xG exacta={cob_exact} | norm+/-1d={st_enr['n_cruz']}")

    # Preparar meta para correr_dc_xg_v6
    locales = df["equipo_local"].astype(str).tolist()
    visitas = df["equipo_visitante"].astype(str).tolist()
    team_to_id = {}
    id_l = np.empty(len(df), dtype=np.int32)
    id_v = np.empty(len(df), dtype=np.int32)
    for i in range(len(df)):
        if locales[i] not in team_to_id:
            team_to_id[locales[i]] = len(team_to_id)
        if visitas[i] not in team_to_id:
            team_to_id[visitas[i]] = len(team_to_id)
        id_l[i] = team_to_id[locales[i]]
        id_v[i] = team_to_id[visitas[i]]
    periodos = df["fecha"].dt.to_period("M").to_numpy()
    cambios = np.flatnonzero(periodos[1:] != periodos[:-1]) + 1
    meta = {
        "fechas_d": (df["fecha"] - df["fecha"].iloc[0]).dt.days.to_numpy(dtype=np.float64),
        "gl_raw": df["goles_local"].to_numpy(dtype=np.float64),
        "gv_raw": df["goles_visitante"].to_numpy(dtype=np.float64),
        "id_l": id_l,
        "id_v": id_v,
        "inicios": np.concatenate([[0], cambios]),
        "fines": np.concatenate([cambios, [len(df)]]),
    }

    corte = int(len(df_modelo) * 0.8)
    X_train = df_modelo[em.FEATURES].iloc[:corte]
    y_train = df_modelo["target"].iloc[:corte].to_numpy()
    X_test = df_modelo[em.FEATURES].iloc[corte:]
    y_test = df_modelo["target"].iloc[corte:].to_numpy()
    fechas_test = pd.to_datetime(fechas_m[corte:])

    mod_rl = em.crear_reglog()
    mod_rl.fit(X_train, y_train)
    p_rl_test = mod_rl.predict_proba(X_test)

    rho_v4 = em.ajustar_rho_dc(
        df_modelo["lam_l"].iloc[:corte].to_numpy(),
        df_modelo["lam_v"].iloc[:corte].to_numpy(),
        y_train,
    )
    p_dc_v4 = em.probs_dc_batch(
        df_modelo["lam_l"].iloc[corte:].to_numpy(),
        df_modelo["lam_v"].iloc[corte:].to_numpy(),
        rho_v4,
    )
    p_mix_v4 = peso_rl * p_rl_test + peso_dc * p_dc_v4

    m_xg = df_modelo["dc_xg_row"].iloc[corte:].to_numpy(dtype=bool)
    idx_xg = np.flatnonzero(m_xg)
    mid = len(idx_xg) // 2
    idx_dev = idx_xg[:mid]
    idx_hld = idx_xg[mid:]
    print(
        f"Test total: {len(y_test)} ({fechas_test.min().date()}..{fechas_test.max().date()}) | "
        f"Subconjunto xG activo: n={len(idx_xg)}\n"
        f"  Dev (mitad 1):     n={len(idx_dev)} ({fechas_test[idx_dev[0]].date()}..{fechas_test[idx_dev[-1]].date()})\n"
        f"  Holdout (mitad 2): n={len(idx_hld)} ({fechas_test[idx_hld[0]].date()}..{fechas_test[idx_hld[-1]].date()})\n"
    )

    lam_l_v4_m = df_modelo["lam_l"].to_numpy(dtype=np.float64)
    lam_v_v4_m = df_modelo["lam_v"].to_numpy(dtype=np.float64)

    # Grilla enfocada en las senales ganadoras de los experimentos previos
    xis_grid = sorted({round(v, 2) for v in (xi0, max(0.15, xi0 * 0.6), xi0 * 0.8, min(1.5, xi0 * 1.4))})
    l2s_grid = sorted({round(v, 1) for v in (l20, l20 * 1.5, l20 * 2.5)})

    configs = [
        ("V5_actual (exacto)", xi0, l20, "none", None, 0.0, False),
        ("V5 + norm+/-1d", xi0, l20, "none", None, 0.0, True),
        ("roja cliff70", xi0, l20, "cliff70", None, 0.0, True),
        ("roja smooth25", xi0, l20, "smooth25", None, 0.0, True),
        ("roja smooth50", xi0, l20, "smooth50", None, 0.0, True),
        ("roja exp_soft", xi0, l20, "exp_soft", None, 0.0, True),
        ("cap 3.0", xi0, l20, "none", 3.0, 0.0, True),
        ("cap 2.8", xi0, l20, "none", 2.8, 0.0, True),
        ("SIB+Box (w=0.25)", xi0, l20, "none", None, 0.25, True),
        ("SIB+Box (w=0.40)", xi0, l20, "none", None, 0.40, True),
        ("roja smooth25 + cap 2.8", xi0, l20, "smooth25", 2.8, 0.0, True),
        ("roja smooth50 + cap 2.8", xi0, l20, "smooth50", 2.8, 0.0, True),
        ("roja smooth25 + SIB+Box .25", xi0, l20, "smooth25", None, 0.25, True),
        ("roja smooth25 + SIB+Box .40", xi0, l20, "smooth25", None, 0.40, True),
        ("roja smooth25 + cap2.8 + SB.25", xi0, l20, "smooth25", 2.8, 0.25, True),
        ("roja smooth50 + cap2.8 + SB.40", xi0, l20, "smooth50", 2.8, 0.40, True),
    ]
    for xi in xis_grid:
        for l2 in l2s_grid:
            if abs(xi - xi0) < 1e-6 and abs(l2 - l20) < 1e-6:
                continue
            configs.append((f"xi={xi} l2={l2} + sm25", xi, l2, "smooth25", None, 0.0, True))
    # Tambien probar xi/l2 extra con smooth50 + cap2.8
    for xi, l2 in ((xis_grid[0], l2s_grid[-1]), (xis_grid[-1], l2s_grid[-1])):
        configs.append((f"xi={xi} l2={l2} sm50 cap2.8", xi, l2, "smooth50", 2.8, 0.0, True))
        configs.append((f"xi={xi} l2={l2} sm25 SB.25", xi, l2, "smooth25", None, 0.25, True))

    # Construir version de st con solo cruce exacto para comparar contra V5 actual
    st_exact = dict(st_enr)
    st_exact["xg_l"] = xg_exact_l
    _, xg_exact_v, _ = em.cargar_xg_alineado(df)
    st_exact["xg_v"] = xg_exact_v

    resultados = []
    cache_preds = {}
    t0 = time.time()
    for nm, xi, l2, rm, cap, wsb, use_norm in configs:
        st_use = st_enr if use_norm else st_exact
        ll_wf, lv_wf, val_wf = correr_dc_xg_v6(df, meta, st_use, xi, l2, rm, cap, wsb)
        ll_m = np.where(val_wf[mask_listo], ll_wf[mask_listo], lam_l_v4_m)
        lv_m = np.where(val_wf[mask_listo], lv_wf[mask_listo], lam_v_v4_m)

        rho = em.ajustar_rho_dc(ll_m[:corte], lv_m[:corte], y_train)
        p_dc = em.probs_dc_batch(ll_m[corte:], lv_m[corte:], rho)
        p_mix = peso_rl * p_rl_test + peso_dc * p_dc

        m_dev = metricas(y_test[idx_dev], p_mix[idx_dev])
        m_hld = metricas(y_test[idx_hld], p_mix[idx_hld])
        m_xg_tot = metricas(y_test[idx_xg], p_mix[idx_xg])
        m_dc_xg = metricas(y_test[idx_xg], p_dc[idx_xg])
        m_all = metricas(y_test, p_mix)

        resultados.append({
            "nombre": nm, "xi": xi, "l2": l2, "red_mode": rm, "cap_xg": cap, "w_sb": wsb, "use_norm": use_norm,
            "rho": round(float(rho), 4),
            "dev_ll": round(m_dev["ll"], 5),
            "hld_ll": round(m_hld["ll"], 5),
            "xg_ll": round(m_xg_tot["ll"], 5),
            "xg_rps": round(m_xg_tot["rps"], 5),
            "xg_acc": round(m_xg_tot["acc"], 2),
            "dc_xg_ll": round(m_dc_xg["ll"], 5),
            "all_ll": round(m_all["ll"], 5),
        })
        cache_preds[nm] = (p_dc, p_mix, ll_m[corte:], lv_m[corte:])

    print(f"Corridos {len(configs)} modelos en {time.time() - t0:.1f}s\n")
    v5 = next(r for r in resultados if r["nombre"].startswith("V5_actual"))
    m4_xg = metricas(y_test[idx_xg], p_mix_v4[idx_xg])
    print(f"Referencia V4 (goles) en xG activo -> LL={m4_xg['ll']:.5f} | RPS={m4_xg['rps']:.5f} | 1X2={m4_xg['acc']:.2f}%\n")

    print(f"{'Candidato':<32} {'Dev LL':>8} {'Hld LL':>8} {'xG LL':>8} {'dV5':>8} {'RPS':>7} {'1X2':>6} {'DC_LL':>8} {'OK2':>4}")
    print("-" * 102)
    for r in sorted(resultados, key=lambda x: x["xg_ll"]):
        ok2 = "SI" if (r["dev_ll"] < v5["dev_ll"] and r["hld_ll"] < v5["hld_ll"]) else "-"
        print(
            f"{r['nombre']:<32} {r['dev_ll']:>8.5f} {r['hld_ll']:>8.5f} {r['xg_ll']:>8.5f} "
            f"{r['xg_ll']-v5['xg_ll']:>+8.5f} {r['xg_rps']:>7.5f} {r['xg_acc']:>5.2f}% {r['dc_xg_ll']:>8.5f} {ok2:>4}"
        )

    # Chequeo extra 1: peso RL / DC (evaluado por Dev -> Holdout)
    winners = [r for r in resultados if r["dev_ll"] < v5["dev_ll"] and r["hld_ll"] < v5["hld_ll"]]
    best = min(winners, key=lambda x: x["dev_ll"]) if winners else min(resultados, key=lambda x: x["dev_ll"])
    print(f"\n=== PRUEBA PESO RL/DC sobre '{best['nombre']}' ===")
    p_dc_b, _, ll_b, lv_b = cache_preds[best["nombre"]]
    for w_dc in (0.35, 0.45, 0.50, 0.60, 0.70, 0.80, 1.00):
        pm = (1.0 - w_dc) * p_rl_test + w_dc * p_dc_b
        md = metricas(y_test[idx_dev], pm[idx_dev])
        mh = metricas(y_test[idx_hld], pm[idx_hld])
        mt = metricas(y_test[idx_xg], pm[idx_xg])
        print(f"  RL={1-w_dc:.2f} / DC={w_dc:.2f} -> Dev={md['ll']:.5f} | Hld={mh['ll']:.5f} | xG={mt['ll']:.5f} | 1X2={mt['acc']:.2f}%")

    # Chequeo extra 2: alimentar lam_l_dc/lam_v_dc en RL al predecir (sin cambiar las 16 FEATURES)
    diff_chk = float(np.max(np.abs(df_modelo["log_lam_diff"] - np.log(df_modelo["lam_l"] / df_modelo["lam_v"]))))
    if diff_chk < 1e-3:
        X_t_dc = X_test.copy()
        X_t_dc.loc[X_t_dc.index[idx_xg], "lam_l"] = ll_b[idx_xg]
        X_t_dc.loc[X_t_dc.index[idx_xg], "lam_v"] = lv_b[idx_xg]
        X_t_dc.loc[X_t_dc.index[idx_xg], "log_lam_diff"] = np.log(ll_b[idx_xg] / lv_b[idx_xg])
        p_rl_dc = mod_rl.predict_proba(X_t_dc)
        pm_rl_dc = peso_rl * p_rl_dc + peso_dc * p_dc_b
        m_o = metricas(y_test[idx_xg], peso_rl * p_rl_test[idx_xg] + peso_dc * p_dc_b[idx_xg])
        m_n = metricas(y_test[idx_xg], pm_rl_dc[idx_xg])
        print(f"\n=== ALIMENTAR LAMBDAS xG EN LA RL (mismas 16 FEATURES) ===")
        print(f"  RL con lam goles -> xG LL={m_o['ll']:.5f} | RPS={m_o['rps']:.5f} | 1X2={m_o['acc']:.2f}%")
        print(f"  RL con lam xG    -> xG LL={m_n['ll']:.5f} | RPS={m_n['rps']:.5f} | 1X2={m_n['acc']:.2f}%")

    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(json.dumps({"v5": v5, "best_dev": best, "resultados": resultados}, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\n[OK] Guardado {OUT_JSON}")


if __name__ == "__main__":
    main()