(function () {
  "use strict";

  var st = {
    data: null,
    ready: false,
    loading: null,
    normMap: Object.create(null),
  };

  function el(tag, cls, txt) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt !== undefined && txt !== null) n.textContent = txt;
    return n;
  }

  function norm(s) {
    return String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/gi, " ")
      .toLowerCase()
      .trim();
  }

  function clamp(x, lo, hi) {
    return Math.max(lo, Math.min(hi, x));
  }

  function odds(p) {
    var pc = clamp(p, 1e-4, 1 - 1e-4);
    return pc / (1 - pc);
  }

  function fromOdds(o) {
    return o / (1 + Math.max(1e-6, o));
  }

  function logit(p) {
    return Math.log(odds(p));
  }

  function sigmoid(x) {
    if (x >= 30) return 1;
    if (x <= -30) return 0;
    return 1 / (1 + Math.exp(-x));
  }

  var COMB5 = [1, 5, 10, 10, 5, 1];

  function probPenalDP(pa, pb) {
    var pA = clamp(pa, 0.01, 0.99);
    var pB = clamp(pb, 0.01, 0.99);
    var da = new Array(6);
    var db = new Array(6);
    for (var k = 0; k <= 5; k++) {
      da[k] = COMB5[k] * Math.pow(pA, k) * Math.pow(1 - pA, 5 - k);
      db[k] = COMB5[k] * Math.pow(pB, k) * Math.pow(1 - pB, 5 - k);
    }
    var win5 = 0;
    var tie5 = 0;
    for (var i = 0; i <= 5; i++) {
      tie5 += da[i] * db[i];
      for (var j = 0; j < i; j++) {
        win5 += da[i] * db[j];
      }
    }
    var denom = pA * (1 - pB) + (1 - pA) * pB;
    var pSd = denom > 1e-12 ? (pA * (1 - pB)) / denom : 0.5;
    return win5 + tie5 * pSd;
  }

  function loadData() {
    if (st.ready) return Promise.resolve(st.data);
    if (st.loading) return st.loading;
    st.loading = fetch("./penales.json?t=" + Math.floor(Date.now() / 60000), { cache: "no-store" })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(function (d) {
        st.data = d;
        st.normMap = Object.create(null);
        var eqs = (d && d.equipos) || {};
        Object.keys(eqs).forEach(function (k) {
          st.normMap[norm(k)] = eqs[k];
        });
        st.ready = true;
        return d;
      })
      .catch(function (err) {
        console.error("penales.js:", err);
        st.loading = null;
        return null;
      });
    return st.loading;
  }

  function getLigaDefault() {
    var m = (st.data && st.data.meta) || {};
    var pMiss = Number(m.p_miss_liga);
    var pSave = Number(m.p_save_sot_liga);
    if (!isFinite(pMiss)) pMiss = 0.058;
    if (!isFinite(pSave)) pSave = 0.205;
    return {
      c0: 1 - pSave,
      pMiss: pMiss,
      pSave: pSave,
    };
  }

  function getEquipo(nombre) {
    if (!st.data || !st.data.equipos) return null;
    if (st.data.equipos[nombre]) return st.data.equipos[nombre];
    return st.normMap[norm(nombre)] || null;
  }

  function calcKickProb(aRec, bRec, c0) {
    var qA = Number(aRec.conv_sot_est);
    var mA = Number(aRec.miss_est);
    var sB = Number(bRec.save_sot_est);
    var cAB = fromOdds((odds(qA) * odds(1 - sB)) / odds(c0));
    return clamp((1 - mA) * cAB, 0.58, 0.88);
  }

  function detalleEntre(clubA, clubB) {
    var liga = getLigaDefault();
    var fallback = {
      nombre: clubA,
      escudo: "",
      arq: null,
      conv_sot_est: liga.c0,
      miss_est: liga.pMiss,
      save_sot_est: liga.pSave,
      hist_logodds: 0,
      tandas_v: 0,
      tandas_d: 0,
      pen_favor: { n: 0, gol: 0, ataj: 0, err: 0 },
      pen_contra: { n: 0, gol: 0, ataj: 0, err: 0 },
      ejecutores: [],
    };
    var recA = getEquipo(clubA) || fallback;
    var recB = getEquipo(clubB) || Object.assign({}, fallback, { nombre: clubB });

    var pAB = calcKickProb(recA, recB, liga.c0);
    var pBA = calcKickProb(recB, recA, liga.c0);
    var pDP = probPenalDP(pAB, pBA);
    var diffH = (Number(recA.hist_logodds) || 0) - (Number(recB.hist_logodds) || 0);
    var pA = sigmoid(logit(pDP) + diffH);

    return {
      recA: recA,
      recB: recB,
      pA: pA,
      pB: 1 - pA,
      pKickA: pAB,
      pKickB: pBA,
      pDP: pDP,
    };
  }

  // API global consumida por torneo.js (y proximamente copa.js)
  window.__LPF_PENALES = {
    isReady: function () { return st.ready; },
    readyPromise: loadData,
    probEntre: function (clubA, clubB) {
      if (!st.ready) return 0.5;
      return detalleEntre(clubA, clubB).pA;
    },
    detalleEntre: detalleEntre,
  };

  function buildClubCol(rec, pKick) {
    var col = el("div", "pen-col");
    var r1 = el("div", "pen-stat-row");
    r1.append(el("span", "", "Éxito esperado por penal"), el("strong", "", (pKick * 100).toFixed(1) + "%"));
    col.appendChild(r1);

    var r2 = el("div", "pen-stat-row");
    var pf = rec.pen_favor || { gol: 0, n: 0 };
    r2.append(el("span", "", "Penales a favor (25–26)"), el("strong", "", pf.gol + "/" + pf.n));
    col.appendChild(r2);

    var r3 = el("div", "pen-stat-row");
    var pc = rec.pen_contra || { ataj: 0, n: 0 };
    r3.append(el("span", "", "Penales atajados (25–26)"), el("strong", "", pc.ataj + "/" + pc.n));
    col.appendChild(r3);

    var r4 = el("div", "pen-stat-row");
    var arqTxt = rec.arq ? (rec.arq.nombre + (rec.arq.prob_xi != null ? " (" + rec.arq.prob_xi + "%)" : "")) : "Sin dato";
    r4.append(el("span", "", "ARQ titular"), el("strong", "", arqTxt));
    col.appendChild(r4);

    if ((rec.tandas_v || 0) + (rec.tandas_d || 0) > 0) {
      var r5 = el("div", "pen-stat-row");
      r5.append(el("span", "", "Tandas históricas"), el("strong", "", rec.tandas_v + "G - " + rec.tandas_d + "P"));
      col.appendChild(r5);
    }

    var ej = rec.ejecutores || [];
    if (ej.length) {
      col.appendChild(el("div", "pen-takers-lbl", "Ejecutores recientes"));
      for (var i = 0; i < ej.length; i++) {
        var t = el("div", "pen-taker");
        t.append(
          el("span", "", ej[i].nombre),
          el("span", "", ej[i].gol + "/" + ej[i].n + " · " + Number(ej[i].pct_est).toFixed(0) + "%")
        );
        col.appendChild(t);
      }
    }
    return col;
  }

  function renderSimCard(detail) {
    var cont = document.getElementById("sim-resultado");
    if (!cont || !detail || !detail.local || !detail.visitante) return;

    loadData().then(function (data) {
      if (!data) return;
      var old = document.getElementById("pen-sim-card");
      if (old && old.parentElement) old.parentElement.removeChild(old);

      var info = detalleEntre(detail.local, detail.visitante);
      var pctA = Math.round(info.pA * 1000) / 10;
      var pctB = Math.round((100 - pctA) * 10) / 10;

      var card = el("div", "card pen-card");
      card.id = "pen-sim-card";

      var head = el("div", "pen-head");
      head.appendChild(el("h3", "pen-title", "Si terminan empatados: penales"));
      head.appendChild(el("span", "pen-sub", "Tanda exacta (mejor de 5 + muerte súbita)"));
      card.appendChild(head);

      var duel = el("div", "pen-duel");
      var sL = el("div", "pen-side left");
      if (info.recA.escudo) {
        var imgL = document.createElement("img");
        imgL.src = info.recA.escudo;
        imgL.alt = detail.local;
        imgL.className = "pen-crest";
        imgL.loading = "lazy";
        sL.appendChild(imgL);
      }
      var iL = el("div", "pen-club-info");
      iL.append(el("div", "pen-club-name", detail.local), el("div", "pen-pct left", pctA.toFixed(1) + "%"));
      sL.appendChild(iL);

      var sR = el("div", "pen-side right");
      var iR = el("div", "pen-club-info");
      iR.append(el("div", "pen-club-name", detail.visitante), el("div", "pen-pct right", pctB.toFixed(1) + "%"));
      sR.appendChild(iR);
      if (info.recB.escudo) {
        var imgR = document.createElement("img");
        imgR.src = info.recB.escudo;
        imgR.alt = detail.visitante;
        imgR.className = "pen-crest";
        imgR.loading = "lazy";
        sR.appendChild(imgR);
      }
      duel.append(sL, el("span", "pen-vs", "Penales"), sR);
      card.appendChild(duel);

      var bar = el("div", "pen-bar");
      var bL = el("div", "pen-bar-l");
      bL.style.width = pctA.toFixed(1) + "%";
      var bR = el("div", "pen-bar-r");
      bR.style.width = pctB.toFixed(1) + "%";
      bar.append(bL, bR);
      card.appendChild(bar);

      var cols = el("div", "pen-cols");
      cols.append(buildClubCol(info.recA, info.pKickA), buildClubCol(info.recB, info.pKickB));
      card.appendChild(cols);

      var meta = data.meta || {};
      var tandasTxt = meta.tandas_cargadas > 0
        ? " + " + meta.tandas_cargadas + " tandas históricas"
        : " (sin tandas históricas cargadas aún en data/tandas_penales.json)";
      card.appendChild(
        el(
          "div",
          "pen-foot",
          "Basado en " + (meta.penales_analizados || 0) + " penales reales en juego (2025–2026) con shrinkage bayesiano" +
            tandasTxt + ". Datos hasta " + (meta.datos_hasta || "-") + "."
        )
      );

      var prev = document.getElementById("pen-sim-card");
      if (prev && prev.parentElement) prev.parentElement.removeChild(prev);
      var pgol = document.getElementById("pgol-sim-card");
      if (pgol && pgol.parentElement === cont) {
        cont.insertBefore(card, pgol);
      } else {
        cont.appendChild(card);
      }
    });
  }

  window.addEventListener("lpf:sim-updated", function (ev) {
    renderSimCard(ev.detail);
  });

  function init() {
    loadData().then(function () {
      if (window.__LPF_LAST_SIM) renderSimCard(window.__LPF_LAST_SIM);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();