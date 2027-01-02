(function () {
  "use strict";

  var STORE_MODE = "pc2d_match_mode";
  var OLD_STORE = "pc2d_elim_on";
  var STYLE_ID = "pc2d-styles";
  var BAR_ID = "pc2d-bar";
  var LAYER_ID = "pc2d-layer";

  var st = {
    data: null,
    equiposList: [],
    equiposByNorm: {},
    liga: { c0: 0.751, pMiss: 0.058, pSave: 0.249, pGol: 0.707 },
    mode: "liga",
    simCanvas: null,
    simContainer: null,
    bar: null,
    layer: null,
    canvas: null,
    ctx: null,
    hud: null,
    phase: "idle", // "idle" | "et" | "shootout"
    speed: 1,
    paused: false,
    et: null,
    so: null,
    rafId: 0,
    mountedAt: Date.now(),
    wasFinishedAtMount: false,
    lastAutoSig: "",
    notFinalStreak: 0,
    pitchCols: { light: "#1e7a43", dark: "#196a3a" }
  };

  try {
    var savedMode = localStorage.getItem(STORE_MODE);
    if (savedMode === "liga" || savedMode === "eliminatoria") {
      st.mode = savedMode;
    } else if (localStorage.getItem(OLD_STORE) === "1") {
      st.mode = "eliminatoria";
    }
  } catch (e) {}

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

  function fromOdds(o) { return o / (1 + Math.max(1e-6, o)); }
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
    var pA = clamp(pa, 0.01, 0.99), pB = clamp(pb, 0.01, 0.99);
    var dA = [], dB = [], i, j;
    for (i = 0; i <= 5; i++) {
      dA.push(comb(5, i) * Math.pow(pA, i) * Math.pow(1 - pA, 5 - i));
      dB.push(comb(5, i) * Math.pow(pB, i) * Math.pow(1 - pB, 5 - i));
    }
    var pW = 0, pT = 0;
    for (i = 0; i <= 5; i++) {
      pT += dA[i] * dB[i];
      for (j = 0; j < i; j++) pW += dA[i] * dB[j];
    }
    var den = pA * (1 - pB) + (1 - pA) * pB;
    return pW + pT * (den > 1e-12 ? (pA * (1 - pB)) / den : 0.5);
  }

  function getEquipoRec(name) {
    if (!name) return null;
    if (st.data && st.data.equipos && st.data.equipos[name]) return st.data.equipos[name];
    var n = norm(name);
    if (!n) return null;
    if (st.equiposByNorm[n]) return st.equiposByNorm[n];
    var ks = Object.keys(st.equiposByNorm);
    for (var i = 0; i < ks.length; i++) {
      if (ks[i].indexOf(n) !== -1 || n.indexOf(ks[i]) !== -1) return st.equiposByNorm[ks[i]];
    }
    return null;
  }

  function fallbackRec(name) {
    return {
      nombre: name || "Equipo",
      escudo: "",
      arq: null,
      conv_sot_est: st.liga.c0,
      miss_est: st.liga.pMiss,
      save_sot_est: st.liga.pSave,
      hist_logodds: 0,
      ejecutores: []
    };
  }

  function calcKickRates(aRec, bRec) {
    var qA = isFinite(Number(aRec.conv_sot_est)) ? Number(aRec.conv_sot_est) : st.liga.c0;
    var mA = isFinite(Number(aRec.miss_est)) ? Number(aRec.miss_est) : st.liga.pMiss;
    var sB = isFinite(Number(bRec.save_sot_est)) ? Number(bRec.save_sot_est) : st.liga.pSave;
    var cAB = fromOdds((odds(qA) * odds(1 - sB)) / odds(st.liga.c0));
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
    return { pA: sigmoid(logit(pDp) + dH), rAB: rAB, rBA: rBA };
  }

  function loadPenalesJson() {
    return fetch("./penales.json?t=" + Math.floor(Date.now() / 60000), { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (json) {
        if (!json || !json.equipos) return;
        st.data = json;
        var m = json.meta || {};
        var pSave = Number(m.p_save_sot_liga);
        var pMiss = Number(m.p_miss_liga);
        var pGol = Number(m.p_gol_liga);
        if (isFinite(pSave) && pSave > 0.01 && pSave < 0.7) st.liga.pSave = pSave;
        if (isFinite(pMiss) && pMiss >= 0 && pMiss < 0.4) st.liga.pMiss = pMiss;
        if (isFinite(pGol) && pGol > 0.4 && pGol < 0.95) st.liga.pGol = pGol;
        st.liga.c0 = clamp(1 - st.liga.pSave, 0.55, 0.92);
        st.equiposList = Object.keys(json.equipos).sort(function (a, b) {
          return a.localeCompare(b, "es");
        });
        st.equiposByNorm = {};
        for (var i = 0; i < st.equiposList.length; i++) {
          st.equiposByNorm[norm(st.equiposList[i])] = json.equipos[st.equiposList[i]];
        }
      })
      .catch(function () {});
  }

  function hexLum(hex) {
    var h = String(hex || "#000000").replace("#", "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var r = parseInt(h.slice(0, 2), 16) || 0;
    var g = parseInt(h.slice(2, 4), 16) || 0;
    var b = parseInt(h.slice(4, 6), 16) || 0;
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  }

  function colorDist(h1, h2) {
    function rgb(h) {
      var x = String(h || "#000000").replace("#", "");
      if (x.length === 3) x = x[0] + x[0] + x[1] + x[1] + x[2] + x[2];
      return [parseInt(x.slice(0, 2), 16) || 0, parseInt(x.slice(2, 4), 16) || 0, parseInt(x.slice(4, 6), 16) || 0];
    }
    var a = rgb(h1), b = rgb(h2);
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  }

  function teamColor(nm, alt) {
    var s = norm(nm);
    if (s.indexOf("boca") !== -1) return { body: "#0033a0", trim: "#f5c518", gk: "#14b8a6", tag: "BOC" };
    if (s.indexOf("river") !== -1) return { body: "#f8fafc", trim: "#dc2626", gk: "#10b981", tag: "RIV" };
    if (s.indexOf("racing") !== -1) return { body: "#5bb5e8", trim: "#f8fafc", gk: "#f59e0b", tag: "RAC" };
    if (s.indexOf("independiente") !== -1 && s.indexOf("rivadavia") === -1) return { body: "#dc2626", trim: "#f8fafc", gk: "#0ea5e9", tag: "IND" };
    if (s.indexOf("rivadavia") !== -1) return { body: "#1d4ed8", trim: "#f8fafc", gk: "#f59e0b", tag: "CSIR" };
    if (s.indexOf("san lorenzo") !== -1) return { body: "#1e3a8a", trim: "#dc2626", gk: "#84cc16", tag: "SLO" };
    if (s.indexOf("rosario central") !== -1) return { body: "#facc15", trim: "#1d4ed8", gk: "#f97316", tag: "CEN" };
    if (s.indexOf("newell") !== -1) return { body: "#dc2626", trim: "#111827", gk: "#06b6d4", tag: "NOB" };
    if (s.indexOf("velez") !== -1) return { body: "#f8fafc", trim: "#1d4ed8", gk: "#eab308", tag: "VEL" };
    if (s.indexOf("estudiantes") !== -1) return { body: "#dc2626", trim: "#f8fafc", gk: "#10b981", tag: "EST" };
    if (s.indexOf("huracan") !== -1) return { body: "#f8fafc", trim: "#dc2626", gk: "#a855f7", tag: "HUR" };
    if (s.indexOf("talleres") !== -1) return { body: "#1e3a8a", trim: "#f8fafc", gk: "#f59e0b", tag: "TAL" };
    if (s.indexOf("belgrano") !== -1) return { body: "#38bdf8", trim: "#0f172a", gk: "#eab308", tag: "BEL" };
    if (s.indexOf("lanus") !== -1) return { body: "#7f1d1d", trim: "#f8fafc", gk: "#22c55e", tag: "LAN" };
    if (s.indexOf("banfield") !== -1) return { body: "#16a34a", trim: "#f8fafc", gk: "#f59e0b", tag: "BAN" };
    if (s.indexOf("argentinos") !== -1) return { body: "#dc2626", trim: "#f8fafc", gk: "#22c55e", tag: "AAAJ" };
    if (s.indexOf("defensa") !== -1) return { body: "#facc15", trim: "#15803d", gk: "#0284c7", tag: "DYJ" };
    if (s.indexOf("gimnasia") !== -1) return { body: "#f8fafc", trim: "#1e3a8a", gk: "#f97316", tag: "GELP" };
    if (s.indexOf("union") !== -1) return { body: "#dc2626", trim: "#f8fafc", gk: "#0ea5e9", tag: "UNI" };
    if (s.indexOf("colon") !== -1) return { body: "#dc2626", trim: "#111827", gk: "#22c55e", tag: "COL" };
    if (s.indexOf("tucuman") !== -1) return { body: "#7dd3fc", trim: "#f8fafc", gk: "#eab308", tag: "ATU" };
    if (s.indexOf("platense") !== -1) return { body: "#78350f", trim: "#f8fafc", gk: "#f59e0b", tag: "PLA" };
    if (s.indexOf("tigre") !== -1) return { body: "#1d4ed8", trim: "#dc2626", gk: "#10b981", tag: "TIG" };
    if (s.indexOf("instituto") !== -1) return { body: "#dc2626", trim: "#f8fafc", gk: "#eab308", tag: "INS" };
    if (s.indexOf("godoy") !== -1) return { body: "#1d4ed8", trim: "#f8fafc", gk: "#f97316", tag: "GOD" };
    var words = String(nm || "EQ").trim().split(/\s+/);
    var abbr = words.length > 1 ? (words[0][0] + words[1].slice(0, 2)) : words[0].slice(0, 3);
    return alt
      ? { body: "#f8fafc", trim: "#1e293b", gk: "#f59e0b", tag: abbr.toUpperCase() }
      : { body: "#2563eb", trim: "#f8fafc", gk: "#10b981", tag: abbr.toUpperCase() };
  }

  function resolvePairColors(aName, bName) {
    var aCol = teamColor(aName, false);
    var bCol = teamColor(bName, true);
    if (colorDist(aCol.body, bCol.body) < 85) {
      bCol = {
        body: hexLum(aCol.body) > 0.55 ? "#111827" : "#f8fafc",
        trim: aCol.body,
        gk: "#f59e0b",
        tag: bCol.tag
      };
    }
    return [aCol, bCol];
  }

  function samplePitchColors(simC) {
    try {
      var ctx = simC.getContext("2d");
      if (!ctx || simC.width < 40 || simC.height < 40) return;
      var pts = [
        [Math.floor(simC.width * 0.25), Math.floor(simC.height * 0.25)],
        [Math.floor(simC.width * 0.35), Math.floor(simC.height * 0.50)],
        [Math.floor(simC.width * 0.65), Math.floor(simC.height * 0.50)],
        [Math.floor(simC.width * 0.75), Math.floor(simC.height * 0.25)]
      ];
      var greens = [];
      for (var i = 0; i < pts.length; i++) {
        var d = ctx.getImageData(pts[i][0], pts[i][1], 1, 1).data;
        if (d[3] > 200 && d[1] > d[0] + 10 && d[1] > d[2] + 8 && d[1] > 45) {
          greens.push([d[0], d[1], d[2]]);
        }
      }
      if (greens.length) {
        greens.sort(function (a, b) { return a[1] - b[1]; });
        var base = greens[Math.floor(greens.length / 2)];
        function toHex(r, g, b) {
          function h(v) { return clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0"); }
          return "#" + h(r) + h(g) + h(b);
        }
        st.pitchCols = {
          light: toHex(base[0] * 1.07, base[1] * 1.07, base[2] * 1.07),
          dark: toHex(base[0] * 0.90, base[1] * 0.90, base[2] * 0.90)
        };
      }
    } catch (e) {}
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var css = [
      ".pc2d-bar{display:flex;flex-direction:column;gap:7px;margin:0 0 8px 0;padding:8px 10px;border-radius:10px;background:rgba(15,23,42,.90);border:1px solid rgba(148,163,184,.28);color:#e2e8f0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:12px;box-sizing:border-box}",
      ".pc2d-modes{display:flex;flex-wrap:wrap;gap:6px;align-items:stretch}",
      ".pc2d-mode{flex:1 1 210px;display:flex;align-items:center;gap:8px;appearance:none;text-align:left;border:1px solid rgba(148,163,184,.28);background:#0f172a;color:#cbd5e1;border-radius:8px;padding:7px 10px;font-size:12px;font-weight:600;cursor:pointer;line-height:1.25;transition:background .15s,border-color .15s,color .15s}",
      ".pc2d-mode:hover{background:#1e293b;color:#f8fafc}",
      ".pc2d-mode.active{background:rgba(22,163,74,.20);border-color:#22c55e;color:#f8fafc}",
      ".pc2d-radio{width:13px;height:13px;flex:0 0 13px;border-radius:50%;border:2px solid #64748b;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center}",
      ".pc2d-mode.active .pc2d-radio{border-color:#4ade80}",
      ".pc2d-mode.active .pc2d-radio::after{content:'';width:5px;height:5px;border-radius:50%;background:#4ade80}",
      ".pc2d-subctrl{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;padding-top:4px;border-top:1px solid rgba(148,163,184,.18)}",
      ".pc2d-btns{display:flex;flex-wrap:wrap;align-items:center;gap:6px}",
      ".pc2d-btn{appearance:none;border:1px solid rgba(255,255,255,.18);background:#1e293b;color:#f8fafc;border-radius:8px;padding:4px 9px;font-size:11.5px;font-weight:700;cursor:pointer}",
      ".pc2d-btn:hover:not(:disabled){background:#334155}",
      ".pc2d-btn:disabled{opacity:.45;cursor:not-allowed}",
      ".pc2d-btn-go{background:#16a34a;border-color:#22c55e;color:#052e16}",
      ".pc2d-btn-go:hover:not(:disabled){background:#22c55e}",
      ".pc2d-info{font-size:11px;color:#94a3b8}",
      ".pc2d-layer{position:absolute;z-index:25;overflow:hidden;box-sizing:border-box;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;user-select:none}",
      ".pc2d-layer canvas{display:block;width:100%;height:100%}",
      ".pc2d-hud{position:absolute;top:6px;left:50%;transform:translateX(-50%);z-index:2;max-width:96%;display:flex;flex-wrap:nowrap;align-items:center;gap:7px;padding:4px 9px;border-radius:99px;background:rgba(2,6,23,.82);border:1px solid rgba(255,255,255,.18);color:#f8fafc;font-size:11.5px;white-space:nowrap;backdrop-filter:blur(4px);pointer-events:none}",
      ".pc2d-hud strong{font-weight:900;font-variant-numeric:tabular-nums}",
      ".pc2d-dots{display:inline-flex;align-items:center;gap:3px}",
      ".pc2d-dot{width:9px;height:9px;border-radius:50%;border:1px solid rgba(226,232,240,.5);background:transparent;display:inline-block}",
      ".pc2d-dot.g{background:#22c55e;border-color:#86efac}",
      ".pc2d-dot.s{background:#f59e0b;border-color:#fcd34d}",
      ".pc2d-dot.m{background:#ef4444;border-color:#fca5a5}",
      ".pc2d-rd{font-size:10px;font-weight:800;padding:1px 6px;border-radius:99px;background:rgba(250,204,21,.18);color:#facc15}",
      ".pc2d-rd.sd{background:rgba(239,68,68,.26);color:#fca5a5}",
      ".pc2d-rd.et{background:rgba(56,189,248,.22);color:#7dd3fc}",
      "@media (max-width:520px){.pc2d-hud{font-size:10px;gap:5px;padding:3px 7px}.pc2d-dot{width:7px;height:7px}.pc2d-mode{font-size:11.5px;padding:6px 8px}}"
    ].join("");
    var tag = document.createElement("style");
    tag.id = STYLE_ID;
    tag.textContent = css;
    document.head.appendChild(tag);
  }

  function el(tag, cls, txt) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt !== undefined && txt !== null) n.textContent = String(txt);
    return n;
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    var rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function findSimCanvas() {
    var list = document.querySelectorAll("canvas");
    var best = null, bestSc = -1;
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (st.layer && st.layer.contains(c)) continue;
      var r = c.getBoundingClientRect();
      if (r.width < 180 || r.height < 110) continue;
      var sc = (r.width * r.height) / 1000;
      var meta = norm((c.id || "") + " " + (c.className || ""));
      if (/sim|vivo|cancha|pitch|field|match|2d/.test(meta)) sc += 500;
      if (sc > bestSc) { bestSc = sc; best = c; }
    }
    return best;
  }

  function findSimContainer(simC) {
    var cur = simC.parentElement;
    var best = cur;
    for (var d = 0; d < 4 && cur && cur !== document.body; d++) {
      var len = (cur.textContent || "").length;
      if (len > 4000) break;
      best = cur;
      if (cur.querySelectorAll("select").length >= 2) break;
      cur = cur.parentElement;
    }
    return best || simC.parentElement;
  }

  function getContainerText(node) {
    if (!node) return "";
    return String(node.innerText || node.textContent || "");
  }

  function detectTeams() {
    var found = [];
    var scope = st.simContainer || document;
    var sels = scope.querySelectorAll("select");
    for (var i = 0; i < sels.length && found.length < 2; i++) {
      var sel = sels[i];
      if (st.bar && st.bar.contains(sel)) continue;
      var opt = sel.options && sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex] : null;
      if (!opt) continue;
      var rec = getEquipoRec((opt.text || opt.value || "").trim());
      if (rec && found.indexOf(rec.nombre) === -1) found.push(rec.nombre);
    }
    if (found.length < 2 && scope !== document) {
      var raw = getContainerText(scope);
      var sortedNames = st.equiposList.slice().sort(function (a, b) { return b.length - a.length; });
      var hits = [];
      for (var j = 0; j < sortedNames.length; j++) {
        var idx = raw.indexOf(sortedNames[j]);
        if (idx !== -1 && found.indexOf(sortedNames[j]) === -1) hits.push([idx, sortedNames[j]]);
      }
      hits.sort(function (a, b) { return a[0] - b[0]; });
      for (var k = 0; k < hits.length && found.length < 2; k++) found.push(hits[k][1]);
    }
    var a = found[0] || (st.equiposByNorm["boca juniors"] ? "Boca Juniors" : (st.equiposList[0] || "Local"));
    var b = found[1] || (st.equiposByNorm["river plate"] ? "River Plate" : (st.equiposList[1] || "Visitante"));
    if (a === b && st.equiposList.length >= 2) {
      b = st.equiposList[0] === a ? st.equiposList[1] : st.equiposList[0];
    }
    return [a, b];
  }

  function extractScore(scope) {
    var scoreNodes = scope.querySelectorAll("[class*='score'], [class*='marcador'], [class*='goles'], [id*='score'], [id*='marcador']");
    for (var i = 0; i < scoreNodes.length; i++) {
      var nd = scoreNodes[i];
      if (st.bar && st.bar.contains(nd)) continue;
      if (st.layer && st.layer.contains(nd)) continue;
      var t = String(nd.innerText || nd.textContent || "").trim();
      var ms = t.match(/^\s*(\d{1,2})\s*(?:-|\u2013|:)\s*(\d{1,2})\s*$/);
      if (ms) {
        var s1 = parseInt(ms[1], 10), s2 = parseInt(ms[2], 10);
        if (s1 <= 15 && s2 <= 15) return [s1, s2];
      }
    }
    var txt = getContainerText(scope);
    var mDash = txt.match(/\b(\d{1,2})\s*(?:-|\u2013)\s*(\d{1,2})\b/);
    if (mDash) {
      var g1 = parseInt(mDash[1], 10), g2 = parseInt(mDash[2], 10);
      if (g1 <= 15 && g2 <= 15) return [g1, g2];
    }
    var mCol = txt.match(/\b(\d)\s*:\s*(\d)\b/);
    if (mCol) {
      return [parseInt(mCol[1], 10), parseInt(mCol[2], 10)];
    }
    return null;
  }

  function isTiedFinalNow() {
    if (!st.simContainer) return null;
    var txt = getContainerText(st.simContainer);
    var nTxt = norm(txt);
    var hasFinal = /\b(final|finalizado|terminado|termino|fin del partido|full time|ft|pitazo final)\b/.test(nTxt);
    if (!hasFinal) return null;
    var sc = extractScore(st.simContainer);
    if (!sc) return null;
    if (sc[0] !== sc[1]) return null;
    var pair = detectTeams();
    return {
      sig: sc[0] + "-" + sc[1] + "|" + norm(pair[0]) + "|" + norm(pair[1]),
      goals: sc[0],
      pair: pair
    };
  }

  function ensureLayer() {
    if (!st.simCanvas) return false;
    samplePitchColors(st.simCanvas);
    var parent = st.simCanvas.parentElement || document.body;
    if (window.getComputedStyle(parent).position === "static") {
      parent.style.position = "relative";
    }
    if (!st.layer) {
      var layer = el("div", "pc2d-layer");
      layer.id = LAYER_ID;
      var hud = el("div", "pc2d-hud");
      var cv = document.createElement("canvas");
      cv.addEventListener("click", function () {
        if (st.phase === "shootout" && st.so && !st.so.anim && st.so.winner === -1) {
          startNextKick();
        }
      });
      layer.appendChild(hud);
      layer.appendChild(cv);
      parent.appendChild(layer);
      st.layer = layer;
      st.hud = hud;
      st.canvas = cv;
    } else if (st.layer.parentElement !== parent) {
      parent.appendChild(st.layer);
    }
    st.layer.style.display = "block";
    syncOverlayBounds();
    return true;
  }

  function syncOverlayBounds() {
    if (st.phase === "idle" || !st.layer || !st.simCanvas || !st.canvas) return null;
    var parent = st.layer.parentElement;
    if (!parent) return null;
    var pr = parent.getBoundingClientRect();
    var cr = st.simCanvas.getBoundingClientRect();
    var w = Math.max(180, Math.round(cr.width));
    var h = Math.max(130, Math.round(cr.height));
    var left = cr.left - pr.left + parent.scrollLeft - parent.clientLeft;
    var top = cr.top - pr.top + parent.scrollTop - parent.clientTop;
    st.layer.style.left = left + "px";
    st.layer.style.top = top + "px";
    st.layer.style.width = w + "px";
    st.layer.style.height = h + "px";
    st.layer.style.borderRadius = window.getComputedStyle(st.simCanvas).borderRadius || "10px";

    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var tw = Math.round(w * dpr), th = Math.round(h * dpr);
    if (st.canvas.width !== tw || st.canvas.height !== th) {
      st.canvas.width = tw;
      st.canvas.height = th;
    }
    st.ctx = st.canvas.getContext("2d");
    st.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { w: w, h: h };
  }

  function drawCirclePlayer(ctx, x, y, r, bodyCol, trimCol, txt, highlight) {
    ctx.fillStyle = "rgba(0,0,0,0.34)";
    ctx.beginPath();
    ctx.ellipse(x + 1.5, y + r * 0.42, r * 0.96, r * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();

    if (highlight) {
      ctx.strokeStyle = "#facc15";
      ctx.lineWidth = Math.max(2, r * 0.22);
      ctx.beginPath();
      ctx.arc(x, y, r + 3.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = bodyCol;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = hexLum(bodyCol) > 0.85 ? trimCol : (trimCol || "#0f172a");
    ctx.lineWidth = Math.max(1.8, r * 0.22);
    ctx.stroke();

    if (txt) {
      ctx.fillStyle = hexLum(bodyCol) > 0.56 ? "#0f172a" : "#f8fafc";
      ctx.font = "800 " + Math.max(7, Math.round(r * 0.95)) + "px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(txt), x, y + 0.5);
    }
  }

  function drawTag(ctx, x, y, text, alignTop) {
    if (!text) return;
    ctx.font = "700 9.5px system-ui, -apple-system, sans-serif";
    var w = Math.max(30, ctx.measureText(text).width + 10);
    var h = 15;
    var bx = x - w / 2;
    var by = alignTop ? y - h - 4 : y + 4;
    ctx.fillStyle = "rgba(2,6,23,0.78)";
    roundRectPath(ctx, bx, by, w, h, 6);
    ctx.fill();
    ctx.fillStyle = "#f8fafc";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, by + h / 2 + 0.5);
  }

  function drawBanner(ctx, W, H, line1, line2, borderCol) {
    var bh = clamp(Math.round(H * (line2 ? 0.25 : 0.16)), line2 ? 54 : 34, line2 ? 84 : 48);
    var by = H / 2 - bh / 2;
    ctx.save();
    ctx.fillStyle = "rgba(2,6,23,0.82)";
    ctx.fillRect(0, by, W, bh);
    if (borderCol) {
      ctx.fillStyle = borderCol;
      ctx.fillRect(0, by, W, 2.5);
      ctx.fillRect(0, by + bh - 2.5, W, 2.5);
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = borderCol || "#facc15";
    ctx.font = "900 " + clamp(Math.round(Math.min(W, H) * 0.068), 14, 24) + "px system-ui, -apple-system, sans-serif";
    ctx.fillText(line1, W / 2, line2 ? (by + bh * 0.37) : (by + bh * 0.51));
    if (line2) {
      ctx.fillStyle = "#f8fafc";
      ctx.font = "700 " + clamp(Math.round(Math.min(W, H) * 0.045), 11, 16) + "px system-ui, -apple-system, sans-serif";
      ctx.fillText(line2, W / 2, by + bh * 0.72);
    }
    ctx.restore();
  }

  function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function easeOut(t) { return 1 - Math.pow(1 - t, 3); }

  /* =========================================================
     TIEMPO EXTRA (90' - 120') EN LA MISMA CANCHA DE CIRCULITOS
     ========================================================= */
  var ET_HALF_SEC = 10.0;
  var BASE_FORM = [
    [0.075, 0.00, "1"],
    [0.20, -0.30, "4"], [0.18, -0.10, "2"], [0.18, 0.10, "6"], [0.20, 0.30, "3"],
    [0.36, -0.22, "8"], [0.33, 0.00, "5"], [0.36, 0.22, "10"],
    [0.47, -0.24, "7"], [0.49, 0.00, "9"], [0.47, 0.24, "11"]
  ];

  function makeEtAttack(startT, side, minute) {
    var r = Math.random();
    var outcome = r < 0.16 ? "goal" : (r < 0.60 ? "save" : (r < 0.70 ? "post" : "wide"));
    var targetV = (Math.random() - 0.5) * 0.19;
    if (outcome === "post") targetV = Math.random() < 0.5 ? -0.135 : 0.135;
    if (outcome === "wide") targetV = (Math.random() < 0.5 ? -1 : 1) * (0.19 + Math.random() * 0.08);
    var gkV = outcome === "save" ? clamp(targetV, -0.115, 0.115) : (targetV > 0 ? -0.095 : 0.095);
    return {
      startT: startT,
      dur: 2.35,
      side: side,
      minute: minute,
      outcome: outcome,
      targetV: targetV,
      gkV: gkV,
      shooterIdx: 8 + Math.floor(Math.random() * 3),
      midIdx: 5 + Math.floor(Math.random() * 3),
      laneV: (Math.random() - 0.5) * 0.24,
      committed: false
    };
  }

  function makeHalfEvents(halfNum) {
    var firstSide = Math.random() < 0.5 ? 0 : 1;
    var minA = halfNum === 1 ? 94 : 109;
    var minB = halfNum === 1 ? 101 : 116;
    return [
      makeEtAttack(1.9 + Math.random() * 0.6, firstSide, minA + Math.floor(Math.random() * 2)),
      makeEtAttack(6.0 + Math.random() * 0.6, 1 - firstSide, minB + Math.floor(Math.random() * 2))
    ];
  }

  function initEtState(aName, bName, tiedGoals) {
    var cols = resolvePairColors(aName, bName);
    var aRec = getEquipoRec(aName) || fallbackRec(aName);
    var bRec = getEquipoRec(bName) || fallbackRec(bName);
    var players = [[], []];
    for (var s = 0; s < 2; s++) {
      for (var i = 0; i < BASE_FORM.length; i++) {
        players[s].push({
          u: s === 0 ? BASE_FORM[i][0] : (1 - BASE_FORM[i][0]),
          v: s === 0 ? BASE_FORM[i][1] : (-BASE_FORM[i][1]),
          num: BASE_FORM[i][2]
        });
      }
    }
    return {
      aName: aRec.nombre,
      bName: bRec.nombre,
      aCol: cols[0],
      bCol: cols[1],
      goals: [tiedGoals, tiedGoals],
      stage: "intro", // "intro" | "half1" | "halftime" | "half2" | "to_penalties" | "done"
      stageT: 0,
      clock: 0,
      events: makeHalfEvents(1),
      players: players,
      ballU: 0.50,
      ballV: 0.0,
      ballTargetU: 0.50,
      ballTargetV: 0.0,
      possTeam: Math.random() < 0.5 ? 0 : 1,
      possIdx: 6,
      passTimer: 0.4,
      netShake: 0,
      netSide: 1,
      postShake: 0,
      flash: null,
      sparks: []
    };
  }

  function atkDirForTeam(team, stage) {
    var flip = (stage === "half2" || stage === "to_penalties");
    if (team === 0) return flip ? -1 : 1;
    return flip ? 1 : -1;
  }

  function spawnEtSparks(et, u, v, col, count) {
    for (var i = 0; i < count; i++) {
      var a = Math.random() * Math.PI * 2;
      var spd = 0.04 + Math.random() * 0.14;
      et.sparks.push({ u: u, v: v, vu: Math.cos(a) * spd, vv: Math.sin(a) * spd, age: 0, life: 0.4 + Math.random() * 0.3, col: col });
    }
  }

  function updateEt(dt) {
    var et = st.et;
    if (!et) return;
    et.netShake = Math.max(0, et.netShake - dt * 2.2);
    et.postShake = Math.max(0, et.postShake - dt * 4.5);
    if (et.flash) {
      et.flash.alpha -= dt * 0.72;
      if (et.flash.alpha <= 0) et.flash = null;
    }

    var edt = dt * st.speed;
    if (et.stage === "intro") {
      et.stageT += dt;
      if (et.stageT >= 1.65) {
        et.stage = "half1";
        et.stageT = 0;
        et.clock = 0;
      }
      renderHud();
      return;
    }
    if (et.stage === "halftime") {
      et.stageT += dt;
      if (et.stageT >= 1.35) {
        et.stage = "half2";
        et.stageT = 0;
        et.clock = 0;
        et.events = makeHalfEvents(2);
        et.ballU = 0.50;
        et.ballV = 0;
      }
      renderHud();
      return;
    }
    if (et.stage === "to_penalties") {
      et.stageT += dt;
      if (et.stageT >= 1.75) {
        openShootoutInternal(et.aName, et.bName, true);
      }
      return;
    }
    if (et.stage === "done") return;

    et.clock += edt;

    var activeAtk = null;
    for (var ei = 0; ei < et.events.length; ei++) {
      var ev = et.events[ei];
      if (et.clock >= ev.startT && et.clock < ev.startT + ev.dur) {
        activeAtk = ev;
        break;
      }
    }

    var goalLineU = 0.945;
    var leftLineU = 0.055;

    if (activeAtk) {
      var lt = (et.clock - activeAtk.startT) / activeAtk.dur;
      var aTeam = activeAtk.side;
      var dTeam = 1 - aTeam;
      var dir = atkDirForTeam(aTeam, et.stage);
      var attGoalU = dir === 1 ? goalLineU : leftLineU;
      var boxRunU = dir === 1 ? 0.79 : 0.21;
      var midPassU = dir === 1 ? 0.62 : 0.38;

      if (lt < 0.42) {
        var u1 = easeInOut(lt / 0.42);
        var shooter = et.players[aTeam][activeAtk.shooterIdx];
        var mid = et.players[aTeam][activeAtk.midIdx];
        mid.u += (midPassU - mid.u) * Math.min(1, dt * 6);
        mid.v += (activeAtk.laneV * 0.5 - mid.v) * Math.min(1, dt * 6);
        shooter.u += (boxRunU - shooter.u) * Math.min(1, dt * 5.2);
        shooter.v += (activeAtk.laneV - shooter.v) * Math.min(1, dt * 5.2);
        et.ballU = mid.u + (shooter.u - mid.u) * u1;
        et.ballV = mid.v + (shooter.v - mid.v) * u1;
        et.players[dTeam][0].v += (activeAtk.laneV * 0.2 - et.players[dTeam][0].v) * Math.min(1, dt * 5);
      } else if (lt < 0.68) {
        var u2 = easeOut((lt - 0.42) / 0.26);
        var sh = et.players[aTeam][activeAtk.shooterIdx];
        var shotEndU = attGoalU + (activeAtk.outcome === "goal" ? dir * 0.025 : (activeAtk.outcome === "wide" ? dir * 0.03 : 0));
        et.ballU = sh.u + (shotEndU - sh.u) * u2;
        et.ballV = sh.v + (activeAtk.targetV - sh.v) * u2;
        et.players[dTeam][0].v += (activeAtk.gkV - et.players[dTeam][0].v) * Math.min(1, dt * 11);
      } else {
        if (!activeAtk.committed) {
          activeAtk.committed = true;
          var tNm = aTeam === 0 ? et.aCol.tag : et.bCol.tag;
          if (activeAtk.outcome === "goal") {
            et.goals[aTeam] += 1;
            et.netShake = 1.0;
            et.netSide = dir;
            spawnEtSparks(et, attGoalU + dir * 0.02, activeAtk.targetV, "#4ade80", 16);
            et.flash = { text: "\u00a1GOL! " + activeAtk.minute + "' (" + tNm + ")", col: "#22c55e", alpha: 1.3 };
          } else if (activeAtk.outcome === "save") {
            spawnEtSparks(et, attGoalU - dir * 0.01, activeAtk.targetV, "#fbbf24", 10);
            et.flash = { text: "\u00a1ATAJADA! " + activeAtk.minute + "'", col: "#f59e0b", alpha: 1.05 };
          } else if (activeAtk.outcome === "post") {
            et.postShake = 1.0;
            spawnEtSparks(et, attGoalU, activeAtk.targetV, "#f8fafc", 12);
            et.flash = { text: "\u00a1PALO! " + activeAtk.minute + "'", col: "#f8fafc", alpha: 1.05 };
          } else {
            et.flash = { text: "\u00a1AFUERA! " + activeAtk.minute + "'", col: "#ef4444", alpha: 0.95 };
          }
          renderHud();
        }
        var u3 = (lt - 0.68) / 0.32;
        if (activeAtk.outcome === "save" || activeAtk.outcome === "post") {
          et.ballU = attGoalU - dir * (0.04 + u3 * 0.14);
          et.ballV = activeAtk.targetV + (activeAtk.targetV >= 0 ? 1 : -1) * u3 * 0.08;
        }
      }
    } else {
      et.passTimer -= edt;
      if (et.passTimer <= 0) {
        et.passTimer = 0.55 + Math.random() * 0.55;
        if (Math.random() < 0.25) et.possTeam = 1 - et.possTeam;
        et.possIdx = 2 + Math.floor(Math.random() * 9);
        var holder = et.players[et.possTeam][et.possIdx];
        et.ballTargetU = holder.u;
        et.ballTargetV = holder.v;
      }
      et.ballU += (et.ballTargetU - et.ballU) * Math.min(1, edt * 5.2);
      et.ballV += (et.ballTargetV - et.ballV) * Math.min(1, edt * 5.2);
    }

    // Mover suavemente los 22 circulitos manteniendo formacion
    var shift = (et.ballU - 0.50) * 0.38;
    for (var tm = 0; tm < 2; tm++) {
      var d = atkDirForTeam(tm, et.stage);
      for (var pi = 0; pi < et.players[tm].length; pi++) {
        if (activeAtk && pi === activeAtk.shooterIdx && tm === activeAtk.side) continue;
        if (activeAtk && pi === activeAtk.midIdx && tm === activeAtk.side) continue;
        if (activeAtk && pi === 0 && tm === (1 - activeAtk.side)) continue;
        var base = BASE_FORM[pi];
        var bu = d === 1 ? base[0] : (1 - base[0]);
        var bv = d === 1 ? base[1] : (-base[1]);
        var targetU = pi === 0 ? (d === 1 ? 0.075 : 0.925) : clamp(bu + shift, 0.11, 0.89);
        var targetV = pi === 0 ? clamp(et.ballV * 0.18, -0.07, 0.07) : clamp(bv + et.ballV * 0.22 + Math.sin(et.clock * 2.1 + pi + tm * 3) * 0.025, -0.41, 0.41);
        et.players[tm][pi].u += (targetU - et.players[tm][pi].u) * Math.min(1, dt * 3.1);
        et.players[tm][pi].v += (targetV - et.players[tm][pi].v) * Math.min(1, dt * 3.1);
      }
    }

    if (et.clock >= ET_HALF_SEC) {
      if (et.stage === "half1") {
        et.stage = "halftime";
        et.stageT = 0;
        et.clock = 0;
      } else {
        if (et.goals[0] !== et.goals[1]) {
          et.stage = "done";
          et.stageT = 0;
          renderHud();
          renderBar();
        } else {
          et.stage = "to_penalties";
          et.stageT = 0;
          renderHud();
        }
      }
    } else {
      renderHud();
    }
  }

  function renderEtFrame(dt) {
    var et = st.et;
    if (!et) return;
    var sz = syncOverlayBounds();
    if (!sz || !st.ctx) return;
    if (!st.paused) updateEt(dt);

    var ctx = st.ctx, W = sz.w, H = sz.h;
    var horiz = W >= H;
    var padX = horiz ? W * 0.025 : W * 0.045;
    var padY = horiz ? H * 0.05 : H * 0.035;
    var pLen = horiz ? (W - 2 * padX) : (H - 2 * padY);
    var pWid = horiz ? (H - 2 * padY) : (W - 2 * padX);
    var cx = W / 2, cy = H / 2;

    function px(u, v) { return horiz ? (padX + u * pLen) : (cx + v * pWid); }
    function py(u, v) { return horiz ? (cy + v * pWid) : (H - padY - u * pLen); }

    var rP = clamp(Math.min(pWid * 0.035, pLen * 0.021), 5.5, 11.5);
    var rB = clamp(rP * 0.44, 3.2, 5.2);
    var shX = et.postShake > 0 ? Math.sin(et.postShake * 50) * 3 * et.postShake : 0;
    var shY = et.postShake > 0 ? Math.cos(et.postShake * 42) * 2 * et.postShake : 0;

    ctx.save();
    ctx.translate(shX, shY);

    // Pasto rayado
    ctx.fillStyle = st.pitchCols.dark;
    ctx.fillRect(-10, -10, W + 20, H + 20);
    for (var si = 0; si < 10; si++) {
      if (si % 2 !== 0) continue;
      ctx.fillStyle = st.pitchCols.light;
      var x0 = px(si / 10, -0.5), y0 = py(si / 10, -0.5);
      var x1 = px((si + 1) / 10, 0.5), y1 = py((si + 1) / 10, 0.5);
      ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0) + 1, Math.abs(y1 - y0) + 1);
    }

    // Lineas de cancha completa
    ctx.strokeStyle = "rgba(248,250,252,0.82)";
    ctx.lineWidth = Math.max(1.4, Math.min(W, H) * 0.0045);
    ctx.beginPath();
    ctx.moveTo(px(0.055, -0.45), py(0.055, -0.45));
    ctx.lineTo(px(0.945, -0.45), py(0.945, -0.45));
    ctx.lineTo(px(0.945, 0.45), py(0.945, 0.45));
    ctx.lineTo(px(0.055, 0.45), py(0.055, 0.45));
    ctx.closePath();
    ctx.stroke();

    // Mitad de cancha + circulo central
    ctx.beginPath();
    ctx.moveTo(px(0.50, -0.45), py(0.50, -0.45));
    ctx.lineTo(px(0.50, 0.45), py(0.50, 0.45));
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(px(0.50, 0), py(0.50, 0), Math.min(pLen, pWid) * 0.145, 0, Math.PI * 2);
    ctx.stroke();

    // Areas y arcos
    var gV = 0.135;
    [0.055, 0.945].forEach(function (gU) {
      var sgn = gU < 0.5 ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(px(gU, -0.28), py(gU, -0.28));
      ctx.lineTo(px(gU + sgn * 0.16, -0.28), py(gU + sgn * 0.16, -0.28));
      ctx.lineTo(px(gU + sgn * 0.16, 0.28), py(gU + sgn * 0.16, 0.28));
      ctx.lineTo(px(gU, 0.28), py(gU, 0.28));
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(px(gU, -0.15), py(gU, -0.15));
      ctx.lineTo(px(gU + sgn * 0.055, -0.15), py(gU + sgn * 0.055, -0.15));
      ctx.lineTo(px(gU + sgn * 0.055, 0.15), py(gU + sgn * 0.055, 0.15));
      ctx.lineTo(px(gU, 0.15), py(gU, 0.15));
      ctx.stroke();

      // Red
      var netU = gU - sgn * 0.032;
      ctx.fillStyle = "rgba(2,6,23,0.34)";
      var rx0 = px(gU, -gV), ry0 = py(gU, -gV), rx1 = px(netU, gV), ry1 = py(netU, gV);
      ctx.fillRect(Math.min(rx0, rx1), Math.min(ry0, ry1), Math.abs(rx1 - rx0), Math.abs(ry1 - ry0));
      var netOsc = (et.netShake > 0.01 && et.netSide === -sgn) ? Math.sin(et.netShake * 26) * 0.008 * et.netShake : 0;
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(px(gU, -gV), py(gU, -gV));
      ctx.lineTo(px(netU + netOsc, -gV), py(netU + netOsc, -gV));
      ctx.lineTo(px(netU + netOsc, gV), py(netU + netOsc, gV));
      ctx.lineTo(px(gU, gV), py(gU, gV));
      ctx.stroke();
      ctx.strokeStyle = "rgba(248,250,252,0.82)";
      ctx.lineWidth = Math.max(1.4, Math.min(W, H) * 0.0045);
    });

    // 22 circulitos
    for (var tm = 0; tm < 2; tm++) {
      var tc = tm === 0 ? et.aCol : et.bCol;
      for (var pi = 0; pi < et.players[tm].length; pi++) {
        var pl = et.players[tm][pi];
        var body = pi === 0 ? tc.gk : tc.body;
        var trim = pi === 0 ? "#0f172a" : tc.trim;
        drawCirclePlayer(ctx, px(pl.u, pl.v), py(pl.u, pl.v), pi === 0 ? rP * 1.04 : rP, body, trim, pl.num, false);
      }
    }

    // Pelota
    var bx = px(et.ballU, et.ballV), by = py(et.ballU, et.ballV);
    ctx.fillStyle = "rgba(0,0,0,0.34)";
    ctx.beginPath();
    ctx.arc(bx + 1.5, by + 2, rB, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#f8fafc";
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(bx, by, rB, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Chispas
    for (var spI = et.sparks.length - 1; spI >= 0; spI--) {
      var sp = et.sparks[spI];
      sp.age += dt;
      sp.u += sp.vu * dt;
      sp.v += sp.vv * dt;
      if (sp.age >= sp.life) { et.sparks.splice(spI, 1); continue; }
      ctx.globalAlpha = 1 - sp.age / sp.life;
      ctx.fillStyle = sp.col;
      ctx.beginPath();
      ctx.arc(px(sp.u, sp.v), py(sp.u, sp.v), 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Carteles de etapa
    if (et.stage === "intro") {
      drawBanner(ctx, W, H, "EMPATE EN 90' - TIEMPO EXTRA", et.aName + " " + et.goals[0] + " - " + et.goals[1] + " " + et.bName, "#38bdf8");
    } else if (et.stage === "halftime") {
      drawBanner(ctx, W, H, "ENTRETIEMPO TE (105')", "Cambio de lado", "#38bdf8");
    } else if (et.stage === "to_penalties") {
      drawBanner(ctx, W, H, "EMPATE 120' - A PENALES", et.aName + " " + et.goals[0] + " - " + et.goals[1] + " " + et.bName, "#facc15");
    } else if (et.stage === "done") {
      var wNm = (et.goals[0] > et.goals[1] ? et.aName : et.bName).toUpperCase();
      drawBanner(ctx, W, H, "\u2605 GAN\u00d3 " + wNm, "FINAL (TE)  " + et.goals[0] + " - " + et.goals[1] + "  (sin penales)", "#4ade80");
    } else if (et.flash) {
      ctx.save();
      ctx.globalAlpha = clamp(et.flash.alpha, 0, 1);
      ctx.font = "900 " + clamp(Math.round(Math.min(W, H) * 0.068), 14, 24) + "px system-ui, -apple-system, sans-serif";
      var fw = ctx.measureText(et.flash.text).width + 24;
      var fh = clamp(Math.round(Math.min(W, H) * 0.12), 28, 42);
      ctx.fillStyle = "rgba(2,6,23,0.82)";
      ctx.strokeStyle = et.flash.col;
      ctx.lineWidth = 2.2;
      roundRectPath(ctx, W / 2 - fw / 2, H / 2 - fh / 2, fw, fh, 10);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = et.flash.col;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(et.flash.text, W / 2, H / 2 + 1);
      ctx.restore();
    }

    ctx.restore();
  }

  /* =========================================================
     TANDA DE PENALES EN LA MISMA CANCHA DE CIRCULITOS
     ========================================================= */
  function slotHomeUV(side, slotIdx) {
    var sign = side === 0 ? -1 : 1;
    var row = slotIdx < 5 ? 0 : 1;
    var col = slotIdx % 5;
    return {
      u: row === 0 ? 0.11 : 0.04,
      v: sign * (0.085 + col * 0.082)
    };
  }

  function keeperIdleUV(side) {
    return { u: 0.56, v: side === 0 ? -0.43 : 0.43 };
  }

  function buildShootoutState(aName, bName, autoPlay) {
    var aRec = getEquipoRec(aName) || fallbackRec(aName);
    var bRec = getEquipoRec(bName) || fallbackRec(bName);
    var cols = resolvePairColors(aRec.nombre, bRec.nombre);
    var probs = calcShootoutProb(aRec, bRec);
    var firstSide = Math.random() < 0.5 ? 0 : 1;
    return {
      aName: aRec.nombre,
      bName: bRec.nombre,
      aRec: aRec,
      bRec: bRec,
      aCol: cols[0],
      bCol: cols[1],
      probs: probs,
      nums: [9, 10, 7, 11, 8, 5, 4, 6, 3, 2],
      firstSide: firstSide,
      nextSide: firstSide,
      kicks: [[], []],
      goals: [0, 0],
      winner: -1,
      autoPlay: !!autoPlay,
      anim: null,
      returning: null,
      gkOnLine: 1 - firstSide,
      gkPos: { u: 0.902, v: 0 },
      netShake: 0,
      netHitV: 0,
      postShake: 0,
      sparks: [],
      lastFlash: null,
      celebT: 0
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

  function kickerLabel(rec, idx) {
    var list = (rec && Array.isArray(rec.ejecutores)) ? rec.ejecutores : [];
    if (idx < list.length && list[idx] && list[idx].nombre) return list[idx].nombre;
    return "#" + (idx + 1);
  }

  function keeperLabel(rec) {
    return (rec && rec.arq && rec.arq.nombre) ? rec.arq.nombre : "ARQ";
  }

  function startNextKick() {
    var so = st.so;
    if (!so || so.winner !== -1 || so.anim) return;
    var side = so.nextSide;
    var opp = 1 - side;
    var slot = so.kicks[side].length % 10;
    var home = slotHomeUV(side, slot);
    var rates = side === 0 ? so.probs.rAB : so.probs.rBA;
    var attRec = side === 0 ? so.aRec : so.bRec;
    var defRec = opp === 0 ? so.aRec : so.bRec;

    var r = Math.random();
    var outcome = r < rates.pGoal ? "goal" : (r < rates.pGoal + rates.pSave ? "save" : "miss");
    var goalHalfV = 0.135;
    var zones = [-0.112, -0.056, 0, 0.056, 0.112];
    var zShot = Math.floor(Math.random() * 5);
    var targetV = zones[zShot] + (Math.random() - 0.5) * 0.018;
    var targetU = 0.945;
    var gkV = zones[zShot];
    var missSub = "wide";

    if (outcome === "goal") {
      if (Math.random() < 0.80) {
        var others = [0, 1, 2, 3, 4].filter(function (z) { return z !== zShot; });
        gkV = zones[others[Math.floor(Math.random() * others.length)]];
      } else {
        targetV = (zShot < 2 ? -1 : (zShot > 2 ? 1 : (Math.random() < 0.5 ? -1 : 1))) * (0.116 + Math.random() * 0.01);
        gkV = zones[zShot] * 0.72;
      }
      targetU = 0.942 + Math.random() * 0.016;
    } else if (outcome === "save") {
      targetU = 0.892;
      targetV = clamp(targetV, -0.115, 0.115);
      gkV = targetV;
    } else {
      var othersM = [0, 1, 2, 3, 4].filter(function (z) { return z !== zShot; });
      gkV = zones[othersM[Math.floor(Math.random() * othersM.length)]];
      if (Math.random() < 0.45) {
        missSub = "post";
        targetU = 0.910;
        targetV = Math.random() < 0.5 ? -goalHalfV : goalHalfV;
      } else {
        missSub = "wide";
        targetU = 0.978;
        targetV = (Math.random() < 0.5 ? -1 : 1) * (goalHalfV + 0.055 + Math.random() * 0.055);
      }
    }

    var dirSign = targetV < 0 ? -1 : 1;
    so.anim = {
      side: side,
      opp: opp,
      slot: slot,
      homeU: home.u,
      homeV: home.v,
      kickerName: kickerLabel(attRec, so.kicks[side].length),
      keeperName: keeperLabel(defRec),
      outcome: outcome,
      missSub: missSub,
      label: outcome === "goal" ? "\u00a1GOL!" : (outcome === "save" ? "\u00a1ATAJADO!" : (missSub === "post" ? "\u00a1PALO!" : "\u00a1AFUERA!")),
      targetU: targetU,
      targetV: targetV,
      curveV: (Math.random() - 0.5) * 0.04,
      gkTargetV: gkV,
      gkStartV: so.gkPos.v,
      rebU: outcome === "save" ? -0.18 : (missSub === "post" ? -0.24 : 0.10),
      rebV: (outcome === "save" || missSub === "post") ? dirSign * (0.12 + Math.random() * 0.10) : 0,
      t: 0,
      committed: false,
      gkSwapFrom: so.gkOnLine !== opp ? keeperIdleUV(opp) : null
    };
    so.gkOnLine = opp;
    renderBar();
  }

  function spawnSoSparks(u, v, col, count) {
    var so = st.so;
    if (!so) return;
    for (var i = 0; i < count; i++) {
      var a = Math.random() * Math.PI * 2;
      var spd = 0.05 + Math.random() * 0.18;
      so.sparks.push({ u: u, v: v, vu: Math.cos(a) * spd, vv: Math.sin(a) * spd, age: 0, life: 0.4 + Math.random() * 0.35, col: col });
    }
  }

  function commitKick(so, anim) {
    if (anim.committed) return;
    anim.committed = true;
    so.kicks[anim.side].push({ outcome: anim.outcome, label: anim.label });
    if (anim.outcome === "goal") {
      so.goals[anim.side] += 1;
      so.netShake = 1.0;
      so.netHitV = anim.targetV;
      spawnSoSparks(anim.targetU, anim.targetV, "#4ade80", 16);
    } else if (anim.outcome === "save") {
      spawnSoSparks(anim.targetU, anim.targetV, "#fbbf24", 12);
    } else if (anim.missSub === "post") {
      so.postShake = 1.0;
      spawnSoSparks(anim.targetU, anim.targetV, "#f8fafc", 14);
    }
    so.lastFlash = {
      text: anim.label,
      col: anim.outcome === "goal" ? "#22c55e" : (anim.outcome === "save" ? "#f59e0b" : "#ef4444"),
      alpha: 1.0
    };
    so.winner = getWinner(so);
    so.nextSide = 1 - anim.side;
    renderHud();
    renderBar();
  }

  function renderShootoutFrame(dt) {
    var so = st.so;
    if (!so) return;
    var sz = syncOverlayBounds();
    if (!sz || !st.ctx) return;
    var ctx = st.ctx, W = sz.w, H = sz.h;
    var horiz = W >= H;

    var padX = horiz ? W * 0.03 : W * 0.05;
    var padY = horiz ? H * 0.055 : H * 0.04;
    var pitchLen = horiz ? (W - 2 * padX) : (H - 2 * padY);
    var pitchWid = horiz ? (H - 2 * padY) : (W - 2 * padX);
    var cx = W / 2, cy = H / 2;

    function px(u, v) { return horiz ? (padX + u * pitchLen) : (cx + v * pitchWid); }
    function py(u, v) { return horiz ? (cy + v * pitchWid) : (H - padY - u * pitchLen); }

    var rPlayer = clamp(Math.min(pitchWid * 0.037, pitchLen * 0.025), 6.5, 13.5);
    var rBall = clamp(rPlayer * 0.44, 3.6, 6.2);
    var uGoal = 0.91, uNet = 0.965, boxU = 0.60, boxV = 0.31, sixU = 0.80, sixV = 0.175;
    var goalV = 0.135, uSpot = 0.705;

    so.netShake = Math.max(0, so.netShake - dt * 2.1);
    so.postShake = Math.max(0, so.postShake - dt * 4.5);
    var shX = so.postShake > 0 ? Math.sin(so.postShake * 50) * 3.5 * so.postShake : 0;
    var shY = so.postShake > 0 ? Math.cos(so.postShake * 42) * 2.2 * so.postShake : 0;

    ctx.save();
    ctx.translate(shX, shY);

    ctx.fillStyle = st.pitchCols.dark;
    ctx.fillRect(-10, -10, W + 20, H + 20);
    for (var si = 0; si < 8; si++) {
      if (si % 2 !== 0) continue;
      ctx.fillStyle = st.pitchCols.light;
      var x0 = px(si / 8, -0.5), y0 = py(si / 8, -0.5);
      var x1 = px((si + 1) / 8, 0.5), y1 = py((si + 1) / 8, 0.5);
      ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0) + 1, Math.abs(y1 - y0) + 1);
    }

    ctx.strokeStyle = "rgba(248,250,252,0.82)";
    ctx.lineWidth = Math.max(1.5, Math.min(W, H) * 0.005);

    ctx.beginPath();
    ctx.moveTo(px(0.01, -0.49), py(0.01, -0.49));
    ctx.lineTo(px(uGoal, -0.49), py(uGoal, -0.49));
    ctx.lineTo(px(uGoal, 0.49), py(uGoal, 0.49));
    ctx.lineTo(px(0.01, 0.49), py(0.01, 0.49));
    ctx.stroke();

    ctx.beginPath();
    for (var k = 0; k <= 24; k++) {
      var ang = -Math.PI / 2 + (Math.PI * k) / 24;
      var cu = 0.01 + Math.cos(ang) * 0.16 * (pitchWid / pitchLen);
      var cv = Math.sin(ang) * 0.18;
      if (k === 0) ctx.moveTo(px(cu, cv), py(cu, cv));
      else ctx.lineTo(px(cu, cv), py(cu, cv));
    }
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(px(uGoal, -boxV), py(uGoal, -boxV));
    ctx.lineTo(px(boxU, -boxV), py(boxU, -boxV));
    ctx.lineTo(px(boxU, boxV), py(boxU, boxV));
    ctx.lineTo(px(uGoal, boxV), py(uGoal, boxV));
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(px(uGoal, -sixV), py(uGoal, -sixV));
    ctx.lineTo(px(sixU, -sixV), py(sixU, -sixV));
    ctx.lineTo(px(sixU, sixV), py(sixU, sixV));
    ctx.lineTo(px(uGoal, sixV), py(uGoal, sixV));
    ctx.stroke();

    ctx.beginPath();
    var arcStart = true;
    for (var ai = -24; ai <= 24; ai++) {
      var av = (ai / 24) * 0.18;
      var du2 = Math.pow(0.165, 2) - Math.pow(av * (pitchWid / pitchLen), 2);
      if (du2 < 0) continue;
      var au = uSpot - Math.sqrt(du2);
      if (au < boxU) {
        if (arcStart) { ctx.moveTo(px(au, av), py(au, av)); arcStart = false; }
        else ctx.lineTo(px(au, av), py(au, av));
      }
    }
    ctx.stroke();

    ctx.fillStyle = "#f8fafc";
    ctx.beginPath();
    ctx.arc(px(uSpot, 0), py(uSpot, 0), Math.max(2.5, rBall * 0.65), 0, Math.PI * 2);
    ctx.fill();

    var nx0 = px(uGoal, -goalV), ny0 = py(uGoal, -goalV);
    var nx1 = px(uNet, goalV), ny1 = py(uNet, goalV);
    ctx.fillStyle = "rgba(2,6,23,0.34)";
    ctx.fillRect(Math.min(nx0, nx1), Math.min(ny0, ny1), Math.abs(nx1 - nx0), Math.abs(ny1 - ny0));

    ctx.strokeStyle = "rgba(226,232,240,0.45)";
    ctx.lineWidth = 1;
    var nu, nv, ripple;
    for (nu = 0; nu <= 4; nu++) {
      var uu = uGoal + ((uNet - uGoal) * nu) / 4;
      ctx.beginPath();
      for (nv = 0; nv <= 14; nv++) {
        var vv = -goalV + (2 * goalV * nv) / 14;
        ripple = so.netShake > 0.01 ? Math.sin(so.netShake * 24 - Math.abs(vv - so.netHitV) * 28) * Math.max(0, 1 - Math.abs(vv - so.netHitV) / 0.18) * 0.018 * so.netShake : 0;
        var duNet = uu + ripple * (nu / 4);
        if (nv === 0) ctx.moveTo(px(duNet, vv), py(duNet, vv));
        else ctx.lineTo(px(duNet, vv), py(duNet, vv));
      }
      ctx.stroke();
    }
    for (nv = 0; nv <= 10; nv++) {
      var vv2 = -goalV + (2 * goalV * nv) / 10;
      ctx.beginPath();
      ctx.moveTo(px(uGoal, vv2), py(uGoal, vv2));
      ctx.lineTo(px(uNet, vv2), py(uNet, vv2));
      ctx.stroke();
    }

    var anim = so.anim;
    var activeKicker = null;
    var ballU = uSpot, ballV = 0, ballScale = 1, ballVis = true;
    var nowSec = Date.now() / 1000;
    var gkDrawU = uGoal - 0.012, gkDrawV = so.gkPos.v, gkDive = false;

    if (anim) {
      if (!st.paused) anim.t += dt * st.speed;
      if (anim.t < 0.85) {
        var uw = easeInOut(anim.t / 0.85);
        activeKicker = {
          side: anim.side, slot: anim.slot,
          u: anim.homeU + (uSpot - 0.072 - anim.homeU) * uw,
          v: anim.homeV + (0 - anim.homeV) * uw,
          name: anim.kickerName
        };
        if (anim.gkSwapFrom) {
          gkDrawU = anim.gkSwapFrom.u + (uGoal - 0.012 - anim.gkSwapFrom.u) * uw;
          gkDrawV = anim.gkSwapFrom.v + (0 - anim.gkSwapFrom.v) * uw;
        } else {
          gkDrawV = so.gkPos.v * (1 - uw);
        }
        so.gkPos.v = gkDrawV;
      } else if (anim.t < 1.22) {
        activeKicker = { side: anim.side, slot: anim.slot, u: uSpot - 0.072, v: 0, name: anim.kickerName };
        gkDrawV = Math.sin(nowSec * 9.5) * 0.025;
        so.gkPos.v = gkDrawV;
      } else if (anim.t < 1.50) {
        var ur = easeInOut((anim.t - 1.22) / 0.28);
        activeKicker = { side: anim.side, slot: anim.slot, u: (uSpot - 0.072) + 0.052 * ur, v: 0, name: anim.kickerName };
        gkDrawV = Math.sin(nowSec * 10) * 0.018 * (1 - ur);
        so.gkPos.v = gkDrawV;
      } else if (anim.t < 1.98) {
        var uf = (anim.t - 1.50) / 0.48;
        var fe = easeOut(uf);
        activeKicker = { side: anim.side, slot: anim.slot, u: uSpot - 0.016, v: 0, name: anim.kickerName };
        var ctrlU = (uSpot + anim.targetU) * 0.5;
        var ctrlV = anim.targetV * 0.5 + anim.curveV;
        ballU = (1 - fe) * (1 - fe) * uSpot + 2 * (1 - fe) * fe * ctrlU + fe * fe * anim.targetU;
        ballV = (1 - fe) * (1 - fe) * 0 + 2 * (1 - fe) * fe * ctrlV + fe * fe * anim.targetV;
        ballScale = 1 + Math.sin(uf * Math.PI) * 0.42;
        var ke = easeOut(Math.min(1, uf * 1.15));
        gkDrawV = anim.gkTargetV * ke;
        gkDive = Math.abs(anim.gkTargetV) > 0.03;
        so.gkPos.v = gkDrawV;
      } else {
        commitKick(so, anim);
        var pa = anim.t - 1.98;
        activeKicker = { side: anim.side, slot: anim.slot, u: uSpot - 0.016, v: 0, name: anim.kickerName };
        gkDrawV = anim.gkTargetV;
        gkDive = Math.abs(anim.gkTargetV) > 0.03;

        if (anim.outcome === "goal") {
          ballU = Math.min(uNet - 0.01, anim.targetU + pa * 0.04);
          ballV = anim.targetV;
          ballScale = 0.92;
        } else if (anim.outcome === "save" || anim.missSub === "post") {
          ballU = anim.targetU + anim.rebU * Math.min(1.1, pa * 1.6);
          ballV = anim.targetV + anim.rebV * Math.min(1.1, pa * 1.6);
          ballScale = 0.98;
        } else {
          ballU = anim.targetU + pa * 0.08;
          ballV = anim.targetV + (anim.targetV >= 0 ? 1 : -1) * pa * 0.06;
          ballVis = pa < 0.35;
        }

        if (pa >= 0.85) {
          so.returning = { side: anim.side, slot: anim.slot, fromU: uSpot - 0.016, fromV: 0, t: 0 };
          so.anim = null;
          renderBar();
          if (so.autoPlay && so.winner === -1 && !st.paused) {
            setTimeout(function () {
              if (st.phase === "shootout" && st.so && st.so.autoPlay && st.so.winner === -1 && !st.so.anim && !st.paused) {
                startNextKick();
              }
            }, Math.round(220 / st.speed));
          }
        }
      }
    } else {
      gkDrawV = Math.sin(nowSec * 3.2) * 0.018;
      so.gkPos.v = gkDrawV;
    }

    if (so.returning && !st.paused) {
      so.returning.t += dt * 1.8 * st.speed;
      if (so.returning.t >= 1) so.returning = null;
    }

    if (so.winner !== -1) so.celebT += dt;

    for (var team = 0; team < 2; team++) {
      var col = team === 0 ? so.aCol : so.bCol;
      for (var slot = 0; slot < 10; slot++) {
        if (activeKicker && activeKicker.side === team && activeKicker.slot === slot) continue;
        var pos = slotHomeUV(team, slot);
        var ux = pos.u, vy = pos.v;
        if (so.returning && so.returning.side === team && so.returning.slot === slot) {
          var rt = easeInOut(so.returning.t);
          ux = so.returning.fromU + (pos.u - so.returning.fromU) * rt;
          vy = so.returning.fromV + (pos.v - so.returning.fromV) * rt;
        } else if (so.winner === team) {
          ux += 0.14 * Math.min(1, so.celebT * 0.9) + Math.abs(Math.sin(so.celebT * 7 + slot)) * 0.015;
          vy *= (1 - 0.35 * Math.min(1, so.celebT * 0.8));
        }
        drawCirclePlayer(ctx, px(ux, vy), py(ux, vy), rPlayer, col.body, col.trim, so.nums[slot], false);
      }
    }

    var idleSide = 1 - so.gkOnLine;
    var idlePos = keeperIdleUV(idleSide);
    var idleCol = idleSide === 0 ? so.aCol : so.bCol;
    drawCirclePlayer(ctx, px(idlePos.u, idlePos.v), py(idlePos.u, idlePos.v), rPlayer, idleCol.gk, "#0f172a", "1", false);

    var defCol = so.gkOnLine === 0 ? so.aCol : so.bCol;
    var gkX = px(gkDrawU, gkDrawV), gkY = py(gkDrawU, gkDrawV);
    if (gkDive) {
      ctx.fillStyle = "#f8fafc";
      var gOff = rPlayer * 1.15;
      ctx.beginPath();
      if (horiz) {
        ctx.arc(gkX, gkY - gOff, rPlayer * 0.36, 0, Math.PI * 2);
        ctx.arc(gkX, gkY + gOff, rPlayer * 0.36, 0, Math.PI * 2);
      } else {
        ctx.arc(gkX - gOff, gkY, rPlayer * 0.36, 0, Math.PI * 2);
        ctx.arc(gkX + gOff, gkY, rPlayer * 0.36, 0, Math.PI * 2);
      }
      ctx.fill();
    }
    drawCirclePlayer(ctx, gkX, gkY, rPlayer * 1.05, defCol.gk, "#f8fafc", "1", false);
    if (anim) drawTag(ctx, gkX, gkY + rPlayer, anim.keeperName, false);

    if (activeKicker) {
      var kCol = activeKicker.side === 0 ? so.aCol : so.bCol;
      var kx = px(activeKicker.u, activeKicker.v), ky = py(activeKicker.u, activeKicker.v);
      drawCirclePlayer(ctx, kx, ky, rPlayer * 1.04, kCol.body, kCol.trim, so.nums[activeKicker.slot], true);
      drawTag(ctx, kx, ky - rPlayer, activeKicker.name, true);
    }

    if (ballVis) {
      var bx = px(ballU, ballV), by = py(ballU, ballV), br = rBall * ballScale;
      ctx.fillStyle = "rgba(0,0,0,0.36)";
      ctx.beginPath();
      ctx.arc(bx + 2, by + 2.5, br * 0.95, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#f8fafc";
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.strokeStyle = "#f8fafc";
    ctx.lineWidth = Math.max(3, rBall * 0.95);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(px(uGoal, -goalV), py(uGoal, -goalV));
    ctx.lineTo(px(uNet, -goalV), py(uNet, -goalV));
    ctx.lineTo(px(uNet, goalV), py(uNet, goalV));
    ctx.lineTo(px(uGoal, goalV), py(uGoal, goalV));
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(px(uGoal, -goalV), py(uGoal, -goalV), Math.max(3, rBall * 0.68), 0, Math.PI * 2);
    ctx.arc(px(uGoal, goalV), py(uGoal, goalV), Math.max(3, rBall * 0.68), 0, Math.PI * 2);
    ctx.fill();

    for (var spI = so.sparks.length - 1; spI >= 0; spI--) {
      var sp = so.sparks[spI];
      sp.age += dt;
      sp.u += sp.vu * dt;
      sp.v += sp.vv * dt;
      if (sp.age >= sp.life) { so.sparks.splice(spI, 1); continue; }
      ctx.globalAlpha = 1 - sp.age / sp.life;
      ctx.fillStyle = sp.col;
      ctx.beginPath();
      ctx.arc(px(sp.u, sp.v), py(sp.u, sp.v), 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    if (so.lastFlash && so.winner === -1) {
      so.lastFlash.alpha = Math.max(0, so.lastFlash.alpha - dt * 0.72);
      if (so.lastFlash.alpha > 0.04) {
        ctx.globalAlpha = Math.min(1, so.lastFlash.alpha * 1.4);
        ctx.font = "900 " + clamp(Math.round(Math.min(W, H) * 0.075), 16, 30) + "px system-ui, -apple-system, sans-serif";
        var fw = ctx.measureText(so.lastFlash.text).width + 26;
        var fh = clamp(Math.round(Math.min(W, H) * 0.13), 30, 44);
        ctx.fillStyle = "rgba(2,6,23,0.82)";
        ctx.strokeStyle = so.lastFlash.col;
        ctx.lineWidth = 2.4;
        roundRectPath(ctx, W / 2 - fw / 2, H / 2 - fh / 2, fw, fh, 12);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = so.lastFlash.col;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(so.lastFlash.text, W / 2, H / 2 + 1);
        ctx.globalAlpha = 1;
      }
    }

    if (so.winner !== -1) {
      var wNm = (so.winner === 0 ? so.aName : so.bName).toUpperCase();
      drawBanner(ctx, W, H, "\u2605 GAN\u00d3 " + wNm, "POR PENALES  " + so.goals[0] + " - " + so.goals[1], "#facc15");
    }

    ctx.restore();
  }

  function renderHud() {
    var h = st.hud;
    if (!h) return;
    while (h.firstChild) h.removeChild(h.firstChild);

    if (st.phase === "et" && st.et) {
      var et = st.et;
      h.appendChild(el("span", "", et.aCol.tag));
      h.appendChild(el("strong", "", et.goals[0] + " - " + et.goals[1]));
      h.appendChild(el("span", "", et.bCol.tag));
      var rdEt = el("span", "pc2d-rd et");
      if (et.stage === "intro") rdEt.textContent = "TE 90'";
      else if (et.stage === "half1") rdEt.textContent = "TE 1T \u00b7 " + Math.min(105, Math.floor(90 + (et.clock / ET_HALF_SEC) * 15)) + "'";
      else if (et.stage === "halftime") rdEt.textContent = "ET 105'";
      else if (et.stage === "half2") rdEt.textContent = "TE 2T \u00b7 " + Math.min(120, Math.floor(105 + (et.clock / ET_HALF_SEC) * 15)) + "'";
      else if (et.stage === "to_penalties") rdEt.textContent = "A PENALES";
      else rdEt.textContent = "FINAL TE";
      h.appendChild(rdEt);
      return;
    }

    if (st.phase === "shootout" && st.so) {
      var so = st.so;
      function dots(side) {
        var wrap = el("span", "pc2d-dots");
        var n = Math.max(5, so.kicks[0].length, so.kicks[1].length);
        for (var i = 0; i < n; i++) {
          var d = el("span", "pc2d-dot");
          var k = so.kicks[side][i];
          if (k) d.classList.add(k.outcome === "goal" ? "g" : (k.outcome === "save" ? "s" : "m"));
          wrap.appendChild(d);
        }
        return wrap;
      }
      h.appendChild(el("span", "", so.aCol.tag));
      h.appendChild(dots(0));
      h.appendChild(el("strong", "", so.goals[0] + " - " + so.goals[1]));
      h.appendChild(dots(1));
      h.appendChild(el("span", "", so.bCol.tag));

      var isSd = so.kicks[0].length >= 5 && so.kicks[1].length >= 5 && so.winner === -1;
      var rd = el("span", "pc2d-rd" + (isSd ? " sd" : ""));
      if (so.winner !== -1) rd.textContent = "FINAL";
      else if (isSd) rd.textContent = "M. S\u00daBITA";
      else rd.textContent = "R" + (so.kicks[so.nextSide].length + 1) + "/5";
      h.appendChild(rd);
    }
  }

  function renderBar() {
    if (!st.bar) return;
    while (st.bar.firstChild) st.bar.removeChild(st.bar.firstChild);

    var modes = el("div", "pc2d-modes");

    function makeModeBtn(value, labelTxt) {
      var btn = el("button", "pc2d-mode" + (st.mode === value ? " active" : ""));
      btn.type = "button";
      btn.setAttribute("aria-pressed", st.mode === value ? "true" : "false");
      btn.appendChild(el("span", "pc2d-radio"));
      btn.appendChild(el("span", "", labelTxt));
      btn.addEventListener("click", function () {
        if (st.mode === value) return;
        st.mode = value;
        try {
          localStorage.setItem(STORE_MODE, value);
          localStorage.setItem(OLD_STORE, value === "eliminatoria" ? "1" : "0");
        } catch (e) {}
        if (value === "liga" && st.phase !== "idle") {
          closeOverlay();
          return;
        }
        renderBar();
      });
      return btn;
    }

    modes.appendChild(makeModeBtn("liga", "Partido de liga (sin penales)"));
    modes.appendChild(makeModeBtn("eliminatoria", "Partido de eliminatorias (con tiempo extra y penales en caso de empate)"));
    st.bar.appendChild(modes);

    if (st.phase === "et" && st.et) {
      var subEt = el("div", "pc2d-subctrl");
      var infoEt = el("span", "pc2d-info", "Tiempo extra en curso \u00b7 " + st.et.aName + " vs " + st.et.bName);
      var bEt = el("div", "pc2d-btns");

      var btnPause = el("button", "pc2d-btn", st.paused ? "Seguir" : "Pausar");
      btnPause.type = "button";
      btnPause.addEventListener("click", function () { st.paused = !st.paused; renderBar(); });

      var btnSpd = el("button", "pc2d-btn", st.speed + "x");
      btnSpd.type = "button";
      btnSpd.addEventListener("click", function () {
        st.speed = st.speed === 1 ? 2 : (st.speed === 2 ? 3 : 1);
        renderBar();
      });

      var btnBack = el("button", "pc2d-btn", "\u2190 Volver");
      btnBack.type = "button";
      btnBack.addEventListener("click", closeOverlay);

      if (st.et.stage !== "done") {
        bEt.appendChild(btnPause);
        bEt.appendChild(btnSpd);
      }
      bEt.appendChild(btnBack);
      subEt.appendChild(infoEt);
      subEt.appendChild(bEt);
      st.bar.appendChild(subEt);
    } else if (st.phase === "shootout" && st.so) {
      var so = st.so;
      var subSo = el("div", "pc2d-subctrl");
      var pTxt = "Previa tanda: " + (so.probs.pA * 100).toFixed(1) + "% vs " + ((1 - so.probs.pA) * 100).toFixed(1) + "%";
      var infoSo = el("span", "pc2d-info", pTxt);
      var bSo = el("div", "pc2d-btns");

      if (so.winner === -1) {
        var btnKick = el("button", "pc2d-btn pc2d-btn-go", "Patear");
        btnKick.type = "button";
        btnKick.disabled = !!so.anim;
        btnKick.addEventListener("click", startNextKick);

        var btnAuto = el("button", "pc2d-btn", so.autoPlay ? "Pausar" : "Auto");
        btnAuto.type = "button";
        btnAuto.addEventListener("click", function () {
          so.autoPlay = !so.autoPlay;
          st.paused = false;
          if (so.autoPlay && !so.anim && so.winner === -1) startNextKick();
          renderBar();
        });

        var btnSpd2 = el("button", "pc2d-btn", st.speed + "x");
        btnSpd2.type = "button";
        btnSpd2.addEventListener("click", function () {
          st.speed = st.speed === 1 ? 2 : (st.speed === 2 ? 3 : 1);
          renderBar();
        });

        bSo.appendChild(btnKick);
        bSo.appendChild(btnAuto);
        bSo.appendChild(btnSpd2);
      }

      var btnBack2 = el("button", "pc2d-btn", "\u2190 Volver");
      btnBack2.type = "button";
      btnBack2.addEventListener("click", closeOverlay);
      bSo.appendChild(btnBack2);

      subSo.appendChild(infoSo);
      subSo.appendChild(bSo);
      st.bar.appendChild(subSo);
    }
  }

  function loopStart() {
    cancelAnimationFrame(st.rafId);
    var prev = performance.now();
    function tick(now) {
      if (st.phase === "idle") return;
      var dt = Math.min(0.05, Math.max(0.001, (now - prev) / 1000));
      prev = now;
      if (st.phase === "et") renderEtFrame(dt);
      else if (st.phase === "shootout") renderShootoutFrame(dt);
      st.rafId = requestAnimationFrame(tick);
    }
    st.rafId = requestAnimationFrame(tick);
  }

  function startExtraTime(aName, bName, tiedGoals) {
    if (!ensureLayer()) return;
    st.phase = "et";
    st.paused = false;
    st.et = initEtState(aName, bName, tiedGoals);
    st.so = null;
    renderHud();
    renderBar();
    loopStart();
  }

  function openShootoutInternal(aName, bName, autoPlay) {
    if (!ensureLayer()) return;
    st.phase = "shootout";
    st.paused = false;
    st.et = null;
    st.so = buildShootoutState(aName, bName, autoPlay);
    renderHud();
    renderBar();
    loopStart();
    if (autoPlay) {
      setTimeout(function () {
        if (st.phase === "shootout" && st.so && st.so.autoPlay && !st.so.anim && st.so.winner === -1) {
          startNextKick();
        }
      }, 450);
    }
  }

  function closeOverlay() {
    st.phase = "idle";
    st.paused = false;
    st.et = null;
    st.so = null;
    cancelAnimationFrame(st.rafId);
    if (st.layer) st.layer.style.display = "none";
    renderBar();
  }

  function mountBar() {
    var simC = findSimCanvas();
    if (!simC || !simC.parentElement) return;
    st.simCanvas = simC;
    st.simContainer = findSimContainer(simC);
    injectStyles();

    var existing = document.getElementById(BAR_ID);
    if (existing) {
      st.bar = existing;
      if (existing.nextSibling !== simC && existing.parentElement === simC.parentElement) {
        simC.parentElement.insertBefore(existing, simC);
      }
      return;
    }

    var bar = el("div", "pc2d-bar");
    bar.id = BAR_ID;
    simC.parentElement.insertBefore(bar, simC);
    st.bar = bar;
    st.wasFinishedAtMount = !!isTiedFinalNow();
    renderBar();
  }

  function checkAuto() {
    if (st.phase !== "idle") return;
    if (Date.now() - st.mountedAt < 1400) return;

    var res = isTiedFinalNow();
    if (!res) {
      st.notFinalStreak += 1;
      if (st.notFinalStreak >= 3) {
        st.wasFinishedAtMount = false;
        st.lastAutoSig = "";
      }
      return;
    }
    st.notFinalStreak = 0;

    if (st.mode !== "eliminatoria") return;
    if (st.wasFinishedAtMount || res.sig === st.lastAutoSig) return;

    st.lastAutoSig = res.sig;
    setTimeout(function () {
      if (st.mode === "eliminatoria" && st.phase === "idle") {
        startExtraTime(res.pair[0], res.pair[1], res.goals);
      }
    }, 900);
  }

  function init() {
    loadPenalesJson().then(function () {
      mountBar();
    });
    mountBar();
    var obs = new MutationObserver(function () {
      if (!document.getElementById(BAR_ID)) mountBar();
      checkAuto();
    });
    obs.observe(document.body, { childList: true, subtree: true, characterData: true });
    window.addEventListener("resize", function () { if (st.phase !== "idle") syncOverlayBounds(); });
    setInterval(function () {
      if (!document.getElementById(BAR_ID)) mountBar();
      checkAuto();
    }, 1000);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
