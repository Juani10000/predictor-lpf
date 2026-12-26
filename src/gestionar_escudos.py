import argparse
import html
import json
from pathlib import Path
import re
import time
import unicodedata
from urllib.parse import quote, urlparse

import requests

ARCHIVO_DATOS = Path("web/datos_web.json")
CARPETA_ESCUDOS = Path("web/escudos")
ARCHIVO_PREVIEW = Path("tmp_escudos_preview.html")

HOST_PERMITIDO = "upload.wikimedia.org"
MAX_BYTES = 2 * 1024 * 1024
THUMB_WIDTH = 250
TIMEOUT = 8
HEADERS = {
    "User-Agent": "PredictorLPF/1.2 (https://github.com/Juani10000/predictor-lpf)"
}

ES_WIKI_API = "https://es.wikipedia.org/w/api.php"
EN_WIKI_API = "https://en.wikipedia.org/w/api.php"
COMMONS_API = "https://commons.wikimedia.org/w/api.php"
WIKIDATA_API = "https://www.wikidata.org/w/api.php"

WIKI_TITLES = {
    "aldosivi": ("Club Atlético Aldosivi", "Club Atlético Aldosivi"),
    "argentinos-jrs": ("Asociación Atlética Argentinos Juniors", "Argentinos Juniors"),
    "atl-tucuman": ("Club Atlético Tucumán", "Atlético Tucumán"),
    "banfield": ("Club Atlético Banfield", "Club Atlético Banfield"),
    "barracas-central": ("Club Atlético Barracas Central", "Barracas Central"),
    "belgrano": ("Club Atlético Belgrano", "Club Atlético Belgrano"),
    "boca-juniors": ("Club Atlético Boca Juniors", "Boca Juniors"),
    "central-cordoba": (
        "Club Atlético Central Córdoba (Santiago del Estero)",
        "Central Córdoba (Santiago del Estero)",
    ),
    "defensa-y-justicia": (
        "Club Social y Deportivo Defensa y Justicia",
        "Defensa y Justicia",
    ),
    "dep-riestra": ("Club Deportivo Riestra", "Deportivo Riestra"),
    "estudiantes-l-p": ("Club Estudiantes de La Plata", "Estudiantes de La Plata"),
    "estudiantes-rio-cuarto": (
        "Asociación Atlética Estudiantes",
        "Estudiantes de Río Cuarto",
    ),
    "gimnasia-l-p": (
        "Club de Gimnasia y Esgrima La Plata",
        "Club de Gimnasia y Esgrima La Plata",
    ),
    "gimnasia-mendoza": (
        "Club Atlético Gimnasia y Esgrima (Mendoza)",
        "Gimnasia y Esgrima de Mendoza",
    ),
    "godoy-cruz": (
        "Club Deportivo Godoy Cruz Antonio Tomba",
        "Godoy Cruz Antonio Tomba",
    ),
    "huracan": ("Club Atlético Huracán", "Club Atlético Huracán"),
    "ind-rivadavia": (
        "Club Sportivo Independiente Rivadavia",
        "Independiente Rivadavia",
    ),
    "independiente": ("Club Atlético Independiente", "Club Atlético Independiente"),
    "instituto": (
        "Instituto Atlético Central Córdoba",
        "Instituto Atlético Central Córdoba",
    ),
    "lanus": ("Club Atlético Lanús", "Club Atlético Lanús"),
    "newells-old-boys": ("Club Atlético Newell's Old Boys", "Newell's Old Boys"),
    "platense": ("Club Atlético Platense", "Club Atlético Platense"),
    "racing-club": ("Racing Club", "Racing Club de Avellaneda"),
    "river-plate": ("Club Atlético River Plate", "Club Atlético River Plate"),
    "rosario-central": ("Club Atlético Rosario Central", "Rosario Central"),
    "san-lorenzo": (
        "Club Atlético San Lorenzo de Almagro",
        "San Lorenzo de Almagro",
    ),
    "san-martin-s-j": (
        "Club Atlético San Martín (San Juan)",
        "San Martín de San Juan",
    ),
    "sarmiento-junin": (
        "Club Atlético Sarmiento (Junín)",
        "Club Atlético Sarmiento",
    ),
    "talleres-cordoba": (
        "Club Atlético Talleres (Córdoba)",
        "Club Atlético Talleres",
    ),
    "tigre": ("Club Atlético Tigre", "Club Atlético Tigre"),
    "union-de-santa-fe": (
        "Club Atlético Unión (Santa Fe)",
        "Unión de Santa Fe",
    ),
    "velez-sarsfield": (
        "Club Atlético Vélez Sarsfield",
        "Club Atlético Vélez Sarsfield",
    ),
    "deportivo-madryn": ("Club Social y Deportivo Madryn", "Deportivo Madryn"),
    "patronato": ("Club Atlético Patronato", "Patronato"),
    "all-boys": ("Club Atlético All Boys", "All Boys"),
    "colon-santa-fe": ("Club Atlético Colón", "Club Atlético Colón"),
    "atl-rafaela": ("Asociación Mutual Social y Deportiva Atlético de Rafaela", "Atlético de Rafaela"),
    "arsenal-sarandi": ("Arsenal Fútbol Club", "Arsenal de Sarandí"),
    "temperley": ("Club Atlético Temperley", "Club Atlético Temperley"),
    "nueva-chicago": ("Club Atlético Nueva Chicago", "Nueva Chicago"),
    "quilmes": ("Quilmes Atlético Club", "Quilmes Atlético Club"),
    "olimpo-bahia-blanca": ("Club Olimpo", "Club Olimpo"),
    "san-martin-t": ("Club Atlético San Martín (Tucumán)", "San Martín de Tucumán"),
    "chacarita-juniors": ("Club Atlético Chacarita Juniors", "Chacarita Juniors"),
    "crucero-del-norte": ("Club Mutual Crucero del Norte", "Crucero del Norte"),
}

# (consulta, tokens requeridos en nombre de archivo, tokens a excluir)
COMMONS_BUSQUEDA = {
    "aldosivi": ("Aldosivi", ["aldosivi"], []),
    "argentinos-jrs": ("Argentinos Juniors", ["argentinos"], ["rugby"]),
    "atl-tucuman": ("Atletico Tucuman", ["tucuman"], ["san martin", "concepcion"]),
    "banfield": ("Banfield", ["banfield"], []),
    "barracas-central": ("Barracas Central", ["barracas"], []),
    "belgrano": ("Belgrano Cordoba", ["belgrano"], ["defensores"]),
    "boca-juniors": ("Boca Juniors", ["boca"], ["unidos"]),
    "central-cordoba": ("Central Cordoba Santiago", ["central", "cordoba"], ["rosario"]),
    "defensa-y-justicia": ("Defensa y Justicia", ["defensa", "justicia"], []),
    "dep-riestra": ("Deportivo Riestra", ["riestra"], []),
    "estudiantes-l-p": ("Estudiantes La Plata", ["estudiantes", "plata"], ["cuarto", "caseros"]),
    "estudiantes-rio-cuarto": ("Estudiantes Rio Cuarto", ["estudiantes", "cuarto"], ["plata", "caseros"]),
    "gimnasia-l-p": ("Gimnasia La Plata", ["gimnasia", "plata"], ["mendoza", "jujuy"]),
    "gimnasia-mendoza": ("Gimnasia Mendoza", ["gimnasia", "mendoza"], ["plata", "jujuy", "tiro"]),
    "godoy-cruz": ("Godoy Cruz", ["godoy", "cruz"], []),
    "huracan": ("Club Atletico Huracan", ["huracan"], ["buceo", "las heras", "tres arroyos", "comodoro", "valencia"]),
    "ind-rivadavia": ("Independiente Rivadavia", ["independiente", "rivadavia"], []),
    "independiente": ("Club Atletico Independiente", ["independiente"], ["rivadavia", "medellin", "del valle", "chivilcoy"]),
    "instituto": ("Instituto Cordoba", ["instituto"], []),
    "lanus": ("Club Atletico Lanus", ["lanus"], []),
    "newells-old-boys": ("Newell's Old Boys", ["newell"], []),
    "platense": ("Club Atletico Platense", ["platense"], ["honduras"]),
    "racing-club": ("Racing Club Avellaneda", ["racing"], ["montevideo", "santander", "lens", "strasbourg", "ferrol", "cordoba", "olavarria", "paris"]),
    "river-plate": ("River Plate", ["river", "plate"], ["montevideo", "ecuador", "paraguay", "guayaquil", "asuncion"]),
    "rosario-central": ("Rosario Central", ["rosario", "central"], []),
    "san-lorenzo": ("San Lorenzo de Almagro", ["san", "lorenzo"], ["paraguay"]),
    "san-martin-s-j": ("San Martin San Juan", ["san", "martin", "juan"], ["tucuman", "burzaco"]),
    "sarmiento-junin": ("Sarmiento Junin", ["sarmiento"], ["resistencia", "banda", "formosa"]),
    "talleres-cordoba": ("Talleres Cordoba", ["talleres"], ["escalada", "remedios"]),
    "tigre": ("Club Atletico Tigre", ["tigre"], ["tigres", "uanl"]),
    "union-de-santa-fe": ("Union Santa Fe", ["union", "santa"], ["magdalena", "calera", "espanola"]),
    "velez-sarsfield": ("Velez Sarsfield", ["velez"], []),
}

PATRON_RECHAZO = re.compile(
    r"\b(flag|bandera|kit|camiseta|uniforme|jersey|shorts|socks|left arm|right arm|"
    r"body|arm|estadio|stadium|arena|commons|wikidata|wikimedia|padlock|ambox|edit|"
    r"symbol|question|arrow|soccer ball|trofeo|trophy|copa|mapa|map|adidas|puma|"
    r"kappa|umbro|nike|le coq|atomik|givova|fiume|shirt|coach|player|afa|lpf|icono|"
    r"icon|hinchada|tribuna|plantel|foto|photo|wordmark|basquet|basketball|rugby|"
    r"hockey|futsal|voley|femenino|women)\b"
)
PATRON_POSITIVO = re.compile(r"\b(escudo|crest|logo|emblem|shield|badge|monograma)\b")
PATRON_HISTORICO = re.compile(
    r"\b(19\d\d|200\d|201[0-5]|former|old|antiguo|retro|historical|historico|viejo)\b"
)


def normalizar(txt: str) -> str:
    s = unicodedata.normalize("NFD", str(txt).lower())
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    s = re.sub(r"[^a-z0-9]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def host_seguro(url: str) -> bool:
    if not url:
        return False
    p = urlparse(url)
    return p.scheme == "https" and p.hostname == HOST_PERMITIDO


def svg_seguro(contenido: bytes) -> bool:
    if not contenido or len(contenido) > MAX_BYTES:
        return False
    try:
        texto = contenido.decode("utf-8")
    except UnicodeDecodeError:
        return False
    low = texto.lower()
    if "<svg" not in low:
        return False
    peligrosos = ["<script", "<foreignobject", "javascript:", "data:text/html", "<!entity"]
    if any(p in low for p in peligrosos):
        return False
    if re.search(r"\bon[a-z]+\s*=", texto, flags=re.IGNORECASE):
        return False
    return True


def validar_imagen(contenido: bytes, url_final: str):
    if not contenido or len(contenido) > MAX_BYTES:
        return None
    path_low = urlparse(url_final).path.lower()
    if contenido.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if len(contenido) >= 12 and contenido[:4] == b"RIFF" and contenido[8:12] == b"WEBP":
        return ".webp"
    if path_low.endswith(".svg") and svg_seguro(contenido):
        return ".svg"
    return None


def archivo_actual_para_slug(slug: str):
    for ext in (".svg", ".png", ".webp"):
        cand = CARPETA_ESCUDOS / f"{slug}{ext}"
        if cand.exists() and cand.is_file():
            return cand
    return None


def api_get(session: requests.Session, url: str, params: dict):
    for intento in range(2):
        try:
            resp = session.get(url, params=params, timeout=TIMEOUT)
        except Exception as err:
            return None, f"error de red ({type(err).__name__}: {err})"
        if resp.status_code == 429 and intento == 0:
            time.sleep(1.5)
            continue
        if resp.status_code != 200:
            return None, f"HTTP {resp.status_code}"
        try:
            return resp.json(), None
        except Exception:
            return None, "respuesta JSON invalida"
    return None, "HTTP 429"


def extraer_claims_imagen(claims: dict, prop: str):
    ordenados = []
    for claim in claims.get(prop) or []:
        rank = claim.get("rank", "normal")
        if rank == "deprecated":
            continue
        quals = claim.get("qualifiers") or {}
        if quals.get("P582"):  # tiene fecha de fin -> logo viejo
            continue
        val = claim.get("mainsnak", {}).get("datavalue", {}).get("value")
        if not isinstance(val, str) or not val.strip():
            continue
        start_time = ""
        p580 = quals.get("P580") or []
        if p580:
            start_time = str(p580[0].get("datavalue", {}).get("value", {}).get("time", ""))
        prio_rank = 1 if rank == "preferred" else 0
        ordenados.append((prio_rank, start_time, val.strip()))
    ordenados.sort(key=lambda x: (x[0], x[1]), reverse=True)
    return [item[2] for item in ordenados]


def urls_desde_info(info: dict):
    urls = []
    thumb = str(info.get("thumburl") or "")
    raw = str(info.get("url") or "")
    if host_seguro(thumb):
        urls.append(thumb)
    if host_seguro(raw) and raw not in urls:
        urls.append(raw)
    return urls


def puntuar_imageinfo(title: str, info: dict, requeridas: list, penalizar: list, estricto: bool):
    mime = str(info.get("mime") or "").lower()
    if mime not in ("image/svg+xml", "image/png", "image/webp"):
        return None
    w = int(info.get("width") or 0)
    h = int(info.get("height") or 0)
    if (w and w < 50) or (h and h < 50):
        return None
    ratio = (w / h) if (w and h) else 1.0
    if not (0.40 <= ratio <= 2.0):
        return None

    urls = urls_desde_info(info)
    if not urls:
        return None

    nombre_archivo = title.split(":", 1)[-1]
    t_norm = normalizar(nombre_archivo)
    if estricto:
        if PATRON_RECHAZO.search(t_norm):
            return None
        if any(p in t_norm for p in penalizar):
            return None
        if requeridas and not all(r in t_norm for r in requeridas):
            return None

    score = 0
    if mime == "image/svg+xml":
        score += 3
    if PATRON_POSITIVO.search(t_norm):
        score += 8
    if "escudo" in t_norm:
        score += 3
    if "202" in t_norm:
        score += 3
    if PATRON_HISTORICO.search(t_norm):
        score -= 4
    if 0.65 <= ratio <= 1.35:
        score += 2
    return (score, urls, title)


def intentar_wikidata(session: requests.Session, slug: str, es_title: str, errores: list):
    data, err = api_get(session, ES_WIKI_API, {
        "action": "query",
        "format": "json",
        "titles": es_title,
        "prop": "pageprops",
        "ppprop": "wikibase_item",
        "redirects": 1,
    })
    if err:
        errores.append(f"es.wiki pageprops: {err}")
        return None, ""

    qid = ""
    for page in (data.get("query", {}).get("pages") or {}).values():
        qid = (page.get("pageprops") or {}).get("wikibase_item", "")
        if qid:
            break
    if not qid:
        return None, ""

    wdata, err = api_get(session, WIKIDATA_API, {
        "action": "wbgetentities",
        "format": "json",
        "ids": qid,
        "props": "claims",
    })
    if err:
        errores.append(f"wikidata {qid}: {err}")
        return None, ""

    claims = (wdata.get("entities", {}).get(qid) or {}).get("claims") or {}
    archivos = extraer_claims_imagen(claims, "P154") or extraer_claims_imagen(claims, "P94")
    if not archivos:
        return None, ""

    for nombre_arch in archivos[:3]:
        file_title = f"File:{nombre_arch}"
        idata, err = api_get(session, COMMONS_API, {
            "action": "query",
            "format": "json",
            "titles": file_title,
            "prop": "imageinfo",
            "iiprop": "url|mime|size",
            "iiurlwidth": THUMB_WIDTH,
        })
        if err:
            errores.append(f"commons imageinfo: {err}")
            continue
        for page in (idata.get("query", {}).get("pages") or {}).values():
            infos = page.get("imageinfo") or []
            if not infos:
                continue
            cand = puntuar_imageinfo(file_title, infos[0], [], [], estricto=False)
            if cand:
                return cand[1], f"wikidata:{qid} ({nombre_arch})"
    return None, ""


def intentar_wiki_images(session: requests.Session, api_url: str, etiqueta: str, titulo: str, errores: list):
    data, err = api_get(session, api_url, {
        "action": "query",
        "format": "json",
        "titles": titulo,
        "prop": "images",
        "imlimit": 50,
        "redirects": 1,
    })
    if err:
        errores.append(f"{etiqueta} images: {err}")
        return None, ""

    candidatos_titulos = []
    for page in (data.get("query", {}).get("pages") or {}).values():
        for img in page.get("images") or []:
            t = str(img.get("title") or "")
            low_name = t.split(":", 1)[-1].lower()
            if low_name.endswith((".jpg", ".jpeg", ".gif")):
                continue
            t_norm = normalizar(t.split(":", 1)[-1])
            if PATRON_RECHAZO.search(t_norm):
                continue
            if PATRON_POSITIVO.search(t_norm):
                candidatos_titulos.insert(0, t)
            else:
                candidatos_titulos.append(t)

    if not candidatos_titulos:
        return None, ""

    lote = candidatos_titulos[:20]
    idata, err = api_get(session, api_url, {
        "action": "query",
        "format": "json",
        "titles": "|".join(lote),
        "prop": "imageinfo",
        "iiprop": "url|mime|size",
        "iiurlwidth": THUMB_WIDTH,
    })
    if err:
        errores.append(f"{etiqueta} imageinfo: {err}")
        return None, ""

    mejores = []
    for page in (idata.get("query", {}).get("pages") or {}).values():
        infos = page.get("imageinfo") or []
        if not infos:
            continue
        t = str(page.get("title") or "")
        cand = puntuar_imageinfo(t, infos[0], [], [], estricto=True)
        if cand:
            # Exigir palabra positiva en modo prop=images para no bajar fotos sueltas
            if PATRON_POSITIVO.search(normalizar(t.split(":", 1)[-1])):
                mejores.append(cand)

    if not mejores:
        return None, ""
    mejores.sort(key=lambda x: x[0], reverse=True)
    return mejores[0][1], f"{etiqueta} ({mejores[0][2]})"


def intentar_commons_search(session: requests.Session, slug: str, nombre: str, errores: list):
    consulta, req, pen = COMMONS_BUSQUEDA.get(slug, (nombre, [normalizar(nombre).split()[0]], []))
    for q in (f"{consulta} escudo", consulta):
        data, err = api_get(session, COMMONS_API, {
            "action": "query",
            "format": "json",
            "generator": "search",
            "gsrnamespace": 6,
            "gsrlimit": 25,
            "gsrsearch": q,
            "prop": "imageinfo",
            "iiprop": "url|mime|size",
            "iiurlwidth": THUMB_WIDTH,
        })
        if err:
            errores.append(f"commons search: {err}")
            return None, ""

        mejores = []
        for page in (data.get("query", {}).get("pages") or {}).values():
            infos = page.get("imageinfo") or []
            if not infos:
                continue
            t = str(page.get("title") or "")
            cand = puntuar_imageinfo(t, infos[0], req, pen, estricto=True)
            if cand:
                mejores.append(cand)
        if mejores:
            mejores.sort(key=lambda x: x[0], reverse=True)
            return mejores[0][1], f"commons ({mejores[0][2]})"
    return None, ""


def guardar_desde_urls(session: requests.Session, slug: str, urls: list):
    ultimo_err = "sin URLs validas"
    for dl_url in urls:
        if not host_seguro(dl_url):
            ultimo_err = f"host no permitido: {urlparse(dl_url).hostname}"
            continue
        try:
            resp = session.get(dl_url, timeout=TIMEOUT, allow_redirects=True)
        except Exception as err:
            ultimo_err = f"error descargando ({type(err).__name__})"
            continue
        if resp.status_code == 429:
            time.sleep(1.5)
            try:
                resp = session.get(dl_url, timeout=TIMEOUT, allow_redirects=True)
            except Exception as err:
                ultimo_err = f"error descargando ({type(err).__name__})"
                continue
        if resp.status_code != 200:
            ultimo_err = f"descarga HTTP {resp.status_code}"
            continue
        if not host_seguro(resp.url):
            ultimo_err = f"redirect a host no permitido: {urlparse(resp.url).hostname}"
            continue
        ext = validar_imagen(resp.content, resp.url)
        if not ext:
            ultimo_err = "formato/seguridad de imagen invalido"
            continue

        CARPETA_ESCUDOS.mkdir(parents=True, exist_ok=True)
        for old_ext in (".svg", ".png", ".webp"):
            old_file = CARPETA_ESCUDOS / f"{slug}{old_ext}"
            if old_file.exists():
                old_file.unlink()
        destino = CARPETA_ESCUDOS / f"{slug}{ext}"
        destino.write_bytes(resp.content)
        return destino.name, None
    return None, ultimo_err


def procesar_club(session: requests.Session, nombre: str, slug: str, forzar: bool):
    existente = archivo_actual_para_slug(slug)
    if existente and not forzar:
        return "EXISTE", existente.name, False

    es_title, en_title = WIKI_TITLES.get(slug, (nombre, nombre))
    errores = []
    fuentes = [
        lambda: intentar_wikidata(session, slug, es_title, errores),
        lambda: intentar_wiki_images(session, ES_WIKI_API, "es.wiki", es_title, errores),
        lambda: intentar_wiki_images(session, EN_WIKI_API, "en.wiki", en_title, errores),
        lambda: intentar_commons_search(session, slug, nombre, errores),
    ]

    for fn in fuentes:
        urls, origen = fn()
        if urls:
            archivo, dl_err = guardar_desde_urls(session, slug, urls)
            if archivo:
                return "DESCARGADO", f"{archivo} <- {origen}", True
            errores.append(f"{origen}: {dl_err}")
        if any("HTTP 403" in e for e in errores):
            break

    detalle = "; ".join(errores[:2]) if errores else "ninguna fuente devolvio un escudo"
    return "NO_ENCONTRADO", detalle, True


def generar_preview(equipos_activos: list):
    tarjetas = []
    ok = 0
    for eq in equipos_activos:
        slug = eq["slug"]
        nombre = eq["nombre"]
        arch = archivo_actual_para_slug(slug)
        if arch:
            ok += 1
            ruta = f"web/escudos/{arch.name}"
            tarjetas.append(
                f'<div class="card ok">'
                f'<img src="{html.escape(ruta)}" alt="{html.escape(nombre)}" />'
                f'<strong>{html.escape(nombre)}</strong>'
                f'<span>{html.escape(arch.name)}</span>'
                f'</div>'
            )
        else:
            es_title = WIKI_TITLES.get(slug, (nombre, nombre))[0]
            url_wiki = f"https://es.wikipedia.org/wiki/{quote(es_title.replace(' ', '_'))}"
            url_commons = f"https://commons.wikimedia.org/w/index.php?search={quote(nombre + ' escudo')}"
            tarjetas.append(
                f'<div class="card falta">'
                f'<div class="placeholder">FALTA</div>'
                f'<strong>{html.escape(nombre)}</strong>'
                f'<span>web/escudos/{html.escape(slug)}.png</span>'
                f'<div class="links">'
                f'<a href="{html.escape(url_wiki)}" target="_blank" rel="noopener">Wikipedia</a>'
                f'<a href="{html.escape(url_commons)}" target="_blank" rel="noopener">Commons</a>'
                f'</div>'
                f'</div>'
            )

    doc = f"""<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>Revision de escudos LPF ({ok}/{len(equipos_activos)})</title>
  <style>
    body {{ font-family: system-ui, sans-serif; background: #0b1220; color: #f8fafc; margin: 0; padding: 24px; }}
    h1 {{ margin: 0 0 6px; font-size: 20px; }}
    p {{ margin: 0 0 20px; color: #94a3b8; font-size: 14px; }}
    .grid {{ display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 14px; }}
    .card {{ background: #131e33; border: 1px solid #24324d; border-radius: 12px; padding: 14px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 8px; }}
    .card.falta {{ border-color: #f43f5e; }}
    .card img {{ width: 68px; height: 68px; object-fit: contain; }}
    .placeholder {{ width: 68px; height: 68px; border-radius: 50%; background: #1f2937; color: #fda4af; display: grid; place-items: center; font-size: 11px; font-weight: 700; }}
    strong {{ font-size: 13px; }}
    span {{ font-size: 11px; color: #94a3b8; word-break: break-all; }}
    .links {{ display: flex; gap: 8px; margin-top: 2px; }}
    .links a {{ font-size: 11px; color: #38bdf8; text-decoration: none; border: 1px solid #334155; padding: 3px 7px; border-radius: 6px; }}
  </style>
</head>
<body>
  <h1>Revision local de escudos ({ok}/{len(equipos_activos)} cargados)</h1>
  <p>Si alguno no corresponde o es una version vieja, borralo o reemplazalo en web/escudos/ respetando el nombre de archivo. Este archivo es solo local (no se sube a GitHub).</p>
  <div class="grid">{''.join(tarjetas)}</div>
</body>
</html>"""
    ARCHIVO_PREVIEW.write_text(doc, encoding="utf-8")
    return ok


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--auto", action="store_true", help="Descarga escudos faltantes desde Wikidata, Wikipedia y Commons")
    parser.add_argument("--sobrescribir", action="store_true", help="Vuelve a descargar todos los escudos")
    parser.add_argument("--reemplazar", nargs="*", default=[], help="Slugs a volver a descargar aunque ya existan")
    parser.add_argument("--solo-activos", action="store_true", help="Procesa solo los equipos activos")
    args = parser.parse_args()

    if not ARCHIVO_DATOS.exists():
        raise SystemExit("No encontre web/datos_web.json. Corre primero: python src/predecir.py")

    datos = json.loads(ARCHIVO_DATOS.read_text(encoding="utf-8"))
    pool = [e for e in datos["equipos"] if e.get("activo")] if args.solo_activos else datos["equipos"]
    activos = sorted(pool, key=lambda x: x["nombre"])
    CARPETA_ESCUDOS.mkdir(parents=True, exist_ok=True)
    reemplazar_set = {s.strip().lower() for s in args.reemplazar}

    if args.auto:
        faltantes = []
        descargados = 0
        with requests.Session() as session:
            session.headers.update(HEADERS)
            for eq in activos:
                nombre = eq["nombre"]
                slug = eq["slug"]
                forzar = args.sobrescribir or (slug in reemplazar_set)
                estado, detalle, uso_red = procesar_club(session, nombre, slug, forzar)
                print(f"[{estado:<13}] {nombre:<24} {detalle}", flush=True)
                if estado == "DESCARGADO":
                    descargados += 1
                elif estado != "EXISTE":
                    faltantes.append((nombre, slug, detalle))
                if uso_red:
                    time.sleep(0.15)

        print(f"\nDescargados/actualizados: {descargados}")
        if faltantes:
            print("\nPendientes:")
            for nombre, slug, detalle in faltantes:
                print(f"  {nombre} -> web/escudos/{slug}.png ({detalle})")
    else:
        for eq in activos:
            arch = archivo_actual_para_slug(eq["slug"])
            estado = f"OK ({arch.name})" if arch else f"FALTA -> web/escudos/{eq['slug']}.png (o .svg)"
            print(f"{eq['nombre']:<24} {estado}")

    ok = generar_preview(activos)
    etiqueta_pool = "activos" if args.solo_activos else "totales"
    print(f"\nVista previa generada: {ARCHIVO_PREVIEW} ({ok}/{len(activos)} clubes {etiqueta_pool} con escudo)")


if __name__ == "__main__":
    main()