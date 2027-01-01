from __future__ import annotations

from pathlib import Path
import py_compile
import re
import shutil
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

P_AUTO = Path("src/auto_actualizar.py")
P_COPA = Path(".github/workflows/actualizar_copa.yml")
P_ENTR = Path(".github/workflows/auto_entrenar.yml")
P_PAGES = Path(".github/workflows/pages.yml")
TARGETS = (P_AUTO, P_COPA, P_ENTR, P_PAGES)

for p in TARGETS:
    if not p.exists():
        raise SystemExit(f"[ABORT] No existe {p}")
    bak = p.with_name(p.name + ".bak_pre_auto")
    if not bak.exists():
        shutil.copy2(p, bak)
        print(f"[BAK] {bak}")

def restaurar():
    for p in TARGETS:
        bak = p.with_name(p.name + ".bak_pre_auto")
        if bak.exists():
            shutil.copy2(bak, p)

try:
    # 1) src/auto_actualizar.py: regex V6 + hook incremental mapa_tiros
    auto = P_AUTO.read_text(encoding="utf-8").replace("\r\n", "\n")

    pat_v3 = re.compile(r'^[ \t]*m_v3\s*=\s*re\.search\(r"V\[34\] Mezcla.*$', re.MULTILINE)
    if "V6 Mezcla" not in auto:
        auto, n_v3 = pat_v3.subn(
            lambda _m: (
                "        m_v3 = (\n"
                '            re.search(r"V6 Mezcla.*?LogLoss:\\s*([0-9.]+)\\s*\\|\\s*RPS:\\s*([0-9.]+)", salida_ent)\n'
                '            or re.search(r"V[345] Mezcla.*?LogLoss:\\s*([0-9.]+)\\s*\\|\\s*RPS:\\s*([0-9.]+)", salida_ent)\n'
                "        )"
            ),
            auto,
            count=1,
        )
        if n_v3 != 1:
            raise RuntimeError(f"Patron m_v3 coincidio {n_v3} veces (esperaba 1)")

    if "actualizar_mapa_tiros.py" not in auto:
        anchor = "        # 3. Validar integridad del dataset final\n"
        if anchor not in auto:
            raise RuntimeError("No encontre '# 3. Validar integridad del dataset final' en auto_actualizar.py")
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
        auto, n_st = pat_st.subn(
            lambda m: (
                f"{m.group(1)}if stats_nuevos > 0 or tiros_nuevos > 0:\n"
                f'{m.group(1)}    print(f"Novedades sin partidos nuevos (stats=+{{stats_nuevos}}, mapa_tiros=+{{tiros_nuevos}}). No hace falta reentrenar hoy.")\n'
                f"{m.group(1)}    return"
            ),
            auto,
            count=1,
        )
        if n_st != 1:
            raise RuntimeError(f"Patron stats_nuevos coincidio {n_st} veces (esperaba 1)")

    P_AUTO.write_text(auto, encoding="utf-8", newline="\n")
    py_compile.compile(str(P_AUTO), doraise=True)
    print("[OK] src/auto_actualizar.py actualizado y compilado")

    # 2) .github/workflows/actualizar_copa.yml: arreglar [-z y push/pull explicitos
    copa = P_COPA.read_text(encoding="utf-8").replace("\r\n", "\n")
    copa = re.sub(r"&&\s*\[\s*-z\s+", "&& [ -z ", copa)
    copa = re.sub(r"git pull --rebase --autostash(?!\s+origin)", "git pull --rebase --autostash origin main", copa)
    copa = re.sub(r"(^[ \t]*git push)[ \t]*$", r"\1 origin main", copa, flags=re.MULTILINE)
    P_COPA.write_text(copa, encoding="utf-8", newline="\n")
    print("[OK] actualizar_copa.yml actualizado")

    # 3) .github/workflows/auto_entrenar.yml: concurrency + mapa_tiros + escudos + pull/push
    nuevo_entr = '''name: Auto-actualizar y reentrenar LPF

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

      - name: Buscar datos nuevos y reentrenar
        env:
          PITCH_API_KEY: ${{ secrets.PITCH_API_KEY }}
          PITCHAPI_API_KEY: ${{ secrets.PITCH_API_KEY }}
          LEAGUE_ID: ${{ vars.LEAGUE_ID }}
        run: python src/auto_actualizar.py

      - name: Guardar cambios si hubo novedades
        run: |
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          git add data/ models/ web/predicciones.json web/datos_web.json web/efectividad.json web/mapa_tiros.json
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
'''
    P_ENTR.write_text(nuevo_entr, encoding="utf-8", newline="\n")
    print("[OK] auto_entrenar.yml actualizado")

    # 4) .github/workflows/pages.yml: republicar tambien tras Copa Argentina
    pages = P_PAGES.read_text(encoding="utf-8").replace("\r\n", "\n")
    if "Actualizar Copa Argentina" not in pages:
        pages, n_pg = re.subn(
            r'workflows:\s*\["Auto-actualizar y reentrenar LPF"\]',
            'workflows: ["Auto-actualizar y reentrenar LPF", "Actualizar Copa Argentina"]',
            pages,
            count=1,
        )
        if n_pg != 1:
            raise RuntimeError(f"Patron workflow_run coincidio {n_pg} veces")
        P_PAGES.write_text(pages, encoding="utf-8", newline="\n")
    print("[OK] pages.yml actualizado")

except Exception as exc:
    restaurar()
    raise SystemExit(f"[ABORT] {exc}\nArchivos restaurados desde .bak_pre_auto.")

# 5) Lectura puntual para armar src/actualizar_mapa_tiros.py en el proximo paso
print("\n=== generar_mapa_tiros.py L157..L343 ===")
for i, l in enumerate(Path("src/generar_mapa_tiros.py").read_text(encoding="utf-8", errors="replace").splitlines()[156:], 157):
    print(f"{i:>3}: {l}")

print("\n=== descargador shots (descargar_stats_pitchapi.py) ===")
for i, l in enumerate(Path("src/descargar_stats_pitchapi.py").read_text(encoding="utf-8", errors="replace").splitlines(), 1):
    if any(k in l.lower() for k in ("shot", "/v1/matches", "bundle", "match_")):
        print(f"{i:>3}: {l}")

print("\n=== sync_pitchapi.py L250..L345 ===")
for i, l in enumerate(Path("src/sync_pitchapi.py").read_text(encoding="utf-8", errors="replace").splitlines()[249:345], 250):
    print(f"{i:>3}: {l}")