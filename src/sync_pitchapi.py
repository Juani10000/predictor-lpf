from __future__ import annotations

import argparse
from datetime import datetime, timedelta, timezone
import json
import math
import os
from pathlib import Path
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

import pandas as pd

RAIZ = Path(__file__).resolve().parent.parent
if str(RAIZ / "src") not in sys.path:
    sys.path.insert(0, str(RAIZ / "src"))

from parsear_pitchapi import (  # noqa: E402
    ALIAS_EQUIPOS,
    COLS_CSV,
    MAPA_STATS,
    extraer_rojas_y_goles_eventos,
    extraer_stats_all,
    norm_eq,
)

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE_URL = "https://api.pitchapi.dev"
DEFAULT_LEAGUE_ID = "l_45VZuL"
TZ_AR = timezone(timedelta(hours=-3))

P_PARTIDOS = RAIZ / "data" / "partidos_arg.csv"
P_STATS = RAIZ / "data" / "stats_arg.csv"
P_PROXIMOS = RAIZ / "data" / "proximos_partidos.csv"

ESTADOS_FINAL = {
    "finished",
    "played",
    "ft",
    "aet",
    "pen",
    "cancelled",
    "canceled",
    "postponed",
    "abandoned",
    "awarded",
    "walkover",
}
ESTADOS_TERMINADOS_OK = {"finished", "played", "ft"}
ESTADOS_PROXIMOS = {"scheduled", "upcoming", "not_started", "ns", "fixture", "timed", "tbd"}


def api_get(path: str, api_key: str, params: dict | None = None, reintentos: int = 3) -> tuple[dict, int | None]:
    url = BASE_URL + path
    if params:
        url += "?" + urllib.parse.urlencode(params)
    headers = {
        "X-API-KEY": api_key,
        "Accept": "application/json",
        "User-Agent": "predictor-lpf/1.0",
    }
    for intento in range(reintentos):
        req = urllib.request.Request(url, headers=headers, method="GET")
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                rem_raw = resp.headers.get("X-Quota-Remaining")
                rem = int(rem_raw) if rem_raw and rem_raw.isdigit() else None
                body = json.loads(resp.read().decode("utf-8"))
                return body, rem
        except urllib.error.HTTPError as err:
            raw = err.read().decode("utf-8", errors="replace")
            if err.code == 429 and intento < reintentos - 1:
                wait_raw = err.headers.get("Retry-After", "5") or "5"
                wait = int(wait_raw) if wait_raw.isdigit() else 5
                print(f"[PitchAPI] 429 en {path}, esperando {wait}s...")
                time.sleep(max(wait, 1))
                continue
            if err.code >= 500 and intento < reintentos - 1:
                time.sleep(2 ** intento)
                continue
            raise RuntimeError(f"HTTP {err.code} en {path}: {raw[:300]}") from err
    raise RuntimeError(f"No se pudo completar {path}")


def extraer_lista_partidos(resp: dict) -> list[dict]:
    data = resp.get("data", resp)
    if isinstance(data, list):
        return data
    if isinstance(data, dict):
        for k in ("matches", "fixtures", "items", "results"):
            if isinstance(data.get(k), list):
                return data[k]
    return []


def temporadas_default() -> list[str]:
    hoy_ar = datetime.now(TZ_AR)
    if hoy_ar.month <= 2:
        return [str(hoy_ar.year - 1), str(hoy_ar.year)]
    if hoy_ar.month >= 11:
        return [str(hoy_ar.year), str(hoy_ar.year + 1)]
    return [str(hoy_ar.year)]


def fecha_ar_partido(m: dict) -> str:
    raw = str(m.get("time_utc") or "").strip()
    if raw:
        try:
            return datetime.fromisoformat(raw.replace("Z", "+00:00")).astimezone(TZ_AR).strftime("%Y-%m-%d")
        except ValueError:
            pass
    return str(m.get("date") or "").strip()[:10]


def construir_mapa_equipos(part: pd.DataFrame) -> tuple[set[str], dict[str, str]]:
    eq_canon = set(part["equipo_local"].astype(str)) | set(part["equipo_visitante"].astype(str))
    norm_to_canon = {norm_eq(e): e for e in eq_canon}
    for k, v in ALIAS_EQUIPOS.items():
        if v in eq_canon:
            norm_to_canon[norm_eq(k)] = v
    return eq_canon, norm_to_canon


def mapear_equipo(nombre_raw: str, norm_to_canon: dict[str, str]) -> str:
    limpio = str(nombre_raw or "").strip()
    return norm_to_canon.get(norm_eq(limpio), limpio)



MAX_DIAS_PROXIMO = 35
DIAS_VENTANA_FECHA = 4


def filtrar_proximos_ventana(
    filas: list[tuple[str, str, str]],
    hoy_limite: str,
    max_dias_proximo: int = MAX_DIAS_PROXIMO,
    dias_ventana_fecha: int = DIAS_VENTANA_FECHA,
) -> list[tuple[str, str, str]]:
    """Descarta pasados, fixtures lejanos (>35 dias) y recorta a la proxima fecha."""
    validas = []
    for f, l, v in filas:
        fs = str(f or "").strip()[:10]
        try:
            datetime.strptime(fs, "%Y-%m-%d")
        except ValueError:
            continue
        if fs >= hoy_limite:
            validas.append((fs, l, v))
    unicos = sorted(set(validas))
    if not unicos:
        return []
    hoy_ar = datetime.now(TZ_AR).date()
    f_min = datetime.strptime(unicos[0][0], "%Y-%m-%d").date()
    dias_hasta = (f_min - hoy_ar).days
    if dias_hasta > max_dias_proximo:
        print(
            f"[AVISO] Proximo partido mas cercano es {f_min.isoformat()} "
            f"({dias_hasta} dias adelante > {max_dias_proximo}); "
            f"se descartan {len(unicos)} partidos lejanos/provisorios."
        )
        return []
    f_fin = (f_min + timedelta(days=dias_ventana_fecha)).isoformat()
    en_ventana = [t for t in unicos if t[0] <= f_fin]
    if len(unicos) > len(en_ventana):
        print(f"[INFO] Ventana proximos: {f_min.isoformat()}..{f_fin} ({len(en_ventana)} de {len(unicos)}).")
    return en_ventana



def cargar_fixture_manual(hoy_limite: str) -> list[tuple[str, str, str]]:
    """Usa data/fixture_manual.csv mientras PitchAPI no publique fechas cercanas."""
    import csv
    p_man = RAIZ / "data" / "fixture_manual.csv"
    if not p_man.exists():
        return []
    filas: list[tuple[str, str, str]] = []
    with p_man.open("r", encoding="utf-8-sig", newline="") as fh:
        for r in csv.DictReader(fh):
            f = str(r.get("fecha") or "").strip()[:10]
            el = str(r.get("equipo_local") or "").strip()
            ev = str(r.get("equipo_visitante") or "").strip()
            if f >= hoy_limite and el and ev:
                filas.append((f, el, ev))
    if filas:
        filas = filtrar_proximos_ventana(filas, hoy_limite)
        if filas:
            print(f"[MANUAL] Usando {len(filas)} partidos de data/fixture_manual.csv.")
    return filas


def escribir_proximos(filas: list[tuple[str, str, str]]) -> bool:
    P_PROXIMOS.parent.mkdir(parents=True, exist_ok=True)
    filas_unicas = sorted(set(filas), key=lambda x: (x[0], x[1], x[2]))
    lineas = ["fecha,equipo_local,equipo_visitante"]
    for fecha, el, ev in filas_unicas:
        lineas.append(f"{fecha},{el},{ev}")
    contenido_nuevo = "\n".join(lineas) + "\n"
    contenido_previo = P_PROXIMOS.read_text(encoding="utf-8") if P_PROXIMOS.exists() else ""
    if contenido_nuevo == contenido_previo:
        return False
    tmp = P_PROXIMOS.with_suffix(".csv.tmp")
    tmp.write_text(contenido_nuevo, encoding="utf-8")
    tmp.replace(P_PROXIMOS)
    return True


def emitir_vacio(ok: int = 0) -> None:
    print(f"PITCHAPI_OK={ok}")
    print("PARTIDOS_NUEVOS=0")
    print("PROXIMOS_COUNT=0")
    print("PROXIMOS_CAMBIARON=0")
    print("STATS_NUEVOS=0")


def main() -> None:
    parser = argparse.ArgumentParser(description="Fuente principal: partidos, proximos y stats desde PitchAPI")
    parser.add_argument("--seasons", default="", help="Temporadas separadas por coma (vacio = automatico)")
    parser.add_argument("--max-nuevos", type=int, default=80, help="Tope de partidos nuevos de stats por corrida")
    parser.add_argument("--delay", type=float, default=0.12, help="Pausa en segundos entre partidos")
    parser.add_argument("--solo-chequear", action="store_true", help="No escribe CSVs, solo informa que encontro")
    args = parser.parse_args()

    api_key = (os.environ.get("PITCHAPI_API_KEY") or os.environ.get("PITCH_API_KEY") or "").strip()
    if not api_key:
        print("[PitchAPI] Sin clave (PITCH_API_KEY / PITCHAPI_API_KEY). Activo respaldo.")
        emitir_vacio(ok=0)
        return

    league_id = (os.environ.get("LEAGUE_ID") or DEFAULT_LEAGUE_ID).strip()
    seasons = [s.strip() for s in args.seasons.split(",") if s.strip()] if args.seasons else temporadas_default()

    if not P_PARTIDOS.exists():
        raise SystemExit(f"Falta {P_PARTIDOS}")

    part = pd.read_csv(P_PARTIDOS, parse_dates=["fecha"], encoding="utf-8")
    cols_part = list(part.columns)
    eq_canon, norm_to_canon = construir_mapa_equipos(part)

    idx_part: dict[tuple[str, str, str], tuple[str, str, str]] = {}
    for r in part.itertuples(index=False):
        f_iso = r.fecha.strftime("%Y-%m-%d")
        el, ev = str(r.equipo_local), str(r.equipo_visitante)
        idx_part[(f_iso, norm_eq(el), norm_eq(ev))] = (f_iso, el, ev)

    if P_STATS.exists():
        st_df = pd.read_csv(P_STATS, encoding="utf-8-sig")
    else:
        st_df = pd.DataFrame(columns=COLS_CSV)

    ya_en_stats: set[tuple[str, str, str]] = set()
    if not st_df.empty and {"fecha", "equipo_local", "equipo_visitante"}.issubset(st_df.columns):
        for r in st_df.itertuples(index=False):
            ya_en_stats.add((str(r.fecha)[:10], norm_eq(r.equipo_local), norm_eq(r.equipo_visitante)))

    matches_por_id: dict[str, dict] = {}
    quota_rem: int | None = None
    consultas_ok = 0

    for yr in seasons:
        print(f"[PitchAPI] Consultando liga {league_id}, temporada {yr} (status=all)...")
        try:
            resp, rem = api_get(f"/v1/leagues/{league_id}/matches", api_key, {"season": yr, "status": "all"})
            consultas_ok += 1
            if rem is not None:
                quota_rem = rem
            ms = extraer_lista_partidos(resp)
            print(f"  -> {len(ms)} partidos recibidos en {yr} (quota restante: {quota_rem if quota_rem is not None else '?'})")
            for m in ms:
                mid = str(m.get("id") or "")
                if mid:
                    matches_por_id[mid] = m
        except RuntimeError as exc:
            msg = str(exc)
            if "HTTP 404" in msg or "HTTP 400" in msg:
                print(f"  -> Temporada {yr} aun no disponible ({msg[:120]})")
            else:
                print(f"  -> Error en temporada {yr}: {msg[:180]}")

    if consultas_ok == 0 or not matches_por_id:
        print("[PitchAPI] No se obtuvieron partidos. Activo respaldo football-data.")
        emitir_vacio(ok=0)
        return

    hoy_limite = (datetime.now(TZ_AR).date() - timedelta(days=1)).isoformat()
    proximos: list[tuple[str, str, str]] = []
    nuevos_partidos_rows: list[dict] = []
    pendientes_stats: list[tuple[str, str, str, str, str, str]] = []
    equipos_sin_mapear: set[str] = set()

    matches_ordenados = sorted(
        matches_por_id.values(),
        key=lambda m: str(m.get("time_utc") or m.get("date") or ""),
    )

    for m in matches_ordenados:
        mid = str(m.get("id") or "")
        status = str(m.get("status") or "").strip().lower()
        ht = m.get("home_team") or {}
        at = m.get("away_team") or {}
        raw_l = str(ht.get("name") or "").strip()
        raw_v = str(at.get("name") or "").strip()
        if not mid or not raw_l or not raw_v:
            continue

        el = mapear_equipo(raw_l, norm_to_canon)
        ev = mapear_equipo(raw_v, norm_to_canon)
        hid = str(ht.get("id") or "")
        aid = str(at.get("id") or "")
        sh = m.get("score_home")
        sa = m.get("score_away")
        tiene_score_int = (
            isinstance(sh, int) and not isinstance(sh, bool)
            and isinstance(sa, int) and not isinstance(sa, bool)
        )
        sin_marcador = sh is None and sa is None

        # 1) Proximos partidos (fecha en horario argentino)
        f_ar = fecha_ar_partido(m)
        if status in ESTADOS_PROXIMOS or (status not in ESTADOS_FINAL and sin_marcador and f_ar >= hoy_limite):
            if el not in eq_canon:
                equipos_sin_mapear.add(raw_l)
            if ev not in eq_canon:
                equipos_sin_mapear.add(raw_v)
            if f_ar:
                proximos.append((f_ar, el, ev))
            continue

        # 2) Partidos finalizados con marcador entero -> fusionar en partidos_arg.csv y bajar stats
        if status not in ESTADOS_TERMINADOS_OK or not tiene_score_int:
            continue

        f_raw = str(m.get("date") or m.get("time_utc") or "").strip()[:10]
        dt = pd.to_datetime(f_raw, errors="coerce")
        if pd.isna(dt):
            continue
        f_utc = dt.strftime("%Y-%m-%d")

        if el not in eq_canon:
            equipos_sin_mapear.add(raw_l)
        if ev not in eq_canon:
            equipos_sin_mapear.add(raw_v)

        nl, nv = norm_eq(el), norm_eq(ev)
        hit = None
        for off in (0, -1, 1):
            fk = (dt + timedelta(days=off)).strftime("%Y-%m-%d")
            cand = idx_part.get((fk, nl, nv))
            if cand is not None:
                hit = cand
                break

        if hit is None:
            # Partido nuevo desde PitchAPI: lo agregamos a partidos_arg.csv
            hit = (f_utc, el, ev)
            idx_part[(f_utc, nl, nv)] = hit
            nuevos_partidos_rows.append({
                "fecha": f_utc,
                "equipo_local": el,
                "equipo_visitante": ev,
                "goles_local": int(sh),
                "goles_visitante": int(sa),
            })

        # Chequear si ya tiene stats en stats_arg.csv
        existe_stat = False
        for off in (0, -1, 1):
            fk = (dt + timedelta(days=off)).strftime("%Y-%m-%d")
            if (fk, nl, nv) in ya_en_stats:
                existe_stat = True
                break
        if not existe_stat:
            pendientes_stats.append((mid, hit[0], hit[1], hit[2], hid, aid))

    if equipos_sin_mapear:
        print(f"[AVISO] Clubes nuevos/no mapeados (revisar ALIAS_EQUIPOS si hubo ascensos): {sorted(equipos_sin_mapear)}")

    if args.solo_chequear:
        print(f"[CHECK] Partidos nuevos detectados: {len(nuevos_partidos_rows)}")
        print(f"[CHECK] Proximos detectados: {len(set(proximos))}")
        print(f"[CHECK] Stats pendientes: {len(pendientes_stats)}")
        for row in nuevos_partidos_rows[:10]:
            print("  +", row)
        print("PITCHAPI_OK=1")
        print(f"PARTIDOS_NUEVOS={len(nuevos_partidos_rows)}")
        print(f"PROXIMOS_COUNT={len(set(proximos))}")
        print("PROXIMOS_CAMBIARON=0")
        print("STATS_NUEVOS=0")
        return

    # Guardar partidos nuevos en data/partidos_arg.csv
    if nuevos_partidos_rows:
        print(f"[PitchAPI] Agregando {len(nuevos_partidos_rows)} partidos nuevos a {P_PARTIDOS.name}...")
        part_out = part.copy()
        part_out["fecha"] = part_out["fecha"].dt.strftime("%Y-%m-%d")
        nuevo_df_p = pd.DataFrame(nuevos_partidos_rows)
        for c in cols_part:
            if c not in nuevo_df_p.columns:
                nuevo_df_p[c] = ""
        combinado_p = pd.concat([part_out[cols_part], nuevo_df_p[cols_part]], ignore_index=True)
        combinado_p = combinado_p.drop_duplicates(
            subset=["fecha", "equipo_local", "equipo_visitante"], keep="first"
        )
        combinado_p = combinado_p.sort_values(["fecha", "equipo_local", "equipo_visitante"]).reset_index(drop=True)
        tmp_p = P_PARTIDOS.with_suffix(".csv.tmp")
        combinado_p.to_csv(tmp_p, index=False, encoding="utf-8")
        tmp_p.replace(P_PARTIDOS)

    # Guardar proximos_partidos.csv
    proximos = filtrar_proximos_ventana(proximos, hoy_limite)
    if not proximos:
        proximos = cargar_fixture_manual(hoy_limite)
    proximos_cambiaron = escribir_proximos(proximos)

    # Descargar stats incrementales (incluyendo partidos recien agregados)
    pendientes_stats.sort(key=lambda x: (x[1], x[2], x[3]))
    if len(pendientes_stats) > args.max_nuevos:
        print(f"[PitchAPI] {len(pendientes_stats)} stats pendientes; proceso hasta {args.max_nuevos} en esta corrida.")
        pendientes_stats = pendientes_stats[: args.max_nuevos]

    nuevas_filas_st: list[dict] = []
    ev_types_seen: set[str] = set()
    fallos = 0
    p_gol_cache = P_STATS.parent / "goleadores_cache.json"
    gol_cache: dict = {}
    if p_gol_cache.exists():
        try:
            loaded_gc = json.loads(p_gol_cache.read_text(encoding="utf-8"))
            if isinstance(loaded_gc, dict):
                gol_cache = loaded_gc
        except Exception:
            gol_cache = {}
    gol_nuevos = 0

    for mid, f_iso, el, ev, hid, aid in pendientes_stats:
        if quota_rem is not None and quota_rem < 100:
            print("[PitchAPI] Cuota baja (<100), corto descarga de stats por hoy.")
            break
        try:
            r_stats, rem1 = api_get(f"/v1/matches/{mid}/stats", api_key)
            r_events, rem2 = api_get(f"/v1/matches/{mid}/events", api_key)
            if rem2 is not None:
                quota_rem = rem2
            elif rem1 is not None:
                quota_rem = rem1
            bundle = {"stats": r_stats, "events": r_events}
            try:
                evs_raw = ((r_events or {}).get("data") or {}).get("events") or []
                id_to_name_g = {str(hid): el, str(aid): ev}
                goles_part = []
                for ev_item in evs_raw:
                    if str(ev_item.get("event_type") or "").strip().lower() != "goal":
                        continue
                    per_g = str(ev_item.get("period") or "").strip().lower()
                    if "shootout" in per_g:
                        continue
                    pl_g = ev_item.get("player") or {}
                    pname_g = str(pl_g.get("name") or "").strip()
                    if not pname_g:
                        continue
                    tid_g = str(ev_item.get("team_id") or "").strip()
                    goles_part.append({
                        "player_id": str(pl_g.get("id") or "").strip(),
                        "player_name": pname_g,
                        "team_id": tid_g,
                        "team_name": id_to_name_g.get(tid_g, ""),
                        "minute": ev_item.get("minute"),
                        "minute_added": ev_item.get("minute_added"),
                        "period": ev_item.get("period") or "",
                        "is_penalty": bool(ev_item.get("is_penalty")),
                        "is_own_goal": bool(ev_item.get("is_own_goal")),
                    })
                rec_g = {
                    "fecha": f_iso,
                    "home_id": str(hid),
                    "home_name": el,
                    "away_id": str(aid),
                    "away_name": ev,
                    "goals": goles_part,
                }
                if gol_cache.get(str(mid)) != rec_g:
                    gol_cache[str(mid)] = rec_g
                    gol_nuevos += 1
            except Exception:
                pass
            st_map = extraer_stats_all(bundle)
            if not st_map:
                continue

            min_l, min_v, cnt_l, cnt_v, _ = extraer_rojas_y_goles_eventos(bundle, hid, aid, ev_types_seen)
            fila: dict = {
                "fecha": f_iso,
                "equipo_local": el,
                "equipo_visitante": ev,
                "min_roja_l": round(min_l, 1) if math.isfinite(min_l) else "",
                "min_roja_v": round(min_v, 1) if math.isfinite(min_v) else "",
            }
            for base, api_key_stat in MAPA_STATS:
                vl, vv = st_map.get(api_key_stat, (float("nan"), float("nan")))
                if base == "rojas":
                    if not math.isfinite(vl):
                        vl = float(cnt_l)
                    if not math.isfinite(vv):
                        vv = float(cnt_v)
                fila[f"{base}_l"] = round(vl, 4) if math.isfinite(vl) else ""
                fila[f"{base}_v"] = round(vv, 4) if math.isfinite(vv) else ""

            nuevas_filas_st.append(fila)
            if args.delay > 0:
                time.sleep(args.delay)
        except Exception as exc:
            fallos += 1
            print(f"[PitchAPI] Fallo stats {mid} ({f_iso} {el} vs {ev}): {exc}")

    if nuevas_filas_st:
        nuevo_df_s = pd.DataFrame(nuevas_filas_st)
        for col in COLS_CSV:
            if col not in nuevo_df_s.columns:
                nuevo_df_s[col] = ""
            if col not in st_df.columns:
                st_df[col] = ""
        combinado_s = pd.concat([st_df[COLS_CSV], nuevo_df_s[COLS_CSV]], ignore_index=True)
        combinado_s = combinado_s.drop_duplicates(
            subset=["fecha", "equipo_local", "equipo_visitante"], keep="last"
        )
        combinado_s = combinado_s.sort_values(["fecha", "equipo_local", "equipo_visitante"]).reset_index(drop=True)
        tmp_st = P_STATS.with_suffix(".csv.tmp")
        combinado_s.to_csv(tmp_st, index=False, encoding="utf-8", na_rep="")
        tmp_st.replace(P_STATS)

    if fallos:
        print(f"[PitchAPI] Fallos en stats: {fallos}")

    if gol_nuevos > 0:
        tmp_gc = p_gol_cache.with_suffix(".json.tmp")
        tmp_gc.write_text(json.dumps(gol_cache, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        tmp_gc.replace(p_gol_cache)

    print("PITCHAPI_OK=1")
    print(f"PARTIDOS_NUEVOS={len(nuevos_partidos_rows)}")
    print(f"PROXIMOS_COUNT={len(set(proximos))}")
    print(f"PROXIMOS_CAMBIARON={1 if proximos_cambiaron else 0}")
    print(f"STATS_NUEVOS={len(nuevas_filas_st)}")
    print(f"GOLEADORES_NUEVOS={gol_nuevos}")


if __name__ == "__main__":
    main()