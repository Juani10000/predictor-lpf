/* === VERSION 5 Bridge: Estadio 86 (Nav Vestuario + Bento + SVG Pitch Engine) === */
(function () {
  "use strict";

  var PREFS_KEY = "esporahi_user_prefs_v1";
  var SVG_NS = "http://www.w3.org/2000/svg";

  var SEC_LABELS = {
    fecha: "01 · Fecha",
    simulador: "02 · Simular",
    mapa: "03 · Mapa",
    ranking: "04 · Tablas",
    modelo: "05 · Aciertos",
    config: "06 · Ajustes"
  };

  function svgEl(tag, attrs) {
    var n = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        n.setAttribute(k, String(attrs[k]));
      });
    }
    return n;
  }

  function currentTheme() {
    return document.documentElement.getAttribute("data-theme") === "claro" ? "claro" : "oscuro";
  }

  function syncThemeUI() {
    var claro = currentTheme() === "claro";
    var meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.setAttribute("name", "theme-color");
      document.head.appendChild(meta);
    }
    meta.setAttribute("content", claro ? "#efe9dc" : "#071a13");

    var btn = document.getElementById("v5-theme-toggle");
    if (btn) {
      btn.setAttribute("aria-label", claro ? "Cambiar a cancha nocturna" : "Cambiar a tarde de sol");
      btn.textContent = claro ? "Noche" : "Sol";
    }

    var vt = document.getElementById("v5-vest-theme-lbl");
    if (vt) vt.textContent = claro ? "Cancha Nocturna" : "Tarde de Sol";
  }

  function toggleTheme() {
    var next = currentTheme() === "claro" ? "oscuro" : "claro";
    try {
      var p = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
      p.tema = next;
      localStorage.setItem(PREFS_KEY, JSON.stringify(p));
    } catch (e) {}
    document.documentElement.setAttribute("data-theme", next);
    syncThemeUI();
    enhanceAllCharts(true);
  }

  function activeTabId() {
    var ids = Object.keys(SEC_LABELS);
    for (var i = 0; i < ids.length; i++) {
      var p = document.getElementById("panel-" + ids[i]);
      if (p && p.classList.contains("active")) return ids[i];
    }
    return "fecha";
  }

  function openTab(tabId, rankSub) {
    var mirror = document.querySelector('nav.tabs .tab-btn[data-tab="' + tabId + '"]');
    if (mirror) mirror.click();
    if (rankSub) {
      setTimeout(function () {
        var sub = document.querySelector('.rank-subtab-btn[data-ranktab="' + rankSub + '"]');
        if (sub) sub.click();
      }, 40);
    }
    closeVestuario();
    setTimeout(function () {
      syncNavUI();
      enhanceAllCharts(false);
    }, 60);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openJuegos() {
    closeVestuario();
    var btn = document.querySelector('nav.tabs .v2-nav-juegos, [data-open-minijuegos="hub"]');
    if (btn) btn.click();
  }

  function openVestuario() {
    var v = document.getElementById("v5-vestuario");
    if (!v) return;
    syncNavUI();
    syncThemeUI();
    v.classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }

  function closeVestuario() {
    var v = document.getElementById("v5-vestuario");
    if (!v) return;
    v.classList.add("hidden");
    document.body.style.overflow = "";
  }

  function syncNavUI() {
    var id = activeTabId();

    var badge = document.getElementById("v5-sec-badge");
    if (badge) badge.textContent = SEC_LABELS[id] || "01 · Fecha";

    var mapIds = { fecha: "fecha", simulador: "simulador", mapa: "mapa" };
    document.querySelectorAll(".v5-dk-btn[data-v5-dk], .v5-dk-vs[data-v5-dk]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-v5-dk") === id);
    });

    var todoBtn = document.getElementById("v5-dk-todo");
    if (todoBtn) {
      todoBtn.classList.toggle("active", !mapIds[id]);
    }

    document.querySelectorAll(".v5-vest-tile[data-v5-sec]").forEach(function (t) {
      t.classList.toggle("active", t.getAttribute("data-v5-sec") === id);
    });
  }

  function buildRibbonAndHeader() {
    if (!document.getElementById("v5-ribbon")) {
      var r = document.createElement("div");
      r.id = "v5-ribbon";
      r.className = "v5-ribbon";
      r.setAttribute("aria-hidden", "true");
      document.body.insertBefore(r, document.body.firstChild);
    }

    var heroTop = document.querySelector("header.hero .hero-top");
    if (!heroTop || document.getElementById("v5-head-right")) return;

    var brandP = document.querySelector("header.hero .brand p");
    if (brandP) brandP.textContent = "LPF · Argentina";

    var wrap = document.createElement("div");
    wrap.id = "v5-head-right";
    wrap.className = "v5-head-right";

    var badge = document.createElement("span");
    badge.id = "v5-sec-badge";
    badge.className = "v5-sec-badge";
    badge.textContent = "01 · Fecha";

    var tBtn = document.createElement("button");
    tBtn.id = "v5-theme-toggle";
    tBtn.type = "button";
    tBtn.className = "v5-theme-toggle";
    tBtn.addEventListener("click", toggleTheme);

    wrap.appendChild(badge);
    wrap.appendChild(tBtn);
    heroTop.appendChild(wrap);
  }

  function buildFechaBento() {
    var fechaPanel = document.getElementById("panel-fecha");
    if (!fechaPanel || document.getElementById("v5-bento-side")) return;

    var deck = document.createElement("div");
    deck.id = "v5-bento-side";
    deck.className = "v5-bento";
    deck.setAttribute("aria-label", "Accesos rapidos");

    var tiles = [
      {
        cls: "",
        idx: "01",
        title: "Mapa 2D",
        sub: "Ataque vs defensa",
        ico: '<path d="M3 19V5M3 19h18"/><circle cx="9" cy="13" r="2"/><circle cx="15" cy="9" r="2.2" fill="currentColor" stroke="none"/><circle cx="18" cy="14" r="1.8"/>',
        fn: function () { openTab("mapa"); }
      },
      {
        cls: "is-gold",
        idx: "02",
        title: "Simular",
        sub: "Cruce 1 vs 1",
        ico: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
        fn: function () { openTab("simulador"); }
      },
      {
        cls: "is-grass",
        idx: "03",
        title: "Copa",
        sub: "Cuadro completo",
        ico: '<path d="M6 4h12v4a6 6 0 0 1-12 0V4z"/><path d="M12 14v5M8 20h8"/>',
        fn: function () { openTab("ranking", "copa"); }
      },
      {
        cls: "is-terra",
        idx: "04",
        title: "Juegos",
        sub: "Escudos y Bot",
        ico: '<rect x="2" y="6" width="20" height="12" rx="3"/><path d="M7.5 12h4M9.5 10v4"/><circle cx="16" cy="11" r="1" fill="currentColor" stroke="none"/><circle cx="18" cy="13.5" r="1" fill="currentColor" stroke="none"/>',
        fn: openJuegos
      }
    ];

    tiles.forEach(function (cfg) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "v5-bento-tile " + cfg.cls;
      btn.innerHTML =
        '<div class="v5-bento-top">' +
          '<span class="v5-bento-ico"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + cfg.ico + '</svg></span>' +
          '<span class="v5-bento-idx">' + cfg.idx + '</span>' +
        '</div>' +
        '<div><span class="v5-bento-title">' + cfg.title + '</span><span class="v5-bento-sub">' + cfg.sub + '</span></div>';
      btn.addEventListener("click", cfg.fn);
      deck.appendChild(btn);
    });

    fechaPanel.appendChild(deck);
  }

  function buildMobileDock() {
    if (document.getElementById("v5-mobile-dock")) return;
    var dock = document.createElement("nav");
    dock.id = "v5-mobile-dock";
    dock.className = "v5-mobile-dock";
    dock.setAttribute("aria-label", "Navegacion principal");

    var bFecha = document.createElement("button");
    bFecha.type = "button";
    bFecha.className = "v5-dk-btn";
    bFecha.setAttribute("data-v5-dk", "fecha");
    bFecha.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>' +
      '<span>Fecha</span>';
    bFecha.addEventListener("click", function () { openTab("fecha"); });

    var bVs = document.createElement("button");
    bVs.type = "button";
    bVs.className = "v5-dk-vs";
    bVs.setAttribute("data-v5-dk", "simulador");
    bVs.setAttribute("aria-label", "Simular partido o torneo");
    bVs.innerHTML = '<strong>VS</strong><span>Simular</span>';
    bVs.addEventListener("click", function () { openTab("simulador"); });

    var bMapa = document.createElement("button");
    bMapa.type = "button";
    bMapa.className = "v5-dk-btn";
    bMapa.setAttribute("data-v5-dk", "mapa");
    bMapa.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M3 19V5M3 19h18"/><circle cx="9" cy="13" r="2"/><circle cx="16" cy="8" r="2.2"/></svg>' +
      '<span>Mapa</span>';
    bMapa.addEventListener("click", function () { openTab("mapa"); });

    var bTodo = document.createElement("button");
    bTodo.id = "v5-dk-todo";
    bTodo.type = "button";
    bTodo.className = "v5-dk-btn v5-dk-todo";
    bTodo.setAttribute("aria-label", "Abrir menu Vestuario");
    bTodo.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke-width="2.3" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>' +
      '<span>Todo</span>';
    bTodo.addEventListener("click", openVestuario);

    dock.appendChild(bFecha);
    dock.appendChild(bVs);
    dock.appendChild(bMapa);
    dock.appendChild(bTodo);
    document.body.appendChild(dock);
  }

  function buildVestuario() {
    if (document.getElementById("v5-vestuario")) return;
    var v = document.createElement("div");
    v.id = "v5-vestuario";
    v.className = "v5-vestuario hidden";
    v.setAttribute("role", "dialog");
    v.setAttribute("aria-modal", "true");
    v.setAttribute("aria-label", "Vestuario de secciones");

    var head = document.createElement("div");
    head.className = "v5-vest-head";
    head.innerHTML = '<div><div class="v5-vest-kicker">Es por ahi · LPF</div><h2 class="v5-vest-title">Vestuario</h2></div>';

    var cBtn = document.createElement("button");
    cBtn.type = "button";
    cBtn.className = "v5-vest-close";
    cBtn.textContent = "Cerrar";
    cBtn.addEventListener("click", closeVestuario);
    head.appendChild(cBtn);

    var grid = document.createElement("div");
    grid.className = "v5-vest-grid";

    var items = [
      { cls: "is-wide", num: "EXTRA", lbl: "Juegos", sub: "Adivina el escudo y Vos vs el Bot", fn: openJuegos },
      { sec: "ranking", num: "04", lbl: "Tablas", sub: "Ranking y posiciones", fn: function () { openTab("ranking"); } },
      { num: "COPA", lbl: "Copa Arg.", sub: "Llave ronda por ronda", fn: function () { openTab("ranking", "copa"); } },
      { sec: "modelo", num: "05", lbl: "Aciertos", sub: "Historial del modelo", fn: function () { openTab("modelo"); } },
      { sec: "config", num: "06", lbl: "Ajustes", sub: "Elegi tu club", fn: function () { openTab("config"); } },
      { cls: "is-wide", num: "VISTA", lblId: "v5-vest-theme-lbl", lbl: "Tarde de Sol", sub: "Cambiar entre Noche de Cancha y modo claro", fn: toggleTheme }
    ];

    items.forEach(function (it) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "v5-vest-tile " + (it.cls || "");
      if (it.sec) b.setAttribute("data-v5-sec", it.sec);
      b.innerHTML =
        '<span class="v5-vest-num">' + it.num + '</span>' +
        '<div><span class="v5-vest-lbl"' + (it.lblId ? ' id="' + it.lblId + '"' : '') + '>' + it.lbl + '</span>' +
        '<span class="v5-vest-sub">' + it.sub + '</span></div>';
      b.addEventListener("click", it.fn);
      grid.appendChild(b);
    });

    v.appendChild(head);
    v.appendChild(grid);
    document.body.appendChild(v);

    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && !v.classList.contains("hidden")) closeVestuario();
    });
  }

  function buildCompactSimBar() {
    var simPanel = document.getElementById("simpanel-partido");
    if (!simPanel || simPanel.dataset.v2SimDocked === "1") return;
    var simRes = document.getElementById("sim-resultado");
    if (!simRes) return;

    var ctrlCard = null;
    Array.prototype.slice.call(simPanel.children).forEach(function (ch) {
      if (ch.classList && ch.classList.contains("card") && ch.querySelector(".sim-controls")) {
        ctrlCard = ch;
      }
    });
    if (!ctrlCard) return;

    var simControls = ctrlCard.querySelector(".sim-controls");
    var fields = Array.prototype.slice.call(simControls.querySelectorAll(".field"));
    var selects = fields.filter(function (f) { return !!f.querySelector("select"); });
    var extras = fields.filter(function (f) { return !f.querySelector("select"); });
    var btnInv = document.getElementById("btn-invertir");
    var btnCopy = document.getElementById("btn-copiar");
    var presets = document.getElementById("presets-clasicos");
    var avisoMismo = document.getElementById("aviso-mismo-equipo");
    var avisoPausa = document.getElementById("aviso-pausa");
    var panelHead = simPanel.querySelector(":scope > .panel-head");

    var dock = document.createElement("div");
    dock.className = "v2-sim-dock";

    if (selects.length >= 2) {
      selects[0].classList.add("v2-sim-field");
      selects[1].classList.add("v2-sim-field");
      dock.appendChild(selects[0]);

      if (btnInv) {
        var iw = document.createElement("div");
        iw.className = "v5-mini-col";
        var il = document.createElement("span");
        il.className = "v5-mini-lbl";
        il.textContent = "Inv.";
        btnInv.classList.add("v2-sim-swap");
        btnInv.setAttribute("aria-label", "Invertir localia");
        btnInv.setAttribute("title", "Invertir localia");
        btnInv.innerHTML =
          '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="square" aria-hidden="true">' +
          '<path d="M7 16l-4-4 4-4"/><path d="M3 12h18"/><path d="M17 8l4 4-4 4"/></svg>';
        iw.appendChild(il);
        iw.appendChild(btnInv);
        dock.appendChild(iw);
      }

      dock.appendChild(selects[1]);
    } else {
      dock.appendChild(simControls);
    }

    if (btnCopy) {
      var cw = document.createElement("div");
      cw.className = "v5-mini-col";
      var cl = document.createElement("span");
      cl.className = "v5-mini-lbl";
      cl.textContent = "Copy";
      btnCopy.classList.add("v2-sim-copy");
      btnCopy.setAttribute("aria-label", "Copiar pronostico");
      btnCopy.setAttribute("title", "Copiar pronostico");
      btnCopy.innerHTML =
        '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="square" aria-hidden="true">' +
        '<rect x="9" y="9" width="12" height="12"/><path d="M5 15H3V3h12v2"/></svg>';
      cw.appendChild(cl);
      cw.appendChild(btnCopy);
      dock.appendChild(cw);
    }

    simPanel.insertBefore(dock, simPanel.firstChild);

    if (avisoMismo) simPanel.insertBefore(avisoMismo, simRes);
    if (avisoPausa) simPanel.insertBefore(avisoPausa, simRes);

    var tray = document.createElement("div");
    tray.className = "v2-sim-extras";
    if (presets) tray.appendChild(presets);
    if (extras.length) {
      var extRow = document.createElement("div");
      extRow.className = "v2-sim-ext-fields";
      extras.forEach(function (f) { extRow.appendChild(f); });
      tray.appendChild(extRow);
    }
    if (tray.children.length) {
      simRes.parentNode.insertBefore(tray, simRes.nextSibling);
    }

    if (!ctrlCard.querySelector("button, select, input, .banner, .presets")) {
      ctrlCard.classList.add("v2-hidden-empty-card");
    }
    if (panelHead) panelHead.classList.add("v2-sim-subhead");
    simPanel.dataset.v2SimDocked = "1";
  }

  function buildCompactMapBar() {
    var mapaPanel = document.getElementById("panel-mapa");
    if (!mapaPanel || mapaPanel.dataset.v2MapDocked === "1") return;
    var chartCard = mapaPanel.querySelector(".map-chart-card");
    var modeSel = document.getElementById("mapa-modo");
    var clubSel = document.getElementById("mapa-club-sel");
    var zoomBtn = document.getElementById("btn-mapa-zoom");
    var ctrlCard = mapaPanel.querySelector(".map-controls-card");
    if (!chartCard || !modeSel || !clubSel) return;

    var dock = document.createElement("div");
    dock.className = "v2-map-dock";
    modeSel.setAttribute("aria-label", "Metrica del mapa");
    clubSel.setAttribute("aria-label", "Destacar club en el mapa");
    dock.appendChild(modeSel);
    dock.appendChild(clubSel);
    if (zoomBtn) dock.appendChild(zoomBtn);

    chartCard.appendChild(dock);

    if (ctrlCard && !ctrlCard.querySelector("button, select, input, .banner")) {
      ctrlCard.classList.add("v2-hidden-empty-card");
    }
    mapaPanel.dataset.v2MapDocked = "1";
  }

  /* =================================================================
     MOTOR DE GRAFICOS V5: CANCHA TACTICA 2D EN MAPA + GRADIENTS EN CURVAS
     ================================================================= */
  var enhancing = false;

  function parseViewBox(svg) {
    var vb = (svg.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(Number);
    if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
      return { x: vb[0], y: vb[1], w: vb[2], h: vb[3] };
    }
    var w = parseFloat(svg.getAttribute("width")) || 600;
    var h = parseFloat(svg.getAttribute("height")) || 400;
    return { x: 0, y: 0, w: w, h: h };
  }

  function enhanceMapaSvg(svg, force) {
    if (!svg) return;
    var oldLayer = svg.querySelector("g.v5-pitch-layer");
    if (oldLayer && !force) return;
    if (oldLayer) oldLayer.remove();

    var vb = parseViewBox(svg);
    var W = vb.w;
    var H = vb.h;
    if (W < 120 || H < 100) return;

    // Detectar el rectangulo real de ejes analizando lineas largas
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    var lines = svg.querySelectorAll("line");
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i];
      var x1 = parseFloat(l.getAttribute("x1"));
      var x2 = parseFloat(l.getAttribute("x2"));
      var y1 = parseFloat(l.getAttribute("y1"));
      var y2 = parseFloat(l.getAttribute("y2"));
      if (isNaN(x1) || isNaN(x2) || isNaN(y1) || isNaN(y2)) continue;
      if (Math.abs(x2 - x1) > W * 0.4 || Math.abs(y2 - y1) > H * 0.4) {
        if (x1 < minX) minX = x1;
        if (x2 < minX) minX = x2;
        if (x1 > maxX) maxX = x1;
        if (x2 > maxX) maxX = x2;
        if (y1 < minY) minY = y1;
        if (y2 < minY) minY = y2;
        if (y1 > maxY) maxY = y1;
        if (y2 > maxY) maxY = y2;
      }
    }

    var px, py, pw, ph;
    if (isFinite(minX) && (maxX - minX) > W * 0.35 && (maxY - minY) > H * 0.35) {
      px = minX; py = minY; pw = maxX - minX; ph = maxY - minY;
    } else {
      px = W * 0.1; py = H * 0.08; pw = W * 0.84; ph = H * 0.78;
    }

    // Atenuar fondos solidos grandes para dejar ver la cancha
    svg.querySelectorAll(":scope > rect").forEach(function (rc) {
      var rw = parseFloat(rc.getAttribute("width")) || 0;
      var rh = parseFloat(rc.getAttribute("height")) || 0;
      if (rw > W * 0.5 && rh > H * 0.5) {
        rc.setAttribute("fill-opacity", "0");
      }
    });

    var g = svgEl("g", { class: "v5-pitch-layer", "pointer-events": "none" });
    var claro = currentTheme() === "claro";
    var turfA = claro ? "#1a7048" : "#0b2e20";
    var turfB = claro ? "#145d3c" : "#082419";
    var chalk = "#f5f7f2";
    var gold = "#f4b942";
    var celeste = "#75b2e6";

    // Rectangulo base de cesped + franjas alternadas
    g.appendChild(svgEl("rect", { x: px, y: py, width: pw, height: ph, fill: turfA, rx: 4 }));
    var stripes = 8;
    var sw = pw / stripes;
    for (var s = 0; s < stripes; s++) {
      if (s % 2 === 1) {
        g.appendChild(svgEl("rect", {
          x: px + s * sw, y: py, width: sw, height: ph,
          fill: turfB, "fill-opacity": 0.9
        }));
      }
    }

    // Lineas exteriores y eje medio
    var cx = px + pw / 2;
    var cy = py + ph / 2;
    g.appendChild(svgEl("rect", {
      x: px, y: py, width: pw, height: ph,
      fill: "none", stroke: chalk, "stroke-opacity": 0.36, "stroke-width": 1.8
    }));
    g.appendChild(svgEl("line", {
      x1: cx, y1: py, x2: cx, y2: py + ph,
      stroke: chalk, "stroke-opacity": 0.28, "stroke-width": 1.4, "stroke-dasharray": "5 5"
    }));
    g.appendChild(svgEl("line", {
      x1: px, y1: cy, x2: px + pw, y2: cy,
      stroke: chalk, "stroke-opacity": 0.28, "stroke-width": 1.4, "stroke-dasharray": "5 5"
    }));

    // Circulo central + punto de saque Sol de Mayo
    var rad = Math.min(pw, ph) * 0.14;
    g.appendChild(svgEl("circle", {
      cx: cx, cy: cy, r: rad,
      fill: "none", stroke: chalk, "stroke-opacity": 0.3, "stroke-width": 1.5
    }));
    g.appendChild(svgEl("circle", {
      cx: cx, cy: cy, r: rad * 0.45,
      fill: "none", stroke: gold, "stroke-opacity": 0.22, "stroke-width": 1
    }));
    g.appendChild(svgEl("circle", { cx: cx, cy: cy, r: 3.5, fill: gold, "fill-opacity": 0.7 }));

    // Areas penales laterales
    var bw = pw * 0.14;
    var bh = ph * 0.46;
    var by = cy - bh / 2;
    var smw = pw * 0.055;
    var smh = ph * 0.22;
    var smy = cy - smh / 2;

    g.appendChild(svgEl("rect", { x: px, y: by, width: bw, height: bh, fill: "none", stroke: chalk, "stroke-opacity": 0.26, "stroke-width": 1.3 }));
    g.appendChild(svgEl("rect", { x: px, y: smy, width: smw, height: smh, fill: "none", stroke: chalk, "stroke-opacity": 0.22, "stroke-width": 1.1 }));
    g.appendChild(svgEl("rect", { x: px + pw - bw, y: by, width: bw, height: bh, fill: "none", stroke: chalk, "stroke-opacity": 0.26, "stroke-width": 1.3 }));
    g.appendChild(svgEl("rect", { x: px + pw - smw, y: smy, width: smw, height: smh, fill: "none", stroke: chalk, "stroke-opacity": 0.22, "stroke-width": 1.1 }));

    // Realce sutil del cuadrante ELITE (arriba derecha)
    g.appendChild(svgEl("rect", {
      x: cx, y: py, width: pw / 2, height: ph / 2,
      fill: gold, "fill-opacity": 0.06
    }));

    // Etiquetas de cuadrantes bien argento-tacticas
    if (pw >= 240 && ph >= 180) {
      var tags = [
        { x: px + pw - 8, y: py + 15, anc: "end",   txt: "ELITE",     col: gold },
        { x: px + 8,      y: py + 15, anc: "start", txt: "SOLIDO",    col: celeste },
        { x: px + pw - 8, y: py + ph - 8, anc: "end",   txt: "OFENSIVO", col: "#8ee6be" },
        { x: px + 8,      y: py + ph - 8, anc: "start", txt: "A MEJORAR", col: "#f7a497" }
      ];
      tags.forEach(function (t) {
        var tx = svgEl("text", {
          x: t.x, y: t.y,
          "text-anchor": t.anc,
          fill: t.col,
          "fill-opacity": 0.85,
          "font-size": 10,
          "font-weight": 800,
          "letter-spacing": "0.08em"
        });
        tx.textContent = t.txt;
        g.appendChild(tx);
      });
    }

    svg.insertBefore(g, svg.firstChild);
    svg.classList.add("v5-pitch-svg");
  }

  function enhanceOtherChartSvg(svg, force) {
    if (!svg || svg.closest("#mapa-svg-wrap")) return;
    if (svg.dataset.v5Chart === "1" && !force) return;

    var oldDefs = svg.querySelector("defs.v5-defs");
    if (oldDefs) oldDefs.remove();

    var defs = svgEl("defs", { class: "v5-defs" });
    var lgGold = svgEl("linearGradient", { id: "v5GradGold", x1: "0", y1: "0", x2: "0", y2: "1" });
    lgGold.appendChild(svgEl("stop", { offset: "0%", "stop-color": "#f4b942", "stop-opacity": 0.85 }));
    lgGold.appendChild(svgEl("stop", { offset: "100%", "stop-color": "#75b2e6", "stop-opacity": 0.25 }));

    var lgCel = svgEl("linearGradient", { id: "v5GradCeleste", x1: "0", y1: "0", x2: "1", y2: "0" });
    lgCel.appendChild(svgEl("stop", { offset: "0%", "stop-color": "#75b2e6" }));
    lgCel.appendChild(svgEl("stop", { offset: "100%", "stop-color": "#f4b942" }));

    defs.appendChild(lgGold);
    defs.appendChild(lgCel);
    svg.insertBefore(defs, svg.firstChild);
    svg.classList.add("eff-chart-svg");

    // Dar estilo limpio a lineas principales del grafico
    svg.querySelectorAll("polyline, path").forEach(function (el) {
      var st = (el.getAttribute("stroke") || "").toLowerCase();
      if (st.indexOf("v2-accent") !== -1 || st === "#38bdf8" || st === "#f4b942") {
        el.setAttribute("stroke", "url(#v5GradCeleste)");
        var sw = parseFloat(el.getAttribute("stroke-width")) || 2;
        if (sw < 2.6) el.setAttribute("stroke-width", "2.8");
      }
    });

    svg.dataset.v5Chart = "1";
  }

  function enhanceAllCharts(force) {
    if (enhancing) return;
    enhancing = true;
    try {
      document.querySelectorAll("#mapa-svg-wrap svg").forEach(function (s) {
        enhanceMapaSvg(s, force);
      });
      document.querySelectorAll("#panel-modelo svg, #torneo-chart-top svg").forEach(function (s) {
        var vb = parseViewBox(s);
        if (vb.w >= 140) enhanceOtherChartSvg(s, force);
      });
    } finally {
      enhancing = false;
    }
  }

  function init() {
    buildRibbonAndHeader();
    buildFechaBento();
    buildMobileDock();
    buildVestuario();
    buildCompactSimBar();
    buildCompactMapBar();
    syncThemeUI();
    syncNavUI();

    setTimeout(function () { enhanceAllCharts(true); }, 120);
    setTimeout(function () { enhanceAllCharts(false); }, 650);

    document.addEventListener("click", function (ev) {
      var navBtn = ev.target.closest && ev.target.closest("nav.tabs .tab-btn");
      if (navBtn) {
        setTimeout(function () {
          syncNavUI();
          enhanceAllCharts(false);
        }, 40);
      }
    });

    if ("MutationObserver" in window) {
      var pObs = new MutationObserver(function () {
        syncNavUI();
        enhanceAllCharts(false);
      });
      document.querySelectorAll(".tab-panel").forEach(function (p) {
        pObs.observe(p, { attributes: true, attributeFilter: ["class"] });
      });

      var mapaWrap = document.getElementById("mapa-svg-wrap");
      if (mapaWrap) {
        new MutationObserver(function () {
          if (!enhancing) enhanceAllCharts(true);
        }).observe(mapaWrap, { childList: true });
      }

      var effWrap = document.getElementById("panel-modelo");
      if (effWrap) {
        new MutationObserver(function () {
          if (!enhancing) enhanceAllCharts(false);
        }).observe(effWrap, { childList: true, subtree: true });
      }

      new MutationObserver(function () {
        syncThemeUI();
        enhanceAllCharts(true);
      }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();


/* === V5.1 PATCH: Ocultar controles + Grafico Aciertos === */
(function () {
  "use strict";

  var SVG_NS = "http://www.w3.org/2000/svg";
  var effLock = false;
  var effUid = 0;

  function svgEl(tag, attrs) {
    var n = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        n.setAttribute(k, String(attrs[k]));
      });
    }
    return n;
  }

  function isClaro() {
    return document.documentElement.getAttribute("data-theme") === "claro";
  }

  function labelFor(el) {
    var txt = "";
    if (el.id) {
      var lb = document.querySelector('label[for="' + el.id + '"]');
      if (lb) txt += " " + (lb.textContent || "");
    }
    var wrap = el.closest("label");
    if (wrap) txt += " " + (wrap.textContent || "");
    return txt;
  }

  function inProtectedModal(el) {
    return !!el.closest(
      "#panel-config, #esporahi-club-modal, #esporahi-modal-equipo, #mj-overlay, .v5-vestuario, .v5-mobile-dock, nav.tabs"
    );
  }

  function countOtherVisibleControls(wrapper, selfEl) {
    var ctrls = wrapper.querySelectorAll("input, select, button, textarea");
    var count = 0;
    for (var i = 0; i < ctrls.length; i++) {
      var c = ctrls[i];
      if (c === selfEl) continue;
      if (c.classList.contains("v51-hidden")) continue;
      if (c.closest(".v51-hidden")) continue;
      count++;
    }
    return count;
  }

  function hideExclusiveWrapper(el) {
    var stopSel = ".card, section, .tab-panel, .sim-subtab-panel, .rank-subtab-panel, .torneo-subpanel, #sim-resultado, #torneo-resultados";
    var target = el;
    var cur = el.parentElement;
    for (var depth = 0; depth < 3 && cur; depth++) {
      if (cur.matches && cur.matches(stopSel)) break;
      var cls = (cur.className && typeof cur.className === "string") ? cur.className : "";
      var isFieldWrap =
        cur.tagName === "LABEL" ||
        /\b(field|check|checkbox|toggle|switch|opt|filter|search|input-wrap|ctrl-row|form-row|torneo-opt|sim-opt)\b/i.test(cls) ||
        cur.children.length <= 2;
      if (isFieldWrap && countOtherVisibleControls(cur, el) === 0) {
        target = cur;
        cur = cur.parentElement;
      } else {
        break;
      }
    }
    target.classList.add("v51-hidden");
  }

  function cleanupEmptySimExtras() {
    document.querySelectorAll(".v2-sim-ext-fields").forEach(function (box) {
      var visible = 0;
      box.querySelectorAll("input, select, button, textarea").forEach(function (c) {
        if (!c.classList.contains("v51-hidden") && !c.closest(".v51-hidden")) visible++;
      });
      box.classList.toggle("v51-hidden", visible === 0);
    });
    document.querySelectorAll(".v2-sim-extras").forEach(function (tray) {
      var visibleKids = 0;
      Array.prototype.slice.call(tray.children).forEach(function (ch) {
        if (!ch.classList.contains("v51-hidden") && !ch.classList.contains("hidden")) {
          if (ch.textContent.trim().length > 0 || ch.querySelector("button, input, select")) {
            visibleKids++;
          }
        }
      });
      tray.classList.toggle("v51-hidden", visibleKids === 0);
    });
  }

  /* 1) Sacar control de "Tener en cuenta parates" (asumiendolo activo) */
  function hideParatesControl() {
    var nodes = document.querySelectorAll('input[type="checkbox"], input[type="radio"], button, select, [role="switch"]');
    nodes.forEach(function (el) {
      if (el.id === "aviso-pausa" || el.id === "aviso-mismo-equipo") return;
      if (el.closest(".banner, #aviso-pausa, nav.tabs, .v5-vestuario, .v5-mobile-dock")) return;

      var hay = [
        el.id || "",
        el.name || "",
        el.getAttribute("aria-label") || "",
        el.getAttribute("title") || "",
        labelFor(el),
        el.tagName === "BUTTON" ? (el.textContent || "") : ""
      ].join(" ");

      if (!/(parates?|tener en cuenta.{0,14}pausa|contemplar.{0,14}pausa|incluir.{0,14}pausa)/i.test(hay)) return;
      if (hay.length > 140 && el.tagName === "BUTTON") return;

      if (!el.dataset.v51Parate) {
        el.dataset.v51Parate = "1";
        if (el.tagName === "INPUT" && (el.type === "checkbox" || el.type === "radio") && !el.checked) {
          el.checked = true;
          el.dispatchEvent(new Event("change", { bubbles: true }));
        } else if (el.tagName === "SELECT") {
          for (var i = 0; i < el.options.length; i++) {
            var optTxt = (el.options[i].value + " " + el.options[i].text).toLowerCase();
            if (/\b(si|sí|true|1|incluir|on|activar)\b/.test(optTxt)) {
              if (el.selectedIndex !== i) {
                el.selectedIndex = i;
                el.dispatchEvent(new Event("change", { bubbles: true }));
              }
              break;
            }
          }
        } else if (el.tagName === "BUTTON" && el.getAttribute("aria-pressed") === "false") {
          el.click();
        }
      }
      hideExclusiveWrapper(el);
    });
    cleanupEmptySimExtras();
  }

  /* 2) Sacar "Elegir equipos participantes" (asumiendo que van todos) */
  function checkAllInside(box) {
    if (!box || box.dataset.v51AllChecked === "1") return;
    box.dataset.v51AllChecked = "1";
    var allBtn = Array.prototype.slice.call(box.querySelectorAll("button")).find(function (b) {
      return /^\s*(todos|marcar todos|seleccionar todos)\s*$/i.test(b.textContent || "");
    });
    if (allBtn) {
      allBtn.click();
      return;
    }
    var lastChanged = null;
    box.querySelectorAll('input[type="checkbox"]').forEach(function (cb) {
      if (!cb.checked) {
        cb.checked = true;
        lastChanged = cb;
      }
    });
    if (lastChanged) {
      lastChanged.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  function hideParticipantesControl() {
    var safeSkip = "#btn-torneo-simular, #torneo-resultados, #sim-resultado, .v5-vestuario, .v5-mobile-dock, nav.tabs";

    document.querySelectorAll("details").forEach(function (det) {
      var sum = det.querySelector("summary");
      if (!sum) return;
      var txt = (sum.textContent || "") + " " + (det.id || "");
      if (/(equipos?\s+participantes?|elegir\s+equipos?|seleccionar\s+equipos?|participantes)/i.test(txt)) {
        if (det.querySelector("#btn-torneo-simular, #torneo-resultados")) return;
        checkAllInside(det);
        det.classList.add("v51-hidden");
      }
    });

    document.querySelectorAll('button, [role="button"], a, summary').forEach(function (el) {
      if (el.id === "btn-torneo-simular" || el.closest(safeSkip)) return;
      var t = ((el.textContent || "") + " " + (el.id || "") + " " + (el.getAttribute("aria-label") || "")).trim();
      if (t.length > 90) return;
      if (!/(equipos?\s+participantes?|elegir\s+equipos?|seleccionar\s+equipos?)/i.test(t)) return;

      var ac = el.getAttribute("aria-controls");
      if (ac) {
        var panel = document.getElementById(ac);
        if (panel && !panel.querySelector("#btn-torneo-simular, #torneo-resultados")) {
          checkAllInside(panel);
          panel.classList.add("v51-hidden");
        }
      }
      hideExclusiveWrapper(el);
    });

    document.querySelectorAll('[id*="participante" i], [id*="equipos-sel" i], [id*="sel-equipos" i], [id*="equipos_sel" i]').forEach(function (box) {
      if (box.matches("input, button, select, textarea")) {
        hideExclusiveWrapper(box);
        return;
      }
      if (box.querySelector("#btn-torneo-simular, #torneo-resultados, #sim-resultado")) return;
      if (box.closest("#panel-config, nav.tabs, .v5-vestuario")) return;
      checkAllInside(box);
      box.classList.add("v51-hidden");
    });
  }

  /* 3) Sacar "Filtrar club escribiendo" (sin romper selector Mi Club en Ajustes) */
  function hideClubTextFilter() {
    document.querySelectorAll('input[type="search"], input[type="text"], input:not([type])').forEach(function (el) {
      if (inProtectedModal(el)) return;
      var meta = [
        el.id || "",
        el.name || "",
        el.placeholder || "",
        el.getAttribute("aria-label") || "",
        labelFor(el)
      ].join(" ");

      var matchSpecific = /(filtrar|buscar.{0,14}(club|equipo)|club\s*o\s*equipo)/i.test(meta);
      var matchScoped = !!(el.closest("#panel-ranking, #panel-mapa") && /buscar/i.test(el.placeholder || ""));

      if (!matchSpecific && !matchScoped) return;

      if (!el.dataset.v51Cleared) {
        el.dataset.v51Cleared = "1";
        if (el.value) {
          el.value = "";
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
        }
      }
      hideExclusiveWrapper(el);
    });
  }

  /* 4) Grafico mas fachero en ACIERTOS (SVG existente o Combo Chart generado) */
  function parseVB(svg) {
    var vb = (svg.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(Number);
    if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) return { x: vb[0], y: vb[1], w: vb[2], h: vb[3] };
    return { x: 0, y: 0, w: parseFloat(svg.getAttribute("width")) || 420, h: parseFloat(svg.getAttribute("height")) || 200 };
  }

  function beautifyExistingEffSvg(svg) {
    if (!svg || svg.classList.contains("v5-eff-combo-svg")) return;
    var claro = isClaro();
    var modeTag = claro ? "c" : "o";
    if (svg.dataset.v51EffStyled === modeTag) return;

    var old = svg.querySelector("g.v5-eff-fx");
    if (old) old.remove();
    var oldDefs = svg.querySelector("defs.v5-eff-defs");
    if (oldDefs) oldDefs.remove();

    var vb = parseVB(svg);
    var W = vb.w;
    var H = vb.h;
    if (W < 100 || H < 70) return;

    effUid++;
    var gGoldId = "v5EffGold_" + effUid;
    var gCelId  = "v5EffCel_"  + effUid;
    var gGrsId  = "v5EffGrs_"  + effUid;
    var gAreaId = "v5EffArea_" + effUid;

    var defs = svgEl("defs", { class: "v5-eff-defs" });
    [
      { id: gGoldId, c1: "#f4b942", c2: claro ? "#d98212" : "#7a530f", op2: 0.72 },
      { id: gCelId,  c1: claro ? "#1c6eb0" : "#75b2e6", c2: claro ? "#104a78" : "#1e4b72", op2: 0.72 },
      { id: gGrsId,  c1: claro ? "#0e7a4b" : "#1ec87d", c2: claro ? "#0a5735" : "#0b5435", op2: 0.72 }
    ].forEach(function (cfg) {
      var lg = svgEl("linearGradient", { id: cfg.id, x1: "0", y1: "0", x2: "0", y2: "1" });
      lg.appendChild(svgEl("stop", { offset: "0%", "stop-color": cfg.c1, "stop-opacity": 1 }));
      lg.appendChild(svgEl("stop", { offset: "100%", "stop-color": cfg.c2, "stop-opacity": cfg.op2 }));
      defs.appendChild(lg);
    });

    var ag = svgEl("linearGradient", { id: gAreaId, x1: "0", y1: "0", x2: "0", y2: "1" });
    ag.appendChild(svgEl("stop", { offset: "0%", "stop-color": claro ? "#1c6eb0" : "#f4b942", "stop-opacity": 0.36 }));
    ag.appendChild(svgEl("stop", { offset: "100%", "stop-color": claro ? "#1c6eb0" : "#75b2e6", "stop-opacity": 0.02 }));
    defs.appendChild(ag);
    svg.insertBefore(defs, svg.firstChild);

    var fx = svgEl("g", { class: "v5-eff-fx", "pointer-events": "none" });

    // Mejorar barras rect existentes
    var rects = Array.prototype.slice.call(svg.querySelectorAll("rect")).filter(function (rc) {
      if (rc.closest("defs, clipPath, mask, .v5-eff-fx")) return false;
      var rw = parseFloat(rc.getAttribute("width")) || 0;
      var rh = parseFloat(rc.getAttribute("height")) || 0;
      if (rw > W * 0.8 && rh > H * 0.7) return false;
      if (rw <= 14 && rh <= 14) return false;
      return rw > 6 && rh > 2;
    });

    var maxH = 0;
    rects.forEach(function (r) {
      var h = parseFloat(r.getAttribute("height")) || 0;
      if (h > maxH) maxH = h;
    });

    rects.forEach(function (r, idx) {
      var rx = parseFloat(r.getAttribute("x")) || 0;
      var ry = parseFloat(r.getAttribute("y")) || 0;
      var rw = parseFloat(r.getAttribute("width")) || 0;
      var rh = parseFloat(r.getAttribute("height")) || 0;
      var isHoriz = rw > rh * 2.2 && rh <= 30;
      var ratio = maxH > 0 ? (rh / maxH) : 0.5;

      r.setAttribute("rx", "4");
      r.setAttribute("ry", "4");
      if (!isHoriz) {
        r.setAttribute("fill", ratio >= 0.72 ? "url(#" + gGoldId + ")" : (ratio >= 0.4 ? "url(#" + gCelId + ")" : "url(#" + gGrsId + ")"));
        r.classList.add("v5-eff-svg-bar");
        r.style.animationDelay = (idx * 55) + "ms";
        fx.appendChild(svgEl("rect", {
          x: rx, y: ry, width: rw, height: 2.5, rx: 1,
          fill: claro ? "#10243e" : "#f5f7f2", "fill-opacity": 0.85
        }));
      } else {
        r.setAttribute("fill", idx === 0 ? "url(#" + gGoldId + ")" : "url(#" + gCelId + ")");
      }
    });

    // Mejorar polylines con area degradada y nodos luminosos
    svg.querySelectorAll("polyline").forEach(function (pl) {
      var raw = (pl.getAttribute("points") || "").trim();
      if (!raw) return;
      var pts = raw.split(/\s+/).map(function (p) {
        var xy = p.split(",").map(Number);
        return xy.length === 2 && !isNaN(xy[0]) && !isNaN(xy[1]) ? xy : null;
      }).filter(Boolean);
      if (pts.length < 2) return;

      var baseY = H * 0.86;
      pts.forEach(function (p) { if (p[1] > baseY && p[1] < H) baseY = p[1] + 6; });

      var d = "M " + pts[0][0] + " " + baseY + " ";
      pts.forEach(function (p) { d += "L " + p[0] + " " + p[1] + " "; });
      d += "L " + pts[pts.length - 1][0] + " " + baseY + " Z";
      fx.appendChild(svgEl("path", { d: d, fill: "url(#" + gAreaId + ")" }));

      pl.setAttribute("stroke", claro ? "#1c6eb0" : "#f4b942");
      pl.setAttribute("stroke-width", "3");
      pl.setAttribute("stroke-linecap", "round");
      pl.setAttribute("stroke-linejoin", "round");
      pl.setAttribute("fill", "none");

      pts.forEach(function (p) {
        fx.appendChild(svgEl("circle", {
          cx: p[0], cy: p[1], r: 6.5,
          fill: claro ? "#1c6eb0" : "#f4b942", "fill-opacity": 0.22
        }));
        fx.appendChild(svgEl("circle", {
          cx: p[0], cy: p[1], r: 3.4,
          fill: claro ? "#1c6eb0" : "#f4b942",
          stroke: claro ? "#fbf8f1" : "#071a13", "stroke-width": 1.6
        }));
      });
    });

    // Contraste de textos
    svg.querySelectorAll("text").forEach(function (t) {
      t.style.fontFamily = '"JetBrains Mono", ui-monospace, monospace';
      var f = (t.getAttribute("fill") || "").toLowerCase();
      if (claro && (f === "#f8fafc" || f === "#f5f7f2" || f === "#ffffff")) {
        t.setAttribute("fill", "#10243e");
      } else if (!claro && (f === "#0f172a" || f === "#10243e")) {
        t.setAttribute("fill", "#f5f7f2");
      }
    });

    svg.appendChild(fx);
    svg.classList.add("eff-chart-svg");
    svg.dataset.v51EffStyled = modeTag;
  }

  function extractConfidenceItems(container) {
    var candidates = container.querySelectorAll(".bar-row, .eff-bar-row, .eff-row, li, .conf-row");
    if (!candidates.length) {
      candidates = Array.prototype.slice.call(container.children).filter(function (c) {
        return !c.classList.contains("v5-eff-chart-wrap") && c.tagName !== "SCRIPT" && c.tagName !== "STYLE";
      });
    }
    var items = [];
    Array.prototype.slice.call(candidates).forEach(function (row) {
      if (row.classList.contains("v5-eff-chart-wrap")) return;
      var txt = (row.textContent || "").replace(/\s+/g, " ").trim();
      var m = txt.match(/(\d+(?:[.,]\d+)?)\s*%/);
      if (!m) return;
      var pct = parseFloat(m[1].replace(",", "."));
      if (isNaN(pct) || pct < 0 || pct > 100) return;

      var lblEl = row.querySelector(".bar-label, .eff-label, .label, strong, span");
      var lbl = lblEl ? (lblEl.textContent || "").trim() : txt;
      lbl = lbl.replace(/(\d+(?:[.,]\d+)?)\s*%/g, "").replace(/\s+/g, " ").trim();
      if (!lbl) lbl = txt.replace(m[0], "").trim().split(" ")[0] || "Rango";
      if (lbl.length > 14) lbl = lbl.slice(0, 13) + ".";

      items.push({ label: lbl, pct: pct });
    });
    return items.slice(0, 10);
  }

  function buildEffComboChart(container) {
    var existingSvg = container.querySelector("svg:not(.v5-eff-combo-svg)");
    if (existingSvg) {
      beautifyExistingEffSvg(existingSvg);
      return;
    }

    var items = extractConfidenceItems(container);
    if (items.length < 2) return;

    var claro = isClaro();
    var sig = (claro ? "C|" : "O|") + items.map(function (it) { return it.label + ":" + it.pct; }).join(";");
    var prevWrap = container.querySelector(".v5-eff-chart-wrap");
    if (prevWrap && prevWrap.dataset.v51Sig === sig) return;
    if (prevWrap) prevWrap.remove();

    effUid++;
    var W = 420, H = 222;
    var padL = 38, padR = 14, padT = 28, padB = 38;
    var plotW = W - padL - padR;
    var plotH = H - padT - padB;
    var baseY = padT + plotH;

    var wrap = document.createElement("div");
    wrap.className = "v5-eff-chart-wrap";
    wrap.dataset.v51Sig = sig;

    var head = document.createElement("div");
    head.className = "v5-eff-chart-head";
    head.innerHTML =
      '<span class="v5-eff-chart-title">Efectividad por rango</span>' +
      '<span class="v5-eff-chart-legend">' +
        '<span><i class="v5-eff-dot" style="background:' + (claro ? "#0e7a4b" : "#1ec87d") + '"></i>Alta</span>' +
        '<span><i class="v5-eff-dot" style="background:#f4b942"></i>Media</span>' +
        '<span><i class="v5-eff-dot" style="background:' + (claro ? "#c63826" : "#ef5d48") + '"></i>Baja</span>' +
      '</span>';

    var svg = svgEl("svg", {
      viewBox: "0 0 " + W + " " + H,
      class: "v5-eff-combo-svg",
      role: "img",
      "aria-label": "Grafico de efectividad por nivel de confianza"
    });

    var defs = svgEl("defs");
    var grads = [
      { id: "v5cHi_" + effUid,  c1: claro ? "#10945a" : "#1ec87d", c2: claro ? "#0b5e39" : "#0b4d31" },
      { id: "v5cMid_" + effUid, c1: "#f4b942",                      c2: claro ? "#bd790b" : "#6c490c" },
      { id: "v5cLo_" + effUid,  c1: claro ? "#d14634" : "#ef5d48", c2: claro ? "#8e281b" : "#6a2016" }
    ];
    grads.forEach(function (g) {
      var lg = svgEl("linearGradient", { id: g.id, x1: "0", y1: "0", x2: "0", y2: "1" });
      lg.appendChild(svgEl("stop", { offset: "0%", "stop-color": g.c1, "stop-opacity": 1 }));
      lg.appendChild(svgEl("stop", { offset: "100%", "stop-color": g.c2, "stop-opacity": 0.65 }));
      defs.appendChild(lg);
    });

    var ag = svgEl("linearGradient", { id: "v5cArea_" + effUid, x1: "0", y1: "0", x2: "0", y2: "1" });
    ag.appendChild(svgEl("stop", { offset: "0%", "stop-color": claro ? "#1c6eb0" : "#75b2e6", "stop-opacity": 0.28 }));
    ag.appendChild(svgEl("stop", { offset: "100%", "stop-color": claro ? "#1c6eb0" : "#75b2e6", "stop-opacity": 0.01 }));
    defs.appendChild(ag);
    svg.appendChild(defs);

    var gridCol = claro ? "rgba(16,36,62,0.14)" : "rgba(245,247,242,0.14)";
    var inkMain = claro ? "#10243e" : "#f5f7f2";
    var inkMute = claro ? "#4b627d" : "#98b3a6";
    var lineCol = claro ? "#1c6eb0" : "#75b2e6";

    // Lineas guia horizontales
    [0, 25, 50, 75, 100].forEach(function (tick) {
      var y = baseY - (tick / 100) * plotH;
      var isHalf = tick === 50;
      svg.appendChild(svgEl("line", {
        x1: padL, y1: y, x2: W - padR, y2: y,
        stroke: isHalf ? "#f4b942" : gridCol,
        "stroke-opacity": isHalf ? 0.65 : 1,
        "stroke-width": isHalf ? 1.4 : 1,
        "stroke-dasharray": tick === 0 ? "none" : (isHalf ? "5 4" : "3 4")
      }));
      var tx = svgEl("text", {
        x: padL - 6, y: y + 3.5, "text-anchor": "end",
        fill: isHalf ? "#f4b942" : inkMute,
        "font-size": 9.5, "font-weight": isHalf ? 800 : 600,
        "font-family": "JetBrains Mono, ui-monospace, monospace"
      });
      tx.textContent = tick + "%";
      svg.appendChild(tx);
    });

    var slot = plotW / items.length;
    var barW = Math.min(48, Math.max(18, slot * 0.56));
    var pts = [];

    items.forEach(function (it, idx) {
      var cx = padL + slot * idx + slot / 2;
      var h = Math.max(3, (it.pct / 100) * plotH);
      var y = baseY - h;
      var bx = cx - barW / 2;
      pts.push([cx, y]);

      var gid = it.pct >= 62 ? "v5cHi_" + effUid : (it.pct >= 45 ? "v5cMid_" + effUid : "v5cLo_" + effUid);
      var lipCol = it.pct >= 62 ? (claro ? "#0e7a4b" : "#4cf0a4") : (it.pct >= 45 ? "#ffd46b" : (claro ? "#c63826" : "#ff8977"));

      // Carril de fondo
      svg.appendChild(svgEl("rect", {
        x: bx, y: padT, width: barW, height: plotH, rx: 4,
        fill: claro ? "rgba(16,36,62,0.05)" : "rgba(255,255,255,0.04)"
      }));

      // Barra principal animada
      var bar = svgEl("rect", {
        x: bx, y: y, width: barW, height: h, rx: 4,
        fill: "url(#" + gid + ")",
        class: "v5-eff-svg-bar"
      });
      bar.style.animationDelay = (idx * 65) + "ms";
      svg.appendChild(bar);

      // Filo superior de transmision
      svg.appendChild(svgEl("rect", {
        x: bx, y: y, width: barW, height: 2.5, rx: 1,
        fill: lipCol, class: "v5-eff-svg-fade"
      }));

      // Valor %
      var valT = svgEl("text", {
        x: cx, y: Math.max(14, y - 7), "text-anchor": "middle",
        fill: inkMain, "font-size": 13.5, "font-weight": 900,
        "font-family": "Big Shoulders Display, sans-serif",
        class: "v5-eff-svg-fade"
      });
      valT.textContent = (Math.round(it.pct * 10) / 10) + "%";
      svg.appendChild(valT);

      // Etiqueta eje X
      var lblT = svgEl("text", {
        x: cx, y: baseY + 18, "text-anchor": "middle",
        fill: inkMute, "font-size": 9.2, "font-weight": 700,
        "font-family": "JetBrains Mono, ui-monospace, monospace"
      });
      lblT.textContent = it.label.toUpperCase();
      svg.appendChild(lblT);
    });

    // Area + linea conectora suave
    if (pts.length >= 2) {
      var dArea = "M " + pts[0][0] + " " + baseY + " ";
      pts.forEach(function (p) { dArea += "L " + p[0] + " " + p[1] + " "; });
      dArea += "L " + pts[pts.length - 1][0] + " " + baseY + " Z";
      svg.appendChild(svgEl("path", { d: dArea, fill: "url(#v5cArea_" + effUid + ")", class: "v5-eff-svg-fade" }));

      svg.appendChild(svgEl("polyline", {
        points: pts.map(function (p) { return p[0].toFixed(1) + "," + p[1].toFixed(1); }).join(" "),
        fill: "none",
        stroke: lineCol,
        "stroke-width": 2.4,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
        class: "v5-eff-svg-fade"
      }));

      pts.forEach(function (p) {
        svg.appendChild(svgEl("circle", { cx: p[0], cy: p[1], r: 5.5, fill: lineCol, "fill-opacity": 0.25 }));
        svg.appendChild(svgEl("circle", {
          cx: p[0], cy: p[1], r: 3,
          fill: lineCol, stroke: claro ? "#fbf8f1" : "#071a13", "stroke-width": 1.5
        }));
      });
    }

    wrap.appendChild(head);
    wrap.appendChild(svg);
    container.insertBefore(wrap, container.firstChild);
  }

  function enhanceAciertosAll() {
    if (effLock) return;
    effLock = true;
    try {
      var conf = document.getElementById("eff-por-confianza");
      if (conf) buildEffComboChart(conf);

      document.querySelectorAll("#subpanel-efectividad svg, #panel-modelo svg").forEach(function (s) {
        if (!s.classList.contains("v5-eff-combo-svg")) beautifyExistingEffSvg(s);
      });
    } finally {
      effLock = false;
    }
  }

  function applyAllV51() {
    hideParatesControl();
    hideParticipantesControl();
    hideClubTextFilter();
    enhanceAciertosAll();
  }

  function boot() {
    applyAllV51();
    setTimeout(applyAllV51, 250);
    setTimeout(applyAllV51, 800);

    document.addEventListener("click", function () {
      setTimeout(applyAllV51, 80);
    });

    if ("MutationObserver" in window) {
      var timer = null;
      var schedule = function () {
        if (effLock) return;
        clearTimeout(timer);
        timer = setTimeout(applyAllV51, 120);
      };

      var effPanel = document.getElementById("panel-modelo");
      if (effPanel) new MutationObserver(schedule).observe(effPanel, { childList: true, subtree: true });

      var simPanel = document.getElementById("panel-simulador");
      if (simPanel) new MutationObserver(schedule).observe(simPanel, { childList: true, subtree: true });

      var rankPanel = document.getElementById("panel-ranking");
      if (rankPanel) new MutationObserver(schedule).observe(rankPanel, { childList: true, subtree: true });

      new MutationObserver(function () {
        setTimeout(enhanceAciertosAll, 40);
      }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
