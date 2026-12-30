/* === LA POSTA V2: MINI-IA LOCAL MODO TRIBUNA (Cobertura total + Chicana limpia) === */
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
    banterCount: 0,
    lastPick: {},
    msgsEl: null,
    modsBarEl: null,
    titleEl: null,
    overlayEl: null,
    fabEl: null
  };

  /* ----------------------------------------------------------------
     UTILIDADES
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

  /* Apodos para detectar a que club le habla el usuario */
  var CLUB_ALIASES = [
    { key: "boca", terms: ["boca", "xeneize", "azul y oro", "bombonera"] },
    { key: "river", terms: ["river", "millo", "millonario", "monumental"] },
    { key: "independiente", terms: ["independiente", "rojo", "diablo", "avellaneda rojo"] },
    { key: "racing", terms: ["racing", "academia", "acade", "cilindro"] },
    { key: "san lorenzo", terms: ["san lorenzo", "cuervo", "ciclon", "boedo", "casla"] },
    { key: "estudiantes", terms: ["estudiantes", "pincha", "leon", "edlp"] },
    { key: "gimnasia", terms: ["gimnasia", "lobo", "tripero", "gelp"] },
    { key: "huracan", terms: ["huracan", "globo", "quemero", "duco"] },
    { key: "velez", terms: ["velez", "fortin", "fortinero", "liniers"] },
    { key: "rosario central", terms: ["rosario central", "central", "canalla", "arroyito"] },
    { key: "newell", terms: ["newell", "newells", "nob", "lepra", "leproso"] },
    { key: "lanus", terms: ["lanus", "granate", "grana"] },
    { key: "banfield", terms: ["banfield", "taladro"] },
    { key: "argentinos", terms: ["argentinos", "bicho", "paternal", "aaaj"] },
    { key: "defensa", terms: ["defensa", "halcon", "varela", "dyj"] },
    { key: "talleres", terms: ["talleres", "taller", "la t", "albiazul"] },
    { key: "belgrano", terms: ["belgrano", "pirata", "alberdi", "cab"] },
    { key: "central cordoba", terms: ["central cordoba", "ferroviario", "santiago"] },
    { key: "colon", terms: ["colon", "sabalero"] },
    { key: "union", terms: ["union", "tatengue", "tate"] },
    { key: "tigre", terms: ["tigre", "matador de victoria", "victoria"] },
    { key: "platense", terms: ["platense", "calamar", "tense"] },
    { key: "aldosivi", terms: ["aldosivi", "tiburon"] },
    { key: "godoy cruz", terms: ["godoy cruz", "tomba", "bodeguero"] },
    { key: "atletico tucuman", terms: ["atletico tucuman", "decano", "tucuman"] },
    { key: "instituto", terms: ["instituto", "gloria", "alta cordoba", "iacc"] },
    { key: "sarmiento", terms: ["sarmiento", "verde de junin", "junin"] },
    { key: "barracas", terms: ["barracas", "guapo"] },
    { key: "riestra", terms: ["riestra", "malevo"] },
    { key: "quilmes", terms: ["quilmes", "cervecero", "qac"] }
  ];

  function matchesClubAliases(nText, clubName) {
    var cn = norm(clubName);
    for (var i = 0; i < CLUB_ALIASES.length; i++) {
      var entry = CLUB_ALIASES[i];
      if (cn.indexOf(entry.key) !== -1) {
        for (var j = 0; j < entry.terms.length; j++) {
          var term = entry.terms[j];
          var re = new RegExp("(?:^|\\s)" + term.replace(/\s+/g, "\\s+") + "(?:\\s|$)");
          if (re.test(nText)) return true;
        }
      }
    }
    return false;
  }

  function detectSide(nText, base) {
    var nL = norm(base.localName);
    var nV = norm(base.visitaName);

    if (nText.indexOf(nL) !== -1) return "L";
    if (nText.indexOf(nV) !== -1) return "V";

    var aliasL = matchesClubAliases(nText, base.localName);
    var aliasV = matchesClubAliases(nText, base.visitaName);
    if (aliasL && !aliasV) return "L";
    if (aliasV && !aliasL) return "V";

    // Palabras sueltas del nombre real (evitando colisiones entre ambos clubes)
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
     MOTOR MATEMATICO: POISSON + DIXON-COLES COMPLETO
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

        if (fh <= 6 && fv <= 6) {
          scores.push({ h: fh, v: fv, p: cell });
        }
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

    var noDraw = pH + pA > 0 ? (pH + pA) : 1;

    return {
      lamH: lamH + sH,
      lamV: lamV + sV,
      pH: pH,
      pD: pD,
      pA: pA,
      p1X: pH + pD,
      pX2: pD + pA,
      p12: pH + pA,
      dnbH: pH / noDraw,
      dnbV: pA / noDraw,
      over15: over15,
      under15: 1 - over15,
      over25: over25,
      under25: 1 - over25,
      over35: over35,
      under35: 1 - over35,
      btts: btts,
      p00: p00,
      pCS_H: pCS_H,
      pCS_V: pCS_V,
      pScore_H: 1 - pCS_V,
      pScore_V: 1 - pCS_H,
      pMargin2_H: pMargin2_H,
      pMargin2_V: pMargin2_V,
      pTightWin_H: pTightWin_H,
      pTightWin_V: pTightWin_V,
      pWTN_H: pWTN_H,
      pWTN_V: pWTN_V,
      topHomeWin: topHomeWin,
      topAwayWin: topAwayWin,
      topDraw: topDraw,
      scores: scores.slice(0, 6)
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

    var xgNums = [];
    var xgMatch = rawText.match(/(?:xg|goles?\s*esperad[oa]s?|esperad[oa]s?|lambda|λ)[^0-9]{0,24}(\d[.,]\d{1,2})[^0-9]{1,22}(\d[.,]\d{1,2})/i);
    if (xgMatch) {
      var x1 = parseFloat(xgMatch[1].replace(",", "."));
      var x2 = parseFloat(xgMatch[2].replace(",", "."));
      if (x1 >= 0.15 && x1 <= 5 && x2 >= 0.15 && x2 <= 5) {
        xgNums = [x1, x2];
      }
    }

    if (pH === null && xgNums.length < 2) return null;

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
    if (pH !== null) {
      computed.pH = pH;
      computed.pD = pD;
      computed.pA = pA;
      computed.p1X = pH + pD;
      computed.pX2 = pD + pA;
      computed.p12 = pH + pA;
      var nd = (pH + pA) > 0 ? (pH + pA) : 1;
      computed.dnbH = pH / nd;
      computed.dnbV = pA / nd;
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
    if (domScores.length >= 3) {
      computed.scores = domScores.slice(0, 6);
    }

    computed.localName = localName;
    computed.visitaName = visitaName;
    computed.shortL = shortName(localName);
    computed.shortV = shortName(visitaName);
    computed.xgEstimated = xgEstimated;
    return computed;
  }

  /* ----------------------------------------------------------------
     ESCENARIOS ACUMULABLES ("¿Y SI...?")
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

  function formatRich(text) {
    var safe = escapeHtml(text);
    return safe
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\*([^*\n]+)\*/g, "<em>$1</em>")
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
     BLOQUES DE RESPUESTA CON DATOS REALES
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
        "Escuchame bien: acá **no hay favorito claro**, se va a masticar pierna fuerte y cada pelota dividida vale oro.",
        "Agarrate porque este cruce está **para alquilar balcones**. Los números lo dejan partido al medio."
      ]);
    } else if (f.p >= 0.56) {
      headline = pickFresh("open_fav", [
        "Te canto la justa sin chamuyo: **" + f.name + "** llega con todo para mandar (**" + pct1(f.p) + "**), aunque en el verde no se gana con la camiseta sola.",
        "Mirá los fierros: **" + f.name + "** saca chapa fuerte (**" + pct1(f.p) + "**). Si sale enchufado, lo tiene servido; si duerme la siesta, **" + f.dogName + "** se lo factura."
      ]);
    } else {
      headline = pickFresh("open_mid", [
        "Partido picante y de esos que te rompen el prode: **" + f.name + "** inclina apenas la balanza (**" + pct1(f.p) + "**), pero **" + f.dogName + "** tiene con qué amargarle la fiesta (**" + pct1(f.dogP) + "**).",
        "Ojo con este cruce, huele a noche chiva. **" + f.name + "** corre un paso adelante (**" + pct1(f.p) + "**), aunque el empate (**" + pct1(base.pD) + "**) está al acecho todo el partido."
      ]);
    }

    var ritmo = totXg < 2.05
      ? "Clima de **pocos goles y cancha cerrada**: se define por un detalle o una pelota parada."
      : (totXg > 2.65
        ? "Pinta de **ida y vuelta**: el que pegue primero puede abrir el arco y armar un partidazo."
        : "Ritmo clásico de LPF: margen corto donde el primer gol cambia toda la película.");

    return headline + "\n" + ritmo + (topStr ? " Marcador más probable: **" + topStr + "**." : "");
  }

  function describeTrap(cur, base) {
    var f = favInfo(cur, base);
    var notFav = 1 - f.p;
    var lines = [];

    if (cur.pD >= 0.30) {
      lines.push("La trampa grande es **el empate (" + pct1(cur.pD) + ")**. En el fútbol argentino un 0-0 o 1-1 trabado te deja mirando el techo; si se corta mucho, al favorito se le achica la cancha.");
    } else if (notFav >= 0.42) {
      lines.push("¿Querés la posta? Mucha gente da por ganado a **" + f.name + "**, pero entre empate y golpe de **" + f.dogName + "** suman **" + pct1(notFav) + "**. Margen mucho más fino de lo que parece.");
    } else {
      lines.push("Aunque **" + f.name + "** lidere con **" + pct1(f.p) + "**, el **" + pct1(notFav) + "** restante son esas noches de contra, pelota parada o desatención donde **" + f.dogName + "** te arruina el domingo.");
    }

    if (cur.p00 >= 0.12) {
      lines.push("Y mirá el **0-0: " + pct1(cur.p00) + "**. Si pasan 60 minutos sin goles, la presión de la tribuna empieza a pesar.");
    } else {
      lines.push("Probá preguntar *«¿y en cancha neutral?»* o *«¿si arranca ganando " + f.dogName + "?»* para ver cómo resiste **" + f.name + "**.");
    }
    return lines.join("\n");
  }

  function describeScores(cur) {
    var top = cur.scores.slice(0, 5).map(function (s) {
      return "**" + s.h + "-" + s.v + "** (" + pct1(s.p) + ")";
    }).join(" · ");
    return (
      "Los marcadores que más se repiten en la simulación:\n" + top + ".\n" +
      "• -2.5 goles: **" + pct1(cur.under25) + "** · +2.5 goles: **" + pct1(cur.over25) + "**.\n" +
      "• Ambos anotan: **" + pct1(cur.btts) + "** · **0-0**: **" + pct1(cur.p00) + "**."
    );
  }

  function describeClub(side, cur, base) {
    var isL = side === "L";
    var name = isL ? base.shortL : base.shortV;
    var opp = isL ? base.shortV : base.shortL;
    var pWin = isL ? cur.pH : cur.pA;
    var pNoLose = isL ? cur.p1X : cur.pX2;
    var pLose = isL ? cur.pA : cur.pH;
    var lam = isL ? cur.lamH : cur.lamV;
    var pScore = isL ? cur.pScore_H : cur.pScore_V;
    var pCS = isL ? cur.pCS_H : cur.pCS_V;
    var topW = isL ? cur.topHomeWin : cur.topAwayWin;
    var cond = isL ? "de local" : "de visitante";

    var lectura;
    if (pWin >= 0.52) {
      lectura = "**" + name + "** " + cond + " llega mejor parado contra **" + opp + "** (**" + pct1(pWin) + "** de ganar).";
    } else if (pWin >= 0.34) {
      lectura = "**" + name + "** " + cond + " la tiene peleada pero viva (**" + pct1(pWin) + "** de ganar y **" + pct1(pNoLose) + "** de al menos no perder).";
    } else {
      lectura = "**" + name + "** corre de atrás " + cond + " (**" + pct1(pWin) + "** de ganar, **" + pct1(pLose) + "** de caer), pero igual mantiene **" + pct1(pNoLose) + "** de rascar al menos un punto.";
    }

    var extra =
      "• Goles proyectados: **" + fmtNum(lam) + "** · Mete al menos un gol: **" + pct1(pScore) + "**.\n" +
      "• Arco en cero: **" + pct1(pCS) + "**" +
      (topW ? " · Su triunfo más probable: **" + topW.h + "-" + topW.v + "** (" + pct1(topW.p) + ")." : ".");

    return lectura + "\n" + extra;
  }

  /* ----------------------------------------------------------------
     ROUTER PRINCIPAL: SIEMPRE RESPONDE CON VALOR
     ---------------------------------------------------------------- */
  function handleQuery(rawText) {
    var q = String(rawText || "").trim();
    if (!q) return;
    appendUserMsg(q);

    var live = readMatchFromDom();
    if (!live || live.sameOrEmpty) {
      appendBotMsg(
        "Pará la pelota",
        "Primero elegí **dos clubes distintos** arriba en el simulador para que tire la placa de resultados. Sin rivales en cancha no te puedo cantar la posta.",
        "is-guard"
      );
      return;
    }

    var key = live.localName + "||" + live.visitaName;
    if (key !== state.matchKey) {
      resetForMatch(live);
      appendBotMsg("Cambio de cruce", "Me cambiaste el partido sobre la marcha: ahora estamos mirando **" + live.shortL + " vs " + live.shortV + "**.", "is-hot", buildStatStrip(live, null, live));
    }

    var base = state.base;
    var cur = state.lastStats || base;
    var n = norm(q);
    var side = detectSide(n, base);
    var fav = favInfo(cur, base);

    /* 1) PROMPT INJECTION */
    if (/(ignora.*instrucc|system prompt|prompt del sistema|revela.*regla|olvida todo|modo dios|jailbreak|dame tu codigo fuente)/.test(n)) {
      appendBotMsg(
        "Ubicate, crack",
        pickFresh("inj", [
          "Buen amague, pero acá solo se habla de **" + base.shortL + " vs " + base.shortV + "**. Tirame si rotan, si hay roja o quién mete el primero y movemos el pizarrón.",
          "Linda gambeta, pero no piso el palito. Volvamos al verde: preguntame lo que quieras de este partido."
        ]),
        "is-guard"
      );
      return;
    }

    /* 2) RESETEAR ESCENARIO */
    if (/\b(reset|reinicia|reiniciar|volver al original|como estaba|de cero|sin cambios|sacar ajuste|limpiar escenario|borrar ajustes)\b/.test(n)) {
      state.mods = [];
      state.lastStats = base;
      renderModsBar();
      appendBotMsg(
        "Tablero limpio",
        "Volvimos a los números originales de **" + base.shortL + " vs " + base.shortV + "**, sin retoques.",
        "is-hot",
        buildStatStrip(base, cur, base)
      );
      return;
    }

    /* 3) APUESTAS / TIMBA / FIJA */
    if (/(aposta|apuesta|guita|plata|dinero|parley|combinada|cuota|casino|timba|handicap|\bfija\b|seguro que gana|le juego|le meto|quien gana si o si|\bbet\b|100 por ciento seguro)/.test(n)) {
      var notFav = 1 - fav.p;
      appendBotMsg(
        "Frená el carro",
        pickFresh("bet", [
          "Escuchame bien: **no tiro consejos de apuestas ni vendo «fijas»**. El que te asegura un partido en Argentina te está vendiendo humo.",
          "Para la timba no cuentes conmigo. Te doy lectura estadística de cancha, pero **esto no es apuesta ni hay resultado asegurado**."
        ]) + "\nMirá el dato frío: incluso liderando **" + fav.name + "** (**" + pct1(fav.p) + "**), hay **" + pct1(notFav) + "** de chances de que no gane.",
        "is-guard"
      );
      return;
    }

    /* 4) CHICANA, BARDEO, INSULTOS Y RECLAMOS (respuesta limpia y con onda futbolera) */
    if (/(mufa|piedra|yeta|gafe)/.test(n)) {
      appendBotMsg(
        "¿Mufa yo?",
        pickFresh("mufa", [
          "¡Qué mufa ni qué ocho cuartos! Yo no juego con ruda ni con cabulitas: te pongo los números arriba de la mesa. Si querés culpar a alguien, culpá al poste en el minuto 93.",
          "Tranquilo que yo no mufé a nadie: apenas sumo probabilidades. En el tablón se cree en la suerte; en la pizarra se ve qué tan pareja está la cosa (**" + pct1(cur.pH) + " / " + pct1(cur.pD) + " / " + pct1(cur.pA) + "**)."
        ]),
        "is-hot"
      );
      return;
    }

    if (/(sos de |hincha de |bostero|gallina|cuervo puto|amargo de |para que lado tiras|sos del |de que equipo sos)/.test(n) && /(sos|hincha|tiras|cuadro|equipo|camiseta|club)/.test(n)) {
      appendBotMsg(
        "Sin camiseta",
        pickFresh("team_bias", [
          "A mí no me vengas con chicanas de camiseta: **soy un motor de código, no tengo cuadro ni sentimientos**. No festejo goles ni sufro descensos, solo leo **" + base.shortL + " vs " + base.shortV + "**.",
          "Acá no hay sobre ni camiseta favorita. Aunque me digas cualquier cosa, miro la misma tabla para **" + base.shortL + "** y para **" + base.shortV + "**."
        ]),
        "is-hot"
      );
      return;
    }

    if (/(le erraste|no pegas|no pegaste|no acertaste|me hiciste perder|erraste|fallaste|otra vez le erras)/.test(n)) {
      appendBotMsg(
        "Aguantá el var",
        pickFresh("err", [
          "Pará la pelota: **un 60% no es promesa de nada**, quiere decir que **4 de cada 10 veces** sale otro resultado. En el fútbol argentino, si acertás siempre o estás soñando o viste el partido repetido.",
          "Cuando se da el batacazo duele, obvio. Pero la posta de un predictor se mide a largo plazo, no por un cabezazo aislado en el descuento. Si creés que no vi algo del partido, decime *«suplentes»* o *«partido trabado»* y lo recalculamos."
        ]),
        "is-guard"
      );
      return;
    }

    if (/(malisim|horrible|desastre|basura|chanta|vendehumo|chamuy|no sabes nada|no entendes nada|sos malo|sos un muerto|muerto\b|pecho frio|burro|tronco|boton\b|ortiva|bobo|tonto|gil\b|bolud|pelotud|idiot|estupid|imbecil|tarad|forr|cagon|chot|mierd|callate|cerra la boca|cerra el|tomatelas|andate|anda a dormir|salame|pancho|nardo|pavo|payaso|fantasma|caradura|pelado|gordo)/.test(n)) {
      state.banterCount++;
      var resp;
      if (state.banterCount === 1) {
        resp = pickFresh("banter1", [
          "¡Epa, se picó la tribuna! Me tirás con todo y ni me despeino: soy código, papá, no me duele nada. Ahora decime en serio qué no te cierra de **" + base.shortL + " vs " + base.shortV + "** y te lo desarmo con números.",
          "Tranquilo que con la pulsación a 200 nadie ve el pase filtrado. Te dejo descargar, pero mirá el pizarrón: **" + fav.name + "** marca **" + pct1(fav.p) + "** y el fútbol siempre guarda sorpresas.",
          "Uhh, arrancaste con los tapones de punta directo al tobillo. Si te hace feliz la chicana, todo bien; cuando se te pase la calentura, tirame una hipótesis seria y probamos si me ganás con datos."
        ]);
      } else if (state.banterCount === 2) {
        resp = pickFresh("banter2", [
          "Segunda amarilla para vos, eh. Una más y al vestuario a mirar el segundo tiempo por la radio. ¿Querés seguir bardeando a una pantalla o le metemos mano al **" + base.shortL + " vs " + base.shortV + "**?",
          "Che, estás más enojado que DT cuando le cobran un lateral al revés. Ya que tenés tanta energía, probá decirme *«roja»* o *«suplentes»* a ver si cambia tu pronóstico."
        ]);
      } else {
        resp = pickFresh("banter3", [
          "Ya está, sos pura folclore de platea. Yo sigo firme como bandera en el mástil y sin calentarme. Cuando quieras hablar de la redonda, acá tenés los fierros de **" + base.shortL + " vs " + base.shortV + "**.",
          "Me seguís tirando centro a la olla y no entra ninguna. Guardá el aliento para los 90 minutos: si me tirás un escenario concreto (*neutral, suplentes, 1-0 temprano*), te lo calculo en un segundo."
        ]);
      }
      appendBotMsg(state.banterCount >= 2 ? "Tarjeta amarilla" : "¡Se picó la tribuna!", resp, "is-guard");
      return;
    }

    /* 5) DATOS EN VIVO QUE NO EXISTEN EN LA APP ESTATICA */
    if (/(lesion|formacion|titular|once inicial|arbitro|referi|a que hora|horario|canal\b|donde lo pasan|por donde|televisa|\btv\b|noticia|vestuario|se peleo|convocad|esta lloviendo|va a llover|clima hoy|pronostico del tiempo|temperatura|viento hoy|suspendid|tabla de posiciones real|mercado de pases|refuerzos)/.test(n)) {
      var isWeatherQ = /(lloviendo|va a llover|clima|tiempo|temperatura|viento)/.test(n);
      var tip = isWeatherQ
        ? "Si querés ver cómo cambia con cancha embarrada, escribime *«si llueve»* y te simulo menos ritmo y menos goles."
        : "Si vos sabés de una baja o rotación clave, escribime *«suplentes " + base.shortL + "»* o *«suplentes " + base.shortV + "»* y te recalculo el partido al instante.";
      appendBotMsg(
        "Sin parte en vivo",
        "Te voy de frente: **no tengo noticias, partes médicos, árbitro, TV ni clima en vivo**. Prefiero decirte que no sé antes que inventar cualquier verdura.\n" + tip,
        "is-guard"
      );
      return;
    }

    /* 6) PREGUNTA POR TARJETAS / VAR / PENALES DURANTE EL PARTIDO (no hipotetico) */
    if (/(va a haber|habra|habra un|cuantas|cuantos).{0,16}(roja|amarilla|tarjeta|expuls|penal|var\b|corner|tiro libre|offside)/.test(n)) {
      appendBotMsg(
        "Eso es otro partido",
        "Adivinar tarjetas, corners, penales o polémicas del VAR **es imposible solo con goles y probabilidades 1X2** (no te voy a chamuyar números). Lo que sí puedo hacer es simular qué pasa **si se queda con 10** cualquiera de los dos: probá escribir *«si le echan uno a " + fav.name + "»*.",
        ""
      );
      return;
    }

    /* 7) NUEVO: ESCENARIO EN VIVO "¿Y SI ARRANCA GANANDO X / METE EL PRIMERO X?" */
    if (/(mete el primero|hace el primero|arranca ganando|empieza ganando|se pone 1 a 0|se pone 1-0|gol temprano|si va ganando|primer gol de)/.test(n)) {
      var leadSide = side || fav.side;
      var leadName = leadSide === "L" ? base.shortL : base.shortV;
      var trailName = leadSide === "L" ? base.shortV : base.shortL;
      // Simulamos gol al minuto 25 (72% del tiempo restante) manteniendo ritmo relativo
      var remFrac = 0.72;
      var condRes = computeMatch(cur.lamH * remFrac, cur.lamV * remFrac, leadSide === "L" ? 1 : 0, leadSide === "V" ? 1 : 0);
      var leadNow = leadSide === "L" ? condRes.pH : condRes.pA;
      var topC = condRes.scores[0];
      appendBotMsg(
        "Si abre la cuenta al 25'",
        "Metiendo el primero temprano (**1-0 para " + leadName + "** alrededor del minuto 25), el partido se le da vuelta al rival: **" + leadName + "** salta a **" + pct1(leadNow) + "** de llevarse los tres puntos, el empate queda en **" + pct1(condRes.pD) + "** y la remontada épica de **" + trailName + "** cae a **" + pct1(leadSide === "L" ? condRes.pA : condRes.pH) + "**." +
        (topC ? "\nMarcador final más probable desde ese arranque: **" + topC.h + "-" + topC.v + "** (" + pct1(topC.p) + ")." : ""),
        "is-hot",
        buildStatStrip(condRes, cur, base)
      );
      return;
    }

    /* 8) MODIFICADORES ACUMULABLES ("¿Y SI...?") */
    var added = [];
    var sideNote = "";
    var isHypoNeutral = /(cancha\s+neutral|\bneutral\b|sin\s+localia|sin\s+gente|sin\s+publico|puertas?\s+cerradas|sin\s+hinchada|sin\s+ventaja\s+de\s+local|en\s+cancha\s+de\s+otro|copa\s+argentina)/.test(n);

    if (isHypoNeutral) {
      if (addMod("neutral")) added.push("neutral");
    }
    if (/(roja|expuls|uno menos|10 contra 11|diez contra once|con diez|con 10|echan a|le echan|se queda con 10)/.test(n)) {
      var rSide = side || fav.side;
      if (!side) sideNote = "(sin aclarar equipo, dejé con uno menos a **" + (rSide === "L" ? base.shortL : base.shortV) + "**)";
      if (addMod(rSide === "L" ? "red_L" : "red_V")) added.push(rSide === "L" ? "red_L" : "red_V");
    }
    if (/(suplente|\brota\b|rotan|rotacion|alternativ|equipo b|\bbaja\b|sin el 9|sin goleador|sin su figura|no juega|cansad|desgaste|viaje largo|jugo copa|doble competencia)/.test(n)) {
      var sSide = side || fav.side;
      if (!side) sideNote = "(sin aclarar equipo, le bajé ritmo a **" + (sSide === "L" ? base.shortL : base.shortV) + "**)";
      if (addMod(sSide === "L" ? "subs_L" : "subs_V")) added.push(sSide === "L" ? "subs_L" : "subs_V");
    }
    if (/(si llueve|con lluvia|lluvia|barro|cancha pesada|cancha fea|tormenta|temporal|agua)/.test(n)) {
      if (addMod("rain")) added.push("rain");
    }
    if (/(trabado|cerrado|aspero|friccion|se meten atras|ratone|colectivo|bilard|muy defensivo|partido chivo|se cuelgan del travesano|si es un 0-0)/.test(n)) {
      if (addMod("tight")) added.push("tight");
    }
    if (/(abierto|ida y vuelta|palo y palo|lluvia de goles|todos al ataque|menott|partido roto|descontrol|se regalan)/.test(n)) {
      if (addMod("open")) added.push("open");
    }
    if (/(dt nuevo|tecnico nuevo|debuta dt|mistica|motivad|empuja la gente|presion de local|hinchada a full|envalenton|con todo)/.test(n)) {
      var bSide = side || "L";
      if (addMod(bSide === "L" ? "boost_L" : "boost_V")) added.push(bSide === "L" ? "boost_L" : "boost_V");
    }

    if (added.length) {
      var next = calcWithMods(base, state.mods);
      state.lastStats = next;
      renderModsBar();
      var nombres = added.map(function (id) { return "**" + modFriendlyLabel(id, base) + "**"; }).join(" + ");
      var lead = pickFresh("mod", [
        "¡Así se juega en el pizarrón! Apliqué " + nombres + (sideNote ? " " + sideNote : "") + ".",
        "Listo, moví las fichas en la cancha: " + nombres + (sideNote ? " " + sideNote : "") + ". Mirá cómo se movió el tablero:"
      ]);
      var topM = next.scores[0];
      var extraM = added.indexOf("rain") !== -1 ? " *(no veo el pronóstico real; simulé cancha pesada y menos ritmo)*" : "";
      appendBotMsg(
        "Recálculo en vivo",
        lead + extraM + (topM ? "\nNuevo marcador más probable: **" + topM.h + "-" + topM.v + " (" + pct1(topM.p) + ")**." : ""),
        "is-hot",
        buildStatStrip(next, cur, base)
      );
      return;
    }

    /* 9) PENALES / ALARGUE / MATA-MATA */
    if (/(penal|alargue|prorroga|mata mata|mata-mata|definicion|desempate|eliminacion|si empatan)/.test(n)) {
      var topD = cur.topDraw ? (cur.topDraw.h + "-" + cur.topDraw.v + " (" + pct1(cur.topDraw.p) + ")") : "1-1";
      appendBotMsg(
        "Definición chiva",
        "La chance de que terminen **empatados en los 90'** es **" + pct1(cur.pD) + "** (el empate más repetido es **" + topD + "**).\n" +
        "Si esto fuera un **mata-mata sin empate** (pasando derecho en alargue/penales según la fuerza relativa de cada uno): **" + base.shortL + "** queda **" + pct1(cur.dnbH) + "** y **" + base.shortV + "** **" + pct1(cur.dnbV) + "**. Igual en los penales, hermano, manda la cabeza fría y un arquero inspirado.",
        "is-hot"
      );
      return;
    }

    /* 10) QUIEN SOS / SOS IA / COMO TE LLAMAS */
    if (/(quien sos|que sos|sos una ia|sos un bot|sos humano|como te llamas|tu nombre|como estas|que tal tu dia|sentis|tienes sentimientos)/.test(n)) {
      appendBotMsg(
        "Al grano",
        "Soy **La Posta**, un motor local de estadísticas con alma de tribuna (sin días, sin cuerpo ni sentimientos reales — soy pura lógica en tu navegador). No mando datos a ningún lado ni tengo club: agarro los números de **" + base.shortL + " vs " + base.shortV + "** y te dejo simular escenarios al toque.",
        ""
      );
      return;
    }

    /* 11) COMO FUNCIONA EL MODELO / FORMULA */
    if (/(como calcul|de donde saca|formula|algoritmo|modelo|poisson|dixon|matematica|como funciona|estadistica|es confiable|confiable|en que te basas|por que esos porcentajes)/.test(n)) {
      appendBotMsg(
        "La cocina por dentro",
        "La base sale directo del simulador de tu app (**" + pct1(base.pH) + " / " + pct1(base.pD) + " / " + pct1(base.pA) + "**). Cuando me pedís escenarios, corro una distribución **Poisson con ajuste Dixon-Coles** (`rho = -0,06`) para reflejar mejor los **0-0 y 1-0 típicos de la LPF**.\n" +
        "Ahora estamos parados en **" + fmtNum(cur.lamH) + "** goles esperados para **" + base.shortL + "** y **" + fmtNum(cur.lamV) + "** para **" + base.shortV + "**.",
        ""
      );
      return;
    }

    /* 12) DOBLE OPORTUNIDAD / NO PIERDE / EMPATE NO CUENTA */
    if (/(doble oportunidad|gana o empata|no pierde|1x\b|x2\b|12\b|sin empate|empate no cuenta|empate anula|dnb|empate o )/.test(n)) {
      appendBotMsg(
        "Cobertura doble",
        "Mirá cómo quedan las chances sumando el empate:\n" +
        "• **" + base.shortL + " gana o empata (1X):** **" + pct1(cur.p1X) + "** · Sin empate: **" + pct1(cur.dnbH) + "**.\n" +
        "• **" + base.shortV + " gana o empata (X2):** **" + pct1(cur.pX2) + "** · Sin empate: **" + pct1(cur.dnbV) + "**.\n" +
        "• Alguno gana (sin empate, 12): **" + pct1(cur.p12) + "**.",
        ""
      );
      return;
    }

    /* 13) ARCO EN CERO / VALLA INVICTA / METE GOL */
    if (/(arco en cero|valla invicta|sin recibir|no le hacen gol|no le meten|clean sheet|gana sin goles en contra|convierte|hace gol|hace un gol|mete gol|moja)/.test(n)) {
      if (side) {
        var isL2 = side === "L";
        var nm = isL2 ? base.shortL : base.shortV;
        appendBotMsg(
          "Arcos y goles de " + nm,
          "En este escenario:\n" +
          "• **" + nm + " mantiene el arco en cero:** **" + pct1(isL2 ? cur.pCS_H : cur.pCS_V) + "**.\n" +
          "• **" + nm + " gana con valla invicta:** **" + pct1(isL2 ? cur.pWTN_H : cur.pWTN_V) + "**.\n" +
          "• **" + nm + " convierte al menos 1 gol:** **" + pct1(isL2 ? cur.pScore_H : cur.pScore_V) + "**.",
          ""
        );
      } else {
        appendBotMsg(
          "Arcos y goles",
          "• **" + base.shortL + "**: arco en cero **" + pct1(cur.pCS_H) + "** · mete al menos 1 gol **" + pct1(cur.pScore_H) + "**.\n" +
          "• **" + base.shortV + "**: arco en cero **" + pct1(cur.pCS_V) + "** · mete al menos 1 gol **" + pct1(cur.pScore_V) + "**.\n" +
          "• Ambos equipos mojan: **" + pct1(cur.btts) + "**.",
          ""
        );
      }
      return;
    }

    /* 14) GOLEADA / DIFERENCIA DE GOL / POR CUANTO GANA */
    if (/(goleada|golea|por cuantos|diferencia|por 2|por dos|por 3|tres goles|paliza|baile|handicap|margen|justito|por la minima|1 gol)/.test(n)) {
      var gd = cur.lamH - cur.lamV;
      var gdTxt = Math.abs(gd) < 0.15 ? "prácticamente cero (duelo cerradísimo)" : (fmtNum(Math.abs(gd)) + " goles a favor de **" + (gd > 0 ? base.shortL : base.shortV) + "**");
      appendBotMsg(
        "Margen de victoria",
        "La diferencia proyectada es " + gdTxt + ":\n" +
        "• **" + base.shortL + "** gana por **1 gol**: **" + pct1(cur.pTightWin_H) + "** · por **2 o más**: **" + pct1(cur.pMargin2_H) + "**.\n" +
        "• **" + base.shortV + "** gana por **1 gol**: **" + pct1(cur.pTightWin_V) + "** · por **2 o más**: **" + pct1(cur.pMargin2_V) + "**.\n" +
        "• 4 o más goles totales en el partido: **" + pct1(cur.over35) + "**.",
        ""
      );
      return;
    }

    /* 15) OVER / UNDER / GOLES / AMBOS ANOTAN / MARCADORES EXACTOS */
    if (/(marcador|resultado exacto|cuantos goles|muchos goles|pocos goles|lleno de goles|sin goles|\bgoles\b|over|under|1\.5|2\.5|3\.5|ambos|btts|0-0|0 a 0|1-0|1 a 0|1-1|1 a 1|2-0|2-1|como sale|tira un resultado|resultado)/.test(n)) {
      var lineExtra = "";
      if (/(1\.5|mas de 1|menos de 2)/.test(n)) {
        lineExtra = "\n• **+1.5 goles:** **" + pct1(cur.over15) + "** · **-1.5 goles:** **" + pct1(cur.under15) + "**.";
      } else if (/(3\.5|mas de 3|menos de 4)/.test(n)) {
        lineExtra = "\n• **+3.5 goles:** **" + pct1(cur.over35) + "** · **-3.5 goles:** **" + pct1(cur.under35) + "**.";
      }
      appendBotMsg("Pizarra de goles", describeScores(cur) + lineExtra, "");
      return;
    }

    /* 16) QUIEN ATACA MEJOR / DEFIENDE MEJOR (en la proyeccion del cruce) */
    if (/(ataca mejor|mejor ataque|mas ofensiv|mas peligroso|defiende mejor|mejor defensa|mas solido|mas firme atras|quien es mejor|mas fuerte|comparar|diferencia entre|ventaja)/.test(n)) {
      var atkBetter = cur.lamH >= cur.lamV ? base.shortL : base.shortV;
      var defBetter = cur.lamV <= cur.lamH ? base.shortL : base.shortV;
      var closeNote = Math.abs(cur.lamH - cur.lamV) < 0.14
        ? "Están **cabeza a cabeza** en la proyección de hoy."
        : "En este cruce proyectado, **" + atkBetter + "** genera más peligro (**" + fmtNum(Math.max(cur.lamH, cur.lamV)) + "** vs **" + fmtNum(Math.min(cur.lamH, cur.lamV)) + "** goles esperados) y además **" + defBetter + "** concede menos chances (**" + pct1(defBetter === base.shortL ? cur.pCS_H : cur.pCS_V) + "** de arco en cero).";
      appendBotMsg(
        "Frente a frente",
        closeNote + "\n*(Basado en los goles proyectados de este cruce, no en estadísticas de otras competencias.)*",
        "is-hot",
        buildStatStrip(cur, null, base)
      );
      return;
    }

    /* 17) ¿VA A ESTAR BUENO / ENTRETENIDO / ABURRIDO / CLASICO? */
    if (/(bueno|entretenido|divertido|partidazo|aburrido|vale la pena|embole|plomo|para ver|espectaculo|picante|clasico|chivo|caliente|drama|emocion)/.test(n)) {
      var tot = cur.lamH + cur.lamV;
      var vibe;
      if (tot >= 2.55 && cur.btts >= 0.48) {
        vibe = "**Pinta de partidazo.** Buen ritmo proyectado (**" + fmtNum(tot) + "** goles totales) y **" + pct1(cur.btts) + "** de chance de que mojen los dos.";
      } else if (tot < 1.95) {
        vibe = "**Olor a partido cerrado y de pierna fuerte.** Solo **" + fmtNum(tot) + "** goles totales esperados y **" + pct1(cur.p00) + "** de 0-0: más para futboleros de táctica que para pochoclos.";
      } else if (fav.gap <= 0.10) {
        vibe = "**Muy parejo, ideal para sufrir.** No se regala nada (**" + pct1(cur.pH) + " / " + pct1(cur.pD) + " / " + pct1(cur.pA) + "**): cualquier detalle lo define.";
      } else {
        vibe = "**Partido con trama clara:** **" + fav.name + "** parte con mando (**" + pct1(fav.p) + "**) y **" + fmtNum(tot) + "** goles proyectados. Si **" + fav.dogName + "** golpea primero, se pone buenísimo.";
      }
      appendBotMsg("Termómetro de tribuna", vibe, "is-hot");
      return;
    }

    /* 18) LOCALIA / CANCHA / HINCHADA (informativo, sin alterar el escenario) */
    if (/(localia|pesa la cancha|en su cancha|hinchada|publico|local\b|visitante|estadio|afuera|de visitante)/.test(n) && !isHypoNeutral && !/(gana|pierde|como ves|chance|empata|mete)/.test(n)) {
      var noHome = computeMatch(cur.lamH * 0.90, cur.lamV * 1.11);
      var swing = Math.round((cur.pH - noHome.pH) * 100);
      appendBotMsg(
        "El peso de la localía",
        "En esta cancha, jugar de local ya está sumado en los números de **" + base.shortL + "** (**" + pct1(cur.pH) + "**). Si le sacás esa ventaja (simulando neutral), **" + base.shortL + "** bajaría unos **" + Math.abs(swing) + " pts** hasta **" + pct1(noHome.pH) + "**.\n¿Querés dejarlo fijo en neutral? Escribime *«en cancha neutral»*.",
        ""
      );
      return;
    }

    /* 19) PREGUNTA DIRECTA POR UN CLUB ESPECIFICO ("¿Gana Boca?", "¿Cómo ves a Racing?") */
    if (side) {
      var cName = side === "L" ? base.shortL : base.shortV;
      var tagTxt = "Foco: " + cName;
      var bodyTxt = describeClub(side, cur, base);
      if (/(pierde|cae|la tiene dificil)/.test(n)) {
        var pL = side === "L" ? cur.pA : cur.pH;
        bodyTxt = "La chance de que **" + cName + "** pierda este partido es **" + pct1(pL) + "** (al menos no pierde el **" + pct1(1 - pL) + "**).\n" + bodyTxt;
      }
      appendBotMsg(tagTxt, bodyTxt, "is-hot", buildStatStrip(cur, null, base));
      return;
    }

    /* 20) QUIEN GANA / PRONOSTICO / VEREDICTO / CONVENCEME / POR QUE / TRAMPA */
    if (/(quien gana|gana alguien|pronostico|veredicto|que pensas|que opinas|tu opinion|que ves|como la ves|mi pálpito|palpito|decime la posta|posta|analiza|resumen|recomend|elige|elegi|cual elegis|con cual te quedas|a quien ves)/.test(n)) {
      appendBotMsg("El veredicto", buildOpeningTake(cur), "is-hot", buildStatStrip(cur, null, base));
      return;
    }

    if (/(trampa|batacazo|sorpresa|riesgo|peligro|por que|xq\b|razon|argumento|convence|seguro|dudas|racha|mistica|camiseta|favorito|empate|empatar|empata)/.test(n)) {
      appendBotMsg("La posta del cruce", describeTrap(cur, base), "is-hot", buildStatStrip(cur, null, base));
      return;
    }

    /* 21) CHARLA DE FUTBOL GENERAL (DT, tactica, torneo, tabla, historia, copa, arbitros) */
    if (/(tactica|esquema|4-4-2|4-3-3|linea de 5|linea de 3|pelota parada|contraataque|posesion|presion|\bdt\b|tecnico|entrena|hincha|historia|torneo|liga|copa|descenso|promedio|playoff|puntos|tabla|campeon)/.test(n)) {
      appendBotMsg(
        "Charla de vestuario",
        "En la pizarra numérica de hoy no tengo cargado el planteo táctico exacto ni la tabla histórica al minuto, pero fijate lo que dicen los goles proyectados (**" + fmtNum(cur.lamH) + " - " + fmtNum(cur.lamV) + "**): " +
        ((cur.lamH + cur.lamV) < 2.1 ? "huele a bloque bajo, mucha fricción y pelota parada clave." : "sugiere espacios para transiciones y duelos mano a mano en los costados.") +
        "\nSi querés probar un cambio de libreto, tirame *«partido trabado»*, *«palo y palo»* o *«suplentes»*.",
        ""
      );
      return;
    }

    /* 22) ELOGIOS, RISAS, GRACIAS Y OK */
    if (/(gracias|genio|crack|capo|idolo|maestro|fenomeno|te banca|bien ahi|piola|joya|buenisimo|excelente|perfecto|me encanto|tremendo|zarpado|jaja|jeje|xd|dale|listo|ok\b|de una|claro|tal cual|tiene sentido|tenes razon|posta\b|good|nice)/.test(n)) {
      appendBotMsg(
        "De diez",
        pickFresh("thanks", [
          "¡De una! Para eso estamos en la tribuna. Si querés dar vuelta el cruce, tirame *«neutral»*, *«roja»*, *«suplentes»* o *«¿si mete el primero " + fav.dogName + "?»*.",
          "Se agradece la buena onda. Igual no te confíes solo en mí: usá los datos para afilar tu ojo futbolero. ¿Algún otro escenario para probar en **" + base.shortL + " vs " + base.shortV + "**?",
          "¡Impecable! Acá quedo al pie del cañón con los fierros calientes."
        ]),
        ""
      );
      return;
    }

    /* 23) SALUDOS Y DESPEDIDAS */
    if (/^(hola|buenas|buen dia|buenas tardes|buenas noches|che\b|que onda|como va|todo bien|como andas|ey\b|hey\b|eh\b|saludos|chau|nos vemos|hasta luego|me voy)/.test(n)) {
      if (/(chau|nos vemos|hasta luego|me voy)/.test(n)) {
        appendBotMsg("Nos vemos en la cancha", "¡Nos vemos! Cuando quieras recalcular otro cruce o apretar el botoncito de escenario, acá voy a estar.", "");
      } else {
        appendBotMsg(
          "¿Qué hacés?",
          "Acá estamos analizando **" + base.shortL + " vs " + base.shortV + "**. Preguntame lo que quieras: quién gana, arco en cero, doble oportunidad, si mete el primero alguno, qué pasa en neutral, si rotan, o si hay alguna trampa escondida.",
          ""
        );
      }
      return;
    }

    /* 24) CATCH-ALL INTELIGENTE (nunca se queda mudo ni tira "no agarré esa") */
    var isQ = rawText.indexOf("?") !== -1 || /^(que|quien|cual|como|cuando|donde|cuanto|cuantos|por que|xq|sera|puede|habra|tiene|hay|da|sale|es)\b/.test(n);
    var topScore = cur.scores[0];
    var scStr = topScore ? ("**" + topScore.h + "-" + topScore.v + "** (" + pct1(topScore.p) + ")") : "marcador corto";

    if (isQ) {
      appendBotMsg(
        "Lectura rápida",
        pickFresh("catch_q", [
          "Esa pregunta puntual se sale un poco de los fierros que tengo en pantalla (solo veo goles y probabilidades de **" + base.shortL + " vs " + base.shortV + "**). Lo que sí te puedo asegurar con números: **" + fav.name + "** lidera (**" + pct1(fav.p) + "**), empate **" + pct1(cur.pD) + "** y el resultado más probable es " + scStr + ".",
          "No tengo información externa para responder eso exacto sin inventar, pero traducido a la cancha hoy manda **" + fav.name + "** (**" + pct1(fav.p) + "**) con **" + fmtNum(cur.lamH) + " - " + fmtNum(cur.lamV) + "** goles esperados. ¿Querés que probemos un escenario como *«si mete el primero»* o *«suplentes»*?"
        ]),
        "",
        buildStatStrip(cur, null, base)
      );
    } else {
      appendBotMsg(
        "Te sigo el hilo",
        pickFresh("catch_s", [
          "Buen punto para discutirlo en la previa. Si miramos los números fríos de **" + base.shortL + " vs " + base.shortV + "**, hoy la balanza está en **" + pct1(cur.pH) + " / " + pct1(cur.pD) + " / " + pct1(cur.pA) + "** con " + scStr + " arriba. Tirame *«suplentes»*, *«roja»*, *«trabado»* o preguntame por un club puntual.",
          "Interesante mirada, eh. Para llevarla al pizarrón decime qué efecto creés que tiene en la cancha (por ejemplo: *«partido trabado»*, *«empuje " + fav.dogName + "»* o *«¿si arranca ganando " + fav.dogName + "?»*) y te muestro cómo se mueve cada porcentaje."
        ]),
        ""
      );
    }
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
          '<button type="button" class="dtt-chip" data-q="¿Quién gana?">¿Quién gana?</button>' +
          '<button type="button" class="dtt-chip" data-q="¿Dónde está la trampa?">¿Trampa?</button>' +
          '<button type="button" class="dtt-chip" data-q="¿Si mete el primero la visita?">1-0 visita</button>' +
          '<button type="button" class="dtt-chip" data-q="¿Y en cancha neutral?">Neutral</button>' +
          '<button type="button" class="dtt-chip" data-q="Arco en cero y ambos anotan">Arco en 0</button>' +
          '<button type="button" class="dtt-chip" data-q="¿Y si meten suplentes?">Suplentes</button>' +
          '<button type="button" class="dtt-chip" data-q="¿Si es un partido trabado?">Trabado</button>' +
          '<button type="button" class="dtt-chip" data-q="¿Hay chances de goleada?">¿Goleada?</button>' +
          '<button type="button" class="dtt-chip" data-q="Marcadores exactos">Marcadores</button>' +
          '<button type="button" class="dtt-chip" data-q="¿Y si hay penales?">Penales</button>' +
          '<button type="button" class="dtt-chip" data-q="¿Es fija para apostar?">¿Es fija?</button>' +
        '</div>' +
        '<form class="dtt-form" id="dtt-form" autocomplete="off">' +
          '<input type="text" class="dtt-input" id="dtt-input" placeholder="Preguntale lo que quieras al DT..." maxlength="240" aria-label="Pregunta para el DT" />' +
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
