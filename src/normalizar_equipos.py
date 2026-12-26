from __future__ import annotations

from difflib import SequenceMatcher
from typing import Iterable
import re
import unicodedata

# Alias puntuales donde la abreviatura o sigla no alcanza por si sola
ALIAS_EXPLICITOS = {
    "newells": "newells old boys",
    "newells old boys": "newells old boys",
    "n o boys": "newells old boys",
    "n old boys": "newells old boys",
    "central cba": "central cordoba",
    "central cordoba sde": "central cordoba",
    "central cordoba s e": "central cordoba",
    "estudiantes rc": "estudiantes rio cuarto",
    "estudiantes r c": "estudiantes rio cuarto",
    "estudiantes rio 4": "estudiantes rio cuarto",
    "a tucuman": "atletico tucuman",
    "d riestra": "deportivo riestra",
    "d madryn": "deportivo madryn",
    "def y justicia": "defensa justicia",
    "godoy cruz at": "godoy cruz",
    "godoy cruz antonio tomba": "godoy cruz",
    "talleres cba": "talleres cordoba",
    "instituto cba": "instituto",
    "instituto cordoba": "instituto",
    "sarmiento de junin": "sarmiento junin",
    "union sf": "union santa fe",
    "union s f": "union santa fe",
    "colon sf": "colon santa fe",
    "colon s f": "colon santa fe",
    "san martin tuc": "san martin tucuman",
    "gimnasia y esgrima mendoza": "gimnasia mendoza",
    "gimnasia y esgrima la plata": "gimnasia plata",
    "san lorenzo de almagro": "san lorenzo",
    "velez": "velez sarsfield",
    "argentinos": "argentinos juniors",
    "boca": "boca juniors",
    "river": "river plate",
}

EXPANSIONES_TOKEN = {
    "dep": "deportivo",
    "deport": "deportivo",
    "deportiv": "deportivo",
    "atl": "atletico",
    "atlet": "atletico",
    "ind": "independiente",
    "indep": "independiente",
    "def": "defensa",
    "jrs": "juniors",
    "jr": "juniors",
    "jun": "juniors",
    "gim": "gimnasia",
    "gimn": "gimnasia",
    "est": "estudiantes",
    "arg": "argentinos",
    "sta": "santa",
    "sto": "santo",
    "newell": "newells",
}

STOPWORDS = {
    "club", "de", "del", "la", "el", "los", "las", "y",
    "ca", "cd", "csd", "csyd", "aa", "as", "fc", "cf", "sc", "ac",
    "futbol", "football", "esgrima", "asociacion", "social",
}

PREFIJOS_TIPO = {"atletico", "deportivo", "sportivo"}

# Palabras que distinguen clubes distintos: si aparecen de un solo lado, se bloquea fuzzy
DISCRIMINADORES = {
    "rivadavia", "mendoza", "plata", "cordoba", "cuarto", "juan", "tucuman",
    "madryn", "riestra", "junin", "rafaela", "sarandi", "oeste", "chicago",
    "bahia", "salta", "chaco", "formosa", "parana", "corrientes", "jujuy",
    "rosario", "santiago", "santa", "fe", "rio", "union", "colon", "talleres",
    "belgrano", "instituto", "racing", "boca", "river", "velez", "banfield",
    "lanus", "tigre", "huracan", "platense", "aldosivi", "barracas", "sarmiento",
    "newells", "patronato", "arsenal", "quilmes", "temperley", "chacarita",
    "olympo", "olimpo", "ferro", "godoy", "cruz", "lorenzo",
}


def _limpiar_base(nombre: str) -> str:
    s = unicodedata.normalize("NFD", str(nombre or ""))
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    s = s.replace("'", "").replace("\u2019", "")
    s = re.sub(r"[^a-zA-Z0-9\s]", " ", s).lower()
    s = " ".join(s.split())
    # Siglas de dos letras antes de tokenizar
    s = re.sub(r"\bs\s+j\b", "san juan", s)
    s = re.sub(r"\bl\s+p\b", "la plata", s)
    s = re.sub(r"\bs\s+f\b", "santa fe", s)
    s = re.sub(r"\bs\s+e\b", "santiago estero", s)
    s = re.sub(r"\bsj\b", "san juan", s)
    s = re.sub(r"\blp\b", "la plata", s)
    return s


def clave_canonica(nombre: str) -> str:
    s = _limpiar_base(nombre)
    if not s:
        return ""
    if s in ALIAS_EXPLICITOS:
        s = ALIAS_EXPLICITOS[s]
    tokens = [EXPANSIONES_TOKEN.get(t, t) for t in s.split()]
    tokens = [t for t in tokens if t not in STOPWORDS]
    res = " ".join(tokens)
    if res in ALIAS_EXPLICITOS:
        res = _limpiar_base(ALIAS_EXPLICITOS[res])
        tokens = [EXPANSIONES_TOKEN.get(t, t) for t in res.split()]
        res = " ".join(t for t in tokens if t not in STOPWORDS)
    return res


def _clave_nucleo(clave: str) -> tuple[str, set[str]]:
    toks = clave.split()
    tipos = {t for t in toks if t in PREFIJOS_TIPO}
    resto = [t for t in toks if t not in PREFIJOS_TIPO]
    return (" ".join(resto) if resto else clave, tipos)


def buscar_coincidencia(nombre: str, conocidos: Iterable[str], umbral: float = 0.88) -> str | None:
    """Devuelve el nombre canonico existente si coincide (sin falsos merges), o None."""
    lista = list(conocidos)
    if not lista:
        return None

    objetivo_raw = str(nombre or "").strip()
    if not objetivo_raw:
        return None

    # 1. Exacto (ignorando mayusculas y espacios)
    low_map = {str(c).strip().lower(): c for c in lista}
    if objetivo_raw.lower() in low_map:
        return low_map[objetivo_raw.lower()]

    # 2. Clave canonica exacta
    c_obj = clave_canonica(objetivo_raw)
    if not c_obj:
        return None
    canon_map = {clave_canonica(c): c for c in lista}
    if c_obj in canon_map:
        return canon_map[c_obj]

    # 3. Nucleo sin prefijos genericos (atletico / deportivo / sportivo) si no chocan entre si
    nuc_obj, tipos_obj = _clave_nucleo(c_obj)
    for cand in lista:
        c_cand = clave_canonica(cand)
        nuc_cand, tipos_cand = _clave_nucleo(c_cand)
        if nuc_obj and nuc_obj == nuc_cand:
            # Permitir solo si uno tiene prefijo y el otro no (evita Deportivo X == Atletico X)
            if not (tipos_obj and tipos_cand and tipos_obj != tipos_cand):
                return cand

    # 4. Fuzzy controlado para erratas tipograficas (nunca mezcla ciudades ni clubes distintos)
    if len(c_obj) < 6:
        return None
    toks_obj = c_obj.split()
    set_obj = set(toks_obj)
    puntajes = []

    for cand in lista:
        c_cand = clave_canonica(cand)
        if len(c_cand) < 6:
            continue
        toks_cand = c_cand.split()
        set_cand = set(toks_cand)
        solo_obj = sorted(set_obj - set_cand)
        solo_cand = sorted(set_cand - set_obj)
        diff = set(solo_obj) | set(solo_cand)

        # Si hay distinta cantidad de palabras o un discriminador solo de un lado -> bloquear
        if len(solo_obj) != len(solo_cand):
            continue
        if diff & DISCRIMINADORES:
            continue
        # Cada palabra distinta debe parecerse al menos 0.72 (errata real, no club distinto)
        if solo_obj and not all(
            any(SequenceMatcher(None, a, b).ratio() >= 0.72 for b in solo_cand)
            for a in solo_obj
        ):
            continue

        ratio = SequenceMatcher(None, c_obj, c_cand).ratio()
        if ratio >= umbral:
            puntajes.append((ratio, cand))

    if not puntajes:
        return None
    puntajes.sort(key=lambda x: x[0], reverse=True)
    mejor_ratio, mejor_cand = puntajes[0]
    if len(puntajes) > 1 and (mejor_ratio - puntajes[1][0]) < 0.04:
        return None
    return mejor_cand


def unificar_nombre(nombre: str, conocidos: Iterable[str], avisar: bool = False) -> str:
    match = buscar_coincidencia(nombre, conocidos)
    if match is not None:
        if avisar and match != nombre:
            print(f"[alias auto] '{nombre}' -> '{match}'")
        return match
    return " ".join(str(nombre or "").strip().split())


if __name__ == "__main__":
    # Autotest de alias y anticolisiones
    base = [
        "Independiente", "Ind. Rivadavia", "Estudiantes L.P.", "Estudiantes Rio Cuarto",
        "Gimnasia L.P.", "Gimnasia Mendoza", "San Martin S.J.", "Dep. Riestra",
        "Atl. Tucuman", "Argentinos Jrs", "Union de Santa Fe", "Talleres Cordoba",
        "Newells Old Boys", "Deportivo Madryn",
    ]
    pruebas_ok = [
        ("Dep. Madryn", "Deportivo Madryn"),
        ("D. Madryn", "Deportivo Madryn"),
        ("Club Deportivo Madryn", "Deportivo Madryn"),
        ("Atletico Tucuman", "Atl. Tucuman"),
        ("Independiente Rivadavia", "Ind. Rivadavia"),
        ("Estudiantes de Rio Cuarto", "Estudiantes Rio Cuarto"),
        ("Estudiantes La Plata", "Estudiantes L.P."),
        ("San Martin (SJ)", "San Martin S.J."),
        ("Newell's Old Boys", "Newells Old Boys"),
        ("Argentinos Juniors", "Argentinos Jrs"),
        ("Sarmiento de Junin", None),
        ("San Martin Tucuman", None),
        ("Dep. Moron", None),
    ]
    fallos = 0
    for entrada, esperado in pruebas_ok:
        obtenido = buscar_coincidencia(entrada, base)
        ok = obtenido == esperado
        if not ok:
            fallos += 1
        print(f"  {'OK' if ok else 'FALLO'}: '{entrada}' -> {obtenido!r} (esperado {esperado!r})")
    if fallos:
        raise SystemExit(f"ERROR: {fallos} pruebas fallaron.")
    print("Autotest normalizar_equipos: TODO OK.")