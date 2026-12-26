(() => {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const ETIQ_RES = { L: "Local", E: "Empate", V: "Visit." };

  const effState = {
    ctx: null,
    data: null,
    metricaSerie: "acc", // "acc" | "ll"
    scrubIdx: 0,
    calSelIdx: 0,
    anioSelIdx: 0,
    filtroUlt: "todos", // "todos" | "aciertos" | "fallos"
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

  function activarSubtab(subId) {
    document.querySelectorAll(".subtab-btn").forEach((btn) => {
      const act = btn.dataset.subtab === subId;
      btn.classList.toggle("active", act);
      btn.setAttribute("aria-selected", act ? "true" : "false");
    });
    document.querySelectorAll(".subtab-panel").forEach((panel) => {
      panel.classList.toggle("active", panel.id === `subpanel-${subId}`);
    });
  }

  function renderKpis() {
    const d = effState.data;
    const r = d.resumen;

    const meta = document.getElementById("eff-meta");
    if (meta) {
      meta.textContent =
        `${d.total_evaluados.toLocaleString("es-AR")} partidos evaluados fuera de muestra ` +
        `(${d.fecha_inicio_eval} a ${d.datos_hasta}) con ${d.bloques_reajuste} reajustes progresivos.`;
    }

    const kpis = document.getElementById("eff-kpis");
    if (kpis) {
      kpis.replaceChildren();
      const addKpi = (lbl, val, sub, good) => {
        const c = el("div", "eff-kpi");
        c.append(el("div", "kpi-label", lbl), el("div", "kpi-value", val));
        const s = el("div", good ? "kpi-sub good" : "kpi-sub", sub);
        c.append(s);
        kpis.append(c);
      };

      const diffAcc = r.acc_1x2 - r.acc_baseline;
      addKpi(
        "Acierto 1X2",
        `${r.acc_1x2.toFixed(1)}%`,
        `${diffAcc >= 0 ? "+" : ""}${diffAcc.toFixed(1)} pp vs base (${r.acc_baseline.toFixed(1)}%)`,
        diffAcc > 0
      );

      addKpi(
        "Confianza >=50%",
        r.acc_alta_conf != null ? `${r.acc_alta_conf.toFixed(1)}%` : "-",
        `${r.n_alta_conf.toLocaleString("es-AR")} partidos | Top 2: ${r.acc_doble_op.toFixed(1)}%`,
        r.acc_alta_conf != null && r.acc_alta_conf > r.acc_1x2
      );

      const diffLL = r.logloss_v3 - r.logloss_baseline;
      addKpi(
        "Log Loss V3",
        r.logloss_v3.toFixed(4),
        `${diffLL.toFixed(4)} vs base (${r.logloss_baseline.toFixed(4)})`,
        diffLL < 0
      );

      const diffRps = r.rps_v3 - r.rps_baseline;
      addKpi(
        "RPS V3",
        r.rps_v3.toFixed(4),
        `${diffRps.toFixed(4)} vs base (${r.rps_baseline.toFixed(4)})`,
        diffRps < 0
      );
    }

    const rachas = document.getElementById("eff-rachas");
    if (rachas) {
      rachas.replaceChildren();
      [
        ["Últ. 20", r.racha_20],
        ["Últ. 50", r.racha_50],
        ["Últ. 100", r.racha_100],
      ].forEach(([lbl, obj]) => {
        if (!obj) return;
        const box = el("div", "eff-racha-box");
        box.append(
          el("span", "muted", lbl),
          el("strong", "", `${obj.pct.toFixed(1)}%`),
          el("small", "muted", `${obj.aciertos}/${obj.total}`)
        );
        rachas.append(box);
      });
    }
  }

  function renderReadoutSerie() {
    const readout = document.getElementById("eff-serie-readout");
    const serie = effState.data.serie_temporal || [];
    if (!readout || !serie.length) return;
    const pt = serie[clip(effState.scrubIdx, 0, serie.length - 1)];
    const [fecha, nAcum, accAcum, accMov, baseAcum, llAcum, llBase, rpsMov] = pt;

    readout.replaceChildren();
    if (effState.metricaSerie === "acc") {
      readout.append(
        el("strong", "", `${fecha} (${nAcum} PJ)`),
        el("span", "eff-tag celeste", `Acum: ${accAcum.toFixed(1)}%`),
        el("span", "eff-tag green", `Móv. 100: ${accMov.toFixed(1)}%`),
        el("span", "eff-tag gold", `Base: ${baseAcum.toFixed(1)}%`)
      );
    } else {
      readout.append(
        el("strong", "", `${fecha} (${nAcum} PJ)`),
        el("span", "eff-tag celeste", `Log Loss V3: ${llAcum.toFixed(4)}`),
        el("span", "eff-tag gold", `Base: ${llBase.toFixed(4)}`),
        el("span", "eff-tag green", `RPS 100: ${rpsMov.toFixed(4)}`)
      );
    }
  }

  function renderSerie() {
    const wrap = document.getElementById("eff-chart-serie");
    const slider = document.getElementById("eff-serie-slider");
    const legend = document.getElementById("eff-serie-legend");
    if (!wrap) return;
    wrap.replaceChildren();

    const serie = effState.data.serie_temporal || [];
    if (!serie.length) {
      wrap.append(el("p", "muted", "Sin datos suficientes para la curva histórica."));
      return;
    }

    if (slider) {
      slider.max = String(Math.max(0, serie.length - 1));
      effState.scrubIdx = clip(effState.scrubIdx, 0, serie.length - 1);
      slider.value = String(effState.scrubIdx);
    }

    if (legend) {
      legend.replaceChildren();
      const addLeg = (cls, txt) => {
        const s = el("span");
        s.append(el("span", `eff-dot ${cls}`), document.createTextNode(txt));
        legend.append(s);
      };
      if (effState.metricaSerie === "acc") {
        addLeg("celeste", "Acumulado V3");
        addLeg("green", "Ventana 100 PJ");
        addLeg("gold", "Baseline");
      } else {
        addLeg("celeste", "Log Loss V3 (menor=mejor)");
        addLeg("gold", "Baseline");
      }
    }

    const W = 420;
    const H = 205;
    const padL = 42;
    const padR = 14;
    const padT = 16;
    const padB = 30;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const esAcc = effState.metricaSerie === "acc";
    const vals = serie.flatMap((pt) => (esAcc ? [pt[2], pt[3], pt[4]] : [pt[5], pt[6]]));
    let minY = Math.min(...vals);
    let maxY = Math.max(...vals);
    const padVal = Math.max((maxY - minY) * 0.14, esAcc ? 2.5 : 0.01);
    minY -= padVal;
    maxY += padVal;

    const xOf = (i) => (serie.length === 1 ? padL + plotW / 2 : padL + (i / (serie.length - 1)) * plotW);
    const yOf = (v) => padT + ((maxY - v) / (maxY - minY || 1)) * plotH;

    const svg = svgEl("svg", {
      viewBox: `0 0 ${W} ${H}`,
      role: "img",
      "aria-label": esAcc ? "Evolución del acierto histórico" : "Evolución del Log Loss histórico",
    });

    for (let g = 0; g <= 3; g++) {
      const yv = minY + (g / 3) * (maxY - minY);
      const y = yOf(yv);
      svg.append(svgEl("line", {
        x1: padL, y1: y, x2: padL + plotW, y2: y,
        stroke: "rgba(148,163,184,0.14)", "stroke-width": 1,
      }));
      const lbl = svgEl("text", {
        x: padL - 6, y: y + 3.5,
        fill: "#94a3b8", "font-size": 9.5, "text-anchor": "end",
      });
      lbl.textContent = esAcc ? `${yv.toFixed(0)}%` : yv.toFixed(2);
      svg.append(lbl);
    }

    // Fechas en eje X (inicio, medio, fin)
    [0, Math.floor((serie.length - 1) / 2), serie.length - 1].forEach((idx, posIdx) => {
      if (idx < 0 || idx >= serie.length) return;
      if (posIdx === 1 && serie.length < 3) return;
      const x = xOf(idx);
      const lbl = svgEl("text", {
        x, y: H - 9,
        fill: "#94a3b8", "font-size": 9,
        "text-anchor": posIdx === 0 ? "start" : (posIdx === 2 ? "end" : "middle"),
      });
      lbl.textContent = serie[idx][0].slice(0, 7);
      svg.append(lbl);
    });

    const mkPts = (colIdx) => serie.map((pt, i) => `${xOf(i).toFixed(1)},${yOf(pt[colIdx]).toFixed(1)}`).join(" ");

    if (esAcc) {
      svg.append(svgEl("polyline", {
        points: mkPts(4), fill: "none", stroke: "#f59e0b", "stroke-width": 1.8, "stroke-dasharray": "4 3",
      }));
      svg.append(svgEl("polyline", {
        points: mkPts(3), fill: "none", stroke: "#10b981", "stroke-width": 1.6, opacity: 0.78,
      }));
      svg.append(svgEl("polyline", {
        points: mkPts(2), fill: "none", stroke: "#38bdf8", "stroke-width": 2.4,
      }));
    } else {
      svg.append(svgEl("polyline", {
        points: mkPts(6), fill: "none", stroke: "#f59e0b", "stroke-width": 1.8, "stroke-dasharray": "4 3",
      }));
      svg.append(svgEl("polyline", {
        points: mkPts(5), fill: "none", stroke: "#38bdf8", "stroke-width": 2.4,
      }));
    }

    // Guia vertical del punto seleccionado
    const sx = xOf(effState.scrubIdx);
    const pt = serie[effState.scrubIdx];
    svg.append(svgEl("line", {
      x1: sx, y1: padT, x2: sx, y2: padT + plotH,
      stroke: "rgba(125,211,252,0.5)", "stroke-width": 1.1, "stroke-dasharray": "3 3",
    }));
    svg.append(svgEl("circle", {
      cx: sx, cy: yOf(esAcc ? pt[2] : pt[5]), r: 4.5,
      fill: "#38bdf8", stroke: "#070d19", "stroke-width": 1.6,
    }));
    if (esAcc) {
      svg.append(svgEl("circle", {
        cx: sx, cy: yOf(pt[3]), r: 3.5,
        fill: "#10b981", stroke: "#070d19", "stroke-width": 1.2,
      }));
    }

    wrap.append(svg);
    renderReadoutSerie();
  }

  function renderCalibracion() {
    const wrap = document.getElementById("eff-chart-cal");
    const det = document.getElementById("eff-cal-det");
    if (!wrap) return;
    wrap.replaceChildren();

    const pts = effState.data.calibracion || [];
    if (!pts.length) {
      wrap.append(el("p", "muted", "Sin datos suficientes para calibración."));
      return;
    }

    effState.calSelIdx = clip(effState.calSelIdx, 0, pts.length - 1);

    const W = 400;
    const H = 225;
    const padL = 42;
    const padR = 16;
    const padT = 18;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const minV = 0;
    const maxDato = Math.max(...pts.map((p) => Math.max(p.pred_pct, p.real_pct)), 0);
    const maxV = maxDato > 74 ? 100 : 80;
    const xOf = (v) => padL + (clip(v, minV, maxV) / maxV) * plotW;
    const yOf = (v) => padT + ((maxV - clip(v, minV, maxV)) / maxV) * plotH;

    const svg = svgEl("svg", {
      viewBox: `0 0 ${W} ${H}`,
      role: "img",
      "aria-label": "Gráfico de calibración del modelo actual",
    });

    const ticks = maxV === 100 ? [0, 20, 40, 60, 80, 100] : [0, 20, 40, 60, 80];
    ticks.forEach((tick) => {
      const px = xOf(tick);
      const py = yOf(tick);
      svg.append(svgEl("line", {
        x1: px, y1: padT, x2: px, y2: padT + plotH,
        stroke: "rgba(148,163,184,0.1)", "stroke-width": 1,
      }));
      svg.append(svgEl("line", {
        x1: padL, y1: py, x2: padL + plotW, y2: py,
        stroke: "rgba(148,163,184,0.1)", "stroke-width": 1,
      }));
      const lx = svgEl("text", { x: px, y: padT + plotH + 15, fill: "#94a3b8", "font-size": 9, "text-anchor": "middle" });
      lx.textContent = `${tick}%`;
      svg.append(lx);
      const ly = svgEl("text", { x: padL - 6, y: py + 3.5, fill: "#94a3b8", "font-size": 9, "text-anchor": "end" });
      ly.textContent = `${tick}%`;
      svg.append(ly);
    });

    svg.append(svgEl("line", {
      x1: xOf(0), y1: yOf(0), x2: xOf(maxV), y2: yOf(maxV),
      stroke: "#cbd5e1", "stroke-width": 1.3, "stroke-dasharray": "4 4", opacity: 0.65,
    }));

    const legIdealX = padL + 10;
    const legIdealY = padT + 11;
    svg.append(svgEl("line", {
      x1: legIdealX, y1: legIdealY - 3, x2: legIdealX + 18, y2: legIdealY - 3,
      stroke: "#cbd5e1", "stroke-width": 1.3, "stroke-dasharray": "4 3", opacity: 0.75,
    }));
    const lblIdeal = svgEl("text", {
      x: legIdealX + 23, y: legIdealY,
      fill: "#94a3b8", "font-size": 8.8, "text-anchor": "start",
    });
    lblIdeal.textContent = "Calibración ideal (predicho = real)";
    svg.append(lblIdeal);

    const maxN = Math.max(...pts.map((p) => p.n), 1);
    const polyPts = pts.map((p) => `${xOf(p.pred_pct).toFixed(1)},${yOf(p.real_pct).toFixed(1)}`).join(" ");
    svg.append(svgEl("polyline", { points: polyPts, fill: "none", stroke: "#38bdf8", "stroke-width": 2 }));

    pts.forEach((p, idx) => {
      const sel = idx === effState.calSelIdx;
      const r = 4 + (Math.sqrt(p.n / maxN) * 5.5);
      const g = svgEl("g", { class: "eff-cal-pt", tabindex: "0", role: "button", "aria-label": `Rango ${p.rango}` });
      g.append(svgEl("circle", {
        cx: xOf(p.pred_pct),
        cy: yOf(p.real_pct),
        r: sel ? r + 3 : r,
        fill: sel ? "rgba(56,189,248,0.28)" : "rgba(56,189,248,0.18)",
        stroke: sel ? "#7dd3fc" : "#38bdf8",
        "stroke-width": sel ? 2.2 : 1.4,
      }));
      g.append(svgEl("circle", {
        cx: xOf(p.pred_pct), cy: yOf(p.real_pct), r: sel ? 4 : 3, fill: "#f8fafc",
      }));
      const activar = () => {
        effState.calSelIdx = idx;
        renderCalibracion();
      };
      g.addEventListener("click", activar);
      g.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          activar();
        }
      });
      svg.append(g);
    });

    const xt = svgEl("text", { x: padL + plotW / 2, y: H - 5, fill: "#cbd5e1", "font-size": 9.5, "font-weight": 700, "text-anchor": "middle" });
    xt.textContent = "Probabilidad predicha por el modelo";
    svg.append(xt);

    const yt = svgEl("text", {
      x: 11, y: padT + plotH / 2, fill: "#cbd5e1", "font-size": 9.5, "font-weight": 700, "text-anchor": "middle",
      transform: `rotate(-90 11 ${padT + plotH / 2})`,
    });
    yt.textContent = "Frecuencia real";
    svg.append(yt);

    wrap.append(svg);

    if (det) {
      const selPt = pts[effState.calSelIdx];
      const diff = selPt.real_pct - selPt.pred_pct;
      det.replaceChildren();
      det.append(
        el("strong", "", `Rango ${selPt.rango}`),
        el("span", "muted", ` · Predicho: ${selPt.pred_pct.toFixed(1)}% · Real: ${selPt.real_pct.toFixed(1)}% `),
        el("span", Math.abs(diff) <= 3 ? "eff-tag green" : "eff-tag gold", `Desvío: ${diff >= 0 ? "+" : ""}${diff.toFixed(1)} pp (${selPt.n.toLocaleString("es-AR")} casos${selPt.n < 100 ? " · muestra chica" : ""})`)
      );
    }
  }

  function renderCurvaAnios() {
    const tbodyAnio = document.getElementById("eff-tabla-anio");
    if (!tbodyAnio) return;

    const anios = (effState.data.por_anio || [])
      .slice()
      .sort((a, b) => Number(a.anio) - Number(b.anio));
    if (!anios.length) return;

    let box = document.getElementById("eff-anio-chart-block");
    if (!box) {
      box = el("div", "eff-anio-chart-block");
      box.id = "eff-anio-chart-block";
      box.style.margin = "0 0 14px";

      const intro = el(
        "p",
        "muted",
        "Porcentaje de aciertos año por año. Tocá un punto para ver el detalle y cómo cambió respecto al año anterior."
      );
      intro.style.margin = "0 0 8px";
      intro.style.fontSize = "13px";

      const chartWrap = el("div", "svg-chart-wrap");
      chartWrap.id = "eff-chart-anio";

      const detBox = el("div", "eff-cal-det");
      detBox.id = "eff-anio-det";
      detBox.style.marginTop = "8px";

      const legBox = el("div", "eff-legend");
      legBox.id = "eff-anio-legend";
      legBox.style.marginTop = "8px";

      box.append(intro, chartWrap, detBox, legBox);

      const tabla = tbodyAnio.closest("table");
      const anchor = tabla
        ? (tabla.closest(".table-wrap, .table-scroll, .tabla-wrap") || tabla)
        : tbodyAnio;
      if (anchor.parentNode) {
        anchor.parentNode.insertBefore(box, anchor);
      } else {
        return;
      }
    }

    const wrap = document.getElementById("eff-chart-anio");
    const det = document.getElementById("eff-anio-det");
    const legend = document.getElementById("eff-anio-legend");
    if (!wrap) return;
    wrap.replaceChildren();

    effState.anioSelIdx = clip(effState.anioSelIdx, 0, anios.length - 1);

    const baseAcc = Number(effState.data.resumen?.acc_baseline ?? 43.0);
    const vals = anios.map((a) => Number(a.acc_pct));
    const minRaw = Math.min(...vals, baseAcc) - 2.2;
    const maxRaw = Math.max(...vals, baseAcc) + 2.6;
    const spanRaw = Math.max(maxRaw - minRaw, 8);
    const step = spanRaw <= 10 ? 2 : (spanRaw <= 20 ? 4 : 5);
    const minY = Math.floor(minRaw / step) * step;
    const maxY = Math.ceil(maxRaw / step) * step;

    const W = 680;
    const H = 225;
    const padL = 44;
    const padR = 22;
    const padT = 22;
    const padB = 30;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const xOf = (i) => (anios.length === 1 ? padL + plotW / 2 : padL + (i / (anios.length - 1)) * plotW);
    const yOf = (v) => padT + ((maxY - v) / (maxY - minY || 1)) * plotH;

    const svg = svgEl("svg", {
      viewBox: `0 0 ${W} ${H}`,
      role: "img",
      "aria-label": "Evolución anual del porcentaje de acierto",
    });
    svg.style.width = "100%";
    svg.style.height = "auto";
    svg.style.display = "block";

    const defs = svgEl("defs");
    const grad = svgEl("linearGradient", { id: "effAnioGrad", x1: "0", y1: "0", x2: "0", y2: "1" });
    grad.append(
      svgEl("stop", { offset: "0%", "stop-color": "#38bdf8", "stop-opacity": "0.24" }),
      svgEl("stop", { offset: "100%", "stop-color": "#38bdf8", "stop-opacity": "0.01" })
    );
    defs.append(grad);
    svg.append(defs);

    for (let yv = minY; yv <= maxY + 0.001; yv += step) {
      const y = yOf(yv);
      svg.append(svgEl("line", {
        x1: padL, y1: y, x2: padL + plotW, y2: y,
        stroke: "rgba(148,163,184,0.14)", "stroke-width": 1,
      }));
      const ly = svgEl("text", {
        x: padL - 7, y: y + 3.5,
        fill: "#94a3b8", "font-size": 10, "text-anchor": "end",
      });
      ly.textContent = `${yv.toFixed(0)}%`;
      svg.append(ly);
    }

    const yBase = yOf(baseAcc);
    svg.append(svgEl("line", {
      x1: padL, y1: yBase, x2: padL + plotW, y2: yBase,
      stroke: "#f59e0b", "stroke-width": 1.6, "stroke-dasharray": "5 4", opacity: 0.85,
    }));

    const lineCoords = anios.map((a, i) => `${xOf(i).toFixed(1)},${yOf(Number(a.acc_pct)).toFixed(1)}`);
    const yBottom = padT + plotH;
    const areaPath =
      `M ${xOf(0).toFixed(1)},${yBottom.toFixed(1)} ` +
      anios.map((a, i) => `L ${xOf(i).toFixed(1)},${yOf(Number(a.acc_pct)).toFixed(1)}`).join(" ") +
      ` L ${xOf(anios.length - 1).toFixed(1)},${yBottom.toFixed(1)} Z`;

    svg.append(svgEl("path", { d: areaPath, fill: "url(#effAnioGrad)" }));
    svg.append(svgEl("polyline", {
      points: lineCoords.join(" "),
      fill: "none",
      stroke: "#38bdf8",
      "stroke-width": 2.6,
      "stroke-linejoin": "round",
      "stroke-linecap": "round",
    }));

    const mostrarTodosLbl = anios.length <= 15;
    let idxMin = 0;
    let idxMax = 0;
    anios.forEach((a, i) => {
      if (Number(a.acc_pct) < Number(anios[idxMin].acc_pct)) idxMin = i;
      if (Number(a.acc_pct) > Number(anios[idxMax].acc_pct)) idxMax = i;
    });

    anios.forEach((a, idx) => {
      const sel = idx === effState.anioSelIdx;
      const val = Number(a.acc_pct);
      const cx = xOf(idx);
      const cy = yOf(val);
      const arriba = val >= baseAcc;
      const colorPt = arriba ? "#10b981" : "#f59e0b";

      const lx = svgEl("text", {
        x: cx,
        y: H - 10,
        fill: sel ? "#f8fafc" : "#94a3b8",
        "font-size": mostrarTodosLbl ? 10 : 8.5,
        "font-weight": sel ? 700 : 400,
        "text-anchor": "middle",
      });
      lx.textContent = mostrarTodosLbl ? String(a.anio) : `'${String(a.anio).slice(-2)}`;
      svg.append(lx);

      if (sel || mostrarTodosLbl || idx === idxMin || idx === idxMax || idx === anios.length - 1) {
        const valTxt = svgEl("text", {
          x: cx,
          y: cy - (sel ? 11 : 9),
          fill: sel ? "#f8fafc" : "#cbd5e1",
          "font-size": sel ? 10 : 9,
          "font-weight": sel ? 700 : 500,
          "text-anchor": "middle",
        });
        valTxt.textContent = `${val.toFixed(1)}%`;
        svg.append(valTxt);
      }

      const g = svgEl("g", {
        class: "eff-cal-pt",
        tabindex: "0",
        role: "button",
        "aria-label": `Año ${a.anio}: ${val.toFixed(1)}% de acierto en ${a.partidos} partidos`,
      });
      const title = svgEl("title");
      title.textContent = `${a.anio}: ${val.toFixed(1)}% (${a.partidos} PJ)`;
      g.append(title);

      g.append(svgEl("circle", { cx, cy, r: 16, fill: "transparent" }));
      if (sel) {
        g.append(svgEl("circle", {
          cx, cy, r: 8.5,
          fill: "rgba(56,189,248,0.24)",
          stroke: "#7dd3fc",
          "stroke-width": 1.8,
        }));
      }
      g.append(svgEl("circle", {
        cx, cy, r: sel ? 5 : 4,
        fill: colorPt,
        stroke: "#070d19",
        "stroke-width": 1.5,
      }));

      const activar = () => {
        effState.anioSelIdx = idx;
        renderCurvaAnios();
      };
      g.addEventListener("click", activar);
      g.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          activar();
        }
      });
      svg.append(g);
    });

    wrap.append(svg);

    if (det) {
      const selA = anios[effState.anioSelIdx];
      const prevA = effState.anioSelIdx > 0 ? anios[effState.anioSelIdx - 1] : null;
      const diffBase = Number(selA.acc_pct) - baseAcc;
      const llMejor = Number(selA.ll_v3) < Number(selA.ll_base);

      det.replaceChildren();
      det.append(
        el("strong", "", `Año ${selA.anio}`),
        el("span", "muted", ` · ${Number(selA.partidos).toLocaleString("es-AR")} partidos · Acierto: ${Number(selA.acc_pct).toFixed(1)}% `),
        el(
          "span",
          diffBase >= 0 ? "eff-tag green" : "eff-tag gold",
          `${diffBase >= 0 ? "+" : ""}${diffBase.toFixed(1)} pp vs base`
        )
      );
      if (prevA) {
        const diffPrev = Number(selA.acc_pct) - Number(prevA.acc_pct);
        det.append(
          document.createTextNode(" "),
          el(
            "span",
            diffPrev >= 0 ? "eff-tag celeste" : "eff-tag gold",
            `${diffPrev >= 0 ? "+" : ""}${diffPrev.toFixed(1)} pp vs ${prevA.anio}`
          )
        );
      }
      det.append(
        el("span", "muted", ` · Probabilidades: ${llMejor ? "mejor que base" : "debajo de base"}`)
      );
    }

    if (legend) {
      legend.replaceChildren();
      const addLeg = (cls, txt) => {
        const s = el("span");
        s.append(el("span", `eff-dot ${cls}`), document.createTextNode(txt));
        legend.append(s);
      };
      addLeg("celeste", "% acierto por año");
      addLeg("green", "Sobre la base");
      addLeg("gold", `Ref. base (${baseAcc.toFixed(1)}%)`);
    }
  }

  function renderDesgloses() {
    const confWrap = document.getElementById("eff-por-confianza");
    if (confWrap) {
      confWrap.replaceChildren();
      (effState.data.por_confianza || []).forEach((item) => {
        const row = el("div", "eff-bar-row");
        const head = el("div", "eff-bar-head");
        head.append(
          el("strong", "", item.rango),
          el("span", "muted", `${item.partidos.toLocaleString("es-AR")} PJ · Pred. prom. ${item.conf_prom_pct.toFixed(1)}%`),
          el("strong", "eff-val", `${item.acc_pct.toFixed(1)}%`)
        );
        const trk = el("div", "bar-track");
        const fill = el("div", item.acc_pct >= 55 ? "bar-fill green" : "bar-fill");
        fill.style.width = `${clip(item.acc_pct, 4, 100)}%`;
        trk.append(fill);
        row.append(head, trk);
        confWrap.append(row);
      });
    }

    const resWrap = document.getElementById("eff-por-resultado");
    if (resWrap) {
      resWrap.replaceChildren();
      (effState.data.por_resultado || []).forEach((item) => {
        const box = el("div", "eff-res-card");
        box.append(
          el("div", "eff-res-title", item.label),
          el("div", "eff-res-nums", `Real ${item.real_pct.toFixed(1)}% vs Pred. ${item.pred_prom_pct.toFixed(1)}%`),
          el(
            "div",
            "muted",
            item.precision_pct != null
              ? `Cuando eligió ${item.label}: ${item.precision_pct.toFixed(1)}% (${item.predichos} veces)`
              : `No fue la opción principal`
          )
        );
        resWrap.append(box);
      });
    }

    const tbodyAnio = document.getElementById("eff-tabla-anio");
    if (tbodyAnio) {
      tbodyAnio.replaceChildren();
      (effState.data.por_anio || []).slice().reverse().forEach((a) => {
        const tr = el("tr");
        const mejora = a.ll_v3 < a.ll_base;
        tr.append(
          el("td", "", String(a.anio)),
          el("td", "", String(a.partidos)),
          el("td", "", `${a.acc_pct.toFixed(1)}%`),
          el("td", "", a.ll_v3.toFixed(4)),
          el("td", "", a.ll_base.toFixed(4)),
          el("td", "", a.rps_v3.toFixed(4))
        );
        const tdEst = el("td");
        tdEst.append(el("span", mejora ? "badge-ok" : "badge-no", mejora ? "Mejor" : "Debajo"));
        tr.append(tdEst);
        tbodyAnio.append(tr);
      });
    }
  }

  function renderUltimosEvaluados() {
    const wrap = document.getElementById("eff-ultimos-lista");
    if (!wrap) return;
    wrap.replaceChildren();

    const lista = (effState.data.ultimos_evaluados || []).filter((it) => {
      if (effState.filtroUlt === "aciertos") return it.acerto;
      if (effState.filtroUlt === "fallos") return !it.acerto;
      return true;
    });

    if (!lista.length) {
      wrap.append(el("p", "muted", "No hay partidos en este filtro."));
      return;
    }

    lista.forEach((it) => {
      const card = el("div", it.acerto ? "eff-match-item ok" : "eff-match-item fail");

      const top = el("div", "eff-match-top");
      top.append(
        el("span", "muted", it.fecha),
        el("span", it.acerto ? "badge-ok" : "badge-no", it.acerto ? "Acierto" : "Fallo")
      );

      const mid = el("div", "eff-match-mid");
      const sideL = el("div", "eff-club-inline");
      sideL.append(effState.ctx.crearBadge(it.local, "sm"), el("span", "", it.local));
      const score = el("span", "score-badge", `${it.gl} - ${it.gv}`);
      const sideV = el("div", "eff-club-inline away");
      sideV.append(el("span", "", it.visitante), effState.ctx.crearBadge(it.visitante, "sm"));
      mid.append(sideL, score, sideV);

      const bot = el("div", "eff-match-bot");
      bot.append(
        el("span", "muted", `L ${it.p_l}% · E ${it.p_e}% · V ${it.p_v}%`),
        el("span", "muted", `Pred: ${ETIQ_RES[it.pred] || it.pred} · LL ${it.logloss.toFixed(2)}`)
      );

      card.append(top, mid, bot);
      wrap.append(card);
    });
  }

  async function init(ctx) {
    effState.ctx = ctx;

    document.querySelectorAll(".subtab-btn").forEach((btn) => {
      btn.addEventListener("click", () => activarSubtab(btn.dataset.subtab));
    });

    const errBox = document.getElementById("eff-error");
    try {
      const resp = await fetch("./efectividad.json", { cache: "no-store" });
      if (!resp.ok) {
        throw new Error("Todavía no se generó web/efectividad.json. Corré: python src/evaluar_efectividad.py");
      }
      effState.data = await resp.json();
      if (errBox) errBox.classList.add("hidden");

      const serieLen = (effState.data.serie_temporal || []).length;
      effState.scrubIdx = Math.max(0, serieLen - 1);
      const calLen = (effState.data.calibracion || []).length;
      effState.calSelIdx = Math.min(2, Math.max(0, calLen - 1));
      const aniosLen = (effState.data.por_anio || []).length;
      effState.anioSelIdx = Math.max(0, aniosLen - 1);

      renderKpis();
      renderSerie();
      renderCalibracion();
      renderCurvaAnios();
      renderDesgloses();
      renderUltimosEvaluados();

      document.querySelectorAll(".eff-mode-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          effState.metricaSerie = btn.dataset.mode;
          document.querySelectorAll(".eff-mode-btn").forEach((b) =>
            b.classList.toggle("active", b.dataset.mode === effState.metricaSerie)
          );
          renderSerie();
        });
      });

      const slider = document.getElementById("eff-serie-slider");
      if (slider) {
        slider.addEventListener("input", () => {
          effState.scrubIdx = Number(slider.value);
          renderSerie();
        });
      }

      const selFiltro = document.getElementById("eff-filtro-ult");
      if (selFiltro) {
        selFiltro.addEventListener("change", () => {
          effState.filtroUlt = selFiltro.value;
          renderUltimosEvaluados();
        });
      }
    } catch (err) {
      if (errBox) {
        errBox.textContent = err.message;
        errBox.classList.remove("hidden");
      }
    }
  }

  window.LPFEfectividad = { init };
})();