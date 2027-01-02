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
P_TANDAS = RAIZ / "data" / "tandas_penales.json"
P_PLANTELES = RAIZ / "web" / "planteles_xi.json"
P_DATOS_WEB = RAIZ / "web" / "datos_web.json"
P_SALIDA = RAIZ / "web" / "penales.json"

TZ_AR = timezone(timedelta(hours=-3))
ESTADOS_OK = {"finished", "ft", "aet", "pen", "ended", "closed", ""}

# Hiperparametros conservadores (penales = muestra chica, varianza alta)
HALF_LIFE_PEN_DIAS = 365.0
HALF_LIFE_TANDA_DIAS = 730.0
K_KICK_CLUB = 24.0
K_KICK_PLAYER = 12.0
K_MISS_CLUB = 40.0
K_SAVE_CLUB = 28.0
K_TANDA_PRIOR = 10.0  # equivalente a 5V-5D de prior (evita 85/15 por racha corta)
MAX_HIST_LOGODDS = 0.65  # tope de ajuste por historial de tandas por club

P_WIKI_SEQ = RAIZ / "data" / "tandas_wiki_secuencias.csv"
P_WIKI_SEQ = RAIZ / "data" / "tandas_wiki_secuencias.csv"
P_CAL_PENALES = RAIZ / "data" / "penales_calibracion.json"
K_KICK_PRIOR = 100000.0
K_DEF_PRIOR = 1200.0
MAX_DELTA_LOGODDS = 0.40
P_GOL_TANDA_CONMEBOL = 0.7088
P_GOL_TANDA_GLOBAL = 0.7283
P_GOL_TANDA_EUROPA = 0.7300
HALF_LIFE_EB_DIAS = 0.0
USA_EB_WIKI = False

if P_CAL_PENALES.exists():
    try:
        _cal = json.loads(P_CAL_PENALES.read_text(encoding="utf-8"))
        if isinstance(_cal, dict):
            _hl_t = float(_cal.get("half_life_tanda_dias") or HALF_LIFE_TANDA_DIAS)
            _kp_t = float(_cal.get("k_tanda_prior") or K_TANDA_PRIOR)
            if _hl_t >= 90.0:
                HALF_LIFE_TANDA_DIAS = _hl_t
            if _kp_t >= 2.0:
                K_TANDA_PRIOR = _kp_t
            if "k_def_prior" in _cal:
                K_DEF_PRIOR = float(_cal.get("k_def_prior") or 100000.0)
                K_KICK_PRIOR = float(_cal.get("k_kick_prior") or 100000.0)
                MAX_DELTA_LOGODDS = float(_cal.get("max_delta_logodds") or 0.40)
                HALF_LIFE_EB_DIAS = float(_cal.get("half_life_pen_dias") or 0.0)
                P_GOL_TANDA_CONMEBOL = float(_cal.get("p_gol_tanda_conmebol") or P_GOL_TANDA_CONMEBOL)
                P_GOL_TANDA_GLOBAL = float(_cal.get("p_gol_tanda_global") or P_GOL_TANDA_GLOBAL)
                P_GOL_TANDA_EUROPA = float(_cal.get("p_gol_tanda_europa") or P_GOL_TANDA_EUROPA)
                USA_EB_WIKI = True
    except Exception:
        pass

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


def clamp(x: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, x))


def odds(p: float) -> float:
    pc = clamp(p, 1e-4, 1.0 - 1e-4)
    return pc / (1.0 - pc)


def from_odds(o: float) -> float:
    return o / (1.0 + max(1e-6, o))


def logit(p: float) -> float:
    return math.log(odds(p))


def sigmoid(x: float) -> float:
    if x >= 30:
        return 1.0
    if x <= -30:
        return 0.0
    return 1.0 / (1.0 + math.exp(-x))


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


def construir_mapa_equipos() -> tuple[dict[str, str], set[str]]:
    norm_to_canon: dict[str, str] = {}
    eq_canon: set[str] = set()
    if P_PARTIDOS.exists():
        part = pd.read_csv(P_PARTIDOS, encoding="utf-8-sig")
        eq_canon = set(part["equipo_local"].astype(str)) | set(part["equipo_visitante"].astype(str))
        for e in eq_canon:
            norm_to_canon[norm_eq(e)] = e
        for k, v in ALIAS_EQUIPOS.items():
            if v in eq_canon:
                norm_to_canon[norm_eq(k)] = v
    return norm_to_canon, eq_canon


def canonizar(nombre: str, mapa: dict[str, str]) -> str:
    n = str(nombre or "").strip()
    if not n:
        return ""
    return mapa.get(norm_eq(n), n)


def cargar_escudos_y_equipos_web(mapa: dict[str, str]) -> tuple[dict[str, str], list[str]]:
    escudos: dict[str, str] = {}
    equipos_web: list[str] = []
    if P_DATOS_WEB.exists():
        try:
            dw = json.loads(P_DATOS_WEB.read_text(encoding="utf-8"))
            for e in dw.get("equipos") or []:
                nm = canonizar(str(e.get("nombre") or ""), mapa)
                if not nm:
                    continue
                equipos_web.append(nm)
                if e.get("escudo"):
                    escudos[nm] = str(e["escudo"])
        except Exception:
            pass
    return escudos, sorted(set(equipos_web))


def cargar_planteles(mapa: dict[str, str], escudos: dict[str, str]) -> dict[str, dict]:
    planteles: dict[str, dict] = {}
    if not P_PLANTELES.exists():
        return planteles
    try:
        raw = json.loads(P_PLANTELES.read_text(encoding="utf-8"))
        for k, info in (raw.get("equipos") or {}).items():
            if not isinstance(info, dict):
                continue
            club = canonizar(str(info.get("nombre") or k), mapa)
            if info.get("escudo") and club not in escudos:
                escudos[club] = str(info["escudo"])
            arq = None
            jugadores = []
            for j in info.get("titulares") or []:
                nm = str(j.get("name") or "").strip()
                if not nm:
                    continue
                pos = str(j.get("pos") or j.get("role") or "").upper()
                prob = max(0.0, min(100.0, safe_float(j.get("prob"), 75.0)))
                if pos == "ARQ" and arq is None:
                    arq = {"nombre": nm, "prob_xi": int(round(prob))}
                jugadores.append({"name": nm, "norm": norm_persona(nm), "pos": pos, "rol": "TIT", "prob": prob})
            for j in info.get("suplentes") or []:
                nm = str(j.get("name") or "").strip()
                if not nm:
                    continue
                pos = str(j.get("pos") or "").upper()
                prob = max(0.0, min(100.0, safe_float(j.get("prob"), 40.0)))
                jugadores.append({"name": nm, "norm": norm_persona(nm), "pos": pos, "rol": "SUP", "prob": prob})
            planteles[club] = {"arq": arq, "jugadores": jugadores}
    except Exception:
        pass
    return planteles


def emparejar_en_plantel(nombre: str, lista: list[dict]) -> dict | None:
    if not lista:
        return None
    nn = norm_persona(nombre)
    if not nn:
        return None
    for p in lista:
        if p["norm"] == nn:
            return p
    toks = nn.split()
    if len(toks) >= 2:
        cands = [p for p in lista if len(p["norm"].split()) >= 2 and p["norm"].split()[0] == toks[0] and p["norm"].split()[-1] == toks[-1]]
        if len(cands) == 1:
            return cands[0]
        st_a = set(toks)
        cands = [
            p for p in lista
            if len(p["norm"].split()) >= 2
            and (p["norm"].split()[-1] in st_a or toks[-1] in set(p["norm"].split()))
            and len(st_a & set(p["norm"].split())) >= 2
        ]
        if len(cands) == 1:
            return cands[0]
    return None


def asegurar_archivo_tandas() -> None:
    if P_TANDAS.exists():
        return
    plantilla = {
        "_nota": (
            "Archivo opcional para sumar tandas de penales REALES (LPF playoffs, Copa Argentina, copas). "
            "Mientras 'tandas' este vacio, el modelo usa los penales reales de PitchAPI."
        ),
        "_ejemplo_formato": {
            "fecha": "2026-05-10",
            "torneo": "LPF Apertura",
            "ganador": "Boca Juniors",
            "perdedor": "River Plate",
            "marcador": "4-2",
        },
        "tandas": [],
    }
    P_TANDAS.parent.mkdir(parents=True, exist_ok=True)
    P_TANDAS.write_text(json.dumps(plantilla, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


import csv as _csv_mod

_CAT_CONMEBOL = {"Copa Argentina", "Torneos ARG", "Libertadores", "Sudamericana"}
_CAT_EUROPA = {
    "Champions League", "Europa League", "Conference League",
    "Coupe de France", "EFL Cup", "FA Cup",
    "DFB-Pokal", "Copa del Rey", "Coppa Italia",
}

def _region_torneo(torneo: str) -> str:
    t = str(torneo or "").strip()
    if t in _CAT_CONMEBOL:
        return "CONMEBOL"
    if t in _CAT_EUROPA:
        return "EUROPA"
    return "GLOBAL"

def _norm_nospace(s: str) -> str:
    txt = unicodedata.normalize("NFD", str(s or ""))
    txt = "".join(ch for ch in txt if unicodedata.category(ch) != "Mn")
    return re.sub(r"[^a-z0-9]+", "", txt.lower())

def cargar_wiki_secuencias(mapa: dict[str, str], ref_dt: datetime) -> tuple[dict[str, dict], int, int]:
    """Agrega exceso regionalizado de pateo y arco/contencion desde Wikipedia."""
    res: dict[str, dict] = defaultdict(lambda: {
        "tandas": 0, "pat_g": 0, "pat_n": 0, "con_g": 0, "con_n": 0,
        "ex_pat": 0.0, "wt_pat": 0.0, "ex_def": 0.0, "wt_def": 0.0,
    })
    if not P_WIKI_SEQ.exists():
        return res, 0, 0

    mapa_nk = {_norm_nospace(k): v for k, v in mapa.items()}
    ln2_eb = (math.log(2.0) / HALF_LIFE_EB_DIAS) if HALF_LIFE_EB_DIAS >= 90.0 else 0.0
    p0_map = {
        "CONMEBOL": clamp(P_GOL_TANDA_CONMEBOL, 0.55, 0.85),
        "EUROPA": clamp(P_GOL_TANDA_EUROPA, 0.55, 0.85),
        "GLOBAL": clamp(P_GOL_TANDA_GLOBAL, 0.55, 0.85),
    }

    def resolve(raw_nm: str) -> str:
        c = canonizar(raw_nm, mapa)
        nk = _norm_nospace(c)
        return mapa_nk.get(nk, c)

    n_t = 0
    n_k = 0
    with P_WIKI_SEQ.open("r", encoding="utf-8-sig", newline="") as f:
        for r in _csv_mod.DictReader(f):
            try:
                dt = parse_fecha(str(r["fecha"])[:10])
                gg, ng = int(r["g_gan"]), int(r["n_gan"])
                gp, np_ = int(r["g_per"]), int(r["n_per"])
            except Exception:
                continue
            if dt is None or ng < 3 or np_ < 3:
                continue
            gan = resolve(str(r.get("ganador") or ""))
            per = resolve(str(r.get("perdedor") or ""))
            if not gan or not per or norm_eq(gan) == norm_eq(per):
                continue
            p0 = p0_map[_region_torneo(str(r.get("torneo") or ""))]
            ng0 = 1.0 - p0
            v0 = p0 * ng0
            w_t = math.exp(-ln2_eb * max(0.0, float((ref_dt - dt).days))) if ln2_eb else 1.0

            # Ganador: patea (gg/ng), enfrenta (gp/np_)
            rg = res[gan]
            rg["tandas"] += 1
            rg["pat_g"] += gg; rg["pat_n"] += ng
            rg["con_g"] += gp; rg["con_n"] += np_
            rg["ex_pat"] += w_t * (gg - ng * p0)
            rg["wt_pat"] += w_t * (ng * v0)
            rg["ex_def"] += w_t * ((np_ - gp) - np_ * ng0)
            rg["wt_def"] += w_t * (np_ * v0)

            # Perdedor: patea (gp/np_), enfrenta (gg/ng)
            rp = res[per]
            rp["tandas"] += 1
            rp["pat_g"] += gp; rp["pat_n"] += np_
            rp["con_g"] += gg; rp["con_n"] += ng
            rp["ex_pat"] += w_t * (gp - np_ * p0)
            rp["wt_pat"] += w_t * (np_ * v0)
            rp["ex_def"] += w_t * ((ng - gg) - ng * ng0)
            rp["wt_def"] += w_t * (ng * v0)

            n_t += 1
            n_k += ng + np_
    return res, n_t, n_k


def cargar_tandas(mapa: dict[str, str], ref_dt: datetime) -> tuple[dict[str, dict], int]:
    asegurar_archivo_tandas()
    res: dict[str, dict] = defaultdict(lambda: {"v": 0, "d": 0, "w_v": 0.0, "w_d": 0.0})
    try:
        raw = json.loads(P_TANDAS.read_text(encoding="utf-8"))
    except Exception:
        return res, 0
    lista = raw.get("tandas") if isinstance(raw, dict) else (raw if isinstance(raw, list) else [])
    if not isinstance(lista, list):
        return res, 0

    ln2_t = math.log(2.0) / HALF_LIFE_TANDA_DIAS
    n_ok = 0
    for item in lista:
        if not isinstance(item, dict):
            continue
        f_iso = str(item.get("fecha") or "").strip()[:10]
        dt = parse_fecha(f_iso)
        gan = canonizar(str(item.get("ganador") or ""), mapa)
        per = canonizar(str(item.get("perdedor") or ""), mapa)
        if not dt or not gan or not per or norm_eq(gan) == norm_eq(per):
            continue
        dias = max(0.0, float((ref_dt - dt).days))
        w = math.exp(-ln2_t * dias)
        res[gan]["v"] += 1
        res[gan]["w_v"] += w
        res[per]["d"] += 1
        res[per]["w_d"] += w
        n_ok += 1
    return res, n_ok


def prob_penal_dp(p_a: float, p_b: float) -> float:
    """Probabilidad exacta de ganar tanda al mejor de 5 + muerte subita."""
    pa = clamp(p_a, 0.01, 0.99)
    pb = clamp(p_b, 0.01, 0.99)
    da = [math.comb(5, k) * (pa ** k) * ((1.0 - pa) ** (5 - k)) for k in range(6)]
    db = [math.comb(5, k) * (pb ** k) * ((1.0 - pb) ** (5 - k)) for k in range(6)]
    p_win5 = sum(da[i] * db[j] for i in range(6) for j in range(6) if i > j)
    p_tie5 = sum(da[i] * db[i] for i in range(6))
    denom = pa * (1.0 - pb) + (1.0 - pa) * pb
    p_sd = (pa * (1.0 - pb) / denom) if denom > 1e-12 else 0.5
    return p_win5 + p_tie5 * p_sd


def calc_kick_prob(a_rec: dict, b_rec: dict, c0: float) -> float:
    q_a = float(a_rec["conv_sot_est"])
    m_a = float(a_rec["miss_est"])
    s_b = float(b_rec["save_sot_est"])
    c_ab = from_odds((odds(q_a) * odds(1.0 - s_b)) / odds(c0))
    return clamp((1.0 - m_a) * c_ab, 0.58, 0.88)


def calc_shootout_prob(a_rec: dict, b_rec: dict, c0: float) -> tuple[float, float, float]:
    p_ab = calc_kick_prob(a_rec, b_rec, c0)
    p_ba = calc_kick_prob(b_rec, a_rec, c0)
    p_dp = prob_penal_dp(p_ab, p_ba)
    diff_h = float(a_rec["hist_logodds"]) - float(b_rec["hist_logodds"])
    p_final = sigmoid(logit(p_dp) + diff_h)
    return p_final, p_ab, p_ba


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    mapa, eq_canon = construir_mapa_equipos()
    escudos, equipos_web = cargar_escudos_y_equipos_web(mapa)
    planteles = cargar_planteles(mapa, escudos)

    penales: list[dict] = []
    vistos: set[tuple[str, str, str, int, str]] = set()
    no_mapeados: set[str] = set()

    for fp in sorted(CACHE_DIR.glob("match_*.json")):
        try:
            d = json.loads(fp.read_text(encoding="utf-8"))
        except Exception:
            continue
        m = d.get("match") or {}
        status = str(m.get("status") or "").strip().lower()
        if status not in ESTADOS_OK:
            continue
        f_iso = fecha_ar(m)
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", f_iso):
            continue
        ht, at = m.get("home_team") or {}, m.get("away_team") or {}
        hid, aid = str(ht.get("id") or ""), str(at.get("id") or "")
        hn_raw, an_raw = str(ht.get("name") or "").strip(), str(at.get("name") or "").strip()
        if not (hid and aid and hn_raw and an_raw):
            continue
        hn, an = canonizar(hn_raw, mapa), canonizar(an_raw, mapa)
        if eq_canon:
            if hn not in eq_canon:
                no_mapeados.add(hn_raw)
            if an not in eq_canon:
                no_mapeados.add(an_raw)

        own = {hid: hn, aid: an}
        opp = {hid: an, aid: hn}

        for per in ((d.get("shots") or {}).get("data") or {}).get("periods") or []:
            per_s = str(per.get("period") or "").lower()
            if "shootout" in per_s:
                continue
            for s in per.get("shots") or []:
                if "pen" not in str(s.get("situation") or "").lower():
                    continue
                tid = str(s.get("team_id") or "")
                if tid not in own:
                    continue
                pl = s.get("player") or {}
                pname = str(pl.get("name") or "").strip()
                pid = str(pl.get("id") or "").strip() or norm_persona(pname)
                min_i = int(safe_float(s.get("minute"), -1))
                firma = (f_iso, hn, an, min_i, pid)
                if firma in vistos:
                    continue
                vistos.add(firma)
                et = str(s.get("event_type") or "").strip().lower()
                if et == "goal":
                    res = "goal"
                elif et == "attemptsaved":
                    res = "saved"
                else:
                    res = "miss"
                penales.append({
                    "fecha": f_iso,
                    "club": own[tid],
                    "rival": opp[tid],
                    "pid": pid,
                    "player": pname,
                    "res": res,
                })

    if not penales:
        print("[PENALES] No se encontraron penales en data/pitchapi_cache.")
        return

    fechas_dt = [parse_fecha(x["fecha"]) for x in penales if parse_fecha(x["fecha"]) is not None]
    ref_dt = max(fechas_dt)
    datos_hasta = ref_dt.strftime("%Y-%m-%d")
    tandas_club, n_tandas = cargar_tandas(mapa, ref_dt)

    # Tasas globales de liga (sin decaimiento para prior estable)
    n_tot = len(penales)
    n_gol = sum(1 for x in penales if x["res"] == "goal")
    n_sav = sum(1 for x in penales if x["res"] == "saved")
    n_mis = sum(1 for x in penales if x["res"] == "miss")
    n_sot = n_gol + n_sav
    p_gol_liga = n_gol / max(1, n_tot)
    p_mis_liga = n_mis / max(1, n_tot)
    p_sav_sot_liga = n_sav / max(1, n_sot)
    c0_liga = 1.0 - p_sav_sot_liga

    # Agregacion con decaimiento temporal
    ln2_p = math.log(2.0) / HALF_LIFE_PEN_DIAS
    for_c = defaultdict(lambda: {"n": 0, "gol": 0, "sav": 0, "mis": 0, "w_n": 0.0, "w_gol": 0.0, "w_sav": 0.0, "w_mis": 0.0})
    vs_c = defaultdict(lambda: {"n": 0, "gol": 0, "sav": 0, "mis": 0, "w_n": 0.0, "w_gol": 0.0, "w_sav": 0.0, "w_mis": 0.0})
    players_c: dict[str, dict[str, dict]] = defaultdict(dict)

    for x in penales:
        dt = parse_fecha(x["fecha"]) or ref_dt
        w = math.exp(-ln2_p * max(0.0, float((ref_dt - dt).days)))
        c, r, res = x["club"], x["rival"], x["res"]

        fc, vc = for_c[c], vs_c[r]
        fc["n"] += 1; fc["w_n"] += w
        vc["n"] += 1; vc["w_n"] += w
        if res == "goal":
            fc["gol"] += 1; fc["w_gol"] += w
            vc["gol"] += 1; vc["w_gol"] += w
        elif res == "saved":
            fc["sav"] += 1; fc["w_sav"] += w
            vc["sav"] += 1; vc["w_sav"] += w
        else:
            fc["mis"] += 1; fc["w_mis"] += w
            vc["mis"] += 1; vc["w_mis"] += w

        if x["player"]:
            pr = players_c[c].get(x["pid"])
            if pr is None:
                pr = {"nombre": x["player"], "n": 0, "gol": 0, "sav": 0, "mis": 0, "w_n": 0.0, "w_gol": 0.0, "w_sot": 0.0, "ult": x["fecha"]}
                players_c[c][x["pid"]] = pr
            pr["nombre"] = x["player"]
            pr["n"] += 1
            pr["w_n"] += w
            if res == "goal":
                pr["gol"] += 1; pr["w_gol"] += w; pr["w_sot"] += w
            elif res == "saved":
                pr["sav"] += 1; pr["w_sot"] += w
            else:
                pr["mis"] += 1
            if x["fecha"] >= pr["ult"]:
                pr["ult"] = x["fecha"]

    # Cargar secuencias reales de tandas de Wikipedia (regionalizadas)
    wiki_club, n_wiki_tandas, n_wiki_penales = cargar_wiki_secuencias(mapa, ref_dt)

    # Tasa base calibrada de tanda (ARG+CONMEBOL si existe calibracion Wiki)
    p_gol_tanda_base = clamp(P_GOL_TANDA_CONMEBOL, 0.55, 0.85) if (USA_EB_WIKI and n_wiki_tandas > 0) else p_gol_liga
    c0_tanda = clamp(p_gol_tanda_base / max(0.50, 1.0 - p_mis_liga), 0.55, 0.90)
    p_save_sot_tanda = 1.0 - c0_tanda
    v0_tanda = p_gol_tanda_base * (1.0 - p_gol_tanda_base)
    lo_c0_tanda = logit(c0_tanda)
    v_pa = max(1e-4, p_gol_liga * (1.0 - p_gol_liga))
    ng0_pa = 1.0 - p_gol_liga
    use_pat_eb = K_KICK_PRIOR < 50000.0
    use_def_eb = K_DEF_PRIOR < 50000.0

    wiki_club, n_wiki_tandas, n_wiki_penales = cargar_wiki_secuencias(mapa, ref_dt)

    p_gol_tanda_base = clamp(P_GOL_TANDA_CONMEBOL, 0.55, 0.85) if (USA_EB_WIKI and n_wiki_tandas > 0) else p_gol_liga
    c0_tanda = clamp(p_gol_tanda_base / max(0.50, 1.0 - p_mis_liga), 0.55, 0.90)
    p_save_sot_tanda = 1.0 - c0_tanda
    v0_tanda = p_gol_tanda_base * (1.0 - p_gol_tanda_base)
    lo_c0_tanda = logit(c0_tanda)
    v_pa = max(1e-4, p_gol_liga * (1.0 - p_gol_liga))
    ng0_pa = 1.0 - p_gol_liga
    use_pat_eb = K_KICK_PRIOR < 50000.0
    use_def_eb = K_DEF_PRIOR < 50000.0

    # Construir perfil por club
    todos_clubes = sorted(set(equipos_web) | set(planteles.keys()) | set(for_c.keys()) | set(vs_c.keys()))
    equipos_out: dict[str, dict] = {}
    liga_avg_rec = {
        "conv_sot_est": c0_tanda,
        "miss_est": p_mis_liga,
        "save_sot_est": p_save_sot_tanda,
        "hist_logodds": 0.0,
    }

    for club in todos_clubes:
        fc = for_c[club]
        vc = vs_c[club]
        wk = wiki_club.get(club) or {
            "tandas": 0, "pat_g": 0, "pat_n": 0, "con_g": 0, "con_n": 0,
            "ex_pat": 0.0, "wt_pat": 0.0, "ex_def": 0.0, "wt_def": 0.0,
        }
        pl_info = planteles.get(club) or {"arq": None, "jugadores": []}
        pl_list = pl_info["jugadores"]

        takers_act = []
        for _pid, pr in players_c.get(club, {}).items():
            m_pl = emparejar_en_plantel(pr["nombre"], pl_list) if pl_list else None
            if m_pl is not None and m_pl["pos"] == "ARQ":
                continue
            dias_ult = (ref_dt - (parse_fecha(pr["ult"]) or ref_dt)).days
            activo = (m_pl is not None) if pl_list else (dias_ult <= 150)
            p_conv_tot = (pr["w_gol"] + 20.0 * p_gol_liga) / (pr["w_n"] + 20.0)
            takers_act.append({
                "nombre": m_pl["name"] if m_pl else pr["nombre"],
                "n": pr["n"],
                "gol": pr["gol"],
                "pct_est": round(p_conv_tot * 100.0, 1),
                "w_n": pr["w_n"],
                "activo": activo,
                "rol": m_pl["rol"] if m_pl else "",
                "ult": pr["ult"],
            })

        takers_pool = [t for t in takers_act if t["activo"]] or takers_act
        takers_pool.sort(key=lambda t: (-t["w_n"], -t["gol"], -t["pct_est"], t["nombre"].lower()))
        top5 = takers_pool[:5]

        if USA_EB_WIKI and n_wiki_tandas > 0:
            ex_pat_pa = fc["w_gol"] - fc["w_n"] * p_gol_liga
            wt_pat_pa = fc["w_n"] * v_pa
            ex_def_pa = (vc["w_sav"] + vc["w_mis"]) - vc["w_n"] * ng0_pa
            wt_def_pa = vc["w_n"] * v_pa

            d_pat = clamp(
                (wk["ex_pat"] + ex_pat_pa) / (wk["wt_pat"] + wt_pat_pa + K_KICK_PRIOR * v0_tanda),
                -MAX_DELTA_LOGODDS,
                MAX_DELTA_LOGODDS,
            ) if use_pat_eb else 0.0

            d_def = clamp(
                (wk["ex_def"] + ex_def_pa) / (wk["wt_def"] + wt_def_pa + K_DEF_PRIOR * v0_tanda),
                -MAX_DELTA_LOGODDS,
                MAX_DELTA_LOGODDS,
            ) if use_def_eb else 0.0

            conv_sot_est = sigmoid(lo_c0_tanda + d_pat)
            miss_est = p_mis_liga
            save_sot_est = 1.0 - sigmoid(lo_c0_tanda - d_def)
        else:
            w_sot_f = fc["w_gol"] + fc["w_sav"]
            conv_sot_est = (fc["w_gol"] + K_KICK_CLUB * c0_tanda) / (w_sot_f + K_KICK_CLUB)
            miss_est = (fc["w_mis"] + K_MISS_CLUB * p_mis_liga) / (fc["w_n"] + K_MISS_CLUB)
            w_sot_v = vc["w_gol"] + vc["w_sav"]
            save_sot_est = (vc["w_sav"] + K_SAVE_CLUB * p_save_sot_tanda) / (w_sot_v + K_SAVE_CLUB)

        tc = tandas_club.get(club) or {"v": 0, "d": 0, "w_v": 0.0, "w_d": 0.0}
        hist_lo = clamp(
            math.log((tc["w_v"] + K_TANDA_PRIOR * 0.5) / (tc["w_d"] + K_TANDA_PRIOR * 0.5)),
            -MAX_HIST_LOGODDS,
            MAX_HIST_LOGODDS,
        )

        rec = {
            "nombre": club,
            "escudo": escudos.get(club, ""),
            "arq": pl_info["arq"],
            "conv_sot_est": round(conv_sot_est, 5),
            "miss_est": round(miss_est, 5),
            "save_sot_est": round(save_sot_est, 5),
            "kick_vs_avg": round((1.0 - miss_est) * conv_sot_est * 100.0, 1),
            "save_vs_avg": round((1.0 - p_mis_liga) * save_sot_est * 100.0, 1),
            "hist_logodds": round(hist_lo, 5),
            "tandas_v": int(tc["v"]),
            "tandas_d": int(tc["d"]),
            "pen_favor": {"n": fc["n"], "gol": fc["gol"], "ataj": fc["sav"], "err": fc["mis"]},
            "pen_contra": {"n": vc["n"], "gol": vc["gol"], "ataj": vc["sav"], "err": vc["mis"]},
            "wiki_penales": {
                "tandas": int(wk["tandas"]),
                "pat_gol": int(wk["pat_g"]),
                "pat_n": int(wk["pat_n"]),
                "con_nogol": int(wk["con_n"] - wk["con_g"]),
                "con_n": int(wk["con_n"]),
            },
            "ejecutores": [
                {
                    "nombre": t["nombre"],
                    "gol": t["gol"],
                    "n": t["n"],
                    "pct_est": t["pct_est"],
                    "rol": t["rol"],
                }
                for t in top5[:3]
            ],
        }
        p_vs_avg, _pab, _pba = calc_shootout_prob(rec, liga_avg_rec, c0_tanda)
        rec["prob_vs_liga"] = round(p_vs_avg * 100.0, 1)
        equipos_out[club] = rec

    ahora_str = datetime.now(TZ_AR).strftime("%Y-%m-%d %H:%M ART")
    payload = {
        "meta": {
            "generado_en": ahora_str,
            "datos_hasta": datos_hasta,
            "modelo": "Tanda exacta (mejor de 5 + muerte subita) - Empirical Bayes regionalizado (Wiki + PitchAPI)",
            "penales_analizados": n_tot,
            "wiki_secuencias": n_wiki_tandas,
            "wiki_penales": n_wiki_penales,
            "goles_liga": n_gol,
            "atajados_liga": n_sav,
            "errados_liga": n_mis,
            "p_gol_liga": round(p_gol_tanda_base, 5),
            "p_gol_pitchapi": round(p_gol_liga, 5),
            "p_miss_liga": round(p_mis_liga, 5),
            "p_save_sot_liga": round(p_save_sot_tanda, 5),
            "p_save_sot_pitchapi": round(p_sav_sot_liga, 5),
            "k_kick_prior": K_KICK_PRIOR,
            "k_def_prior": K_DEF_PRIOR,
            "half_life_eb_dias": HALF_LIFE_EB_DIAS,
            "tandas_cargadas": n_tandas,
            "half_life_pen_dias": HALF_LIFE_PEN_DIAS,
            "half_life_tanda_dias": HALF_LIFE_TANDA_DIAS,
            "equipos_count": len(equipos_out),
            "nota_fuente": "Calibrado con secuencias exactas de Wikipedia (CONMEBOL ~70.9% / global ~72.8%) + penales en juego de PitchAPI.",
        },
        "escudos": escudos,
        "equipos": equipos_out,
    }

    P_SALIDA.parent.mkdir(parents=True, exist_ok=True)
    tmp = P_SALIDA.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(P_SALIDA)

    print(
        f"[PENALES] OK -> web/penales.json | penales={n_tot} "
        f"(gol={p_gol_liga*100:.1f}%, ataj={n_sav/n_tot*100:.1f}%, err={p_mis_liga*100:.1f}%) "
        f"| equipos={len(equipos_out)} | tandas_hist={n_tandas} | hasta={datos_hasta}"
    )
    if no_mapeados:
        print(f"[PENALES WARN] clubes sin mapear a partidos_arg.csv: {sorted(no_mapeados)}")

    print("\n=== RANKING DE PENALES (vs rival promedio de liga) ===")
    ranking = sorted(equipos_out.values(), key=lambda z: (-z["prob_vs_liga"], -z["kick_vs_avg"], z["nombre"].lower()))
    for i, r in enumerate(ranking, 1):
        arq_n = r["arq"]["nombre"] if r["arq"] else "-"
        td_s = f" | tandas {r['tandas_v']}-{r['tandas_d']}" if (r["tandas_v"] + r["tandas_d"]) else ""
        print(
            f"  {i:>2}. {r['nombre']:<22} {r['prob_vs_liga']:>5.1f}% "
            f"| pat={r['kick_vs_avg']:>4.1f}% ({r['pen_favor']['gol']}/{r['pen_favor']['n']}) "
            f"| atj={r['save_vs_avg']:>4.1f}% ({r['pen_contra']['ataj']}/{r['pen_contra']['n']}) "
            f"| ARQ={arq_n}{td_s}"
        )

    print("\n=== EJEMPLOS DE TANDA DIRECTA ===")
    for a_n, b_n in [
        ("Boca Juniors", "River Plate"),
        ("Racing Club", "Independiente"),
        ("Rosario Central", "Newells Old Boys"),
    ]:
        ac, bc = canonizar(a_n, mapa), canonizar(b_n, mapa)
        if ac in equipos_out and bc in equipos_out:
            p, pab, pba = calc_shootout_prob(equipos_out[ac], equipos_out[bc], c0_tanda)
            print(f"  {ac} vs {bc}: {p*100:.1f}% - {(1-p)*100:.1f}% (por penal: {pab*100:.1f}% vs {pba*100:.1f}%)")


if __name__ == "__main__":
    main()