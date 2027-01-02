(function () {
  "use strict";

  // Diccionario de terminos tecnicos / poco claros -> explicacion simple en criollo
  var GLOSARIO = [
    {
      id: "dixon-coles",
      re: /Dixon[\s\u2010\u2011\u2013\-]*Coles(?:\s+xG(?:\s+Roja)?)?/gi,
      title: "Dixon-Coles",
      desc: "Modelo estadístico de goles que mide el ataque y la defensa de cada equipo y ajusta mejor los marcadores bajos (0-0, 1-0, 0-1 y 1-1). Con xG mira las chances creadas, no solo el resultado final."
    },
    {
      id: "regresion-logistica",
      re: /Regresi[oó]n\s+Log[ií]stica|RegLog|\bRL[\s\-]?xG\b|\bRL\b/g,
      title: "Regresión Logística (RL)",
      desc: "Modelo matemático que combina varias variables al mismo tiempo (Elo, goles esperados, racha, descanso, viajes e historial) para calcular las probabilidades de Local, Empate y Visitante."
    },
    {
      id: "xgot",
      re: /xGOT/gi,
      title: "xGOT (Goles esperados al arco)",
      desc: "Mide qué tan difícil de atajar fue un remate después de salir del pie: solo cuenta tiros al arco y sube si la pelota va fuerte y esquinada."
    },
    {
      id: "npxg",
      re: /npxG/gi,
      title: "npxG (xG sin penales)",
      desc: "Goles esperados descontando los penales (~0.79 xG cada uno). Sirve para ver cuánto peligro genera un equipo en juego abierto y pelota parada."
    },
    {
      id: "xga",
      re: /xGA|xG\s+en\s+contra/gi,
      title: "xGA (xG en contra)",
      desc: "Goles esperados que le generó el rival en el partido o promedio. Cuanto más bajo, mejor defendió el equipo."
    },
    {
      id: "xg",
      re: /xG\s+(?:esperad[oa]s?|a\s+favor|local|visitante)|Goles\s+esperados|xG/gi,
      title: "xG (Goles esperados)",
      desc: "Suma la probabilidad de gol de cada tiro según desde dónde y cómo se pateó (un penal vale ~0.79; un tiro de lejos ~0.03). Muestra quién creó mejores chances más allá de la suerte."
    },
    {
      id: "logloss",
      re: /Log[\s\-]?Loss/gi,
      title: "LogLoss",
      desc: "Mide qué tan bien calibradas están las probabilidades. Castiga fuerte cuando el modelo está muy seguro de algo y erra. Cuanto más bajo, mejor."
    },
    {
      id: "rps",
      re: /RPS|Ranked\s+Probability\s+Score/gi,
      title: "RPS (Ranked Probability Score)",
      desc: "Error de pronóstico que respeta el orden Local–Empate–Visitante: errar por un empate castiga menos que pronosticar local y que gane el visitante. Cuanto más bajo, mejor."
    },
    {
      id: "brier",
      re: /Brier(?:\s+Score)?/gi,
      title: "Brier Score",
      desc: "Error cuadrático medio entre la probabilidad que dio el modelo y lo que ocurrió realmente (0 o 1). Cuanto más bajo, mejor."
    },
    {
      id: "rho",
      re: /rho(?:\s+final)?|ρ/gi,
      title: "Parámetro rho (ρ)",
      desc: "Corrección de Dixon-Coles para marcadores bajos (0-0, 1-0, 0-1, 1-1). Un valor negativo (ej. -0.08) indica que hay más empates cerrados que en un modelo puro."
    },
    {
      id: "lambda",
      re: /lambda(?:\s+[lv])?|λ(?:\s*(?:local|visitante|l|v))?/gi,
      title: "Lambda (λ)",
      desc: "Cantidad promedio de goles que el modelo espera que meta un equipo en ese partido puntual."
    },
    {
      id: "elo",
      re: /Rating\s+Elo|Elo\s+diff|Poder\s+Elo|Elo/gi,
      title: "Rating Elo",
      desc: "Puntaje dinámico de fuerza de cada club (arranca cerca de 1500). Suma más puntos cuando gana contra rivales fuertes y pierde más si cae contra uno débil."
    },
    {
      id: "mle",
      re: /MLE|M[aá]xima\s+Verosimilitud/gi,
      title: "MLE (Máxima Verosimilitud)",
      desc: "Técnica estadística que calcula los valores de ataque y defensa que mejor explican los resultados y xG históricos."
    },
    {
      id: "xi",
      re: /xi\s*=|ξ|decaimiento\s+temporal/gi,
      title: "Decaimiento (xi)",
      desc: "Controla qué tan rápido pierden peso los partidos viejos. Un xi más alto hace que el modelo reaccione más rápido a la forma reciente."
    },
    {
      id: "l2",
      re: /regularizaci[oó]n\s+L2|l2\s*=|\bL2\b/g,
      title: "Regularización L2",
      desc: "Freno matemático que evita que un equipo con pocos partidos se dispare a valores exagerados de ataque o defensa."
    },
    {
      id: "prior",
      re: /Prior\s+Bayesiano|Prior/gi,
      title: "Prior Bayesiano",
      desc: "Base inicial de referencia: cuando un equipo todavía tiene pocos partidos con xG, el modelo se apoya en su rendimiento histórico de goles en vez de asumir que es promedio."
    },
    {
      id: "hfa",
      re: /HFA|Ventaja\s+de\s+local[ií]a/gi,
      title: "Ventaja de localía (HFA)",
      desc: "Empuje extra que estadísticamente tiene el equipo que juega en su cancha frente a su gente."
    },
    {
      id: "poisson",
      re: /Quasi[\s\-]?Poisson|Poisson/gi,
      title: "Distribución de Poisson",
      desc: "Fórmula de probabilidad usada en fútbol para estimar qué chances hay de que un equipo haga 0, 1, 2, 3 o más goles en el partido."
    },
    {
      id: "ema",
      re: /\bEMA\b/g,
      title: "EMA (Promedio móvil exponencial)",
      desc: "Promedio que le da mucho más peso a los partidos recientes que a los viejos para seguir la forma actual sin brusquedades."
    },
    {
      id: "momentum",
      re: /Momentum/gi,
      title: "Momentum",
      desc: "Compara el rendimiento de los últimos partidos contra la media de más largo plazo para detectar si un equipo viene en alza o en baja."
    },
    {
      id: "h2h",
      re: /\bH2H\b|Historial\s+directo/gi,
      title: "H2H (Historial directo)",
      desc: "Diferencia de gol ponderada en los últimos enfrentamientos entre esos dos mismos clubes."
    },
    {
      id: "over25",
      re: /Over\s*2[.,]5|M[aá]s\s+de\s+2[.,]5(?:\s+goles)?/gi,
      title: "Más de 2.5 goles (Over 2.5)",
      desc: "Probabilidad de que el partido termine con 3 o más goles en total entre ambos equipos (ej. 2-1, 3-0, 2-2)."
    },
    {
      id: "under25",
      re: /Under\s*2[.,]5|Menos\s+de\s+2[.,]5(?:\s+goles)?/gi,
      title: "Menos de 2.5 goles (Under 2.5)",
      desc: "Probabilidad de que haya 0, 1 o 2 goles totales en el partido (ej. 0-0, 1-0, 1-1, 2-0)."
    },
    {
      id: "btts",
      re: /\bBTTS\b|Ambos\s+anotan|Anotan\s+los\s+dos\s+equipos/gi,
      title: "Ambos anotan (BTTS)",
      desc: "Probabilidad de que tanto el local como el visitante conviertan al menos un gol en el partido."
    },
    {
      id: "1x2",
      re: /\b1X2\b/gi,
      title: "1X2",
      desc: "Los tres resultados posibles en los 90 minutos: 1 = gana local, X = empate, 2 = gana visitante."
    },
    {
      id: "doble",
      re: /Doble\s+oportunidad/gi,
      title: "Doble oportunidad",
      desc: "Agrupa dos resultados posibles: 1X (local o empate), X2 (empate o visitante) o 12 (gana cualquiera, sin empate)."
    },
    {
      id: "handicap",
      re: /H[aá]ndicap/gi,
      title: "Hándicap",
      desc: "Ventaja o desventaja virtual de goles aplicada al marcador final (por ejemplo, -1.5 exige ganar por 2 goles o más)."
    },
    {
      id: "montecarlo",
      re: /Monte\s*Carlo/gi,
      title: "Simulación Monte Carlo",
      desc: "Simula el torneo completo miles de veces al azar usando las probabilidades de cada partido, para estimar chances de campeón, clasificación o descenso."
    },
    {
      id: "baseline",
      re: /Baseline(?:\s+hist[oó]rico)?/gi,
      title: "Baseline (Referencia)",
      desc: "Pronóstico mínimo de referencia (por ejemplo, los porcentajes históricos generales). El modelo real tiene que superarlo claramente para ser útil."
    },
    {
      id: "calibracion",
      re: /Calibraci[oó]n/gi,
      title: "Calibración",
      desc: "Mide si las probabilidades son honestas: cuando el modelo dice 60%, en la realidad debería cumplirse cerca de 6 de cada 10 veces."
    },
    {
      id: "matriz",
      re: /Matriz\s+de\s+marcadores|Marcador(?:es)?\s+probables?/gi,
      title: "Marcador probable / Matriz",
      desc: "Grilla calculada con Dixon-Coles que muestra la probabilidad de cada resultado exacto (0-0, 1-0, 1-1, 2-1, etc.)."
    },
    {
      id: "edge",
      re: /\bEdge\b|\bValue\b|Valor\s+esperado/gi,
      title: "Edge / Value",
      desc: "Diferencia entre la probabilidad que calcula el modelo y la que sugiere la cuota. Si es positiva, la cuota paga más de lo que estima el modelo."
    },
    {
      id: "kelly",
      re: /\bKelly\b/gi,
      title: "Criterio de Kelly",
      desc: "Fórmula matemática que sugiere qué tamaño relativo tendría una apuesta según la ventaja (edge) y la cuota. No garantiza ganancias."
    },
    {
      id: "congestion",
      re: /Congesti[oó]n/gi,
      title: "Congestión de calendario",
      desc: "Cantidad de partidos que jugó el equipo en los últimos 14 días. Más partidos juntos implican más desgaste."
    },
    {
      id: "descanso",
      re: /D[ií]as\s+de\s+descanso|Descanso\s+corto/gi,
      title: "Días de descanso",
      desc: "Días desde el partido anterior de cada club. Descansar 4 días o menos suele bajar el rendimiento físico."
    },
    {
      id: "viaje",
      re: /Distancia\s+de\s+viaje/gi,
      title: "Distancia de viaje",
      desc: "Kilómetros aproximados que recorre el equipo visitante desde su ciudad hasta el estadio local."
    },
    {
      id: "novato",
      re: /Reci[eé]n\s+ascendid[oa]|Ajuste\s+novato/gi,
      title: "Ajuste para recién ascendidos",
      desc: "Penaliza la falta de historial reciente en Primera División para que las proyecciones sean más prudentes al inicio."
    },
    {
      id: "accuracy",
      re: /Exactitud|\bAccuracy\b/gi,
      title: "Exactitud (1X2 %)",
      desc: "Porcentaje de partidos en los que el resultado con mayor probabilidad terminó dándose."
    },
    {
      id: "c50",
      re: /\bC50\b/g,
      title: "C50 (Confianza ≥ 50%)",
      desc: "Porcentaje de aciertos solo en los partidos donde el modelo vio un favorito claro (50% o más de probabilidad)."
    },
    {
      id: "ppda",
      re: /\bPPDA\b/g,
      title: "PPDA (Intensidad de presión)",
      desc: "Pases que deja dar el rival por cada acción defensiva. Cuanto más bajo, más agresiva es la presión alta."
    },
    {
      id: "xt",
      re: /\bxT\b|xThreat/gi,
      title: "xT (Amenaza esperada)",
      desc: "Mide cuánto sube la probabilidad de hacer gol cuando un jugador traslada o pasa la pelota hacia una zona más peligrosa de la cancha."
    },
    {
      id: "mezcla",
      re: /Mezcla(?:\s+RL)?|Ensamble/gi,
      title: "Mezcla (Ensamble)",
      desc: "Promedio ponderado entre la Regresión Logística (35%) y Dixon-Coles (65%) para combinar las ventajas de ambos modelos y bajar errores."
    },
    {
      id: "peso",
      re: /Peso\s+(?:RL|DC)|peso_rl|peso_dc/gi,
      title: "Peso del modelo",
      desc: "Porcentaje con el que influye cada modelo en el resultado final (ej. 35% Regresión Logística + 65% Dixon-Coles)."
    },
    {
      id: "cuota",
      re: /Cuota\s+impl[ií]cita/gi,
      title: "Cuota implícita",
      desc: "Probabilidad que representa una cuota (1 dividido la cuota). Suele sumar más de 100% porque incluye el margen de la casa."
    },
    {
      id: "versiones",
      re: /Modelo\s+V[3467]|\bV[67]\b/g,
      title: "Versiones del modelo",
      desc: "V4 usa solo goles históricos. V6 suma Dixon-Coles con xG y ajuste por rojas. V7 agrega un prior Bayesiano hacia goles y alinea también la Regresión Logística con xG."
    }
  ];

  var SKIP_SELECTOR = [
    "script", "style", "noscript", "template", "textarea", "input", "select",
    "option", "svg", "canvas", "pre", "code", "kbd", "title",
    ".ayuda-pop", ".ayuda-btn", "[data-no-ayuda]", "[contenteditable='true']",
    "nav.tabs", ".v5-mobile-dock", "#sv-clock", "#sv-score", ".sv-scoreline"
  ].join(",");

  var BLOCK_TAGS = {
    TH: 1, TD: 1, H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1,
    P: 1, LI: 1, LABEL: 1, SUMMARY: 1, DT: 1, DD: 1, FIGCAPTION: 1,
    BUTTON: 1, TR: 0
  };

  var popEl = null;
  var popTitle = null;
  var popBody = null;
  var activeBtn = null;
  var applying = false;
  var scanQueued = false;
  var pendingRoots = [];

  function isWordChar(ch) {
    return !!ch && /[A-Za-zÁÉÍÓÚáéíóúÑñ0-9_]/.test(ch);
  }

  function ensurePopover() {
    if (popEl) return popEl;
    popEl = document.createElement("div");
    popEl.className = "ayuda-pop";
    popEl.setAttribute("role", "dialog");
    popEl.setAttribute("aria-live", "polite");

    var head = document.createElement("div");
    head.className = "ayuda-pop-head";

    popTitle = document.createElement("div");
    popTitle.className = "ayuda-pop-title";

    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "ayuda-pop-close";
    closeBtn.setAttribute("aria-label", "Cerrar explicación");
    closeBtn.textContent = "×";
    closeBtn.addEventListener("click", function (ev) {
      ev.stopPropagation();
      hidePopover();
    });

    head.appendChild(popTitle);
    head.appendChild(closeBtn);

    popBody = document.createElement("p");
    popBody.className = "ayuda-pop-body";

    popEl.appendChild(head);
    popEl.appendChild(popBody);
    document.body.appendChild(popEl);
    return popEl;
  }

  function positionPopover(btn) {
    var rect = btn.getBoundingClientRect();
    var pRect = popEl.getBoundingClientRect();
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var pad = 10;
    var gap = 8;

    var left = rect.left + rect.width / 2 - pRect.width / 2;
    left = Math.max(pad, Math.min(vw - pRect.width - pad, left));

    var top = rect.bottom + gap;
    if (top + pRect.height > vh - pad && rect.top - gap - pRect.height >= pad) {
      top = rect.top - gap - pRect.height;
    } else if (top + pRect.height > vh - pad) {
      top = Math.max(pad, vh - pRect.height - pad);
    }

    popEl.style.left = Math.round(left) + "px";
    popEl.style.top = Math.round(top) + "px";
  }

  function hidePopover() {
    if (activeBtn) {
      activeBtn.classList.remove("is-open");
      activeBtn.setAttribute("aria-expanded", "false");
      activeBtn = null;
    }
    if (popEl) {
      popEl.classList.remove("is-visible");
    }
  }

  function showPopover(btn, term) {
    ensurePopover();
    if (activeBtn === btn && popEl.classList.contains("is-visible")) {
      hidePopover();
      return;
    }
    if (activeBtn) {
      activeBtn.classList.remove("is-open");
      activeBtn.setAttribute("aria-expanded", "false");
    }
    activeBtn = btn;
    btn.classList.add("is-open");
    btn.setAttribute("aria-expanded", "true");

    popTitle.textContent = term.title;
    popBody.textContent = term.desc;
    popEl.style.left = "-9999px";
    popEl.style.top = "-9999px";
    popEl.classList.add("is-visible");
    positionPopover(btn);
  }

  function createHelpBtn(term) {
    var b = document.createElement("span");
    b.className = "ayuda-btn";
    b.setAttribute("role", "button");
    b.setAttribute("tabindex", "0");
    b.setAttribute("aria-label", "¿Qué es " + term.title + "?");
    b.setAttribute("aria-expanded", "false");
    b.setAttribute("title", "Qué es " + term.title);
    b.setAttribute("data-ayuda-id", term.id);

    function intercept(ev) {
      ev.preventDefault();
      ev.stopPropagation();
      if (typeof ev.stopImmediatePropagation === "function") {
        ev.stopImmediatePropagation();
      }
    }

    b.addEventListener("mousedown", intercept);
    b.addEventListener("pointerdown", function (ev) {
      ev.stopPropagation();
    });
    b.addEventListener("click", function (ev) {
      intercept(ev);
      showPopover(b, term);
    });
    b.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter" || ev.key === " ") {
        intercept(ev);
        showPopover(b, term);
      } else if (ev.key === "Escape") {
        hidePopover();
      }
    });
    return b;
  }

  function getBlockContainer(node) {
    var cur = node.parentElement;
    while (cur && cur !== document.body) {
      if (BLOCK_TAGS[cur.tagName]) return cur;
      if (cur.classList && (
        cur.classList.contains("sv-model-box") ||
        cur.classList.contains("kpi") ||
        cur.classList.contains("card") ||
        cur.classList.contains("stat-row")
      )) return cur;
      cur = cur.parentElement;
    }
    return node.parentElement || document.body;
  }

  function getBlockSeenSet(block) {
    if (!block._ayudaSeen) {
      block._ayudaSeen = Object.create(null);
      // Respetar botones ya existentes en ese bloque
      var existing = block.querySelectorAll(".ayuda-btn[data-ayuda-id]");
      for (var i = 0; i < existing.length; i++) {
        block._ayudaSeen[existing[i].getAttribute("data-ayuda-id")] = true;
      }
    }
    return block._ayudaSeen;
  }

  function findMatches(text) {
    var cands = [];
    for (var i = 0; i < GLOSARIO.length; i++) {
      var term = GLOSARIO[i];
      var re = term.re;
      re.lastIndex = 0;
      var m;
      while ((m = re.exec(text)) !== null) {
        var s = m.index;
        var e = s + m[0].length;
        if (m[0].length === 0) {
          re.lastIndex++;
          continue;
        }
        var prev = s > 0 ? text.charAt(s - 1) : "";
        var next = e < text.length ? text.charAt(e) : "";
        var firstCh = m[0].charAt(0);
        var lastCh = m[0].charAt(m[0].length - 1);
        var leftOk = !isWordChar(firstCh) || !isWordChar(prev);
        var rightOk = !isWordChar(lastCh) || !isWordChar(next);
        // Evitar "l2=" suelto dentro de URLs o identificadores
        if (leftOk && rightOk) {
          cands.push({ start: s, end: e, len: m[0].length, prio: i, term: term });
        }
      }
    }
    if (!cands.length) return [];

    // Ordenar: primero por inicio; a igual inicio, el mas largo primero; luego prioridad
    cands.sort(function (a, b) {
      if (a.start !== b.start) return a.start - b.start;
      if (b.len !== a.len) return b.len - a.len;
      return a.prio - b.prio;
    });

    var out = [];
    var lastEnd = -1;
    for (var j = 0; j < cands.length; j++) {
      var c = cands[j];
      if (c.start >= lastEnd) {
        out.push(c);
        lastEnd = c.end;
      }
    }
    return out;
  }

  // Chequear rapidamente si el texto tiene alguna pista antes de correr todo el diccionario
  var QUICK_RE = /dixon|regresi|reglog|\brl\b|xg|logloss|log-loss|rps|brier|rho|ρ|lambda|λ|elo|mle|\bxi\b|ξ|l2|prior|hfa|local[ií]a|poisson|ema|momentum|h2h|historial\s+directo|over\s*2|under\s*2|m[aá]s\s+de\s+2|menos\s+de\s+2|btts|ambos\s+anotan|anotan\s+los\s+dos|1x2|doble\s+oportunidad|h[aá]ndicap|monte\s*carlo|baseline|calibraci|matriz\s+de\s+marcadores|marcador(?:es)?\s+probables?|edge|value|valor\s+esperado|kelly|congesti|descanso|distancia\s+de\s+viaje|ascendid|novato|exactitud|accuracy|c50|ppda|\bxt\b|xthreat|mezcla|ensamble|peso|cuota\s+impl|modelo\s+v[3467]|\bv[67]\b/i;

  function shouldSkipParent(parent) {
    if (!parent || parent.nodeType !== 1) return true;
    if (parent.closest && parent.closest(SKIP_SELECTOR)) return true;
    // Evitar poner ? dentro de parrafos gigantes o chats de mensajes sin necesidad? Solo chats
    if (parent.closest && parent.closest(".dtt-msg-user")) return true;
    return false;
  }

  function processTextNode(textNode) {
    var parent = textNode.parentElement;
    if (shouldSkipParent(parent)) return;
    var val = textNode.nodeValue;
    if (!val || val.length < 2 || !QUICK_RE.test(val)) return;

    var matches = findMatches(val);
    if (!matches.length) return;

    var block = getBlockContainer(textNode);
    var seen = getBlockSeenSet(block);
    var usable = [];
    for (var i = 0; i < matches.length; i++) {
      var id = matches[i].term.id;
      if (seen[id]) continue;
      // Evitar poner dos botones pegados al mismo termino si la app pone "Goles esperados (xG)"
      seen[id] = true;
      usable.push(matches[i]);
    }
    if (!usable.length) return;

    var frag = document.createDocumentFragment();
    var cursor = 0;
    for (var j = 0; j < usable.length; j++) {
      var m = usable[j];
      if (m.end > cursor) {
        frag.appendChild(document.createTextNode(val.slice(cursor, m.end)));
        frag.appendChild(createHelpBtn(m.term));
        cursor = m.end;
      }
    }
    if (cursor < val.length) {
      frag.appendChild(document.createTextNode(val.slice(cursor)));
    }
    parent.replaceChild(frag, textNode);
  }

  function scanRoot(root) {
    if (!root || (root.nodeType !== 1 && root.nodeType !== 9)) return;
    var startNode = root.nodeType === 9 ? root.body : root;
    if (!startNode) return;
    if (startNode.nodeType === 1 && startNode.closest && startNode.closest(SKIP_SELECTOR)) return;

    var walker = document.createTreeWalker(startNode, NodeFilter.SHOW_TEXT, null);
    var nodes = [];
    var n;
    while ((n = walker.nextNode())) {
      if (n.nodeValue && n.nodeValue.length >= 2 && QUICK_RE.test(n.nodeValue)) {
        nodes.push(n);
      }
    }
    for (var i = 0; i < nodes.length; i++) {
      processTextNode(nodes[i]);
    }
  }

  function flushScans() {
    scanQueued = false;
    if (!pendingRoots.length) return;
    var batch = pendingRoots;
    pendingRoots = [];
    applying = true;
    try {
      for (var i = 0; i < batch.length; i++) {
        scanRoot(batch[i]);
      }
    } finally {
      applying = false;
    }
  }

  function queueScan(root) {
    if (!root) return;
    if (pendingRoots.indexOf(root) === -1) {
      pendingRoots.push(root);
    }
    if (!scanQueued) {
      scanQueued = true;
      setTimeout(flushScans, 100);
    }
  }

  function init() {
    applying = true;
    try {
      scanRoot(document.body);
    } finally {
      applying = false;
    }

    var obs = new MutationObserver(function (muts) {
      if (applying) return;
      for (var i = 0; i < muts.length; i++) {
        var mut = muts[i];
        if (mut.type === "childList") {
          for (var j = 0; j < mut.addedNodes.length; j++) {
            var nd = mut.addedNodes[j];
            if (nd.nodeType === 1) {
              if (nd.classList && (nd.classList.contains("ayuda-btn") || nd.classList.contains("ayuda-pop"))) continue;
              queueScan(nd);
            } else if (nd.nodeType === 3 && nd.parentElement) {
              queueScan(nd.parentElement);
            }
          }
        } else if (mut.type === "characterData" && mut.target && mut.target.parentElement) {
          if (mut.target.parentElement.closest && mut.target.parentElement.closest(SKIP_SELECTOR)) continue;
          queueScan(mut.target.parentElement);
        }
      }
    });

    obs.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true
    });

    // Cerrar popover tocando afuera, apretando Esc o al hacer scroll/resize
    document.addEventListener("click", function (ev) {
      if (!activeBtn || !popEl) return;
      if (ev.target === activeBtn || popEl.contains(ev.target)) return;
      hidePopover();
    });
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") hidePopover();
    });
    window.addEventListener("resize", function () {
      if (activeBtn && popEl && popEl.classList.contains("is-visible")) {
        positionPopover(activeBtn);
      }
    });
    window.addEventListener("scroll", function () {
      if (activeBtn && popEl && popEl.classList.contains("is-visible")) {
        positionPopover(activeBtn);
      }
    }, true);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();