from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

RAIZ = Path(__file__).resolve().parent.parent
BASE_URL = "https://api.pitchapi.dev"
CACHE_DIR = RAIZ / "data" / "pitchapi_cache"


def norm_txt(s: object) -> str:
    txt = unicodedata.normalize("NFKD", str(s or ""))
    txt = "".join(c for c in txt if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", " ", txt.lower()).strip()


def api_get(path: str, api_key: str, params: dict | None = None, reintentos: int = 3) -> dict:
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
                rem = resp.headers.get("X-Quota-Remaining")
                body = json.loads(resp.read().decode("utf-8"))
                if rem is not None and intento == 0:
                    pass
                return body
        except urllib.error.HTTPError as err:
            raw = err.read().decode("utf-8", errors="replace")
            if err.code == 429 and intento < reintentos - 1:
                wait = int(err.headers.get("Retry-After", "5") or "5")
                print(f"  [429] Esperando {wait}s antes de reintentar {path}...")
                time.sleep(max(wait, 1))
                continue
            if err.code >= 500 and intento < reintentos - 1:
                time.sleep(2 ** intento)
                continue
            raise RuntimeError(f"HTTP {err.code} en {path}: {raw[:400]}") from err
    raise RuntimeError(f"No se pudo completar {path}")


def buscar_liga_argentina(api_key: str) -> dict:
    resp = api_get("/v1/leagues", api_key)
    data = resp.get("data", resp)
    items = data if isinstance(data, list) else data.get("leagues", [])
    candidatas = []
    for lg in items:
        blob = norm_txt(json.dumps(lg, ensure_ascii=False))
        if "argentin" in blob or "liga profesional" in blob:
            candidatas.append(lg)
    if not candidatas:
        raise RuntimeError(f"No encontre Liga Profesional Argentina entre {len(items)} ligas.")
    print("Ligas candidatas de Argentina:")
    for lg in candidatas:
        print(" ", json.dumps(lg, ensure_ascii=False))
    # Prioriza coincidencia exacta con "liga profesional"
    for lg in candidatas:
        if "liga profesional" in norm_txt(lg.get("name", "")):
            return lg
    return candidatas[0]


def extraer_lista_partidos(resp: dict) -> list[dict]:
    data = resp.get("data", resp)
    if isinstance(data, list):
        return data
    if isinstance(data, dict):
        for k in ("matches", "fixtures", "items", "results"):
            if isinstance(data.get(k), list):
                return data[k]
    return []


def guardar_json(ruta: Path, obj: dict) -> None:
    ruta.parent.mkdir(parents=True, exist_ok=True)
    ruta.write_text(json.dumps(obj, ensure_ascii=False), encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="Descarga partidos y stats de Liga Profesional desde PitchAPI")
    parser.add_argument("--seasons", default="2025,2026", help="Temporadas separadas por coma (ej: 2025,2026)")
    parser.add_argument("--inspeccionar", action="store_true", help="Solo muestra la estructura real de 1 partido")
    parser.add_argument("--limit", type=int, default=0, help="Limita la cantidad de partidos a descargar (0=todos)")
    parser.add_argument("--delay", type=float, default=0.15, help="Pausa en segundos entre partidos")
    parser.add_argument("--force", action="store_true", help="Ignora cache local y vuelve a pedir a la API")
    args = parser.parse_args()

    api_key = os.environ.get("PITCHAPI_API_KEY", "").strip()
    if not api_key:
        raise SystemExit(
            "Falta la variable de entorno PITCHAPI_API_KEY.\n"
            'Ejecuta antes: $env:PITCHAPI_API_KEY = "pk_live_..."'
        )

    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    liga = buscar_liga_argentina(api_key)
    league_id = liga["id"]
    print(f"\nUsando liga: {liga.get('name')} (id={league_id})\n")

    seasons = [s.strip() for s in args.seasons.split(",") if s.strip()]
    todos_matches: list[dict] = []
    for yr in seasons:
        print(f"Consultando partidos temporada {yr}...")
        resp = api_get(f"/v1/leagues/{league_id}/matches", api_key, {"season": yr, "status": "played"})
        ms = extraer_lista_partidos(resp)
        print(f"  -> {len(ms)} partidos finalizados recibidos en {yr}.")
        guardar_json(CACHE_DIR / f"matches_{yr}.json", resp)
        todos_matches.extend(ms)

    if not todos_matches:
        raise SystemExit("No se recibieron partidos.")

    if args.inspeccionar:
        sample = todos_matches[-1]
        mid = sample["id"]
        print(f"\n=== MUESTRA DE PARTIDO (listado): {mid} ===")
        print(json.dumps(sample, ensure_ascii=False, indent=2)[:1500])
        for ep in ("stats", "shots", "events"):
            print(f"\n=== MUESTRA /v1/matches/{mid}/{ep} ===")
            try:
                r_ep = api_get(f"/v1/matches/{mid}/{ep}", api_key)
                txt = json.dumps(r_ep, ensure_ascii=False, indent=2)
                print(txt[:2200])
                if len(txt) > 2200:
                    print(f"... (truncado, largo total {len(txt)} chars)")
                guardar_json(CACHE_DIR / f"sample_{ep}.json", r_ep)
            except Exception as exc:
                print(f"  ERROR en /{ep}: {exc}")
        print("\nListo. Pegame esta salida y ajusto el parser exacto a data/stats_arg.csv.")
        return

    if args.limit > 0:
        todos_matches = todos_matches[: args.limit]

    ok, cached, fail = 0, 0, 0
    total = len(todos_matches)
    for idx, m in enumerate(todos_matches, 1):
        mid = m["id"]
        out_file = CACHE_DIR / f"match_{mid}.json"
        if out_file.exists() and not args.force:
            cached += 1
            continue
        bundle = {"match": m}
        try:
            for ep in ("stats", "shots", "events"):
                bundle[ep] = api_get(f"/v1/matches/{mid}/{ep}", api_key)
            guardar_json(out_file, bundle)
            ok += 1
            if ok % 25 == 0 or idx == total:
                print(f"  Progreso {idx}/{total} | descargados={ok} | cache={cached} | fallos={fail}", flush=True)
            if args.delay > 0:
                time.sleep(args.delay)
        except Exception as exc:
            fail += 1
            print(f"  [FALLO {mid}] {exc}", flush=True)

    print(f"\nCache listo en {CACHE_DIR}: descargados={ok}, ya_en_cache={cached}, fallos={fail}")


if __name__ == "__main__":
    main()