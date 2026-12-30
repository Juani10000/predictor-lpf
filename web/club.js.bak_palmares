(() => {
  "use strict";

  const mState = {
    ctx: null,
    infoMap: null,
    predData: null,
    clubActual: null,
    tabActual: "resumen",
    historial: [],
    byNorm: new Map(),
    activos: [],
    statsLiga: null,
  };

  const SVG_NS = "http://www.w3.org/2000/svg";

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function svgNode(tag, attrs = {}, text = null) {
    const node = document.createElementNS(SVG_NS, tag);
    Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, String(v)));
    if (text !== null && text !== undefined) node.textContent = String(text);
    return node;
  }

  function svgEl(paths, size = 16) {
    const s = svgNode("svg", {
      viewBox: "0 0 24 24",
      width: size,
      height: size,
      fill: "none",
      stroke: "currentColor",
      "stroke-width": 2,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
    });
    paths.forEach(([tag, attrs]) => s.appendChild(svgNode(tag, attrs)));
    return s;
  }

  function normTxt(s) {
    if (mState.ctx && typeof mState.ctx.norm === "function") {
      return mState.ctx.norm(String(s || ""));
    }
    return String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function clamp(n, lo, hi) {
    return Math.max(lo, Math.min(hi, n));
  }

  function badge(nombre, size = "lg") {
    if (mState.ctx && typeof mState.ctx.crearBadge === "function") {
      return mState.ctx.crearBadge(nombre, size);
    }
    return el("span", "cf-badge-fallback", String(nombre || "?").slice(0, 2).toUpperCase());
  }

  function avisar(msg) {
    if (mState.ctx && typeof mState.ctx.toast === "function") {
      mState.ctx.toast(msg);
    }
  }

  // Lectura defensiva de campos en datos_web.json
  function getForma(eq) {
    for (const k of ["pts_ema", "ema_pts", "forma", "pts_recientes"]) {
      if (typeof eq[k] === "number" && Number.isFinite(eq[k])) return eq[k];
    }
    return null;
  }

  function getPJ(eq) {
    for (const k of ["pj", "partidos", "partidos_jugados", "n_partidos"]) {
      if (typeof eq[k] === "number" && Number.isFinite(eq[k])) return Math.round(eq[k]);
    }
    return null;
  }

  function getUltimos(eq) {
    for (const k of ["ultimos_5", "ultimos5", "racha", "forma_5", "last5"]) {
      const val = eq[k];
      if (Array.isArray(val) && val.length) {
        return val
          .map((x) => String(x).trim().toUpperCase().slice(0, 1))
          .filter((c) => ["G", "E", "P", "V", "D", "W", "L"].includes(c));
      }
      if (typeof val === "string" && val.trim()) {
        const clean = val.toUpperCase().replace(/[^GEPVDWL]/g, "");
        if (clean.length) return clean.split("").slice(-5);
      }
    }
    return [];
  }

  function getHistorialPartidos(eq) {
    for (const k of ["ultimos_partidos", "historial_reciente", "partidos_recientes"]) {
      if (Array.isArray(eq[k]) && eq[k].length) return eq[k];
    }
    return [];
  }

  function getExtraNum(eq, keys) {
    for (const k of keys) {
      if (typeof eq[k] === "number" && Number.isFinite(eq[k])) return eq[k];
    }
    return null;
  }

  function normalizarResChar(c) {
    if (c === "G" || c === "V" || c === "W") return { cls: "win", lbl: "G" };
    if (c === "P" || c === "D" || c === "L") return { cls: "loss", lbl: "P" };
    return { cls: "draw", lbl: "E" };
  }

  function statsResumen(arr) {
    if (!arr.length) return { mean: 0, std: 1, min: 0, max: 1, values: [] };
    const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
    const v = arr.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / arr.length;
    return {
      mean,
      std: Math.max(Math.sqrt(v), 1e-6),
      min: Math.min(...arr),
      max: Math.max(...arr),
      values: arr.slice(),
    };
  }

  function percentilDe(values, val, invertir = false) {
    if (!values || !values.length || typeof val !== "number" || !Number.isFinite(val)) return null;
    let peores = 0;
    let iguales = 0;
    for (const x of values) {
      if (x === val) iguales++;
      else if (invertir ? x > val : x < val) peores++;
    }
    return Math.round(((peores + 0.5 * iguales) / values.length) * 100);
  }

  function zScoreDe(val, stat, invertir = false) {
    if (typeof val !== "number" || !Number.isFinite(val) || !stat || stat.std <= 1e-6) return null;
    const z = (val - stat.mean) / stat.std;
    return invertir ? -z : z;
  }

  function bandaPercentil(pct) {
    if (pct === null) return "mid";
    if (pct >= 75) return "high";
    if (pct >= 40) return "mid";
    return "low";
  }

  function indexarEquipos() {
    const lista = (mState.ctx && mState.ctx.datos && Array.isArray(mState.ctx.datos.equipos))
      ? mState.ctx.datos.equipos
      : [];
    mState.byNorm = new Map();
    lista.forEach((eq) => {
      if (eq && eq.nombre) mState.byNorm.set(normTxt(eq.nombre), eq);
    });
    mState.activos = lista.filter((e) => e.activo).slice().sort((a, b) => (b.elo || 0) - (a.elo || 0));

    const elos = mState.activos.map((e) => e.elo).filter((n) => typeof n === "number");
    const atks = mState.activos.map((e) => e.atk).filter((n) => typeof n === "number");
    const defs = mState.activos.map((e) => e.def).filter((n) => typeof n === "number");
    const frms = mState.activos.map((e) => getForma(e)).filter((n) => typeof n === "number");

    mState.statsLiga = {
      elo: statsResumen(elos),
      atk: statsResumen(atks),
      def: statsResumen(defs),
      frm: statsResumen(frms),
      porElo: mState.activos.slice().sort((a, b) => (b.elo || 0) - (a.elo || 0)),
      porAtk: mState.activos.filter((e) => typeof e.atk === "number").sort((a, b) => b.atk - a.atk),
      porDef: mState.activos.filter((e) => typeof e.def === "number").sort((a, b) => a.def - b.def),
      porFrm: mState.activos.filter((e) => getForma(e) !== null).sort((a, b) => getForma(b) - getForma(a)),
    };
  }

  function buscarEquipo(nombre) {
    if (!nombre) return null;
    return mState.byNorm.get(normTxt(nombre)) || null;
  }

  function obtenerInfoClub(nombre) {
    if (!mState.infoMap || !nombre) return null;
    if (mState.infoMap[nombre]) return mState.infoMap[nombre];
    const q = normTxt(nombre);
    for (const [k, v] of Object.entries(mState.infoMap)) {
      if (normTxt(k) === q) return v;
    }
    return null;
  }

  function rankDe(arr, eq) {
    const idx = arr.findIndex((x) => x.nombre === eq.nombre);
    return idx === -1 ? null : { pos: idx + 1, total: arr.length };
  }

  function detectarPerfiles(eq) {
    const tags = [];
    const st = mState.statsLiga;
    const rElo = rankDe(st.porElo, eq);
    const rAtk = rankDe(st.porAtk, eq);
    const rDef = rankDe(st.porDef, eq);
    const rFrm = rankDe(st.porFrm, eq);

    if (!eq.activo) {
      tags.push({ txt: "Fuera de LPF actual", cls: "muted" });
      return tags;
    }
    if (rElo && rElo.pos === 1) tags.push({ txt: "L\u00edder Elo", cls: "accent" });
    else if (rElo && rElo.pos <= 5) tags.push({ txt: "Top 5 Elo", cls: "accent" });

    if (rAtk && rAtk.pos <= 5) tags.push({ txt: "Top 5 ofensivo", cls: "good" });
    if (rDef && rDef.pos <= 5) tags.push({ txt: "Top 5 defensivo", cls: "good" });
    if (rFrm && rFrm.pos <= 5) tags.push({ txt: "Top 5 en forma", cls: "good" });
    if (rAtk && rDef && rAtk.pos <= 10 && rDef.pos > 16) tags.push({ txt: "Perfil ofensivo abierto", cls: "slate" });
    if (rAtk && rDef && rDef.pos <= 10 && rAtk.pos > 16) tags.push({ txt: "Perfil conservador", cls: "slate" });
    if (!tags.length && rElo && rElo.pos <= Math.ceil(rElo.total / 2)) {
      tags.push({ txt: "Mitad superior", cls: "slate" });
    }
    if (!tags.length) tags.push({ txt: "Bajo la media LPF", cls: "muted" });
    return tags.slice(0, 4);
  }

  function normalizarProb(val) {
    if (typeof val !== "number" || !Number.isFinite(val)) return null;
    return val <= 1.001 ? val * 100 : val;
  }

  function calcularChances(eqL, eqV, fechaIso) {
    const ctx = mState.ctx;
    const f = fechaIso || (ctx && ctx.datos && (ctx.datos.fecha_defecto_sim || ctx.datos.datos_hasta)) || "2026-12-25";
    if (eqL && eqV && ctx && typeof ctx.simularPartido === "function") {
      try {
        const sim = ctx.simularPartido(eqL, eqV, f, true);
        if (sim && Array.isArray(sim.pFinal) && sim.pFinal.length === 3) {
          return { pL: sim.pFinal[2] * 100, pE: sim.pFinal[1] * 100, pV: sim.pFinal[0] * 100 };
        }
      } catch {}
    }
    const diff = ((eqL.elo || 1500) + 60) - (eqV.elo || 1500);
    const eL = 1 / (1 + Math.pow(10, -diff / 400));
    const pE = Math.max(18, 30 - Math.abs(diff) * 0.04);
    const r = 100 - pE;
    return { pL: r * eL, pE, pV: r * (1 - eL) };
  }

  function buscarProximosPartidos(nombreClub) {
    const q = normTxt(nombreClub);
    const fuentes = [];
    if (mState.predData) fuentes.push(mState.predData);
    if (mState.ctx && mState.ctx.datos) fuentes.push(mState.ctx.datos);
    const claves = ["predicciones", "proximos_partidos", "proximos", "fecha_proxima", "partidos_fecha", "partidos"];
    const encontrados = [];
    const vistos = new Set();

    for (const src of fuentes) {
      let lista = null;
      if (Array.isArray(src)) lista = src;
      else if (src && typeof src === "object") {
        for (const k of claves) {
          if (Array.isArray(src[k]) && src[k].length) {
            lista = src[k];
            break;
          }
        }
      }
      if (!lista) continue;

      for (const item of lista) {
        if (!item || typeof item !== "object") continue;
        if (typeof item.goles_local === "number" || typeof item.gl === "number") continue;
        const nL = item.local || item.equipo_local;
        const nV = item.visitante || item.equipo_visitante;
        if (typeof nL !== "string" || typeof nV !== "string") continue;
        if (normTxt(nL) !== q && normTxt(nV) !== q) continue;
        const fecha = item.fecha ? String(item.fecha) : "";
        const key = `${normTxt(nL)}-${normTxt(nV)}-${fecha}`;
        if (vistos.has(key)) continue;
        vistos.add(key);

        const eqL = buscarEquipo(nL);
        const eqV = buscarEquipo(nV);
        const loc = normalizarProb(item.prob_local ?? item.p_local ?? (item.probs && item.probs.local));
        const emp = normalizarProb(item.prob_empate ?? item.p_empate ?? (item.probs && item.probs.empate));
        const vis = normalizarProb(item.prob_visitante ?? item.p_visitante ?? (item.probs && item.probs.visitante));
        const probs = (loc !== null && emp !== null && vis !== null)
          ? { pL: loc, pE: emp, pV: vis }
          : (eqL && eqV ? calcularChances(eqL, eqV, fecha) : null);

        encontrados.push({
          local: nL,
          visitante: nV,
          esLocal: normTxt(nL) === q,
          rival: normTxt(nL) === q ? nV : nL,
          fecha,
          torneo: item.torneo || item.competencia || item.jornada || "",
          probs,
        });
      }
    }
    return encontrados.slice(0, 6);
  }

  function esMiEquipo(nombreClub) {
    if (!window.LPFConfig || typeof window.LPFConfig.get !== "function") return false;
    const p = window.LPFConfig.get();
    return Boolean(p && p.miEquipo && normTxt(p.miEquipo) === normTxt(nombreClub));
  }

  function alternarMiEquipo(nombreClub) {
    const yaEs = esMiEquipo(nombreClub);
    const nuevo = yaEs ? null : nombreClub;
    if (window.LPFConfig && typeof window.LPFConfig.setMiEquipo === "function") {
      window.LPFConfig.setMiEquipo(nuevo);
    } else {
      try {
        const key = "esporahi_user_prefs_v1";
        const cur = JSON.parse(localStorage.getItem(key) || "{}");
        cur.miEquipo = nuevo;
        cur.onboardingDone = true;
        localStorage.setItem(key, JSON.stringify(cur));
      } catch {}
      avisar(nuevo ? `Tu equipo ahora es ${nuevo}` : "Se quit\u00f3 tu equipo favorito");
    }
    renderModal();
  }

  function simularCruce(local, visitante) {
    cerrarModal();
    if (mState.ctx && typeof mState.ctx.abrirEnSimulador === "function") {
      mState.ctx.abrirEnSimulador(local, visitante);
    } else {
      const btn = document.querySelector('.tab-btn[data-tab="simulador"]');
      if (btn) btn.click();
    }
    setTimeout(() => {
      const sub = document.querySelector('.sim-subtab-btn[data-simtab="partido"]');
      if (sub) sub.click();
    }, 45);
  }

  function agregarItemDato(grid, label, valor) {
    if (valor === null || valor === undefined || valor === "") return;
    const box = el("div", "cf-fact");
    box.append(el("span", "cf-fact-lbl", label), el("strong", "cf-fact-val", String(valor)));
    grid.append(box);
  }

  function crearGraficoDispersion(eq) {
    const st = mState.statsLiga;
    const pts = mState.activos.filter((e) => typeof e.atk === "number" && typeof e.def === "number");
    if (pts.length < 4 || typeof eq.atk !== "number" || typeof eq.def !== "number") return null;

    const allAtk = pts.map((e) => e.atk).concat([eq.atk]);
    const allDef = pts.map((e) => e.def).concat([eq.def]);
    const minA = Math.min(...allAtk);
    const maxA = Math.max(...allAtk);
    const minD = Math.min(...allDef);
    const maxD = Math.max(...allDef);
    const spanA = Math.max(maxA - minA, 0.2);
    const spanD = Math.max(maxD - minD, 0.2);

    const xLo = minA - spanA * 0.12;
    const xHi = maxA + spanA * 0.12;
    const yLo = minD - spanD * 0.14;
    const yHi = maxD + spanD * 0.14;

    const W = 360;
    const H = 220;
    const pad = { l: 34, r: 16, t: 18, b: 28 };
    const iw = W - pad.l - pad.r;
    const ih = H - pad.t - pad.b;

    const xOf = (a) => pad.l + ((a - xLo) / (xHi - xLo)) * iw;
    // Menor def = mejor defensa = arriba del grafico
    const yOf = (d) => pad.t + ((d - yLo) / (yHi - yLo)) * ih;

    const mx = clamp(xOf(st.atk.mean), pad.l, W - pad.r);
    const my = clamp(yOf(st.def.mean), pad.t, H - pad.b);

    const svg = svgNode("svg", {
      viewBox: `0 0 ${W} ${H}`,
      class: "cf-scatter-svg",
      role: "img",
      "aria-label": `Mapa de ataque y defensa de la liga destacando a ${eq.nombre}`,
    });

    // Marco
    svg.appendChild(svgNode("rect", {
      x: pad.l,
      y: pad.t,
      width: iw,
      height: ih,
      rx: 6,
      class: "cf-plot-bg",
    }));

    // Lineas de media de liga
    svg.appendChild(svgNode("line", {
      x1: mx, y1: pad.t, x2: mx, y2: H - pad.b, class: "cf-mean-line",
    }));
    svg.appendChild(svgNode("line", {
      x1: pad.l, y1: my, x2: W - pad.r, y2: my, class: "cf-mean-line",
    }));

    // Etiquetas de cuadrantes
    svg.appendChild(svgNode("text", { x: W - pad.r - 5, y: pad.t + 11, "text-anchor": "end", class: "cf-quad-lbl" }, "Equilibrado / \u00c9lite"));
    svg.appendChild(svgNode("text", { x: pad.l + 5, y: pad.t + 11, "text-anchor": "start", class: "cf-quad-lbl" }, "S\u00f3lido / Cerrado"));
    svg.appendChild(svgNode("text", { x: W - pad.r - 5, y: H - pad.b - 5, "text-anchor": "end", class: "cf-quad-lbl" }, "Ofensivo abierto"));
    svg.appendChild(svgNode("text", { x: pad.l + 5, y: H - pad.b - 5, "text-anchor": "start", class: "cf-quad-lbl" }, "Bajo la media"));

    // Ejes
    svg.appendChild(svgNode("text", { x: pad.l + iw / 2, y: H - 7, "text-anchor": "middle", class: "cf-axis-lbl" }, "Ataque (mayor \u2192 mejor)"));
    svg.appendChild(svgNode("text", {
      x: 12,
      y: pad.t + ih / 2,
      "text-anchor": "middle",
      transform: `rotate(-90 12 ${pad.t + ih / 2})`,
      class: "cf-axis-lbl",
    }, "Defensa (arriba = m\u00e1s s\u00f3lida)"));

    // Resto de clubes activos
    pts.forEach((other) => {
      if (other.nombre === eq.nombre) return;
      const cx = xOf(other.atk);
      const cy = yOf(other.def);
      const c = svgNode("circle", {
        cx: cx.toFixed(1),
        cy: cy.toFixed(1),
        r: 4.2,
        class: "cf-dot",
        "data-club-open": other.nombre,
      });
      c.appendChild(svgNode("title", {}, `${other.nombre} \u00b7 Elo ${typeof other.elo === "number" ? other.elo.toFixed(1) : "-"} \u00b7 Atq ${other.atk.toFixed(2)} \u00b7 Def ${other.def.toFixed(2)}`));
      svg.appendChild(c);
    });

    // Club actual destacado
    const ax = xOf(eq.atk);
    const ay = yOf(eq.def);
    svg.appendChild(svgNode("circle", { cx: ax.toFixed(1), cy: ay.toFixed(1), r: 10, class: "cf-dot-halo" }));
    const activeDot = svgNode("circle", { cx: ax.toFixed(1), cy: ay.toFixed(1), r: 5.5, class: "cf-dot-active" });
    activeDot.appendChild(svgNode("title", {}, `${eq.nombre} \u00b7 Atq ${eq.atk.toFixed(2)} \u00b7 Def ${eq.def.toFixed(2)}`));
    svg.appendChild(activeDot);

    const etiqueta = eq.nombre.length > 16 ? `${eq.nombre.slice(0, 15)}\u2026` : eq.nombre;
    const alignRight = ax > W - 120;
    const ly = ay < pad.t + 16 ? ay + 15 : ay + 3;
    svg.appendChild(svgNode("text", {
      x: (alignRight ? ax - 10 : ax + 10).toFixed(1),
      y: ly.toFixed(1),
      "text-anchor": alignRight ? "end" : "start",
      class: "cf-dot-label",
    }, etiqueta));

    return svg;
  }

  function renderTabResumen(body, eq, info, perfiles) {
    const st = mState.statsLiga;

    // 1. Perfil estadistico real por percentiles (reemplaza las notas FIFA)
    const pctCard = el("div", "cf-section cf-pct-card");
    const pHead = el("div", "cf-section-head");
    pHead.append(
      el("h3", "", "Perfil estad\u00edstico del modelo"),
      el("span", "cf-micro-note", `Percentil entre ${mState.activos.length} clubes LPF (P50 = media)`)
    );
    pctCard.append(pHead);

    const metricas = [
      {
        lbl: "Rating Elo",
        val: eq.elo,
        fmt: (v) => v.toFixed(1),
        stat: st.elo,
        rank: rankDe(st.porElo, eq),
        inv: false,
      },
      {
        lbl: "Fuerza ofensiva (atk)",
        val: eq.atk,
        fmt: (v) => v.toFixed(2),
        stat: st.atk,
        rank: rankDe(st.porAtk, eq),
        inv: false,
      },
      {
        lbl: "Solidez defensiva (def, menor = mejor)",
        val: eq.def,
        fmt: (v) => v.toFixed(2),
        stat: st.def,
        rank: rankDe(st.porDef, eq),
        inv: true,
      },
    ];
    const frmVal = getForma(eq);
    if (frmVal !== null) {
      metricas.push({
        lbl: "Forma reciente (EMA)",
        val: frmVal,
        fmt: (v) => v.toFixed(2),
        stat: st.frm,
        rank: rankDe(st.porFrm, eq),
        inv: false,
      });
    }

    const listPct = el("div", "cf-pct-list");
    metricas.forEach((m) => {
      if (typeof m.val !== "number" || !Number.isFinite(m.val)) return;
      const pct = percentilDe(m.stat.values, m.val, m.inv);
      const z = zScoreDe(m.val, m.stat, m.inv);
      const banda = bandaPercentil(pct);

      const row = el("div", "cf-pct-row");
      const top = el("div", "cf-pct-top");
      top.append(el("span", "cf-pct-name", m.lbl));

      const meta = el("div", "cf-pct-meta");
      meta.append(el("strong", "", m.fmt(m.val)));
      if (m.rank) meta.append(el("span", "cf-pct-rank", `#${m.rank.pos}/${m.rank.total}`));
      if (pct !== null) meta.append(el("span", `cf-pct-tag ${banda}`, `P${pct}`));
      top.append(meta);

      const track = el("div", "cf-pct-track");
      const mid = el("span", "cf-pct-mid");
      mid.title = "Media LPF (P50)";
      const fill = el("div", `cf-pct-fill ${banda}`);
      fill.style.width = `${clamp(pct ?? 50, 3, 100)}%`;
      track.append(fill, mid);

      const sub = el("div", "cf-pct-sub");
      const zTxt = z !== null ? `${z >= 0 ? "+" : ""}${z.toFixed(2)} \u03c3 respecto a la media` : "";
      sub.append(el("span", "", `Media LPF: ${m.fmt(m.stat.mean)}`), el("span", "", zTxt));

      row.append(top, track, sub);
      listPct.append(row);
    });
    pctCard.append(listPct);

    if (perfiles.length) {
      const pills = el("div", "cf-style-pills");
      perfiles.forEach((t) => pills.append(el("span", `cf-pill ${t.cls}`, t.txt)));
      pctCard.append(pills);
    }
    body.append(pctCard);

    // 2. Referencia cuantitativa en cancha neutral vs media LPF
    if (typeof eq.elo === "number" && Number.isFinite(eq.elo)) {
      const diffElo = eq.elo - st.elo.mean;
      const expScore = (1 / (1 + Math.pow(10, -diffElo / 400))) * 100;
      const zElo = zScoreDe(eq.elo, st.elo, false);
      const nSec = el("div", "cf-section cf-neutral-box");
      nSec.append(el("h3", "", "Desempe\u00f1o esperado vs. club promedio LPF"));
      const nGrid = el("div", "cf-kpi-grid");
      agregarItemDato(nGrid, "Brecha Elo vs. media", `${diffElo >= 0 ? "+" : ""}${diffElo.toFixed(1)} pts`);
      agregarItemDato(nGrid, "Puntaje esperado (neutral)", `${expScore.toFixed(1)}%`);
      if (zElo !== null) agregarItemDato(nGrid, "Desv\u00edo est\u00e1ndar (z)", `${zElo >= 0 ? "+" : ""}${zElo.toFixed(2)} \u03c3`);
      const pj = getPJ(eq);
      agregarItemDato(nGrid, "Muestra hist\u00f3rica (2012+)", pj !== null ? `${pj} PJ` : (eq.activo ? "Activo" : "Hist\u00f3rico"));
      nSec.append(
        nGrid,
        el("p", "cf-micro-note", "C\u00e1lculo Elo est\u00e1ndar en cancha neutral frente al promedio de los clubes activos actuales.")
      );
      body.append(nSec);
    }

    // 3. Mapa de dispersion Ataque vs Defensa
    const scatterSvg = crearGraficoDispersion(eq);
    if (scatterSvg) {
      const sSec = el("div", "cf-section cf-scatter-card");
      const sHead = el("div", "cf-section-head");
      sHead.append(
        el("h3", "", "Mapa Ataque vs. Defensa (LPF)"),
        el("span", "cf-micro-note", "Toc\u00e1 cualquier punto para abrir ese club")
      );
      sSec.append(sHead, scatterSvg);
      body.append(sSec);
    }

    // 4. Ultimos resultados si estan presentes
    const ult = getUltimos(eq);
    if (ult.length) {
      const rSec = el("div", "cf-section");
      rSec.append(el("h3", "", "\u00daltimos resultados"));
      const balls = el("div", "cf-form-balls");
      ult.forEach((ch) => {
        const mapped = normalizarResChar(ch);
        balls.append(el("span", `cf-ball ${mapped.cls}`, mapped.lbl));
      });
      rSec.append(balls);
      body.append(rSec);
    }

    // 5. Historia y origen (desde clubes_info.json)
    const bioSec = el("div", "cf-section");
    bioSec.append(el("h3", "", "Historia y datos institucionales"));
    if (info && (info.resumen || info.fundacion || info.estadio || info.ciudad || info.apodo)) {
      if (info.resumen) {
        bioSec.append(el("p", "cf-bio-text", info.resumen));
      }
      const fGrid = el("div", "cf-facts-grid");
      agregarItemDato(fGrid, "Fundaci\u00f3n", info.fundacion);
      agregarItemDato(fGrid, "Ciudad / Barrio", info.ciudad);
      agregarItemDato(fGrid, "Apodo", info.apodo);
      agregarItemDato(fGrid, "Estadio", info.estadio);
      agregarItemDato(fGrid, "Capacidad", info.capacidad);
      agregarItemDato(fGrid, "Cl\u00e1sico rival", info.clasico);
      if (fGrid.children.length) bioSec.append(fGrid);

      if (info.url_wikipedia) {
        const link = el("a", "cf-ext-link", "Ver art\u00edculo completo en Wikipedia");
        link.href = info.url_wikipedia;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        bioSec.append(link);
      }
    } else {
      bioSec.append(
        el(
          "p",
          "cf-empty-note",
          "Todav\u00eda no se carg\u00f3 la rese\u00f1a hist\u00f3rica de este club. Ejecut\u00e1 src/generar_info_clubes.py para generar web/clubes_info.json."
        )
      );
    }
    body.append(bioSec);
  }

  function renderTabPalmares(body, eq, info) {
    const sec = el("div", "cf-section");
    sec.append(el("h3", "", "Copas y t\u00edtulos"));

    const tieneConteos = info && (
      typeof info.ligas === "number" ||
      typeof info.copas_nacionales === "number" ||
      typeof info.copas_internacionales === "number" ||
      typeof info.otros_titulos === "number"
    );

    if (tieneConteos) {
      const grid = el("div", "cf-trophy-grid");
      const addT = (lbl, num, cls) => {
        if (typeof num !== "number") return;
        const c = el("div", `cf-trophy-card ${cls}`);
        c.append(
          svgEl([
            ["path", { d: "M6 9H4a2 2 0 0 1 0-4h2" }],
            ["path", { d: "M18 9h2a2 2 0 0 0 0-4h-2" }],
            ["path", { d: "M6 4h12v6a6 6 0 0 1-12 0V4z" }],
            ["path", { d: "M12 16v4" }],
            ["path", { d: "M8 20h8" }],
          ], 18),
          el("strong", "", String(num)),
          el("span", "", lbl)
        );
        grid.append(c);
      };
      addT("Ligas locales", info.ligas, "accent");
      addT("Copas nacionales", info.copas_nacionales, "slate");
      addT("Copas internacionales", info.copas_internacionales, "good");
      addT("Otros t\u00edtulos", info.otros_titulos, "slate");
      sec.append(grid);

      if (Array.isArray(info.titulos_detalle) && info.titulos_detalle.length) {
        const list = el("ul", "cf-trophy-list");
        info.titulos_detalle.forEach((item) => list.append(el("li", "", String(item))));
        sec.append(el("h4", "cf-subhead", "T\u00edtulos destacados"), list);
      }
      if (info.actualizado) {
        sec.append(el("p", "cf-micro-note", `Datos de palmar\u00e9s actualizados: ${info.actualizado}`));
      }
    } else {
      sec.append(
        el(
          "p",
          "cf-empty-note",
          "No se muestran recuentos sin verificar para evitar cifras desactualizadas. Pod\u00e9s completar los t\u00edtulos en web/clubes_info.json o consultar la fuente directa."
        )
      );
    }

    const urlPalm = info && (info.url_palmares || info.url_wikipedia);
    if (urlPalm) {
      const a = el("a", "cf-ext-link btn-like", "Ver palmar\u00e9s completo en Wikipedia");
      a.href = urlPalm;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      sec.append(a);
    }
    body.append(sec);
  }

  function renderTabPartidos(body, eq) {
    const prox = buscarProximosPartidos(eq.nombre);
    const sec = el("div", "cf-section");
    sec.append(el("h3", "", "Pr\u00f3ximos partidos"));

    if (!prox.length) {
      sec.append(
        el("p", "cf-empty-note", "No hay partidos pr\u00f3ximos cargados para este club en este momento (receso o sin fixture publicado).")
      );
      const btnSim = el("button", "cf-action-btn primary", "Probar un cruce en el Simulador");
      btnSim.type = "button";
      btnSim.addEventListener("click", () => {
        const rival = mState.activos.find((x) => x.nombre !== eq.nombre);
        simularCruce(eq.nombre, rival ? rival.nombre : eq.nombre);
      });
      sec.append(btnSim);
    } else {
      const list = el("div", "cf-match-list");
      prox.forEach((p) => {
        const card = el("div", "cf-match-card");
        const top = el("div", "cf-match-top");
        top.append(
          el("span", "cf-match-tag", p.esLocal ? "LOCAL" : "VISITANTE"),
          el("span", "cf-match-date", [p.fecha, p.torneo].filter(Boolean).join(" \u00b7 ") || "Pr\u00f3xima fecha")
        );

        const vs = el("div", "cf-match-vs");
        const rivalBtn = el("button", "cf-rival-jump");
        rivalBtn.type = "button";
        rivalBtn.setAttribute("data-club-open", p.rival);
        rivalBtn.append(badge(p.rival, "sm"), el("span", "", `vs ${p.rival}`));
        vs.append(rivalBtn);

        const btnS = el("button", "cf-mini-sim", "Simular");
        btnS.type = "button";
        btnS.addEventListener("click", () => simularCruce(p.local, p.visitante));
        vs.append(btnS);

        card.append(top, vs);

        if (p.probs) {
          const miP = Math.round(p.esLocal ? p.probs.pL : p.probs.pV);
          const empP = Math.round(p.probs.pE);
          const rivP = Math.max(0, 100 - miP - empP);
          const bar = el("div", "cf-prob-bar");
          const s1 = el("div", "seg win"); s1.style.width = `${miP}%`;
          const s2 = el("div", "seg draw"); s2.style.width = `${empP}%`;
          const s3 = el("div", "seg loss"); s3.style.width = `${rivP}%`;
          bar.append(s1, s2, s3);

          const lbls = el("div", "cf-prob-lbls");
          lbls.append(
            el("span", "win", `Gana ${miP}%`),
            el("span", "draw", `Empate ${empP}%`),
            el("span", "loss", `Rival ${rivP}%`)
          );
          card.append(bar, lbls);
        }
        list.append(card);
      });
      sec.append(list);
    }
    body.append(sec);

    const hist = getHistorialPartidos(eq);
    if (hist.length) {
      const hSec = el("div", "cf-section");
      hSec.append(el("h3", "", "\u00daltimos jugados"));
      const hList = el("div", "cf-hist-list");
      hist.slice(0, 8).forEach((m) => {
        const row = el("div", "cf-hist-row");
        const txt = (typeof m === "string")
          ? m
          : `${m.fecha || ""} ${m.local || ""} ${m.gl ?? m.goles_local ?? ""}-${m.gv ?? m.goles_visitante ?? ""} ${m.visitante || ""}`.trim();
        row.append(el("span", "", txt));
        hList.append(row);
      });
      hSec.append(hList);
      body.append(hSec);
    }
  }

  function renderTabStats(body, eq, info) {
    const st = mState.statsLiga;
    const sec = el("div", "cf-section");
    sec.append(el("h3", "", "Comparaci\u00f3n frente a la media LPF"));

    const addCompare = (label, val, avg, rankObj, fmt, invertir = false) => {
      if (typeof val !== "number" || !Number.isFinite(val)) return;
      const diff = val - avg;
      const bueno = invertir ? diff <= 0 : diff >= 0;
      const row = el("div", "cf-cmp-row");
      const top = el("div", "cf-cmp-top");
      const right = el("div", "cf-cmp-right");
      right.append(
        el("strong", "", fmt(val)),
        el("span", bueno ? "cf-diff good" : "cf-diff bad", `${diff >= 0 ? "+" : ""}${fmt(diff)} vs media`)
      );
      top.append(
        el("span", "cf-cmp-lbl", rankObj ? `${label} (#${rankObj.pos})` : label),
        right
      );
      const track = el("div", "cf-bar-track");
      const pct = clamp(50 + ((invertir ? -diff : diff) / (Math.max(Math.abs(avg), 1) * 0.45 + 0.001)) * 42, 8, 96);
      const fill = el("div", `cf-bar-fill ${bueno ? "good" : "low"}`);
      fill.style.width = `${pct.toFixed(0)}%`;
      track.append(fill);
      row.append(top, track);
      sec.append(row);
    };

    addCompare("Rating Elo", eq.elo, st.elo.mean, rankDe(st.porElo, eq), (x) => x.toFixed(1), false);
    addCompare("Fuerza ofensiva (atk)", eq.atk, st.atk.mean, rankDe(st.porAtk, eq), (x) => x.toFixed(2), false);
    addCompare("Solidez defensiva (menor = mejor)", eq.def, st.def.mean, rankDe(st.porDef, eq), (x) => x.toFixed(2), true);
    const frm = getForma(eq);
    if (frm !== null) {
      addCompare("Forma reciente (pts EMA)", frm, st.frm.mean, rankDe(st.porFrm, eq), (x) => x.toFixed(2), false);
    }

    const extraGrid = el("div", "cf-facts-grid");
    agregarItemDato(extraGrid, "Goles a favor", getExtraNum(eq, ["gf", "goles_favor", "goles_a_favor"]));
    agregarItemDato(extraGrid, "Goles en contra", getExtraNum(eq, ["gc", "goles_contra", "goles_en_contra"]));
    agregarItemDato(extraGrid, "Victorias", getExtraNum(eq, ["v", "victorias", "g", "ganados"]));
    agregarItemDato(extraGrid, "Empates", getExtraNum(eq, ["e", "empates"]));
    agregarItemDato(extraGrid, "Derrotas", getExtraNum(eq, ["d", "derrotas", "p", "perdidos"]));
    if (extraGrid.children.length) sec.append(extraGrid);
    body.append(sec);

    // Cruces rapidos de referencia
    const duels = [];
    const lider = st.porElo.find((x) => x.nombre !== eq.nombre);
    if (lider) duels.push({ tag: "L\u00edder actual", rival: lider });
    if (info && info.clasico) {
      const clasObj = buscarEquipo(info.clasico);
      if (clasObj && clasObj.nombre !== eq.nombre && (!lider || clasObj.nombre !== lider.nombre)) {
        duels.unshift({ tag: "Cl\u00e1sico", rival: clasObj });
      }
    }
    const topAtk = st.porAtk.find((x) => x.nombre !== eq.nombre && !duels.some((d) => d.rival.nombre === x.nombre));
    if (topAtk) duels.push({ tag: "Mejor ataque", rival: topAtk });

    if (duels.length) {
      const dSec = el("div", "cf-section");
      dSec.append(el("h3", "", "Probabilidades de referencia (de local)"));
      const dList = el("div", "cf-match-list");
      duels.slice(0, 3).forEach(({ tag, rival }) => {
        const ch = calcularChances(eq, rival);
        const card = el("div", "cf-match-card compact");
        const vs = el("div", "cf-match-vs");
        const rBtn = el("button", "cf-rival-jump");
        rBtn.type = "button";
        rBtn.setAttribute("data-club-open", rival.nombre);
        rBtn.append(badge(rival.nombre, "sm"), el("span", "", `${rival.nombre} (${tag})`));
        const sBtn = el("button", "cf-mini-sim", "Simular");
        sBtn.type = "button";
        sBtn.addEventListener("click", () => simularCruce(eq.nombre, rival.nombre));
        vs.append(rBtn, sBtn);
        card.append(vs);
        const lbls = el("div", "cf-prob-lbls");
        lbls.append(
          el("span", "win", `Gana ${Math.round(ch.pL)}%`),
          el("span", "draw", `Empate ${Math.round(ch.pE)}%`),
          el("span", "loss", `Rival ${Math.round(ch.pV)}%`)
        );
        card.append(lbls);
        dList.append(card);
      });
      dSec.append(dList);
      body.append(dSec);
    }
  }

  function asegurarModal() {
    let back = document.getElementById("esporahi-club-modal");
    if (back) return back;

    back = el("div", "cf-backdrop hidden");
    back.id = "esporahi-club-modal";
    back.addEventListener("click", (ev) => {
      if (ev.target === back) cerrarModal();
    });

    const dialog = el("div", "cf-dialog");
    dialog.id = "cf-dialog";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-label", "Ficha t\u00e9cnica del club");
    back.append(dialog);
    document.body.append(back);

    document.addEventListener("keydown", (ev) => {
      if (ev.key !== "Escape") return;
      const selModal = document.getElementById("esporahi-modal-equipo");
      if (selModal && !selModal.classList.contains("hidden")) return;
      if (!back.classList.contains("hidden")) cerrarModal();
    });
    return back;
  }

  function renderModal() {
    const dialog = document.getElementById("cf-dialog");
    if (!dialog || !mState.clubActual) return;
    dialog.replaceChildren();

    const eq = mState.clubActual;
    const info = obtenerInfoClub(eq.nombre);
    const perfiles = detectarPerfiles(eq);
    const rElo = rankDe(mState.statsLiga.porElo, eq);
    const mio = esMiEquipo(eq.nombre);

    // Hero sobrio
    const hero = el("div", "cf-hero");

    const navRow = el("div", "cf-hero-nav");
    if (mState.historial.length) {
      const btnBack = el("button", "cf-icon-btn", "\u2190 Volver");
      btnBack.type = "button";
      btnBack.addEventListener("click", () => {
        const prev = mState.historial.pop();
        if (prev) {
          mState.clubActual = prev;
          mState.tabActual = "resumen";
          renderModal();
        }
      });
      navRow.append(btnBack);
    } else {
      navRow.append(el("span", "cf-hero-kicker", "Informe del club"));
    }

    const btnClose = el("button", "cf-close-btn", "\u00d7");
    btnClose.type = "button";
    btnClose.setAttribute("aria-label", "Cerrar ficha");
    btnClose.addEventListener("click", cerrarModal);
    navRow.append(btnClose);
    hero.append(navRow);

    const idRow = el("div", "cf-id-row");
    const shieldWrap = el("div", "cf-shield-wrap");
    shieldWrap.append(badge(eq.nombre, "lg"));

    const titleWrap = el("div", "cf-title-wrap");
    titleWrap.append(el("h2", "cf-club-name", eq.nombre));
    const subParts = [];
    if (info && info.apodo) subParts.push(info.apodo);
    if (info && info.fundacion) subParts.push(`Est. ${info.fundacion}`);
    if (info && info.ciudad) subParts.push(info.ciudad);
    if (subParts.length) titleWrap.append(el("p", "cf-club-meta", subParts.join(" \u00b7 ")));
    else titleWrap.append(el("p", "cf-club-meta", eq.activo ? "Liga Profesional Argentina" : "Club hist\u00f3rico LPF"));

    // Puesto real en lugar de OVR de videojuego
    const rankBox = el("div", "cf-rank-box");
    rankBox.title = "Puesto actual seg\u00fan rating Elo";
    if (rElo) {
      rankBox.append(el("strong", "", `#${rElo.pos}`), el("span", "", `de ${rElo.total} LPF`));
    } else {
      rankBox.append(el("strong", "is-hist", "HIST"), el("span", "", "Fuera LPF"));
    }

    idRow.append(shieldWrap, titleWrap, rankBox);
    hero.append(idRow);

    const heroBtns = el("div", "cf-hero-actions");
    const bFav = el("button", mio ? "cf-action-btn fav active" : "cf-action-btn fav", mio ? "Es tu equipo \u2713" : "Marcar Mi equipo");
    bFav.type = "button";
    bFav.addEventListener("click", () => alternarMiEquipo(eq.nombre));

    const bSim = el("button", "cf-action-btn primary", "Simular partido");
    bSim.type = "button";
    bSim.addEventListener("click", () => {
      const rival = mState.activos.find((x) => x.nombre !== eq.nombre);
      simularCruce(eq.nombre, rival ? rival.nombre : eq.nombre);
    });

    heroBtns.append(bFav, bSim);
    hero.append(heroBtns);

    // Sub-pestanas
    const tabs = el("div", "cf-tabs");
    tabs.setAttribute("role", "tablist");
    [
      ["resumen", "Resumen"],
      ["palmares", "Palmar\u00e9s"],
      ["partidos", "Partidos"],
      ["stats", "Stats"],
    ].forEach(([id, lbl]) => {
      const t = el("button", mState.tabActual === id ? "cf-tab active" : "cf-tab", lbl);
      t.type = "button";
      t.setAttribute("role", "tab");
      t.setAttribute("aria-selected", mState.tabActual === id ? "true" : "false");
      t.addEventListener("click", () => {
        mState.tabActual = id;
        renderModal();
      });
      tabs.append(t);
    });

    const body = el("div", "cf-body");
    if (mState.tabActual === "resumen") renderTabResumen(body, eq, info, perfiles);
    else if (mState.tabActual === "palmares") renderTabPalmares(body, eq, info);
    else if (mState.tabActual === "partidos") renderTabPartidos(body, eq);
    else renderTabStats(body, eq, info);

    dialog.append(hero, tabs, body);
  }

  function abrirClub(nombreOObj, pushHistory = false) {
    const eq = typeof nombreOObj === "string" ? buscarEquipo(nombreOObj) : nombreOObj;
    if (!eq) return;
    if (pushHistory && mState.clubActual && mState.clubActual.nombre !== eq.nombre) {
      mState.historial.push(mState.clubActual);
    } else if (!pushHistory) {
      mState.historial = [];
    }
    mState.clubActual = eq;
    mState.tabActual = "resumen";
    const back = asegurarModal();
    renderModal();
    back.classList.remove("hidden");
    document.body.classList.add("cf-modal-open");
  }

  function cerrarModal() {
    const back = document.getElementById("esporahi-club-modal");
    if (back) back.classList.add("hidden");
    document.body.classList.remove("cf-modal-open");
    mState.historial = [];
  }

  function detectarClubEnClick(target) {
    if (!(target instanceof Element)) return { club: null, push: false };

    const exp = target.closest("[data-club-open]");
    if (exp) {
      const dentroModal = Boolean(exp.closest("#esporahi-club-modal"));
      return { club: exp.getAttribute("data-club-open"), push: dentroModal };
    }

    if (target.closest("#esporahi-club-modal, #esporahi-modal-equipo, #panel-config, .tech-drawer")) {
      return { club: null, push: false };
    }

    const hookTeam = target.closest(".hook-team");
    if (hookTeam) {
      const nm = hookTeam.querySelector(".hook-team-name");
      if (nm) return { club: nm.textContent.trim(), push: false };
    }

    const miClub = target.closest(".ep-mi-club");
    if (miClub) {
      const nm = miClub.querySelector(".ep-mi-name");
      if (nm) return { club: nm.textContent.trim(), push: false };
    }

    const rankTr = target.closest("#panel-ranking tbody tr");
    if (rankTr && !target.closest("button, a, input, select")) {
      const td = rankTr.querySelector(".club-cell") || rankTr.children[1];
      if (td) {
        const raw = td.textContent.trim();
        const found = buscarEquipo(raw);
        if (found) return { club: found.nombre, push: false };
        for (const [k, eq] of mState.byNorm.entries()) {
          if (k.length >= 4 && normTxt(raw).includes(k)) return { club: eq.nombre, push: false };
        }
      }
    }

    const torneoBadge = target.closest("#torneo-tabla-body tr .club-badge, #torneo-tabla-body tr img, #torneo-tabla-body tr .badge");
    if (torneoBadge) {
      const tr = torneoBadge.closest("tr");
      const td = tr && (tr.querySelector(".club-cell") || tr.children[1]);
      if (td) {
        const raw = td.textContent.trim();
        const found = buscarEquipo(raw);
        if (found) return { club: found.nombre, push: false };
        for (const [k, eq] of mState.byNorm.entries()) {
          if (k.length >= 4 && normTxt(raw).includes(k)) return { club: eq.nombre, push: false };
        }
      }
    }

    const enFecha = target.closest("#panel-fecha");
    if (enFecha && !target.closest("button, a, input, select, #lpf-hook-root, #mi-equipo-banner")) {
      const cand = (target.getAttribute("alt") || target.getAttribute("title") || target.textContent || "").trim();
      if (cand && cand.length <= 40) {
        const eq = buscarEquipo(cand);
        if (eq) return { club: eq.nombre, push: false };
      }
    }

    return { club: null, push: false };
  }

  function enlazarClicks() {
    document.addEventListener("click", (ev) => {
      const { club, push } = detectarClubEnClick(ev.target);
      if (!club) return;
      const eq = buscarEquipo(club);
      if (!eq) return;
      ev.preventDefault();
      ev.stopPropagation();
      abrirClub(eq, push);
    }, true);
  }

  async function cargarExtras() {
    const [rInfo, rPred] = await Promise.allSettled([
      fetch("./clubes_info.json", { cache: "no-store" }),
      fetch("./predicciones.json", { cache: "no-store" }),
    ]);
    if (rInfo.status === "fulfilled" && rInfo.value.ok) {
      try { mState.infoMap = await rInfo.value.json(); } catch {}
    }
    if (rPred.status === "fulfilled" && rPred.value.ok) {
      try { mState.predData = await rPred.value.json(); } catch {}
    }
    if (mState.clubActual) renderModal();
  }

  function init(ctx) {
    mState.ctx = ctx;
    indexarEquipos();
    enlazarClicks();
    cargarExtras();
    document.body.classList.add("cf-ready");
  }

  window.LPFClub = {
    init,
    abrir: (nombre) => abrirClub(nombre, false),
    cerrar: cerrarModal,
  };
})();