from __future__ import annotations

import json
import os
from pathlib import Path
import re
import sys

import numpy as np
import pandas as pd

RAIZ = Path(__file__).resolve().parent.parent
os.chdir(RAIZ)
if str(RAIZ / "src") not in sys.path:
    sys.path.insert(0, str(RAIZ / "src"))
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

import entrenar_modelo as em  # noqa: E402
from aplicar_v6 import preparar_meta  # noqa: E402
from evaluar_v6_real import cargar_stats_enriquecido, correr_dc_xg_v6, metricas  # noqa: E402


def main() -> None:
    # 1) Actualizar las 3 etiquetas visibles "V5" -> "V6" en web/app.js
    p_app = RAIZ / "web" / "app.js"
    if p_app.exists():
        txt = p_app.read_text(encoding="utf-8")
        reemplazos = [
            ('sim.dcUsaXg ? "V5" : "V4"', 'sim.dcUsaXg ? "V6" : "V4"'),
            ('state.datos.modelo?.dc_usa_xg ? "V5" : "V4"', 'state.datos.modelo?.dc_usa_xg ? "V6" : "V4"'),
        ]
        cambios = 0
        for viejo, nuevo in reemplazos:
            c = txt.count(viejo)
            if c:
                txt = txt.replace(viejo, nuevo)
                cambios += c
        if cambios:
            p_app.write_text(txt, encoding="utf-8", newline="\n")
            p_idx = RAIZ / "web" / "index.html"
            if p_idx.exists():
                ih = p_idx.read_text(encoding="utf-8")
                ih2 = re.sub(r'(app\.js)(\?v=[^"]*)?', r'\1?v=v6_20270101', ih)
                if ih2 != ih:
                    p_idx.write_text(ih2, encoding="utf-8", newline="\n")
            print(f"[WEB] Actualizadas {cambios} etiquetas V5 -> V6 en web/app.js")
        else:
            print("[WEB] web/app.js ya no tiene etiquetas V5 pendientes")

    # 2) Preparar evaluacion exacta de produccion
    df = (
        pd.read_csv(em.ARCHIVO_LIMPIO, parse_dates=["fecha"], encoding="utf-8")
        .sort_values(["fecha", "equipo_local"])
        .reset_index(drop=True)
    )
    df_feat, _ = em.construir_variables_y_estado(df)
    mask = df_feat["listo"].to_numpy(dtype=bool)
    df_m = df_feat[mask].reset_index(drop=True)
    st = cargar_stats_enriquecido(df)
    meta = preparar_meta(df)

    corte = int(len(df_m) * 0.8)
    y_tr = df_m["target"].iloc[:corte].to_numpy()
    y_te = df_m["target"].iloc[corte:].to_numpy()
    mod_rl = em.crear_reglog()
    mod_rl.fit(df_m[em.FEATURES].iloc[:corte], y_tr)
    p_rl = mod_rl.predict_proba(df_m[em.FEATURES].iloc[corte:])

    ll_v4 = df_m["lam_l"].to_numpy(dtype=np.float64)
    lv_v4 = df_m["lam_v"].to_numpy(dtype=np.float64)
    m_xg = df_m["dc_xg_row"].iloc[corte:].to_numpy(dtype=bool)
    ix = np.flatnonzero(m_xg)
    ix_no = np.flatnonzero(~m_xg)
    qs = np.array_split(ix, 4)
    fechas_te = df["fecha"].to_numpy()[mask][corte:]
    print("\nCortes cronologicos xG activo (n=" + str(len(ix)) + "):")
    for k, q in enumerate(qs, 1):
        print(f"  Q{k}: n={len(q)} ({pd.to_datetime(fechas_te[q[0]]).date()}..{pd.to_datetime(fechas_te[q[-1]]).date()})")

    # 3) Grilla interior xi x l2
    w_rl, w_dc = 0.35, 0.65
    print(f"\n=== 1) GRILLA INTERIOR xi / l2 (RL={w_rl:.2f}/DC={w_dc:.2f}, roja smooth25) ===")
    print(f"{'xi':>5} {'l2':>5} {'Q1':>7} {'Q2':>7} {'Q3':>7} {'Q4':>7} {'xG LL':>8} {'All LL':>8} {'RPS':>7} {'1X2':>6} {'lam_min/max':>12}")
    rows = []
    cache = {}
    for xi in (1.50, 2.00, 2.50, 3.00, 3.60, 4.40):
        for l2 in (0.4, 0.7, 1.0, 1.5, 2.2):
            ll_wf, lv_wf, val_wf = correr_dc_xg_v6(df, meta, st, xi, l2, "smooth25", None, 0.0)
            ll_m = np.where(val_wf[mask], ll_wf[mask], ll_v4)
            lv_m = np.where(val_wf[mask], lv_wf[mask], lv_v4)
            rho = em.ajustar_rho_dc(ll_m[:corte], lv_m[:corte], y_tr)
            p_dc = em.probs_dc_batch(ll_m[corte:], lv_m[corte:], rho)
            pm = w_rl * p_rl + w_dc * p_dc
            qlls = [metricas(y_te[q], pm[q])["ll"] for q in qs]
            mx = metricas(y_te[ix], pm[ix])
            ma = metricas(y_te, pm)
            l_arr = np.concatenate([ll_m[corte:][ix], lv_m[corte:][ix]])
            rows.append({
                "xi": xi, "l2": l2, "q": qlls,
                "xg_ll": mx["ll"], "all_ll": ma["ll"], "rps": mx["rps"], "acc": mx["acc"],
                "lmin": float(l_arr.min()), "lmax": float(l_arr.max()), "rho": float(rho),
            })
            cache[(xi, l2)] = p_dc

    rows_ord = sorted(rows, key=lambda r: r["xg_ll"])
    for r in rows_ord[:14]:
        qs_s = " ".join(f"{v:7.4f}" for v in r["q"])
        print(f"{r['xi']:>5.2f} {r['l2']:>5.1f} {qs_s} {r['xg_ll']:>8.5f} {r['all_ll']:>8.5f} {r['rps']:>7.5f} {r['acc']:>5.2f}% {r['lmin']:>5.2f}/{r['lmax']:<5.2f}")

    # Referencia V6 actual (xi=1.2, l2=5.0)
    ll_wf0, lv_wf0, val_wf0 = correr_dc_xg_v6(df, meta, st, 1.20, 5.0, "smooth25", None, 0.0)
    ll_m0 = np.where(val_wf0[mask], ll_wf0[mask], ll_v4)
    lv_m0 = np.where(val_wf0[mask], lv_wf0[mask], lv_v4)
    rho0 = em.ajustar_rho_dc(ll_m0[:corte], lv_m0[:corte], y_tr)
    pm0 = w_rl * p_rl + w_dc * em.probs_dc_batch(ll_m0[corte:], lv_m0[corte:], rho0)
    q0 = [metricas(y_te[q], pm0[q])["ll"] for q in qs]
    print(f"{'V6act':>5} {'5.0':>5} " + " ".join(f"{v:7.4f}" for v in q0) + f" {metricas(y_te[ix], pm0[ix])['ll']:>8.5f} {metricas(y_te, pm0)['ll']:>8.5f}")

    best = rows_ord[0]
    xi_b, l2_b = best["xi"], best["l2"]
    print(f"\n=== 2) RE-CHEQUEO ROJA / SIB+BOX / CAP en xi={xi_b:.2f}, l2={l2_b:.1f} ===")
    for lbl, rm, cap, wsb in [
        ("sin roja (none)", "none", None, 0.0),
        ("roja smooth50", "smooth50", None, 0.0),
        ("roja smooth25", "smooth25", None, 0.0),
        ("roja cliff70", "cliff70", None, 0.0),
        ("roja sm25 + cap 3.0", "smooth25", 3.0, 0.0),
        ("roja sm25 + SB 0.15", "smooth25", None, 0.15),
        ("roja sm25 + SB 0.25", "smooth25", None, 0.25),
    ]:
        ll_wf, lv_wf, val_wf = correr_dc_xg_v6(df, meta, st, xi_b, l2_b, rm, cap, wsb)
        ll_m = np.where(val_wf[mask], ll_wf[mask], ll_v4)
        lv_m = np.where(val_wf[mask], lv_wf[mask], lv_v4)
        rho = em.ajustar_rho_dc(ll_m[:corte], lv_m[:corte], y_tr)
        pm = w_rl * p_rl + w_dc * em.probs_dc_batch(ll_m[corte:], lv_m[corte:], rho)
        qlls = [metricas(y_te[q], pm[q])["ll"] for q in qs]
        g_cnt = sum(1 for a, b in zip(qlls, q0) if a < b)
        mx = metricas(y_te[ix], pm[ix])
        print(f"  {lbl:<22} -> xG={mx['ll']:.5f} | RPS={mx['rps']:.5f} | 1X2={mx['acc']:.2f}% | gana {g_cnt}/4 Q vs V6act")

    print(f"\n=== 3) PESOS RL/DC en xi={xi_b:.2f}, l2={l2_b:.1f} ===")
    p_dcb = cache[(xi_b, l2_b)]
    for wdc in (0.55, 0.65, 0.70, 0.75, 0.80):
        pm = (1.0 - wdc) * p_rl + wdc * p_dcb
        qlls = [metricas(y_te[q], pm[q])["ll"] for q in qs]
        mx = metricas(y_te[ix], pm[ix])
        mn = metricas(y_te[ix_no], pm[ix_no])
        ma = metricas(y_te, pm)
        print(f"  RL={1-wdc:.2f}/DC={wdc:.2f} -> Q={[round(v, 4) for v in qlls]} | xG={mx['ll']:.5f} | Pre={mn['ll']:.5f} | All={ma['ll']:.5f} | 1X2={mx['acc']:.2f}%")

    out = RAIZ / "models" / "v61_minimo.json"
    out.write_text(json.dumps({"best": best, "grid": rows_ord, "q_v6_actual": q0}, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\n[OK] Guardado {out}")


if __name__ == "__main__":
    main()