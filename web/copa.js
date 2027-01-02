(function () {
  "use strict";

  const COPA_URL = "copa_argentina.json";
  const DATOS_URL = "datos_web.json";
  const BATCH_SIZE = 250;

  const ELO_BASE_DIV = {
    1: 1425,
    2: 1350,
    3: 1265,
    4: 1185,
    5: 1145,
  };

  let copaData = null;
  let datosMap = new Map();
  let leagueAvgGoals = 1.13;
  let leagueAvgElo = 1480;
  let cargandoPromesa = null;
  let errorCarga = "";

  // Estado vista Ranking -> Copa Argentina
  const rkState = {
    vista: "cuadro", // "cuadro" | "ronda"
    rondaId: "32avos",
  };

  // Estado vista Simulador -> Torneo -> Copa Argentina
  const simState = {
    modoInicio: "reiniciar", // "reiniciar" | "real"
    vista: "cruces", // "cruces" | "chances" | "cuadro"
    rondaId: "32avos",
    nSims: 2500,
    sortKey: "campPct",
    sortDir: "desc",
    rondas: null, // copia editable de rondas
    corriendo: false,
    runId: 0,
    probs: null, // mapa eid -> stats Monte Carlo
    matchCache: new Map(),
  };

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach((k) => {
        const v = attrs[k];
        if (v === undefined || v === null || v === false) return;
        if (k === "className") node.className = v;
        else if (k === "text") node.textContent = String(v);
        else if (k.startsWith("on") && typeof v === "function") {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else if (k === "disabled") node.disabled = Boolean(v);
        else if (k === "hidden") node.hidden = Boolean(v);
        else node.setAttribute(k, String(v));
      });
    }
    if (Array.isArray(children)) {
      children.forEach((ch) => {
        if (ch === undefined || ch === null || ch === false) return;
        node.appendChild(
          typeof ch === "string" || typeof ch === "number"
            ? document.createTextNode(String(ch))
            : ch
        );
      });
    }
    return node;
  }

  function hashColor(str) {
    let h = 0;
    const s = String(str || "x");
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    const palette = ["#1d4ed8", "#0f766e", "#b91c1c", "#7e22ce", "#c2410c", "#0369a1", "#15803d", "#4338ca"];
    return palette[Math.abs(h) % palette.length];
  }

  function iniciales(nombre) {
    const parts = String(nombre || "?")
      .replace(/\(.*?\)/g, "")
      .trim()
      .split(/\s+/)
      .filter((w) => w.length > 1 && !["de", "del", "la", "el", "y", "los", "las", "club", "atletico", "atlético", "deportivo"].includes(w.toLowerCase()));
    if (!parts.length) return String(nombre || "?").slice(0, 2).toUpperCase();
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }

  function crearEscudo(eq, sizeClass) {
    const clsExtra = sizeClass ? " " + sizeClass : "";
    if (!eq) {
      return el("span", { className: "ca-mono" + clsExtra, style: "background:#334155;", text: "?" });
    }
    const fallback = el("span", {
      className: "ca-mono" + clsExtra,
      style: "background:" + hashColor(eq.id || eq.nombre) + ";",
      text: iniciales(eq.nombre),
    });
    if (!eq.img) return fallback;
    const img = el("img", {
      className: "ca-crest" + clsExtra,
      src: eq.img,
      alt: eq.nombre,
      loading: "lazy",
    });
    img.addEventListener("error", () => {
      if (img.parentNode) img.parentNode.replaceChild(fallback, img);
    });
    return img;
  }

  function divCorta(eq) {
    if (!eq) return "";
    const d = String(eq.division || "");
    if (/primera divisi/i.test(d)) return "1ª";
    if (/nacional/i.test(d)) return "PN";
    if (/primera b/i.test(d)) return "PB";
    if (/federal/i.test(d)) return "FA";
    if (/primera c/i.test(d)) return "PC";
    if (/hist/i.test(d)) return "Asc.";
    return "Reg.";
  }

  async function asegurarDatos() {
    if (copaData) return true;
    if (cargandoPromesa) return cargandoPromesa;
    cargandoPromesa = (async () => {
      try {
        const [rCopa, rDatos] = await Promise.all([
          fetch(COPA_URL, { cache: "no-cache" }),
          fetch(DATOS_URL, { cache: "no-cache" }),
        ]);
        if (!rCopa.ok) throw new Error("No se encontró copa_argentina.json (HTTP " + rCopa.status + ")");
        copaData = await rCopa.json();

        if (rDatos.ok) {
          const dw = await rDatos.json();
          const eqs = Array.isArray(dw.equipos) ? dw.equipos : [];
          datosMap = new Map();
          const activos = eqs.filter((e) => e.activo);
          if (activos.length) {
            const sumElo = activos.reduce((s, e) => s + Number(e.elo || 1480), 0);
            leagueAvgElo = sumElo / activos.length;
            const sumG = activos.reduce((s, e) => s + (Number(e.gf_prom || 1.15) + Number(e.ga_prom || 1.15)) / 2, 0);
            const avgG = sumG / activos.length;
            leagueAvgGoals = Math.max(0.95, Math.min(1.35, avgG));
          }
          eqs.forEach((e) => datosMap.set(e.id, e));
        }

        // Enriquecer equipos con ratings usados por el simulador
        Object.values(copaData.equipos || {}).forEach((eq) => {
          const mod = eq.equipo_modelo_id !== null && eq.equipo_modelo_id !== undefined
            ? datosMap.get(eq.equipo_modelo_id)
            : null;
          if (mod) {
            eq.tieneModelo = true;
            eq.eloSim = Number(mod.elo || leagueAvgElo);
            eq.atkSim = Number(mod.atk_dc !== undefined ? mod.atk_dc : (mod.atk || 0));
            eq.defSim = Number(mod.def_dc !== undefined ? mod.def_dc : (mod.def || 0));
          } else {
            eq.tieneModelo = false;
            const niv = Math.max(1, Math.min(5, Number(eq.nivel || 4)));
            eq.eloSim = ELO_BASE_DIV[niv] || 1185;
            const delta = (eq.eloSim - leagueAvgElo) / 400;
            eq.atkSim = Math.max(-0.95, Math.min(0.65, delta * 0.9));
            eq.defSim = Math.max(-0.65, Math.min(0.95, -delta * 0.9));
          }
        });

        errorCarga = "";
        return true;
      } catch (err) {
        errorCarga = err && err.message ? err.message : "Error cargando datos de Copa Argentina.";
        return false;
      }
    })();
    return cargandoPromesa;
  }

  // === Motor matematico neutral (Poisson + penales 50/50) ===
  function poissonProbs(lambda, maxG) {
    const out = new Array(maxG + 1);
    let p = Math.exp(-lambda);
    out[0] = p;
    for (let k = 1; k <= maxG; k++) {
      p = (p * lambda) / k;
      out[k] = p;
    }
    return out;
  }

  function samplePoisson(lambda) {
    const L = Math.exp(-lambda);
    let k = 0;
    let p = 1;
    do {
      k += 1;
      p *= Math.random();
    } while (p > L && k < 12);
    return k - 1;
  }

  function calcularLambdas(eqA, eqB) {
    const mu = leagueAvgGoals;
    const l1 = Math.max(0.22, Math.min(3.6, mu * Math.exp(eqA.atkSim + eqB.defSim)));
    const l2 = Math.max(0.22, Math.min(3.6, mu * Math.exp(eqB.atkSim + eqA.defSim)));
    return [l1, l2];
  }

  function probsCruce(id1, id2) {
    if (!id1 || !id2) return { p1_90: 0.33, pe: 0.34, p2_90: 0.33, p1_av: 0.5, p2_av: 0.5, l1: 1.1, l2: 1.1 };
    const penApi = window.__LPF_PENALES;
    const penOk = !!(penApi && penApi.isReady());
    const key = id1 + "|" + id2 + (penOk ? "|P" : "|0");
    if (simState.matchCache.has(key)) return simState.matchCache.get(key);
    const eq1 = copaData.equipos[id1];
    const eq2 = copaData.equipos[id2];
    const [l1, l2] = calcularLambdas(eq1, eq2);
    const maxG = 9;
    const pa = poissonProbs(l1, maxG);
    const pb = poissonProbs(l2, maxG);
    let p1 = 0, pe = 0, p2 = 0, total = 0;
    for (let i = 0; i <= maxG; i++) {
      for (let j = 0; j <= maxG; j++) {
        const w = pa[i] * pb[j];
        total += w;
        if (i > j) p1 += w;
        else if (i === j) pe += w;
        else p2 += w;
      }
    }
    if (total > 0) { p1 /= total; pe /= total; p2 /= total; }
    const n1 = (eq1 && (eq1.nombre || eq1.name)) || id1;
    const n2 = (eq2 && (eq2.nombre || eq2.name)) || id2;
    const penInfo = penOk ? penApi.detalleEntre(n1, n2) : null;
    const pPen1 = penInfo ? penInfo.pA : 0.5;
    const pKick1 = penInfo ? penInfo.pKickA : 0.76;
    const pKick2 = penInfo ? penInfo.pKickB : 0.76;
    const res = {
      p1_90: p1,
      pe,
      p2_90: p2,
      p1_av: p1 + pe * pPen1,
      p2_av: p2 + pe * (1.0 - pPen1),
      pPen1,
      pKick1,
      pKick2,
      l1,
      l2,
    };
    simState.matchCache.set(key, res);
    return res;
  }

  function simularPenales(pKick1, pKick2, forceWinnerSide) {
    const p1 = Math.max(0.55, Math.min(0.90, Number(pKick1) || 0.76));
    const p2 = Math.max(0.55, Math.min(0.90, Number(pKick2) || 0.76));
    const sd1 = Math.max(0.55, p1 - 0.02);
    const sd2 = Math.max(0.55, p2 - 0.02);
    for (let tries = 0; tries < 40; tries++) {
      let a = 0, b = 0;
      for (let i = 0; i < 5; i++) {
        if (Math.random() < p1) a += 1;
        const remA = 4 - i;
        if (a > b + remA + 1 || b > a + remA) break;
        if (Math.random() < p2) b += 1;
        if (a > b + remA || b > a + remA) break;
      }
      let sd = 0;
      while (a === b && sd < 30) {
        a += Math.random() < sd1 ? 1 : 0;
        b += Math.random() < sd2 ? 1 : 0;
        sd += 1;
      }
      if (a === b) { a = forceWinnerSide === 2 ? 4 : 5; b = forceWinnerSide === 2 ? 5 : 4; }
      if (!forceWinnerSide || (forceWinnerSide === 1 && a > b) || (forceWinnerSide === 2 && b > a)) {
        return [a, b];
      }
    }
    return forceWinnerSide === 2 ? [4, 5] : [5, 4];
  }

  function simularResultado(id1, id2) {
    const pr = probsCruce(id1, id2);
    const g1 = samplePoisson(pr.l1);
    const g2 = samplePoisson(pr.l2);
    if (g1 > g2) return { g1, g2, p1: null, p2: null, ganador: id1 };
    if (g2 > g1) return { g1, g2, p1: null, p2: null, ganador: id2 };
    const gSide = Math.random() < (pr.pPen1 != null ? pr.pPen1 : 0.5) ? 1 : 2;
    const [p1, p2] = simularPenales(pr.pKick1, pr.pKick2, gSide);
    return { g1, g2, p1, p2, ganador: gSide === 1 ? id1 : id2 };
  }

  function fmtPct(v) {
    const p = v * 100;
    if (p > 0 && p < 0.1) return "<0.1%";
    return p >= 10 ? p.toFixed(1) + "%" : p.toFixed(1) + "%";
  }

  // === Helpers de cuadro ===
  function crearEstadoSimDesdeCopa(modo) {
    const base = copaData.rondas.map((r) => ({
      id: r.id,
      nombre: r.nombre,
      nombre_corto: r.nombre_corto,
      esperados: r.esperados,
      cruces: r.cruces.map((c, idx) => {
        if (modo === "reiniciar") {
          const esPrimero = r.id === "32avos";
          return {
            slot: idx,
            eq1: esPrimero ? c.eq1 : null,
            eq2: esPrimero ? c.eq2 : null,
            g1: null, g2: null, p1: null, p2: null,
            ganador: null,
            origen: "", // "" | "sim" | "manual" | "real"
            fecha: c.fecha || "",
            sede: c.sede || "",
          };
        }
        return {
          slot: idx,
          eq1: c.eq1, eq2: c.eq2,
          g1: c.g1, g2: c.g2, p1: c.p1, p2: c.p2,
          ganador: c.ganador,
          origen: c.ganador ? "real" : "",
          fecha: c.fecha || "",
          sede: c.sede || "",
        };
      }),
    }));
    // Rellenar cruces vacios si faltan
    for (let ri = 0; ri < base.length; ri++) {
      while (base[ri].cruces.length < base[ri].esperados) {
        base[ri].cruces.push({
          slot: base[ri].cruces.length,
          eq1: null, eq2: null,
          g1: null, g2: null, p1: null, p2: null,
          ganador: null, origen: "", fecha: "", sede: "",
        });
      }
    }
    return base;
  }

  function propagarGanador(rondas, rIdx, slotIdx, nuevoGanador) {
    if (rIdx + 1 >= rondas.length) return;
    const pSlot = Math.floor(slotIdx / 2);
    const lado = slotIdx % 2 === 0 ? "eq1" : "eq2";
    const padre = rondas[rIdx + 1].cruces[pSlot];
    if (!padre) return;
    const previo = padre[lado];
    if (previo === nuevoGanador) return;
    padre[lado] = nuevoGanador;
    if (padre.ganador !== null || padre.origen !== "") {
      padre.g1 = null; padre.g2 = null; padre.p1 = null; padre.p2 = null;
      padre.ganador = null;
      padre.origen = "";
      propagarGanador(rondas, rIdx + 1, pSlot, null);
    }
  }

  function hayPendientesReales() {
    if (!copaData) return false;
    return copaData.rondas.some((r) => r.cruces.some((c) => !c.ganador));
  }

  // === Renderizador reutilizable de Cuadro completo ===
  function crearCuadroDOM(rondas, origenOpts) {
    const scrollEl = el("div", { className: "ca-bracket-scroll" });
    const headerRow = el("div", { className: "ca-bracket-headers" });
    const grid = el("div", { className: "ca-bracket-grid" });

    const colEls = [];
    rondas.forEach((r) => {
      headerRow.appendChild(el("div", { className: "ca-bracket-hcol", text: r.nombre_corto }));
    });

    rondas.forEach((r, rIdx) => {
      const col = el("div", {
        className:
          "ca-bcol" +
          (rIdx === 0 ? " is-first" : "") +
          (rIdx === rondas.length - 1 ? " is-last" : ""),
      });
      colEls.push(col);
      r.cruces.forEach((c, slotIdx) => {
        const eq1 = c.eq1 ? copaData.equipos[c.eq1] : null;
        const eq2 = c.eq2 ? copaData.equipos[c.eq2] : null;
        const w = c.ganador;

        const rowTeam = (eq, id, goles, pen) => {
          const isWin = Boolean(w && id && w === id);
          const isLose = Boolean(w && id && w !== id);
          const scChildren = [];
          if (goles !== null && goles !== undefined) scChildren.push(String(goles));
          else if (c.origen === "manual" && isWin) scChildren.push("G");
          if (pen !== null && pen !== undefined) {
            scChildren.push(el("span", { className: "ca-bpen", text: "(" + pen + ")" }));
          }
          return el("div", {
            className: "ca-bteam" + (isWin ? " is-win" : isLose ? " is-lose" : ""),
            title: eq ? eq.nombre : "Por definir",
          }, [
            crearEscudo(eq, "sm"),
            el("span", { className: "ca-bname", text: eq ? eq.nombre : "Por definir" }),
            el("span", { className: "ca-bscore" }, scChildren),
          ]);
        };

        const card = el("div", {
          className: "ca-bcard" + (r.id === "final" ? " is-final" : ""),
        }, [
          rowTeam(eq1, c.eq1, c.g1, c.p1),
          rowTeam(eq2, c.eq2, c.g2, c.p2),
        ]);

        const slot = el("div", {
          className: "ca-bslot " + (slotIdx % 2 === 0 ? "is-even" : "is-odd"),
        }, [card]);
        col.appendChild(slot);
      });
      grid.appendChild(col);
    });

    scrollEl.appendChild(headerRow);
    scrollEl.appendChild(grid);

    const jumpPills = el("div", { className: "ca-round-pills" }, rondas.map((r, rIdx) =>
      el("button", {
        type: "button",
        className: "ca-pill" + (rIdx === 0 ? " active" : ""),
        onClick: (ev) => {
          jumpPills.querySelectorAll(".ca-pill").forEach((b) => b.classList.remove("active"));
          ev.currentTarget.classList.add("active");
          const left = Math.max(0, colEls[rIdx].offsetLeft - 8);
          scrollEl.scrollTo({ left, behavior: "smooth" });
        },
      }, [r.nombre_corto])
    ));

    if (origenOpts && origenOpts.hint) {
      return el("div", { className: "ca-wrap" }, [
        jumpPills,
        el("p", { className: "ca-note", text: origenOpts.hint }),
        scrollEl,
      ]);
    }
    return el("div", { className: "ca-wrap" }, [jumpPills, scrollEl]);
  }

  // ==========================================================
  // SECCION 1: RANKING -> COPA ARGENTINA (CUADRO COMPLETO)
  // ==========================================================
  async function renderRankingCopa() {
    const panel = document.getElementById("rankpanel-copa");
    if (!panel) return;
    panel.innerHTML = "";
    panel.appendChild(el("div", { className: "ca-empty", text: "Cargando cuadro de Copa Argentina..." }));

    const ok = await asegurarDatos();
    panel.innerHTML = "";
    if (!ok) {
      panel.appendChild(el("div", { className: "ca-empty", text: errorCarga }));
      return;
    }

    const wrap = el("div", { className: "ca-wrap" });

    const seg = el("div", { className: "ca-seg" }, [
      el("button", {
        type: "button",
        className: "ca-seg-btn" + (rkState.vista === "cuadro" ? " active" : ""),
        onClick: () => { rkState.vista = "cuadro"; renderRankingCopa(); },
      }, ["Cuadro completo"]),
      el("button", {
        type: "button",
        className: "ca-seg-btn" + (rkState.vista === "ronda" ? " active" : ""),
        onClick: () => { rkState.vista = "ronda"; renderRankingCopa(); },
      }, ["Por ronda"]),
    ]);

    wrap.appendChild(
      el("div", { className: "ca-head" }, [
        el("div", { className: "ca-head-text" }, [
          el("h2", { text: "Copa Argentina " + (copaData.edicion || "") }),
          el("p", {
            text: Object.keys(copaData.equipos || {}).length + " clubes · Fuente: " + (copaData.fuente || "Wikipedia") + (copaData.generado_en ? " · Act. " + copaData.generado_en : ""),
          }),
        ]),
        seg,
      ])
    );

    if (copaData.campeon && copaData.equipos[copaData.campeon]) {
      const camp = copaData.equipos[copaData.campeon];
      const fin = copaData.rondas[copaData.rondas.length - 1]?.cruces?.[0];
      let subTxt = "Campeón de la edición " + copaData.edicion;
      if (fin && fin.g1 !== null && fin.g2 !== null) {
        const rivalId = fin.eq1 === copaData.campeon ? fin.eq2 : fin.eq1;
        const rival = rivalId ? copaData.equipos[rivalId] : null;
        if (rival) {
          const score = fin.eq1 === copaData.campeon ? fin.g1 + "-" + fin.g2 : fin.g2 + "-" + fin.g1;
          const pen = (fin.p1 !== null && fin.p2 !== null)
            ? " (pen. " + (fin.eq1 === copaData.campeon ? fin.p1 + "-" + fin.p2 : fin.p2 + "-" + fin.p1) + ")"
            : "";
          subTxt = "Final: " + score + pen + " vs " + rival.nombre;
        }
      }
      wrap.appendChild(
        el("div", { className: "ca-champion-bar" }, [
          crearEscudo(camp, "lg"),
          el("div", {}, [
            el("div", { className: "ca-champion-lbl", text: "Campeón" }),
            el("div", { className: "ca-champion-name", text: camp.nombre }),
            el("div", { className: "ca-champion-sub", text: subTxt }),
          ]),
        ])
      );
    }

    if (rkState.vista === "cuadro") {
      wrap.appendChild(
        crearCuadroDOM(copaData.rondas, {
          hint: "Deslizá hacia los costados o tocá una ronda para saltar directo a esa instancia.",
        })
      );
    } else {
      const pills = el("div", { className: "ca-round-pills" }, copaData.rondas.map((r) =>
        el("button", {
          type: "button",
          className: "ca-pill" + (rkState.rondaId === r.id ? " active" : ""),
          onClick: () => { rkState.rondaId = r.id; renderRankingCopa(); },
        }, [r.nombre_corto])
      ));
      wrap.appendChild(pills);

      const rondaObj = copaData.rondas.find((r) => r.id === rkState.rondaId) || copaData.rondas[0];
      const grid = el("div", { className: "ca-matches-grid" });
      rondaObj.cruces.forEach((c) => {
        const eq1 = c.eq1 ? copaData.equipos[c.eq1] : null;
        const eq2 = c.eq2 ? copaData.equipos[c.eq2] : null;
        const metaTxt = [c.fecha, c.sede].filter(Boolean).join(" · ") || rondaObj.nombre;
        const tienePen = c.p1 !== null && c.p2 !== null;

        const row = (eq, id, g, p) => {
          const win = Boolean(c.ganador && id && c.ganador === id);
          const lose = Boolean(c.ganador && id && c.ganador !== id);
          return el("div", { className: "ca-mrow" + (win ? " is-win" : lose ? " is-lose" : "") }, [
            crearEscudo(eq),
            el("div", { className: "ca-mrow-info" }, [
              el("div", { className: "ca-mrow-name", text: eq ? eq.nombre : "Por definir" }),
              eq ? el("div", { className: "ca-mrow-sub", text: eq.division }) : null,
            ]),
            el("div", { className: "ca-mrow-right" }, [
              tienePen && p !== null ? el("span", { className: "ca-bpen", text: "(" + p + " p.)" }) : null,
              el("span", { className: "ca-score-box", text: g !== null && g !== undefined ? String(g) : "-" }),
            ]),
          ]);
        };

        grid.appendChild(
          el("div", { className: "ca-mcard" + (c.ganador ? " has-result" : "") }, [
            el("div", { className: "ca-mcard-meta" }, [
              el("span", { text: metaTxt }),
              el("span", { className: "ca-mtag real", text: c.ganador ? "Finalizado" : "Pendiente" }),
            ]),
            row(eq1, c.eq1, c.g1, c.p1),
            row(eq2, c.eq2, c.g2, c.p2),
          ])
        );
      });
      wrap.appendChild(grid);
    }

    panel.appendChild(wrap);
  }

  // ==========================================================
  // SECCION 2: SIMULADOR -> TORNEO -> COPA ARGENTINA
  // ==========================================================
  function correrMonteCarloCopa(progressWrap, progressBar, progressTxt, onDone) {
    if (!simState.rondas || !copaData) return;
    simState.runId += 1;
    const myRun = simState.runId;
    const nSims = simState.nSims;
    simState.corriendo = true;

    const eqIds = Object.keys(copaData.equipos);
    const stats = {};
    eqIds.forEach((id) => {
      stats[id] = { id, eq: copaData.equipos[id], cuartos: 0, semis: 0, final: 0, camp: 0, vivo: false };
    });

    // Marcar quienes siguen vivos o ya estan en la copa actual
    const eliminados = new Set();
    simState.rondas.forEach((r) => {
      r.cruces.forEach((c) => {
        if (c.ganador) {
          if (c.eq1 && c.eq1 !== c.ganador) eliminados.add(c.eq1);
          if (c.eq2 && c.eq2 !== c.ganador) eliminados.add(c.eq2);
        }
      });
    });
    eqIds.forEach((id) => {
      stats[id].vivo = !eliminados.has(id);
    });

    // Precalcular matrices de avance para todos los pares que pueden jugar
    const rondasSnap = simState.rondas.map((r) => ({
      id: r.id,
      cruces: r.cruces.map((c) => ({ eq1: c.eq1, eq2: c.eq2, ganador: c.ganador })),
    }));

    progressWrap.hidden = false;
    progressBar.style.width = "0%";
    progressTxt.textContent = "Calculando chances (0/" + nSims.toLocaleString("es-AR") + ")...";

    let done = 0;

    function stepBatch() {
      if (myRun !== simState.runId) return;
      const hasta = Math.min(nSims, done + BATCH_SIZE);

      for (let s = done; s < hasta; s++) {
        // Arreglo de ganadores por ronda
        let prevWinners = null;
        for (let rIdx = 0; rIdx < rondasSnap.length; rIdx++) {
          const r = rondasSnap[rIdx];
          const curWinners = new Array(r.cruces.length);

          for (let i = 0; i < r.cruces.length; i++) {
            const c = r.cruces[i];
            const a = c.eq1 || (prevWinners ? prevWinners[2 * i] : null);
            const b = c.eq2 || (prevWinners ? prevWinners[2 * i + 1] : null);

            if (r.id === "cuartos") {
              if (a && stats[a]) stats[a].cuartos += 1;
              if (b && stats[b]) stats[b].cuartos += 1;
            } else if (r.id === "semis") {
              if (a && stats[a]) stats[a].semis += 1;
              if (b && stats[b]) stats[b].semis += 1;
            } else if (r.id === "final") {
              if (a && stats[a]) stats[a].final += 1;
              if (b && stats[b]) stats[b].final += 1;
            }

            if (c.ganador) {
              curWinners[i] = c.ganador;
            } else if (a && b) {
              const p1Av = probsCruce(a, b).p1_av;
              curWinners[i] = Math.random() < p1Av ? a : b;
            } else {
              curWinners[i] = a || b || null;
            }

            if (r.id === "final" && curWinners[i] && stats[curWinners[i]]) {
              stats[curWinners[i]].camp += 1;
            }
          }
          prevWinners = curWinners;
        }
      }

      done = hasta;
      const pct = Math.round((done / nSims) * 100);
      progressBar.style.width = pct + "%";
      progressTxt.textContent = "Calculando chances (" + done.toLocaleString("es-AR") + "/" + nSims.toLocaleString("es-AR") + ")...";

      if (done < nSims) {
        setTimeout(stepBatch, 0);
      } else {
        simState.corriendo = false;
        progressWrap.hidden = true;
        const rows = Object.values(stats)
          .filter((st) => st.camp > 0 || st.final > 0 || st.semis > 0 || st.cuartos > 0 || st.vivo)
          .map((st) => ({
            id: st.id,
            eq: st.eq,
            vivo: st.vivo,
            cuartosPct: st.cuartos / nSims,
            semisPct: st.semis / nSims,
            finalPct: st.final / nSims,
            campPct: st.camp / nSims,
          }));
        simState.probs = { nSims, rows };
        if (onDone) onDone();
      }
    }

    setTimeout(stepBatch, 0);
  }

  function inicializarEstadoSimCopa() {
    if (!copaData || simState.rondas) return;
    simState.modoInicio = hayPendientesReales() ? "real" : "reiniciar";
    simState.rondas = crearEstadoSimDesdeCopa(simState.modoInicio);
    simState.rondaId = "32avos";
    if (simState.modoInicio === "real") {
      const primeraPend = simState.rondas.find((r) => r.cruces.some((c) => !c.ganador));
      if (primeraPend) simState.rondaId = primeraPend.id;
    }
  }

  async function renderSimCopa(recalcAuto) {
    const panel = document.getElementById("torneopanel-copa");
    if (!panel) return;

    if (!copaData) {
      panel.innerHTML = "";
      panel.appendChild(el("div", { className: "ca-empty", text: "Cargando simulador de Copa Argentina..." }));
      const ok = await asegurarDatos();
      if (!ok) {
        panel.innerHTML = "";
        panel.appendChild(el("div", { className: "ca-empty", text: errorCarga }));
        return;
      }
    }

    inicializarEstadoSimCopa();
    panel.innerHTML = "";

    const wrap = el("div", { className: "ca-wrap" });
    wrap.appendChild(
      el("div", { className: "ca-head" }, [
        el("div", { className: "ca-head-text" }, [
          el("h2", { text: "Simulador Copa Argentina " + (copaData.edicion || "") }),
          el("p", {
            text: "Simulá cruce por cruce (o elegí ganadores) y recalculá las chances de campeón desde el cuadro actual.",
          }),
        ]),
      ])
    );

    const progressWrap = el("div", { className: "ca-progress", hidden: true });
    const progressBar = el("div", { className: "ca-bar-fill", style: "width:0%;" });
    const progressTxt = el("span", { text: "" });
    progressWrap.appendChild(
      el("div", { className: "ca-bar-track", style: "flex:1;" }, [progressBar])
    );
    progressWrap.appendChild(progressTxt);

    const favSlot = el("div", {});
    const subViewSlot = el("div", {});

    function pintarFavoritos() {
      favSlot.innerHTML = "";
      if (!simState.probs || !simState.probs.rows.length) return;
      const top = simState.probs.rows.slice().sort((a, b) => b.campPct - a.campPct).slice(0, 3);
      favSlot.appendChild(
        el("div", { className: "ca-fav-grid" }, top.map((it, idx) =>
          el("div", { className: "ca-fav-card" }, [
            crearEscudo(it.eq, "lg"),
            el("div", { style: "min-width:0;" }, [
              el("div", { className: "ca-fav-sub", text: "#" + (idx + 1) + " candidato" }),
              el("div", { className: "ca-fav-name", text: it.eq.nombre }),
              el("div", { className: "ca-fav-pct", text: fmtPct(it.campPct) }),
            ]),
          ])
        ))
      );
    }

    function pintarSubVista() {
      subViewSlot.innerHTML = "";
      if (simState.vista === "cruces") {
        const pills = el("div", { className: "ca-round-pills" }, simState.rondas.map((r) => {
          const hechos = r.cruces.filter((c) => c.ganador).length;
          return el("button", {
            type: "button",
            className: "ca-pill" + (simState.rondaId === r.id ? " active" : ""),
            onClick: () => { simState.rondaId = r.id; pintarSubVista(); },
          }, [r.nombre_corto + " (" + hechos + "/" + r.esperados + ")"]);
        }));
        subViewSlot.appendChild(pills);

        const rIdx = Math.max(0, simState.rondas.findIndex((r) => r.id === simState.rondaId));
        const ronda = simState.rondas[rIdx];
        const grid = el("div", { className: "ca-matches-grid" });

        ronda.cruces.forEach((c, slotIdx) => {
          const eq1 = c.eq1 ? copaData.equipos[c.eq1] : null;
          const eq2 = c.eq2 ? copaData.equipos[c.eq2] : null;
          const listo = Boolean(eq1 && eq2);
          const pr = listo ? probsCruce(c.eq1, c.eq2) : null;

          let tagTxt = "Por definir";
          let tagCls = "ca-mtag";
          if (c.origen === "real") { tagTxt = "Real"; tagCls += " real"; }
          else if (c.origen === "sim") { tagTxt = "Simulado"; tagCls += " sim"; }
          else if (c.origen === "manual") { tagTxt = "Elegido"; tagCls += " manual"; }
          else if (listo) { tagTxt = "Tocá un club o simulá"; }

          const makeTeamBtn = (eq, id, goles, pen, pAv) => {
            const isWin = Boolean(c.ganador && id && c.ganador === id);
            const isLose = Boolean(c.ganador && id && c.ganador !== id);
            const sub = eq
              ? divCorta(eq) + " · Elo " + Math.round(eq.eloSim) + (eq.tieneModelo ? "" : " (est.)")
              : "";
            const attrs = {
              type: "button",
              className: "ca-mrow" + (isWin ? " is-win" : isLose ? " is-lose" : ""),
              disabled: !listo,
              onClick: () => {
                if (!listo || !id) return;
                c.g1 = null; c.g2 = null; c.p1 = null; c.p2 = null;
                c.ganador = id;
                c.origen = "manual";
                propagarGanador(simState.rondas, rIdx, slotIdx, id);
                pintarSubVista();
              },
            };
            const rightNodes = [];
            if (pr) rightNodes.push(el("span", { className: "ca-pct-pill", text: fmtPct(pAv) }));
            if (pen !== null && pen !== undefined) rightNodes.push(el("span", { className: "ca-bpen", text: "(" + pen + "p)" }));
            if (goles !== null && goles !== undefined) {
              rightNodes.push(el("span", { className: "ca-score-box", text: String(goles) }));
            } else if (c.origen === "manual" && isWin) {
              rightNodes.push(el("span", { className: "ca-score-box", text: "G" }));
            }

            return el("button", attrs, [
              crearEscudo(eq),
              el("div", { className: "ca-mrow-info" }, [
                el("div", { className: "ca-mrow-name", text: eq ? eq.nombre : "Por definir" }),
                sub ? el("div", { className: "ca-mrow-sub", text: sub }) : null,
              ]),
              el("div", { className: "ca-mrow-right" }, rightNodes),
            ]);
          };

          const footTxt = pr
            ? "90': " + Math.round(pr.p1_90 * 100) + "% · E " + Math.round(pr.pe * 100) + "% · " + Math.round(pr.p2_90 * 100) + "%"
            : "Esperando ganador de la llave previa";

          const simBtn = el("button", {
            type: "button",
            className: "ca-mbtn",
            disabled: !listo,
            onClick: () => {
              if (!listo) return;
              const res = simularResultado(c.eq1, c.eq2);
              c.g1 = res.g1; c.g2 = res.g2; c.p1 = res.p1; c.p2 = res.p2;
              c.ganador = res.ganador;
              c.origen = "sim";
              propagarGanador(simState.rondas, rIdx, slotIdx, res.ganador);
              pintarSubVista();
            },
          }, [c.ganador ? "Volver a simular" : "Simular"]);

          grid.appendChild(
            el("div", { className: "ca-mcard" + (c.ganador ? " has-result" : "") }, [
              el("div", { className: "ca-mcard-meta" }, [
                el("span", { text: ronda.nombre_corto + " · Llave " + (slotIdx + 1) }),
                el("span", { className: tagCls, text: tagTxt }),
              ]),
              makeTeamBtn(eq1, c.eq1, c.g1, c.p1, pr ? pr.p1_av : 0),
              makeTeamBtn(eq2, c.eq2, c.g2, c.p2, pr ? pr.p2_av : 0),
              el("div", { className: "ca-mfoot" }, [
                el("span", { className: "ca-mprobs", text: footTxt }),
                simBtn,
              ]),
            ])
          );
        });

        // Banner si ya hay campeon en la simulacion
        const fin = simState.rondas[simState.rondas.length - 1]?.cruces?.[0];
        if (fin && fin.ganador && copaData.equipos[fin.ganador]) {
          const camp = copaData.equipos[fin.ganador];
          subViewSlot.appendChild(
            el("div", { className: "ca-champion-bar", style: "margin:10px 0;" }, [
              crearEscudo(camp, "lg"),
              el("div", {}, [
                el("div", { className: "ca-champion-lbl", text: "Campeón de tu simulación" }),
                el("div", { className: "ca-champion-name", text: camp.nombre }),
              ]),
            ])
          );
        }

        subViewSlot.appendChild(grid);
      } else if (simState.vista === "chances") {
        if (!simState.probs) {
          subViewSlot.appendChild(el("div", { className: "ca-empty", text: "Tocá «Calcular chances» para correr la simulación de Monte Carlo sobre el cuadro actual." }));
          return;
        }
        const { nSims, rows } = simState.probs;
        const topBar = rows.slice().sort((a, b) => b.campPct - a.campPct).slice(0, 12);
        const maxCamp = Math.max(0.01, topBar[0]?.campPct || 0.01);

        subViewSlot.appendChild(
          el("div", { className: "card", style: "margin-bottom:10px;" }, [
            el("h3", { className: "section-title", style: "margin-top:0;", text: "Principales candidatos (" + nSims.toLocaleString("es-AR") + " simulaciones)" }),
            el("div", { className: "ca-bars" }, topBar.map((it) =>
              el("div", { className: "ca-bar-row" }, [
                el("div", { className: "ca-bar-club" }, [
                  crearEscudo(it.eq, "sm"),
                  el("span", { text: it.eq.nombre }),
                ]),
                el("div", { className: "ca-bar-track" }, [
                  el("div", { className: "ca-bar-fill", style: "width:" + Math.max(2, (it.campPct / maxCamp) * 100).toFixed(1) + "%;" }),
                ]),
                el("div", { className: "ca-bar-val", text: fmtPct(it.campPct) }),
              ])
            )),
          ])
        );

        const sorted = rows.slice().sort((a, b) => {
          const dir = simState.sortDir === "asc" ? 1 : -1;
          if (simState.sortKey === "nombre") return dir * a.eq.nombre.localeCompare(b.eq.nombre, "es");
          if (simState.sortKey === "eloSim") return dir * (a.eq.eloSim - b.eq.eloSim);
          return dir * (a[simState.sortKey] - b[simState.sortKey]);
        });

        const makeTh = (label, key, extraCls) =>
          el("th", {
            className: "sortable" + (extraCls ? " " + extraCls : ""),
            text: label + (simState.sortKey === key ? (simState.sortDir === "desc" ? " ↓" : " ↑") : ""),
            onClick: () => {
              if (simState.sortKey === key) simState.sortDir = simState.sortDir === "desc" ? "asc" : "desc";
              else { simState.sortKey = key; simState.sortDir = key === "nombre" ? "asc" : "desc"; }
              pintarSubVista();
            },
          });

        const tbody = el("tbody", {}, sorted.map((it, idx) =>
          el("tr", {}, [
            el("td", { text: String(idx + 1) }),
            el("td", {}, [
              el("div", { className: "ca-club-cell" }, [
                crearEscudo(it.eq, "sm"),
                el("span", { text: it.eq.nombre }),
                !it.eq.tieneModelo ? el("span", { className: "ca-est-badge", text: "est." }) : null,
              ]),
            ]),
            el("td", { className: "hide-sm", text: divCorta(it.eq) }),
            el("td", { className: "hide-sm", text: String(Math.round(it.eq.eloSim)) }),
            el("td", { className: "hide-sm", text: fmtPct(it.cuartosPct) }),
            el("td", { text: fmtPct(it.semisPct) }),
            el("td", { text: fmtPct(it.finalPct) }),
            el("td", { style: "font-weight:800;color:#7dd3fc;", text: fmtPct(it.campPct) }),
          ])
        ));

        subViewSlot.appendChild(
          el("div", { className: "card", style: "padding:0.75rem;" }, [
            el("div", { className: "table-wrap" }, [
              el("table", { className: "data-table" }, [
                el("thead", {}, [
                  el("tr", {}, [
                    el("th", { text: "#" }),
                    makeTh("Club", "nombre"),
                    el("th", { className: "hide-sm", text: "Div." }),
                    makeTh("Elo", "eloSim", "hide-sm"),
                    makeTh("Cuartos", "cuartosPct", "hide-sm"),
                    makeTh("Semis", "semisPct"),
                    makeTh("Final", "finalPct"),
                    makeTh("Campeón", "campPct"),
                  ]),
                ]),
                tbody,
              ]),
            ]),
            el("p", {
              className: "ca-note",
              text: "Cancha neutral (sin localía) y penales en caso de empate. Los clubes con datos en datos_web.json usan su ataque/defensa real del modelo; los marcados con «est.» usan una base estimada por su categoría.",
            }),
          ])
        );
      } else {
        subViewSlot.appendChild(
          crearCuadroDOM(simState.rondas, {
            hint: "Vista completa de tu cuadro simulado actual.",
          })
        );
      }
    }

    // Controles
    const selInicio = el("select", { className: "select", "aria-label": "Punto de partida" }, [
      el("option", { value: "reiniciar", text: "Desde 32avos (cuadro completo)" }),
      hayPendientesReales() ? el("option", { value: "real", text: "Usar resultados reales cargados" }) : null,
    ]);
    selInicio.value = simState.modoInicio;
    selInicio.addEventListener("change", () => {
      simState.modoInicio = selInicio.value;
      simState.rondas = crearEstadoSimDesdeCopa(simState.modoInicio);
      simState.rondaId = "32avos";
      correrMonteCarloCopa(progressWrap, progressBar, progressTxt, () => {
        pintarFavoritos();
        pintarSubVista();
      });
    });

    const selSims = el("select", { className: "select", "aria-label": "Cantidad de simulaciones" }, [
      el("option", { value: "1000", text: "1.000 (rápida)" }),
      el("option", { value: "2500", text: "2.500 (equilibrada)" }),
      el("option", { value: "5000", text: "5.000 (precisa)" }),
      el("option", { value: "10000", text: "10.000 (máxima)" }),
    ]);
    selSims.value = String(simState.nSims);
    selSims.addEventListener("change", () => {
      simState.nSims = parseInt(selSims.value, 10) || 2500;
    });

    const btnCalc = el("button", {
      type: "button",
      className: "btn btn-primary",
      onClick: () => {
        correrMonteCarloCopa(progressWrap, progressBar, progressTxt, () => {
          pintarFavoritos();
          simState.vista = "chances";
          actualizarSubBtns();
          pintarSubVista();
        });
      },
    }, ["Calcular chances"]);

    const btnSimRonda = el("button", {
      type: "button",
      className: "btn",
      onClick: () => {
        const rIdx = Math.max(0, simState.rondas.findIndex((r) => r.id === simState.rondaId));
        const r = simState.rondas[rIdx];
        let simCount = 0;
        r.cruces.forEach((c, slotIdx) => {
          if (c.eq1 && c.eq2 && !c.ganador) {
            const res = simularResultado(c.eq1, c.eq2);
            c.g1 = res.g1; c.g2 = res.g2; c.p1 = res.p1; c.p2 = res.p2;
            c.ganador = res.ganador; c.origen = "sim";
            propagarGanador(simState.rondas, rIdx, slotIdx, res.ganador);
            simCount += 1;
          }
        });
        if (simCount === 0 && rIdx + 1 < simState.rondas.length) {
          simState.rondaId = simState.rondas[rIdx + 1].id;
        }
        pintarSubVista();
      },
    }, ["Simular ronda"]);

    const btnSimTodo = el("button", {
      type: "button",
      className: "btn",
      onClick: () => {
        simState.rondas.forEach((r, rIdx) => {
          r.cruces.forEach((c, slotIdx) => {
            if (c.eq1 && c.eq2 && !c.ganador) {
              const res = simularResultado(c.eq1, c.eq2);
              c.g1 = res.g1; c.g2 = res.g2; c.p1 = res.p1; c.p2 = res.p2;
              c.ganador = res.ganador; c.origen = "sim";
              propagarGanador(simState.rondas, rIdx, slotIdx, res.ganador);
            }
          });
        });
        simState.rondaId = "final";
        pintarSubVista();
      },
    }, ["Simular todo"]);

    const btnReset = el("button", {
      type: "button",
      className: "btn",
      onClick: () => {
        simState.rondas = crearEstadoSimDesdeCopa(simState.modoInicio);
        simState.rondaId = "32avos";
        correrMonteCarloCopa(progressWrap, progressBar, progressTxt, () => {
          pintarFavoritos();
          pintarSubVista();
        });
      },
    }, ["Reiniciar"]);

    wrap.appendChild(
      el("div", { className: "card" }, [
        el("div", { className: "ca-sim-controls" }, [
          el("div", { className: "field" }, [el("label", { text: "Inicio" }), selInicio]),
          el("div", { className: "field" }, [el("label", { text: "Simulaciones" }), selSims]),
          btnCalc,
        ]),
        el("div", { className: "ca-btn-row" }, [btnSimRonda, btnSimTodo, btnReset]),
      ])
    );

    wrap.appendChild(progressWrap);
    wrap.appendChild(favSlot);

    const viewBtns = [
      { id: "cruces", label: "Cruces" },
      { id: "chances", label: "Chances de campeón" },
      { id: "cuadro", label: "Cuadro" },
    ];
    const segBar = el("div", { className: "ca-seg" });
    const btnMap = {};
    function actualizarSubBtns() {
      Object.keys(btnMap).forEach((k) => {
        btnMap[k].classList.toggle("active", k === simState.vista);
      });
    }
    viewBtns.forEach((vb) => {
      const b = el("button", {
        type: "button",
        className: "ca-seg-btn" + (simState.vista === vb.id ? " active" : ""),
        onClick: () => {
          simState.vista = vb.id;
          actualizarSubBtns();
          pintarSubVista();
        },
      }, [vb.label]);
      btnMap[vb.id] = b;
      segBar.appendChild(b);
    });
    wrap.appendChild(segBar);
    wrap.appendChild(subViewSlot);

    panel.appendChild(wrap);
    pintarFavoritos();
    pintarSubVista();

    if (recalcAuto || !simState.probs) {
      correrMonteCarloCopa(progressWrap, progressBar, progressTxt, () => {
        pintarFavoritos();
        if (simState.vista === "chances") pintarSubVista();
      });
    }
  }

  // ==========================================================
  // INICIALIZACION Y ENGANCHE DE PESTANAS
  // ==========================================================
  function activarTorneoSubtab(tabId) {
    document.querySelectorAll(".torneo-subtab-btn").forEach((b) => {
      const act = b.getAttribute("data-torneotab") === tabId;
      b.classList.toggle("active", act);
      b.setAttribute("aria-selected", act ? "true" : "false");
    });
    document.querySelectorAll(".torneo-subpanel").forEach((p) => {
      p.classList.toggle("active", p.id === "torneopanel-" + tabId);
    });
    if (tabId === "copa") {
      renderSimCopa(false);
    }
  }

  function init() {
    document.addEventListener("click", (ev) => {
      const t = ev.target;
      if (!t || !t.closest) return;

      const tBtn = t.closest(".torneo-subtab-btn");
      if (tBtn) {
        const id = tBtn.getAttribute("data-torneotab");
        if (id) activarTorneoSubtab(id);
        return;
      }

      const rBtn = t.closest('.rank-subtab-btn[data-ranktab="copa"]');
      if (rBtn) {
        renderRankingCopa();
        return;
      }

      const rkMain = t.closest('.tab-btn[data-tab="ranking"]');
      if (rkMain) {
        const activeCopa = document.querySelector('.rank-subtab-btn[data-ranktab="copa"].active');
        if (activeCopa) renderRankingCopa();
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();