(() => {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const BATCH_SIZE = 250;

  const tState = {
    ctx: null,
    iniciado: false,
    runId: 0,
    corriendo: false,
    formato: "grupo30", // "grupo30" | "liga1" | "liga2" | "zonas"
    nSims: 2500,
    aplicarPausa: true,
    seleccionados: new Set(),
    zonaAIds: [],
    zonaBIds: [],
    sortKey: "campPct",
    sortDir: "desc",
    filtro: "",
    selectedTeamId: null,
    resultado: null,
    ultimoTexto: "",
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

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function activarSimTab(tabKey) {
    document.querySelectorAll(".sim-subtab-btn").forEach((btn) => {
      const act = btn.dataset.simtab === tabKey;
      btn.classList.toggle("active", act);
      btn.setAttribute("aria-selected", act ? "true" : "false");
    });
    document.querySelectorAll(".sim-subtab-panel").forEach((panel) => {
      panel.classList.toggle("active", panel.id === `simpanel-${tabKey}`);
    });
    if (tabKey === "torneo" && !tState.iniciado && tState.ctx) {
      tState.iniciado = true;
      construirSelectorEquipos();
      asignarZonasSnake();
      renderZonasPreview();
      ejecutarSimulacion();
    }
  }

  function obtenerEquiposActivos() {
    return (tState.ctx.datos.equipos || [])
      .filter((e) => e.activo)
      .slice()
      .sort((a, b) => b.elo - a.elo);
  }

  function obtenerEquiposParticipantes() {
    return obtenerEquiposActivos().filter((e) => tState.seleccionados.has(e.id));
  }

  function actualizarBadgeEquipos() {
    const lbl = document.getElementById("torneo-eq-count");
    if (lbl) {
      const total = obtenerEquiposActivos().length;
      lbl.textContent = `${tState.seleccionados.size} de ${total} clubes activos`;
    }
  }

  function construirSelectorEquipos() {
    const cont = document.getElementById("torneo-eq-grid");
    if (!cont) return;
    cont.replaceChildren();

    const activos = obtenerEquiposActivos();
    if (!tState.seleccionados.size) {
      activos.forEach((e) => tState.seleccionados.add(e.id));
    }

    const alfab = activos.slice().sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    alfab.forEach((eq) => {
      const lbl = el("label", "torneo-eq-chip");
      const chk = document.createElement("input");
      chk.type = "checkbox";
      chk.checked = tState.seleccionados.has(eq.id);
      chk.dataset.eqId = String(eq.id);
      chk.addEventListener("change", () => {
        if (chk.checked) tState.seleccionados.add(eq.id);
        else tState.seleccionados.delete(eq.id);
        actualizarBadgeEquipos();
        asignarZonasSnake();
        renderZonasPreview();
      });
      lbl.append(chk, el("span", "", eq.nombre));
      cont.append(lbl);
    });
    actualizarBadgeEquipos();
  }

  function aplicarPresetEquipos(cantidad) {
    const activos = obtenerEquiposActivos();
    tState.seleccionados.clear();
    const limite = cantidad === 0 ? activos.length : Math.min(cantidad, activos.length);
    for (let i = 0; i < limite; i++) {
      tState.seleccionados.add(activos[i].id);
    }
    document.querySelectorAll("#torneo-eq-grid input[type='checkbox']").forEach((chk) => {
      chk.checked = tState.seleccionados.has(Number(chk.dataset.eqId));
    });
    actualizarBadgeEquipos();
    asignarZonasSnake();
    renderZonasPreview();
  }

  function asignarZonasSnake() {
    const part = obtenerEquiposParticipantes(); // ya ordenado desc por Elo
    const zA = [];
    const zB = [];
    part.forEach((eq, i) => {
      const bloque = Math.floor(i / 2);
      const esPar = i % 2 === 0;
      if ((bloque % 2 === 0 && esPar) || (bloque % 2 === 1 && !esPar)) {
        zA.push(eq.id);
      } else {
        zB.push(eq.id);
      }
    });
    tState.zonaAIds = zA;
    tState.zonaBIds = zB;
  }

  function sortearZonasAzar() {
    const ids = obtenerEquiposParticipantes().map((e) => e.id);
    shuffle(ids);
    const mitad = Math.ceil(ids.length / 2);
    tState.zonaAIds = ids.slice(0, mitad);
    tState.zonaBIds = ids.slice(mitad);
    renderZonasPreview();
  }

  function renderZonasPreview() {
    const box = document.getElementById("torneo-zonas-box");
    const btnSortear = document.getElementById("btn-torneo-sortear");
    if (!box) return;

    const esZonas = tState.formato === "zonas";
    box.classList.toggle("hidden", !esZonas);
    if (btnSortear) btnSortear.classList.toggle("hidden", !esZonas);
    if (!esZonas) return;

    const byId = new Map(obtenerEquiposActivos().map((e) => [e.id, e]));
    const contA = document.getElementById("torneo-zona-a-list");
    const contB = document.getElementById("torneo-zona-b-list");
    if (!contA || !contB) return;

    const llenar = (target, ids) => {
      target.replaceChildren();
      ids
        .map((id) => byId.get(id))
        .filter(Boolean)
        .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))
        .forEach((eq) => {
          const pill = el("span", "zona-club-pill");
          pill.append(tState.ctx.clubStyle ? document.createTextNode(eq.nombre) : document.createTextNode(eq.nombre));
          target.append(pill);
        });
    };

    llenar(contA, tState.zonaAIds);
    llenar(contB, tState.zonaBIds);
  }

  function compilarCondicional(mat, modo) {
    // modo: 2 = local gana (i>j), 1 = empate (i===j), 0 = visita gana (i<j)
    const items = [];
    let suma = 0;
    const size = mat.length;
    for (let i = 0; i < size; i++) {
      for (let j = 0; j < size; j++) {
        const ok = modo === 2 ? i > j : (modo === 1 ? i === j : i < j);
        if (!ok) continue;
        const p = mat[i][j];
        if (p <= 0) continue;
        items.push({ code: (i << 4) | j, p });
        suma += p;
      }
    }
    if (!items.length || suma <= 0) {
      const fallbackCode = modo === 2 ? (1 << 4) : (modo === 1 ? 0 : 1);
      return { codes: new Uint8Array([fallbackCode]), cdfs: new Float32Array([1.0]) };
    }
    items.sort((a, b) => b.p - a.p);
    const codes = new Uint8Array(items.length);
    const cdfs = new Float32Array(items.length);
    let acc = 0;
    for (let k = 0; k < items.length; k++) {
      acc += items[k].p / suma;
      codes[k] = items[k].code;
      cdfs[k] = k === items.length - 1 ? 1.0 : acc;
    }
    return { codes, cdfs };
  }

  function sampleCode(dist) {
    const r = Math.random();
    const cdfs = dist.cdfs;
    let k = 0;
    const last = cdfs.length - 1;
    while (k < last && r > cdfs[k]) k++;
    return dist.codes[k];
  }

  function precalcularPares(teams, fechaIso, aplicarPausa) {
    const n = teams.length;
    const total = n * n;
    const pLoc = new Float32Array(total);
    const pEmp = new Float32Array(total);
    const condLoc = new Array(total);
    const condEmp = new Array(total);
    const condVis = new Array(total);

    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const sim = tState.ctx.simularPartido(teams[i], teams[j], fechaIso, aplicarPausa);
        const idx = i * n + j;
        // pFinal = [pVis, pEmp, pLoc]
        pLoc[idx] = sim.pFinal[2];
        pEmp[idx] = sim.pFinal[1];
        condLoc[idx] = compilarCondicional(sim.dc.mat, 2);
        condEmp[idx] = compilarCondicional(sim.dc.mat, 1);
        condVis[idx] = compilarCondicional(sim.dc.mat, 0);
      }
    }
    return { pLoc, pEmp, teamNames: teams.map((t) => t.nombre), condLoc, condEmp, condVis };
  }

  function probPenalEntre(pairs, idxA, idxB, n) {
    const api = window.__LPF_PENALES;
    if (!api || !api.isReady() || !pairs.teamNames) return 0.5;
    if (!pairs._penReady) {
      const mat = new Float64Array(n * n);
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          mat[i * n + j] = i === j ? 0.5 : api.probEntre(pairs.teamNames[i], pairs.teamNames[j]);
        }
      }
      pairs._pPen = mat;
      pairs._penReady = true;
    }
    return pairs._pPen[idxA * n + idxB];
  }

  function resolverCrucePlayoff(idxA, idxB, neutral, pairs, n) {
    if (neutral) {
      const ab = idxA * n + idxB;
      const ba = idxB * n + idxA;
      const pAWin = 0.5 * (pairs.pLoc[ab] + (1.0 - pairs.pLoc[ba] - pairs.pEmp[ba]));
      const pDraw = 0.5 * (pairs.pEmp[ab] + pairs.pEmp[ba]);
      const r = Math.random();
      if (r < pAWin) return idxA;
      if (r < pAWin + pDraw) return Math.random() < probPenalEntre(pairs, idxA, idxB, n) ? idxA : idxB;
      return idxB;
    }
    // idxA es local (mejor clasificado)
    const ab = idxA * n + idxB;
    const r = Math.random();
    if (r < pairs.pLoc[ab]) return idxA;
    if (r < pairs.pLoc[ab] + pairs.pEmp[ab]) return Math.random() < probPenalEntre(pairs, idxA, idxB, n) ? idxA : idxB;
    return idxB;
  }

  function compararMejorSeed(a, b, seedRank, pts, gf, ga, pj, tieRand) {
    if (seedRank[a] !== seedRank[b]) return seedRank[a] - seedRank[b];
    const ppmA = pts[a] / (pj[a] || 1);
    const ppmB = pts[b] / (pj[b] || 1);
    if (Math.abs(ppmB - ppmA) > 1e-9) return ppmB - ppmA;
    const dgpmA = (gf[a] - ga[a]) / (pj[a] || 1);
    const dgpmB = (gf[b] - ga[b]) / (pj[b] || 1);
    if (Math.abs(dgpmB - dgpmA) > 1e-9) return dgpmB - dgpmA;
    const gfpmA = gf[a] / (pj[a] || 1);
    const gfpmB = gf[b] / (pj[b] || 1);
    if (Math.abs(gfpmB - gfpmA) > 1e-9) return gfpmB - gfpmA;
    return tieRand[b] - tieRand[a];
  }

  function ejecutarSimulacion() {
    const teams = obtenerEquiposParticipantes();
    const errBox = document.getElementById("torneo-error");
    const progWrap = document.getElementById("torneo-progress-wrap");
    const progBar = document.getElementById("torneo-progress-bar");
    const progTxt = document.getElementById("torneo-progress-txt");
    const out = document.getElementById("torneo-salida");

    const n = teams.length;
    if (n < 4) {
      if (errBox) {
        errBox.textContent = "Seleccioná al menos 4 equipos para simular un torneo.";
        errBox.classList.remove("hidden");
      }
      if (out) out.replaceChildren();
      return;
    }
    if (errBox) errBox.classList.add("hidden");

    const formato = tState.formato;
    const nSims = tState.nSims;
    const myRunId = ++tState.runId;
    tState.corriendo = true;

    const idToIdx = new Map(teams.map((eq, i) => [eq.id, i]));
    if (tState.zonaAIds.length + tState.zonaBIds.length !== n) {
      asignarZonasSnake();
      renderZonasPreview();
    }
    const zA = tState.zonaAIds.map((id) => idToIdx.get(id)).filter((x) => x !== undefined);
    const zB = tState.zonaBIds.map((id) => idToIdx.get(id)).filter((x) => x !== undefined);

    const esGrupo30 = formato === "grupo30";
    const esZonas = formato === "zonas";
    const minZona = Math.min(zA.length, zB.length);
    const cuposGrupo = esGrupo30 ? (n >= 16 ? 16 : (n >= 8 ? 8 : (n >= 4 ? 4 : 1))) : 0;
    const cuposZona = esZonas ? (minZona >= 8 ? 8 : (minZona >= 4 ? 4 : 2)) : (esGrupo30 ? cuposGrupo : 0);

    const pjPorEquipo = new Int32Array(n);
    if (formato === "grupo30" || formato === "liga1") {
      pjPorEquipo.fill(n - 1);
    } else if (formato === "liga2") {
      pjPorEquipo.fill((n - 1) * 2);
    } else {
      zA.forEach((idx) => { pjPorEquipo[idx] = zA.length - 1; });
      zB.forEach((idx) => { pjPorEquipo[idx] = zB.length - 1; });
    }
    let maxPj = 0;
    for (let i = 0; i < n; i++) if (pjPorEquipo[i] > maxPj) maxPj = pjPorEquipo[i];
    const maxPts = maxPj * 3;
    const stridePts = maxPts + 1;

    const sumPts = new Float64Array(n);
    const sumGf = new Float64Array(n);
    const sumGa = new Float64Array(n);
    const sumPos = new Float64Array(n);
    const cntCamp = new Int32Array(n);
    const cntFinal = new Int32Array(n);
    const cntSemis = new Int32Array(n);
    const cntClasif = new Int32Array(n);
    const cntTop4 = new Int32Array(n);
    const cntBottom2 = new Int32Array(n);
    const posHist = new Int32Array(n * n);
    const ptsHist = new Int32Array(n * stridePts);

    const pts = new Int32Array(n);
    const gf = new Int32Array(n);
    const ga = new Int32Array(n);
    const tieRand = new Float64Array(n);
    const seedRank = new Int32Array(n);
    const orderAll = Array.from({ length: n }, (_, i) => i);
    const orderA = zA.slice();
    const orderB = zB.slice();

    const zoneTag = new Array(n).fill("");
    if (esZonas) {
      zA.forEach((idx) => { zoneTag[idx] = "A"; });
      zB.forEach((idx) => { zoneTag[idx] = "B"; });
    }

    const fechaIso = tState.ctx.datos.fecha_defecto_sim || tState.ctx.datos.datos_hasta;
    const pairs = precalcularPares(teams, fechaIso, tState.aplicarPausa);

    const jugarPartido = (h, a) => {
      const idx = h * n + a;
      const r = Math.random();
      const pl = pairs.pLoc[idx];
      const pe = pairs.pEmp[idx];
      let code;
      if (r < pl) {
        pts[h] += 3;
        code = sampleCode(pairs.condLoc[idx]);
      } else if (r < pl + pe) {
        pts[h] += 1;
        pts[a] += 1;
        code = sampleCode(pairs.condEmp[idx]);
      } else {
        pts[a] += 3;
        code = sampleCode(pairs.condVis[idx]);
      }
      const gl = code >> 4;
      const gv = code & 15;
      gf[h] += gl;
      ga[h] += gv;
      gf[a] += gv;
      ga[a] += gl;
    };

    const cmpTabla = (a, b) => {
      if (pts[b] !== pts[a]) return pts[b] - pts[a];
      const dgb = gf[b] - ga[b];
      const dga = gf[a] - ga[a];
      if (dgb !== dga) return dgb - dga;
      if (gf[b] !== gf[a]) return gf[b] - gf[a];
      return tieRand[b] - tieRand[a];
    };

    const btnRun = document.getElementById("btn-torneo-simular");
    if (btnRun) btnRun.disabled = true;
    if (progWrap) progWrap.classList.remove("hidden");

    let hechos = 0;

    const correrLote = () => {
      if (myRunId !== tState.runId) return;
      const limite = Math.min(nSims, hechos + BATCH_SIZE);

      for (let s = hechos; s < limite; s++) {
        pts.fill(0);
        gf.fill(0);
        ga.fill(0);
        for (let i = 0; i < n; i++) tieRand[i] = Math.random();

        if (formato === "grupo30") {
          for (let i = 0; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
              if (Math.random() < 0.5) jugarPartido(i, j);
              else jugarPartido(j, i);
            }
          }
          orderAll.sort(cmpTabla);
          for (let pos = 0; pos < n; pos++) {
            const idx = orderAll[pos];
            seedRank[idx] = pos + 1;
            sumPts[idx] += pts[idx];
            sumGf[idx] += gf[idx];
            sumGa[idx] += ga[idx];
            sumPos[idx] += pos + 1;
            posHist[idx * n + pos]++;
            ptsHist[idx * stridePts + pts[idx]]++;
            if (pos < cuposGrupo) cntClasif[idx]++;
            if (pos < 4) cntTop4[idx]++;
            if (pos >= n - 2) cntBottom2[idx]++;
          }
          const jugarLlaveG = (a, b) => {
            const cmp = compararMejorSeed(a, b, seedRank, pts, gf, ga, pjPorEquipo, tieRand);
            if (cmp <= 0) return resolverCrucePlayoff(a, b, false, pairs, n);
            return resolverCrucePlayoff(b, a, false, pairs, n);
          };
          if (cuposGrupo === 16) {
            const qfG = [
              jugarLlaveG(orderAll[0], orderAll[15]),
              jugarLlaveG(orderAll[7], orderAll[8]),
              jugarLlaveG(orderAll[3], orderAll[12]),
              jugarLlaveG(orderAll[4], orderAll[11]),
              jugarLlaveG(orderAll[1], orderAll[14]),
              jugarLlaveG(orderAll[6], orderAll[9]),
              jugarLlaveG(orderAll[2], orderAll[13]),
              jugarLlaveG(orderAll[5], orderAll[10]),
            ];
            const semisG = [
              jugarLlaveG(qfG[0], qfG[1]),
              jugarLlaveG(qfG[2], qfG[3]),
              jugarLlaveG(qfG[4], qfG[5]),
              jugarLlaveG(qfG[6], qfG[7]),
            ];
            for (let k = 0; k < 4; k++) cntSemis[semisG[k]]++;
            const finA = jugarLlaveG(semisG[0], semisG[1]);
            const finB = jugarLlaveG(semisG[2], semisG[3]);
            cntFinal[finA]++;
            cntFinal[finB]++;
            cntCamp[resolverCrucePlayoff(finA, finB, true, pairs, n)]++;
          } else if (cuposGrupo === 8) {
            const semisG = [
              jugarLlaveG(orderAll[0], orderAll[7]),
              jugarLlaveG(orderAll[3], orderAll[4]),
              jugarLlaveG(orderAll[1], orderAll[6]),
              jugarLlaveG(orderAll[2], orderAll[5]),
            ];
            for (let k = 0; k < 4; k++) cntSemis[semisG[k]]++;
            const finA = jugarLlaveG(semisG[0], semisG[1]);
            const finB = jugarLlaveG(semisG[2], semisG[3]);
            cntFinal[finA]++;
            cntFinal[finB]++;
            cntCamp[resolverCrucePlayoff(finA, finB, true, pairs, n)]++;
          } else if (cuposGrupo === 4) {
            for (let k = 0; k < 4; k++) cntSemis[orderAll[k]]++;
            const finA = jugarLlaveG(orderAll[0], orderAll[3]);
            const finB = jugarLlaveG(orderAll[1], orderAll[2]);
            cntFinal[finA]++;
            cntFinal[finB]++;
            cntCamp[resolverCrucePlayoff(finA, finB, true, pairs, n)]++;
          } else {
            cntCamp[orderAll[0]]++;
          }
        } else if (formato === "liga1") {
          for (let i = 0; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
              if (Math.random() < 0.5) jugarPartido(i, j);
              else jugarPartido(j, i);
            }
          }
          orderAll.sort(cmpTabla);
          for (let pos = 0; pos < n; pos++) {
            const idx = orderAll[pos];
            sumPts[idx] += pts[idx];
            sumGf[idx] += gf[idx];
            sumGa[idx] += ga[idx];
            sumPos[idx] += pos + 1;
            posHist[idx * n + pos]++;
            ptsHist[idx * stridePts + pts[idx]]++;
            if (pos === 0) cntCamp[idx]++;
            if (pos < 4) cntTop4[idx]++;
            if (pos < Math.min(8, n)) cntClasif[idx]++;
            if (pos >= n - 2) cntBottom2[idx]++;
          }
        } else if (formato === "liga2") {
          for (let i = 0; i < n; i++) {
            for (let j = 0; j < n; j++) {
              if (i !== j) jugarPartido(i, j);
            }
          }
          orderAll.sort(cmpTabla);
          for (let pos = 0; pos < n; pos++) {
            const idx = orderAll[pos];
            sumPts[idx] += pts[idx];
            sumGf[idx] += gf[idx];
            sumGa[idx] += ga[idx];
            sumPos[idx] += pos + 1;
            posHist[idx * n + pos]++;
            ptsHist[idx * stridePts + pts[idx]]++;
            if (pos === 0) cntCamp[idx]++;
            if (pos < 4) cntTop4[idx]++;
            if (pos < Math.min(8, n)) cntClasif[idx]++;
            if (pos >= n - 2) cntBottom2[idx]++;
          }
        } else {
          // 2 Zonas + Playoffs
          for (let x = 0; x < zA.length; x++) {
            for (let y = x + 1; y < zA.length; y++) {
              if (Math.random() < 0.5) jugarPartido(zA[x], zA[y]);
              else jugarPartido(zA[y], zA[x]);
            }
          }
          for (let x = 0; x < zB.length; x++) {
            for (let y = x + 1; y < zB.length; y++) {
              if (Math.random() < 0.5) jugarPartido(zB[x], zB[y]);
              else jugarPartido(zB[y], zB[x]);
            }
          }

          orderA.sort(cmpTabla);
          orderB.sort(cmpTabla);

          for (let pos = 0; pos < orderA.length; pos++) {
            const idx = orderA[pos];
            seedRank[idx] = pos + 1;
            sumPts[idx] += pts[idx];
            sumGf[idx] += gf[idx];
            sumGa[idx] += ga[idx];
            sumPos[idx] += pos + 1;
            posHist[idx * n + pos]++;
            ptsHist[idx * stridePts + pts[idx]]++;
            if (pos < cuposZona) cntClasif[idx]++;
            if (pos < 4) cntTop4[idx]++;
            if (pos >= orderA.length - 1) cntBottom2[idx]++;
          }
          for (let pos = 0; pos < orderB.length; pos++) {
            const idx = orderB[pos];
            seedRank[idx] = pos + 1;
            sumPts[idx] += pts[idx];
            sumGf[idx] += gf[idx];
            sumGa[idx] += ga[idx];
            sumPos[idx] += pos + 1;
            posHist[idx * n + pos]++;
            ptsHist[idx * stridePts + pts[idx]]++;
            if (pos < cuposZona) cntClasif[idx]++;
            if (pos < 4) cntTop4[idx]++;
            if (pos >= orderB.length - 1) cntBottom2[idx]++;
          }

          const jugarLlave = (a, b) => {
            const cmp = compararMejorSeed(a, b, seedRank, pts, gf, ga, pjPorEquipo, tieRand);
            if (cmp <= 0) return resolverCrucePlayoff(a, b, false, pairs, n);
            return resolverCrucePlayoff(b, a, false, pairs, n);
          };

          let qf;
          if (cuposZona === 8) {
            qf = [
              jugarLlave(orderA[0], orderB[7]),
              jugarLlave(orderA[3], orderB[4]),
              jugarLlave(orderB[1], orderA[6]),
              jugarLlave(orderB[2], orderA[5]),
              jugarLlave(orderB[0], orderA[7]),
              jugarLlave(orderB[3], orderA[4]),
              jugarLlave(orderA[1], orderB[6]),
              jugarLlave(orderA[2], orderB[5]),
            ];
          } else if (cuposZona === 4) {
            qf = [
              orderA[0], orderB[3], orderB[1], orderA[2],
              orderB[0], orderA[3], orderA[1], orderB[2],
            ];
          } else {
            qf = null;
          }

          let semis;
          if (qf) {
            semis = [
              jugarLlave(qf[0], qf[1]),
              jugarLlave(qf[2], qf[3]),
              jugarLlave(qf[4], qf[5]),
              jugarLlave(qf[6], qf[7]),
            ];
          } else {
            semis = [orderA[0], orderB[1], orderB[0], orderA[1]];
          }

          for (let k = 0; k < 4; k++) cntSemis[semis[k]]++;
          const finA = jugarLlave(semis[0], semis[1]);
          const finB = jugarLlave(semis[2], semis[3]);
          cntFinal[finA]++;
          cntFinal[finB]++;
          const camp = resolverCrucePlayoff(finA, finB, true, pairs, n);
          cntCamp[camp]++;
        }
      }

      hechos = limite;
      const pct = Math.round((hechos / nSims) * 100);
      if (progBar) progBar.style.width = `${pct}%`;
      if (progTxt) progTxt.textContent = `Simulando ${hechos.toLocaleString("es-AR")} / ${nSims.toLocaleString("es-AR")} torneos (${pct}%)`;

      if (hechos < nSims) {
        setTimeout(correrLote, 0);
        return;
      }

      tState.corriendo = false;
      if (btnRun) btnRun.disabled = false;
      if (progWrap) progWrap.classList.add("hidden");

      const filas = teams.map((eq, i) => {
        const pOff = i * stridePts;
        const pctPts = (q) => {
          const tgt = nSims * q;
          let acc = 0;
          for (let p = 0; p < stridePts; p++) {
            acc += ptsHist[pOff + p];
            if (acc >= tgt) return p;
          }
          return maxPts;
        };
        const posDist = [];
        for (let k = 0; k < n; k++) posDist.push(posHist[i * n + k]);
        const ptsDist = [];
        for (let p = 0; p < stridePts; p++) ptsDist.push(ptsHist[pOff + p]);

        return {
          eq,
          idx: i,
          zona: zoneTag[i],
          pj: pjPorEquipo[i],
          ptsProm: sumPts[i] / nSims,
          ptsP10: pctPts(0.10),
          ptsP50: pctPts(0.50),
          ptsP90: pctPts(0.90),
          gfProm: sumGf[i] / nSims,
          gaProm: sumGa[i] / nSims,
          dgProm: (sumGf[i] - sumGa[i]) / nSims,
          posProm: sumPos[i] / nSims,
          campPct: (cntCamp[i] / nSims) * 100,
          finalPct: (cntFinal[i] / nSims) * 100,
          semisPct: (cntSemis[i] / nSims) * 100,
          top4Pct: (cntTop4[i] / nSims) * 100,
          clasifPct: (cntClasif[i] / nSims) * 100,
          bottom2Pct: (cntBottom2[i] / nSims) * 100,
          posDist,
          ptsDist,
        };
      });

      tState.resultado = {
        formato,
        nSims,
        nEquipos: n,
        cuposZona,
        maxPts,
        fechaIso,
        filas,
      };

      if (!tState.selectedTeamId || !filas.some((f) => f.eq.id === tState.selectedTeamId)) {
        const fav = filas.slice().sort((a, b) => b.campPct - a.campPct || b.ptsProm - a.ptsProm)[0];
        tState.selectedTeamId = fav ? fav.eq.id : null;
      }

      renderResultados();
    };

    correrLote();
  }

  function construirTextoResumen(res) {
    const tit = res.formato === "grupo30" ? `Grupo ?nico + Octavos (Top ${res.cuposZona})` : (res.formato === "liga1"
      ? "Liga 1 rueda"
      : (res.formato === "liga2" ? "Liga ida y vuelta" : `2 Zonas + Playoffs (Top ${res.cuposZona} por zona)`));
    const top10 = res.filas
      .slice()
      .sort((a, b) => b.campPct - a.campPct || b.ptsProm - a.ptsProm)
      .slice(0, 10);
    const lineas = [
      `Simulación Monte Carlo LPF (${tit})`,
      `${res.nSims.toLocaleString("es-AR")} torneos simulados · ${res.nEquipos} equipos · Modelo V7`,
      "",
      "Top 10 probabilidad de campeón:",
    ];
    top10.forEach((f, idx) => {
      lineas.push(`${idx + 1}. ${f.eq.nombre}: ${f.campPct.toFixed(1)}% (Pts prom: ${f.ptsProm.toFixed(1)})`);
    });
    return lineas.join("\n");
  }

  function renderFavoritos(res) {
    const cont = document.getElementById("torneo-favs");
    if (!cont) return;
    cont.replaceChildren();
    const top4 = res.filas
      .slice()
      .sort((a, b) => b.campPct - a.campPct || b.ptsProm - a.ptsProm)
      .slice(0, 4);

    top4.forEach((f, idx) => {
      const btn = el("button", "torneo-fav-card");
      btn.type = "button";
      const top = el("div", "torneo-fav-top");
      top.append(el("span", "kpi-label", `#${idx + 1} favorito`), el("span", "torneo-fav-pct", `${f.campPct.toFixed(1)}%`));
      const body = el("div", "torneo-fav-body");
      body.append(tState.ctx.crearBadge(f.eq.nombre, "sm"));
      const txt = el("div", "map-kpi-txt");
      txt.append(el("strong", "", f.eq.nombre), el("span", "", `${f.ptsProm.toFixed(1)} pts prom.`));
      body.append(txt);
      btn.append(top, body);
      btn.addEventListener("click", () => seleccionarClubDetalle(f.eq.id, true));
      cont.append(btn);
    });
  }

  function renderChartCandidatos(res) {
    const wrap = document.getElementById("torneo-chart-top");
    if (!wrap) return;
    wrap.replaceChildren();

    const top8 = res.filas
      .slice()
      .sort((a, b) => b.campPct - a.campPct || b.ptsProm - a.ptsProm)
      .slice(0, 8);
    const maxPct = Math.max(...top8.map((f) => f.campPct), 1);

    top8.forEach((f) => {
      const row = el("button", "torneo-bar-row");
      row.type = "button";
      if (f.eq.id === tState.selectedTeamId) row.classList.add("selected");

      const left = el("div", "torneo-bar-club");
      left.append(tState.ctx.crearBadge(f.eq.nombre, "sm"), el("span", "", f.eq.nombre));

      const trk = el("div", "bar-track");
      const fill = el("div", "bar-fill green");
      fill.style.width = `${clip((f.campPct / maxPct) * 100, f.campPct > 0 ? 3 : 0, 100)}%`;
      trk.append(fill);

      const pct = el("strong", "torneo-bar-val", `${f.campPct.toFixed(1)}%`);
      row.append(left, trk, pct);
      row.addEventListener("click", () => seleccionarClubDetalle(f.eq.id, true));
      wrap.append(row);
    });
  }

  function renderTabla(res) {
    const tbody = document.getElementById("torneo-tabla-body");
    const thClasif = document.getElementById("th-torneo-clasif");
    const thExtra1 = document.getElementById("th-torneo-extra1");
    if (!tbody) return;
    tbody.replaceChildren();

    const esZonas = res.formato === "zonas";
    if (thClasif) thClasif.textContent = esZonas ? `Top ${res.cuposZona}` : "Top 4";
    if (thExtra1) thExtra1.textContent = esZonas ? "Final" : "Últ. 2";

    const q = tState.ctx.norm(tState.filtro.trim());
    const rows = res.filas.filter((f) => !q || tState.ctx.norm(f.eq.nombre).includes(q));

    const dir = tState.sortDir === "asc" ? 1 : -1;
    rows.sort((a, b) => {
      if (tState.sortKey === "nombre") return a.eq.nombre.localeCompare(b.eq.nombre, "es") * dir;
      if (tState.sortKey === "campPct") {
        const d = (a.campPct - b.campPct) * dir;
        return d !== 0 ? d : (b.ptsProm - a.ptsProm);
      }
      if (tState.sortKey === "clasif") {
        const va = esZonas ? a.clasifPct : a.top4Pct;
        const vb = esZonas ? b.clasifPct : b.top4Pct;
        return (va - vb) * dir;
      }
      if (tState.sortKey === "extra1") {
        const va = esZonas ? a.finalPct : a.bottom2Pct;
        const vb = esZonas ? b.finalPct : b.bottom2Pct;
        return (va - vb) * dir;
      }
      return (a[tState.sortKey] - b[tState.sortKey]) * dir;
    });

    const maxCamp = Math.max(...res.filas.map((f) => f.campPct), 1);

    rows.forEach((f, idx) => {
      const tr = el("tr");
      if (f.eq.id === tState.selectedTeamId) tr.classList.add("row-selected");

      const tdPos = el("td");
      tdPos.append(el("span", "rank-num", String(idx + 1)));

      const tdClub = el("td");
      const wrapClub = el("div", "club-cell");
      wrapClub.append(tState.ctx.crearBadge(f.eq.nombre, "sm"));
      const nameWrap = el("span", "torneo-club-name", f.eq.nombre);
      wrapClub.append(nameWrap);
      if (esZonas && f.zona) {
        wrapClub.append(el("span", f.zona === "A" ? "zona-tag za" : "zona-tag zb", f.zona));
      }
      tdClub.append(wrapClub);

      const tdPts = el("td", "", f.ptsProm.toFixed(1));
      const dgStr = f.dgProm >= 0 ? `+${f.dgProm.toFixed(1)}` : f.dgProm.toFixed(1);
      const tdDg = el("td", "hide-sm", dgStr);

      const clasifVal = esZonas ? f.clasifPct : f.top4Pct;
      const tdClasif = el("td", "", `${clasifVal.toFixed(1)}%`);

      const extraVal = esZonas ? f.finalPct : f.bottom2Pct;
      const tdExtra = el("td", "hide-sm", `${extraVal.toFixed(1)}%`);

      const tdCamp = el("td");
      const cWrap = el("div", "torneo-camp-cell");
      const cTxt = el("strong", "", `${f.campPct < 0.05 && f.campPct > 0 ? "<0.1" : f.campPct.toFixed(1)}%`);
      const cTrk = el("div", "bar-track torneo-mini-track");
      const cFill = el("div", "bar-fill green");
      cFill.style.width = `${clip((f.campPct / maxCamp) * 100, f.campPct > 0 ? 3 : 0, 100)}%`;
      cTrk.append(cFill);
      cWrap.append(cTxt, cTrk);
      tdCamp.append(cWrap);

      tr.append(tdPos, tdClub, tdPts, tdDg, tdClasif, tdExtra, tdCamp);
      tr.addEventListener("click", () => seleccionarClubDetalle(f.eq.id, true));
      tbody.append(tr);
    });

    if (!rows.length) {
      const tr = el("tr");
      const td = el("td", "muted", "Sin resultados para ese filtro.");
      td.colSpan = 7;
      td.style.textAlign = "center";
      tr.append(td);
      tbody.append(tr);
    }
  }

  function renderPtsHistogram(f, res) {
    const wrap = el("div", "svg-chart-wrap");
    const lo = Math.max(0, f.ptsP10 - 6);
    const hi = Math.min(res.maxPts, f.ptsP90 + 6);
    const span = hi - lo + 1;
    const step = span > 26 ? 3 : (span > 16 ? 2 : 1);

    const bins = [];
    for (let p = lo; p <= hi; p += step) {
      const end = Math.min(hi, p + step - 1);
      let cnt = 0;
      for (let k = p; k <= end; k++) cnt += f.ptsDist[k] || 0;
      bins.push({
        label: step === 1 ? `${p}` : `${p}-${end}`,
        pct: (cnt / res.nSims) * 100,
        contieneMed: f.ptsP50 >= p && f.ptsP50 <= end,
      });
    }

    const W = 400;
    const H = 148;
    const padL = 32;
    const padR = 10;
    const padT = 14;
    const padB = 26;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxPct = Math.max(...bins.map((b) => b.pct), 1);

    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `Distribución de puntos de ${f.eq.nombre}` });
    const bw = plotW / Math.max(bins.length, 1);

    bins.forEach((b, i) => {
      const h = (b.pct / maxPct) * plotH;
      const x = padL + i * bw + 1.5;
      const y = padT + plotH - h;
      svg.append(svgEl("rect", {
        x, y, width: Math.max(2, bw - 3), height: Math.max(1, h), rx: 2,
        fill: b.contieneMed ? "var(--v2-accent)" : "var(--v2-accent)",
        opacity: b.contieneMed ? 0.95 : 0.72,
      }));
      if (bins.length <= 12 || i === 0 || i === bins.length - 1 || i === Math.floor(bins.length / 2)) {
        const lbl = svgEl("text", {
          x: x + Math.max(2, bw - 3) / 2, y: H - 8,
          fill: "var(--v2-muted)", "font-size": 8.5, "text-anchor": "middle",
        });
        lbl.textContent = b.label;
        svg.append(lbl);
      }
    });

    const maxLbl = svgEl("text", { x: padL - 5, y: padT + 7, fill: "var(--v2-muted)", "font-size": 8.5, "text-anchor": "end" });
    maxLbl.textContent = `${maxPct.toFixed(0)}%`;
    const zeroLbl = svgEl("text", { x: padL - 5, y: padT + plotH + 2, fill: "var(--v2-muted)", "font-size": 8.5, "text-anchor": "end" });
    zeroLbl.textContent = "0%";
    svg.append(maxLbl, zeroLbl);

    wrap.append(svg);
    return wrap;
  }

  function renderDetalle(res) {
    const cont = document.getElementById("torneo-detalle");
    if (!cont) return;
    cont.replaceChildren();

    const f = res.filas.find((x) => x.eq.id === tState.selectedTeamId);
    if (!f) {
      cont.append(el("p", "muted", "Tocá cualquier club de la tabla para ver sus probabilidades completas."));
      return;
    }

    const esZonas = res.formato === "zonas";
    const head = el("div", "map-det-head");
    const left = el("div", "map-det-club");
    left.append(tState.ctx.crearBadge(f.eq.nombre, "lg"));
    const names = el("div");
    names.append(
      el("div", "map-det-name", f.eq.nombre),
      el("div", "muted", esZonas
        ? `Zona ${f.zona} · Elo ${f.eq.elo.toFixed(1)} · ${f.pj} PJ fase regular`
        : `Elo ${f.eq.elo.toFixed(1)} · ${f.pj} PJ · Pos. prom. ${f.posProm.toFixed(1)}°`)
    );
    left.append(names);
    head.append(left, el("span", "quad-pill q-dom", `Campeón ${f.campPct.toFixed(1)}%`));

    const kpis = el("div", "torneo-det-kpis");
    const addK = (lbl, val) => {
      const box = el("div", "mini-stat");
      box.append(el("span", "", lbl), el("strong", "", val));
      kpis.append(box);
    };
    addK("Puntos prom.", f.ptsProm.toFixed(1));
    addK("Rango P10–P90", `${f.ptsP10} a ${f.ptsP90} pts`);
    addK("GF / GC prom.", `${f.gfProm.toFixed(1)} / ${f.gaProm.toFixed(1)}`);
    addK("Dif. gol prom.", f.dgProm >= 0 ? `+${f.dgProm.toFixed(1)}` : f.dgProm.toFixed(1));
    if (esZonas) {
      addK(`Clasif. Top ${res.cuposZona}`, `${f.clasifPct.toFixed(1)}%`);
      addK("Semifinales", `${f.semisPct.toFixed(1)}%`);
      addK("Final", `${f.finalPct.toFixed(1)}%`);
      addK("Último de zona", `${f.bottom2Pct.toFixed(1)}%`);
    } else {
      addK("Top 4", `${f.top4Pct.toFixed(1)}%`);
      addK("Top 8", `${f.clasifPct.toFixed(1)}%`);
      addK("Mitad sup.", `${(f.posDist.slice(0, Math.ceil(res.nEquipos / 2)).reduce((a, b) => a + b, 0) / res.nSims * 100).toFixed(1)}%`);
      addK("Últimos 2", `${f.bottom2Pct.toFixed(1)}%`);
    }

    const posTitle = el("div", "muted", esZonas ? "Distribución de posición en su zona:" : "Distribución de puesto final:");
    posTitle.style.marginTop = "0.85rem";
    const posWrap = el("div", "torneo-pos-bars");

    const sumRange = (a, b) => {
      let s = 0;
      for (let k = a; k <= b && k < f.posDist.length; k++) s += f.posDist[k];
      return (s / res.nSims) * 100;
    };

    const buckets = esZonas
      ? [
          { lbl: "1°", pct: sumRange(0, 0) },
          { lbl: "2°–4°", pct: sumRange(1, 3) },
          { lbl: "5°–8°", pct: sumRange(4, 7) },
          { lbl: "9°+", pct: sumRange(8, res.nEquipos - 1) },
        ]
      : [
          { lbl: "1°", pct: sumRange(0, 0) },
          { lbl: "2°–4°", pct: sumRange(1, 3) },
          { lbl: "5°–8°", pct: sumRange(4, 7) },
          { lbl: "9°–16°", pct: sumRange(8, 15) },
          { lbl: "17°+", pct: sumRange(16, res.nEquipos - 1) },
        ];

    buckets.forEach((b) => {
      if (b.lbl === "17°+" && res.nEquipos <= 16) return;
      if (b.lbl === "9°+" && Math.max(tState.zonaAIds.length, tState.zonaBIds.length) <= 8) return;
      const row = el("div", "torneo-pos-row");
      const trk = el("div", "bar-track");
      const fill = el("div", b.lbl === "1°" ? "bar-fill green" : "bar-fill");
      fill.style.width = `${clip(b.pct, b.pct > 0 ? 2 : 0, 100)}%`;
      trk.append(fill);
      row.append(el("span", "torneo-pos-lbl", b.lbl), trk, el("strong", "", `${b.pct.toFixed(1)}%`));
      posWrap.append(row);
    });

    const histTitle = el("div", "muted", `Distribución de puntos (mediana destacada: ${f.ptsP50} pts):`);
    histTitle.style.marginTop = "0.85rem";

    cont.append(head, kpis, posTitle, posWrap, histTitle, renderPtsHistogram(f, res));
  }

  function renderResultados() {
    const res = tState.resultado;
    if (!res) return;

    const meta = document.getElementById("torneo-res-meta");
    if (meta) {
      const fmtTxt = res.formato === "grupo30" ? `Grupo ?nico (Top ${res.cuposZona} a octavos)` : (res.formato === "liga1"
        ? "Liga 1 rueda (localía aleatoria equilibrada)"
        : (res.formato === "liga2"
          ? "Liga ida y vuelta (2 ruedas)"
          : `2 Zonas + Playoffs (Top ${res.cuposZona} por zona, final neutral con penales 50/50)`));
      meta.textContent = `${res.nSims.toLocaleString("es-AR")} simulaciones · ${res.nEquipos} equipos · ${fmtTxt}`;
    }

    tState.ultimoTexto = construirTextoResumen(res);
    renderFavoritos(res);
    renderChartCandidatos(res);
    renderTabla(res);
    renderDetalle(res);
  }

  function seleccionarClubDetalle(teamId, scrollear = false) {
    tState.selectedTeamId = teamId;
    if (!tState.resultado) return;
    renderChartCandidatos(tState.resultado);
    renderTabla(tState.resultado);
    renderDetalle(tState.resultado);
    if (scrollear) {
      const det = document.getElementById("torneo-detalle");
      if (det && window.innerWidth <= 920) {
        det.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }
  }

  function init(ctx) {
    tState.ctx = ctx;

    document.querySelectorAll(".sim-subtab-btn").forEach((btn) => {
      btn.addEventListener("click", () => activarSimTab(btn.dataset.simtab));
    });

    const selFmt = document.getElementById("torneo-formato");
    if (selFmt) {
      selFmt.addEventListener("change", () => {
        tState.formato = selFmt.value;
        asignarZonasSnake();
        renderZonasPreview();
        ejecutarSimulacion();
      });
    }

    const selSims = document.getElementById("torneo-sims");
    if (selSims) {
      selSims.addEventListener("change", () => {
        tState.nSims = Number(selSims.value) || 2500;
      });
    }

    const chkPausa = document.getElementById("torneo-pausa");
    if (chkPausa) {
      chkPausa.addEventListener("change", () => {
        tState.aplicarPausa = chkPausa.checked;
      });
    }

    const btnRun = document.getElementById("btn-torneo-simular");
    if (btnRun) btnRun.addEventListener("click", ejecutarSimulacion);

    const btnSortear = document.getElementById("btn-torneo-sortear");
    if (btnSortear) {
      btnSortear.addEventListener("click", () => {
        sortearZonasAzar();
        ejecutarSimulacion();
      });
    }

    const btnCopiar = document.getElementById("btn-torneo-copiar");
    if (btnCopiar) {
      btnCopiar.addEventListener("click", async () => {
        if (!tState.ultimoTexto) return;
        try {
          await navigator.clipboard.writeText(tState.ultimoTexto);
          tState.ctx.toast("Tabla de torneo copiada al portapapeles");
        } catch {
          const ta = document.createElement("textarea");
          ta.value = tState.ultimoTexto;
          document.body.append(ta);
          ta.select();
          document.execCommand("copy");
          ta.remove();
          tState.ctx.toast("Tabla de torneo copiada");
        }
      });
    }

    const bAll = document.getElementById("btn-eq-todos");
    const b30 = document.getElementById("btn-eq-top30");
    const b20 = document.getElementById("btn-eq-top20");
    if (bAll) bAll.addEventListener("click", () => aplicarPresetEquipos(0));
    if (b30) b30.addEventListener("click", () => aplicarPresetEquipos(30));
    if (b20) b20.addEventListener("click", () => aplicarPresetEquipos(20));

    const inpFiltro = document.getElementById("torneo-filtro");
    if (inpFiltro) {
      inpFiltro.addEventListener("input", () => {
        tState.filtro = inpFiltro.value;
        if (tState.resultado) renderTabla(tState.resultado);
      });
    }

    document.querySelectorAll("th.torneo-sort").forEach((th) => {
      th.addEventListener("click", () => {
        const key = th.dataset.tsort;
        if (tState.sortKey === key) {
          tState.sortDir = tState.sortDir === "desc" ? "asc" : "desc";
        } else {
          tState.sortKey = key;
          tState.sortDir = key === "nombre" ? "asc" : "desc";
        }
        if (tState.resultado) renderTabla(tState.resultado);
      });
    });
  }

  window.LPFTorneo = { init };
})();