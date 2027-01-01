/* === MAPA DE TIROS INTERACTIVO (PitchAPI) === */
(function () {
  "use strict";

  var EV_LABELS = {
    goal: "Gol",
    saved: "Atajada",
    post: "Palo",
    blocked: "Bloqueado",
    miss: "Afuera",
    other: "Otro"
  };

  var SIT_LABELS = {
    RegularPlay: "Jugada",
    OpenPlay: "Jugada",
    FromCorner: "Córner",
    SetPiece: "Pelota parada",
    DirectFreeKick: "Tiro libre",
    FreeKick: "Tiro libre",
    Penalty: "Penal",
    FastBreak: "Contragolpe",
    ThrowInSetPiece: "Lateral"
  };

  var TYPE_LABELS = {
    RightFoot: "Pie derecho",
    LeftFoot: "Pie izquierdo",
    Header: "Cabeza",
    OtherBodyPart: "Otro"
  };

  var COLOR_HOME = "#38bdf8";
  var COLOR_AWAY = "#fb7185";
  var COLOR_GOAL = "#fbbf24";

  var st = {
    data: null,
    loading: false,
    error: "",
    tab: "match",
    search: "",
    matchIdx: 0,
    matchFilter: "all",
    teamIdx: 0,
    teamMode: "for",
    teamFilter: "all",
    selectedShot: null,
    overlayEl: null,
    fabEl: null
  };

  function esc(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function norm(s) {
    return String(s || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim();
  }

  function fmt(v, d) {
    var n = Number(v);
    if (!isFinite(n)) return "-";
    return n.toFixed(typeof d === "number" ? d : 2).replace(".", ",");
  }

  function fmtFecha(iso) {
    var m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? (m[3] + "/" + m[2] + "/" + m[1]) : String(iso || "");
  }

  function decodeShot(raw, m) {
    var meta = st.data.meta;
    var ev = meta.events[raw[6]] || "other";
    var sitRaw = meta.situations[raw[7]] || "RegularPlay";
    var typRaw = meta.shot_types[raw[8]] || "Other";
    var player = st.data.jugadores[raw[11]] || "Jugador";
    var isHome = raw[0] === 0;
    var eq = st.data.equipos[isHome ? m.l : m.v] || { n: "?" };
    var riv = st.data.equipos[isHome ? m.v : m.l] || { n: "?" };
    return {
      side: raw[0],
      x: raw[1],
      y: raw[2],
      xg: raw[3],
      xgot: raw[4],
      min: raw[5],
      ev: ev,
      sit: SIT_LABELS[sitRaw] || sitRaw,
      typ: TYPE_LABELS[typRaw] || typRaw,
      inBox: raw[9] === 1,
      onTgt: raw[10] === 1,
      player: player,
      gy: raw[12],
      gz: raw[13],
      teamName: eq.n,
      oppName: riv.n,
      fecha: m.f
    };
  }

  function radiusForXg(xg) {
    return Math.max(6.4, Math.min(19, 5.2 + Math.sqrt(Math.max(0, xg)) * 14));
  }

  function shotVisualProps(ev, teamColor) {
    if (ev === "goal") {
      return { fill: COLOR_GOAL, stroke: "#ffffff", sw: 2.3, op: 0.98, dash: "" };
    }
    if (ev === "saved") {
      return { fill: teamColor, stroke: "#f8fafc", sw: 1.7, op: 0.88, dash: "" };
    }
    if (ev === "post") {
      return { fill: "#fb923c", stroke: "#ffffff", sw: 1.6, op: 0.9, dash: "3,2" };
    }
    if (ev === "blocked") {
      return { fill: teamColor, stroke: "#ffffff", sw: 1.4, op: 0.78, dash: "" };
    }
    return { fill: teamColor, stroke: "#ffffff", sw: 1.5, op: 0.72, dash: "" };
  }

  function buildFullPitchSvg(shots, meta) {
    var pw = meta.pitch_w || 105;
    var ph = meta.pitch_h || 68;
    var W = 1050, H = 680;
    var sx = W / pw;
    var sy = H / ph;

    var penW = 16.5 * sx, penH = 40.32 * sy, penY = (H - penH) / 2;
    var sixW = 5.5 * sx, sixH = 18.32 * sy, sixY = (H - sixH) / 2;
    var penSpot = 11 * sx;
    var rMid = 9.15 * sy;

    var stripes = "";
    for (var i = 0; i < 12; i++) {
      if (i % 2 === 0) {
        stripes += '<rect x="' + (i * W / 12) + '" y="0" width="' + (W / 12 + 0.5) + '" height="' + H + '" fill="#246e45" opacity="0.72"/>';
      }
    }

    var dots = "";
    shots.forEach(function (s, idx) {
      var px = s.side === 0 ? s.x * sx : (W - s.x * sx);
      var py = s.side === 0 ? s.y * sy : (H - s.y * sy);
      var r = radiusForXg(s.xg);
      var vp = shotVisualProps(s.ev, s.side === 0 ? COLOR_HOME : COLOR_AWAY);
      var isSel = st.selectedShot && st.selectedShot._uid === s._uid;
      dots += '<circle class="mt-shot-dot' + (isSel ? " is-selected" : "") + '"' +
        ' data-shot-idx="' + idx + '"' +
        ' cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="' + r.toFixed(1) + '"' +
        ' fill="' + vp.fill + '" fill-opacity="' + vp.op + '"' +
        ' stroke="' + vp.stroke + '" stroke-width="' + vp.sw + '"' +
        (vp.dash ? ' stroke-dasharray="' + vp.dash + '"' : "") +
        '><title>' + esc(s.min + "' " + s.player + " · " + (EV_LABELS[s.ev] || s.ev) + " · xG " + fmt(s.xg)) + '</title></circle>';
    });

    return '' +
      '<svg class="mt-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Mapa de tiros en cancha completa">' +
      '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="#1d5b39"/>' +
      stripes +
      '<g fill="none" stroke="rgba(255,255,255,0.78)" stroke-width="2.4">' +
        '<rect x="2" y="2" width="' + (W - 4) + '" height="' + (H - 4) + '"/>' +
        '<line x1="' + (W / 2) + '" y1="0" x2="' + (W / 2) + '" y2="' + H + '"/>' +
        '<circle cx="' + (W / 2) + '" cy="' + (H / 2) + '" r="' + rMid.toFixed(1) + '"/>' +
        '<rect x="2" y="' + penY.toFixed(1) + '" width="' + penW.toFixed(1) + '" height="' + penH.toFixed(1) + '"/>' +
        '<rect x="2" y="' + sixY.toFixed(1) + '" width="' + sixW.toFixed(1) + '" height="' + sixH.toFixed(1) + '"/>' +
        '<rect x="' + (W - penW - 2).toFixed(1) + '" y="' + penY.toFixed(1) + '" width="' + penW.toFixed(1) + '" height="' + penH.toFixed(1) + '"/>' +
        '<rect x="' + (W - sixW - 2).toFixed(1) + '" y="' + sixY.toFixed(1) + '" width="' + sixW.toFixed(1) + '" height="' + sixH.toFixed(1) + '"/>' +
      '</g>' +
      '<circle cx="' + (W / 2) + '" cy="' + (H / 2) + '" r="4" fill="rgba(226,244,234,0.6)"/>' +
      '<circle cx="' + penSpot.toFixed(1) + '" cy="' + (H / 2) + '" r="3.5" fill="rgba(226,244,234,0.6)"/>' +
      '<circle cx="' + (W - penSpot).toFixed(1) + '" cy="' + (H / 2) + '" r="3.5" fill="rgba(226,244,234,0.6)"/>' +
      '<text x="' + (W * 0.25) + '" y="26" fill="rgba(251,113,133,0.75)" font-size="16" font-weight="700" text-anchor="middle">← ATACA VISITA</text>' +
      '<text x="' + (W * 0.75) + '" y="26" fill="rgba(56,189,248,0.8)" font-size="16" font-weight="700" text-anchor="middle">ATACA LOCAL →</text>' +
      dots +
      '</svg>';
  }

  function buildHalfPitchSvg(shots, meta, baseColor) {
    var pw = meta.pitch_w || 105;
    var ph = meta.pitch_h || 68;
    var W = 680, H = 520, topPad = 26;
    var halfLen = pw * 0.5;
    var sx = W / ph;
    var sy = (H - topPad - 8) / halfLen;

    var penW = 40.32 * sx, penH = 16.5 * sy;
    var sixW = 18.32 * sx, sixH = 5.5 * sy;
    var goalW = 7.32 * sx;
    var penSpotY = topPad + 11 * sy;

    var stripes = "";
    for (var i = 0; i < 8; i++) {
      if (i % 2 === 0) {
        stripes += '<rect x="0" y="' + (topPad + i * (H - topPad) / 8) + '" width="' + W + '" height="' + ((H - topPad) / 8 + 0.5) + '" fill="#246e45" opacity="0.72"/>';
      }
    }

    var dots = "";
    shots.forEach(function (s, idx) {
      var xClamped = Math.max(halfLen + 0.8, Math.min(pw, s.x));
      var px = (s.y / ph) * W;
      var py = topPad + (pw - xClamped) * sy;
      var r = radiusForXg(s.xg) * 0.92;
      var vp = shotVisualProps(s.ev, baseColor);
      var isSel = st.selectedShot && st.selectedShot._uid === s._uid;
      dots += '<circle class="mt-shot-dot' + (isSel ? " is-selected" : "") + '"' +
        ' data-shot-idx="' + idx + '"' +
        ' cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="' + r.toFixed(1) + '"' +
        ' fill="' + vp.fill + '" fill-opacity="' + vp.op + '"' +
        ' stroke="' + vp.stroke + '" stroke-width="' + vp.sw + '"' +
        (vp.dash ? ' stroke-dasharray="' + vp.dash + '"' : "") +
        '><title>' + esc(s.player + " (" + fmtFecha(s.fecha).slice(0, 5) + ") · " + (EV_LABELS[s.ev] || s.ev) + " · xG " + fmt(s.xg)) + '</title></circle>';
    });

    return '' +
      '<svg class="mt-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Mapa de tiros en media cancha">' +
      '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="#1d5b39"/>' +
      stripes +
      '<g fill="none" stroke="rgba(255,255,255,0.78)" stroke-width="2.2">' +
        '<rect x="2" y="' + topPad + '" width="' + (W - 4) + '" height="' + (H - topPad - 2) + '"/>' +
        '<rect x="' + ((W - goalW) / 2).toFixed(1) + '" y="' + (topPad - 14) + '" width="' + goalW.toFixed(1) + '" height="14"/>' +
        '<rect x="' + ((W - penW) / 2).toFixed(1) + '" y="' + topPad + '" width="' + penW.toFixed(1) + '" height="' + penH.toFixed(1) + '"/>' +
        '<rect x="' + ((W - sixW) / 2).toFixed(1) + '" y="' + topPad + '" width="' + sixW.toFixed(1) + '" height="' + sixH.toFixed(1) + '"/>' +
      '</g>' +
      '<circle cx="' + (W / 2) + '" cy="' + penSpotY.toFixed(1) + '" r="3.5" fill="rgba(226,244,234,0.65)"/>' +
      dots +
      '</svg>';
  }

  function buildGoalmouthSvg(shots, meta) {
    var gy0 = meta.goal_y_min || 30.34;
    var gy1 = meta.goal_y_max || 37.66;
    var gz1 = meta.goal_z_max || 2.44;
    var padY = (gy1 - gy0) * 0.28;
    var minY = gy0 - padY, maxY = gy1 + padY;
    var maxZ = gz1 * 1.48;
    var W = 360, H = 165, bottom = 148;

    function mapY(y) { return 12 + ((maxY - y) / (maxY - minY)) * (W - 24); }
    function mapZ(z) { return bottom - (Math.max(0, Math.min(maxZ, z)) / maxZ) * (bottom - 14); }

    var xLeft = mapY(gy1), xRight = mapY(gy0), yTop = mapZ(gz1);

    var valid = shots.filter(function (s) { return s.gy !== null && s.gz !== null; });
    if (!valid.length) {
      return '<div class="mt-empty" style="padding:18px 8px">Sin coordenadas de arco en este filtro.</div>';
    }

    var dots = valid.map(function (s) {
      var cx = Math.max(10, Math.min(W - 10, mapY(s.gy)));
      var cy = Math.max(10, Math.min(bottom, mapZ(s.gz)));
      var vp = shotVisualProps(s.ev, s.side === 0 ? COLOR_HOME : COLOR_AWAY);
      return '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + (s.ev === "goal" ? 6 : 4.5) + '"' +
        ' fill="' + vp.fill + '" fill-opacity="' + vp.op + '" stroke="' + vp.stroke + '" stroke-width="1.4">' +
        '<title>' + esc(s.min + "' " + s.player + " · " + (EV_LABELS[s.ev] || s.ev) + " · xGOT " + fmt(s.xgot)) + '</title></circle>';
    }).join("");

    return '' +
      '<svg class="mt-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Vista frontal del arco">' +
      '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="#0d1722"/>' +
      '<line x1="6" y1="' + bottom + '" x2="' + (W - 6) + '" y2="' + bottom + '" stroke="rgba(148,163,184,0.45)" stroke-width="2"/>' +
      '<rect x="' + xLeft.toFixed(1) + '" y="' + yTop.toFixed(1) + '" width="' + (xRight - xLeft).toFixed(1) + '" height="' + (bottom - yTop).toFixed(1) + '" fill="rgba(255,255,255,0.04)" stroke="rgba(241,245,249,0.75)" stroke-width="3"/>' +
      dots +
      '</svg>';
  }

  function buildXgRaceSvg(shots) {
    var W = 360, H = 155, padL = 28, padR = 10, padT = 14, padB = 24;
    var maxM = 95;
    shots.forEach(function (s) { if (s.min > maxM) maxM = s.min + 2; });

    var cumH = 0, cumA = 0;
    var ptsH = [[0, 0]], ptsA = [[0, 0]], goals = [];
    shots.slice().sort(function (a, b) { return a.min - b.min; }).forEach(function (s) {
      if (s.side === 0) {
        cumH += s.xg;
        ptsH.push([s.min, cumH]);
        if (s.ev === "goal") goals.push({ side: 0, min: s.min, v: cumH });
      } else {
        cumA += s.xg;
        ptsA.push([s.min, cumA]);
        if (s.ev === "goal") goals.push({ side: 1, min: s.min, v: cumA });
      }
    });
    ptsH.push([maxM, cumH]);
    ptsA.push([maxM, cumA]);

    var maxY = Math.max(1.2, cumH, cumA) * 1.15;
    function mx(m) { return padL + (m / maxM) * (W - padL - padR); }
    function my(v) { return H - padB - (v / maxY) * (H - padT - padB); }

    function stepPath(pts) {
      var d = "M" + mx(pts[0][0]).toFixed(1) + " " + my(pts[0][1]).toFixed(1);
      for (var i = 1; i < pts.length; i++) {
        d += " H" + mx(pts[i][0]).toFixed(1) + " V" + my(pts[i][1]).toFixed(1);
      }
      return d;
    }

    var gDots = goals.map(function (g) {
      return '<circle cx="' + mx(g.min).toFixed(1) + '" cy="' + my(g.v).toFixed(1) + '" r="4.5" fill="' + COLOR_GOAL + '" stroke="' + (g.side === 0 ? COLOR_HOME : COLOR_AWAY) + '" stroke-width="2"/>';
    }).join("");

    return '' +
      '<svg class="mt-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Curva de xG acumulado">' +
      '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="#0d1722"/>' +
      '<line x1="' + padL + '" y1="' + my(0) + '" x2="' + (W - padR) + '" y2="' + my(0) + '" stroke="rgba(255,255,255,0.2)"/>' +
      '<line x1="' + mx(45).toFixed(1) + '" y1="' + padT + '" x2="' + mx(45).toFixed(1) + '" y2="' + (H - padB) + '" stroke="rgba(255,255,255,0.12)" stroke-dasharray="3,3"/>' +
      '<text x="' + padL + '" y="' + (H - 6) + '" fill="#8ea5bc" font-size="10">0\'</text>' +
      '<text x="' + mx(45).toFixed(1) + '" y="' + (H - 6) + '" fill="#8ea5bc" font-size="10" text-anchor="middle">45\'</text>' +
      '<text x="' + (W - padR) + '" y="' + (H - 6) + '" fill="#8ea5bc" font-size="10" text-anchor="end">90\'+</text>' +
      '<text x="4" y="' + (padT + 4) + '" fill="#8ea5bc" font-size="10">' + fmt(maxY, 1) + '</text>' +
      '<text x="4" y="' + my(0) + '" fill="#8ea5bc" font-size="10">0</text>' +
      '<path d="' + stepPath(ptsH) + '" fill="none" stroke="' + COLOR_HOME + '" stroke-width="2.4"/>' +
      '<path d="' + stepPath(ptsA) + '" fill="none" stroke="' + COLOR_AWAY + '" stroke-width="2.4"/>' +
      gDots +
      '</svg>';
  }

  function renderInspector(shot) {
    if (!shot) {
      return '<div class="mt-inspector"><span class="mt-inspector-empty">Tocá o pasá el cursor por cualquier remate en la cancha para ver jugador, minuto, situación y xG.</span></div>';
    }
    var bCls = "mt-badge mt-badge-" + (EV_LABELS[shot.ev] ? shot.ev : "miss");
    return '' +
      '<div class="mt-inspector">' +
        '<div>' +
          '<span class="' + bCls + '">' + esc(EV_LABELS[shot.ev] || shot.ev) + '</span>' +
          '<strong>' + esc(shot.player) + '</strong> · ' + shot.min + '\' · ' + esc(shot.teamName) +
          '<div style="font-size:12px;color:#9eb5c9;margin-top:2px">' + esc(shot.sit) + ' · ' + esc(shot.typ) + ' · ' + (shot.inBox ? 'Adentro del área' : 'Fuera del área') + ' · vs ' + esc(shot.oppName) + ' (' + fmtFecha(shot.fecha) + ')</div>' +
        '</div>' +
        '<div style="text-align:right;font-variant-numeric:tabular-nums">' +
          '<div style="font-size:15px;font-weight:900;color:#fff">xG ' + fmt(shot.xg) + '</div>' +
          '<div style="font-size:11.5px;color:#9eb5c9">xGOT ' + fmt(shot.xgot) + '</div>' +
        '</div>' +
      '</div>';
  }

  function filterMatchShots(shots) {
    return shots.filter(function (s) {
      if (st.matchFilter === "goal") return s.ev === "goal";
      if (st.matchFilter === "ontgt") return s.onTgt || s.ev === "goal" || s.ev === "saved";
      if (st.matchFilter === "home") return s.side === 0;
      if (st.matchFilter === "away") return s.side === 1;
      return true;
    });
  }

  function getTeamShots(teamIdx, mode) {
    var out = [];
    var parts = st.data.partidos;
    for (var i = 0; i < parts.length; i++) {
      var m = parts[i];
      var esLocal = m.l === teamIdx;
      var esVisita = m.v === teamIdx;
      if (!esLocal && !esVisita) continue;
      var targetSide = mode === "for" ? (esLocal ? 0 : 1) : (esLocal ? 1 : 0);
      for (var j = 0; j < m.t.length; j++) {
        if (m.t[j][0] !== targetSide) continue;
        var s = decodeShot(m.t[j], m);
        s._uid = i + "_" + j;
        out.push(s);
      }
    }
    return out;
  }

  function filterTeamShots(shots) {
    return shots.filter(function (s) {
      if (st.teamFilter === "goal") return s.ev === "goal";
      if (st.teamFilter === "ontgt") return s.onTgt || s.ev === "goal" || s.ev === "saved";
      if (st.teamFilter === "box") return s.inBox;
      if (st.teamFilter === "out") return !s.inBox;
      return true;
    });
  }

  function renderMatchTab(body) {
    var d = st.data;
    var q = norm(st.search);
    var opts = [];
    d.partidos.forEach(function (m, idx) {
      var hl = d.equipos[m.l].n;
      var hv = d.equipos[m.v].n;
      if (q && norm(hl + " " + hv + " " + m.f).indexOf(q) === -1) return;
      opts.push({ idx: idx, label: fmtFecha(m.f).slice(0, 5) + " · " + hl + " " + m.gl + "-" + m.gv + " " + hv });
    });

    if (opts.length && !opts.some(function (o) { return o.idx === st.matchIdx; })) {
      st.matchIdx = opts[0].idx;
      st.selectedShot = null;
    }

    var m = d.partidos[st.matchIdx] || d.partidos[0];
    var eqL = d.equipos[m.l];
    var eqV = d.equipos[m.v];
    var allShots = m.t.map(function (raw, i) {
      var s = decodeShot(raw, m);
      s._uid = st.matchIdx + "_" + i;
      return s;
    });
    var shots = filterMatchShots(allShots);
    var cntL = allShots.filter(function (s) { return s.side === 0; }).length;
    var cntV = allShots.length - cntL;

    body.innerHTML = '' +
      '<div class="mt-controls">' +
        '<input id="mt-search" class="mt-input" type="search" placeholder="Filtrar club (ej: Boca)..." value="' + esc(st.search) + '" />' +
        '<select id="mt-match-sel" class="mt-select">' +
          (opts.length
            ? opts.slice(0, 200).map(function (o) {
                return '<option value="' + o.idx + '"' + (o.idx === st.matchIdx ? " selected" : "") + '>' + esc(o.label) + '</option>';
              }).join("")
            : '<option value="0">Sin partidos para ese filtro</option>') +
        '</select>' +
      '</div>' +
      '<div class="mt-pills">' +
        [['all', 'Todos (' + allShots.length + ')'], ['goal', 'Goles'], ['ontgt', 'Al arco'], ['home', 'Local'], ['away', 'Visita']].map(function (p) {
          return '<button type="button" class="mt-pill' + (st.matchFilter === p[0] ? ' active' : '') + '" data-mf="' + p[0] + '">' + p[1] + '</button>';
        }).join("") +
      '</div>' +
      '<div class="mt-scoreboard">' +
        '<div class="mt-team">' +
          (eqL.e ? '<img class="mt-shield" src="' + esc(eqL.e) + '" alt="" onerror="this.style.display=\'none\'">' : '') +
          '<div><div class="mt-team-name"><span class="mt-team-dot" style="background:' + COLOR_HOME + '"></span>' + esc(eqL.n) + '</div>' +
          '<div class="mt-team-meta">' + cntL + ' tiros · ' + m.sotl + ' al arco · xGOT ' + fmt(m.xgotl) + '</div></div>' +
        '</div>' +
        '<div class="mt-score"><div class="mt-score-num">' + m.gl + ' - ' + m.gv + '</div><div class="mt-score-xg">xG ' + fmt(m.xgl) + ' — ' + fmt(m.xgv) + '</div></div>' +
        '<div class="mt-team away">' +
          '<div><div class="mt-team-name">' + esc(eqV.n) + '<span class="mt-team-dot" style="background:' + COLOR_AWAY + ';margin:0 0 0 5px"></span></div>' +
          '<div class="mt-team-meta">' + cntV + ' tiros · ' + m.sotv + ' al arco · xGOT ' + fmt(m.xgotv) + '</div></div>' +
          (eqV.e ? '<img class="mt-shield" src="' + esc(eqV.e) + '" alt="" onerror="this.style.display=\'none\'">' : '') +
        '</div>' +
      '</div>' +
      '<div id="mt-inspector-slot">' + renderInspector(st.selectedShot) + '</div>' +
      '<div class="mt-grid">' +
        '<div class="mt-card">' +
          '<div class="mt-card-title"><span>Cancha completa · ' + fmtFecha(m.f) + '</span><span>Tamaño = xG</span></div>' +
          buildFullPitchSvg(shots, d.meta) +
          '<div class="mt-legend">' +
            '<span class="mt-leg-item"><span class="mt-leg-circ" style="background:' + COLOR_GOAL + ';border:1.5px solid #fff"></span>Gol</span>' +
            '<span class="mt-leg-item"><span class="mt-leg-circ" style="background:' + COLOR_HOME + ';border:1.5px solid #fff"></span>Al arco</span>' +
            '<span class="mt-leg-item"><span class="mt-leg-circ" style="background:#fb923c"></span>Palo</span>' +
            '<span class="mt-leg-item"><span class="mt-leg-circ" style="background:' + COLOR_HOME + ';opacity:0.4"></span>Afuera / bloq.</span>' +
          '</div>' +
        '</div>' +
        '<div class="mt-side-stack">' +
          '<div class="mt-card">' +
            '<div class="mt-card-title"><span>xG acumulado por minuto</span></div>' +
            buildXgRaceSvg(allShots) +
          '</div>' +
          '<div class="mt-card">' +
            '<div class="mt-card-title"><span>Vista frontal del arco</span></div>' +
            buildGoalmouthSvg(shots, d.meta) +
          '</div>' +
        '</div>' +
      '</div>';

    var srch = body.querySelector("#mt-search");
    if (srch) {
      srch.addEventListener("input", function () {
        st.search = srch.value;
        var curPos = srch.selectionStart || st.search.length;
        render();
        var rootEl = getRootEl();
        var reSrch = rootEl ? rootEl.querySelector("#mt-search") : null;
        if (reSrch) { reSrch.focus(); reSrch.setSelectionRange(curPos, curPos); }
      });
    }
    var sel = body.querySelector("#mt-match-sel");
    if (sel) {
      sel.addEventListener("change", function () {
        st.matchIdx = Number(sel.value) || 0;
        st.selectedShot = null;
        render();
      });
    }
    body.querySelectorAll("[data-mf]").forEach(function (b) {
      b.addEventListener("click", function () {
        st.matchFilter = b.getAttribute("data-mf");
        st.selectedShot = null;
        render();
      });
    });
    bindShotInteractions(body, shots);
  }

  function renderTeamTab(body) {
    var d = st.data;
    var sortedEqs = d.equipos.map(function (eq, i) { return { i: i, n: eq.n }; }).sort(function (a, b) {
      return a.n.localeCompare(b.n);
    });
    var allShots = getTeamShots(st.teamIdx, st.teamMode);
    var shots = filterTeamShots(allShots);

    var sumXg = 0, goles = 0, inBoxCnt = 0, onTgtCnt = 0;
    var byPlayer = {};
    shots.forEach(function (s) {
      sumXg += s.xg;
      if (s.ev === "goal") goles++;
      if (s.inBox) inBoxCnt++;
      if (s.onTgt || s.ev === "goal" || s.ev === "saved") onTgtCnt++;
      if (!byPlayer[s.player]) byPlayer[s.player] = { n: s.player, t: 0, g: 0, xg: 0 };
      byPlayer[s.player].t++;
      if (s.ev === "goal") byPlayer[s.player].g++;
      byPlayer[s.player].xg += s.xg;
    });

    var topPl = Object.keys(byPlayer).map(function (k) { return byPlayer[k]; })
      .sort(function (a, b) { return b.xg - a.xg || b.g - a.g; })
      .slice(0, 8);

    var dif = goles - sumXg;
    var pctBox = shots.length ? Math.round((inBoxCnt / shots.length) * 100) : 0;
    var pctSot = shots.length ? Math.round((onTgtCnt / shots.length) * 100) : 0;
    var baseColor = st.teamMode === "for" ? COLOR_HOME : COLOR_AWAY;

    body.innerHTML = '' +
      '<div class="mt-controls">' +
        '<select id="mt-team-sel" class="mt-select">' +
          sortedEqs.map(function (eq) {
            return '<option value="' + eq.i + '"' + (eq.i === st.teamIdx ? " selected" : "") + '>' + esc(eq.n) + '</option>';
          }).join("") +
        '</select>' +
        '<div class="mt-pills">' +
          '<button type="button" class="mt-pill' + (st.teamMode === "for" ? " active" : "") + '" data-tm="for">A favor</button>' +
          '<button type="button" class="mt-pill' + (st.teamMode === "against" ? " active" : "") + '" data-tm="against">En contra</button>' +
        '</div>' +
      '</div>' +
      '<div class="mt-pills">' +
        [['all', 'Todos (' + allShots.length + ')'], ['goal', 'Goles'], ['ontgt', 'Al arco'], ['box', 'Adentro del área'], ['out', 'Fuera del área']].map(function (p) {
          return '<button type="button" class="mt-pill' + (st.teamFilter === p[0] ? ' active' : '') + '" data-tf="' + p[0] + '">' + p[1] + '</button>';
        }).join("") +
      '</div>' +
      '<div class="mt-kpis">' +
        '<div class="mt-kpi"><div class="mt-kpi-val">' + shots.length + '</div><div class="mt-kpi-lbl">Tiros filtrados</div></div>' +
        '<div class="mt-kpi"><div class="mt-kpi-val">' + goles + '</div><div class="mt-kpi-lbl">Goles</div></div>' +
        '<div class="mt-kpi"><div class="mt-kpi-val">' + fmt(sumXg, 1) + '</div><div class="mt-kpi-lbl">xG acumulado</div></div>' +
        '<div class="mt-kpi"><div class="mt-kpi-val" style="color:' + (dif >= 0 ? '#4ade80' : '#f87171') + '">' + (dif >= 0 ? '+' : '') + fmt(dif, 1) + '</div><div class="mt-kpi-lbl">Goles − xG</div></div>' +
        '<div class="mt-kpi"><div class="mt-kpi-val">' + pctBox + '%</div><div class="mt-kpi-lbl">En el área</div></div>' +
        '<div class="mt-kpi"><div class="mt-kpi-val">' + pctSot + '%</div><div class="mt-kpi-lbl">Al arco</div></div>' +
      '</div>' +
      '<div id="mt-inspector-slot">' + renderInspector(st.selectedShot) + '</div>' +
      '<div class="mt-grid">' +
        '<div class="mt-card">' +
          '<div class="mt-card-title"><span>Media cancha · ' + esc(d.equipos[st.teamIdx].n) + ' (' + (st.teamMode === "for" ? "a favor" : "en contra") + ')</span><span>' + d.meta.filtro_anio + '</span></div>' +
          buildHalfPitchSvg(shots, d.meta, baseColor) +
        '</div>' +
        '<div class="mt-side-stack">' +
          '<div class="mt-card">' +
            '<div class="mt-card-title"><span>' + (st.teamMode === "for" ? "Top rematadores" : "Quienes más le patearon") + '</span></div>' +
            '<table class="mt-table"><thead><tr><th>Jugador</th><th class="num">T</th><th class="num">G</th><th class="num">xG</th></tr></thead><tbody>' +
            (topPl.length
              ? topPl.map(function (pl) {
                  return '<tr><td>' + esc(pl.n) + '</td><td class="num">' + pl.t + '</td><td class="num">' + pl.g + '</td><td class="num">' + fmt(pl.xg, 2) + '</td></tr>';
                }).join("")
              : '<tr><td colspan="4" style="color:#8ea5bc">Sin remates</td></tr>') +
            '</tbody></table>' +
          '</div>' +
          '<div class="mt-card">' +
            '<div class="mt-card-title"><span>Vista frontal del arco</span></div>' +
            buildGoalmouthSvg(shots.slice(0, 180), d.meta) +
          '</div>' +
        '</div>' +
      '</div>';

    var sel = body.querySelector("#mt-team-sel");
    if (sel) {
      sel.addEventListener("change", function () {
        st.teamIdx = Number(sel.value) || 0;
        st.selectedShot = null;
        render();
      });
    }
    body.querySelectorAll("[data-tm]").forEach(function (b) {
      b.addEventListener("click", function () {
        st.teamMode = b.getAttribute("data-tm");
        st.selectedShot = null;
        render();
      });
    });
    body.querySelectorAll("[data-tf]").forEach(function (b) {
      b.addEventListener("click", function () {
        st.teamFilter = b.getAttribute("data-tf");
        st.selectedShot = null;
        render();
      });
    });
    bindShotInteractions(body, shots);
  }

  function bindShotInteractions(body, shots) {
    var slot = body.querySelector("#mt-inspector-slot");
    body.querySelectorAll("[data-shot-idx]").forEach(function (el) {
      var pick = function () {
        var idx = Number(el.getAttribute("data-shot-idx"));
        var shot = shots[idx];
        if (!shot) return;
        st.selectedShot = shot;
        body.querySelectorAll(".mt-shot-dot.is-selected").forEach(function (d) { d.classList.remove("is-selected"); });
        el.classList.add("is-selected");
        if (slot) slot.innerHTML = renderInspector(shot);
      };
      el.addEventListener("click", pick);
      el.addEventListener("mouseenter", pick);
    });
  }

  function getRootEl() {
    return st.inlineEl || st.overlayEl;
  }

  function render() {
    var root = getRootEl();
    if (!root) return;
    var body = root.querySelector("#mt-body");
    var sub = root.querySelector("#mt-sub");
    if (!body) return;
    root.querySelectorAll(".mt-tab").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-tab") === st.tab);
    });

    if (st.loading) {
      body.innerHTML = '<div class="mt-empty">Cargando mapa de tiros…</div>';
      return;
    }
    if (st.error) {
      body.innerHTML = '<div class="mt-empty">' + esc(st.error) + '</div>';
      return;
    }
    if (!st.data || !st.data.partidos || !st.data.partidos.length) {
      body.innerHTML = '<div class="mt-empty">Todavía no hay datos en mapa_tiros.json. Corré python src/generar_mapa_tiros.py.</div>';
      return;
    }

    var m = st.data.meta;
    if (sub) {
      sub.textContent = m.partidos + " partidos · " + m.tiros.toLocaleString("es-AR") + " tiros (" + fmtFecha(m.desde) + " al " + fmtFecha(m.hasta) + ")";
    }

    if (st.tab === "match") renderMatchTab(body);
    else renderTeamTab(body);
  }

  function ensureOverlay() {
    if (st.overlayEl) return st.overlayEl;
    var ov = document.createElement("div");
    ov.id = "mt-overlay";
    ov.className = "mt-overlay hidden";
    ov.innerHTML = '' +
      '<div class="mt-modal" role="dialog" aria-modal="true" aria-label="Mapa de tiros">' +
        '<div class="mt-head">' +
          '<div class="mt-title-wrap"><h2 class="mt-title">Mapa de Tiros</h2><div class="mt-sub" id="mt-sub">Datos de PitchAPI</div></div>' +
          '<button type="button" class="mt-close" id="mt-close" aria-label="Cerrar">×</button>' +
        '</div>' +
        '<div class="mt-tabs">' +
          '<button type="button" class="mt-tab active" data-tab="match">Por partido</button>' +
          '<button type="button" class="mt-tab" data-tab="team">Por equipo</button>' +
        '</div>' +
        '<div class="mt-body" id="mt-body"></div>' +
      '</div>';
    document.body.appendChild(ov);

    ov.querySelector("#mt-close").addEventListener("click", close);
    ov.addEventListener("click", function (ev) { if (ev.target === ov) close(); });
    ov.querySelectorAll(".mt-tab").forEach(function (b) {
      b.addEventListener("click", function () {
        st.tab = b.getAttribute("data-tab");
        st.selectedShot = null;
        render();
      });
    });
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && !ov.classList.contains("hidden")) close();
    });

    st.overlayEl = ov;
    return ov;
  }

  function loadData() {
    if (st.data || st.loading) return;
    st.loading = true;
    render();
    fetch("./mapa_tiros.json", { cache: "no-store" })
      .then(function (r) {
        if (!r.ok) throw new Error("No se encontró ./mapa_tiros.json");
        return r.json();
      })
      .then(function (json) {
        st.data = json;
        st.loading = false;
        st.error = "";
        render();
      })
      .catch(function (err) {
        st.loading = false;
        st.error = err.message || "Error cargando mapa_tiros.json";
        render();
      });
  }

  function ensureInline() {
    if (st.inlineEl) return st.inlineEl;
    var host = document.getElementById("mapapanel-tiros");
    if (!host) return null;
    var box = document.createElement("div");
    box.id = "mt-inline";
    box.className = "mt-inline";
    box.innerHTML = '' +
      '<div class="mt-head">' +
        '<div class="mt-title-wrap"><h2 class="mt-title">Mapa de Tiros</h2><div class="mt-sub" id="mt-sub">Datos de PitchAPI</div></div>' +
      '</div>' +
      '<div class="mt-tabs">' +
        '<button type="button" class="mt-tab active" data-tab="match">Por partido</button>' +
        '<button type="button" class="mt-tab" data-tab="team">Por equipo</button>' +
      '</div>' +
      '<div class="mt-body" id="mt-body"></div>';
    host.innerHTML = "";
    host.appendChild(box);
    box.querySelectorAll(".mt-tab").forEach(function (b) {
      b.addEventListener("click", function () {
        st.tab = b.getAttribute("data-tab");
        st.selectedShot = null;
        render();
      });
    });
    st.inlineEl = box;
    return box;
  }

  function activarSubtabMapa(id) {
    document.querySelectorAll(".mapa-subtab-btn").forEach(function (btn) {
      var act = btn.getAttribute("data-mapatab") === id;
      btn.classList.toggle("active", act);
      btn.setAttribute("aria-selected", act ? "true" : "false");
    });
    document.querySelectorAll(".mapa-subtab-panel").forEach(function (panel) {
      panel.classList.toggle("active", panel.id === "mapapanel-" + id);
    });
    if (id === "tiros") {
      ensureInline();
      if (!st.data && !st.loading) loadData();
      else render();
    }
  }

  function initMapaSubtabs() {
    document.querySelectorAll(".mapa-subtab-btn").forEach(function (btn) {
      if (btn.dataset.mtBound === "1") return;
      btn.dataset.mtBound = "1";
      btn.addEventListener("click", function () {
        activarSubtabMapa(btn.getAttribute("data-mapatab"));
      });
    });
  }

  function open() {
    var inlineHost = document.getElementById("mapapanel-tiros");
    if (inlineHost) {
      var tabBtn = document.querySelector('.tab-btn[data-tab="mapa"]');
      if (tabBtn && !tabBtn.classList.contains("active")) tabBtn.click();
      activarSubtabMapa("tiros");
      var sec = document.getElementById("panel-mapa");
      if (sec && sec.scrollIntoView) sec.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    var ov = ensureOverlay();
    ov.classList.remove("hidden");
    document.body.style.overflow = "hidden";
    if (st.fabEl) st.fabEl.classList.add("is-hidden");
    if (!st.data) loadData();
    else render();
  }

  function close() {
    if (!st.overlayEl) return;
    st.overlayEl.classList.add("hidden");
    document.body.style.overflow = "";
    syncFab();
  }

  function syncFab() {
    if (!st.fabEl) return;
    var ovOpen = st.overlayEl && !st.overlayEl.classList.contains("hidden");
    var dtt = document.getElementById("dtt-overlay");
    var imp = document.getElementById("imp-overlay");
    var other = (dtt && !dtt.classList.contains("hidden")) || (imp && !imp.classList.contains("hidden"));
    st.fabEl.classList.toggle("is-hidden", !!(ovOpen || other));
  }

  function boot() {
    var inlineHost = document.getElementById("mapapanel-tiros");
    if (inlineHost) {
      initMapaSubtabs();
      if (inlineHost.classList.contains("active")) {
        ensureInline();
        if (!st.data) loadData();
      }
      return;
    }
    var btn = document.createElement("button");
    btn.type = "button";
    btn.id = "mt-fab";
    btn.className = "mt-fab";
    btn.innerHTML = '<span class="mt-fab-dot"></span><span>Mapa de Tiros</span>';
    btn.addEventListener("click", open);
    document.body.appendChild(btn);
    st.fabEl = btn;
    document.addEventListener("click", function () { setTimeout(syncFab, 70); });
  }

  window.abrirMapaTiros = open;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();