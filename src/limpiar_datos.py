from collections import defaultdict, deque
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import accuracy_score, log_loss

ARCHIVO_LIMPIO = Path("data/partidos_arg.csv")
CARPETA_MODELS = Path("models")
ARCHIVO_MODELO = CARPETA_MODELS / "modelo_lpf.joblib"
ARCHIVO_ESTADO = CARPETA_MODELS / "estado_equipos.json"

ELO_INICIAL = 1500.0
VENTAJA_LOCAL_ELO = 60.0  # Bonus típico de localía en puntos Elo
K_ELO = 20.0              # Velocidad de actualización del Elo
VENTANA_RACHA = 5         # Últimos N partidos de cada equipo

FEATURES = [
    "elo_local",
    "elo_vis",
    "elo_diff",
    "gf_local_5",
    "gc_local_5",
    "gf_vis_5",
    "gc_vis_5",
    "descanso_local",
    "descanso_vis",
]


def construir_variables_y_estado(df: pd.DataFrame):
    elo = {}
    historial = defaultdict(lambda: deque(maxlen=VENTANA_RACHA))
    ultimo_partido = {}
    filas = []

    for row in df.itertuples(index=False):
        local = row.equipo_local
        vis = row.equipo_visitante
        gl = int(row.goles_local)
        gv = int(row.goles_visitante)
        fecha = row.fecha

        # 1. Leer estado PREVIO al partido (sin fuga de datos)
        elo_l = elo.get(local, ELO_INICIAL)
        elo_v = elo.get(vis, ELO_INICIAL)
        h_l = historial[local]
        h_v = historial[vis]

        listo = len(h_l) >= 3 and len(h_v) >= 3

        gf_l = float(np.mean([g[0] for g in h_l])) if h_l else 1.0
        gc_l = float(np.mean([g[1] for g in h_l])) if h_l else 1.0
        gf_v = float(np.mean([g[0] for g in h_v])) if h_v else 1.0
        gc_v = float(np.mean([g[1] for g in h_v])) if h_v else 1.0

        desc_l = (
            max(0, min((fecha - ultimo_partido[local]).days, 30))
            if local in ultimo_partido
            else 7
        )
        desc_v = (
            max(0, min((fecha - ultimo_partido[vis]).days, 30))
            if vis in ultimo_partido
            else 7
        )

        if gl > gv:
            target = 2  # Local
            res_l = 1.0
        elif gl == gv:
            target = 1  # Empate
            res_l = 0.5
        else:
            target = 0  # Visitante
            res_l = 0.0

        filas.append({
            "fecha": fecha,
            "elo_local": elo_l,
            "elo_vis": elo_v,
            "elo_diff": (elo_l + VENTAJA_LOCAL_ELO) - elo_v,
            "gf_local_5": gf_l,
            "gc_local_5": gc_l,
            "gf_vis_5": gf_v,
            "gc_vis_5": gc_v,
            "descanso_local": desc_l,
            "descanso_vis": desc_v,
            "listo": listo,
            "target": target,
        })

        # 2. Actualizar estado DESPUÉS del partido
        exp_l = 1.0 / (1.0 + 10.0 ** ((elo_v - (elo_l + VENTAJA_LOCAL_ELO)) / 400.0))
        elo[local] = elo_l + K_ELO * (res_l - exp_l)
        elo[vis] = elo_v + K_ELO * ((1.0 - res_l) - (1.0 - exp_l))

        historial[local].append((gl, gv))
        historial[vis].append((gv, gl))
        ultimo_partido[local] = fecha
        ultimo_partido[vis] = fecha

    estado_final = {
        "elo_inicial": ELO_INICIAL,
        "ventaja_local_elo": VENTAJA_LOCAL_ELO,
        "elo": elo,
        "historial": {eq: list(vals) for eq, vals in historial.items()},
        "ultimo_partido": {eq: f.strftime("%Y-%m-%d") for eq, f in ultimo_partido.items()},
        "actualizado_hasta": df["fecha"].max().strftime("%Y-%m-%d"),
    }
    return pd.DataFrame(filas), estado_final


def entrenar():
    if not ARCHIVO_LIMPIO.exists():
        raise SystemExit(
            f"No encontré {ARCHIVO_LIMPIO}. Corré primero: "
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

    # División temporal estricta: 80% pasado para entrenar, 20% reciente para evaluar
    corte = int(len(df_modelo) * 0.8)
    X_train = df_modelo[FEATURES].iloc[:corte]
    y_train = df_modelo["target"].iloc[:corte]
    X_test = df_modelo[FEATURES].iloc[corte:]
    y_test = df_modelo["target"].iloc[corte:]

    # Baseline ingenuo (proporciones históricas de Visitante / Empate / Local)
    dist = (
        y_train.value_counts(normalize=True)
        .reindex([0, 1, 2], fill_value=0.0)
        .to_numpy()
    )
    probas_base = np.tile(dist, (len(y_test), 1))
    ll_base = log_loss(y_test, probas_base, labels=[0, 1, 2])
    acc_base = accuracy_score(y_test, np.full(len(y_test), int(np.argmax(dist))))

    # Modelo principal
    params = dict(max_depth=4, learning_rate=0.05, max_iter=200, random_state=42)
    modelo = HistGradientBoostingClassifier(**params)
    modelo.fit(X_train, y_train)

    probas = modelo.predict_proba(X_test)
    preds = modelo.predict(X_test)
    ll_mod = log_loss(y_test, probas, labels=[0, 1, 2])
    acc_mod = accuracy_score(y_test, preds)

    print(f"Partidos usados (sin calentamiento): {len(df_modelo)}")
    print(f"Train: {len(X_train)} | Test: {len(X_test)}")
    print(
        f"Distribución histórica → Local: {dist[2]*100:.1f}% | "
        f"Empate: {dist[1]*100:.1f}% | Visitante: {dist[0]*100:.1f}%"
    )
    print(f"Baseline  → Accuracy: {acc_base:.3f} | Log Loss: {ll_base:.3f}")
    print(f"Tu modelo → Accuracy: {acc_mod:.3f} | Log Loss: {ll_mod:.3f}")

    if ll_mod < ll_base:
        print("Bien: tu modelo supera al baseline en Log Loss.")
    else:
        print("Ojo: el modelo aún no supera al baseline; probá ajustar K_ELO o sumar datos.")

    # Chequeo rápido: Top 5 equipos por Elo al cierre del historial
    top5 = sorted(estado_final["elo"].items(), key=lambda x: x[1], reverse=True)[:5]
    print("\nTop 5 Elo actual:")
    for eq, pts in top5:
        print(f"  {eq}: {pts:.1f}")

    # Reentrenar con el 100% de los datos para predecir partidos futuros
    modelo_final = HistGradientBoostingClassifier(**params)
    modelo_final.fit(df_modelo[FEATURES], df_modelo["target"])

    joblib.dump(modelo_final, ARCHIVO_MODELO)
    ARCHIVO_ESTADO.write_text(
        json.dumps(estado_final, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"\nGuardado modelo en {ARCHIVO_MODELO} y estado en {ARCHIVO_ESTADO}")


if __name__ == "__main__":
    entrenar()