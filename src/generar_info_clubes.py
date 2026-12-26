from __future__ import annotations

from datetime import datetime
from pathlib import Path
import html
import json
import re
import sys
import time
import unicodedata
from urllib.parse import quote

import requests

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

DATOS_WEB = Path("web/datos_web.json")
SALIDA = Path("web/clubes_info.json")
HEADERS = {
    "User-Agent": "EsPorAhiLPF/1.0 (https://github.com/Juani10000/predictor-lpf; educativo)",
    "Accept": "application/json",
}

# Mapeo a titulos canonicos de Wikipedia en espanol (evita homonimos)
WIKI_MAP = {
    "boca juniors": "Club Atlético Boca Juniors",
    "river plate": "Club Atlético River Plate",
    "independiente": "Club Atlético Independiente",
    "independiente rivadavia": "Club Sportivo Independiente Rivadavia",
    "racing club": "Racing Club",
    "san lorenzo": "Club Atlético San Lorenzo de Almagro",
    "huracan": "Club Atlético Huracán",
    "velez sarsfield": "Club Atlético Vélez Sarsfield",
    "estudiantes lp": "Club Estudiantes de La Plata",
    "estudiantes": "Club Estudiantes de La Plata",
    "gimnasia lp": "Club de Gimnasia y Esgrima La Plata",
    "gimnasia mendoza": "Club Atlético Gimnasia y Esgrima (Mendoza)",
    "argentinos jrs": "Asociación Atlética Argentinos Juniors",
    "argentinos juniors": "Asociación Atlética Argentinos Juniors",
    "newells old boys": "Club Atlético Newell's Old Boys",
    "rosario central": "Club Atlético Rosario Central",
    "lanus": "Club Atlético Lanús",
    "banfield": "Club Atlético Banfield",
    "defensa y justicia": "Club Social y Deportivo Defensa y Justicia",
    "talleres cordoba": "Club Atlético Talleres (Córdoba)",
    "talleres": "Club Atlético Talleres (Córdoba)",
    "belgrano": "Club Atlético Belgrano",
    "instituto": "Instituto Atlético Central Córdoba",
    "atletico tucuman": "Club Atlético Tucumán",
    "union santa fe": "Club Atlético Unión (Santa Fe)",
    "union": "Club Atlético Unión (Santa Fe)",
    "colon santa fe": "Club Atlético Colón",
    "colon": "Club Atlético Colón",
    "central cordoba": "Club Atlético Central Córdoba (Santiago del Estero)",
    "platense": "Club Atlético Platense",
    "tigre": "Club Atlético Tigre",
    "sarmiento junin": "Club Atlético Sarmiento (Junín)",
    "sarmiento": "Club Atlético Sarmiento (Junín)",
    "godoy cruz": "Club Deportivo Godoy Cruz Antonio Tomba",
    "barracas central": "Club Atlético Barracas Central",
    "deportivo riestra": "Club Deportivo Riestra",
    "aldosivi": "Club Atlético Aldosivi",
    "san martin sj": "Club Atlético San Martín (San Juan)",
    "san martin s j": "Club Atlético San Martín (San Juan)",
    "san martin tucuman": "Club Atlético San Martín (Tucumán)",
    "arsenal sarandi": "Arsenal Fútbol Club",
    "patronato": "Club Atlético Patronato",
    "quilmes": "Quilmes Atlético Club",
    "chacarita juniors": "Club Atlético Chacarita Juniors",
    "ferro carril oeste": "Club Ferro Carril Oeste",
    "olympo": "Club Olimpo",
    "olimpo": "Club Olimpo",
    "temperley": "Club Atlético Temperley",
    "nueva chicago": "Club Atlético Nueva Chicago",
    "atletico rafaela": "Asociación Mutual Social y Deportiva Atlético de Rafaela",
    "estudiantes rio cuarto": "Asociación Atlética Estudiantes",
}

CAMPOS_MANUALES = (
    "clasico",
    "ligas",
    "copas_nacionales",
    "copas_internacionales",
    "otros_titulos",
    "titulos_detalle",
    "actualizado",
)


def norm(s: str) -> str:
    s = unicodedata.normalize("NFD", s)
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    s = re.sub(r"[^a-zA-Z0-9\s]", " ", s).lower()
    return " ".join(s.split())


def limpiar_wiki(texto: str) -> str:
    if not texto:
        return ""
    s = re.sub(r"<!--.*?-->", " ", texto, flags=re.DOTALL)
    s = re.sub(r"<ref[^>]*/>", " ", s, flags=re.IGNORECASE)
    s = re.sub(r"<ref[^>]*>.*?</ref>", " ", s, flags=re.DOTALL | re.IGNORECASE)
    s = re.sub(r"<br\s*/?>", ", ", s, flags=re.IGNORECASE)
    s = re.sub(r"<[^>]+>", " ", s)

    # Plantillas comunes de fecha y numero
    s = re.sub(
        r"\{\{\s*(?:fecha|fecha de inicio|date)\s*\|\s*(\d{1,2})\s*\|\s*(\d{1,2})\s*\|\s*(\d{4})[^}]*\}\}",
        lambda m: f"{m.group(1)}/{m.group(2)}/{m.group(3)}",
        s,
        flags=re.IGNORECASE,
    )
    s = re.sub(
        r"\{\{\s*formatnum\s*:\s*([^}|]+)[^}]*\}\}",
        lambda m: m.group(1).strip(),
        s,
        flags=re.IGNORECASE,
    )
    s = re.sub(r"\{\{\s*edad[^}]*\}\}", "", s, flags=re.IGNORECASE)
    s = re.sub(r"\{\{\s*bandera[^}]*\}\}", "", s, flags=re.IGNORECASE)

    # Quitar plantillas restantes de manera acotada
    for _ in range(3):
        nuevo = re.sub(r"\{\{[^{}]*\}\}", "", s)
        if nuevo == s:
            break
        s = nuevo

    # Enlaces wiki [[Destino|Etiqueta]] o [[Destino]]
    s = re.sub(r"\[\[[^\]|]+\|([^\]]+)\]\]", lambda m: m.group(1), s)
    s = re.sub(r"\[\[([^\]]+)\]\]", lambda m: m.group(1), s)
    s = s.replace("'''", "").replace("''", "")
    s = html.unescape(s)
    s = re.sub(r"\s*,\s*,+", ", ", s)
    s = re.sub(r"\s+", " ", s).strip(" ,;-")
    if len(s) > 120:
        s = s[:117].rsplit(" ", 1)[0].rstrip(" ,;") + "..."
    return s


def extraer_campo(wikitext: str, nombres: list[str]) -> str | None:
    for nom in nombres:
        pat = rf"(?im)^\s*\|\s*{re.escape(nom)}\s*=\s*(.+?)(?=\n\s*\||\n\s*\}}\}}|\Z)"
        m = re.search(pat, wikitext, flags=re.DOTALL)
        if m:
            val = limpiar_wiki(m.group(1))
            if val and not val.lower().startswith("archivo:"):
                return val
    return None


def buscar_titulo_wiki(sess: requests.Session, nombre: str) -> str | None:
    clave = norm(nombre)
    if clave in WIKI_MAP:
        return WIKI_MAP[clave]
    try:
        r = sess.get(
            "https://es.wikipedia.org/w/api.php",
            params={
                "action": "query",
                "list": "search",
                "srsearch": f"{nombre} club futbol argentina",
                "srlimit": 3,
                "format": "json",
            },
            timeout=12,
        )
        if r.status_code != 200:
            return None
        hits = r.json().get("query", {}).get("search", [])
        return hits[0]["title"] if hits else None
    except Exception:
        return None


def obtener_info(sess: requests.Session, titulo: str) -> dict | None:
    url_sum = f"https://es.wikipedia.org/api/rest_v1/page/summary/{quote(titulo.replace(' ', '_'), safe='')}"
    try:
        rs = sess.get(url_sum, timeout=12)
        if rs.status_code != 200:
            return None
        data = rs.json()
        if data.get("type") == "disambiguation":
            return None
    except Exception:
        return None

    resumen = (data.get("extract") or "").strip()
    if len(resumen) > 520:
        corte = resumen[:517]
        ultimo_pto = corte.rfind(". ")
        resumen = corte[: ultimo_pto + 1] if ultimo_pto > 180 else corte.rsplit(" ", 1)[0] + "..."

    url_wiki = ((data.get("content_urls") or {}).get("desktop") or {}).get("page") or ""
    page_title = data.get("title") or titulo

    info = {
        "nombre_oficial": page_title,
        "resumen": resumen or None,
        "fundacion": None,
        "ciudad": None,
        "apodo": None,
        "estadio": None,
        "capacidad": None,
        "url_wikipedia": url_wiki or None,
        "url_palmares": url_wiki or None,
        "fuente": "Wikipedia ES",
        "fuente_fecha": datetime.now().strftime("%Y-%m-%d"),
    }

    # Infobox (seccion 0)
    try:
        rw = sess.get(
            "https://es.wikipedia.org/w/api.php",
            params={
                "action": "query",
                "prop": "revisions",
                "rvprop": "content",
                "rvslots": "main",
                "rvsection": 0,
                "redirects": 1,
                "format": "json",
                "titles": page_title,
            },
            timeout=12,
        )
        if rw.status_code == 200:
            pages = (rw.json().get("query") or {}).get("pages") or {}
            for pg in pages.values():
                revs = pg.get("revisions") or []
                if not revs:
                    continue
                wt = ((revs[0].get("slots") or {}).get("main") or {}).get("*") or ""
                info["fundacion"] = extraer_campo(wt, ["fundación", "fundacion"])
                info["ciudad"] = extraer_campo(wt, ["ubicación", "ubicacion", "ciudad", "sede"])
                info["apodo"] = extraer_campo(wt, ["apodo(s)", "apodo", "sobrenombre"])
                info["estadio"] = extraer_campo(wt, ["estadio", "nombre del estadio"])
                info["capacidad"] = extraer_campo(wt, ["capacidad", "aforo"])
                break
    except Exception:
        pass

    # Anchor de seccion Palmares
    try:
        rp = sess.get(
            "https://es.wikipedia.org/w/api.php",
            params={
                "action": "parse",
                "page": page_title,
                "prop": "sections",
                "redirects": 1,
                "format": "json",
            },
            timeout=12,
        )
        if rp.status_code == 200 and url_wiki:
            secs = (rp.json().get("parse") or {}).get("sections") or []
            for sec in secs:
                line = norm(sec.get("line") or "")
                if "palmar" in line or "titulo" in line:
                    anchor = sec.get("anchor")
                    if anchor:
                        info["url_palmares"] = f"{url_wiki}#{quote(anchor, safe='_')}"
                    break
    except Exception:
        pass

    return info


def main() -> None:
    if not DATOS_WEB.exists():
        raise SystemExit("ERROR: No existe web/datos_web.json")

    todos_flag = "--todos" in sys.argv
    dw = json.loads(DATOS_WEB.read_text(encoding="utf-8"))
    equipos = [e for e in dw.get("equipos", []) if todos_flag or e.get("activo")]
    equipos.sort(key=lambda e: e.get("nombre", ""))

    existente = {}
    if SALIDA.exists():
        try:
            existente = json.loads(SALIDA.read_text(encoding="utf-8"))
        except Exception:
            existente = {}

    sess = requests.Session()
    sess.headers.update(HEADERS)

    resultado = dict(existente)
    ok = 0
    fallidos = []

    print(f"Consultando Wikipedia ES para {len(equipos)} clubes...")
    for i, eq in enumerate(equipos, 1):
        nombre = eq["nombre"]
        titulo = buscar_titulo_wiki(sess, nombre)
        if not titulo:
            fallidos.append(nombre)
            print(f"  [{i}/{len(equipos)}] SIN RESULTADO: {nombre}")
            continue
        info = obtener_info(sess, titulo)
        if not info:
            fallidos.append(nombre)
            print(f"  [{i}/{len(equipos)}] ERROR API: {nombre} ({titulo})")
            continue

        # Preservar campos manuales (clasico, copas numericas, etc.) si ya estaban cargados
        prev = existente.get(nombre) or {}
        for k in CAMPOS_MANUALES:
            if k in prev and prev[k] is not None:
                info[k] = prev[k]

        resultado[nombre] = info
        ok += 1
        print(f"  [{i}/{len(equipos)}] OK: {nombre} -> {info['nombre_oficial']} (Est. {info['fundacion'] or '?'})")
        time.sleep(0.2)

    SALIDA.write_text(json.dumps(resultado, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"\nLISTO: {ok}/{len(equipos)} clubes guardados en {SALIDA}.")
    if fallidos:
        print("Pendientes/fallidos:", fallidos)


if __name__ == "__main__":
    main()