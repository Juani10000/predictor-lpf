from datetime import datetime
import json
from pathlib import Path
import sys

import numpy as np
import pandas as pd
from scipy.stats import poisson

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from entrenar_modelo import (
    ARCHIVO_LIMPIO,
    FEATURES,
    KS,
    MASK_EMP,
    MASK_LOC,
    MASK_VIS,
    PESO_DC,
    PESO_RL,
    calcular_rps,
    construir_variables_y_estado,
    crear_reglog,
)

ARCHIVO_SALIDA = Path("web/efectividad.json")
BLOQUE_PARTIDOS = 100
MAX_PUNTOS_SERIE = 120
MAX_ULTIMOS = 30
ETIQUETA_CLASE = {0: "V", 1: "E", 2: "L"}


def precalcular_dc(lam_l: np.ndarray, lam_v: np.ndarray):
    pl = poisson.pmf(KS[None, :], lam_l[:, None])
    pv = poisson.pmf(KS[None, :], lam_v[:, None])
    mat = pl[:, :, None] * pv[:, None, :]
    return {
        "lam_l": lam_l,
        "lam_v": lam_v,
        "c00": mat[:, 0, 0].copy(),
        "c01": mat[:, 0, 1].copy(),
        "c10": mat[:, 1, 0].copy(),
        "c11": mat[:, 1, 1].copy(),
        "s_loc0": mat[:, MASK_LOC].sum(axis=1),
        "s_emp0": mat[:, MASK_EMP].sum(axis=1),
        "s_vis0": mat[:, MASK_VIS].sum(axis=1),
    }


def probs_dc_rapido(cache: dict, sel, rho: float) -> np.ndarray:
    ll = cache["lam_l"][sel]
    lv = cache["lam_v"][sel]
    c00 = cache["c00"][sel]
    c01 = cache["c01"][sel]
    c10 = cache["c10"][sel]
    c11 = cache["c11"][sel]

    n00 = c00 * np.maximum(0.05, 1.0 - ll * lv * rho)
    n01 = c01 * np.maximum(0.05, 1.0 + ll * rho)
    n10 = c10 * np.maximum(0.05, 1.0 + lv * rho)
    n11 = c11 * np.maximum(0.05, 1.0 - rho)

    s_loc = np.maximum(0.0, cache["s_loc0"][sel] - c10 + n10)
    s_emp = np.maximum(0.0, cache["s_emp0"][sel] - c00 - c11 + n00 + n11)
    s_vis = np.maximum(0.0, cache["s_vis0"][sel] - c01 + n01)

    vec = np.stack([s_vis, s_emp, s_loc], axis=1)
    sums = vec.sum(axis=1, keepdims=True)
    vec = np.divide(vec, sums, out=vec, where=sums > 0)
    vec = np.clip(vec, 1e-6, 1.0)
    return vec / vec.sum(axis=1, keepdims=True)


def ajustar_rho_rapido(cache: dict, train_mask: np.ndarray, y_train: np.ndarray) -> float:
    idx_y = np.arange(len(y_train))
    mejor_rho = 0.0
    mejor_ll = 999.0
    for rho in np.linspace(-0.25, 0.15, 41):
        p = probs_dc_rapido(cache, train_mask, float(rho))
        ll = float(-np.mean(np.log(p[idx_y, y_train])))
        if ll < mejor_ll:
            mejor_ll = ll
            mejor_rho = float(rho)
    return round(mejor_rho, 3)


def logloss_fila(probas: np.ndarray, y_true: np.ndarray) -> np.ndarray:
    p = np.clip(probas, 1e-6, 1.0)
    p = p / p.sum(axis=1, keepdims=True)
    return -np.log(p[np.arange(len(y_true)), y_true])


def rps_fila(probas: np.ndarray, y_true: np.ndarray) -> np.ndarray:
    p = np.clip(probas, 1e-6, 1.0)
    p = p / p.sum(axis=1, keepdims=True)
    o0 = (y_true == 0).astype(float)
    o2 = (y_true == 2).astype(float)
    return 0.5 * ((p[:, 0] - o0) ** 2 + (p[:, 2] - o2) ** 2)


def evaluar():
    if not ARCHIVO_LIMPIO.exists():
        raise SystemExit(
            f"No encontre {ARCHIVO_LIMPIO}. Corre primero: "
            r".\.venv\Scripts\python.exe src/limpiar_datos.py"
        )

    df = (
        pd.read_csv(ARCHIVO_LIMPIO, parse_dates=["fecha"], encoding="utf-8")
        .sort_values(["fecha", "equipo_local"])
        .reset_index(drop=True)
    )
    df_feat, _ = construir_variables_y_estado(df)
    mask_listo = df_feat["listo"].to_numpy()

    df_modelo = df_feat.loc[mask_listo].reset_index(drop=True)
    df_meta = df.loc[mask_listo].reset_index(drop=True)
    n_total = len(df_modelo)

    min_train = min(600, max(200, n_total // 3))
    if n_total <= min_train + 20:
        raise SystemExit(f"Muy pocos partidos ({n_total}) para evaluar efectividad historica.")

    fechas = df_modelo["fecha"].to_numpy()
    X_all = df_modelo[FEATURES]
    y_all = df_modelo["target"].to_numpy(dtype=int)
    lam_l_all = df_modelo["lam_l"].to_numpy(dtype=float)
    lam_v_all = df_modelo["lam_v"].to_numpy(dtype=float)
    dc_cache = precalcular_dc(lam_l_all, lam_v_all)

    # Avanzar al inicio del primer dia con al menos min_train partidos estrictamente previos
    start_idx = min_train
    while start_idx < n_total and int((fechas < fechas[start_idx]).sum()) < min_train:
        start_idx += 1

    probs_v3_list = []
    probs_dc_list = []
    probs_base_list = []
    idx_eval_list = []
    bloques = 0

    pos = start_idx
    while pos < n_total:
        fecha_corte = fechas[pos]
        fin = min(pos + BLOQUE_PARTIDOS, n_total)
        if fin < n_total:
            fecha_fin = fechas[fin - 1]
            while fin < n_total and fechas[fin] == fecha_fin:
                fin += 1

        train_mask = fechas < fecha_corte
        y_train = y_all[train_mask]
        X_train = X_all.loc[train_mask]

        dist_base = np.bincount(y_train, minlength=3).astype(float)
        dist_base = np.clip(dist_base / dist_base.sum(), 1e-6, 1.0)
        dist_base = dist_base / dist_base.sum()

        rho_blk = ajustar_rho_rapido(dc_cache, train_mask, y_train)
        p_dc_blk = probs_dc_rapido(dc_cache, slice(pos, fin), rho_blk)

        mod_rl = crear_reglog()
        mod_rl.fit(X_train, y_train)
        p_rl_blk = mod_rl.predict_proba(X_all.iloc[pos:fin])

        p_v3_blk = PESO_RL * p_rl_blk + PESO_DC * p_dc_blk
        p_v3_blk = np.clip(p_v3_blk, 1e-6, 1.0)
        p_v3_blk = p_v3_blk / p_v3_blk.sum(axis=1, keepdims=True)

        probs_v3_list.append(p_v3_blk)
        probs_dc_list.append(p_dc_blk)
        probs_base_list.append(np.tile(dist_base, (fin - pos, 1)))
        idx_eval_list.append(np.arange(pos, fin))
        bloques += 1
        pos = fin

    idx_eval = np.concatenate(idx_eval_list)
    p_v3 = np.vstack(probs_v3_list)
    p_dc = np.vstack(probs_dc_list)
    p_base = np.vstack(probs_base_list)
    y_eval = y_all[idx_eval]
    meta_eval = df_meta.iloc[idx_eval].reset_index(drop=True)
    n_eval = len(y_eval)

    pred_cls = np.argmax(p_v3, axis=1)
    pred_base = np.argmax(p_base, axis=1)
    aciertos = (pred_cls == y_eval).astype(float)
    aciertos_base = (pred_base == y_eval).astype(float)

    orden = np.argsort(p_v3, axis=1)
    top2_ok = ((y_eval == orden[:, 1]) | (y_eval == orden[:, 2])).astype(float)

    conf_max = np.max(p_v3, axis=1)
    mask_alta = conf_max >= 0.50
    n_alta = int(mask_alta.sum())
    acc_alta = float(aciertos[mask_alta].mean() * 100.0) if n_alta > 0 else None

    ll_v3_arr = logloss_fila(p_v3, y_eval)
    ll_dc_arr = logloss_fila(p_dc, y_eval)
    ll_base_arr = logloss_fila(p_base, y_eval)

    rps_v3_arr = rps_fila(p_v3, y_eval)
    rps_dc_arr = rps_fila(p_dc, y_eval)
    rps_base_arr = rps_fila(p_base, y_eval)

    def racha(k: int):
        kk = min(k, n_eval)
        ac = int(aciertos[-kk:].sum())
        return {"aciertos": ac, "total": kk, "pct": round((ac / kk) * 100.0, 1)}

    # Desglose por resultado (Local, Empate, Visitante)
    por_resultado = []
    for cls, label in [(2, "Local"), (1, "Empate"), (0, "Visitante")]:
        real_mask = y_eval == cls
        pred_mask = pred_cls == cls
        n_real = int(real_mask.sum())
        n_pred = int(pred_mask.sum())
        ac_cls = int((real_mask & pred_mask).sum())
        por_resultado.append({
            "key": ETIQUETA_CLASE[cls],
            "label": label,
            "real_pct": round((n_real / n_eval) * 100.0, 1),
            "pred_prom_pct": round(float(p_v3[:, cls].mean()) * 100.0, 1),
            "predichos": n_pred,
            "reales": n_real,
            "precision_pct": round((ac_cls / n_pred) * 100.0, 1) if n_pred > 0 else None,
        })

    # Desglose por confianza maxima predicha
    por_confianza = []
    for label, lo, hi in [
        ("Menor a 40%", 0.0, 0.40),
        ("40% a 50%", 0.40, 0.50),
        ("50% a 60%", 0.50, 0.60),
        ("60% o mas", 0.60, 1.01),
    ]:
        m = (conf_max >= lo) & (conf_max < hi)
        cnt = int(m.sum())
        if cnt == 0:
            continue
        por_confianza.append({
            "rango": label,
            "partidos": cnt,
            "acc_pct": round(float(aciertos[m].mean()) * 100.0, 1),
            "conf_prom_pct": round(float(conf_max[m].mean()) * 100.0, 1),
        })

    # Calibracion global (3 salidas por partido)
    probs_flat = p_v3.reshape(-1)
    y_onehot = np.eye(3, dtype=float)[y_eval].reshape(-1)
    calibracion = []
    for label, lo, hi in [
        ("0-15%", 0.0, 0.15),
        ("15-25%", 0.15, 0.25),
        ("25-35%", 0.25, 0.35),
        ("35-45%", 0.35, 0.45),
        ("45-55%", 0.45, 0.55),
        ("55-65%", 0.55, 0.65),
        ("65%+", 0.65, 1.01),
    ]:
        m = (probs_flat >= lo) & (probs_flat < hi)
        cnt = int(m.sum())
        if cnt < 20:
            continue
        calibracion.append({
            "rango": label,
            "n": cnt,
            "pred_pct": round(float(probs_flat[m].mean()) * 100.0, 1),
            "real_pct": round(float(y_onehot[m].mean()) * 100.0, 1),
        })

    # Serie temporal acumulada y ventana movil de 100 partidos
    acc_acum = np.cumsum(aciertos) / np.arange(1, n_eval + 1) * 100.0
    base_acum = np.cumsum(aciertos_base) / np.arange(1, n_eval + 1) * 100.0
    ll_acum = np.cumsum(ll_v3_arr) / np.arange(1, n_eval + 1)
    ll_b_acum = np.cumsum(ll_base_arr) / np.arange(1, n_eval + 1)

    cs_acc = np.concatenate([[0.0], np.cumsum(aciertos)])
    cs_rps = np.concatenate([[0.0], np.cumsum(rps_v3_arr)])
    idx_1_n = np.arange(1, n_eval + 1)
    win_start = np.maximum(0, idx_1_n - 100)
    win_len = idx_1_n - win_start
    acc_mov100 = (cs_acc[idx_1_n] - cs_acc[win_start]) / win_len * 100.0
    rps_mov100 = (cs_rps[idx_1_n] - cs_rps[win_start]) / win_len

    # Arrancar muestreo desde el partido 50 (para evitar ruido inicial) y siempre incluir el ultimo
    ini_serie = min(49, max(0, n_eval - 1))
    indices_muestra = np.unique(
        np.round(np.linspace(ini_serie, n_eval - 1, min(MAX_PUNTOS_SERIE, n_eval - ini_serie))).astype(int)
    )
    serie_temporal = []
    for i in indices_muestra:
        f_str = meta_eval.loc[i, "fecha"].strftime("%Y-%m-%d")
        serie_temporal.append([
            f_str,
            int(i + 1),
            round(float(acc_acum[i]), 1),
            round(float(acc_mov100[i]), 1),
            round(float(base_acum[i]), 1),
            round(float(ll_acum[i]), 4),
            round(float(ll_b_acum[i]), 4),
            round(float(rps_mov100[i]), 4),
        ])

    # Rendimiento por anio
    anios = meta_eval["fecha"].dt.year.to_numpy()
    por_anio = []
    for anio in sorted(np.unique(anios)):
        m = anios == anio
        por_anio.append({
            "anio": int(anio),
            "partidos": int(m.sum()),
            "acc_pct": round(float(aciertos[m].mean()) * 100.0, 1),
            "ll_v3": round(float(ll_v3_arr[m].mean()), 4),
            "ll_base": round(float(ll_base_arr[m].mean()), 4),
            "rps_v3": round(float(rps_v3_arr[m].mean()), 4),
        })

    # Ultimos partidos evaluados (mas recientes primero)
    ultimos_evaluados = []
    for i in range(n_eval - 1, max(-1, n_eval - 1 - MAX_ULTIMOS), -1):
        row = meta_eval.iloc[i]
        ultimos_evaluados.append({
            "fecha": row["fecha"].strftime("%Y-%m-%d"),
            "local": str(row["equipo_local"]),
            "visitante": str(row["equipo_visitante"]),
            "gl": int(row["goles_local"]),
            "gv": int(row["goles_visitante"]),
            "p_l": round(float(p_v3[i, 2]) * 100.0, 1),
            "p_e": round(float(p_v3[i, 1]) * 100.0, 1),
            "p_v": round(float(p_v3[i, 0]) * 100.0, 1),
            "pred": ETIQUETA_CLASE[int(pred_cls[i])],
            "real": ETIQUETA_CLASE[int(y_eval[i])],
            "acerto": bool(pred_cls[i] == y_eval[i]),
            "logloss": round(float(ll_v3_arr[i]), 3),
        })

    salida = {
        "generado_en": datetime.now().strftime("%Y-%m-%d %H:%M"),
        "datos_hasta": meta_eval["fecha"].max().strftime("%Y-%m-%d"),
        "fecha_inicio_eval": meta_eval["fecha"].min().strftime("%Y-%m-%d"),
        "total_evaluados": n_eval,
        "min_train": int(start_idx),
        "bloques_reajuste": int(bloques),
        "bloque_partidos": BLOQUE_PARTIDOS,
        "resumen": {
            "acc_1x2": round(float(aciertos.mean()) * 100.0, 1),
            "acc_baseline": round(float(aciertos_base.mean()) * 100.0, 1),
            "acc_doble_op": round(float(top2_ok.mean()) * 100.0, 1),
            "acc_alta_conf": round(acc_alta, 1) if acc_alta is not None else None,
            "n_alta_conf": n_alta,
            "logloss_v3": round(float(ll_v3_arr.mean()), 4),
            "logloss_dc": round(float(ll_dc_arr.mean()), 4),
            "logloss_baseline": round(float(ll_base_arr.mean()), 4),
            "rps_v3": round(float(rps_v3_arr.mean()), 4),
            "rps_dc": round(float(rps_dc_arr.mean()), 4),
            "rps_baseline": round(float(rps_base_arr.mean()), 4),
            "racha_20": racha(20),
            "racha_50": racha(50),
            "racha_100": racha(100),
        },
        "por_resultado": por_resultado,
        "por_confianza": por_confianza,
        "calibracion": calibracion,
        "serie_temporal": serie_temporal,
        "por_anio": por_anio,
        "ultimos_evaluados": ultimos_evaluados,
    }

    ARCHIVO_SALIDA.parent.mkdir(parents=True, exist_ok=True)
    ARCHIVO_SALIDA.write_text(
        json.dumps(salida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )

    r = salida["resumen"]
    print(
        f"OK efectividad historica: {n_eval} partidos evaluados "
        f"({salida['fecha_inicio_eval']} a {salida['datos_hasta']}, {bloques} reajustes)"
    )
    print(
        f"  Acc 1X2: {r['acc_1x2']}% (Base: {r['acc_baseline']}%) | "
        f"Top 2: {r['acc_doble_op']}% | "
        f"Conf>=50%: {r['acc_alta_conf']}% ({r['n_alta_conf']} partidos)"
    )
    print(
        f"  LogLoss V3: {r['logloss_v3']:.4f} vs Base {r['logloss_baseline']:.4f} | "
        f"RPS V3: {r['rps_v3']:.4f} vs Base {r['rps_baseline']:.4f}"
    )
    print(f"Guardado en {ARCHIVO_SALIDA}")


if __name__ == "__main__":
    evaluar()