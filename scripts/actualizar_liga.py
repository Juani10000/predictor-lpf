import json
import os
from datetime import datetime, timezone
from pathlib import Path
import requests

BASE_URL = "https://api.pitchapi.dev/v1"
OUTPUT_PATH = Path("web/data/partidos.json")

api_key = os.environ.get("PITCH_API_KEY", "").strip()
league_id = os.environ.get("LEAGUE_ID", "").strip()

if not api_key:
    raise SystemExit("Falta la variable de entorno PITCH_API_KEY.")
if not league_id:
    raise SystemExit("Falta la variable LEAGUE_ID con el ID l_... de Liga Profesional.")

headers = {"X-API-KEY": api_key}
url = f"{BASE_URL}/leagues/{league_id}/matches"

try:
    resp = requests.get(url, headers=headers, timeout=30)
except requests.RequestException as exc:
    raise SystemExit(f"Error de red al consultar PitchAPI: {exc}")

print("HTTP:", resp.status_code)
print(
    "Quota restante:",
    resp.headers.get("X-Quota-Remaining", "?"),
    "/ Reset:",
    resp.headers.get("X-Quota-Reset", "?"),
)

if resp.status_code == 429:
    raise SystemExit("Tope diario alcanzado (429). No se modifica el archivo local.")

resp.raise_for_status()

try:
    payload = resp.json()
except ValueError:
    raise SystemExit("La API no devolvio un JSON valido. Se conserva el archivo anterior.")

if isinstance(payload, dict) and payload.get("error"):
    raise SystemExit(f"La API devolvio error: {payload['error']}")

data = payload.get("data") if isinstance(payload, dict) else None
if not data:
    raise SystemExit("La respuesta vino vacia. Se conserva web/data/partidos.json sin cambios.")

OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
salida = {
    "actualizado_utc": datetime.now(timezone.utc).isoformat(),
    "league_id": league_id,
    "data": data,
}

tmp_path = OUTPUT_PATH.with_suffix(".json.tmp")
tmp_path.write_text(json.dumps(salida, ensure_ascii=False, indent=2), encoding="utf-8")
tmp_path.replace(OUTPUT_PATH)
print(f"OK: actualizado {OUTPUT_PATH}")