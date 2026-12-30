from __future__ import annotations

import math
from pathlib import Path
import sys
import warnings

import numpy as np
import pandas as pd
from scipy.optimize import minimize
from sklearn.metrics import accuracy_score, log_loss

warnings.filterwarnings("ignore")
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ / "src"))
import entrenar_modelo as em


def clip_norm(p: np.ndarray) -> np.ndarray:
    p = np.clip(p, 1e-6, 1.0)
    return p / p.sum(axis=1, keepdims=True)


def metricas(y: np.ndarray, p: np.ndarray):
    pred = p.argmax(axis=1)
    ll = float(log_loss(y, p, labels=[0, 1, 2]))
    rps = float(em.calcular_rps(y, p))
    acc = float(accuracy_score(y, pred) * 100.0)
    t2 = float(np.mean((np.argsort(-p, axis=1)[:, :2] == y[:, None]).any(axis=1)) * 100.0)
    ne = y != 1
    dnb = float(((p[ne, 2] > p[ne, 0]).astype(int) == (y[ne] == 2).astype(int)).mean() * 100.0)
    cm = p.max(axis=1) >= 0.50
    a50 = float(accuracy_score(y[cm], pred[cm]) * 100.0) if cm.sum() else float("nan")
    return ll, rps, acc, t2, dnb, a50, int(cm.sum())


def main() -> None:
    df = (
        pd.read_csv(RAIZ / "data" / "partidos_arg.csv", parse_dates=["fecha"], encoding="utf-8")
        .sort_values(["fecha", "equipo_local"])
        .reset_index(drop=True)
    )
    st = pd.read_csv(RAIZ / "data" / "stats_arg.csv", encoding="utf-8-sig")
    df_f, _ = em.construir_variables_y_estado(df)
    assert len(df_f) == len(df), "Desfasaje filas CSV vs features"

    n = len(df)
    fechas = df["fecha"]
    years = fechas.dt.year.to_numpy(np.int32)
    d_days = (fechas - fechas.min()).dt.days.to_numpy(np.float64)
    locs = df["equipo_local"].astype(str).tolist()
    viss = df["equipo_visitante"].astype(str).tolist()
    gl = df["goles_local"].to_numpy(np.float64)
    gv = df["goles_visitante"].to_numpy(np.float64)
    gd = gl - gv
    y_all = df_f["target"].to_numpy(np.int32)
    listo = df_f["listo"].to_numpy(bool)
    X_base = df_f[em.FEATURES].to_numpy(np.float64)
    em_ll = df_f["lam_l"].to_numpy(np.float64)
    em_lv = df_f["lam_v"].to_numpy(np.float64)

    # Alinear stats_arg.csv al orden exacto de df
    st["fecha_iso"] = pd.to_datetime(st["fecha"], errors="coerce").dt.strftime("%Y-%m-%d")
    st_map = {}
    for rec in st.to_dict("records"):
        st_map[(rec["fecha_iso"], str(rec["equipo_local"]), str(rec["equipo_visitante"]))] = rec

    stat_cols = [
        "xg", "npxg", "xgot", "xg_op", "xg_sp", "big_ch",
        "sot", "tiros", "sib", "box", "poss", "corners",
        "rojas", "min_roja", "amarillas",
    ]
    arr_l = {c: np.full(n, np.nan, dtype=np.float64) for c in stat_cols}
    arr_v = {c: np.full(n, np.nan, dtype=np.float64) for c in stat_cols}
    matched = np.zeros(n, dtype=bool)

    for i in range(n):
        f_iso = fechas.iloc[i].strftime("%Y-%m-%d")
        rec = st_map.get((f_iso, locs[i], viss[i]))
        if rec is None:
            continue
        matched[i] = True
        for c in stat_cols:
            for suf, arr in (("l", arr_l), ("v", arr_v)):
                val = rec.get(f"{c}_{suf}")
                try:
                    fv = float(val)
                    if math.isfinite(fv):
                        arr[c][i] = fv
                except (TypeError, ValueError):
                    pass

    m25 = years == 2025
    m26 = years == 2026
    print("=== 0) COBERTURA REAL EN partidos_arg.csv ===")
    print(f"  2025: {int(matched[m25].sum())}/{int(m25.sum())} partidos ({matched[m25].mean()*100:.1f}%)")
    print(f"  2026: {int(matched[m26].sum())}/{int(m26.sum())} partidos ({matched[m26].mean()*100:.1f}%)")
    for c in ("xg", "npxg", "xgot", "sot", "big_ch", "box", "rojas"):
        ok = np.isfinite(arr_l[c]) & np.isfinite(arr_v[c])
        if ok.sum():
            print(f"    {c:<7}: n={int(ok.sum()):4d} | prom L={arr_l[c][ok].mean():.2f}, V={arr_v[c][ok].mean():.2f} (goles L={gl[ok].mean():.2f}, V={gv[ok].mean():.2f})")

    # Multiplicador por roja para downweight de partidos con expulsion dispar
    roja_ok = np.isfinite(arr_l["rojas"]) & np.isfinite(arr_v["rojas"])
    roja_mult = np.ones(n, dtype=np.float64)
    n_roja_disp = 0
    for i in range(n):
        if roja_ok[i] and arr_l["rojas"][i] != arr_v["rojas"][i]:
            n_roja_disp += 1
            mins = [x for x in (arr_l["min_roja"][i], arr_v["min_roja"][i]) if math.isfinite(x) and 0 < x < 95]
            roja_mult[i] = float(np.clip(math.sqrt(min(mins) / 90.0), 0.35, 1.0)) if mins else 0.50
    print(f"  Partidos con rojas dispares (amortiguables): {n_roja_disp}")

    # Baseline V4 walk-forward exacto en 2025 y 2026
    p_rl_v4 = np.full((n, 3), np.nan, dtype=np.float64)
    p_dc_v4 = np.full((n, 3), np.nan, dtype=np.float64)
    p_v4 = np.full((n, 3), np.nan, dtype=np.float64)
    rho_by_yr = {}
    PESO_RL = float(em.PESO_RL)
    PESO_DC = float(em.PESO_DC)

    for yr in (2025, 2026):
        tr = listo & (years < yr)
        te = listo & (years == yr)
        rho = em.ajustar_rho_dc(em_ll[tr], em_lv[tr], y_all[tr])
        rho_by_yr[yr] = float(rho)
        p_dc_v4[te] = clip_norm(em.probs_dc_batch(em_ll[te], em_lv[te], rho))
        mod = em.crear_reglog()
        mod.fit(X_base[tr], y_all[tr])
        p_rl_v4[te] = clip_norm(mod.predict_proba(X_base[te]))
        p_v4[te] = clip_norm(PESO_RL * p_rl_v4[te] + PESO_DC * p_dc_v4[te])

    idx_25h2_26 = listo & (fechas >= "2025-07-01")
    idx_26 = listo & (years == 2026)

    # === 1) SENAL PURA: EMAs estrictamente pre-partido en 2025-2026 ===
    print("\n=== 1) CORRELACION CON DIFERENCIA DE GOLES REAL (pre-partido, 2025-07 a 2026-12) ===")
    alpha = 0.12
    ema_feats = {}
    cand_defs = [("goles_csv", gl, gv)] + [(c, arr_l[c], arr_v[c]) for c in ("xg", "npxg", "xgot", "xg_op", "xg_sp", "big_ch", "sot", "tiros", "sib", "box", "poss", "corners")]
    for nombre, fl, fv in cand_defs:
        st_e = {}
        out = np.zeros(n, dtype=np.float64)
        cnt = {}
        ok_cnt = np.zeros(n, dtype=bool)
        for i in range(n):
            if years[i] < 2025:
                continue
            el, ev = locs[i], viss[i]
            out[i] = st_e.get(el, 0.0) - st_e.get(ev, 0.0)
            ok_cnt[i] = cnt.get(el, 0) >= 5 and cnt.get(ev, 0) >= 5
            if math.isfinite(fl[i]) and math.isfinite(fv[i]):
                d = fl[i] - fv[i]
                st_e[el] = (1.0 - alpha) * st_e.get(el, 0.0) + alpha * d
                st_e[ev] = (1.0 - alpha) * st_e.get(ev, 0.0) + alpha * (-d)
                cnt[el] = cnt.get(el, 0) + 1
                cnt[ev] = cnt.get(ev, 0) + 1
        ema_feats[nombre] = out
        mk = idx_25h2_26 & ok_cnt
        if mk.sum() >= 100 and np.std(out[mk]) > 1e-8:
            r_all = float(np.corrcoef(gd[mk], out[mk])[0, 1])
            mk26 = idx_26 & ok_cnt
            r_26 = float(np.corrcoef(gd[mk26], out[mk26])[0, 1])
            print(f"  EMA {nombre:<10} | corr(25H2+26, n={int(mk.sum()):3d})={r_all:+.4f} | corr(26, n={int(mk26.sum()):3d})={r_26:+.4f}")

    # Residuales "merito vs goles" (xG - goles, etc.) + roja previa + amarillas previas
    res_feats = {}
    for nombre in ("xg", "npxg", "xgot", "sot", "big_ch"):
        fl, fv = arr_l[nombre], arr_v[nombre]
        ok_tr = m25 & np.isfinite(fl) & np.isfinite(fv)
        if ok_tr.sum() < 100:
            continue
        ratio = (gl[ok_tr].sum() + gv[ok_tr].sum()) / max(fl[ok_tr].sum() + fv[ok_tr].sum(), 1.0)
        st_res = {}
        out = np.zeros(n, dtype=np.float64)
        for i in range(n):
            if years[i] < 2025:
                continue
            el, ev = locs[i], viss[i]
            out[i] = st_res.get(el, 0.0) - st_res.get(ev, 0.0)
            if math.isfinite(fl[i]) and math.isfinite(fv[i]):
                d_merito = (fl[i] - fv[i]) * ratio - (gl[i] - gv[i])
                st_res[el] = (1.0 - alpha) * st_res.get(el, 0.0) + alpha * d_merito
                st_res[ev] = (1.0 - alpha) * st_res.get(ev, 0.0) + alpha * (-d_merito)
        res_feats[f"merito_{nombre}"] = out

    # Roja y amarillas en partido previo (proxy de suspendidos / desgaste)
    prev_roja_arr = np.zeros(n, dtype=np.float64)
    prev_ama_arr = np.zeros(n, dtype=np.float64)
    last_r, last_a, last_f = {}, {}, {}
    for i in range(n):
        if years[i] < 2025:
            continue
        el, ev, f = locs[i], viss[i], fechas.iloc[i]
        rl_p = last_r.get(el, 0.0) if (el in last_f and (f - last_f[el]).days <= 21) else 0.0
        rv_p = last_r.get(ev, 0.0) if (ev in last_f and (f - last_f[ev]).days <= 21) else 0.0
        al_p = last_a.get(el, 0.0) if (el in last_f and (f - last_f[el]).days <= 21) else 0.0
        av_p = last_a.get(ev, 0.0) if (ev in last_f and (f - last_f[ev]).days <= 21) else 0.0
        prev_roja_arr[i] = rv_p - rl_p  # positivo favorece al local (rival viene con roja)
        prev_ama_arr[i] = av_p - al_p
        if roja_ok[i]:
            last_r[el] = 1.0 if arr_l["rojas"][i] > 0 else 0.0
            last_r[ev] = 1.0 if arr_v["rojas"][i] > 0 else 0.0
        if math.isfinite(arr_l["amarillas"][i]) and math.isfinite(arr_v["amarillas"][i]):
            last_a[el] = arr_l["amarillas"][i]
            last_a[ev] = arr_v["amarillas"][i]
        last_f[el] = last_f[ev] = f
    res_feats["roja_prev_advL"] = prev_roja_arr
    res_feats["ama_prev_advL"] = prev_ama_arr

    # === 2) DIXON-COLES QUASI-POISSON MLE (goles <=2024 + stats 2025-2026) ===
    equipos = sorted(set(locs) | set(viss))
    t2i = {e: i for i, e in enumerate(equipos)}
    n_t = len(equipos)
    h_ids = np.array([t2i[x] for x in locs], dtype=np.int32)
    a_ids = np.array([t2i[x] for x in viss], dtype=np.int32)
    XI = float(em.XI_MLE)
    L2_T = float(em.L2_MLE)

    def fit_qp(tr_end: int, stat_key: str | None, w_stat: float, damp_roja: bool, x0=None, mix_keys=None):
        n_p = 2 + 2 * n_t
        if x0 is None:
            x0 = np.zeros(n_p, dtype=np.float64)
            x0[0] = math.log(max(float(gv[:tr_end].mean()), 0.5))
            x0[1] = 0.25

        hi, ai = h_ids[:tr_end], a_ids[:tr_end]
        yl = gl[:tr_end].copy()
        yv = gv[:tr_end].copy()

        if mix_keys is not None:
            # mix_keys: list of (key, weight), remainder goes to goles
            w_sum = 0.0
            comp_l = np.zeros(tr_end, dtype=np.float64)
            comp_v = np.zeros(tr_end, dtype=np.float64)
            ok_all = np.ones(tr_end, dtype=bool)
            for k, wk in mix_keys:
                ok_k = np.isfinite(arr_l[k][:tr_end]) & np.isfinite(arr_v[k][:tr_end])
                ok_all &= ok_k
            if ok_all.sum() >= 30:
                g_tot = float(gl[:tr_end][ok_all].sum() + gv[:tr_end][ok_all].sum())
                for k, wk in mix_keys:
                    sk_l, sk_v = arr_l[k][:tr_end], arr_v[k][:tr_end]
                    s_tot = max(float(sk_l[ok_all].sum() + sk_v[ok_all].sum()), 1.0)
                    rat = g_tot / s_tot
                    comp_l[ok_all] += wk * (sk_l[ok_all] * rat)
                    comp_v[ok_all] += wk * (sk_v[ok_all] * rat)
                    w_sum += wk
                yl[ok_all] = comp_l[ok_all] + (1.0 - w_sum) * gl[:tr_end][ok_all]
                yv[ok_all] = comp_v[ok_all] + (1.0 - w_sum) * gv[:tr_end][ok_all]
        elif stat_key is not None and w_stat > 0.0:
            sl, sv = arr_l[stat_key][:tr_end], arr_v[stat_key][:tr_end]
            ok_s = np.isfinite(sl) & np.isfinite(sv)
            if ok_s.sum() >= 30:
                rat = float(gl[:tr_end][ok_s].sum() + gv[:tr_end][ok_s].sum()) / max(float(sl[ok_s].sum() + sv[ok_s].sum()), 1.0)
                yl[ok_s] = w_stat * (sl[ok_s] * rat) + (1.0 - w_stat) * gl[:tr_end][ok_s]
                yv[ok_s] = w_stat * (sv[ok_s] * rat) + (1.0 - w_stat) * gv[:tr_end][ok_s]

        w = np.exp(-XI * (d_days[tr_end] - d_days[:tr_end]) / 365.25)
        if damp_roja:
            w = w * roja_mult[:tr_end]

        def lg(x):
            mu, h0 = x[0], x[1]
            atk = x[2 : 2 + n_t]
            dfn = x[2 + n_t :]
            el_ = mu + h0 + atk[hi] + dfn[ai]
            ev_ = mu + atk[ai] + dfn[hi]
            ll = np.exp(np.clip(el_, -5.0, 5.0))
            lv = np.exp(np.clip(ev_, -5.0, 5.0))
            loss = float(np.sum(w * ((ll - yl * el_) + (lv - yv * ev_)))) + 0.5 * L2_T * float(np.sum(atk * atk) + np.sum(dfn * dfn))
            rl = w * (ll - yl)
            rv = w * (lv - yv)
            g = np.empty(n_p, dtype=np.float64)
            g[0] = float(np.sum(rl + rv))
            g[1] = float(np.sum(rl))
            g[2 : 2 + n_t] = np.bincount(hi, weights=rl, minlength=n_t) + np.bincount(ai, weights=rv, minlength=n_t) + L2_T * atk
            g[2 + n_t :] = np.bincount(ai, weights=rl, minlength=n_t) + np.bincount(hi, weights=rv, minlength=n_t) + L2_T * dfn
            return loss, g

        return minimize(lg, x0, jac=True, method="L-BFGS-B", options={"maxiter": 250, "ftol": 1e-9}).x

    def wf_dc(stat_key=None, w_stat=0.0, damp_roja=False, step=25, mix_keys=None):
        ll_o = np.full(n, np.nan, dtype=np.float64)
        lv_o = np.full(n, np.nan, dtype=np.float64)
        p_o = np.full((n, 3), np.nan, dtype=np.float64)
        pos = int(np.searchsorted(years, 2025))
        while pos < n and pos > 0 and d_days[pos] == d_days[pos - 1]:
            pos += 1
        x_prev = None
        while pos < n:
            fin = min(pos + step, n)
            while fin < n and d_days[fin] == d_days[fin - 1]:
                fin += 1
            x_prev = fit_qp(pos, stat_key, w_stat, damp_roja, x0=x_prev, mix_keys=mix_keys)
            mu, h0 = x_prev[0], x_prev[1]
            atk = x_prev[2 : 2 + n_t]
            dfn = x_prev[2 + n_t :]
            hi, ai = h_ids[pos:fin], a_ids[pos:fin]
            ll_s = np.exp(np.clip(mu + h0 + atk[hi] + dfn[ai], -5.0, 5.0))
            lv_s = np.exp(np.clip(mu + atk[ai] + dfn[hi], -5.0, 5.0))
            ll_o[pos:fin] = ll_s
            lv_o[pos:fin] = lv_s
            for k in range(pos, fin):
                yr_k = int(years[k])
                rho_k = rho_by_yr.get(yr_k, rho_by_yr[2025])
                p_o[k] = em.probs_dc_batch(np.array([ll_o[k]]), np.array([lv_o[k]]), rho_k)[0]
            pos = fin
        return ll_o, lv_o, clip_norm(p_o)

    print(f"\n=== 2) DIXON-COLES QUASI-POISSON CON STATS (sin fuga, paso=25 PJ, xi={XI}, l2={L2_T}) ===", flush=True)
    configs = [
        ("Goles puro (ref QP)",       None,     0.0, False, None),
        ("Goles + damp roja",         None,     0.0, True,  None),
        ("50% xG + 50% goles",        "xg",     0.5, False, None),
        ("75% xG + 25% goles",        "xg",     0.75, False, None),
        ("100% xG",                   "xg",     1.0, False, None),
        ("100% xG + damp roja",       "xg",     1.0, True,  None),
        ("100% npxG",                 "npxg",   1.0, False, None),
        ("100% npxG + damp roja",     "npxg",   1.0, True,  None),
        ("100% xGOT",                 "xgot",   1.0, False, None),
        ("100% SOT",                  "sot",    1.0, False, None),
        ("100% big_ch",               "big_ch", 1.0, False, None),
        ("100% box (area rival)",     "box",    1.0, False, None),
        ("100% sib (tiros area)",     "sib",    1.0, False, None),
        ("Mix 50%npxG+25%xG+25%gol",  None,     0.0, True,  [("npxg", 0.50), ("xg", 0.25)]),
        ("Mix 40%npxG+30%sot+30%gol", None,     0.0, True,  [("npxg", 0.40), ("sot", 0.30)]),
        ("Mix 45%npxG+25%bigch+30%g", None,     0.0, True,  [("npxg", 0.45), ("big_ch", 0.25)]),
    ]

    ref_dc_h2 = ref_dc_26 = None
    ref_bl_h2 = ref_bl_26 = None
    dc_results = {}

    m_v4_h2 = metricas(y_all[idx_25h2_26], p_v4[idx_25h2_26])
    m_v4_26 = metricas(y_all[idx_26], p_v4[idx_26])
    print(f"  [BASE V4 ACTUAL 16f]        | 25H2+26 LL={m_v4_h2[0]:.5f} Acc={m_v4_h2[2]:.2f}% SE={m_v4_h2[4]:.1f}% C50={m_v4_h2[5]:.1f}%({m_v4_h2[6]}) | 2026 LL={m_v4_26[0]:.5f} Acc={m_v4_26[2]:.2f}% SE={m_v4_26[4]:.1f}% C50={m_v4_26[5]:.1f}%({m_v4_26[6]})")
    m_dcv4_h2 = metricas(y_all[idx_25h2_26], p_dc_v4[idx_25h2_26])
    m_dcv4_26 = metricas(y_all[idx_26], p_dc_v4[idx_26])
    print(f"  [DC ACTUAL entrenar_m]      | 25H2+26 LL={m_dcv4_h2[0]:.5f} Acc={m_dcv4_h2[2]:.2f}% SE={m_dcv4_h2[4]:.1f}% C50={m_dcv4_h2[5]:.1f}%({m_dcv4_h2[6]}) | 2026 LL={m_dcv4_26[0]:.5f} Acc={m_dcv4_26[2]:.2f}% SE={m_dcv4_26[4]:.1f}% C50={m_dcv4_26[5]:.1f}%({m_dcv4_26[6]})\n")

    print("  --- SOLO DIXON-COLES (comparado vs Goles puro QP) ---")
    for lbl, sk, ws, dr, mkx in configs:
        ll_o, lv_o, pdc = wf_dc(sk, ws, dr, step=25, mix_keys=mkx)
        dc_results[lbl] = (ll_o, lv_o, pdc)
        mh2 = metricas(y_all[idx_25h2_26], pdc[idx_25h2_26])
        m26_ = metricas(y_all[idx_26], pdc[idx_26])
        if ref_dc_h2 is None:
            ref_dc_h2, ref_dc_26 = mh2, m26_
        print(
            f"  {lbl:<27} | 25H2+26 LL={mh2[0]:.5f} ({mh2[0]-ref_dc_h2[0]:+.5f}) Acc={mh2[2]:.2f}% SE={mh2[4]:.1f}% C50={mh2[5]:.1f}%({mh2[6]}) "
            f"| 2026 LL={m26_[0]:.5f} ({m26_[0]-ref_dc_26[0]:+.5f}) Acc={m26_[2]:.2f}% SE={m26_[4]:.1f}% C50={m26_[5]:.1f}%({m26_[6]})",
            flush=True,
        )

    print("\n  --- MEZCLA V4 (0.55 RL actual + 0.45 DC nuevo) ---")
    best_bl_lbl, best_bl_ll = None, 999.0
    for lbl, _, _, _, _ in configs:
        _, _, pdc = dc_results[lbl]
        pbl = clip_norm(PESO_RL * p_rl_v4 + PESO_DC * pdc)
        mh2 = metricas(y_all[idx_25h2_26], pbl[idx_25h2_26])
        m26_ = metricas(y_all[idx_26], pbl[idx_26])
        if ref_bl_h2 is None:
            ref_bl_h2, ref_bl_26 = mh2, m26_
        print(
            f"  {lbl:<27} | 25H2+26 LL={mh2[0]:.5f} ({mh2[0]-ref_bl_h2[0]:+.5f}) Acc={mh2[2]:.2f}% SE={mh2[4]:.1f}% C50={mh2[5]:.1f}%({mh2[6]}) "
            f"| 2026 LL={m26_[0]:.5f} ({m26_[0]-ref_bl_26[0]:+.5f}) Acc={m26_[2]:.2f}% SE={m26_[4]:.1f}% C50={m26_[5]:.1f}%({m26_[6]})"
        )
        if mh2[0] < best_bl_ll:
            best_bl_ll = mh2[0]
            best_bl_lbl = lbl

    # Sensibilidad del peso del mejor DC con stats dentro de V4
    if best_bl_lbl:
        print(f"\n  --- SENSIBILIDAD PESO DC PARA '{best_bl_lbl}' (diagnostico, no tuneado) ---")
        _, _, pdc_best = dc_results[best_bl_lbl]
        for wd in (0.45, 0.60, 0.75, 0.90, 1.00):
            pbl = clip_norm((1.0 - wd) * p_rl_v4 + wd * pdc_best)
            mh2 = metricas(y_all[idx_25h2_26], pbl[idx_25h2_26])
            m26_ = metricas(y_all[idx_26], pbl[idx_26])
            print(f"    peso_dc={wd:.2f} | 25H2+26 LL={mh2[0]:.5f} Acc={mh2[2]:.2f}% SE={mh2[4]:.1f}% C50={mh2[5]:.1f}%({mh2[6]}) | 2026 LL={m26_[0]:.5f} Acc={m26_[2]:.2f}% SE={m26_[4]:.1f}% C50={m26_[5]:.1f}%({m26_[6]})")

    # === 3) RESIDUALES / ROJA PREVIA SOBRE LOGITS DE V4 (sin fuga: train=2025 -> test=2026) ===
    print("\n=== 3) RESIDUAL SOBRE LOGITS V4 (train=2025 -> test=2026, reg L2=20) ===")
    tr_idx = np.flatnonzero(listo & (years == 2025) & (fechas >= "2025-03-01"))
    te_idx = np.flatnonzero(idx_26)
    base_logits_tr = np.log(np.clip(p_v4[tr_idx], 1e-6, 1.0))
    base_logits_te = np.log(np.clip(p_v4[te_idx], 1e-6, 1.0))
    y_tr, y_te = y_all[tr_idx], y_all[te_idx]

    print(f"  {'V4 Base (ref 2026)':<22} | n={len(te_idx)} | LL={m_v4_26[0]:.5f} Acc={m_v4_26[2]:.2f}% SE={m_v4_26[4]:.1f}% C50={m_v4_26[5]:.1f}%({m_v4_26[6]})")
    for nom, z_arr in res_feats.items():
        sd = float(np.std(z_arr[tr_idx]))
        if sd < 1e-8:
            continue
        z_tr = z_arr[tr_idx] / sd
        z_te = z_arr[te_idx] / sd

        def obj(par):
            w = par[0]
            lg = base_logits_tr.copy()
            lg[:, 2] += w * z_tr
            lg[:, 0] -= w * z_tr
            lg -= lg.max(axis=1, keepdims=True)
            ex = np.exp(lg)
            pr = ex / ex.sum(axis=1, keepdims=True)
            return -float(np.mean(np.log(np.clip(pr[np.arange(len(y_tr)), y_tr], 1e-7, 1.0)))) + 0.005 * (w * w)

        res = minimize(obj, [0.0], method="BFGS")
        w_hat = float(res.x[0])
        lg_te = base_logits_te.copy()
        lg_te[:, 2] += w_hat * z_te
        lg_te[:, 0] -= w_hat * z_te
        lg_te -= lg_te.max(axis=1, keepdims=True)
        ex = np.exp(lg_te)
        p_te = ex / ex.sum(axis=1, keepdims=True)
        mt = metricas(y_te, p_te)
        print(f"  {nom:<22} | w={w_hat:+.3f} | LL={mt[0]:.5f} ({mt[0]-m_v4_26[0]:+.5f}) Acc={mt[2]:.2f}% SE={mt[4]:.1f}% C50={mt[5]:.1f}%({mt[6]})")

    # Comparar tambien DC_best vs V4_base por tramo de confianza en 2026
    if best_bl_lbl:
        print(f"\n=== 4) COBERTURA DE ALTA CONFIANZA EN 2026 (V4 vs V4 + {best_bl_lbl}) ===")
        _, _, pdc_best = dc_results[best_bl_lbl]
        pbl_b = clip_norm(PESO_RL * p_rl_v4 + PESO_DC * pdc_best)
        for thr in (0.40, 0.43, 0.45, 0.48, 0.50, 0.55):
            mv = p_v4[idx_26].max(axis=1) >= thr
            mb = pbl_b[idx_26].max(axis=1) >= thr
            av = accuracy_score(y_te[mv], p_v4[idx_26][mv].argmax(axis=1)) * 100.0 if mv.sum() else float("nan")
            ab = accuracy_score(y_te[mb], pbl_b[idx_26][mb].argmax(axis=1)) * 100.0 if mb.sum() else float("nan")
            print(f"  Conf >= {thr*100:.0f}% | V4: {av:5.1f}% (n={int(mv.sum()):3d}) | V4+stats: {ab:5.1f}% (n={int(mb.sum()):3d})")


if __name__ == "__main__":
    main()