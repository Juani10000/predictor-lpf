(() => {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const XLINK_NS = "http://www.w3.org/1999/xlink";

  const mapState = {
    ctx: null,
    modo: "modelo", // "modelo" | "historico"
    soloActivos: true,
    zoom: false,
    selectedName: "",
  };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function svgEl(tag, attrs = {}) {
    const node = document.createElementNS(SVG_NS, tag);
    Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, String(v)));
    return node;
  }

  function clip(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function metricasClub(eq) {
    if (mapState.modo === "historico") {
      return {
        x: eq.gf_prom,
        y: eq.ga_prom, // menor = mejor defensa (va arriba)
        xTxt: `${eq.gf_prom.toFixed(2)}`,
        yTxt: `${eq.ga_prom.toFixed(2)}`,
        xLabel: "GF/PJ",
        yLabel: "GC/PJ",
        scoreTotal: eq.gf_prom - eq.ga_prom,
        abiertos: eq.gf_prom + eq.ga_prom,
      };
    }
    const atkM = Math.exp(eq.atk);
    const defM = Math.exp(eq.def);
    return {
      x: atkM,
      y: defM, // menor = mejor defensa (va arriba)
      xTxt: `${atkM.toFixed(2)}x`,
      yTxt: `${defM.toFixed(2)}x`,
      xLabel: "Ataque",
      yLabel: "Goles rec.",
      scoreTotal: eq.atk - eq.def,
      abiertos: atkM + defM,
    };
  }

  function cuadrante(m, avgX, avgY) {
    const goodAtk = m.x >= avgX;
    const goodDef = m.y <= avgY;
    if (goodAtk && goodDef) return { nombre: "Dominante", cls: "q-dom", desc: "Ataca por encima de la media y concede menos goles." };
    if (goodAtk && !goodDef) return { nombre: "Ofensivo", cls: "q-of", desc: "Genera más ataque, aunque concede más de la media." };
    if (!goodAtk && goodDef) return { nombre: "Sólido atrás", cls: "q-def", desc: "Recibe pocos goles, con menor producción ofensiva." };
    return { nombre: "Bajo la media", cls: "q-low", desc: "Por debajo del promedio tanto en ataque como en defensa." };
  }

  function obtenerLista() {
    const equipos = mapState.ctx.datos.equipos || [];
    return equipos.filter((e) => !mapState.soloActivos || e.activo);
  }

  function poblarSelector(lista) {
    const sel = document.getElementById("mapa-club-sel");
    if (!sel) return;
    const prev = mapState.selectedName;
    sel.replaceChildren();

    const ordenados = lista.slice().sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    ordenados.forEach((eq) => {
      sel.append(new Option(eq.activo ? eq.nombre : `${eq.nombre} (hist.)`, eq.nombre));
    });

    if (prev && ordenados.some((e) => e.nombre === prev)) {
      sel.value = prev;
    } else if (ordenados.length) {
      const top = lista.slice().sort((a, b) => b.elo - a.elo)[0];
      mapState.selectedName = top ? top.nombre : ordenados[0].nombre;
      sel.value = mapState.selectedName;
    } else {
      mapState.selectedName = "";
    }
  }

  function renderResumen(lista, avgX, avgY) {
    const cont = document.getElementById("mapa-resumen");
    if (!cont) return;
    cont.replaceChildren();
    if (!lista.length) return;

    const conM = lista.map((eq) => ({ eq, m: metricasClub(eq) }));
    const mejorAtk = conM.slice().sort((a, b) => b.m.x - a.m.x)[0];
    const mejorDef = conM.slice().sort((a, b) => a.m.y - b.m.y)[0];
    const masComp = conM.slice().sort((a, b) => b.m.scoreTotal - a.m.scoreTotal)[0];
    const masAbierto = conM.slice().sort((a, b) => b.m.abiertos - a.m.abiertos)[0];

    const items = [
      { titulo: "Mejor ataque", item: mejorAtk, valor: mejorAtk.m.xTxt },
      { titulo: "Mejor defensa", item: mejorDef, valor: mejorDef.m.yTxt },
      { titulo: "Más completo", item: masComp, valor: cuadrante(masComp.m, avgX, avgY).nombre },
      { titulo: "Más abierto", item: masAbierto, valor: mapState.modo === "historico" ? `${masAbierto.m.abiertos.toFixed(2)} G/PJ` : "Alto ritmo" },
    ];

    items.forEach(({ titulo, item, valor }) => {
      const card = el("button", "map-kpi-btn");
      card.type = "button";
      const top = el("div", "map-kpi-top");
      top.append(el("span", "kpi-label", titulo));
      const body = el("div", "map-kpi-body");
      body.append(mapState.ctx.crearBadge(item.eq.nombre, "sm"));
      const txt = el("div", "map-kpi-txt");
      txt.append(el("strong", "", item.eq.nombre), el("span", "", valor));
      body.append(txt);
      card.append(top, body);
      card.addEventListener("click", () => seleccionarClub(item.eq.nombre));
      cont.append(card);
    });
  }

  function renderDetalle(lista, avgX, avgY) {
    const cont = document.getElementById("mapa-detalle");
    if (!cont) return;
    cont.replaceChildren();

    const eq = lista.find((e) => e.nombre === mapState.selectedName);
    if (!eq) {
      cont.append(el("p", "muted", "Tocá cualquier escudo del gráfico para ver el detalle del club."));
      return;
    }

    const m = metricasClub(eq);
    const q = cuadrante(m, avgX, avgY);

    const head = el("div", "map-det-head");
    const left = el("div", "map-det-club");
    left.append(mapState.ctx.crearBadge(eq.nombre, "lg"));
    const names = el("div");
    names.append(
      el("div", "map-det-name", eq.nombre),
      el("div", "muted", `Elo ${eq.elo.toFixed(1)} · ${eq.pj} partidos`)
    );
    left.append(names);
    head.append(left, el("span", `quad-pill ${q.cls}`, q.nombre));

    const desc = el("p", "map-det-desc", q.desc);

    const stats = el("div", "map-det-stats");
    const addStat = (lbl, val) => {
      const box = el("div", "mini-stat");
      box.append(el("span", "", lbl), el("strong", "", val));
      stats.append(box);
    };
    if (mapState.modo === "historico") {
      addStat("Goles a favor", `${eq.gf_prom.toFixed(2)}/PJ`);
      addStat("Goles en contra", `${eq.ga_prom.toFixed(2)}/PJ`);
    } else {
      addStat("Ataque (vs media)", `${Math.exp(eq.atk).toFixed(2)}x`);
      addStat("Goles rec. (vs media)", `${Math.exp(eq.def).toFixed(2)}x`);
    }
    addStat("Pts EMA", eq.ema_pts.toFixed(2));
    addStat("Balance G-E-P", `${eq.g}-${eq.e}-${eq.p}`);

    const foot = el("div", "map-det-foot");
    const racha = el("div", "map-det-form");
    racha.append(el("span", "muted", "Últimos 5"), mapState.ctx.crearFormPills(eq.ultimos_5));

    const btnSim = el("button", "btn btn-primary", "Abrir en Simulador");
    btnSim.type = "button";
    btnSim.addEventListener("click", () => {
      const rival = eq.nombre === "Boca Juniors" ? "River Plate" : "Boca Juniors";
      mapState.ctx.abrirEnSimulador(eq.nombre, rival);
    });

    foot.append(racha, btnSim);
    cont.append(head, desc, stats, foot);
  }

  function crearNodoClub(eq, px, py, isSelected, hasSelection) {
    const g = svgEl("g", {
      class: isSelected ? "map-node selected" : "map-node",
      tabindex: "0",
      role: "button",
      "aria-label": `${eq.nombre}, Elo ${eq.elo.toFixed(1)}`,
    });
    if (hasSelection && !isSelected) {
      g.setAttribute("opacity", "0.42");
    }

    const r = isSelected ? 19 : 13;
    const sz = isSelected ? 30 : 21;

    if (isSelected) {
      g.append(svgEl("circle", {
        cx: px,
        cy: py,
        r: r + 5,
        fill: "rgba(56, 189, 248, 0.16)",
        stroke: "var(--v2-accent)",
        "stroke-width": 1.6,
      }));
    }

    g.append(svgEl("circle", {
      cx: px,
      cy: py,
      r,
      fill: isSelected ? "var(--v2-card-2)" : "rgba(15, 23, 42, 0.9)",
      stroke: isSelected ? "var(--v2-accent)" : "rgba(226, 232, 240, 0.25)",
      "stroke-width": isSelected ? 2 : 1,
    }));

    const st = mapState.ctx.clubStyle(eq.nombre);
    const agregarFallback = () => {
      const bg = svgEl("circle", {
        cx: px,
        cy: py,
        r: r - 1.5,
        fill: "var(--v2-border)",
        stroke: "rgba(56, 189, 248, 0.55)",
        "stroke-width": 1,
      });
      const txt = svgEl("text", {
        x: px,
        y: py + 3.5,
        fill: "#f8fafc",
        "font-size": isSelected ? 9.5 : 7.5,
        "font-weight": 800,
        "text-anchor": "middle",
      });
      txt.textContent = st.code;
      g.append(bg, txt);
    };

    if (eq.escudo) {
      const img = svgEl("image", {
        x: px - sz / 2,
        y: py - sz / 2,
        width: sz,
        height: sz,
        preserveAspectRatio: "xMidYMid meet",
        href: eq.escudo,
      });
      img.setAttributeNS(XLINK_NS, "xlink:href", eq.escudo);
      img.addEventListener("error", () => {
        img.remove();
        agregarFallback();
      }, { once: true });
      g.append(img);
    } else {
      agregarFallback();
    }

    if (isSelected || mapState.zoom) {
      const tag = svgEl("text", {
        x: px,
        y: py + r + (isSelected ? 14 : 10),
        fill: isSelected ? "#f8fafc" : "var(--v2-text-soft)",
        "font-size": isSelected ? 10.5 : 8,
        "font-weight": isSelected ? 800 : 700,
        "text-anchor": "middle",
      });
      tag.textContent = isSelected ? eq.nombre : st.code;
      g.append(tag);
    }

    const activar = () => seleccionarClub(eq.nombre);
    g.addEventListener("click", activar);
    g.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        activar();
      }
    });

    return g;
  }

  function renderGrafico(lista) {
    const wrap = document.getElementById("mapa-svg-wrap");
    if (!wrap) return;
    wrap.replaceChildren();
    wrap.classList.toggle("zoomed", mapState.zoom);

    if (!lista.length) {
      wrap.append(el("p", "muted", "No hay equipos para mostrar."));
      return { avgX: 1, avgY: 1 };
    }

    const pts = lista.map((eq) => ({ eq, m: metricasClub(eq) }));
    const xs = pts.map((p) => p.m.x);
    const ys = pts.map((p) => p.m.y);

    const avgX = xs.reduce((a, b) => a + b, 0) / xs.length;
    const avgY = ys.reduce((a, b) => a + b, 0) / ys.length;

    const rawMinX = Math.min(...xs);
    const rawMaxX = Math.max(...xs);
    const rawMinY = Math.min(...ys);
    const rawMaxY = Math.max(...ys);

    const spanX = (rawMaxX - rawMinX) || 0.4;
    const spanY = (rawMaxY - rawMinY) || 0.4;
    const xMin = rawMinX - spanX * 0.14;
    const xMax = rawMaxX + spanX * 0.14;
    const yMin = Math.max(0.05, rawMinY - spanY * 0.14);
    const yMax = rawMaxY + spanY * 0.14;

    const W = 460;
    const H = 400;
    const padL = 46;
    const padR = 18;
    const padT = 26;
    const padB = 42;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const xOf = (v) => padL + ((v - xMin) / (xMax - xMin || 1)) * plotW;
    // Menor goles recibidos (mejor defensa) va arriba
    const yOf = (v) => padT + ((v - yMin) / (yMax - yMin || 1)) * plotH;

    const cxAvg = clip(xOf(avgX), padL, padL + plotW);
    const cyAvg = clip(yOf(avgY), padT, padT + plotH);

    const svg = svgEl("svg", {
      viewBox: `0 0 ${W} ${H}`,
      role: "img",
      "aria-label": "Mapa de ataque contra defensa de la Liga Profesional",
    });

    // Cuadrante dominante sutil
    svg.append(svgEl("rect", {
      x: cxAvg,
      y: padT,
      width: Math.max(0, padL + plotW - cxAvg),
      height: Math.max(0, cyAvg - padT),
      fill: "rgba(16, 185, 129, 0.08)",
    }));
    // Cuadrante bajo la media sutil
    svg.append(svgEl("rect", {
      x: padL,
      y: cyAvg,
      width: Math.max(0, cxAvg - padL),
      height: Math.max(0, padT + plotH - cyAvg),
      fill: "rgba(244, 63, 94, 0.05)",
    }));

    // Grilla
    for (let i = 0; i <= 4; i++) {
      const xv = xMin + (i / 4) * (xMax - xMin);
      const px = xOf(xv);
      svg.append(svgEl("line", {
        x1: px, y1: padT, x2: px, y2: padT + plotH,
        stroke: "rgba(148, 163, 184, 0.12)", "stroke-width": 1,
      }));
      const lx = svgEl("text", {
        x: px, y: padT + plotH + 16,
        fill: "var(--v2-muted)", "font-size": 9.5, "text-anchor": "middle",
      });
      lx.textContent = mapState.modo === "historico" ? xv.toFixed(2) : `${xv.toFixed(2)}x`;
      svg.append(lx);

      const yv = yMin + (i / 4) * (yMax - yMin);
      const py = yOf(yv);
      svg.append(svgEl("line", {
        x1: padL, y1: py, x2: padL + plotW, y2: py,
        stroke: "rgba(148, 163, 184, 0.12)", "stroke-width": 1,
      }));
      const ly = svgEl("text", {
        x: padL - 7, y: py + 3.5,
        fill: "var(--v2-muted)", "font-size": 9.5, "text-anchor": "end",
      });
      ly.textContent = mapState.modo === "historico" ? yv.toFixed(2) : `${yv.toFixed(2)}x`;
      svg.append(ly);
    }

    // Marco
    svg.append(svgEl("rect", {
      x: padL, y: padT, width: plotW, height: plotH,
      fill: "none", stroke: "rgba(148, 163, 184, 0.28)", "stroke-width": 1,
    }));

    // Lineas de promedio
    svg.append(svgEl("line", {
      x1: cxAvg, y1: padT, x2: cxAvg, y2: padT + plotH,
      stroke: "var(--v2-accent)", "stroke-width": 1.3, "stroke-dasharray": "4 4", opacity: 0.75,
    }));
    svg.append(svgEl("line", {
      x1: padL, y1: cyAvg, x2: padL + plotW, y2: cyAvg,
      stroke: "var(--v2-accent)", "stroke-width": 1.3, "stroke-dasharray": "4 4", opacity: 0.75,
    }));

    // Etiquetas de cuadrantes
    const qLabels = [
      { x: padL + plotW - 6, y: padT + 14, anchor: "end", color: "var(--v2-accent)", txt: "DOMINANTES" },
      { x: padL + 6, y: padT + 14, anchor: "start", color: "var(--v2-data-2)", txt: "SÓLIDOS ATRÁS" },
      { x: padL + plotW - 6, y: padT + plotH - 7, anchor: "end", color: "var(--v2-gold)", txt: "OFENSIVOS" },
      { x: padL + 6, y: padT + plotH - 7, anchor: "start", color: "var(--v2-rival)", txt: "BAJO LA MEDIA" },
    ];
    qLabels.forEach((ql) => {
      const t = svgEl("text", {
        x: ql.x, y: ql.y,
        fill: ql.color, "font-size": 8.5, "font-weight": 800,
        "text-anchor": ql.anchor, opacity: 0.85,
      });
      t.textContent = ql.txt;
      svg.append(t);
    });

    // Titulos de ejes
    const xTitle = svgEl("text", {
      x: padL + plotW / 2, y: H - 8,
      fill: "var(--v2-text-soft)", "font-size": 10.5, "font-weight": 700, "text-anchor": "middle",
    });
    xTitle.textContent = mapState.modo === "historico"
      ? "Goles a favor por partido (derecha = mejor ataque)"
      : "Poder ofensivo relativo (derecha = mejor ataque)";
    svg.append(xTitle);

    const yTitle = svgEl("text", {
      x: 13, y: padT + plotH / 2,
      fill: "var(--v2-text-soft)", "font-size": 10.5, "font-weight": 700, "text-anchor": "middle",
      transform: `rotate(-90 13 ${padT + plotH / 2})`,
    });
    yTitle.textContent = mapState.modo === "historico"
      ? "Goles en contra/PJ (arriba = mejor defensa)"
      : "Goles recibidos rel. (arriba = mejor defensa)";
    svg.append(yTitle);

    const notaProm = svgEl("text", {
      x: padL + plotW, y: padT - 9,
      fill: "var(--v2-muted)", "font-size": 9, "text-anchor": "end",
    });
    notaProm.textContent = mapState.modo === "historico"
      ? `Promedio: ${avgX.toFixed(2)} GF / ${avgY.toFixed(2)} GC`
      : `Promedio grupo: ${avgX.toFixed(2)}x / ${avgY.toFixed(2)}x`;
    svg.append(notaProm);

    // Ordenar para que el club seleccionado quede siempre arriba
    const selObj = pts.find((p) => p.eq.nombre === mapState.selectedName);
    const hasSel = Boolean(selObj);
    if (selObj) {
      const sx = xOf(selObj.m.x);
      const sy = yOf(selObj.m.y);
      svg.append(svgEl("line", {
        x1: sx, y1: sy, x2: sx, y2: padT + plotH,
        stroke: "rgba(125, 211, 252, 0.45)", "stroke-width": 1, "stroke-dasharray": "2 3",
      }));
      svg.append(svgEl("line", {
        x1: padL, y1: sy, x2: sx, y2: sy,
        stroke: "rgba(125, 211, 252, 0.45)", "stroke-width": 1, "stroke-dasharray": "2 3",
      }));
    }

    const ordenRender = pts.slice().sort((a, b) => {
      if (a.eq.nombre === mapState.selectedName) return 1;
      if (b.eq.nombre === mapState.selectedName) return -1;
      return a.eq.elo - b.eq.elo;
    });

    ordenRender.forEach(({ eq, m }) => {
      svg.append(crearNodoClub(eq, xOf(m.x), yOf(m.y), eq.nombre === mapState.selectedName, hasSel));
    });

    wrap.append(svg);
    return { avgX, avgY };
  }

  function seleccionarClub(nombre) {
    mapState.selectedName = nombre;
    const sel = document.getElementById("mapa-club-sel");
    if (sel) sel.value = nombre;
    render();
  }

  function render() {
    if (!mapState.ctx) return;
    const lista = obtenerLista();
    poblarSelector(lista);
    const { avgX, avgY } = renderGrafico(lista);
    renderResumen(lista, avgX, avgY);
    renderDetalle(lista, avgX, avgY);
  }

  function init(ctx) {
    mapState.ctx = ctx;
    const selModo = document.getElementById("mapa-modo");
    const selClub = document.getElementById("mapa-club-sel");
    const chkAct = document.getElementById("chk-mapa-activos");
    const btnZoom = document.getElementById("btn-mapa-zoom");

    if (selModo) {
      selModo.addEventListener("change", () => {
        mapState.modo = selModo.value;
        render();
      });
    }
    if (selClub) {
      selClub.addEventListener("change", () => {
        mapState.selectedName = selClub.value;
        render();
      });
    }
    if (chkAct) {
      chkAct.addEventListener("change", () => {
        mapState.soloActivos = chkAct.checked;
        render();
      });
    }
    if (btnZoom) {
      btnZoom.addEventListener("click", () => {
        mapState.zoom = !mapState.zoom;
        btnZoom.textContent = mapState.zoom ? "Ajustar vista" : "Acercar";
        render();
      });
    }

    render();
  }

  window.LPFMapa = { init, render };
})();