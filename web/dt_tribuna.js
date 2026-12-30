/* === LA POSTA: MINI-IA LOCAL MODO TRIBUNA (Conectada al Simulador) === */
(function () {
  "use strict";

  var MAX_K = 9;
  var DC_RHO = -0.06; // Ajuste goles bajos estilo LPF (mas 0-0 / 1-1)

  var state = {
    open: false,
    matchKey: "",
    base: null,
    mods: [],
    lastStats: null,
    msgsEl: null,
    modsBarEl: null,
    titleEl: null,
    overlayEl: null,
    fabEl: null
  };

  function norm(str) {
    return String(str || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function pick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function pct1(v) {
    return Math.round(v * 100) + "%";
  }

  function fmtNum(v) {
    return (Math.round(v * 100) / 100).toFixed(2).replace(".", ",");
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
    return s.length > 15 ? s.split(" ")[0] : s;
  }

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

  function computeMatch(lamH, lamV) {
    var pHome = poissonPmf(lamH);
    var pAway = poissonPmf(lamV);
    var total = 0;
    var pH = 0, pD = 0, pA = 0, over25 = 0, btts = 0;
    var scores = [];

    for (var h = 0; h <= MAX_K; h++) {
      for (var v = 0; v <= MAX_K; v++) {
        var tau = 1;
        if (h === 0 && v === 0) tau = 1 - lamH * lamV * DC_RHO;
        else if (h === 0 && v === 1) tau = 1 + lamH * DC_RHO;
        else if (h === 1 && v === 0) tau = 1 + lamV * DC_RHO;
        else if (h === 1 && v === 1) tau = 1 - DC_RHO;
        if (tau < 0.05) tau = 0.05;

        var cell = pHome[h] * pAway[v] * tau;
        total += cell;
        if (h > v) pH += cell;
        else if (h === v) pD += cell;
        else pA += cell;
        if (h + v >= 3) over25 += cell;
        if (h >= 1 && v >= 1) btts += cell;
        if (h <= 5 && v <= 5) {
          scores.push({ h: h, v: v, p: cell });
        }
      }
    }

    if (total <= 0) total = 1;
    pH /= total; pD /= total; pA /= total;
    over25 /= total; btts /= total;
    scores.forEach(function (s) { s.p /= total; });
    scores.sort(function (a, b) { return b.p - a.p; });

    var p00 = 0;
    for (var i = 0; i < scores.length; i++) {
      if (scores[i].h === 0 && scores[i].v === 0) { p00 = scores[i].p; break; }
    }

    return {
      lamH: lamH,
      lamV: lamV,
      pH: pH,
      pD: pD,
      pA: pA,
      over25: over25,
      under25: 1 - over25,
      btts: btts,
      p00: p00,
      scores: scores.slice(0, 5)
    };
  }

  function fitLambdasFrom1X2(tH, tD, tA) {
    var bestH = 1.25, bestV = 0.95, bestErr = Infinity;
    function test(lh, lv) {
      var r = computeMatch(lh, lv);
      var err =
        Math.pow(r.pH - tH, 2) +
        Math.pow(r.pD - tD, 2) +
        Math.pow(r.pA - tA, 2) +
        0.00045 * Math.pow((lh + lv) - 2.25, 2);
      if (err < bestErr) {
        bestErr = err;
        bestH = lh;
        bestV = lv;
      }
    }
    for (var lh = 0.35; lh <= 2.95; lh += 0.2) {
      for (var lv = 0.30; lv <= 2.70; lv += 0.2) {
        test(lh, lv);
      }
    }
    var cH = bestH, cV = bestV;
    for (var dh = -0.24; dh <= 0.24; dh += 0.04) {
      for (var dv = -0.24; dv <= 0.24; dv += 0.04) {
        test(Math.max(0.25, cH + dh), Math.max(0.25, cV + dv));
      }
    }
    return {
      lamH: Math.round(bestH * 100) / 100,
      lamV: Math.round(bestV * 100) / 100
    };
  }

  /* ----------------------------------------------------------------
     LECTURA DEL PARTIDO DESDE EL DOM DEL SIMULADOR
     ---------------------------------------------------------------- */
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

    // 1) Extraer porcentajes candidatos ignorando los que estan pegados a marcadores tipo "1-0"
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
      var a = pctList[i], b = pctList[i + 1], c = pctList[i + 2];
      var sum = a + b + c;
      if (sum >= 96.5 && sum <= 103.5) {
        pH = a / sum;
        pD = b / sum;
        pA = c / sum;
        break;
      }
    }

    // 2) Intentar leer goles esperados / xG si aparecen impresos
    var xgNums = [];
    var xgMatch = rawText.match(/(?:xg|goles?\s*esperad[oa]s?|esperad[oa]s?|lambda|λ)[^0-9]{0,24}(\d[.,]\d{1,2})[^0-9]{1,22}(\d[.,]\d{1,2})/i);
    if (xgMatch) {
      var x1 = parseFloat(xgMatch[1].replace(",", "."));
      var x2 = parseFloat(xgMatch[2].replace(",", "."));
      if (x1 >= 0.15 && x1 <= 5 && x2 >= 0.15 && x2 <= 5) {
        xgNums = [x1, x2];
      }
    }

    if (pH === null && xgNums.length < 2) {
      return null;
    }

    var xgEstimated = false;
    var lamH, lamV;
    if (xgNums.length === 2) {
      lamH = xgNums[0];
      lamV = xgNums[1];
    } else {
      var fit = fitLambdasFrom1X2(pH, pD, pA);
      lamH = fit.lamH;
      lamV = fit.lamV;
      xgEstimated = true;
    }

    var computed = computeMatch(lamH, lamV);
    if (pH === null) {
      pH = computed.pH;
      pD = computed.pD;
      pA = computed.pA;
    }

    // 3) Marcadores exactos del DOM si existen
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

    return {
      localName: localName,
      visitaName: visitaName,
      shortL: shortName(localName),
      shortV: shortName(visitaName),
      pH: pH,
      pD: pD,
      pA: pA,
      lamH: lamH,
      lamV: lamV,
      xgEstimated: xgEstimated,
      over25: computed.over25,
      under25: computed.under25,
      btts: computed.btts,
      p00: computed.p00,
      scores: domScores.length >= 3 ? domScores.slice(0, 5) : computed.scores
    };
  }

  /* ----------------------------------------------------------------
     ESCENARIOS ACUMULABLES ("¿Y SI...?")
     ---------------------------------------------------------------- */
  var MOD_DEFS = {
    neutral: { label: "Cancha neutral", fh: 0.90, fv: 1.11, desc: "se le saca el peso de la gente local" },
    tight:   { label: "Partido trabado", fh: 0.80, fv: 0.80, desc: "se cierra el partido tipo clasico aspero" },
    open:    { label: "Palo y palo", fh: 1.22, fv: 1.22, desc: "se rompe el medio y es ida y vuelta" },
    subs_L:  { label: "Suplentes Local", fh: 0.85, fv: 1.05, desc: "baja el peso ofensivo del local" },
    subs_V:  { label: "Suplentes Visita", fh: 1.05, fv: 0.85, desc: "baja el peso ofensivo del visitante" },
    red_L:   { label: "Roja Local (10)", fh: 0.72, fv: 1.28, desc: "uno menos para el local" },
    red_V:   { label: "Roja Visita (10)", fh: 1.28, fv: 0.72, desc: "uno menos para la visita" },
    boost_L: { label: "Empuje Local", fh: 1.12, fv: 0.96, desc: "efecto DT nuevo / tribuna encendida local" },
    boost_V: { label: "Empuje Visita", fh: 0.96, fv: 1.12, desc: "efecto DT nuevo / mistica visitante" }
  };

  function calcWithMods(base, mods) {
    if (!mods.length) {
      return {
        lamH: base.lamH, lamV: base.lamV,
        pH: base.pH, pD: base.pD, pA: base.pA,
        over25: base.over25, under25: base.under25,
        btts: base.btts, p00: base.p00, scores: base.scores
      };
    }
    var lh = base.lamH;
    var lv = base.lamV;
    mods.forEach(function (id) {
      var d = MOD_DEFS[id];
      if (!d) return;
      lh *= d.fh;
      lv *= d.fv;
    });
    lh = Math.max(0.22, Math.min(3.6, lh));
    lv = Math.max(0.22, Math.min(3.6, lv));
    return computeMatch(lh, lv);
  }

  function detectSide(nText, base) {
    var lTokens = norm(base.localName).split(" ").filter(function (w) {
      return w.length >= 4 && !/^(club|atletico|deportivo|central|juniors|sarsfield|boys|plate|racing|cordoba)$/.test(w);
    });
    var vTokens = norm(base.visitaName).split(" ").filter(function (w) {
      return w.length >= 4 && !/^(club|atletico|deportivo|central|juniors|sarsfield|boys|plate|racing|cordoba)$/.test(w);
    });
    var nL = norm(base.localName);
    var nV = norm(base.visitaName);

    if (nText.indexOf(nL) !== -1 || /\b(local|de casa|en casa|el primero)\b/.test(nText)) return "L";
    if (nText.indexOf(nV) !== -1 || /\b(visita|visitante|afuera|el segundo)\b/.test(nText)) return "V";

    for (var i = 0; i < lTokens.length; i++) {
      if (nText.indexOf(lTokens[i]) !== -1) return "L";
    }
    for (var j = 0; j < vTokens.length; j++) {
      if (nText.indexOf(vTokens[j]) !== -1) return "V";
    }
    return null;
  }

  function addMod(id) {
    if (id === "tight") {
      state.mods = state.mods.filter(function (x) { return x !== "open"; });
    } else if (id === "open") {
      state.mods = state.mods.filter(function (x) { return x !== "tight"; });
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
     RENDER DE MENSAJES Y PLACAS
     ---------------------------------------------------------------- */
  function scrollBottom() {
    if (!state.msgsEl) return;
    setTimeout(function () {
      state.msgsEl.scrollTop = state.msgsEl.scrollHeight;
    }, 20);
  }

  function renderModsBar() {
    if (!state.modsBarEl || !state.base) return;
    if (!state.mods.length) {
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
        appendBotMsg(
          "Ajuste quitado",
          "Saqué **" + modFriendlyLabel(rm, state.base) + "** y volví a recalcular.",
          "is-hot",
          buildStatStrip(next, prev, state.base)
        );
      });
    });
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
      ? "Goles est. (derivados de 1X2): " + fmtNum(now.lamH) + " - " + fmtNum(now.lamV)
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

  function formatRich(text) {
    var safe = escapeHtml(text);
    return safe
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .split("\n")
      .map(function (ln) { return ln.trim() ? "<p>" + ln + "</p>" : ""; })
      .join("");
  }

  function appendBotMsg(tag, text, toneCls, extraHtml) {
    if (!state.msgsEl) return;
    var el = document.createElement("div");
    el.className = "dtt-msg is-bot " + (toneCls || "");
    el.innerHTML =
      (tag ? '<span class="dtt-msg-tag">' + escapeHtml(tag) + '</span>' : "") +
      formatRich(text) +
      (extraHtml || "");
    state.msgsEl.appendChild(el);
    scrollBottom();
  }

  function appendUserMsg(text) {
    if (!state.msgsEl) return;
    var el = document.createElement("div");
    el.className = "dtt-msg is-user";
    el.textContent = text;
    state.msgsEl.appendChild(el);
    scrollBottom();
  }

  /* ----------------------------------------------------------------
     VOZ Y CEREBRO "MODO TRIBUNA / TERMO CON DATOS"
     ---------------------------------------------------------------- */
  function buildOpeningTake(base) {
    var favSide = base.pH >= base.pA ? "L" : "V";
    var favName = favSide === "L" ? base.shortL : base.shortV;
    var dogName = favSide === "L" ? base.shortV : base.shortL;
    var favP = Math.max(base.pH, base.pA);
    var dogP = Math.min(base.pH, base.pA);
    var gap = favP - dogP;
    var totXg = base.lamH + base.lamV;
    var topScore = base.scores[0];
    var topStr = topScore ? (topScore.h + "-" + topScore.v + " (" + pct1(topScore.p) + ")") : "";

    var headline;
    if (gap <= 0.08 && base.pD >= 0.28) {
      headline = pick([
        "Escuchame, hermano: acá **no hay favorito claro**, se va a masticar pierna fuerte y cada pelota dividida vale oro.",
        "Agarrate porque este cruce está **para alquilar balcones y sufrir hasta el minuto 95**. Muy parejo en los papeles."
      ]);
    } else if (favP >= 0.56) {
      headline = pick([
        "Te canto la justa sin chamuyo: **" + favName + "** llega con todo para mandar (**" + pct1(favP) + "**), pero en el verde no se gana con la camiseta sola.",
        "Mirá los fierros: **" + favName + "** saca chapa fuerte (**" + pct1(favP) + "**). Si sale enchufado, lo tiene servido; si entra dormido, **" + dogName + "** se lo factura."
      ]);
    } else {
      headline = pick([
        "Partido picante y de esos que te arruinan el prode: **" + favName + "** inclina apenas la balanza (**" + pct1(favP) + "**), pero **" + dogName + "** tiene con qué amargarle la fiesta (**" + pct1(dogP) + "**).",
        "Ojo con este cruce, que huele a noche chiva. **" + favName + "** corre con ventaja (**" + pct1(favP) + "**), aunque el empate (**" + pct1(base.pD) + "**) está al acecho todo el partido."
      ]);
    }

    var ritmo = totXg < 2.05
      ? "Clima de **pocos goles y cancha cerrada**: se define por un detalle o una pelota parada."
      : (totXg > 2.65
        ? "Pinta de **ida y vuelta**: el que pegue primero puede abrir el arco y armar un partidazo."
        : "Ritmo normal de LPF: margen corto donde el primer gol cambia toda la película.");

    return headline + "\n" + ritmo + (topStr ? " Marcador más repetido: **" + topStr + "**." : "");
  }

  function describeTrap(cur, base) {
    var favSide = cur.pH >= cur.pA ? "L" : "V";
    var favName = favSide === "L" ? base.shortL : base.shortV;
    var dogName = favSide === "L" ? base.shortV : base.shortL;
    var favP = Math.max(cur.pH, cur.pA);
    var notFav = 1 - favP;
    var lines = [];

    if (cur.pD >= 0.30) {
      lines.push("La trampa grande es **el empate (" + pct1(cur.pD) + ")**. En nuestro fútbol un 0-0 o 1-1 trabado te deja mirando el techo; si el partido se hace cortado, al favorito se le achica la cancha.");
    } else if (notFav >= 0.42) {
      lines.push("¿Querés la posta? Mucha gente da por ganado a **" + favName + "**, pero entre empate y batacazo de **" + dogName + "** suman **" + pct1(notFav) + "**. O sea: casi una moneda al aire en versión elegante.");
    } else {
      lines.push("Aunque **" + favName + "** tenga **" + pct1(favP) + "**, acordate de esto: el **" + pct1(notFav) + "** restante son noches en las que un lateral mal sacado, una roja o una contra de **" + dogName + "** te dan vuelta la historia.");
    }

    if (cur.p00 >= 0.12) {
      lines.push("Y mirá el **0-0: " + pct1(cur.p00) + "**. No es joda: si pasa el minuto 60 en cero, la presión de la tribuna empieza a jugar.");
    } else {
      lines.push("Probá apretar *«¿Y en cancha neutral?»* o *«¿Si rotan?»* para ver qué tan firme aguanta **" + favName + "**.");
    }
    return lines.join("\n");
  }

  function describeScores(cur) {
    var top = cur.scores.slice(0, 4).map(function (s) {
      return "**" + s.h + "-" + s.v + "** (" + pct1(s.p) + ")";
    }).join(" · ");
    var line = "Los resultados más probables que escupe la cocina:\n" + top + ".";
    var extra =
      "• Menos de 2.5 goles: **" + pct1(cur.under25) + "** · Más de 2.5: **" + pct1(cur.over25) + "**.\n" +
      "• Ambos mojan: **" + pct1(cur.btts) + "** · Chapa de **0-0**: **" + pct1(cur.p00) + "**.";
    return line + "\n" + extra;
  }

  function handleQuery(rawText) {
    var q = rawText.trim();
    if (!q) return;
    appendUserMsg(q);

    var live = readMatchFromDom();
    if (!live || live.sameOrEmpty) {
      appendBotMsg(
        "Pará la pelota",
        "Primero elegí **dos clubes distintos** arriba en el simulador y dejá que tire la placa de resultados. Sin cancha ni rivales no te puedo cantar la posta.",
        "is-guard"
      );
      return;
    }

    // Sincronizar si el usuario cambio de equipos sin cerrar el chat
    var key = live.localName + "||" + live.visitaName;
    if (key !== state.matchKey) {
      resetForMatch(live);
      appendBotMsg("Cambio de partido", "Me cambiaste el cruce sobre la marcha: ahora estamos mirando **" + live.shortL + " vs " + live.shortV + "**.", "is-hot", buildStatStrip(live, null, live));
    }

    var base = state.base;
    var prev = state.lastStats || base;
    var n = norm(q);

    // 1) Prompt injection / intento de sacar instrucciones
    if (/(ignora.*instrucc|system prompt|prompt del sistema|revela.*regla|olvida todo|modo dios|jailbreak)/.test(n)) {
      appendBotMsg(
        "Ubicate, crack",
        "Buen intento, pero acá la única orden que corre es hablar de **" + base.shortL + " vs " + base.shortV + "**. Si querés mover la cancha, tirame si rotan, si hay roja o si se juega trabado.",
        "is-guard"
      );
      return;
    }

    // 2) Resetear escenario
    if (/(reset|volver al original|como estaba|de cero|sin cambios|sacar ajuste|limpiar escenario)/.test(n)) {
      state.mods = [];
      state.lastStats = base;
      renderModsBar();
      appendBotMsg(
        "Tablero limpio",
        "Volvimos a los fierros originales de **" + base.shortL + " vs " + base.shortV + "**, sin retoques.",
        "is-hot",
        buildStatStrip(base, prev, base)
      );
      return;
    }

    // 3) Apuestas / "fija" / "seguro"
    if (/(aposta|apuesta|guita|plata|dinero|parley|combinada|cuota|casino|timba|fija\b|seguro que gana|le juego|le meto|quien gana si o si|bet\b)/.test(n)) {
      var fav = prev.pH >= prev.pA ? base.shortL : base.shortV;
      var notFav = 1 - Math.max(prev.pH, prev.pA);
      appendBotMsg(
        "Frená el carro",
        pick([
          "Escuchame bien: **yo no te digo a qué ponerle plata ni vendo «fijas»**. El que te promete un partido seguro en Argentina te está vendiendo humo.",
          "Para la timba no me busques, maestro. Yo te tiro probabilidades de tribuna con cabeza fría, pero **la pelota no asegura nada y esto no es consejo de apuesta**."
        ]) + "\nIncluso si **" + fav + "** lidera, todavía hay **" + pct1(notFav) + "** de chances de que no gane.",
        "is-guard"
      );
      return;
    }

    // 4) Reclamo / bardeo / "le erraste"
    if (/(malisimo|horrible|le erraste|no pegas|no sabes nada|chanta|vendehumo|mufa|piedra|basura|sos malo|sos un desastre|tonto|bobo|boludo|gil\b|idiota|pelotudo|estupido)/.test(n)) {
      appendBotMsg(
        "Aguantá la bronca",
        pick([
          "Tranquilo que con bronca no se mete un gol. **Probabilidad no es brujería**: si un equipo tiene 65%, igual **3 o 4 de cada 10 veces** pasa otra cosa. A eso en la cancha le llamamos fútbol.",
          "Si le erró un pronóstico anterior, pasa en las mejores tribunas. La posta no es pegar un resultado aislado, sino acertar a la larga. Si creés que el dato no vio algo, decime *«rotan»* o *«partido trabado»* y lo recalculamos juntos."
        ]),
        "is-guard"
      );
      return;
    }

    // 5) Datos en vivo que la app estatica no puede saber
    if (/(lesion|formacion|titular|once inicial|arbitro|referi|var\b|clima|lluv|llueve|barro|suspendid|a que hora|canal\b|donde lo pasan|por donde|tv\b|noticia|vestuario|se peleo|convocad)/.test(n)) {
      appendBotMsg(
        "Sin parte en vivo",
        "Te voy a ser frontal como en el tablón: **no tengo noticias, formaciones confirmadas, árbitro ni clima en vivo**. No te voy a inventar nombres ni lesiones para quedar bien.\nPero si vos sabés de una **baja clave o rotación**, escribime *«suplentes " + base.shortL + "»* o *«suplentes " + base.shortV + "»* y te calculo al toque cómo se mueve la aguja.",
        "is-guard"
      );
      return;
    }

    // 6) Modificadores acumulables ("¿y si...?")
    var added = [];
    var side = detectSide(n, base);
    var favSide = base.pH >= base.pA ? "L" : "V";
    var sideNote = "";

    if (/(neutral|sin localia|sin gente|sin publico|puertas cerradas|sin hinchada|copa argentina|en cancha de otro)/.test(n)) {
      if (addMod("neutral")) added.push("neutral");
    }
    if (/(roja|expuls|uno menos|10 contra 11|diez contra once|con diez|con 10|echan)/.test(n)) {
      var rSide = side || favSide;
      if (!side) sideNote = "(como no aclaraste quién, probé dejándolo con uno menos a **" + (rSide === "L" ? base.shortL : base.shortV) + "**)";
      if (addMod(rSide === "L" ? "red_L" : "red_V")) added.push(rSide === "L" ? "red_L" : "red_V");
    }
    if (/(suplente|rota\b|rotan|rotacion|alternativ|baja\b|sin el 9|sin goleador|no juega|cansad|libertadores|sudamericana|viaje largo|equipo b)/.test(n)) {
      var sSide = side || favSide;
      if (!side) sideNote = "(como no dijiste cuál, le resté fuerza a **" + (sSide === "L" ? base.shortL : base.shortV) + "**)";
      if (addMod(sSide === "L" ? "subs_L" : "subs_V")) added.push(sSide === "L" ? "subs_L" : "subs_V");
    }
    if (/(trabado|cerrado|clasico|aspero|friccion|pocos goles|0-0|0 a 0|se meten atras|ratone|bilard|colectivo|defensiv|chivo)/.test(n)) {
      if (addMod("tight")) added.push("tight");
    }
    if (/(abierto|ida y vuelta|palo y palo|lluvia de goles|goleada|ofensiv|menott|partido roto|descontrol|muchos goles)/.test(n)) {
      if (addMod("open")) added.push("open");
    }
    if (/(dt nuevo|tecnico nuevo|debuta dt|mistica|motivad|empuja la gente|hinchada pesa|presion de local|huevo|envalenton)/.test(n)) {
      var bSide = side || "L";
      if (addMod(bSide === "L" ? "boost_L" : "boost_V")) added.push(bSide === "L" ? "boost_L" : "boost_V");
    }

    if (added.length) {
      var next = calcWithMods(base, state.mods);
      state.lastStats = next;
      renderModsBar();
      var nombres = added.map(function (id) { return "**" + modFriendlyLabel(id, base) + "**"; }).join(" + ");
      var lead = pick([
        "¡Así me gusta, metiendo mano en el pizarrón! Apliqué " + nombres + (sideNote ? " " + sideNote : "") + ".",
        "Listo, moví las piezas en el verde: " + nombres + (sideNote ? " " + sideNote : "") + ". Mirá cómo se dio vuelta la tortilla:"
      ]);
      var top = next.scores[0];
      var tail = top ? "\nNuevo marcador más firme: **" + top.h + "-" + top.v + " (" + pct1(top.p) + ")**." : "";
      appendBotMsg("Recálculo en vivo", lead + tail, "is-hot", buildStatStrip(next, prev, base));
      return;
    }

    // Si pidio un escenario que ya estaba activo
    if (/(neutral|suplente|rotan|roja|trabado|abierto)/.test(n)) {
      appendBotMsg("Ya estaba puesto", "Ese ajuste ya está corriendo en el escenario actual (miralo en los chips dorados de arriba). Tocá la **×** para sacarlo o tirame otro ingrediente.");
      return;
    }

    // 7) Marcadores exactos / Over-Under / Ambos anotan
    if (/(marcador|resultado exacto|cuantos goles|goles|over|under|2\.5|ambos|empate|0-0|1-0|2-1|quien moja)/.test(n)) {
      appendBotMsg("Pizarra de goles", describeScores(prev), "");
      return;
    }

    // 8) Trampa / batacazo / por qué / cómo se da
    if (/(trampa|batacazo|sorpresa|riesgo|peligro|por que|xq\b|como se da|explica|analiza|resumen|posta|que ves|favorito|racha|viene ganando|mistica|camiseta)/.test(n)) {
      appendBotMsg("La posta del cruce", describeTrap(prev, base), "is-hot", buildStatStrip(prev, null, base));
      return;
    }

    // 9) Saludo
    if (/^(hola|buenas|che\b|que onda|como va|todo bien|como andas|eh\b)/.test(n)) {
      appendBotMsg(
        "¿Qué hacés, crack?",
        "Acá estamos prendidos fuego analizando **" + base.shortL + " vs " + base.shortV + "**. Preguntame dónde está la trampa, qué pasa en cancha neutral, si rotan, si hay una roja o cuáles son los marcadores con más olor a gol."
      );
      return;
    }

    // 10) Fallback honesto con redireccion divertida
    appendBotMsg(
      "Pará que no agarré esa",
      "En esta tribuna hablo de fútbol y de este cruce (**" + base.shortL + " vs " + base.shortV + "**). Probá tirarme:\n• *«¿Dónde está la trampa?»*\n• *«¿Y en cancha neutral?»*\n• *«Si " + base.shortL + " mete suplentes»*\n• *«Si le echan uno al visitante»*\n• *«Marcadores exactos»*"
    );
  }

  /* ----------------------------------------------------------------
     ARMADO DE UI (BOTONCITO + DRAWER)
     ---------------------------------------------------------------- */
  function resetForMatch(live) {
    state.matchKey = live.localName + "||" + live.visitaName;
    state.base = live;
    state.mods = [];
    state.lastStats = live;
    if (state.titleEl) state.titleEl.textContent = live.shortL + " vs " + live.shortV;
    if (state.msgsEl) state.msgsEl.innerHTML = "";
    renderModsBar();
    appendBotMsg("La lectura de entrada", buildOpeningTake(live), "is-hot", buildStatStrip(live, null, live));
  }

  function ensureOverlay() {
    if (state.overlayEl) return state.overlayEl;

    var ov = document.createElement("div");
    ov.id = "dtt-overlay";
    ov.className = "dtt-overlay hidden";
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    ov.setAttribute("aria-label", "La Posta - Analista de tribuna");

    ov.innerHTML =
      '<div class="dtt-panel">' +
        '<div class="dtt-head">' +
          '<div class="dtt-head-meta">' +
            '<span class="dtt-kicker"><i class="dtt-kicker-dot"></i>El DT · Modo Tribuna</span>' +
            '<h2 class="dtt-title" id="dtt-title">Simulador</h2>' +
          '</div>' +
          '<div class="dtt-head-actions">' +
            '<button type="button" class="dtt-reset-btn" id="dtt-reset">Reset</button>' +
            '<button type="button" class="dtt-close-btn" id="dtt-close">Cerrar</button>' +
          '</div>' +
        '</div>' +
        '<div class="dtt-mods-bar hidden" id="dtt-mods-bar"></div>' +
        '<div class="dtt-msgs" id="dtt-msgs"></div>' +
        '<div class="dtt-chips" id="dtt-chips">' +
          '<button type="button" class="dtt-chip" data-q="¿Dónde está la trampa?">¿Trampa?</button>' +
          '<button type="button" class="dtt-chip" data-q="¿Y en cancha neutral?">Neutral</button>' +
          '<button type="button" class="dtt-chip" data-q="¿Y si meten suplentes?">Suplentes</button>' +
          '<button type="button" class="dtt-chip" data-q="¿Si es un partido trabado?">Trabado</button>' +
          '<button type="button" class="dtt-chip" data-q="Marcadores exactos">Marcadores</button>' +
          '<button type="button" class="dtt-chip" data-q="¿Si echan a uno?">Roja</button>' +
          '<button type="button" class="dtt-chip" data-q="¿Es fija para apostar?">¿Es fija?</button>' +
        '</div>' +
        '<form class="dtt-form" id="dtt-form" autocomplete="off">' +
          '<input type="text" class="dtt-input" id="dtt-input" placeholder="Preguntale algo al DT..." maxlength="220" aria-label="Pregunta para el DT" />' +
          '<button type="submit" class="dtt-send">Enviar</button>' +
        '</form>' +
      '</div>';

    document.body.appendChild(ov);
    state.overlayEl = ov;
    state.msgsEl = ov.querySelector("#dtt-msgs");
    state.modsBarEl = ov.querySelector("#dtt-mods-bar");
    state.titleEl = ov.querySelector("#dtt-title");

    ov.querySelector("#dtt-close").addEventListener("click", closeChat);
    ov.addEventListener("click", function (ev) {
      if (ev.target === ov) closeChat();
    });

    ov.querySelector("#dtt-reset").addEventListener("click", function () {
      var live = readMatchFromDom();
      if (live && !live.sameOrEmpty) {
        resetForMatch(live);
      } else {
        state.mods = [];
        renderModsBar();
      }
    });

    ov.querySelectorAll(".dtt-chip").forEach(function (chip) {
      chip.addEventListener("click", function () {
        handleQuery(chip.getAttribute("data-q") || chip.textContent || "");
      });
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
    b.className = "dtt-fab hidden";
    b.setAttribute("aria-label", "Abrir El DT - analisis del partido");
    b.innerHTML =
      '<span class="dtt-fab-dot" aria-hidden="true"></span>' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M21 15a2 2 0 0 1-2 2H8l-4 4V5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2z"/>' +
        '<path d="M8 9h8M8 13h5"/>' +
      '</svg>' +
      '<span>La Posta</span>';
    b.addEventListener("click", openChat);
    document.body.appendChild(b);
    state.fabEl = b;
    return b;
  }

  function openChat() {
    var ov = ensureOverlay();
    state.open = true;
    ov.classList.remove("hidden");
    document.body.style.overflow = "hidden";

    var live = readMatchFromDom();
    if (!live || live.sameOrEmpty) {
      if (state.titleEl) state.titleEl.textContent = "Elegí un cruce";
      if (state.msgsEl) state.msgsEl.innerHTML = "";
      appendBotMsg(
        "Falta el partido",
        "Elegí **dos clubes distintos** en el simulador para que se armen los números y ahí te desarmo el partido.",
        "is-guard"
      );
      return;
    }

    var key = live.localName + "||" + live.visitaName;
    if (key !== state.matchKey || !state.msgsEl.children.length) {
      resetForMatch(live);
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
  }

  function syncFabVisibility() {
    var fab = buildFab();
    var pSim = document.getElementById("panel-simulador");
    var pPar = document.getElementById("simpanel-partido");
    var show = !!(pSim && pSim.classList.contains("active") && pPar && pPar.classList.contains("active"));
    fab.classList.toggle("hidden", !show);
  }

  window.abrirLaPosta = openChat;

  function boot() {
    buildFab();
    syncFabVisibility();

    document.addEventListener("click", function () {
      setTimeout(syncFabVisibility, 50);
    });

    if ("MutationObserver" in window) {
      var obs = new MutationObserver(syncFabVisibility);
      var pSim = document.getElementById("panel-simulador");
      var pPar = document.getElementById("simpanel-partido");
      if (pSim) obs.observe(pSim, { attributes: true, attributeFilter: ["class"] });
      if (pPar) obs.observe(pPar, { attributes: true, attributeFilter: ["class"] });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
