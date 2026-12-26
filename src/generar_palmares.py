from __future__ import annotations

from datetime import date
import html
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
DATOS_PATH = WEB / "datos_web.json"
INFO_PATH = WEB / "clubes_info.json"
OUT_PATH = WEB / "palmares.json"

USER_AGENT = "LPFEstadisticasApp/1.0 (https://es.wikipedia.org/; proyecto-educativo)"
WIKI_API = "https://es.wikipedia.org/w/api.php"

YEAR_RE = re.compile(r"\b(?:18|19|20)\d{2}(?:\s*[-\u2013/]\s*(?:\d{2}|\d{4}))?\b")

SKIP_HEADING_RE = re.compile(
    r"(?:femenin|reserva|tercera|inferior|juvenil|formativ|amistoso|no oficial|"
    r"basquet|baloncesto|voley|voleibol|futsal|handball|hockey|rugby|tenis|"
    r"natacion|atletismo|patin|boxeo|otros deportes|otras disciplinas|distincion|"
    r"record|premios|individual|sub[\s\-]?(?:23|20|19|18|17|16|15)|playa|esport|"
    r"e-sport|segunda div|tercera div|cuarta div|otras div|otras categ|"
    r"torneos de ascenso|ascenso|regional|subcampe|participacion|cronolog|resumen)"
)

SKIP_LINE_RE = re.compile(
    r"(?:subcampe|subtitul|finalista|tercer puesto|femenin|reserva|tercera|juvenil|"
    r"inferior|amistoso|no oficial|sub[\s\-]?(?:23|20|19|18|17|16|15)|playa|futsal|"
    r"primera\s+(?:division\s+)?[bcd]\b|primera\s+nacional\b|\bb\s+nacional\b|"
    r"segunda\s+division|tercera\s+division|cuarta\s+division|torneo\s+argentino\s+[ab]|"
    r"torneo\s+federal|copa\s+argentina\s+de\s+(?:futsal|basquet))"
)

# (tipo, nombre_canonico, ambito, patron_normalizado)
COMP_PATTERNS = [
    ("supercopa_int", "Supercopa Internacional", "nacional", r"supercopa internacional"),
    ("supercopa_arg", "Supercopa Argentina", "nacional", r"supercopa argentina"),
    ("supercopa_sud", "Supercopa Sudamericana", "internacional", r"supercopa sudamericana|supercopa joao havelange"),
    ("recopa", "Recopa Sudamericana", "internacional", r"recopa sudamericana"),
    ("master_supercopa", "Copa M\u00e1ster de Supercopa", "internacional", r"copa master de supercopa"),
    ("master_supercopa", "Copa M\u00e1ster de Conmebol", "internacional", r"copa master de conmebol"),
    ("copa_oro", "Copa de Oro Nicol\u00e1s Leoz", "internacional", r"copa de oro"),
    ("mercosur", "Copa Mercosur", "internacional", r"copa mercosur"),
    ("suruga", "Copa J.League-Sudamericana", "internacional", r"suruga bank|j\s*league\s*sudamericana"),
    ("conmebol", "Copa Conmebol", "internacional", r"copa conmebol"),
    ("interamericana", "Copa Interamericana", "internacional", r"copa interamericana"),
    ("mundial_clubes", "Mundial de Clubes", "internacional", r"mundial de clubes"),
    ("intercontinental", "Copa Intercontinental", "internacional", r"copa intercontinental|europea\s*sudamericana"),
    ("libertadores", "Copa Libertadores", "internacional", r"copa libertadores"),
    ("sudamericana", "Copa Sudamericana", "internacional", r"copa sudamericana"),
    ("trofeo_campeones", "Trofeo de Campeones", "nacional", r"trofeo de campeones"),
    ("copa_liga", "Copa de la Liga Profesional", "nacional", r"copa de la liga|copa diego armando maradona"),
    ("copa_liga", "Copa de la Superliga", "nacional", r"copa de la superliga"),
    ("copa_argentina", "Copa Argentina", "nacional", r"copa argentina"),
    ("rioplatense", "Copa Aldao", "internacional", r"copa.*aldao"),
    ("rioplatense", "Tie Cup", "internacional", r"\btie cup\b|\bcup tie\b"),
    ("rioplatense", "Copa de Honor Cousenier", "internacional", r"honor cousenier"),
    ("rioplatense", "Copa Escobar-Gerona", "internacional", r"escobar\s*gerona"),
    ("rioplatense", "Copa Chevallier Boutell", "internacional", r"chevallier boutell"),
    ("copa_nacional", "Copa Dr. Carlos Ibarguren", "nacional", r"ibarguren"),
    ("copa_nacional", "Copa Adri\u00e1n C. Escobar", "nacional", r"copa.*escobar"),
    ("copa_nacional", "Copa de Competencia", "nacional", r"copa.*competencia"),
    ("copa_nacional", "Copa de Honor", "nacional", r"copa de honor"),
    ("copa_nacional", "Copa Centenario", "nacional", r"copa centenario"),
    ("copa_nacional", "Copa de la Rep\u00fablica", "nacional", r"copa de la republica"),
    ("copa_nacional", "Copa Beccar Varela", "nacional", r"beccar varela"),
    ("copa_nacional", "Copa Suecia", "nacional", r"copa suecia"),
    ("copa_nacional", "Copa Est\u00edmulo", "nacional", r"copa estimulo"),
    ("copa_nacional", "Copa Jockey Club", "nacional", r"copa jockey club"),
    ("copa_nacional", "Copa del Bicentenario", "nacional", r"copa del bicentenario"),
    ("liga", "Primera Divisi\u00f3n", "nacional", r"primera division|liga profesional"),
]


def norm(txt: str) -> str:
    s = unicodedata.normalize("NFD", str(txt or ""))
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    s = s.lower()
    s = re.sub(r"[^a-z0-9\s\-]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def clean_ws(txt: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(txt or "")).strip()


def wiki_get(params: dict[str, str]) -> dict:
    p = dict(params)
    p.setdefault("format", "json")
    p.setdefault("formatversion", "2")
    url = f"{WIKI_API}?{urllib.parse.urlencode(p)}"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=18) as resp:
        return json.loads(resp.read().decode("utf-8"))


def titulo_desde_url(url: str) -> str | None:
    if not url or "/wiki/" not in url:
        return None
    part = url.split("/wiki/", 1)[1].split("#", 1)[0].split("?", 1)[0]
    return urllib.parse.unquote(part).replace("_", " ").strip() or None


def detectar_competicion(texto_head: str):
    n = norm(texto_head)
    if not n or SKIP_LINE_RE.search(n):
        return None
    for tipo, canon, ambito, pat in COMP_PATTERNS:
        if re.search(pat, n):
            return (tipo, canon, ambito)
    return None


def extraer_anios(texto: str) -> list[str]:
    found = YEAR_RE.findall(texto or "")
    seen = []
    for y in found:
        y_clean = re.sub(r"\s+", "", y.replace("\u2013", "-"))
        if y_clean not in seen:
            seen.append(y_clean)
    return seen


def extraer_conteo_explicito(texto: str) -> int | None:
    m = re.search(r"\((\d{1,2})\)", texto)
    if m:
        val = int(m.group(1))
        if 0 <= val <= 99:
            return val
    m2 = re.search(r"\b(\d{1,2})\s*(?:t[i\u00ed]tulos?|veces|copas?)\b", texto, re.I)
    if m2:
        val = int(m2.group(1))
        if 0 <= val <= 99:
            return val
    return None


class WikiPalmaresParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.ignore_depth = 0
        self.heading_stack: list[tuple[int, str, bool]] = []
        self.cur_heading_lvl = 0
        self.cur_heading_buf: list[str] = []
        self.li_stack: list[dict] = []
        self.table_stack: list[dict] = []
        self.links: list[str] = []
        self.emitted_lis: list[tuple[str, str]] = []
        self.emitted_rows: list[tuple[str, list[str], list[str]]] = []

    def _ctx_heading(self) -> tuple[str, bool]:
        if not self.heading_stack:
            return ("", False)
        texto = " | ".join(h[1] for h in self.heading_stack)
        skip = any(h[2] for h in self.heading_stack)
        return (texto, skip)

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        ad = {k.lower(): (v or "") for k, v in attrs}

        if t == "a" and "href" in ad:
            href = ad["href"]
            if href.startswith("/wiki/Anexo:Palmar"):
                self.links.append(urllib.parse.unquote(href.split("/wiki/", 1)[1].split("#", 1)[0]).replace("_", " "))

        if t in ("sup", "style", "script", "noscript"):
            self.ignore_depth += 1
            return
        if self.ignore_depth > 0:
            return

        if t in ("h2", "h3", "h4", "h5", "h6"):
            self.cur_heading_lvl = int(t[1])
            self.cur_heading_buf = []
            return

        if t == "br":
            self._append_text(" ")
            return

        if t == "li":
            if self.li_stack:
                self.li_stack[-1]["has_child"] = True
            self.li_stack.append({"buf": [], "has_child": False})
            return

        if t == "table":
            self.table_stack.append({"headers": [], "rows": [], "cur_row": None, "cur_cell": None, "is_hdr_row": False})
            return

        if t == "tr" and self.table_stack:
            self.table_stack[-1]["cur_row"] = []
            self.table_stack[-1]["is_hdr_row"] = True
            return

        if t in ("td", "th") and self.table_stack and self.table_stack[-1]["cur_row"] is not None:
            if t == "td":
                self.table_stack[-1]["is_hdr_row"] = False
            cs = 1
            if "colspan" in ad:
                try:
                    cs = max(1, min(10, int(ad["colspan"])))
                except ValueError:
                    cs = 1
            self.table_stack[-1]["cur_cell"] = {"buf": [], "colspan": cs, "tag": t}
            return

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t in ("sup", "style", "script", "noscript"):
            self.ignore_depth = max(0, self.ignore_depth - 1)
            return
        if self.ignore_depth > 0:
            return

        if t in ("h2", "h3", "h4", "h5", "h6") and self.cur_heading_lvl == int(t[1]):
            ht = clean_ws("".join(self.cur_heading_buf))
            hn = norm(ht)
            while self.heading_stack and self.heading_stack[-1][0] >= self.cur_heading_lvl:
                self.heading_stack.pop()
            skip = bool(SKIP_HEADING_RE.search(hn))
            self.heading_stack.append((self.cur_heading_lvl, hn, skip))
            self.cur_heading_lvl = 0
            self.cur_heading_buf = []
            return

        if t in ("p", "div"):
            self._append_text(" ")
            return

        if t == "li" and self.li_stack:
            item = self.li_stack.pop()
            ctx, skip = self._ctx_heading()
            txt = clean_ws("".join(item["buf"]))
            if not skip and not item["has_child"] and txt:
                self.emitted_lis.append((ctx, txt))
            return

        if t in ("td", "th") and self.table_stack:
            tbl = self.table_stack[-1]
            cell = tbl.get("cur_cell")
            if cell is not None and tbl.get("cur_row") is not None:
                txt = clean_ws("".join(cell["buf"]))
                tbl["cur_row"].append(txt)
                for _ in range(cell["colspan"] - 1):
                    tbl["cur_row"].append("")
                tbl["cur_cell"] = None
            return

        if t == "tr" and self.table_stack:
            tbl = self.table_stack[-1]
            row = tbl.get("cur_row")
            if row is not None and any(row):
                if tbl["is_hdr_row"] and not tbl["headers"]:
                    tbl["headers"] = row
                else:
                    ctx, skip = self._ctx_heading()
                    if not skip:
                        self.emitted_rows.append((ctx, tbl["headers"], row))
            tbl["cur_row"] = None
            tbl["is_hdr_row"] = False
            return

        if t == "table" and self.table_stack:
            self.table_stack.pop()
            return

    def _append_text(self, data: str) -> None:
        if self.cur_heading_lvl > 0:
            self.cur_heading_buf.append(data)
        if self.table_stack and self.table_stack[-1].get("cur_cell") is not None:
            self.table_stack[-1]["cur_cell"]["buf"].append(data)
        elif self.li_stack:
            self.li_stack[-1]["buf"].append(data)

    def handle_data(self, data: str) -> None:
        if self.ignore_depth > 0:
            return
        self._append_text(data)


def detectar_era(ctx: str, texto: str) -> str:
    n = norm(f"{ctx} {texto}")
    if "amateur" in n and "profesional" not in n:
        return "amateur"
    if "profesional" in n and "amateur" not in n:
        return "profesional"
    return ""


def merge_entry(store: dict[str, dict], entry: dict) -> None:
    key = entry["key"]
    if key not in store:
        store[key] = entry
        return
    prev = store[key]
    y1 = set(prev["anios"])
    y2 = set(entry["anios"])
    eras_distintas = (
        prev["era"] and entry["era"] and prev["era"] != entry["era"] and prev["era"] != "mixta"
    )
    if eras_distintas and y1 and y2 and y1.isdisjoint(y2):
        prev["cantidad"] += entry["cantidad"]
        prev["anios"] = list(dict.fromkeys(prev["anios"] + entry["anios"]))
        prev["era"] = "mixta"
        return
    if entry["cantidad"] > prev["cantidad"]:
        prev["cantidad"] = entry["cantidad"]
        if len(entry["anios"]) >= len(prev["anios"]):
            prev["anios"] = entry["anios"]
    elif len(entry["anios"]) > len(prev["anios"]):
        prev["anios"] = entry["anios"]


def extraer_copas_de_html(frag_html: str) -> tuple[list[dict], list[str]]:
    parser = WikiPalmaresParser()
    parser.feed(frag_html)

    store: dict[str, dict] = {}

    for ctx, txt in parser.emitted_lis:
        head = txt.split(":", 1)[0][:110]
        comp = detectar_competicion(head)
        if not comp:
            continue
        tipo, canon, ambito = comp
        tail = txt.split(":", 1)[1] if ":" in txt else txt
        anios = extraer_anios(tail)
        cnt = extraer_conteo_explicito(head)
        if cnt is None:
            cnt = len(anios)
        if cnt <= 0 or cnt > 99:
            continue
        key = f"{tipo}:{norm(canon)}"
        merge_entry(store, {
            "key": key,
            "tipo": tipo,
            "nombre": canon,
            "cantidad": cnt,
            "ambito": ambito,
            "anios": anios,
            "era": detectar_era(ctx, txt),
        })

    for ctx, headers, row in parser.emitted_rows:
        if len(row) < 2:
            continue
        hn = [norm(h) for h in headers]

        name_idx = None
        for i, c in enumerate(row):
            if i < len(hn) and re.search(r"competi|torneo|copa|campeonato|titulo", hn[i]):
                if re.search(r"subcamp|subtit", hn[i]):
                    continue
                if detectar_competicion(c[:110]):
                    name_idx = i
                    break
        if name_idx is None:
            for i, c in enumerate(row):
                if c and detectar_competicion(c[:110]):
                    name_idx = i
                    break
        if name_idx is None:
            continue

        name_cell = row[name_idx]
        comp = detectar_competicion(name_cell[:110])
        if not comp:
            continue
        tipo, canon, ambito = comp

        cnt = None
        anios: list[str] = []
        skip_cols = set()
        for i, h in enumerate(hn):
            if re.search(r"subcamp|subtit|finalista|tercer|2\s|3\s", h):
                skip_cols.add(i)

        for i, c in enumerate(row):
            if i == name_idx or i in skip_cols:
                continue
            h = hn[i] if i < len(hn) else ""
            if re.fullmatch(r"\d{1,2}", c.strip()):
                if cnt is None and not re.search(r"subcamp|subtit|finalista|tercer", h):
                    cnt = int(c.strip())
            elif re.search(r"ano|temp|edici|campeon", h) or YEAR_RE.search(c):
                cand_yrs = extraer_anios(c)
                if len(cand_yrs) > len(anios):
                    anios = cand_yrs

        if cnt is None:
            cnt = extraer_conteo_explicito(name_cell)
        if cnt is None:
            cnt = len(anios)
        if cnt <= 0 or cnt > 99:
            continue

        key = f"{tipo}:{norm(canon)}"
        merge_entry(store, {
            "key": key,
            "tipo": tipo,
            "nombre": canon,
            "cantidad": cnt,
            "ambito": ambito,
            "anios": anios,
            "era": detectar_era(ctx, " ".join(row)),
        })

    copas = []
    for item in store.values():
        copas.append({
            "tipo": item["tipo"],
            "nombre": item["nombre"],
            "cantidad": item["cantidad"],
            "ambito": item["ambito"],
            "anios": item["anios"],
        })
    return (copas, list(dict.fromkeys(parser.links)))


def parsear_seccion_palmares(page_title: str) -> tuple[list[dict], list[str], str]:
    data_sec = wiki_get({"action": "parse", "page": page_title, "prop": "sections", "redirects": "1"})
    if "error" in data_sec or "parse" not in data_sec:
        return ([], [], "")
    resolved_title = data_sec["parse"].get("title", page_title)
    sections = data_sec["parse"].get("sections", [])

    idx_target = None
    for sec in sections:
        ln = norm(re.sub(r"<[^>]+>", "", sec.get("line", "")))
        if re.search(r"\bpalmares\b|\btitulos oficiales\b", ln):
            idx_target = sec.get("index")
            break

    params = {"action": "parse", "page": resolved_title, "prop": "text", "redirects": "1"}
    if idx_target is not None:
        params["section"] = str(idx_target)
    elif not resolved_title.lower().startswith("anexo:palmar"):
        return ([], [], resolved_title)

    data_html = wiki_get(params)
    frag = data_html.get("parse", {}).get("text", "")
    if not frag:
        return ([], [], resolved_title)
    copas, links = extraer_copas_de_html(frag)
    return (copas, links, resolved_title)


def buscar_titulo_club(nombre: str, info: dict | None) -> list[str]:
    cands: list[str] = []
    if info:
        tp = titulo_desde_url(info.get("url_palmares", ""))
        tw = titulo_desde_url(info.get("url_wikipedia", ""))
        if tw:
            cands.append(tw)
        if tp and tp not in cands:
            cands.append(tp)
    if not cands:
        res = wiki_get({"action": "query", "list": "search", "srsearch": f"{nombre} futbol Argentina", "srlimit": "3"})
        hits = res.get("query", {}).get("search", [])
        for h in hits:
            t = h.get("title", "")
            if t and t not in cands:
                cands.append(t)
    return cands


def main() -> None:
    if not DATOS_PATH.exists():
        raise FileNotFoundError(f"No existe {DATOS_PATH}")

    datos = json.loads(DATOS_PATH.read_text(encoding="utf-8"))
    info_map = json.loads(INFO_PATH.read_text(encoding="utf-8")) if INFO_PATH.exists() else {}

    info_by_norm = {norm(k): v for k, v in info_map.items()}
    equipos = datos.get("equipos", [])
    salida: dict[str, dict] = {}

    print(f"Consultando Wikipedia para {len(equipos)} equipos...")
    for idx, eq in enumerate(equipos, 1):
        nombre = eq.get("nombre", "").strip()
        if not nombre:
            continue
        info = info_map.get(nombre) or info_by_norm.get(norm(nombre))
        mejor_copas: list[dict] = []
        mejor_pag = ""

        try:
            cands = buscar_titulo_club(nombre, info)
            anexos_vistos: list[str] = []
            for titulo in cands:
                copas, links, res_title = parsear_seccion_palmares(titulo)
                if len(copas) > len(mejor_copas):
                    mejor_copas = copas
                    mejor_pag = res_title
                for lk in links:
                    if lk not in anexos_vistos and lk not in cands:
                        anexos_vistos.append(lk)
                if mejor_copas:
                    break
                time.sleep(0.25)

            if not mejor_copas and anexos_vistos:
                for anx in anexos_vistos[:2]:
                    copas, _, res_title = parsear_seccion_palmares(anx)
                    if len(copas) > len(mejor_copas):
                        mejor_copas = copas
                        mejor_pag = res_title
                    time.sleep(0.25)

            estado = "ok" if mejor_copas else "sin_titulos"
            salida[nombre] = {
                "estado": estado,
                "fuente_pagina": mejor_pag,
                "copas": mejor_copas,
            }
            if mejor_copas:
                resumen = ", ".join(f"{c['nombre']} x{c['cantidad']}" for c in mejor_copas[:6])
                extra = f" (+{len(mejor_copas) - 6} mas)" if len(mejor_copas) > 6 else ""
                print(f"[{idx}/{len(equipos)}] {nombre}: {resumen}{extra}")
            else:
                print(f"[{idx}/{len(equipos)}] {nombre}: sin titulos detectados ({mejor_pag or 'sin pagina'})")
        except (urllib.error.URLError, TimeoutError, ValueError, KeyError) as exc:
            print(f"[{idx}/{len(equipos)}] {nombre}: ERROR ({exc})")
            salida[nombre] = {"estado": "pendiente", "fuente_pagina": "", "copas": []}

        time.sleep(0.35)

    doc = {
        "actualizado": date.today().isoformat(),
        "fuente": "Wikipedia en espanol (es.wikipedia.org)",
        "clubes": salida,
    }
    OUT_PATH.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"\nOK: guardado {OUT_PATH} ({len(salida)} clubes). Revisa el detalle arriba por si algun club necesita ajuste.")


if __name__ == "__main__":
    main()
