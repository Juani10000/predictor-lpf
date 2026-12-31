/* === LA POSTA DATA BRIDGE: lectura directa de JSON del modelo V5 === */
(function () {
  "use strict";

  var CACHE_KEY = "lp_data_cache_v1";
  var MAX_K = 9;

  var store = {
    loading: false,
    loaded: false,
    failed: false,
    datos: null,
    pred: null,
    eff: null,
    equiposById: {},
    activos: [],
    aliasList: []
  };

  function norm(str) {
    return String(str || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/['’]+/g, "")
      .replace(/[¿?¡!.,;:()"\[\]\-–—/]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function fmtDec(v, d) {
    var dec = typeof d === "number" ? d : 1;
    var n = Number(v);
    if (!isFinite(n)) return "-";
    return n.toFixed(dec).replace(".", ",");
  }

  function fmtPct01(v) {
    var n = Number(v);
    if (!isFinite(n)) return "-";
    return Math.round(n * 100) + "%";
  }

  function fmtFechaAR(iso) {
    var m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return String(iso || "");
    return m[3] + "/" + m[2] + "/" + m[1];
  }

  function numOrNull() {
    for (var i = 0; i < arguments.length; i++) {
      var v = arguments[i];
      if (v === null || v === undefined || v === "") continue;
      var n = Number(v);
      if (isFinite(n)) return n;
    }
    return null;
  }

  /* ----------------------------------------------------------------
     ALIAS Y DESAMBIGUACION DE CLUBES (45 clubes, sin colisiones)
     ---------------------------------------------------------------- */
  var EXTRA_ALIASES = {
    "boca juniors": ["boca", "xeneize", "azul y oro", "bombonera", "cabj"],
    "river plate": ["river", "millo", "millonario", "monumental", "carp"],
    "independiente": ["independiente", "rojo", "diablo", "cai"],
    "ind rivadavia": ["independiente rivadavia", "ind rivadavia", "lepra mendocina", "azul del parque", "csir"],
    "racing club": ["racing", "academia", "acade", "cilindro"],
    "san lorenzo": ["san lorenzo", "san lorenzo de almagro", "cuervo", "ciclon", "boedo", "casla"],
    "estudiantes l p": ["estudiantes lp", "estudiantes l p", "estudiantes de la plata", "estudiantes la plata", "pincha", "pincharrata", "edlp", "estudiantes"],
    "estudiantes rio cuarto": ["estudiantes rio cuarto", "estudiantes de rio cuarto", "estudiantes rc", "estudiantes r c", "leon del imperio", "aae"],
    "gimnasia l p": ["gimnasia lp", "gimnasia l p", "gimnasia la plata", "gimnasia y esgrima la plata", "lobo", "tripero", "gelp", "gimnasia"],
    "gimnasia mendoza": ["gimnasia mendoza", "gimnasia de mendoza", "gimnasia y esgrima mendoza", "lobo mendocino"],
    "huracan": ["huracan", "globo", "quemero", "duco"],
    "velez sarsfield": ["velez", "velez sarsfield", "fortin", "fortinero", "liniers"],
    "rosario central": ["rosario central", "central", "canalla", "arroyito", "carc"],
    "central cordoba": ["central cordoba", "central cordoba de santiago", "central cordoba sde", "ferroviario"],
    "newells old boys": ["newells", "newells old boys", "newell", "nob", "lepra", "leproso"],
    "lanus": ["lanus", "granate"],
    "banfield": ["banfield", "taladro"],
    "argentinos jrs": ["argentinos", "argentinos jrs", "argentinos juniors", "bicho", "paternal", "aaaj"],
    "defensa y justicia": ["defensa y justicia", "def y justicia", "halcon", "dyj", "varela"],
    "talleres cordoba": ["talleres", "talleres cordoba", "talleres de cordoba", "albiazul"],
    "belgrano": ["belgrano", "pirata", "alberdi", "cab"],
    "union de santa fe": ["union", "union de santa fe", "union santa fe", "tatengue"],
    "colon santa fe": ["colon", "colon santa fe", "colon de santa fe", "sabalero"],
    "tigre": ["tigre", "matador de victoria"],
    "platense": ["platense", "club atletico platense", "calamar"],
    "aldosivi": ["aldosivi", "tiburon"],
    "godoy cruz": ["godoy cruz", "tomba", "bodeguero"],
    "atl tucuman": ["atletico tucuman", "atl tucuman", "decano", "tucuman"],
    "instituto": ["instituto", "instituto cordoba", "gloria", "alta cordoba", "iacc"],
    "sarmiento junin": ["sarmiento", "sarmiento junin", "sarmiento de junin", "junin"],
    "barracas central": ["barracas", "barracas central"],
    "dep riestra": ["riestra", "dep riestra", "deportivo riestra", "malevo"],
    "quilmes": ["quilmes", "cervecero", "qac"],
    "san martin s j": ["san martin san juan", "san martin sj", "san martin s j", "verdinegro"],
    "san martin t": ["san martin tucuman", "san martin de tucuman", "san martin t", "santo tucumano", "ciruja"],
    "arsenal sarandi": ["arsenal", "arsenal sarandi", "viaducto"],
    "patronato": ["patronato", "patron"],
    "atl rafaela": ["rafaela", "atletico rafaela", "atl rafaela"],
    "chacarita juniors": ["chacarita", "chaca", "funebrero"],
    "all boys": ["all boys", "albo"],
    "nueva chicago": ["nueva chicago", "chicago", "torito"],
    "temperley": ["temperley", "gasolero"],
    "olimpo bahia blanca": ["olimpo", "aurinegro"],
    "deportivo madryn": ["deportivo madryn", "dep madryn", "madryn"],
    "crucero del norte": ["crucero del norte", "crucero", "colectivero"]
  };

  function indexEquipos(dw) {
    store.equiposById = {};
    store.activos = [];
    store.aliasList = [];
    if (!dw || !Array.isArray(dw.equipos)) return;

    var seenAlias = {};
    function pushAlias(eq, raw) {
      var a = norm(raw);
      if (!a || a.length < 3) return;
      var k = a + "||" + eq.id;
      if (seenAlias[k]) return;
      seenAlias[k] = true;
      store.aliasList.push({ eq: eq, alias: a, len: a.length });
    }

    for (var i = 0; i < dw.equipos.length; i++) {
      var eq = dw.equipos[i];
      store.equiposById[eq.id] = eq;
      if (eq.activo) store.activos.push(eq);

      var nName = norm(eq.nombre);
      pushAlias(eq, nName);
      if (eq.slug) pushAlias(eq, String(eq.slug).replace(/-/g, " "));
      var extras = EXTRA_ALIASES[nName];
      if (extras) {
        for (var j = 0; j < extras.length; j++) pushAlias(eq, extras[j]);
      }
      // Si el nombre tiene "y justicia" agregar solo "defensa y justicia" (no "defensa" suelto)
    }

    // Alias mas largos primero para que "estudiantes rio cuarto" gane sobre "estudiantes", etc.
    store.aliasList.sort(function (a, b) {
      return b.len - a.len;
    });
  }

  function findClubByName(rawName) {
    if (!store.datos || !rawName) return null;
    var n = norm(rawName);
    var hits = findClubsInText(n);
    if (hits.length) return hits[0];
    var eqs = store.datos.equipos || [];
    for (var i = 0; i < eqs.length; i++) {
      if (norm(eqs[i].nombre) === n) return eqs[i];
    }
    return null;
  }

  function findClubsInText(nText) {
    if (!store.aliasList.length) return [];
    var padded = " " + nText + " ";
    var usedSpans = [];
    var foundById = {};
    var results = [];

    function overlaps(start, end) {
      for (var s = 0; s < usedSpans.length; s++) {
        if (start < usedSpans[s][1] && end > usedSpans[s][0]) return true;
      }
      return false;
    }

    for (var i = 0; i < store.aliasList.length; i++) {
      var item = store.aliasList[i];
      var needle = " " + item.alias + " ";
      var idx = padded.indexOf(needle);
      while (idx !== -1) {
        var st = idx + 1;
        var en = st + item.alias.length;
        if (!overlaps(st, en)) {
          usedSpans.push([st, en]);
          if (!foundById[item.eq.id]) {
            foundById[item.eq.id] = true;
            results.push({ eq: item.eq, pos: st });
          }
          break;
        }
        idx = padded.indexOf(needle, idx + 1);
      }
    }

    // Permitir "defensa" suelto solo en contexto de partido (vs / contra / frente / ante)
    if (/(?:^|\s)(?:vs|contra|ante|frente)\s+defensa(?:\s|$)|(?:^|\s)defensa\s+(?:vs|contra|ante|frente)(?:\s|$)/.test(nText)) {
      var dyj = null;
      var eqs = store.datos.equipos || [];
      for (var d = 0; d < eqs.length; d++) {
        if (norm(eqs[d].nombre) === "defensa y justicia") { dyj = eqs[d]; break; }
      }
      if (dyj && !foundById[dyj.id]) {
        var posD = padded.indexOf(" defensa ");
        results.push({ eq: dyj, pos: posD >= 0 ? posD : 999 });
      }
    }

    results.sort(function (a, b) { return a.pos - b.pos; });
    return results.map(function (r) { return r.eq; });
  }

  /* ----------------------------------------------------------------
     CARGA Y CACHE OFFLINE (localStorage)
     ---------------------------------------------------------------- */
  function saveCache() {
    try {
      var payload = {
        ts: Date.now(),
        datos: store.datos,
        pred: store.pred,
        eff: store.eff
      };
      localStorage.setItem(CACHE_KEY, JSON.stringify(payload));
    } catch (e) {
      // Si localStorage esta lleno, guardar sin partidos_compactos
      try {
        if (store.datos) {
          var slim = {};
          for (var k in store.datos) {
            if (k !== "partidos_compactos") slim[k] = store.datos[k];
          }
          localStorage.setItem(CACHE_KEY, JSON.stringify({
            ts: Date.now(),
            datos: slim,
            pred: store.pred,
            eff: store.eff
          }));
        }
      } catch (_ignore) {}
    }
  }

  function loadCache() {
    try {
      var raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return false;
      var parsed = JSON.parse(raw);
      if (!parsed || !parsed.datos) return false;
      store.datos = parsed.datos;
      store.pred = parsed.pred || null;
      store.eff = parsed.eff || null;
      indexEquipos(store.datos);
      store.loaded = true;
      return true;
    } catch (e) {
      return false;
    }
  }

  function fetchJson(url) {
    return fetch(url, { cache: "no-store" }).then(function (r) {
      if (!r.ok) return null;
      return r.json();
    }).catch(function () { return null; });
  }

  function ensureLoaded(onReady) {
    if (store.loaded) {
      if (typeof onReady === "function") onReady(store.datos);
      return;
    }
    if (store.loading) return;
    store.loading = true;

    Promise.all([
      fetchJson("./datos_web.json"),
      fetchJson("./predicciones.json"),
      fetchJson("./efectividad.json")
    ]).then(function (res) {
      store.loading = false;
      var dw = res[0];
      var pr = res[1];
      var ef = res[2];

      if (dw) {
        store.datos = dw;
        store.pred = pr;
        store.eff = ef;
        indexEquipos(dw);
        store.loaded = true;
        store.failed = false;
        saveCache();
        if (typeof onReady === "function") onReady(dw);
        return;
      }

      if (loadCache()) {
        if (pr) store.pred = pr;
        if (ef) store.eff = ef;
        if (typeof onReady === "function") onReady(store.datos);
        return;
      }

      store.failed = true;
    }).catch(function () {
      store.loading = false;
      if (!loadCache()) store.failed = true;
      else if (typeof onReady === "function") onReady(store.datos);
    });
  }

  function readyOrKick() {
    if (store.loaded && store.datos) return true;
    ensureLoaded();
    return false;
  }

  /* ----------------------------------------------------------------
     CALCULOS: DIXON-COLES + H2H DESDE partidos_compactos
     ---------------------------------------------------------------- */
  function poissonPmf(lam) {
    var pmf = new Array(MAX_K + 1);
    pmf[0] = Math.exp(-lam);
    for (var k = 1; k <= MAX_K; k++) {
      pmf[k] = (pmf[k - 1] * lam) / k;
    }
    return pmf;
  }

  function computeDixonColes(home, away) {
    var m = (store.datos && store.datos.modelo) || {};
    var promL = Number(m.prom_l_dc || m.prom_l || 1.18);
    var promV = Number(m.prom_v_dc || m.prom_v || 0.91);
    var rho = typeof m.rho_dc === "number" ? m.rho_dc : -0.09;

    var atkH = typeof home.atk_dc === "number" ? home.atk_dc : Number(home.atk || 0);
    var defH = typeof home.def_dc === "number" ? home.def_dc : Number(home.def || 0);
    var atkA = typeof away.atk_dc === "number" ? away.atk_dc : Number(away.atk || 0);
    var defA = typeof away.def_dc === "number" ? away.def_dc : Number(away.def || 0);

    var lamL = Math.max(0.15, Math.min(4.5, promL * Math.exp(atkH + defA)));
    var lamV = Math.max(0.15, Math.min(4.5, promV * Math.exp(atkA + defH)));

    var pL = poissonPmf(lamL);
    var pV = poissonPmf(lamV);
    var probL = 0, probE = 0, probV = 0, total = 0;
    var scores = [];

    for (var i = 0; i <= MAX_K; i++) {
      for (var j = 0; j <= MAX_K; j++) {
        var tau = 1.0;
        if (i === 0 && j === 0) tau = 1 - lamL * lamV * rho;
        else if (i === 0 && j === 1) tau = 1 + lamL * rho;
        else if (i === 1 && j === 0) tau = 1 + lamV * rho;
        else if (i === 1 && j === 1) tau = 1 - rho;
        if (tau < 0) tau = 0;
        var p = pL[i] * pV[j] * tau;
        total += p;
        scores.push({ h: i, v: j, p: p });
        if (i > j) probL += p;
        else if (i === j) probE += p;
        else probV += p;
      }
    }

    if (total > 0) {
      probL /= total;
      probE /= total;
      probV /= total;
      for (var s = 0; s < scores.length; s++) scores[s].p /= total;
    }
    scores.sort(function (a, b) { return b.p - a.p; });

    return {
      lamL: lamL,
      lamV: lamV,
      pL: probL,
      pE: probE,
      pV: probV,
      rho: rho,
      scores: scores
    };
  }

  function extractPredMatch(m) {
    if (!m || typeof m !== "object") return null;
    var local = m.local || m.equipo_local || m.home || "";
    var visita = m.visitante || m.equipo_visitante || m.away || "";
    var fecha = m.fecha || m.date || "";
    var pL = numOrNull(m.p_local, m.p_l, m.prob_local, m.prob_l, m.probs && m.probs.local);
    var pE = numOrNull(m.p_empate, m.p_e, m.prob_empate, m.prob_e, m.probs && m.probs.empate);
    var pV = numOrNull(m.p_visitante, m.p_v, m.prob_visitante, m.prob_v, m.probs && m.probs.visitante);
    if (pL !== null && pL > 1.5) pL /= 100;
    if (pE !== null && pE > 1.5) pE /= 100;
    if (pV !== null && pV > 1.5) pV /= 100;
    return {
      fecha: fecha,
      local: local,
      visita: visita,
      pL: pL,
      pE: pE,
      pV: pV,
      lamL: numOrNull(m.lambda_l, m.lam_l, m.xg_l, m.goles_esperados_l),
      lamV: numOrNull(m.lambda_v, m.lam_v, m.xg_v, m.goles_esperados_v)
    };
  }

  function findPrecomputedMatch(home, away) {
    if (!store.pred || !Array.isArray(store.pred.partidos) || !store.pred.partidos.length) return null;
    for (var i = 0; i < store.pred.partidos.length; i++) {
      var pm = extractPredMatch(store.pred.partidos[i]);
      if (!pm) continue;
      if (norm(pm.local) === norm(home.nombre) && norm(pm.visita) === norm(away.nombre)) return pm;
    }
    return null;
  }

  function getH2H(eqA, eqB) {
    var pc = (store.datos && store.datos.partidos_compactos) || [];
    var rows = [];
    var gA = 0, emp = 0, gB = 0, gfA = 0, gfB = 0;
    for (var i = 0; i < pc.length; i++) {
      var r = pc[i];
      if (!r || r.length < 5) continue;
      var fecha = r[0], lid = r[1], vid = r[2], gl = r[3], gv = r[4];
      var match = null;
      if (lid === eqA.id && vid === eqB.id) {
        match = { fecha: fecha, local: eqA.nombre, visita: eqB.nombre, gl: gl, gv: gv, aGl: gl, aGv: gv };
      } else if (lid === eqB.id && vid === eqA.id) {
        match = { fecha: fecha, local: eqB.nombre, visita: eqA.nombre, gl: gl, gv: gv, aGl: gv, aGv: gl };
      }
      if (!match) continue;
      rows.push(match);
      gfA += match.aGl;
      gfB += match.aGv;
      if (match.aGl > match.aGv) gA++;
      else if (match.aGl === match.aGv) emp++;
      else gB++;
    }
    rows.sort(function (a, b) { return String(b.fecha).localeCompare(String(a.fecha)); });
    return {
      pj: rows.length,
      gA: gA,
      emp: emp,
      gB: gB,
      gfA: gfA,
      gfB: gfB,
      ultimos: rows.slice(0, 5)
    };
  }

  function getRank(eq, pool, getter, desc) {
    var arr = pool.slice().sort(function (a, b) {
      return desc ? (getter(b) - getter(a)) : (getter(a) - getter(b));
    });
    for (var i = 0; i < arr.length; i++) {
      if (arr[i].id === eq.id) return { pos: i + 1, total: arr.length };
    }
    return { pos: 0, total: arr.length };
  }

  /* ----------------------------------------------------------------
     RESPUESTAS DESDE JSON REAL
     ---------------------------------------------------------------- */
  function answerMatchup(home, away, qNorm, helpers) {
    var h2h = getH2H(home, away);
    var pideH2H = /(historial|h2h|cara a cara|enfrentamiento|antecedente|cuantas veces|ultimos cruces|paternidad)/.test(qNorm);

    if (pideH2H) {
      if (!h2h.pj) {
        helpers.appendBotMsg(
          "Historial directo",
          "En la base desde **" + fmtFechaAR(store.datos.fecha_inicio) + "** no hay cruces registrados entre **" + home.nombre + "** y **" + away.nombre + "**.",
          ""
        );
        return true;
      }
      var listItems = h2h.ultimos.map(function (m) {
        return {
          pos: fmtFechaAR(m.fecha).slice(0, 5),
          name: helpers.shortName(m.local) + " " + m.gl + "-" + m.gv + " " + helpers.shortName(m.visita),
          val: m.fecha.slice(0, 4)
        };
      });
      helpers.appendBotMsg(
        "Historial · " + h2h.pj + " partidos",
        "Desde **" + fmtFechaAR(store.datos.fecha_inicio) + "** hasta **" + fmtFechaAR(store.datos.datos_hasta) + "**:\n" +
        "• **" + home.nombre + ":** " + h2h.gA + " ganados (" + h2h.gfA + " goles)\n" +
        "• **Empates:** " + h2h.emp + "\n" +
        "• **" + away.nombre + ":** " + h2h.gB + " ganados (" + h2h.gfB + " goles)\n" +
        "Últimos " + h2h.ultimos.length + " cruces:",
        "is-hot",
        helpers.buildRankListHtml(listItems),
        [{ label: "Ver pronóstico", query: home.nombre + " vs " + away.nombre }, { label: "Ir a Simulador", jump: "partido" }]
      );
      return true;
    }

    var pre = findPrecomputedMatch(home, away);
    var dc = computeDixonColes(home, away);
    var topSc = dc.scores.slice(0, 4).map(function (s) {
      return "**" + s.h + "-" + s.v + "** (" + fmtPct01(s.p) + ")";
    }).join(" · ");

    var h2hLine = h2h.pj
      ? "\n• **Historial (" + h2h.pj + " PJ):** " + h2h.gA + "G · " + h2h.emp + "E · " + h2h.gB + "P."
      : "";
    var eloDiff = Number(home.elo || 1500) - Number(away.elo || 1500);
    var eloStr = (eloDiff >= 0 ? "+" : "") + fmtDec(eloDiff, 0) + " pts Elo";

    var lines;
    var tag;
    if (pre && pre.pL !== null && pre.pE !== null && pre.pV !== null) {
      tag = "Pronóstico V5 oficial";
      lines =
        "**" + home.nombre + "** (L) vs **" + away.nombre + "** (V)" +
        (pre.fecha ? " — " + fmtFechaAR(pre.fecha) : "") + "\n" +
        "• **1X2 V5:** " + fmtPct01(pre.pL) + " / " + fmtPct01(pre.pE) + " / " + fmtPct01(pre.pV) + "\n" +
        (pre.lamL !== null && pre.lamV !== null
          ? "• **Goles esperados:** " + fmtDec(pre.lamL, 2) + " - " + fmtDec(pre.lamV, 2) + "\n"
          : "") +
        "• **Elo local vs visita:** " + eloStr + h2hLine;
    } else {
      tag = "Cruce rápido · Dixon-Coles";
      lines =
        "**" + home.nombre + "** (L) vs **" + away.nombre + "** (V)\n" +
        "• **1X2 (DC):** **" + fmtPct01(dc.pL) + "** local / **" + fmtPct01(dc.pE) + "** empate / **" + fmtPct01(dc.pV) + "** visita\n" +
        "• **Goles esperados:** " + fmtDec(dc.lamL, 2) + " - " + fmtDec(dc.lamV, 2) + " (ρ=" + fmtDec(dc.rho, 2) + ")\n" +
        "• **Marcadores top:** " + topSc + "\n" +
        "• **Brecha Elo:** " + eloStr + " (datos al " + fmtFechaAR(store.datos.datos_hasta) + ")" + h2hLine +
        "\n*Nota: estimación de la rama Dixon-Coles; en **Simulador** corre la mezcla V5 completa (descanso, viaje, momentum y congestión).*";
    }

    var acts = [{ label: "Ir a Simulador", jump: "partido" }];
    if (h2h.pj) acts.push({ label: "Ver historial", query: "historial " + home.nombre + " vs " + away.nombre });

    helpers.appendBotMsg(tag, lines, "is-hot", "", acts);
    return true;
  }

  function answerTablas(qNorm, helpers) {
    if (!readyOrKick()) return false;
    var eqsAll = store.datos.equipos || [];
    var usaTodos = /(historico|todos|45|descendid|inactiv)/.test(qNorm);
    var pool = usaTodos ? eqsAll : (store.activos.length ? store.activos : eqsAll);
    if (!pool.length) return false;

    var pidePeor = /(peor|ultimo|abajo|mas floj|bajo|cola)/.test(qNorm);
    var topN = /\b10\b|diez/.test(qNorm) ? 10 : 5;
    var metric = "elo";
    var title = "Ranking Elo";
    var getter = function (e) { return Number(e.elo || 0); };
    var desc = !pidePeor;
    var fmtVal = function (e) { return fmtDec(e.elo, 0); };

    if (/defens|recibe|concede|valla/.test(qNorm)) {
      metric = "def";
      title = pidePeor ? "Defensas más vulnerables (DC)" : "Mejores defensas (Dixon-Coles)";
      getter = function (e) { return typeof e.def_dc === "number" ? e.def_dc : Number(e.def || 0); };
      desc = pidePeor; // def_dc mas negativo = mejor defensa
      fmtVal = function (e) { return fmtDec(e.ga_prom, 2) + " GC/PJ"; };
    } else if (/ataq|ofensiv|goleador|hace mas goles|mas goles a favor/.test(qNorm)) {
      metric = "atk";
      title = pidePeor ? "Ataques con menos gol (DC)" : "Mejores ataques (Dixon-Coles)";
      getter = function (e) { return typeof e.atk_dc === "number" ? e.atk_dc : Number(e.atk || 0); };
      desc = !pidePeor;
      fmtVal = function (e) { return fmtDec(e.gf_prom, 2) + " GF/PJ"; };
    } else if (/(goles en contra|gc\b|le hacen mas)/.test(qNorm)) {
      metric = "ga";
      title = pidePeor ? "Más goles en contra/PJ" : "Menos goles en contra/PJ";
      getter = function (e) { return Number(e.ga_prom || 0); };
      desc = pidePeor;
      fmtVal = function (e) { return fmtDec(e.ga_prom, 2); };
    } else if (/(goles a favor|gf\b|promedio de gol)/.test(qNorm)) {
      metric = "gf";
      title = pidePeor ? "Menos goles a favor/PJ" : "Más goles a favor/PJ";
      getter = function (e) { return Number(e.gf_prom || 0); };
      desc = !pidePeor;
      fmtVal = function (e) { return fmtDec(e.gf_prom, 2); };
    } else if (/(racha|forma|momento|viene mejor|viene peor|ema)/.test(qNorm)) {
      metric = "ema";
      title = pidePeor ? "Peor forma reciente (EMA pts)" : "Mejor forma reciente (EMA pts)";
      getter = function (e) { return Number(e.ema_pts || 0); };
      desc = !pidePeor;
      fmtVal = function (e) { return fmtDec(e.ema_pts, 2) + " pts"; };
    } else if (/(mas partidos|pj\b|jugados)/.test(qNorm)) {
      metric = "pj";
      title = "Más partidos en la base";
      getter = function (e) { return Number(e.pj || 0); };
      desc = !pidePeor;
      fmtVal = function (e) { return (e.pj || 0) + " PJ"; };
    } else if (pidePeor) {
      title = "Elo más bajo";
    }

    var sorted = pool.slice().sort(function (a, b) {
      return desc ? (getter(b) - getter(a)) : (getter(a) - getter(b));
    }).slice(0, topN);

    var items = sorted.map(function (e, i) {
      return { pos: (i + 1) + ".", name: e.nombre, val: fmtVal(e) };
    });

    var scopeTxt = usaTodos ? ("los " + pool.length + " clubes históricos") : ("los " + pool.length + " clubes activos");
    helpers.appendBotMsg(
      title,
      "Top " + topN + " entre **" + scopeTxt + "** (datos al **" + fmtFechaAR(store.datos.datos_hasta) + "**)" +
      (metric === "def" ? " — *ordenado por rating defensivo DC (más sólido primero)*:" :
       metric === "atk" ? " — *ordenado por rating ofensivo DC (más potente primero)*:" : ":"),
      "is-hot",
      helpers.buildRankListHtml(items),
      [{ label: "Ver Tablas", jump: "tablas" }, { label: "Mejor defensa", query: "mejores defensas" }]
    );
    return true;
  }

  function answerAciertos(qNorm, helpers) {
    if (!store.eff) {
      readyOrKick();
      return false;
    }
    var ef = store.eff;
    var r = ef.resumen || {};

    // Filtro por anio puntual
    var mYear = qNorm.match(/\b(201[4-9]|202[0-6])\b/);
    if (mYear && Array.isArray(ef.por_anio)) {
      var yr = Number(mYear[1]);
      var yrRow = null;
      for (var i = 0; i < ef.por_anio.length; i++) {
        if (Number(ef.por_anio[i].anio) === yr) { yrRow = ef.por_anio[i]; break; }
      }
      if (yrRow) {
        helpers.appendBotMsg(
          "Efectividad " + yr,
          "En **" + yr + "** se evaluaron **" + yrRow.partidos + " partidos** sin fuga de datos:\n" +
          "• **Acierto 1X2:** **" + fmtDec(yrRow.acc_pct, 1) + "%**\n" +
          "• **LogLoss:** " + fmtDec(yrRow.ll_v3, 4) + " *(baseline: " + fmtDec(yrRow.ll_base, 4) + ")*\n" +
          "• **RPS:** " + fmtDec(yrRow.rps_v3, 4),
          "is-hot",
          "",
          [{ label: "Ver Aciertos", jump: "aciertos" }]
        );
        return true;
      }
    }

    if (/por ano|por anio|evolucion|histor/.test(qNorm) && Array.isArray(ef.por_anio)) {
      var rowsY = ef.por_anio.slice(-6).map(function (y) {
        return { pos: String(y.anio), name: y.partidos + " PJ · LL " + fmtDec(y.ll_v3, 3), val: fmtDec(y.acc_pct, 1) + "%" };
      });
      helpers.appendBotMsg(
        "Acierto por año",
        "Últimos " + rowsY.length + " años evaluados sin fuga de datos:",
        "is-hot",
        helpers.buildRankListHtml(rowsY),
        [{ label: "Ver Aciertos", jump: "aciertos" }]
      );
      return true;
    }

    if (/confianz|segur|60|alta/.test(qNorm) && Array.isArray(ef.por_confianza)) {
      var rowsC = ef.por_confianza.map(function (c, i) {
        return { pos: (i + 1) + ".", name: c.rango + " (" + c.partidos + " PJ)", val: fmtDec(c.acc_pct, 1) + "%" };
      });
      helpers.appendBotMsg(
        "Acierto por confianza",
        "Desempeño real según la probabilidad asignada al favorito (**" + ef.total_evaluados + " PJ** evaluados):",
        "is-hot",
        helpers.buildRankListHtml(rowsC),
        [{ label: "Ver Aciertos", jump: "aciertos" }]
      );
      return true;
    }

    if (/ultimos evaluados|ultima evaluacion|ultimos aciertos/.test(qNorm) && Array.isArray(ef.ultimos_evaluados)) {
      var ult = ef.ultimos_evaluados.slice(0, 6).map(function (u) {
        var realRes = u.gl > u.gv ? "L" : (u.gl === u.gv ? "E" : "V");
        var maxP = Math.max(u.p_l || 0, u.p_e || 0, u.p_v || 0);
        var predRes = (u.p_l === maxP) ? "L" : (u.p_e === maxP ? "E" : "V");
        var ok = predRes === realRes ? "✓" : "✕";
        return {
          pos: ok,
          name: helpers.shortName(u.local) + " " + u.gl + "-" + u.gv + " " + helpers.shortName(u.visitante),
          val: Math.round(maxP * 100) + "% " + predRes
        };
      });
      helpers.appendBotMsg(
        "Últimos evaluados",
        "Predicción previa vs marcador real (al **" + fmtFechaAR(ef.datos_hasta) + "**):",
        "is-hot",
        helpers.buildRankListHtml(ult),
        [{ label: "Ver Aciertos", jump: "aciertos" }]
      );
      return true;
    }

    var r20 = r.racha_20 ? (r.racha_20.aciertos + "/" + r.racha_20.total + " (" + fmtDec(r.racha_20.pct, 0) + "%)") : "-";
    var r50 = r.racha_50 ? (r.racha_50.aciertos + "/" + r.racha_50.total + " (" + fmtDec(r.racha_50.pct, 0) + "%)") : "-";
    var r100 = r.racha_100 ? (r.racha_100.aciertos + "/" + r.racha_100.total + " (" + fmtDec(r.racha_100.pct, 0) + "%)") : "-";

    helpers.appendBotMsg(
      "Efectividad real del modelo",
      "Evaluación fuera de muestra: **" + ef.total_evaluados + " partidos** (" + fmtFechaAR(ef.fecha_inicio_eval) + " al " + fmtFechaAR(ef.datos_hasta) + ").\n" +
      "• **Acierto 1X2:** **" + fmtDec(r.acc_1x2, 1) + "%** *(baseline: " + fmtDec(r.acc_baseline, 1) + "%)*\n" +
      "• **Doble oportunidad:** **" + fmtDec(r.acc_doble_op, 1) + "%**\n" +
      "• **Alta confianza:** **" + fmtDec(r.acc_alta_conf, 1) + "%** en " + r.n_alta_conf + " PJ\n" +
      "• **LogLoss:** " + fmtDec(r.logloss_v3, 4) + " *(DC: " + fmtDec(r.logloss_dc, 4) + " · base: " + fmtDec(r.logloss_baseline, 4) + ")*\n" +
      "• **RPS:** " + fmtDec(r.rps_v3, 4) + " *(base: " + fmtDec(r.rps_baseline, 4) + ")*\n" +
      "• **Rachas:** últ. 20 **" + r20 + "** · últ. 50 **" + r50 + "** · últ. 100 **" + r100 + "**",
      "is-hot",
      "",
      [
        { label: "Por confianza", query: "acierto por confianza" },
        { label: "Acierto 2026", query: "acierto 2026" },
        { label: "Ir a Aciertos", jump: "aciertos" }
      ]
    );
    return true;
  }

  function answerModelInfo(helpers) {
    if (!readyOrKick()) return false;
    var m = store.datos.modelo || {};
    var mt = store.datos.metricas || {};
    var imps = Array.isArray(m.importancias) ? m.importancias.slice(0, 8) : [];
    var items = imps.map(function (it, i) {
      return { pos: (i + 1) + ".", name: it.label || it.key, val: fmtDec(it.peso, 1) + "%" };
    });

    helpers.appendBotMsg(
      "Qué usa el modelo",
      "**" + (m.nombre || "Modelo V5") + "**\n" +
      "• **Mezcla:** " + fmtPct01(m.peso_rl || 0.55) + " Regresión Logística + " + fmtPct01(m.peso_dc || 0.45) + " Dixon-Coles" +
      (m.dc_usa_xg ? " *(calibrado con xG)*" : "") + "\n" +
      "• **Parámetro ρ:** " + fmtDec(m.rho_dc, 2) + " · **Ventaja local Elo:** +" + fmtDec(m.ventaja_local_elo, 0) + "\n" +
      "• **Test:** LogLoss **" + fmtDec(mt.logloss_test, 4) + "** *(base: " + fmtDec(mt.logloss_baseline, 4) + ")* · RPS **" + fmtDec(mt.rps_test, 4) + "**\n" +
      "• **Base:** " + (store.datos.total_partidos || 0) + " partidos hasta **" + fmtFechaAR(store.datos.datos_hasta) + "**.\n" +
      "Variables con más peso:",
      "is-hot",
      items.length ? helpers.buildRankListHtml(items) : "",
      [{ label: "Efectividad real", query: "resumen de aciertos" }]
    );
    return true;
  }

  function answerFecha(qNorm, helpers) {
    if (!readyOrKick()) return false;
    var pideUltimos = /(ultimo|jugaron|pasada|termino|reciente|resultado)/.test(qNorm);
    var pr = store.pred;
    var listaPred = (pr && Array.isArray(pr.partidos)) ? pr.partidos : [];

    if (!pideUltimos && listaPred.length > 0) {
      var items = listaPred.slice(0, 8).map(function (raw) {
        var pm = extractPredMatch(raw);
        if (!pm) return null;
        var probs = (pm.pL !== null && pm.pE !== null && pm.pV !== null)
          ? (Math.round(pm.pL * 100) + "/" + Math.round(pm.pE * 100) + "/" + Math.round(pm.pV * 100))
          : "vs";
        return {
          pos: pm.fecha ? fmtFechaAR(pm.fecha).slice(0, 5) : "•",
          name: helpers.shortName(pm.local) + " - " + helpers.shortName(pm.visita),
          val: probs
        };
      }).filter(Boolean);
      helpers.appendBotMsg(
        "Próximos partidos",
        "Hay **" + listaPred.length + " partidos** cargados en `predicciones.json` (1X2 local/empate/visita):",
        "is-hot",
        helpers.buildRankListHtml(items),
        [{ label: "Ir a Fecha", jump: "fecha" }]
      );
      return true;
    }

    var ult = (store.datos.ultimos_partidos || []).slice(0, 6);
    var ultItems = ult.map(function (m) {
      return {
        pos: fmtFechaAR(m.fecha).slice(0, 5),
        name: helpers.shortName(m.local) + " " + m.gl + "-" + m.gv + " " + helpers.shortName(m.visitante),
        val: m.fecha.slice(0, 4)
      };
    });

    var intro = pideUltimos
      ? "Últimos resultados cargados (hasta el **" + fmtFechaAR(store.datos.datos_hasta) + "**):"
      : "Todavía no hay próximos partidos publicados en `predicciones.json` (datos al **" + fmtFechaAR(store.datos.datos_hasta) + "**). Cuando se cargue el próximo fixture, aparece acá solo.\nMientras tanto, estos son los últimos resultados:";

    helpers.appendBotMsg(
      pideUltimos ? "Últimos resultados" : "Sin fecha próxima aún",
      intro,
      "",
      ultItems.length ? helpers.buildRankListHtml(ultItems) : "",
      [{ label: "Ranking Elo", query: "ranking elo" }, { label: "Ir a Tablas", jump: "tablas" }]
    );
    return true;
  }

  function answerClubProfile(nText, helpers) {
    if (!readyOrKick()) return false;
    var clubs = findClubsInText(nText);
    if (!clubs.length) return false;
    var eq = clubs[0];
    var pool = eq.activo && store.activos.length ? store.activos : (store.datos.equipos || []);

    var rkElo = getRank(eq, pool, function (e) { return Number(e.elo || 0); }, true);
    var rkAtk = getRank(eq, pool, function (e) { return typeof e.atk_dc === "number" ? e.atk_dc : Number(e.atk || 0); }, true);
    var rkDef = getRank(eq, pool, function (e) { return typeof e.def_dc === "number" ? e.def_dc : Number(e.def || 0); }, false);

    var estado = eq.activo ? ("Activo · #" + rkElo.pos + "/" + rkElo.total + " en Elo") : "Histórico (no activo en 1ra)";
    var body =
      "• **Estado:** " + estado + " (**" + fmtDec(eq.elo, 0) + "** Elo)\n" +
      "• **Ratings DC:** ataque **#" + rkAtk.pos + "** (" + fmtDec(eq.gf_prom, 2) + " GF/PJ) · defensa **#" + rkDef.pos + "** (" + fmtDec(eq.ga_prom, 2) + " GC/PJ)\n" +
      "• **Historial base:** " + (eq.pj || 0) + " PJ — " + (eq.g || 0) + "G · " + (eq.e || 0) + "E · " + (eq.p || 0) + "P\n" +
      "• **Forma reciente (EMA):** " + fmtDec(eq.ema_pts, 2) + " pts/PJ · DG " + (Number(eq.ema_dg || 0) >= 0 ? "+" : "") + fmtDec(eq.ema_dg, 2);

    // Sumar % del Torneo si el usuario ya corrio Simular Torneo en la pestana
    try {
      var tr = helpers.readTorneoFromDom ? helpers.readTorneoFromDom() : null;
      if (tr && tr.rows) {
        var nEq = norm(eq.nombre);
        for (var i = 0; i < tr.rows.length; i++) {
          var rowN = norm(tr.rows[i].name);
          if (rowN === nEq || rowN.indexOf(nEq) !== -1 || nEq.indexOf(rowN) !== -1) {
            if (tr.rows[i].mainPct !== null) {
              body += "\n• **En Torneo simulado:** **" + tr.rows[i].mainPct + "%**";
            }
            break;
          }
        }
      }
    } catch (_ignore) {}

    var ult5 = Array.isArray(eq.ultimos_5) ? eq.ultimos_5.slice(-5).reverse() : [];
    var items = ult5.map(function (u) {
      return {
        pos: u.r || "•",
        name: (u.c === "L" ? "vs " : "@ ") + helpers.shortName(u.rival) + " (" + u.m + ")",
        val: fmtFechaAR(u.f).slice(0, 5)
      };
    });

    helpers.appendBotMsg(
      "Ficha de " + eq.nombre,
      body + (items.length ? "\nÚltimos " + items.length + " partidos (al " + fmtFechaAR(eq.ultimo_partido || store.datos.datos_hasta) + "):" : ""),
      "is-hot",
      items.length ? helpers.buildRankListHtml(items) : "",
      [{ label: "Ir a Tablas", jump: "tablas" }, { label: "Ir a Simulador", jump: "partido" }]
    );
    return true;
  }

  /* ----------------------------------------------------------------
     ROUTER PRINCIPAL (intercepta solo consultas claras de datos reales)
     ---------------------------------------------------------------- */
  function tryDirectQuery(rawText, qNorm, ctx, helpers) {
    if (!qNorm) return false;
    // Dejar intactas navegacion, acciones rapidas, trivia, penales y modificadores de escenario
    if (/\b(ir a|llevame a|abri|abrir|copiar|reset|reinicia|limpia|borra|trivia|quiz|penales|tanda|lluvia|llueve|neutral|roja|expuls|arranca ganando|gol arriba|gol abajo|mas abierto|mas cerrado|lesion|baja)\b/.test(qNorm)) {
      return false;
    }
    if (/^(hola|buenas|buen dia|gracias|genio|crack|chau|nos vemos|jaja|jeje)\b/.test(qNorm)) {
      return false;
    }
    if (!readyOrKick()) return false;

    // 1) Cruce directo entre 2 clubes (o historial entre 2 clubes)
    var clubs = findClubsInText(qNorm);
    if (clubs.length >= 2) {
      return answerMatchup(clubs[0], clubs[1], qNorm, helpers);
    }

    // 2) Variables / pesos / arquitectura del modelo real
    if (/(variables del modelo|que pesa mas|pesos del modelo|importancias|que modelo usa|parametros del modelo|version del modelo|metricas del modelo|features del modelo)/.test(qNorm)) {
      return answerModelInfo(helpers);
    }

    // 3) Efectividad real del modelo (sin interferir con "que es log loss")
    var esDef = /^que es\b|^explica\b|^como se calcula\b|^definicion\b/.test(qNorm);
    if (!esDef && /(aciertos|efectividad|ultimos evaluados|alta confianza|por confianza|acierto por|racha de aciertos|como viene el modelo|acierto\s+20[12]\d|rendimiento\s+20[12]\d)/.test(qNorm)) {
      return answerAciertos(qNorm, helpers);
    }

    // 4) Rankings explicitos (mejores/peores defensas, ataques, elo, racha, goles)
    if (!esDef && clubs.length === 0 && /(mejor(?:es)?\s+defens|peor(?:es)?\s+defens|mejor(?:es)?\s+ataq|peor(?:es)?\s+ataq|ranking\s+elo|mejor(?:es)?\s+elo|peor(?:es)?\s+elo|top\s*(?:5|10)|mejor(?:es)?\s+racha|peor(?:es)?\s+racha|mejor\s+forma|peor\s+forma|mas goles a favor|menos goles en contra|mas goles en contra|menos goles a favor|mas partidos en la base|quien esta mejor|quien esta peor|mejor equipo|peor equipo)/.test(qNorm)) {
      return answerTablas(qNorm, helpers);
    }

    // 5) Ultimos resultados / proximos partidos
    if (clubs.length === 0 && /(ultimos partidos|ultimos resultados|como salieron|proxima fecha|proximos partidos|que partidos hay|cuando vuelve|fixture)/.test(qNorm)) {
      return answerFecha(qNorm, helpers);
    }

    // 6) Pregunta directa sobre un club (solo si pide ficha/racha/ultimos, fuera de escenario partido)
    if (clubs.length === 1 && /(ficha de|como viene|ultimos 5|ultimos partidos de|racha de|stats de|rating de|elo de)/.test(qNorm)) {
      return answerClubProfile(qNorm, helpers);
    }

    return false;
  }

  window.LaPostaData = {
    ensureLoaded: ensureLoaded,
    tryDirectQuery: tryDirectQuery,
    answerAciertos: answerAciertos,
    answerTablas: answerTablas,
    answerFecha: answerFecha,
    answerClubProfile: answerClubProfile,
    isLoaded: function () { return !!store.loaded; },
    getDatos: function () { return store.datos; },
    getPred: function () { return store.pred; },
    getEff: function () { return store.eff; }
  };
})();