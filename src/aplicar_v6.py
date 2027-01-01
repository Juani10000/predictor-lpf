from __future__ import annotations

import json
import math
import os
from pathlib import Path
import py_compile
import re
import shutil
import subprocess
import sys

import numpy as np
import pandas as pd

RAIZ = Path(__file__).resolve().parent.parent
os.chdir(RAIZ)
if str(RAIZ / "src") not in sys.path:
    sys.path.insert(0, str(RAIZ / "src"))

import entrenar_modelo as em  # noqa: E402
from evaluar_v6_real import cargar_stats_enriquecido, correr_dc_xg_v6, metricas  # noqa: E402

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

P_ENT = RAIZ / "src" / "entrenar_modelo.py"
P_BAK = RAIZ / "src" / "entrenar_modelo.py.bak_v5"
P_OUT = RAIZ / "models" / "v6_seleccion.json"


def preparar_meta(df: pd.DataFrame) -> dict:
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
    return {
        "fechas_d": (df["fecha"] - df["fecha"].iloc[0]).dt.days.to_numpy(dtype=np.float64),
        "gl_raw": df["goles_local"].to_numpy(dtype=np.float64),
        "gv_raw": df["goles_visitante"].to_numpy(dtype=np.float64),
        "id_l": id_l,
        "id_v": id_v,
        "inicios": np.concatenate([[0], cambios]),
        "fines": np.concatenate([cambios, [len(df)]]),
    }


def seleccionar_hiperparams() -> tuple[float, float, float, float, dict]:
    df = (
        pd.read_csv(em.ARCHIVO_LIMPIO, parse_dates=["fecha"], encoding="utf-8")
        .sort_values(["fecha", "equipo_local"])
        .reset_index(drop=True)
    )
    df_feat, _ = em.construir_variables_y_estado(df)
    mask_listo = df_feat["listo"].to_numpy(dtype=bool)
    df_modelo = df_feat[mask_listo].reset_index(drop=True)
    st_enr = cargar_stats_enriquecido(df)
    meta = preparar_meta(df)

    corte = int(len(df_modelo) * 0.8)
    X_train = df_modelo[em.FEATURES].iloc[:corte]
    y_train = df_modelo["target"].iloc[:corte].to_numpy()
    X_test = df_modelo[em.FEATURES].iloc[corte:]
    y_test = df_modelo["target"].iloc[corte:].to_numpy()

    mod_rl = em.crear_reglog()
    mod_rl.fit(X_train, y_train)
    p_rl_test = mod_rl.predict_proba(X_test)

    lam_l_v4_m = df_modelo["lam_l"].to_numpy(dtype=np.float64)
    lam_v_v4_m = df_modelo["lam_v"].to_numpy(dtype=np.float64)
    m_xg = df_modelo["dc_xg_row"].iloc[corte:].to_numpy(dtype=bool)
    idx_xg = np.flatnonzero(m_xg)
    idx_noxg = np.flatnonzero(~m_xg)
    mid = len(idx_xg) // 2
    idx_dev, idx_hld = idx_xg[:mid], idx_xg[mid:]

    # 1) Explorar borde xi/l2 con roja smooth25
    peso_dc_0 = float(em.PESO_DC)
    peso_rl_0 = float(em.PESO_RL)
    grid = [(xi, l2) for xi in (0.70, 0.85, 1.00, 1.20) for l2 in (5.0, 7.0, 8.5, 10.0)]
    filas = []
    cache = {}
    for xi, l2 in grid:
        ll_wf, lv_wf, val_wf = correr_dc_xg_v6(df, meta, st_enr, xi, l2, "smooth25", None, 0.0)
        ll_m = np.where(val_wf[mask_listo], ll_wf[mask_listo], lam_l_v4_m)
        lv_m = np.where(val_wf[mask_listo], lv_wf[mask_listo], lam_v_v4_m)
        rho = em.ajustar_rho_dc(ll_m[:corte], lv_m[:corte], y_train)
        p_dc = em.probs_dc_batch(ll_m[corte:], lv_m[corte:], rho)
        pm = peso_rl_0 * p_rl_test + peso_dc_0 * p_dc
        md = metricas(y_test[idx_dev], pm[idx_dev])
        mh = metricas(y_test[idx_hld], pm[idx_hld])
        mx = metricas(y_test[idx_xg], pm[idx_xg])
        ma = metricas(y_test, pm)
        filas.append({
            "xi": xi, "l2": l2,
            "dev_ll": round(md["ll"], 5), "hld_ll": round(mh["ll"], 5),
            "xg_ll": round(mx["ll"], 5), "all_ll": round(ma["ll"], 5),
            "rps": round(mx["rps"], 5), "acc": round(mx["acc"], 2),
        })
        cache[(xi, l2)] = (p_dc, ll_m[corte:], lv_m[corte:])

    print("=== 1) GRILLA BORDE xi / l2 (roja smooth25, peso 0.55/0.45) ===")
    print(f"{'xi':>5} {'l2':>5} {'Dev LL':>8} {'Hld LL':>8} {'xG LL':>8} {'All LL':>8} {'RPS':>7} {'1X2':>6}")
    for r in sorted(filas, key=lambda x: x["xg_ll"]):
        print(f"{r['xi']:>5.2f} {r['l2']:>5.1f} {r['dev_ll']:>8.5f} {r['hld_ll']:>8.5f} {r['xg_ll']:>8.5f} {r['all_ll']:>8.5f} {r['rps']:>7.5f} {r['acc']:>5.2f}%")

    base_07 = next(r for r in filas if r["xi"] == 0.70 and r["l2"] == 10.0)
    cand_dev = min(filas, key=lambda x: x["dev_ll"])
    if (cand_dev["dev_ll"] < base_07["dev_ll"]
        and cand_dev["hld_ll"] < base_07["hld_ll"]
        and cand_dev["all_ll"] <= base_07["all_ll"]):
        xi_sel, l2_sel = cand_dev["xi"], cand_dev["l2"]
        print(f"\n[SEL] Borde mejora Dev+Hld+All: xi={xi_sel:.2f}, l2={l2_sel:.1f}")
    else:
        xi_sel, l2_sel = 0.70, 10.0
        print(f"\n[SEL] Conservador (validado): xi={xi_sel:.2f}, l2={l2_sel:.1f} (Dev-best {cand_dev['xi']}/{cand_dev['l2']} no gano en Hld+All)")

    # 2) Validar PESO_DC en Dev, Holdout, Pre-xG y Test completo
    p_dc_b, ll_b, lv_b = cache[(xi_sel, l2_sel)]
    print(f"\n=== 2) PESOS RL/DC sobre xi={xi_sel:.2f}, l2={l2_sel:.1f} (full test n={len(y_test)}, pre-xG n={len(idx_noxg)}) ===")
    peso_rows = []
    for w_dc in (0.45, 0.50, 0.55, 0.60, 0.65):
        pm = (1.0 - w_dc) * p_rl_test + w_dc * p_dc_b
        md = metricas(y_test[idx_dev], pm[idx_dev])
        mh = metricas(y_test[idx_hld], pm[idx_hld])
        mx = metricas(y_test[idx_xg], pm[idx_xg])
        mn = metricas(y_test[idx_noxg], pm[idx_noxg]) if len(idx_noxg) else {"ll": 0.0}
        ma = metricas(y_test, pm)
        row = {
            "w_rl": round(1.0 - w_dc, 2), "w_dc": round(w_dc, 2),
            "dev_ll": round(md["ll"], 5), "hld_ll": round(mh["ll"], 5),
            "xg_ll": round(mx["ll"], 5), "pre_ll": round(mn["ll"], 5),
            "all_ll": round(ma["ll"], 5), "rps": round(ma["rps"], 5), "acc": round(ma["acc"], 2),
        }
        peso_rows.append(row)
        print(f"  RL={row['w_rl']:.2f}/DC={row['w_dc']:.2f} -> Dev={row['dev_ll']:.5f} | Hld={row['hld_ll']:.5f} | xG={row['xg_ll']:.5f} | Pre={row['pre_ll']:.5f} | All={row['all_ll']:.5f} | 1X2={row['acc']:.2f}%")

    p_base = next(r for r in peso_rows if r["w_dc"] == 0.45)
    p_cand = min(peso_rows, key=lambda x: x["dev_ll"])
    if (p_cand["dev_ll"] < p_base["dev_ll"]
        and p_cand["hld_ll"] < p_base["hld_ll"]
        and p_cand["all_ll"] < p_base["all_ll"]):
        w_rl_sel, w_dc_sel = p_cand["w_rl"], p_cand["w_dc"]
        print(f"[SEL] Peso mejora Dev+Hld+All: RL={w_rl_sel:.2f} / DC={w_dc_sel:.2f}")
    else:
        w_rl_sel, w_dc_sel = 0.55, 0.45
        print("[SEL] Mantengo peso RL=0.55 / DC=0.45")

    # 3) Solo informativo: apilar RL con lam xG (NO se activa hasta alinear predecir.py)
    X_t_dc = X_test.copy()
    X_t_dc.loc[X_t_dc.index[idx_xg], "lam_l"] = ll_b[idx_xg]
    X_t_dc.loc[X_t_dc.index[idx_xg], "lam_v"] = lv_b[idx_xg]
    X_t_dc.loc[X_t_dc.index[idx_xg], "log_lam_diff"] = np.log(ll_b[idx_xg] / lv_b[idx_xg])
    p_rl_xg = mod_rl.predict_proba(X_t_dc)
    pm_std = w_rl_sel * p_rl_test + w_dc_sel * p_dc_b
    pm_stk = w_rl_sel * p_rl_xg + w_dc_sel * p_dc_b
    print(f"\n=== 3) CHECK INFO: APILAR RL con lam xG (RL={w_rl_sel:.2f}/DC={w_dc_sel:.2f}) ===")
    for lbl, arr in (("RL lam goles", pm_std), ("RL lam xG   ", pm_stk)):
        print(f"  {lbl} -> Dev={metricas(y_test[idx_dev], arr[idx_dev])['ll']:.5f} | Hld={metricas(y_test[idx_hld], arr[idx_hld])['ll']:.5f} | xG={metricas(y_test[idx_xg], arr[idx_xg])['ll']:.5f}")

    res = {"xi_sel": xi_sel, "l2_sel": l2_sel, "w_rl_sel": w_rl_sel, "w_dc_sel": w_dc_sel, "grid": filas, "pesos": peso_rows}
    P_OUT.write_text(json.dumps(res, ensure_ascii=False, indent=2), encoding="utf-8")
    return xi_sel, l2_sel, w_rl_sel, w_dc_sel, res


def sub_once(text: str, pattern: str, repl: str, label: str, flags: int = 0) -> str:
    new_text, n = re.subn(pattern, repl, text, count=1, flags=flags)
    if n != 1:
        raise RuntimeError(f"Patron '{label}' no coincidio exactamente 1 vez (n={n})")
    return new_text


def parchear_entrenar(xi_sel: float, l2_sel: float, w_rl_sel: float, w_dc_sel: float) -> None:
    if not P_BAK.exists():
        shutil.copy2(P_ENT, P_BAK)
        print(f"\n[BAK] Guardado {P_BAK}")

    src = P_ENT.read_text(encoding="utf-8")
    if "def cargar_stats_roja_alineado(" in src:
        print("[INFO] src/entrenar_modelo.py ya estaba parcheado a V6; actualizo constantes.")
        src = sub_once(src, r"^XI_MLE_XG\s*=\s*[0-9.]+", f"XI_MLE_XG = {xi_sel:.2f}", "XI_MLE_XG", re.MULTILINE)
        src = sub_once(src, r"^L2_MLE_XG\s*=\s*[0-9.]+", f"L2_MLE_XG = {l2_sel:.1f}", "L2_MLE_XG", re.MULTILINE)
        src = sub_once(src, r"^PESO_RL\s*=\s*[0-9.]+", f"PESO_RL = {w_rl_sel:.2f}", "PESO_RL", re.MULTILINE)
        src = sub_once(src, r"^PESO_DC\s*=\s*[0-9.]+", f"PESO_DC = {w_dc_sel:.2f}", "PESO_DC", re.MULTILINE)
    else:
        src = sub_once(src, r"^XI_MLE_XG\s*=\s*[0-9.]+", f"XI_MLE_XG = {xi_sel:.2f}", "XI_MLE_XG", re.MULTILINE)
        src = sub_once(src, r"^L2_MLE_XG\s*=\s*[0-9.]+", f"L2_MLE_XG = {l2_sel:.1f}", "L2_MLE_XG", re.MULTILINE)
        src = sub_once(src, r"^(MIN_STATS_DC_XG\s*=\s*\d+)", r"\1\nRED_FLOOR_XG = 0.25", "RED_FLOOR_XG", re.MULTILINE)
        src = sub_once(src, r"^PESO_RL\s*=\s*[0-9.]+", f"PESO_RL = {w_rl_sel:.2f}", "PESO_RL", re.MULTILINE)
        src = sub_once(src, r"^PESO_DC\s*=\s*[0-9.]+", f"PESO_DC = {w_dc_sel:.2f}", "PESO_DC", re.MULTILINE)

        helper_roja = '''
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


'''
        src = sub_once(src, r"(?=^def calcular_dixon_coles_xg_mle\()", helper_roja, "insert_roja_helper", re.MULTILINE)

        # Acotar cambios de pesos estrictamente al cuerpo de calcular_dixon_coles_xg_mle
        m_ini = re.search(r"^def calcular_dixon_coles_xg_mle\(", src, re.MULTILINE)
        m_fin = re.search(r"^def construir_variables_y_estado\(", src, re.MULTILINE)
        if not m_ini or not m_fin or m_fin.start() <= m_ini.start():
            raise RuntimeError("No pude acotar el cuerpo de calcular_dixon_coles_xg_mle")
        body = src[m_ini.start():m_fin.start()]

        body = sub_once(
            body,
            r"(l2:\s*float\s*=\s*L2_MLE_XG,)\s*\n\):",
            r"\1\n    min_roja=None,\n):",
            "sig_min_roja",
        )
        body = sub_once(
            body,
            r"(if int\(ok_all\.sum\(\)\) < MIN_STATS_DC_XG:\s*\n\s*return lam_l_wf, lam_v_wf, valido_wf, None)",
            r"\1\n\n    w_red = np.ones(n, dtype=np.float64)\n    if min_roja is not None and len(min_roja) == n:\n        mr = np.asarray(min_roja, dtype=np.float64)\n        w_red = np.where(np.isfinite(mr), np.clip(mr / 90.0, RED_FLOOR_XG, 1.0), 1.0)",
            "init_w_red",
        )
        body = sub_once(
            body,
            r"(w = np\.exp\(-xi \* \(t_ref - fechas_d\[sl\]\) / 365\.25\))",
            r"\1 * w_red[sl]",
            "w_loop",
        )
        body = sub_once(
            body,
            r"(w_all = np\.exp\(-xi \* \(t_end - fechas_d\) / 365\.25\))",
            r"\1 * w_red",
            "w_all",
        )
        src = src[:m_ini.start()] + body + src[m_fin.start():]

        src = sub_once(
            src,
            r"^(    )(lam_l_xg_wf,\s*lam_v_xg_wf,\s*valido_xg_wf,\s*estado_mle_xg\s*=\s*calcular_dixon_coles_xg_mle\(df,\s*xg_l_arr,\s*xg_v_arr\))",
            r"\1min_roja_arr = cargar_stats_roja_alineado(df)\n\1lam_l_xg_wf, lam_v_xg_wf, valido_xg_wf, estado_mle_xg = calcular_dixon_coles_xg_mle(df, xg_l_arr, xg_v_arr, min_roja=min_roja_arr)",
            "call_dc_xg",
            re.MULTILINE,
        )

        # Actualizar etiquetas V5 -> V6 (manteniendo compatibilidad de claves)
        src = src.replace('"modelo_version": "V5" if dc_usa_xg else "V4"', '"modelo_version": "V6" if dc_usa_xg else "V4"')
        src = src.replace('f"V5 Mezcla RL + Dixon-Coles xG (xi={XI_MLE_XG}, l2={L2_MLE_XG})"', 'f"V6 Mezcla RL + Dixon-Coles xG Roja (xi={XI_MLE_XG}, l2={L2_MLE_XG}, rf={RED_FLOOR_XG})"')
        src = src.replace('tag_v = "V5" if dc_usa_xg else "V4"', 'tag_v = "V6" if dc_usa_xg else "V4"')
        src = src.replace('"DC xG (V5)"', '"DC xG Roja (V6)"')
        src = src.replace('f"V5 Mezcla ({PESO_RL:.2f}/{PESO_DC:.2f})"', 'f"V6 Mezcla ({PESO_RL:.2f}/{PESO_DC:.2f})"')
        src = src.replace('print(f"  V5 ->', 'print(f"  V6 ->')

    P_ENT.write_text(src, encoding="utf-8", newline="\n")
    try:
        py_compile.compile(str(P_ENT), doraise=True)
        print("[OK] src/entrenar_modelo.py parcheado a V6 y compilado.")
    except py_compile.PyCompileError as exc:
        shutil.copy2(P_BAK, P_ENT)
        raise SystemExit(f"[ABORT] Error de sintaxis, restaurado V5: {exc}")


def inspeccionar_dependencias() -> None:
    p_pred = RAIZ / "src" / "predecir.py"
    if p_pred.exists():
        print("\n=== src/predecir.py (uso de bundle / lambdas / version) ===")
        for i, l in enumerate(p_pred.read_text(encoding="utf-8").splitlines(), 1):
            if any(k in l for k in ("peso_reglog", "peso_dc", "lam_l", "lam_v", "log_atk_dc", "dc_usa_xg", "modelo_version", "V5")):
                print(f"  L{i}: {l[:120]}")
    print("\n=== Referencias 'V5' en web/ ===")
    for fp in sorted((RAIZ / "web").glob("*.js")) + sorted((RAIZ / "web").glob("*.html")):
        if ".bak" in fp.name:
            continue
        hits = [i for i, l in enumerate(fp.read_text(encoding="utf-8", errors="replace").splitlines(), 1) if "V5" in l]
        if hits:
            print(f"  {fp.name}: lineas {hits[:10]}")


def main() -> None:
    xi_sel, l2_sel, w_rl_sel, w_dc_sel, _ = seleccionar_hiperparams()
    parchear_entrenar(xi_sel, l2_sel, w_rl_sel, w_dc_sel)
    print("\n=== REENTRENANDO MODELO V6 ===")
    subprocess.run([sys.executable, str(P_ENT)], check=True)
    inspeccionar_dependencias()


if __name__ == "__main__":
    main()