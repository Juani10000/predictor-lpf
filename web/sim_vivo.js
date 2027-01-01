/* === SIMULADOR EN VIVO 2D v2 (XI real probable + Formaciones con remeritas) === */
(function () {
  "use strict";

  var MT_SHOT_IDX = {"side": 0, "min": 5, "x": 1, "y": 2, "xg": 3, "xgot": 4, "inBox": 9, "onTgt": 10};
  var DW_TEAM_KEY = "equipos";

  var RHO_DC = -0.08;
  var BASE_LAM_L = 1.24;
  var BASE_LAM_V = 0.94;

  var CLUB_KITS = {
    "river plate": { p: "#f8fafc", s: "#dc2626", t: "#111827", a: "#111827", as: "#dc2626", at: "#f8fafc" },
    "boca juniors": { p: "#0d2b6b", s: "#fbbf24", t: "#fef08a", a: "#f8fafc", as: "#0d2b6b", at: "#0d2b6b" },
    "racing club": { p: "#67b7dc", s: "#ffffff", t: "#0b2545", a: "#0b2545", as: "#67b7dc", at: "#f8fafc" },
    "independiente": { p: "#c81e1e", s: "#ffffff", t: "#ffffff", a: "#0f172a", as: "#c81e1e", at: "#f8fafc" },
    "san lorenzo": { p: "#1d3b8b", s: "#c81e1e", t: "#ffffff", a: "#f8fafc", as: "#1d3b8b", at: "#1d3b8b" },
    "huracan": { p: "#f8fafc", s: "#dc2626", t: "#991b1b", a: "#dc2626", as: "#ffffff", at: "#ffffff" },
    "estudiantes": { p: "#dc2626", s: "#ffffff", t: "#ffffff", a: "#111827", as: "#dc2626", at: "#f8fafc" },
    "gimnasia lp": { p: "#f8fafc", s: "#1e3a8a", t: "#1e3a8a", a: "#1e3a8a", as: "#ffffff", at: "#ffffff" },
    "velez sarsfield": { p: "#f8fafc", s: "#1d4ed8", t: "#1d4ed8", a: "#1e3a8a", as: "#ffffff", at: "#ffffff" },
    "argentinos jrs": { p: "#dc2626", s: "#ffffff", t: "#ffffff", a: "#f8fafc", as: "#dc2626", at: "#b91c1c" },
    "rosario central": { p: "#1d4ed8", s: "#facc15", t: "#fef08a", a: "#facc15", as: "#1d4ed8", at: "#1e3a8a" },
    "newells": { p: "#b91c1c", s: "#111827", t: "#ffffff", a: "#f8fafc", as: "#b91c1c", at: "#111827" },
    "newell s old boys": { p: "#b91c1c", s: "#111827", t: "#ffffff", a: "#f8fafc", as: "#b91c1c", at: "#111827" },
    "talleres": { p: "#1e3a8a", s: "#ffffff", t: "#ffffff", a: "#f8fafc", as: "#1e3a8a", at: "#1e3a8a" },
    "belgrano": { p: "#38bdf8", s: "#0f172a", t: "#0b1929", a: "#111827", as: "#38bdf8", at: "#f8fafc" },
    "instituto": { p: "#dc2626", s: "#ffffff", t: "#ffffff", a: "#111827", as: "#dc2626", at: "#f8fafc" },
    "lanus": { p: "#7f1d1d", s: "#f8fafc", t: "#fef2f2", a: "#f8fafc", as: "#7f1d1d", at: "#7f1d1d" },
    "banfield": { p: "#15803d", s: "#ffffff", t: "#ffffff", a: "#f8fafc", as: "#15803d", at: "#14532d" },
    "defensa y justicia": { p: "#facc15", s: "#15803d", t: "#14532d", a: "#15803d", as: "#facc15", at: "#fef08a" },
    "tigre": { p: "#1e3a8a", s: "#dc2626", t: "#ffffff", a: "#f8fafc", as: "#1e3a8a", at: "#1e3a8a" },
    "platense": { p: "#f8fafc", s: "#78350f", t: "#78350f", a: "#78350f", as: "#ffffff", at: "#ffffff" },
    "union": { p: "#dc2626", s: "#ffffff", t: "#ffffff", a: "#1e3a8a", as: "#dc2626", at: "#ffffff" },
    "atletico tucuman": { p: "#38bdf8", s: "#ffffff", t: "#0b2545", a: "#0f172a", as: "#38bdf8", at: "#f8fafc" },
    "central cordoba": { p: "#111827", s: "#ffffff", t: "#ffffff", a: "#f8fafc", as: "#111827", at: "#111827" },
    "godoy cruz": { p: "#1d4ed8", s: "#ffffff", t: "#ffffff", a: "#0f172a", as: "#38bdf8", at: "#ffffff" },
    "independiente rivadavia": { p: "#1e3a8a", s: "#f8fafc", t: "#ffffff", a: "#f8fafc", as: "#1e3a8a", at: "#1e3a8a" },
    "sarmiento": { p: "#15803d", s: "#ffffff", t: "#ffffff", a: "#f8fafc", as: "#15803d", at: "#14532d" },
    "barracas central": { p: "#dc2626", s: "#ffffff", t: "#ffffff", a: "#1e293b", as: "#dc2626", at: "#f8fafc" },
    "deportivo riestra": { p: "#111827", s: "#f8fafc", t: "#f8fafc", a: "#f8fafc", as: "#111827", at: "#111827" },
    "aldosivi": { p: "#facc15", s: "#15803d", t: "#14532d", a: "#15803d", as: "#facc15", at: "#fef08a" },
    "san martin sj": { p: "#15803d", s: "#111827", t: "#ffffff", a: "#f8fafc", as: "#15803d", at: "#111827" },
    "san martin tucuman": { p: "#dc2626", s: "#ffffff", t: "#ffffff", a: "#111827", as: "#dc2626", at: "#ffffff" },
    "colon": { p: "#b91c1c", s: "#111827", t: "#ffffff", a: "#f8fafc", as: "#b91c1c", at: "#111827" },
    "gimnasia mendoza": { p: "#111827", s: "#ffffff", t: "#ffffff", a: "#f8fafc", as: "#111827", at: "#111827" }
  };

  var FORMATIONS = {
    "4-3-3": [
      { n: 1, r: "ARQ", ax: 0.085, ay: 0.50 },
      { n: 4, r: "DEF", ax: 0.27, ay: 0.14 }, { n: 2, r: "DEF", ax: 0.25, ay: 0.38 },
      { n: 6, r: "DEF", ax: 0.25, ay: 0.62 }, { n: 3, r: "DEF", ax: 0.27, ay: 0.86 },
      { n: 5, r: "MED", ax: 0.50, ay: 0.50 }, { n: 8, r: "MED", ax: 0.52, ay: 0.24 }, { n: 10, r: "MED", ax: 0.52, ay: 0.76 },
      { n: 7, r: "DEL", ax: 0.76, ay: 0.18 }, { n: 9, r: "DEL", ax: 0.79, ay: 0.50 }, { n: 11, r: "DEL", ax: 0.76, ay: 0.82 }
    ],
    "4-4-2": [
      { n: 1, r: "ARQ", ax: 0.085, ay: 0.50 },
      { n: 4, r: "DEF", ax: 0.27, ay: 0.14 }, { n: 2, r: "DEF", ax: 0.25, ay: 0.38 },
      { n: 6, r: "DEF", ax: 0.25, ay: 0.62 }, { n: 3, r: "DEF", ax: 0.27, ay: 0.86 },
      { n: 7, r: "MED", ax: 0.52, ay: 0.14 }, { n: 5, r: "MED", ax: 0.49, ay: 0.38 },
      { n: 8, r: "MED", ax: 0.49, ay: 0.62 }, { n: 11, r: "MED", ax: 0.52, ay: 0.86 },
      { n: 9, r: "DEL", ax: 0.78, ay: 0.36 }, { n: 10, r: "DEL", ax: 0.76, ay: 0.64 }
    ]
  };

  var st = {
    dataReady: false,
    loading: false,
    datosWeb: null,
    mapaTiros: null,
    plantelesXi: null,
    xiByNorm: {},
    teams: [],
    teamsByNorm: {},
    homeName: "",
    awayName: "",
    neutral: false,
    view: "lineups", // "lineups" | "live"
    luMobileSide: 0,
    mode: "key",
    speed: 1,
    playing: false,
    muted: true,
    sideTab: "feed",
    audioCtx: null,
    overlayEl: null,
    canvasEl: null,
    ctx: null,
    rafId: 0,
    lastTs: 0,
    match: null,
    sim: null
  };

  function norm(s) {
    return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
  function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function rand(lo, hi) { return lo + Math.random() * (hi - lo); }
  function esc(s) {
    return String(s || "").replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
    });
  }

  function shortSurname(rawName, fallback) {
    var s = String(rawName || "").trim();
    if (!s) return fallback;
    var parts = s.replace(/\./g, "").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return fallback;
    var last = parts[parts.length - 1];
    if (last.length === 1 && parts.length > 1) last = parts[parts.length - 2];
    if (parts.length >= 2 && /^(jr|sr|ii|iii|iv)$/i.test(last)) last = parts[parts.length - 2];
    if (parts.length >= 3 && /^(de|la|del|san|los|las|da|do)$/i.test(parts[parts.length - 2])) {
      last = parts[parts.length - 2] + " " + last;
    }
    if (last.length > 11) last = last.slice(0, 10) + ".";
    return last.toUpperCase();
  }

  function hexToRgb(h) {
    var m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(h || "");
    return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [128, 128, 128];
  }
  function colorDist(c1, c2) {
    var a = hexToRgb(c1), b = hexToRgb(c2);
    return Math.sqrt(Math.pow(a[0] - b[0], 2) + Math.pow(a[1] - b[1], 2) + Math.pow(a[2] - b[2], 2));
  }
  function getKitFor(name) {
    var n = norm(name);
    if (CLUB_KITS[n]) return CLUB_KITS[n];
    var keys = Object.keys(CLUB_KITS);
    for (var i = 0; i < keys.length; i++) {
      if (n.indexOf(keys[i]) !== -1 || keys[i].indexOf(n) !== -1) return CLUB_KITS[keys[i]];
    }
    return { p: "#2563eb", s: "#ffffff", t: "#ffffff", a: "#f8fafc", as: "#2563eb", at: "#0f172a" };
  }
  function resolveKits(homeName, awayName) {
    var kh = getKitFor(homeName), ka = getKitFor(awayName);
    var homeKit = { p: kh.p, s: kh.s, t: kh.t }, awayKit = { p: ka.p, s: ka.s, t: ka.t };
    if (colorDist(homeKit.p, awayKit.p) < 120) {
      awayKit = { p: ka.a, s: ka.as, t: ka.at };
      if (colorDist(homeKit.p, awayKit.p) < 110) {
        awayKit = colorDist(homeKit.p, "#f8fafc") > 140
          ? { p: "#f8fafc", s: "#1e293b", t: "#0f172a" }
          : { p: "#0f172a", s: "#fbbf24", t: "#fef08a" };
      }
    }
    return { home: homeKit, away: awayKit };
  }

  function jerseySvg(kit, num, isGk, isCap) {
    var body = isGk ? "#84cc16" : kit.p;
    var trim = isGk ? "#0f172a" : kit.s;
    var txt = isGk ? "#0f172a" : kit.t;
    var strokeCol = colorDist(body, "#f8fafc") < 35 ? "#334155" : trim;
    return '<svg class="sv-jersey-svg" viewBox="0 0 64 58" aria-hidden="true">' +
      '<path d="M18 4 L25 4 C27 9 37 9 39 4 L46 4 L60 15 L52 26 L45 21 L45 54 L19 54 L19 21 L12 26 L4 15 Z" ' +
        'fill="' + esc(body) + '" stroke="' + esc(strokeCol) + '" stroke-width="2.6" stroke-linejoin="round"/>' +
      '<path d="M22 6 L26 6 L26 52 L22 52 Z" fill="' + esc(trim) + '" opacity="0.24"/>' +
      '<path d="M38 6 L42 6 L42 52 L38 52 Z" fill="' + esc(trim) + '" opacity="0.24"/>' +
      '<path d="M25 4 C27 10 37 10 39 4" fill="none" stroke="' + esc(strokeCol) + '" stroke-width="2.2"/>' +
      '<text x="32" y="36" text-anchor="middle" dominant-baseline="middle" font-size="19" font-weight="900" font-family="system-ui,-apple-system,sans-serif" fill="' + esc(txt) + '">' + esc(String(num)) + '</text>' +
      (isCap ? '<circle cx="48" cy="46" r="7.5" fill="#fbbf24" stroke="#0f172a" stroke-width="1.5"/><text x="48" y="46.5" text-anchor="middle" dominant-baseline="middle" font-size="9" font-weight="900" fill="#0f172a">C</text>' : '') +
    '</svg>';
  }

  function ensureAudio() {
    if (st.muted) return null;
    if (!st.audioCtx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { st.audioCtx = new AC(); } catch (_e) { return null; }
    }
    if (st.audioCtx.state === "suspended") { try { st.audioCtx.resume(); } catch (_e) {} }
    return st.audioCtx;
  }

  function playSfx(kind) {
    var ac = ensureAudio();
    if (!ac) return;
    var now = ac.currentTime;
    try {
      if (kind === "whistle" || kind === "whistle_long") {
        var dur = kind === "whistle_long" ? 0.42 : 0.2;
        var o = ac.createOscillator(), g = ac.createGain(), lfo = ac.createOscillator(), lg = ac.createGain();
        o.type = "triangle"; o.frequency.setValueAtTime(2680, now);
        lfo.frequency.setValueAtTime(34, now); lg.gain.setValueAtTime(90, now);
        lfo.connect(lg); lg.connect(o.frequency);
        g.gain.setValueAtTime(0.0001, now); g.gain.exponentialRampToValueAtTime(0.08, now + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        o.connect(g); g.connect(ac.destination); o.start(now); lfo.start(now); o.stop(now + dur + 0.02); lfo.stop(now + dur + 0.02);
      } else if (kind === "kick") {
        var o2 = ac.createOscillator(), g2 = ac.createGain();
        o2.type = "sine"; o2.frequency.setValueAtTime(165, now); o2.frequency.exponentialRampToValueAtTime(52, now + 0.09);
        g2.gain.setValueAtTime(0.11, now); g2.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
        o2.connect(g2); g2.connect(ac.destination); o2.start(now); o2.stop(now + 0.12);
      } else if (kind === "post") {
        [760, 1130].forEach(function (freq) {
          var op = ac.createOscillator(), gp = ac.createGain();
          op.type = "square"; op.frequency.setValueAtTime(freq, now);
          gp.gain.setValueAtTime(0.045, now); gp.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
          op.connect(gp); gp.connect(ac.destination); op.start(now); op.stop(now + 0.3);
        });
      } else if (kind === "goal") {
        var len = Math.floor(ac.sampleRate * 1.4);
        var buf = ac.createBuffer(1, len, ac.sampleRate), ch = buf.getChannelData(0);
        for (var i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
        var src = ac.createBufferSource(); src.buffer = buf;
        var flt = ac.createBiquadFilter(); flt.type = "bandpass"; flt.frequency.value = 620; flt.Q.value = 0.7;
        var gg = ac.createGain();
        gg.gain.setValueAtTime(0.001, now); gg.gain.linearRampToValueAtTime(0.16, now + 0.18); gg.gain.exponentialRampToValueAtTime(0.001, now + 1.35);
        src.connect(flt); flt.connect(gg); gg.connect(ac.destination); src.start(now); src.stop(now + 1.4);
      }
    } catch (_e) {}
  }

  function pickNum(obj, keys) {
    for (var i = 0; i < keys.length; i++) {
      var v = obj[keys[i]];
      if (v !== undefined && v !== null && v !== "" && isFinite(Number(v))) return Number(v);
    }
    return null;
  }
  function pickStr(obj, keys) {
    for (var i = 0; i < keys.length; i++) {
      var v = obj[keys[i]];
      if (typeof v === "string" && v.trim()) return v.trim();
    }
    return "";
  }

  function extractTeamEntriesFromDatosWeb(dw) {
    var out = {};
    if (!dw || typeof dw !== "object") return out;
    var cand = (DW_TEAM_KEY && dw[DW_TEAM_KEY]) || dw.equipos || dw.clubes || dw.ranking || dw.teams || dw.tabla || dw.fuerzas;
    if (!cand) return out;
    var list = Array.isArray(cand) ? cand : Object.keys(cand).map(function (k) {
      var v = cand[k];
      if (!v || typeof v !== "object") return null;
      var cp = Object.assign({}, v);
      if (!cp.nombre && !cp.equipo && !cp.name && !cp.n) cp.nombre = k;
      return cp;
    }).filter(Boolean);
    list.forEach(function (row) {
      var name = pickStr(row, ["nombre", "equipo", "team", "name", "club", "n"]);
      if (!name) return;
      out[norm(name)] = {
        name: name,
        shield: pickStr(row, ["escudo", "logo", "img", "shield", "e"]),
        elo: pickNum(row, ["elo", "rating", "elo_actual", "puntos_elo"]),
        atk: pickNum(row, ["ataque", "atk", "att", "ataque_dc", "atq", "fuerza_ataque"]),
        def: pickNum(row, ["defensa", "def", "defensa_dc", "fuerza_defensa"])
      };
    });
    return out;
  }

  function extractFromMapaTiros(mt) {
    var out = {};
    if (!mt || !Array.isArray(mt.equipos) || !Array.isArray(mt.partidos)) return out;
    var meta = mt.meta || {};
    var pw = Number(meta.pitch_w) || 105, ph = Number(meta.pitch_h) || 68;
    var idx = MT_SHOT_IDX || {};
    var pKey = (idx.player_key && Array.isArray(meta[idx.player_key])) ? idx.player_key : (Array.isArray(meta.players) ? "players" : (Array.isArray(meta.jugadores) ? "jugadores" : ""));
    var playersList = pKey ? meta[pKey] : null;
    var hasCoords = typeof idx.x === "number" && typeof idx.y === "number";
    var hasPlIdx = typeof idx.player_idx === "number" && playersList;
    var hasXgIdx = typeof idx.xg === "number";

    var eqAgg = mt.equipos.map(function (eq) {
      return { name: eq.n, shield: eq.e || "", pj: 0, shotsFor: 0, sotFor: 0, xgFor: 0, xgAg: 0, gAg: 0, xgotAg: 0, players: {}, playersByNorm: {}, zones: [] };
    });

    mt.partidos.forEach(function (m) {
      var L = eqAgg[m.l], V = eqAgg[m.v];
      if (!L || !V) return;
      L.pj++; V.pj++;
      var shots = Array.isArray(m.t) ? m.t : [];
      for (var j = 0; j < shots.length; j++) {
        var r = shots[j], target = r[0] === 0 ? L : V;
        target.shotsFor++;
        if (hasPlIdx) {
          var pn = playersList[r[idx.player_idx]];
          if (pn && typeof pn === "string") {
            var sxg = hasXgIdx && isFinite(Number(r[idx.xg])) ? Number(r[idx.xg]) : 0.08;
            if (!target.players[pn]) target.players[pn] = { n: pn, t: 0, xg: 0 };
            target.players[pn].t++; target.players[pn].xg += sxg;
          }
        }
        if (hasCoords && target.zones.length < 180) {
          var rx = Number(r[idx.x]), ry = Number(r[idx.y]);
          if (isFinite(rx) && isFinite(ry)) {
            var nx = rx / pw, ny = ry / ph;
            if (nx < 0.5) { nx = 1 - nx; ny = 1 - ny; }
            target.zones.push([clamp(nx, 0.55, 0.985), clamp(ny, 0.08, 0.92), hasXgIdx ? Number(r[idx.xg]) || 0.09 : 0.09]);
          }
        }
      }
      L.sotFor += Number(m.sotl) || 0; V.sotFor += Number(m.sotv) || 0;
      L.xgFor += Number(m.xgl) || 0; L.xgAg += Number(m.xgv) || 0;
      V.xgFor += Number(m.xgv) || 0; V.xgAg += Number(m.xgl) || 0;
      L.gAg += Number(m.gv) || 0; V.gAg += Number(m.gl) || 0;
      L.xgotAg += Number(m.xgotv) || 0; V.xgotAg += Number(m.xgotl) || 0;
    });

    eqAgg.forEach(function (a) {
      if (!a.name) return;
      var pj = Math.max(1, a.pj);
      var byNorm = {};
      Object.keys(a.players).forEach(function (k) {
        var pl = a.players[k];
        byNorm[norm(pl.n)] = pl.t;
        byNorm[norm(shortSurname(pl.n, ""))] = Math.max(byNorm[norm(shortSurname(pl.n, ""))] || 0, pl.t);
      });
      var topPl = Object.keys(a.players).map(function (k) { return a.players[k]; })
        .sort(function (x, y) { return y.t - x.t || y.xg - x.xg; }).slice(0, 12)
        .map(function (p) { return { name: shortSurname(p.n, "JUG"), full: p.n, weight: Math.max(1, p.t) }; });
      out[norm(a.name)] = {
        name: a.name, shield: a.shield, pj: a.pj,
        shotsPG: a.pj ? clamp(a.shotsFor / pj, 6.5, 19.5) : 11.5,
        xgForPG: a.pj ? clamp(a.xgFor / pj, 0.55, 2.2) : 1.09,
        xgAgPG: a.pj ? clamp(a.xgAg / pj, 0.55, 2.1) : 1.09,
        sotRate: a.shotsFor > 0 ? clamp(a.sotFor / a.shotsFor, 0.22, 0.52) : 0.34,
        gkFactor: (a.pj >= 4 && a.xgotAg > 2) ? clamp(1 + (a.xgotAg - a.gAg) / (a.xgotAg * 3.5), 0.85, 1.18) : 1.0,
        shooters: topPl, shooterWeightByNorm: byNorm, zones: a.zones
      };
    });
    return out;
  }

  function findXiForTeam(name) {
    var n = norm(name);
    if (st.xiByNorm[n]) return st.xiByNorm[n];
    var keys = Object.keys(st.xiByNorm);
    for (var i = 0; i < keys.length; i++) {
      if (keys[i].indexOf(n) !== -1 || n.indexOf(keys[i]) !== -1) return st.xiByNorm[keys[i]];
    }
    return null;
  }

  function buildTeamsCatalog(dw, mt, px) {
    st.xiByNorm = {};
    if (px && px.equipos && typeof px.equipos === "object") {
      Object.keys(px.equipos).forEach(function (nm) {
        var entry = px.equipos[nm];
        if (entry && Array.isArray(entry.titulares) && entry.titulares.length === 11) {
          st.xiByNorm[norm(nm)] = entry;
        }
      });
    }

    var fromDw = extractTeamEntriesFromDatosWeb(dw);
    var fromMt = extractFromMapaTiros(mt);
    var keys = {};
    Object.keys(fromDw).forEach(function (k) { keys[k] = true; });
    Object.keys(fromMt).forEach(function (k) { keys[k] = true; });
    Object.keys(st.xiByNorm).forEach(function (k) { keys[k] = true; });

    var elos = Object.keys(fromDw).map(function (k) { return fromDw[k].elo; }).filter(function (x) { return x !== null; });
    var avgElo = elos.length ? elos.reduce(function (s, x) { return s + x; }, 0) / elos.length : 1500;

    var teams = [], byNorm = {};
    Object.keys(keys).forEach(function (k) {
      var d = fromDw[k] || {}, m = fromMt[k] || {}, xi = st.xiByNorm[k] || {};
      var name = d.name || m.name || xi.nombre;
      if (!name) return;
      var t = {
        key: k, name: name, shield: d.shield || m.shield || xi.escudo || "",
        elo: (d.elo !== null && d.elo !== undefined) ? d.elo : avgElo,
        atkRaw: (d.atk !== null && d.atk !== undefined) ? d.atk : null,
        defRaw: (d.def !== null && d.def !== undefined) ? d.def : null,
        shotsPG: m.shotsPG || 11.5, xgForPG: m.xgForPG || 1.09, xgAgPG: m.xgAgPG || 1.09,
        sotRate: m.sotRate || 0.34, gkFactor: m.gkFactor || 1.0,
        shooters: m.shooters || [], shooterWeightByNorm: m.shooterWeightByNorm || {},
        zones: m.zones || [], pj: m.pj || 0
      };
      teams.push(t); byNorm[k] = t;
    });

    teams.sort(function (a, b) { return a.name.localeCompare(b.name); });
    st.teams = teams;
    st.teamsByNorm = byNorm;
  }

  function findTeam(name) {
    if (!name) return st.teams[0] || null;
    var n = norm(name);
    if (st.teamsByNorm[n]) return st.teamsByNorm[n];
    for (var i = 0; i < st.teams.length; i++) {
      if (st.teams[i].key.indexOf(n) !== -1 || n.indexOf(st.teams[i].key) !== -1) return st.teams[i];
    }
    return st.teams[0] || null;
  }

  function loadAllData() {
    if (st.dataReady || st.loading) return Promise.resolve();
    st.loading = true;
    var fJson = function (u) { return fetch(u, { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); };
    return Promise.all([fJson("./datos_web.json"), fJson("./mapa_tiros.json"), fJson("./planteles_xi.json")]).then(function (res) {
      st.datosWeb = res[0]; st.mapaTiros = res[1]; st.plantelesXi = res[2];
      buildTeamsCatalog(res[0], res[1], res[2]);
      st.loading = false; st.dataReady = true;
    });
  }

  function fact(n) { var r = 1; for (var i = 2; i <= n; i++) r *= i; return r; }
  function pois(k, lam) { return Math.exp(-lam) * Math.pow(lam, k) / fact(k); }
  function tauDC(x, y, lh, la, rho) {
    if (x === 0 && y === 0) return Math.max(0.01, 1 - lh * la * rho);
    if (x === 0 && y === 1) return Math.max(0.01, 1 + lh * rho);
    if (x === 1 && y === 0) return Math.max(0.01, 1 + la * rho);
    if (x === 1 && y === 1) return Math.max(0.01, 1 - rho);
    return 1.0;
  }
  function dixonColes1X2(lh, la, rho) {
    var sum = 0, pL = 0, pE = 0, pV = 0;
    for (var x = 0; x <= 9; x++) {
      var px = pois(x, lh);
      for (var y = 0; y <= 9; y++) {
        var p = px * pois(y, la) * tauDC(x, y, lh, la, rho);
        sum += p; if (x > y) pL += p; else if (x === y) pE += p; else pV += p;
      }
    }
    return sum > 0 ? { pL: pL / sum, pE: pE / sum, pV: pV / sum } : { pL: 0.42, pE: 0.30, pV: 0.28 };
  }

  function computeMatchExpectations(home, away, neutral) {
    var avgXg = st.teams.length ? (st.teams.reduce(function (s, t) { return s + t.xgForPG; }, 0) / st.teams.length || 1.09) : 1.09;
    var hXgMult = Math.sqrt(clamp((home.xgForPG / avgXg) * (away.xgAgPG / avgXg), 0.45, 2.3));
    var aXgMult = Math.sqrt(clamp((away.xgForPG / avgXg) * (home.xgAgPG / avgXg), 0.45, 2.3));
    var eloDiff = (home.elo - away.elo) / 260;
    var wXg = (home.pj >= 4 && away.pj >= 4) ? 0.58 : 0.25;
    var baseL = neutral ? 1.09 : BASE_LAM_L, baseV = neutral ? 1.09 : BASE_LAM_V;
    var lamL = baseL * lerp(Math.exp(clamp(eloDiff * 0.42, -0.75, 0.75)), hXgMult, wXg);
    var lamV = baseV * lerp(Math.exp(clamp(-eloDiff * 0.42, -0.75, 0.75)), aXgMult, wXg);
    if (home.atkRaw !== null && away.defRaw !== null && Math.abs(home.atkRaw) < 3 && Math.abs(away.defRaw) < 3) {
      lamL = lerp(lamL, baseL * Math.exp(clamp(home.atkRaw - away.defRaw, -1.0, 1.0)), 0.45);
      lamV = lerp(lamV, baseV * Math.exp(clamp((away.atkRaw || 0) - (home.defRaw || 0), -1.0, 1.0)), 0.45);
    }
    lamL = clamp(lamL, 0.42, 2.75); lamV = clamp(lamV, 0.35, 2.55);
    var probs = dixonColes1X2(lamL, lamV, RHO_DC);
    return { lamL: lamL, lamV: lamV, pL: probs.pL, pE: probs.pE, pV: probs.pV };
  }

  function buildLineup(team, side, kit) {
    var xi = findXiForTeam(team.name);
    if (xi && Array.isArray(xi.titulares) && xi.titulares.length === 11) {
      var wtMap = team.shooterWeightByNorm || {};
      return {
        isReal: true,
        formName: xi.formacion || "4-3-3",
        coach: xi.dt || "",
        pjAnalizados: xi.pj_analizados || 0,
        ultimoPartido: xi.ultimo_partido || "",
        suplentes: xi.suplentes || [],
        players: xi.titulares.map(function (pl, idx) {
          var pos = pl.pos || "MED";
          var ax = clamp(Number(pl.ax) || 0.5, 0.06, 0.88);
          var ay = clamp(Number(pl.ay) || 0.5, 0.12, 0.88);
          var baseW = pos === "DEL" ? 10 : (pos === "MED" ? 5 : (pos === "DEF" ? 1.5 : 0));
          var apiW = wtMap[norm(pl.name)] || wtMap[norm(pl.short)] || 0;
          var shW = pos === "ARQ" ? 0 : Math.max(baseW, apiW * 1.4);
          return {
            id: side + "_" + idx, side: side, idx: idx,
            num: pl.num || (pos === "ARQ" ? 1 : idx + 1),
            role: pos, roleDetail: pl.role || pos,
            name: pl.short || shortSurname(pl.name, pos),
            fullName: pl.name,
            captain: !!pl.captain,
            prob: pl.prob || null,
            shotWeight: shW,
            axMini: ax, ayMini: ay,
            baseX: pos === "ARQ" ? 0.045 : lerp(0.14, 0.57, clamp((ax - 0.18) / 0.68, 0, 1)),
            baseY: ay,
            x: pos === "ARQ" ? 0.045 : lerp(0.14, 0.57, clamp((ax - 0.18) / 0.68, 0, 1)),
            y: ay,
            yellow: 0, red: false, exitTarget: null, kit: kit
          };
        })
      };
    }

    // Respaldo (si todavia no se genero planteles_xi.json): rematadores de mapa_tiros + rol
    var slots = FORMATIONS[(team.name.length % 2 === 0) ? "4-3-3" : "4-4-2"];
    var shooters = (team.shooters || []).slice();
    var assignOrder = [9, 10, 7, 11, 8, 5, 4, 3, 2, 6], assigned = {}, si = 0;
    assignOrder.forEach(function (num) { if (si < shooters.length) { assigned[num] = shooters[si]; si++; } });
    return {
      isReal: false,
      formName: (team.name.length % 2 === 0) ? "4-3-3" : "4-4-2",
      coach: "",
      pjAnalizados: 0,
      ultimoPartido: "",
      suplentes: [],
      players: slots.map(function (sl, idx) {
        var rp = assigned[sl.n];
        return {
          id: side + "_" + idx, side: side, idx: idx, num: sl.n,
          role: sl.r, roleDetail: sl.r,
          name: rp ? rp.name : sl.r,
          fullName: rp ? rp.full : (sl.r + " #" + sl.n),
          captain: false, prob: null,
          shotWeight: rp ? Math.max(2, rp.weight) : (sl.r === "DEL" ? 9 : (sl.r === "MED" ? 4 : (sl.r === "DEF" ? 1 : 0))),
          axMini: sl.ax, ayMini: sl.ay,
          baseX: sl.r === "ARQ" ? 0.045 : lerp(0.14, 0.57, clamp((sl.ax - 0.18) / 0.68, 0, 1)),
          baseY: sl.ay,
          x: sl.r === "ARQ" ? 0.045 : lerp(0.14, 0.57, clamp((sl.ax - 0.18) / 0.68, 0, 1)),
          y: sl.ay,
          yellow: 0, red: false, exitTarget: null, kit: kit
        };
      })
    };
  }

  function pickShooter(players) {
    var cands = players.filter(function (p) { return !p.red && p.role !== "ARQ"; });
    if (!cands.length) return players[0];
    var total = cands.reduce(function (s, p) { return s + p.shotWeight; }, 0);
    var r = Math.random() * total;
    for (var i = 0; i < cands.length; i++) { r -= cands[i].shotWeight; if (r <= 0) return cands[i]; }
    return cands[cands.length - 1];
  }
  function pickTeammate(players, excludeId) {
    var cands = players.filter(function (p) { return !p.red && p.id !== excludeId && p.role !== "ARQ"; });
    return cands[Math.floor(Math.random() * cands.length)] || players[1];
  }
  function pickOpponentDefender(players) {
    var defs = players.filter(function (p) { return !p.red && (p.role === "DEF" || p.role === "MED"); });
    if (!defs.length) defs = players.filter(function (p) { return !p.red && p.role !== "ARQ"; });
    return defs[Math.floor(Math.random() * defs.length)] || players[1];
  }
  function sampleShotZone(team, targetXg) {
    if (team.zones && team.zones.length >= 12) {
      var z = team.zones[Math.floor(Math.random() * team.zones.length)];
      return { ax: clamp(z[0], 0.62, 0.96), ay: clamp(z[1], 0.14, 0.86), xg: z[2] || targetXg };
    }
    return targetXg >= 0.22 ? { ax: rand(0.84, 0.95), ay: rand(0.35, 0.65), xg: targetXg } : { ax: rand(0.72, 0.88), ay: rand(0.20, 0.80), xg: targetXg };
  }
  function toPitch(ax, ay, side, period) {
    var attackRight = period === 1 ? side === 0 : side === 1;
    return attackRight ? { x: ax, y: ay } : { x: 1 - ax, y: 1 - ay };
  }

  function generateMatchScript(home, away, neutral) {
    var exp = computeMatchExpectations(home, away, neutral);
    var kits = resolveKits(home.name, away.name);
    var lHome = buildLineup(home, 0, kits.home);
    var lAway = buildLineup(away, 1, kits.away);
    var players = [lHome.players, lAway.players];

    var extra1 = Math.floor(rand(1, 4)), extra2 = Math.floor(rand(3, 6)), totalMin = 90 + extra2;
    var gl = 0, gv = 0, redCnt = [0, 0], yellowMap = {}, redMap = {}, rawEvents = [];
    var baseShots = [clamp(home.shotsPG, 7.5, 17.5), clamp(away.shotsPG, 7.0, 16.5)];
    var baseLam = [exp.lamL, exp.lamV], teamObj = [home, away];

    for (var m = 1; m <= totalMin; m++) {
      var period = m <= 45 ? 1 : 2;
      for (var side = 0; side <= 1; side++) {
        var opp = 1 - side, diff = side === 0 ? (gl - gv) : (gv - gl);
        var fac = clamp(1 + redCnt[opp] * 0.22 - redCnt[side] * 0.26, 0.45, 1.55) * ((m >= 70 && diff < 0) ? 1.18 : 1.0);
        if (Math.random() < (baseShots[side] / 90) * fac) {
          var xgPS = baseLam[side] / baseShots[side], roll = Math.random();
          var shotXg = roll > 0.88 ? clamp(xgPS * rand(2.2, 4.1), 0.19, 0.54) : (roll > 0.55 ? clamp(xgPS * rand(0.95, 1.9), 0.08, 0.24) : clamp(xgPS * rand(0.25, 0.95), 0.025, 0.11));
          var dcM = (gl === 0 && gv === 0) ? 1.08 : ((gl <= 1 && gv <= 1) ? 0.97 : 1.0);
          var pGoal = clamp((shotXg * dcM) / clamp(teamObj[opp].gkFactor || 1.0, 0.85, 1.18), 0.015, 0.68);
          var shooter = pickShooter(players[side].filter(function (p) { return !redMap[p.id]; }));
          var creator = pickTeammate(players[side].filter(function (p) { return !redMap[p.id]; }), shooter.id);
          var oppDef = pickOpponentDefender(players[opp].filter(function (p) { return !redMap[p.id]; }));
          var oppGk = players[opp][0];
          var z = sampleShotZone(teamObj[side], shotXg);
          var outKind;
          if (Math.random() < pGoal) { outKind = "goal"; if (side === 0) gl++; else gv++; }
          else {
            var r2 = Math.random(), sotR = clamp(teamObj[side].sotRate || 0.34, 0.22, 0.50);
            outKind = r2 < sotR * 0.82 ? "saved" : (r2 < sotR * 0.82 + 0.065 ? "post" : (r2 < sotR * 0.82 + 0.27 ? "blocked" : "miss"));
          }
          rawEvents.push({
            min: m, period: period, side: side, kind: outKind, isCorner: outKind !== "goal" && Math.random() < 0.22,
            xg: Number(shotXg.toFixed(3)), shooterId: shooter.id, shooterName: shooter.fullName,
            creatorId: creator.id, creatorName: creator.fullName, defId: oppDef.id, gkId: oppGk.id, ax: z.ax, ay: z.ay
          });
          break;
        }
      }
      if (Math.random() < 0.052) {
        var fSide = Math.random() < 0.5 ? 0 : 1, fOpp = 1 - fSide;
        var offender = pickOpponentDefender(players[fSide].filter(function (p) { return !redMap[p.id]; }));
        var victim = pickShooter(players[fOpp].filter(function (p) { return !redMap[p.id]; }));
        if (Math.random() < 0.022 && gl + gv < 6) {
          var penGoal = Math.random() < 0.77; if (penGoal) { if (fOpp === 0) gl++; else gv++; }
          rawEvents.push({
            min: m, period: period, side: fOpp, kind: "penalty", scored: penGoal, xg: 0.78,
            shooterId: victim.id, shooterName: victim.fullName, offenderId: offender.id, offenderName: offender.fullName,
            gkId: players[fSide][0].id, ax: 0.895, ay: 0.50
          });
        } else {
          var cr = Math.random();
          if (cr < 0.026 && redCnt[fSide] < 2) {
            redMap[offender.id] = true; redCnt[fSide]++;
            rawEvents.push({ min: m, period: period, side: fSide, kind: "red", secondYellow: false, offenderId: offender.id, offenderName: offender.fullName, victimId: victim.id, ax: rand(0.32, 0.72), ay: rand(0.16, 0.84) });
          } else if (cr < 0.78) {
            yellowMap[offender.id] = (yellowMap[offender.id] || 0) + 1;
            var is2nd = yellowMap[offender.id] >= 2 && redCnt[fSide] < 2;
            if (is2nd) { redMap[offender.id] = true; redCnt[fSide]++; }
            rawEvents.push({ min: m, period: period, side: fSide, kind: is2nd ? "red" : "yellow", secondYellow: is2nd, offenderId: offender.id, offenderName: offender.fullName, victimId: victim.id, ax: rand(0.28, 0.76), ay: rand(0.14, 0.86) });
          } else {
            rawEvents.push({ min: m, period: period, side: fSide, kind: "foul", offenderId: offender.id, offenderName: offender.fullName, victimId: victim.id, ax: rand(0.28, 0.76), ay: rand(0.14, 0.86) });
          }
        }
      }
    }

    var filtered = [], nonShotCount = 0;
    rawEvents.forEach(function (ev) { if (ev.kind === "foul" && nonShotCount >= 5) return; if (ev.kind === "foul") nonShotCount++; filtered.push(ev); });
    filtered.sort(function (a, b) { return a.min - b.min; });

    var scenes = [{ startMin: 0, endMin: 1, period: 1, kind: "kickoff", side: 0, durKey: 1.5, durFull: 2.2 }];
    var curMin = 1, htDone = false;
    function pushAmbient(toMin, period) {
      if (toMin <= curMin) return;
      var gap = toMin - curMin, steps = Math.max(1, Math.min(3, Math.ceil(gap / 8)));
      for (var s = 0; s < steps; s++) {
        scenes.push({
          startMin: curMin + (gap * s) / steps, endMin: curMin + (gap * (s + 1)) / steps, period: period,
          kind: "ambient", side: (Math.random() < (exp.pL + 0.15)) ? 0 : 1,
          durKey: clamp((gap / steps) * 0.28, 0.55, 1.35), durFull: clamp((gap / steps) * 0.75, 1.4, 3.2), seed: Math.random()
        });
      }
      curMin = toMin;
    }
    filtered.forEach(function (ev) {
      if (!htDone && ev.min > 45) {
        pushAmbient(45, 1);
        scenes.push({ startMin: 45, endMin: 45, period: 1, kind: "halftime", side: 1, durKey: 1.7, durFull: 2.4 });
        htDone = true;
      }
      pushAmbient(ev.min, ev.period);
      var durK = ev.kind === "goal" ? 4.6 : (ev.kind === "penalty" ? 4.8 : (ev.kind === "red" ? 3.6 : (ev.kind === "foul" || ev.kind === "yellow" ? 2.6 : 3.1)));
      scenes.push(Object.assign({}, ev, { startMin: ev.min, endMin: Math.min(totalMin, ev.min + 1), durKey: durK, durFull: durK + 0.9, seed: Math.random() }));
      curMin = Math.min(totalMin, ev.min + 1);
    });
    if (!htDone) { pushAmbient(45, 1); scenes.push({ startMin: 45, endMin: 45, period: 1, kind: "halftime", side: 1, durKey: 1.6, durFull: 2.4 }); }
    pushAmbient(totalMin, 2);
    scenes.push({ startMin: totalMin, endMin: totalMin, period: 2, kind: "fulltime", side: 0, durKey: 1.4, durFull: 1.8 });

    lHome.players.concat(lAway.players).forEach(function (p) { p.yellow = 0; p.red = false; p.exitTarget = null; });
    return {
      home: home, away: away, neutral: neutral, exp: exp, kits: kits,
      lineups: [lHome, lAway], forms: [lHome.formName, lAway.formName],
      playersBySide: players, playersAll: lHome.players.concat(lAway.players),
      extra1: extra1, extra2: extra2, totalMin: totalMin, scenes: scenes,
      targetPosL: Math.round(clamp(50 + (exp.lamL - exp.lamV) * 11 + (Math.random() * 6 - 3), 36, 65)),
      baseFouls: [Math.round(rand(7, 11)), Math.round(rand(7, 11))], baseCorners: [Math.round(rand(2, 4)), Math.round(rand(2, 4))]
    };
  }

  function findPlayerById(match, id) {
    for (var i = 0; i < match.playersAll.length; i++) if (match.playersAll[i].id === id) return match.playersAll[i];
    return match.playersAll[0];
  }

  function createSimState() {
    return {
      sceneIdx: 0, sceneTime: 0, displayMin: 0, period: 1, finished: false, committed: {},
      score: [0, 0], xg: [0, 0], shots: [0, 0], sot: [0, 0], fouls: [0, 0], yellows: [0, 0], reds: [0, 0], corners: [0, 0],
      feed: [], markers: [], ballX: 0.5, ballY: 0.5, ballZ: 0, ballTrail: [], banner: null, bannerTimer: 0, netShake: [0, 0], pulseFx: null
    };
  }

  function renderBannerEl() {
    if (!st.overlayEl) return;
    var el = st.overlayEl.querySelector("#sv-banner"); if (!el) return;
    var b = st.sim && st.sim.banner;
    if (!b) { el.className = "sv-banner"; el.innerHTML = ""; return; }
    el.className = "sv-banner show kind-" + b.kind;
    el.innerHTML = esc(b.text) + (b.sub ? '<span class="sv-banner-sub">' + esc(b.sub) + "</span>" : "");
  }
  function showBanner(text, sub, kind, dur) {
    if (!st.sim) return;
    st.sim.banner = { text: text, sub: sub || "", kind: kind || "info" };
    st.sim.bannerTimer = dur || 2.0; renderBannerEl();
  }

  function commitScene(idx, silent) {
    var m = st.match, s = st.sim; if (!m || !s || s.committed[idx]) return;
    s.committed[idx] = true; var sc = m.scenes[idx]; if (!sc) return;
    var tName = sc.side === 0 ? m.home.name : m.away.name, oppName = sc.side === 0 ? m.away.name : m.home.name;
    var minTag = sc.min ? (sc.min > 90 ? "90+" + (sc.min - 90) + "'" : sc.min + "'") : Math.round(sc.endMin) + "'";
    if (sc.kind === "kickoff") {
      if (!silent) { playSfx("whistle"); showBanner("ARRANCA EL PARTIDO", m.home.name + " vs " + m.away.name, "info", 1.8); }
      s.feed.unshift({ min: "0'", cls: "", html: "Arranca el partido entre <strong>" + esc(m.home.name) + "</strong> y <strong>" + esc(m.away.name) + "</strong>." });
    } else if (sc.kind === "halftime") {
      s.period = 2;
      if (!silent) { playSfx("whistle"); showBanner("ENTRETIEMPO", s.score[0] + " - " + s.score[1] + " · Cambian de lado", "info", 1.7); }
      s.feed.unshift({ min: "45'", cls: "", html: "<strong>Entretiempo.</strong> Parcial: " + s.score[0] + " - " + s.score[1] + "." });
    } else if (sc.kind === "goal") {
      s.score[sc.side]++; s.shots[sc.side]++; s.sot[sc.side]++; s.xg[sc.side] += sc.xg || 0.2;
      s.markers.push({ min: sc.min, cls: "m-goal" });
      s.feed.unshift({ min: minTag, cls: "ev-goal", html: "<strong>¡GOL de " + esc(tName) + "!</strong> " + esc(sc.shooterName) + " (xG " + (sc.xg || 0).toFixed(2) + ") · " + s.score[0] + "-" + s.score[1] });
      if (!silent) { playSfx("goal"); showBanner("¡GOOOL!", sc.shooterName + " · " + tName, "goal", 2.3); }
    } else if (sc.kind === "saved") {
      s.shots[sc.side]++; s.sot[sc.side]++; s.xg[sc.side] += sc.xg || 0.12; if (sc.isCorner) s.corners[sc.side]++;
      s.feed.unshift({ min: minTag, cls: "ev-saved", html: "Atajada ante <strong>" + esc(sc.shooterName) + "</strong> (" + esc(tName) + ", xG " + (sc.xg || 0).toFixed(2) + ")." });
      if (!silent) showBanner("¡ATAJADÓN!", sc.shooterName, "saved", 1.4);
    } else if (sc.kind === "post") {
      s.shots[sc.side]++; s.xg[sc.side] += sc.xg || 0.14;
      s.feed.unshift({ min: minTag, cls: "ev-post", html: "<strong>¡Al palo!</strong> Se salvó " + esc(oppName) + " tras remate de " + esc(sc.shooterName) + "." });
      if (!silent) { playSfx("post"); showBanner("¡PALO!", sc.shooterName, "post", 1.6); }
    } else if (sc.kind === "blocked") {
      s.shots[sc.side]++; s.xg[sc.side] += sc.xg || 0.07; if (sc.isCorner) s.corners[sc.side]++;
      s.feed.unshift({ min: minTag, cls: "", html: "Remate bloqueado de " + esc(sc.shooterName) + " (" + esc(tName) + ")." });
    } else if (sc.kind === "miss") {
      s.shots[sc.side]++; s.xg[sc.side] += sc.xg || 0.08;
      s.feed.unshift({ min: minTag, cls: "", html: "Se fue desviado el disparo de " + esc(sc.shooterName) + " (" + esc(tName) + ")." });
    } else if (sc.kind === "penalty") {
      s.shots[sc.side]++; s.xg[sc.side] += 0.78;
      if (sc.scored) {
        s.score[sc.side]++; s.sot[sc.side]++; s.markers.push({ min: sc.min, cls: "m-goal" });
        s.feed.unshift({ min: minTag, cls: "ev-goal", html: "<strong>¡GOL de penal!</strong> " + esc(sc.shooterName) + " (" + esc(tName) + ") · " + s.score[0] + "-" + s.score[1] });
        if (!silent) { playSfx("goal"); showBanner("¡GOL DE PENAL!", sc.shooterName, "goal", 2.3); }
      } else {
        s.sot[sc.side]++;
        s.feed.unshift({ min: minTag, cls: "ev-saved", html: "<strong>¡Penal fallado!</strong> " + esc(sc.shooterName) + " (" + esc(tName) + ")." });
        if (!silent) showBanner("¡FALLÓ EL PENAL!", sc.shooterName, "saved", 1.9);
      }
    } else if (sc.kind === "yellow") {
      s.fouls[sc.side]++; s.yellows[sc.side]++; s.markers.push({ min: sc.min, cls: "m-yellow" });
      var py = findPlayerById(m, sc.offenderId); if (py) py.yellow++;
      s.feed.unshift({ min: minTag, cls: "ev-yellow", html: "Amarilla para <strong>" + esc(sc.offenderName) + "</strong> (" + esc(tName) + ")." });
      if (!silent) { playSfx("whistle"); showBanner("AMARILLA", sc.offenderName, "yellow", 1.5); }
    } else if (sc.kind === "red") {
      s.fouls[sc.side]++; s.reds[sc.side]++; if (sc.secondYellow) s.yellows[sc.side]++; s.markers.push({ min: sc.min, cls: "m-red" });
      var pr = findPlayerById(m, sc.offenderId); if (pr) { pr.red = true; pr.exitTarget = { x: clamp(pr.x, 0.15, 0.85), y: pr.y < 0.5 ? -0.05 : 1.05 }; }
      s.feed.unshift({ min: minTag, cls: "ev-red", html: "<strong>¡ROJA!</strong> Expulsado " + esc(sc.offenderName) + " (" + esc(tName) + ")" + (sc.secondYellow ? " por doble amarilla." : ".") });
      if (!silent) { playSfx("whistle_long"); showBanner("¡EXPULSADO!", sc.offenderName, "red", 2.2); }
    } else if (sc.kind === "foul") {
      s.fouls[sc.side]++;
      s.feed.unshift({ min: minTag, cls: "", html: "Falta de " + esc(sc.offenderName) + " (" + esc(tName) + ")." });
      if (!silent) playSfx("whistle");
    } else if (sc.kind === "fulltime") {
      s.finished = true; s.displayMin = m.totalMin;
      s.fouls[0] = Math.max(s.fouls[0], m.baseFouls[0]); s.fouls[1] = Math.max(s.fouls[1], m.baseFouls[1]);
      s.corners[0] = Math.max(s.corners[0], m.baseCorners[0]); s.corners[1] = Math.max(s.corners[1], m.baseCorners[1]);
      s.feed.unshift({ min: "FT", cls: "", html: "<strong>Final del partido.</strong> " + esc(m.home.name) + " " + s.score[0] + " - " + s.score[1] + " " + esc(m.away.name) + "." });
      if (!silent) { playSfx("whistle_long"); showBanner("FINAL", s.score[0] + " - " + s.score[1], "info", 2.4); }
      st.playing = false;
    }
    if (!silent) { updateHudDom(); renderTimelineMarkers(); renderSideContent(); }
  }

  function jumpToEnd() {
    if (!st.match || !st.sim) return;
    setView("live");
    for (var i = 0; i < st.match.scenes.length; i++) commitScene(i, true);
    st.sim.sceneIdx = st.match.scenes.length - 1; st.sim.finished = true;
    st.sim.displayMin = st.match.totalMin; st.sim.period = 2; st.playing = false;
    showBanner("FINAL DEL PARTIDO", st.sim.score[0] + " - " + st.sim.score[1], "info", 2.2);
    updateHudDom(); renderTimelineMarkers(); renderSideContent(); updateControlButtons();
  }

  function stepFrame(dt) {
    var m = st.match, s = st.sim; if (!m || !s || st.view !== "live") return;
    if (s.bannerTimer > 0) { s.bannerTimer -= dt; if (s.bannerTimer <= 0) { s.banner = null; renderBannerEl(); } }
    s.netShake[0] = Math.max(0, s.netShake[0] - dt * 2.4); s.netShake[1] = Math.max(0, s.netShake[1] - dt * 2.4);
    if (s.pulseFx) { s.pulseFx.t += dt; if (s.pulseFx.t > 0.75) s.pulseFx = null; }
    var sc = m.scenes[s.sceneIdx]; if (!sc) return;
    var dur = Math.max(0.28, (st.mode === "key" ? sc.durKey : sc.durFull) / st.speed);
    if (st.playing && !s.finished) {
      s.sceneTime += dt;
      var prog = clamp(s.sceneTime / dur, 0, 1);
      s.displayMin = lerp(sc.startMin, sc.endMin, prog); s.period = sc.period;
      if (!sc._midFired && (sc.kind === "goal" || sc.kind === "saved" || sc.kind === "post" || sc.kind === "miss" || sc.kind === "blocked") && prog >= 0.54) { sc._midFired = true; playSfx("kick"); }
      if (!sc._penAnn && sc.kind === "penalty" && prog >= 0.28) { sc._penAnn = true; showBanner("¡PENAL!", sc.shooterName, "penalty", 1.5); }
      if (!sc._impFired) {
        var gIdx = (sc.period === 1 ? sc.side === 0 : sc.side === 1) ? 1 : 0;
        if (sc.kind === "goal" && prog >= 0.74) { sc._impFired = true; s.netShake[gIdx] = 1.0; commitScene(s.sceneIdx, false); }
        else if (sc.kind === "post" && prog >= 0.73) { sc._impFired = true; s.netShake[gIdx] = 0.6; commitScene(s.sceneIdx, false); }
        else if ((sc.kind === "saved" || sc.kind === "miss" || sc.kind === "blocked") && prog >= 0.76) { sc._impFired = true; commitScene(s.sceneIdx, false); }
        else if (sc.kind === "penalty" && prog >= 0.70) { sc._impFired = true; if (sc.scored) s.netShake[gIdx] = 1.0; commitScene(s.sceneIdx, false); }
        else if ((sc.kind === "yellow" || sc.kind === "red" || sc.kind === "foul") && prog >= 0.44) {
          sc._impFired = true;
          var fp = toPitch(sc.ax, sc.ay, sc.side, sc.period);
          s.pulseFx = { x: fp.x, y: fp.y, t: 0, color: sc.kind === "red" ? "#ef4444" : (sc.kind === "yellow" ? "#facc15" : "#fff") };
          commitScene(s.sceneIdx, false);
        }
      }
      if (prog >= 1) { commitScene(s.sceneIdx, false); if (s.sceneIdx < m.scenes.length - 1) { s.sceneIdx++; s.sceneTime = 0; } }
      updateClockDom();
    }
    updatePositions(dt, sc, clamp(s.sceneTime / dur, 0, 1));
  }

  function updatePositions(dt, sc, prog) {
    var m = st.match, s = st.sim, bx = s.ballX, by = s.ballY, bz = 0, actorTargets = {};
    var side = sc.side || 0, period = sc.period || s.period;
    var attackRight = period === 1 ? side === 0 : side === 1, goalX = attackRight ? 0.995 : 0.005;
    if (sc.kind === "kickoff" || sc.kind === "halftime" || sc.kind === "fulltime") { bx = 0.5; by = 0.5; }
    else if (sc.kind === "ambient") {
      var pt = toPitch(clamp(0.36 + Math.sin(prog * Math.PI * 2 + sc.seed * 6) * 0.16, 0.2, 0.72), clamp(0.5 + Math.cos(prog * Math.PI * 1.5 + sc.seed * 8) * 0.26, 0.14, 0.86), side, period);
      bx = pt.x; by = pt.y; bz = Math.abs(Math.sin(prog * Math.PI * 3)) * 0.12;
      var carr = m.playersBySide[side].filter(function (p) { return !p.red && p.role !== "ARQ"; });
      if (carr.length) actorTargets[carr[Math.floor(sc.seed * carr.length) % carr.length].id] = { x: bx, y: by };
    } else if (sc.kind === "goal" || sc.kind === "saved" || sc.kind === "post" || sc.kind === "miss" || sc.kind === "blocked") {
      var pMid = toPitch(0.46 + (sc.seed - 0.5) * 0.1, 0.5 + (sc.seed - 0.5) * 0.35, side, period);
      var pShot = toPitch(sc.ax, sc.ay, side, period);
      var aimY = sc.kind === "miss" ? (sc.seed > 0.5 ? 0.38 : 0.62) : (sc.kind === "post" ? (sc.seed > 0.5 ? 0.448 : 0.552) : (0.46 + (sc.seed - 0.5) * 0.065));
      var pGoal = { x: sc.kind === "blocked" ? lerp(pShot.x, goalX, 0.34) : (sc.kind === "saved" ? (attackRight ? 0.968 : 0.032) : goalX), y: aimY };
      if (prog < 0.30) {
        var t0 = easeInOut(prog / 0.30); bx = lerp(0.5, pMid.x, t0); by = lerp(0.5, pMid.y, t0);
        actorTargets[sc.creatorId] = pMid; actorTargets[sc.shooterId] = { x: lerp(pMid.x, pShot.x, 0.55), y: lerp(pMid.y, pShot.y, 0.55) };
      } else if (prog < 0.54) {
        var t1 = easeInOut((prog - 0.30) / 0.24); bx = lerp(pMid.x, pShot.x, t1); by = lerp(pMid.y, pShot.y, t1); bz = Math.sin(t1 * Math.PI) * 0.32;
        actorTargets[sc.creatorId] = pMid; actorTargets[sc.shooterId] = pShot; actorTargets[sc.defId] = { x: lerp(pShot.x, goalX, 0.32), y: lerp(pShot.y, 0.5, 0.25) };
      } else if (prog < 0.75) {
        var t2 = easeOutCubic((prog - 0.54) / 0.21); bx = lerp(pShot.x, pGoal.x, t2); by = lerp(pShot.y, pGoal.y, t2); bz = Math.sin(t2 * Math.PI) * 0.45;
        actorTargets[sc.shooterId] = pShot; actorTargets[sc.gkId] = { x: attackRight ? 0.97 : 0.03, y: lerp(0.5, pGoal.y, t2 * 0.85) };
        if (sc.kind === "blocked") actorTargets[sc.defId] = pGoal;
      } else {
        var t3 = (prog - 0.75) / 0.25;
        if (sc.kind === "goal") { bx = pGoal.x; by = pGoal.y; actorTargets[sc.shooterId] = { x: lerp(pShot.x, attackRight ? 0.86 : 0.14, t3), y: lerp(pShot.y, sc.ay < 0.5 ? 0.14 : 0.86, t3) }; }
        else if (sc.kind === "post") { bx = lerp(pGoal.x, pShot.x + (attackRight ? -0.14 : 0.14), easeOutCubic(t3)); by = lerp(pGoal.y, pGoal.y + (sc.seed > 0.5 ? -0.14 : 0.14), easeOutCubic(t3)); }
        else if (sc.kind === "saved") { bx = lerp(pGoal.x, attackRight ? 0.92 : 0.08, t3); by = lerp(pGoal.y, pGoal.y + (sc.seed > 0.5 ? -0.11 : 0.11), t3); }
        else { bx = pGoal.x; by = pGoal.y; }
      }
    } else if (sc.kind === "penalty") {
      var spot = toPitch(0.895, 0.50, side, period), aimPY = sc.scored ? (sc.seed > 0.5 ? 0.455 : 0.545) : (sc.seed > 0.5 ? 0.44 : 0.56);
      var pLine = { x: attackRight ? 0.972 : 0.028, y: 0.50 }, rStart = { x: attackRight ? spot.x - 0.055 : spot.x + 0.055, y: 0.52 };
      m.playersAll.forEach(function (pl) { if (!pl.red && pl.id !== sc.shooterId && pl.id !== sc.gkId) actorTargets[pl.id] = { x: attackRight ? 0.78 : 0.22, y: 0.24 + ((pl.idx * 0.055) % 0.52) }; });
      actorTargets[sc.gkId] = pLine;
      if (prog < 0.35) { bx = spot.x; by = spot.y; actorTargets[sc.shooterId] = rStart; }
      else if (prog < 0.55) { var rT = easeInOut((prog - 0.35) / 0.20); bx = spot.x; by = spot.y; actorTargets[sc.shooterId] = { x: lerp(rStart.x, spot.x, rT), y: lerp(rStart.y, spot.y, rT) }; }
      else if (prog < 0.72) { var kT = easeOutCubic((prog - 0.55) / 0.17); bx = lerp(spot.x, goalX, kT); by = lerp(spot.y, aimPY, kT); actorTargets[sc.gkId] = { x: pLine.x, y: lerp(0.50, aimPY, kT) }; }
      else { bx = goalX; by = aimPY; }
    } else if (sc.kind === "yellow" || sc.kind === "red" || sc.kind === "foul") {
      var pf = toPitch(sc.ax, sc.ay, side, period); bx = pf.x; by = pf.y;
      var ro = (prog < 0.42) ? (1 - prog / 0.42) * 0.08 : 0;
      actorTargets[sc.victimId] = { x: pf.x + (attackRight ? -ro : ro), y: pf.y };
      actorTargets[sc.offenderId] = { x: pf.x + (attackRight ? ro : -ro), y: pf.y + 0.03 };
    }
    s.ballX = lerp(s.ballX, bx, Math.min(1, dt * 11)); s.ballY = lerp(s.ballY, by, Math.min(1, dt * 11)); s.ballZ = lerp(s.ballZ, bz, Math.min(1, dt * 10));
    s.ballTrail.push({ x: s.ballX, y: s.ballY, z: s.ballZ }); if (s.ballTrail.length > 14) s.ballTrail.shift();

    var mv = Math.min(1, dt * (sc.kind === "ambient" ? 3.5 : 5.6)), sx = (s.ballX - 0.5) * 0.40, sy = (s.ballY - 0.5) * 0.26;
    for (var i = 0; i < m.playersAll.length; i++) {
      var p = m.playersAll[i];
      if (p.red) { if (p.exitTarget) { p.x = lerp(p.x, p.exitTarget.x, dt * 1.4); p.y = lerp(p.y, p.exitTarget.y, dt * 1.4); } continue; }
      var tx, ty;
      if (actorTargets[p.id]) { tx = actorTargets[p.id].x; ty = actorTargets[p.id].y; }
      else {
        var aR = period === 1 ? p.side === 0 : p.side === 1;
        if (p.role === "ARQ") { tx = aR ? 0.036 : 0.964; ty = clamp(0.5 + (s.ballY - 0.5) * 0.16, 0.40, 0.60); }
        else { tx = clamp((aR ? p.baseX : 1 - p.baseX) + sx + (p.side === sc.side ? (aR ? 0.05 : -0.05) : (aR ? -0.04 : 0.04)), 0.07, 0.93); ty = clamp((aR ? p.baseY : 1 - p.baseY) + sy, 0.07, 0.93); }
      }
      p.x = lerp(p.x, tx, mv); p.y = lerp(p.y, ty, mv);
    }
  }

  function renderCanvas() {
    var cv = st.canvasEl, ctx = st.ctx, m = st.match, s = st.sim;
    if (!cv || !ctx || !m || !s || st.view !== "live") return;
    var dpr = Math.min(2, window.devicePixelRatio || 1), rect = cv.getBoundingClientRect();
    var w = Math.round(rect.width); if (w < 40) return;
    var h = Math.round((w * 68) / 105);
    if (cv.width !== w * dpr || cv.height !== h * dpr) { cv.width = w * dpr; cv.height = h * dpr; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var padX = w * 0.042, padY = h * 0.055, pw = w - padX * 2, ph = h - padY * 2;
    var px = function (nx) { return padX + nx * pw; }, py = function (ny) { return padY + ny * ph; };

    ctx.fillStyle = "#114728"; ctx.fillRect(0, 0, w, h);
    for (var i = 0; i < 12; i++) { ctx.fillStyle = i % 2 === 0 ? "#186a3b" : "#145a32"; ctx.fillRect(padX + i * (pw / 12), padY, pw / 12 + 0.5, ph); }
    ctx.strokeStyle = "rgba(255,255,255,0.78)"; ctx.lineWidth = Math.max(1.1, w * 0.0022);
    ctx.strokeRect(padX, padY, pw, ph);
    ctx.beginPath(); ctx.moveTo(px(0.5), padY); ctx.lineTo(px(0.5), padY + ph); ctx.stroke();
    var rMid = (9.15 / 105) * pw;
    ctx.beginPath(); ctx.arc(px(0.5), py(0.5), rMid, 0, Math.PI * 2); ctx.stroke();
    var boxW = (16.5 / 105) * pw, boxH = (40.32 / 68) * ph, sixW = (5.5 / 105) * pw, sixH = (18.32 / 68) * ph;
    ctx.strokeRect(padX, py(0.5) - boxH / 2, boxW, boxH); ctx.strokeRect(padX, py(0.5) - sixH / 2, sixW, sixH);
    ctx.strokeRect(padX + pw - boxW, py(0.5) - boxH / 2, boxW, boxH); ctx.strokeRect(padX + pw - sixW, py(0.5) - sixH / 2, sixW, sixH);
    var pSpotL = px(11 / 105), pSpotR = px(1 - 11 / 105);
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.beginPath(); ctx.arc(pSpotL, py(0.5), 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(pSpotR, py(0.5), 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(pSpotL, py(0.5), rMid, -0.66, 0.66); ctx.stroke();
    ctx.beginPath(); ctx.arc(pSpotR, py(0.5), rMid, Math.PI - 0.66, Math.PI + 0.66); ctx.stroke();

    var gH = (7.32 / 68) * ph, gD = padX * 0.56, shL = Math.sin(s.netShake[0] * 35) * s.netShake[0] * 4, shR = Math.sin(s.netShake[1] * 35) * s.netShake[1] * 4;
    ctx.fillStyle = "rgba(255,255,255,0.16)"; ctx.strokeStyle = "#fff"; ctx.lineWidth = Math.max(1.5, w * 0.0028);
    ctx.fillRect(padX - gD + shL, py(0.5) - gH / 2, gD, gH); ctx.strokeRect(padX - gD + shL, py(0.5) - gH / 2, gD, gH);
    ctx.fillRect(padX + pw + shR, py(0.5) - gH / 2, gD, gH); ctx.strokeRect(padX + pw + shR, py(0.5) - gH / 2, gD, gH);

    if (s.pulseFx) {
      ctx.save(); ctx.strokeStyle = s.pulseFx.color; ctx.globalAlpha = Math.max(0, 1 - s.pulseFx.t / 0.75); ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(px(s.pulseFx.x), py(s.pulseFx.y), 6 + s.pulseFx.t * 42, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }

    var pR = clamp(w * 0.0175, 8.5, 13.5), showLbl = w >= 330;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (var j = 0; j < m.playersAll.length; j++) {
      var pl = m.playersAll[j], cx = px(pl.x), cy = py(pl.y);
      if (cy < -18 || cy > h + 18) continue;
      ctx.save(); if (pl.red) ctx.globalAlpha = 0.4;
      ctx.fillStyle = "rgba(0,0,0,0.34)"; ctx.beginPath(); ctx.ellipse(cx, cy + pR * 0.8, pR * 0.85, pR * 0.36, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = pl.role === "ARQ" ? (pl.side === 0 ? "#84cc16" : "#a855f7") : pl.kit.p;
      ctx.beginPath(); ctx.arc(cx, cy, pR, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = Math.max(1.8, pR * 0.22); ctx.strokeStyle = pl.role === "ARQ" ? "#0f172a" : pl.kit.s; ctx.stroke();
      ctx.fillStyle = pl.role === "ARQ" ? "#0f172a" : pl.kit.t;
      ctx.font = "900 " + Math.round(pR * 0.9) + "px system-ui,-apple-system,sans-serif";
      ctx.fillText(String(pl.num), cx, cy + 0.5);
      if (pl.captain && !pl.red) {
        ctx.fillStyle = "#fbbf24"; ctx.strokeStyle = "#0f172a"; ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.arc(cx - pR * 0.72, cy - pR * 0.72, 3.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      if (pl.yellow > 0 && !pl.red) {
        ctx.fillStyle = "#fde047"; ctx.strokeStyle = "#111"; ctx.lineWidth = 0.8;
        ctx.fillRect(cx + pR * 0.52, cy - pR * 0.98, 5, 7); ctx.strokeRect(cx + pR * 0.52, cy - pR * 0.98, 5, 7);
      }
      if (showLbl && !pl.red) {
        var fs = Math.max(8, Math.round(w * 0.0112));
        ctx.font = "800 " + fs + "px system-ui,-apple-system,sans-serif";
        var tw = ctx.measureText(pl.name).width, lx = cx, ly = cy + pR + fs * 0.78;
        ctx.fillStyle = "rgba(6,18,12,0.78)"; ctx.fillRect(lx - tw / 2 - 2.5, ly - fs * 0.58, tw + 5, fs * 1.15);
        ctx.fillStyle = "#f1f5f9"; ctx.fillText(pl.name, lx, ly + 0.3);
      }
      ctx.restore();
    }

    if (s.ballTrail.length > 1) {
      for (var t = 1; t < s.ballTrail.length; t++) {
        var a = s.ballTrail[t - 1], b = s.ballTrail[t];
        ctx.strokeStyle = "rgba(255,255,255," + ((t / s.ballTrail.length) * 0.42).toFixed(2) + ")";
        ctx.lineWidth = Math.max(1, (t / s.ballTrail.length) * 3.5);
        ctx.beginPath(); ctx.moveTo(px(a.x), py(a.y) - a.z * 14); ctx.lineTo(px(b.x), py(b.y) - b.z * 14); ctx.stroke();
      }
    }
    var bx = px(s.ballX), by = py(s.ballY), br = clamp(w * 0.0085, 4.2, 6.2);
    ctx.fillStyle = "rgba(0,0,0,0.42)"; ctx.beginPath(); ctx.ellipse(bx, by + 2.5, br * 0.9, br * 0.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.strokeStyle = "#0f172a"; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(bx, by - s.ballZ * 14, br + s.ballZ * 1.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }

  function loop(ts) {
    if (!st.overlayEl || st.overlayEl.classList.contains("hidden")) { st.rafId = 0; return; }
    if (!st.lastTs) st.lastTs = ts;
    var dt = clamp((ts - st.lastTs) / 1000, 0, 0.05); st.lastTs = ts;
    stepFrame(dt); renderCanvas();
    st.rafId = requestAnimationFrame(loop);
  }

  // =========================================================
  // RENDERIZADO DE LA PANTALLA PREVIA DE FORMACIONES
  // =========================================================
  function buildLineupCardHtml(team, lineup, kit, sideIdx) {
    var hiddenCls = (sideIdx !== st.luMobileSide) ? " is-mobile-hidden" : "";
    var nodes = lineup.players.map(function (pl) {
      var topPct = clamp((1 - pl.axMini) * 92 + 5, 11, 88).toFixed(1);
      var leftPct = clamp(pl.ayMini * 84 + 8, 12, 88).toFixed(1);
      return '<div class="sv-jersey-node" style="left:' + leftPct + '%;top:' + topPct + '%" title="' + esc(pl.fullName) + '">' +
        jerseySvg(kit, pl.num, pl.role === "ARQ", pl.captain) +
        '<span class="sv-jersey-name">' + esc(pl.name) + '</span>' +
        (pl.prob ? '<span class="sv-jersey-prob">' + pl.prob + '%</span>' : '') +
      '</div>';
    }).join("");

    var benchHtml = "";
    if (lineup.suplentes && lineup.suplentes.length) {
      benchHtml = '<div class="sv-bench-wrap"><span class="sv-bench-lbl">Suplentes</span>' +
        lineup.suplentes.map(function (sp) {
          return '<span class="sv-bench-chip">' + (sp.num ? '<b>' + sp.num + '</b>' : '') + esc(sp.short) + '</span>';
        }).join("") +
      '</div>';
    }

    var dtTxt = lineup.coach ? ('DT: ' + esc(lineup.coach)) : (lineup.isReal ? ('Últimos ' + lineup.pjAnalizados + ' PJ') : 'Sin lineup oficial cargado aún');
    return '<div class="sv-lu-card' + hiddenCls + '">' +
      '<div class="sv-lu-head">' +
        '<div class="sv-lu-team">' +
          (team.shield ? '<img src="' + esc(team.shield) + '" alt="" onerror="this.style.display=\'none\'">' : '') +
          '<div><div class="sv-lu-tname">' + esc(team.name) + '</div><div class="sv-lu-dt">' + dtTxt + '</div></div>' +
        '</div>' +
        '<span class="sv-lu-form-badge">' + esc(lineup.formName) + '</span>' +
      '</div>' +
      '<div class="sv-mini-pitch">' +
        '<div class="sv-mp-line-mid"></div><div class="sv-mp-circle"></div>' +
        '<div class="sv-mp-box-top"></div><div class="sv-mp-box-bot"></div><div class="sv-mp-six-bot"></div>' +
        nodes +
      '</div>' +
      benchHtml +
    '</div>';
  }

  function renderLineupsView() {
    if (!st.overlayEl || !st.match) return;
    var wrap = st.overlayEl.querySelector("#sv-lineups-view"); if (!wrap) return;
    var m = st.match;
    var bothReal = m.lineups[0].isReal && m.lineups[1].isReal;
    var noteCls = bothReal ? "sv-lu-note" : "sv-lu-note is-warn";
    var noteTxt = bothReal
      ? ('Once inicial probable calculado con PitchAPI (últimos ' + ((st.plantelesXi && st.plantelesXi.ventana_partidos) || 8) + ' PJ · actualizado ' + esc((st.plantelesXi && st.plantelesXi.actualizado_en) || 'reciente') + '). % = titularidad reciente.')
      : 'Todavía no se generó web/planteles_xi.json. Corré GitHub Actions ("Auto-actualizar y reentrenar LPF" → Run workflow) para traer los once iniciales reales y actualizados de PitchAPI.';

    wrap.innerHTML = '' +
      '<div class="' + noteCls + '"><span>' + noteTxt + '</span></div>' +
      '<div class="sv-lu-mobile-tabs">' +
        '<button type="button" class="sv-lu-mtab' + (st.luMobileSide === 0 ? ' active' : '') + '" data-lside="0">' + esc(m.home.name) + ' (' + esc(m.forms[0]) + ')</button>' +
        '<button type="button" class="sv-lu-mtab' + (st.luMobileSide === 1 ? ' active' : '') + '" data-lside="1">' + esc(m.away.name) + ' (' + esc(m.forms[1]) + ')</button>' +
      '</div>' +
      '<div class="sv-lu-grid">' +
        buildLineupCardHtml(m.home, m.lineups[0], m.kits.home, 0) +
        buildLineupCardHtml(m.away, m.lineups[1], m.kits.away, 1) +
      '</div>' +
      '<div class="sv-lu-cta">' +
        '<button type="button" id="sv-btn-kickoff" class="sv-kickoff-btn">▶ ¡Pitazo inicial!</button>' +
        '<button type="button" id="sv-btn-lu-skip" class="sv-ctrl">Ver resultado ya</button>' +
      '</div>';

    wrap.querySelectorAll("[data-lside]").forEach(function (b) {
      b.addEventListener("click", function () { st.luMobileSide = Number(b.getAttribute("data-lside")) || 0; renderLineupsView(); });
    });
    wrap.querySelector("#sv-btn-kickoff").addEventListener("click", function () {
      setView("live");
      if (st.sim && st.sim.finished) startNewMatch("live");
      else { st.playing = true; updateControlButtons(); if (st.sim.displayMin === 0) playSfx("whistle"); }
    });
    wrap.querySelector("#sv-btn-lu-skip").addEventListener("click", jumpToEnd);
  }

  function setView(v) {
    st.view = v;
    if (!st.overlayEl) return;
    var lv = st.overlayEl.querySelector("#sv-lineups-view");
    var gv = st.overlayEl.querySelector("#sv-live-view");
    if (lv) lv.classList.toggle("sv-hidden", v !== "lineups");
    if (gv) gv.classList.toggle("sv-hidden", v !== "live");
    if (v === "lineups") {
      st.playing = false;
      renderLineupsView();
    } else {
      st.lastTs = 0;
      renderCanvas();
    }
    updateHudDom();
    updateControlButtons();
  }

  function updateClockDom() {
    if (!st.overlayEl || !st.sim || !st.match) return;
    var mi = Math.floor(st.sim.displayMin);
    var txt = st.sim.finished ? "FT" : (mi > 90 ? "90+" + (mi - 90) + "'" : (st.view === "lineups" && mi === 0 ? "PREVIA" : mi + "'"));
    var cl = st.overlayEl.querySelector("#sv-clock"); if (cl) cl.textContent = txt;
    var fill = st.overlayEl.querySelector("#sv-tl-fill"); if (fill) fill.style.width = clamp((st.sim.displayMin / st.match.totalMin) * 100, 0, 100).toFixed(1) + "%";
  }

  function renderTimelineMarkers() {
    if (!st.overlayEl || !st.sim || !st.match) return;
    var wrap = st.overlayEl.querySelector("#sv-tl-marks"); if (!wrap) return;
    wrap.innerHTML = st.sim.markers.map(function (mk) {
      return '<span class="sv-tl-mark ' + mk.cls + '" style="left:' + clamp((mk.min / st.match.totalMin) * 100, 1, 99).toFixed(1) + '%"></span>';
    }).join("");
  }

  function updateHudDom() {
    if (!st.overlayEl || !st.sim || !st.match) return;
    var s = st.sim, q = function (sel) { return st.overlayEl.querySelector(sel); };
    var scEl = q("#sv-score"); if (scEl) scEl.textContent = s.score[0] + " - " + s.score[1];
    var xgEl = q("#sv-xg-live"); if (xgEl) xgEl.textContent = "xG " + s.xg[0].toFixed(2) + " — " + s.xg[1].toFixed(2);
    var liveB = q("#sv-live-badge");
    if (liveB) {
      liveB.textContent = s.finished ? "FINAL" : (st.view === "lineups" ? "FORMACIONES" : "EN VIVO");
      liveB.classList.toggle("is-ft", s.finished);
      liveB.classList.toggle("is-pre", st.view === "lineups" && !s.finished);
    }
    var rH = q("#sv-home-reds"); if (rH) rH.innerHTML = s.reds[0] > 0 ? '<span class="sv-red-pill">' + s.reds[0] + " ROJA</span>" : "";
    var rA = q("#sv-away-reds"); if (rA) rA.innerHTML = s.reds[1] > 0 ? '<span class="sv-red-pill">' + s.reds[1] + " ROJA</span>" : "";
    updateClockDom();
  }

  function statRowHtml(lbl, a, b, isFloat) {
    var sum = a + b, pl = sum > 0 ? (a / sum) * 100 : 50;
    return '<div class="sv-stat-row"><div class="sv-stat-nums"><span class="l">' + (isFloat ? a.toFixed(2) : a) + '</span><span class="lbl">' + lbl + '</span><span class="r">' + (isFloat ? b.toFixed(2) : b) + '</span></div>' +
      '<div class="sv-stat-track"><span class="bar-l" style="width:' + pl.toFixed(1) + '%"></span><span class="bar-r" style="width:' + (100 - pl).toFixed(1) + '%"></span></div></div>';
  }

  function renderSideContent() {
    if (!st.overlayEl || !st.sim || !st.match) return;
    var body = st.overlayEl.querySelector("#sv-side-body"); if (!body) return;
    st.overlayEl.querySelectorAll(".sv-side-tab").forEach(function (b) { b.classList.toggle("active", b.getAttribute("data-svt") === st.sideTab); });
    var s = st.sim, m = st.match;
    if (st.sideTab === "feed") {
      body.innerHTML = '<div class="sv-feed">' + (s.feed.length ? s.feed.slice(0, 60).map(function (ev) {
        return '<div class="sv-ev ' + ev.cls + '"><span class="sv-ev-min">' + esc(ev.min) + '</span><span class="sv-ev-txt">' + ev.html + '</span></div>';
      }).join("") : '<div style="color:#8db09e;font-size:12px;padding:10px;text-align:center">Esperando el pitazo inicial…</div>') + '</div>';
      return;
    }
    var e = m.exp, pL = Math.round(e.pL * 100), pE = Math.round(e.pE * 100), pV = Math.max(0, 100 - pL - pE);
    var ftHtml = "";
    if (s.finished) {
      var res = s.score[0] > s.score[1] ? "L" : (s.score[0] < s.score[1] ? "V" : "E");
      var fav = (e.pL >= e.pE && e.pL >= e.pV) ? "L" : (e.pV >= e.pL && e.pV >= e.pE ? "V" : "E");
      ftHtml = '<div class="sv-ft-note">' + (res === fav ? "Se cumplió el favorito del modelo." : (res === "E" ? "Empate cerrado en cancha." : "¡Sorpresa! Ganó el no favorito.")) + '</div>';
    }
    body.innerHTML = '<div class="sv-stats">' +
      statRowHtml("Posesión %", m.targetPosL, 100 - m.targetPosL, false) + statRowHtml("xG", s.xg[0], s.xg[1], true) +
      statRowHtml("Tiros", s.shots[0], s.shots[1], false) + statRowHtml("Al arco", s.sot[0], s.sot[1], false) +
      statRowHtml("Córners", s.corners[0], s.corners[1], false) + statRowHtml("Faltas", s.fouls[0], s.fouls[1], false) +
      statRowHtml("Amarillas", s.yellows[0], s.yellows[1], false) + statRowHtml("Rojas", s.reds[0], s.reds[1], false) +
      '<div class="sv-model-box"><div class="sv-model-title">Pronóstico previo (Dixon-Coles)</div>' +
      '<div>xG esperado: <strong>' + e.lamL.toFixed(2) + ' — ' + e.lamV.toFixed(2) + '</strong></div>' +
      '<div class="sv-prob-strip"><span style="width:' + pL + '%;background:#38bdf8"></span><span style="width:' + pE + '%;background:#94a3b8"></span><span style="width:' + pV + '%;background:#fbbf24"></span></div>' +
      '<div class="sv-prob-labels"><span style="color:#7dd3fc">L ' + pL + '%</span><span style="color:#cbd5e1">E ' + pE + '%</span><span style="color:#fde68a">V ' + pV + '%</span></div>' + ftHtml + '</div></div>';
  }

  function updateControlButtons() {
    if (!st.overlayEl) return;
    var playB = st.overlayEl.querySelector("#sv-play");
    if (playB) playB.textContent = st.playing ? "⏸ Pausa" : (st.sim && st.sim.finished ? "▶ Repetir" : "▶ Seguir");
    var mKey = st.overlayEl.querySelector("#sv-mode-key"), mFull = st.overlayEl.querySelector("#sv-mode-full");
    if (mKey) mKey.classList.toggle("active", st.mode === "key");
    if (mFull) mFull.classList.toggle("active", st.mode === "full");
    st.overlayEl.querySelectorAll("[data-sv-spd]").forEach(function (b) { b.classList.toggle("active", Number(b.getAttribute("data-sv-spd")) === st.speed); });
    var snd = st.overlayEl.querySelector("#sv-sound"); if (snd) snd.textContent = st.muted ? "🔇" : "🔊";
    var vb = st.overlayEl.querySelector("#sv-venue"); if (vb) vb.textContent = st.neutral ? "Cancha neutral" : "Con localía";
  }

  function populateTeamSelectors() {
    if (!st.overlayEl) return;
    var sH = st.overlayEl.querySelector("#sv-sel-home"), sA = st.overlayEl.querySelector("#sv-sel-away");
    if (!sH || !sA) return;
    var opts = st.teams.map(function (t) { return '<option value="' + esc(t.name) + '">' + esc(t.name) + '</option>'; }).join("");
    sH.innerHTML = opts; sA.innerHTML = opts; sH.value = st.homeName; sA.value = st.awayName;
  }

  function startNewMatch(initialView) {
    var home = findTeam(st.homeName), away = findTeam(st.awayName);
    if (!home || !away) return;
    if (home.key === away.key && st.teams.length > 1) { away = st.teams.find(function (t) { return t.key !== home.key; }) || away; }
    st.homeName = home.name; st.awayName = away.name;

    st.match = generateMatchScript(home, away, st.neutral);
    st.sim = createSimState();
    st.lastTs = 0;

    var q = function (sel) { return st.overlayEl.querySelector(sel); };
    q("#sv-home-name").textContent = home.name; q("#sv-away-name").textContent = away.name;
    q("#sv-home-form").textContent = st.match.forms[0]; q("#sv-away-form").textContent = st.match.forms[1];
    var hs = q("#sv-home-shield"), as = q("#sv-away-shield");
    hs.src = home.shield || ""; hs.style.display = home.shield ? "" : "none";
    as.src = away.shield || ""; as.style.display = away.shield ? "" : "none";
    q("#sv-home-sw").style.background = st.match.kits.home.p;
    q("#sv-away-sw").style.background = st.match.kits.away.p;

    populateTeamSelectors();
    renderTimelineMarkers();
    renderSideContent();
    renderBannerEl();

    var targetView = initialView || "lineups";
    st.playing = (targetView === "live");
    setView(targetView);
    if (!st.rafId) st.rafId = requestAnimationFrame(loop);
  }

  function ensureOverlay() {
    if (st.overlayEl) return st.overlayEl;
    var ov = document.createElement("div");
    ov.id = "sv-overlay"; ov.className = "sv-overlay hidden";
    ov.innerHTML = '' +
      '<div class="sv-modal" role="dialog" aria-modal="true" aria-label="Simulador en vivo 2D">' +
        '<div class="sv-head">' +
          '<div class="sv-head-left">' +
            '<span class="sv-badge-live is-pre" id="sv-live-badge">FORMACIONES</span>' +
            '<div class="sv-pick-row">' +
              '<select id="sv-sel-home" class="sv-team-sel" aria-label="Equipo local"></select>' +
              '<span class="sv-vs">VS</span>' +
              '<select id="sv-sel-away" class="sv-team-sel" aria-label="Equipo visitante"></select>' +
              '<button type="button" id="sv-venue" class="sv-venue-btn">Con localía</button>' +
            '</div>' +
          '</div>' +
          '<button type="button" class="sv-close" id="sv-close" aria-label="Cerrar">×</button>' +
        '</div>' +
        '<div class="sv-scroll">' +
          '<div class="sv-board">' +
            '<div class="sv-club"><img id="sv-home-shield" class="sv-shield" alt="" onerror="this.style.display=\'none\'"><div class="sv-club-meta"><div class="sv-club-name" id="sv-home-name">Local</div><div class="sv-club-sub"><span id="sv-home-sw" class="sv-swatch"></span><span id="sv-home-form">4-3-3</span><span id="sv-home-reds"></span></div></div></div>' +
            '<div class="sv-center-score"><div class="sv-scoreline" id="sv-score">0 - 0</div><div class="sv-clock-row"><span id="sv-clock">PREVIA</span></div><div class="sv-xg-row" id="sv-xg-live">xG 0.00 — 0.00</div></div>' +
            '<div class="sv-club away"><div class="sv-club-meta"><div class="sv-club-name" id="sv-away-name">Visitante</div><div class="sv-club-sub"><span id="sv-away-reds"></span><span id="sv-away-form">4-4-2</span><span id="sv-away-sw" class="sv-swatch"></span></div></div><img id="sv-away-shield" class="sv-shield" alt="" onerror="this.style.display=\'none\'"></div>' +
          '</div>' +
          '<div id="sv-lineups-view" class="sv-lineups-view"></div>' +
          '<div id="sv-live-view" class="sv-grid sv-hidden">' +
            '<div class="sv-pitch-card">' +
              '<div class="sv-pitch-wrap"><canvas id="sv-canvas"></canvas><div id="sv-banner" class="sv-banner"></div></div>' +
              '<div class="sv-timeline-bar"><div id="sv-tl-fill" class="sv-timeline-fill"></div><div id="sv-tl-marks"></div></div>' +
              '<div class="sv-controls">' +
                '<div class="sv-btn-group">' +
                  '<button type="button" class="sv-ctrl primary" id="sv-play">⏸ Pausa</button>' +
                  '<button type="button" class="sv-ctrl active" id="sv-mode-key">⚡ Solo jugadas</button>' +
                  '<button type="button" class="sv-ctrl" id="sv-mode-full">Partido corrido</button>' +
                '</div>' +
                '<div class="sv-btn-group">' +
                  '<button type="button" class="sv-ctrl active" data-sv-spd="1">x1</button>' +
                  '<button type="button" class="sv-ctrl" data-sv-spd="2">x2</button>' +
                  '<button type="button" class="sv-ctrl" data-sv-spd="4">x4</button>' +
                  '<button type="button" class="sv-ctrl" id="sv-sound">🔇</button>' +
                  '<button type="button" class="sv-ctrl" id="sv-show-lu">Formaciones</button>' +
                  '<button type="button" class="sv-ctrl" id="sv-skip">Resultado ya</button>' +
                  '<button type="button" class="sv-ctrl accent" id="sv-replay">Revancha</button>' +
                '</div>' +
              '</div>' +
            '</div>' +
            '<div class="sv-side">' +
              '<div class="sv-side-tabs"><button type="button" class="sv-side-tab active" data-svt="feed">Relato en vivo</button><button type="button" class="sv-side-tab" data-svt="stats">Stats y Modelo</button></div>' +
              '<div id="sv-side-body"></div>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';

    document.body.appendChild(ov);
    st.overlayEl = ov; st.canvasEl = ov.querySelector("#sv-canvas"); st.ctx = st.canvasEl.getContext("2d");

    ov.querySelector("#sv-close").addEventListener("click", close);
    ov.addEventListener("click", function (ev) { if (ev.target === ov) close(); });
    document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && !ov.classList.contains("hidden")) close(); });
    ov.querySelector("#sv-play").addEventListener("click", function () { if (st.sim && st.sim.finished) startNewMatch("live"); else { st.playing = !st.playing; updateControlButtons(); } });
    ov.querySelector("#sv-mode-key").addEventListener("click", function () { st.mode = "key"; updateControlButtons(); });
    ov.querySelector("#sv-mode-full").addEventListener("click", function () { st.mode = "full"; updateControlButtons(); });
    ov.querySelectorAll("[data-sv-spd]").forEach(function (b) { b.addEventListener("click", function () { st.speed = Number(b.getAttribute("data-sv-spd")) || 1; updateControlButtons(); }); });
    ov.querySelector("#sv-sound").addEventListener("click", function () { st.muted = !st.muted; if (!st.muted) ensureAudio(); updateControlButtons(); });
    ov.querySelector("#sv-show-lu").addEventListener("click", function () { setView("lineups"); });
    ov.querySelector("#sv-skip").addEventListener("click", jumpToEnd);
    ov.querySelector("#sv-replay").addEventListener("click", function () { startNewMatch("live"); });
    ov.querySelector("#sv-venue").addEventListener("click", function () { st.neutral = !st.neutral; startNewMatch(st.view); });
    ov.querySelector("#sv-sel-home").addEventListener("change", function (e) { st.homeName = e.target.value; startNewMatch("lineups"); });
    ov.querySelector("#sv-sel-away").addEventListener("change", function (e) { st.awayName = e.target.value; startNewMatch("lineups"); });
    ov.querySelectorAll(".sv-side-tab").forEach(function (b) { b.addEventListener("click", function () { st.sideTab = b.getAttribute("data-svt"); renderSideContent(); }); });
    return ov;
  }

  function detectTeamsFromSimPanel() {
    var panel = document.getElementById("panel-simulador"); if (!panel) return null;
    var sels = Array.prototype.slice.call(panel.querySelectorAll("select")).filter(function (s) { return s.options && s.options.length >= 10 && s.offsetParent !== null; });
    if (sels.length < 2) sels = Array.prototype.slice.call(panel.querySelectorAll("select")).filter(function (s) { return s.options && s.options.length >= 10; });
    if (sels.length >= 2) {
      var a = (sels[0].options[sels[0].selectedIndex] || {}).text || sels[0].value;
      var b = (sels[1].options[sels[1].selectedIndex] || {}).text || sels[1].value;
      if (a && b) return [a.trim(), b.trim()];
    }
    return null;
  }

  function open(localOpt, awayOpt) {
    ensureOverlay();
    st.overlayEl.classList.remove("hidden");
    document.body.style.overflow = "hidden";
    loadAllData().then(function () {
      var picked = (localOpt && awayOpt) ? [localOpt, awayOpt] : detectTeamsFromSimPanel();
      if (picked) { st.homeName = findTeam(picked[0]).name; st.awayName = findTeam(picked[1]).name; }
      else { st.homeName = findTeam("River Plate").name; st.awayName = findTeam("Boca Juniors").name; }
      startNewMatch("lineups");
    });
  }

  function close() {
    if (!st.overlayEl) return;
    st.overlayEl.classList.add("hidden"); document.body.style.overflow = "";
    st.playing = false; if (st.rafId) { cancelAnimationFrame(st.rafId); st.rafId = 0; }
  }

  function mountLaunchBar() {
    if (document.getElementById("sv-launch-bar")) return true;
    var panel = document.getElementById("panel-simulador"); if (!panel) return false;
    var bar = document.createElement("div"); bar.id = "sv-launch-bar"; bar.className = "sv-launch-bar";
    bar.innerHTML = '<div class="sv-launch-info"><div class="sv-launch-title"><span class="sv-launch-dot"></span><span>Partido en Vivo 2D</span></div><div class="sv-launch-sub">Formaciones reales con remeritas, XI probable de PitchAPI y partido animado 2D con relato.</div></div><button type="button" id="sv-launch-btn" class="sv-launch-btn">▶ Simular en vivo</button>';
    bar.querySelector("#sv-launch-btn").addEventListener("click", function () { open(); });
    var subtabs = panel.querySelector(".sim-subtabs");
    if (subtabs && subtabs.parentNode) subtabs.parentNode.insertBefore(bar, subtabs.nextSibling);
    else panel.insertBefore(bar, panel.firstChild);
    return true;
  }

  function boot() {
    if (!mountLaunchBar()) {
      var tries = 0, t = setInterval(function () { tries++; if (mountLaunchBar() || tries > 20) clearInterval(t); }, 300);
    }
  }

  window.abrirSimEnVivo = open;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
