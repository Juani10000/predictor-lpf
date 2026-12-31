from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
import json
import math
from pathlib import Path
import sys

import pandas as pd

RAIZ = Path(__file__).resolve().parent.parent
if str(RAIZ / "src") not in sys.path:
    sys.path.insert(0, str(RAIZ / "src"))

from parsear_pitchapi import ALIAS_EQUIPOS, norm_eq  # noqa: E402

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

CACHE_DIR = RAIZ / "data" / "pitchapi_cache"
P_PARTIDOS = RAIZ / "data" / "partidos_arg.csv"
P_DATOS_WEB = RAIZ / "web" / "datos_web.json"
OUT_JSON = RAIZ / "web" / "mapa_tiros.json"
TZ_AR = timezone(timedelta(hours=-3))


def fin_num(val, default=None):
    if isinstance(val, bool) or val is None:
        return default
    if isinstance(val, (int, float)):
        return float(val) if math.isfinite(val) else default
    try:
        v = float(val)
        return v if math.isfinite(v) else default
    except (ValueError, TypeError):
        return default


def norm_ev(raw: str) -> str:
    s = (raw or "").strip().lower()
    if "goal" in s and "own" not in s:
        return "goal"
    if "saved" in s or "save" in s:
        return "saved"
    if "post" in s or "wood" in s or "bar" in s:
        return "post"
    if "block" in s:
        return "blocked"
    if "miss" in s or "wide" in s or "off" in s:
        return "miss"
    return "other"


def fecha_ar(m: dict) -> str:
    raw = str(m.get("time_utc") or "").strip()
    if raw:
        try:
            return datetime.fromisoformat(raw.replace("Z", "+00:00")).astimezone(TZ_AR).strftime("%Y-%m-%d")
        except ValueError:
            pass
    return str(m.get("date") or "").strip()[:10]


def cargar_canon_y_escudos() -> tuple[dict[str, str], dict[str, str]]:
    norm_to_canon: dict[str, str] = {}
    eq_canon: set[str] = set()
    if P_PARTIDOS.exists():
        part = pd.read_csv(P_PARTIDOS, encoding="utf-8")
        eq_canon = set(part["equipo_local"].astype(str)) | set(part["equipo_visitante"].astype(str))
        norm_to_canon = {norm_eq(e): e for e in eq_canon}
        for k, v in ALIAS_EQUIPOS.items():
            if v in eq_canon:
                norm_to_canon[norm_eq(k)] = v

    escudos: dict[str, str] = {}
    if P_DATOS_WEB.exists():
        dw = json.loads(P_DATOS_WEB.read_text(encoding="utf-8"))
        for eq in dw.get("equipos") or []:
            nm = str(eq.get("nombre") or "")
            esc = str(eq.get("escudo") or "")
            if nm and esc:
                escudos[nm] = esc
                norm_to_canon.setdefault(norm_eq(nm), nm)

    return norm_to_canon, escudos


def map_nombre(raw: str, norm_to_canon: dict[str, str]) -> str:
    s = str(raw or "").strip()
    return norm_to_canon.get(norm_eq(s), s)


def main() -> None:
    parser = argparse.ArgumentParser(description="Genera web/mapa_tiros.json desde data/pitchapi_cache")
    parser.add_argument("--anio", default="2026", help="Filtra por anio (ej: 2026) o 'todos'")
    parser.add_argument("--max-partidos", type=int, default=0, help="Limite de partidos (0=todos del filtro)")
    args = parser.parse_args()

    archivos = sorted(CACHE_DIR.glob("match_*.json"))
    if not archivos:
        raise SystemExit(f"No hay match_*.json en {CACHE_DIR}")

    norm_to_canon, escudos = cargar_canon_y_escudos()

    crudos: list[tuple[str, dict]] = []
    max_x, max_y = 0.0, 0.0
    goal_ys: list[float] = []
    goal_zs: list[float] = []

    for fp in archivos:
        try:
            b = json.loads(fp.read_text(encoding="utf-8"))
        except Exception:
            continue
        m = b.get("match") or {}
        f_ar = fecha_ar(m)
        if not f_ar:
            continue
        if args.anio != "todos" and not f_ar.startswith(args.anio):
            continue
        periods = ((b.get("shots") or {}).get("data") or {}).get("periods") or []
        if not any((p.get("shots") or []) for p in periods):
            continue
        crudos.append((f_ar, b))

    # Si el anio pedido quedo vacio, tomar ultimos 520 disponibles
    if not crudos and args.anio != "todos":
        print(f"[INFO] Sin partidos en {args.anio}; uso todos los disponibles en cache.")
        for fp in archivos:
            try:
                b = json.loads(fp.read_text(encoding="utf-8"))
            except Exception:
                continue
            m = b.get("match") or {}
            f_ar = fecha_ar(m)
            periods = ((b.get("shots") or {}).get("data") or {}).get("periods") or []
            if f_ar and any((p.get("shots") or []) for p in periods):
                crudos.append((f_ar, b))

    crudos.sort(key=lambda x: x[0], reverse=True)
    if args.max_partidos > 0:
        crudos = crudos[: args.max_partidos]

    ev_order = ["goal", "saved", "post", "blocked", "miss", "other"]
    ev_idx = {k: i for i, k in enumerate(ev_order)}
    sit_idx: dict[str, int] = {}
    typ_idx: dict[str, int] = {}
    jug_idx: dict[str, int] = {}
    eq_idx: dict[str, int] = {}
    jugadores: list[str] = []
    equipos_list: list[dict] = []
    sit_list: list[str] = []
    typ_list: list[str] = []

    def get_eq(nombre: str, img_fallback: str = "") -> int:
        if nombre not in eq_idx:
            eq_idx[nombre] = len(equipos_list)
            esc = escudos.get(nombre, img_fallback)
            equipos_list.append({"n": nombre, "e": esc})
        return eq_idx[nombre]

    def get_id(mapa: dict[str, int], lista: list[str], val: str) -> int:
        k = (val or "Other").strip() or "Other"
        if k not in mapa:
            mapa[k] = len(lista)
            lista.append(k)
        return mapa[k]

    partidos_out: list[dict] = []
    total_tiros = 0
    total_goles = 0
    ev_counts = Counter()

    for f_ar, b in crudos:
        m = b.get("match") or {}
        st_data = (b.get("stats") or {}).get("data") or {}
        ht = m.get("home_team") or st_data.get("home_team") or {}
        at = m.get("away_team") or st_data.get("away_team") or {}
        hid, aid = str(ht.get("id") or ""), str(at.get("id") or "")
        raw_l, raw_v = str(ht.get("name") or "").strip(), str(at.get("name") or "").strip()
        if not raw_l or not raw_v:
            continue

        el = map_nombre(raw_l, norm_to_canon)
        ev = map_nombre(raw_v, norm_to_canon)
        lid = get_eq(el, str(ht.get("image_url") or ""))
        vid = get_eq(ev, str(at.get("image_url") or ""))

        sh_raw = m.get("score_home")
        sa_raw = m.get("score_away")
        gl = int(sh_raw) if isinstance(sh_raw, int) and not isinstance(sh_raw, bool) else 0
        gv = int(sa_raw) if isinstance(sa_raw, int) and not isinstance(sa_raw, bool) else 0

        periods = ((b.get("shots") or {}).get("data") or {}).get("periods") or []
        tiros_m: list[list] = []
        xg_l, xg_v = 0.0, 0.0
        xgot_l, xgot_v = 0.0, 0.0
        sot_l, sot_v = 0, 0

        for per in periods:
            for s in (per.get("shots") or []):
                x = fin_num(s.get("x"))
                y = fin_num(s.get("y"))
                if x is None or y is None:
                    continue
                if x > max_x:
                    max_x = x
                if y > max_y:
                    max_y = y

                tid = str(s.get("team_id") or "")
                side = 0 if tid == hid else (1 if tid == aid else 0)

                xg = fin_num(s.get("expected_goals"), 0.0)
                xgot = fin_num(s.get("expected_goals_on_target"), 0.0)
                on_tgt = 1 if s.get("is_on_target") else 0
                in_box = 1 if s.get("is_inside_box") else 0
                min_raw = fin_num(s.get("minute"), 0.0)
                minuto = max(0, int(round(min_raw)))

                ev_k = norm_ev(str(s.get("event_type") or ""))
                ev_counts[ev_k] += 1
                if ev_k == "goal":
                    total_goles += 1
                sit_k = get_id(sit_idx, sit_list, str(s.get("situation") or "RegularPlay"))
                typ_k = get_id(typ_idx, typ_list, str(s.get("shot_type") or "Other"))
                pl_obj = s.get("player") or {}
                pl_name = str(pl_obj.get("name") or "Jugador").strip() or "Jugador"
                pl_k = get_id(jug_idx, jugadores, pl_name)

                gy = fin_num(s.get("goal_crossed_y"))
                gz = fin_num(s.get("goal_crossed_z"))
                if ev_k == "goal" and gy is not None and gz is not None:
                    goal_ys.append(gy)
                    goal_zs.append(gz)

                if side == 0:
                    xg_l += xg
                    xgot_l += xgot
                    sot_l += on_tgt
                else:
                    xg_v += xg
                    xgot_v += xgot
                    sot_v += on_tgt

                row = [
                    side,
                    round(x, 1),
                    round(y, 1),
                    round(xg, 2),
                    round(xgot, 2),
                    minuto,
                    ev_idx[ev_k],
                    sit_k,
                    typ_k,
                    in_box,
                    on_tgt,
                    pl_k,
                    round(gy, 2) if gy is not None else None,
                    round(gz, 2) if gz is not None else None,
                ]
                tiros_m.append(row)

        if not tiros_m:
            continue

        tiros_m.sort(key=lambda r: (r[5], r[0]))
        total_tiros += len(tiros_m)
        partidos_out.append(
            {
                "id": str(m.get("id") or ""),
                "f": f_ar,
                "l": lid,
                "v": vid,
                "gl": gl,
                "gv": gv,
                "xgl": round(xg_l, 2),
                "xgv": round(xg_v, 2),
                "xgotl": round(xgot_l, 2),
                "xgotv": round(xgot_v, 2),
                "sotl": sot_l,
                "sotv": sot_v,
                "t": tiros_m,
            }
        )

    # Calibrar tamano de cancha y arco desde los datos reales
    pitch_w = 105.0 if max_x > 101.0 else 100.0
    pitch_h = 68.0 if max_y <= 72.0 else 100.0
    gy_min, gy_max, gz_max = 30.34, 37.66, 2.44
    if len(goal_ys) >= 20:
        # Percentiles 1 y 99 para evitar outliers raros
        sy = sorted(goal_ys)
        sz = sorted(goal_zs)
        p1 = sy[max(0, int(0.01 * len(sy)))]
        p99 = sy[min(len(sy) - 1, int(0.99 * len(sy)))]
        pz99 = sz[min(len(sz) - 1, int(0.99 * len(sz)))]
        if p99 - p1 >= 4.0:
            if abs(p1 - 30.34) > 1.2 or abs(p99 - 37.66) > 1.2:
                gy_min, gy_max = round(p1, 2), round(p99, 2)
        if pz99 >= 1.5 and abs(pz99 - 2.44) > 0.5:
            gz_max = round(pz99, 2)

    fechas = [p["f"] for p in partidos_out]
    salida = {
        "meta": {
            "generado_utc": datetime.now(timezone.utc).isoformat(),
            "filtro_anio": args.anio,
            "desde": min(fechas) if fechas else "",
            "hasta": max(fechas) if fechas else "",
            "partidos": len(partidos_out),
            "tiros": total_tiros,
            "goles_tiros": total_goles,
            "pitch_w": pitch_w,
            "pitch_h": pitch_h,
            "goal_y_min": gy_min,
            "goal_y_max": gy_max,
            "goal_z_max": gz_max,
            "events": ev_order,
            "situations": sit_list,
            "shot_types": typ_list,
        },
        "equipos": equipos_list,
        "jugadores": jugadores,
        "partidos": partidos_out,
    }

    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    tmp = OUT_JSON.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(OUT_JSON)

    kb = OUT_JSON.stat().st_size / 1024
    print(f"[OK] {OUT_JSON} generado ({kb:.1f} KB)")
    print(f"     Partidos: {len(partidos_out)} | Tiros: {total_tiros} | Rango: {salida['meta']['desde']} a {salida['meta']['hasta']}")
    print(f"     Cancha calibrada: {pitch_w}x{pitch_h} | Arco Y: {gy_min}..{gy_max} | Z max: {gz_max}")
    print(f"     Tipos de evento: {dict(ev_counts)}")


if __name__ == "__main__":
    main()