from __future__ import annotations

import csv
from datetime import datetime
import json
import math
from pathlib import Path
import re
import sys
import unicodedata

RAIZ = Path(__file__).resolve().parent.parent
P_PARTIDOS = RAIZ / "data" / "partidos_arg.csv"
P_TANDAS_CLUB = RAIZ / "data" / "tandas_penales.json"
P_CAL_OUT = RAIZ / "data" / "penales_calibracion.json"
P_GLOBAL_DEFAULT = RAIZ / "data" / "tandas_globales.csv"

if str(RAIZ / "src") not in sys.path:
    sys.path.insert(0, str(RAIZ / "src"))

try:
    from parsear_pitchapi import ALIAS_EQUIPOS, norm_eq  # type: ignore
except Exception:
    ALIAS_EQUIPOS = {}

    def norm_eq(s: str) -> str:
        txt = unicodedata.normalize("NFD", str(s or ""))
        txt = "".join(ch for ch in txt if unicodedata.category(ch) != "Mn")
        return re.sub(r"[^a-z0-9]+", " ", txt.lower()).strip()


def sigmoid(x: float) -> float:
    if x >= 30:
        return 1.0
    if x <= -30:
        return 0.0
    return 1.0 / (1.0 + math.exp(-x))


def parse_fecha(val: str) -> datetime | None:
    s = str(val or "").strip()[:10]
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%Y/%m/%d", "%d-%m-%Y"):
        try:
            return datetime.strptime(s, fmt)
        except ValueError:
            pass
    return None


def pick_col(fieldnames: list[str], candidatos: tuple[str, ...]) -> str | None:
    low_map = {f.strip().lower(): f for f in fieldnames}
    for c in candidatos:
        if c in low_map:
            return low_map[c]
    return None


def cargar_mapa_canon() -> tuple[dict[str, str], set[str]]:
    norm_to_canon: dict[str, str] = {}
    eq_canon: set[str] = set()
    if P_PARTIDOS.exists():
        with P_PARTIDOS.open("r", encoding="utf-8-sig", newline="") as f:
            reader = csv.DictReader(f)
            for row in reader:
                el = str(row.get("equipo_local") or "").strip()
                ev = str(row.get("equipo_visitante") or "").strip()
                if el:
                    eq_canon.add(el)
                if ev:
                    eq_canon.add(ev)
        for e in eq_canon:
            norm_to_canon[norm_eq(e)] = e
        for k, v in ALIAS_EQUIPOS.items():
            if v in eq_canon:
                norm_to_canon[norm_eq(k)] = v
    return norm_to_canon, eq_canon


def leer_tandas_csv(csv_path: Path) -> tuple[list[dict], dict]:
    with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
        sample = f.read(4096)
        f.seek(0)
        try:
            dialect = csv.Sniffer().sniff(sample, delimiters=",;\t")
        except Exception:
            dialect = csv.excel
        reader = csv.DictReader(f, dialect=dialect)
        cols = list(reader.fieldnames or [])

        c_fecha = pick_col(cols, ("date", "fecha", "match_date"))
        c_home = pick_col(cols, ("home_team", "team_a", "local", "equipo_local", "home"))
        c_away = pick_col(cols, ("away_team", "team_b", "visitante", "equipo_visitante", "away"))
        c_win = pick_col(cols, ("winner", "ganador", "winning_team"))
        c_los = pick_col(cols, ("loser", "perdedor", "losing_team"))
        c_fs = pick_col(cols, ("first_shooter", "patea_primero", "first_kick"))
        c_tor = pick_col(cols, ("tournament", "competition", "torneo", "liga"))
        c_sc = pick_col(cols, ("score", "marcador", "pen_score", "shootout_score"))

        if not c_fecha or not c_win:
            raise ValueError(
                f"Faltan columnas obligatorias (fecha/date y winner/ganador). Detectadas: {cols}"
            )
        if not (c_los or (c_home and c_away)):
            raise ValueError(
                f"Necesito 'loser/perdedor' o el par 'home_team + away_team'. Detectadas: {cols}"
            )

        registros = []
        omitidos = 0
        fs_tot = 0
        fs_win = 0

        for row in reader:
            dt = parse_fecha(row.get(c_fecha) or "")
            gan = str(row.get(c_win) or "").strip()
            if not dt or not gan:
                omitidos += 1
                continue

            if c_los and str(row.get(c_los) or "").strip():
                per = str(row.get(c_los) or "").strip()
            elif c_home and c_away:
                h = str(row.get(c_home) or "").strip()
                a = str(row.get(c_away) or "").strip()
                ng, nh, na = norm_eq(gan), norm_eq(h), norm_eq(a)
                if ng == nh and na:
                    per = a
                elif ng == na and nh:
                    per = h
                else:
                    omitidos += 1
                    continue
            else:
                omitidos += 1
                continue

            if not per or norm_eq(gan) == norm_eq(per):
                omitidos += 1
                continue

            if c_fs:
                fs = str(row.get(c_fs) or "").strip()
                if fs:
                    nfs = norm_eq(fs)
                    if nfs in (norm_eq(gan), norm_eq(per)):
                        fs_tot += 1
                        if nfs == norm_eq(gan):
                            fs_win += 1

            registros.append({
                "fecha": dt.strftime("%Y-%m-%d"),
                "dt": dt,
                "ganador": gan,
                "perdedor": per,
                "torneo": str(row.get(c_tor) or "").strip() if c_tor else "",
                "marcador": str(row.get(c_sc) or "").strip() if c_sc else "",
            })

    registros.sort(key=lambda r: (r["fecha"], r["ganador"].lower(), r["perdedor"].lower()))
    meta = {
        "columnas": cols,
        "filas_validas": len(registros),
        "filas_omitidas": omitidos,
        "first_shooter_n": fs_tot,
        "first_shooter_win": fs_win,
    }
    return registros, meta


def decayed(rec: tuple[float, float, datetime] | None, dt: datetime, ln2_hl: float) -> tuple[float, float]:
    if rec is None:
        return 0.0, 0.0
    w_v, w_d, last_dt = rec
    dias = max(0.0, float((dt - last_dt).days))
    f = math.exp(-ln2_hl * dias)
    return w_v * f, w_d * f


def evaluar_grid(
    registros: list[dict],
    half_life_dias: float,
    k_prior: float,
    warmup: int,
    max_lo: float = 0.65,
) -> tuple[float, float, int]:
    ln2_hl = math.log(2.0) / half_life_dias
    estado: dict[str, tuple[float, float, datetime]] = {}
    n_eval = 0
    sum_ll = 0.0
    sum_br = 0.0

    # Agrupar por fecha para evitar fuga entre tandas del mismo dia
    i = 0
    total = len(registros)
    while i < total:
        f_act = registros[i]["fecha"]
        dt_act = registros[i]["dt"]
        j = i
        while j < total and registros[j]["fecha"] == f_act:
            j += 1
        grupo = registros[i:j]

        # 1) Predecir antes de actualizar
        if i >= warmup:
            for r in grupo:
                ng = norm_eq(r["ganador"])
                np_ = norm_eq(r["perdedor"])
                if ng not in estado and np_ not in estado:
                    continue
                gv, gd = decayed(estado.get(ng), dt_act, ln2_hl)
                pv, pd_ = decayed(estado.get(np_), dt_act, ln2_hl)
                lo_g = max(-max_lo, min(max_lo, math.log((gv + 0.5 * k_prior) / (gd + 0.5 * k_prior))))
                lo_p = max(-max_lo, min(max_lo, math.log((pv + 0.5 * k_prior) / (pd_ + 0.5 * k_prior))))
                p_g = sigmoid(lo_g - lo_p)
                p_c = max(1e-6, min(1.0 - 1e-6, p_g))
                sum_ll += -math.log(p_c)
                sum_br += (1.0 - p_g) ** 2
                n_eval += 1

        # 2) Actualizar estado
        for r in grupo:
            ng = norm_eq(r["ganador"])
            np_ = norm_eq(r["perdedor"])
            gv, gd = decayed(estado.get(ng), dt_act, ln2_hl)
            pv, pd_ = decayed(estado.get(np_), dt_act, ln2_hl)
            estado[ng] = (gv + 1.0, gd, dt_act)
            estado[np_] = (pv, pd_ + 1.0, dt_act)

        i = j

    if n_eval == 0:
        return math.log(2.0), 0.25, 0
    return sum_ll / n_eval, sum_br / n_eval, n_eval


def fusionar_tandas_arg(registros: list[dict], norm_to_canon: dict[str, str], eq_canon: set[str]) -> int:
    if not eq_canon:
        return 0

    raw_doc: dict = {"tandas": []}
    if P_TANDAS_CLUB.exists():
        try:
            loaded = json.loads(P_TANDAS_CLUB.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                raw_doc = loaded
                if not isinstance(raw_doc.get("tandas"), list):
                    raw_doc["tandas"] = []
        except Exception:
            pass

    lista: list[dict] = raw_doc["tandas"]
    vistos = {
        (
            str(x.get("fecha") or "")[:10],
            norm_eq(norm_to_canon.get(norm_eq(str(x.get("ganador") or "")), str(x.get("ganador") or ""))),
            norm_eq(norm_to_canon.get(norm_eq(str(x.get("perdedor") or "")), str(x.get("perdedor") or ""))),
        )
        for x in lista
        if isinstance(x, dict)
    }

    agregadas = 0
    for r in registros:
        cg = norm_to_canon.get(norm_eq(r["ganador"]), r["ganador"])
        cp = norm_to_canon.get(norm_eq(r["perdedor"]), r["perdedor"])
        if cg not in eq_canon and cp not in eq_canon:
            continue
        firma = (r["fecha"], norm_eq(cg), norm_eq(cp))
        if firma in vistos:
            continue
        vistos.add(firma)
        item = {
            "fecha": r["fecha"],
            "torneo": r["torneo"] or "CSV historico",
            "ganador": cg,
            "perdedor": cp,
        }
        if r["marcador"]:
            item["marcador"] = r["marcador"]
        lista.append(item)
        agregadas += 1

    if agregadas > 0:
        lista.sort(key=lambda x: str(x.get("fecha") or ""))
        P_TANDAS_CLUB.parent.mkdir(parents=True, exist_ok=True)
        tmp = P_TANDAS_CLUB.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(raw_doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        tmp.replace(P_TANDAS_CLUB)
    return agregadas


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    csv_path = Path(sys.argv[1]) if len(sys.argv) > 1 else P_GLOBAL_DEFAULT
    if not csv_path.exists():
        print(f"[CALIBRAR] No encontre '{csv_path}'.")
        print("  Guarda un CSV de tandas historicas ahi (ej. data/tandas_globales.csv) o pasame la ruta:")
        print("  python src/calibrar_penales.py ruta\\al\\archivo.csv")
        print("  Columnas esperadas: date/fecha + winner/ganador + (loser/perdedor o home_team+away_team).")
        return

    registros, meta = leer_tandas_csv(csv_path)
    if len(registros) < 50:
        print(f"[CALIBRAR] Solo encontre {len(registros)} tandas validas; necesito al menos 50 para calibrar.")
        return

    print(
        f"[CALIBRAR] Leidas {len(registros)} tandas ({registros[0]['fecha']} -> {registros[-1]['fecha']}) "
        f"| omitidas={meta['filas_omitidas']}"
    )

    fs_rate = None
    if meta["first_shooter_n"] >= 30:
        fs_rate = meta["first_shooter_win"] / meta["first_shooter_n"]
        se = math.sqrt(fs_rate * (1.0 - fs_rate) / meta["first_shooter_n"])
        print(
            f"[1ER PATEADOR] {meta['first_shooter_win']}/{meta['first_shooter_n']} "
            f"= {fs_rate*100:.2f}% (+/- {1.96*se*100:.2f}% IC 95%)"
        )

    warmup = max(20, int(len(registros) * 0.20))
    ll_base = math.log(2.0)
    br_base = 0.25

    grid_hl = [365.0, 730.0, 1095.0, 1825.0, 3650.0]
    grid_k = [6.0, 12.0, 20.0, 35.0, 60.0, 120.0, 250.0, 600.0, 1500.0]

    mejor = (ll_base, br_base, 730.0, 10000.0, 0)
    resultados = []
    for hl in grid_hl:
        for kp in grid_k:
            ll, br, n_ev = evaluar_grid(registros, hl, kp, warmup)
            resultados.append((ll, br, hl, kp, n_ev))
            if ll < mejor[0]:
                mejor = (ll, br, hl, kp, n_ev)

    ll_opt, br_opt, hl_opt, k_opt, n_ev = mejor
    mejora_ll = ll_base - ll_opt
    mejora_br = br_base - br_opt
    usa_base_5050 = mejora_ll <= 0.0

    print(f"\n=== BACKTEST WALK-FORWARD ({n_ev} tandas evaluadas) ===")
    print(f"  Baseline 50/50 -> LogLoss={ll_base:.5f} | Brier={br_base:.5f}")
    print(
        f"  Mejor grid     -> LogLoss={ll_opt:.5f} ({-mejora_ll:+.5f}) "
        f"| Brier={br_opt:.5f} ({-mejora_br:+.5f}) "
        f"| half_life={int(hl_opt)}d | K_prior={int(k_opt)}"
    )
    if usa_base_5050:
        print("  [CONCL] En este dataset, el historial de equipo NO mejoro al 50/50 (se recomienda K muy alto).")

    cal_payload = {
        "generado_en": datetime.now().strftime("%Y-%m-%d %H:%M"),
        "archivo_fuente": str(csv_path.name),
        "n_tandas_total": len(registros),
        "n_tandas_evaluadas": n_ev,
        "desde": registros[0]["fecha"],
        "hasta": registros[-1]["fecha"],
        "half_life_tanda_dias": float(hl_opt),
        "k_tanda_prior": 10000.0 if usa_base_5050 else float(k_opt),
        "logloss_modelo": round(ll_opt, 6),
        "logloss_50_50": round(ll_base, 6),
        "brier_modelo": round(br_opt, 6),
        "brier_50_50": round(br_base, 6),
        "supera_50_50": not usa_base_5050,
        "first_shooter_win_rate": round(fs_rate, 5) if fs_rate is not None else None,
        "first_shooter_n": meta["first_shooter_n"],
    }
    P_CAL_OUT.parent.mkdir(parents=True, exist_ok=True)
    tmp = P_CAL_OUT.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(cal_payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(P_CAL_OUT)
    print(f"[CALIBRAR OK] Guardado -> {P_CAL_OUT}")

    norm_to_canon, eq_canon = cargar_mapa_canon()
    agregadas = fusionar_tandas_arg(registros, norm_to_canon, eq_canon)
    print(f"[TANDAS ARG] Agregadas {agregadas} tandas nuevas de clubes de partidos_arg.csv -> {P_TANDAS_CLUB}")
    print("  Ahora corre: python src/generar_penales.py")


if __name__ == "__main__":
    main()