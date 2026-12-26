from __future__ import annotations

from datetime import date
import html
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import sys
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

USER_AGENT = "LPFEstadisticasApp/1.1 (proyecto-educativo-personal)"
WIKI_API = "https://es.wikipedia.org/w/api.php"

YEAR_RE = re.compile(r"\b(?:18|19|20)\d{2}(?:\s*[-\u2013/]\s*(?:\d{2}|\d{4}))?\b")

# IMPORTANTE: NO incluir "resumen" aca porque Wikipedia suele titular la tabla de copas "Resumen"
SKIP_HEADING_RE = re.compile(
    r"(?:femenin|reserva|tercera|inferior|juvenil|formativ|amistoso|no oficial|"
    r"basquet|baloncesto|voley|voleibol|futsal|handball|hockey|rugby|tenis|"
    r"natacion|atletismo|patin|boxeo|otros deportes|otras disciplinas|distincion|"
    r"record|premios|individual|sub[\s\-]?(?:23|20|19|18|17|16|15)|playa|esport|"
    r"e-sport|segunda div|tercera div|cuarta div|otras div|otras categ|"
    r"torneos de ascenso|ascenso|regional|subcampe|participacion|cronolog)"
)

SKIP_ANEXO_RE = re.compile(
    r"(?:femenin|basquet|baloncesto|voley|futsal|hockey|rugby|reserva|"
    r"jugador|futbolista|entrenador|uniforme|rivalidad|temporada|partido)"
)

SKIP_LINE_RE = re.compile(
    r"(?:subcampe|subtitul|finalista|tercer puesto|femenin|reserva|tercera|juvenil|"
    r"inferior|amistoso|no oficial|sub[\s\-]?(?:23|20|19|18|17|16|15)|playa|futsal|"
    r"primera\s+(?:division\s+)?[bcd]\b|primera\s+nacional\b|\bb\s+nacional\b|"
    r"segunda\s+division|tercera\s+division|cuarta\s+division|torneo\s+argentino\s+[ab]|"
    r"torneo\s+federal|copa\s+argentina\s+de\s+(?:futsal|basquet))"
)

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

BAD_HDR_RE = re.compile(r"subcamp|subtit|finalista|tercer|2\s*[o\u00ba]|2do|3ro|pj|partid|gol|ano|temp|edici|pos")
GOOD_HDR_RE = re.compile(r"titul|cant|total|copa|camp|ganad|veces|nro|^n$")
NUM_CELL_RE = re.compile(r"^(\d{1,2})(?:\s*(?:\*|t[i\u00ed]tulos?|veces|copas?)?|\s*\([^)]*\))?$", re.I)


def norm(txt: str) -> str:
    s = unicodedata.normalize("NFD", str(txt or ""))
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    s = s.lower()
    s = re.sub(r"[^a-z0-9\s\-:]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def clean_ws(txt: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(txt or "")).strip()


def wiki_get(params: dict[str, str]) -> dict:
    p = dict(params)
    p.setdefault("format", "json")
    p.setdefault("formatversion", "2")
    url = f"{WIKI_API}?{urllib.parse.urlencode(p)}"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


def titulo_desde_url(url: str) -> str | None:
    if not url or "/wiki/" not in url:
        return None
    part = url.split("/wiki/", 1)[1].split("#", 1)[0].split("?", 1)[0]
    return urllib.parse.unquote(part).replace("_", " ").strip() or None


def detectar_competicion(texto_head: str):
    n = norm(texto_head).replace(":", " ")
    if not n or SKIP_LINE_RE.search(n):
        return None
    for tipo, canon, ambito, pat in COMP_PATTERNS:
        if re.search(pat, n):
            return (tipo, canon, ambito)
    return None


def extraer_anios(texto: str) -> list[str]:
    found = YEAR_RE.findall(texto or "")
    seen: list[str] = []
    for y in found:
        y_clean = re.sub(r"\s+", "", y.replace("\u2013", "-"))
        if y_clean not in seen:
            seen.append(y_clean)
    return seen


def extraer_conteo_explicito(texto: str) -> int | None:
    for pat in (
        r"\((\d{1,2})\)",
        r"^(\d{1,2})\s*[x\u00d7]\s+",
        r"\b(\d{1,2})\s*(?:t[i\u00ed]tulos?|veces|copas?|campeonatos?)\b",
    ):
        m = re.search(pat, texto or "", re.I)
        if m:
            val = int(m.group(1))
            if 1 <= val <= 99:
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

    def _ctx_heading(self, extra: str = "") -> tuple[str, bool]:
        partes = [h[1] for h in self.heading_stack]
        if extra:
            partes.append(extra)
        skip = any(h[2] for h in self.heading_stack)
        if extra and SKIP_HEADING_RE.search(extra):
            skip = True
        return (" | ".join(partes), skip)

    def _flush_rowspans(self, tbl: dict) -> None:
        while tbl["col_idx"] in tbl["rowspans"]:
            rem, txt = tbl["rowspans"][tbl["col_idx"]]
            tbl["cur_row"].append(txt)
            if rem <= 1:
                del tbl["rowspans"][tbl["col_idx"]]
            else:
                tbl["rowspans"][tbl["col_idx"]] = (rem - 1, txt)
            tbl["col_idx"] += 1

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        ad = {k.lower(): (v or "") for k, v in attrs}

        if t == "a" and "href" in ad:
            href = ad["href"]
            if "/wiki/" in href:
                raw_t = urllib.parse.unquote(href.split("/wiki/", 1)[1].split("#", 1)[0]).replace("_", " ")
                rn = norm(raw_t)
                if rn.startswith("anexo:") and re.search(r"palmar|titul|estad", rn):
                    if not SKIP_ANEXO_RE.search(rn):
                        self.links.append(raw_t)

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
            self.table_stack.append({
                "headers": [],
                "rows": [],
                "cur_row": None,
                "cur_cell": None,
                "is_hdr_row": False,
                "col_idx": 0,
                "rowspans": {},
                "sub_ctx": "",
            })
            return

        if t == "tr" and self.table_stack:
            tbl = self.table_stack[-1]
            tbl["cur_row"] = []
            tbl["is_hdr_row"] = True
            tbl["col_idx"] = 0
            return

        if t in ("td", "th") and self.table_stack and self.table_stack[-1]["cur_row"] is not None:
            tbl = self.table_stack[-1]
            self._flush_rowspans(tbl)
            if t == "td":
                tbl["is_hdr_row"] = False
            try:
                cs = max(1, min(12, int(ad.get("colspan", "1") or "1")))
            except ValueError:
                cs = 1
            try:
                rs = max(1, min(30, int(ad.get("rowspan", "1") or "1")))
            except ValueError:
                rs = 1
            tbl["cur_cell"] = {"buf": [], "colspan": cs, "rowspan": rs}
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
            hn = norm(ht).replace(":", " ")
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
                for k in range(cell["colspan"]):
                    if cell["rowspan"] > 1:
                        tbl["rowspans"][tbl["col_idx"]] = (cell["rowspan"] - 1, txt if k == 0 else "")
                    tbl["cur_row"].append(txt if k == 0 else "")
                    tbl["col_idx"] += 1
                tbl["cur_cell"] = None
            return

        if t == "tr" and self.table_stack:
            tbl = self.table_stack[-1]
            row = tbl.get("cur_row")
            if row is not None:
                self._flush_rowspans(tbl)
                non_empty = [c for c in row if c]
                if non_empty:
                    is_banner = len(row) >= 2 and len(non_empty) == 1
                    if is_banner:
                        bn = norm(non_empty[0]).replace(":", " ")
                        if any(w in bn for w in ("amateur", "profesional", "nacional", "internacional", "femenin", "reserva")):
                            tbl["sub_ctx"] = bn
                    elif tbl["is_hdr_row"] and not tbl["rows"]:
                        tbl["headers"] = row
                    else:
                        ctx, skip = self._ctx_heading(tbl["sub_ctx"])
                        if not skip:
                            tbl["rows"].append(row)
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
    n = norm(f"{ctx} {texto}").replace(":", " ")
    has_am = "amateur" in n
    has_pr = "profesional" in n
    if has_am and not has_pr:
        return "amateur"
    if has_pr and not has_am:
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
    if eras_distintas and (not y1 or not y2 or y1.isdisjoint(y2)):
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


def extraer_copas_de_html(frag_html: str) -> tuple[list[dict], list[str], dict]:
    parser = WikiPalmaresParser()
    parser.feed(frag_html)

    store: dict[str, dict] = {}

    for ctx, txt in parser.emitted_lis:
        head = txt.split(":", 1)[0][:120]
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
        hn = [norm(h).replace(":", " ") for h in headers]

        name_idx = None
        for i, c in enumerate(row):
            h = hn[i] if i < len(hn) else ""
            if h and re.search(r"competi|torneo|copa|campeonato|titulo", h) and not BAD_HDR_RE.search(h):
                if detectar_competicion(c[:120]):
                    name_idx = i
                    break
        if name_idx is None:
            for i, c in enumerate(row):
                if c and detectar_competicion(c[:120]):
                    name_idx = i
                    break
        if name_idx is None:
            continue

        name_cell = row[name_idx]
        comp = detectar_competicion(name_cell[:120])
        if not comp:
            continue
        tipo, canon, ambito = comp

        cnt = None
        anios: list[str] = []

        # 1) Buscar cantidad en columna con encabezado explicito de titulos
        for i, c in enumerate(row):
            if i == name_idx:
                continue
            h = hn[i] if i < len(hn) else ""
            if h and BAD_HDR_RE.search(h):
                continue
            if h and GOOD_HDR_RE.search(h):
                m_num = NUM_CELL_RE.match(c.strip())
                if m_num and int(m_num.group(1)) >= 1:
                    cnt = int(m_num.group(1))
                    break

        # 2) Respaldo: cualquier otra columna numerica no marcada como subcampeonatos/anos
        for i, c in enumerate(row):
            if i == name_idx:
                continue
            h = hn[i] if i < len(hn) else ""
            if h and BAD_HDR_RE.search(h):
                continue
            if cnt is None:
                m_num = NUM_CELL_RE.match(c.strip())
                if m_num and int(m_num.group(1)) >= 1:
                    cnt = int(m_num.group(1))
                    continue
            if (h and re.search(r"ano|temp|edici|campeon", h)) or YEAR_RE.search(c):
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

    copas = [
        {
            "tipo": item["tipo"],
            "nombre": item["nombre"],
            "cantidad": item["cantidad"],
            "ambito": item["ambito"],
            "anios": item["anios"],
        }
        for item in store.values()
    ]
    diag = {"n_lis": len(parser.emitted_lis), "n_rows": len(parser.emitted_rows)}
    return (copas, list(dict.fromkeys(parser.links)), diag)


def html_from_parse_resp(data_html: dict) -> str:
    txt = data_html.get("parse", {}).get("text", "")
    if isinstance(txt, dict):
        return str(txt.get("*", "") or "")
    return str(txt or "")


def score_copas(copas: list[dict]) -> tuple[int, int]:
    return (len(copas), sum(int(c.get("cantidad", 0)) for c in copas))


def parsear_pagina(page_title: str, debug: bool = False) -> tuple[list[dict], list[str], str]:
    data_sec = wiki_get({"action": "parse", "page": page_title, "prop": "sections", "redirects": "1"})
    if "error" in data_sec or "parse" not in data_sec:
        if debug:
            print(f"  [debug] page='{page_title}' -> error={data_sec.get('error', {}).get('info', 'sin parse')}")
        return ([], [], "")

    resolved_title = data_sec["parse"].get("title", page_title)
    sections = data_sec["parse"].get("sections", [])
    es_anexo = norm(resolved_title).startswith("anexo:")

    if debug:
        sec_preview = [f"{s.get('index')}:{s.get('line')}" for s in sections[:25]]
        print(f"  [debug] resolved='{resolved_title}' es_anexo={es_anexo} secs={sec_preview}")

    mejor_copas: list[dict] = []
    todos_links: list[str] = []

    targets: list[str | None] = []
    if es_anexo:
        targets.append(None)
    else:
        for sec in sections:
            raw_ln = re.sub(r"<[^>]+>", "", sec.get("line", ""))
            ln = norm(raw_ln).replace(":", " ")
            if SKIP_HEADING_RE.search(ln):
                continue
            if re.search(r"\bpalmares\b|\btitulos oficiales\b|\btitulos\b|\blogros\b", ln):
                targets.append(str(sec.get("index")))

    if not targets:
        if debug:
            print(f"  [debug] '{resolved_title}': no encontro secciones candidatas")
        return ([], [], resolved_title)

    for sec_idx in targets[:4]:
        params = {"action": "parse", "page": resolved_title, "prop": "text", "redirects": "1"}
        if sec_idx is not None:
            params["section"] = sec_idx
        data_html = wiki_get(params)
        frag = html_from_parse_resp(data_html)
        if not frag:
            continue
        copas, links, diag = extraer_copas_de_html(frag)
        if debug:
            print(f"  [debug] section={sec_idx} -> lis={diag['n_lis']} rows={diag['n_rows']} copas={len(copas)} links={links}")
        for lk in links:
            if lk not in todos_links:
                todos_links.append(lk)
        if score_copas(copas) > score_copas(mejor_copas):
            mejor_copas = copas

    return (mejor_copas, todos_links, resolved_title)


def buscar_titulo_club(nombre: str, info: dict | None) -> list[str]:
    cands: list[str] = []
    if info:
        tw = titulo_desde_url(info.get("url_wikipedia", ""))
        tp = titulo_desde_url(info.get("url_palmares", ""))
        if tw:
            cands.append(tw)
        if tp and tp not in cands:
            cands.append(tp)
    if not cands:
        res = wiki_get({"action": "query", "list": "search", "srsearch": f"{nombre} futbol Argentina", "srlimit": "3"})
        for h in res.get("query", {}).get("search", []):
            t = h.get("title", "")
            if t and t not in cands:
                cands.append(t)
    return cands


def procesar_club(nombre: str, info: dict | None, debug: bool = False) -> dict:
    cands = buscar_titulo_club(nombre, info)
    if debug:
        print(f"=== DEBUG {nombre} ===")
        print(f"  cands={cands}")

    mejor_copas: list[dict] = []
    mejor_pag = ""
    anexos_cola: list[str] = []
    visitados: set[str] = set()

    for titulo in cands:
        if titulo in visitados:
            continue
        visitados.add(titulo)
        copas, links, res_title = parsear_pagina(titulo, debug=debug)
        if res_title:
            visitados.add(res_title)
            if not norm(res_title).startswith("anexo:"):
                for pref in ("Anexo:Palmar\u00e9s del ", "Anexo:Palmar\u00e9s de "):
                    g = pref + res_title
                    if g not in visitados and g not in anexos_cola:
                        anexos_cola.append(g)
        if score_copas(copas) > score_copas(mejor_copas):
            mejor_copas = copas
            mejor_pag = res_title
        for lk in links:
            if lk not in visitados and lk not in anexos_cola:
                anexos_cola.append(lk)
        time.sleep(0.2)

    # Revisar siempre anexos enlazados si encontramos pocos titulos o ninguno
    for anx in anexos_cola[:4]:
        if anx in visitados:
            continue
        visitados.add(anx)
        copas, _, res_title = parsear_pagina(anx, debug=debug)
        if score_copas(copas) > score_copas(mejor_copas):
            mejor_copas = copas
            mejor_pag = res_title
        time.sleep(0.2)

    return {
        "estado": "ok" if mejor_copas else "sin_detectar",
        "fuente_pagina": mejor_pag,
        "copas": mejor_copas,
    }


def main() -> None:
    if not DATOS_PATH.exists():
        raise FileNotFoundError(f"No existe {DATOS_PATH}")

    datos = json.loads(DATOS_PATH.read_text(encoding="utf-8"))
    info_map = json.loads(INFO_PATH.read_text(encoding="utf-8")) if INFO_PATH.exists() else {}
    info_by_norm = {norm(k): v for k, v in info_map.items()}
    equipos = datos.get("equipos", [])

    # Modo debug para un solo club: python src/generar_palmares.py --debug "Boca Juniors"
    if len(sys.argv) >= 3 and sys.argv[1] == "--debug":
        filtro = norm(sys.argv[2]).replace(":", " ")
        for eq in equipos:
            nombre = eq.get("nombre", "").strip()
            if filtro in norm(nombre).replace(":", " "):
                info = info_map.get(nombre) or info_by_norm.get(norm(nombre))
                res = procesar_club(nombre, info, debug=True)
                print(json.dumps(res, ensure_ascii=False, indent=2))
        return

    salida: dict[str, dict] = {}
    print(f"Consultando Wikipedia para {len(equipos)} equipos...")
    for idx, eq in enumerate(equipos, 1):
        nombre = eq.get("nombre", "").strip()
        if not nombre:
            continue
        info = info_map.get(nombre) or info_by_norm.get(norm(nombre))
        try:
            res = procesar_club(nombre, info, debug=False)
            salida[nombre] = res
            copas = res["copas"]
            if copas:
                resumen = ", ".join(f"{c['nombre']} x{c['cantidad']}" for c in copas[:6])
                extra = f" (+{len(copas) - 6} mas)" if len(copas) > 6 else ""
                print(f"[{idx}/{len(equipos)}] {nombre}: {resumen}{extra}")
            else:
                print(f"[{idx}/{len(equipos)}] {nombre}: sin_detectar ({res['fuente_pagina'] or 'sin pagina'})")
        except (urllib.error.URLError, TimeoutError, ValueError, KeyError) as exc:
            print(f"[{idx}/{len(equipos)}] {nombre}: ERROR ({exc})")
            salida[nombre] = {"estado": "pendiente", "fuente_pagina": "", "copas": []}
        time.sleep(0.3)

    doc = {
        "actualizado": date.today().isoformat(),
        "fuente": "Wikipedia en espanol (es.wikipedia.org)",
        "clubes": salida,
    }
    OUT_PATH.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"\nOK: guardado {OUT_PATH} ({len(salida)} clubes).")


if __name__ == "__main__":
    main()
