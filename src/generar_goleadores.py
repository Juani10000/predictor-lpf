from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import re
import sys
import unicodedata

import pandas as pd

RAIZ = Path(__file__).resolve().parent.parent
P_PARTIDOS = RAIZ / "data" / "partidos_arg.csv"
CACHE_DIR = RAIZ / "data" / "pitchapi_cache"
P_GOL_CACHE = RAIZ / "data" / "goleadores_cache.json"
P_SALIDA = RAIZ / "web" / "goleadores.json"
TZ_AR = timezone(timedelta(hours=-3))
ESTADOS_OK = {"finished", "ft", "aet", "pen", "ended", "closed", ""}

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


def fecha_ar(match_obj: dict) -> str:
    raw = str(match_obj.get("time_utc") or "").strip()
    if raw:
        try:
            return datetime.fromisoformat(raw.replace("Z", "+00:00")).astimezone(TZ_AR).strftime("%Y-%m-%d")
        except ValueError:
            pass
    return str(match_obj.get("date") or "").strip()[:10]


def fmt_fecha_es(iso: str) -> str:
    parts = str(iso or "").split("-")
    if len(parts) == 3:
        return f"{parts[2]}/{parts[1]}/{parts[0]}"
    return str(iso or "")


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


def canonizar_equipo(nombre: str, norm_to_canon: dict[str, str]) -> str:
    n = str(nombre or "").strip()
    if not n:
        return ""
    return norm_to_canon.get(norm_eq(n), n)


def cargar_partidos_desde_pitchapi() -> dict[str, dict]:
    partidos: dict[str, dict] = {}
    if not CACHE_DIR.exists():
        return partidos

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
        hname = str(ht.get("name") or "").strip()
        aname = str(at.get("name") or "").strip()
        id_to_name = {hid: hname, aid: aname}

        evs = ((d.get("events") or {}).get("data") or {}).get("events") or []
        goals = []
        for e in evs:
            if str(e.get("event_type") or "").strip().lower() != "goal":
                continue
            per = str(e.get("period") or "").strip().lower()
            if "shootout" in per:
                continue
            pl = e.get("player") or {}
            pid = str(pl.get("id") or "").strip()
            pname = str(pl.get("name") or "").strip()
            tid = str(e.get("team_id") or "").strip()
            if not pname:
                continue
            goals.append({
                "player_id": pid,
                "player_name": pname,
                "team_id": tid,
                "team_name": id_to_name.get(tid, ""),
                "minute": e.get("minute"),
                "minute_added": e.get("minute_added"),
                "period": e.get("period") or "",
                "is_penalty": bool(e.get("is_penalty")),
                "is_own_goal": bool(e.get("is_own_goal")),
            })

        partidos[mid] = {
            "fecha": f_iso,
            "home_id": hid,
            "home_name": hname,
            "away_id": aid,
            "away_name": aname,
            "goals": goals,
        }
    return partidos


def cargar_partidos_desde_gol_cache() -> dict[str, dict]:
    if not P_GOL_CACHE.exists():
        return {}
    try:
        raw = json.loads(P_GOL_CACHE.read_text(encoding="utf-8"))
        return raw if isinstance(raw, dict) else {}
    except Exception:
        return {}


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    norm_to_canon = construir_mapa_equipos()
    partidos = cargar_partidos_desde_pitchapi()
    extra = cargar_partidos_desde_gol_cache()
    for mid, rec in extra.items():
        if str(mid) not in partidos and isinstance(rec, dict):
            partidos[str(mid)] = rec

    por_anio: dict[str, dict[str, dict]] = {}
    fechas_por_anio: dict[str, list[str]] = {}
    vistos_firma: set[tuple[str, str, str]] = set()
    omitidos_dup = 0

    ordenados = sorted(
        partidos.items(),
        key=lambda kv: (str(kv[1].get("fecha") or ""), str(kv[0])),
    )

    for _mid, rec in ordenados:
        f_iso = str(rec.get("fecha") or "")[:10]
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", f_iso):
            continue
        el = canonizar_equipo(str(rec.get("home_name") or ""), norm_to_canon)
        ev = canonizar_equipo(str(rec.get("away_name") or ""), norm_to_canon)
        firma = (f_iso, norm_eq(el), norm_eq(ev))
        if el and ev and firma in vistos_firma:
            omitidos_dup += 1
            continue
        if el and ev:
            vistos_firma.add(firma)

        anio = f_iso[:4]
        fechas_por_anio.setdefault(anio, []).append(f_iso)
        bucket = por_anio.setdefault(anio, {})

        hid = str(rec.get("home_id") or "")
        aid = str(rec.get("away_id") or "")
        for g in rec.get("goals") or []:
            if bool(g.get("is_own_goal")):
                continue
            per = str(g.get("period") or "").strip().lower()
            if "shootout" in per:
                continue
            pname = str(g.get("player_name") or "").strip()
            if not pname:
                continue
            pid = str(g.get("player_id") or "").strip()
            pkey = pid if pid else norm_eq(pname)

            tid = str(g.get("team_id") or "")
            tname_raw = str(g.get("team_name") or "")
            if not tname_raw:
                if tid and tid == hid:
                    tname_raw = el
                elif tid and tid == aid:
                    tname_raw = ev
            equipo = canonizar_equipo(tname_raw, norm_to_canon)

            item = bucket.get(pkey)
            if item is None:
                item = {
                    "nombre": pname,
                    "equipo": equipo,
                    "goles": 0,
                    "penales": 0,
                    "pj": 0,
                    "asistencias": 0,
                    "_ultima_fecha": f_iso,
                }
                bucket[pkey] = item

            item["goles"] += 1
            if bool(g.get("is_penalty")):
                item["penales"] += 1
            if equipo and f_iso >= item["_ultima_fecha"]:
                item["equipo"] = equipo
                item["_ultima_fecha"] = f_iso

    hoy_ar = datetime.now(TZ_AR)
    anios_con_goles = sorted(y for y, b in por_anio.items() if b)
    if not anios_con_goles:
        print("[GOLEADORES] Sin eventos de gol disponibles; mantengo web/goleadores.json sin cambios.")
        return

    # Muestra el ultimo año con goles <= año actual (ej. 2026 hasta que arranque 2027)
    candidatos = [y for y in anios_con_goles if int(y) <= hoy_ar.year]
    anio_activo = candidatos[-1] if candidatos else anios_con_goles[-1]

    ranking = list(por_anio[anio_activo].values())
    ranking.sort(key=lambda x: (-x["goles"], x["penales"], x["nombre"].lower()))

    # Top 50 incluyendo empatados en el puesto 50 (tope 80)
    tope = 50
    if len(ranking) > tope:
        corte = ranking[tope - 1]["goles"]
        ranking = [x for i, x in enumerate(ranking) if i < tope or x["goles"] == corte][:80]

    goleadores_out = [
        {
            "nombre": x["nombre"],
            "equipo": x["equipo"],
            "goles": int(x["goles"]),
            "penales": int(x["penales"]),
            "pj": 0,
            "asistencias": 0,
        }
        for x in ranking
    ]

    fechas_act = fechas_por_anio.get(anio_activo, [])
    datos_hasta = max(fechas_act) if fechas_act else ""
    payload = {
        "temporada": int(anio_activo),
        "actualizado": f"hasta {fmt_fecha_es(datos_hasta)}" if datos_hasta else "",
        "datos_hasta": datos_hasta,
        "partidos_procesados": len(fechas_act),
        "goleadores": goleadores_out,
        "asistencias": [],
    }

    P_SALIDA.parent.mkdir(parents=True, exist_ok=True)
    tmp = P_SALIDA.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(P_SALIDA)

    print(
        f"[GOLEADORES] OK -> web/goleadores.json | temporada={anio_activo} "
        f"| partidos={len(fechas_act)} (dup_omitidos={omitidos_dup}) "
        f"| jugadores={len(goleadores_out)} | hasta={datos_hasta}"
    )
    print(f"GOLEADORES_TEMPORADA={anio_activo}")
    print(f"GOLEADORES_COUNT={len(goleadores_out)}")
    for i, g in enumerate(goleadores_out[:15], 1):
        pen_txt = f" ({g['penales']}p)" if g["penales"] else ""
        print(f"  {i:>2}. {g['nombre']:<26} {g['equipo']:<22} {g['goles']:>2} goles{pen_txt}")


if __name__ == "__main__":
    main()