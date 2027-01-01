from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
import json
import math
import os
from pathlib import Path
import re
import sys
import time

import pandas as pd

RAIZ = Path(__file__).resolve().parent.parent
if str(RAIZ / "src") not in sys.path:
    sys.path.insert(0, str(RAIZ / "src"))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

from parsear_pitchapi import norm_eq  # noqa: E402
import sync_pitchapi as sp  # noqa: E402

OUT_JSON = RAIZ / "web" / "planteles_xi.json"
CACHE_DIR = RAIZ / "data" / "pitchapi_cache"
P_PARTIDOS = RAIZ / "data" / "partidos_arg.csv"
SRC_SYNC = RAIZ / "src" / "sync_pitchapi.py"
P_MAPA = RAIZ / "web" / "mapa_tiros.json"


def clamp(v: float, lo: float, hi: float) -> float:
    return lo if v < lo else (hi if v > hi else v)


def short_name(raw: str, fallback: str = "") -> str:
    s = str(raw or "").strip()
    if not s:
        return fallback
    parts = [p for p in re.sub(r"\.", "", s).split() if p]
    if not parts:
        return fallback
    last = parts[-1]
    if len(last) == 1 and len(parts) > 1:
        last = parts[-2]
    if len(parts) >= 2 and re.match(r"^(jr|sr|ii|iii|iv)$", last, re.IGNORECASE):
        last = parts[-2]
    if len(parts) >= 3 and re.match(r"^(de|la|del|san|los|las|da|do)$", parts[-2], re.IGNORECASE):
        last = f"{parts[-2]} {last}"
    if len(last) > 11:
        last = last[:10] + "."
    return last.upper()


def parse_num_int(val: object) -> int | None:
    if val is None or isinstance(val, bool):
        return None
    s = str(val).strip()
    if not s:
        return None
    try:
        n = int(float(s))
        return n if 0 < n < 100 else None
    except Exception:
        return None


def parse_float(val: object) -> float | None:
    if val is None or isinstance(val, bool):
        return None
    try:
        f = float(val)
        return f if math.isfinite(f) else None
    except Exception:
        return None


def norm_formation(raw: object) -> str:
    s = str(raw or "").strip()
    if not s:
        return ""
    nums = [int(x) for x in re.findall(r"\d+", s) if int(x) > 0]
    if len(nums) == 1 and len(s) in (3, 4) and s.isdigit():
        nums = [int(ch) for ch in s]
    if 2 <= len(nums) <= 5 and sum(nums) == 10:
        return "-".join(str(x) for x in nums)
    return ""


def formation_lines(form_str: str) -> list[int]:
    nf = norm_formation(form_str)
    if not nf:
        return [4, 3, 3]
    return [int(x) for x in nf.split("-")]


def line_depths(num_lines: int) -> list[float]:
    if num_lines == 2:
        return [0.30, 0.72]
    if num_lines == 3:
        return [0.27, 0.52, 0.78]
    if num_lines == 4:
        return [0.25, 0.44, 0.62, 0.80]
    if num_lines == 5:
        return [0.24, 0.39, 0.53, 0.67, 0.81]
    return [0.27, 0.52, 0.78]


def bucket_from_text(pos_txt: str) -> str:
    t = norm_eq(pos_txt)
    if not t:
        return ""
    if any(k in t for k in ("goalkeeper", "keeper", "arquero", "portero", "goalie")) or t in ("gk", "g", "arq", "por"):
        return "ARQ"
    if any(k in t for k in ("defender", "defensa", "lateral", "central", "stopper", "wingback", "back")) or t in (
        "df", "def", "dfc", "cb", "lb", "rb", "lwb", "rwb", "li", "ld", "sw",
    ):
        return "DEF"
    if any(k in t for k in ("forward", "striker", "delantero", "winger", "extremo", "attacker", "atacante", "punta")) or t in (
        "fw", "fwd", "del", "st", "cf", "ss", "lw", "rw", "lf", "rf", "att", "ext",
    ):
        return "DEL"
    if any(k in t for k in ("midfield", "mediocamp", "volante", "enganche", "pivot", "medio")) or t in (
        "mf", "mid", "mc", "mco", "mcd", "mi", "md", "cm", "cdm", "cam", "lm", "rm", "wm", "dm", "am",
    ):
        return "MED"
    return ""


def extraer_nombre_dt(side_obj: dict) -> str:
    coach = side_obj.get("coach") or side_obj.get("manager")
    if isinstance(coach, str):
        return coach.strip()
    if isinstance(coach, dict):
        return str(coach.get("name") or coach.get("full_name") or coach.get("short_name") or "").strip()
    return ""


def extraer_captain_ref(side_obj: dict) -> str:
    cap = side_obj.get("captain")
    if isinstance(cap, str):
        return cap.strip()
    if isinstance(cap, dict):
        return str(cap.get("id") or cap.get("player_id") or cap.get("name") or "").strip()
    return ""


def parse_player_raw(p: dict, cap_ref: str) -> dict | None:
    if not isinstance(p, dict):
        return None
    sub = p.get("player") if isinstance(p.get("player"), dict) else {}
    pid = str(p.get("id") or p.get("player_id") or sub.get("id") or "").strip()
    name = str(
        p.get("name")
        or p.get("full_name")
        or p.get("player_name")
        or p.get("short_name")
        or sub.get("name")
        or sub.get("full_name")
        or ""
    ).strip()
    if not name:
        return None

    num = parse_num_int(
        p.get("shirt_number")
        if p.get("shirt_number") is not None
        else (
            p.get("jersey_number")
            if p.get("jersey_number") is not None
            else (
                p.get("number")
                if p.get("number") is not None
                else (p.get("shirt") if p.get("shirt") is not None else sub.get("shirt_number"))
            )
        )
    )
    pos_txt = str(
        p.get("position")
        if isinstance(p.get("position"), str)
        else (
            p.get("position_name")
            or p.get("role")
            or p.get("pos")
            or (p.get("position") or {}).get("name")
            if isinstance(p.get("position"), dict)
            else ""
        )
    ).strip()
    if not pos_txt and isinstance(sub.get("position"), str):
        pos_txt = sub["position"].strip()

    is_gk_flag = bool(p.get("is_goalkeeper") or p.get("goalkeeper") or bucket_from_text(pos_txt) == "ARQ")
    is_cap = bool(
        p.get("is_captain")
        or p.get("captain") is True
        or (cap_ref and (pid == cap_ref or norm_eq(name) == norm_eq(cap_ref)))
    )

    px = parse_float(p.get("pitch_x") if p.get("pitch_x") is not None else p.get("x"))
    py = parse_float(p.get("pitch_y") if p.get("pitch_y") is not None else p.get("y"))
    if (px is None or py is None) and isinstance(p.get("coordinates"), dict):
        px = parse_float(p["coordinates"].get("x"))
        py = parse_float(p["coordinates"].get("y"))
    grid = str(p.get("grid") or "").strip()
    if (px is None or py is None) and ":" in grid:
        try:
            r_s, c_s = grid.split(":", 1)
            px = float(r_s) / 5.0
            py = float(c_s) / 5.0
        except Exception:
            pass

    pkey = pid if pid.startswith("p_") else norm_eq(name)
    return {
        "key": pkey,
        "id": pid,
        "name": name,
        "num": num,
        "pos_txt": pos_txt,
        "bucket_txt": bucket_from_text(pos_txt),
        "is_gk": is_gk_flag,
        "is_cap": is_cap,
        "px": px,
        "py": py,
    }


def asignar_profundidad_y_banda(starters: list[dict], form_str: str) -> None:
    con_xy = [s for s in starters if s["px"] is not None and s["py"] is not None]
    if len(con_xy) >= 9:
        xs = [s["px"] for s in con_xy]
        ys = [s["py"] for s in con_xy]
        max_v = max(max(xs), max(ys), 1.0)
        scale = 1.0 if max_v <= 1.25 else max_v
        pts = [(s["px"] / scale, s["py"] / scale, s) for s in con_xy]

        best_score = -1e9
        best_cfg = ("x", False)
        for axis in ("x", "y"):
            for rev in (False, True):
                ordered = sorted(
                    pts,
                    key=lambda t: (1.0 - (t[0] if axis == "x" else t[1])) if rev else (t[0] if axis == "x" else t[1]),
                )
                d0 = (1.0 - (ordered[0][0] if axis == "x" else ordered[0][1])) if rev else (ordered[0][0] if axis == "x" else ordered[0][1])
                d1 = (1.0 - (ordered[1][0] if axis == "x" else ordered[1][1])) if rev else (ordered[1][0] if axis == "x" else ordered[1][1])
                lat0 = ordered[0][1] if axis == "x" else ordered[0][0]
                s0 = ordered[0][2]
                gap = d1 - d0
                center_bonus = 0.25 - abs(lat0 - 0.5)
                gk_bonus = (2.0 if s0["is_gk"] else 0.0) + (0.6 if s0["num"] == 1 else 0.0)
                score = gk_bonus + gap * 2.5 + center_bonus * 1.2
                if score > best_score:
                    best_score = score
                    best_cfg = (axis, rev)

        axis, rev = best_cfg
        for p in starters:
            if p["px"] is None or p["py"] is None:
                p["depth"] = 0.50
                p["lat"] = 0.50
            else:
                nx = p["px"] / scale
                ny = p["py"] / scale
                raw_d = nx if axis == "x" else ny
                raw_l = ny if axis == "x" else nx
                p["depth"] = clamp(1.0 - raw_d if rev else raw_d, 0.04, 0.92)
                p["lat"] = clamp(raw_l, 0.08, 0.92)
    else:
        lines = formation_lines(form_str)
        counts = [1] + lines
        depths = [0.08] + line_depths(len(lines))
        if sum(counts) != len(starters):
            counts = [1, 4, 3, max(0, len(starters) - 8)]
            depths = [0.08, 0.27, 0.52, 0.78]
        idx = 0
        for cnt, d in zip(counts, depths):
            for j in range(cnt):
                if idx >= len(starters):
                    break
                lat = 0.50 if cnt == 1 else (0.15 + (0.70 * j) / max(1, cnt - 1))
                starters[idx]["depth"] = d
                starters[idx]["lat"] = lat
                idx += 1
        while idx < len(starters):
            starters[idx]["depth"] = 0.50
            starters[idx]["lat"] = 0.50
            idx += 1

    # Clasificar bucket respetando primero flag/texto, y luego orden de depth segun dibujo
    lines = formation_lines(form_str)
    n_def = lines[0]
    n_fwd = lines[-1]
    n_mid = max(0, 10 - n_def - n_fwd)
    ordered_by_depth = sorted(starters, key=lambda p: (0 if p["is_gk"] else 1, p["depth"]))
    for rank, p in enumerate(ordered_by_depth):
        if rank == 0:
            p["bucket"] = "ARQ"
        elif p["bucket_txt"] in ("DEF", "MED", "DEL"):
            p["bucket"] = p["bucket_txt"]
        elif rank <= n_def:
            p["bucket"] = "DEF"
        elif rank <= n_def + n_mid:
            p["bucket"] = "MED"
        else:
            p["bucket"] = "DEL"


def role_label(bucket: str, lat: float, num_in_bucket: int) -> str:
    if bucket == "ARQ":
        return "ARQ"
    if bucket == "DEF":
        if num_in_bucket >= 4:
            if lat < 0.28:
                return "LI"
            if lat > 0.72:
                return "LD"
        return "DFC"
    if bucket == "MED":
        if lat < 0.24:
            return "MI"
        if lat > 0.76:
            return "MD"
        return "MC"
    if bucket == "DEL":
        if num_in_bucket >= 3:
            if lat < 0.30:
                return "EI"
            if lat > 0.70:
                return "ED"
        return "DEL"
    return "MC"


def extraer_lados_lineup(resp: dict) -> tuple[dict | None, dict | None]:
    if not isinstance(resp, dict):
        return None, None
    data = resp.get("data") if isinstance(resp.get("data"), dict) else resp
    if isinstance(data.get("lineups"), dict):
        data = data["lineups"]
    home = data.get("home") or data.get("home_team")
    away = data.get("away") or data.get("away_team")
    if isinstance(home, dict) and isinstance(away, dict):
        return home, away
    return None, None


def procesar_side(side_obj: dict | None, fecha: str, confirmed_default: bool = True) -> dict | None:
    if not isinstance(side_obj, dict):
        return None
    starters_raw = side_obj.get("starters") or side_obj.get("starting_xi") or side_obj.get("starting")
    if not isinstance(starters_raw, list) or len(starters_raw) < 10:
        return None
    cap_ref = extraer_captain_ref(side_obj)
    starters = []
    for raw_p in starters_raw[:11]:
        pr = parse_player_raw(raw_p, cap_ref)
        if pr:
            starters.append(pr)
    if len(starters) < 10:
        return None
    form = norm_formation(side_obj.get("formation")) or "4-3-3"
    asignar_profundidad_y_banda(starters, form)

    bench = []
    bench_raw = side_obj.get("bench") or side_obj.get("substitutes") or []
    if isinstance(bench_raw, list):
        for raw_b in bench_raw[:12]:
            pb = parse_player_raw(raw_b, cap_ref)
            if pb:
                bench.append(pb)

    conf = side_obj.get("confirmed")
    if conf is None:
        conf = confirmed_default and not bool(side_obj.get("lineup_type"))
    return {
        "fecha": fecha,
        "formation": form,
        "confirmed": bool(conf),
        "lineup_type": str(side_obj.get("lineup_type") or ""),
        "coach": extraer_nombre_dt(side_obj),
        "starters": starters,
        "bench": bench,
    }


def extraer_matches_endpoint(sync_txt: str) -> tuple[str, dict]:
    lines = sync_txt.splitlines()
    start = next((i for i, l in enumerate(lines) if "Consultando liga" in l), 0)
    bloque = "\n".join(lines[start : min(len(lines), start + 28)])
    m_path = re.search(r'api_get\(\s*f?["\']([^"\']+)["\']', bloque)
    path = m_path.group(1) if m_path else "/v1/matches"
    params_tpl: dict[str, object] = {}
    m_dict = re.search(r'\{([^{}]*"season"[^{}]*)\}', bloque, flags=re.DOTALL)
    if not m_dict:
        m_dict = re.search(r"\{([^{}]*'season'[^{}]*)\}", bloque, flags=re.DOTALL)
    if m_dict:
        body = m_dict.group(1)
        for k, v in re.findall(r'["\']([a-zA-Z0-9_]+)["\']\s*:\s*([^,\n\}]+)', body):
            vs = v.strip()
            if vs.startswith(("'", '"')) and vs.endswith(("'", '"')):
                params_tpl[k] = vs[1:-1]
            elif vs.isdigit():
                params_tpl[k] = int(vs)
            elif "league" in vs.lower():
                params_tpl[k] = "__LEAGUE__"
            elif vs in ("yr", "season", "anio", "year", "str(yr)"):
                params_tpl[k] = "__SEASON__"
    if not params_tpl:
        params_tpl = {"season": "__SEASON__", "status": "all"}
        if "{league_id}" not in path and "{lid}" not in path:
            params_tpl["league_id"] = "__LEAGUE__"
    return path, params_tpl


def fetch_season_matches(api_key: str, league_id: str, yr: str, path_tpl: str, params_tpl: dict) -> tuple[list[dict], int | None]:
    path = (
        path_tpl.replace("{league_id}", league_id)
        .replace("{lid}", league_id)
        .replace("{yr}", yr)
        .replace("{season}", yr)
    )
    params = {}
    for k, v in params_tpl.items():
        if k in ("page", "offset", "cursor"):
            continue
        if v == "__LEAGUE__":
            params[k] = league_id
        elif v == "__SEASON__":
            params[k] = yr
        else:
            params[k] = v
    todos: list[dict] = []
    vistos: set[str] = set()
    quota_rem: int | None = None
    page = 1
    while page <= 20:
        req_p = dict(params)
        if page > 1:
            req_p["page"] = page
        resp, rem = sp.api_get(path, api_key, params=req_p if req_p else None)
        if rem is not None:
            quota_rem = rem
        chunk = sp.extraer_lista_partidos(resp)
        if not chunk:
            break
        ag = 0
        for m in chunk:
            mid = str(m.get("id") or m.get("match_id") or m.get("fixture_id") or "")
            if mid and mid in vistos:
                continue
            if mid:
                vistos.add(mid)
            todos.append(m)
            ag += 1
        if ag == 0:
            break
        meta = resp.get("meta") if isinstance(resp.get("meta"), dict) else {}
        pag = resp.get("pagination") if isinstance(resp.get("pagination"), dict) else meta
        has_next = False
        if isinstance(pag, dict):
            if pag.get("has_next") or pag.get("hasNextPage") or pag.get("next_page"):
                has_next = True
            elif pag.get("total_pages") and page < int(pag["total_pages"]):
                has_next = True
            elif pag.get("last_page") and page < int(pag["last_page"]):
                has_next = True
            elif pag.get("total") and pag.get("limit") and page * int(pag["limit"]) < int(pag["total"]):
                has_next = True
        if not has_next:
            break
        page += 1
        time.sleep(0.08)
    return todos, quota_rem


def info_partido_meta(m: dict, norm_to_canon: dict[str, str]) -> tuple[str, str, str, str, str, bool]:
    mid = str(m.get("id") or m.get("match_id") or m.get("fixture_id") or "").strip()
    f_ar = str(sp.fecha_ar_partido(m) or "")[:10]
    ht = m.get("home_team") or m.get("homeTeam") or m.get("home") or {}
    at = m.get("away_team") or m.get("awayTeam") or m.get("away") or {}
    hl = str(ht.get("name") or ht.get("short_name") or "").strip()
    hv = str(at.get("name") or at.get("short_name") or "").strip()
    el = sp.mapear_equipo(hl, norm_to_canon) or hl
    ev = sp.mapear_equipo(hv, norm_to_canon) or hv
    st_raw = m.get("status") if m.get("status") is not None else m.get("match_status")
    status = (
        str(st_raw.get("type") or st_raw.get("name") or "").lower()
        if isinstance(st_raw, dict)
        else str(st_raw or "").lower()
    )
    score = m.get("score") if isinstance(m.get("score"), dict) else {}
    gl = m.get("home_score") if m.get("home_score") is not None else score.get("home")
    gv = m.get("away_score") if m.get("away_score") is not None else score.get("away")
    if gl is None and isinstance(score.get("fulltime"), dict):
        gl = score["fulltime"].get("home")
        gv = score["fulltime"].get("away")
    no_jugado = any(
        k in status
        for k in ("sched", "notstart", "upcoming", "fixture", "postpon", "cancel", "tbd", "delay", "suspend", "live", "inplay")
    )
    terminado = any(k in status for k in ("finish", "ended", "complet", "closed", "final", "fulltime", "ft", "aet", "pen"))
    hoy_ar = datetime.now(timezone(timedelta(hours=-3))).strftime("%Y-%m-%d")
    ok_fin = (not no_jugado) and bool(f_ar) and f_ar <= hoy_ar and (
        terminado or (gl is not None and gv is not None and f_ar < hoy_ar)
    )
    return mid, f_ar, el, ev, str(ht.get("image_url") or ""), ok_fin


def calcular_xi_equipo(nombre: str, escudo: str, appearances: list[dict], decay: float = 0.76) -> dict | None:
    if not appearances:
        return None
    apps = sorted(appearances, key=lambda x: x["fecha"], reverse=True)[:8]
    form_w: dict[str, float] = defaultdict(float)
    coach_w: dict[str, float] = defaultdict(float)
    players: dict[str, dict] = {}
    bench_pool: dict[str, dict] = {}
    total_w = 0.0

    for age_idx, ap in enumerate(apps):
        w = decay ** age_idx
        if ap.get("confirmed"):
            w *= 1.05
        total_w += w
        form_w[ap["formation"]] += w
        if ap.get("coach"):
            coach_w[ap["coach"]] += w

        for st_p in ap["starters"]:
            pk = st_p["key"]
            if pk not in players:
                players[pk] = {
                    "key": pk,
                    "name": st_p["name"],
                    "w_sum": 0.0,
                    "starts": 0,
                    "last_idx": age_idx,
                    "cap_w": 0.0,
                    "nums": Counter(),
                    "buckets": defaultdict(float),
                    "depth_sum": 0.0,
                    "lat_sum": 0.0,
                }
            rec = players[pk]
            rec["w_sum"] += w
            rec["starts"] += 1
            if age_idx < rec["last_idx"]:
                rec["last_idx"] = age_idx
                rec["name"] = st_p["name"]
            if st_p["is_cap"]:
                rec["cap_w"] += w
            if st_p["num"] is not None:
                rec["nums"][st_p["num"]] += w
            rec["buckets"][st_p["bucket"]] += w
            rec["depth_sum"] += st_p["depth"] * w
            rec["lat_sum"] += st_p["lat"] * w

        for bn_p in ap.get("bench") or []:
            bk = bn_p["key"]
            if bk not in bench_pool:
                bench_pool[bk] = {
                    "key": bk,
                    "name": bn_p["name"],
                    "w_sum": 0.0,
                    "nums": Counter(),
                    "pos": bn_p["bucket_txt"] or "MED",
                }
            bench_pool[bk]["w_sum"] += w * 0.65
            if bn_p["num"] is not None:
                bench_pool[bk]["nums"][bn_p["num"]] += w

    best_form = max(form_w.items(), key=lambda kv: kv[1])[0] if form_w else "4-3-3"
    best_coach = max(coach_w.items(), key=lambda kv: kv[1])[0] if coach_w else ""
    lines = formation_lines(best_form)
    n_def = lines[0]
    n_fwd = lines[-1]
    n_mid = max(0, 10 - n_def - n_fwd)

    # Completar info de cada candidato
    cands = []
    for rec in players.values():
        prim = max(rec["buckets"].items(), key=lambda kv: kv[1])[0] if rec["buckets"] else "MED"
        avg_d = rec["depth_sum"] / max(1e-6, rec["w_sum"])
        avg_l = rec["lat_sum"] / max(1e-6, rec["w_sum"])
        num = rec["nums"].most_common(1)[0][0] if rec["nums"] else None
        prob = int(round(clamp((rec["w_sum"] / max(1e-6, total_w)) * 100.0, 5.0, 99.0)))
        cands.append({
            **rec,
            "primary": prim,
            "avg_d": avg_d,
            "avg_l": avg_l,
            "num": num,
            "prob": prob,
        })

    def pick_group(target: int, bucket: str, already: set[str], fallback_order: list[str]) -> list[dict]:
        picked: list[dict] = []
        tiers = [bucket] + fallback_order
        for idx_t, b_want in enumerate(tiers):
            if len(picked) >= target:
                break
            pool = [c for c in cands if c["key"] not in already]
            if idx_t == 0:
                pool = [c for c in pool if c["primary"] == b_want]
            elif b_want != "*":
                pool = [c for c in pool if c["buckets"].get(b_want, 0.0) > 0 or c["primary"] == b_want]
            pool.sort(key=lambda c: (c["w_sum"], -c["last_idx"], c["starts"]), reverse=True)
            for c in pool:
                if len(picked) >= target:
                    break
                if c["key"] in already:
                    continue
                picked.append(c)
                already.add(c["key"])
        return picked

    used: set[str] = set()
    gks = pick_group(1, "ARQ", used, ["*"])
    defs = pick_group(n_def, "DEF", used, ["DEF", "MED", "*"])
    fwds = pick_group(n_fwd, "DEL", used, ["DEL", "MED", "*"])
    mids = pick_group(n_mid, "MED", used, ["MED", "DEF", "DEL", "*"])

    # Ordenar cada linea por banda (izquierda -> derecha) y asignar coordenadas limpias del dibujo
    defs.sort(key=lambda c: c["avg_l"])
    fwds.sort(key=lambda c: c["avg_l"])
    mids.sort(key=lambda c: (c["avg_d"], c["avg_l"]))

    # Dividir mediocampo en sublineas si el dibujo tiene >= 4 numeros (ej. 4-2-3-1 -> [2, 3])
    mid_lines = lines[1:-1] if len(lines) >= 3 else [n_mid]
    depths = line_depths(len(lines))
    titulares: list[dict] = []

    def emit_line(group: list[dict], ax: float, bucket: str) -> None:
        g_sorted = sorted(group, key=lambda c: c["avg_l"])
        cnt = len(g_sorted)
        for j, c in enumerate(g_sorted):
            lat = 0.50 if cnt == 1 else (0.14 + (0.72 * j) / max(1, cnt - 1))
            # En el dibujo, ax=0.08 arquero hasta ax=0.82 delantero
            titulares.append({
                "name": c["name"],
                "short": short_name(c["name"], bucket),
                "num": c["num"] if c["num"] is not None else (1 if bucket == "ARQ" else (2 + len(titulares))),
                "pos": bucket,
                "role": role_label(bucket, lat, cnt),
                "ax": round(ax, 3),
                "ay": round(lat, 3),
                "prob": c["prob"],
                "starts": c["starts"],
                "pj": len(apps),
                "cap_w": round(c["cap_w"], 3),
            })

    emit_line(gks, 0.085, "ARQ")
    emit_line(defs, depths[0], "DEF")
    cursor = 0
    for ml_idx, ml_cnt in enumerate(mid_lines):
        sub = mids[cursor : cursor + ml_cnt]
        cursor += ml_cnt
        emit_line(sub, depths[1 + ml_idx], "MED")
    emit_line(fwds, depths[-1], "DEL")

    # Marcar un unico capitan real
    if titulares:
        cap_idx = max(range(len(titulares)), key=lambda i: titulares[i]["cap_w"])
        has_cap = titulares[cap_idx]["cap_w"] > 0
        for i, pl in enumerate(titulares):
            pl["captain"] = bool(has_cap and i == cap_idx)
            pl.pop("cap_w", None)

    # Suplentes / rotacion (los que no entraron en el XI)
    suplentes = []
    for c in sorted([x for x in cands if x["key"] not in used], key=lambda x: x["w_sum"], reverse=True)[:5]:
        suplentes.append({
            "name": c["name"],
            "short": short_name(c["name"], c["primary"]),
            "num": c["num"] if c["num"] is not None else 0,
            "pos": c["primary"],
            "prob": c["prob"],
        })
    if len(suplentes) < 7:
        vistos_s = used | {norm_eq(s["name"]) for s in suplentes}
        for b in sorted(bench_pool.values(), key=lambda x: x["w_sum"], reverse=True):
            if len(suplentes) >= 7:
                break
            if b["key"] in used or norm_eq(b["name"]) in vistos_s:
                continue
            vistos_s.add(norm_eq(b["name"]))
            suplentes.append({
                "name": b["name"],
                "short": short_name(b["name"], b["pos"]),
                "num": b["nums"].most_common(1)[0][0] if b["nums"] else 0,
                "pos": b["pos"],
                "prob": int(round(clamp((b["w_sum"] / max(1e-6, total_w)) * 100.0, 5.0, 70.0))),
            })

    return {
        "nombre": nombre,
        "escudo": escudo,
        "formacion": best_form,
        "dt": best_coach,
        "pj_analizados": len(apps),
        "ultimo_partido": apps[0]["fecha"],
        "confirmado": False,
        "titulares": titulares,
        "suplentes": suplentes,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Genera web/planteles_xi.json con once iniciales probables reales desde PitchAPI")
    parser.add_argument("--por-equipo", type=int, default=8, help="Ultimos N partidos con lineup por equipo")
    parser.add_argument("--delay", type=float, default=0.10, help="Pausa en segundos entre llamadas a PitchAPI")
    parser.add_argument("--forzar", action="store_true", help="Regenera aunque no haya fecha mas nueva")
    args = parser.parse_args()

    escudos_map: dict[str, str] = {}
    if P_MAPA.exists():
        try:
            mt = json.loads(P_MAPA.read_text(encoding="utf-8"))
            for eq in mt.get("equipos") or []:
                if eq.get("n") and eq.get("e"):
                    escudos_map[norm_eq(eq["n"])] = str(eq["e"])
        except Exception:
            pass

    if P_PARTIDOS.exists():
        part_df = pd.read_csv(P_PARTIDOS, encoding="utf-8")
        _, norm_to_canon = sp.construir_mapa_equipos(part_df)
        ultima_csv = str(pd.to_datetime(part_df["fecha"], errors="coerce").max())[:10] if len(part_df) else ""
    else:
        norm_to_canon = {}
        ultima_csv = ""

    old_data = json.loads(OUT_JSON.read_text(encoding="utf-8")) if OUT_JSON.exists() else None
    if old_data and not args.forzar and ultima_csv:
        old_hasta = str(old_data.get("datos_hasta") or "")[:10]
        if old_hasta >= ultima_csv and len(old_data.get("equipos") or {}) >= 20:
            print(f"[PlantelesXI] Ya actualizado hasta {old_hasta} ({len(old_data.get('equipos') or {})} equipos).")
            print("PLANTELES_NUEVOS=0")
            return

    por_equipo: dict[str, list[dict]] = defaultdict(list)
    nombres_canon: dict[str, str] = {}
    fuente_usada = "cache_local"

    # 1) Intentar primero desde cache local si ya tuviera clave 'lineups'
    if CACHE_DIR.exists():
        for fp in sorted(CACHE_DIR.glob("match_*.json")):
            try:
                b = json.loads(fp.read_text(encoding="utf-8"))
            except Exception:
                continue
            lu = b.get("lineups")
            if not lu:
                continue
            m = b.get("match") or {}
            _, f_ar, el, ev, img_h, _ = info_partido_meta(m, norm_to_canon)
            if not f_ar or not el or not ev:
                continue
            h_obj, a_obj = extraer_lados_lineup(lu)
            sh = procesar_side(h_obj, f_ar, True)
            sa = procesar_side(a_obj, f_ar, True)
            if sh:
                kh = norm_eq(el)
                nombres_canon[kh] = el
                por_equipo[kh].append(sh)
                if img_h and kh not in escudos_map:
                    escudos_map[kh] = img_h
            if sa:
                kv = norm_eq(ev)
                nombres_canon[kv] = ev
                por_equipo[kv].append(sa)

    # 2) PitchAPI en vivo para partidos recientes de cada club
    api_key = (os.environ.get("PITCHAPI_API_KEY") or os.environ.get("PITCH_API_KEY") or "").strip()
    if api_key:
        fuente_usada = "pitchapi_lineups"
        league_id = (os.environ.get("LEAGUE_ID") or sp.DEFAULT_LEAGUE_ID).strip()
        path_tpl, params_tpl = extraer_matches_endpoint(SRC_SYNC.read_text(encoding="utf-8"))
        hoy_yr = datetime.now(timezone(timedelta(hours=-3))).year
        seasons = sorted({str(hoy_yr - 1), str(hoy_yr)} | set(sp.temporadas_default()))
        print(f"[PlantelesXI] Consultando PitchAPI liga {league_id}, temporadas={seasons}...")

        quota_rem: int | None = None
        todos_partidos: dict[str, tuple[str, str, str, str]] = {}
        for yr in seasons:
            try:
                lista, rem = fetch_season_matches(api_key, league_id, yr, path_tpl, params_tpl)
                if rem is not None:
                    quota_rem = rem
            except Exception as exc:
                print(f"[PlantelesXI] Aviso listando temporada {yr}: {exc}")
                continue
            for m in lista:
                mid, f_ar, el, ev, img_h, ok_fin = info_partido_meta(m, norm_to_canon)
                if not mid or not ok_fin or not el or not ev:
                    continue
                todos_partidos[mid] = (f_ar, el, ev, img_h)
                nombres_canon[norm_eq(el)] = el
                nombres_canon[norm_eq(ev)] = ev
                if img_h and norm_eq(el) not in escudos_map:
                    escudos_map[norm_eq(el)] = img_h

        # Seleccionar solo los ultimos N partidos por equipo (deduplicados entre rivales)
        partidos_por_eq: dict[str, list[tuple[str, str]]] = defaultdict(list)
        for mid, (f_ar, el, ev, _ih) in todos_partidos.items():
            partidos_por_eq[norm_eq(el)].append((f_ar, mid))
            partidos_por_eq[norm_eq(ev)].append((f_ar, mid))

        mids_elegidos: set[str] = set()
        for eq_k, lst in partidos_por_eq.items():
            lst.sort(reverse=True)
            for _f, mid in lst[: args.por_equipo]:
                mids_elegidos.add(mid)

        print(f"[PlantelesXI] Equipos detectados: {len(partidos_por_eq)} | Lineups a pedir: {len(mids_elegidos)}")
        mids_ord = sorted(mids_elegidos, key=lambda mid: todos_partidos[mid][0], reverse=True)
        # Reiniciar si estamos trayendo datos frescos de la API
        por_equipo = defaultdict(list)
        ok_cnt = 0
        sin_lu = 0
        fallos = 0

        for mid in mids_ord:
            if quota_rem is not None and quota_rem < 150:
                print("[PlantelesXI] Cuota baja (<150), freno descarga por hoy.")
                break
            f_ar, el, ev, _ih = todos_partidos[mid]
            try:
                resp, rem = sp.api_get(f"/v1/matches/{mid}/lineups", api_key)
                if rem is not None:
                    quota_rem = rem
                h_obj, a_obj = extraer_lados_lineup(resp)
                sh = procesar_side(h_obj, f_ar, True)
                sa = procesar_side(a_obj, f_ar, True)
                if not sh and not sa:
                    sin_lu += 1
                    continue
                ok_cnt += 1
                if sh:
                    por_equipo[norm_eq(el)].append(sh)
                if sa:
                    por_equipo[norm_eq(ev)].append(sa)
                if args.delay > 0:
                    time.sleep(args.delay)
            except Exception as exc:
                fallos += 1
                print(f"[PlantelesXI] Fallo lineup {mid} ({f_ar} {el} vs {ev}): {exc}")

        print(f"[PlantelesXI] Descargados: {ok_cnt} | Sin lineup: {sin_lu} | Fallos: {fallos}")

    if not por_equipo:
        print("[PlantelesXI] Sin PITCH_API_KEY ni lineups locales en cache.")
        print("PLANTELES_NUEVOS=0")
        return

    equipos_out: dict[str, dict] = {}
    fechas_max = []
    for eq_k, apps in sorted(por_equipo.items()):
        nombre = nombres_canon.get(eq_k, eq_k.title())
        res = calcular_xi_equipo(nombre, escudos_map.get(eq_k, ""), apps)
        if res and len(res["titulares"]) == 11:
            equipos_out[nombre] = res
            fechas_max.append(res["ultimo_partido"])

    if not equipos_out:
        print("[PlantelesXI] No se pudieron armar once iniciales completos de 11 jugadores.")
        print("PLANTELES_NUEVOS=0")
        return

    out = {
        "actualizado_en": datetime.now(timezone(timedelta(hours=-3))).strftime("%Y-%m-%d %H:%M ART"),
        "datos_hasta": max(fechas_max) if fechas_max else ultima_csv,
        "fuente": fuente_usada,
        "ventana_partidos": args.por_equipo,
        "equipos_count": len(equipos_out),
        "equipos": equipos_out,
    }
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    tmp = OUT_JSON.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(OUT_JSON)

    kb = OUT_JSON.stat().st_size / 1024
    print(f"[OK] web/planteles_xi.json actualizado ({len(equipos_out)} equipos, {kb:.1f} KB, hasta {out['datos_hasta']})")
    print(f"PLANTELES_NUEVOS={len(equipos_out)}")


if __name__ == "__main__":
    main()
