from __future__ import annotations

from pathlib import Path
import py_compile
import re
import shutil
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

RAIZ = Path.cwd()
P_MAPA_SCRIPT = RAIZ / "src" / "actualizar_mapa_tiros.py"
P_AUTO = RAIZ / "src" / "auto_actualizar.py"
P_COPA = RAIZ / ".github" / "workflows" / "actualizar_copa.yml"
P_ENTR = RAIZ / ".github" / "workflows" / "auto_entrenar.yml"
P_PAGES = RAIZ / ".github" / "workflows" / "pages.yml"

CODIGO_MAPA_TIROS = r'''from __future__ import annotations

import argparse
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import time

import pandas as pd

RAIZ = Path(__file__).resolve().parent.parent
if str(RAIZ / "src") not in sys.path:
    sys.path.insert(0, str(RAIZ / "src"))

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

from parsear_pitchapi import norm_eq  # noqa: E402
import sync_pitchapi as sp  # noqa: E402

OUT_JSON = RAIZ / "web" / "mapa_tiros.json"
CACHE_DIR = RAIZ / "data" / "pitchapi_cache"
P_PARTIDOS = RAIZ / "data" / "partidos_arg.csv"
SRC_DESC = RAIZ / "src" / "descargar_stats_pitchapi.py"
SRC_SYNC = RAIZ / "src" / "sync_pitchapi.py"
SRC_GEN = RAIZ / "src" / "generar_mapa_tiros.py"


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


def extraer_shots_endpoint(desc_txt: str) -> tuple[str, bool]:
    m_sh = re.search(r'api_get\(\s*f["\']([^"\']*shot[^"\']*)["\']', desc_txt, flags=re.IGNORECASE)
    shots_path = m_sh.group(1) if m_sh else "/v1/matches/{mid}/shots"
    shots_path = re.sub(r"\{[^}]+\}", "{mid}", shots_path)
    pide_detalle = bool(re.search(r'api_get\(\s*f["\']/v1/matches/\{[^}]+\}["\']\s*,', desc_txt))
    return shots_path, pide_detalle


def fetch_season_matches(
    api_key: str, league_id: str, yr: str, path_tpl: str, params_tpl: dict
) -> tuple[list[dict], int | None]:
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
        p_req = dict(params)
        if page > 1:
            p_req["page"] = page
        resp, rem = sp.api_get(path, api_key, params=p_req if p_req else None)
        if rem is not None:
            quota_rem = rem
        chunk = sp.extraer_lista_partidos(resp)
        if not chunk:
            break
        agregados = 0
        for m in chunk:
            mid = str(m.get("id") or m.get("match_id") or m.get("fixture_id") or "")
            if mid and mid in vistos:
                continue
            if mid:
                vistos.add(mid)
            todos.append(m)
            agregados += 1
        if agregados == 0:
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
        time.sleep(0.1)
    return todos, quota_rem


def tiene_tiros(shots_obj: object) -> bool:
    if not isinstance(shots_obj, dict):
        return False
    periods = ((shots_obj.get("data") or {}).get("periods") or [])
    return any((p.get("shots") or []) for p in periods)


def normalizar_shots(resp: object) -> dict:
    if not isinstance(resp, dict):
        return {}
    if isinstance((resp.get("data") or {}).get("periods"), list):
        return resp
    if isinstance(resp.get("periods"), list):
        return {"data": {"periods": resp["periods"]}}
    return resp


def info_partido(m: dict, norm_to_canon: dict[str, str]) -> tuple[str, str, str, str, str, str, bool]:
    mid = str(m.get("id") or m.get("match_id") or m.get("fixture_id") or "").strip()
    f_ar = str(sp.fecha_ar_partido(m) or "")[:10]
    ht = m.get("home_team") or m.get("homeTeam") or m.get("home") or {}
    at = m.get("away_team") or m.get("awayTeam") or m.get("away") or {}
    hl_raw = str(ht.get("name") or ht.get("short_name") or "").strip()
    hv_raw = str(at.get("name") or at.get("short_name") or "").strip()
    el = sp.mapear_equipo(hl_raw, norm_to_canon) or hl_raw
    ev = sp.mapear_equipo(hv_raw, norm_to_canon) or hv_raw

    st_raw = m.get("status") if m.get("status") is not None else m.get("match_status")
    if isinstance(st_raw, dict):
        status = str(st_raw.get("type") or st_raw.get("name") or st_raw.get("description") or "").strip().lower()
    else:
        status = str(st_raw or "").strip().lower()

    score = m.get("score") if isinstance(m.get("score"), dict) else {}
    gl = m.get("home_score") if m.get("home_score") is not None else score.get("home")
    gv = m.get("away_score") if m.get("away_score") is not None else score.get("away")
    if gl is None and isinstance(score.get("fulltime"), dict):
        gl = score["fulltime"].get("home")
        gv = score["fulltime"].get("away")
    if gl is None and isinstance(ht, dict) and "score" in ht:
        gl = ht.get("score")
        gv = at.get("score")

    no_jugado = any(
        k in status
        for k in (
            "sched", "notstart", "not_start", "upcoming", "fixture", "postpon",
            "cancel", "tbd", "delay", "suspend", "interrupt", "live", "inplay",
            "in_play", "progress", "halftime", "1st", "2nd",
        )
    )
    terminado = any(
        k in status
        for k in ("finish", "ended", "complet", "closed", "final", "fulltime", "ft", "aet", "pen")
    )
    hoy_ar = datetime.now(timezone(timedelta(hours=-3))).strftime("%Y-%m-%d")
    ok_fin = (not no_jugado) and bool(f_ar) and f_ar <= hoy_ar and (
        terminado or (gl is not None and gv is not None and f_ar < hoy_ar)
    )
    return mid, f_ar, hl_raw, hv_raw, el, ev, ok_fin


def find_meta_list_key(meta: dict, cands: list[str]) -> str | None:
    for c in cands:
        if c in meta and isinstance(meta[c], list):
            return c
    return None


def partido_key(p: dict, eqs: list[dict]) -> tuple[str, str, str]:
    f = str(p.get("f") or "")[:10]
    li = p.get("l")
    vi = p.get("v")
    ln = str(eqs[li].get("n") or "") if isinstance(li, int) and 0 <= li < len(eqs) else str(li)
    vn = str(eqs[vi].get("n") or "") if isinstance(vi, int) and 0 <= vi < len(eqs) else str(vi)
    return (f, norm_eq(ln), norm_eq(vn))


def codificar_con_generador(bundles: list[tuple[str, dict]], old_data: dict | None) -> dict:
    src_txt = SRC_GEN.read_text(encoding="utf-8").replace("\r\n", "\n")
    k_sit = k_typ = k_jug = None
    if old_data is not None:
        meta_old = old_data.get("meta") or {}
        k_sit = find_meta_list_key(meta_old, ["situations", "situaciones", "sits"])
        k_typ = find_meta_list_key(meta_old, ["shot_types", "types", "tipos_tiro"])
        k_jug = find_meta_list_key(meta_old, ["players", "jugadores"])
        if not all((k_sit, k_typ, k_jug)):
            raise RuntimeError(
                f"No pude detectar las listas de indice en meta (encontradas: {list(meta_old.keys())})."
            )

    m_get_eq = re.search(r"def get_eq\(.*?\n(?=\s*def )", src_txt, flags=re.DOTALL)
    usa_norm_eq = bool(m_get_eq and "norm_eq(" in m_get_eq.group(0))

    anchor = "    typ_list: list[str] = []\n"
    if anchor not in src_txt:
        raise RuntimeError("No encontre el ancla 'typ_list: list[str] = []' en generar_mapa_tiros.py")

    seed_code = (
        anchor
        + "    if _SEED_DATA is not None:\n"
        + "        _m = _SEED_DATA.get('meta') or {}\n"
        + "        equipos_list.extend(list(_SEED_DATA.get('equipos') or []))\n"
        + "        for _i, _eq in enumerate(equipos_list):\n"
        + "            _n = str(_eq.get('n') or '')\n"
        + "            eq_idx[norm_eq(_n) if _EQ_USA_NORM else _n] = _i\n"
        + "        if _K_SIT:\n"
        + "            sit_list.extend(list(_m.get(_K_SIT) or []))\n"
        + "            for _i, _v in enumerate(sit_list):\n"
        + "                sit_idx[_v] = _i\n"
        + "        if _K_TYP:\n"
        + "            typ_list.extend(list(_m.get(_K_TYP) or []))\n"
        + "            for _i, _v in enumerate(typ_list):\n"
        + "                typ_idx[_v] = _i\n"
        + "        if _K_JUG:\n"
        + "            jugadores.extend(list(_m.get(_K_JUG) or []))\n"
        + "            for _i, _v in enumerate(jugadores):\n"
        + "                jug_idx[_v] = _i\n"
    )
    src_txt = src_txt.replace(anchor, seed_code, 1)
    src_txt = re.sub(r"^CACHE_DIR\s*=.*$", "CACHE_DIR = _TMP_CACHE", src_txt, count=1, flags=re.MULTILINE)
    src_txt = re.sub(r"^OUT_JSON\s*=.*$", "OUT_JSON = _TMP_OUT", src_txt, count=1, flags=re.MULTILINE)

    with tempfile.TemporaryDirectory() as td:
        tmp_cache = Path(td) / "cache"
        tmp_cache.mkdir(parents=True, exist_ok=True)
        tmp_out = Path(td) / "mapa_tiros_new.json"
        for name, bundle in bundles:
            (tmp_cache / name).write_text(json.dumps(bundle, ensure_ascii=False), encoding="utf-8")

        ns = {
            "__name__": "__main__",
            "__file__": str(SRC_GEN),
            "_SEED_DATA": old_data,
            "_K_SIT": k_sit,
            "_K_TYP": k_typ,
            "_K_JUG": k_jug,
            "_EQ_USA_NORM": usa_norm_eq,
            "_TMP_CACHE": tmp_cache,
            "_TMP_OUT": tmp_out,
        }
        old_argv = list(sys.argv)
        sys.argv = [str(SRC_GEN), "--anio", "todos"]
        try:
            code = compile(src_txt, str(SRC_GEN), "exec")
            exec(code, ns)
        except SystemExit as se:
            if se.code not in (None, 0):
                raise RuntimeError(f"generar_mapa_tiros.py salio con codigo {se.code}") from se
        finally:
            sys.argv = old_argv

        if not tmp_out.exists():
            raise RuntimeError("generar_mapa_tiros.py no produjo salida temporal.")
        tmp_data = json.loads(tmp_out.read_text(encoding="utf-8"))

    if old_data is None:
        return tmp_data

    old_eq = old_data.get("equipos") or []
    new_eq = tmp_data.get("equipos") or []
    if len(new_eq) < len(old_eq) or any(str(new_eq[i].get("n")) != str(old_eq[i].get("n")) for i in range(len(old_eq))):
        raise RuntimeError("Seguridad: equipos no preservo el prefijo original; aborto escritura.")

    old_meta = old_data.get("meta") or {}
    new_meta = tmp_data.get("meta") or {}
    for k in (k_sit, k_typ, k_jug):
        if k:
            ol = old_meta.get(k) or []
            nl = new_meta.get(k) or []
            if len(nl) < len(ol) or nl[: len(ol)] != ol:
                raise RuntimeError(f"Seguridad: meta.{k} no preservo el prefijo original; aborto escritura.")

    merged_map: dict[tuple[str, str, str], dict] = {}
    for p in old_data.get("partidos") or []:
        merged_map[partido_key(p, old_eq)] = p
    for p in tmp_data.get("partidos") or []:
        merged_map[partido_key(p, new_eq)] = p

    partidos_out = sorted(merged_map.values(), key=lambda p: str(p.get("f") or ""), reverse=True)
    meta_out = dict(old_meta)
    for k in (k_sit, k_typ, k_jug):
        if k:
            meta_out[k] = new_meta[k]
    meta_out["partidos"] = len(partidos_out)
    meta_out["tiros"] = sum(len(p.get("t") or []) for p in partidos_out)
    fechas = sorted(str(p.get("f") or "")[:10] for p in partidos_out if p.get("f"))
    if fechas:
        meta_out["desde"] = fechas[0]
        meta_out["hasta"] = fechas[-1]
        y0, y1 = fechas[0][:4], fechas[-1][:4]
        meta_out["filtro_anio"] = y0 if y0 == y1 else f"{y0}-{y1}"
    for k in ("pitch_w", "pitch_h"):
        if k not in meta_out and k in new_meta:
            meta_out[k] = new_meta[k]

    out = dict(old_data)
    out["meta"] = meta_out
    out["equipos"] = new_eq
    out["partidos"] = partidos_out
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description="Actualizacion incremental de web/mapa_tiros.json")
    parser.add_argument("--max-nuevos", type=int, default=60, help="Tope de partidos nuevos por corrida")
    parser.add_argument("--delay", type=float, default=0.12, help="Pausa en segundos entre partidos")
    parser.add_argument("--seasons", default="", help="Temporadas separadas por coma (vacio = automatico)")
    args = parser.parse_args()

    old_data = json.loads(OUT_JSON.read_text(encoding="utf-8")) if OUT_JSON.exists() else None
    existing_ids: set[str] = set()
    existing_keys: set[tuple[str, str, str]] = set()
    hoy_yr = datetime.now(timezone(timedelta(hours=-3))).year
    min_fecha = f"{hoy_yr - 1}-01-01"

    if old_data:
        old_eq = old_data.get("equipos") or []
        for p in old_data.get("partidos") or []:
            if p.get("id") is not None:
                existing_ids.add(str(p["id"]))
            existing_keys.add(partido_key(p, old_eq))
        desde = str((old_data.get("meta") or {}).get("desde") or "")[:10]
        if len(desde) >= 4 and desde[:4].isdigit():
            min_fecha = f"{desde[:4]}-01-01"

    if P_PARTIDOS.exists():
        part_df = pd.read_csv(P_PARTIDOS, encoding="utf-8")
        _, norm_to_canon = sp.construir_mapa_equipos(part_df)
    else:
        norm_to_canon = {}

    nuevos_bundles: list[tuple[str, dict]] = []
    api_key = (os.environ.get("PITCHAPI_API_KEY") or os.environ.get("PITCH_API_KEY") or "").strip()

    if not api_key:
        # Modo offline local: incorporar JSONs nuevos que existan en data/pitchapi_cache
        if CACHE_DIR.exists():
            for fp in sorted(CACHE_DIR.glob("match_*.json")):
                try:
                    b = json.loads(fp.read_text(encoding="utf-8"))
                except Exception:
                    continue
                m = b.get("match") or {}
                mid, f_ar, hl_raw, hv_raw, el, ev, _ = info_partido(m, norm_to_canon)
                if not f_ar or f_ar < min_fecha:
                    continue
                k1 = (f_ar, norm_eq(el), norm_eq(ev))
                k2 = (f_ar, norm_eq(hl_raw), norm_eq(hv_raw))
                if (mid and mid in existing_ids) or k1 in existing_keys or k2 in existing_keys:
                    continue
                if not tiene_tiros(b.get("shots")):
                    continue
                nuevos_bundles.append((fp.name, b))
                if len(nuevos_bundles) >= args.max_nuevos:
                    break
        if not nuevos_bundles:
            print("[MapaTiros] Sin PITCH_API_KEY ni JSONs nuevos en cache local.")
            print("TIROS_PARTIDOS_NUEVOS=0")
            return
    else:
        league_id = (os.environ.get("LEAGUE_ID") or sp.DEFAULT_LEAGUE_ID).strip()
        path_tpl, params_tpl = extraer_matches_endpoint(SRC_SYNC.read_text(encoding="utf-8"))
        shots_tpl, pide_detalle = extraer_shots_endpoint(SRC_DESC.read_text(encoding="utf-8"))

        if args.seasons.strip():
            seasons = [s.strip() for s in args.seasons.split(",") if s.strip()]
        else:
            y_ini = int(min_fecha[:4])
            seasons = sorted({str(y) for y in range(y_ini, hoy_yr + 1)} | set(sp.temporadas_default()))

        print(f"[MapaTiros] Consultando liga {league_id}, temporadas={seasons}, endpoint={path_tpl}, shots={shots_tpl}")
        quota_rem: int | None = None
        candidatos: dict[str, tuple[str, dict]] = {}

        for yr in seasons:
            try:
                lista, rem = fetch_season_matches(api_key, league_id, yr, path_tpl, params_tpl)
                if rem is not None:
                    quota_rem = rem
            except Exception as exc:
                print(f"[MapaTiros] Aviso al listar temporada {yr}: {exc}")
                continue
            for m in lista:
                mid, f_ar, hl_raw, hv_raw, el, ev, ok_fin = info_partido(m, norm_to_canon)
                if not mid or not ok_fin or f_ar < min_fecha:
                    continue
                k1 = (f_ar, norm_eq(el), norm_eq(ev))
                k2 = (f_ar, norm_eq(hl_raw), norm_eq(hv_raw))
                if mid in existing_ids or k1 in existing_keys or k2 in existing_keys:
                    continue
                candidatos[mid] = (f_ar, m)

        pend = sorted(candidatos.items(), key=lambda kv: kv[1][0], reverse=True)
        if not pend:
            print("[MapaTiros] No hay partidos nuevos para sumar.")
            print("TIROS_PARTIDOS_NUEVOS=0")
            return

        if len(pend) > args.max_nuevos:
            print(f"[MapaTiros] {len(pend)} partidos pendientes; proceso los {args.max_nuevos} mas recientes.")
            pend = pend[: args.max_nuevos]

        fallos = 0
        sin_tiros = 0
        for mid, (f_ar, m) in pend:
            if quota_rem is not None and quota_rem < 120:
                print("[MapaTiros] Cuota baja (<120), corto descarga de tiros por hoy.")
                break
            try:
                r_shots, rem1 = sp.api_get(shots_tpl.format(mid=mid), api_key)
                if rem1 is not None:
                    quota_rem = rem1
                shots_norm = normalizar_shots(r_shots)
                if not tiene_tiros(shots_norm):
                    sin_tiros += 1
                    continue
                match_obj = m
                if pide_detalle or not (m.get("home_team") or m.get("homeTeam") or m.get("home")):
                    try:
                        r_det, rem2 = sp.api_get(f"/v1/matches/{mid}", api_key)
                        if rem2 is not None:
                            quota_rem = rem2
                        d_det = r_det.get("data") if isinstance(r_det, dict) else None
                        if isinstance(d_det, dict) and (d_det.get("home_team") or d_det.get("homeTeam") or d_det.get("id")):
                            match_obj = d_det
                    except Exception:
                        pass
                nuevos_bundles.append((f"match_{mid}.json", {"match": match_obj, "shots": shots_norm}))
                if args.delay > 0:
                    time.sleep(args.delay)
            except Exception as exc:
                fallos += 1
                print(f"[MapaTiros] Fallo shots {mid} ({f_ar}): {exc}")

        if fallos or sin_tiros:
            print(f"[MapaTiros] Resumen: agregables={len(nuevos_bundles)}, sin_tiros={sin_tiros}, fallos={fallos}")

    if not nuevos_bundles:
        print("TIROS_PARTIDOS_NUEVOS=0")
        return

    final_data = codificar_con_generador(nuevos_bundles, old_data)
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    tmp_file = OUT_JSON.with_suffix(".json.tmp")
    tmp_file.write_text(json.dumps(final_data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp_file.replace(OUT_JSON)

    n_prev = len((old_data or {}).get("partidos") or [])
    n_now = len(final_data.get("partidos") or [])
    agregados = max(0, n_now - n_prev)
    kb = OUT_JSON.stat().st_size / 1024
    print(f"[OK] web/mapa_tiros.json actualizado ({n_prev} -> {n_now} partidos, {kb:.1f} KB)")
    print(f"TIROS_PARTIDOS_NUEVOS={agregados}")


if __name__ == "__main__":
    main()
'''

# Respaldos unicos
for p in (P_AUTO, P_COPA, P_ENTR, P_PAGES):
    if not p.exists():
        raise SystemExit(f"[ABORT] Falta {p}")
    bak = p.with_name(p.name + ".bak_pre_auto")
    if not bak.exists():
        shutil.copy2(p, bak)

# 1) Escribir src/actualizar_mapa_tiros.py
P_MAPA_SCRIPT.write_text(CODIGO_MAPA_TIROS.lstrip("\n"), encoding="utf-8", newline="\n")
py_compile.compile(str(P_MAPA_SCRIPT), doraise=True)
print("[OK] src/actualizar_mapa_tiros.py creado y compilado")

# 2) src/auto_actualizar.py (idempotente)
auto = P_AUTO.read_text(encoding="utf-8").replace("\r\n", "\n")
if "V6 Mezcla" not in auto:
    pat_v3 = re.compile(r'^[ \t]*m_v3\s*=\s*re\.search\(r"V\[34\] Mezcla.*$', re.MULTILINE)
    auto, n = pat_v3.subn(
        lambda _m: (
            "        m_v3 = (\n"
            '            re.search(r"V6 Mezcla.*?LogLoss:\\s*([0-9.]+)\\s*\\|\\s*RPS:\\s*([0-9.]+)", salida_ent)\n'
            '            or re.search(r"V[345] Mezcla.*?LogLoss:\\s*([0-9.]+)\\s*\\|\\s*RPS:\\s*([0-9.]+)", salida_ent)\n'
            "        )"
        ),
        auto,
        count=1,
    )
    if n != 1:
        raise SystemExit(f"[ABORT] Patron m_v3 coincidio {n} veces en auto_actualizar.py")

if "actualizar_mapa_tiros.py" not in auto:
    anchor = "        # 3. Validar integridad del dataset final\n"
    if anchor not in auto:
        raise SystemExit("[ABORT] Falta ancla #3 en auto_actualizar.py")
    hook = (
        "        # 2b. Mapa de tiros incremental (PitchAPI -> web/mapa_tiros.json)\n"
        "        tiros_nuevos = 0\n"
        '        if pitchapi_ok and (RAIZ / "src" / "actualizar_mapa_tiros.py").exists():\n'
        "            try:\n"
        '                salida_tiros = correr_script("src/actualizar_mapa_tiros.py")\n'
        "                print(salida_tiros.strip())\n"
        '                m_tiros = re.search(r"TIROS_PARTIDOS_NUEVOS=(\\d+)", salida_tiros)\n'
        "                tiros_nuevos = int(m_tiros.group(1)) if m_tiros else 0\n"
        "            except Exception as tiros_err:\n"
        '                print(f"Aviso: fallo actualizacion de mapa de tiros ({tiros_err}). Continuo igual.")\n\n'
    )
    auto = auto.replace(anchor, hook + anchor, 1)

if "tiros_nuevos > 0" not in auto:
    pat_st = re.compile(r"([ \t]*)if stats_nuevos > 0:\n[ \t]*print\([^\n]+\)\n[ \t]*return")
    auto, n = pat_st.subn(
        lambda m: (
            f"{m.group(1)}if stats_nuevos > 0 or tiros_nuevos > 0:\n"
            f'{m.group(1)}    print(f"Novedades sin partidos nuevos (stats=+{{stats_nuevos}}, mapa_tiros=+{{tiros_nuevos}}). No hace falta reentrenar hoy.")\n'
            f"{m.group(1)}    return"
        ),
        auto,
        count=1,
    )
    if n != 1:
        raise SystemExit(f"[ABORT] Patron stats_nuevos coincidio {n} veces en auto_actualizar.py")

P_AUTO.write_text(auto, encoding="utf-8", newline="\n")
py_compile.compile(str(P_AUTO), doraise=True)
print("[OK] src/auto_actualizar.py listo y compilado")

# 3) actualizar_copa.yml (idempotente)
copa = P_COPA.read_text(encoding="utf-8").replace("\r\n", "\n")
copa = re.sub(r"&&\s*\[\s*-z\s+", "&& [ -z ", copa)
copa = re.sub(r"git pull --rebase --autostash(?!\s+origin)", "git pull --rebase --autostash origin main", copa)
copa = re.sub(r"(^[ \t]*git push)[ \t]*$", r"\1 origin main", copa, flags=re.MULTILINE)
P_COPA.write_text(copa, encoding="utf-8", newline="\n")
print("[OK] .github/workflows/actualizar_copa.yml listo")

# 4) auto_entrenar.yml (diario x2 con PitchAPI, mapa de tiros, escudos y rebase)
nuevo_entr = """name: Auto-actualizar y reentrenar LPF

on:
  schedule:
    # 09:17 y 21:17 UTC (06:17 y 18:17 hora Argentina)
    - cron: "17 9,21 * * *"
  workflow_dispatch:

permissions:
  contents: write

concurrency:
  group: auto-entrenar-lpf
  cancel-in-progress: false

jobs:
  actualizar:
    runs-on: ubuntu-latest
    steps:
      - name: Clonar repositorio
        uses: actions/checkout@v4

      - name: Configurar Python
        uses: actions/setup-python@v5
        with:
          python-version: "3.14"

      - name: Instalar dependencias
        run: |
          python -m pip install --upgrade pip
          pip install -r requirements.txt

      - name: Buscar datos nuevos en PitchAPI y reentrenar
        env:
          PITCH_API_KEY: ${{ secrets.PITCH_API_KEY }}
          PITCHAPI_API_KEY: ${{ secrets.PITCH_API_KEY }}
          LEAGUE_ID: ${{ vars.LEAGUE_ID }}
        run: python src/auto_actualizar.py

      - name: Guardar cambios si hubo novedades
        run: |
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          git add data/ models/ web/predicciones.json web/datos_web.json web/efectividad.json
          if [ -f web/mapa_tiros.json ]; then
            git add web/mapa_tiros.json
          fi
          if [ -d web/escudos ]; then
            git add web/escudos/
          fi
          if ! git diff --staged --quiet; then
            git commit -m "chore: auto-update datos, mapa de tiros y modelo"
            git pull --rebase --autostash origin main
            git push origin main
          else
            echo "Sin cambios para guardar."
          fi
"""
P_ENTR.write_text(nuevo_entr, encoding="utf-8", newline="\n")
print("[OK] .github/workflows/auto_entrenar.yml listo")

# 5) pages.yml (republicar tras LPF y tras Copa Argentina)
pages = P_PAGES.read_text(encoding="utf-8").replace("\r\n", "\n")
if "Actualizar Copa Argentina" not in pages:
    pages, n_pg = re.subn(
        r'workflows:\s*\["Auto-actualizar y reentrenar LPF"\]',
        'workflows: ["Auto-actualizar y reentrenar LPF", "Actualizar Copa Argentina"]',
        pages,
        count=1,
    )
    if n_pg != 1:
        raise SystemExit(f"[ABORT] Patron workflow_run coincidio {n_pg} veces en pages.yml")
    P_PAGES.write_text(pages, encoding="utf-8", newline="\n")
print("[OK] .github/workflows/pages.yml listo")