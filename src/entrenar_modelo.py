from collections import defaultdict
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from scipy.stats import poisson
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, log_loss
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

ARCHIVO_LIMPIO = Path("data/partidos_arg.csv")
CARPETA_MODELS = Path("models")
ARCHIVO_MODELO = CARPETA_MODELS / "modelo_lpf.joblib"
ARCHIVO_ESTADO = CARPETA_MODELS / "estado_equipos.json"

ELO_INICIAL = 1500.0
VENTAJA_LOCAL_ELO = 60.0
K_ELO = 20.0

# Ganadores confirmados en src/experimentos.py (Pois lento + RL alpha=100 + Mezcla 0.9/0.1)
LR_POISSON = 0.025
REG_POISSON = 0.06
ALPHA_EMA_BASE = 0.10
ALPHA_RL = 100.0
PESO_RL = 0.9
PESO_DC = 0.1

MAX_GOLES = 8
KS = np.arange(MAX_GOLES + 1)
MASK_LOC = np.tril(np.ones((MAX_GOLES + 1, MAX_GOLES + 1), dtype=bool), k=-1)
MASK_EMP = np.eye(MAX_GOLES + 1, dtype=bool)
MASK_VIS = np.triu(np.ones((MAX_GOLES + 1, MAX_GOLES + 1), dtype=bool), k=1)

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
]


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


def construir_variables_y_estado(df: pd.DataFrame):
    elo = {}
    log_atk = {}
    log_def = {}
    ema_dg = {}
    ema_pts = {}
    ema_dg_s, ema_dg_l = {}, {}
    ema_pts_s, ema_pts_l = {}, {}
    jugados = defaultdict(int)
    ultimo_partido = {}

    prom_l = 1.28
    prom_v = 0.95
    filas = []

    def obtener_elo_inicial(eq, fecha):
        if eq in elo:
            return elo[eq]
        establecidos = [
            elo[k] for k in elo
            if jugados.get(k, 0) >= 10
            and k in ultimo_partido
            and (fecha - ultimo_partido[k]).days <= 400
        ]
        if len(establecidos) >= 15:
            return min(establecidos) - 100.0
        return ELO_INICIAL

    def aplicar_pausa_larga(eq, fecha):
        if eq in ultimo_partido and (fecha - ultimo_partido[eq]).days > 45:
            elo[eq] = elo.get(eq, ELO_INICIAL) * 0.92 + ELO_INICIAL * 0.08
            log_atk[eq] = log_atk.get(eq, 0.0) * 0.85
            log_def[eq] = log_def.get(eq, 0.0) * 0.85

    for row in df.itertuples(index=False):
        local = row.equipo_local
        vis = row.equipo_visitante
        gl = int(row.goles_local)
        gv = int(row.goles_visitante)
        fecha = row.fecha

        # 1. Regresion leve tras pausas largas (pretemporada / ascenso)
        aplicar_pausa_larga(local, fecha)
        aplicar_pausa_larga(vis, fecha)

        # 2. Leer estado PREVIO al partido (sin fuga de datos)
        elo_l = obtener_elo_inicial(local, fecha)
        elo_v = obtener_elo_inicial(vis, fecha)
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

        lam_l = float(np.clip(prom_l * np.exp(atk_l + def_v), 0.2, 4.5))
        lam_v = float(np.clip(prom_v * np.exp(atk_v + def_l), 0.2, 4.5))
        listo = jugados[local] >= 3 and jugados[vis] >= 3

        if gl > gv:
            target, res_l, pts_l, pts_v = 2, 1.0, 3.0, 0.0
        elif gl == gv:
            target, res_l, pts_l, pts_v = 1, 0.5, 1.0, 1.0
        else:
            target, res_l, pts_l, pts_v = 0, 0.0, 0.0, 3.0

        filas.append({
            "fecha": fecha,
            "elo_diff": (elo_l + VENTAJA_LOCAL_ELO) - elo_v,
            "lam_l": lam_l,
            "lam_v": lam_v,
            "log_lam_diff": float(np.log(lam_l / lam_v)),
            "ema_dg_diff": dg_l - dg_v,
            "ema_pts_diff": pts_l_e - pts_v_e,
            "mom_dg_diff": mom_dg_l - mom_dg_v,
            "mom_pts_diff": mom_pts_l - mom_pts_v,
            "desc_log_diff": float(np.log1p(desc_l) - np.log1p(desc_v)),
            "listo": listo,
            "target": target,
        })

        # 3. Actualizar estado DESPUES del partido
        exp_l = 1.0 / (1.0 + 10.0 ** ((elo_v - (elo_l + VENTAJA_LOCAL_ELO)) / 400.0))
        diff_gol = abs(gl - gv)
        mult_mov = 1.0 if diff_gol <= 1 else (1.5 if diff_gol == 2 else 1.75 + (diff_gol - 3) / 8.0)
        d_elo = K_ELO * mult_mov * (res_l - exp_l)
        elo[local] = elo_l + d_elo
        elo[vis] = elo_v - d_elo

        err_l = float(np.clip(gl - lam_l, -3.0, 3.0))
        err_v = float(np.clip(gv - lam_v, -3.0, 3.0))
        log_atk[local] = float(np.clip(atk_l + LR_POISSON * (err_l - REG_POISSON * atk_l), -1.0, 1.0))
        log_def[vis] = float(np.clip(def_v + LR_POISSON * (err_l - REG_POISSON * def_v), -1.0, 1.0))
        log_atk[vis] = float(np.clip(atk_v + LR_POISSON * (err_v - REG_POISSON * atk_v), -1.0, 1.0))
        log_def[local] = float(np.clip(def_l + LR_POISSON * (err_v - REG_POISSON * def_l), -1.0, 1.0))

        prom_l = 0.997 * prom_l + 0.003 * gl
        prom_v = 0.997 * prom_v + 0.003 * gv

        a = ALPHA_EMA_BASE
        ema_dg[local] = (1.0 - a) * dg_l + a * (gl - gv)
        ema_dg[vis] = (1.0 - a) * dg_v + a * (gv - gl)
        ema_pts[local] = (1.0 - a) * pts_l_e + a * pts_l
        ema_pts[vis] = (1.0 - a) * pts_v_e + a * pts_v

        ema_dg_s[local] = 0.75 * ema_dg_s.get(local, 0.0) + 0.25 * (gl - gv)
        ema_dg_s[vis] = 0.75 * ema_dg_s.get(vis, 0.0) + 0.25 * (gv - gl)
        ema_dg_l[local] = 0.96 * ema_dg_l.get(local, 0.0) + 0.04 * (gl - gv)
        ema_dg_l[vis] = 0.96 * ema_dg_l.get(vis, 0.0) + 0.04 * (gv - gl)

        ema_pts_s[local] = 0.75 * ema_pts_s.get(local, 1.3) + 0.25 * pts_l
        ema_pts_s[vis] = 0.75 * ema_pts_s.get(vis, 1.3) + 0.25 * pts_v
        ema_pts_l[local] = 0.96 * ema_pts_l.get(local, 1.3) + 0.04 * pts_l
        ema_pts_l[vis] = 0.96 * ema_pts_l.get(vis, 1.3) + 0.04 * pts_v

        jugados[local] += 1
        jugados[vis] += 1
        ultimo_partido[local] = fecha
        ultimo_partido[vis] = fecha

    estado_final = {
        "elo_inicial": ELO_INICIAL,
        "ventaja_local_elo": VENTAJA_LOCAL_ELO,
        "prom_l": prom_l,
        "prom_v": prom_v,
        "elo": elo,
        "log_atk": log_atk,
        "log_def": log_def,
        "ema_dg": ema_dg,
        "ema_pts": ema_pts,
        "ema_dg_s": ema_dg_s,
        "ema_dg_l": ema_dg_l,
        "ema_pts_s": ema_pts_s,
        "ema_pts_l": ema_pts_l,
        "ultimo_partido": {eq: f.strftime("%Y-%m-%d") for eq, f in ultimo_partido.items()},
        "actualizado_hasta": df["fecha"].max().strftime("%Y-%m-%d"),
    }
    return pd.DataFrame(filas), estado_final


def crear_reglog():
    return Pipeline([
        ("scaler", StandardScaler()),
        ("clf", LogisticRegression(alpha=ALPHA_RL, max_iter=1000, random_state=42)),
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

    dist = pd.Series(y_train).value_counts(normalize=True).reindex([0, 1, 2], fill_value=0.0).to_numpy()
    rho_eval = ajustar_rho_dc(
        df_modelo["lam_l"].iloc[:corte].to_numpy(),
        df_modelo["lam_v"].iloc[:corte].to_numpy(),
        y_train,
    )
    p_dc_test = probs_dc_batch(
        df_modelo["lam_l"].iloc[corte:].to_numpy(),
        df_modelo["lam_v"].iloc[corte:].to_numpy(),
        rho_eval,
    )

    mod_eval = crear_reglog()
    mod_eval.fit(X_train, y_train)
    p_rl_test = mod_eval.predict_proba(X_test)
    p_mix_test = PESO_RL * p_rl_test + PESO_DC * p_dc_test

    print(f"Partidos usados: {len(df_modelo)} | Train: {len(X_train)} | Test: {len(X_test)}")
    print(f"Goles esperados liga -> Local: {estado_final['prom_l']:.2f} | Visitante: {estado_final['prom_v']:.2f}")
    print(f"Dixon-Coles rho (train): {rho_eval:+.3f}\n")

    evaluar("Baseline historico", y_test, np.tile(dist, (len(y_test), 1)))
    evaluar("Dixon-Coles (Pois lento)", y_test, p_dc_test)
    evaluar(f"V3 RL (alpha={ALPHA_RL})", y_test, p_rl_test)
    evaluar(f"V3 Mezcla ({PESO_RL:.1f}/{PESO_DC:.1f})", y_test, p_mix_test)

    top5 = sorted(estado_final["elo"].items(), key=lambda x: x[1], reverse=True)[:5]
    print("\nTop 5 Elo actual:")
    for eq, pts in top5:
        print(f"  {eq}: {pts:.1f}")

    # Reentrenar modelo final y rho_dc con el 100% de los datos
    y_all = df_modelo["target"].to_numpy()
    rho_final = ajustar_rho_dc(
        df_modelo["lam_l"].to_numpy(),
        df_modelo["lam_v"].to_numpy(),
        y_all,
    )
    modelo_final = crear_reglog()
    modelo_final.fit(df_modelo[FEATURES], y_all)

    estado_final["rho_dc"] = rho_final
    bundle = {
        "nombre": "V3 Mezcla RL+Dixon-Coles",
        "features": FEATURES,
        "modelo_reglog": modelo_final,
        "peso_reglog": PESO_RL,
        "peso_dc": PESO_DC,
        "rho_dc": rho_final,
    }

    joblib.dump(bundle, ARCHIVO_MODELO)
    ARCHIVO_ESTADO.write_text(
        json.dumps(estado_final, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"\nGuardado V3 (rho_final={rho_final:+.3f}) en {ARCHIVO_MODELO} y {ARCHIVO_ESTADO}")


if __name__ == "__main__":
    entrenar()
