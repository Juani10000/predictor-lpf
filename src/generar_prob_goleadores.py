from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone
import json
import math
from pathlib import Path
import re
import sys
import unicodedata

import pandas as pd

RAIZ = Path(__file__).resolve().parent.parent
P_PARTIDOS = RAIZ / "data" / "partidos_arg.csv"
CACHE_DIR = RAIZ / "data" / "pitchapi_cache"
P_GOL_CACHE = RAIZ / "data" / "goleadores_cache.json"
P_MAPA_TIROS = RAIZ / "web" / "mapa_tiros.json"
P_PLANTELES = RAIZ / "web" / "planteles_xi.json"
P_DATOS_WEB = RAIZ / "web" / "datos_web.json"
P_PREDICCIONES = RAIZ / "web" / "predicciones.json"
P_SALIDA = RAIZ / "web" / "prob_goleadores.json"

TZ_AR = timezone(timedelta(hours=-3))
ESTADOS_OK = {"finished", "ft", "aet", "pen", "ended", "closed", ""}

HALF_LIFE_DIAS = 180.0
W_XG = 0.72
W_GOLES = 0.28
SHRINK_K = 5.0
PRIOR_POS = {
    "DEL": 0.130,
    "MED": 0.065,
    "DEF": 0.025,
    "": 0.060,
}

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


def norm_persona(s: str) -> str:
    txt = unicodedata.normalize("NFD", str(s or ""))
    txt = "".join(ch for ch in txt if unicodedata.category(ch) != "Mn")
    return re.sub(r"[^a-z0-9]+", " ", txt.lower()).strip()


def safe_float(val, default: float = 0.0) -> float:
    try:
        x = float(val)
        return x if math.isfinite(x) else default
    except (TypeError, ValueError):
        return default


def safe_int(val, default: int = 0) -> int:
    try:
        return int(float(val))
    except (TypeError, ValueError):
        return default


def fecha_ar(match_obj: dict) -> str:
    raw = str(match_obj.get("time_utc") or "").strip()
    if raw:
        try:
            return datetime.fromisoformat(raw.replace("Z", "+00:00")).astimezone(TZ_AR).strftime("%Y-%m-%d")
        except ValueError:
            pass
    return str(match_obj.get("date") or "").strip()[:10]


def parse_fecha(iso: str) -> datetime | None:
    try:
        return datetime.strptime(str(iso)[:10], "%Y-%m-%d")
    except ValueError:
        return None


def norm_pos(raw: str) -> str:
    p = norm_persona(raw).upper()
    if not p:
        return ""
    if any(k in p for k in ("ARQ", "GK", "GOALKEEP", "PORTER")):
        return "ARQ"
    if any(k in p for k in ("DEL", "FWD", "FW", "ATT", "ST", "CF", "LW", "RW", "DC", "EI", "ED", "SD")):
        return "DEL"
    if any(k in p for k in ("DEF", "DF", "CB", "LB", "RB", "WB", "DFC", "LI", "LD", "LAT")):
        return "DEF"
    if any(k in p for k in ("MED", "MID", "MF", "CM", "CAM", "CDM", "LM", "RM", "VOL", "MC", "MCO", "MCD", "ENG")):
        return "MED"
    return ""


def construir_mapa_equipos() -> dict[str, str]:
    norm_to_canon: dict[str, str] = {}
    if P_PARTIDOS.exists():
        part = pd.read_csv(P_PARTIDOS, encoding="utf-8-sig")
        eq_canon = set(part["equipo_local"].astype(str)) | set(part["equipo_visitante"].astype(str))
        for e in eq_canon:
            norm_to_canon[norm_eq(e)] = e
        for k, v in ALIAS_EQUIPOS.items():
            if v in eq_canon:
                norm_to_canon[norm_eq(k)] = v
    return norm_to_canon


def canonizar(nombre: str, mapa: dict[str, str]) -> str:
    n = str(nombre or "").strip()
    if not n:
        return ""
    return mapa.get(norm_eq(n), n)


def cargar_escudos_y_equipos_web(mapa: dict[str, str]) -> tuple[dict[str, str], dict[str, dict]]:
    escudos: dict[str, str] = {}
    eq_web: dict[str, dict] = {}
    if P_DATOS_WEB.exists():
        try:
            dw = json.loads(P_DATOS_WEB.read_text(encoding="utf-8"))
            for e in dw.get("equipos") or []:
                nm = canonizar(str(e.get("nombre") or ""), mapa)
                if not nm:
                    continue
                eq_web[nm] = e
                if e.get("escudo"):
                    escudos[nm] = str(e["escudo"])
        except Exception:
            pass
    return escudos, eq_web


def cargar_planteles(mapa: dict[str, str], escudos: dict[str, str]) -> dict[str, list[dict]]:
    planteles: dict[str, list[dict]] = {}
    if not P_PLANTELES.exists():
        return planteles
    try:
        raw = json.loads(P_PLANTELES.read_text(encoding="utf-8"))
        eqs = raw.get("equipos") or {}
        for k, info in eqs.items():
            if not isinstance(info, dict):
                continue
            club = canonizar(str(info.get("nombre") or k), mapa)
            if info.get("escudo") and club not in escudos:
                escudos[club] = str(info["escudo"])
            lista = []
            for j in info.get("titulares") or []:
                nm = str(j.get("name") or "").strip()
                if not nm:
                    continue
                lista.append({
                    "name": nm,
                    "norm": norm_persona(nm),
                    "pos": norm_pos(str(j.get("pos") or j.get("role") or "")),
                    "rol": "TIT",
                    "prob": max(0.0, min(100.0, safe_float(j.get("prob"), 75.0))),
                })
            for j in info.get("suplentes") or []:
                nm = str(j.get("name") or "").strip()
                if not nm:
                    continue
                lista.append({
                    "name": nm,
                    "norm": norm_persona(nm),
                    "pos": norm_pos(str(j.get("pos") or "")),
                    "rol": "SUP",
                    "prob": max(0.0, min(100.0, safe_float(j.get("prob"), 40.0))),
                })
            planteles[club] = lista
    except Exception:
        pass
    return planteles


def emparejar_en_plantel(nombre: str, lista_plantel: list[dict]) -> dict | None:
    if not lista_plantel:
        return None
    nn = norm_persona(nombre)
    if not nn:
        return None
    # 1) Match exacto normalizado
    for p in lista_plantel:
        if p["norm"] == nn:
            return p
    toks = nn.split()
    if len(toks) >= 2:
        # 2) Primer y ultimo token (unico)
        cands = []
        for p in lista_plantel:
            pt = p["norm"].split()
            if len(pt) >= 2 and pt[0] == toks[0] and pt[-1] == toks[-1]:
                cands.append(p)
        if len(cands) == 1:
            return cands[0]
        # 3) Subconjunto de tokens >=2 incluyendo apellido
        cands = []
        st_a = set(toks)
        for p in lista_plantel:
            pt = p["norm"].split()
            if len(pt) >= 2 and (pt[-1] in st_a or toks[-1] in set(pt)):
                if len(st_a & set(pt)) >= 2:
                    cands.append(p)
        if len(cands) == 1:
            return cands[0]
    return None


def extraer_partidos(mapa: dict[str, str]) -> list[dict]:
    partidos_by_id: dict[str, dict] = {}
    if CACHE_DIR.exists():
        for fp in sorted(CACHE_DIR.glob("match_*.json")):
            try:
                d = json.loads(fp.read_text(encoding="utf-8"))
            except Exception:
                continue
            m = d.get("match") or {}
            mid = str(m.get("id") or fp.stem.replace("match_", "")).strip()
            if not mid:
                continue
            status = str(m.get("status") or "").strip().lower()
            if status not in ESTADOS_OK:
                continue
            f_iso = fecha_ar(m)
            if not re.match(r"^\d{4}-\d{2}-\d{2}$", f_iso):
                continue

            ht = m.get("home_team") or {}
            at = m.get("away_team") or {}
            hid = str(ht.get("id") or "").strip()
            aid = str(at.get("id") or "").strip()
            hname = canonizar(str(ht.get("name") or ""), mapa)
            aname = canonizar(str(at.get("name") or ""), mapa)
            if not hname or not aname:
                continue
            id_to_club = {hid: hname, aid: aname}

            # 1) Eventos (goles, penales, autogoles, apariciones)
            evs = ((d.get("events") or {}).get("data") or {}).get("events") or []
            pen_goal_keys: set[tuple[str, str, int]] = set()
            ev_npg_by_player: dict[tuple[str, str], int] = defaultdict(int)
            ev_pen_goals: dict[tuple[str, str], int] = defaultdict(int)
            ev_names: dict[str, str] = {}
            appearances: dict[tuple[str, str], str] = {}

            for e in evs:
                et = str(e.get("event_type") or "").strip().lower()
                per = str(e.get("period") or "").strip().lower()
                if "shootout" in per:
                    continue
                tid = str(e.get("team_id") or "").strip()
                club = id_to_club.get(tid, "")
                pl = e.get("player") or {}
                pid = str(pl.get("id") or "").strip()
                pname = str(pl.get("name") or "").strip()
                if club and pname:
                    pkey = pid if pid else norm_persona(pname)
                    ev_names[pkey] = pname
                    appearances[(club, pkey)] = pname

                sub_in = e.get("sub_in_player") or {}
                if isinstance(sub_in, dict):
                    sid = str(sub_in.get("id") or "").strip()
                    sname = str(sub_in.get("name") or "").strip()
                    if club and sname:
                        skey = sid if sid else norm_persona(sname)
                        ev_names[skey] = sname
                        appearances[(club, skey)] = sname

                if et != "goal":
                    continue
                if bool(e.get("is_own_goal")):
                    continue
                if not club or not pname:
                    continue
                pkey = pid if pid else norm_persona(pname)
                min_i = safe_int(e.get("minute"), -1)
                if bool(e.get("is_penalty")):
                    pen_goal_keys.add((club, pkey, min_i))
                    ev_pen_goals[(club, pkey)] += 1
                else:
                    ev_npg_by_player[(club, pkey)] += 1

            # 2) Tiros (con xG real por tiro)
            periods = ((d.get("shots") or {}).get("data") or {}).get("periods") or []
            shot_npg_by_player: dict[tuple[str, str], int] = defaultdict(int)
            stats_p: dict[tuple[str, str], dict] = {}

            def get_sp(club_name: str, pkey: str, pname: str) -> dict:
                key = (club_name, pkey)
                if key not in stats_p:
                    stats_p[key] = {
                        "nombre": pname or ev_names.get(pkey, ""),
                        "npxg": 0.0,
                        "npg": 0.0,
                        "pen_att": 0.0,
                        "pen_gol": 0.0,
                        "pen_xg": 0.0,
                        "shots": 0,
                    }
                return stats_p[key]

            for p in periods:
                per_s = str(p.get("period") or "").strip().lower()
                if "shootout" in per_s:
                    continue
                for s in p.get("shots") or []:
                    tid = str(s.get("team_id") or "").strip()
                    club = id_to_club.get(tid, "")
                    pl = s.get("player") or {}
                    pid = str(pl.get("id") or "").strip()
                    pname = str(pl.get("name") or "").strip()
                    if not club or not pname:
                        continue
                    pkey = pid if pid else norm_persona(pname)
                    ev_names[pkey] = pname
                    appearances[(club, pkey)] = pname

                    sp = get_sp(club, pkey, pname)
                    et_s = str(s.get("event_type") or "").strip().lower()
                    sit_s = str(s.get("situation") or "").strip().lower()
                    min_s = safe_int(s.get("minute"), -1)
                    xg = max(0.0, safe_float(s.get("expected_goals"), 0.0))

                    es_pen = ("penal" in sit_s)
                    if not es_pen and et_s == "goal":
                        if (club, pkey, min_s) in pen_goal_keys or (club, pkey, min_s - 1) in pen_goal_keys or (club, pkey, min_s + 1) in pen_goal_keys:
                            es_pen = True

                    if es_pen:
                        sp["pen_att"] += 1.0
                        sp["pen_xg"] += xg if xg > 0 else 0.76
                        if et_s == "goal":
                            sp["pen_gol"] += 1.0
                    else:
                        if et_s == "goal" and xg <= 0.0:
                            xg = 0.20 if bool(s.get("is_inside_box")) else 0.06
                        sp["npxg"] += xg
                        sp["shots"] += 1
                        if et_s == "goal":
                            sp["npg"] += 1.0
                            shot_npg_by_player[(club, pkey)] += 1

            # Completar goles/penales de events que no aparecieron en shots
            for (club, pkey), cnt in ev_npg_by_player.items():
                diff = cnt - shot_npg_by_player.get((club, pkey), 0)
                if diff > 0:
                    sp = get_sp(club, pkey, ev_names.get(pkey, ""))
                    sp["npg"] += float(diff)
                    sp["npxg"] += float(diff) * 0.18
            for (club, pkey), cnt in ev_pen_goals.items():
                sp = get_sp(club, pkey, ev_names.get(pkey, ""))
                if sp["pen_gol"] < cnt:
                    extra_p = float(cnt) - sp["pen_gol"]
                    sp["pen_gol"] += extra_p
                    sp["pen_att"] = max(sp["pen_att"], sp["pen_gol"])
                    sp["pen_xg"] = max(sp["pen_xg"], sp["pen_att"] * 0.76)

            for (club, pkey), pname in appearances.items():
                get_sp(club, pkey, pname)

            partidos_by_id[mid] = {
                "fecha": f_iso,
                "home": hname,
                "away": aname,
                "players": stats_p,
            }

    # Fusionar partidos nuevos (2027+) desde data/goleadores_cache.json
    if P_GOL_CACHE.exists():
        try:
            gc = json.loads(P_GOL_CACHE.read_text(encoding="utf-8"))
            if isinstance(gc, dict):
                for mid, rec in gc.items():
                    if str(mid) in partidos_by_id or not isinstance(rec, dict):
                        continue
                    f_iso = str(rec.get("fecha") or "")[:10]
                    hname = canonizar(str(rec.get("home_name") or ""), mapa)
                    aname = canonizar(str(rec.get("away_name") or ""), mapa)
                    if not re.match(r"^\d{4}-\d{2}-\d{2}$", f_iso) or not hname or not aname:
                        continue
                    hid = str(rec.get("home_id") or "")
                    aid = str(rec.get("away_id") or "")
                    stats_p: dict[tuple[str, str], dict] = {}
                    for g in rec.get("goals") or []:
                        if bool(g.get("is_own_goal")):
                            continue
                        pname = str(g.get("player_name") or "").strip()
                        if not pname:
                            continue
                        pid = str(g.get("player_id") or "").strip()
                        pkey = pid if pid else norm_persona(pname)
                        tid = str(g.get("team_id") or "")
                        tname = canonizar(str(g.get("team_name") or ""), mapa)
                        if not tname:
                            tname = hname if (tid and tid == hid) else (aname if (tid and tid == aid) else "")
                        if not tname:
                            continue
                        key = (tname, pkey)
                        if key not in stats_p:
                            stats_p[key] = {
                                "nombre": pname,
                                "npxg": 0.0,
                                "npg": 0.0,
                                "pen_att": 0.0,
                                "pen_gol": 0.0,
                                "pen_xg": 0.0,
                                "shots": 0,
                            }
                        if bool(g.get("is_penalty")):
                            stats_p[key]["pen_att"] += 1.0
                            stats_p[key]["pen_gol"] += 1.0
                            stats_p[key]["pen_xg"] += 0.76
                        else:
                            stats_p[key]["npg"] += 1.0
                            stats_p[key]["npxg"] += 0.25
                    partidos_by_id[str(mid)] = {
                        "fecha": f_iso,
                        "home": hname,
                        "away": aname,
                        "players": stats_p,
                    }
        except Exception:
            pass

    # Deduplicar por (fecha, local, visitante)
    ordenados = sorted(partidos_by_id.items(), key=lambda kv: (kv[1]["fecha"], kv[0]))
    vistos: set[tuple[str, str, str]] = set()
    salida: list[dict] = []
    for _mid, rec in ordenados:
        firma = (rec["fecha"], norm_eq(rec["home"]), norm_eq(rec["away"]))
        if firma in vistos:
            continue
        vistos.add(firma)
        salida.append(rec)
    return salida


def calcular_top3(local: str, visitante: str, lam_l: float, lam_v: float, perfiles: dict[str, list[dict]], escudos: dict[str, str]) -> list[dict]:
    cands = []
    for club, lam_t in ((local, lam_l), (visitante, lam_v)):
        lam_c = max(0.05, float(lam_t or 0.0))
        for j in perfiles.get(club) or []:
            lam_j = lam_c * float(j["share"])
            prob = (1.0 - math.exp(-lam_j)) * 100.0
            cands.append({
                "nombre": j["nombre"],
                "equipo": club,
                "escudo": escudos.get(club, ""),
                "prob": round(prob, 1),
                "xg_ind": round(lam_j, 2),
                "pos": j.get("pos", ""),
                "rol": j.get("rol", ""),
                "prob_xi": j.get("prob_xi"),
                "pen_taker": bool(j.get("pen_share", 0.0) >= 0.25),
            })
    cands.sort(key=lambda x: (-x["prob"], -x["xg_ind"], x["nombre"].lower()))
    return cands[:3]


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    mapa = construir_mapa_equipos()
    escudos, eq_web = cargar_escudos_y_equipos_web(mapa)
    planteles = cargar_planteles(mapa, escudos)
    partidos = extraer_partidos(mapa)

    if not partidos:
        print("[PROB_GOL] No se encontraron partidos en cache.")
        return

    fechas_dt = [parse_fecha(p["fecha"]) for p in partidos if parse_fecha(p["fecha"]) is not None]
    ref_dt = max(fechas_dt)
    datos_hasta = ref_dt.strftime("%Y-%m-%d")

    # Estructuras agregadas con decaimiento temporal
    team_matches: dict[str, list[tuple[str, float, float, float]]] = defaultdict(list)
    club_player: dict[str, dict[str, dict]] = defaultdict(dict)
    global_player_last: dict[str, tuple[str, str]] = {}

    ln2_hl = math.log(2.0) / HALF_LIFE_DIAS
    total_league_q = 0.0
    total_league_pen_xg = 0.0

    for p in partidos:
        f_iso = p["fecha"]
        dt = parse_fecha(f_iso)
        if dt is None:
            continue
        dias = max(0.0, float((ref_dt - dt).days))
        w = math.exp(-ln2_hl * dias)

        team_q = defaultdict(float)
        team_pen = defaultdict(float)
        for (club, pkey), sp in p["players"].items():
            q_m = W_XG * sp["npxg"] + W_GOLES * sp["npg"]
            team_q[club] += q_m
            team_pen[club] += sp["pen_xg"]

            if pkey not in club_player[club]:
                club_player[club][pkey] = {
                    "nombre": sp["nombre"],
                    "w_q": 0.0,
                    "w_npxg": 0.0,
                    "w_npg": 0.0,
                    "w_pen_att": 0.0,
                    "w_pen_gol": 0.0,
                    "goles_hist": 0,
                    "xg_hist": 0.0,
                    "pen_hist": 0,
                    "pj_ev": 0,
                    "first_f": f_iso,
                    "last_f": f_iso,
                }
            rec = club_player[club][pkey]
            if sp["nombre"]:
                rec["nombre"] = sp["nombre"]
            rec["w_q"] += w * q_m
            rec["w_npxg"] += w * sp["npxg"]
            rec["w_npg"] += w * sp["npg"]
            rec["w_pen_att"] += w * sp["pen_att"]
            rec["w_pen_gol"] += w * sp["pen_gol"]
            rec["goles_hist"] += int(round(sp["npg"] + sp["pen_gol"]))
            rec["xg_hist"] += sp["npxg"] + sp["pen_xg"]
            rec["pen_hist"] += int(round(sp["pen_gol"]))
            rec["pj_ev"] += 1
            if f_iso < rec["first_f"]:
                rec["first_f"] = f_iso
            if f_iso >= rec["last_f"]:
                rec["last_f"] = f_iso

            prev = global_player_last.get(pkey)
            if prev is None or f_iso >= prev[0]:
                global_player_last[pkey] = (f_iso, club)

        for club in (p["home"], p["away"]):
            qm = team_q.get(club, 0.0)
            pm = team_pen.get(club, 0.0)
            team_matches[club].append((f_iso, w, qm, pm))
            total_league_q += w * qm
            total_league_pen_xg += w * pm

    league_pen_frac = total_league_pen_xg / max(total_league_q + total_league_pen_xg, 1e-6)
    league_pen_frac = max(0.06, min(0.14, league_pen_frac))

    # Construir perfil ofensivo por club
    perfiles_out: dict[str, list[dict]] = {}
    todos_clubes = sorted(set(team_matches.keys()) | set(planteles.keys()))

    for club in todos_clubes:
        tm_list = sorted(team_matches.get(club) or [], key=lambda x: x[0])
        if not tm_list:
            continue
        last_club_dt = parse_fecha(tm_list[-1][0]) or ref_dt
        tot_w = sum(x[1] for x in tm_list)
        tot_wq = sum(x[1] * x[2] for x in tm_list)
        tot_wpen = sum(x[1] * x[3] for x in tm_list)
        if tot_w < 1e-6 or tot_wq < 1e-6:
            continue

        avg_q_t = tot_wq / tot_w
        avg_pen_t = tot_wpen / tot_w
        # Fraccion de xG del equipo proveniente de penales, suavizada hacia la liga
        team_pen_frac = (tot_wpen + 10.0 * league_pen_frac * (avg_q_t + avg_pen_t)) / max(
            (tot_wq + tot_wpen) + 10.0 * (avg_q_t + avg_pen_t), 1e-6
        )
        team_pen_frac = max(0.05, min(0.16, team_pen_frac))

        pl_list = planteles.get(club) or []
        has_pl = len(pl_list) >= 8

        raw_cands = []
        tot_pen_att_active = 0.0

        for pkey, rec in (club_player.get(club) or {}).items():
            last_p_dt = parse_fecha(rec["last_f"]) or last_club_dt
            dias_sin_club = (last_club_dt - last_p_dt).days
            m_pl = emparejar_en_plantel(rec["nombre"], pl_list)

            # Verificar si se fue a otro club mas recientemente
            ult_global_f, ult_global_club = global_player_last.get(pkey, (rec["last_f"], club))
            if ult_global_club != club and ult_global_f > rec["last_f"] and m_pl is None:
                continue

            if has_pl:
                if m_pl is None and dias_sin_club > 75:
                    continue
            else:
                if dias_sin_club > 120:
                    continue

            pos = m_pl["pos"] if m_pl else ""
            if pos == "ARQ":
                continue

            # Denominador de ventana del jugador en este club (desde su primera aparicion aqui)
            win_w = 0.0
            win_wq = 0.0
            for f_m, w_m, q_m, _pm in tm_list:
                if f_m >= rec["first_f"]:
                    win_w += w_m
                    win_wq += w_m * q_m
            if win_w < 6.0:
                win_wq = max(win_wq, 6.0 * avg_q_t)

            mu_pos = PRIOR_POS.get(pos, PRIOR_POS[""])
            share_open = (rec["w_q"] + SHRINK_K * mu_pos * avg_q_t) / max(win_wq + SHRINK_K * avg_q_t, 1e-6)

            if m_pl is not None:
                rol = m_pl["rol"]
                prob_xi = round(m_pl["prob"], 0)
                if rol == "TIT":
                    factor_xi = 0.78 + 0.30 * (m_pl["prob"] / 100.0)
                else:
                    factor_xi = 0.55 + 0.30 * (m_pl["prob"] / 100.0)
            else:
                rol = "ROT"
                prob_xi = None
                factor_xi = 0.58 if has_pl else 0.90

            pen_w_ok = rec["w_pen_att"] if rec["w_pen_att"] >= 0.15 else 0.0
            if pen_w_ok > 0:
                tot_pen_att_active += pen_w_ok * factor_xi

            raw_cands.append({
                "nombre": m_pl["name"] if m_pl else rec["nombre"],
                "pos": pos,
                "rol": rol,
                "prob_xi": int(prob_xi) if prob_xi is not None else None,
                "share_open": share_open,
                "factor_xi": factor_xi,
                "pen_w_eff": pen_w_ok * factor_xi,
                "goles_hist": int(rec["goles_hist"]),
                "xg_hist": round(rec["xg_hist"], 2),
                "pen_hist": int(rec["pen_hist"]),
                "pj_ev": int(rec["pj_ev"]),
                "ult": rec["last_f"],
            })

        # Calcular shares finales (open play + penales)
        items = []
        for c in raw_cands:
            pen_share = 0.0
            if c["pen_w_eff"] > 0:
                pen_share = min(0.85, c["pen_w_eff"] / (tot_pen_att_active + 0.35))
            share_total = (c["share_open"] * (1.0 - team_pen_frac) + pen_share * team_pen_frac) * c["factor_xi"]
            items.append({
                "nombre": c["nombre"],
                "pos": c["pos"],
                "rol": c["rol"],
                "prob_xi": c["prob_xi"],
                "share_raw": max(0.0, min(0.48, share_total)),
                "pen_share": round(pen_share, 3),
                "goles_hist": c["goles_hist"],
                "xg_hist": c["xg_hist"],
                "pen_hist": c["pen_hist"],
                "pj_ev": c["pj_ev"],
                "ult": c["ult"],
            })

        # Si la suma excede 0.97, escalar proporcionalmente (nunca inflar hacia arriba)
        suma_s = sum(x["share_raw"] for x in items)
        escala = (0.97 / suma_s) if suma_s > 0.97 else 1.0

        final_list = []
        for x in items:
            s_fin = round(min(0.48, x["share_raw"] * escala), 4)
            if s_fin <= 0.005:
                continue
            final_list.append({
                "nombre": x["nombre"],
                "pos": x["pos"],
                "rol": x["rol"],
                "prob_xi": x["prob_xi"],
                "share": s_fin,
                "pen_share": x["pen_share"],
                "goles_hist": x["goles_hist"],
                "xg_hist": x["xg_hist"],
                "pen_hist": x["pen_hist"],
                "pj_ev": x["pj_ev"],
                "ult": x["ult"],
            })

        final_list.sort(key=lambda z: (-z["share"], -z["xg_hist"], z["nombre"].lower()))
        perfiles_out[club] = final_list[:12]

    ahora_str = datetime.now(TZ_AR).strftime("%Y-%m-%d %H:%M ART")
    payload = {
        "meta": {
            "generado_en": ahora_str,
            "datos_hasta": datos_hasta,
            "modelo": "Poisson por jugador (72% npxG + 28% npG + penales, half-life 180d, XI probable)",
            "partidos_analizados": len(partidos),
            "equipos_count": len(perfiles_out),
            "half_life_dias": HALF_LIFE_DIAS,
            "league_pen_frac": round(league_pen_frac, 4),
        },
        "escudos": escudos,
        "equipos": perfiles_out,
    }

    P_SALIDA.parent.mkdir(parents=True, exist_ok=True)
    tmp = P_SALIDA.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(P_SALIDA)

    # Enriquecer web/predicciones.json si tiene proximos partidos
    n_enr = 0
    if P_PREDICCIONES.exists():
        try:
            pr = json.loads(P_PREDICCIONES.read_text(encoding="utf-8"))
            lista_p = pr.get("partidos") or []
            if lista_p:
                for match_p in lista_p:
                    eq_l = canonizar(str(match_p.get("local") or ""), mapa)
                    eq_v = canonizar(str(match_p.get("visitante") or ""), mapa)
                    xl = safe_float(match_p.get("xg_local"), 1.25)
                    xv = safe_float(match_p.get("xg_visitante"), 1.00)
                    match_p["top_goleadores"] = calcular_top3(eq_l, eq_v, xl, xv, perfiles_out, escudos)
                    n_enr += 1
                tmp_p = P_PREDICCIONES.with_suffix(".json.tmp")
                tmp_p.write_text(json.dumps(pr, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
                tmp_p.replace(P_PREDICCIONES)
        except Exception as exc:
            print(f"[PROB_GOL WARN] No pude enriquecer predicciones.json: {exc}")

    print(
        f"[PROB_GOL] OK -> web/prob_goleadores.json | partidos={len(partidos)} "
        f"| equipos={len(perfiles_out)} | hasta={datos_hasta} "
        f"| pen_frac_liga={league_pen_frac:.3f} | pred_enriquecidos={n_enr}"
    )

    # Mostrar meta de mapa_tiros.json (solo diagnostico para futura integracion xG 2027)
    if P_MAPA_TIROS.exists():
        try:
            mt = json.loads(P_MAPA_TIROS.read_text(encoding="utf-8"))
            print("[MAPA_TIROS META]", json.dumps(mt.get("meta") or {}, ensure_ascii=False)[:420])
        except Exception:
            pass

    # Chequeo visual en 3 clasicos de referencia
    ejemplos = [
        ("Boca Juniors", "River Plate", 1.45, 1.05),
        ("Racing Club", "Independiente", 1.40, 1.00),
        ("Rosario Central", "Newells Old Boys", 1.50, 0.90),
    ]
    print("\n=== EJEMPLOS DE TOP 3 (xG de referencia) ===")
    for el_n, ev_n, xl, xv in ejemplos:
        el_c = canonizar(el_n, mapa)
        ev_c = canonizar(ev_n, mapa)
        if el_c in perfiles_out and ev_c in perfiles_out:
            top3 = calcular_top3(el_c, ev_c, xl, xv, perfiles_out, escudos)
            print(f"  {el_c} vs {ev_c} (xG {xl:.2f} - {xv:.2f}):")
            for i, g in enumerate(top3, 1):
                pen_s = " [Pen]" if g["pen_taker"] else ""
                xi_s = f" {g['rol']}" + (f" {g['prob_xi']}%" if g["prob_xi"] is not None else "")
                print(f"    {i}. {g['nombre']:<24} ({g['equipo']:<16}){xi_s}{pen_s} -> {g['prob']:>5.1f}%")


if __name__ == "__main__":
    main()