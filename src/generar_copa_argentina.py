from __future__ import annotations

import argparse
import hashlib
import json
import re
import time
import unicodedata
from datetime import datetime
from pathlib import Path
from urllib.parse import unquote

import requests
from bs4 import BeautifulSoup, Tag

ROOT = Path(__file__).resolve().parent.parent
CACHE_PATH = ROOT / "data" / "cache_copa_argentina.json"
DATOS_WEB_PATH = ROOT / "web" / "datos_web.json"
ESCUDOS_JUEGO_PATH = ROOT / "web" / "escudos_juego.json"
ESCUDOS_DIR = ROOT / "web" / "escudos"
OUT_JSON = ROOT / "web" / "copa_argentina.json"
API_URL = "https://es.wikipedia.org/w/api.php"

HEADERS = {
    "User-Agent": "PredictorLPF-CopaArgentina/2.0 (proyecto web educativo GitHub Pages; Python requests)"
}

RONDAS_DEF = [
    {"id": "32avos", "nombre": "Treintaidosavos de final", "nombre_corto": "32avos", "esperados": 32},
    {"id": "16avos", "nombre": "Dieciseisavos de final", "nombre_corto": "16avos", "esperados": 16},
    {"id": "octavos", "nombre": "Octavos de final", "nombre_corto": "Octavos", "esperados": 8},
    {"id": "cuartos", "nombre": "Cuartos de final", "nombre_corto": "Cuartos", "esperados": 4},
    {"id": "semis", "nombre": "Semifinales", "nombre_corto": "Semis", "esperados": 2},
    {"id": "final", "nombre": "Final", "nombre_corto": "Final", "esperados": 1},
]

EXCLUIR_LINK = (
    "archivo:", "file:", "anexo:", "categoría:", "categoria:", "estadio ",
    "provincia ", "partido de ", "departamento ", "ciudad de ", "municipio ",
    "bandera ", "liga ", "campeonato ", "torneo ", "copa ", "primera ",
    "segunda ", "tercera ", "cuarta ", "afa", "asociación del fútbol",
    "ayuda:", "wikipedia:", "plantilla:", "wikiproyecto:", "discusión:",
)

ABREV_CIUDADES = {
    "lp": "la plata",
    "sj": "san juan",
    "t": "tucuman",
    "m": "mendoza",
    "j": "jujuy",
    "sde": "santiago del estero",
    "r": "rosario",
    "sf": "santa fe",
    "ba": "buenos aires",
    "rc": "rio cuarto",
    "rde": "remedios de escalada",
    "f": "formosa",
    "b": "burzaco",
    "sl": "san luis",
    "bb": "bahia blanca",
    "cr": "comodoro rivadavia",
    "pm": "puerto madryn",
    "mdp": "mar del plata",
    "p": "parana",
    "s": "sunchales",
    "vm": "villa maria",
    "ch": "chivilcoy",
    "q": "quilmes",
    "g": "gualeguaychu",
    "n": "neuquen",
    "l": "lincoln",
    "lb": "la banda",
    "mm": "monte maiz",
    "cdu": "concepcion del uruguay",
}

ALIAS_MODELO = {
    "central cordoba sde": "central cordoba",
    "central cordoba santiago del estero": "central cordoba",
    "gimnasia y esgrima lp": "gimnasia lp",
    "gimnasia y esgrima la plata": "gimnasia lp",
    "gimnasia y esgrima mendoza": "gimnasia mendoza",
    "gimnasia y esgrima m": "gimnasia mendoza",
    "estudiantes la plata": "estudiantes lp",
    "estudiantes de la plata": "estudiantes lp",
    "estudiantes rc": "estudiantes rio cuarto",
    "independiente rivadavia": "ind rivadavia",
    "atletico tucuman": "atl tucuman",
    "atletico de rafaela": "atl rafaela",
    "atletico rafaela": "atl rafaela",
    "san martin san juan": "san martin sj",
    "san martin de san juan": "san martin sj",
    "san martin tucuman": "san martin t",
    "san martin de tucuman": "san martin t",
    "argentinos juniors": "argentinos jrs",
    "deportivo riestra": "dep riestra",
    "newell s old boys": "newells old boys",
    "union santa fe": "union de santa fe",
    "talleres de cordoba": "talleres cordoba",
    "racing de avellaneda": "racing club",
    "racing": "racing club",
    "sarmiento de junin": "sarmiento junin",
    "colon de santa fe": "colon santa fe",
    "olimpo de bahia blanca": "olimpo bahia blanca",
    "arsenal": "arsenal sarandi",
    "arsenal de sarandi": "arsenal sarandi",
    "chacarita": "chacarita juniors",
}


def norm(txt: str) -> str:
    s = unicodedata.normalize("NFKD", txt or "")
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = s.lower().replace("’", "'").replace(".", " ")
    s = re.sub(r"[^a-z0-9()'\-\s]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def norm_limpio(txt: str) -> str:
    s = re.sub(r"\[[^\]]*\]", "", txt or "")
    s = norm(s)

    def repl_paren(m: re.Match) -> str:
        inner = m.group(1).strip().lower()
        exp = ABREV_CIUDADES.get(inner)
        if exp:
            return f" {exp} "
        if inner in ("argentina", "futbol", "club de futbol", "club"):
            return " "
        return f" {inner} "

    s = re.sub(r"\(([^)]+)\)", repl_paren, s)
    s = s.replace("'", " ").replace("-", " ")
    return re.sub(r"\s+", " ", s).strip()


def compactar_siglas(s: str) -> str:
    prev = None
    cur = s
    while cur != prev:
        prev = cur
        cur = re.sub(r"\b([a-z])\s+([a-z])\b", r"\1\2", cur)
    return cur


def clave_club_match(txt: str) -> str:
    s = norm_limpio(txt)
    for pref in (
        "club atletico social y deportivo ",
        "club social y deportivo ",
        "club atletico y biblioteca ",
        "club atletico y social ",
        "club sportivo y biblioteca ",
        "club deportivo y social ",
        "asociacion atletica ",
        "asociacion mutual ",
        "club deportivo ",
        "club atletico ",
        "club sportivo ",
        "club sport ",
        "club ",
        "c a ",
        "c s d ",
        "c d ",
    ):
        if s.startswith(pref) and len(s) > len(pref) + 2:
            s = s[len(pref):].strip()
            break
    if s.startswith("atletico de "):
        s = "atletico " + s[len("atletico de "):].strip()
    s = re.sub(r"\s+", " ", s).strip()
    return ALIAS_MODELO.get(s, s)


def clave_estricta(txt: str) -> str:
    s = clave_club_match(txt)
    s = re.sub(r"\bde\b|\bdel\b|\by\b|\bla\b|\bel\b", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return compactar_siglas(s)


def limpiar_nombre_visible(txt: str) -> str:
    s = re.sub(r"\[[^\]]*\]", "", txt or "")
    return re.sub(r"\s+", " ", s).strip(" ,.;:-–—")


def detectar_ronda_id(txt: str) -> str | None:
    t = norm(txt)
    if not t:
        return None
    if "tercer" in t and ("puesto" in t or "lugar" in t):
        return None
    if any(k in t for k in ("treintaidosavos", "32avos", "32 os", "treinta y dos", "ronda de 64")):
        return "32avos"
    if any(k in t for k in ("dieciseisavos", "16avos", "16 os", "ronda de 32")):
        return "16avos"
    if any(k in t for k in ("octavos", "8vos", "ronda de 16")):
        return "octavos"
    if any(k in t for k in ("cuartos", "4tos", "ronda de 8")):
        return "cuartos"
    if "semifinal" in t:
        return "semis"
    if re.search(r"\bfinal\b", t) and "fase final" not in t and "cuadro" not in t and "ronda" not in t:
        return "final"
    return None


def http_get_json(session: requests.Session, params: dict, intentos: int = 4) -> dict | None:
    for i in range(intentos):
        try:
            r = session.get(API_URL, params=params, headers=HEADERS, timeout=30)
            if r.status_code == 429:
                espera = int(r.headers.get("Retry-After", "0") or 0) or (4 * (i + 1))
                print(f"  [429] Wikimedia pidio esperar {espera}s...")
                time.sleep(espera)
                continue
            if r.status_code >= 500:
                time.sleep(2 * (i + 1))
                continue
            r.raise_for_status()
            return r.json()
        except Exception as exc:
            if i == intentos - 1:
                print(f"  [ERROR API] {exc}")
                return None
            time.sleep(2 * (i + 1))
    return None


def parsear_html(session: requests.Session, titulo: str) -> tuple[str | None, str | None]:
    data = http_get_json(
        session,
        {"action": "parse", "page": titulo, "prop": "text", "redirects": 1, "format": "json"},
    )
    if not data or "error" in data or "parse" not in data:
        return None, None
    p = data["parse"]
    return p.get("title", titulo), p.get("text", {}).get("*", "")


def es_texto_placeholder_club(txt: str) -> bool:
    t = norm(txt)
    if not t:
        return False
    return any(
        k in t
        for k in (
            "ganador", "perdedor", "vencedor", "por definir", "a confirmar",
            "a definir", "tbd", "llave ", "partido ", "en espera",
        )
    )


def link_es_club(href: str, texto: str) -> bool:
    if not href or not href.startswith("/wiki/") or href.startswith("/wiki/#"):
        return False
    txt = limpiar_nombre_visible(texto)
    if len(txt) < 2:
        return False
    titulo_n = norm(unquote(href.split("/wiki/", 1)[1]))
    if any(titulo_n.startswith(p) for p in EXCLUIR_LINK):
        return False
    if es_texto_placeholder_club(txt):
        return False
    tn = norm(txt)
    if tn in ("vs", "v", "v s", "ver", "detalles", "reporte", "pen", "p", "t s", "w o", "anexo", "por confirmar"):
        return False
    if re.match(r"^\d{1,2}\s*[-–—:]\s*\d{1,2}$", txt):
        return False
    if re.match(r"^\d{1,2}:\d{2}$", txt):
        return False
    if re.match(r"^\d{4}$", txt):
        return False
    if re.search(r"\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\b", tn):
        return False
    return True


def limpiar_sup_refs(tag: Tag) -> None:
    for sup in tag.find_all("sup", class_="reference"):
        sup.decompose()
    for style in tag.find_all(["style", "script"]):
        style.decompose()


def celda_tiene_bold(celda: Tag, enlace: Tag | None = None) -> bool:
    if enlace and enlace.find_parent(["b", "strong"]):
        return True
    if celda.find(["b", "strong"]):
        return True
    st = (celda.get("style") or "").lower()
    return "font-weight:bold" in st or "font-weight: bold" in st


def parse_marcador_completo(txt: str) -> tuple[int | None, int | None, int | None, int | None]:
    raw = re.sub(r"\[[^\]]*\]", "", txt or "")
    raw = re.sub(r"\s+", " ", raw).strip()
    if not raw or norm(raw) in ("vs", "v s", "v", "-", "–", "—", "por definir", "a confirmar"):
        return None, None, None, None

    p1 = p2 = None
    m_pen = re.search(
        r"\(\s*(\d{1,2})\s*[-–—:]\s*(\d{1,2})(?:\s*(?:p\.?|pen\.?|penales|penaltis))?\s*\)",
        raw,
        flags=re.IGNORECASE,
    )
    if m_pen:
        p1, p2 = int(m_pen.group(1)), int(m_pen.group(2))

    sin_pen = re.sub(r"\([^)]*\)", " ", raw)
    # Evitar confundir horarios tipo "21:10" con resultados si viene seguido de "h" o "hs"
    sin_pen = re.sub(r"\b\d{1,2}:\d{2}\s*(?:h|hs|hrs?\.?|arg|art)?\b(?=\s|$)", lambda m: "" if re.search(r"h|art|arg", m.group(0), re.I) else m.group(0), sin_pen)
    todos = re.findall(r"\b(\d{1,2})\s*[-–—:]\s*(\d{1,2})\b", sin_pen)
    g1 = g2 = None
    if todos:
        # Filtrar posibles horarios tipo 19:00 o 21:30 cuando no hay guion
        cands = [(int(a), int(b)) for a, b in todos if not (int(a) >= 12 and int(b) in (0, 15, 30, 45))]
        if cands:
            g1, g2 = cands[0]
            if p1 is None and len(cands) >= 2 and re.search(r"pen|tiros|tanda|p\.", raw, flags=re.IGNORECASE):
                p1, p2 = cands[1]

    if p1 is None:
        m_p_txt = re.search(
            r"(?:punto\s+penal|penales?|penaltis?|definici[oó]n|tanda)[^\d]{0,25}(\d{1,2})\s*[-–—:]\s*(\d{1,2})",
            raw,
            flags=re.IGNORECASE,
        )
        if m_p_txt:
            p1, p2 = int(m_p_txt.group(1)), int(m_p_txt.group(2))

    return g1, g2, p1, p2


def parse_score_single(celda: Tag) -> tuple[int | None, int | None, bool, bool]:
    c = BeautifulSoup(str(celda), "html.parser")
    limpiar_sup_refs(c)
    raw = re.sub(r"\s+", " ", c.get_text(" ", strip=True)).strip()
    if not raw or raw in ("-", "–", "—", "?"):
        return None, None, False, False
    es_bold = bool(c.find(["b", "strong"])) or "bold" in (celda.get("style") or "").lower()
    pen = None
    m_pen = re.search(r"\(\s*(\d{1,2})\s*(?:p\.?|pen\.?)?\s*\)", raw, flags=re.IGNORECASE)
    if m_pen:
        pen = int(m_pen.group(1))
    sin_pen = re.sub(r"\([^)]*\)", "", raw).strip()
    m_gol = re.match(r"^(\d{1,2})\s*\*?$", sin_pen)
    if m_gol:
        return int(m_gol.group(1)), pen, es_bold, True
    return None, pen, es_bold, False


def extraer_penales_extra(box: Tag) -> tuple[int | None, int | None]:
    textos = [box.get_text(" ", strip=True)]
    fpen = box.find(class_=re.compile(r"\bfpen\b|\bfshootout\b|\bpenalties\b"))
    if fpen:
        textos.insert(0, fpen.get_text(" ", strip=True))
    for sib in list(box.find_next_siblings())[:2]:
        if isinstance(sib, Tag):
            cls = " ".join(sib.get("class") or [])
            if "footballbox" in cls or "vevent" in cls:
                break
            stxt = sib.get_text(" ", strip=True)
            if re.search(r"penal|penaltis?|shootout", stxt, flags=re.IGNORECASE):
                textos.append(stxt)

    for tx in textos:
        tx_n = re.sub(r"\[[^\]]*\]", "", tx)
        m = re.search(
            r"(?:tiros\s+desde\s+el\s+punto\s+penal|definici[oó]n\s+por\s+penales|tanda\s+de\s+penal(?:es|tis)|penales?|penaltis?)[^0-9]{0,30}(\d{1,2})\s*[-–—:]\s*(\d{1,2})",
            tx_n,
            flags=re.IGNORECASE,
        )
        if m:
            return int(m.group(1)), int(m.group(2))
        m2 = re.search(r"(\d{1,2})\s*[-–—:]\s*(\d{1,2})\s*(?:en\s+penales|p\.?|pen\.?)", tx_n, flags=re.IGNORECASE)
        if m2:
            return int(m2.group(1)), int(m2.group(2))
    return None, None


def extraer_entrada_equipo_celda(celda: Tag) -> dict | None:
    c = BeautifulSoup(str(celda), "html.parser")
    limpiar_sup_refs(c)
    enlaces = []
    for a in c.find_all("a", href=True):
        txt = limpiar_nombre_visible(a.get_text(" ", strip=True))
        if not txt:
            continue
        if link_es_club(a["href"], txt):
            enlaces.append((a, txt))
    if enlaces:
        a_sel, txt_sel = enlaces[0]
        if len(enlaces) > 1:
            for a_c, t_c in enlaces:
                if norm(t_c) not in ("argentina", "buenos aires", "cordoba", "rosario", "mendoza"):
                    a_sel, txt_sel = a_c, t_c
                    break
        titulo = unquote(a_sel["href"].split("/wiki/", 1)[1].split("#", 1)[0]).replace("_", " ")
        full_txt = limpiar_nombre_visible(c.get_text(" ", strip=True))
        nombre = txt_sel
        m_extra = re.search(re.escape(txt_sel) + r"\s*(\([A-Za-z\.]{1,4}\))", full_txt)
        if m_extra and m_extra.group(1).lower() not in ("(p)", "(p.)", "(l)", "(v)"):
            nombre = f"{txt_sel} {m_extra.group(1)}"
        return {
            "nombre": nombre,
            "titulo_wiki": titulo,
            "bold": celda_tiene_bold(celda, a_sel),
        }
    return None


def tabla_a_grid_con_origen(tabla: Tag) -> tuple[list[list[dict]], int, int]:
    filas_tr = [tr for tr in tabla.find_all("tr") if tr.find_parent("table") is tabla]
    grid_map: dict[tuple[int, int], dict] = {}
    max_c = 0
    for r_idx, tr in enumerate(filas_tr):
        c_idx = 0
        for cell in tr.find_all(["th", "td"], recursive=False):
            while (r_idx, c_idx) in grid_map:
                c_idx += 1
            try:
                rs = max(1, min(int(cell.get("rowspan", 1) or 1), 220))
            except (TypeError, ValueError):
                rs = 1
            try:
                cs = max(1, min(int(cell.get("colspan", 1) or 1), 40))
            except (TypeError, ValueError):
                cs = 1
            for dr in range(rs):
                for dc in range(cs):
                    grid_map[(r_idx + dr, c_idx + dc)] = {
                        "tag": cell,
                        "origin": (dr == 0 and dc == 0),
                        "r0": r_idx,
                        "c0": c_idx,
                        "rs": rs,
                        "cs": cs,
                    }
            c_idx += cs
            if c_idx > max_c:
                max_c = c_idx
    max_r = len(filas_tr)
    grid = [[grid_map.get((r, c)) for c in range(max_c)] for r in range(max_r)]
    return grid, max_r, max_c


def extraer_bracket_de_tabla(tabla: Tag) -> dict[str, list[dict]]:
    cls = " ".join(tabla.get("class") or [])
    if any(k in cls for k in ("footballbox", "infobox", "navbox")):
        return {}
    grid, max_r, max_c = tabla_a_grid_con_origen(tabla)
    if max_r < 6 or max_c < 2:
        return {}

    header_regs: list[tuple[str, int, int, int]] = []
    for r in range(min(4, max_r)):
        for c in range(max_c):
            ci = grid[r][c]
            if not ci or not ci["origin"]:
                continue
            txt = limpiar_nombre_visible(ci["tag"].get_text(" ", strip=True))
            rid = detectar_ronda_id(txt)
            if rid:
                header_regs.append((rid, r, ci["c0"], ci["c0"] + ci["cs"]))
    if not header_regs:
        return {}

    por_fila: dict[int, list] = {}
    for reg in header_regs:
        por_fila.setdefault(reg[1], []).append(reg)
    best_r = max(por_fila.keys(), key=lambda rr: len(por_fila[rr]))
    regs = sorted(por_fila[best_r], key=lambda x: x[2])
    if len(regs) < 2:
        return {}

    col_header_max = max(x[1] for x in regs)
    ronda_counts: dict[str, int] = {}
    for rid, _, _, _ in regs:
        ronda_counts[rid] = ronda_counts.get(rid, 0) + 1
    es_espejo = any(cnt > 1 for cnt in ronda_counts.values())
    if es_espejo:
        centro = max_c / 2.0
        izq = [x for x in regs if (x[2] + x[3]) / 2.0 <= centro]
        der = [x for x in regs if (x[2] + x[3]) / 2.0 > centro]
        regs = izq + der

    resultado: dict[str, list[dict]] = {}
    for rid, _, c0, c1 in regs:
        entradas: list[dict] = []
        for r in range(col_header_max + 1, max_r):
            for c in range(c0, min(c1, max_c)):
                ci = grid[r][c]
                if not ci or not ci["origin"]:
                    continue
                if ci["cs"] >= 4 and not ci["tag"].find("a", href=True):
                    continue
                ent = extraer_entrada_equipo_celda(ci["tag"])
                plain = limpiar_nombre_visible(ci["tag"].get_text(" ", strip=True))
                if not ent:
                    if es_texto_placeholder_club(plain):
                        entradas.append({"placeholder": True})
                        break
                    continue
                goles = pen = None
                sc_bold = False
                posibles_c = list(range(c + ci["cs"], min(c1 + 1, max_c)))
                if c - 1 >= max(0, c0 - 1):
                    posibles_c.append(c - 1)
                for sc_c in posibles_c:
                    sci = grid[r][sc_c]
                    if not sci or not sci["origin"] or sci["tag"] is ci["tag"]:
                        continue
                    if sci["tag"].find("a", href=True) and any(
                        link_es_club(a["href"], a.get_text(" ", strip=True))
                        for a in sci["tag"].find_all("a", href=True)
                    ):
                        continue
                    gv, pv, sb, ok_sc = parse_score_single(sci["tag"])
                    if ok_sc:
                        goles, pen, sc_bold = gv, pv, sb
                        break
                entradas.append({
                    "nombre": ent["nombre"],
                    "titulo_wiki": ent["titulo_wiki"],
                    "goles": goles,
                    "pen": pen,
                    "bold": ent["bold"] or sc_bold,
                    "placeholder": False,
                })
                break

        if len(entradas) >= 2:
            cruces = []
            for i in range(0, len(entradas) - 1, 2):
                a, b = entradas[i], entradas[i + 1]
                if a.get("placeholder") and b.get("placeholder"):
                    cruces.append({"eq1": None, "eq2": None, "g1": None, "g2": None, "p1": None, "p2": None, "ganador_lado": None, "fecha": "", "sede": ""})
                else:
                    cruces.append({
                        "eq1": None if a.get("placeholder") else {"nombre": a["nombre"], "titulo_wiki": a["titulo_wiki"]},
                        "eq2": None if b.get("placeholder") else {"nombre": b["nombre"], "titulo_wiki": b["titulo_wiki"]},
                        "g1": None if a.get("placeholder") else a["goles"],
                        "g2": None if b.get("placeholder") else b["goles"],
                        "p1": None if a.get("placeholder") else a["pen"],
                        "p2": None if b.get("placeholder") else b["pen"],
                        "ganador_lado": 1 if (not a.get("placeholder") and a["bold"] and (b.get("placeholder") or not b["bold"])) else (2 if (not b.get("placeholder") and b["bold"] and (a.get("placeholder") or not a["bold"])) else None),
                        "fecha": "",
                        "sede": "",
                    })
            if cruces:
                resultado.setdefault(rid, []).extend(cruces)
    return resultado


def extraer_partidos_de_seccion(nodos: list[Tag]) -> list[dict]:
    partidos = []

    def leer_footballbox(box: Tag) -> dict | None:
        home_el = box.find(class_=re.compile(r"\bfhome\b"))
        away_el = box.find(class_=re.compile(r"\bfaway\b"))
        score_el = box.find(class_=re.compile(r"\bfscore\b"))
        if not home_el or not away_el:
            return None
        e1 = extraer_entrada_equipo_celda(home_el)
        e2 = extraer_entrada_equipo_celda(away_el)
        if not e1 or not e2:
            return None
        sc_txt = score_el.get_text(" ", strip=True) if score_el else ""
        g1, g2, p1, p2 = parse_marcador_completo(sc_txt)
        if g1 is None and g2 is None:
            for td in box.find_all(["th", "td"]):
                if td is home_el or td is away_el:
                    continue
                t = td.get_text(" ", strip=True)
                if re.search(r"\b\d{1,2}\s*[-–—:]\s*\d{1,2}\b", t) and len(t) <= 35:
                    tg1, tg2, tp1, tp2 = parse_marcador_completo(t)
                    if tg1 is not None:
                        g1, g2 = tg1, tg2
                        if p1 is None:
                            p1, p2 = tp1, tp2
                        break
        if p1 is None:
            p1, p2 = extraer_penales_extra(box)
        date_el = box.find(class_=re.compile(r"\bfdate\b"))
        stad_el = box.find(class_=re.compile(r"\bflocation\b|\blocation\b|\bfstadium\b"))
        fecha = limpiar_nombre_visible(date_el.get_text(" ", strip=True)) if date_el else ""
        sede = limpiar_nombre_visible(stad_el.get_text(" ", strip=True)) if stad_el else ""
        return {
            "eq1": {"nombre": e1["nombre"], "titulo_wiki": e1["titulo_wiki"]},
            "eq2": {"nombre": e2["nombre"], "titulo_wiki": e2["titulo_wiki"]},
            "g1": g1, "g2": g2, "p1": p1, "p2": p2,
            "ganador_lado": 1 if (e1["bold"] and not e2["bold"]) else (2 if (e2["bold"] and not e1["bold"]) else None),
            "fecha": fecha[:50],
            "sede": sede[:70],
        }

    vistos_box = set()
    for nodo in nodos:
        if not isinstance(nodo, Tag):
            continue
        boxes = []
        if "footballbox" in (nodo.get("class") or []) or "vevent" in (nodo.get("class") or []):
            boxes.append(nodo)
        boxes.extend(nodo.find_all(class_=re.compile(r"\bfootballbox\b|\bvevent\b")))
        for b in boxes:
            if id(b) in vistos_box:
                continue
            vistos_box.add(id(b))
            p = leer_footballbox(b)
            if p:
                partidos.append(p)

        tablas = []
        if nodo.name == "table" and "vevent" not in (nodo.get("class") or []):
            tablas.append(nodo)
        tablas.extend(t for t in nodo.find_all("table") if "vevent" not in (t.get("class") or []))
        for t in tablas:
            cls = " ".join(t.get("class") or [])
            if any(k in cls for k in ("footballbox", "infobox", "navbox")):
                continue
            filas = t.find_all("tr")
            if len(filas) < 2:
                continue
            headers = [norm(c.get_text(" ", strip=True)) for c in filas[0].find_all(["th", "td"], recursive=False)]
            idx_e1 = next((i for i, h in enumerate(headers) if any(k in h for k in ("local", "equipo 1", "equipo a", "club 1"))), None)
            idx_e2 = next((i for i, h in enumerate(headers) if any(k in h for k in ("visitante", "equipo 2", "equipo b", "club 2"))), None)
            idx_res = next((i for i, h in enumerate(headers) if any(k in h for k in ("resultado", "marcador", "score", "res"))), None)
            idx_f = next((i for i, h in enumerate(headers) if "fecha" in h), None)
            idx_s = next((i for i, h in enumerate(headers) if any(k in h for k in ("estadio", "sede", "ciudad"))), None)
            cols_ignorar = {i for i, h in enumerate(headers) if any(k in h for k in ("fecha", "hora", "estadio", "sede", "ciudad", "arbitro", "tv", "canal", "transmision"))}

            for tr in filas[1:]:
                celdas = tr.find_all(["td", "th"], recursive=False)
                if len(celdas) < 2:
                    continue
                e1 = e2 = None
                if idx_e1 is not None and idx_e2 is not None and len(celdas) > max(idx_e1, idx_e2):
                    e1 = extraer_entrada_equipo_celda(celdas[idx_e1])
                    e2 = extraer_entrada_equipo_celda(celdas[idx_e2])
                else:
                    # Fallback para tablas recien sorteadas tipo "Equipo | vs. | Equipo" o "Llave | Equipo 1 | Equipo 2"
                    row_txt_n = norm(tr.get_text(" ", strip=True))
                    if not any(tok in row_txt_n for tok in (" vs", " v ", "-", "–")) and idx_res is None:
                        continue
                    cands = []
                    for ci, c_tag in enumerate(celdas):
                        if ci in cols_ignorar:
                            continue
                        ent = extraer_entrada_equipo_celda(c_tag)
                        if ent:
                            cands.append((ci, ent))
                    if len(cands) >= 2:
                        e1, e2 = cands[0][1], cands[1][1]
                if not e1 or not e2:
                    continue
                if clave_estricta(e1["nombre"]) == clave_estricta(e2["nombre"]):
                    continue
                g1 = g2 = p1 = p2 = None
                if idx_res is not None and len(celdas) > idx_res:
                    g1, g2, p1, p2 = parse_marcador_completo(celdas[idx_res].get_text(" ", strip=True))
                if g1 is None:
                    for ci, c_tag in enumerate(celdas):
                        if ci in cols_ignorar or ci in (idx_e1, idx_e2):
                            continue
                        ct = c_tag.get_text(" ", strip=True)
                        if re.search(r"\b\d{1,2}\s*[-–—:]\s*\d{1,2}\b", ct) and len(ct) <= 30:
                            tg1, tg2, tp1, tp2 = parse_marcador_completo(ct)
                            if tg1 is not None:
                                g1, g2 = tg1, tg2
                                if p1 is None:
                                    p1, p2 = tp1, tp2
                                break
                fecha = limpiar_nombre_visible(celdas[idx_f].get_text(" ", strip=True)) if (idx_f is not None and len(celdas) > idx_f) else ""
                sede = limpiar_nombre_visible(celdas[idx_s].get_text(" ", strip=True)) if (idx_s is not None and len(celdas) > idx_s) else ""
                partidos.append({
                    "eq1": {"nombre": e1["nombre"], "titulo_wiki": e1["titulo_wiki"]},
                    "eq2": {"nombre": e2["nombre"], "titulo_wiki": e2["titulo_wiki"]},
                    "g1": g1, "g2": g2, "p1": p1, "p2": p2,
                    "ganador_lado": 1 if (e1["bold"] and not e2["bold"]) else (2 if (e2["bold"] and not e1["bold"]) else None),
                    "fecha": fecha[:50],
                    "sede": sede[:70],
                })

    # Fallback para listas <ul>/<li> recien sorteadas tipo "Boca Juniors vs. Midland"
    if not partidos:
        for nodo in nodos:
            if not isinstance(nodo, Tag):
                continue
            lis = [nodo] if nodo.name == "li" else nodo.find_all("li")
            for li in lis:
                txt_li = li.get_text(" ", strip=True)
                if not re.search(r"\bvs\.?\b|\sv\.\s|[-–—]", txt_li, flags=re.IGNORECASE):
                    continue
                enlaces = []
                for a in li.find_all("a", href=True):
                    t = limpiar_nombre_visible(a.get_text(" ", strip=True))
                    if t and link_es_club(a["href"], t):
                        enlaces.append((t, unquote(a["href"].split("/wiki/", 1)[1].split("#", 1)[0]).replace("_", " ")))
                if len(enlaces) == 2 and clave_estricta(enlaces[0][0]) != clave_estricta(enlaces[1][0]):
                    partidos.append({
                        "eq1": {"nombre": enlaces[0][0], "titulo_wiki": enlaces[0][1]},
                        "eq2": {"nombre": enlaces[1][0], "titulo_wiki": enlaces[1][1]},
                        "g1": None, "g2": None, "p1": None, "p2": None,
                        "ganador_lado": None, "fecha": "", "sede": "",
                    })
    return partidos


def extraer_todo_de_html(html_text: str) -> tuple[dict[str, list[dict]], dict[str, list[dict]], str, list[str]]:
    soup = BeautifulSoup(html_text, "html.parser")
    bracket_por_ronda: dict[str, list[dict]] = {r["id"]: [] for r in RONDAS_DEF}
    secciones_por_ronda: dict[str, list[dict]] = {r["id"]: [] for r in RONDAS_DEF}
    debug_info = ""
    headings = [limpiar_nombre_visible(h.get_text(" ", strip=True)) for h in soup.find_all(["h2", "h3"])][:18]

    # 1) Buscar tablas de cuadro de desarrollo
    tablas_cuadro: list[Tag] = []
    for h in soup.find_all(["h2", "h3"]):
        ht = norm(h.get_text(" ", strip=True))
        if any(k in ht for k in ("cuadro de desarrollo", "cuadro", "llaves", "esquema")):
            nivel = int(h.name[1])
            nodo = h.parent if (h.parent and "mw-heading" in (h.parent.get("class") or [])) else h
            for sib in nodo.find_next_siblings():
                tag_h = sib if sib.name in ("h2", "h3") else sib.find(["h2", "h3"]) if "mw-heading" in (sib.get("class") or []) else None
                if tag_h and int(tag_h.name[1]) <= nivel:
                    break
                if sib.name == "table":
                    tablas_cuadro.append(sib)
                elif isinstance(sib, Tag):
                    tablas_cuadro.extend(sib.find_all("table"))
    if not tablas_cuadro:
        for t in soup.find_all("table"):
            head_txt = " ".join(norm(c.get_text(" ", strip=True)) for c in t.find_all("tr")[:3])
            if sum(1 for k in ("32avos", "treintaidosavos", "16avos", "dieciseisavos", "octavos", "cuartos", "semifinal", "final") if k in head_txt) >= 2:
                tablas_cuadro.append(t)

    for idx, t in enumerate(tablas_cuadro):
        res_t = extraer_bracket_de_tabla(t)
        if res_t:
            for rid, cruces in res_t.items():
                bracket_por_ronda.setdefault(rid, []).extend(cruces)
        elif idx == 0 and not debug_info:
            rows = []
            for tr in t.find_all("tr")[:4]:
                vals = [limpiar_nombre_visible(c.get_text(" ", strip=True))[:22] for c in tr.find_all(["th", "td"], recursive=False)[:10]]
                if any(vals):
                    rows.append(" | ".join(vals))
            debug_info = " ; ".join(rows)

    # 2) Buscar secciones por ronda
    for h in soup.find_all(["h2", "h3", "h4"]):
        rid = detectar_ronda_id(h.get_text(" ", strip=True))
        if not rid:
            continue
        nivel = int(h.name[1])
        nodo = h.parent if (h.parent and "mw-heading" in (h.parent.get("class") or [])) else h
        nodos_sec = []
        for sib in nodo.find_next_siblings():
            tag_h = sib if sib.name in ("h2", "h3", "h4") else sib.find(["h2", "h3", "h4"]) if "mw-heading" in (sib.get("class") or []) else None
            if tag_h and int(tag_h.name[1]) <= nivel:
                break
            nodos_sec.append(sib)
        pts = extraer_partidos_de_seccion(nodos_sec)
        if pts:
            secciones_por_ronda[rid].extend(pts)

    return bracket_por_ronda, secciones_por_ronda, debug_info, headings


def buscar_subpaginas_edicion(html_text: str, edicion: int) -> list[str]:
    soup = BeautifulSoup(html_text, "html.parser")
    encontrados: list[str] = []
    ed_str = str(edicion)
    for a in soup.find_all("a", href=True):
        href = a["href"]
        if not href.startswith("/wiki/"):
            continue
        titulo = unquote(href.split("/wiki/", 1)[1].split("#", 1)[0]).replace("_", " ")
        tn = norm(titulo)
        if ed_str not in tn or "copa argentina" not in tn:
            continue
        if any(tn.startswith(p) for p in ("archivo:", "file:", "categoría:", "categoria:", "ayuda:", "plantilla:", "wikiproyecto:")):
            continue
        if any(k in tn for k in ("fase final", "treintaidosavos", "dieciseisavos", "octavos", "cuadro", "llaves")):
            if titulo not in encontrados:
                encontrados.append(titulo)
    return encontrados[:3]


def par_key(eq_a: dict | None, eq_b: dict | None) -> frozenset[str] | None:
    if not eq_a or not eq_b:
        return None
    return frozenset([clave_estricta(eq_a["nombre"]), clave_estricta(eq_b["nombre"])])


def dedup_cruces(lista: list[dict]) -> list[dict]:
    salida: list[dict] = []
    pos_por_par: dict[frozenset[str], int] = {}
    for c in lista:
        pk = par_key(c.get("eq1"), c.get("eq2"))
        if not pk:
            salida.append(c)
            continue
        if pk not in pos_por_par:
            pos_por_par[pk] = len(salida)
            salida.append(dict(c))
            continue
        prev = salida[pos_por_par[pk]]
        # Completar datos faltantes respetando orden eq1/eq2
        mismo_orden = clave_estricta(prev["eq1"]["nombre"]) == clave_estricta(c["eq1"]["nombre"])
        if prev.get("g1") is None and c.get("g1") is not None:
            if mismo_orden:
                prev["g1"], prev["g2"], prev["p1"], prev["p2"] = c["g1"], c["g2"], c["p1"], c["p2"]
            else:
                prev["g1"], prev["g2"], prev["p1"], prev["p2"] = c["g2"], c["g1"], c["p2"], c["p1"]
        elif prev.get("p1") is None and c.get("p1") is not None:
            if mismo_orden:
                prev["p1"], prev["p2"] = c["p1"], c["p2"]
            else:
                prev["p1"], prev["p2"] = c["p2"], c["p1"]
        if not prev.get("fecha") and c.get("fecha"):
            prev["fecha"] = c["fecha"]
        if not prev.get("sede") and c.get("sede"):
            prev["sede"] = c["sede"]
        if not prev.get("ganador_lado") and c.get("ganador_lado"):
            prev["ganador_lado"] = c["ganador_lado"] if mismo_orden else (2 if c["ganador_lado"] == 1 else 1)
    return salida


def contar_validos(b_res: dict[str, list[dict]], s_res: dict[str, list[dict]]) -> tuple[int, int]:
    d32_b = sum(1 for c in dedup_cruces(b_res.get("32avos", [])) if c.get("eq1") and c.get("eq2"))
    d32_s = sum(1 for c in dedup_cruces(s_res.get("32avos", [])) if c.get("eq1") and c.get("eq2"))
    tot_b = sum(1 for r in RONDAS_DEF for c in dedup_cruces(b_res.get(r["id"], [])) if c.get("eq1") and c.get("eq2"))
    tot_s = sum(1 for r in RONDAS_DEF for c in dedup_cruces(s_res.get(r["id"], [])) if c.get("eq1") and c.get("eq2"))
    return max(d32_b, d32_s), max(tot_b, tot_s)


def merge_rondas_dict(dest: dict[str, list[dict]], extra: dict[str, list[dict]]) -> None:
    for r in RONDAS_DEF:
        rid = r["id"]
        if extra.get(rid):
            dest[rid] = dedup_cruces(dest.get(rid, []) + extra[rid])


def cargar_referencias() -> tuple[dict, dict, list[dict], dict]:
    modelo_map: dict[str, dict] = {}
    if DATOS_WEB_PATH.exists():
        d = json.loads(DATOS_WEB_PATH.read_text(encoding="utf-8"))
        for eq in d.get("equipos", []):
            for k in (
                clave_club_match(eq.get("nombre", "")),
                clave_estricta(eq.get("nombre", "")),
                clave_estricta(eq.get("slug", "").replace("-", " ")),
            ):
                if k:
                    modelo_map[k] = eq

    juego_map: dict[str, dict] = {}
    juego_lista: list[dict] = []
    if ESCUDOS_JUEGO_PATH.exists():
        j = json.loads(ESCUDOS_JUEGO_PATH.read_text(encoding="utf-8"))
        for cl in j.get("clubes", []):
            juego_lista.append(cl)
            nom = cl.get("nombre", "")
            ciu = cl.get("ciudad", "")
            for k in (
                clave_club_match(nom),
                clave_estricta(nom),
                clave_estricta(f"{nom} {ciu}") if ciu else "",
            ):
                if k and k not in juego_map:
                    juego_map[k] = cl

    escudos_locales: dict[str, str] = {}
    if ESCUDOS_DIR.exists():
        for p in ESCUDOS_DIR.iterdir():
            if p.is_file() and p.suffix.lower() in (".svg", ".png", ".webp"):
                raw_stem = p.stem.replace("-", " ")
                for k in (
                    norm_limpio(raw_stem),
                    clave_estricta(raw_stem),
                    compactar_siglas(norm_limpio(raw_stem)),
                ):
                    if k:
                        escudos_locales[k] = f"escudos/{p.name}"

    return modelo_map, juego_map, juego_lista, escudos_locales


def buscar_en_juego_fuzzy(nombre: str, titulo: str, juego_lista: list[dict]) -> dict | None:
    cl_n = clave_estricta(nombre)
    cl_t = clave_estricta(titulo) if titulo else ""
    base_nombre = re.sub(r"\s*\([^)]*\)\s*", " ", nombre).strip()
    base_k = clave_estricta(base_nombre)

    m_par = re.search(r"\(([^)]+)\)", nombre)
    ciudad_hint = ""
    if m_par:
        inner = m_par.group(1).strip().lower()
        ciudad_hint = ABREV_CIUDADES.get(inner, inner)

    for cl in juego_lista:
        jn = clave_estricta(cl.get("nombre", ""))
        jciu = norm_limpio(cl.get("ciudad", ""))
        if not jn:
            continue
        if jn == cl_n or (cl_t and jn == cl_t):
            return cl
        if base_k and ciudad_hint and (base_k in jn or jn in base_k):
            if ciudad_hint in jn or ciudad_hint in jciu or (len(ciudad_hint) == 1 and jciu.startswith(ciudad_hint)):
                return cl
        if not m_par and base_k and len(base_k) >= 7:
            if base_k == jn or base_k == clave_estricta(cl.get("nombre", "").replace("Club ", "")):
                return cl
    return None


def resolver_equipo(info: dict, modelo_map: dict, juego_map: dict, juego_lista: list[dict], escudos_locales: dict) -> dict:
    nombre = info["nombre"]
    titulo = info.get("titulo_wiki", "")
    cands = list(dict.fromkeys(c for c in (
        clave_club_match(nombre),
        clave_estricta(nombre),
        clave_club_match(titulo) if titulo else "",
        clave_estricta(titulo) if titulo else "",
    ) if c))

    eq_mod = next((modelo_map[c] for c in cands if c in modelo_map), None)
    cl_juego = next((juego_map[c] for c in cands if c in juego_map), None)
    if not cl_juego:
        cl_juego = buscar_en_juego_fuzzy(nombre, titulo, juego_lista)

    img = ""
    if eq_mod and eq_mod.get("escudo"):
        ruta_mod = str(eq_mod["escudo"]).lstrip("./").replace("\\", "/")
        if (ROOT / "web" / ruta_mod).exists():
            img = ruta_mod
    if not img and cl_juego and cl_juego.get("img"):
        ruta_j = str(cl_juego["img"]).lstrip("./").replace("\\", "/")
        if (ROOT / "web" / ruta_j).exists():
            img = ruta_j
    if not img:
        for c in cands:
            if c in escudos_locales:
                img = escudos_locales[c]
                break

    nivel = 5
    division = "Otro / Regional"
    if cl_juego:
        nivel = int(cl_juego.get("nivel") or 4)
        division = cl_juego.get("division") or division
    elif eq_mod and eq_mod.get("activo"):
        nivel = 1
        division = "Primera División"
    elif eq_mod:
        nivel = 2
        division = "Ascenso (hist. LPF)"

    cid = hashlib.md5(clave_estricta(titulo or nombre).encode("utf-8")).hexdigest()[:10]
    return {
        "id": cid,
        "nombre": nombre,
        "titulo_wiki": titulo,
        "img": img,
        "division": division,
        "nivel": nivel,
        "equipo_modelo_id": eq_mod.get("id") if eq_mod else None,
        "equipo_modelo_nombre": eq_mod.get("nombre") if eq_mod else None,
        "elo_modelo": round(float(eq_mod["elo"]), 1) if (eq_mod and eq_mod.get("elo") is not None) else None,
    }


def determinar_ganador(id1: str | None, id2: str | None, g1, g2, p1, p2, lado_bold) -> str | None:
    if not id1 or not id2:
        return None
    if g1 is not None and g2 is not None:
        if g1 > g2:
            return id1
        if g2 > g1:
            return id2
        if p1 is not None and p2 is not None:
            if p1 > p2:
                return id1
            if p2 > p1:
                return id2
    if lado_bold == 1:
        return id1
    if lado_bold == 2:
        return id2
    return None


def alinear_cuadro_desde_final(rondas_out: list[dict]) -> tuple[int, int]:
    matched_edges = 0
    total_edges = 0
    for i in range(len(rondas_out) - 1, 0, -1):
        padres = rondas_out[i]["cruces"]
        hijos = rondas_out[i - 1]["cruces"]
        if not padres or not hijos:
            continue
        if not any(p.get("eq1") or p.get("eq2") for p in padres):
            continue

        usados: set[int] = set()
        nuevos_hijos: list[dict | None] = [None] * len(hijos)

        def buscar_hijo(eq_id: str | None) -> int | None:
            if not eq_id:
                return None
            for idx_h, h in enumerate(hijos):
                if idx_h not in usados and h.get("ganador") == eq_id:
                    return idx_h
            for idx_h, h in enumerate(hijos):
                if idx_h not in usados and (h.get("eq1") == eq_id or h.get("eq2") == eq_id):
                    return idx_h
            return None

        for p_idx, p in enumerate(padres):
            for lado, eq_id in ((0, p.get("eq1")), (1, p.get("eq2"))):
                dest = 2 * p_idx + lado
                if dest >= len(nuevos_hijos) or not eq_id:
                    continue
                total_edges += 1
                idx_h = buscar_hijo(eq_id)
                if idx_h is not None:
                    usados.add(idx_h)
                    nuevos_hijos[dest] = hijos[idx_h]
                    matched_edges += 1
                    if not nuevos_hijos[dest].get("ganador"):
                        nuevos_hijos[dest]["ganador"] = eq_id
                        nuevos_hijos[dest]["estado"] = "finalizado"

        restantes = [h for idx_h, h in enumerate(hijos) if idx_h not in usados]
        ri = 0
        for idx_n in range(len(nuevos_hijos)):
            if nuevos_hijos[idx_n] is None and ri < len(restantes):
                nuevos_hijos[idx_n] = restantes[ri]
                ri += 1

        final_hijos = []
        for slot_n, h in enumerate(nuevos_hijos):
            if h is not None:
                h["slot"] = slot_n
                final_hijos.append(h)
        rondas_out[i - 1]["cruces"] = final_hijos
    return matched_edges, total_edges


def payload_comparable(d: dict) -> dict:
    copia = dict(d)
    copia.pop("generado_en", None)
    return copia


def obtener_html_con_cache(session: requests.Session, cache: dict, titulo: str, forzar_red: bool) -> tuple[str | None, str | None]:
    key = f"html::{titulo}"
    if not forzar_red and key in cache:
        return cache[key]["titulo"], cache[key]["html"]
    print(f"Consultando Wikipedia: {titulo}...")
    t_real, html = parsear_html(session, titulo)
    time.sleep(0.5)
    if html:
        cache[key] = {"titulo": t_real or titulo, "html": html}
        CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
        CACHE_PATH.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
    return t_real, html


def main() -> None:
    parser = argparse.ArgumentParser(description="Generar web/copa_argentina.json detectando automaticamente la edicion mas nueva sorteada.")
    parser.add_argument("--edicion", default="auto", help="'auto' (por defecto) o un ano especifico ej. 2027.")
    parser.add_argument("--refresh", action="store_true", help="Fuerza consultar Wikipedia sin usar cache.")
    parser.add_argument("--forzar", action="store_true", help="Permite reemplazar una edicion mas nueva por una anterior.")
    args = parser.parse_args()

    json_actual = None
    edicion_actual = 0
    if OUT_JSON.exists():
        try:
            json_actual = json.loads(OUT_JSON.read_text(encoding="utf-8"))
            edicion_actual = int(json_actual.get("edicion") or 0)
        except Exception:
            json_actual = None
            edicion_actual = 0

    if str(args.edicion).lower() == "auto":
        anio_hoy = datetime.now().year
        anios_candidatos = [anio_hoy + 1, anio_hoy, anio_hoy - 1]
    else:
        anios_candidatos = [int(args.edicion)]

    cache = {}
    if CACHE_PATH.exists():
        try:
            cache = json.loads(CACHE_PATH.read_text(encoding="utf-8"))
        except Exception:
            cache = {}

    session = requests.Session()
    edicion_elegida = 0
    titulo_elegido = ""
    bracket_elegido: dict[str, list[dict]] = {}
    secciones_elegidas: dict[str, list[dict]] = {}

    for ed in anios_candidatos:
        forzar_red = args.refresh or (str(args.edicion).lower() == "auto" and ed > edicion_actual)
        b_acum: dict[str, list[dict]] = {r["id"]: [] for r in RONDAS_DEF}
        s_acum: dict[str, list[dict]] = {r["id"]: [] for r in RONDAS_DEF}
        titulos_visitados = set()
        titulo_principal = ""
        dbg_ed = ""
        heads_ed: list[str] = []

        titulos_base = [
            f"Copa Argentina {ed}",
            f"Fase final de la Copa Argentina {ed}",
            f"Anexo:Copa Argentina {ed}",
        ]
        cola = list(titulos_base)

        while cola:
            titulo = cola.pop(0)
            if titulo in titulos_visitados:
                continue
            titulos_visitados.add(titulo)
            t_real, html = obtener_html_con_cache(session, cache, titulo, forzar_red)
            if not html:
                continue
            if not titulo_principal:
                titulo_principal = t_real or titulo
            b_res, s_res, dbg, heads = extraer_todo_de_html(html)
            merge_rondas_dict(b_acum, b_res)
            merge_rondas_dict(s_acum, s_res)
            if dbg and not dbg_ed:
                dbg_ed = dbg
            if heads and not heads_ed:
                heads_ed = heads

            v32, tot = contar_validos(b_acum, s_acum)
            if v32 >= 32:
                break
            if titulo in titulos_base[:2]:
                for sub_t in buscar_subpaginas_edicion(html, ed):
                    if sub_t not in titulos_visitados and sub_t not in cola:
                        cola.append(sub_t)

        v32, tot = contar_validos(b_acum, s_acum)
        if titulo_principal:
            print(f"  -> Edicion {ed} ({titulo_principal}): 32avos={v32}/32 | total validos={tot}")
        else:
            print(f"  -> Edicion {ed}: sin pagina en Wikipedia todavia")

        # Umbral: al menos 24 cruces reales de 32avos (o 28 en total) para considerar el cuadro sorteado
        if v32 >= 24 or tot >= 28:
            edicion_elegida = ed
            titulo_elegido = titulo_principal
            bracket_elegido = b_acum
            secciones_elegidas = s_acum
            break
        elif titulo_principal and not args.edicion.isdigit() and ed > edicion_actual:
            print(f"     [INFO] {titulo_principal} existe pero aun no tiene >=24 cruces de 32avos.")
            if heads_ed:
                print(f"     Secciones vistas: {', '.join(heads_ed[:10])}")
            if dbg_ed:
                print(f"     Snippet tabla: {dbg_ed[:220]}")

    if not edicion_elegida:
        if json_actual:
            print(f"\nNo se encontro una edicion valida para reemplazar. Se conserva Copa Argentina {edicion_actual}.")
            return
        print("ERROR: No se encontro ningun cuadro sorteado de Copa Argentina.")
        raise SystemExit(1)

    if str(args.edicion).lower() == "auto" and not args.forzar and edicion_actual and edicion_elegida < edicion_actual:
        print(f"\nSe conserva la edicion actual ({edicion_actual}) porque la detectada ({edicion_elegida}) es anterior.")
        return

    modelo_map, juego_map, juego_lista, escudos_locales = cargar_referencias()
    equipos_out: dict[str, dict] = {}

    def registrar_equipo(info: dict | None) -> str | None:
        if not info or not info.get("nombre"):
            return None
        res = resolver_equipo(info, modelo_map, juego_map, juego_lista, escudos_locales)
        eid = res["id"]
        if eid not in equipos_out:
            equipos_out[eid] = res
        return eid

    rondas_out = []
    for rdef in RONDAS_DEF:
        rid = rdef["id"]
        esperados = rdef["esperados"]
        br = dedup_cruces(bracket_elegido.get(rid, []))
        sec = dedup_cruces(secciones_elegidas.get(rid, []))

        sec_map = {}
        for p in sec:
            pk = par_key(p.get("eq1"), p.get("eq2"))
            if pk:
                sec_map[pk] = p

        br_valid = sum(1 for c in br if c.get("eq1") and c.get("eq2"))
        sec_valid = sum(1 for c in sec if c.get("eq1") and c.get("eq2"))
        # Preferir bracket si trae la ronda completa (respeta orden exacto de la llave)
        if br_valid >= esperados:
            cruces_base = br
            origen = "bracket"
        elif sec_valid >= br_valid and sec_valid > 0:
            cruces_base = sec
            origen = "secciones"
        else:
            cruces_base = br if br else sec
            origen = "bracket" if br else ("secciones" if sec else "vacio")

        cruces_finales = []
        for idx, c in enumerate(cruces_base[:esperados]):
            eq1_info = c.get("eq1")
            eq2_info = c.get("eq2")
            g1, g2, p1, p2 = c.get("g1"), c.get("g2"), c.get("p1"), c.get("p2")
            lado_bold = c.get("ganador_lado")
            fecha = c.get("fecha", "")
            sede = c.get("sede", "")

            pk = par_key(eq1_info, eq2_info)
            if pk and pk in sec_map:
                sp = sec_map[pk]
                mismo = clave_estricta(sp["eq1"]["nombre"]) == clave_estricta(eq1_info["nombre"])
                if g1 is None and sp.get("g1") is not None:
                    g1, g2, p1, p2 = (sp["g1"], sp["g2"], sp["p1"], sp["p2"]) if mismo else (sp["g2"], sp["g1"], sp["p2"], sp["p1"])
                elif p1 is None and sp.get("p1") is not None:
                    p1, p2 = (sp["p1"], sp["p2"]) if mismo else (sp["p2"], sp["p1"])
                if not fecha:
                    fecha = sp.get("fecha", "")
                if not sede:
                    sede = sp.get("sede", "")

            id1 = registrar_equipo(eq1_info)
            id2 = registrar_equipo(eq2_info)
            ganador = determinar_ganador(id1, id2, g1, g2, p1, p2, lado_bold)
            estado = "finalizado" if ganador else ("pendiente" if (id1 and id2) else "por_definir")

            cruces_finales.append({
                "slot": idx,
                "eq1": id1,
                "eq2": id2,
                "g1": g1,
                "g2": g2,
                "p1": p1,
                "p2": p2,
                "ganador": ganador,
                "estado": estado,
                "fecha": fecha,
                "sede": sede,
            })

        # Rellenar siempre hasta 'esperados' para que el cuadro se dibuje completo
        while len(cruces_finales) < esperados:
            cruces_finales.append({
                "slot": len(cruces_finales),
                "eq1": None,
                "eq2": None,
                "g1": None,
                "g2": None,
                "p1": None,
                "p2": None,
                "ganador": None,
                "estado": "por_definir",
                "fecha": "",
                "sede": "",
            })

        rondas_out.append({
            "id": rid,
            "nombre": rdef["nombre"],
            "nombre_corto": rdef["nombre_corto"],
            "esperados": esperados,
            "cruces": cruces_finales,
            "_origen": origen,
        })

    matched_edges, total_edges = alinear_cuadro_desde_final(rondas_out)

    # Propagar ganadores ya conocidos hacia la ronda siguiente si venia vacia
    for i in range(1, len(rondas_out)):
        prev_c = rondas_out[i - 1]["cruces"]
        cur_c = rondas_out[i]["cruces"]
        for slot_i, m in enumerate(cur_c):
            w1 = prev_c[2 * slot_i]["ganador"]
            w2 = prev_c[2 * slot_i + 1]["ganador"]
            if not m["eq1"] and w1:
                m["eq1"] = w1
            if not m["eq2"] and w2:
                m["eq2"] = w2
            if not m["ganador"]:
                m["estado"] = "pendiente" if (m["eq1"] and m["eq2"]) else "por_definir"

    campeon = rondas_out[-1]["cruces"][0].get("ganador") if (rondas_out and rondas_out[-1]["cruces"]) else None
    resumen_origen = [(r["nombre_corto"], sum(1 for c in r["cruces"] if c["eq1"] and c["eq2"]), r["esperados"], r.pop("_origen")) for r in rondas_out]

    nuevo_payload = {
        "edicion": edicion_elegida,
        "fuente": titulo_elegido,
        "generado_en": datetime.now().strftime("%Y-%m-%d"),
        "campeon": campeon,
        "equipos": equipos_out,
        "rondas": rondas_out,
    }

    if json_actual and payload_comparable(nuevo_payload) == payload_comparable(json_actual):
        print(f"\nSin cambios respecto al JSON actual (Copa Argentina {edicion_elegida}). No se reescribe.")
        return

    OUT_JSON.write_text(json.dumps(nuevo_payload, ensure_ascii=False, indent=2), encoding="utf-8")

    con_modelo = sum(1 for e in equipos_out.values() if e["elo_modelo"] is not None)
    con_img = sum(1 for e in equipos_out.values() if e["img"])
    sin_img = [e["nombre"] for e in equipos_out.values() if not e["img"]]
    jugados = sum(1 for r in rondas_out for c in r["cruces"] if c["ganador"])

    print("\n=== RESUMEN COPA ARGENTINA (AUTO) ===")
    print(f"Edicion elegida: {edicion_elegida} ({titulo_elegido})")
    if total_edges:
        print(f"Enlaces del arbol alineados: {matched_edges}/{total_edges}")
    for nc, cant, esp, ori in resumen_origen:
        print(f"  - {nc}: {cant}/{esp} cruces con ambos clubes (origen: {ori})")
    print(f"Partidos finalizados: {jugados}/63")
    print(f"Clubes unicos: {len(equipos_out)} | Con Elo modelo: {con_modelo} | Con escudo local: {con_img}")
    if campeon and campeon in equipos_out:
        print(f"Campeon: {equipos_out[campeon]['nombre']}")
    if sin_img:
        print(f"Sin escudo local ({len(sin_img)}): {', '.join(sin_img[:20])}" + ("..." if len(sin_img) > 20 else ""))
    if rondas_out and rondas_out[0]["cruces"]:
        print("Muestra primeros 3 cruces de 32avos:")
        for c in rondas_out[0]["cruces"][:3]:
            n1 = equipos_out[c["eq1"]]["nombre"] if c["eq1"] in equipos_out else "Por definir"
            n2 = equipos_out[c["eq2"]]["nombre"] if c["eq2"] in equipos_out else "Por definir"
            print(f"  * {n1} vs {n2} ({c['estado']})")


if __name__ == "__main__":
    main()