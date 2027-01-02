from __future__ import annotations

import argparse
from collections import Counter, deque
import csv
from datetime import datetime, timedelta
import hashlib
import html
import json
from pathlib import Path
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

RAIZ = Path(__file__).resolve().parent.parent
P_PARTIDOS = RAIZ / "data" / "partidos_arg.csv"
CACHE_DIR = RAIZ / "data" / "wiki_penales_cache"
P_OUT_CSV = RAIZ / "data" / "tandas_wiki_globales.csv"
P_OUT_JSON = RAIZ / "data" / "tandas_penales.json"

USER_AGENT = "predictor-lpf/1.0 (extraccion historica personal de tandas de penales)"
MAX_FECHA_VALIDA = "2027-01-02"
BATCH_SIZE = 20
SLEEP_SEC = 0.35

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


def norm_key(s: str) -> str:
    txt = unicodedata.normalize("NFD", str(s or ""))
    txt = "".join(ch for ch in txt if unicodedata.category(ch) != "Mn")
    return re.sub(r"[^a-z0-9]+", "", txt.lower())


def norm_club(s: str) -> str:
    txt = unicodedata.normalize("NFD", str(s or ""))
    txt = "".join(ch for ch in txt if unicodedata.category(ch) != "Mn")
    return re.sub(r"[^a-z0-9]+", " ", txt.lower()).strip()


# Alias exactos de Wikipedia ES/EN -> nombre canonico en partidos_arg.csv
EXTRA_ALIASES: dict[str, str] = {
    # Boca / River / Grandes
    "club atletico boca juniors": "Boca Juniors",
    "ca boca juniors": "Boca Juniors",
    "boca juniors": "Boca Juniors",
    "club atletico river plate": "River Plate",
    "ca river plate": "River Plate",
    "river plate": "River Plate",
    "club atletico independiente": "Independiente",
    "ca independiente": "Independiente",
    "independiente avellaneda": "Independiente",
    "racing club de avellaneda": "Racing Club",
    "racing club": "Racing Club",
    "club atletico san lorenzo de almagro": "San Lorenzo",
    "san lorenzo de almagro": "San Lorenzo",
    "ca san lorenzo de almagro": "San Lorenzo",
    "san lorenzo": "San Lorenzo",
    # Resto LPF / Historicos en partidos_arg.csv
    "club atletico aldosivi": "Aldosivi",
    "ca aldosivi": "Aldosivi",
    "aldosivi": "Aldosivi",
    "club atletico all boys": "All Boys",
    "all boys": "All Boys",
    "asociacion atletica argentinos juniors": "Argentinos Jrs",
    "argentinos juniors": "Argentinos Jrs",
    "argentinos jrs": "Argentinos Jrs",
    "arsenal futbol club": "Arsenal Sarandi",
    "arsenal de sarandi": "Arsenal Sarandi",
    "arsenal sarandi": "Arsenal Sarandi",
    "asociacion mutual social y deportiva atletico de rafaela": "Atl. Rafaela",
    "atletico de rafaela": "Atl. Rafaela",
    "atletico rafaela": "Atl. Rafaela",
    "club atletico tucuman": "Atl. Tucuman",
    "atletico tucuman": "Atl. Tucuman",
    "ca tucuman": "Atl. Tucuman",
    "club atletico banfield": "Banfield",
    "ca banfield": "Banfield",
    "banfield": "Banfield",
    "club atletico barracas central": "Barracas Central",
    "barracas central": "Barracas Central",
    "club atletico belgrano": "Belgrano",
    "club atletico belgrano cordoba": "Belgrano",
    "belgrano de cordoba": "Belgrano",
    "belgrano cordoba": "Belgrano",
    "belgrano": "Belgrano",
    "club atletico central cordoba santiago del estero": "Central Cordoba",
    "central cordoba santiago del estero": "Central Cordoba",
    "central cordoba de santiago del estero": "Central Cordoba",
    "central cordoba sde": "Central Cordoba",
    "club atletico chacarita juniors": "Chacarita Juniors",
    "chacarita juniors": "Chacarita Juniors",
    "club atletico colon": "Colon Santa Fe",
    "club atletico colon santa fe": "Colon Santa Fe",
    "colon de santa fe": "Colon Santa Fe",
    "colon santa fe": "Colon Santa Fe",
    "colon": "Colon Santa Fe",
    "club mutual crucero del norte": "Crucero del Norte",
    "crucero del norte": "Crucero del Norte",
    "club social y deportivo defensa y justicia": "Defensa y Justicia",
    "defensa y justicia": "Defensa y Justicia",
    "club deportivo riestra": "Dep. Riestra",
    "deportivo riestra": "Dep. Riestra",
    "club deportivo madryn": "Deportivo Madryn",
    "deportivo madryn": "Deportivo Madryn",
    "club estudiantes de la plata": "Estudiantes L.P.",
    "estudiantes de la plata": "Estudiantes L.P.",
    "estudiantes la plata": "Estudiantes L.P.",
    "estudiantes lp": "Estudiantes L.P.",
    "estudiantes l p": "Estudiantes L.P.",
    "asociacion atletica estudiantes": "Estudiantes Rio Cuarto",
    "asociacion atletica estudiantes rio cuarto": "Estudiantes Rio Cuarto",
    "estudiantes de rio cuarto": "Estudiantes Rio Cuarto",
    "estudiantes rio cuarto": "Estudiantes Rio Cuarto",
    "club de gimnasia y esgrima la plata": "Gimnasia L.P.",
    "gimnasia y esgrima la plata": "Gimnasia L.P.",
    "gimnasia y esgrima de la plata": "Gimnasia L.P.",
    "gimnasia la plata": "Gimnasia L.P.",
    "gimnasia lp": "Gimnasia L.P.",
    "gimnasia l p": "Gimnasia L.P.",
    "club atletico gimnasia y esgrima mendoza": "Gimnasia Mendoza",
    "gimnasia y esgrima mendoza": "Gimnasia Mendoza",
    "gimnasia y esgrima de mendoza": "Gimnasia Mendoza",
    "gimnasia mendoza": "Gimnasia Mendoza",
    "club deportivo godoy cruz antonio tomba": "Godoy Cruz",
    "godoy cruz antonio tomba": "Godoy Cruz",
    "godoy cruz": "Godoy Cruz",
    "club atletico huracan": "Huracan",
    "ca huracan": "Huracan",
    "huracan": "Huracan",
    "club sportivo independiente rivadavia": "Ind. Rivadavia",
    "independiente rivadavia": "Ind. Rivadavia",
    "independiente rivadavia mendoza": "Ind. Rivadavia",
    "instituto atletico central cordoba": "Instituto",
    "instituto de cordoba": "Instituto",
    "instituto cordoba": "Instituto",
    "instituto": "Instituto",
    "club atletico lanus": "Lanus",
    "ca lanus": "Lanus",
    "lanus": "Lanus",
    "club atletico newell s old boys": "Newells Old Boys",
    "newell s old boys": "Newells Old Boys",
    "newells old boys": "Newells Old Boys",
    "club atletico nueva chicago": "Nueva Chicago",
    "nueva chicago": "Nueva Chicago",
    "club olimpo": "Olimpo Bahia Blanca",
    "olimpo bahia blanca": "Olimpo Bahia Blanca",
    "olimpo de bahia blanca": "Olimpo Bahia Blanca",
    "olimpo": "Olimpo Bahia Blanca",
    "club atletico patronato de la juventud catolica": "Patronato",
    "club atletico patronato": "Patronato",
    "patronato de parana": "Patronato",
    "patronato parana": "Patronato",
    "patronato": "Patronato",
    "club atletico platense": "Platense",
    "ca platense": "Platense",
    "platense": "Platense",
    "quilmes atletico club": "Quilmes",
    "quilmes": "Quilmes",
    "club atletico rosario central": "Rosario Central",
    "rosario central": "Rosario Central",
    "club atletico san martin san juan": "San Martin S.J.",
    "san martin san juan": "San Martin S.J.",
    "san martin de san juan": "San Martin S.J.",
    "san martin sj": "San Martin S.J.",
    "club atletico san martin tucuman": "San Martin T.",
    "san martin tucuman": "San Martin T.",
    "san martin de tucuman": "San Martin T.",
    "san martin t": "San Martin T.",
    "club atletico sarmiento junin": "Sarmiento Junin",
    "sarmiento junin": "Sarmiento Junin",
    "sarmiento de junin": "Sarmiento Junin",
    "sarmiento j": "Sarmiento Junin",
    "club atletico talleres cordoba": "Talleres Cordoba",
    "talleres de cordoba": "Talleres Cordoba",
    "talleres cordoba": "Talleres Cordoba",
    "club atletico tigre": "Tigre",
    "ca tigre": "Tigre",
    "tigre": "Tigre",
    "club atletico temperley": "Temperley",
    "temperley": "Temperley",
    "club atletico union santa fe": "Union de Santa Fe",
    "union de santa fe": "Union de Santa Fe",
    "union santa fe": "Union de Santa Fe",
    "union sf": "Union de Santa Fe",
    "club atletico velez sarsfield": "Velez Sarsfield",
    "velez sarsfield": "Velez Sarsfield",
    "talleres c": "Talleres Cordoba",
    "club atletico talleres c": "Talleres Cordoba",
    "gimnasia y esgrima lp": "Gimnasia L.P.",
    "gimnasia y esgrima l p": "Gimnasia L.P.",
    "gimnasia y esgrima de la plata lp": "Gimnasia L.P.",
    "union de santafe": "Union de Santa Fe",
    "rosariocentral": "Rosario Central",
}

FIFA_PAISES = {
    "ARG": "Argentina", "BRA": "Brasil", "URU": "Uruguay", "COL": "Colombia",
    "CHI": "Chile", "PAR": "Paraguay", "PER": "Perú", "ECU": "Ecuador",
    "BOL": "Bolivia", "VEN": "Venezuela", "MEX": "México", "USA": "Estados Unidos",
    "CAN": "Canadá", "CRC": "Costa Rica", "PAN": "Panamá", "HON": "Honduras",
    "JAM": "Jamaica", "SLV": "El Salvador", "GUA": "Guatemala", "TRI": "Trinidad y Tobago",
    "GER": "Alemania", "FRG": "Alemania Occidental", "GDR": "Alemania Oriental",
    "FRA": "Francia", "ESP": "España", "ITA": "Italia", "ENG": "Inglaterra",
    "NED": "Países Bajos", "HOL": "Países Bajos", "POR": "Portugal", "BEL": "Bélgica",
    "CRO": "Croacia", "SUI": "Suiza", "DEN": "Dinamarca", "SWE": "Suecia",
    "NOR": "Noruega", "POL": "Polonia", "AUT": "Austria", "CZE": "República Checa",
    "TCH": "Checoslovaquia", "SVK": "Eslovaquia", "HUN": "Hungría", "ROU": "Rumania",
    "ROM": "Rumania", "BUL": "Bulgaria", "GRE": "Grecia", "TUR": "Turquía",
    "RUS": "Rusia", "URS": "Unión Soviética", "UKR": "Ucrania", "SRB": "Serbia",
    "SCG": "Serbia y Montenegro", "YUG": "Yugoslavia", "WAL": "Gales", "SCO": "Escocia",
    "IRL": "Irlanda", "NIR": "Irlanda del Norte", "ISL": "Islandia", "FIN": "Finlandia",
    "SLO": "Eslovenia", "SVN": "Eslovenia", "GEO": "Georgia", "ALB": "Albania",
    "MKD": "Macedonia del Norte", "JPN": "Japón", "KOR": "Corea del Sur",
    "AUS": "Australia", "IRN": "Irán", "KSA": "Arabia Saudita", "QAT": "Catar",
    "IRQ": "Irak", "JOR": "Jordania", "UZB": "Uzbekistán", "UAE": "Emiratos Árabes",
    "BHR": "Baréin", "SYR": "Siria", "CHN": "China", "NZL": "Nueva Zelanda",
    "MAR": "Marruecos", "SEN": "Senegal", "NGA": "Nigeria", "EGY": "Egipto",
    "CMR": "Camerún", "GHA": "Ghana", "CIV": "Costa de Marfil", "ALG": "Argelia",
    "TUN": "Túnez", "RSA": "Sudáfrica", "MLI": "Malí", "BFA": "Burkina Faso",
    "COD": "RD del Congo", "GUI": "Guinea", "ZAM": "Zambia", "CPV": "Cabo Verde",
}

MESES = {
    "enero": 1, "febrero": 2, "marzo": 3, "abril": 4, "mayo": 5, "junio": 6,
    "julio": 7, "agosto": 8, "septiembre": 9, "setiembre": 9, "octubre": 10,
    "noviembre": 11, "diciembre": 12,
    "ene": 1, "feb": 2, "mar": 3, "abr": 4, "may": 5, "jun": 6,
    "jul": 7, "ago": 8, "sep": 9, "set": 9, "oct": 10, "nov": 11, "dic": 12,
    "january": 1, "february": 2, "march": 3, "april": 4, "june": 6, "july": 7,
    "august": 8, "september": 9, "october": 10, "november": 11, "december": 12,
    "jan": 1, "apr": 4, "aug": 8, "sept": 9, "dec": 12,
}

# Claves de plantilla (normalizadas con norm_key)
K_TEAM1 = {"team1", "local", "equipo1", "home", "equipolocal", "equipoa", "eq1"}
K_TEAM2 = {"team2", "visitante", "visita", "equipo2", "away", "equipovisitante", "equipob", "eq2"}
K_DATE = {"date", "fecha", "data"}
K_SCORE = {"score", "resultado", "marcador"}
K_PEN_SCORE = {
    "penaltyscore", "penaltiesscore", "penaltis", "penales", "penalti",
    "resultadopenaltis", "resultadopenalti", "resultadopenales", "resultadopenal",
    "resultadodelospenaltis", "resultadodelospenales",
    "penaltisresultado", "penaltiresultado", "penalesresultado",
    "marcadorpenaltis", "marcadorpenalti", "marcadorpenales",
    "penscore", "desempate", "tanda", "tandadepenaltis", "tandadepenales",
    "tandapenaltis", "tandapenales", "penaltiesresult", "penaltyshootout", "pen",
}
K_PEN1 = {
    "penalties1", "penaltis1", "penales1", "penalti1",
    "penaltieshome", "penaltislocal", "penaleslocal", "penaltisl",
}
K_PEN2 = {
    "penalties2", "penaltis2", "penales2", "penalti2",
    "penaltiesaway", "penaltisvisita", "penalesvisita", "penaltisvisitante", "penaltisv",
}

DROP_TEMPLATES = {
    "flagicon", "flag", "bandera", "bandera2", "banderaicono", "flagdeco",
    "flagiconimage", "icon", "goal", "gol", "yel", "red", "sentoff", "subon",
    "suboff", "penmiss", "pengoal", "penagol", "penafallo", "ref", "efn", "note",
    "citeweb", "citanoticia", "citaweb", "citation",
}
UNWRAP_TEMPLATES = {"nowrap", "small", "big", "strong", "b", "i", "lang", "nobr", "valign", "resize"}
COUNTRY_TEMPLATES = {"fb", "fbrt", "fbbig", "sel", "seld", "fbicon", "fbu", "cr", "crrt"}

EXCLUIR_SUBPAGE = (
    "women", "femenin", "sub-17", "sub-20", "sub-23", "sub 17", "sub 20", "sub 23",
    "u-17", "u-19", "u-20", "u-21", "u-23", "youth", "juvenil", "futsal", "beach",
    "playa", "basquet", "baloncesto", "hockey", "rugby", "voley", "squad", "plantilla",
    "estadistica", "statistic", "scorer", "goleador", "venue", "estadio", "broadcast",
    "televis", "award", "premio", "referee", "arbitro", "disciplin", "transfer",
    "group ", "grupo ", "fase de grupos", "group stage", "anexo:estadio", "anexo:goleador",
    "anexo:arbitro", "anexo:plantilla", "anexo:tabla",
)


def cargar_mapa_canon() -> tuple[dict[str, str], set[str]]:
    mapa: dict[str, str] = {}
    eq_canon: set[str] = set()
    if P_PARTIDOS.exists():
        with P_PARTIDOS.open("r", encoding="utf-8-sig", newline="") as f:
            for row in csv.DictReader(f):
                for col in ("equipo_local", "equipo_visitante"):
                    nm = str(row.get(col) or "").strip()
                    if nm:
                        eq_canon.add(nm)
        for e in eq_canon:
            mapa[norm_club(e)] = e
            mapa[norm_eq(e)] = e
        for k, v in ALIAS_EQUIPOS.items():
            if v in eq_canon:
                mapa[norm_club(k)] = v
                mapa[norm_eq(k)] = v
        for k, v in EXTRA_ALIASES.items():
            if v in eq_canon:
                mapa[norm_club(k)] = v
    for k, v in list(mapa.items()):
        mapa["__nk__" + norm_key(k)] = v
    return mapa, eq_canon


def construir_semillas(modo: str) -> list[tuple[str, str, str]]:
    """Retorna lista de (lang, title, categoria)."""
    seeds: list[tuple[str, str, str]] = []

    # 1) Copa Argentina (ES + EN)
    ca_es = ["2011-12", "2012-13", "2013-14", "2014-15", "2015-16", "2017", "2018", "2019", "2019-20", "2022", "2023", "2024", "2025", "2026"]
    for yr in ca_es:
        seeds.append(("es", f"Copa Argentina {yr}", "Copa Argentina"))
    for yr in ("2022", "2023", "2024", "2025", "2026"):
        seeds.append(("en", f"{yr} Copa Argentina", "Copa Argentina"))

    # 2) Copas Nacionales y Playoffs de Liga Argentina (ES)
    arg_es = [
        "Copa de la Superliga 2019",
        "Copa de la Liga Profesional 2020",
        "Copa de la Liga Profesional 2021",
        "Copa de la Liga Profesional 2022",
        "Copa de la Liga Profesional 2023",
        "Copa de la Liga Profesional 2024",
        "Torneo Apertura 2025 (Argentina)",
        "Torneo Clausura 2025 (Argentina)",
        "Torneo Apertura 2026 (Argentina)",
        "Torneo Clausura 2026 (Argentina)",
        "Supercopa Argentina",
        "Trofeo de Campeones de la Liga Profesional",
        "Supercopa Internacional",
        "Copa de la Superliga",
        "Liguilla pre-Libertadores (Argentina)",
        "Anexo:Finales de la Copa Argentina",
    ]
    for t in arg_es:
        seeds.append(("es", t, "Torneos ARG"))

    # 3) Copa Libertadores (ES + EN)
    for y in range(2000, 2027):
        seeds.append(("es", f"Copa Libertadores {y}", "Libertadores"))
    for y in range(2005, 2027):
        seeds.append(("en", f"{y} Copa Libertadores knockout stage", "Libertadores"))
        seeds.append(("en", f"{y} Copa Libertadores qualifying stages", "Libertadores"))
        seeds.append(("en", f"{y} Copa Libertadores", "Libertadores"))

    # 4) Copa Sudamericana (ES + EN)
    for y in range(2002, 2027):
        seeds.append(("es", f"Copa Sudamericana {y}", "Sudamericana"))
    for y in range(2005, 2027):
        seeds.append(("en", f"{y} Copa Sudamericana knockout stage", "Sudamericana"))
        seeds.append(("en", f"{y} Copa Sudamericana", "Sudamericana"))

    if modo == "arg":
        return seeds

    # 5) Volumen global (EN) para calibrar miles de tandas (log-loss / Brier)
    for y in range(2000, 2026):
        s_en = f"{y}–{str(y+1)[-2:]}"
        seeds.append(("en", f"{s_en} UEFA Champions League knockout phase", "Champions League"))
        if y >= 2008:
            seeds.append(("en", f"{s_en} UEFA Champions League qualifying phase and play-off round", "Champions League"))
        if y >= 2009:
            seeds.append(("en", f"{s_en} UEFA Europa League knockout phase", "Europa League"))
            seeds.append(("en", f"{s_en} UEFA Europa League qualifying phase and play-off round", "Europa League"))
        if y >= 2021:
            comp = "UEFA Conference League" if y >= 2024 else "UEFA Europa Conference League"
            seeds.append(("en", f"{s_en} {comp} knockout phase", "Conference League"))
        if y >= 2016:
            seeds.append(("en", f"{s_en} EFL Cup", "EFL Cup"))
        else:
            seeds.append(("en", f"{s_en} Football League Cup", "EFL Cup"))
        if y >= 2005:
            seeds.append(("en", f"{s_en} DFB-Pokal", "DFB-Pokal"))
        if y >= 2012:
            seeds.append(("en", f"{s_en} Copa del Rey", "Copa del Rey"))
            seeds.append(("en", f"{s_en} Coppa Italia", "Coppa Italia"))
        if y >= 2016:
            seeds.append(("en", f"{s_en} Coupe de France", "Coupe de France"))
        if y >= 2018:
            seeds.append(("en", f"{s_en} FA Cup", "FA Cup"))

    for y in range(2012, 2027):
        seeds.append(("en", f"{y} Copa do Brasil", "Copa do Brasil"))

    # Torneos de selecciones (EN)
    for y in (1982, 1986, 1990, 1994, 1998, 2002, 2006, 2010, 2014, 2018, 2022, 2026):
        seeds.append(("en", f"{y} FIFA World Cup knockout stage", "Selecciones"))
    for y in (1993, 1995, 1997, 1999, 2001, 2004, 2007, 2011, 2015, 2016, 2019, 2021, 2024):
        seeds.append(("en", f"{y} Copa América knockout stage", "Selecciones"))
        seeds.append(("en", f"Copa América {y}", "Selecciones"))
    for y in (1976, 1980, 1984, 1988, 1992, 1996, 2000, 2004, 2008, 2012, 2016, 2020, 2024):
        seeds.append(("en", f"UEFA Euro {y} knockout stage", "Selecciones"))
        seeds.append(("en", f"UEFA Euro {y}", "Selecciones"))
    for y in (2000, 2002, 2004, 2006, 2008, 2010, 2012, 2013, 2015, 2017, 2019, 2021, 2023, 2025):
        seeds.append(("en", f"{y} Africa Cup of Nations knockout stage", "Selecciones"))
    for y in (2000, 2002, 2003, 2005, 2007, 2009, 2011, 2013, 2015, 2017, 2019, 2021, 2023, 2025):
        seeds.append(("en", f"{y} CONCACAF Gold Cup knockout stage", "Selecciones"))
    for y in (2000, 2004, 2007, 2011, 2015, 2019, 2023):
        seeds.append(("en", f"{y} AFC Asian Cup knockout stage", "Selecciones"))
    for y in (2000, 2005, 2006, 2007, 2008, 2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2025):
        seeds.append(("en", f"{y} FIFA Club World Cup", "Mundial de Clubes"))

    # Deduplicar manteniendo orden
    seen = set()
    out = []
    for item in seeds:
        k = (item[0], item[1].lower())
        if k not in seen:
            seen.add(k)
            out.append(item)
    return out


def cache_path(lang: str, title: str) -> Path:
    h = hashlib.sha1(f"{lang}::{title}".encode("utf-8")).hexdigest()[:20]
    return CACHE_DIR / f"{lang}_{h}.json"


def leer_cache(lang: str, title: str) -> dict | None:
    p = cache_path(lang, title)
    if not p.exists():
        return None
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return None


def guardar_cache(lang: str, req_title: str, real_title: str, missing: bool, wikitext: str) -> None:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    obj = {"lang": lang, "title": real_title, "missing": missing, "wikitext": wikitext}
    txt = json.dumps(obj, ensure_ascii=False)
    for t in {req_title, real_title}:
        p = cache_path(lang, t)
        tmp = p.with_suffix(".json.tmp")
        tmp.write_text(txt, encoding="utf-8")
        tmp.replace(p)


def fetch_batch(lang: str, titles: list[str]) -> dict[str, dict]:
    out: dict[str, dict] = {}
    pend: list[str] = []
    for t in titles:
        c = leer_cache(lang, t)
        if c is not None:
            out[t] = c
        else:
            pend.append(t)
    if not pend:
        return out

    params = urllib.parse.urlencode({
        "action": "query",
        "prop": "revisions",
        "rvprop": "content",
        "rvslots": "main",
        "redirects": "1",
        "format": "json",
        "formatversion": "2",
        "titles": "|".join(pend),
    })
    url = f"https://{lang}.wikipedia.org/w/api.php?{params}"
    data = None
    for intento in range(3):
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            break
        except urllib.error.HTTPError as exc:
            wait = 2.0 * (intento + 1)
            if exc.code == 429:
                ra = exc.headers.get("Retry-After")
                if ra and ra.isdigit():
                    wait = max(wait, float(ra))
            if exc.code in (429, 500, 502, 503, 504) and intento < 2:
                time.sleep(wait)
                continue
            print(f"[WARN] HTTP {exc.code} en {lang}.wikipedia batch ({len(pend)} paginas)")
            return out
        except Exception as exc:
            if intento < 2:
                time.sleep(1.5 * (intento + 1))
                continue
            print(f"[WARN] Error red {lang}.wikipedia: {exc}")
            return out

    if not data:
        return out

    q = data.get("query") or {}
    norm_map = {n["from"]: n["to"] for n in (q.get("normalized") or [])}
    red_map = {r["from"]: r["to"] for r in (q.get("redirects") or [])}

    def resolve_title(t: str) -> str:
        cur = t
        for _ in range(6):
            nxt = red_map.get(norm_map.get(cur, cur), norm_map.get(cur, cur))
            if nxt == cur:
                break
            cur = nxt
        return cur

    by_real: dict[str, dict] = {}
    for pg in (q.get("pages") or []):
        rt = str(pg.get("title") or "")
        missing = bool(pg.get("missing"))
        wtxt = ""
        if not missing:
            revs = pg.get("revisions") or []
            if revs:
                slot = ((revs[0].get("slots") or {}).get("main") or {})
                wtxt = str(slot.get("content") or revs[0].get("content") or "")
        by_real[rt] = {"lang": lang, "title": rt, "missing": missing, "wikitext": wtxt}

    for req_t in pend:
        rt = resolve_title(req_t)
        rec = by_real.get(rt) or {"lang": lang, "title": rt, "missing": True, "wikitext": ""}
        guardar_cache(lang, req_t, rec["title"], rec["missing"], rec["wikitext"])
        out[req_t] = rec

    time.sleep(SLEEP_SEC)
    return out


def pre_limpiar_wiki(wtxt: str) -> str:
    txt = re.sub(r"(?s)<!--.*?-->", "", wtxt)
    txt = re.sub(r"(?is)<nowiki>.*?</nowiki>", "", txt)
    txt = re.sub(r"(?is)<noinclude>.*?</noinclude>", "", txt)
    return txt


def iter_templates(text: str):
    stack: list[int] = []
    i = 0
    n = len(text)
    while i < n - 1:
        two = text[i : i + 2]
        if two == "{{":
            if i + 2 < n and text[i + 2] == "{":
                i += 3
                continue
            stack.append(i)
            i += 2
        elif two == "}}" and stack:
            start = stack.pop()
            yield text[start + 2 : i]
            i += 2
        else:
            i += 1


def split_top_pipes(body: str) -> list[str]:
    parts: list[str] = []
    buf_start = 0
    brace = 0
    brack = 0
    i = 0
    n = len(body)
    while i < n:
        two = body[i : i + 2]
        if two == "{{":
            brace += 1
            i += 2
            continue
        if two == "}}" and brace > 0:
            brace -= 1
            i += 2
            continue
        if two == "[[":
            brack += 1
            i += 2
            continue
        if two == "]]" and brack > 0:
            brack -= 1
            i += 2
            continue
        if body[i] == "|" and brace == 0 and brack == 0:
            parts.append(body[buf_start:i])
            buf_start = i + 1
        i += 1
    parts.append(body[buf_start:])
    return parts


def strip_refs_html(s: str) -> str:
    t = html.unescape(str(s or ""))
    t = re.sub(r"(?is)<ref[^/>]*>.*?</ref>", " ", t)
    t = re.sub(r"(?is)<ref[^>]*/>", " ", t)
    t = re.sub(r"(?is)<small[^>]*>.*?</small>", " ", t)
    t = re.sub(r"(?is)<sup[^>]*>.*?</sup>", " ", t)
    t = re.sub(r"(?is)<br\s*/?>", " ", t)
    t = re.sub(r"<[^>]+>", " ", t)
    return t


def limpiar_equipo(val: str) -> str:
    t = strip_refs_html(val)

    # Resolver plantillas anidadas simples (2 pasadas)
    for _ in range(3):
        prev = t
        def repl_tpl(m: re.Match) -> str:
            parts = split_top_pipes(m.group(1))
            tname = norm_key(parts[0])
            args = [p.strip() for p in parts[1:]]
            if tname in DROP_TEMPLATES:
                return " "
            if tname in UNWRAP_TEMPLATES:
                return args[0] if args else " "
            if tname == "tooltip":
                return args[0] if args else " "
            if tname in COUNTRY_TEMPLATES:
                for a in args:
                    if "=" in a:
                        continue
                    code = a.upper().strip()
                    if code in FIFA_PAISES:
                        return FIFA_PAISES[code]
                    if len(a) >= 3:
                        return a
                return " "
            return " "
        t = re.sub(r"\{\{([^{}]*)\}\}", repl_tpl, t)
        if t == prev:
            break

    # Extraer destino de enlace wiki [[Destino|Display]] para evitar ambiguedad
    links_club: list[str] = []
    def repl_link(m: re.Match) -> str:
        inner = m.group(1)
        target, display = (inner.split("|", 1) if "|" in inner else (inner, inner))
        tl = target.strip().lower()
        if any(tl.startswith(pref) for pref in ("file:", "archivo:", "image:", "imagen:", "category:", "categoría:", "categoria:")):
            return " "
        if tl.endswith((".svg", ".png", ".jpg", ".jpeg")):
            return " "
        cand = target.split("#", 1)[0].strip()
        if cand:
            links_club.append(cand)
        return display.strip() or cand

    t_plain = re.sub(r"\[\[([^\[\]]+)\]\]", repl_link, t)

    # Si hay un solo enlace de club (despues de quitar banderas), usar el target canonico
    if len(links_club) == 1:
        name = links_club[0]
    else:
        name = t_plain

    name = name.replace("'''", "").replace("''", "")
    name = re.sub(r"\((?:f[uú]tbol|football|soccer|club|club de f[uú]tbol)\)", "", name, flags=re.I)
    name = re.sub(r"\((?:ARG|BRA|URU|COL|CHI|PAR|PER|ECU|BOL|VEN|MEX|ENG|ESP|ITA|GER|FRA|POR|NED|BEL|SCO)\)", "", name)
    name = re.sub(r"\s+", " ", name).strip(" \t\n-–—•|:,.")
    if len(name) < 2 or len(name) > 85:
        return ""
    if re.search(r"^(?:ganador|winner|por definir|tbd|local|visitante|por confirmar|llave|\d+)$", name, re.I):
        return ""
    return name


def parse_year_span(title: str) -> tuple[int | None, int | None]:
    m_span = re.search(r"\b((?:19|20)\d{2})\s*[-–—]\s*(\d{2,4})\b", title)
    if m_span:
        y1 = int(m_span.group(1))
        y2_s = m_span.group(2)
        y2 = int(y2_s) if len(y2_s) == 4 else int(str(y1)[:2] + y2_s)
        if y1 <= y2 <= y1 + 2:
            return y1, y2
    m_single = re.search(r"\b((?:19|20)\d{2})\b", title)
    if m_single:
        y = int(m_single.group(1))
        return y, y
    return None, None


MES_NUM_ES = {
    1: "enero", 2: "febrero", 3: "marzo", 4: "abril",
    5: "mayo", 6: "junio", 7: "julio", 8: "agosto",
    9: "septiembre", 10: "octubre", 11: "noviembre", 12: "diciembre",
}


def extraer_fecha(raw: str, y_span: tuple[int | None, int | None]) -> str | None:
    t = html.unescape(str(raw or ""))

    def repl_dt(m: re.Match) -> str:
        parts = [p.strip() for p in m.group(1).split("|")]
        tn = norm_key(parts[0])
        if tn == "fecha":
            pos = [p for p in parts[1:] if "=" not in p]
            if len(pos) >= 2 and pos[0].isdigit():
                dd = int(pos[0])
                mm_raw = pos[1].strip()
                mm = int(mm_raw) if mm_raw.isdigit() else MESES.get(norm_club(mm_raw), 0)
                yy_raw = pos[2].strip() if len(pos) >= 3 else ""
                if 1 <= mm <= 12 and 1 <= dd <= 31:
                    if yy_raw.isdigit() and 1970 <= int(yy_raw) <= 2027:
                        return f"{int(yy_raw):04d}-{mm:02d}-{dd:02d}"
                    return f"{dd} de {MES_NUM_ES[mm]}"
            if len(pos) >= 3:
                return f"{pos[0]} de {pos[1]} de {pos[2]}"
        if tn in ("startdate", "startdateandage", "dts", "fechadeinicio") and len(parts) >= 4:
            nums = [p for p in parts[1:] if p.isdigit()]
            if len(nums) >= 3:
                return f"{nums[0]}-{int(nums[1]):02d}-{int(nums[2]):02d}"
        if tn == "date" and len(parts) >= 2:
            return parts[1]
        return " "

    t = re.sub(r"\{\{([^{}]+)\}\}", repl_dt, t)
    t = strip_refs_html(t)
    t = re.sub(r"\[\[([^\]|]+)\|([^\]]+)\]\]", r"\2", t)
    t = re.sub(r"\[\[([^\]]+)\]\]", r"\1", t)
    t = t.replace("'" * 3, "").replace("'" * 2, "")
    t = t.replace("1.\u00ba", "1").replace("1\u00b0", "1").replace("\u00ba", "")
    t = re.sub(r"\s+", " ", t).strip()

    y1, y2 = y_span

    def mk_iso(y: int, m: int, d: int) -> str | None:
        if not (1970 <= y <= 2027 and 1 <= m <= 12 and 1 <= d <= 31):
            return None
        try:
            iso = datetime(y, m, d).strftime("%Y-%m-%d")
        except ValueError:
            return None
        return iso if iso <= MAX_FECHA_VALIDA else None

    def infer_year(m: int) -> int | None:
        if y1 is None:
            return None
        if y2 is None or y1 == y2:
            return y1
        return y1 if m >= 7 else y2

    # 1) YYYY-MM-DD
    mt = re.search(r"\b((?:19|20)\d{2})-(\d{1,2})-(\d{1,2})\b", t)
    if mt:
        return mk_iso(int(mt.group(1)), int(mt.group(2)), int(mt.group(3)))

    # 2) DD de mes de YYYY
    t_low = norm_club(t)
    mt = re.search(r"\b(\d{1,2})\s+(?:de\s+)?([a-z]+)\s+(?:de\s+|del\s+)?((?:19|20)\d{2})\b", t_low)
    if mt and mt.group(2) in MESES:
        return mk_iso(int(mt.group(3)), MESES[mt.group(2)], int(mt.group(1)))

    # 3) Month DD YYYY
    mt = re.search(r"\b([a-z]+)\s+(\d{1,2})\s+((?:19|20)\d{2})\b", t_low)
    if mt and mt.group(1) in MESES:
        return mk_iso(int(mt.group(3)), MESES[mt.group(1)], int(mt.group(2)))

    # 4) DD/MM/YYYY o DD-MM-YYYY
    mt = re.search(r"\b(\d{1,2})[/-](\d{1,2})[/-]((?:19|20)\d{2})\b", t)
    if mt:
        return mk_iso(int(mt.group(3)), int(mt.group(2)), int(mt.group(1)))

    # 5) Sin anio (inferido de la pagina)
    mt = re.search(r"\b(\d{1,2})\s+(?:de\s+)?([a-z]+)\b", t_low)
    if mt and mt.group(2) in MESES:
        yi = infer_year(MESES[mt.group(2)])
        if yi:
            return mk_iso(yi, MESES[mt.group(2)], int(mt.group(1)))

    mt = re.search(r"\b([a-z]+)\s+(\d{1,2})\b", t_low)
    if mt and mt.group(1) in MESES:
        yi = infer_year(MESES[mt.group(1)])
        if yi:
            return mk_iso(yi, MESES[mt.group(1)], int(mt.group(2)))

    return None



def validar_marcador_penales(p1: int, p2: int, estricto: bool) -> bool:
    if p1 == p2 or p1 < 0 or p2 < 0:
        return False
    mx, df = max(p1, p2), abs(p1 - p2)
    if mx <= 5:
        return (1 <= df <= 3) if estricto else (1 <= df <= 5)
    if mx <= 25:
        return df == 1
    return False


def limpiar_texto_score(raw: str) -> str:
    t = strip_refs_html(raw)
    t = re.sub(r"\{\{[^{}]*\}\}", " ", t)
    t = re.sub(r"\[\[([^\]|]+)\|([^\]]+)\]\]", r"\2", t)
    t = re.sub(r"\[\[([^\]]+)\]\]", r"\1", t)
    t = t.replace("'''", "").replace("''", "")
    t = t.replace("\u2013", "-").replace("\u2014", "-").replace("\u2212", "-").replace("\u2010", "-")
    return re.sub(r"\s+", " ", t).strip()


def contar_tanda_individual(raw_p1: str, raw_p2: str) -> tuple[int, int] | None:
    if not (raw_p1 and raw_p2):
        return None
    pat_g = re.compile(r"\{\{\s*(?:pengol|pengoal|penagol|penal\s*gol|penal\s*convertido|penal\s*anotado|gol\s*penal|penalti\s*\|\s*(?:gol|si|s\xed|ok|1))\b", re.I)
    pat_m = re.compile(r"\{\{\s*(?:penfallo|penmiss|penafallo|penal\s*fallado|penal\s*errado|penal\s*atajado|fallo\s*penal|penalti\s*\|\s*(?:fallo|no|x|0|atajado))\b", re.I)
    g1, m1 = len(pat_g.findall(raw_p1)), len(pat_m.findall(raw_p1))
    g2, m2 = len(pat_g.findall(raw_p2)), len(pat_m.findall(raw_p2))
    if (g1 + m1) >= 3 and (g2 + m2) >= 3 and validar_marcador_penales(g1, g2, estricto=False):
        return g1, g2
    return None


def extraer_penales_template(params: dict[str, str]) -> tuple[int, int] | None:
    # 1) Parametro explicito de marcador de penales
    for k, v in params.items():
        if k in K_PEN_SCORE and v.strip():
            sc = limpiar_texto_score(v)
            if len(sc) <= 40:
                m = re.search(r"(?:^|[\s(\[])(\d{1,2})\s*[-:]\s*(\d{1,2})(?=$|[\s)\].,;]|p\b|p\.|pen|tanda)", sc, re.I)
                if m:
                    p1, p2 = int(m.group(1)), int(m.group(2))
                    if validar_marcador_penales(p1, p2, estricto=False):
                        return p1, p2
            else:
                # si contiene texto largo, exigir etiqueta explicita
                m = re.search(r"(?:(\d{1,2})\s*[-:]\s*(\d{1,2})\s*(?:p\.|pen|tanda)|(?:p\.|pen\.?|penales|penaltis)\s*:?\s*(\d{1,2})\s*[-:]\s*(\d{1,2}))", sc, re.I)
                if m:
                    p1 = int(m.group(1) or m.group(3))
                    p2 = int(m.group(2) or m.group(4))
                    if validar_marcador_penales(p1, p2, estricto=True):
                        return p1, p2

    # 2) Conteo desde penalties1 / penalties2 (ej. {{pengoal}} vs {{penmiss}})
    p1_raw = next((params[k] for k in K_PEN1 if k in params and params[k].strip()), "")
    p2_raw = next((params[k] for k in K_PEN2 if k in params and params[k].strip()), "")
    ct = contar_tanda_individual(p1_raw, p2_raw)
    if ct is not None:
        return ct

    # 3) Dentro de score / resultado cuando trae etiqueta (4-2 p.) o (pen. 4-2)
    for k in K_SCORE:
        if k not in params or not params[k].strip():
            continue
        sc = limpiar_texto_score(params[k])
        for pat in (
            r"\(\s*(\d{1,2})\s*[-:]\s*(\d{1,2})\s*(?:p\.?|pen\.?|penales|penaltis|pso)\s*\)",
            r"\(\s*(?:p\.?|pen\.?|penales|penaltis|pso)\s*:?\s*(\d{1,2})\s*[-:]\s*(\d{1,2})\s*\)",
            r"(?:pen\.?|penales|penaltis|pso)\s*:?\s*(\d{1,2})\s*[-:]\s*(\d{1,2})\b",
        ):
            m = re.search(pat, sc, re.I)
            if m:
                p1, p2 = int(m.group(1)), int(m.group(2))
                if validar_marcador_penales(p1, p2, estricto=True):
                    return p1, p2

    return None


def extraer_subpaginas(wtxt: str, lang: str, seed_title: str, categoria: str) -> list[str]:
    y1, y2 = parse_year_span(seed_title)
    if y1 is None:
        return []
    yr_strs = {str(y1)}
    if y2 is not None:
        yr_strs.add(str(y2))
        yr_strs.add(f"{y1}-{str(y2)[-2:]}")
        yr_strs.add(f"{y1}–{str(y2)[-2:]}")

    cand_links: list[str] = []
    for m in re.finditer(r"\[\[([^\]|#]+)", wtxt):
        cand_links.append(m.group(1).strip())
    for m in re.finditer(r"\{\{\s*(?:AP|Main|See also|VT)\s*\|([^}|#]+)", wtxt, re.I):
        cand_links.append(m.group(1).strip())

    kws_cat = {
        "Copa Argentina": ("copa argentina",),
        "Torneos ARG": ("copa de la liga", "torneo apertura", "torneo clausura", "copa de la superliga", "supercopa", "trofeo de campeones"),
        "Libertadores": ("libertadores",),
        "Sudamericana": ("sudamericana",),
        "Champions League": ("champions league",),
        "Europa League": ("europa league",),
        "Conference League": ("conference league",),
        "EFL Cup": ("efl cup", "football league cup"),
        "FA Cup": ("fa cup",),
        "DFB-Pokal": ("dfb-pokal", "dfb pokal"),
        "Copa del Rey": ("copa del rey",),
        "Coppa Italia": ("coppa italia",),
        "Coupe de France": ("coupe de france",),
        "Copa do Brasil": ("copa do brasil",),
        "Selecciones": ("world cup", "copa america", "copa américa", "uefa euro", "africa cup of nations", "gold cup", "asian cup"),
        "Mundial de Clubes": ("club world cup",),
    }.get(categoria, ())

    es_ronda = ("octavos", "cuartos", "semifinal", "final", "fase", "treintaidosavos", "dieciseisavos", "eliminatoria", "resultados", "llave")
    en_ronda = ("knockout", "qualifying", "play-off", "playoff", "first round", "second round", "third round", "fourth round", "fifth round", "quarter-final", "semi-final", "round of", "final", "phase", "stage")

    out: list[str] = []
    vistos: set[str] = set()
    for ln in cand_links:
        if not ln or ln.lower() == seed_title.lower():
            continue
        low = ln.lower()
        if any(low.startswith(p) for p in ("file:", "archivo:", "image:", "imagen:", "category:", "categoría:", "categoria:", "template:", "plantilla:", "user:", "usuario:", "special:", "especial:", "help:", "ayuda:", "wikipedia:")):
            continue
        if any(ex in low for ex in EXCLUIR_SUBPAGE):
            continue
        if not any(ys in ln for ys in yr_strs):
            continue
        if kws_cat and not any(kw in low for kw in kws_cat):
            continue

        if lang == "es":
            ok = low.startswith("anexo:") or any(rw in low for rw in es_ronda)
        else:
            ok = any(rw in low for rw in en_ronda)
        if not ok:
            continue

        k = low.replace("_", " ")
        if k not in vistos:
            vistos.add(k)
            out.append(ln.replace("_", " "))
        if len(out) >= 12:
            break
    return out


def existe_cerca(idx_pair: dict[frozenset[str], set[str]], pair: frozenset[str], f_iso: str) -> bool:
    fechas = idx_pair.get(pair)
    if not fechas:
        return False
    if f_iso in fechas:
        return True
    try:
        dt = datetime.strptime(f_iso[:10], "%Y-%m-%d")
    except ValueError:
        return False
    return (
        (dt - timedelta(days=1)).strftime("%Y-%m-%d") in fechas
        or (dt + timedelta(days=1)).strftime("%Y-%m-%d") in fechas
    )


def registrar_cerca(idx_pair: dict[frozenset[str], set[str]], pair: frozenset[str], f_iso: str) -> None:
    idx_pair.setdefault(pair, set()).add(f_iso[:10])


def parsear_pagina(wtxt: str, title: str, lang: str, categoria: str) -> tuple[list[dict], dict[str, int]]:
    clean = pre_limpiar_wiki(wtxt)
    y_span = parse_year_span(title)
    hallados: list[dict] = []
    stats = {"tpl_partido": 0, "sin_fecha": 0, "sin_equipos": 0, "con_pen": 0}

    for body in iter_templates(clean):
        parts = split_top_pipes(body)
        if len(parts) < 4:
            continue
        tname = norm_key(parts[0])
        if "doc" in tname:
            continue

        params: dict[str, str] = {}
        for p in parts[1:]:
            if "=" not in p:
                continue
            k, v = p.split("=", 1)
            nk = norm_key(k)
            if nk:
                params[nk] = v.strip()

        has_t1 = any(k in params for k in K_TEAM1)
        has_t2 = any(k in params for k in K_TEAM2)
        if not (has_t1 and has_t2):
            continue

        is_known = tname in (
            "footballbox", "footballboxcollapsible", "footballbox2",
            "partidos", "partido", "fichadepartido", "fichadepartidodefutbol",
            "futbolpartido", "enfrentamiento", "partidodefutbol",
        )
        has_match_fields = any(k in params for k in (K_SCORE | K_PEN_SCORE | K_PEN1 | K_DATE))
        if not (is_known or has_match_fields):
            continue

        stats["tpl_partido"] += 1
        pen = extraer_penales_template(params)
        if pen is None:
            continue
        stats["con_pen"] += 1

        raw_t1 = next((params[k] for k in K_TEAM1 if k in params and params[k].strip()), "")
        raw_t2 = next((params[k] for k in K_TEAM2 if k in params and params[k].strip()), "")
        t1 = limpiar_equipo(raw_t1)
        t2 = limpiar_equipo(raw_t2)
        if not t1 or not t2 or norm_club(t1) == norm_club(t2):
            stats["sin_equipos"] += 1
            continue

        raw_dt = next((params[k] for k in K_DATE if k in params and params[k].strip()), "")
        f_iso = extraer_fecha(raw_dt, y_span)
        if not f_iso:
            stats["sin_fecha"] += 1
            continue

        p1, p2 = pen
        if p1 > p2:
            gan, per, mk = t1, t2, f"{p1}-{p2}"
        else:
            gan, per, mk = t2, t1, f"{p2}-{p1}"

        hallados.append({
            "fecha": f_iso,
            "torneo": categoria,
            "ganador": gan,
            "perdedor": per,
            "marcador": mk,
            "fuente": f"{lang}:{title}",
        })

    return hallados, stats


def canon_arg(nombre: str, mapa: dict[str, str], eq_canon: set[str]) -> tuple[str, bool]:
    n1 = mapa.get(norm_club(nombre))
    if n1 and n1 in eq_canon:
        return n1, True
    n2 = mapa.get(norm_eq(nombre))
    if n2 and n2 in eq_canon:
        return n2, True
    n3 = mapa.get("__nk__" + norm_key(nombre))
    if n3 and n3 in eq_canon:
        return n3, True
    return nombre, False



def _dt_ordinal(f_iso: str) -> int | None:
    try:
        return datetime.strptime(str(f_iso)[:10], "%Y-%m-%d").toordinal()
    except ValueError:
        return None


def _mismo_partido(a: dict, b: dict) -> bool:
    ag, ap = norm_key(a.get("ganador") or ""), norm_key(a.get("perdedor") or "")
    bg, bp = norm_key(b.get("ganador") or ""), norm_key(b.get("perdedor") or "")
    if ag and ap and {ag, ap} == {bg, bp}:
        return True
    mismo_lado = (ag and ag == bg) or (ap and ap == bp)
    if not mismo_lado:
        return False
    return (str(a.get("marcador") or "") == str(b.get("marcador") or "")) or (
        str(a.get("torneo") or "") == str(b.get("torneo") or "")
    )


def _calidad_tanda(r: dict, eq_canon: set[str]) -> tuple[int, int, int]:
    n_canon = (1 if r.get("ganador") in eq_canon else 0) + (1 if r.get("perdedor") in eq_canon else 0)
    en_pref = 1 if str(r.get("fuente") or "").startswith("en:") else 0
    return (n_canon, en_pref, -(len(str(r.get("ganador") or "")) + len(str(r.get("perdedor") or ""))))


def deduplicar_tandas(registros: list[dict], eq_canon: set[str]) -> list[dict]:
    ordenados = sorted(registros, key=lambda r: _calidad_tanda(r, eq_canon), reverse=True)
    por_ord: dict[int, list[dict]] = {}
    out: list[dict] = []
    for r in ordenados:
        od = _dt_ordinal(str(r.get("fecha") or ""))
        if od is None:
            continue
        dup = False
        for d in (od - 1, od, od + 1):
            for prev in por_ord.get(d, ()):
                if _mismo_partido(r, prev):
                    dup = True
                    break
            if dup:
                break
        if dup:
            continue
        por_ord.setdefault(od, []).append(r)
        out.append(r)
    return out


def fusionar_tandas_arg(tandas_arg: list[dict], mapa: dict[str, str], eq_canon: set[str]) -> tuple[int, int]:
    raw_doc: dict = {
        "_nota": "Tandas de penales reales de clubes argentinos (manuales + Wikipedia).",
        "tandas": [],
    }
    if P_OUT_JSON.exists():
        try:
            loaded = json.loads(P_OUT_JSON.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                raw_doc = loaded
                if not isinstance(raw_doc.get("tandas"), list):
                    raw_doc["tandas"] = []
        except Exception:
            pass

    previos: list[dict] = []
    for x in raw_doc["tandas"]:
        if not isinstance(x, dict):
            continue
        cg, _ = canon_arg(str(x.get("ganador") or ""), mapa, eq_canon)
        cp, _ = canon_arg(str(x.get("perdedor") or ""), mapa, eq_canon)
        previos.append({
            "fecha": str(x.get("fecha") or "")[:10],
            "torneo": str(x.get("torneo") or ""),
            "ganador": cg,
            "perdedor": cp,
            "marcador": str(x.get("marcador") or ""),
            "fuente": "",
        })

    prev_limpios = deduplicar_tandas(previos, eq_canon)
    eliminados_prev = len(previos) - len(prev_limpios)
    combinados = deduplicar_tandas(prev_limpios + list(tandas_arg), eq_canon)
    nuevas = max(0, len(combinados) - len(prev_limpios))

    lista_out = [
        {
            "fecha": r["fecha"],
            "torneo": r["torneo"],
            "ganador": r["ganador"],
            "perdedor": r["perdedor"],
            "marcador": r["marcador"],
        }
        for r in combinados
    ]
    lista_out.sort(key=lambda x: (x["fecha"], x["ganador"].lower()))
    raw_doc["tandas"] = lista_out
    P_OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    tmp = P_OUT_JSON.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(raw_doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(P_OUT_JSON)
    print(f"  [LIMPIEZA JSON] previos={len(previos)} | dup_eliminados={eliminados_prev} | nuevas={nuevas} | total={len(lista_out)}")
    return nuevas, len(lista_out)



def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    parser = argparse.ArgumentParser(description="Extrae cientos/miles de tandas de penales desde Wikipedia (ES + EN).")
    parser.add_argument("--modo", choices=("full", "arg"), default="full", help="'full' (ARG+CONMEBOL+Global) o 'arg' (solo ARG+CONMEBOL)")
    parser.add_argument("--max-paginas", type=int, default=950, help="Limite maximo de paginas a procesar")
    parser.add_argument("--solo-cache", action="store_true", help="Re-parsea solo desde data/wiki_penales_cache sin red")
    args = parser.parse_args()

    mapa, eq_canon = cargar_mapa_canon()
    seeds = construir_semillas(args.modo)

    cola_es = deque((t, cat, 0) for lg, t, cat in seeds if lg == "es")
    cola_en = deque((t, cat, 0) for lg, t, cat in seeds if lg == "en")
    visitados: set[tuple[str, str]] = set()

    tot_stats = Counter()
    por_cat = Counter()
    tandas_dedup: dict[tuple[str, frozenset[str]], dict] = {}
    idx_dedup: dict[frozenset[str], set[str]] = {}
    por_lang = Counter()
    paginas_ok = 0
    paginas_miss = 0
    paginas_proc = 0

    for lang, cola in (("es", cola_es), ("en", cola_en)):
        while cola and paginas_proc < args.max_paginas:
            lote: list[tuple[str, str, int]] = []
            while cola and len(lote) < BATCH_SIZE and (paginas_proc + len(lote)) < args.max_paginas:
                t, cat, depth = cola.popleft()
                k = (lang, t.lower().replace("_", " "))
                if k in visitados:
                    continue
                visitados.add(k)
                lote.append((t, cat, depth))
            if not lote:
                break

            titulos = [t for t, _, _ in lote]
            if args.solo_cache:
                resp = {t: (leer_cache(lang, t) or {"missing": True, "wikitext": "", "title": t}) for t in titulos}
            else:
                resp = fetch_batch(lang, titulos)

            for req_t, cat, depth in lote:
                paginas_proc += 1
                rec = resp.get(req_t)
                if not rec or rec.get("missing") or not rec.get("wikitext"):
                    paginas_miss += 1
                    continue
                paginas_ok += 1
                real_t = str(rec.get("title") or req_t)
                wtxt = str(rec.get("wikitext") or "")

                visitados.add((lang, real_t.lower().replace("_", " ")))

                found, st = parsear_pagina(wtxt, real_t, lang, cat)
                for sk, sv in st.items():
                    tot_stats[sk] += sv

                for r in found:
                    cg, ok_g = canon_arg(r["ganador"], mapa, eq_canon)
                    cp, ok_p = canon_arg(r["perdedor"], mapa, eq_canon)
                    es_arg = ok_g or ok_p
                    firma = (len(tandas_dedup), frozenset())
                    rec_out = {
                        "fecha": r["fecha"],
                        "torneo": r["torneo"],
                        "ganador": cg,
                        "perdedor": cp,
                        "marcador": r["marcador"],
                        "fuente": r["fuente"],
                        "es_arg": "1" if es_arg else "0",
                    }
                    tandas_dedup[firma] = rec_out
                    por_cat[r["torneo"]] += 1
                    por_lang[lang] += 1

                if depth == 0:
                    subs = extraer_subpaginas(wtxt, lang, real_t, cat)
                    for stitle in subs:
                        sk = (lang, stitle.lower().replace("_", " "))
                        if sk not in visitados:
                            cola.append((stitle, cat, 1))

            if paginas_proc % 80 < BATCH_SIZE:
                print(
                    f"[PROGRESO] lang={lang} | paginas={paginas_proc} (ok={paginas_ok}, miss={paginas_miss}) "
                    f"| tandas_unicas={len(tandas_dedup)}"
                )

    brutas_n = len(tandas_dedup)
    todas = deduplicar_tandas(list(tandas_dedup.values()), eq_canon)
    todas.sort(key=lambda x: (x["fecha"], x["torneo"], x["ganador"].lower()))
    por_cat = Counter(r["torneo"] for r in todas)
    por_lang = Counter(r["fuente"].split(":", 1)[0] for r in todas)
    print(f"  [DEDUP] brutas={brutas_n} -> unicas={len(todas)} (duplicados ES/EN eliminados={brutas_n - len(todas)})")
    if not todas:
        print("[WIKI] No se extrajeron tandas. Revisa red o el cache.")
        sys.exit(1)

    P_OUT_CSV.parent.mkdir(parents=True, exist_ok=True)
    tmp_csv = P_OUT_CSV.with_suffix(".csv.tmp")
    with tmp_csv.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["fecha", "torneo", "ganador", "perdedor", "marcador", "fuente", "es_arg"])
        w.writeheader()
        w.writerows(todas)
    tmp_csv.replace(P_OUT_CSV)

    tandas_arg = [x for x in todas if x["es_arg"] == "1"]
    nuevas_arg, total_arg_json = fusionar_tandas_arg(tandas_arg, mapa, eq_canon)

    print(f"\n=== RESUMEN EXTRACCION WIKIPEDIA ({args.modo}) ===")
    print(f"  Paginas proc={paginas_proc} (con contenido={paginas_ok}, sin pagina/cache={paginas_miss})")
    print(
        f"  Plantillas partido={tot_stats['tpl_partido']} | con penales={tot_stats['con_pen']} "
        f"| desc. sin fecha={tot_stats['sin_fecha']} | desc. sin equipo={tot_stats['sin_equipos']}"
    )
    print(f"  Tandas UNICAS totales -> {P_OUT_CSV}: {len(todas)} ({todas[0]['fecha']} -> {todas[-1]['fecha']})")
    print(f"  Tandas con clubes ARG -> nuevas={nuevas_arg} | total en {P_OUT_JSON.name}={total_arg_json}")
    print("  Por idioma: ES=%d | EN=%d" % (por_lang["es"], por_lang["en"]))
    print("\n  Por competencia:")
    for cat, cnt in por_cat.most_common():
        print(f"    - {cat:<20} {cnt}")

    if tandas_arg:
        cnt_arg = Counter()
        w_arg = Counter()
        l_arg = Counter()
        for r in tandas_arg:
            if r["ganador"] in eq_canon:
                cnt_arg[r["ganador"]] += 1
                w_arg[r["ganador"]] += 1
            if r["perdedor"] in eq_canon:
                cnt_arg[r["perdedor"]] += 1
                l_arg[r["perdedor"]] += 1
        print("\n  Clubes clave:")
        for clv in ("Boca Juniors", "River Plate", "Racing Club", "Independiente", "San Lorenzo", "Huracan", "Rosario Central", "Newells Old Boys"):
            tot_c = cnt_arg[clv]
            gv, pd_ = w_arg[clv], l_arg[clv]
            print(f"    - {clv:<22} {gv:>2}G - {pd_:>2}P ({100*gv/max(1,tot_c):5.1f}% | n={tot_c})")
        print("\n  Top 15 clubes ARG por tandas encontradas:")
        for club, tot in cnt_arg.most_common(15):
            gv, pd_ = w_arg[club], l_arg[club]
            print(f"    - {club:<22} {gv:>2}G - {pd_:>2}P ({100*gv/max(1,tot):5.1f}% | n={tot})")


if __name__ == "__main__":
    main()