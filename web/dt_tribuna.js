/* === LA POSTA V3: COPILOTO GLOBAL MODO TRIBUNA (Todas las secciones) === */
(function () {
  "use strict";

  var MAX_K = 9;
  var DC_RHO = -0.06;

  var state = {
    open: false,
    ctxKey: "",
    matchKey: "",
    base: null,
    mods: [],
    lastStats: null,
    banterCount: 0,
    quizScore: 0,
    quizPlayed: 0,
    quizSeen: {},
    lastPick: {},
    msgsEl: null,
    modsBarEl: null,
    chipsEl: null,
    kickerEl: null,
    titleEl: null,
    overlayEl: null,
    fabEl: null,
    fabCtxEl: null
  };

  /* ----------------------------------------------------------------
     UTILIDADES SEGURAS
     ---------------------------------------------------------------- */
  function norm(str) {
    return String(str || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[¿?¡!.,;:()"\[\]]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function pickFresh(bucket, arr) {
    if (!arr || !arr.length) return "";
    if (arr.length === 1) return arr[0];
    var prev = state.lastPick[bucket];
    var idx = Math.floor(Math.random() * arr.length);
    if (idx === prev) {
      idx = (idx + 1 + Math.floor(Math.random() * (arr.length - 1))) % arr.length;
    }
    state.lastPick[bucket] = idx;
    return arr[idx];
  }

  function pct1(v) {
    return Math.round(v * 100) + "%";
  }

  function fmtNum(v) {
    return (Math.round(v * 100) / 100).toFixed(2).replace(".", ",");
  }

  function parsePctStr(s) {
    var m = String(s || "").match(/(\d{1,3}(?:[.,]\d+)?)\s*%/);
    if (!m) return null;
    var val = parseFloat(m[1].replace(",", "."));
    return isNaN(val) ? null : val;
  }

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function shortName(name) {
    var s = String(name || "").trim();
    if (!s) return "Club";
    var repl = {
      "Argentinos Juniors": "Argentinos",
      "Atletico Tucuman": "Atl. Tucuman",
      "Atlético Tucumán": "Atl. Tucuman",
      "Barracas Central": "Barracas",
      "Central Cordoba": "Ctral. Cordoba",
      "Central Córdoba": "Ctral. Cordoba",
      "Defensa y Justicia": "Defensa",
      "Deportivo Riestra": "Riestra",
      "Estudiantes LP": "Estudiantes",
      "Gimnasia LP": "Gimnasia",
      "Newell's Old Boys": "Newell's",
      "Rosario Central": "Central",
      "Velez Sarsfield": "Velez",
      "Vélez Sarsfield": "Velez",
      "Boca Juniors": "Boca",
      "River Plate": "River",
      "Racing Club": "Racing"
    };
    if (repl[s]) return repl[s];
    return s.length > 16 ? s.split(" ").slice(0, 2).join(" ") : s;
  }

  /* ----------------------------------------------------------------
     APODOS DE CLUBES ARGENTINOS
     ---------------------------------------------------------------- */
  var CLUB_ALIASES = [
    { key: "boca", display: "Boca Juniors", terms: ["boca", "xeneize", "azul y oro", "bombonera"] },
    { key: "river", display: "River Plate", terms: ["river", "millo", "millonario", "monumental"] },
    { key: "independiente", display: "Independiente", terms: ["independiente", "rojo", "diablo"] },
    { key: "racing", display: "Racing Club", terms: ["racing", "academia", "acade", "cilindro"] },
    { key: "san lorenzo", display: "San Lorenzo", terms: ["san lorenzo", "cuervo", "ciclon", "boedo", "casla"] },
    { key: "estudiantes", display: "Estudiantes LP", terms: ["estudiantes", "pincha", "leon", "edlp"] },
    { key: "gimnasia", display: "Gimnasia LP", terms: ["gimnasia", "lobo", "tripero", "gelp"] },
    { key: "huracan", display: "Huracan", terms: ["huracan", "globo", "quemero", "duco"] },
    { key: "velez", display: "Velez Sarsfield", terms: ["velez", "fortin", "fortinero", "liniers"] },
    { key: "rosario central", display: "Rosario Central", terms: ["rosario central", "central", "canalla", "arroyito"] },
    { key: "newell", display: "Newell's Old Boys", terms: ["newell", "newells", "nob", "lepra", "leproso"] },
    { key: "lanus", display: "Lanus", terms: ["lanus", "granate", "grana"] },
    { key: "banfield", display: "Banfield", terms: ["banfield", "taladro"] },
    { key: "argentinos", display: "Argentinos Juniors", terms: ["argentinos", "bicho", "paternal", "aaaj"] },
    { key: "defensa", display: "Defensa y Justicia", terms: ["defensa", "halcon", "varela", "dyj"] },
    { key: "talleres", display: "Talleres", terms: ["talleres", "taller", "albiazul", "la t"] },
    { key: "belgrano", display: "Belgrano", terms: ["belgrano", "pirata", "alberdi", "cab"] },
    { key: "central cordoba", display: "Central Cordoba", terms: ["central cordoba", "ferroviario", "santiago"] },
    { key: "colon", display: "Colon", terms: ["colon", "sabalero"] },
    { key: "union", display: "Union", terms: ["union", "tatengue", "tate"] },
    { key: "tigre", display: "Tigre", terms: ["tigre", "matador de victoria"] },
    { key: "platense", display: "Platense", terms: ["platense", "calamar", "tense"] },
    { key: "aldosivi", display: "Aldosivi", terms: ["aldosivi", "tiburon"] },
    { key: "godoy cruz", display: "Godoy Cruz", terms: ["godoy cruz", "tomba", "bodeguero"] },
    { key: "atletico tucuman", display: "Atletico Tucuman", terms: ["atletico tucuman", "decano", "tucuman"] },
    { key: "instituto", display: "Instituto", terms: ["instituto", "gloria", "alta cordoba", "iacc"] },
    { key: "sarmiento", display: "Sarmiento", terms: ["sarmiento", "junin"] },
    { key: "barracas", display: "Barracas Central", terms: ["barracas", "guapo"] },
    { key: "riestra", display: "Deportivo Riestra", terms: ["riestra", "malevo"] },
    { key: "quilmes", display: "Quilmes", terms: ["quilmes", "cervecero", "qac"] }
  ];

  function matchesClubAliases(nText, clubName) {
    var cn = norm(clubName);
    for (var i = 0; i < CLUB_ALIASES.length; i++) {
      var entry = CLUB_ALIASES[i];
      if (cn.indexOf(entry.key) !== -1) {
        for (var j = 0; j < entry.terms.length; j++) {
          var re = new RegExp("(?:^|\\s)" + entry.terms[j].replace(/\s+/g, "\\s+") + "(?:\\s|$)");
          if (re.test(nText)) return true;
        }
      }
    }
    return false;
  }

  function findMentionedClubEntry(nText) {
    for (var i = 0; i < CLUB_ALIASES.length; i++) {
      var entry = CLUB_ALIASES[i];
      for (var j = 0; j < entry.terms.length; j++) {
        var re = new RegExp("(?:^|\\s)" + entry.terms[j].replace(/\s+/g, "\\s+") + "(?:\\s|$)");
        if (re.test(nText)) return entry;
      }
    }
    return null;
  }

  function detectSide(nText, base) {
    if (!base) return null;
    var nL = norm(base.localName);
    var nV = norm(base.visitaName);
    if (nText.indexOf(nL) !== -1) return "L";
    if (nText.indexOf(nV) !== -1) return "V";

    var aliasL = matchesClubAliases(nText, base.localName);
    var aliasV = matchesClubAliases(nText, base.visitaName);
    if (aliasL && !aliasV) return "L";
    if (aliasV && !aliasL) return "V";

    var stop = /^(club|atletico|deportivo|juniors|sarsfield|boys|plate|san|old|new|del|la|el|los|las)$/;
    var lTokens = nL.split(" ").filter(function (w) { return w.length >= 4 && !stop.test(w); });
    var vTokens = nV.split(" ").filter(function (w) { return w.length >= 4 && !stop.test(w); });
    var hitL = lTokens.some(function (t) { return nV.indexOf(t) === -1 && nText.indexOf(t) !== -1; });
    var hitV = vTokens.some(function (t) { return nL.indexOf(t) === -1 && nText.indexOf(t) !== -1; });
    if (hitL && !hitV) return "L";
    if (hitV && !hitL) return "V";

    if (/\b(local|de casa|en casa|anfitrion|el primero|al primero|primero)\b/.test(nText)) return "L";
    if (/\b(visita|visitante|afuera|de visitante|el segundo|al segundo|segundo)\b/.test(nText)) return "V";
    return null;
  }

  /* ----------------------------------------------------------------
     MINI-TRIVIA EVERGREEN (Sin datos mutables 2025-2026)
     ---------------------------------------------------------------- */
  var TRIVIA_BANK = [
    {
      q: "¿Cuál es el apodo histórico de Defensa y Justicia?",
      opts: ["El Halcón", "El Tiburón", "El Lobo"],
      ok: 0,
      exp: "A Defensa y Justicia le dicen **El Halcón** de Florencio Varela."
    },
    {
      q: "¿Qué club santafesino es conocido como «El Sabalero»?",
      opts: ["Unión", "Colón", "Rosario Central"],
      ok: 1,
      exp: "**Colón** es El Sabalero (por la pesca del sábalo en el río); Unión es El Tatengue."
    },
    {
      q: "¿Cómo se llama popularmente el estadio de Racing Club?",
      opts: ["El Palacio", "El Cilindro", "La Fortaleza"],
      ok: 1,
      exp: "El estadio Presidente Perón de Racing es conocido como **El Cilindro** de Avellaneda."
    },
    {
      q: "¿A qué club se lo apoda «El Taladro»?",
      opts: ["Lanús", "Quilmes", "Banfield"],
      ok: 2,
      exp: "**Banfield** es El Taladro (Lanús es El Granate y Quilmes es El Cervecero)."
    },
    {
      q: "¿Qué club cordobés lleva el apodo «La Gloria»?",
      opts: ["Instituto", "Belgrano", "Talleres"],
      ok: 0,
      exp: "**Instituto** de Alta Córdoba es La Gloria; Belgrano es El Pirata."
    },
    {
      q: "¿Cuál es el apodo de Platense?",
      opts: ["El Bicho", "El Calamar", "El Tiburón"],
      ok: 1,
      exp: "**Platense** es El Calamar (Argentinos Juniors es El Bicho y Aldosivi El Tiburón)."
    },
    {
      q: "¿En qué tres Mundiales se consagró campeón Argentina?",
      opts: ["1978, 1986 y 2022", "1974, 1986 y 2022", "1978, 1990 y 2022"],
      ok: 0,
      exp: "Argentina levantó la Copa del Mundo en **1978, 1986 y 2022**."
    },
    {
      q: "En estadística futbolera, ¿qué representa la sigla «xG»?",
      opts: ["Goles de visitante", "Goles esperados", "Goles en contra"],
      ok: 1,
      exp: "**xG** significa *expected goals* (goles esperados): mide la calidad de las chances creadas."
    },
    {
      q: "¿Qué corrige principalmente el ajuste Dixon-Coles sobre Poisson básico?",
      opts: ["Las tarjetas rojas", "Los marcadores bajos (0-0, 1-0, 1-1)", "El tiempo adicionado"],
      ok: 1,
      exp: "Dixon-Coles ajusta la correlación en **0-0, 1-0, 0-1 y 1-1**, muy frecuentes en el fútbol argentino."
    },
    {
      q: "¿A qué club mendocino le dicen «El Tomba»?",
      opts: ["Godoy Cruz", "Independiente Rivadavia", "Gimnasia de Mendoza"],
      ok: 0,
      exp: "**Godoy Cruz** es El Tomba (por la antigua bodega Tomba) y también El Bodeguero."
    },
    {
      q: "¿De qué club surgieron Diego Maradona y Alexis Mac Allister?",
      opts: ["Platense", "Argentinos Juniors", "Banfield"],
      ok: 1,
      exp: "Ambos salieron del semillero de **Argentinos Juniors** (El Bicho de La Paternal)."
    },
    {
      q: "¿Cuál es el clásico rival histórico de Rosario Central?",
      opts: ["Newell's Old Boys", "Colón", "Unión"],
      ok: 0,
      exp: "El clásico rosarino enfrenta a **Rosario Central** y **Newell's Old Boys**."
    },
    {
      q: "¿A qué club santiagueño apodan «El Ferroviario»?",
      opts: ["Atlético Tucumán", "Central Córdoba", "Barracas Central"],
      ok: 1,
      exp: "**Central Córdoba** de Santiago del Estero es El Ferroviario."
    },
    {
      q: "Si un equipo tiene 60% de chances de ganar, ¿cuántas veces aprox. NO gana en 100 partidos iguales?",
      opts: ["6 veces", "20 veces", "40 veces"],
      ok: 2,
      exp: "El complemento de 60% es **40%**: entre empate y derrota son unas 40 de cada 100."
    },
    {
      q: "¿Qué indica un «Brier Score» más bajo en un predictor?",
      opts: ["Que estuvo mejor calibrado", "Que apostó a más goles", "Que acertó menos"],
      ok: 0,
      exp: "El Brier Score mide el error cuadrático entre la probabilidad y el resultado real: **cuanto más bajo, mejor**."
    }
  ];

  /* ----------------------------------------------------------------
     ENCICLOPEDIA / KNOWLEDGE BASE (Puntuada por tokens)
     ---------------------------------------------------------------- */
  var KB = [
    {
      id: "xg", tag: "Concepto estadístico",
      keys: ["xg", "goles esperados", "expected goals", "lambda", "calidad de chance"],
      ans: "**xG (goles esperados)** estima cuántos goles debería convertir un equipo según la calidad de las situaciones creadas (distancia, ángulo, tipo de remate). Sirve para detectar si una racha ganadora se sostiene con juego o si fue puro gol aislado de media distancia."
    },
    {
      id: "poisson", tag: "Modelo matemático",
      keys: ["poisson", "distribucion poisson", "goles por partido", "formula goles"],
      ans: "La **distribución de Poisson** calcula la probabilidad de que cada equipo convierta 0, 1, 2, 3 o más goles a partir de su ataque, la defensa rival y la localía. Al cruzar ambas tablas armás la matriz de todos los marcadores posibles (`0-0`, `1-0`, `1-1`, etc.)."
    },
    {
      id: "dixon", tag: "Modelo matemático",
      keys: ["dixon", "coles", "dixon-coles", "rho", "marcadores bajos", "pocos goles"],
      ans: "**Dixon-Coles** es una mejora clave sobre Poisson básico para ligas cerradas como la argentina. Mete un parámetro `rho` que corrige la dependencia entre goles en resultados cortos (`0-0`, `1-0`, `0-1` y `1-1`), evitando subestimar empates."
    },
    {
      id: "elo", tag: "Modelo matemático",
      keys: ["elo", "rating", "sistema elo", "ranking de fuerza"],
      ans: "El **rating Elo** actualiza la fuerza de un equipo después de cada partido según el resultado y qué tan difícil era el rival. Ganarle al líder suma mucho más que ganarle al último; perder de local contra un equipo flojo resta bastante."
    },
    {
      id: "brier", tag: "Métrica de precisión",
      keys: ["brier", "brier score", "calibracion", "error cuadratico"],
      ans: "El **Brier Score** mide qué tan honestas son las probabilidades del bot: compara el `%` asignado contra lo que pasó de verdad (entre 0 y 2, según formulación). **Más bajo = mejor calibrado**. Premia acertar con confianza y castiga sobreconfiarse."
    },
    {
      id: "logloss", tag: "Métrica de precisión",
      keys: ["log loss", "logloss", "entropia cruzada", "rps", "ranked probability"],
      ans: "**Log Loss** (y **RPS** para 1X2 ordenado) castiga muy fuerte cuando un predictor da por casi seguro algo que termina fallando. Sirve mucho más que mirar solo el `% de aciertos`, porque en una liga pareja el `1X2` puro salta por pura suerte."
    },
    {
      id: "varianza", tag: "Estadística y cancha",
      keys: ["varianza", "suerte", "azar", "regresion a la media", "racha falsa", "injusto"],
      ans: "En el fútbol entra un promedio bajo de goles (~2,2 por partido), así que **el azar pesa muchísimo más** que en básquet o vóley. Por eso un equipo puede ganar tres seguidos de suerte y después volver a su nivel real (**regresión a la media**)."
    },
    {
      id: "cinco_grandes", tag: "Historia argentina",
      keys: ["5 grandes", "cinco grandes", "quienes son los grandes", "historia afa"],
      ans: "Históricamente se conoce como **los cinco grandes** del fútbol argentino a **Boca Juniors, River Plate, Independiente, Racing Club y San Lorenzo** (denominación que surgió de una reforma de votos en AFA en 1937)."
    },
    {
      id: "superclasico", tag: "Clásicos LPF",
      keys: ["superclasico", "boca river", "boca vs river", "river vs boca"],
      ans: "El **Superclásico** (Boca vs River) es uno de los duelos con mayor repercusión mundial. En modelos predictivos, los clásicos suelen cerrarse más de lo normal en los primeros minutos por la tensión táctica y la fricción en la mitad de cancha."
    },
    {
      id: "clasicos", tag: "Clásicos LPF",
      keys: ["clasicos", "clasico de avellaneda", "clasico rosarino", "clasico platense", "clasico santafesino", "clasico del sur", "clasico cordobes", "clasico porteno"],
      ans: "Algunos clásicos históricos de la Argentina:\n• **Avellaneda:** Independiente vs Racing\n• **Rosarino:** Rosario Central vs Newell's\n• **Platense:** Estudiantes vs Gimnasia\n• **Santafesino:** Colón vs Unión\n• **Del Sur:** Lanús vs Banfield\n• **Cordobés:** Belgrano vs Talleres\n• **De barrio (CABA):** San Lorenzo vs Huracán."
    },
    {
      id: "promedios", tag: "Reglamento general",
      keys: ["promedios", "como funciona el promedio", "descenso promedio", "tabla de promedios"],
      ans: "El sistema histórico de **promedios** divide los puntos sumados por un club entre los partidos disputados en sus últimas temporadas (normalmente hasta 3), penalizando menos un mal semestre pero complicando a los recién ascendidos si arrancan flojos. Los detalles exactos cambian según el reglamento de cada año."
    },
    {
      id: "libertadores_desgaste", tag: "Táctica y calendario",
      keys: ["libertadores", "sudamericana", "doble competencia", "desgaste", "viajes"],
      ans: "La **doble competencia** (torneo local + copa internacional entre semana) es clave en Argentina: los equipos suelen rotar titulares en la liga local, bajando el ritmo y las chances reales de ganar frente a un rival descansado toda la semana."
    },
    {
      id: "bilardo_menotti", tag: "Cultura futbolera",
      keys: ["bilardo", "menotti", "bilardismo", "menottismo", "escuelas", "filosofia"],
      ans: "El gran debate histórico del fútbol argentino: **Menottismo** (protagonismo, pelota al piso, juego asociado y estética) vs **Bilardismo** (pragmatismo, detalle táctico, orden defensivo y foco en ganar). La verdad moderna suele mezclar piezas de los dos."
    },
    {
      id: "esquemas", tag: "Táctica de cancha",
      keys: ["4-4-2", "4-3-3", "4-2-3-1", "linea de 5", "linea de 3", "enganche", "tactica", "esquema", "formaciones"],
      ans: "Lectura rápida de dibujos:\n• **4-4-2:** dos líneas de cuatro muy sólidas para cerrar bandas y salir rápido.\n• **4-3-3:** amplitud con extremos y presión alta para recuperar cerca del arco rival.\n• **4-2-3-1:** equilibrio con doble cinco y un creativo detrás del 9.\n• **Línea de 5 / 3:** tres centrales para cubrir centros y carrileros largos por afuera."
    },
    {
      id: "presion_bloque", tag: "Táctica de cancha",
      keys: ["presion alta", "bloque bajo", "contragolpe", "transicion", "posesion", "ratonear", "pelota parada"],
      ans: "Dos libretos opuestos que deciden partidos cerrados:\n• **Presión alta:** ahoga la salida rival pero deja espacio atrás para la contra.\n• **Bloque bajo:** achica metros cerca del área propia y apuesta a transiciones rápidas o **pelota parada** (que en la LPF suele definir partidos cerrados)."
    },
    {
      id: "ley_del_ex", tag: "Folclore vs datos",
      keys: ["ley del ex", "ex jugador", "cabala", "mufa en serio"],
      ans: "La famosa **ley del ex** vive más del sesgo de memoria que de la matemática: recordamos cada gol de un exjugador porque duele o llama la atención, y nos olvidamos de todos los partidos donde no hizo nada. En la cancha igual nunca falta el suspenso."
    },
    {
      id: "cambio_dt", tag: "Dinámica LPF",
      keys: ["dt nuevo", "tecnico nuevo", "debuta tecnico", "efecto dt", "interino"],
      ans: "Cuando asume un **DT nuevo**, suele verse un pequeño envión de intensidad y concentración en las primeras fechas (a veces junto con regresión a la media si el club venía perdiendo de mala suerte). A largo plazo manda la calidad del plantel y el funcionamiento."
    },
    {
      id: "mejorar_bot", tag: "Cómo mejorar el predictor",
      keys: ["mejorar el bot", "mas efectivo", "subir efectividad", "mas aciertos", "backtest", "backtesting", "optimizar modelo"],
      ans: "Para subir la precisión de verdad (sin sobreajustar al pasado):\n• Correr **backtesting cronológico** mirando **Log Loss / Brier Score**.\n• Ajustar **decaimiento temporal** (cuánto pesan partidos viejos).\n• Aplicar **Dixon-Coles** para resultados cortos.\n• Regularizar recién ascendidos y diferenciar **localía por club**.\n• Sumar contexto de descanso/rotación y capear goleadas distorsionadas por expulsiones."
    },
    {
      id: "estadio_86", tag: "Diseño de la app",
      keys: ["estadio 86", "diseno", "paleta", "colores", "retro", "tema claro", "modo sol", "modo noche"],
      ans: "**Estadio 86** es la identidad visual de tu app: verde nocturno de cancha, celeste albiceleste, dorado sol y tipografía de tablero retro-futurista. Podés cambiar entre **Modo Noche** y **Modo Sol** desde el tema/ajustes."
    },
    {
      id: "cancha_2d", tag: "Sección Cancha 2D",
      keys: ["cancha 2d", "mapa", "como leer el mapa", "zonas tacticas", "dispersion", "ejes"],
      ans: "La **Cancha 2D** ubica a los clubes según su perfil (ataque vs defensa): arriba/derecha suelen aparecer los equipos que **más generan y menos sufren**; en las zonas opuestas, los más cerrados o vulnerables. Sirve para detectar estilos opuestos al toque."
    },
    {
      id: "ui_limpia", tag: "Cambios V5.1",
      keys: ["parates", "boton de parates", "participantes", "elegir equipos", "filtrar club", "buscador de club"],
      ans: "En la **limpieza V5.1** se ocultaron controles redundantes para dejar la pantalla directa al grano: los **parates** se asumen contemplados por defecto, en torneos **participan todos los clubes** y se quitó el filtro de texto libre para ganar espacio en celular."
    },
    {
      id: "privacidad", tag: "Privacidad y técnica",
      keys: ["privacidad", "guarda mis datos", "servidor", "internet", "github", "local", "gratis", "api key"],
      ans: "Todo corre **100% local en tu navegador** sobre archivos estáticos en GitHub Pages: **no manda tus preguntas ni tu historial a ningún servidor externo**. Por eso es instantánea y gratis, y por eso los récords (como *El Impostor*) viven en tu `localStorage`."
    },
    {
      id: "como_funciona_app", tag: "Guía de la app",
      keys: ["que hace esta app", "secciones", "guia", "ayuda", "como se usa", "menu", "pestanas", "funciones"],
      ans: "Recorrido rápido de la app:\n• **Fecha:** cruces y pronósticos de la jornada.\n• **Simular:** **Partido** mano a mano y **Torneo** completo.\n• **Tablas / Ranking:** tabla general y métricas por club.\n• **Cancha 2D / Mapa:** comparación visual de ataque y defensa.\n• **Aciertos:** KPIs, rachas y gráfico por rango de confianza.\n• **Juegos:** minijuegos (incluido **El Impostor**).\n• **Ajustes:** tema visual y tu club."
    },
    {
      id: "impostor_reglas", tag: "Minijuego: El Impostor",
      keys: ["impostor", "el impostor", "reglas impostor", "al reves", "leyendas", "4 clubes", "5 clubes"],
      ans: "En **El Impostor** te aparecen **4 o 5 clubes** y tenés que descubrir cuál **no encaja** (o en modo **AL REVÉS**, cuál *sí* cumple). Mezcla **10 reglas**: Copa Argentina, Liga prof., finales, Libertadores, siglo XXI, apodos de animal/oficio, inferiores campeones del mundo y DTs/jugadores en común."
    }
  ];

  /* ----------------------------------------------------------------
     MOTOR MATEMATICO: POISSON + DIXON-COLES
     ---------------------------------------------------------------- */
  function poissonPmf(lam) {
    var pmf = new Array(MAX_K + 1);
    var p = Math.exp(-lam);
    pmf[0] = p;
    for (var k = 1; k <= MAX_K; k++) {
      p = p * (lam / k);
      pmf[k] = p;
    }
    return pmf;
  }

  function computeMatch(lamH, lamV, startH, startV) {
    var sH = startH || 0;
    var sV = startV || 0;
    var pHome = poissonPmf(lamH);
    var pAway = poissonPmf(lamV);

    var total = 0;
    var pH = 0, pD = 0, pA = 0;
    var over15 = 0, over25 = 0, over35 = 0, btts = 0;
    var pCS_H = 0, pCS_V = 0;
    var pMargin2_H = 0, pMargin2_V = 0;
    var pTightWin_H = 0, pTightWin_V = 0;
    var pWTN_H = 0, pWTN_V = 0;
    var scores = [];

    for (var h = 0; h <= MAX_K; h++) {
      for (var v = 0; v <= MAX_K; v++) {
        var tau = 1;
        if (sH === 0 && sV === 0) {
          if (h === 0 && v === 0) tau = 1 - lamH * lamV * DC_RHO;
          else if (h === 0 && v === 1) tau = 1 + lamH * DC_RHO;
          else if (h === 1 && v === 0) tau = 1 + lamV * DC_RHO;
          else if (h === 1 && v === 1) tau = 1 - DC_RHO;
          if (tau < 0.05) tau = 0.05;
        }
        var cell = pHome[h] * pAway[v] * tau;
        var fh = h + sH;
        var fv = v + sV;
        total += cell;

        if (fh > fv) {
          pH += cell;
          if (fh - fv >= 2) pMargin2_H += cell;
          if (fh - fv === 1) pTightWin_H += cell;
          if (fv === 0) pWTN_H += cell;
        } else if (fh === fv) {
          pD += cell;
        } else {
          pA += cell;
          if (fv - fh >= 2) pMargin2_V += cell;
          if (fv - fh === 1) pTightWin_V += cell;
          if (fh === 0) pWTN_V += cell;
        }
        if (fh + fv >= 2) over15 += cell;
        if (fh + fv >= 3) over25 += cell;
        if (fh + fv >= 4) over35 += cell;
        if (fh >= 1 && fv >= 1) btts += cell;
        if (fv === 0) pCS_H += cell;
        if (fh === 0) pCS_V += cell;
        if (fh <= 6 && fv <= 6) scores.push({ h: fh, v: fv, p: cell });
      }
    }

    if (total <= 0) total = 1;
    pH /= total; pD /= total; pA /= total;
    over15 /= total; over25 /= total; over35 /= total; btts /= total;
    pCS_H /= total; pCS_V /= total;
    pMargin2_H /= total; pMargin2_V /= total;
    pTightWin_H /= total; pTightWin_V /= total;
    pWTN_H /= total; pWTN_V /= total;
    scores.forEach(function (s) { s.p /= total; });
    scores.sort(function (a, b) { return b.p - a.p; });

    var p00 = 0, topHomeWin = null, topAwayWin = null, topDraw = null;
    for (var i = 0; i < scores.length; i++) {
      var sc = scores[i];
      if (sc.h === 0 && sc.v === 0) p00 = sc.p;
      if (!topHomeWin && sc.h > sc.v) topHomeWin = sc;
      if (!topAwayWin && sc.v > sc.h) topAwayWin = sc;
      if (!topDraw && sc.h === sc.v) topDraw = sc;
    }

    var nd = pH + pA > 0 ? pH + pA : 1;
    return {
      lamH: lamH + sH, lamV: lamV + sV,
      pH: pH, pD: pD, pA: pA,
      p1X: pH + pD, pX2: pD + pA, p12: pH + pA,
      dnbH: pH / nd, dnbV: pA / nd,
      over15: over15, under15: 1 - over15,
      over25: over25, under25: 1 - over25,
      over35: over35, under35: 1 - over35,
      btts: btts, p00: p00,
      pCS_H: pCS_H, pCS_V: pCS_V,
      pScore_H: 1 - pCS_V, pScore_V: 1 - pCS_H,
      pMargin2_H: pMargin2_H, pMargin2_V: pMargin2_V,
      pTightWin_H: pTightWin_H, pTightWin_V: pTightWin_V,
      pWTN_H: pWTN_H, pWTN_V: pWTN_V,
      topHomeWin: topHomeWin, topAwayWin: topAwayWin, topDraw: topDraw,
      scores: scores.slice(0, 6)
    };
  }

  function fitLambdasFrom1X2(tH, tD, tA) {
    var bestH = 1.25, bestV = 0.95, bestErr = Infinity;
    function test(lh, lv) {
      var r = computeMatch(lh, lv);
      var err = Math.pow(r.pH - tH, 2) + Math.pow(r.pD - tD, 2) + Math.pow(r.pA - tA, 2) + 0.00045 * Math.pow((lh + lv) - 2.25, 2);
      if (err < bestErr) { bestErr = err; bestH = lh; bestV = lv; }
    }
    for (var lh = 0.35; lh <= 2.95; lh += 0.2) {
      for (var lv = 0.30; lv <= 2.70; lv += 0.2) test(lh, lv);
    }
    var cH = bestH, cV = bestV;
    for (var dh = -0.24; dh <= 0.24; dh += 0.04) {
      for (var dv = -0.24; dv <= 0.24; dv += 0.04) test(Math.max(0.25, cH + dh), Math.max(0.25, cV + dv));
    }
    return { lamH: Math.round(bestH * 100) / 100, lamV: Math.round(bestV * 100) / 100 };
  }

  /* ----------------------------------------------------------------
     LECTORES EN VIVO DE TODAS LAS SECCIONES DEL DOM
     ---------------------------------------------------------------- */
  var SECTION_LABELS = {
    partido: "Simular · Partido",
    torneo: "Simular · Torneo",
    aciertos: "Aciertos / Modelo",
    tablas: "Tablas / Ranking",
    fecha: "Fecha / Fixture",
    mapa: "Cancha 2D",
    juegos: "Juegos",
    config: "Ajustes",
    general: "Estadio 86"
  };

  function getActiveSection() {
    var impOv = document.getElementById("imp-overlay");
    if (impOv && !impOv.classList.contains("hidden")) return "juegos";
    var mjOv = document.getElementById("mj-overlay");
    if (mjOv && !mjOv.classList.contains("hidden") && getComputedStyle(mjOv).display !== "none") return "juegos";

    var pSim = document.getElementById("panel-simulador");
    if (pSim && pSim.classList.contains("active")) {
      var pPar = document.getElementById("simpanel-partido");
      if (pPar && pPar.classList.contains("active")) return "partido";
      var tRes = document.getElementById("torneo-resultados");
      if (tRes && (tRes.offsetParent !== null || (pPar && !pPar.classList.contains("active")))) return "torneo";
      return "torneo";
    }
    var pMod = document.getElementById("panel-modelo");
    if (pMod && pMod.classList.contains("active")) return "aciertos";

    var pRank = document.getElementById("panel-ranking");
    if (pRank && pRank.classList.contains("active")) return "tablas";

    var pMap = document.getElementById("panel-mapa");
    if (pMap && pMap.classList.contains("active")) return "mapa";

    var pCfg = document.getElementById("panel-config");
    if (pCfg && pCfg.classList.contains("active")) return "config";

    var activePanel = document.querySelector(".tab-panel.active");
    if (activePanel) {
      var hint = norm((activePanel.id || "") + " " + (activePanel.getAttribute("aria-label") || ""));
      if (/fecha|fixture|jornada|partido/.test(hint)) return "fecha";
      if (/modelo|acierto|efectiv/.test(hint)) return "aciertos";
      if (/rank|tabla|posicion/.test(hint)) return "tablas";
      if (/mapa|cancha/.test(hint)) return "mapa";
      if (/juego|trivia|impostor/.test(hint)) return "juegos";
      if (/config|ajuste/.test(hint)) return "config";
      if (/torneo/.test(hint)) return "torneo";
    }
    return "general";
  }

  function getSimSelects() {
    var simPanel = document.getElementById("simpanel-partido");
    if (!simPanel) return [];
    var dockSels = simPanel.querySelectorAll(".v2-sim-dock select");
    if (dockSels.length >= 2) return [dockSels[0], dockSels[1]];
    var anySels = simPanel.querySelectorAll("select");
    return anySels.length >= 2 ? [anySels[0], anySels[1]] : [];
  }

  function readMatchFromDom() {
    var sels = getSimSelects();
    if (sels.length < 2) return null;
    var optL = sels[0].options[sels[0].selectedIndex];
    var optV = sels[1].options[sels[1].selectedIndex];
    var localName = optL ? optL.text.trim() : "";
    var visitaName = optV ? optV.text.trim() : "";
    if (!localName || !visitaName || norm(localName) === norm(visitaName)) {
      return { sameOrEmpty: true, localName: localName, visitaName: visitaName };
    }
    var simRes = document.getElementById("sim-resultado");
    if (!simRes) return null;
    var rawText = (simRes.innerText || simRes.textContent || "").replace(/\s+/g, " ");
    if (!rawText || rawText.length < 8) return null;

    var pctRe = /(\d{1,3}(?:[.,]\d+)?)\s*%/g;
    var pctList = [];
    var m;
    while ((m = pctRe.exec(rawText)) !== null) {
      var val = parseFloat(m[1].replace(",", "."));
      if (isNaN(val) || val < 0 || val > 100) continue;
      var before = rawText.slice(Math.max(0, m.index - 18), m.index);
      if (/\b[0-6]\s*[-–:]\s*[0-6]\b\s*[^0-9]*$/.test(before)) continue;
      pctList.push(val);
    }

    var pH = null, pD = null, pA = null;
    for (var i = 0; i <= pctList.length - 3; i++) {
      var sum = pctList[i] + pctList[i + 1] + pctList[i + 2];
      if (sum >= 96.5 && sum <= 103.5) {
        pH = pctList[i] / sum; pD = pctList[i + 1] / sum; pA = pctList[i + 2] / sum;
        break;
      }
    }

    var xgNums = [];
    var xgMatch = rawText.match(/(?:xg|goles?\s*esperad[oa]s?|esperad[oa]s?|lambda|λ)[^0-9]{0,24}(\d[.,]\d{1,2})[^0-9]{1,22}(\d[.,]\d{1,2})/i);
    if (xgMatch) {
      var x1 = parseFloat(xgMatch[1].replace(",", "."));
      var x2 = parseFloat(xgMatch[2].replace(",", "."));
      if (x1 >= 0.15 && x1 <= 5 && x2 >= 0.15 && x2 <= 5) xgNums = [x1, x2];
    }

    if (pH === null && xgNums.length < 2) return null;

    var xgEstimated = false, lamH, lamV;
    if (xgNums.length === 2) {
      lamH = xgNums[0]; lamV = xgNums[1];
    } else {
      var fit = fitLambdasFrom1X2(pH, pD, pA);
      lamH = fit.lamH; lamV = fit.lamV; xgEstimated = true;
    }

    var computed = computeMatch(lamH, lamV);
    if (pH !== null) {
      computed.pH = pH; computed.pD = pD; computed.pA = pA;
      computed.p1X = pH + pD; computed.pX2 = pD + pA; computed.p12 = pH + pA;
      var nd = (pH + pA) > 0 ? (pH + pA) : 1;
      computed.dnbH = pH / nd; computed.dnbV = pA / nd;
    }

    var domScores = [];
    var scRe = /\b([0-5])\s*[-–:]\s*([0-5])\b[^\d%\n]{0,24}?(\d+(?:[.,]\d+)?)\s*%/g;
    var seen = {};
    while ((m = scRe.exec(rawText)) !== null) {
      var key = m[1] + "-" + m[2];
      if (seen[key]) continue;
      seen[key] = true;
      domScores.push({ h: parseInt(m[1], 10), v: parseInt(m[2], 10), p: parseFloat(m[3].replace(",", ".")) / 100 });
    }
    domScores.sort(function (x, y) { return y.p - x.p; });
    if (domScores.length >= 3) computed.scores = domScores.slice(0, 6);

    computed.localName = localName;
    computed.visitaName = visitaName;
    computed.shortL = shortName(localName);
    computed.shortV = shortName(visitaName);
    computed.xgEstimated = xgEstimated;
    return computed;
  }

  /* Lee resultados de Simular -> Torneo */
  function readTorneoFromDom() {
    var root = document.getElementById("torneo-resultados");
    if (!root) return null;
    var textAll = (root.textContent || "").trim();
    if (textAll.length < 15) return null;

    var tables = root.querySelectorAll("table");
    var rows = [];
    var headers = [];

    if (tables.length) {
      var bestTbl = tables[0];
      var bestLen = 0;
      tables.forEach(function (t) {
        var trs = t.querySelectorAll("tbody tr, tr").length;
        if (trs > bestLen) { bestLen = trs; bestTbl = t; }
      });

      headers = Array.prototype.slice.call(bestTbl.querySelectorAll("thead th, tr:first-child th")).map(function (th) {
        return (th.textContent || "").replace(/\s+/g, " ").trim();
      });

      bestTbl.querySelectorAll("tbody tr").forEach(function (tr) {
        var cells = Array.prototype.slice.call(tr.querySelectorAll("td, th")).map(function (c) {
          return (c.textContent || "").replace(/\s+/g, " ").trim();
        });
        if (cells.length < 2) return;
        var name = cells.find(function (c) { return /[a-zA-Z]{3}/.test(c) && !/^\d+%$/.test(c); }) || cells[0];
        var pcts = [];
        cells.forEach(function (c) {
          var p = parsePctStr(c);
          if (p !== null) pcts.push(p);
        });
        if (name && (pcts.length || cells.length >= 2)) {
          rows.push({ name: name, cells: cells, pcts: pcts, mainPct: pcts.length ? pcts[0] : null });
        }
      });
    }

    // Fallback para vistas en tarjetas
    if (!rows.length) {
      var cards = root.querySelectorAll("li, .bar-row, .torneo-row, .card > div");
      cards.forEach(function (el) {
        if (el.children.length > 6) return;
        var tx = (el.textContent || "").replace(/\s+/g, " ").trim();
        if (tx.length > 90 || tx.length < 4) return;
        var p = parsePctStr(tx);
        if (p === null) return;
        var nm = tx.replace(/\d+(?:[.,]\d+)?\s*%/g, "").replace(/^[0-9.#\-\s]+/, "").trim();
        if (nm.length >= 3 && nm.length <= 32) {
          rows.push({ name: nm, cells: [nm, p + "%"], pcts: [p], mainPct: p });
        }
      });
    }

    if (!rows.length) return { hasRaw: true, summary: textAll.slice(0, 180) };

    // Ordenar para top campeon solo si tenemos mainPct y no parece columna de puntos
    var byPct = rows.filter(function (r) { return r.mainPct !== null; }).slice();
    byPct.sort(function (a, b) { return b.mainPct - a.mainPct; });

    var champCol = -1, relCol = -1;
    headers.forEach(function (h, i) {
      var nh = norm(h);
      if (champCol === -1 && /(camp|titul|gana|1º|1ro|copa)/.test(nh)) champCol = i;
      if (relCol === -1 && /(desc|baja|ultim|cola|peligr)/.test(nh)) relCol = i;
    });

    return { headers: headers, rows: rows, topPct: byPct, champCol: champCol, relCol: relCol };
  }

  /* Lee KPIs, rachas y rangos de confianza de Aciertos / Modelo */
  function readAciertosFromDom() {
    var root = document.getElementById("subpanel-efectividad") || document.getElementById("panel-modelo");
    if (!root) return null;

    var kpis = [];
    var seenLbl = {};
    root.querySelectorAll(".kpi-value").forEach(function (valEl) {
      var v = (valEl.textContent || "").replace(/\s+/g, " ").trim();
      var box = valEl.parentElement;
      if (!box || !v) return;
      var rawBox = (box.textContent || "").replace(/\s+/g, " ").trim();
      var lbl = rawBox.replace(v, "").trim();
      if (!lbl || lbl.length > 48) {
        var lblEl = box.querySelector(".kpi-label, small, label, h4, span");
        lbl = lblEl && lblEl !== valEl ? (lblEl.textContent || "").trim() : "Indicador";
      }
      var k = norm(lbl);
      if (seenLbl[k]) return;
      seenLbl[k] = true;
      kpis.push({ label: lbl, value: v });
    });

    var rachasTxt = "";
    var rBox = document.getElementById("eff-rachas");
    if (rBox) rachasTxt = (rBox.textContent || "").replace(/\s+/g, " ").trim();

    var confItems = [];
    var cBox = document.getElementById("eff-por-confianza");
    if (cBox) {
      var cand = cBox.querySelectorAll(".bar-row, .eff-bar-row, .eff-row, li, .conf-row");
      Array.prototype.slice.call(cand).forEach(function (row) {
        if (row.closest(".v5-eff-chart-wrap")) return;
        var tx = (row.textContent || "").replace(/\s+/g, " ").trim();
        var p = parsePctStr(tx);
        if (p === null) return;
        var lb = tx.replace(/\d+(?:[.,]\d+)?\s*%/g, "").replace(/\s+/g, " ").trim();
        if (lb.length > 26) lb = lb.slice(0, 25) + ".";
        confItems.push({ label: lb || "Rango", pct: p });
      });

      if (!confItems.length) {
        var svg = cBox.querySelector("svg.v5-eff-combo-svg");
        if (svg) {
          var texts = Array.prototype.slice.call(svg.querySelectorAll("text")).map(function (t) {
            return (t.textContent || "").trim();
          });
          var vals = [], lbls = [];
          texts.forEach(function (t) {
            if (/^\d+(?:[.,]\d+)?%$/.test(t)) {
              var n = parseFloat(t.replace(",", "."));
              if (n >= 0 && n <= 100 && [0, 25, 50, 75, 100].indexOf(n) === -1) vals.push(n);
            } else if (t.length >= 2 && /[A-Za-z]/.test(t)) {
              lbls.push(t);
            }
          });
          for (var i = 0; i < Math.min(vals.length, lbls.length); i++) {
            confItems.push({ label: lbls[i], pct: vals[i] });
          }
        }
      }
    }

    if (!kpis.length && !rachasTxt && !confItems.length) return null;
    return { kpis: kpis.slice(0, 8), rachas: rachasTxt, conf: confItems.slice(0, 8) };
  }

  /* Lee tablas de Ranking / Posiciones */
  function readRankingFromDom() {
    var root = document.getElementById("panel-ranking");
    if (!root) return null;
    var activeSub = root.querySelector(".rank-subtab-panel.active table");
    var tables = activeSub ? [activeSub] : root.querySelectorAll("table");
    if (!tables.length) return null;

    var bestTbl = tables[0], maxRows = 0;
    Array.prototype.slice.call(tables).forEach(function (t) {
      var len = t.querySelectorAll("tbody tr").length;
      if (len > maxRows) { maxRows = len; bestTbl = t; }
    });

    var headers = Array.prototype.slice.call(bestTbl.querySelectorAll("thead th, tr:first-child th")).map(function (th) {
      return (th.textContent || "").replace(/\s+/g, " ").trim();
    });

    var rows = [];
    bestTbl.querySelectorAll("tbody tr").forEach(function (tr, idx) {
      var cells = Array.prototype.slice.call(tr.querySelectorAll("td, th")).map(function (td) {
        return (td.textContent || "").replace(/\s+/g, " ").trim();
      });
      if (cells.length < 2) return;
      var nameIdx = cells.findIndex(function (c) { return /[a-zA-Z]{3}/.test(c); });
      if (nameIdx === -1) return;
      var name = cells[nameIdx];
      var pos = /^\d{1,2}\.?$/.test(cells[0]) ? parseInt(cells[0], 10) : (idx + 1);
      var statMap = {};
      cells.forEach(function (c, ci) {
        if (headers[ci]) statMap[norm(headers[ci])] = c;
      });
      rows.push({ pos: pos, name: name, cells: cells, map: statMap });
    });

    if (!rows.length) return null;
    return { headers: headers, rows: rows };
  }

  /* Lee Fecha / Fixture si existe */
  function readFechaFromDom() {
    var panels = document.querySelectorAll(".tab-panel");
    var target = null;
    for (var i = 0; i < panels.length; i++) {
      var p = panels[i];
      if (/^(panel-simulador|panel-modelo|panel-ranking|panel-mapa|panel-config)$/.test(p.id || "")) continue;
      if (/fecha|fixture|jornada|partido|proximo/i.test((p.id || "") + " " + (p.getAttribute("aria-label") || ""))) {
        target = p; break;
      }
    }
    if (!target) return null;

    var matches = [];
    var seen = {};
    var nodes = target.querySelectorAll("article, .match-card, .partido-card, .fecha-row, .fixture-row, li, tr");
    Array.prototype.slice.call(nodes).forEach(function (el) {
      var tx = (el.textContent || "").replace(/\s+/g, " ").trim();
      if (tx.length < 8 || tx.length > 160) return;
      if (!/(\bvs\.?\b|\s-\s|—)/i.test(tx)) return;
      var pcts = [];
      var m, re = /(\d{1,3}(?:[.,]\d+)?)\s*%/g;
      while ((m = re.exec(tx)) !== null) {
        var v = parseFloat(m[1].replace(",", "."));
        if (v >= 0 && v <= 100) pcts.push(v);
      }
      var titleEl = el.querySelector("strong, h3, h4, .teams, .cruce");
      var label = titleEl ? (titleEl.textContent || "").replace(/\s+/g, " ").trim() : tx.replace(/\d+(?:[.,]\d+)?\s*%/g, "").trim();
      if (label.length > 56) label = label.slice(0, 55) + ".";
      var k = norm(label);
      if (seen[k] || label.length < 5) return;
      seen[k] = true;
      var maxP = pcts.length ? Math.max.apply(null, pcts) : null;
      var minGap = pcts.length >= 3 ? Math.abs(pcts[0] - pcts[2]) : null;
      matches.push({ label: label, pcts: pcts.slice(0, 3), maxP: maxP, gap: minGap });
    });

    if (!matches.length) return null;
    return matches.slice(0, 18);
  }

  function readImpostorMeta() {
    var best = 0, mode = 4;
    try {
      best = parseInt(localStorage.getItem("esporahi_impostor_best_v1") || "0", 10) || 0;
      mode = parseInt(localStorage.getItem("esporahi_impostor_total_v1") || "4", 10) === 5 ? 5 : 4;
    } catch (e) {}
    return { best: best, mode: mode };
  }

  /* ----------------------------------------------------------------
     ESCENARIOS ACUMULABLES EN PARTIDO
     ---------------------------------------------------------------- */
  var MOD_DEFS = {
    neutral: { label: "Cancha neutral", fh: 0.90, fv: 1.11 },
    tight:   { label: "Partido trabado", fh: 0.80, fv: 0.80 },
    rain:    { label: "Cancha pesada", fh: 0.86, fv: 0.86 },
    open:    { label: "Palo y palo", fh: 1.22, fv: 1.22 },
    subs_L:  { label: "Suplentes Local", fh: 0.85, fv: 1.05 },
    subs_V:  { label: "Suplentes Visita", fh: 1.05, fv: 0.85 },
    red_L:   { label: "Roja Local (10)", fh: 0.72, fv: 1.28 },
    red_V:   { label: "Roja Visita (10)", fh: 1.28, fv: 0.72 },
    boost_L: { label: "Empuje Local", fh: 1.12, fv: 0.96 },
    boost_V: { label: "Empuje Visita", fh: 0.96, fv: 1.12 }
  };

  function calcWithMods(base, mods) {
    if (!mods.length) return base;
    var lh = base.lamH, lv = base.lamV;
    mods.forEach(function (id) {
      var d = MOD_DEFS[id];
      if (!d) return;
      lh *= d.fh; lv *= d.fv;
    });
    return computeMatch(Math.max(0.22, Math.min(3.6, lh)), Math.max(0.22, Math.min(3.6, lv)));
  }

  function addMod(id) {
    if (id === "tight" || id === "rain") {
      state.mods = state.mods.filter(function (x) { return x !== "open"; });
    } else if (id === "open") {
      state.mods = state.mods.filter(function (x) { return x !== "tight" && x !== "rain"; });
    }
    if (state.mods.indexOf(id) !== -1) return false;
    state.mods.push(id);
    return true;
  }

  function modFriendlyLabel(id, base) {
    if (id === "subs_L") return "Suplentes " + base.shortL;
    if (id === "subs_V") return "Suplentes " + base.shortV;
    if (id === "red_L") return "Roja " + base.shortL;
    if (id === "red_V") return "Roja " + base.shortV;
    if (id === "boost_L") return "Empuje " + base.shortL;
    if (id === "boost_V") return "Empuje " + base.shortV;
    return MOD_DEFS[id] ? MOD_DEFS[id].label : id;
  }

  /* ----------------------------------------------------------------
     CHIPS DINAMICOS SEGUN LA SECCION ACTIVA
     ---------------------------------------------------------------- */
  var CHIPS_BY_CTX = {
    partido: [
      ["¿Quién gana?", "¿Quién gana?"],
      ["¿Trampa?", "¿Dónde está la trampa?"],
      ["1-0 visita", "¿Si mete el primero la visita?"],
      ["Neutral", "¿Y en cancha neutral?"],
      ["Suplentes", "¿Y si meten suplentes?"],
      ["Trabado", "¿Si es un partido trabado?"],
      ["Arco en 0", "Arco en cero y ambos anotan"],
      ["Penales", "Tirá penales"],
      ["Trivia", "Tirame una pregunta"],
      ["Copiar", "Copiar resumen"]
    ],
    torneo: [
      ["Campeón", "¿Quién sale campeón en el torneo?"],
      ["Top 5", "Top 5 del torneo"],
      ["Pelea abajo", "¿Quién pelea abajo en el torneo?"],
      ["Sorpresa", "¿Qué sorpresa puede dar el torneo?"],
      ["Aciertos", "¿Cómo viene acertando el bot?"],
      ["Trivia", "Tirame una pregunta"],
      ["Ir a Partido", "Ir a simulador partido"]
    ],
    aciertos: [
      ["Resumen", "Resumen de aciertos"],
      ["Mejor rango", "¿En qué rango de confianza acierta mejor?"],
      ["Racha", "¿Cuál es la racha de aciertos?"],
      ["Log Loss / Brier", "¿Qué es Brier Score y Log Loss?"],
      ["Mejorar bot", "¿Cómo mejoramos la efectividad del bot?"],
      ["Top 5 tabla", "Top 5 de la tabla"],
      ["Trivia", "Tirame una pregunta"]
    ],
    tablas: [
      ["Top 5", "Top 5 de la tabla"],
      ["Fondo", "¿Quiénes están últimos en la tabla?"],
      ["Aciertos", "Resumen de aciertos"],
      ["Torneo", "¿Quién sale campeón en el torneo?"],
      ["Cancha 2D", "¿Cómo se lee la cancha 2D?"],
      ["Trivia", "Tirame una pregunta"]
    ],
    fecha: [
      ["Partidos clave", "¿Qué partidos tiene la fecha?"],
      ["Más parejo", "¿Cuál es el partido más parejo de la fecha?"],
      ["Más candidato", "¿Cuál es el más desequilibrado de la fecha?"],
      ["Aciertos", "Resumen de aciertos"],
      ["Trivia", "Tirame una pregunta"]
    ],
    mapa: [
      ["¿Cómo leer?", "¿Cómo se lee la cancha 2D?"],
      ["Top 5 tabla", "Top 5 de la tabla"],
      ["xG / Poisson", "¿Qué es xG y Poisson?"],
      ["Aciertos", "Resumen de aciertos"],
      ["Trivia", "Tirame una pregunta"]
    ],
    juegos: [
      ["Mi récord", "¿Cuál es mi récord en El Impostor?"],
      ["Reglas", "¿Cómo se juega El Impostor?"],
      ["Trivia", "Tirame una pregunta"],
      ["Penales", "Tirá penales"],
      ["Aciertos", "Resumen de aciertos"]
    ],
    config: [
      ["Estadio 86", "¿Qué es Estadio 86?"],
      ["Privacidad", "¿Esta app manda mis datos?"],
      ["UI limpia", "¿Por qué sacaron el botón de parates?"],
      ["¿Qué hace?", "¿Qué secciones tiene la app?"],
      ["Trivia", "Tirame una pregunta"]
    ],
    general: [
      ["¿Qué hace?", "¿Qué secciones tiene la app?"],
      ["Aciertos", "Resumen de aciertos"],
      ["Top 5", "Top 5 de la tabla"],
      ["Torneo", "¿Quién sale campeón en el torneo?"],
      ["Trivia", "Tirame una pregunta"],
      ["Penales", "Tirá penales"]
    ]
  };

  function renderChipsForCtx(ctx) {
    if (!state.chipsEl) return;
    var list = CHIPS_BY_CTX[ctx] || CHIPS_BY_CTX.general;
    state.chipsEl.innerHTML = "";
    list.forEach(function (pair) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "dtt-chip";
      btn.setAttribute("data-q", pair[1]);
      btn.textContent = pair[0];
      btn.addEventListener("click", function () { handleQuery(pair[1]); });
      state.chipsEl.appendChild(btn);
    });
  }

  /* ----------------------------------------------------------------
     NAVEGACION PROGRAMATICA A SECCIONES
     ---------------------------------------------------------------- */
  function clickMatchingBtn(selector, re) {
    var btns = document.querySelectorAll(selector);
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      var hay = norm((b.textContent || "") + " " + (b.getAttribute("data-tab") || "") + " " + (b.getAttribute("aria-controls") || ""));
      if (re.test(hay)) {
        b.click();
        return true;
      }
    }
    return false;
  }

  function jumpToSection(secKey) {
    if (secKey === "impostor") {
      closeChat();
      if (typeof window.abrirImpostor === "function") {
        window.abrirImpostor();
        return;
      }
      clickMatchingBtn("[data-open-minijuegos], .v2-nav-juegos", /juego/);
      return;
    }
    if (secKey === "juegos") {
      closeChat();
      clickMatchingBtn("[data-open-minijuegos], .v2-nav-juegos, nav.tabs button", /juego/);
      return;
    }

    var mapRe = {
      partido: /simul|partido/,
      torneo: /simul|torneo/,
      aciertos: /modelo|acierto|efectiv/,
      tablas: /tabla|rank|posic/,
      fecha: /fecha|fixture|jornada/,
      mapa: /mapa|cancha/,
      config: /ajuste|config/
    };
    var re = mapRe[secKey];
    if (!re) return;

    closeChat();
    clickMatchingBtn("nav.tabs button, .v5-mobile-dock button, [data-tab]", re);

    if (secKey === "torneo" || secKey === "partido") {
      setTimeout(function () {
        clickMatchingBtn("#panel-simulador button, #panel-simulador [role='tab']", secKey === "torneo" ? /torneo/ : /partido/);
      }, 90);
    } else if (secKey === "aciertos") {
      setTimeout(function () {
        clickMatchingBtn("#panel-modelo button, #panel-modelo [role='tab']", /acierto|efectiv/);
      }, 90);
    }
  }

  /* ----------------------------------------------------------------
     RENDERIZADORES DE BURBUJAS, TABLAS, TRIVIA Y PENALES
     ---------------------------------------------------------------- */
  function scrollBottom() {
    if (!state.msgsEl) return;
    setTimeout(function () {
      state.msgsEl.scrollTop = state.msgsEl.scrollHeight;
    }, 25);
  }

  function formatRich(text) {
    var safe = escapeHtml(text);
    return safe
      .replace(/`([^`\n]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\*([^*\n]+)\*/g, "<em>$1</em>")
      .split("\n")
      .map(function (ln) { return ln.trim() ? "<p>" + ln + "</p>" : ""; })
      .join("");
  }

  function buildDeltaSpan(now, prev) {
    if (!prev) return "";
    var diff = Math.round(now * 100) - Math.round(prev * 100);
    if (diff === 0) return '<span class="dtt-delta">= igual</span>';
    if (diff > 0) return '<span class="dtt-delta is-up">▲ +' + diff + ' pts</span>';
    return '<span class="dtt-delta is-down">▼ ' + diff + ' pts</span>';
  }

  function buildStatStrip(now, prev, base) {
    var xgNote = base.xgEstimated
      ? "Goles est. (de 1X2): " + fmtNum(now.lamH) + " - " + fmtNum(now.lamV)
      : "Goles esperados: " + fmtNum(now.lamH) + " - " + fmtNum(now.lamV);
    return (
      '<div class="dtt-stat-strip">' +
        '<div class="dtt-stat-cell"><span class="dtt-stat-lbl">' + escapeHtml(base.shortL) + '</span>' +
          '<span class="dtt-stat-val">' + pct1(now.pH) + '</span>' + buildDeltaSpan(now.pH, prev ? prev.pH : null) + '</div>' +
        '<div class="dtt-stat-cell"><span class="dtt-stat-lbl">Empate</span>' +
          '<span class="dtt-stat-val">' + pct1(now.pD) + '</span>' + buildDeltaSpan(now.pD, prev ? prev.pD : null) + '</div>' +
        '<div class="dtt-stat-cell"><span class="dtt-stat-lbl">' + escapeHtml(base.shortV) + '</span>' +
          '<span class="dtt-stat-val">' + pct1(now.pA) + '</span>' + buildDeltaSpan(now.pA, prev ? prev.pA : null) + '</div>' +
      '</div>' +
      '<div class="dtt-xg-line">' + escapeHtml(xgNote) + ' · +2.5 goles: ' + pct1(now.over25) + '</div>'
    );
  }

  function buildRankListHtml(items) {
    if (!items || !items.length) return "";
    return '<div class="dtt-rank-list">' + items.map(function (it, idx) {
      return (
        '<div class="dtt-rank-row">' +
          '<span class="dtt-rank-pos">' + escapeHtml(it.pos || (idx + 1) + ".") + '</span>' +
          '<span class="dtt-rank-name">' + escapeHtml(it.name) + '</span>' +
          '<span class="dtt-rank-val">' + escapeHtml(it.val) + '</span>' +
        '</div>'
      );
    }).join("") + '</div>';
  }

  function appendDivider(label) {
    if (!state.msgsEl) return;
    var d = document.createElement("div");
    d.className = "dtt-divider";
    d.textContent = label;
    state.msgsEl.appendChild(d);
    scrollBottom();
  }

  function attachActions(bubble, actions) {
    if (!actions || !actions.length) return;
    var wrap = document.createElement("div");
    wrap.className = "dtt-actions";
    actions.forEach(function (act) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "dtt-action-btn";
      b.textContent = act.label;
      b.addEventListener("click", function () {
        if (act.jump) jumpToSection(act.jump);
        else if (act.query) handleQuery(act.query);
        else if (act.fn) act.fn();
      });
      wrap.appendChild(b);
    });
    bubble.appendChild(wrap);
  }

  function appendBotMsg(tag, text, toneCls, extraHtml, actions) {
    if (!state.msgsEl) return null;
    var el = document.createElement("div");
    el.className = "dtt-msg is-bot " + (toneCls || "");
    el.innerHTML =
      (tag ? '<span class="dtt-msg-tag">' + escapeHtml(tag) + '</span>' : "") +
      formatRich(text) +
      (extraHtml || "");
    attachActions(el, actions);
    state.msgsEl.appendChild(el);
    scrollBottom();
    return el;
  }

  function appendUserMsg(text) {
    if (!state.msgsEl) return;
    var el = document.createElement("div");
    el.className = "dtt-msg is-user";
    el.textContent = text;
    state.msgsEl.appendChild(el);
    scrollBottom();
  }

  function renderModsBar() {
    if (!state.modsBarEl) return;
    if (!state.base || !state.mods.length || getActiveSection() !== "partido") {
      state.modsBarEl.classList.add("hidden");
      state.modsBarEl.innerHTML = "";
      return;
    }
    state.modsBarEl.classList.remove("hidden");
    var html = '<span class="dtt-mods-lbl">Escenario:</span>';
    state.mods.forEach(function (id) {
      html += '<button type="button" class="dtt-mod-tag" data-rm-mod="' + id + '">' +
        escapeHtml(modFriendlyLabel(id, state.base)) + ' ×</button>';
    });
    state.modsBarEl.innerHTML = html;
    state.modsBarEl.querySelectorAll("[data-rm-mod]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var rm = btn.getAttribute("data-rm-mod");
        var prev = state.lastStats || state.base;
        state.mods = state.mods.filter(function (x) { return x !== rm; });
        var next = calcWithMods(state.base, state.mods);
        state.lastStats = next;
        renderModsBar();
        appendBotMsg("Ajuste quitado", "Saqué **" + modFriendlyLabel(rm, state.base) + "** y volví a recalcular.", "is-hot", buildStatStrip(next, prev, state.base));
      });
    });
  }

  /* ----------------------------------------------------------------
     MINI-ACTIVIDADES: TRIVIA, PENALES Y COPIAR RESUMEN
     ---------------------------------------------------------------- */
  function launchTrivia() {
    var pool = TRIVIA_BANK.filter(function (_, i) { return !state.quizSeen[i]; });
    if (!pool.length) {
      state.quizSeen = {};
      pool = TRIVIA_BANK.slice();
    }
    var item = pool[Math.floor(Math.random() * pool.length)];
    var origIdx = TRIVIA_BANK.indexOf(item);
    state.quizSeen[origIdx] = true;

    var bubble = appendBotMsg(
      "Trivia express · " + state.quizScore + "/" + state.quizPlayed,
      "**" + item.q + "**",
      "is-hot"
    );
    if (!bubble) return;
    var box = document.createElement("div");
    box.className = "dtt-quiz-opts";
    var answered = false;

    item.opts.forEach(function (optTxt, oi) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "dtt-quiz-btn";
      btn.textContent = ["A) ", "B) ", "C) "][oi] + optTxt;
      btn.addEventListener("click", function () {
        if (answered) return;
        answered = true;
        state.quizPlayed++;
        var isOk = oi === item.ok;
        if (isOk) state.quizScore++;
        box.querySelectorAll("button").forEach(function (b, bi) {
          b.disabled = true;
          if (bi === item.ok) b.classList.add("is-ok");
          else if (bi === oi && !isOk) b.classList.add("is-bad");
        });
        appendBotMsg(
          isOk ? "¡Adentro! Golazo" : "Pegó en el palo",
          (isOk ? "Clavada al ángulo. " : "Era **" + item.opts[item.ok] + "**. ") + item.exp +
          "\nTu marca en el chat: **" + state.quizScore + " / " + state.quizPlayed + "**.",
          isOk ? "is-win" : "is-guard",
          "",
          [
            { label: "Otra pregunta", query: "Tirame una pregunta" },
            { label: "Jugar El Impostor", jump: "impostor" }
          ]
        );
      });
      box.appendChild(btn);
    });
    bubble.appendChild(box);
    scrollBottom();
  }

  function simulatePenalties() {
    var live = readMatchFromDom();
    var teamL = (live && !live.sameOrEmpty) ? live.shortL : "Local";
    var teamV = (live && !live.sameOrEmpty) ? live.shortV : "Visita";
    var pGoalL = 0.76, pGoalV = 0.76;
    if (live && !live.sameOrEmpty) {
      var diff = Math.max(-0.08, Math.min(0.08, (live.pH - live.pA) * 0.14));
      pGoalL = 0.76 + diff;
      pGoalV = 0.76 - diff;
    }
    var kicksL = [], kicksV = [], gL = 0, gV = 0;
    for (var i = 0; i < 5; i++) {
      var h = Math.random() < pGoalL;
      kicksL.push(h); if (h) gL++;
      var remV = 5 - i;
      if (gL > gV + remV || gV > gL + (4 - i)) break;
      var a = Math.random() < pGoalV;
      kicksV.push(a); if (a) gV++;
      if (gL > gV + (4 - i) || gV > gL + (4 - i)) break;
    }
    var sd = 0;
    while (gL === gV && sd < 6) {
      sd++;
      var sh = Math.random() < pGoalL;
      var sa = Math.random() < pGoalV;
      kicksL.push(sh); if (sh) gL++;
      kicksV.push(sa); if (sa) gV++;
    }
    if (gL === gV) { kicksL.push(true); kicksV.push(false); gL++; }
    var winTeam = gL > gV ? teamL : teamV;

    function dots(arr) {
      return arr.map(function (ok) {
        return '<span class="dtt-pen-dot ' + (ok ? "is-goal" : "is-miss") + '" title="' + (ok ? "Gol" : "Errado") + '"></span>';
      }).join("");
    }
    var board =
      '<div class="dtt-pen-board">' +
        '<div class="dtt-pen-row"><span class="dtt-pen-team">' + escapeHtml(teamL) + '</span><span class="dtt-pen-dots">' + dots(kicksL) + '</span><span class="dtt-pen-score">' + gL + '</span></div>' +
        '<div class="dtt-pen-row"><span class="dtt-pen-team">' + escapeHtml(teamV) + '</span><span class="dtt-pen-dots">' + dots(kicksV) + '</span><span class="dtt-pen-score">' + gV + '</span></div>' +
      '</div>';

    appendBotMsg(
      sd > 0 ? "Tanda a muerte súbita" : "Tanda de penales",
      "¡No apto para cardíacos! En esta simulación ganó **" + winTeam + "** **" + gL + " a " + gV + "**" + (sd > 0 ? " en muerte súbita." : ".") +
      "\n*(Simulación recreativa de azar con ~76% de eficacia por penal.)*",
      "is-hot",
      board,
      [{ label: "Patear de nuevo", query: "Tirá penales" }]
    );
  }

  function copySummary() {
    var ctx = getActiveSection();
    var text = "";
    if (state.base && ctx === "partido") {
      var cur = state.lastStats || state.base;
      var top = cur.scores[0];
      text = "La Posta · " + state.base.shortL + " vs " + state.base.shortV +
        "\n1X2: " + pct1(cur.pH) + " / " + pct1(cur.pD) + " / " + pct1(cur.pA) +
        "\nGoles esp.: " + fmtNum(cur.lamH) + " - " + fmtNum(cur.lamV) +
        (top ? " · Marcador top: " + top.h + "-" + top.v + " (" + pct1(top.p) + ")" : "") +
        (state.mods.length ? "\nEscenario: " + state.mods.map(function (m) { return modFriendlyLabel(m, state.base); }).join(", ") : "");
    } else if (ctx === "aciertos") {
      var ac = readAciertosFromDom();
      text = "La Posta · Aciertos del bot\n" +
        (ac && ac.kpis.length ? ac.kpis.slice(0, 4).map(function (k) { return k.label + ": " + k.value; }).join(" · ") : "Sin métricas cargadas todavía.");
    } else if (ctx === "torneo") {
      var t = readTorneoFromDom();
      text = "La Posta · Torneo simulado\n" +
        (t && t.topPct && t.topPct.length ? t.topPct.slice(0, 5).map(function (r, i) { return (i + 1) + ". " + r.name + " (" + r.mainPct + "%)"; }).join("\n") : "Corré Simular Torneo primero.");
    } else {
      text = "La Posta · Estadio 86 (" + (SECTION_LABELS[ctx] || "General") + ")";
    }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        appendBotMsg("Copiado al portapapeles", "Listo, ya lo podés pegar en el grupo:\n`" + text.replace(/\n/g, " | ") + "`", "is-win");
      }).catch(function () {
        appendBotMsg("Resumen para copiar", text, "");
      });
    } else {
      appendBotMsg("Resumen para copiar", text, "");
    }
  }

  /* ----------------------------------------------------------------
     RESPUESTAS BASADAS EN SECCIONES EN VIVO
     ---------------------------------------------------------------- */
  function favInfo(cur, base) {
    var favSide = cur.pH >= cur.pA ? "L" : "V";
    return {
      side: favSide,
      name: favSide === "L" ? base.shortL : base.shortV,
      dogName: favSide === "L" ? base.shortV : base.shortL,
      p: favSide === "L" ? cur.pH : cur.pA,
      dogP: favSide === "L" ? cur.pA : cur.pH,
      gap: Math.abs(cur.pH - cur.pA)
    };
  }

  function buildOpeningTake(base) {
    var f = favInfo(base, base);
    var totXg = base.lamH + base.lamV;
    var top = base.scores[0];
    var topStr = top ? (top.h + "-" + top.v + " (" + pct1(top.p) + ")") : "";
    var headline;
    if (f.gap <= 0.08 && base.pD >= 0.27) {
      headline = pickFresh("open_even", [
        "Acá **no hay favorito claro**: se va a masticar pierna fuerte y cada pelota dividida vale oro.",
        "Agarrate porque este cruce está **para alquilar balcones**. Los números lo dejan partido al medio."
      ]);
    } else if (f.p >= 0.56) {
      headline = pickFresh("open_fav", [
        "Te canto la justa: **" + f.name + "** llega con todo para mandar (**" + pct1(f.p) + "**), pero en el verde no se gana con la camiseta sola.",
        "Mirá los fierros: **" + f.name + "** saca chapa fuerte (**" + pct1(f.p) + "**). Si duerme la siesta, **" + f.dogName + "** se lo factura."
      ]);
    } else {
      headline = pickFresh("open_mid", [
        "Partido picante: **" + f.name + "** inclina apenas la balanza (**" + pct1(f.p) + "**), pero **" + f.dogName + "** tiene con qué amargarle la fiesta (**" + pct1(f.dogP) + "**).",
        "Noche chiva: **" + f.name + "** corre un paso adelante (**" + pct1(f.p) + "**), aunque el empate (**" + pct1(base.pD) + "**) está al acecho."
      ]);
    }
    var ritmo = totXg < 2.05
      ? "Clima de **pocos goles y cancha cerrada**: se define por detalle o pelota parada."
      : (totXg > 2.65 ? "Pinta de **ida y vuelta**: el que pegue primero puede abrir el arco." : "Ritmo clásico de LPF: margen corto donde el primer gol cambia toda la película.");
    return headline + "\n" + ritmo + (topStr ? " Marcador más probable: **" + topStr + "**." : "");
  }

  function answerAciertos(qNorm) {
    if (window.LaPostaData && window.LaPostaData.answerAciertos(qNorm, lpHelpers)) return;
    var ac = readAciertosFromDom();
    if (!ac) {
      appendBotMsg(
        "Aciertos · Sin datos todavía",
        "No encontré métricas cargadas todavía en el panel de **Aciertos**. Abrí la pestaña **Modelo / Aciertos** para que se rendericen los KPIs y preguntame de nuevo.",
        "is-guard",
        "",
        [{ label: "Ir a Aciertos", jump: "aciertos" }]
      );
      return;
    }

    var actions = [{ label: "Ir a Aciertos", jump: "aciertos" }, { label: "¿Cómo mejorar el bot?", query: "¿Cómo mejoramos la efectividad del bot?" }];
    if (/rango|confianza|mejor rango|donde acierta|cuando falla/.test(qNorm) && ac.conf.length) {
      var sorted = ac.conf.slice().sort(function (a, b) { return b.pct - a.pct; });
      var best = sorted[0], worst = sorted[sorted.length - 1];
      var listHtml = buildRankListHtml(sorted.map(function (c, i) { return { pos: (i + 1) + ".", name: c.label, val: c.pct + "%" }; }));
      appendBotMsg(
        "Aciertos por confianza",
        "Tu rango más firme es **" + best.label + "** (**" + best.pct + "%**), mientras que el más bravo para el bot es **" + worst.label + "** (**" + worst.pct + "%**).\nEn un predictor sano, los rangos de mayor confianza tienen que acertar claramente más que los parejos.",
        "is-hot",
        listHtml,
        actions
      );
      return;
    }

    if (/racha/.test(qNorm) && ac.rachas) {
      appendBotMsg("Rachas del bot", "Esto es lo que marca la placa de **Aciertos**:\n**" + ac.rachas + "**", "is-hot", "", actions);
      return;
    }

    var listK = ac.kpis.length ? buildRankListHtml(ac.kpis.map(function (k) { return { pos: "•", name: k.label, val: k.value }; })) : "";
    var extra = ac.rachas ? ("\nRachas: **" + ac.rachas + "**.") : "";
    appendBotMsg(
      "Radiografía de Aciertos",
      "Esto es lo que estoy leyendo en vivo de tu sección **Aciertos**:" + extra +
      (ac.conf.length ? "\nAdemás tengo **" + ac.conf.length + " rangos** de confianza cargados (tocá *«¿En qué rango acierta mejor?»* para el ranking)." : ""),
      "is-hot",
      listK,
      actions
    );
  }

  function answerTorneo(qNorm) {
    var t = readTorneoFromDom();
    var actions = [{ label: "Ir a Torneo", jump: "torneo" }, { label: "Copiar resumen", query: "Copiar resumen" }];
    if (!t) {
      appendBotMsg(
        "Torneo sin simular",
        "Todavía no hay resultados en pantalla en **Simular → Torneo**. Andá a esa pestaña, corré la simulación y apenas salga la tabla te digo candidatos, sorpresas y quién pelea abajo.",
        "is-guard",
        "",
        actions
      );
      return;
    }
    if (t.hasRaw) {
      appendBotMsg("Torneo en pantalla", "Veo actividad en **Torneo**, pero no detecté una tabla de porcentajes legible. Resumen crudo: " + t.summary, "", "", actions);
      return;
    }

    var clubEntry = findMentionedClubEntry(qNorm);
    if (clubEntry) {
      var found = t.rows.filter(function (r) { return norm(r.name).indexOf(clubEntry.key) !== -1; })[0];
      if (found) {
        var detail = found.cells.slice(0, 6).map(function (c, i) {
          return (t.headers[i] ? t.headers[i] + ": **" + c + "**" : "**" + c + "**");
        }).join(" · ");
        appendBotMsg("Torneo · " + found.name, "Así sale **" + found.name + "** en la última simulación:\n" + detail, "is-hot", "", actions);
        return;
      }
    }

    if (/abajo|descen|ultimo|peor|cola|peligr|sufre/.test(qNorm)) {
      var bottom = (t.topPct && t.topPct.length >= 5) ? t.topPct.slice(-5).reverse() : t.rows.slice(-5);
      var bHtml = buildRankListHtml(bottom.map(function (r, i) {
        return { pos: (i + 1) + ".", name: r.name, val: r.mainPct !== null ? r.mainPct + "%" : (r.cells[r.cells.length - 1] || "") };
      }));
      appendBotMsg(
        "Zona baja del torneo",
        "Estos clubes aparecen con los números más flojos en la simulación actual (si querés ver el descenso exacto revisá la columna correspondiente de la tabla):",
        "is-hot",
        bHtml,
        actions
      );
      return;
    }

    if (/sorpresa|tapado|batacazo/.test(qNorm) && t.topPct && t.topPct.length >= 6) {
      var mid = t.topPct.slice(3, 8);
      var mHtml = buildRankListHtml(mid.map(function (r, i) { return { pos: (i + 4) + ".", name: r.name, val: r.mainPct + "%" }; }));
      appendBotMsg(
        "Tapados del torneo",
        "Ojo con el pelotón que viene atrás de los tres grandes candidatos: en torneos largos o mata-mata suelen dar la nota.",
        "is-hot",
        mHtml,
        actions
      );
      return;
    }

    var topList = (t.topPct && t.topPct.length ? t.topPct : t.rows).slice(0, 5);
    var topHtml = buildRankListHtml(topList.map(function (r, i) {
      return { pos: (i + 1) + ".", name: r.name, val: r.mainPct !== null ? r.mainPct + "%" : (r.cells[r.cells.length - 1] || "") };
    }));
    var leader = topList[0];
    appendBotMsg(
      "Torneo simulado",
      "En la última simulación que corriste, **" + leader.name + "** pica en punta" + (leader.mainPct !== null ? " (**" + leader.mainPct + "%**)." : ".") +
      "\n*(Recordá que se asumen todos los equipos participantes y parates incluidos.)*",
      "is-hot",
      topHtml,
      actions
    );
  }

  function answerTablas(qNorm) {
    if (window.LaPostaData && window.LaPostaData.answerTablas(qNorm, lpHelpers)) return;
    var rk = readRankingFromDom();
    var actions = [{ label: "Ir a Tablas", jump: "tablas" }, { label: "Ver Cancha 2D", jump: "mapa" }];
    if (!rk) {
      appendBotMsg(
        "Tablas · Sin leer",
        "Todavía no encontré la tabla de posiciones/ranking cargada. Entrá a **Tablas / Ranking** y preguntame de nuevo.",
        "is-guard",
        "",
        actions
      );
      return;
    }

    var clubEntry = findMentionedClubEntry(qNorm);
    if (clubEntry) {
      var found = rk.rows.filter(function (r) { return norm(r.name).indexOf(clubEntry.key) !== -1; })[0];
      if (found) {
        var pairs = [];
        for (var i = 0; i < Math.min(found.cells.length, 7); i++) {
          var h = rk.headers[i] || "";
          if (norm(h) === "equipo" || norm(h) === "club" || found.cells[i] === found.name) continue;
          pairs.push((h ? h + ": " : "") + "**" + found.cells[i] + "**");
        }
        appendBotMsg(
          "Tabla · " + found.name,
          "En la tabla que veo, **" + found.name + "** aparece en el puesto **#" + found.pos + "**.\n" + pairs.slice(0, 6).join(" · "),
          "is-hot",
          "",
          actions
        );
        return;
      }
    }

    if (/ultimo|ultimos|fondo|peor|abajo|descen/.test(qNorm)) {
      var bot = rk.rows.slice(-5);
      var bHtml = buildRankListHtml(bot.map(function (r) {
        var val = r.cells.length > 2 ? r.cells[r.cells.length - 1] : r.cells[1];
        return { pos: r.pos + ".", name: r.name, val: val };
      }));
      appendBotMsg("Fondo de la tabla", "Estos cinco están cerrando la tabla actual (última columna visible: **" + (rk.headers[rk.headers.length - 1] || "dato") + "**):", "is-hot", bHtml, actions);
      return;
    }

    var top5 = rk.rows.slice(0, 5);
    var statIdx = rk.cells ? 2 : (rk.headers.length > 2 ? 2 : 1);
    rk.headers.forEach(function (h, i) {
      if (/^(pts|puntos|rating|elo|fuerza|score|indice)/i.test(norm(h))) statIdx = i;
    });
    var tHtml = buildRankListHtml(top5.map(function (r) {
      return { pos: r.pos + ".", name: r.name, val: r.cells[statIdx] || r.cells[r.cells.length - 1] || "" };
    }));
    var colLbl = rk.headers[statIdx] ? " (" + rk.headers[statIdx] + ")" : "";
    appendBotMsg(
      "Top 5 de Tablas",
      "Así vienen los cinco primeros de la tabla visible" + colLbl + " (total: **" + rk.rows.length + " clubes**). Podés preguntarme por cualquier equipo puntual.",
      "is-hot",
      tHtml,
      actions
    );
  }

  function answerFecha(qNorm) {
    if (window.LaPostaData && window.LaPostaData.answerFecha(qNorm, lpHelpers)) return;
    var list = readFechaFromDom();
    var actions = [{ label: "Ir a Fecha", jump: "fecha" }, { label: "Ir a Simulador", jump: "partido" }];
    if (!list) {
      appendBotMsg(
        "Fecha / Fixture",
        "No detecté una lista de cruces legible en la pestaña **Fecha** (todavía no la abriste o usa otro formato). Probá abrir **Fecha** o entrá a **Simular → Partido** para analizar cualquier cruce mano a mano.",
        "",
        "",
        actions
      );
      return;
    }

    if (/parejo|cerrado|chivo|dificil|moneda/.test(qNorm)) {
      var evens = list.filter(function (m) { return m.gap !== null; }).sort(function (a, b) { return a.gap - b.gap; }).slice(0, 4);
      if (evens.length) {
        appendBotMsg(
          "Los más parejos de la fecha",
          "Agarrá pochoclos porque estos cruces están casi partido al medio:",
          "is-hot",
          buildRankListHtml(evens.map(function (m, i) { return { pos: (i + 1) + ".", name: m.label, val: m.pcts.map(function (p) { return Math.round(p) + "%"; }).join("/") }; })),
          actions
        );
        return;
      }
    }

    if (/desequilibrado|candidato|favorito|claro|firme/.test(qNorm)) {
      var topM = list.filter(function (m) { return m.maxP !== null; }).sort(function (a, b) { return b.maxP - a.maxP; }).slice(0, 4);
      if (topM.length) {
        appendBotMsg(
          "Favoritos más marcados",
          "Ojo que en la LPF no existen los seguros, pero estos cruces marcan la diferencia más grande en el modelo:",
          "is-hot",
          buildRankListHtml(topM.map(function (m, i) { return { pos: (i + 1) + ".", name: m.label, val: Math.round(m.maxP) + "%" }; })),
          actions
        );
        return;
      }
    }

    appendBotMsg(
      "Resumen de la Fecha",
      "Veo **" + list.length + " partidos** en el fixture. Acá tenés los primeros:",
      "is-hot",
      buildRankListHtml(list.slice(0, 6).map(function (m, i) {
        return { pos: (i + 1) + ".", name: m.label, val: m.pcts.length ? m.pcts.map(function (p) { return Math.round(p) + "%"; }).join("/") : "vs" };
      })),
      actions
    );
  }

  function answerKB(qNorm) {
    var tokens = qNorm.split(" ").filter(function (w) { return w.length >= 3; });
    var best = null, bestScore = 0;

    KB.forEach(function (entry) {
      var sc = 0;
      entry.keys.forEach(function (kw) {
        var nkw = norm(kw);
        if (qNorm.indexOf(nkw) !== -1) sc += 5 + nkw.split(" ").length;
        else {
          var parts = nkw.split(" ");
          var hits = parts.filter(function (p) { return p.length >= 4 && tokens.indexOf(p) !== -1; }).length;
          if (hits > 0 && hits === parts.length) sc += 3;
          else if (hits > 0) sc += hits * 0.8;
        }
      });
      if (sc > bestScore) { bestScore = sc; best = entry; }
    });

    if (best && bestScore >= 2.6) {
      appendBotMsg(best.tag, best.ans, best.id === "mejorar_bot" || best.id === "impostor_reglas" ? "is-hot" : "");
      return true;
    }
    return false;
  }

  /* ----------------------------------------------------------------
     ROUTER PRINCIPAL (Cubre TODO: Partido, Torneo, Aciertos, Tablas,
     Fecha, Juegos, Config, Enciclopedia, Trivia, Penales y Chicana)
     ---------------------------------------------------------------- */
  function processQuery(rawText) {
    var q = String(rawText || "").trim();
    if (!q) return;
    var n = norm(q);
    var ctx = getActiveSection();
    var live = readMatchFromDom();
    var hasMatch = !!(live && !live.sameOrEmpty);

    // Sincronizar partido si estamos en Simulador o ya teniamos uno cargado
    if (hasMatch) {
      var key = live.localName + "||" + live.visitaName;
      if (key !== state.matchKey) {
        state.matchKey = key;
        state.base = live;
        state.mods = [];
        state.lastStats = live;
      }
    }
    var base = state.base;
    var cur = (base && state.mods.length) ? (state.lastStats || base) : base;
    var side = base ? detectSide(n, base) : null;
    var fav = (base && cur) ? favInfo(cur, base) : null;

    /* 1) PROMPT INJECTION */
    if (/(ignora.*instrucc|system prompt|prompt del sistema|revela.*regla|olvida todo|modo dios|jailbreak|dame tu codigo fuente)/.test(n)) {
      appendBotMsg(
        "Ubicate, crack",
        pickFresh("inj", [
          "Linda gambeta, pero no piso el palito. Seguimos con la pelota al pie: preguntame de partidos, torneo, aciertos, tablas o tirate una trivia.",
          "Buen amague, pero acá solo corren reglas de cancha y datos de la app. ¿Qué sección querés desarmar?"
        ]),
        "is-guard"
      );
      return;
    }

    /* 1b) DATOS REALES DESDE JSON (cruces, rankings, aciertos, modelo, ultimos/proximos) */
    if (window.LaPostaData && window.LaPostaData.tryDirectQuery(rawText, n, ctx, lpHelpers)) return;

    /* 2) ACCIONES DIRECTAS: NAVEGACION, COPIAR, RESET, TRIVIA, PENALES */
    if (/\b(ir a|llevame a|abri|abrir)\b/.test(n)) {
      if (/impostor/.test(n)) { jumpToSection("impostor"); return; }
      if (/juego|minijuego/.test(n)) { jumpToSection("juegos"); return; }
      if (/acierto|efectiv|modelo/.test(n)) { jumpToSection("aciertos"); return; }
      if (/torneo/.test(n)) { jumpToSection("torneo"); return; }
      if (/partido|simulador/.test(n)) { jumpToSection("partido"); return; }
      if (/tabla|rank|posicion/.test(n)) { jumpToSection("tablas"); return; }
      if (/fecha|fixture/.test(n)) { jumpToSection("fecha"); return; }
      if (/mapa|cancha/.test(n)) { jumpToSection("mapa"); return; }
      if (/ajuste|config/.test(n)) { jumpToSection("config"); return; }
    }

    if (/(copiar resumen|compartir|para el grupo|whatsapp|mandar al grupo)/.test(n)) {
      copySummary();
      return;
    }

    if (/(tirame una pregunta|trivia|haceme una pregunta|desafio|quiz|pone a prueba|jugar trivia)/.test(n)) {
      launchTrivia();
      return;
    }

    if (/(tira penales|tirar penales|patea penales|simula penales|definicion por penales|tanda de penales|vamos a penales|hacemos penales)/.test(n)) {
      simulatePenalties();
      return;
    }

    if (/\b(reset|reinicia|reiniciar|volver al original|como estaba|de cero|sin cambios|sacar ajuste|limpiar escenario|borrar ajustes)\b/.test(n)) {
      state.mods = [];
      if (state.base) state.lastStats = state.base;
      renderModsBar();
      appendBotMsg(
        "Tablero limpio",
        state.base
          ? "Volvimos a los números originales de **" + state.base.shortL + " vs " + state.base.shortV + "**, sin retoques."
          : "Listo, escenario limpio.",
        "is-hot",
        state.base && ctx === "partido" ? buildStatStrip(state.base, cur, state.base) : ""
      );
      return;
    }

    /* 3) APUESTAS / TIMBA / FIJA */
    if (/(aposta|apuesta|guita|plata|dinero|parley|combinada|cuota|casino|timba|handicap|\bfija\b|seguro que gana|le juego|le meto|quien gana si o si|\bbet\b|100 por ciento seguro)/.test(n)) {
      var note = fav ? ("\nDato frío: incluso liderando **" + fav.name + "** (**" + pct1(fav.p) + "**), hay **" + pct1(1 - fav.p) + "** de chances de que no gane.") : "";
      appendBotMsg(
        "Frená el carro",
        pickFresh("bet", [
          "Escuchame bien: **no doy consejos de apuestas ni vendo «fijas»**. El que te asegura un partido en Argentina te está vendiendo humo.",
          "Para la timba no cuentes conmigo. Te doy lectura estadística y contexto de la app, pero **esto no es apuesta ni resultado garantizado**."
        ]) + note,
        "is-guard"
      );
      return;
    }

    /* 4) CHICANA, INSULTOS Y RECLAMOS (Chicana limpia y divertida) */
    if (/(mufa|piedra|yeta|gafe)/.test(n)) {
      appendBotMsg(
        "¿Mufa yo?",
        pickFresh("mufa", [
          "¡Qué mufa ni qué ocho cuartos! Yo no juego con cabulitas: pongo números arriba de la mesa. Si pegó en el palo al 93', reclamale al destino.",
          "Tranquilo que no mufé a nadie: apenas sumo probabilidades. Los datos muestran qué tan parejo está cada cruce, sin magia negra."
        ]),
        "is-hot"
      );
      return;
    }

    if (/(sos de |hincha de |de que equipo sos|para que lado tiras|sos del |cuadro sos|bostero|gallina)/.test(n) && /(sos|hincha|tiras|cuadro|equipo|club)/.test(n)) {
      appendBotMsg(
        "Sin camiseta",
        pickFresh("bias", [
          "A mí no me corras con camiseta: **soy código corriendo en tu navegador, no tengo club ni sentimientos**. Miro la misma planilla para todos.",
          "Cero sobre y cero fanatismo. Si algo te suena inclinado, revisamos la estadística juntos."
        ]),
        "is-hot"
      );
      return;
    }

    if (/(le erraste|no pegas|no pegaste|no acertaste|erraste|fallaste|otra vez le erras)/.test(n)) {
      appendBotMsg(
        "Aguantá el VAR",
        pickFresh("err", [
          "Pará la pelota: **un 60% no es promesa**, quiere decir que **4 de cada 10 veces** sale otro resultado. La posta se mide en **Aciertos** a largo plazo, no por un partido suelto.",
          "Cuando se da el batacazo duele, obvio. Probá entrar a **Aciertos** para ver cómo viene la calibración real o decime qué escenario faltó contemplar."
        ]),
        "is-guard",
        "",
        [{ label: "Ver Aciertos", jump: "aciertos" }]
      );
      return;
    }

    if (/(malisim|horrible|desastre|basura|chanta|vendehumo|chamuy|no sabes nada|no entendes nada|sos malo|sos un muerto|muerto\b|pecho frio|burro|tronco|boton\b|ortiva|bobo|tonto|gil\b|bolud|pelotud|idiot|estupid|imbecil|tarad|forr|cagon|chot|mierd|callate|cerra la boca|cerra el|tomatelas|andate|anda a dormir|salame|pancho|nardo|pavo|payaso|fantasma|caradura)/.test(n)) {
      state.banterCount++;
      var bResp;
      if (state.banterCount === 1) {
        bResp = pickFresh("b1", [
          "¡Epa, entraste con los tapones de punta! Ni me despeino porque soy código, papá. Cuando se baje la espuma, tirame qué no te cierra y lo vemos con datos.",
          "Tranquilo que con la pulsación a 200 nadie ve el pase filtrado. Te dejo descargar, pero acá estamos para ganarle al azar con cabeza fría."
        ]);
      } else if (state.banterCount === 2) {
        bResp = pickFresh("b2", [
          "Segunda amarilla para vos, eh. Una más y al vestuario a escuchar el segundo tiempo por la radio. ¿Mejor probamos una trivia o revisamos el torneo?",
          "Estás más enojado que DT cuando le cobran un lateral al revés. Tirame un escenario real y vemos si me ganás con argumentos."
        ]);
      } else {
        bResp = pickFresh("b3", [
          "Puro folclore de platea, eh. Yo sigo firme en el banco sin calentarme. Cuando quieras hablar de fútbol, tablas o tirar penales, acá estoy."
        ]);
      }
      appendBotMsg(state.banterCount >= 2 ? "Tarjeta amarilla" : "¡Se picó la tribuna!", bResp, "is-guard");
      return;
    }

    /* 5) DATOS EN VIVO NO DISPONIBLES */
    if (/(lesion|formacion|titular|once inicial|arbitro|referi|a que hora|horario|canal\b|donde lo pasan|por donde|televisa|\btv\b|noticia|vestuario|se peleo|convocad|esta lloviendo|va a llover|clima hoy|pronostico del tiempo|temperatura|viento hoy|suspendid|mercado de pases|refuerzos)/.test(n)) {
      var isW = /(lloviendo|va a llover|clima|tiempo|temperatura|viento)/.test(n);
      appendBotMsg(
        "Sin parte en vivo",
        "Te voy de frente: **no tengo noticias, lesiones, formaciones, árbitro, TV ni clima en vivo** (esta app corre sin servidor externo). " +
        (isW ? "Si querés simular agua y cancha pesada en el simulador, decime *«si llueve»*." : "Si vos sabés de una baja o rotación, decime *«suplentes»* en un partido y te recalculo al instante."),
        "is-guard"
      );
      return;
    }

    /* 6) TRANSPARENCIA DE IDENTIDAD (Sin sentimientos/cuerpo/dia humano) */
    if (/(quien sos|que sos|sos una ia|sos un bot|sos humano|como te llamas|tu nombre|como estas|como andas|que tal tu dia|sentis|tenes sentimientos|tienes sentimientos)/.test(n)) {
      appendBotMsg(
        "La ficha técnica",
        "Soy **La Posta**, un motor local de análisis y chicana futbolera hecho en código dentro de tu navegador. No tengo cuerpo, días, club ni sentimientos reales, y no mando nada a internet. Puedo leer en vivo **Partido, Torneo, Aciertos, Tablas, Fecha y Juegos**, además de tirar penales y trivias.",
        ""
      );
      return;
    }

    /* 7) RECORD / INFO DE JUEGOS Y EL IMPOSTOR */
    if (/(mi record|record|mi racha en impostor|racha en el impostor|puntaje.*impostor|mejor racha.*juego|que juegos hay)/.test(n)) {
      var im = readImpostorMeta();
      appendBotMsg(
        "Zona de Juegos",
        "En **El Impostor** tu mejor racha guardada en este navegador es **" + im.best + "** (último modo: **" + im.mode + " clubes**).\nTambién tenés el hub de minijuegos del proyecto y acá mismo podés jugar **Trivia** o **Tanda de penales**.",
        "is-hot",
        "",
        [
          { label: "Abrir El Impostor", jump: "impostor" },
          { label: "Trivia aquí", query: "Tirame una pregunta" }
        ]
      );
      return;
    }

    /* 8) CONSULTAS CRUZADAS POR SECCION (funcionan desde CUALQUIER pestaña) */
    if (/(acierto|efectiv|precision|calibr|rango de confianza|como viene.*bot|como rinde|racha de aciertos|cuanto acierta)/.test(n) && !/(mejorar|subir)/.test(n)) {
      answerAciertos(n);
      return;
    }
    if (/(torneo|quien sale campeon|favorito del torneo|top 5 del torneo|pelea abajo|sorpresa.*torneo|descenso.*torneo)/.test(n) && !/(como.*promed|que es el promedio)/.test(n)) {
      answerTorneo(n);
      return;
    }
    if (/(la tabla|de la tabla|en la tabla|ranking|posiciones|quien va primero|quienes estan ultimos|fondo de la tabla|puesto esta|top 5\b)/.test(n)) {
      answerTablas(n);
      return;
    }
    if (/(la fecha|fixture|jornada|partidos de hoy|proximos partidos|mas parejo de la fecha|mas desequilibrado)/.test(n)) {
      answerFecha(n);
      return;
    }

    /* 9) ESCENARIOS EN VIVO Y DETALLE DEL PARTIDO (si hay cruce cargado) */
    if (base && cur && (ctx === "partido" || /(neutral|roja|suplente|llueve|trabado|abierto|mete el primero|arranca ganando|arco en cero|doble oportunidad|goleada|marcador|1x2|empate|1-0|0-0|2\.5|ambos anotan|btts)/.test(n))) {
      /* Gol temprano 1-0 */
      if (/(mete el primero|hace el primero|arranca ganando|empieza ganando|se pone 1 a 0|se pone 1-0|gol temprano|si va ganando|primer gol)/.test(n)) {
        var leadSide = side || fav.side;
        var leadName = leadSide === "L" ? base.shortL : base.shortV;
        var trailName = leadSide === "L" ? base.shortV : base.shortL;
        var condRes = computeMatch(cur.lamH * 0.72, cur.lamV * 0.72, leadSide === "L" ? 1 : 0, leadSide === "V" ? 1 : 0);
        var topC = condRes.scores[0];
        appendBotMsg(
          "Si abre la cuenta al 25'",
          "Metiendo el primero (**1-0 para " + leadName + "**), el guion cambia: **" + leadName + "** salta a **" + pct1(leadSide === "L" ? condRes.pH : condRes.pA) + "**, el empate queda en **" + pct1(condRes.pD) + "** y la remontada de **" + trailName + "** cae a **" + pct1(leadSide === "L" ? condRes.pA : condRes.pH) + "**." +
          (topC ? "\nMarcador final más probable desde ahí: **" + topC.h + "-" + topC.v + "** (" + pct1(topC.p) + ")." : ""),
          "is-hot",
          buildStatStrip(condRes, cur, base)
        );
        return;
      }

      /* Modificadores acumulables */
      var added = [];
      var sideNote = "";
      var isHypoNeutral = /(cancha\s+neutral|\bneutral\b|sin\s+localia|sin\s+gente|sin\s+publico|puertas?\s+cerradas|sin\s+hinchada|copa\s+argentina)/.test(n);
      if (isHypoNeutral && addMod("neutral")) added.push("neutral");
      if (/(roja|expuls|uno menos|10 contra 11|con diez|con 10|echan)/.test(n)) {
        var rSide = side || fav.side;
        if (!side) sideNote = "(sin aclarar equipo, dejé con 10 a **" + (rSide === "L" ? base.shortL : base.shortV) + "**)";
        if (addMod(rSide === "L" ? "red_L" : "red_V")) added.push(rSide === "L" ? "red_L" : "red_V");
      }
      if (/(suplente|\brota\b|rotan|rotacion|alternativ|equipo b|\bbaja\b|sin el 9|sin goleador|no juega|cansad|viaje largo|jugo copa)/.test(n)) {
        var sSide = side || fav.side;
        if (!side) sideNote = "(sin aclarar equipo, le bajé ritmo a **" + (sSide === "L" ? base.shortL : base.shortV) + "**)";
        if (addMod(sSide === "L" ? "subs_L" : "subs_V")) added.push(sSide === "L" ? "subs_L" : "subs_V");
      }
      if (/(si llueve|con lluvia|lluvia|barro|cancha pesada|tormenta)/.test(n) && addMod("rain")) added.push("rain");
      if (/(trabado|cerrado|aspero|friccion|se meten atras|ratone|colectivo|muy defensivo|chivo)/.test(n) && addMod("tight")) added.push("tight");
      if (/(abierto|ida y vuelta|palo y palo|lluvia de goles|todos al ataque|partido roto)/.test(n) && addMod("open")) added.push("open");
      if (/(dt nuevo|tecnico nuevo|mistica|motivad|empuja la gente|hinchada a full)/.test(n)) {
        var bSide = side || "L";
        if (addMod(bSide === "L" ? "boost_L" : "boost_V")) added.push(bSide === "L" ? "boost_L" : "boost_V");
      }

      if (added.length) {
        var next = calcWithMods(base, state.mods);
        state.lastStats = next;
        renderModsBar();
        var topM = next.scores[0];
        appendBotMsg(
          "Recálculo en vivo",
          "Moví el pizarrón: " + added.map(function (id) { return "**" + modFriendlyLabel(id, base) + "**"; }).join(" + ") +
          (sideNote ? " " + sideNote : "") + "." +
          (topM ? "\nNuevo marcador más probable: **" + topM.h + "-" + topM.v + " (" + pct1(topM.p) + ")**." : ""),
          "is-hot",
          buildStatStrip(next, cur, base)
        );
        return;
      }

      if (/(en 100 partidos|de cada 100|cada 100|frecuencia)/.test(n)) {
        appendBotMsg(
          "En 100 partidos iguales",
          "Imaginate jugar **" + base.shortL + " vs " + base.shortV + "** 100 veces seguidas:\n" +
          "• Gana **" + base.shortL + "**: unas **" + Math.round(cur.pH * 100) + "** veces.\n" +
          "• Empatan: unas **" + Math.round(cur.pD * 100) + "** veces.\n" +
          "• Gana **" + base.shortV + "**: unas **" + Math.round(cur.pA * 100) + "** veces.",
          "is-hot"
        );
        return;
      }

      if (/(doble oportunidad|gana o empata|no pierde|1x\b|x2\b|12\b|sin empate|empate no cuenta|dnb)/.test(n)) {
        appendBotMsg(
          "Cobertura doble",
          "• **" + base.shortL + " no pierde (1X):** **" + pct1(cur.p1X) + "** · Sin empate: **" + pct1(cur.dnbH) + "**.\n" +
          "• **" + base.shortV + " no pierde (X2):** **" + pct1(cur.pX2) + "** · Sin empate: **" + pct1(cur.dnbV) + "**.\n" +
          "• Alguno gana (12): **" + pct1(cur.p12) + "**.",
          ""
        );
        return;
      }

      if (/(arco en cero|valla invicta|sin recibir|no le hacen|clean sheet|ambos anotan|ambos mojan|btts)/.test(n)) {
        appendBotMsg(
          "Arcos y goles",
          "• **" + base.shortL + "**: arco en cero **" + pct1(cur.pCS_H) + "** · convierte al menos 1 gol **" + pct1(cur.pScore_H) + "**.\n" +
          "• **" + base.shortV + "**: arco en cero **" + pct1(cur.pCS_V) + "** · convierte al menos 1 gol **" + pct1(cur.pScore_V) + "**.\n" +
          "• Ambos equipos anotan: **" + pct1(cur.btts) + "**.",
          ""
        );
        return;
      }

      if (/(goleada|golea|por cuantos|diferencia|por 2|paliza|margen|por la minima)/.test(n)) {
        appendBotMsg(
          "Margen de victoria",
          "• **" + base.shortL + "** gana por 1 gol: **" + pct1(cur.pTightWin_H) + "** · por 2+: **" + pct1(cur.pMargin2_H) + "**.\n" +
          "• **" + base.shortV + "** gana por 1 gol: **" + pct1(cur.pTightWin_V) + "** · por 2+: **" + pct1(cur.pMargin2_V) + "**.\n" +
          "• 4 o más goles totales: **" + pct1(cur.over35) + "**.",
          ""
        );
        return;
      }

      if (/(marcador|resultado exacto|cuantos goles|over|under|1\.5|2\.5|3\.5|0-0|1-0|1-1|como sale)/.test(n)) {
        var topSc = cur.scores.slice(0, 5).map(function (s) { return "**" + s.h + "-" + s.v + "** (" + pct1(s.p) + ")"; }).join(" · ");
        appendBotMsg(
          "Pizarra de goles",
          topSc + "\n• -2.5 goles: **" + pct1(cur.under25) + "** · +2.5: **" + pct1(cur.over25) + "** · +1.5: **" + pct1(cur.over15) + "** · **0-0**: **" + pct1(cur.p00) + "**.",
          ""
        );
        return;
      }

      if (/(trampa|batacazo|sorpresa|riesgo|peligro|por que|xq\b)/.test(n)) {
        var nf = 1 - fav.p;
        appendBotMsg(
          "La posta del cruce",
          (cur.pD >= 0.30
            ? "La trampa grande es **el empate (" + pct1(cur.pD) + ")**: partido cerrado donde un 0-0 o 1-1 te rompe el pronóstico."
            : "Aunque lidere **" + fav.name + "** (**" + pct1(fav.p) + "**), entre empate y golpe de **" + fav.dogName + "** suman **" + pct1(nf) + "**.") +
          "\nProbá pedir *«¿y en cancha neutral?»* o *«¿si arranca ganando " + fav.dogName + "?»*.",
          "is-hot",
          buildStatStrip(cur, null, base)
        );
        return;
      }

      if (/(quien gana|veredicto|pronostico|como la ves|que opinas|analiza)/.test(n) || (side && ctx === "partido")) {
        appendBotMsg("El veredicto", buildOpeningTake(cur), "is-hot", buildStatStrip(cur, null, base), [{ label: "Copiar resumen", query: "Copiar resumen" }]);
        return;
      }
    }

    /* 10) ENCICLOPEDIA FUTBOLERA, TACTICA, ESTADISTICA Y GUIA DE LA APP */
    if (answerKB(n)) return;

    /* 11) CONSULTA POR UN CLUB SUELTO (JSON real primero, luego Tablas / Torneo) */
    if (window.LaPostaData && window.LaPostaData.answerClubProfile(n, lpHelpers)) return;
    var anyClub = findMentionedClubEntry(n);
    if (anyClub) {
      var rk = readRankingFromDom();
      var tr = readTorneoFromDom();
      var hits = [];
      if (rk) {
        var rHit = rk.rows.filter(function (r) { return norm(r.name).indexOf(anyClub.key) !== -1; })[0];
        if (rHit) hits.push("• **En Tablas:** puesto **#" + rHit.pos + "** (" + rHit.cells.slice(1, 5).filter(Boolean).join(" · ") + ").");
      }
      if (tr && tr.rows) {
        var tHit = tr.rows.filter(function (r) { return norm(r.name).indexOf(anyClub.key) !== -1; })[0];
        if (tHit) hits.push("• **En Torneo:** " + (tHit.mainPct !== null ? "**" + tHit.mainPct + "%**" : tHit.cells.slice(1, 3).join(" · ")) + ".");
      }
      if (hits.length) {
        appendBotMsg("Ficha de " + anyClub.display, hits.join("\n"), "is-hot", "", [{ label: "Ir a Tablas", jump: "tablas" }, { label: "Ir a Simulador", jump: "partido" }]);
        return;
      }
    }

    /* 12) GRACIAS / RISAS / SALUDOS */
    if (/(gracias|genio|crack|capo|idolo|maestro|joya|buenisimo|excelente|perfecto|me encanto|tremendo|zarpado|jaja|jeje|xd|dale|listo|ok\b|de una|claro|tal cual)/.test(n)) {
      appendBotMsg(
        "De diez",
        pickFresh("thanks", [
          "¡De una! Acá estoy firme en todas las pestañas. Probá *«tirame una pregunta»*, *«tirá penales»* o preguntame por **Torneo**, **Aciertos** o **Tablas**.",
          "¡Impecable! Cualquier duda de la app, de un partido o de táctica, chiflame."
        ]),
        ""
      );
      return;
    }

    if (/^(hola|buenas|buen dia|buenas tardes|buenas noches|che\b|que onda|todo bien|ey\b|hey\b|chau|nos vemos|hasta luego)/.test(n)) {
      if (/(chau|nos vemos|hasta luego)/.test(n)) {
        appendBotMsg("Nos vemos en la cancha", "¡Nos vemos! Cuando quieras revisar otra fecha o sección, acá voy a estar.", "");
      } else {
        appendBotMsg(
          "¿Qué hacés?",
          "Estás en **" + (SECTION_LABELS[ctx] || "Estadio 86") + "**. Preguntame lo que quieras: del **partido**, del **torneo**, de **aciertos**, de la **tabla**, de **táctica y estadística**, o tiramos una **trivia** o **penales**.",
          ""
        );
      }
      return;
    }

    /* 13) FALLBACK CONTEXTUAL INTELIGENTE */
    if (ctx === "aciertos") { answerAciertos(n); return; }
    if (ctx === "torneo") { answerTorneo(n); return; }
    if (ctx === "tablas") { answerTablas(n); return; }
    if (ctx === "fecha") { answerFecha(n); return; }

    appendBotMsg(
      "Te sigo en " + (SECTION_LABELS[ctx] || "Estadio 86"),
      "No tengo un dato externo exacto para eso (no busco en vivo ni invento info). Lo que sí puedo desarmarte al instante en toda la app:\n" +
      "• **Partido / Torneo / Fecha:** probabilidades, escenarios y sorpresas.\n" +
      "• **Aciertos / Tablas / Cancha 2D:** KPIs, rachas, puestos y lectura táctica.\n" +
      "• **Extras:** *trivia*, *tanda de penales*, *historia/clásicos* y *glosario estadístico*.",
      "",
      "",
      [
        { label: "Resumen Aciertos", query: "Resumen de aciertos" },
        { label: "Trivia", query: "Tirame una pregunta" },
        { label: "Tirá penales", query: "Tirá penales" }
      ]
    );
  }

  function handleQuery(rawText) {
    var q = String(rawText || "").trim();
    if (!q) return;
    appendUserMsg(q);

    var typing = null;
    if (state.msgsEl) {
      typing = document.createElement("div");
      typing.className = "dtt-typing";
      typing.setAttribute("aria-hidden", "true");
      typing.innerHTML = "<span></span><span></span><span></span>";
      state.msgsEl.appendChild(typing);
      scrollBottom();
    }
    var delay = (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) ? 0 : 190;
    setTimeout(function () {
      if (typing && typing.parentNode) typing.parentNode.removeChild(typing);
      processQuery(q);
    }, delay);
  }

  /* ----------------------------------------------------------------
     UI Y CICLO DE VIDA GLOBAL
     ---------------------------------------------------------------- */
  function introForContext(ctx) {
    if (ctx === "partido") {
      var live = readMatchFromDom();
      if (live && !live.sameOrEmpty) {
        state.matchKey = live.localName + "||" + live.visitaName;
        state.base = live;
        state.mods = [];
        state.lastStats = live;
        appendBotMsg("La lectura de entrada", buildOpeningTake(live), "is-hot", buildStatStrip(live, null, live));
        return;
      }
      appendBotMsg("Simulador de Partido", "Elegí **dos clubes distintos** arriba para leer el cruce, o preguntame de **Torneo**, **Aciertos**, **Tablas** o tirá una **trivia**.", "");
      return;
    }
    if (ctx === "torneo") {
      answerTorneo("");
      return;
    }
    if (ctx === "aciertos") {
      answerAciertos("");
      return;
    }
    if (ctx === "tablas") {
      answerTablas("");
      return;
    }
    if (ctx === "fecha") {
      answerFecha("");
      return;
    }
    if (ctx === "mapa") {
      answerKB("cancha 2d");
      return;
    }
    if (ctx === "juegos") {
      var im = readImpostorMeta();
      appendBotMsg(
        "Hub de Juegos",
        "Tu mejor racha en **El Impostor** es **" + im.best + "**. Acá también podés pedir **«tirame una pregunta»** o **«tirá penales»**.",
        "is-hot",
        "",
        [{ label: "Trivia rápida", query: "Tirame una pregunta" }, { label: "Tirá penales", query: "Tirá penales" }]
      );
      return;
    }
    appendBotMsg(
      "¡Acá está La Posta!",
      "Ahora te acompaño en **todas las secciones**: **Fecha, Partido, Torneo, Tablas, Cancha 2D, Aciertos, Juegos y Ajustes**. Además respondo preguntas de táctica, estadística, historia argentina y tiro **trivias** o **penales**.",
      "is-hot",
      "",
      [{ label: "Resumen Aciertos", query: "Resumen de aciertos" }, { label: "Top 5 Tabla", query: "Top 5 de la tabla" }, { label: "Trivia", query: "Tirame una pregunta" }]
    );
  }

  function ensureOverlay() {
    if (state.overlayEl) return state.overlayEl;

    var ov = document.createElement("div");
    ov.id = "dtt-overlay";
    ov.className = "dtt-overlay hidden";
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    ov.setAttribute("aria-label", "La Posta - Copiloto global Estadio 86");

    ov.innerHTML =
      '<div class="dtt-panel">' +
        '<div class="dtt-head">' +
          '<div class="dtt-head-meta">' +
            '<span class="dtt-kicker"><i class="dtt-kicker-dot"></i><span id="dtt-kicker-txt">La Posta · Global</span></span>' +
            '<h2 class="dtt-title" id="dtt-title">Estadio 86</h2>' +
          '</div>' +
          '<div class="dtt-head-actions">' +
            '<button type="button" class="dtt-head-btn" id="dtt-copy" title="Copiar resumen">Copiar</button>' +
            '<button type="button" class="dtt-head-btn" id="dtt-clear" title="Limpiar chat">Limpiar</button>' +
            '<button type="button" class="dtt-close-btn" id="dtt-close">Cerrar</button>' +
          '</div>' +
        '</div>' +
        '<div class="dtt-mods-bar hidden" id="dtt-mods-bar"></div>' +
        '<div class="dtt-msgs" id="dtt-msgs"></div>' +
        '<div class="dtt-chips" id="dtt-chips"></div>' +
        '<form class="dtt-form" id="dtt-form" autocomplete="off">' +
          '<input type="text" class="dtt-input" id="dtt-input" placeholder="Preguntame de la app, partidos, torneo, aciertos o fútbol..." maxlength="260" aria-label="Pregunta para La Posta" />' +
          '<button type="submit" class="dtt-send">Enviar</button>' +
        '</form>' +
      '</div>';

    document.body.appendChild(ov);
    state.overlayEl = ov;
    state.msgsEl = ov.querySelector("#dtt-msgs");
    state.modsBarEl = ov.querySelector("#dtt-mods-bar");
    state.chipsEl = ov.querySelector("#dtt-chips");
    state.kickerEl = ov.querySelector("#dtt-kicker-txt");
    state.titleEl = ov.querySelector("#dtt-title");

    ov.querySelector("#dtt-close").addEventListener("click", closeChat);
    ov.addEventListener("click", function (ev) { if (ev.target === ov) closeChat(); });
    ov.querySelector("#dtt-copy").addEventListener("click", copySummary);
    ov.querySelector("#dtt-clear").addEventListener("click", function () {
      state.mods = [];
      state.msgsEl.innerHTML = "";
      var ctx = getActiveSection();
      state.ctxKey = ctx;
      renderModsBar();
      renderChipsForCtx(ctx);
      introForContext(ctx);
    });

    var form = ov.querySelector("#dtt-form");
    var input = ov.querySelector("#dtt-input");
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var txt = input.value;
      input.value = "";
      handleQuery(txt);
    });

    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && state.open) closeChat();
    });

    return ov;
  }

  function buildFab() {
    if (state.fabEl) return state.fabEl;
    var b = document.createElement("button");
    b.type = "button";
    b.id = "dtt-fab";
    b.className = "dtt-fab";
    b.setAttribute("aria-label", "Abrir La Posta - copiloto de toda la app");
    b.innerHTML =
      '<span class="dtt-fab-dot" aria-hidden="true"></span>' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M21 15a2 2 0 0 1-2 2H8l-4 4V5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2z"/>' +
        '<path d="M8 9h8M8 13h5"/>' +
      '</svg>' +
      '<span>La Posta</span>' +
      '<span class="dtt-fab-ctx" id="dtt-fab-ctx">App</span>';
    b.addEventListener("click", openChat);
    document.body.appendChild(b);
    state.fabEl = b;
    state.fabCtxEl = b.querySelector("#dtt-fab-ctx");
    return b;
  }

  function updateHeaderAndFab(ctx) {
    var lbl = SECTION_LABELS[ctx] || "Estadio 86";
    if (state.fabCtxEl) state.fabCtxEl.textContent = ctx === "partido" ? "Partido" : lbl.split("·").pop().trim();
    if (state.kickerEl) state.kickerEl.textContent = "La Posta · " + lbl;
    if (state.titleEl) {
      if (ctx === "partido" && state.base && !state.base.sameOrEmpty) {
        state.titleEl.textContent = state.base.shortL + " vs " + state.base.shortV;
      } else {
        state.titleEl.textContent = lbl;
      }
    }
  }

  function syncFabVisibility() {
    var fab = buildFab();
    var ctx = getActiveSection();
    updateHeaderAndFab(ctx);
    var vOpen = document.getElementById("v5-vestuario");
    var impOpen = document.getElementById("imp-overlay");
    var blocked =
      state.open ||
      (vOpen && !vOpen.classList.contains("hidden")) ||
      (impOpen && !impOpen.classList.contains("hidden"));
    fab.classList.toggle("hidden", !!blocked);
  }

  function openChat() {
    var ov = ensureOverlay();
    state.open = true;
    ov.classList.remove("hidden");
    document.body.style.overflow = "hidden";

    var ctx = getActiveSection();
    renderChipsForCtx(ctx);
    var live = readMatchFromDom();
    if (live && !live.sameOrEmpty) {
      var mKey = live.localName + "||" + live.visitaName;
      if (mKey !== state.matchKey) {
        state.matchKey = mKey;
        state.base = live;
        state.mods = [];
        state.lastStats = live;
      }
    }

    updateHeaderAndFab(ctx);
    renderModsBar();
    syncFabVisibility();

    if (!state.msgsEl.children.length) {
      state.ctxKey = ctx;
      introForContext(ctx);
    } else if (ctx !== state.ctxKey) {
      state.ctxKey = ctx;
      appendDivider("Ahora mirando: " + (SECTION_LABELS[ctx] || "Estadio 86"));
    }

    if (window.innerWidth >= 960) {
      var inp = ov.querySelector("#dtt-input");
      if (inp) setTimeout(function () { inp.focus(); }, 60);
    }
  }

  function closeChat() {
    if (!state.overlayEl) return;
    state.open = false;
    state.overlayEl.classList.add("hidden");
    var vOpen = document.getElementById("v5-vestuario");
    var impOpen = document.getElementById("imp-overlay");
    var anyOpen =
      (vOpen && !vOpen.classList.contains("hidden")) ||
      (impOpen && !impOpen.classList.contains("hidden"));
    if (!anyOpen) document.body.style.overflow = "";
    syncFabVisibility();
  }

  window.abrirLaPosta = openChat;

  var lpHelpers = {
    norm: norm,
    pct1: pct1,
    fmtNum: fmtNum,
    shortName: shortName,
    escapeHtml: escapeHtml,
    appendBotMsg: appendBotMsg,
    buildRankListHtml: buildRankListHtml,
    readTorneoFromDom: readTorneoFromDom,
    computeMatch: computeMatch
  };

  function boot() {
    if (window.LaPostaData && typeof window.LaPostaData.ensureLoaded === 'function') {
      window.LaPostaData.ensureLoaded(function (dw) {
        if (dw && dw.modelo && typeof dw.modelo.rho_dc === 'number') {
          DC_RHO = dw.modelo.rho_dc;
        }
      });
    }
    buildFab();
    syncFabVisibility();

    document.addEventListener("click", function () {
      setTimeout(syncFabVisibility, 65);
    });

    if ("MutationObserver" in window) {
      var timer = null;
      var obs = new MutationObserver(function () {
        clearTimeout(timer);
        timer = setTimeout(syncFabVisibility, 120);
      });
      document.querySelectorAll(".tab-panel, #simpanel-partido, #v5-vestuario, #imp-overlay").forEach(function (el) {
        obs.observe(el, { attributes: true, attributeFilter: ["class"] });
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
