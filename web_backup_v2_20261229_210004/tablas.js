(() => {
  "use strict";

  const tbState = {
    ctx: null,
    anios: [],
    anio: "all",
    cond: "all", // all | L | V
    filtro: "",
    sortKey: "pts",
    sortDir: "desc",
    golData: null,
    golModo: "goles", // goles | asistencias
    golFiltro: "",
  };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function safeNorm(str) {
    if (tbState.ctx && typeof tbState.ctx.norm === "function") {
      return tbState.ctx.norm(str);
    }
    return String(str || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }

  function badge(nombre, size = "sm") {
    if (tbState.ctx && typeof tbState.ctx.crearBadge === "function") {
      return tbState.ctx.crearBadge(nombre, size);
    }
    return el("span", "tb-club-dot", String(nombre || "?").slice(0, 2).toUpperCase());
  }

  function partidosOrdenados() {
    const rows = (tbState.ctx?.datos?.partidos_compactos || []).slice();
    rows.sort((a, b) => String(a[0] || "").localeCompare(String(b[0] || "")));
    return rows;
  }

  function calcularTabla(anioSel, condSel) {
    const byId = new Map();
    (tbState.ctx?.datos?.equipos || []).forEach((eq) => byId.set(eq.id, eq));

    const stats = new Map();
    const asegurar = (id) => {
      if (!stats.has(id)) {
        const eq = byId.get(id);
        stats.set(id, {
          id,
          nombre: eq ? eq.nombre : `Club ${id}`,
          pj: 0,
          g: 0,
          e: 0,
          p: 0,
          gf: 0,
          gc: 0,
          dg: 0,
          pts: 0,
          ultimos: [],
          pjL: 0,
          ptsL: 0,
          pjV: 0,
          ptsV: 0,
          over25: 0,
          btts: 0,
        });
      }
      return stats.get(id);
    };

    const sum = {
      pj: 0,
      goles: 0,
      loc: 0,
      emp: 0,
      vis: 0,
      over25: 0,
      btts: 0,
    };

    const rows = partidosOrdenados();
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const fecha = String(r[0] || "");
      const yr = fecha.slice(0, 4);
      if (anioSel !== "all" && yr !== anioSel) continue;

      const idL = r[1];
      const idV = r[2];
      const ga = Number(r[3]);
      const gb = Number(r[4]);
      if (!Number.isFinite(ga) || !Number.isFinite(gb)) continue;
      if (!byId.has(idL) || !byId.has(idV)) continue;

      sum.pj++;
      sum.goles += ga + gb;
      if (ga > gb) sum.loc++;
      else if (ga === gb) sum.emp++;
      else sum.vis++;
      if (ga + gb >= 3) sum.over25++;
      if (ga >= 1 && gb >= 1) sum.btts++;

      const eqL = asegurar(idL);
      const eqV = asegurar(idV);

      eqL.pjL++;
      eqV.pjV++;
      if (ga > gb) eqL.ptsL += 3;
      else if (ga === gb) {
        eqL.ptsL += 1;
        eqV.ptsV += 1;
      } else {
        eqV.ptsV += 3;
      }

      if (condSel === "all" || condSel === "L") {
        eqL.pj++;
        eqL.gf += ga;
        eqL.gc += gb;
        if (ga + gb >= 3) eqL.over25++;
        if (ga >= 1 && gb >= 1) eqL.btts++;
        let resL = "E";
        if (ga > gb) {
          eqL.g++;
          eqL.pts += 3;
          resL = "G";
        } else if (ga === gb) {
          eqL.e++;
          eqL.pts += 1;
        } else {
          eqL.p++;
          resL = "P";
        }
        eqL.ultimos.push({ r: resL, f: fecha, rival: eqV.nombre, m: `${ga}-${gb}`, c: "L" });
      }

      if (condSel === "all" || condSel === "V") {
        eqV.pj++;
        eqV.gf += gb;
        eqV.gc += ga;
        if (ga + gb >= 3) eqV.over25++;
        if (ga >= 1 && gb >= 1) eqV.btts++;
        let resV = "E";
        if (gb > ga) {
          eqV.g++;
          eqV.pts += 3;
          resV = "G";
        } else if (gb === ga) {
          eqV.e++;
          eqV.pts += 1;
        } else {
          eqV.p++;
          resV = "P";
        }
        eqV.ultimos.push({ r: resV, f: fecha, rival: eqL.nombre, m: `${ga}-${gb}`, c: "V" });
      }
    }

    const lista = Array.from(stats.values()).filter((x) => x.pj > 0);
    lista.forEach((x) => {
      x.dg = x.gf - x.gc;
      x.ultimos = x.ultimos.slice(-5);
    });

    return { lista, sum };
  }

  function crearPills(items) {
    const wrap = el("div", "tb-pills");
    if (!items || !items.length) {
      wrap.append(el("span", "muted", "—"));
      return wrap;
    }
    items.forEach((it) => {
      const p = el("span", `tb-pill tb-${it.r}`, it.r);
      p.title = `${it.f} · ${it.c === "L" ? "Local" : "Visit."} vs ${it.rival} (${it.m})`;
      wrap.append(p);
    });
    return wrap;
  }

  function poblarSelectAnio(sel) {
    if (!sel) return;
    sel.replaceChildren();
    tbState.anios.forEach((yr) => {
      sel.append(new Option(`Temporada ${yr}`, yr));
    });
    sel.append(new Option("Todo el historial", "all"));
    sel.value = tbState.anio;
  }

  function renderPosiciones() {
    const tbody = document.getElementById("pos-tabla-body");
    const nota = document.getElementById("pos-nota");
    if (!tbody) return;
    tbody.replaceChildren();

    const { lista, sum } = calcularTabla(tbState.anio, tbState.cond);
    const q = safeNorm(tbState.filtro.trim());
    const filtrados = lista.filter((x) => !q || safeNorm(x.nombre).includes(q));

    const dir = tbState.sortDir === "asc" ? 1 : -1;
    filtrados.sort((a, b) => {
      if (tbState.sortKey === "nombre") return a.nombre.localeCompare(b.nombre, "es") * dir;
      const diff = (a[tbState.sortKey] - b[tbState.sortKey]) * dir;
      if (diff !== 0) return diff;
      if (b.pts !== a.pts) return b.pts - a.pts;
      if (b.dg !== a.dg) return b.dg - a.dg;
      if (b.gf !== a.gf) return b.gf - a.gf;
      return a.nombre.localeCompare(b.nombre, "es");
    });

    if (!filtrados.length) {
      const tr = el("tr");
      const td = el("td", "muted", "No hay partidos para ese filtro.");
      td.colSpan = 11;
      td.style.textAlign = "center";
      td.style.padding = "1rem";
      tr.append(td);
      tbody.append(tr);
    } else {
      filtrados.forEach((row, idx) => {
        const tr = el("tr", "tb-row-click");
        const pos = idx + 1;
        const rCls = pos <= 3 && tbState.sortKey === "pts" && tbState.sortDir === "desc" ? `rank-num rank-${pos}` : "rank-num";
        const tdPos = el("td");
        tdPos.append(el("span", rCls, String(pos)));

        const tdClub = el("td");
        const wrapC = el("div", "club-cell");
        wrapC.append(badge(row.nombre, "sm"), el("span", "", row.nombre));
        tdClub.append(wrapC);

        const tdPts = el("td", "num tb-pts", String(row.pts));
        const tdPj = el("td", "num", String(row.pj));
        const tdG = el("td", "num", String(row.g));
        const tdE = el("td", "num", String(row.e));
        const tdP = el("td", "num", String(row.p));
        const tdGf = el("td", "num", String(row.gf));
        const tdGc = el("td", "num", String(row.gc));
        const dgTxt = row.dg > 0 ? `+${row.dg}` : String(row.dg);
        const dgCls = row.dg > 0 ? "num tb-pos-dg" : (row.dg < 0 ? "num tb-neg-dg" : "num");
        const tdDg = el("td", dgCls, dgTxt);
        const tdUlt = el("td");
        tdUlt.append(crearPills(row.ultimos));

        tr.append(tdPos, tdClub, tdPts, tdPj, tdG, tdE, tdP, tdGf, tdGc, tdDg, tdUlt);
        tr.addEventListener("click", () => {
          if (tbState.ctx && typeof tbState.ctx.abrirEnSimulador === "function") {
            const rival = row.nombre === "Boca Juniors" ? "River Plate" : "Boca Juniors";
            tbState.ctx.abrirEnSimulador(row.nombre, rival);
          }
        });
        tbody.append(tr);
      });
    }

    if (nota) {
      const hasta = tbState.ctx?.datos?.datos_hasta || "—";
      const lblAnio = tbState.anio === "all" ? "todo el historial" : `el año ${tbState.anio}`;
      const lblCond = tbState.cond === "L" ? " (solo de local)" : (tbState.cond === "V" ? " (solo de visitante)" : "");
      nota.textContent =
        `Tabla armada con los ${sum.pj.toLocaleString("es-AR")} resultados cargados en ${lblAnio}${lblCond} ` +
        `(datos hasta ${hasta}). En años con dos torneos o zonas, suma todos los partidos jugados en el año.`;
    }
  }

  function renderListaTop(parent, titulo, items) {
    const card = el("div", "card");
    card.append(el("h3", "section-title", titulo));
    const list = el("div", "tb-list");
    if (!items.length) {
      list.append(el("p", "muted", "Sin datos suficientes."));
    } else {
      items.forEach((it, idx) => {
        const row = el("div", "tb-list-row");
        const pos = el("span", idx === 0 ? "rank-num rank-1" : "rank-num", String(idx + 1));
        const mid = el("div", "tb-club-meta");
        const txt = el("div", "tb-club-txt");
        txt.append(el("span", "tb-club-name", it.nombre), el("span", "tb-club-sub", it.sub));
        mid.append(badge(it.nombre, "sm"), txt);
        row.append(pos, mid, el("span", "tb-stat-val", it.val));
        list.append(row);
      });
    }
    card.append(list);
    parent.append(card);
  }

  function renderStats() {
    const kpiWrap = document.getElementById("tb-stats-kpis");
    const splitWrap = document.getElementById("tb-stats-split");
    const grid = document.getElementById("tb-stats-grid");
    if (!kpiWrap || !splitWrap || !grid) return;
    kpiWrap.replaceChildren();
    splitWrap.replaceChildren();
    grid.replaceChildren();

    const { lista, sum } = calcularTabla(tbState.anio, "all");
    if (!sum.pj) {
      grid.append(el("p", "muted", "No hay partidos cargados para este período."));
      return;
    }

    const addKpi = (wrap, lbl, val, sub) => {
      const box = el("div", "tb-kpi");
      box.append(el("div", "tb-kpi-lbl", lbl), el("div", "tb-kpi-val", val));
      if (sub) box.append(el("div", "tb-kpi-sub", sub));
      wrap.append(box);
    };

    const gxp = sum.goles / sum.pj;
    const o25 = (sum.over25 / sum.pj) * 100;
    const bt = (sum.btts / sum.pj) * 100;
    addKpi(kpiWrap, "Partidos", sum.pj.toLocaleString("es-AR"), tbState.anio === "all" ? "Historial completo" : `Año ${tbState.anio}`);
    addKpi(kpiWrap, "Goles por PJ", gxp.toFixed(2), `${sum.goles.toLocaleString("es-AR")} goles en total`);
    addKpi(kpiWrap, "Más de 2.5 goles", `${o25.toFixed(1)}%`, `${sum.over25.toLocaleString("es-AR")} partidos`);
    addKpi(kpiWrap, "Ambos anotan", `${bt.toFixed(1)}%`, `${sum.btts.toLocaleString("es-AR")} partidos`);

    addKpi(splitWrap, "Gana Local", `${((sum.loc / sum.pj) * 100).toFixed(1)}%`, `${sum.loc} PJ`);
    addKpi(splitWrap, "Empate", `${((sum.emp / sum.pj) * 100).toFixed(1)}%`, `${sum.emp} PJ`);
    addKpi(splitWrap, "Gana Visit.", `${((sum.vis / sum.pj) * 100).toFixed(1)}%`, `${sum.vis} PJ`);

    const maxPj = Math.max(...lista.map((x) => x.pj), 1);
    const minPj = tbState.anio === "all" ? Math.min(30, Math.max(5, Math.floor(maxPj * 0.2))) : Math.max(3, Math.floor(maxPj * 0.4));
    const estables = lista.filter((x) => x.pj >= minPj);

    const topGf = lista
      .slice()
      .sort((a, b) => (b.gf - a.gf) || (a.pj - b.pj))
      .slice(0, 5)
      .map((x) => ({
        nombre: x.nombre,
        val: `${x.gf} goles`,
        sub: `${(x.gf / x.pj).toFixed(2)} por PJ (${x.pj} PJ)`,
      }));

    const topDef = estables
      .slice()
      .sort((a, b) => (a.gc / a.pj) - (b.gc / b.pj))
      .slice(0, 5)
      .map((x) => ({
        nombre: x.nombre,
        val: `${(x.gc / x.pj).toFixed(2)} / PJ`,
        sub: `${x.gc} goles en contra (${x.pj} PJ)`,
      }));

    const topLoc = lista
      .filter((x) => x.pjL > 0)
      .slice()
      .sort((a, b) => (b.ptsL - a.ptsL) || (b.ptsL / b.pjL - a.ptsL / a.pjL))
      .slice(0, 5)
      .map((x) => ({
        nombre: x.nombre,
        val: `${x.ptsL} pts`,
        sub: `${(x.ptsL / x.pjL).toFixed(2)} pts/PJ (${x.pjL} de local)`,
      }));

    const topVis = lista
      .filter((x) => x.pjV > 0)
      .slice()
      .sort((a, b) => (b.ptsV - a.ptsV) || (b.ptsV / b.pjV - a.ptsV / a.pjV))
      .slice(0, 5)
      .map((x) => ({
        nombre: x.nombre,
        val: `${x.ptsV} pts`,
        sub: `${(x.ptsV / x.pjV).toFixed(2)} pts/PJ (${x.pjV} de visit.)`,
      }));

    const topO25 = estables
      .slice()
      .sort((a, b) => (b.over25 / b.pj) - (a.over25 / a.pj))
      .slice(0, 5)
      .map((x) => ({
        nombre: x.nombre,
        val: `${((x.over25 / x.pj) * 100).toFixed(0)}%`,
        sub: `${x.over25} de ${x.pj} partidos`,
      }));

    const topBtts = estables
      .slice()
      .sort((a, b) => (b.btts / b.pj) - (a.btts / a.pj))
      .slice(0, 5)
      .map((x) => ({
        nombre: x.nombre,
        val: `${((x.btts / x.pj) * 100).toFixed(0)}%`,
        sub: `${x.btts} de ${x.pj} partidos`,
      }));

    renderListaTop(grid, "Más goles a favor", topGf);
    renderListaTop(grid, `Defensa más firme (mín. ${minPj} PJ)`, topDef);
    renderListaTop(grid, "Mejor de local", topLoc);
    renderListaTop(grid, "Mejor de visitante", topVis);
    renderListaTop(grid, "Partidos con más goles (+2.5)", topO25);
    renderListaTop(grid, "Anotan los dos equipos", topBtts);
  }

  function renderGoleadores() {
    const wrap = document.getElementById("tb-gol-body");
    const meta = document.getElementById("tb-gol-meta");
    const toggle = document.getElementById("tb-gol-toggle");
    if (!wrap) return;
    wrap.replaceChildren();

    const data = tbState.golData;
    const rawG = Array.isArray(data?.goleadores) ? data.goleadores : [];
    const rawA = Array.isArray(data?.asistencias) && data.asistencias.length
      ? data.asistencias
      : rawG.filter((j) => Number(j.asistencias) > 0);

    if (meta) {
      if (rawG.length || rawA.length) {
        const temp = data?.temporada ? `Temporada ${data.temporada}` : "Actualizado";
        const fec = data?.actualizado ? ` · ${data.actualizado}` : "";
        meta.textContent = `${temp}${fec}`;
      } else {
        meta.textContent = "Lista de jugadores pendiente de cargar.";
      }
    }

    if (toggle) {
      toggle.classList.toggle("hidden", !rawA.length);
      toggle.querySelectorAll(".tb-gol-btn").forEach((b) => {
        b.classList.toggle("active", b.dataset.gmodo === tbState.golModo);
      });
    }

    if (!rawG.length && !rawA.length) {
      const box = el("div", "card tb-empty");
      box.append(
        el("h3", "", "Todavía no hay goleadores cargados"),
        el(
          "p",
          "",
          "La fuente actual solo trae resultados por partido (sin nombres de jugadores). " +
          "Cuando se cargue la lista en web/goleadores.json, acá van a aparecer los goleadores y asistencias automáticamente."
        )
      );
      wrap.append(box);
      return;
    }

    const q = safeNorm(tbState.golFiltro.trim());
    const esAsis = tbState.golModo === "asistencias" && rawA.length > 0;
    const base = (esAsis ? rawA : rawG).slice().filter((j) => {
      if (!q) return true;
      return safeNorm(j.nombre).includes(q) || safeNorm(j.equipo).includes(q);
    });

    base.sort((a, b) => {
      const va = Number(esAsis ? a.asistencias : a.goles) || 0;
      const vb = Number(esAsis ? b.asistencias : b.goles) || 0;
      if (vb !== va) return vb - va;
      return (Number(a.pj) || 999) - (Number(b.pj) || 999);
    });

    const card = el("div", "card");
    card.style.padding = "0.75rem";
    const tw = el("div", "table-wrap");
    const tbl = el("table", "data-table tb-table-pos");
    const thead = el("thead");
    const htr = el("tr");
    ["#", "Jugador", "Club", esAsis ? "Asist." : "Goles", "PJ", "Prom."].forEach((lbl, i) => {
      htr.append(el("th", i >= 3 ? "num" : "", lbl));
    });
    thead.append(htr);
    const tbody = el("tbody");

    if (!base.length) {
      const tr = el("tr");
      const td = el("td", "muted", "No se encontraron jugadores con ese filtro.");
      td.colSpan = 6;
      td.style.textAlign = "center";
      td.style.padding = "1rem";
      tr.append(td);
      tbody.append(tr);
    } else {
      base.forEach((j, idx) => {
        const tr = el("tr");
        const val = Number(esAsis ? j.asistencias : j.goles) || 0;
        const pj = Number(j.pj) || 0;
        const prom = pj > 0 ? (val / pj).toFixed(2) : "—";
        const rCls = idx < 3 ? `rank-num rank-${idx + 1}` : "rank-num";
        const tdPos = el("td");
        tdPos.append(el("span", rCls, String(idx + 1)));
        const tdClub = el("td");
        const wc = el("div", "club-cell");
        wc.append(badge(j.equipo || "", "sm"), el("span", "", j.equipo || "—"));
        tdClub.append(wc);
        tr.append(
          tdPos,
          el("td", "", j.nombre || "—"),
          tdClub,
          el("td", "num tb-pts", String(val)),
          el("td", "num", pj > 0 ? String(pj) : "—"),
          el("td", "num", prom)
        );
        tbody.append(tr);
      });
    }

    tbl.append(thead, tbody);
    tw.append(tbl);
    card.append(tw);
    wrap.append(card);
  }

  function activarSubtabRank(id) {
    document.querySelectorAll(".rank-subtab-btn").forEach((btn) => {
      const act = btn.dataset.ranktab === id;
      btn.classList.toggle("active", act);
      btn.setAttribute("aria-selected", act ? "true" : "false");
    });
    document.querySelectorAll(".rank-subtab-panel").forEach((panel) => {
      panel.classList.toggle("active", panel.id === `rankpanel-${id}`);
    });
  }

  function sincronizarAnios(val) {
    tbState.anio = val;
    const s1 = document.getElementById("pos-anio");
    const s2 = document.getElementById("stats-anio");
    if (s1 && s1.value !== val) s1.value = val;
    if (s2 && s2.value !== val) s2.value = val;
    renderPosiciones();
    renderStats();
  }

  async function cargarGoleadores() {
    try {
      const resp = await fetch("./goleadores.json", { cache: "no-store" });
      if (resp.ok) {
        tbState.golData = await resp.json();
      }
    } catch {
      tbState.golData = null;
    }
    renderGoleadores();
  }

  function init(ctx) {
    tbState.ctx = ctx;

    const setAnios = new Set();
    (ctx?.datos?.partidos_compactos || []).forEach((r) => {
      const yr = String(r[0] || "").slice(0, 4);
      if (/^\d{4}$/.test(yr)) setAnios.add(yr);
    });
    tbState.anios = Array.from(setAnios).sort((a, b) => b.localeCompare(a));
    tbState.anio = tbState.anios.length ? tbState.anios[0] : "all";

    poblarSelectAnio(document.getElementById("pos-anio"));
    poblarSelectAnio(document.getElementById("stats-anio"));

    document.querySelectorAll(".rank-subtab-btn").forEach((btn) => {
      btn.addEventListener("click", () => activarSubtabRank(btn.dataset.ranktab));
    });

    const selPosAnio = document.getElementById("pos-anio");
    if (selPosAnio) selPosAnio.addEventListener("change", () => sincronizarAnios(selPosAnio.value));

    const selStatsAnio = document.getElementById("stats-anio");
    if (selStatsAnio) selStatsAnio.addEventListener("change", () => sincronizarAnios(selStatsAnio.value));

    const selCond = document.getElementById("pos-cond");
    if (selCond) {
      selCond.addEventListener("change", () => {
        tbState.cond = selCond.value;
        renderPosiciones();
      });
    }

    const inpFiltro = document.getElementById("pos-filtro");
    if (inpFiltro) {
      inpFiltro.addEventListener("input", () => {
        tbState.filtro = inpFiltro.value;
        renderPosiciones();
      });
    }

    document.querySelectorAll("th.pos-sort").forEach((th) => {
      th.addEventListener("click", () => {
        const key = th.dataset.psort;
        if (!key) return;
        if (tbState.sortKey === key) {
          tbState.sortDir = tbState.sortDir === "desc" ? "asc" : "desc";
        } else {
          tbState.sortKey = key;
          tbState.sortDir = (key === "nombre" || key === "gc") ? "asc" : "desc";
        }
        renderPosiciones();
      });
    });

    const inpGol = document.getElementById("tb-gol-filtro");
    if (inpGol) {
      inpGol.addEventListener("input", () => {
        tbState.golFiltro = inpGol.value;
        renderGoleadores();
      });
    }

    document.querySelectorAll(".tb-gol-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        tbState.golModo = btn.dataset.gmodo;
        renderGoleadores();
      });
    });

    renderPosiciones();
    renderStats();
    cargarGoleadores();
  }

  window.LPFTablas = { init };
})();
