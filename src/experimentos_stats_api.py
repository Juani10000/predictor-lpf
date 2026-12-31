from __future__ import annotations

from collections import defaultdict
from datetime import timedelta
import json
import math
from pathlib import Path
import sys

import numpy as np
import pandas as pd

RAIZ = Path(__file__).resolve().parent.parent
if str(RAIZ / "src") not in sys.path:
    sys.path.insert(0, str(RAIZ / "src"))

from parsear_pitchapi import norm_eq  # noqa: E402

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

P_PARTIDOS = RAIZ / "data" / "partidos_arg.csv"
P_STATS = RAIZ / "data" / "stats_arg.csv"
OUT_RES = RAIZ / "models" / "experimento_stats_api.json"


def val(x, default=np.nan):
    try:
        v = float(x)
        return v if math.isfinite(v) else default
    except (TypeError, ValueError):
        return default


def cargar_alineado() -> pd.DataFrame:
    part = pd.read_csv(P_PARTIDOS, parse_dates=["fecha"], encoding="utf-8").sort_values("fecha").reset_index(drop=True)
    st = pd.read_csv(P_STATS, encoding="utf-8-sig")
    idx_st = {}
    for r in st.itertuples(index=False):
        dt = pd.to_datetime(r.fecha, errors="coerce")
        if pd.isna(dt):
            continue
        idx_st[(dt.strftime("%Y-%m-%d"), norm_eq(r.equipo_local), norm_eq(r.equipo_visitante))] = r._asdict()

    filas = []
    for r in part.itertuples(index=False):
        nl, nv = norm_eq(r.equipo_local), norm_eq(r.equipo_visitante)
        hit = None
        for off in (0, -1, 1):
            fk = (r.fecha + timedelta(days=off)).strftime("%Y-%m-%d")
            if (fk, nl, nv) in idx_st:
                hit = idx_st[(fk, nl, nv)]
                break
        if hit is not None:
            fila = {
                "fecha": r.fecha,
                "local": str(r.equipo_local),
                "visita": str(r.equipo_visitante),
                "gl": int(r.goles_local),
                "gv": int(r.goles_visitante),
            }
            for col, v in hit.items():
                if col not in ("fecha", "equipo_local", "equipo_visitante"):
                    fila[col] = val(v)
            filas.append(fila)
    df = pd.DataFrame(filas).sort_values("fecha").reset_index(drop=True)
    return df


def poisson_1x2(lam_l: float, lam_v: float, rho: float = -0.09, max_k: int = 8) -> tuple[float, float, float]:
    lam_l = max(0.15, min(4.2, lam_l))
    lam_v = max(0.15, min(4.2, lam_v))
    pl = [math.exp(-lam_l)]
    pv = [math.exp(-lam_v)]
    for k in range(1, max_k + 1):
        pl.append(pl[-1] * lam_l / k)
        pv.append(pv[-1] * lam_v / k)
    p_l = p_e = p_v = tot = 0.0
    for i in range(max_k + 1):
        for j in range(max_k + 1):
            tau = 1.0
            if i == 0 and j == 0:
                tau = 1 - lam_l * lam_v * rho
            elif i == 0 and j == 1:
                tau = 1 + lam_l * rho
            elif i == 1 and j == 0:
                tau = 1 + lam_v * rho
            elif i == 1 and j == 1:
                tau = 1 - rho
            p = pl[i] * pv[j] * max(0.0, tau)
            tot += p
            if i > j:
                p_l += p
            elif i == j:
                p_e += p
            else:
                p_v += p
    return p_l / tot, p_e / tot, p_v / tot


def evaluar_senal(df: pd.DataFrame, nombre: str, fn_obs, ajuste_roja: bool = False, alpha: float = 0.14, warmup: int = 250) -> dict:
    # Ratings EMA multiplicativos en espacio de goles (0 fuga de datos)
    atk = defaultdict(lambda: 1.0)
    dfn = defaultdict(lambda: 1.0)
    prom_l_ema = 1.20
    prom_v_ema = 0.92
    media_global = 1.06

    # Escalar senal proxy a la misma media que goles para comparar justo
    raw_vals = []
    for r in df.itertuples(index=False):
        s_l, s_v = fn_obs(r._asdict())
        if math.isfinite(s_l) and math.isfinite(s_v):
            raw_vals.append(s_l)
            raw_vals.append(s_v)
    mean_sig = float(np.mean(raw_vals)) if raw_vals else media_global
    escala = (float(df[["gl", "gv"]].values.mean()) / mean_sig) if mean_sig > 0 else 1.0

    lls, rpss, accs = [], [], []
    for idx, r in enumerate(df.itertuples(index=False)):
        el, ev = r.local, r.visita
        gl, gv = r.gl, r.gv

        # 1) Predecir ANTES de actualizar
        if idx >= warmup:
            lam_l = prom_l_ema * atk[el] * dfn[ev]
            lam_v = prom_v_ema * atk[ev] * dfn[el]
            p_l, p_e, p_v = poisson_1x2(lam_l, lam_v)
            probs = [max(1e-6, p_l), max(1e-6, p_e), max(1e-6, p_v)]
            s = sum(probs)
            probs = [x / s for x in probs]

            y = 0 if gl > gv else (1 if gl == gv else 2)
            lls.append(-math.log(probs[y]))
            # RPS ordenado: [L, E, V]
            o = [1.0 if y == 0 else 0.0, 1.0 if y == 1 else 0.0, 1.0 if y == 2 else 0.0]
            c_p0, c_p1 = probs[0], probs[0] + probs[1]
            c_o0, c_o1 = o[0], o[0] + o[1]
            rpss.append(0.5 * ((c_p0 - c_o0) ** 2 + (c_p1 - c_o1) ** 2))
            accs.append(1.0 if int(np.argmax(probs)) == y else 0.0)

        # 2) Actualizar DESPUES del partido
        d = r._asdict()
        obs_l, obs_v = fn_obs(d)
        if not (math.isfinite(obs_l) and math.isfinite(obs_v)):
            obs_l, obs_v = float(gl), float(gv)
        else:
            obs_l *= escala
            obs_v *= escala

        a_eff = alpha
        if ajuste_roja:
            rl, rv = val(d.get("rojas_l"), 0.0), val(d.get("rojas_v"), 0.0)
            ml, mv = val(d.get("min_roja_l"), 90.0), val(d.get("min_roja_v"), 90.0)
            if (rl > 0 and ml < 70) or (rv > 0 and mv < 70):
                # Roja temprana distorsiona el partido: reducir peso de actualizacion
                a_eff = alpha * 0.45

        prom_l_ema = (1 - 0.015) * prom_l_ema + 0.015 * max(0.2, min(4.0, float(gl)))
        prom_v_ema = (1 - 0.015) * prom_v_ema + 0.015 * max(0.2, min(4.0, float(gv)))

        rl_atk = max(0.35, min(2.4, obs_l / max(0.3, prom_l_ema * dfn[ev])))
        rv_atk = max(0.35, min(2.4, obs_v / max(0.3, prom_v_ema * dfn[el])))
        rl_def = max(0.35, min(2.4, obs_v / max(0.3, prom_v_ema * atk[ev])))
        rv_def = max(0.35, min(2.4, obs_l / max(0.3, prom_l_ema * atk[el])))

        atk[el] = (1 - a_eff) * atk[el] + a_eff * rl_atk
        atk[ev] = (1 - a_eff) * atk[ev] + a_eff * rv_atk
        dfn[el] = (1 - a_eff) * dfn[el] + a_eff * rl_def
        dfn[ev] = (1 - a_eff) * dfn[ev] + a_eff * rv_def

    return {
        "senal": nombre,
        "evaluados": len(lls),
        "logloss": round(float(np.mean(lls)), 5),
        "rps": round(float(np.mean(rpss)), 5),
        "acc_1x2": round(100.0 * float(np.mean(accs)), 2),
    }


def main() -> None:
    df = cargar_alineado()
    if len(df) < 350:
        raise SystemExit(f"Muy pocos partidos alineados en stats_arg.csv: {len(df)}")

    print(f"Partidos alineados con PitchAPI: {len(df)} ({df['fecha'].min().date()} a {df['fecha'].max().date()})")
    warmup = 250

    def g_only(d): return float(d["gl"]), float(d["gv"])
    def xg_only(d): return val(d.get("xg_l")), val(d.get("xg_v"))
    def npxg_only(d): return val(d.get("npxg_l")), val(d.get("npxg_v"))
    def xgot_only(d): return val(d.get("xgot_l")), val(d.get("xgot_v"))
    def gol_xg(d): return 0.35 * d["gl"] + 0.65 * val(d.get("xg_l"), d["gl"]), 0.35 * d["gv"] + 0.65 * val(d.get("xg_v"), d["gv"])
    def xg_xgot(d): return 0.60 * val(d.get("xg_l")) + 0.40 * val(d.get("xgot_l")), 0.60 * val(d.get("xg_v")) + 0.40 * val(d.get("xgot_v"))
    def npxg_xgot(d): return 0.60 * val(d.get("npxg_l")) + 0.40 * val(d.get("xgot_l")), 0.60 * val(d.get("npxg_v")) + 0.40 * val(d.get("xgot_v"))
    def xg_bigch(d): return 0.70 * val(d.get("xg_l")) + 0.30 * (0.42 * val(d.get("big_ch_l"))), 0.70 * val(d.get("xg_v")) + 0.30 * (0.42 * val(d.get("big_ch_v")))
    def xg_sib_box(d):
        s_l = 0.60 * val(d.get("xg_l")) + 0.25 * (0.12 * val(d.get("sib_l"))) + 0.15 * (0.045 * val(d.get("box_l")))
        s_v = 0.60 * val(d.get("xg_v")) + 0.25 * (0.12 * val(d.get("sib_v"))) + 0.15 * (0.045 * val(d.get("box_v")))
        return s_l, s_v
    def combo_all(d):
        s_l = 0.40 * val(d.get("npxg_l")) + 0.20 * val(d.get("xgot_l")) + 0.15 * (0.42 * val(d.get("big_ch_l"))) + 0.15 * (0.12 * val(d.get("sib_l"))) + 0.10 * (0.045 * val(d.get("box_l")))
        s_v = 0.40 * val(d.get("npxg_v")) + 0.20 * val(d.get("xgot_v")) + 0.15 * (0.42 * val(d.get("big_ch_v"))) + 0.15 * (0.12 * val(d.get("sib_v"))) + 0.10 * (0.045 * val(d.get("box_v")))
        return s_l, s_v

    pruebas = [
        ("1. Solo goles (sin API)", g_only, False),
        ("2. xG puro", xg_only, False),
        ("3. 35% goles + 65% xG", gol_xg, False),
        ("4. npxG puro (sin penales)", npxg_only, False),
        ("5. xGOT puro", xgot_only, False),
        ("6. 60% xG + 40% xGOT", xg_xgot, False),
        ("7. 60% npxG + 40% xGOT", npxg_xgot, False),
        ("8. xG + Big Chances", xg_bigch, False),
        ("9. xG + SIB + Box touches", xg_sib_box, False),
        ("10. xG + ajuste roja temprana", xg_only, True),
        ("11. npxG + ajuste roja temprana", npxg_only, True),
        ("12. Combo completo + roja", combo_all, True),
    ]

    res = [evaluar_senal(df, nm, fn, adj, alpha=0.14, warmup=warmup) for nm, fn, adj in pruebas]
    res_ord = sorted(res, key=lambda x: x["logloss"])

    base_gol = next(r for r in res if r["senal"].startswith("1."))
    base_xg = next(r for r in res if r["senal"].startswith("2."))

    print(f"\nEvaluados fuera de muestra: {base_gol['evaluados']} partidos (warmup={warmup})\n")
    print(f"{'Señal':<34} {'LogLoss':>9} {'Δ vs xG':>9} {'RPS':>8} {'1X2 %':>7}")
    print("-" * 72)
    for r in res_ord:
        d_xg = r["logloss"] - base_xg["logloss"]
        print(f"{r['senal']:<34} {r['logloss']:>9.5f} {d_xg:>+9.5f} {r['rps']:>8.5f} {r['acc_1x2']:>6.2f}%")

    OUT_RES.parent.mkdir(parents=True, exist_ok=True)
    OUT_RES.write_text(json.dumps({"evaluados": base_gol["evaluados"], "resultados": res_ord}, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\n[OK] Guardado en {OUT_RES}")


if __name__ == "__main__":
    main()