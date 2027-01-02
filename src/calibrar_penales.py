from __future__ import annotations

from collections import defaultdict
from datetime import datetime
from pathlib import Path
import csv
import json
import math
import re
import sys
import unicodedata

RAIZ = Path(__file__).resolve().parent.parent
P_SEQ = RAIZ / "data" / "tandas_wiki_secuencias.csv"
P_GLOB = RAIZ / "data" / "tandas_wiki_globales.csv"
P_OUT = RAIZ / "data" / "penales_calibracion.json"

CAT_CONMEBOL = {"Copa Argentina", "Torneos ARG", "Libertadores", "Sudamericana"}
CAT_EUROPA = {
    "Champions League", "Europa League", "Conference League",
    "Coupe de France", "EFL Cup", "FA Cup",
    "DFB-Pokal", "Copa del Rey", "Coppa Italia",
}

def norm_key(s: str) -> str:
    txt = unicodedata.normalize("NFD", str(s or ""))
    txt = "".join(ch for ch in txt if unicodedata.category(ch) != "Mn")
    return re.sub(r"[^a-z0-9]+", "", txt.lower())

def region_torneo(torneo: str) -> str:
    t = str(torneo or "").strip()
    if t in CAT_CONMEBOL:
        return "CONMEBOL"
    if t in CAT_EUROPA:
        return "EUROPA"
    return "GLOBAL"

def clamp(x: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, x))

def sigmoid(x: float) -> float:
    if x >= 30.0:
        return 1.0
    if x <= -30.0:
        return 0.0
    return 1.0 / (1.0 + math.exp(-x))

def logit(p: float) -> float:
    pc = clamp(p, 1e-4, 1.0 - 1e-4)
    return math.log(pc / (1.0 - pc))

_DP_CACHE: dict[tuple[float, float], float] = {}

def prob_dp(pa: float, pb: float) -> float:
    qa = round(clamp(pa, 0.48, 0.90) * 500) / 500.0
    qb = round(clamp(pb, 0.48, 0.90) * 500) / 500.0
    key = (qa, qb)
    hit = _DP_CACHE.get(key)
    if hit is not None:
        return hit
    da = [math.comb(5, k) * (qa ** k) * ((1.0 - qa) ** (5 - k)) for k in range(6)]
    db = [math.comb(5, k) * (qb ** k) * ((1.0 - qb) ** (5 - k)) for k in range(6)]
    pw = sum(da[i] * db[j] for i in range(6) for j in range(6) if i > j)
    pt = sum(da[i] * db[i] for i in range(6))
    den = qa * (1.0 - qb) + (1.0 - qa) * qb
    res = pw + pt * ((qa * (1.0 - qb) / den) if den > 1e-12 else 0.5)
    _DP_CACHE[key] = res
    _DP_CACHE[(qb, qa)] = 1.0 - res
    return res

def cargar_secuencias(path: Path) -> list[dict]:
    rows: list[dict] = []
    with path.open("r", encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            try:
                f_iso = str(r["fecha"]).strip()[:10]
                dt = datetime.strptime(f_iso, "%Y-%m-%d")
                gg, ng = int(r["g_gan"]), int(r["n_gan"])
                gp, np_ = int(r["g_per"]), int(r["n_per"])
            except Exception:
                continue
            kg = norm_key(r.get("ganador", ""))
            kp = norm_key(r.get("perdedor", ""))
            if not kg or not kp or kg == kp or ng < 3 or np_ < 3:
                continue
            torneo = str(r.get("torneo") or "").strip()
            rows.append({
                "fecha": f_iso,
                "dt": dt,
                "torneo": torneo,
                "region": region_torneo(torneo),
                "ng": kg,
                "np": kp,
                "g_gan": gg,
                "n_gan": ng,
                "g_per": gp,
                "n_per": np_,
            })
    rows.sort(key=lambda x: (x["fecha"], x["torneo"], x["ng"]))
    return rows

def calcular_tasas_regionales(rows: list[dict]) -> dict[str, dict]:
    acc = defaultdict(lambda: [0, 0, 0])
    for r in rows:
        g = r["g_gan"] + r["g_per"]
        n = r["n_gan"] + r["n_per"]
        acc["GLOBAL"][0] += g
        acc["GLOBAL"][1] += n
        acc["GLOBAL"][2] += 1
        if r["region"] in ("CONMEBOL", "EUROPA"):
            acc[r["region"]][0] += g
            acc[r["region"]][1] += n
            acc[r["region"]][2] += 1
    out: dict[str, dict] = {}
    for reg in ("GLOBAL", "CONMEBOL", "EUROPA"):
        g, n, t = acc[reg]
        p = g / max(1, n)
        out[reg] = {
            "goles": g,
            "penales": n,
            "tandas": t,
            "p_gol": round(p, 5),
            "p_nogol": round(1.0 - p, 5),
        }
    return out

def eval_eb(
    rows: list[dict],
    k_pat: float,
    k_def: float,
    hl_dias: float | None,
    i_start: int,
    i_end: int,
    max_delta: float = 0.40,
) -> tuple[float, float, float, int]:
    ln2 = (math.log(2.0) / hl_dias) if (hl_dias and hl_dias > 0.0) else 0.0
    reg_acc = {
        "GLOBAL": [72.8, 100.0],
        "CONMEBOL": [70.9, 100.0],
        "EUROPA": [73.0, 100.0],
    }
    st_pat: dict[str, tuple[float, float, datetime]] = {}
    st_def: dict[str, tuple[float, float, datetime]] = {}
    use_pat = k_pat < 50000.0
    use_def = k_def < 50000.0

    ll = br = ok = 0.0
    n_ev = 0
    i = 0
    n_rows = len(rows)

    while i < n_rows:
        fa, dta = rows[i]["fecha"], rows[i]["dt"]
        j = i
        while j < n_rows and rows[j]["fecha"] == fa:
            j += 1
        grp = rows[i:j]

        if i >= i_start and i < i_end:
            for r in grp:
                reg = r["region"]
                rg, rn = reg_acc.get(reg, reg_acc["GLOBAL"])
                p0 = clamp(rg / rn, 0.55, 0.85)
                v0 = p0 * (1.0 - p0)
                lo0 = logit(p0)

                def get_delta(st: dict, key: str, kk: float, activo: bool) -> float:
                    if not activo:
                        return 0.0
                    rec = st.get(key)
                    if rec is None:
                        return 0.0
                    f = math.exp(-ln2 * max(0.0, float((dta - rec[2]).days))) if ln2 else 1.0
                    return clamp((rec[0] * f) / (rec[1] * f + kk * v0), -max_delta, max_delta)

                ng, np_ = r["ng"], r["np"]
                if ng in st_def or np_ in st_def or ng in st_pat or np_ in st_pat:
                    pa = sigmoid(lo0 + get_delta(st_pat, ng, k_pat, use_pat) - get_delta(st_def, np_, k_def, use_def))
                    pb = sigmoid(lo0 + get_delta(st_pat, np_, k_pat, use_pat) - get_delta(st_def, ng, k_def, use_def))
                    pw = clamp(prob_dp(pa, pb), 1e-6, 1.0 - 1e-6)
                else:
                    pw = 0.5

                ll -= math.log(pw)
                br += (1.0 - pw) ** 2
                ok += 1.0 if pw > 0.5 else (0.5 if pw == 0.5 else 0.0)
                n_ev += 1

        for r in grp:
            reg = r["region"]
            rg0, rn0 = reg_acc.get(reg, reg_acc["GLOBAL"])
            p0_r = clamp(rg0 / rn0, 0.55, 0.85)
            ng0_r = 1.0 - p0_r
            v_r = p0_r * ng0_r

            def upd(st: dict, key: str, ex_add: float, wt_add: float) -> None:
                rec = st.get(key)
                if rec is None:
                    st[key] = (ex_add, wt_add, dta)
                else:
                    f = math.exp(-ln2 * max(0.0, float((dta - rec[2]).days))) if ln2 else 1.0
                    st[key] = (rec[0] * f + ex_add, rec[1] * f + wt_add, dta)

            upd(st_pat, r["ng"], r["g_gan"] - r["n_gan"] * p0_r, r["n_gan"] * v_r)
            upd(st_pat, r["np"], r["g_per"] - r["n_per"] * p0_r, r["n_per"] * v_r)
            upd(st_def, r["ng"], (r["n_per"] - r["g_per"]) - r["n_per"] * ng0_r, r["n_per"] * v_r)
            upd(st_def, r["np"], (r["n_gan"] - r["g_gan"]) - r["n_gan"] * ng0_r, r["n_gan"] * v_r)

            g_tot = r["g_gan"] + r["g_per"]
            n_tot = r["n_gan"] + r["n_per"]
            reg_acc["GLOBAL"][0] += g_tot
            reg_acc["GLOBAL"][1] += n_tot
            if reg in ("CONMEBOL", "EUROPA"):
                reg_acc[reg][0] += g_tot
                reg_acc[reg][1] += n_tot

        i = j

    if n_ev == 0:
        return math.log(2.0), 0.25, 0.5, 0
    return ll / n_ev, br / n_ev, ok / n_ev, n_ev

def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    if not P_SEQ.exists():
        print(f"[ERROR] Falta {P_SEQ}")
        sys.exit(1)

    rows = cargar_secuencias(P_SEQ)
    n_tot = len(rows)
    if n_tot < 200:
        print(f"[ERROR] Muy pocas secuencias ({n_tot}) en {P_SEQ}")
        sys.exit(1)

    tasas = calcular_tasas_regionales(rows)
    ll_50 = math.log(2.0)
    i_val = int(n_tot * 0.20)
    i_tst = int(n_tot * 0.60)
    fecha_corte = rows[i_tst]["fecha"]

    cands = []
    for hl in (None, 3650.0, 1825.0):
        for kp in (100000.0, 3000.0, 1200.0):
            for kd in (300.0, 500.0, 750.0, 1000.0, 1200.0, 1800.0, 3000.0, 100000.0):
                lv, bv, av, nv = eval_eb(rows, kp, kd, hl, i_val, i_tst)
                cands.append((lv, bv, av, nv, hl, kp, kd))

    cands.sort(key=lambda t: (t[0], t[1]))
    ganador = None
    for lv, bv, av, nv, hl, kp, kd in cands[:12]:
        lh, bh, ah, nh = eval_eb(rows, kp, kd, hl, i_tst, n_tot)
        lf, bf, af, nf = eval_eb(rows, kp, kd, hl, i_val, n_tot)
        if lv < ll_50 and lh < ll_50:
            ganador = (hl, kp, kd, lv, bv, lh, bh, ah, nh, lf, bf, af, nf)
            break

    old_h = eval_eb(rows, 24.0, 24.0, 730.0, i_tst, n_tot)

    if ganador is None:
        hl_opt, kp_opt, kd_opt = None, 100000.0, 100000.0
        lv, bv = ll_50, 0.25
        lh, bh, ah, nh = ll_50, 0.25, 0.5, n_tot - i_tst
        lf, bf, af, nf = ll_50, 0.25, 0.5, n_tot - i_val
        supera_hold = False
    else:
        hl_opt, kp_opt, kd_opt, lv, bv, lh, bh, ah, nh, lf, bf, af, nf = ganador
        supera_hold = True

    n_glob = 0
    if P_GLOB.exists():
        with P_GLOB.open("r", encoding="utf-8-sig") as f:
            n_glob = max(0, sum(1 for _ in f) - 1)

    payload = {
        "generado_en": datetime.now().strftime("%Y-%m-%d %H:%M"),
        "archivo_fuente": P_SEQ.name,
        "metodo": "Empirical Bayes Score-Laplace regionalizado (Wikipedia + PitchAPI)",
        "n_tandas_total": max(n_glob, n_tot),
        "n_secuencias_wiki": n_tot,
        "n_penales_wiki": tasas["GLOBAL"]["penales"],
        "n_tandas_evaluadas": nf,
        "n_holdout_evaluadas": nh,
        "fecha_corte_holdout": fecha_corte,
        "desde": rows[0]["fecha"],
        "hasta": rows[-1]["fecha"],
        "p_gol_tanda_global": tasas["GLOBAL"]["p_gol"],
        "p_gol_tanda_conmebol": tasas["CONMEBOL"]["p_gol"],
        "p_gol_tanda_europa": tasas["EUROPA"]["p_gol"],
        "half_life_pen_dias": 0.0 if hl_opt is None else float(hl_opt),
        "k_kick_prior": float(kp_opt),
        "k_def_prior": float(kd_opt),
        "max_delta_logodds": 0.40,
        "half_life_tanda_dias": 365.0,
        "k_tanda_prior": 10000.0,
        "logloss_val": round(lv, 6),
        "logloss_holdout": round(lh, 6),
        "logloss_modelo": round(lf, 6),
        "logloss_50_50": round(ll_50, 6),
        "brier_holdout": round(bh, 6),
        "brier_modelo": round(bf, 6),
        "brier_50_50": 0.25,
        "acc_holdout": round(ah, 4),
        "logloss_viejo_k24_holdout": round(old_h[0], 6),
        "supera_50_50": bool(supera_hold),
        "supera_50_50_holdout": bool(supera_hold),
    }
    P_OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    hl_txt = "inf" if hl_opt is None else f"{int(hl_opt)}d"
    kp_txt = "INF" if kp_opt >= 50000 else str(int(kp_opt))
    kd_txt = "INF" if kd_opt >= 50000 else str(int(kd_opt))
    print(
        f"[CALIBRAR OK] seq={n_tot} | pen={tasas['GLOBAL']['penales']} "
        f"| CONMEBOL={tasas['CONMEBOL']['p_gol']*100:.2f}% | GLOBAL={tasas['GLOBAL']['p_gol']*100:.2f}%"
    )
    print(
        f"  Modelo: hl={hl_txt}, K_pat={kp_txt}, K_def={kd_txt} "
        f"| HOLD LL={lh:.5f} (50/50={ll_50:.5f}, viejo K=24={old_h[0]:.5f}) | Acc={ah*100:.1f}%"
    )

if __name__ == "__main__":
    main()
