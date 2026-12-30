from __future__ import annotations

import json
import math
from pathlib import Path
import re
import sys
import unicodedata

import pandas as pd

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

RAIZ = Path(__file__).resolve().parent.parent
CACHE_DIR = RAIZ / "data" / "pitchapi_cache"
P_PARTIDOS = RAIZ / "data" / "partidos_arg.csv"
P_STATS = RAIZ / "data" / "stats_arg.csv"

ALIAS_EQUIPOS: dict[str, str] = {
    "Argentinos Juniors": "Argentinos Jrs",
    "AtléticoTucumán": "Atl. Tucuman",
    "Atlético Tucumán": "Atl. Tucuman",
    "Central Córdoba de Santiago": "Central Cordoba",
    "Club Atlético Platense": "Platense",
    "Deportivo Riestra": "Dep. Riestra",
    "Estudiantes": "Estudiantes L.P.",
    "Estudiantes de Río Cuarto": "Estudiantes Rio Cuarto",
    "Gimnasia LP": "Gimnasia L.P.",
    "Independiente Rivadavia": "Ind. Rivadavia",
    "Newell's Old Boys": "Newells Old Boys",
    "San Martin San Juan": "San Martin S.J.",
    "Sarmiento": "Sarmiento Junin",
    "Talleres": "Talleres Cordoba",
    "Unión": "Union de Santa Fe",
}

MAPA_STATS: list[tuple[str, str]] = [
    ("xg", "expected_goals"),
    ("tiros", "total_shots"),
    ("sot", "ShotsOnTarget"),
    ("rojas", "red_cards"),
    ("npxg", "expected_goals_non_penalty"),
    ("xgot", "expected_goals_on_target"),
    ("xg_op", "expected_goals_open_play"),
    ("xg_sp", "expected_goals_set_play"),
    ("big_ch", "big_chance"),
    ("box", "touches_opp_box"),
    ("sib", "shots_inside_box"),
    ("poss", "BallPossesion"),
    ("corners", "corners"),
    ("fouls", "fouls"),
    ("amarillas", "yellow_cards"),
    ("saves", "keeper_saves"),
    ("passes_acc", "accurate_passes"),
]

COLS_CSV = (
    ["fecha", "equipo_local", "equipo_visitante", "xg_l", "xg_v", "tiros_l", "tiros_v", "sot_l", "sot_v", "rojas_l", "rojas_v", "min_roja_l", "min_roja_v"]
    + [f"{base}_{lado}" for base, _ in MAPA_STATS[4:] for lado in ("l", "v")]
)


def norm_eq(s: object) -> str:
    txt = unicodedata.normalize("NFKD", str(s or ""))
    txt = "".join(c for c in txt if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", " ", txt.lower()).strip()


def parse_num(val: object) -> float:
    if val is None:
        return float("nan")
    if isinstance(val, (int, float)):
        v = float(val)
        return v if math.isfinite(v) else float("nan")
    s = str(val).strip()
    if not s or s.lower() in ("nan", "none", "null", "-", "n/a"):
        return float("nan")
    m = re.match(r"^\s*(-?\d+(?:[.,]\d+)?)", s)
    if not m:
        return float("nan")
    return float(m.group(1).replace(",", "."))


def extraer_stats_all(bundle: dict) -> dict[str, tuple[float, float]]:
    out: dict[str, tuple[float, float]] = {}
    periods = (bundle.get("stats") or {}).get("data", {}).get("periods", [])
    per_all = next((p for p in periods if str(p.get("period", "")).lower() == "all"), None)
    if not per_all:
        return out
    for grp in per_all.get("groups", []):
        for it in grp.get("items", []):
            k = it.get("key")
            if k:
                out[str(k)] = (parse_num(it.get("home")), parse_num(it.get("away")))
    return out


def extraer_rojas_y_goles_eventos(bundle: dict, home_id: str, away_id: str, ev_types_seen: set[str]):
    evs = (bundle.get("events") or {}).get("data", {}).get("events", [])
    min_l, min_v = float("nan"), float("nan")
    cnt_l, cnt_v = 0, 0
    goles_por_periodo: dict[str, int] = {}
    for e in evs:
        et = str(e.get("event_type", "")).lower()
        if et:
            ev_types_seen.add(et)
        if et == "goal":
            per = str(e.get("period", "?"))
            goles_por_periodo[per] = goles_por_periodo.get(per, 0) + 1
        es_roja = ("red" in et) or ("secondyellow" in et) or ("yellowred" in et)
        if not es_roja:
            continue
        tid = str(e.get("team_id", ""))
        m_raw = parse_num(e.get("minute"))
        if tid == home_id:
            cnt_l += 1
            if math.isfinite(m_raw) and m_raw > 0:
                min_l = m_raw if not math.isfinite(min_l) else min(min_l, m_raw)
        elif tid == away_id:
            cnt_v += 1
            if math.isfinite(m_raw) and m_raw > 0:
                min_v = m_raw if not math.isfinite(min_v) else min(min_v, m_raw)
    return min_l, min_v, cnt_l, cnt_v, goles_por_periodo


def main() -> None:
    if not P_PARTIDOS.exists():
        raise SystemExit(f"Falta {P_PARTIDOS}")
    archivos = sorted(CACHE_DIR.glob("match_*.json"))
    if not archivos:
        raise SystemExit(f"No hay match_*.json en {CACHE_DIR}")

    part = pd.read_csv(P_PARTIDOS, parse_dates=["fecha"], encoding="utf-8")
    eq_canon = sorted(set(part["equipo_local"].astype(str)) | set(part["equipo_visitante"].astype(str)))
    norm_to_canon = {norm_eq(e): e for e in eq_canon}
    for k, v in ALIAS_EQUIPOS.items():
        if v not in eq_canon:
            raise SystemExit(f"Alias invalido: '{v}' no existe en partidos_arg.csv")
        norm_to_canon[norm_eq(k)] = v

    idx_part: dict[tuple[str, str, str], tuple[str, str, str, int, int]] = {}
    for r in part.itertuples(index=False):
        f_iso = r.fecha.strftime("%Y-%m-%d")
        el, ev = str(r.equipo_local), str(r.equipo_visitante)
        idx_part[(f_iso, norm_eq(el), norm_eq(ev))] = (f_iso, el, ev, int(r.goles_local), int(r.goles_visitante))

    merged: dict[tuple[str, str, str], tuple[tuple[int, int], dict]] = {}
    sin_stats = 0
    score_ok = 0
    score_diff: list[str] = []
    colisiones: list[str] = []
    sin_mapear: set[str] = set()
    no_cruzados: list[str] = []
    ev_types_seen: set[str] = set()
    roja_disc = 0

    for fp in archivos:
        bundle = json.loads(fp.read_text(encoding="utf-8"))
        m = bundle.get("match") or {}
        st_data = (bundle.get("stats") or {}).get("data") or {}
        ht = m.get("home_team") or st_data.get("home_team") or {}
        at = m.get("away_team") or st_data.get("away_team") or {}
        raw_l, raw_v = str(ht.get("name", "")).strip(), str(at.get("name", "")).strip()
        hid, aid = str(ht.get("id", "")), str(at.get("id", ""))
        f_raw = str(m.get("date", "")).strip()
        dt = pd.to_datetime(f_raw, errors="coerce")
        if pd.isna(dt) or not raw_l or not raw_v:
            continue

        el = norm_to_canon.get(norm_eq(raw_l), raw_l)
        ev = norm_to_canon.get(norm_eq(raw_v), raw_v)
        if el not in eq_canon:
            sin_mapear.add(raw_l)
        if ev not in eq_canon:
            sin_mapear.add(raw_v)

        nl, nv = norm_eq(el), norm_eq(ev)
        hit = None
        for off in (0, -1, 1):
            f_try = (dt + pd.Timedelta(days=off)).strftime("%Y-%m-%d")
            hit = idx_part.get((f_try, nl, nv))
            if hit is not None:
                break
        if hit is None:
            no_cruzados.append(f"{f_raw} | {raw_l} vs {raw_v} ({m.get('score_home')}-{m.get('score_away')})")
            continue

        f_iso, el_c, ev_c, gl_csv, gv_csv = hit
        sh, sa = parse_num(m.get("score_home")), parse_num(m.get("score_away"))
        es_exacto = 1 if (math.isfinite(sh) and math.isfinite(sa) and int(sh) == gl_csv and int(sa) == gv_csv) else 0
        min_rl, min_rv, cnt_rl, cnt_rv, g_per = extraer_rojas_y_goles_eventos(bundle, hid, aid, ev_types_seen)
        if math.isfinite(sh) and math.isfinite(sa):
            if es_exacto:
                score_ok += 1
            else:
                score_diff.append(
                    f"{f_iso} {el_c} vs {ev_c}: API {int(sh)}-{int(sa)} vs CSV {gl_csv}-{gv_csv} | goles_ev={g_per}"
                )

        st_map = extraer_stats_all(bundle)
        if not st_map:
            sin_stats += 1
            continue

        fila: dict[str, object] = {
            "fecha": f_iso,
            "equipo_local": el_c,
            "equipo_visitante": ev_c,
            "min_roja_l": min_rl,
            "min_roja_v": min_rv,
        }
        for base, key_api in MAPA_STATS:
            vl, vv = st_map.get(key_api, (float("nan"), float("nan")))
            fila[f"{base}_l"] = vl
            fila[f"{base}_v"] = vv

        rl_st = float(fila["rojas_l"])
        rv_st = float(fila["rojas_v"])
        if not math.isfinite(rl_st) and (bundle.get("events") or {}).get("data"):
            fila["rojas_l"] = float(cnt_rl)
        if not math.isfinite(rv_st) and (bundle.get("events") or {}).get("data"):
            fila["rojas_v"] = float(cnt_rv)
        if math.isfinite(rl_st) and math.isfinite(rv_st) and (int(rl_st) != cnt_rl or int(rv_st) != cnt_rv):
            roja_disc += 1

        calidad = (es_exacto, 1 if math.isfinite(float(fila["xg_l"])) else 0)
        ckey = (f_iso, el_c, ev_c)
        if ckey in merged:
            colisiones.append(f"{f_iso} {el_c} vs {ev_c} (mid={m.get('id')}, api={m.get('score_home')}-{m.get('score_away')})")
            if calidad > merged[ckey][0]:
                merged[ckey] = (calidad, fila)
        else:
            merged[ckey] = (calidad, fila)

    out_df = pd.DataFrame([merged[k][1] for k in sorted(merged)], columns=COLS_CSV)
    out_df.to_csv(P_STATS, index=False, encoding="utf-8")

    yrs = pd.to_datetime(out_df["fecha"]).dt.year
    print(f"=== PARSEO PITCHAPI -> {P_STATS} ===")
    print(f"  JSON: {len(archivos)} | Sin stats: {sin_stats} | Filas guardadas: {len(out_df)} | Colisiones: {len(colisiones)}")
    print(f"  Score identico API vs CSV: {score_ok} | Diferencias de marcador: {len(score_diff)}")
    if colisiones:
        print("  Colisiones detectadas:")
        for c in colisiones[:10]:
            print("   -", c)
    if score_diff:
        print("  Diferencias API vs CSV:")
        for x in score_diff[:12]:
            print("   -", x)
    if sin_mapear:
        print(f"  Equipos sin mapear ({len(sin_mapear)}):", sorted(sin_mapear))
    if no_cruzados:
        print(f"  No cruzados ({len(no_cruzados)}):")
        for x in no_cruzados[:10]:
            print("   -", x)
    print(f"  Event types: {sorted(ev_types_seen)} | Discrepancias rojas stats/events: {roja_disc}")
    for yr in sorted(yrs.unique()):
        sub = out_df[yrs == yr]
        cov = {c: int(pd.to_numeric(sub[c], errors="coerce").notna().sum()) for c in ("xg_l", "npxg_l", "xgot_l", "sot_l", "tiros_l", "big_ch_l", "box_l", "rojas_l", "min_roja_l")}
        print(f"  {yr} (n={len(sub)}): {cov}")


if __name__ == "__main__":
    main()