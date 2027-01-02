(function () {
  "use strict";

  var STORE_KEY = "ep2d_knockout_on";
  var STYLE_ID = "ep2d-styles";
  var BAR_ID = "ep2d-control-bar";
  var MODAL_ID = "ep2d-modal-backdrop";

  var state = {
    data: null,
    equiposList: [],
    equiposByNorm: {},
    liga: { c0: 0.751, pMiss: 0.058, pSave: 0.249, pGol: 0.707 },
    knockout: false,
    simContainer: null,
    wasFinishedAtMount: false,
    lastAutoKey: "",
    mountedAt: Date.now(),
    shootout: null,
    rafId: 0,
    autoTimer: 0,
    canvas: null,
    ctx: null,
    ui: {}
  };

  try {
    state.knockout = localStorage.getItem(STORE_KEY) === "1";
  } catch (e) {
    state.knockout = false;
  }

  function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }

  function norm(s) {
    return String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function odds(p) {
    var pc = clamp(Number(p) || 0.5, 1e-4, 1 - 1e-4);
    return pc / (1 - pc);
  }

  function fromOdds(o) {
    return o / (1 + Math.max(1e-6, o));
  }

  function logit(p) { return Math.log(odds(p)); }

  function sigmoid(x) {
    if (x >= 30) return 1;
    if (x <= -30) return 0;
    return 1 / (1 + Math.exp(-x));
  }

  function comb(n, k) {
    var r = 1;
    for (var i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
    return r;
  }

  function probPenalDp(pa, pb) {
    var pA = clamp(pa, 0.01, 0.99);
    var pB = clamp(pb, 0.01, 0.99);
    var dA = [], dB = [], i, j;
    for (i = 0; i <= 5; i++) {
      dA.push(comb(5, i) * Math.pow(pA, i) * Math.pow(1 - pA, 5 - i));
      dB.push(comb(5, i) * Math.pow(pB, i) * Math.pow(1 - pB, 5 - i));
    }
    var pWin = 0, pTie = 0;
    for (i = 0; i <= 5; i++) {
      pTie += dA[i] * dB[i];
      for (j = 0; j < i; j++) pWin += dA[i] * dB[j];
    }
    var den = pA * (1 - pB) + (1 - pA) * pB;
    var pSd = den > 1e-12 ? (pA * (1 - pB)) / den : 0.5;
    return pWin + pTie * pSd;
  }

  function getEquipoRec(name) {
    if (!name) return null;
    if (state.data && state.data.equipos && state.data.equipos[name]) {
      return state.data.equipos[name];
    }
    var n = norm(name);
    if (!n) return null;
    if (state.equiposByNorm[n]) return state.equiposByNorm[n];
    var keys = Object.keys(state.equiposByNorm);
    for (var i = 0; i < keys.length; i++) {
      if (keys[i].indexOf(n) !== -1 || n.indexOf(keys[i]) !== -1) {
        return state.equiposByNorm[keys[i]];
      }
    }
    return null;
  }

  function fallbackRec(name) {
    return {
      nombre: name || "Equipo",
      escudo: "",
      arq: null,
      conv_sot_est: state.liga.c0,
      miss_est: state.liga.pMiss,
      save_sot_est: state.liga.pSave,
      hist_logodds: 0,
      ejecutores: []
    };
  }

  function calcKickRates(aRec, bRec) {
    var qA = isFinite(Number(aRec.conv_sot_est)) ? Number(aRec.conv_sot_est) : state.liga.c0;
    var mA = isFinite(Number(aRec.miss_est)) ? Number(aRec.miss_est) : state.liga.pMiss;
    var sB = isFinite(Number(bRec.save_sot_est)) ? Number(bRec.save_sot_est) : state.liga.pSave;
    var cAB = fromOdds((odds(qA) * odds(1 - sB)) / odds(state.liga.c0));
    var pGoal = clamp((1 - mA) * cAB, 0.58, 0.88);
    var pRem = Math.max(0, 1 - pGoal);
    var pMiss = clamp(mA, 0, pRem);
    var pSave = Math.max(0, pRem - pMiss);
    return { pGoal: pGoal, pMiss: pMiss, pSave: pSave };
  }

  function calcShootoutProb(aRec, bRec) {
    var rAB = calcKickRates(aRec, bRec);
    var rBA = calcKickRates(bRec, aRec);
    var pDp = probPenalDp(rAB.pGoal, rBA.pGoal);
    var dH = (Number(aRec.hist_logodds) || 0) - (Number(bRec.hist_logodds) || 0);
    return {
      pA: sigmoid(logit(pDp) + dH),
      rAB: rAB,
      rBA: rBA
    };
  }

  function loadPenalesJson() {
    return fetch("./penales.json?t=" + Math.floor(Date.now() / 60000), { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (json) {
        if (!json || !json.equipos) return;
        state.data = json;
        var m = json.meta || {};
        var pSave = Number(m.p_save_sot_liga);
        var pMiss = Number(m.p_miss_liga);
        var pGol = Number(m.p_gol_liga);
        if (isFinite(pSave) && pSave > 0.01 && pSave < 0.7) state.liga.pSave = pSave;
        if (isFinite(pMiss) && pMiss >= 0 && pMiss < 0.4) state.liga.pMiss = pMiss;
        if (isFinite(pGol) && pGol > 0.4 && pGol < 0.95) state.liga.pGol = pGol;
        state.liga.c0 = clamp(1 - state.liga.pSave, 0.55, 0.92);

        state.equiposList = Object.keys(json.equipos).sort(function (a, b) {
          return a.localeCompare(b, "es");
        });
        state.equiposByNorm = {};
        for (var i = 0; i < state.equiposList.length; i++) {
          var nm = state.equiposList[i];
          state.equiposByNorm[norm(nm)] = json.equipos[nm];
        }
        if (state.ui.selA && state.ui.selB) populateSelects();
      })
      .catch(function () { /* Usa fallback 70.7% si no est? penales.json */ });
  }

  function el(tag, cls, txt) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (txt !== undefined && txt !== null) node.textContent = String(txt);
    return node;
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var css = [
      ".ep2d-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin:10px auto;padding:10px 14px;border-radius:12px;background:rgba(15,23,42,.92);border:1px solid rgba(148,163,184,.28);color:#e2e8f0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:13px;max-width:920px;box-sizing:border-box}",
      ".ep2d-bar-floating{position:fixed;right:14px;bottom:14px;z-index:9990;max-width:340px;box-shadow:0 12px 32px rgba(0,0,0,.45)}",
      ".ep2d-toggle{display:inline-flex;align-items:center;gap:8px;cursor:pointer;user-select:none;font-weight:600;color:#f8fafc}",
      ".ep2d-toggle input{accent-color:#22c55e;width:16px;height:16px;cursor:pointer}",
      ".ep2d-hint{font-size:11.5px;color:#94a3b8;margin-left:4px}",
      ".ep2d-btn{appearance:none;border:1px solid rgba(255,255,255,.16);background:#1e293b;color:#f8fafc;border-radius:9px;padding:7px 12px;font-size:12.5px;font-weight:600;cursor:pointer;transition:transform .12s,background .15s,border-color .15s}",
      ".ep2d-btn:hover:not(:disabled){background:#334155;border-color:rgba(255,255,255,.3)}",
      ".ep2d-btn:active:not(:disabled){transform:scale(.98)}",
      ".ep2d-btn:disabled{opacity:.48;cursor:not-allowed}",
      ".ep2d-btn-primary{background:#16a34a;border-color:#22c55e;color:#052e16}",
      ".ep2d-btn-primary:hover:not(:disabled){background:#22c55e}",
      ".ep2d-backdrop{position:fixed;inset:0;z-index:99999;background:rgba(2,6,23,.82);backdrop-filter:blur(5px);display:flex;align-items:center;justify-content:center;padding:12px;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}",
      ".ep2d-modal{width:100%;max-width:740px;max-height:94vh;overflow-y:auto;background:#0f172a;border:1px solid rgba(148,163,184,.28);border-radius:16px;box-shadow:0 24px 64px rgba(0,0,0,.65);color:#f1f5f9;padding:14px 16px;box-sizing:border-box}",
      ".ep2d-top{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px}",
      ".ep2d-title{font-size:15px;font-weight:800;letter-spacing:.2px;display:flex;align-items:center;gap:8px}",
      ".ep2d-badge{font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;padding:3px 7px;border-radius:99px;background:rgba(250,204,21,.16);color:#facc15;border:1px solid rgba(250,204,21,.35)}",
      ".ep2d-badge-sd{background:rgba(248,113,113,.2);color:#fca5a5;border-color:rgba(248,113,113,.45)}",
      ".ep2d-pickers{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:10px;font-size:12px;color:#cbd5e1}",
      ".ep2d-pickers select{flex:1 1 160px;min-width:130px;background:#1e293b;color:#f8fafc;border:1px solid rgba(148,163,184,.3);border-radius:8px;padding:6px 8px;font-size:12.5px}",
      ".ep2d-board{display:grid;grid-template-columns:1fr auto 1fr;gap:10px;align-items:center;background:#020617;border:1px solid rgba(148,163,184,.2);border-radius:12px;padding:10px 12px;margin-bottom:10px}",
      ".ep2d-team{display:flex;flex-direction:column;gap:5px;min-width:0}",
      ".ep2d-team.right{align-items:flex-end;text-align:right}",
      ".ep2d-team-head{display:flex;align-items:center;gap:7px;max-width:100%}",
      ".ep2d-team.right .ep2d-team-head{flex-direction:row-reverse}",
      ".ep2d-crest{width:26px;height:26px;object-fit:contain;flex:0 0 26px}",
      ".ep2d-crest-fb{width:26px;height:26px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:11px;font-weight:800;color:#fff;flex:0 0 26px}",
      ".ep2d-tname{font-size:13.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".ep2d-dots{display:flex;flex-wrap:wrap;gap:5px;min-height:16px}",
      ".ep2d-dot{width:15px;height:15px;border-radius:50%;border:1.5px solid #475569;display:inline-flex;align-items:center;justify-content:center;font-size:9.5px;font-weight:900;line-height:1;color:#fff}",
      ".ep2d-dot.g{background:#16a34a;border-color:#4ade80}",
      ".ep2d-dot.m{background:#dc2626;border-color:#f87171}",
      ".ep2d-dot.s{background:#d97706;border-color:#fbbf24}",
      ".ep2d-score{display:flex;flex-direction:column;align-items:center;gap:2px}",
      ".ep2d-score-num{font-size:26px;font-weight:900;font-variant-numeric:tabular-nums;letter-spacing:2px;line-height:1}",
      ".ep2d-score-sub{font-size:10.5px;color:#94a3b8;text-align:center}",
      ".ep2d-prob{font-size:11.5px;color:#94a3b8;text-align:center;margin-bottom:8px}",
      ".ep2d-prob strong{color:#e2e8f0}",
      ".ep2d-stage-wrap{position:relative;border-radius:12px;overflow:hidden;border:1px solid rgba(148,163,184,.25);background:#052e16}",
      ".ep2d-canvas{display:block;width:100%;height:auto;aspect-ratio:680 / 410}",
      ".ep2d-turn{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px;margin-top:8px;padding:7px 10px;border-radius:9px;background:rgba(30,41,59,.7);font-size:12px;color:#cbd5e1}",
      ".ep2d-turn strong{color:#f8fafc}",
      ".ep2d-controls{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-top:10px}",
      ".ep2d-ctrl-grp{display:flex;flex-wrap:wrap;gap:6px;align-items:center}",
      ".ep2d-log{margin-top:10px;max-height:110px;overflow-y:auto;background:#020617;border:1px solid rgba(148,163,184,.18);border-radius:10px;padding:7px 10px;font-size:11.5px;line-height:1.5;color:#cbd5e1}",
      ".ep2d-log-row{display:flex;justify-content:space-between;gap:8px;border-bottom:1px solid rgba(148,163,184,.08);padding:2px 0}",
      ".ep2d-log-row:last-child{border-bottom:none}",
      ".ep2d-foot{margin-top:8px;font-size:10.5px;color:#64748b;text-align:center}",
      ".ep2d-toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:100000;background:#16a34a;color:#052e16;font-weight:800;font-size:13px;padding:9px 16px;border-radius:99px;box-shadow:0 12px 28px rgba(0,0,0,.45);font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}",
      "@media (max-width:520px){.ep2d-score-num{font-size:21px}.ep2d-tname{font-size:12px}.ep2d-modal{padding:11px 12px}}"
    ].join("");
    var st = document.createElement("style");
    st.id = STYLE_ID;
    st.textContent = css;
    document.head.appendChild(st);
  }

  function findSimCanvas() {
    var canvases = document.querySelectorAll("canvas");
    var best = null, bestScore = -1;
    for (var i = 0; i < canvases.length; i++) {
      var c = canvases[i];
      if (c.classList.contains("ep2d-canvas")) continue;
      var r = c.getBoundingClientRect();
      var area = Math.max(0, r.width * r.height);
      var meta = norm((c.id || "") + " " + (c.className || ""));
      var sc = area / 1000;
      if (meta.indexOf("sim") !== -1 || meta.indexOf("pitch") !== -1 || meta.indexOf("cancha") !== -1 || meta.indexOf("2d") !== -1 || meta.indexOf("field") !== -1 || meta.indexOf("match") !== -1) {
        sc += 500;
      }
      if (r.width >= 200 && r.height >= 120 && sc > bestScore) {
        bestScore = sc;
        best = c;
      }
    }
    return best;
  }

  function detectTeamsFromPage() {
    var found = [];
    var selects = document.querySelectorAll("select");
    for (var i = 0; i < selects.length && found.length < 2; i++) {
      var sel = selects[i];
      if (sel.closest && sel.closest("#" + MODAL_ID)) continue;
      var opt = sel.options && sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex] : null;
      if (!opt) continue;
      var txt = (opt.text || opt.value || "").trim();
      var rec = getEquipoRec(txt);
      if (rec && found.indexOf(rec.nombre) === -1) {
        found.push(rec.nombre);
      }
    }
    if (found.length < 2 && state.simContainer) {
      var raw = state.simContainer.textContent || "";
      for (var j = 0; j < state.equiposList.length && found.length < 2; j++) {
        var nm = state.equiposList[j];
        if (raw.indexOf(nm) !== -1 && found.indexOf(nm) === -1) {
          found.push(nm);
        }
      }
    }
    var a = found[0] || (state.data && state.data.equipos && state.data.equipos["Boca Juniors"] ? "Boca Juniors" : (state.equiposList[0] || "Local"));
    var b = found[1] || (state.data && state.data.equipos && state.data.equipos["River Plate"] ? "River Plate" : (state.equiposList[1] || "Visitante"));
    if (a === b && state.equiposList.length >= 2) {
      b = state.equiposList[0] === a ? state.equiposList[1] : state.equiposList[0];
    }
    return [a, b];
  }

  function buildControlBar() {
    if (document.getElementById(BAR_ID)) return;
    injectStyles();
    var simC = findSimCanvas();
    var bar = el("div", "ep2d-bar");
    bar.id = BAR_ID;

    var lbl = el("label", "ep2d-toggle");
    var chk = document.createElement("input");
    chk.type = "checkbox";
    chk.checked = state.knockout;
    chk.addEventListener("change", function () {
      state.knockout = chk.checked;
      try { localStorage.setItem(STORE_KEY, chk.checked ? "1" : "0"); } catch (e) {}
      updateHint();
    });
    lbl.appendChild(chk);
    lbl.appendChild(el("span", "", "? Partido de eliminatoria (con penales)"));

    var hint = el("span", "ep2d-hint");
    function updateHint() {
      hint.textContent = state.knockout
        ? "Si termina empatado, abre la tanda 2D"
        : "Modo normal (sin penales)";
    }
    updateHint();

    var left = el("div");
    left.style.display = "flex";
    left.style.flexWrap = "wrap";
    left.style.alignItems = "center";
    left.style.gap = "6px";
    left.appendChild(lbl);
    left.appendChild(hint);

    var btn = el("button", "ep2d-btn ep2d-btn-primary", "Ver tanda de penales 2D");
    btn.type = "button";
    btn.addEventListener("click", function () {
      var pair = detectTeamsFromPage();
      openShootout(pair[0], pair[1], false);
    });

    bar.appendChild(left);
    bar.appendChild(btn);

    if (simC && simC.parentElement) {
      state.simContainer = simC.closest("section, article, .sim-wrap, .simulador, .card, main") || simC.parentElement;
      if (simC.nextSibling) simC.parentElement.insertBefore(bar, simC.nextSibling);
      else simC.parentElement.appendChild(bar);
      state.wasFinishedAtMount = isTiedFinalNow();
    } else {
      bar.classList.add("ep2d-bar-floating");
      document.body.appendChild(bar);
    }
  }

  function isTiedFinalNow() {
    if (!state.simContainer) return null;
    var txt = String(state.simContainer.textContent || "");
    var nTxt = norm(txt);
    var hasFinal = /\b(final|terminado|fin del partido|full time|ft)\b/.test(nTxt) || /\b90\s*'/.test(txt);
    if (!hasFinal) return null;
    var m = txt.match(/\b(\d{1,2})\s*[-?:]\s*(\d{1,2})\b/);
    if (!m) return null;
    var g1 = parseInt(m[1], 10), g2 = parseInt(m[2], 10);
    if (g1 !== g2) return null;
    return g1 + "-" + g2 + "|" + norm(txt.slice(0, 120));
  }

  function checkAutoTrigger() {
    if (!state.knockout) return;
    if (document.getElementById(MODAL_ID)) return;
    if (Date.now() - state.mountedAt < 1800) return;
    var sig = isTiedFinalNow();
    if (!sig) {
      state.wasFinishedAtMount = false;
      return;
    }
    if (state.wasFinishedAtMount || sig === state.lastAutoKey) return;
    state.lastAutoKey = sig;
    var pair = detectTeamsFromPage();
    var toast = el("div", "ep2d-toast", "?Empate en eliminatoria! Iniciando penales...");
    document.body.appendChild(toast);
    setTimeout(function () {
      if (toast.parentElement) toast.parentElement.removeChild(toast);
      openShootout(pair[0], pair[1], true);
    }, 1200);
  }

  function initials(nm) {
    var parts = String(nm || "?").trim().split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return String(nm || "?").slice(0, 2).toUpperCase();
  }

  function teamColor(nm, alt) {
    var s = norm(nm);
    if (s.indexOf("boca") !== -1) return { body: "#1d4ed8", trim: "#facc15", gk: "#14b8a6" };
    if (s.indexOf("river") !== -1) return { body: "#f8fafc", trim: "#dc2626", gk: "#22c55e" };
    if (s.indexOf("racing") !== -1) return { body: "#38bdf8", trim: "#f8fafc", gk: "#f59e0b" };
    if (s.indexOf("independiente") !== -1) return { body: "#dc2626", trim: "#f8fafc", gk: "#0ea5e9" };
    if (s.indexOf("san lorenzo") !== -1) return { body: "#1e3a8a", trim: "#dc2626", gk: "#84cc16" };
    if (s.indexOf("central") !== -1) return { body: "#facc15", trim: "#1d4ed8", gk: "#f97316" };
    if (s.indexOf("newell") !== -1) return { body: "#dc2626", trim: "#0f172a", gk: "#06b6d4" };
    if (s.indexOf("velez") !== -1) return { body: "#f8fafc", trim: "#1d4ed8", gk: "#eab308" };
    if (s.indexOf("estudiantes") !== -1) return { body: "#dc2626", trim: "#f8fafc", gk: "#10b981" };
    if (s.indexOf("huracan") !== -1) return { body: "#f8fafc", trim: "#dc2626", gk: "#a855f7" };
    return alt
      ? { body: "#f59e0b", trim: "#0f172a", gk: "#38bdf8" }
      : { body: "#2563eb", trim: "#f8fafc", gk: "#10b981" };
  }

  function makeCrest(rec, bg) {
    if (rec && rec.escudo) {
      var wrap = document.createDocumentFragment();
      var img = document.createElement("img");
      img.className = "ep2d-crest";
      img.alt = rec.nombre;
      img.src = rec.escudo;
      var fb = el("span", "ep2d-crest-fb", initials(rec.nombre));
      fb.style.background = bg;
      fb.style.display = "none";
      img.onerror = function () {
        img.style.display = "none";
        fb.style.display = "inline-flex";
      };
      wrap.appendChild(img);
      wrap.appendChild(fb);
      return wrap;
    }
    var fbOnly = el("span", "ep2d-crest-fb", initials(rec ? rec.nombre : "?"));
    fbOnly.style.background = bg;
    return fbOnly;
  }

  function populateSelects() {
    var list = state.equiposList.length ? state.equiposList : ["Boca Juniors", "River Plate"];
    var curA = state.shootout ? state.shootout.aName : list[0];
    var curB = state.shootout ? state.shootout.bName : (list[1] || list[0]);
    [state.ui.selA, state.ui.selB].forEach(function (sel, idx) {
      if (!sel) return;
      while (sel.firstChild) sel.removeChild(sel.firstChild);
      for (var i = 0; i < list.length; i++) {
        var op = document.createElement("option");
        op.value = list[i];
        op.textContent = list[i];
        sel.appendChild(op);
      }
      var target = idx === 0 ? curA : curB;
      if (list.indexOf(target) !== -1) sel.value = target;
    });
  }

  function initShootoutState(aName, bName, flipFirst) {
    var aRec = getEquipoRec(aName) || fallbackRec(aName);
    var bRec = getEquipoRec(bName) || fallbackRec(bName);
    var probs = calcShootoutProb(aRec, bRec);
    var firstSide = flipFirst ? 1 : (Math.random() < 0.5 ? 0 : 1);
    return {
      aName: aRec.nombre,
      bName: bRec.nombre,
      aRec: aRec,
      bRec: bRec,
      aCol: teamColor(aRec.nombre, false),
      bCol: teamColor(bRec.nombre, true),
      probs: probs,
      firstSide: firstSide,
      nextSide: firstSide,
      kicks: [[], []], // 0: A, 1: B -> {outcome, label, kicker, keeper, round}
      goals: [0, 0],
      winner: -1,
      speed: state.shootout ? state.shootout.speed : 1,
      autoPlay: false,
      anim: null,
      lastResult: null,
      netShake: 0,
      postShake: 0,
      lastImpactX: 340,
      lastImpactY: 120
    };
  }

  function getWinner(so) {
    var ka = so.kicks[0].length, kb = so.kicks[1].length;
    var ga = so.goals[0], gb = so.goals[1];
    if (ka <= 5 && kb <= 5) {
      if (ga > gb + (5 - kb)) return 0;
      if (gb > ga + (5 - ka)) return 1;
      if (ka === 5 && kb === 5 && ga !== gb) return ga > gb ? 0 : 1;
      return -1;
    }
    if (ka === kb && ga !== gb) return ga > gb ? 0 : 1;
    return -1;
  }

  function kickerName(rec, idx) {
    var list = (rec && Array.isArray(rec.ejecutores)) ? rec.ejecutores : [];
    if (idx < list.length && list[idx] && list[idx].nombre) return list[idx].nombre;
    return "Ejecutor #" + (idx + 1);
  }

  function keeperName(rec) {
    if (rec && rec.arq && rec.arq.nombre) return rec.arq.nombre;
    return "Arquero";
  }

  function pickZoneCoords(zone) {
    // 0: low-L, 1: high-L, 2: center, 3: high-R, 4: low-R
    var jitterX = (Math.random() - 0.5) * 26;
    var jitterY = (Math.random() - 0.5) * 14;
    if (zone === 0) return { x: 214 + jitterX * 0.6, y: 158 + jitterY * 0.4, gkX: 222, gkY: 164, tilt: -1.16 };
    if (zone === 1) return { x: 218 + jitterX * 0.6, y: 92 + jitterY * 0.6, gkX: 230, gkY: 124, tilt: -0.84 };
    if (zone === 2) return { x: 340 + jitterX * 0.8, y: 118 + jitterY, gkX: 340, gkY: 160, tilt: 0 };
    if (zone === 3) return { x: 462 + jitterX * 0.6, y: 92 + jitterY * 0.6, gkX: 450, gkY: 124, tilt: 0.84 };
    return { x: 466 + jitterX * 0.6, y: 158 + jitterY * 0.4, gkX: 458, gkY: 164, tilt: 1.16 };
  }

  function generateKick(so) {
    var side = so.nextSide;
    var opp = 1 - side;
    var attRec = side === 0 ? so.aRec : so.bRec;
    var defRec = opp === 0 ? so.aRec : so.bRec;
    var rates = side === 0 ? so.probs.rAB : so.probs.rBA;
    var idx = so.kicks[side].length;

    var r = Math.random();
    var outcome = "goal";
    if (r < rates.pGoal) outcome = "goal";
    else if (r < rates.pGoal + rates.pSave) outcome = "save";
    else outcome = "miss";

    var shotZone = Math.floor(Math.random() * 5);
    var shotPt = pickZoneCoords(shotZone);
    var gkZone = shotZone;
    var missSub = "wide";

    if (outcome === "goal") {
      if (Math.random() < 0.82) {
        var others = [0, 1, 2, 3, 4].filter(function (z) { return z !== shotZone; });
        gkZone = others[Math.floor(Math.random() * others.length)];
      } else {
        gkZone = shotZone;
        if (shotZone === 0 || shotZone === 1) shotPt.x = 198 + Math.random() * 10;
        if (shotZone === 3 || shotZone === 4) shotPt.x = 472 + Math.random() * 10;
        if (shotZone === 1 || shotZone === 3) shotPt.y = 78 + Math.random() * 12;
      }
    } else if (outcome === "save") {
      gkZone = shotZone;
    } else {
      var othersM = [0, 1, 2, 3, 4].filter(function (z) { return z !== shotZone; });
      gkZone = othersM[Math.floor(Math.random() * othersM.length)];
      if (Math.random() < 0.5) {
        missSub = "post";
        var pChoice = Math.random();
        if (pChoice < 0.36) { shotPt.x = 180; shotPt.y = 84 + Math.random() * 76; }
        else if (pChoice < 0.72) { shotPt.x = 500; shotPt.y = 84 + Math.random() * 76; }
        else { shotPt.x = 205 + Math.random() * 270; shotPt.y = 64; }
      } else {
        missSub = Math.random() < 0.55 ? "wide" : "over";
        if (missSub === "over") {
          shotPt.x = 210 + Math.random() * 260;
          shotPt.y = 30 + Math.random() * 18;
        } else {
          shotPt.x = Math.random() < 0.5 ? (116 + Math.random() * 34) : (530 + Math.random() * 34);
          shotPt.y = 76 + Math.random() * 88;
        }
      }
    }

    var gkPt = pickZoneCoords(gkZone);
    var label = outcome === "goal" ? "?GOL!" : (outcome === "save" ? "?ATAJADO!" : (missSub === "post" ? "?PALO!" : "?AFUERA!"));
    var curve = (Math.random() - 0.5) * 34;

    return {
      side: side,
      round: idx + 1,
      outcome: outcome,
      missSub: missSub,
      label: label,
      kicker: kickerName(attRec, idx),
      keeper: keeperName(defRec),
      attCol: side === 0 ? so.aCol : so.bCol,
      defCol: opp === 0 ? so.aCol : so.bCol,
      tx: shotPt.x,
      ty: shotPt.y,
      gkTx: gkPt.gkX,
      gkTy: gkPt.gkY,
      gkTilt: gkPt.tilt,
      curve: curve,
      bounceVx: (outcome === "save" || missSub === "post") ? ((shotPt.x < 340 ? -1 : 1) * (95 + Math.random() * 75)) : 0,
      bounceVy: (outcome === "save" || missSub === "post") ? (80 + Math.random() * 55) : 0,
      t: 0,
      committed: false,
      sparks: []
    };
  }

  function spawnSparks(anim, x, y, color, count) {
    for (var i = 0; i < count; i++) {
      var ang = Math.random() * Math.PI * 2;
      var spd = 35 + Math.random() * 120;
      anim.sparks.push({
        x: x, y: y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 20,
        life: 0.45 + Math.random() * 0.35,
        age: 0,
        col: color
      });
    }
  }

  function commitKick(so, anim) {
    if (anim.committed) return;
    anim.committed = true;
    so.kicks[anim.side].push({
      outcome: anim.outcome,
      label: anim.label,
      kicker: anim.kicker,
      keeper: anim.keeper,
      round: anim.round
    });
    if (anim.outcome === "goal") {
      so.goals[anim.side] += 1;
      so.netShake = 1.0;
      so.lastImpactX = anim.tx;
      so.lastImpactY = anim.ty;
      spawnSparks(anim, anim.tx, anim.ty, "#4ade80", 18);
    } else if (anim.outcome === "save") {
      spawnSparks(anim, anim.tx, anim.ty, "#fbbf24", 12);
    } else if (anim.missSub === "post") {
      so.postShake = 1.0;
      spawnSparks(anim, anim.tx, anim.ty, "#f8fafc", 14);
    }
    so.lastResult = { label: anim.label, outcome: anim.outcome, team: anim.side === 0 ? so.aName : so.bName };
    so.nextSide = 1 - anim.side;
    so.winner = getWinner(so);
    updateModalUi();
  }

  function updateModalUi() {
    var so = state.shootout;
    if (!so || !state.ui.scoreNum) return;

    state.ui.scoreNum.textContent = so.goals[0] + " - " + so.goals[1];
    var isSd = so.kicks[0].length >= 5 && so.kicks[1].length >= 5 && so.winner === -1;
    if (so.winner !== -1) {
      state.ui.badge.textContent = "FINAL";
      state.ui.badge.className = "ep2d-badge";
      state.ui.scoreSub.textContent = "Gana " + (so.winner === 0 ? so.aName : so.bName);
    } else if (isSd) {
      state.ui.badge.textContent = "MUERTE S?BITA";
      state.ui.badge.className = "ep2d-badge ep2d-badge-sd";
      state.ui.scoreSub.textContent = "Ronda " + (so.kicks[so.nextSide].length + 1);
    } else {
      state.ui.badge.textContent = "ELIMINATORIA";
      state.ui.badge.className = "ep2d-badge";
      state.ui.scoreSub.textContent = "Ronda " + (so.kicks[so.nextSide].length + 1) + " / 5";
    }

    // Team headers & dots
    [0, 1].forEach(function (side) {
      var nm = side === 0 ? so.aName : so.bName;
      var rec = side === 0 ? so.aRec : so.bRec;
      var col = side === 0 ? so.aCol.body : so.bCol.body;
      var head = state.ui.teamHeads[side];
      while (head.firstChild) head.removeChild(head.firstChild);
      head.appendChild(makeCrest(rec, col === "#f8fafc" ? "#334155" : col));
      head.appendChild(el("span", "ep2d-tname", nm));

      var dots = state.ui.teamDots[side];
      while (dots.firstChild) dots.removeChild(dots.firstChild);
      var totalSlots = Math.max(5, so.kicks[0].length, so.kicks[1].length);
      for (var i = 0; i < totalSlots; i++) {
        var k = so.kicks[side][i];
        var d = el("span", "ep2d-dot");
        if (k) {
          if (k.outcome === "goal") { d.classList.add("g"); d.textContent = "?"; }
          else if (k.outcome === "save") { d.classList.add("s"); d.textContent = "A"; }
          else { d.classList.add("m"); d.textContent = "?"; }
        }
        dots.appendChild(d);
      }
    });

    // Probabilidades calibradas
    var pA = (so.probs.pA * 100).toFixed(1);
    var pB = ((1 - so.probs.pA) * 100).toFixed(1);
    var kA = (so.probs.rAB.pGoal * 100).toFixed(1);
    var kB = (so.probs.rBA.pGoal * 100).toFixed(1);
    while (state.ui.prob.firstChild) state.ui.prob.removeChild(state.ui.prob.firstChild);
    state.ui.prob.appendChild(el("span", "", "Prob. previa tanda: "));
    state.ui.prob.appendChild(el("strong", "", so.aName + " " + pA + "%"));
    state.ui.prob.appendChild(el("span", "", " - "));
    state.ui.prob.appendChild(el("strong", "", pB + "% " + so.bName));
    state.ui.prob.appendChild(el("span", "", "  |  por penal: " + kA + "% vs " + kB + "%"));

    // Turn bar
    while (state.ui.turn.firstChild) state.ui.turn.removeChild(state.ui.turn.firstChild);
    if (so.winner !== -1) {
      var wNm = so.winner === 0 ? so.aName : so.bName;
      state.ui.turn.appendChild(el("strong", "", "?? ?Gan? " + wNm + " " + so.goals[0] + "-" + so.goals[1] + " en penales!"));
      state.ui.turn.appendChild(el("span", "", "Total: " + Math.max(so.kicks[0].length, so.kicks[1].length) + " rondas"));
    } else {
      var attSide = so.nextSide;
      var defSide = 1 - attSide;
      var attRec = attSide === 0 ? so.aRec : so.bRec;
      var defRec = defSide === 0 ? so.aRec : so.bRec;
      var l1 = el("span");
      l1.appendChild(el("span", "", "Patea: "));
      l1.appendChild(el("strong", "", kickerName(attRec, so.kicks[attSide].length) + " (" + attRec.nombre + ")"));
      var l2 = el("span");
      l2.appendChild(el("span", "", "Ataja: "));
      l2.appendChild(el("strong", "", keeperName(defRec)));
      state.ui.turn.appendChild(l1);
      state.ui.turn.appendChild(l2);
    }

    // Buttons state
    var busy = !!(so.anim && so.anim.t < 1.12);
    state.ui.btnKick.disabled = (so.winner !== -1) || busy;
    state.ui.btnAuto.disabled = (so.winner !== -1);
    state.ui.btnAuto.textContent = so.autoPlay ? "Pausar auto" : "Auto-tanda";
    state.ui.btnSpeed.textContent = "Velocidad: " + so.speed + "x";

    // Log
    while (state.ui.log.firstChild) state.ui.log.removeChild(state.ui.log.firstChild);
    var maxR = Math.max(so.kicks[0].length, so.kicks[1].length);
    if (maxR === 0) {
      var firstNm = so.firstSide === 0 ? so.aName : so.bName;
      state.ui.log.appendChild(el("div", "", "Sorteo: patea primero " + firstNm + ". Toc? \"Patear penal\" o \"Auto-tanda\"."));
    } else {
      for (var r = maxR - 1; r >= 0; r--) {
        var row = el("div", "ep2d-log-row");
        var ka = so.kicks[0][r], kb = so.kicks[1][r];
        var tA = ka ? (ka.kicker + ": " + ka.label) : "?";
        var tB = kb ? (kb.kicker + ": " + kb.label) : "?";
        row.appendChild(el("span", "", "R" + (r + 1) + " ? " + tA));
        row.appendChild(el("span", "", tB));
        state.ui.log.appendChild(row);
      }
    }
  }

  function scheduleAutoIfNeeded() {
    clearTimeout(state.autoTimer);
    var so = state.shootout;
    if (!so || !so.autoPlay || so.winner !== -1) {
      if (so && so.winner !== -1) {
        so.autoPlay = false;
        updateModalUi();
      }
      return;
    }
    if (!so.anim) {
      state.autoTimer = setTimeout(function () {
        if (state.shootout && state.shootout.autoPlay && state.shootout.winner === -1 && !state.shootout.anim) {
          triggerNextKick();
        }
      }, Math.round(350 / so.speed));
    }
  }

  function triggerNextKick() {
    var so = state.shootout;
    if (!so || so.winner !== -1) return;
    if (so.anim && so.anim.t < 1.12) return;
    so.anim = generateKick(so);
    updateModalUi();
  }

  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
  function easeInOutQuad(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

  function drawScene(dt) {
    var ctx = state.ctx;
    var so = state.shootout;
    if (!ctx || !so) return;

    var W = 680, H = 410;
    so.netShake = Math.max(0, so.netShake - dt * 2.2);
    so.postShake = Math.max(0, so.postShake - dt * 4.5);

    var sx = so.postShake > 0 ? Math.sin(so.postShake * 45) * 4 * so.postShake : 0;
    var sy = so.postShake > 0 ? Math.cos(so.postShake * 38) * 2.5 * so.postShake : 0;

    ctx.save();
    ctx.translate(sx, sy);

    // Stadium dark night sky & stands
    var sky = ctx.createLinearGradient(0, 0, 0, 148);
    sky.addColorStop(0, "#020617");
    sky.addColorStop(0.55, "#0f172a");
    sky.addColorStop(1, "#1e293b");
    ctx.fillStyle = sky;
    ctx.fillRect(-10, -10, W + 20, 165);

    // Subtle crowd bokeh dots
    ctx.fillStyle = "rgba(226,232,240,0.09)";
    for (var cx = 18; cx < W; cx += 22) {
      for (var cy = 22; cy < 118; cy += 18) {
        if (((cx * 13 + cy * 7) % 11) > 4) {
          ctx.fillRect(cx + ((cy * 3) % 7), cy, 4, 4);
        }
      }
    }

    // Floodlight glow beams
    var lgL = ctx.createRadialGradient(90, 0, 8, 90, 0, 260);
    lgL.addColorStop(0, "rgba(255,255,255,0.16)");
    lgL.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = lgL;
    ctx.fillRect(0, 0, W, 240);
    var lgR = ctx.createRadialGradient(590, 0, 8, 590, 0, 260);
    lgR.addColorStop(0, "rgba(255,255,255,0.16)");
    lgR.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = lgR;
    ctx.fillRect(0, 0, W, 240);

    // Advertising board strip
    ctx.fillStyle = "#0b1120";
    ctx.fillRect(0, 118, W, 18);
    ctx.fillStyle = "rgba(34,197,94,0.28)";
    ctx.fillRect(0, 134, W, 2);

    // Pitch mowed stripes
    var bands = [
      { y1: 136, y2: 178, col: "#14532d" },
      { y1: 178, y2: 222, col: "#166534" },
      { y1: 222, y2: 270, col: "#15803d" },
      { y1: 270, y2: 326, col: "#166534" },
      { y1: 326, y2: 420, col: "#14532d" }
    ];
    for (var bi = 0; bi < bands.length; bi++) {
      ctx.fillStyle = bands[bi].col;
      ctx.fillRect(-10, bands[bi].y1, W + 20, bands[bi].y2 - bands[bi].y1);
    }

    // Penalty box chalk lines
    ctx.strokeStyle = "rgba(248,250,252,0.78)";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, 178); ctx.lineTo(W, 178); // goal line
    ctx.moveTo(74, 178); ctx.lineTo(20, 382); ctx.lineTo(660, 382); ctx.lineTo(606, 178); // 18-yard
    ctx.moveTo(156, 178); ctx.lineTo(132, 232); ctx.lineTo(548, 232); ctx.lineTo(524, 178); // 6-yard
    ctx.stroke();

    // Penalty arc
    ctx.beginPath();
    ctx.ellipse(340, 382, 82, 26, 0, 0, Math.PI, false);
    ctx.stroke();

    // Penalty spot
    ctx.fillStyle = "#f8fafc";
    ctx.beginPath();
    ctx.ellipse(340, 326, 6.5, 3, 0, 0, Math.PI * 2);
    ctx.fill();

    // Goal interior shadow
    ctx.fillStyle = "rgba(2,6,23,0.42)";
    ctx.beginPath();
    ctx.moveTo(180, 64); ctx.lineTo(500, 64); ctx.lineTo(476, 84); ctx.lineTo(204, 84); ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(180, 178); ctx.lineTo(204, 152); ctx.lineTo(476, 152); ctx.lineTo(500, 178); ctx.closePath();
    ctx.fill();

    // Net mesh (ripples on goal)
    var ripple = so.netShake;
    ctx.strokeStyle = "rgba(226,232,240,0.34)";
    ctx.lineWidth = 1;
    var nx, ny, disp;
    for (nx = 204; nx <= 476; nx += 17) {
      ctx.beginPath();
      for (ny = 84; ny <= 154; ny += 10) {
        disp = 0;
        if (ripple > 0.01) {
          var dist = Math.hypot(nx - so.lastImpactX, ny - so.lastImpactY);
          disp = Math.sin(ripple * 22 - dist * 0.08) * Math.max(0, 1 - dist / 140) * 9 * ripple;
        }
        if (ny === 84) ctx.moveTo(nx + disp * 0.6, ny);
        else ctx.lineTo(nx + disp * 0.6, ny + disp * 0.3);
      }
      ctx.stroke();
    }
    for (ny = 84; ny <= 152; ny += 11) {
      ctx.beginPath();
      for (nx = 204; nx <= 476; nx += 18) {
        disp = 0;
        if (ripple > 0.01) {
          var d2 = Math.hypot(nx - so.lastImpactX, ny - so.lastImpactY);
          disp = Math.sin(ripple * 22 - d2 * 0.08) * Math.max(0, 1 - d2 / 140) * 9 * ripple;
        }
        if (nx === 204) ctx.moveTo(nx, ny + disp * 0.35);
        else ctx.lineTo(nx + disp * 0.4, ny + disp * 0.35);
      }
      ctx.stroke();
    }

    // Back stanchions
    ctx.strokeStyle = "rgba(226,232,240,0.52)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(180, 64); ctx.lineTo(204, 84); ctx.lineTo(204, 152); ctx.lineTo(180, 178);
    ctx.moveTo(500, 64); ctx.lineTo(476, 84); ctx.lineTo(476, 152); ctx.lineTo(500, 178);
    ctx.moveTo(204, 84); ctx.lineTo(476, 84);
    ctx.moveTo(204, 152); ctx.lineTo(476, 152);
    ctx.stroke();

    // Advance animation
    var anim = so.anim;
    var nowSec = Date.now() / 1000;
    var gkX = 340 + Math.sin(nowSec * 3.8) * 14;
    var gkY = 172 - Math.abs(Math.sin(nowSec * 7.6)) * 3;
    var gkTilt = 0;
    var defCol = (so.nextSide === 0 ? so.bCol : so.aCol);
    var attCol = (so.nextSide === 0 ? so.aCol : so.bCol);

    var kickX = 328, kickY = 368, kickStride = 0;
    var ballX = 340, ballY = 326, ballR = 9.6, ballShY = 330, ballVisible = true;
    var overlayBadge = null;

    if (anim) {
      anim.t += dt * so.speed;
      defCol = anim.defCol;
      attCol = anim.attCol;

      if (anim.t < 0.42) {
        // Run-up phase
        var u = easeInOutQuad(anim.t / 0.42);
        kickX = 322 + (332 - 322) * u;
        kickY = 392 + (332 - 392) * u;
        kickStride = Math.sin(u * Math.PI * 3) * 6;
        gkX = 340 + Math.sin(nowSec * 6.5) * 12 * (1 - u);
        gkY = 172;
      } else if (anim.t < 0.98) {
        // Ball in flight + keeper diving
        var f = (anim.t - 0.42) / 0.56;
        var fe = easeOutCubic(f);
        kickX = 332 + (336 - 332) * Math.min(1, f * 2);
        kickY = 330 - Math.min(1, f * 2) * 4;
        kickStride = 9 * Math.max(0, 1 - f * 2.5);

        // Keeper dive
        var ke = easeOutCubic(Math.min(1, f * 1.12));
        gkX = 340 + (anim.gkTx - 340) * ke;
        gkY = 172 + (anim.gkTy - 172) * ke;
        gkTilt = anim.gkTilt * ke;

        // Ball curve trajectory
        var ctrlX = (340 + anim.tx) * 0.5 + anim.curve;
        var ctrlY = Math.min(326, anim.ty) - 22;
        ballX = (1 - fe) * (1 - fe) * 340 + 2 * (1 - fe) * fe * ctrlX + fe * fe * anim.tx;
        ballY = (1 - fe) * (1 - fe) * 326 + 2 * (1 - fe) * fe * ctrlY + fe * fe * anim.ty;
        ballShY = 330 + (176 - 330) * fe;
        ballR = 9.6 + (5.2 - 9.6) * fe;
      } else {
        // Post-impact phase
        commitKick(so, anim);
        var p = anim.t - 0.98;
        kickX = 336; kickY = 326;
        gkX = anim.gkTx;
        gkY = anim.gkTy + Math.min(16, p * 34) * (Math.abs(anim.gkTilt) > 0.3 ? 1 : 0);
        gkTilt = anim.gkTilt;

        if (anim.outcome === "goal") {
          ballX = anim.tx + Math.sin(p * 12) * 2 * Math.max(0, 1 - p * 2);
          ballY = Math.min(158, anim.ty + p * p * 165);
          ballShY = 160;
          ballR = 5.0;
        } else if (anim.outcome === "save" || anim.missSub === "post") {
          ballX = anim.tx + anim.bounceVx * p;
          ballY = anim.ty + anim.bounceVy * p + 60 * p * p;
          ballShY = Math.min(260, 176 + anim.bounceVy * p * 0.8);
          ballR = 5.2 + Math.min(2.2, p * 2.5);
        } else {
          ballX = anim.tx + (anim.tx - 340) * p * 0.25;
          ballY = anim.ty - 14 * p;
          ballVisible = p < 0.35;
          ballShY = 152;
          ballR = 4.2;
        }

        overlayBadge = {
          text: anim.label,
          color: anim.outcome === "goal" ? "#22c55e" : (anim.outcome === "save" ? "#f59e0b" : "#ef4444"),
          alpha: Math.min(1, p * 6)
        };

        if (p >= 0.95) {
          so.anim = null;
          updateModalUi();
          scheduleAutoIfNeeded();
        }
      }
    }

    // Draw goalkeeper (behind front goalposts)
    ctx.save();
    ctx.translate(gkX, gkY - 22);
    ctx.rotate(gkTilt);
    // Shadow
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    ctx.beginPath();
    ctx.ellipse(0, 26, 16, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    // Legs
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-5, 8); ctx.lineTo(-8, 24);
    ctx.moveTo(5, 8); ctx.lineTo(8, 24);
    ctx.stroke();
    // Torso
    ctx.fillStyle = defCol.gk;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(-11, -12, 22, 23, 6) : ctx.rect(-11, -12, 22, 23);
    ctx.fill();
    // Arms + white gloves
    ctx.strokeStyle = defCol.gk;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-10, -8); ctx.lineTo(-24, -14);
    ctx.moveTo(10, -8); ctx.lineTo(24, -14);
    ctx.stroke();
    ctx.fillStyle = "#f8fafc";
    ctx.beginPath();
    ctx.arc(-25, -14, 4.2, 0, Math.PI * 2);
    ctx.arc(25, -14, 4.2, 0, Math.PI * 2);
    ctx.fill();
    // Head
    ctx.fillStyle = "#f1c27d";
    ctx.beginPath();
    ctx.arc(0, -19, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Draw ball (behind front posts when inside net/past line)
    if (ballVisible && ballY <= 178) {
      drawBall(ctx, ballX, ballY, ballShY, ballR);
    }

    // Front Goal frame (posts + crossbar)
    ctx.strokeStyle = "#f8fafc";
    ctx.lineWidth = 6;
    ctx.lineJoin = "miter";
    ctx.beginPath();
    ctx.moveTo(180, 179); ctx.lineTo(180, 64); ctx.lineTo(500, 64); ctx.lineTo(500, 179);
    ctx.stroke();

    // Draw ball (in front of goalposts before reaching goal plane)
    if (ballVisible && ballY > 178) {
      drawBall(ctx, ballX, ballY, ballShY, ballR);
    }

    // Sparks
    if (anim && anim.sparks.length) {
      for (var si = anim.sparks.length - 1; si >= 0; si--) {
        var sp = anim.sparks[si];
        sp.age += dt;
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.vy += 200 * dt;
        if (sp.age >= sp.life) {
          anim.sparks.splice(si, 1);
          continue;
        }
        ctx.globalAlpha = 1 - sp.age / sp.life;
        ctx.fillStyle = sp.col;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    // Draw kicker (foreground, from behind)
    ctx.save();
    ctx.translate(kickX, kickY);
    ctx.fillStyle = "rgba(0,0,0,0.34)";
    ctx.beginPath();
    ctx.ellipse(2, 22, 14, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    // Legs
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 7;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-5, 4); ctx.lineTo(-7, 20 - kickStride * 0.6);
    ctx.moveTo(6, 4); ctx.lineTo(9, 20 + kickStride * 0.8);
    ctx.stroke();
    // Jersey (back view)
    ctx.fillStyle = attCol.body;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(-13, -24, 26, 30, 8) : ctx.rect(-13, -24, 26, 30);
    ctx.fill();
    // Trim stripe
    ctx.fillStyle = attCol.trim;
    ctx.fillRect(-13, -12, 26, 6);
    // Head
    ctx.fillStyle = "#1e293b";
    ctx.beginPath();
    ctx.arc(0, -32, 8.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Outcome flash badge
    var badgeInfo = overlayBadge || (so.lastResult && so.winner === -1 ? {
      text: so.lastResult.label,
      color: so.lastResult.outcome === "goal" ? "#22c55e" : (so.lastResult.outcome === "save" ? "#f59e0b" : "#ef4444"),
      alpha: 0.92
    } : null);

    if (so.winner !== -1) {
      ctx.save();
      ctx.fillStyle = "rgba(2,6,23,0.72)";
      ctx.fillRect(0, 178, W, 86);
      ctx.fillStyle = "#facc15";
      ctx.font = "900 28px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("?? " + (so.winner === 0 ? so.aName : so.bName).toUpperCase(), W / 2, 218);
      ctx.fillStyle = "#f8fafc";
      ctx.font = "700 17px system-ui, -apple-system, sans-serif";
      ctx.fillText("GAN? POR PENALES  " + so.goals[0] + " - " + so.goals[1], W / 2, 248);
      ctx.restore();
    } else if (badgeInfo) {
      ctx.save();
      ctx.globalAlpha = badgeInfo.alpha;
      ctx.fillStyle = "rgba(2,6,23,0.82)";
      ctx.strokeStyle = badgeInfo.color;
      ctx.lineWidth = 2.5;
      var bw = 188, bh = 44, bx = (W - bw) / 2, by = 198;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(bx, by, bw, bh, 12) : ctx.rect(bx, by, bw, bh);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = badgeInfo.color;
      ctx.font = "900 22px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(badgeInfo.text, W / 2, by + bh / 2 + 1);
      ctx.restore();
    }

    ctx.restore();
  }

  function drawBall(ctx, x, y, shY, r) {
    // Ground shadow
    ctx.fillStyle = "rgba(0,0,0,0.34)";
    ctx.beginPath();
    ctx.ellipse(x, shY, r * 0.95, r * 0.36, 0, 0, Math.PI * 2);
    ctx.fill();

    // Sphere
    var grd = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.15, x, y, r);
    grd.addColorStop(0, "#ffffff");
    grd.addColorStop(1, "#cbd5e1");
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Subtle pentagon seams
    ctx.fillStyle = "#1e293b";
    ctx.beginPath();
    ctx.arc(x + r * 0.12, y - r * 0.08, r * 0.28, 0, Math.PI * 2);
    ctx.fill();
  }

  function startLoop() {
    cancelAnimationFrame(state.rafId);
    var prev = performance.now();
    function frame(now) {
      var dt = Math.min(0.05, Math.max(0.001, (now - prev) / 1000));
      prev = now;
      if (document.getElementById(MODAL_ID)) {
        drawScene(dt);
        state.rafId = requestAnimationFrame(frame);
      }
    }
    state.rafId = requestAnimationFrame(frame);
  }

  function closeModal() {
    clearTimeout(state.autoTimer);
    cancelAnimationFrame(state.rafId);
    var m = document.getElementById(MODAL_ID);
    if (m && m.parentElement) m.parentElement.removeChild(m);
    state.shootout = null;
    state.canvas = null;
    state.ctx = null;
    state.ui = {};
  }

  function openShootout(aName, bName, autoStart) {
    closeModal();
    injectStyles();

    var backdrop = el("div", "ep2d-backdrop");
    backdrop.id = MODAL_ID;
    backdrop.addEventListener("click", function (e) {
      if (e.target === backdrop) closeModal();
    });

    var modal = el("div", "ep2d-modal");
    backdrop.appendChild(modal);

    // Header
    var top = el("div", "ep2d-top");
    var titleWrap = el("div", "ep2d-title");
    titleWrap.appendChild(el("span", "", "? Tanda de Penales 2D"));
    var badge = el("span", "ep2d-badge", "ELIMINATORIA");
    titleWrap.appendChild(badge);
    var btnClose = el("button", "ep2d-btn", "Cerrar ?");
    btnClose.type = "button";
    btnClose.addEventListener("click", closeModal);
    top.appendChild(titleWrap);
    top.appendChild(btnClose);
    modal.appendChild(top);

    // Team pickers
    var pickers = el("div", "ep2d-pickers");
    var selA = document.createElement("select");
    var selB = document.createElement("select");
    var btnApply = el("button", "ep2d-btn", "Cambiar cruce");
    btnApply.type = "button";
    btnApply.addEventListener("click", function () {
      if (selA.value === selB.value) return;
      clearTimeout(state.autoTimer);
      state.shootout = initShootoutState(selA.value, selB.value, false);
      updateModalUi();
    });
    pickers.appendChild(selA);
    pickers.appendChild(el("span", "", "vs"));
    pickers.appendChild(selB);
    pickers.appendChild(btnApply);
    modal.appendChild(pickers);

    // Scoreboard
    var board = el("div", "ep2d-board");
    var tL = el("div", "ep2d-team");
    var hL = el("div", "ep2d-team-head");
    var dL = el("div", "ep2d-dots");
    tL.appendChild(hL); tL.appendChild(dL);

    var sc = el("div", "ep2d-score");
    var scNum = el("div", "ep2d-score-num", "0 - 0");
    var scSub = el("div", "ep2d-score-sub", "Ronda 1 / 5");
    sc.appendChild(scNum); sc.appendChild(scSub);

    var tR = el("div", "ep2d-team right");
    var hR = el("div", "ep2d-team-head");
    var dR = el("div", "ep2d-dots");
    tR.appendChild(hR); tR.appendChild(dR);

    board.appendChild(tL); board.appendChild(sc); board.appendChild(tR);
    modal.appendChild(board);

    var probLine = el("div", "ep2d-prob");
    modal.appendChild(probLine);

    // Canvas
    var wrap = el("div", "ep2d-stage-wrap");
    var canvas = document.createElement("canvas");
    canvas.className = "ep2d-canvas";
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = 680 * dpr;
    canvas.height = 410 * dpr;
    var ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    wrap.appendChild(canvas);
    modal.appendChild(wrap);

    // Turn line
    var turn = el("div", "ep2d-turn");
    modal.appendChild(turn);

    // Controls
    var ctrls = el("div", "ep2d-controls");
    var gL = el("div", "ep2d-ctrl-grp");
    var btnKick = el("button", "ep2d-btn ep2d-btn-primary", "Patear penal");
    btnKick.type = "button";
    btnKick.addEventListener("click", triggerNextKick);

    var btnAuto = el("button", "ep2d-btn", "Auto-tanda");
    btnAuto.type = "button";
    btnAuto.addEventListener("click", function () {
      var so = state.shootout;
      if (!so || so.winner !== -1) return;
      so.autoPlay = !so.autoPlay;
      updateModalUi();
      scheduleAutoIfNeeded();
    });

    var btnSpeed = el("button", "ep2d-btn", "Velocidad: 1x");
    btnSpeed.type = "button";
    btnSpeed.addEventListener("click", function () {
      if (!state.shootout) return;
      state.shootout.speed = state.shootout.speed === 1 ? 2 : 1;
      updateModalUi();
    });
    gL.appendChild(btnKick); gL.appendChild(btnAuto); gL.appendChild(btnSpeed);

    var gR = el("div", "ep2d-ctrl-grp");
    var btnFlip = el("button", "ep2d-btn", "Invertir orden");
    btnFlip.type = "button";
    btnFlip.addEventListener("click", function () {
      if (!state.shootout) return;
      clearTimeout(state.autoTimer);
      var fNext = 1 - state.shootout.firstSide;
      state.shootout = initShootoutState(state.shootout.aName, state.shootout.bName, fNext === 1);
      updateModalUi();
    });

    var btnReset = el("button", "ep2d-btn", "Nueva tanda");
    btnReset.type = "button";
    btnReset.addEventListener("click", function () {
      if (!state.shootout) return;
      clearTimeout(state.autoTimer);
      state.shootout = initShootoutState(state.shootout.aName, state.shootout.bName, false);
      updateModalUi();
    });
    gR.appendChild(btnFlip); gR.appendChild(btnReset);

    ctrls.appendChild(gL); ctrls.appendChild(gR);
    modal.appendChild(ctrls);

    // Log
    var log = el("div", "ep2d-log");
    modal.appendChild(log);

    // Footnote
    var foot = el(
      "div",
      "ep2d-foot",
      state.data
        ? "Probabilidades calibradas con web/penales.json (tasa base de tanda: " + (state.liga.pGol * 100).toFixed(1) + "% ? Empirical Bayes)"
        : "Usando tasa base de tanda CONMEBOL (70.7%) ? carg? web/penales.json para perfiles por club."
    );
    modal.appendChild(foot);

    document.body.appendChild(backdrop);

    state.canvas = canvas;
    state.ctx = ctx;
    state.ui = {
      badge: badge, selA: selA, selB: selB,
      teamHeads: [hL, hR], teamDots: [dL, dR],
      scoreNum: scNum, scoreSub: scSub,
      prob: probLine, turn: turn,
      btnKick: btnKick, btnAuto: btnAuto, btnSpeed: btnSpeed,
      log: log
    };

    state.shootout = initShootoutState(aName, bName, false);
    populateSelects();
    updateModalUi();
    startLoop();

    if (autoStart) {
      state.shootout.autoPlay = true;
      updateModalUi();
      scheduleAutoIfNeeded();
    }
  }

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && document.getElementById(MODAL_ID)) closeModal();
  });

  // API p?blica para enganchar desde cualquier simulador con 1 l?nea
  window.abrirTandaPenales2D = function (localNombre, visitaNombre, autoStart) {
    openShootout(localNombre || "Boca Juniors", visitaNombre || "River Plate", autoStart !== false);
  };

  function init() {
    loadPenalesJson().then(function () {
      buildControlBar();
    });
    buildControlBar();

    // Si el simulador se monta m?s tarde (ej. en pesta?as SPA)
    var obs = new MutationObserver(function () {
      if (!document.getElementById(BAR_ID)) buildControlBar();
      else {
        var existing = document.getElementById(BAR_ID);
        if (existing.classList.contains("ep2d-bar-floating")) {
          var c = findSimCanvas();
          if (c && c.parentElement) {
            existing.parentElement.removeChild(existing);
            buildControlBar();
          }
        }
      }
      checkAutoTrigger();
    });
    obs.observe(document.body, { childList: true, subtree: true, characterData: true });
    setInterval(checkAutoTrigger, 1200);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
