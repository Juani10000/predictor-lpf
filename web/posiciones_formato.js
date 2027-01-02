(function () {
  "use strict";

  var st = {
    datos: null,
    sub: "apertura", // "apertura" | "clausura" | "anual" | "elo"
    fase: "grupos",  // "grupos" | "eliminatoria"
    eloSort: "elo",
    eloDir: "desc",
    mounted: false,
    rendering: false,
    cacheAnio: {},
    lastCheckMs: 0,
    prevLatestYear: 0,
    tbodyObserver: null,
    reRenderTimer: null,
  };

  function el(tag, cls, txt) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt !== undefined && txt !== null) n.textContent = txt;
    return n;
  }

  function norm(s) {
    return (s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[\u25b2\u25bc\u2191\u2193\u21c5▲▼↑↓⇅]/g, "")
      .replace(/\s+/g, " ")
      .toLowerCase()
      .trim();
  }

  function parseDay(iso) {
    var p = String(iso || "").split("-");
    if (p.length !== 3) return 0;
    return Math.floor(Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000);
  }

  function fmtFecha(iso) {
    var p = String(iso || "").split("-");
    return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : String(iso || "");
  }

  function equipoPorId(id) {
    var list = (st.datos && st.datos.equipos) || [];
    for (var i = 0; i < list.length; i++) {
      if (Number(list[i].id) === Number(id)) return list[i];
    }
    return { id: id, nombre: "Club " + id, escudo: "" };
  }

  function latestYear() {
    var rows = (st.datos && st.datos.partidos_compactos) || [];
    var mx = 0;
    for (var i = 0; i < rows.length; i++) {
      var y = parseInt(String(rows[i][0]).slice(0, 4), 10);
      if (y > mx) mx = y;
    }
    return mx || new Date().getFullYear();
  }

  function ensureYearOptions() {
    var ids = ["pos-anio", "stats-anio"];
    var targetYear = "2027";
    var curMax = latestYear();
    if (curMax > 2027) targetYear = String(curMax);

    for (var i = 0; i < ids.length; i++) {
      var sel = document.getElementById(ids[i]);
      if (!sel) continue;
      var exists = false;
      var insertBefore = null;
      for (var j = 0; j < sel.options.length; j++) {
        var opt = sel.options[j];
        if (String(opt.value) === targetYear) {
          exists = true;
          break;
        }
        if (!insertBefore && /^\d{4}$/.test(String(opt.value)) && Number(opt.value) < Number(targetYear)) {
          insertBefore = opt;
        }
      }
      if (!exists) {
        var o = document.createElement("option");
        o.value = targetYear;
        o.textContent = targetYear;
        if (insertBefore) sel.insertBefore(o, insertBefore);
        else sel.appendChild(o);
      }
    }
  }

  function splitAnio(anio) {
    var key = String(anio);
    if (st.cacheAnio[key]) return st.cacheAnio[key];

    var rows = ((st.datos && st.datos.partidos_compactos) || []).filter(function (r) {
      return String(r[0]).slice(0, 4) === key;
    });
    rows.sort(function (a, b) {
      if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
      return 0;
    });

    var splitIdx = -1;
    var bestGap = -1;
    for (var i = 0; i < rows.length - 1; i++) {
      var m1 = parseInt(String(rows[i][0]).slice(5, 7), 10);
      if (m1 >= 5 && m1 <= 7) {
        var gap = parseDay(rows[i + 1][0]) - parseDay(rows[i][0]);
        if (gap > bestGap) {
          bestGap = gap;
          splitIdx = i;
        }
      }
    }

    var apRaw = [];
    var clRaw = [];
    if (rows.length > 0 && bestGap >= 14 && splitIdx >= 0 && splitIdx < rows.length - 1) {
      apRaw = rows.slice(0, splitIdx + 1);
      clRaw = rows.slice(splitIdx + 1);
    } else {
      for (var k = 0; k < rows.length; k++) {
        var mk = parseInt(String(rows[k][0]).slice(5, 7), 10);
        if (mk <= 6) apRaw.push(rows[k]);
        else clRaw.push(rows[k]);
      }
    }

    var out = {
      anio: key,
      apertura: splitFases(apRaw, Number(anio)),
      clausura: splitFases(clRaw, Number(anio)),
    };
    st.cacheAnio[key] = out;
    return out;
  }

  function splitFases(matches, anioNum) {
    if (!matches || matches.length === 0) {
      return { all: [], grupos: [], eliminatoria: [], etapas: [], groupPj: 0 };
    }
    if (anioNum < 2025 || matches.length < 40) {
      return { all: matches, grupos: matches, eliminatoria: [], etapas: [], groupPj: 0 };
    }

    var pj = {};
    for (var i = 0; i < matches.length; i++) {
      var r = matches[i];
      pj[r[1]] = (pj[r[1]] || 0) + 1;
      pj[r[2]] = (pj[r[2]] || 0) + 1;
    }
    var teamIds = Object.keys(pj);
    var nTeams = teamIds.length;
    var vals = teamIds.map(function (k) { return pj[k]; }).sort(function (a, b) { return a - b; });
    if (nTeams < 16) {
      return { all: matches, grupos: matches, eliminatoria: [], etapas: [], groupPj: 0 };
    }

    var half = vals.slice(0, Math.max(4, Math.floor(vals.length * 0.5)));
    var freq = {};
    var groupPj = half[0];
    var bestC = 0;
    for (var h = 0; h < half.length; h++) {
      var v = half[h];
      freq[v] = (freq[v] || 0) + 1;
      if (freq[v] > bestC) {
        bestC = freq[v];
        groupPj = v;
      }
    }

    var countGe = 0;
    var countEq = 0;
    for (var c = 0; c < vals.length; c++) {
      if (vals[c] >= groupPj) countGe++;
      if (vals[c] === groupPj) countEq++;
    }
    var maxPj = vals[vals.length - 1];
    if (
      groupPj < 14 ||
      maxPj <= groupPj ||
      countGe < Math.floor(nTeams * 0.85) ||
      countEq < Math.max(10, Math.floor(nTeams * 0.35))
    ) {
      return { all: matches, grupos: matches, eliminatoria: [], etapas: [], groupPj: groupPj };
    }

    var seen = {};
    var grupos = [];
    var elim = [];
    for (var m = 0; m < matches.length; m++) {
      var rm = matches[m];
      var pl = seen[rm[1]] || 0;
      var pv = seen[rm[2]] || 0;
      if (pl >= groupPj && pv >= groupPj) {
        elim.push(rm);
      } else {
        grupos.push(rm);
      }
      seen[rm[1]] = pl + 1;
      seen[rm[2]] = pv + 1;
    }

    var elimTeams = {};
    for (var e = 0; e < elim.length; e++) {
      elimTeams[elim[e][1]] = true;
      elimTeams[elim[e][2]] = true;
    }
    var nElimTeams = Object.keys(elimTeams).length;
    if (elim.length === 0 || elim.length > 15 || nElimTeams > 16) {
      return { all: matches, grupos: matches, eliminatoria: [], etapas: [], groupPj: groupPj };
    }

    if (anioNum >= 2027 && groupPj < 28 && grupos.length > 0 && elim.length < 8) {
      var gapElim = parseDay(elim[0][0]) - parseDay(grupos[grupos.length - 1][0]);
      if (gapElim < 3) {
        return { all: matches, grupos: matches, eliminatoria: [], etapas: [], groupPj: groupPj };
      }
    }

    var epj = {};
    var byDepth = {};
    for (var q = 0; q < elim.length; q++) {
      var eqm = elim[q];
      var d = Math.max(epj[eqm[1]] || 0, epj[eqm[2]] || 0);
      if (!byDepth[d]) byDepth[d] = [];
      byDepth[d].push(eqm);
      epj[eqm[1]] = (epj[eqm[1]] || 0) + 1;
      epj[eqm[2]] = (epj[eqm[2]] || 0) + 1;
    }

    var depths = Object.keys(byDepth).map(Number).sort(function (a, b) { return a - b; });
    var firstCount = byDepth[depths[0]].length;
    var baseNames;
    if (firstCount > 4) baseNames = ["Octavos de final", "Cuartos de final", "Semifinales", "Final"];
    else if (firstCount > 2) baseNames = ["Cuartos de final", "Semifinales", "Final"];
    else if (firstCount > 1) baseNames = ["Semifinales", "Final"];
    else baseNames = ["Final"];

    var etapas = depths.map(function (d, idx) {
      return {
        nombre: baseNames[idx] || ("Ronda " + (idx + 1)),
        partidos: byDepth[d],
      };
    });

    return { all: matches, grupos: grupos, eliminatoria: elim, etapas: etapas, groupPj: groupPj };
  }

  function calcularTablaRows(matches, condSel) {
    var map = {};
    function get(id) {
      if (!map[id]) {
        var info = equipoPorId(id);
        map[id] = {
          id: id,
          nombre: info.nombre,
          escudo: info.escudo || "",
          pj: 0, pg: 0, pe: 0, pp: 0,
          gf: 0, gc: 0, dg: 0, pts: 0,
          ult: [],
        };
      }
      return map[id];
    }

    for (var i = 0; i < matches.length; i++) {
      var r = matches[i];
      var idL = r[1], idV = r[2], gl = Number(r[3]), gv = Number(r[4]);

      if (condSel !== "visitante") {
        var a = get(idL);
        a.pj++; a.gf += gl; a.gc += gv;
        if (gl > gv) { a.pg++; a.pts += 3; a.ult.push("G"); }
        else if (gl === gv) { a.pe++; a.pts += 1; a.ult.push("E"); }
        else { a.pp++; a.ult.push("P"); }
      }
      if (condSel !== "local") {
        var b = get(idV);
        b.pj++; b.gf += gv; b.gc += gl;
        if (gv > gl) { b.pg++; b.pts += 3; b.ult.push("G"); }
        else if (gv === gl) { b.pe++; b.pts += 1; b.ult.push("E"); }
        else { b.pp++; b.ult.push("P"); }
      }
    }

    var arr = Object.keys(map).map(function (k) {
      var x = map[k];
      x.dg = x.gf - x.gc;
      return x;
    });

    arr.sort(function (a, b) {
      if (b.pts !== a.pts) return b.pts - a.pts;
      if (b.dg !== a.dg) return b.dg - a.dg;
      if (b.gf !== a.gf) return b.gf - a.gf;
      return a.nombre.localeCompare(b.nombre, "es");
    });
    return arr;
  }

  function detectColKey(th, idx) {
    var ds = norm(th.getAttribute("data-sort") || "");
    if (ds) {
      if (ds === "nombre" || ds === "club" || ds === "equipo") return "club";
      if (ds === "pts" || ds === "puntos") return "pts";
      if (ds === "pj" || ds === "j") return "pj";
      if (ds === "pg" || ds === "g" || ds === "v") return "pg";
      if (ds === "pe" || ds === "e") return "pe";
      if (ds === "pp" || ds === "p" || ds === "d") return "pp";
      if (ds === "gf") return "gf";
      if (ds === "gc" || ds === "ga") return "gc";
      if (ds === "dg" || ds === "dif" || ds === "gd") return "dg";
      if (ds === "ppm" || ds === "prom") return "ppm";
      if (ds === "eff" || ds === "pct") return "eff";
    }
    var t = norm(th.textContent || "").replace(/\./g, "").trim();
    if (!t || t === "#" || t === "pos" || t === "posicion" || t === "nro") return "pos";
    if (t.indexOf("club") !== -1 || t.indexOf("equipo") !== -1) return "club";
    if (t === "pts/pj" || t === "ppm" || t.indexOf("prom") !== -1) return "ppm";
    if (t === "pts" || t === "ptos" || t.indexOf("punto") !== -1) return "pts";
    if (t === "pj" || t === "j" || t === "partidos") return "pj";
    if (t === "pg" || t === "g" || t === "v" || t === "gan" || t === "ganados") return "pg";
    if (t === "pe" || t === "e" || t === "emp" || t === "empatados") return "pe";
    if (t === "pp" || t === "p" || t === "d" || t === "per" || t === "perdidos") return "pp";
    if (t === "gf" || t.indexOf("favor") !== -1) return "gf";
    if (t === "gc" || t === "ga" || t.indexOf("contra") !== -1) return "gc";
    if (t === "dg" || t === "dif" || t === "diferencia" || t === "gd") return "dg";
    if (t.indexOf("ult") !== -1 || t.indexOf("racha") !== -1 || t.indexOf("forma") !== -1) return "racha";
    if (t === "%" || t.indexOf("efec") !== -1) return "eff";
    if (idx === 0) return "pos";
    if (idx === 1) return "club";
    return "unknown";
  }

  function makeClubCell(nombre, escudo) {
    var wrap = el("div", "pf-club-cell");
    if (escudo) {
      var img = document.createElement("img");
      img.src = escudo;
      img.alt = nombre;
      img.className = "pf-crest";
      img.loading = "lazy";
      wrap.appendChild(img);
    }
    wrap.appendChild(el("span", "", nombre));
    return wrap;
  }

  function makeRacha(ult) {
    var box = el("div", "pf-racha");
    var slice = (ult || []).slice(-5);
    for (var i = 0; i < slice.length; i++) {
      var c = String(slice[i]).toUpperCase();
      var cls = c === "G" || c === "W" ? "g" : (c === "E" || c === "D" ? "e" : "p");
      var lbl = cls === "g" ? "G" : (cls === "e" ? "E" : "P");
      box.appendChild(el("span", "pf-pill " + cls, lbl));
    }
    return box;
  }

  function getControls() {
    var sAnio = document.getElementById("pos-anio");
    var sCond = document.getElementById("pos-cond");
    var inpF = document.getElementById("pos-filtro");
    var rawAnio = sAnio ? String(sAnio.value) : String(latestYear());
    var cond = sCond ? String(sCond.value || "todos") : "todos";
    var filtro = inpF ? norm(inpF.value) : "";
    return { rawAnio: rawAnio, cond: cond, filtro: filtro, sAnio: sAnio, sCond: sCond };
  }

  function renderGruposTable(tbody, rows, filtro, markTop16, emptyMsg) {
    tbody.innerHTML = "";
    var table = tbody.closest("table");
    var thEls = table ? Array.prototype.slice.call(table.querySelectorAll("thead th")) : [];
    var colKeys = thEls.length
      ? thEls.map(function (th, idx) { return detectColKey(th, idx); })
      : ["pos", "club", "pts", "pj", "pg", "pe", "pp", "gf", "gc", "dg", "racha"];

    var frag = document.createDocumentFragment();
    var vis = 0;
    for (var i = 0; i < rows.length; i++) {
      var x = rows[i];
      if (filtro && norm(x.nombre).indexOf(filtro) === -1) continue;
      vis++;
      var pos = i + 1;
      var tr = document.createElement("tr");
      tr.setAttribute("data-pf-row", "1");
      if (markTop16 && pos <= 16) tr.className = "pf-clasifica";

      for (var c = 0; c < colKeys.length; c++) {
        var k = colKeys[c];
        var td;
        if (k === "pos") {
          td = document.createElement("td");
          var posWrap = el("div", "pf-pos-cell");
          posWrap.appendChild(el("span", "", String(pos)));
          if (markTop16 && pos <= 16) {
            posWrap.appendChild(el("span", "pf-badge-8", "8vos"));
          }
          td.appendChild(posWrap);
        } else if (k === "club") {
          td = document.createElement("td");
          td.appendChild(makeClubCell(x.nombre, x.escudo));
        } else if (k === "pts") {
          td = el("td", "", String(x.pts));
          td.style.fontWeight = "800";
        } else if (k === "pj") {
          td = el("td", "", String(x.pj));
        } else if (k === "pg") {
          td = el("td", "", String(x.pg));
        } else if (k === "pe") {
          td = el("td", "", String(x.pe));
        } else if (k === "pp") {
          td = el("td", "", String(x.pp));
        } else if (k === "gf") {
          td = el("td", "", String(x.gf));
        } else if (k === "gc") {
          td = el("td", "", String(x.gc));
        } else if (k === "dg") {
          td = el("td", x.dg > 0 ? "pf-pos-num" : (x.dg < 0 ? "pf-neg-num" : ""), (x.dg > 0 ? "+" : "") + x.dg);
        } else if (k === "ppm") {
          td = el("td", "", x.pj > 0 ? (x.pts / x.pj).toFixed(2) : "0.00");
        } else if (k === "eff") {
          td = el("td", "", x.pj > 0 ? ((x.pts / (x.pj * 3)) * 100).toFixed(0) + "%" : "0%");
        } else if (k === "racha") {
          td = document.createElement("td");
          td.appendChild(makeRacha(x.ult));
        } else {
          td = el("td", "", "-");
        }
        tr.appendChild(td);
      }
      frag.appendChild(tr);
    }

    if (vis === 0) {
      var trE = document.createElement("tr");
      trE.setAttribute("data-pf-row", "1");
      var tdE = document.createElement("td");
      tdE.colSpan = Math.max(8, colKeys.length);
      tdE.className = "pf-empty";
      tdE.textContent = emptyMsg || "No hay partidos para mostrar con este filtro.";
      trE.appendChild(tdE);
      frag.appendChild(trE);
    }
    tbody.appendChild(frag);
  }

  function renderEliminatoria(wrap, tor, tituloTorneo, filtro) {
    wrap.innerHTML = "";
    if (!tor || !tor.etapas || tor.etapas.length === 0) {
      wrap.appendChild(el("div", "pf-empty", "Todavía no se jugó la fase eliminatoria del " + tituloTorneo + "."));
      return;
    }

    var totalShown = 0;
    for (var i = 0; i < tor.etapas.length; i++) {
      var et = tor.etapas[i];
      var ps = et.partidos.filter(function (r) {
        if (!filtro) return true;
        var a = equipoPorId(r[1]).nombre;
        var b = equipoPorId(r[2]).nombre;
        return norm(a).indexOf(filtro) !== -1 || norm(b).indexOf(filtro) !== -1;
      });
      if (!ps.length) continue;
      totalShown += ps.length;

      var sec = el("div", "pf-round");
      var head = el("h3", "pf-round-title");
      head.appendChild(el("span", "", et.nombre));
      head.appendChild(el("span", "pf-round-count", ps.length + (ps.length === 1 ? " partido" : " partidos")));
      sec.appendChild(head);

      var grid = el("div", "pf-match-grid");
      for (var j = 0; j < ps.length; j++) {
        var r = ps[j];
        var eqL = equipoPorId(r[1]);
        var eqV = equipoPorId(r[2]);
        var gl = Number(r[3]), gv = Number(r[4]);

        var card = el("div", "pf-match-card");
        var meta = el("div", "pf-match-meta");
        meta.appendChild(el("span", "", fmtFecha(r[0])));
        if (gl === gv) {
          meta.appendChild(el("span", "pf-match-tag", "Empate 90'"));
        }
        card.appendChild(meta);

        var row = el("div", "pf-match-row");

        var tL = el("div", "pf-match-team" + (gl > gv ? " win" : ""));
        if (eqL.escudo) {
          var il = document.createElement("img");
          il.src = eqL.escudo; il.alt = eqL.nombre; il.className = "pf-crest";
          tL.appendChild(il);
        }
        tL.appendChild(el("span", "", eqL.nombre));

        var sc = el("div", "pf-match-score", gl + " - " + gv);

        var tV = el("div", "pf-match-team away" + (gv > gl ? " win" : ""));
        tV.appendChild(el("span", "", eqV.nombre));
        if (eqV.escudo) {
          var iv = document.createElement("img");
          iv.src = eqV.escudo; iv.alt = eqV.nombre; iv.className = "pf-crest";
          tV.appendChild(iv);
        }

        row.appendChild(tL);
        row.appendChild(sc);
        row.appendChild(tV);
        card.appendChild(row);
        grid.appendChild(card);
      }
      sec.appendChild(grid);
      wrap.appendChild(sec);
    }

    if (totalShown === 0) {
      wrap.appendChild(el("div", "pf-empty", "No se encontraron cruces eliminatorios para ese club."));
    }
  }

  function renderElo(tbody, filtro) {
    tbody.innerHTML = "";
    var list = ((st.datos && st.datos.equipos) || []).filter(function (e) {
      return e.activo !== false;
    });
    var dir = st.eloDir === "asc" ? 1 : -1;
    var k = st.eloSort;
    list.sort(function (a, b) {
      if (k === "nombre") return dir * String(a.nombre).localeCompare(String(b.nombre), "es");
      var va = Number(a[k] != null ? a[k] : 0);
      var vb = Number(b[k] != null ? b[k] : 0);
      return dir * (va - vb);
    });

    var vis = 0;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (filtro && norm(e.nombre).indexOf(filtro) === -1) continue;
      vis++;
      var tr = document.createElement("tr");
      tr.appendChild(el("td", "", String(i + 1)));

      var tdClub = document.createElement("td");
      tdClub.appendChild(makeClubCell(e.nombre, e.escudo));
      tr.appendChild(tdClub);

      var tdElo = el("td", "", Number(e.elo || 0).toFixed(1));
      tdElo.style.fontWeight = "800";
      tr.appendChild(tdElo);

      var atk = Number(e.atk || 0);
      var def = Number(e.def || 0);
      tr.appendChild(el("td", atk > 0 ? "pf-pos-num" : (atk < 0 ? "pf-neg-num" : ""), (atk >= 0 ? "+" : "") + atk.toFixed(2)));
      tr.appendChild(el("td", def < 0 ? "pf-pos-num" : (def > 0 ? "pf-neg-num" : ""), (def >= 0 ? "+" : "") + def.toFixed(2)));

      var forma = e.ema_pts != null ? Number(e.ema_pts).toFixed(2) : "-";
      tr.appendChild(el("td", "", forma));
      tr.appendChild(el("td", "", e.pj != null ? String(e.pj) : "-"));

      var tdU = document.createElement("td");
      tdU.appendChild(makeRacha(e.ultimos5 || e.racha || []));
      tr.appendChild(tdU);

      tbody.appendChild(tr);
    }

    if (vis === 0) {
      var trE = document.createElement("tr");
      var tdE = document.createElement("td");
      tdE.colSpan = 8;
      tdE.className = "pf-empty";
      tdE.textContent = "No se encontraron clubes con ese filtro.";
      trE.appendChild(tdE);
      tbody.appendChild(trE);
    }
  }

  function renderAll() {
    if (!st.mounted || !st.datos || st.rendering) return;
    st.rendering = true;
    var tbodyObs = document.getElementById("pos-tabla-body");
    if (st.tbodyObserver) {
      try { st.tbodyObserver.disconnect(); } catch (e) {}
    }
    try {
      ensureYearOptions();

      var panel = document.getElementById("rankpanel-posiciones");
      if (!panel) return;

      var ctrl = getControls();
      var anio = ctrl.rawAnio === "todos" || !/^\d{4}$/.test(ctrl.rawAnio) ? String(latestYear()) : ctrl.rawAnio;
      var split = splitAnio(anio);

      panel.querySelectorAll(".pf-subtab-btn").forEach(function (b) {
        var on = b.getAttribute("data-pf-sub") === st.sub;
        b.classList.toggle("active", on);
        b.setAttribute("aria-selected", on ? "true" : "false");
      });

      var faseBar = panel.querySelector("#pf-fase-toggle");
      var esTorneo = st.sub === "apertura" || st.sub === "clausura";
      if (faseBar) {
        faseBar.classList.toggle("pf-hidden", !esTorneo);
        faseBar.querySelectorAll(".pf-fase-btn").forEach(function (b) {
          b.classList.toggle("active", b.getAttribute("data-pf-fase") === st.fase);
        });
      }

      var tbody = document.getElementById("pos-tabla-body");
      var tableCard = tbody ? tbody.closest(".card") : null;
      var elimWrap = panel.querySelector("#pf-elim-wrap");
      var eloWrap = panel.querySelector("#pf-elo-wrap");
      var infoBar = panel.querySelector("#pf-info-bar");
      var notaOld = document.getElementById("pos-nota");
      if (notaOld) notaOld.classList.add("pf-hidden");

      if (ctrl.sAnio && ctrl.sAnio.closest(".field, label")) {
        ctrl.sAnio.closest(".field, label").classList.toggle("pf-hidden", st.sub === "elo");
      }
      if (ctrl.sCond && ctrl.sCond.closest(".field, label")) {
        ctrl.sCond.closest(".field, label").classList.toggle("pf-hidden", st.sub === "elo" || (esTorneo && st.fase === "eliminatoria"));
      }

      if (tableCard) tableCard.classList.add("pf-hidden");
      if (elimWrap) elimWrap.classList.add("pf-hidden");
      if (eloWrap) eloWrap.classList.add("pf-hidden");

      var actualizado = st.datos.datos_hasta ? " · Datos hasta " + fmtFecha(st.datos.datos_hasta) : "";

      if (st.sub === "elo") {
        if (infoBar) {
          infoBar.innerHTML = '<span>Ranking de fuerza actual según Elo (tocá un encabezado para ordenar)' + actualizado + '.</span>';
        }
        if (eloWrap) {
          eloWrap.classList.remove("pf-hidden");
          renderElo(eloWrap.querySelector("#pf-elo-body"), ctrl.filtro);
        }
        return;
      }

      if (st.sub === "anual") {
        var anualMatches = split.apertura.grupos.concat(split.clausura.grupos);
        var elimExcl = split.apertura.eliminatoria.length + split.clausura.eliminatoria.length;
        if (infoBar) {
          infoBar.innerHTML =
            '<span>Tabla anual ' + anio + ': suma de <strong>Apertura + Clausura</strong> solo en fase de grupos (' +
            anualMatches.length + ' partidos' +
            (elimExcl > 0 ? ' · ' + elimExcl + ' de eliminatoria excluidos' : '') +
            actualizado + ').</span>';
        }
        if (tableCard && tbody) {
          tableCard.classList.remove("pf-hidden");
          var msgA = anualMatches.length === 0
            ? "Todavía no se jugaron partidos de " + anio + ". Se actualiza automáticamente al cargar cada resultado."
            : undefined;
          renderGruposTable(tbody, calcularTablaRows(anualMatches, ctrl.cond), ctrl.filtro, false, msgA);
        }
        return;
      }

      var tor = st.sub === "apertura" ? split.apertura : split.clausura;
      var label = (st.sub === "apertura" ? "Apertura " : "Clausura ") + anio;

      if (st.fase === "eliminatoria") {
        if (infoBar) {
          infoBar.innerHTML = '<span>Fase eliminatoria de <strong>' + label + '</strong> (Octavos → Cuartos → Semis → Final)' + actualizado + '.</span>';
        }
        if (elimWrap) {
          elimWrap.classList.remove("pf-hidden");
          renderEliminatoria(elimWrap, tor, label, ctrl.filtro);
        }
      } else {
        if (infoBar) {
          infoBar.innerHTML =
            '<span><strong>' + label + '</strong> · Fase de grupos (' + tor.grupos.length + ' partidos' + actualizado + ').</span>' +
            '<span class="pf-legend"><span class="pf-dot-oct"></span> 1° al 16° clasifican a octavos de final</span>';
        }
        if (tableCard && tbody) {
          tableCard.classList.remove("pf-hidden");
          var msgT = tor.grupos.length === 0
            ? "Todavía no se jugaron partidos del " + label + ". Se actualiza automáticamente al cargar cada resultado."
            : undefined;
          renderGruposTable(tbody, calcularTablaRows(tor.grupos, ctrl.cond), ctrl.filtro, true, msgT);
        }
      }
    } catch (err) {
      console.error("posiciones_formato.js renderAll:", err);
    } finally {
      if (st.tbodyObserver && tbodyObs) {
        try {
          st.tbodyObserver.takeRecords();
          st.tbodyObserver.observe(tbodyObs, { childList: true });
        } catch (e) {}
      }
      st.rendering = false;
    }
  }

  function observeTbody() {
    var tbody = document.getElementById("pos-tabla-body");
    if (!tbody || st.tbodyObserver) return;
    st.tbodyObserver = new MutationObserver(function (mutations) {
      if (st.rendering || !st.mounted || !st.datos) return;
      if (st.sub === "elo" || ((st.sub === "apertura" || st.sub === "clausura") && st.fase === "eliminatoria")) {
        return;
      }
      var hasForeign = false;
      for (var i = 0; i < mutations.length; i++) {
        var added = mutations[i].addedNodes;
        for (var j = 0; j < added.length; j++) {
          var node = added[j];
          if (node.nodeType === 1 && node.getAttribute && node.getAttribute("data-pf-row") === "1") {
            continue;
          }
          hasForeign = true;
          break;
        }
        if (hasForeign) break;
      }
      if (!hasForeign) return;
      if (st.reRenderTimer) clearTimeout(st.reRenderTimer);
      st.reRenderTimer = setTimeout(function () {
        st.reRenderTimer = null;
        renderAll();
      }, 20);
    });
    st.tbodyObserver.observe(tbody, { childList: true });
  }

  function mountUI() {
    var panel = document.getElementById("rankpanel-posiciones");
    var tbody = document.getElementById("pos-tabla-body");
    if (!panel || !tbody || st.mounted) return;

    var tableCard = tbody.closest(".card");
    if (!tableCard) return;

    var bar = el("div", "pf-bar");
    var subtabs = el("div", "pf-subtabs");
    subtabs.setAttribute("role", "tablist");
    [
      ["apertura", "Apertura"],
      ["clausura", "Clausura"],
      ["anual", "Tabla anual"],
      ["elo", "Ranking Elo"],
    ].forEach(function (item) {
      var b = el("button", "pf-subtab-btn", item[1]);
      b.type = "button";
      b.setAttribute("role", "tab");
      b.setAttribute("data-pf-sub", item[0]);
      b.addEventListener("click", function () {
        st.sub = item[0];
        renderAll();
      });
      subtabs.appendChild(b);
    });

    var faseToggle = el("div", "pf-fase-toggle");
    faseToggle.id = "pf-fase-toggle";
    [
      ["grupos", "Fase de grupos"],
      ["eliminatoria", "Eliminatoria"],
    ].forEach(function (item) {
      var b = el("button", "pf-fase-btn", item[1]);
      b.type = "button";
      b.setAttribute("data-pf-fase", item[0]);
      b.addEventListener("click", function () {
        st.fase = item[0];
        renderAll();
      });
      faseToggle.appendChild(b);
    });

    bar.appendChild(subtabs);
    bar.appendChild(faseToggle);

    var infoBar = el("div", "pf-info");
    infoBar.id = "pf-info-bar";

    var elimWrap = el("div", "pf-elim-wrap pf-hidden");
    elimWrap.id = "pf-elim-wrap";

    var eloWrap = el("div", "card pf-hidden");
    eloWrap.id = "pf-elo-wrap";
    eloWrap.style.padding = "0.75rem";
    var tw = el("div", "table-wrap");
    var tbl = el("table", "data-table");
    var thead = document.createElement("thead");
    var thr = document.createElement("tr");
    [
      ["", "#"],
      ["nombre", "Club"],
      ["elo", "Puntaje Elo"],
      ["atk", "Ataque"],
      ["def", "Defensa"],
      ["ema_pts", "Forma"],
      ["pj", "PJ"],
      ["", "Últimos 5"],
    ].forEach(function (h) {
      var th = el("th", h[0] ? "pf-elo-th" : "", h[1]);
      if (h[0]) {
        th.addEventListener("click", function () {
          if (st.eloSort === h[0]) st.eloDir = st.eloDir === "desc" ? "asc" : "desc";
          else { st.eloSort = h[0]; st.eloDir = h[0] === "nombre" || h[0] === "def" ? "asc" : "desc"; }
          renderAll();
        });
      }
      thr.appendChild(th);
    });
    thead.appendChild(thr);
    tbl.appendChild(thead);
    var eloBody = document.createElement("tbody");
    eloBody.id = "pf-elo-body";
    tbl.appendChild(eloBody);
    tw.appendChild(tbl);
    eloWrap.appendChild(tw);

    tableCard.parentElement.insertBefore(bar, tableCard);
    tableCard.parentElement.insertBefore(infoBar, tableCard);
    tableCard.parentElement.insertBefore(elimWrap, tableCard.nextSibling);
    tableCard.parentElement.insertBefore(eloWrap, elimWrap.nextSibling);

    var pHead = panel.querySelector(".panel-head p");
    if (pHead) {
      pHead.textContent = "Apertura y Clausura de 30 equipos (Top 16 a octavos), Tabla anual sin eliminatorias y Ranking Elo.";
    }

    ["pos-anio", "pos-cond", "stats-anio"].forEach(function (id) {
      var node = document.getElementById(id);
      if (node) node.addEventListener("change", function () { setTimeout(renderAll, 0); });
    });
    var inpF = document.getElementById("pos-filtro");
    if (inpF) inpF.addEventListener("input", function () { setTimeout(renderAll, 0); });

    document.querySelectorAll(".rank-subtab-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (btn.getAttribute("data-ranktab") === "posiciones") {
          setTimeout(renderAll, 0);
        }
      });
    });

    st.mounted = true;
    renderAll();
    observeTbody();
  }

  function fetchDatos() {
    return fetch("./datos_web.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      });
  }

  function checkForNewMatches() {
    var now = Date.now();
    if (!st.datos || now - st.lastCheckMs < 60000) return;
    st.lastCheckMs = now;
    fetchDatos()
      .then(function (d) {
        var oldN = Number(st.datos.total_partidos || 0);
        var newN = Number(d.total_partidos || 0);
        if (oldN > 0 && (newN > oldN || (d.datos_hasta && st.datos.datos_hasta && d.datos_hasta !== st.datos.datos_hasta))) {
          window.location.reload();
        }
      })
      .catch(function () {});
  }

  function start() {
    st.lastCheckMs = Date.now();
    fetchDatos()
      .then(function (d) {
        st.datos = d;
        st.prevLatestYear = latestYear();
        mountUI();
        setInterval(checkForNewMatches, 300000);
        document.addEventListener("visibilitychange", function () {
          if (document.visibilityState === "visible") checkForNewMatches();
        });
      })
      .catch(function (err) {
        console.error("posiciones_formato.js: no se pudo cargar datos_web.json", err);
      });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();