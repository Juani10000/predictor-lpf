from __future__ import annotations

import argparse
import hashlib
import io
import json
import re
import time
import unicodedata
from pathlib import Path
from urllib.parse import unquote

import requests
from bs4 import BeautifulSoup
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
CACHE_PATH = ROOT / "data" / "cache_escudos_juego.json"
OUT_JSON = ROOT / "web" / "escudos_juego.json"
OUT_IMG_DIR = ROOT / "web" / "assets" / "escudos_juego"
API_URL = "https://es.wikipedia.org/w/api.php"

HEADERS = {
    "User-Agent": "PredictorLPF-EscudosGame/1.1 (proyecto web educativo GitHub Pages; Python requests)"
}

DIVISIONES = [
    {
        "id": "primera",
        "nombre": "Primera División",
        "nivel": 1,
        "candidatos": [
            "Campeonato de Primera División 2026 (Argentina)",
            "Campeonato de Primera División 2025 (Argentina)",
            "Primera División de Argentina",
        ],
        "busqueda": "Campeonato de Primera División Argentina 2026",
    },
    {
        "id": "primera_nacional",
        "nombre": "Primera Nacional",
        "nivel": 2,
        "candidatos": [
            "Campeonato de Primera Nacional 2026",
            "Campeonato de Primera Nacional 2025",
            "Primera Nacional",
        ],
        "busqueda": "Campeonato de Primera Nacional 2026",
    },
    {
        "id": "primera_b",
        "nombre": "Primera B Metropolitana",
        "nivel": 3,
        "candidatos": [
            "Campeonato de Primera B 2026 (Argentina)",
            "Campeonato de Primera B 2025 (Argentina)",
            "Primera B (Argentina)",
        ],
        "busqueda": "Campeonato de Primera B 2026 Argentina",
    },
    {
        "id": "federal_a",
        "nombre": "Torneo Federal A",
        "nivel": 3,
        "candidatos": [
            "Torneo Federal A 2026",
            "Torneo Federal A 2025",
            "Torneo Federal A",
        ],
        "busqueda": "Torneo Federal A 2026",
    },
    {
        "id": "primera_c",
        "nombre": "Primera C",
        "nivel": 4,
        "candidatos": [
            "Campeonato de Primera C 2026 (Argentina)",
            "Campeonato de Primera C 2025 (Argentina)",
            "Primera C (Argentina)",
        ],
        "busqueda": "Campeonato de Primera C 2026 Argentina",
    },
]

EXCLUIR_TITULO = (
    "archivo:", "file:", "anexo:", "categoría:", "categoria:", "estadio ",
    "provincia ", "partido de ", "departamento ", "ciudad de ", "municipio ",
    "bandera ", "liga ", "campeonato ", "torneo ", "copa ", "primera ",
    "segunda ", "tercera ", "cuarta ", "afa", "asociación del fútbol",
)

BUENAS_IMG = ("escudo", "logo", "crest", "badge", "emblema", "shield", "insignia")

EXCLUIR_IMG_SIEMPRE = (
    "flag", "bandera", "kit_", "uniforme", "camiseta", "jersey", "mapa", "map_",
    "location", "localiz", "commons-logo", "edit-clear", "ambox", "icon",
    "arrow", "increase", "decrease", "steady", "soccer_field", "football_pitch",
    "disambig", "star", "medal", "trophy", "copa_", "estadio", "stadium",
    "catedral", "iglesia", "municipalidad", "plaza_", "plaza ", "monumento",
    "aeropuerto", "panoram", "fachada", "paisaje", "tribuna", "hinchada",
    "plantel", "cancha", "entrena", "gol_", "partido_", "banderazo", "basilica",
    "capilla", "ayuntamiento", "cabildo", "casa_de_gobierno", "intendencia",
)

EXCLUIR_IMG_SI_NO_ESCUDO = (
    "vista", "calle", "avenida", "parque", "cerro", "sierra", "puerto",
    "ciudad", "centro", "edificio", "palacio", "estacion", "foto", "entrada",
    "frente", "plaza", "paseo", "costanera", "plazoleta", "cruz", "torre",
)


def norm(txt: str) -> str:
    s = unicodedata.normalize("NFKD", txt or "")
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", s).strip().lower()


def limpiar_texto(txt: str) -> str:
    s = re.sub(r"\[[^\]]*\]", "", txt or "")
    s = re.sub(r"\s+", " ", s).strip(" ,.;:-–—")
    return s


def es_img_excluida(archivo: str) -> bool:
    if not archivo:
        return True
    arch_n = norm(archivo)
    if any(bad in arch_n for bad in EXCLUIR_IMG_SIEMPRE):
        return True
    tiene_buena = any(g in arch_n for g in BUENAS_IMG)
    if not tiene_buena and any(bad in arch_n for bad in EXCLUIR_IMG_SI_NO_ESCUDO):
        return True
    return False


def http_get_json(session: requests.Session, params: dict, intentos: int = 4) -> dict | None:
    for i in range(intentos):
        try:
            r = session.get(API_URL, params=params, headers=HEADERS, timeout=25)
            if r.status_code == 429:
                espera = int(r.headers.get("Retry-After", "0") or 0) or (4 * (i + 1))
                print(f"    [429] Wikimedia pidio esperar {espera}s...")
                time.sleep(espera)
                continue
            if r.status_code >= 500:
                time.sleep(2 * (i + 1))
                continue
            r.raise_for_status()
            return r.json()
        except Exception as exc:
            if i == intentos - 1:
                print(f"    [ERROR API] {exc}")
                return None
            time.sleep(2 * (i + 1))
    return None


def descargar_bytes(session: requests.Session, url: str, intentos: int = 4) -> bytes | None:
    if url.startswith("//"):
        url = "https:" + url
    for i in range(intentos):
        try:
            r = session.get(url, headers=HEADERS, timeout=25)
            if r.status_code == 429:
                espera = int(r.headers.get("Retry-After", "0") or 0) or (5 * (i + 1))
                print(f"    [429 img] esperando {espera}s...")
                time.sleep(espera)
                continue
            if r.status_code == 404:
                return None
            if r.status_code >= 500:
                time.sleep(2 * (i + 1))
                continue
            r.raise_for_status()
            return r.content
        except Exception as exc:
            if i == intentos - 1:
                print(f"    [ERROR IMG] {url[:60]} -> {exc}")
                return None
            time.sleep(2 * (i + 1))
    return None


def parsear_html(session: requests.Session, titulo: str, section: str | None = None) -> tuple[str | None, str | None]:
    params = {
        "action": "parse",
        "page": titulo,
        "prop": "text",
        "redirects": 1,
        "format": "json",
    }
    if section is not None:
        params["section"] = section
    data = http_get_json(session, params)
    if not data or "error" in data or "parse" not in data:
        return None, None
    p = data["parse"]
    return p.get("title", titulo), p.get("text", {}).get("*", "")


def buscar_titulo_wiki(session: requests.Session, query: str) -> str | None:
    data = http_get_json(
        session,
        {"action": "query", "list": "search", "srsearch": query, "srlimit": 3, "format": "json"},
    )
    if not data:
        return None
    hits = data.get("query", {}).get("search", [])
    return hits[0]["title"] if hits else None


def link_es_club(href: str, texto: str) -> bool:
    if not href.startswith("/wiki/") or not texto or len(texto) < 2:
        return False
    if href.startswith("/wiki/#"):
        return False
    titulo_n = norm(unquote(href.split("/wiki/", 1)[1]))
    txt_n = norm(texto)
    if any(titulo_n.startswith(p) for p in EXCLUIR_TITULO):
        return False
    if txt_n in (
        "ciudad", "localidad", "provincia", "estadio", "equipo", "club", "sede",
        "buenos aires", "cordoba", "rosario", "mendoza", "tucuman", "salta",
        "santa fe", "la plata", "mar del plata", "tandil", "bahia blanca",
    ):
        return False
    return True


def tabla_a_matriz(tabla) -> list[list]:
    """Convierte una tabla HTML a grilla 2D expandiendo rowspan y colspan."""
    filas_tr = [tr for tr in tabla.find_all("tr") if tr.find_parent("table") is tabla]
    matriz: list[list] = []
    ocupados: dict[tuple[int, int], object] = {}

    for r_idx, tr in enumerate(filas_tr):
        fila = []
        c_idx = 0
        celdas = tr.find_all(["th", "td"], recursive=False)
        for celda in celdas:
            while (r_idx, c_idx) in ocupados:
                fila.append(ocupados[(r_idx, c_idx)])
                c_idx += 1
            try:
                rs = int(celda.get("rowspan", 1) or 1)
            except (TypeError, ValueError):
                rs = 1
            try:
                cs = int(celda.get("colspan", 1) or 1)
            except (TypeError, ValueError):
                cs = 1
            rs = max(1, min(rs, 200))
            cs = max(1, min(cs, 30))
            for dr in range(rs):
                for dc in range(cs):
                    if dr == 0:
                        fila.append(celda)
                    else:
                        ocupados[(r_idx + dr, c_idx + dc)] = celda
            c_idx += cs
        while (r_idx, c_idx) in ocupados:
            fila.append(ocupados[(r_idx, c_idx)])
            c_idx += 1
        matriz.append(fila)
    return matriz


def extraer_clubes_de_html(html_text: str) -> list[dict]:
    soup = BeautifulSoup(html_text, "html.parser")
    clubes: dict[str, dict] = {}

    tablas_candidatas = []
    for h in soup.find_all(["h2", "h3", "h4"]):
        ht = norm(h.get_text(" ", strip=True))
        if not any(k in ht for k in ("equipos participantes", "clubes participantes", "participantes")):
            continue
        if "distribuci" in ht:
            continue
        nivel_h = int(h.name[1])
        nodo = h.parent if (h.parent and "mw-heading" in (h.parent.get("class") or [])) else h
        for sib in nodo.find_next_siblings():
            tag_h = sib if sib.name in ("h2", "h3", "h4") else sib.find(["h2", "h3", "h4"]) if "mw-heading" in (sib.get("class") or []) else None
            if tag_h and int(tag_h.name[1]) <= nivel_h:
                break
            if sib.name == "table" and "wikitable" in (sib.get("class") or []):
                tablas_candidatas.append(sib)
            elif sib.name == "div":
                for t in sib.find_all("table", class_="wikitable"):
                    tablas_candidatas.append(t)

    if not tablas_candidatas:
        for t in soup.find_all("table", class_="wikitable"):
            headers = " ".join(norm(th.get_text(" ", strip=True)) for th in t.find_all("th")[:12])
            if ("equipo" in headers or "club" in headers) and any(k in headers for k in ("ciudad", "localidad", "estadio", "provincia")):
                tablas_candidatas.append(t)

    for tabla in tablas_candidatas:
        matriz = tabla_a_matriz(tabla)
        if len(matriz) < 2:
            continue

        # Buscar la fila de encabezados real en las primeras 2 filas
        header_idx = None
        encabezados: list[str] = []
        for r_i in range(min(2, len(matriz))):
            cand_h = [norm(c.get_text(" ", strip=True)) for c in matriz[r_i]]
            if any(("equipo" in h or "club" in h) for h in cand_h) and len(cand_h) >= 2:
                header_idx = r_i
                encabezados = cand_h
                break
        if header_idx is None:
            continue

        head_join = " ".join(encabezados)
        # Saltar tablas de distribucion geografica, ascensos/descensos o cantidades
        if any(p in head_join for p in ("cant.", "cantidad", "n.º", "n°", "distribuci", "ascendidos", "descendidos", "sale", "entra", "promedio")):
            continue
        if not any(k in head_join for k in ("ciudad", "localidad", "estadio", "sede", "ubicacion", "provincia", "partido", "capacidad", "region", "liga")):
            continue

        # Columnas que coincidan con "equipo" o "club" (evitar "equipos" de tablas resumen)
        eq_cols = [i for i, h in enumerate(encabezados) if h in ("equipo", "club", "equipos", "clubes") or "equipo" in h or "club" in h]
        if not eq_cols:
            continue
        idx_eq = eq_cols[0]
        eq_span = len(eq_cols)

        idx_ciu = next((i for i, h in enumerate(encabezados) if any(k in h for k in ("ciudad", "localidad", "sede", "ubicacion"))), None)
        idx_prov = next((i for i, h in enumerate(encabezados) if any(k in h for k in ("provincia", "distrito"))), None)

        for fila in matriz[header_idx + 1:]:
            if len(fila) <= idx_eq:
                continue
            celda_eq = fila[idx_eq]
            try:
                cs_eq = int(celda_eq.get("colspan", 1) or 1)
            except (TypeError, ValueError):
                cs_eq = 1
            # Saltar filas separadoras tipo "Zona A" / "Interior"
            if cs_eq >= 3:
                continue

            enlace = None
            for col_i in range(idx_eq, min(len(fila), idx_eq + max(1, eq_span))):
                celda_cand = fila[col_i]
                for a in celda_cand.find_all("a", href=True):
                    txt = limpiar_texto(a.get_text(" ", strip=True))
                    if link_es_club(a["href"], txt):
                        enlace = a
                        break
                if enlace:
                    break
            if not enlace:
                continue

            titulo_wiki = unquote(enlace["href"].split("/wiki/", 1)[1].split("#", 1)[0]).replace("_", " ")
            nombre = limpiar_texto(enlace.get_text(" ", strip=True))
            ciudad = limpiar_texto(fila[idx_ciu].get_text(" ", strip=True)) if (idx_ciu is not None and len(fila) > idx_ciu and fila[idx_ciu] is not celda_eq) else ""
            provincia = limpiar_texto(fila[idx_prov].get_text(" ", strip=True)) if (idx_prov is not None and len(fila) > idx_prov and fila[idx_prov] is not celda_eq) else ""

            clave = norm(titulo_wiki)
            if clave not in clubes:
                clubes[clave] = {
                    "titulo_wiki": titulo_wiki,
                    "nombre": nombre,
                    "ciudad": ciudad,
                    "provincia": provincia,
                }

    return list(clubes.values())


def clasificar_extracto_club(titulo: str, extracto: str) -> tuple[bool, str]:
    t_n = norm(titulo)
    e_n = norm(extracto)
    if not e_n:
        return True, "sin extracto"

    primera = e_n.split(". ", 1)[0][:280]
    patrones_no_club = (
        r"\bes una ciudad\b",
        r"\bes una localidad\b",
        r"\bes un partido\b",
        r"\bes un municipio\b",
        r"\bes un departamento\b",
        r"\bes una provincia\b",
        r"\bes un barrio\b",
        r"\bes un pueblo\b",
        r"\bes una comuna\b",
        r"\bes la capital\b",
        r"\bes la cabecera\b",
        r"\bes un distrito\b",
        r"\bes un estadio\b",
        r"\bes un campo de juego\b",
        r"\bes una villa\b",
        r"\bes una aglomeracion\b",
        r"\bes un conglomerado\b",
        r"\bes un paraje\b",
        r"\bes una region\b",
        r"\bes una subdivision\b",
        r"\bes un area\b",
    )
    for pat in patrones_no_club:
        if re.search(pat, primera):
            return False, f"pagina geografica/no-club ({pat.strip(chr(92) + 'b')})"

    patrones_club = (
        "club", "institucion", "entidad deportiva", "asociacion", "sociedad de fomento",
        "equipo", "futbol", "atletico", "deportivo", "polideportivo", "mutual",
    )
    if any(p in primera for p in patrones_club) or any(p in t_n for p in ("club", "atletico", "deportivo", "f.c.", "fc")):
        return True, "ok"

    if any(p in e_n for p in ("futbol", "afa", "primera division", "primera nacional", "primera b", "primera c", "federal a")):
        return True, "ok (extracto)"
    return False, "extracto sin mencion a club/futbol"


def verificar_clubes_wikipedia(session: requests.Session, titulos: list[str], verif_cache: dict) -> dict[str, dict]:
    faltantes = list(dict.fromkeys(t for t in titulos if t not in verif_cache))
    for i in range(0, len(faltantes), 20):
        lote = faltantes[i:i + 20]
        data = http_get_json(
            session,
            {
                "action": "query",
                "titles": "|".join(lote),
                "prop": "extracts",
                "exintro": 1,
                "explaintext": 1,
                "exsentences": 2,
                "exlimit": 20,
                "redirects": 1,
                "format": "json",
            },
        )
        if not data:
            continue
        q = data.get("query", {})
        norm_map = {n["from"]: n["to"] for n in q.get("normalized", [])}
        redir_map = {r["from"]: r["to"] for r in q.get("redirects", [])}

        def resolver(t: str) -> str:
            vistos = set()
            while t not in vistos:
                vistos.add(t)
                if t in norm_map:
                    t = norm_map[t]
                elif t in redir_map:
                    t = redir_map[t]
                else:
                    break
            return t

        por_titulo = {}
        for page in q.get("pages", {}).values():
            if page.get("title"):
                por_titulo[page["title"]] = page

        for orig in lote:
            res_t = resolver(orig)
            page = por_titulo.get(res_t)
            if not page or "missing" in page:
                verif_cache[orig] = {"es_club": False, "motivo": "pagina inexistente"}
                continue
            extracto = page.get("extract", "") or ""
            es_club, motivo = clasificar_extracto_club(res_t, extracto)
            verif_cache[orig] = {"es_club": es_club, "motivo": motivo, "titulo_resuelto": res_t}
        time.sleep(0.4)
    return verif_cache


def limpiar_apodo(apodo_raw: str, nombre_club: str) -> str:
    if not apodo_raw:
        return ""
    partes = [limpiar_texto(p) for p in re.split(r"[,;/]", apodo_raw) if limpiar_texto(p)]
    stop = {"club", "atletico", "social", "deportivo", "futbol", "argentino", "san", "santa", "los", "las", "del"}
    tokens_club = {t for t in re.findall(r"[a-z]+", norm(nombre_club)) if len(t) >= 4 and t not in stop}
    seguros = []
    for p in partes:
        pn = norm(p)
        if len(p) < 3 or len(p) > 40:
            continue
        if any(tok in pn for tok in tokens_club):
            continue
        seguros.append(p)
        if len(seguros) == 2:
            break
    return ", ".join(seguros)


def extraer_infobox(html_text: str, nombre_club: str) -> dict:
    soup = BeautifulSoup(html_text, "html.parser")
    info = {"archivo_img": "", "fundacion": "", "apodo": "", "ubicacion": ""}
    infobox = soup.find("table", class_=lambda c: c and "infobox" in c)
    if not infobox:
        return info

    for tr in infobox.find_all("tr"):
        th = tr.find("th")
        td = tr.find("td")
        if not th or not td:
            continue
        lbl = norm(th.get_text(" ", strip=True))
        val = limpiar_texto(td.get_text(", ", strip=True))
        if not info["fundacion"] and "fundaci" in lbl:
            m = re.search(r"\b(1[89]\d{2}|20[0-2]\d)\b", val)
            if m:
                info["fundacion"] = m.group(1)
        elif not info["apodo"] and "apodo" in lbl:
            info["apodo"] = limpiar_apodo(val, nombre_club)
        elif not info["ubicacion"] and any(k in lbl for k in ("ubicacion", "localidad", "sede", "ciudad")):
            info["ubicacion"] = val.split(",")[0].strip()[:45]

    mejor_score = -999
    mejor_archivo = ""
    filas = infobox.find_all("tr")
    for idx, tr in enumerate(filas):
        for img in tr.find_all("img"):
            parent_a = img.find_parent("a", href=True)
            if not parent_a:
                continue
            href = parent_a["href"]
            if "/wiki/Archivo:" not in href and "/wiki/File:" not in href:
                continue
            archivo = unquote(href.split("/wiki/", 1)[1].split("#", 1)[0])
            if es_img_excluida(archivo):
                continue
            arch_n = norm(archivo)
            w = img.get("width")
            h = img.get("height")
            try:
                if (w and int(w) < 40) or (h and int(h) < 40):
                    continue
            except ValueError:
                pass

            score = 0
            if idx <= 3:
                score += 8
            elif idx <= 6:
                score += 3
            if any(good in arch_n for good in BUENAS_IMG):
                score += 14
            if arch_n.endswith(".svg"):
                score += 5
            elif arch_n.endswith(".png"):
                score += 3
            elif arch_n.endswith(".jpg") or arch_n.endswith(".jpeg"):
                score -= 6
            if idx <= 1:
                score += 4
            if score > mejor_score:
                mejor_score = score
                mejor_archivo = archivo

    if mejor_score >= 0:
        info["archivo_img"] = mejor_archivo
    return info


def obtener_urls_imageinfo(session: requests.Session, archivos: list[str]) -> dict[str, dict]:
    resultado: dict[str, dict] = {}
    unicos = list(dict.fromkeys(a for a in archivos if a))
    for i in range(0, len(unicos), 25):
        lote = unicos[i:i + 25]
        data = http_get_json(
            session,
            {
                "action": "query",
                "titles": "|".join(lote),
                "prop": "imageinfo",
                "iiprop": "url|size|mime",
                "iiurlwidth": 180,
                "redirects": 1,
                "format": "json",
            },
        )
        if not data:
            continue
        q = data.get("query", {})
        norm_map = {n["from"]: n["to"] for n in q.get("normalized", [])}
        redir_map = {r["from"]: r["to"] for r in q.get("redirects", [])}

        def resolver(t: str) -> str:
            vistos = set()
            while t not in vistos:
                vistos.add(t)
                if t in norm_map:
                    t = norm_map[t]
                elif t in redir_map:
                    t = redir_map[t]
                else:
                    break
            return t

        por_titulo = {}
        for page in q.get("pages", {}).values():
            ii = page.get("imageinfo")
            if ii and page.get("title"):
                por_titulo[page["title"]] = ii[0]

        for orig in lote:
            res_t = resolver(orig)
            if res_t in por_titulo:
                resultado[orig] = por_titulo[res_t]
        time.sleep(0.5)
    return resultado


def guardar_escudo_optimizado(data: bytes, slug_hash: str, es_svg_puro: bool) -> tuple[str, bool, float]:
    if es_svg_puro:
        nombre_archivo = f"{slug_hash}.svg"
        (OUT_IMG_DIR / nombre_archivo).write_bytes(data)
        return nombre_archivo, True, 1.0

    img = Image.open(io.BytesIO(data)).convert("RGBA")
    w, h = img.size
    ratio_wh = round(w / max(1, h), 2)
    alpha = img.getchannel("A")
    esquinas = [
        alpha.getpixel((0, 0)),
        alpha.getpixel((w - 1, 0)),
        alpha.getpixel((0, h - 1)),
        alpha.getpixel((w - 1, h - 1)),
    ]
    hist = alpha.histogram()
    ratio_transp = sum(hist[:230]) / max(1, w * h)
    tiene_transp = (sum(1 for e in esquinas if e < 200) >= 3) and (ratio_transp >= 0.08)

    img.thumbnail((180, 180), Image.Resampling.LANCZOS)
    nombre_archivo = f"{slug_hash}.webp"
    img.save(OUT_IMG_DIR / nombre_archivo, format="WEBP", quality=84, method=4)
    return nombre_archivo, tiene_transp, ratio_wh


def cargar_cache() -> dict:
    if CACHE_PATH.exists():
        try:
            return json.loads(CACHE_PATH.read_text(encoding="utf-8"))
        except Exception:
            return {}
    return {}


def guardar_cache(cache: dict) -> None:
    CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
    CACHE_PATH.write_text(json.dumps(cache, ensure_ascii=False, indent=2), encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="Descargar escudos de 1ra a 4ta division argentina.")
    parser.add_argument("--delay", type=float, default=0.55, help="Pausa entre requests nuevos.")
    parser.add_argument("--rehacer-imgs", action="store_true", help="Vuelve a descargar imagenes aunque existan.")
    args = parser.parse_args()

    OUT_IMG_DIR.mkdir(parents=True, exist_ok=True)
    anteriores = []
    if OUT_JSON.exists():
        try:
            anteriores = [c.get("nombre", "") for c in json.loads(OUT_JSON.read_text(encoding="utf-8")).get("clubes", [])]
        except Exception:
            anteriores = []

    session = requests.Session()
    cache = cargar_cache()
    info_clubes_cache = cache.setdefault("clubes", {})
    imgs_cache = cache.setdefault("imagenes", {})
    verif_cache = cache.setdefault("verificacion_club", {})
    locales_cache = cache.setdefault("archivos_locales", {})

    print("=== 1) Detectando clubes por division en Wikipedia (con rowspan/colspan) ===")
    clubes_unicos: dict[str, dict] = {}
    resumen_div = []

    for div in DIVISIONES:
        encontrados = []
        pagina_usada = ""
        for cand in div["candidatos"]:
            titulo_real, html = parsear_html(session, cand)
            time.sleep(args.delay)
            if not html:
                continue
            lista = extraer_clubes_de_html(html)
            if len(lista) >= 8:
                encontrados = lista
                pagina_usada = titulo_real or cand
                break
        if not encontrados:
            hit = buscar_titulo_wiki(session, div["busqueda"])
            if hit:
                titulo_real, html = parsear_html(session, hit)
                time.sleep(args.delay)
                if html:
                    lista = extraer_clubes_de_html(html)
                    if len(lista) >= 8:
                        encontrados = lista
                        pagina_usada = titulo_real or hit

        print(f"  {div['nombre']}: {len(encontrados)} entradas ({pagina_usada or 'NO ENCONTRADA'})")
        resumen_div.append((div["nombre"], len(encontrados), pagina_usada))

        for c in encontrados:
            k = norm(c["titulo_wiki"])
            if k not in clubes_unicos:
                clubes_unicos[k] = {
                    **c,
                    "division": div["nombre"],
                    "division_id": div["id"],
                    "nivel": div["nivel"],
                }

    lista_bruta = list(clubes_unicos.values())
    print(f"\nTotal entradas unicas detectadas: {len(lista_bruta)}")

    print("\n=== 2) Verificando que cada pagina sea un club de futbol ===")
    verificar_clubes_wikipedia(session, [c["titulo_wiki"] for c in lista_bruta], verif_cache)
    guardar_cache(cache)

    lista_clubes = []
    descartados_no_club = []
    for c in lista_bruta:
        v = verif_cache.get(c["titulo_wiki"], {"es_club": True})
        if v.get("es_club", True):
            lista_clubes.append(c)
        else:
            descartados_no_club.append(f"{c['nombre']} ({v.get('motivo', '')})")
    print(f"  Clubes confirmados: {len(lista_clubes)} | Descartados como no-club: {len(descartados_no_club)}")

    print("\n=== 3) Extrayendo infobox (escudo + pistas) con cache ===")
    for idx, club in enumerate(lista_clubes, 1):
        t = club["titulo_wiki"]
        prev = info_clubes_cache.get(t)
        necesita_refetch = (prev is None) or (prev.get("archivo_img") and es_img_excluida(prev["archivo_img"]))
        if necesita_refetch:
            _, html = parsear_html(session, t, section="0")
            if html:
                info_clubes_cache[t] = extraer_infobox(html, club["nombre"])
            else:
                info_clubes_cache[t] = {"archivo_img": "", "fundacion": "", "apodo": "", "ubicacion": ""}
            time.sleep(args.delay)
            if idx % 10 == 0:
                guardar_cache(cache)
                print(f"  Procesados {idx}/{len(lista_clubes)}...")
        club["info"] = info_clubes_cache[t]
    guardar_cache(cache)

    print("\n=== 4) Resolviendo URLs de escudos ===")
    archivos_faltantes = [
        c["info"]["archivo_img"]
        for c in lista_clubes
        if c["info"].get("archivo_img") and (c["info"]["archivo_img"] not in imgs_cache or args.rehacer_imgs)
    ]
    if archivos_faltantes:
        nuevos_ii = obtener_urls_imageinfo(session, archivos_faltantes)
        imgs_cache.update(nuevos_ii)
        guardar_cache(cache)

    print("\n=== 5) Descargando y optimizando escudos (WebP 180px) ===")
    salida = []
    sin_escudo = []
    sospechosos = []
    referenciados: set[str] = set()

    for idx, club in enumerate(lista_clubes, 1):
        archivo = club["info"].get("archivo_img", "")
        ii = imgs_cache.get(archivo) if archivo else None
        if not ii:
            sin_escudo.append(club["nombre"])
            continue

        slug_hash = hashlib.md5(norm(club["titulo_wiki"]).encode("utf-8")).hexdigest()[:10]
        nombre_final = ""
        tiene_transp = False
        ratio_wh = 1.0

        meta_img = locales_cache.get(slug_hash)
        if (
            not args.rehacer_imgs
            and meta_img
            and meta_img.get("archivo_wiki") == archivo
            and (OUT_IMG_DIR / meta_img["archivo"]).exists()
        ):
            nombre_final = meta_img["archivo"]
            tiene_transp = meta_img["tiene_transparencia"]
            ratio_wh = meta_img.get("ratio_wh", 1.0)
        else:
            url_descarga = ii.get("thumburl") or ii.get("url", "")
            mime = ii.get("mime", "")
            es_svg_puro = (not ii.get("thumburl")) and ("svg" in mime or url_descarga.lower().endswith(".svg"))
            if not url_descarga:
                sin_escudo.append(club["nombre"])
                continue
            raw = descargar_bytes(session, url_descarga)
            time.sleep(0.35)
            if not raw:
                sin_escudo.append(club["nombre"])
                continue
            try:
                nombre_final, tiene_transp, ratio_wh = guardar_escudo_optimizado(raw, slug_hash, es_svg_puro)
                locales_cache[slug_hash] = {
                    "archivo": nombre_final,
                    "archivo_wiki": archivo,
                    "tiene_transparencia": tiene_transp,
                    "ratio_wh": ratio_wh,
                }
            except Exception as exc:
                print(f"  [ERROR IMG PARSE] {club['nombre']}: {exc}")
                sin_escudo.append(club["nombre"])
                continue

        if idx % 25 == 0:
            guardar_cache(cache)

        arch_n = norm(archivo)
        if (arch_n.endswith(".jpg") or arch_n.endswith(".jpeg") or ratio_wh > 1.35) and not any(g in arch_n for g in BUENAS_IMG):
            sospechosos.append(f"{club['nombre']} -> {archivo} (ratio {ratio_wh})")

        referenciados.add(nombre_final)
        ciudad = club.get("ciudad") or club["info"].get("ubicacion") or ""
        provincia = club.get("provincia") or ""
        salida.append({
            "id": slug_hash,
            "nombre": club["nombre"],
            "division": club["division"],
            "division_id": club["division_id"],
            "nivel": club["nivel"],
            "img": f"assets/escudos_juego/{nombre_final}",
            "tiene_transparencia": tiene_transp,
            "fundacion": club["info"].get("fundacion", ""),
            "ciudad": ciudad,
            "provincia": provincia,
            "apodo": club["info"].get("apodo", ""),
        })

    # Borrar imagenes huerfanas viejas (ciudades, logos reemplazados, etc.)
    borradas = 0
    for p in list(OUT_IMG_DIR.iterdir()):
        if p.is_file() and p.name not in referenciados:
            p.unlink(missing_ok=True)
            borradas += 1

    guardar_cache(cache)
    OUT_JSON.write_text(
        json.dumps(
            {
                "generado_en": time.strftime("%Y-%m-%d"),
                "total": len(salida),
                "clubes": salida,
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )

    nuevos_nombres = {c["nombre"] for c in salida}
    quitados = [n for n in anteriores if n and n not in nuevos_nombres]

    total_kb = sum(p.stat().st_size for p in OUT_IMG_DIR.iterdir() if p.is_file()) / 1024
    print("\n=== RESUMEN FINAL ===")
    for n, c, pag in resumen_div:
        print(f"  - {n}: {c} ({pag})")
    print(f"Escudos guardados listos para jugar: {len(salida)}")
    print(f"Imagenes viejas eliminadas: {borradas}")
    print(f"Tamano total de imagenes: {total_kb:.1f} KB ({total_kb / 1024:.2f} MB)")
    if quitados:
        print(f"\nQuitados respecto a la corrida anterior ({len(quitados)}): {', '.join(quitados)}")
    if descartados_no_club:
        print(f"\nFiltrados como NO-club ({len(descartados_no_club)}): {', '.join(descartados_no_club[:25])}")
    if sospechosos:
        print(f"\nRevisar manualmente ({len(sospechosos)}) [JPG o muy ancha sin 'escudo'/'logo']:")
        for s in sospechosos[:25]:
            print("  *", s)
    if sin_escudo:
        print(f"\nSin escudo ({len(sin_escudo)}): {', '.join(sin_escudo[:20])}" + ("..." if len(sin_escudo) > 20 else ""))


if __name__ == "__main__":
    main()