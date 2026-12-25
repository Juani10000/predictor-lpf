(() => {
  "use strict";

  const hState = {
    ctx: null,
    duelos: [],
    dueloIdx: 0,
    eff: null,
  };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function irAPestana(tabName, subSelector) {
    const tabBtn = document.querySelector(`.tab-btn[data-tab="${tabName}"]`);
    if (tabBtn) tabBtn.click();
    if (subSelector) {
      setTimeout(() => {
        const subBtn = document.querySelector(subSelector);
        if (subBtn) subBtn.click();
      }, 45);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function calcularChances(eqL, eqV) {
    const ctx = hState.ctx;
    const fechaIso = (ctx.datos && (ctx.datos.fecha_defecto_sim || ctx.datos.datos_hasta)) || "2026-12-25";
    try {
      if (typeof ctx.simularPartido === "function") {
        const sim = ctx.simularPartido(eqL, eqV, fechaIso, true);
        if (sim && Array.isArray(sim.pFinal) && sim.pFinal.length === 3) {
          return {
            pL: sim.pFinal[2] * 100,
            pE: sim.pFinal[1] * 100,
            pV: sim.pFinal[0] * 100,
          };
        }
      }
    } catch {
      // Fallback simple si simularPartido no devuelve lo esperado
    }
    const diff = ((eqL.elo || 1500) + 60) - (eqV.elo || 1500);
    const eL = 1 / (1 + Math.pow(10, -diff / 400));
    const pE = Math.max(18, 30 - Math.abs(diff) * 0.04);
    const resto = 100 - pE;
    return { pL: resto * eL, pE, pV: resto * (1 - eL) };
  }

  function detectarProximoPartido(equiposMap) {
    const datos = hState.ctx && hState.ctx.datos ? hState.ctx.datos : {};
    const claves = ["proximos_partidos", "proximos", "fecha_proxima", "partidos_fecha", "partidos"];
    for (const k of claves) {
      const arr = datos[k];
      if (!Array.isArray(arr) || !arr.length) continue;
      let mejor = null;
      let mejorPeso = -1;
      for (const item of arr) {
        if (!item || typeof item !== "object") continue;
        const nL = item.local || item.equipo_local;
        const nV = item.visitante || item.equipo_visitante;
        if (typeof nL !== "string" || typeof nV !== "string") continue;
        const eqL = equiposMap.get(nL);
        const eqV = equiposMap.get(nV);
        if (!eqL || !eqV || eqL.id === eqV.id) continue;
        const peso = (eqL.elo || 1500) + (eqV.elo || 1500);
        if (peso > mejorPeso) {
          mejorPeso = peso;
          mejor = {
            etiqueta: "Partido destacado de la fecha",
            local: eqL,
            visitante: eqV,
            nota: item.fecha ? String(item.fecha) : "Pr\u00f3xima fecha",
          };
        }
      }
      if (mejor) return mejor;
    }
    return null;
  }

  function armarDuelos() {
    const equipos = (hState.ctx.datos && Array.isArray(hState.ctx.datos.equipos))
      ? hState.ctx.datos.equipos.filter((e) => e.activo).slice()
      : [];
    const byName = new Map(equipos.map((e) => [e.nombre, e]));
    const porElo = equipos.slice().sort((a, b) => (b.elo || 0) - (a.elo || 0));
    const duelos = [];
    const vistos = new Set();

    const agregar = (d) => {
      if (!d || !d.local || !d.visitante || d.local.id === d.visitante.id) return;
      const key = `${d.local.id}-${d.visitante.id}`;
      if (vistos.has(key)) return;
      vistos.add(key);
      duelos.push(d);
    };

    const prox = detectarProximoPartido(byName);
    if (prox) agregar(prox);

    const boca = byName.get("Boca Juniors");
    const river = byName.get("River Plate");
    if (boca && river) {
      agregar({
        etiqueta: "Supercl\u00e1sico en n\u00fameros",
        local: boca,
        visitante: river,
        nota: "Qui\u00e9n llegar\u00eda mejor hoy",
      });
    }

    if (porElo.length >= 2) {
      agregar({
        etiqueta: "Duelo de l\u00edderes",
        local: porElo[0],
        visitante: porElo[1],
        nota: "#1 vs #2 del momento",
      });
    }
    if (porElo.length >= 3) {
      agregar({
        etiqueta: "Choque de pesos pesados",
        local: porElo[0],
        visitante: porElo[2],
        nota: "#1 vs #3 del momento",
      });
    }

    const porAtk = equipos.filter((e) => typeof e.atk === "number").sort((a, b) => b.atk - a.atk);
    const porDef = equipos.filter((e) => typeof e.def === "number").sort((a, b) => a.def - b.def);
    if (porAtk.length && porDef.length) {
      const topAtk = porAtk[0];
      const topDef = porDef.find((e) => e.id !== topAtk.id);
      if (topDef) {
        agregar({
          etiqueta: "Ataque vs Muralla",
          local: topAtk,
          visitante: topDef,
          nota: "El que m\u00e1s ataca contra el m\u00e1s firme",
        });
      }
    }

    return duelos;
  }

  function nombreCorto(n) {
    return String(n || "")
      .replace(" Juniors", "")
      .replace(" Plate", "")
      .replace("Atl\u00e9tico ", "Atl. ")
      .replace("Estudiantes LP", "Estudiantes")
      .replace("Gimnasia LP", "Gimnasia");
  }

  function renderHeroDuelo() {
    const root = document.getElementById("lpf-hook-root");
    if (!root) return;
    root.replaceChildren();

    const ctx = hState.ctx;
    const equipos = (ctx.datos && Array.isArray(ctx.datos.equipos))
      ? ctx.datos.equipos.filter((e) => e.activo).slice()
      : [];
    const porElo = equipos.slice().sort((a, b) => (b.elo || 0) - (a.elo || 0));
    const porAtk = equipos.filter((e) => typeof e.atk === "number").sort((a, b) => b.atk - a.atk);
    const porDef = equipos.filter((e) => typeof e.def === "number").sort((a, b) => a.def - b.def);

    // 1. Tarjeta principal: Duelo destacado con probabilidades visuales
    if (hState.duelos.length) {
      const duelo = hState.duelos[hState.dueloIdx % hState.duelos.length];
      const ch = calcularChances(duelo.local, duelo.visitante);
      const pL = Math.round(ch.pL);
      const pV = Math.round(ch.pV);
      const pE = Math.max(0, 100 - pL - pV);

      const card = el("div", "hook-duelo-card");

      const top = el("div", "hook-duelo-top");
      const badgeWrap = el("div", "hook-eyebrow-wrap");
      badgeWrap.append(el("span", "hook-eyebrow", duelo.etiqueta));
      if (duelo.nota) badgeWrap.append(el("span", "hook-note", duelo.nota));
      top.append(badgeWrap);

      if (hState.duelos.length > 1) {
        const btnNext = el("button", "hook-cycle-btn", "Otro duelo");
        btnNext.type = "button";
        btnNext.addEventListener("click", () => {
          hState.dueloIdx = (hState.dueloIdx + 1) % hState.duelos.length;
          renderHeroDuelo();
        });
        top.append(btnNext);
      }

      const arena = el("div", "hook-arena");

      const ladoL = el("div", "hook-team");
      ladoL.append(ctx.crearBadge(duelo.local.nombre, "lg"));
      ladoL.append(el("strong", "hook-team-name", duelo.local.nombre));
      ladoL.append(el("span", "hook-team-pct loc", `${pL}%`));

      const centro = el("div", "hook-vs", "VS");

      const ladoV = el("div", "hook-team");
      ladoV.append(ctx.crearBadge(duelo.visitante.nombre, "lg"));
      ladoV.append(el("strong", "hook-team-name", duelo.visitante.nombre));
      ladoV.append(el("span", "hook-team-pct vis", `${pV}%`));

      arena.append(ladoL, centro, ladoV);

      const bar = el("div", "hook-prob-bar");
      const segL = el("div", "hook-seg loc");
      segL.style.width = `${ch.pL.toFixed(1)}%`;
      const segE = el("div", "hook-seg emp");
      segE.style.width = `${ch.pE.toFixed(1)}%`;
      const segV = el("div", "hook-seg vis");
      segV.style.width = `${ch.pV.toFixed(1)}%`;
      bar.append(segL, segE, segV);

      const barLbls = el("div", "hook-prob-labels");
      barLbls.append(
        el("span", "lbl-loc", `Gana ${nombreCorto(duelo.local.nombre)}`),
        el("span", "lbl-emp", `Empate ${pE}%`),
        el("span", "lbl-vis", `Gana ${nombreCorto(duelo.visitante.nombre)}`)
      );

      const foot = el("div", "hook-duelo-foot");
      const btnSim = el("button", "hook-cta-main", "Simular este partido");
      btnSim.type = "button";
      btnSim.addEventListener("click", () => {
        if (typeof ctx.abrirEnSimulador === "function") {
          ctx.abrirEnSimulador(duelo.local.nombre, duelo.visitante.nombre);
        } else {
          irAPestana("simulador", '.sim-subtab-btn[data-simtab="partido"]');
        }
        setTimeout(() => {
          const pBtn = document.querySelector('.sim-subtab-btn[data-simtab="partido"]');
          if (pBtn) pBtn.click();
        }, 40);
      });
      foot.append(btnSim);

      card.append(top, arena, bar, barLbls, foot);
      root.append(card);
    }

    // 2. Dos botones protagonistas (imposible ignorarlos)
    const ctas = el("div", "hook-quick-ctas");

    const btnChamp = el("button", "hook-quick-btn champ");
    btnChamp.type = "button";
    btnChamp.append(
      el("span", "hook-quick-title", "\u00bfQui\u00e9n sale campe\u00f3n?"),
      el("span", "hook-quick-sub", "Simul\u00e1 miles de torneos")
    );
    btnChamp.addEventListener("click", () =>
      irAPestana("simulador", '.sim-subtab-btn[data-simtab="torneo"]')
    );

    const btnDom = el("button", "hook-quick-btn dom");
    btnDom.type = "button";
    btnDom.append(
      el("span", "hook-quick-title", "\u00bfQui\u00e9n domina la liga?"),
      el("span", "hook-quick-sub", "Ataque vs defensa")
    );
    btnDom.addEventListener("click", () => irAPestana("mapa"));

    ctas.append(btnChamp, btnDom);
    root.append(ctas);

    // 3. Tira compacta 2x2 con hallazgos reales (sin jerga)
    const pulse = el("div", "hook-pulse-grid");

    const addPulse = (lbl, club, val, sub, cls, onClick) => {
      const b = el("button", cls ? `hook-pulse-card ${cls}` : "hook-pulse-card");
      b.type = "button";
      b.append(el("span", "hook-pulse-lbl", lbl));
      const row = el("div", "hook-pulse-row");
      if (club) row.append(ctx.crearBadge(club, "sm"));
      row.append(el("strong", "hook-pulse-val", val));
      b.append(row);
      if (sub) b.append(el("span", "hook-pulse-sub", sub));
      b.addEventListener("click", onClick);
      pulse.append(b);
    };

    if (porElo[0]) {
      addPulse("Equipo #1 hoy", porElo[0].nombre, porElo[0].nombre, "Ver tabla", "cel", () => irAPestana("ranking"));
    }
    if (porAtk[0]) {
      addPulse("M\u00e1s peligroso", porAtk[0].nombre, porAtk[0].nombre, "Mejor ataque", "", () => irAPestana("mapa"));
    }
    if (porDef[0]) {
      addPulse("Mejor muralla", porDef[0].nombre, porDef[0].nombre, "Recibe menos goles", "", () => irAPestana("mapa"));
    }
    const r = hState.eff && hState.eff.resumen ? hState.eff.resumen : null;
    if (r && r.racha_20) {
      addPulse(
        "Aciertos recientes",
        null,
        `${r.racha_20.pct.toFixed(0)}%`,
        `${r.racha_20.aciertos} de ${r.racha_20.total} partidos`,
        "grn",
        () => irAPestana("modelo", '.subtab-btn[data-subtab="efectividad"]')
      );
    } else if (porElo[1]) {
      addPulse("Segundo hoy", porElo[1].nombre, porElo[1].nombre, "Ver tabla", "", () => irAPestana("ranking"));
    }

    if (pulse.children.length) root.append(pulse);
  }

  async function init(ctx) {
    hState.ctx = ctx;
    hState.duelos = armarDuelos();
    hState.dueloIdx = 0;
    renderHeroDuelo();

    try {
      const resp = await fetch("./efectividad.json", { cache: "no-store" });
      if (resp.ok) {
        hState.eff = await resp.json();
        renderHeroDuelo();
      }
    } catch {
      // Sin problema si no existe efectividad.json
    }
  }

  window.LPFPortada = { init };
})();