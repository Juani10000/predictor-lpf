(function () {
  "use strict";

  var st = {
    data: null,
    ready: false,
    loading: null,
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
      .replace(/[^a-z0-9]+/gi, " ")
      .toLowerCase()
      .trim();
  }

  function loadData() {
    if (st.ready) return Promise.resolve(st.data);
    if (st.loading) return st.loading;
    st.loading = fetch("./prob_goleadores.json?t=" + Math.floor(Date.now() / 60000), { cache: "no-store" })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(function (d) {
        st.data = d;
        st.ready = true;
        return d;
      })
      .catch(function (err) {
        console.error("prob_goleadores.js:", err);
        st.loading = null;
        return null;
      });
    return st.loading;
  }

  function buscarClub(nombre) {
    if (!st.data || !st.data.equipos) return { key: nombre, list: [] };
    if (st.data.equipos[nombre]) return { key: nombre, list: st.data.equipos[nombre] };
    var target = norm(nombre);
    var keys = Object.keys(st.data.equipos);
    for (var i = 0; i < keys.length; i++) {
      if (norm(keys[i]) === target) {
        return { key: keys[i], list: st.data.equipos[keys[i]] };
      }
    }
    return { key: nombre, list: [] };
  }

  function escudoDe(club) {
    if (!st.data || !st.data.escudos) return "";
    if (st.data.escudos[club]) return st.data.escudos[club];
    var t = norm(club);
    var keys = Object.keys(st.data.escudos);
    for (var i = 0; i < keys.length; i++) {
      if (norm(keys[i]) === t) return st.data.escudos[keys[i]];
    }
    return "";
  }

  function calcularTop3(local, visitante, lamL, lamV) {
    var cands = [];
    [[local, lamL], [visitante, lamV]].forEach(function (pair) {
      var club = pair[0];
      var lamT = Math.max(0.05, Number(pair[1]) || 0);
      var info = buscarClub(club);
      var esc = escudoDe(info.key) || escudoDe(club);
      for (var i = 0; i < info.list.length; i++) {
        var j = info.list[i];
        var lamJ = lamT * (Number(j.share) || 0);
        var prob = (1 - Math.exp(-lamJ)) * 100;
        cands.push({
          nombre: j.nombre,
          equipo: info.key,
          escudo: esc,
          prob: Math.round(prob * 10) / 10,
          xg_ind: Math.round(lamJ * 100) / 100,
          pos: j.pos || "",
          rol: j.rol || "",
          prob_xi: j.prob_xi != null ? j.prob_xi : null,
          pen_taker: Number(j.pen_share || 0) >= 0.25,
        });
      }
    });
    cands.sort(function (a, b) {
      if (b.prob !== a.prob) return b.prob - a.prob;
      if (b.xg_ind !== a.xg_ind) return b.xg_ind - a.xg_ind;
      return String(a.nombre).localeCompare(String(b.nombre), "es");
    });
    return cands.slice(0, 3);
  }

  function renderSimCard(detail) {
    var cont = document.getElementById("sim-resultado");
    if (!cont || !detail || !detail.local || !detail.visitante) return;

    loadData().then(function (data) {
      if (!data) return;
      var old = document.getElementById("pgol-sim-card");
      if (old && old.parentElement) old.parentElement.removeChild(old);

      var top3 = calcularTop3(detail.local, detail.visitante, detail.lamL, detail.lamV);
      if (!top3.length) return;

      var card = el("div", "card pgol-card");
      card.id = "pgol-sim-card";

      var head = el("div", "pgol-head");
      head.appendChild(el("h3", "pgol-title", "Top 3 con más chances de convertir"));
      head.appendChild(
        el(
          "span",
          "pgol-sub",
          "Basado en xG esperado del cruce (" +
            Number(detail.lamL || 0).toFixed(2) +
            " - " +
            Number(detail.lamV || 0).toFixed(2) +
            ")"
        )
      );
      card.appendChild(head);

      var list = el("div", "pgol-list");
      var maxProb = Math.max(45, top3[0].prob || 0);

      for (var i = 0; i < top3.length; i++) {
        var g = top3[i];
        var row = el("div", "pgol-row");
        row.appendChild(el("span", "pgol-rank r" + (i + 1), String(i + 1)));

        var main = el("div", "pgol-main");
        var nline = el("div", "pgol-name-line");
        if (g.escudo) {
          var img = document.createElement("img");
          img.src = g.escudo;
          img.alt = g.equipo;
          img.className = "pgol-crest";
          img.loading = "lazy";
          nline.appendChild(img);
        }
        nline.appendChild(el("span", "pgol-name", g.nombre));
        nline.appendChild(el("span", "pgol-club", g.equipo));
        if (g.pos) nline.appendChild(el("span", "pgol-pill", g.pos));
        if (g.rol === "TIT") {
          nline.appendChild(el("span", "pgol-pill tit", g.prob_xi != null ? "TIT " + g.prob_xi + "%" : "TIT"));
        } else if (g.rol === "SUP") {
          nline.appendChild(el("span", "pgol-pill sup", g.prob_xi != null ? "SUP " + g.prob_xi + "%" : "SUP"));
        }
        if (g.pen_taker) nline.appendChild(el("span", "pgol-pill pen", "Pen."));
        main.appendChild(nline);

        var barBg = el("div", "pgol-bar-bg");
        var barFill = el("div", "pgol-bar-fill");
        barFill.style.width = Math.max(6, Math.min(100, (g.prob / maxProb) * 100)).toFixed(1) + "%";
        barBg.appendChild(barFill);
        main.appendChild(barBg);

        row.appendChild(main);

        var pctWrap = el("div", "pgol-pct-wrap");
        pctWrap.appendChild(el("div", "pgol-pct", g.prob.toFixed(1) + "%"));
        pctWrap.appendChild(el("div", "pgol-xg", g.xg_ind.toFixed(2) + " xG"));
        row.appendChild(pctWrap);

        list.appendChild(row);
      }

      card.appendChild(list);

      var hasta = (data.meta && data.meta.datos_hasta) ? " · Datos hasta " + data.meta.datos_hasta : "";
      card.appendChild(
        el(
          "div",
          "pgol-foot",
          "Probabilidad estimada de anotar al menos 1 gol (Poisson con xG reciente, penales y XI probable; sin autogoles)" + hasta + "."
        )
      );

      // Evitar duplicados si cambio rapido de seleccion
      var prev = document.getElementById("pgol-sim-card");
      if (prev && prev.parentElement) prev.parentElement.removeChild(prev);
      cont.appendChild(card);
    });
  }

  function renderPredCards(partidos) {
    var cont = document.getElementById("lista-partidos");
    if (!cont || !Array.isArray(partidos) || !partidos.length) return;

    loadData().then(function (data) {
      if (!data) return;
      var cards = Array.prototype.slice.call(cont.children);
      if (!cards.length) return;

      for (var i = 0; i < partidos.length; i++) {
        var p = partidos[i];
        var nL = norm(p.local);
        var nV = norm(p.visitante);
        var target = null;

        if (cards.length === partidos.length) {
          var ct = norm(cards[i].textContent);
          if (ct.indexOf(nL) !== -1 && ct.indexOf(nV) !== -1) {
            target = cards[i];
          }
        }
        if (!target) {
          for (var c = 0; c < cards.length; c++) {
            var t = " " + norm(cards[c].textContent) + " ";
            if (t.indexOf(" " + nL + " ") !== -1 && t.indexOf(" " + nV + " ") !== -1) {
              target = cards[c];
              break;
            }
          }
        }
        if (!target) continue;

        var old = target.querySelector(".pgol-mini");
        if (old && old.parentElement) old.parentElement.removeChild(old);

        var top3 = Array.isArray(p.top_goleadores) && p.top_goleadores.length
          ? p.top_goleadores
          : calcularTop3(p.local, p.visitante, p.xg_local, p.xg_visitante);
        if (!top3.length) continue;

        var mini = el("div", "pgol-mini");
        mini.appendChild(el("div", "pgol-mini-title", "Top 3 chances de gol"));
        for (var j = 0; j < top3.length; j++) {
          var g = top3[j];
          var mr = el("div", "pgol-mini-row");
          mr.appendChild(el("span", "pgol-rank r" + (j + 1), String(j + 1)));

          var nw = el("div", "pgol-mini-name");
          var esc = g.escudo || escudoDe(g.equipo);
          if (esc) {
            var im = document.createElement("img");
            im.src = esc;
            im.alt = g.equipo;
            im.className = "pgol-crest";
            im.loading = "lazy";
            nw.appendChild(im);
          }
          nw.appendChild(el("span", "", g.nombre + (g.pen_taker ? " (Pen.)" : "")));
          mr.appendChild(nw);

          mr.appendChild(el("span", "pgol-mini-pct", Number(g.prob || 0).toFixed(1) + "%"));
          mini.appendChild(mr);
        }
        target.appendChild(mini);
      }
    });
  }

  window.addEventListener("lpf:sim-updated", function (ev) {
    renderSimCard(ev.detail);
  });

  window.addEventListener("lpf:pred-updated", function (ev) {
    renderPredCards(ev.detail);
  });

  function init() {
    loadData().then(function () {
      if (window.__LPF_LAST_SIM) renderSimCard(window.__LPF_LAST_SIM);
      if (window.__LPF_LAST_PRED) renderPredCards(window.__LPF_LAST_PRED);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();