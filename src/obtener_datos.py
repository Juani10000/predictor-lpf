from pathlib import Path
import requests
import pandas as pd

# Ruta de ejemplo para Primera División Argentina en football-data.co.uk.
# Si la URL cambió o el sitio bloquea scripts, descargá el CSV a mano y guardalo en data/raw_arg.csv.
URL_CSV = "https://www.football-data.co.uk/new/ARG.csv"

CARPETA_DATA = Path("data")
ARCHIVO_RAW = CARPETA_DATA / "raw_arg.csv"


def descargar_csv():
    CARPETA_DATA.mkdir(parents=True, exist_ok=True)
    headers = {"User-Agent": "Mozilla/5.0"}

    try:
        resp = requests.get(URL_CSV, headers=headers, timeout=20)
        resp.raise_for_status()
        ARCHIVO_RAW.write_bytes(resp.content)
        print(f"OK: archivo guardado en {ARCHIVO_RAW} ({len(resp.content)} bytes)")
    except requests.RequestException as err:
        print(f"No se pudo descargar automáticamente: {err}")
        if ARCHIVO_RAW.exists():
            print("Usando la copia local existente en data/raw_arg.csv.")
        else:
            raise SystemExit(
                "Bajá el CSV manualmente desde tu navegador y guardalo como data/raw_arg.csv"
            )


def inspeccionar_csv():
    df = pd.read_csv(ARCHIVO_RAW, encoding="utf-8-sig")
    print("\n--- RESUMEN DEL ARCHIVO ---")
    print(f"Filas y columnas: {df.shape}")
    print(f"Columnas exactas: {df.columns.tolist()}")
    print("\nPrimeras 5 filas:")
    print(df.head(5))
    print("\nÚltimas 5 filas:")
    print(df.tail(5))


if __name__ == "__main__":
    descargar_csv()
    inspeccionar_csv()