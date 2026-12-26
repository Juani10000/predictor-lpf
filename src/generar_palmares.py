from __future__ import annotations

from datetime import date
import hashlib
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
CACHE_DIR = ROOT / "data" / "wiki_palmares_cache"

USER_AGENT = "LPFEstadisticasBot/1.3 (proyecto-educativo-personal; python-urllib)"
WIKI_API = "https://es.wikipedia.org/w/api.php"
_LAST_REQ_TS = 0.0

YEAR_RE = re.compile(r"\b(?:18|19|20)\d{2}(?:\s*[-\u2013/]\s*(?:\d{2}|\d{4}))?\b")
TS_RE = re.compile(r"\(\s*(\d{1,2})\s*/\s*(\d{1,2})\s*\)")
SOLO_CNT_RE = re.compile(r"\(\s*(\d{1,2})\s*\)")

PALMARES_HDR_RE = re.compile(
    r"\bpalmares\b|\btitulos oficiales\b|\btitulos locales\b|"
    r"\btitulos nacionales\b|\btitulos internacionales\b|\bcampeonatos oficiales\b|"
    r"\btitulos\b|\blogros\b"
)

SKIP_REGIONAL_RE = re.compile(
    r"(?:\bregionales?\b|\bprovinciales?\b|\bdepartamental\w*|\bmunicipal\w*|\binterligas\b|"
    r"\bliga\s+central\b|\bliga\s+albion\b|\bamateur\s+regional\b|"
    r"\b(?:liga|asociacion|federacion|union|torneos?|campeonatos?)\s+(?:de\s+)?(?:futbol\s+de\s+)?"
    r"(?:santafesin\w*|rosarin\w*|cordobes\w*|tucuman\w*|mendocin\w*|platens\w*|bahiens\w*|"
    r"marplatens\w*|sanjuanin\w*|jujen\w*|salten\w*|chacarer\w*|catamarq\w*|riojan\w*|"
    r"santiaguen\w*|correntin\w*|misioner\w*|chaquen\w*|formosen\w*|entrerrian\w*|"
    r"pampean\w*|neuquin\w*|patagonic\w*|chubut\w*|puntan\w*|santacruc\w*|fueguin\w*|"
    r"rafaelin\w*|esperancin\w*|riocuartens\w*|venadens\w*|cultural\w*|del\s+sur|"
    r"sanluisen\w*|posaden\w*|resistenc\w*|santamar\w*|sanpedrin\w*|necochen\w*|"
    r"olavarrien\w*|tandilens\w*|pergaminens\w*|juninens\w*|chivilcoy\w*|luisen\w*|"
    r"interior|santa\s+fe|rosario|cordoba|tucuman|mendoza|la\s+plata|bahia\s+blanca|"
    r"mar\s+del\s+plata|san\s+juan|jujuy|salta|catamarca|la\s+rioja|santiago\s+del\s+estero|"
    r"corrientes|misiones|chaco|formosa|entre\s+rios|la\s+pampa|neuquen|chubut|"
    r"santa\s+cruz|rio\s+negro|tierra\s+del\s+fuego|san\s+luis))"
)

SKIP_HEADING_RE = re.compile(
    r"(?:femenin|reserva|tercera|inferior|juvenil|infantil|formativ|amistoso|no oficial|"
    r"basquet|baloncesto|voley|voleibol|futsal|handball|hockey|rugby|tenis|"
    r"natacion|atletismo|patin|boxeo|otros deportes|otras disciplinas|polideportiv|"
    r"distincion|record|premios|individual|sub\s*(?:23|20|19|18|17|16|15)|playa|esport|"
    r"segunda div|tercera div|cuarta div|otras div|otras categ|ascenso|"
    r"subcampe|participacion|cronolog|honorific|referencia|vease tambien|enlaces externos|"
    r"seccion.*deport)|" + SKIP_REGIONAL_RE.pattern
)

SKIP_HDR_TBL_RE = re.compile(
    r"(?:femenin|reserva|juvenil|inferior|infantil|amistoso|"
    r"segunda|tercera|cuarta|ascenso|basquet|baloncesto|voley|futsal|hockey|rugby|handball)|"
    + SKIP_REGIONAL_RE.pattern
)

SKIP_ANEXO_RE = re.compile(
    r"(?:femenin|basquet|baloncesto|voley|futsal|hockey|rugby|reserva|"
    r"jugador|futbolista|entrenador|uniforme|rivalidad|temporada|partido)"
)

SKIP_LINE_RE = re.compile(
    r"(?:subcampe|subtitul|finalista|tercer puesto|femenin|reserva|tercera|juvenil|"
    r"inferior|infantil|amistoso|no oficial|sub\s*(?:23|20|19|18|17|16|15)|playa|futsal|"
    r"primera\s+(?:division\s+)?[bcd]\b|primera\s+nacional\b|\bb\s+nacional\b|"
    r"segunda\s+division|tercera\s+division|cuarta\s+division|torneo\s+argentino\s+[ab]|"
    r"torneo\s+federal|copa\s+provincia\s+de\b)|" + SKIP_REGIONAL_RE.pattern
)

COMP_PATTERNS = [
    ("supercopa_int", "Supercopa Internacional", "nacional", r"supercopa\s*internacional"),
    ("supercopa_arg", "Supercopa Argentina", "nacional", r"supercopa\s*argentina"),
    ("supercopa_sud", "Supercopa Sudamericana", "internacional", r"supercopa\s*sudamericana|supercopa\s*joao\s*havelange"),
    ("recopa", "Recopa Sudamericana", "internacional", r"recopa\s*sudamericana"),
    ("master_supercopa", "Copa M\u00e1ster de Supercopa", "internacional", r"master\s*de\s*supercopa"),
    ("master_supercopa", "Copa M\u00e1ster de Conmebol", "internacional", r"master\s*de\s*conmebol"),
    ("copa_oro", "Copa de Oro Nicol\u00e1s Leoz", "internacional", r"copa\s*de\s*oro"),
    ("mercosur", "Copa Mercosur", "internacional", r"copa\s*mercosur"),
    ("suruga", "Copa Suruga Bank", "internacional", r"suruga\s*bank|j\s*league\s*sudamericana"),
    ("conmebol", "Copa Conmebol", "internacional", r"copa\s*conmebol"),
    ("interamericana", "Copa Interamericana", "internacional", r"copa\s*interamericana"),
    ("mundial_clubes", "Mundial de Clubes", "internacional", r"mundial\s*de\s*clubes"),
    ("intercontinental", "Copa Intercontinental", "internacional", r"copa\s*intercontinental|europea\s*sudamericana"),
    ("libertadores", "Copa Libertadores", "internacional", r"copa\s*libertadores"),
    ("sudamericana", "Copa Sudamericana", "internacional", r"copa\s*sudamericana"),
    ("trofeo_campeones", "Trofeo de Campeones", "nacional", r"trofeo\s*de\s*campeones"),
    ("copa_liga", "Copa de la Liga Profesional", "nacional", r"copa\s*de\s*la\s*liga|copa\s*diego\s*armando\s*maradona"),
    ("copa_liga", "Copa de la Superliga", "nacional", r"copa\s*de\s*la\s*superliga"),
    ("copa_argentina", "Copa Argentina", "nacional", r"copa\s*argentina"),
    ("rioplatense", "Copa Escobar-Gerona", "internacional", r"escobar\s*gerona"),
    ("rioplatense", "Copa Aldao", "internacional", r"copa.*aldao"),
    ("rioplatense", "Cup Tie Competition", "internacional", r"\btie\s*cup\b|\bcup\s*tie\b"),
    ("rioplatense", "Copa de Honor Cousenier", "internacional", r"honor\s*cousenier"),
    ("rioplatense", "Copa Chevallier Boutell", "internacional", r"chevallier\s*boutell"),
    ("copa_nacional", "Copa Campeonato", "nacional", r"copa\s*campeonato"),
    ("copa_nacional", "Copa Dr. Carlos Ibarguren", "nacional", r"ibarguren"),
    ("copa_nacional", "Copa Adri\u00e1n C. Escobar", "nacional", r"adrian.*escobar|copa\s*escobar"),
    ("copa_nacional", "Copa de Competencia Brit\u00e1nica", "nacional", r"competencia\s*britanica|britanica\s*george"),
    ("copa_nacional", "Copa de Competencia Jockey Club", "nacional", r"competencia.*jockey\s*club|\bjockey\s*club\b"),
    ("copa_nacional", "Copa de Competencia LAF", "nacional", r"competencia\s*laf"),
    ("copa_nacional", "Copa de Competencia \u00abLa Naci\u00f3n\u00bb", "nacional", r"competencia.*la\s*nacion"),
    ("copa_nacional", "Copa de Competencia de la Asociaci\u00f3n Amateurs", "nacional", r"competencia.*asociacion\s*amateurs"),
    ("copa_nacional", "Copa de Competencia", "nacional", r"copa\s*de\s*competencia"),
    ("copa_nacional", "Copa de Honor", "nacional", r"copa\s*de\s*honor"),
    ("copa_nacional", "Copa Centenario", "nacional", r"copa\s*centenario"),
    ("copa_nacional", "Copa de la Rep\u00fablica", "nacional", r"copa\s*de\s*la\s*republica"),
    ("copa_nacional", "Copa Beccar Varela", "nacional", r"beccar\s*varela"),
    ("copa_nacional", "Copa Suecia", "nacional", r"copa\s*suecia"),
    ("copa_nacional", "Copa Est\u00edmulo", "nacional", r"copa\s*estimulo"),
    ("copa_nacional", "Copa del Bicentenario", "nacional", r"copa\s*del\s*bicentenario"),
    ("copa_nacional", "Copa Bullrich", "nacional", r"copa\s*bullrich"),
    ("copa_nacional", "Copa General Pedro Ram\u00edrez", "nacional", r"pedro\s*ramirez"),
    ("copa_nacional", "Copa Domingo F. Sarmiento", "nacional", r"domingo.*sarmiento"),
    ("liga", "Primera Divisi\u00f3n", "nacional", r"primera\s*division|liga\s*profesional"),
]

BAD_HDR_RE = re.compile(
    r"(?:subcamp|subtit|finalista|tercer|particip|pj\b|partid|gol|ano|temp|edici|pos\b|primera\s*vez|ultima)"
)
GOOD_HDR_RE = re.compile(r"(?:titul|cant|total|camp|ganad|veces|\bnro\b)")
NUM_CELL_RE = re.compile(r"^(\d{1,2})(?:\s*(?:\*|t[i\u00ed]tulos?|veces|copas?)?|\s*\([^)]*\))?$", re.I)


class RateLimitError(RuntimeError):
    pass


def clean_ws(txt: str) -> str:
    s = html.unescape(txt or "")
    s = re.sub(r"[\u200b\u200c\u200d\ufeff]", "", s)
    s = s.replace("\xa0", " ")
    return re.sub(r"\s+", " ", s).strip()


def norm(txt: str) -> str:
    s = clean_ws(txt)
    s = unicodedata.normalize("NFD", s)
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    s = s.lower()
    s = re.sub(r"[^a-z0-9\s]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def cache_file(prefix: str, key: str) -> Path:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    digest = hashlib.sha1(key.encode("utf-8")).hexdigest()[:12]
    slug = re.sub(r"[^a-z0-9]+", "_", norm(key)).strip("_")[:40] or "item"
    return CACHE_DIR / f"{prefix}_{slug}_{digest}.json"


def wiki_get(params: dict[str, str], delay: float = 3.0) -> dict:
    global _LAST_REQ_TS
    p = dict(params)
    p.setdefault("format", "json")
    p.setdefault("formatversion", "2")
    url = f"{WIKI_API}?{urllib.parse.urlencode(p)}"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})

    backoff = [15, 30, 60, 120, 180]
    for attempt in range(5):
        elapsed = time.monotonic() - _LAST_REQ_TS
        if _LAST_REQ_TS > 0 and elapsed < delay:
            time.sleep(delay - elapsed)
        try:
            with urllib.request.urlopen(req, timeout=25) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            if exc.code in (429, 500, 502, 503, 504):
                if attempt == 4:
                    raise RateLimitError(f"HTTP Error {exc.code}: {exc.reason}") from exc
                ra = exc.headers.get("Retry-After") if exc.headers else None
                if ra and ra.strip().isdigit():
                    wait = max(int(ra.strip()), 5) + 2
                else:
                    wait = backoff[attempt]
                print(f"    [HTTP {exc.code}] esperando {wait}s antes de reintentar ({attempt + 1}/4)...")
                time.sleep(wait)
                continue
            raise
        except (urllib.error.URLError, TimeoutError) as exc:
            if attempt >= 2:
                raise
            wait = 6 * (attempt + 1)
            print(f"    [red] {exc}; reintentando en {wait}s...")
            time.sleep(wait)
        finally:
            _LAST_REQ_TS = time.monotonic()

    raise RateLimitError("No se pudo completar la consulta a Wikipedia.")


def fetch_page_cached(
    page_title: str,
    delay: float = 3.0,
    allow_net: bool = True,
    refresh_cache: bool = False,
) -> dict | None:
    cf = cache_file("page", page_title)
    if cf.exists() and not refresh_cache:
        return json.loads(cf.read_text(encoding="utf-8"))
    if not allow_net:
        return None
    data = wiki_get(
        {"action": "parse", "page": page_title, "prop": "sections|text", "redirects": "1"},
        delay=delay,
    )
    cf.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    return data


def search_club_cached(
    nombre: str,
    delay: float = 3.0,
    allow_net: bool = True,
    refresh_cache: bool = False,
) -> list[str]:
    cf = cache_file("search", nombre)
    if cf.exists() and not refresh_cache:
        data = json.loads(cf.read_text(encoding="utf-8"))
    elif allow_net:
        data = wiki_get(
            {"action": "query", "list": "search", "srsearch": f"{nombre} futbol Argentina", "srlimit": "3"},
            delay=delay,
        )
        cf.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    else:
        return []
    return [h.get("title", "") for h in data.get("query", {}).get("search", []) if h.get("title")]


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
    found = YEAR_RE.findall(clean_ws(texto))
    seen: list[str] = []
    for y in found:
        y_clean = re.sub(r"\s+", "", y.replace("\u2013", "-"))
        if y_clean not in seen:
            seen.append(y_clean)
    return seen


def extraer_conteo_celda(texto: str) -> tuple[int | None, bool]:
    s = clean_ws(texto)
    m_ts = TS_RE.search(s)
    if m_ts:
        return (int(m_ts.group(1)), True)
    m_solo = SOLO_CNT_RE.search(s)
    if m_solo:
        val = int(m_solo.group(1))
        if 0 <= val <= 99:
            return (val, True)
    m_x = re.search(r"^(\d{1,2})\s*[x\u00d7]\s+", s)
    if m_x:
        return (int(m_x.group(1)), False)
    m_w = re.search(r"\b(\d{1,2})\s*(?:t[i\u00ed]tulos?|veces|copas?|campeonatos?)\b", s, re.I)
    if m_w:
        return (int(m_w.group(1)), False)
    return (None, False)


class WikiPalmaresParser(HTMLParser):
    def __init__(self, es_anexo: bool = False) -> None:
        super().__init__(convert_charrefs=True)
        self.es_anexo = es_anexo
        self.ignore_depth = 0
        self.ref_ol_depth = 0
        self.heading_stack: list[tuple[int, str, bool, bool]] = []
        self.cur_heading_lvl = 0
        self.cur_heading_buf: list[str] = []
        self.li_stack: list[dict] = []
        self.table_stack: list[dict] = []
        self.links: list[str] = []
        self.emitted_lis: list[tuple[str, str]] = []
        self.emitted_rows: list[tuple[str, list[str], list[str]]] = []

    def _ctx_estado(self, extra: str = "") -> tuple[str, bool, bool]:
        partes = [h[1] for h in self.heading_stack]
        if extra:
            partes.append(extra)
        in_palm = self.es_anexo or any(h[3] for h in self.heading_stack)
        skip = any(h[2] for h in self.heading_stack)
        if extra and SKIP_HEADING_RE.search(extra):
            skip = True
        return (" | ".join(partes), in_palm, skip)

    def _in_skip_table(self) -> bool:
        return any(tbl["skip_tbl"] for tbl in self.table_stack)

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

        if t == "a" and "href" in ad and not self._in_skip_table():
            href = ad["href"]
            if "/wiki/" in href:
                raw_t = urllib.parse.unquote(href.split("/wiki/", 1)[1].split("#", 1)[0]).replace("_", " ")
                rn = norm(raw_t)
                if rn.startswith("anexo ") and re.search(r"palmar|titul", rn):
                    if not SKIP_ANEXO_RE.search(rn):
                        self.links.append(raw_t)

        if t == "ol" and "references" in ad.get("class", "").lower():
            self.ref_ol_depth += 1
            return
        if self.ref_ol_depth > 0:
            if t == "ol":
                self.ref_ol_depth += 1
            return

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
            cls = ad.get("class", "").lower()
            skip_tbl = any(
                w in cls for w in ("navbox", "infobox", "metadata", "ambox", "vertical-navbox", "sistersitebox", "sidebar")
            )
            self.table_stack.append({
                "headers": [],
                "rows": [],
                "cur_row": None,
                "cur_cell": None,
                "is_hdr_row": False,
                "col_idx": 0,
                "rowspans": {},
                "sub_ctx": "",
                "skip_tbl": skip_tbl,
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
        if t == "ol" and self.ref_ol_depth > 0:
            self.ref_ol_depth -= 1
            return
        if self.ref_ol_depth > 0:
            return

        if t in ("sup", "style", "script", "noscript"):
            self.ignore_depth = max(0, self.ignore_depth - 1)
            return
        if self.ignore_depth > 0:
            return

        if t in ("h2", "h3", "h4", "h5", "h6") and self.cur_heading_lvl == int(t[1]):
            ht = clean_ws("".join(self.cur_heading_buf))
            hn = re.sub(r"\beditar\b", "", norm(ht)).strip()
            while self.heading_stack and self.heading_stack[-1][0] >= self.cur_heading_lvl:
                self.heading_stack.pop()
            skip = bool(SKIP_HEADING_RE.search(hn))
            is_palm = bool(PALMARES_HDR_RE.search(hn))
            self.heading_stack.append((self.cur_heading_lvl, hn, skip, is_palm))
            self.cur_heading_lvl = 0
            self.cur_heading_buf = []
            return

        if t in ("p", "div"):
            self._append_text(" ")
            return

        if t == "li" and self.li_stack:
            item = self.li_stack.pop()
            ctx, in_palm, skip = self._ctx_estado()
            txt = clean_ws("".join(item["buf"]))
            if (
                in_palm
                and not skip
                and not self._in_skip_table()
                and not item["has_child"]
                and txt
                and not txt.startswith("\u2191")
                and "consultado el " not in txt.lower()
                and "error en la cita" not in txt.lower()
            ):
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
            if row is not None and not self._in_skip_table():
                self._flush_rowspans(tbl)
                non_empty = [c for c in row if c]
                if non_empty:
                    is_banner = len(row) >= 2 and len(non_empty) == 1
                    if is_banner:
                        bn = norm(non_empty[0])
                        if (
                            SKIP_HEADING_RE.search(bn)
                            or any(
                                w in bn
                                for w in ("amateur", "profesional", "nacional", "internacional", "regional", "provincial", "femenin", "reserva", "juvenil", "inferior", "liga ")
                            )
                        ):
                            tbl["sub_ctx"] = bn
                    elif tbl["is_hdr_row"] and (not tbl["rows"] or len(non_empty) >= 2):
                        tbl["headers"] = row
                        tbl["sub_ctx"] = ""
                    else:
                        ctx, in_palm, skip = self._ctx_estado(tbl["sub_ctx"])
                        if in_palm and not skip:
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
        if self.ignore_depth > 0 or self.ref_ol_depth > 0:
            return
        self._append_text(data)


def detectar_era(ctx: str, texto: str) -> str:
    n = norm(f"{ctx} {texto}")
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
    if entry.get("from_ts") and not prev.get("from_ts"):
        store[key] = entry
        return
    if prev.get("from_ts") and not entry.get("from_ts"):
        return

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


def extraer_copas_de_html(frag_html: str, es_anexo: bool = False) -> tuple[list[dict], list[str], dict, WikiPalmaresParser]:
    parser = WikiPalmaresParser(es_anexo=es_anexo)
    parser.feed(frag_html)

    store_rows: dict[str, dict] = {}
    ts_count = 0

    for ctx, headers, row in parser.emitted_rows:
        if len(row) < 2:
            continue
        hn = [norm(h) for h in headers]

        if hn and SKIP_HDR_TBL_RE.search(" ".join(hn)):
            continue
        if SKIP_HEADING_RE.search(ctx):
            continue

        name_idx = None
        for i, c in enumerate(row):
            h = hn[i] if i < len(hn) else ""
            if h and re.search(r"competi|torneo|copa|campeonato|titulo", h) and not BAD_HDR_RE.search(h):
                if detectar_competicion(c[:140]):
                    name_idx = i
                    break
        if name_idx is None:
            for i, c in enumerate(row):
                if c and detectar_competicion(c[:140]):
                    name_idx = i
                    break
        if name_idx is None:
            continue

        name_cell = clean_ws(row[name_idx])
        comp = detectar_competicion(name_cell[:140])
        if not comp:
            continue
        tipo, canon, ambito = comp

        if hn:
            if "internacional" in hn[0]:
                ambito = "internacional"
            elif "nacional" in hn[0]:
                ambito = "nacional"

        cnt, from_ts = extraer_conteo_celda(name_cell)
        if from_ts and cnt == 0:
            continue

        tit_cols = [
            i for i, h in enumerate(hn)
            if i != name_idx and re.search(r"\btitul|\bcamp|\bganad|\bcant|\btotal", h) and not BAD_HDR_RE.search(h)
        ]

        anios: list[str] = []
        if tit_cols:
            for i in tit_cols:
                if i < len(row):
                    cand_yrs = extraer_anios(row[i])
                    if len(cand_yrs) > len(anios):
                        anios = cand_yrs
        else:
            for i, c in enumerate(row):
                if i == name_idx:
                    continue
                h = hn[i] if i < len(hn) else ""
                if h and BAD_HDR_RE.search(h):
                    continue
                if YEAR_RE.search(c):
                    cand_yrs = extraer_anios(c)
                    if len(cand_yrs) > len(anios):
                        anios = cand_yrs

        if cnt is None:
            for i in tit_cols:
                if i < len(row):
                    m_num = NUM_CELL_RE.match(clean_ws(row[i]))
                    if m_num and int(m_num.group(1)) >= 1:
                        cnt = int(m_num.group(1))
                        break

        if cnt is None and hn:
            for i, c in enumerate(row):
                if i == name_idx or i >= len(hn):
                    continue
                h = hn[i]
                if h and GOOD_HDR_RE.search(h) and not BAD_HDR_RE.search(h):
                    m_num = NUM_CELL_RE.match(clean_ws(c))
                    if m_num and int(m_num.group(1)) >= 1:
                        cnt = int(m_num.group(1))
                        break

        if cnt is None:
            cnt = len(anios)
        if cnt is None or cnt <= 0 or cnt > 99:
            continue

        if from_ts:
            ts_count += 1

        key = f"{tipo}:{norm(canon)}"
        merge_entry(store_rows, {
            "key": key,
            "tipo": tipo,
            "nombre": canon,
            "cantidad": cnt,
            "ambito": ambito,
            "anios": anios,
            "era": detectar_era(ctx, " ".join(row)),
            "from_ts": from_ts,
        })

    store_lis: dict[str, dict] = {}
    if ts_count == 0 and not store_rows:
        for ctx, txt in parser.emitted_lis:
            if SKIP_HEADING_RE.search(ctx):
                continue
            head = txt.split(":", 1)[0][:130]
            comp = detectar_competicion(head)
            if not comp:
                continue
            tipo, canon, ambito = comp
            tail = txt.split(":", 1)[1] if ":" in txt else txt
            anios = extraer_anios(tail)
            cnt, from_ts = extraer_conteo_celda(head)
            if from_ts and cnt == 0:
                continue
            if cnt is None:
                cnt = len(anios)
            if cnt <= 0 or cnt > 99:
                continue
            key = f"{tipo}:{norm(canon)}"
            merge_entry(store_lis, {
                "key": key,
                "tipo": tipo,
                "nombre": canon,
                "cantidad": cnt,
                "ambito": ambito,
                "anios": anios,
                "era": detectar_era(ctx, txt),
                "from_ts": from_ts,
            })

    chosen = store_rows if store_rows else store_lis
    copas = [
        {
            "tipo": item["tipo"],
            "nombre": item["nombre"],
            "cantidad": item["cantidad"],
            "ambito": item["ambito"],
            "anios": item["anios"],
        }
        for item in chosen.values()
    ]
    diag = {
        "n_lis": len(parser.emitted_lis),
        "n_rows": len(parser.emitted_rows),
        "ts_count": ts_count,
    }
    return (copas, list(dict.fromkeys(parser.links)), diag, parser)


def html_from_parse_resp(data_html: dict) -> str:
    txt = data_html.get("parse", {}).get("text", "")
    if isinstance(txt, dict):
        return str(txt.get("*", "") or "")
    return str(txt or "")


def score_resultado(copas: list[dict], ts_count: int) -> tuple[int, int, int]:
    return (ts_count, len(copas), sum(int(c.get("cantidad", 0)) for c in copas))


def parsear_pagina(
    page_title: str,
    delay: float = 3.0,
    allow_net: bool = True,
    refresh_cache: bool = False,
    debug: bool = False,
    dump_rows: bool = False,
) -> tuple[list[dict], int, list[str], str, bool]:
    data = fetch_page_cached(page_title, delay=delay, allow_net=allow_net, refresh_cache=refresh_cache)
    if data is None:
        return ([], 0, [], "", False)
    if "error" in data or "parse" not in data:
        if debug:
            print(f"  [debug] page='{page_title}' -> error={data.get('error', {}).get('info', 'sin parse')}")
        return ([], 0, [], "", True)

    resolved_title = data["parse"].get("title", page_title)
    es_anexo = norm(resolved_title).startswith("anexo ")
    frag = html_from_parse_resp(data)
    if not frag:
        return ([], 0, [], resolved_title, True)

    copas, links, diag, parser = extraer_copas_de_html(frag, es_anexo=es_anexo)
    if debug:
        print(
            f"  [debug] resolved='{resolved_title}' es_anexo={es_anexo} -> "
            f"lis={diag['n_lis']} rows={diag['n_rows']} ts={diag['ts_count']} copas={len(copas)} links={links}"
        )
    if dump_rows:
        print(f"  --- DUMP {resolved_title} (rows={len(parser.emitted_rows)}, lis={len(parser.emitted_lis)}) ---")
        for ctx, hdrs, row in parser.emitted_rows[:45]:
            print(f"    ROW ctx={ctx!r} | hdrs={hdrs} | row={row}")
        for ctx, txt in parser.emitted_lis[:30]:
            print(f"    LI  ctx={ctx!r} | txt={txt[:200]!r}")

    return (copas, diag["ts_count"], links, resolved_title, True)


def buscar_titulos_club(
    nombre: str,
    info: dict | None,
    delay: float = 3.0,
    allow_net: bool = True,
    refresh_cache: bool = False,
) -> list[str]:
    cands: list[str] = []
    if info:
        tw = titulo_desde_url(info.get("url_wikipedia", ""))
        tp = titulo_desde_url(info.get("url_palmares", ""))
        if tw:
            cands.append(tw)
        if tp and tp not in cands:
            cands.append(tp)
    if not cands:
        for t in search_club_cached(nombre, delay=delay, allow_net=allow_net, refresh_cache=refresh_cache):
            if t not in cands:
                cands.append(t)
    return cands


def procesar_club(
    nombre: str,
    info: dict | None,
    delay: float = 3.0,
    allow_net: bool = True,
    refresh_cache: bool = False,
    debug: bool = False,
    dump_rows: bool = False,
) -> dict | None:
    cands = buscar_titulos_club(nombre, info, delay=delay, allow_net=allow_net, refresh_cache=refresh_cache)
    if debug:
        print(f"=== DEBUG {nombre} ===")
        print(f"  cands={cands}")

    mejor_copas: list[dict] = []
    mejor_ts = 0
    mejor_pag = ""
    anexos_cola: list[str] = []
    visitados: set[str] = set()
    vio_algo = False

    for titulo in cands:
        if titulo in visitados:
            continue
        visitados.add(titulo)
        copas, ts_cnt, links, res_title, fetched = parsear_pagina(
            titulo,
            delay=delay,
            allow_net=allow_net,
            refresh_cache=refresh_cache,
            debug=debug,
            dump_rows=dump_rows,
        )
        if fetched:
            vio_algo = True
        if res_title:
            visitados.add(res_title)
        if score_resultado(copas, ts_cnt) > score_resultado(mejor_copas, mejor_ts):
            mejor_copas = copas
            mejor_ts = ts_cnt
            mejor_pag = res_title
        for lk in links:
            if lk not in visitados and lk not in anexos_cola:
                anexos_cola.append(lk)
        if mejor_ts >= 1:
            break

    if mejor_ts == 0:
        for anx in anexos_cola[:2]:
            if anx in visitados:
                continue
            visitados.add(anx)
            copas, ts_cnt, _, res_title, fetched = parsear_pagina(
                anx,
                delay=delay,
                allow_net=allow_net,
                refresh_cache=refresh_cache,
                debug=debug,
                dump_rows=dump_rows,
            )
            if fetched:
                vio_algo = True
            if score_resultado(copas, ts_cnt) > score_resultado(mejor_copas, mejor_ts):
                mejor_copas = copas
                mejor_ts = ts_cnt
                mejor_pag = res_title
            if mejor_ts >= 1:
                break

    if not vio_algo and not allow_net:
        return None

    return {
        "estado": "ok" if mejor_copas else "sin_detectar",
        "fuente_pagina": mejor_pag,
        "copas": mejor_copas,
    }


def resumen_linea(nombre: str, res: dict) -> str:
    copas = res.get("copas", [])
    if not copas:
        return f"{nombre}: sin_detectar ({res.get('fuente_pagina') or 'sin pagina'})"
    nac = sum(int(c["cantidad"]) for c in copas if c.get("ambito") == "nacional")
    intl = sum(int(c["cantidad"]) for c in copas if c.get("ambito") == "internacional")
    tot = nac + intl
    det = ", ".join(f"{c['nombre']} x{c['cantidad']}" for c in copas[:5])
    extra = f" (+{len(copas) - 5} mas)" if len(copas) > 5 else ""
    return f"{nombre}: {tot} tit. ({nac} nac / {intl} int) -> {det}{extra} [{res.get('fuente_pagina','')}]"


def save_doc(salida: dict[str, dict]) -> None:
    doc = {
        "actualizado": date.today().isoformat(),
        "fuente": "Wikipedia en espanol (es.wikipedia.org)",
        "clubes": salida,
    }
    OUT_PATH.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> None:
    if not DATOS_PATH.exists():
        raise FileNotFoundError(f"No existe {DATOS_PATH}")

    args = sys.argv[1:]
    reparse = "--reparse" in args
    force = "--force" in args or reparse
    refresh_cache = "--refresh-cache" in args
    delay = 3.0
    if "--delay" in args:
        i = args.index("--delay")
        if i + 1 < len(args):
            delay = max(1.0, float(args[i + 1]))

    datos = json.loads(DATOS_PATH.read_text(encoding="utf-8"))
    info_map = json.loads(INFO_PATH.read_text(encoding="utf-8")) if INFO_PATH.exists() else {}
    info_by_norm = {norm(k): v for k, v in info_map.items()}
    equipos = datos.get("equipos", [])

    for flag in ("--debug", "--dump"):
        if flag in args:
            i = args.index(flag)
            if i + 1 < len(args):
                filtro = norm(args[i + 1])
                for eq in equipos:
                    nombre = eq.get("nombre", "").strip()
                    if filtro in norm(nombre):
                        info = info_map.get(nombre) or info_by_norm.get(norm(nombre))
                        res = procesar_club(
                            nombre,
                            info,
                            delay=delay,
                            allow_net=not reparse,
                            refresh_cache=refresh_cache,
                            debug=True,
                            dump_rows=(flag == "--dump"),
                        )
                        if res is None:
                            print(f"{nombre}: no esta en cache todavia.")
                        else:
                            print(resumen_linea(nombre, res))
                            print(json.dumps(res, ensure_ascii=False, indent=2))
                return

    salida: dict[str, dict] = {}
    if OUT_PATH.exists():
        try:
            salida = dict(json.loads(OUT_PATH.read_text(encoding="utf-8")).get("clubes", {}))
        except (ValueError, OSError):
            salida = {}

    modo = "solo cache (--reparse)" if reparse else f"delay={delay}s, cache={CACHE_DIR.name}"
    print(f"Procesando {len(equipos)} equipos ({modo})...")
    detenido_por_429 = False

    for idx, eq in enumerate(equipos, 1):
        nombre = eq.get("nombre", "").strip()
        if not nombre:
            continue
        prev = salida.get(nombre)
        if not force and prev and prev.get("estado") == "ok" and prev.get("copas"):
            print(f"[{idx}/{len(equipos)}] {resumen_linea(nombre, prev)} [ya guardado]")
            continue

        info = info_map.get(nombre) or info_by_norm.get(norm(nombre))
        try:
            res = procesar_club(
                nombre,
                info,
                delay=delay,
                allow_net=not reparse,
                refresh_cache=refresh_cache,
                debug=False,
            )
            if res is None:
                print(f"[{idx}/{len(equipos)}] {nombre}: sin cache local")
                continue
            salida[nombre] = res
            save_doc(salida)
            print(f"[{idx}/{len(equipos)}] {resumen_linea(nombre, res)}")
        except RateLimitError as exc:
            print(f"\n[{idx}/{len(equipos)}] {nombre}: FRENADO POR LIMITE DE WIKIPEDIA ({exc})")
            print("Se guardo todo el progreso hasta aca. Espera unos minutos y volve a correr el mismo comando para seguir.")
            detenido_por_429 = True
            save_doc(salida)
            break
        except (urllib.error.URLError, TimeoutError, ValueError, KeyError) as exc:
            print(f"[{idx}/{len(equipos)}] {nombre}: ERROR ({exc})")
            salida.setdefault(nombre, {"estado": "pendiente", "fuente_pagina": "", "copas": []})
            save_doc(salida)

    if not detenido_por_429:
        save_doc(salida)
        ok_cnt = sum(1 for v in salida.values() if v.get("estado") == "ok" and v.get("copas"))
        sd_cnt = sum(1 for v in salida.values() if v.get("estado") == "sin_detectar")
        print(f"\nOK: guardado {OUT_PATH} ({len(salida)} clubes | {ok_cnt} con copas | {sd_cnt} sin_detectar).")


if __name__ == "__main__":
    main()