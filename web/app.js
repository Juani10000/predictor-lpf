(() => {
  "use strict";

  const MAX_GOLES = 8;
  const HEAT_SIZE = 4;

  const CLUB_STYLES = {
    "river plate": { code: "RIV", bg: "linear-gradient(135deg,#dc2626,#ffffff)", fg: "#111827" },
    "boca juniors": { code: "BOC", bg: "linear-gradient(180deg,#1d4ed8 32%,#facc15 32%,#facc15 68%,#1d4ed8 68%)", fg: "#0b1120" },
    "racing club": { code: "RAC", bg: "linear-gradient(135deg,#38bdf8,#f8fafc)", fg: "#082f49" },
    "independiente": { code: "IND", bg: "#dc2626", fg: "#ffffff" },
    "san lorenzo": { code: "SLO", bg: "linear-gradient(135deg,#1d4ed8,#dc2626)", fg: "#ffffff" },
    "huracan": { code: "HUR", bg: "#f8fafc", fg: "#dc2626" },
    "velez sarsfield": { code: "VEL", bg: "linear-gradient(135deg,#f8fafc,#1d4ed8)", fg: "#0f172a" },
    "rosario central": { code: "CEN", bg: "linear-gradient(135deg,#1d4ed8,#facc15)", fg: "#0b1120" },
    "newells": { code: "NOB", bg: "linear-gradient(135deg,#dc2626 50%,#111827 50%)", fg: "#ffffff" },
    "estudiantes": { code: "EST", bg: "linear-gradient(135deg,#dc2626,#f8fafc)", fg: "#111827" },
    "gimnasia": { code: "GIM", bg: "linear-gradient(135deg,#1e3a8a,#f8fafc)", fg: "#0f172a" },
    "talleres": { code: "TAL", bg: "linear-gradient(135deg,#0f172a,#f8fafc)", fg: "#1e3a8a" },
    "belgrano": { code: "BEL", bg: "#0ea5e9", fg: "#ffffff" },
    "instituto": { code: "INS", bg: "linear-gradient(135deg,#dc2626,#f8fafc)", fg: "#111827" },
    "lanus": { code: "LAN", bg: "#7f1d1d", fg: "#fde68a" },
    "banfield": { code: "BAN", bg: "linear-gradient(135deg,#15803d,#f8fafc)", fg: "#052e16" },
    "argentinos": { code: "ARG", bg: "#e11d48", fg: "#ffffff" },
    "defensa": { code: "DEF", bg: "linear-gradient(135deg,#15803d,#facc15)", fg: "#052e16" },
    "union": { code: "UNI", bg: "linear-gradient(135deg,#dc2626,#f8fafc)", fg: "#111827" },
    "colon": { code: "COL", bg: "linear-gradient(135deg,#dc2626 50%,#0f172a 50%)", fg: "#ffffff" },
    "tigre": { code: "TIG", bg: "linear-gradient(135deg,#1d4ed8,#dc2626)", fg: "#ffffff" },
    "platense": { code: "PLA", bg: "#5c4033", fg: "#f8fafc" },
    "godoy cruz": { code: "GOD", bg: "linear-gradient(135deg,#1d4ed8,#f8fafc)", fg: "#0f172a" },
    "atletico tucuman": { code: "ATU", bg: "linear-gradient(135deg,#38bdf8,#f8fafc)", fg: "#0c4a6e" },
    "central cordoba": { code: "CCO", bg: "linear-gradient(135deg,#0f172a,#f8fafc)", fg: "#111827" },
    "barracas": { code: "BAR", bg: "linear-gradient(135deg,#dc2626,#f8fafc)", fg: "#111827" },
    "sarmiento": { code: "SAR", bg: "#15803d", fg: "#ffffff" },
    "rivadavia": { code: "IRV", bg: "#1e3a8a", fg: "#ffffff" },
    "riestra": { code: "RIE", bg: "#18181b", fg: "#ffffff" },
    "aldosivi": { code: "ALD", bg: "linear-gradient(135deg,#15803d,#facc15)", fg: "#052e16" },
    "san martin": { code: "SMT", bg: "linear-gradient(135deg,#15803d,#0f172a)", fg: "#f8fafc" },
    "arsenal": { code: "ARS", bg: "linear-gradient(135deg,#38bdf8,#dc2626)", fg: "#ffffff" },
    "patronato": { code: "PAT", bg: "linear-gradient(135deg,#dc2626 50%,#0f172a 50%)", fg: "#ffffff" },
    "quilmes": { code: "QUI", bg: "linear-gradient(135deg,#f8fafc,#1e3a8a)", fg: "#0f172a" },
  };

  const state = {
    pred: null,
    datos: null,
    equiposByName: new Map(),
    equiposById: new Map(),
    sortKey: "elo",
    sortDir: "desc",
    ultimoResumenTexto: "",
  };

  const FACTORIAL = [1];
  for (let i = 1; i <= MAX_GOLES; i++) FACTORIAL[i] = FACTORIAL[i - 1] * i;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function norm(str) {
    return String(str || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }

  function hashHue(str) {
    let h = 0;
    for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 360;
    return h;
  }

  function clubStyle(nombre) {
    const n = norm(nombre);
    for (const key of Object.keys(CLUB_STYLES)) {
      if (n.includes(key)) return CLUB_STYLES[key];
    }
    const clean = n.replace(/[^a-z0-9 ]/g, "").trim();
    const parts = clean.split(/\s+/).filter(Boolean);
    const code = parts.length >= 2
      ? (parts[0].slice(0, 2) + parts[1][0]).toUpperCase()
      : (clean.slice(0, 3) || "LPF").toUpperCase();
    const hue = hashHue(n);
    return {
      code,
      bg: `linear-gradient(135deg, hsl(${hue},68%,42%), hsl(${(hue + 38) % 360},65%,30%))`,
      fg: "#f8fafc",
    };
  }

  function crearFallbackBadge(nombre, size = "") {
    const st = clubStyle(nombre);
    const b = el("span", size ? `club-badge ${size}` : "club-badge", st.code);
    b.style.background = st.bg;
    b.style.color = st.fg;
    b.setAttribute("aria-hidden", "true");
    return b;
  }

  function crearBadge(nombre, size = "") {
    const eq = state.equiposByName.get(nombre);
    if (eq && eq.escudo) {
      const img = el("img", size ? `club-crest ${size}` : "club-crest");
      img.src = eq.escudo;
      img.alt = `Escudo de ${nombre}`;
      img.loading = "lazy";
      img.decoding = "async";
      img.addEventListener(
        "error",
        () => img.replaceWith(crearFallbackBadge(nombre, size)),
        { once: true }
      );
      return img;
    }
    return crearFallbackBadge(nombre, size);
  }

  function toast(msg) {
    const node = document.getElementById("toast");
    node.textContent = msg;
    node.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => node.classList.remove("show"), 2200);
  }

  function diasEntre(isoA, isoB) {
    if (!isoA || !isoB) return 7;
    const [ya, ma, da] = isoA.split("-").map(Number);
    const [yb, mb, db] = isoB.split("-").map(Number);
    return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86400000);
  }

  function clip(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function redondearPorcentajes(pLoc, pEmp, pVis) {
    const vals = [
      Math.round(pLoc * 1000) / 10,
      Math.round(pEmp * 1000) / 10,
      Math.round(pVis * 1000) / 10,
    ];
    const diff = Math.round((100.0 - (vals[0] + vals[1] + vals[2])) * 10) / 10;
    if (diff !== 0) {
      let maxI = 0;
      if (vals[1] > vals[maxI]) maxI = 1;
      if (vals[2] > vals[maxI]) maxI = 2;
      vals[maxI] = Math.round((vals[maxI] + diff) * 10) / 10;
    }
    return vals;
  }

  function poissonPmf(lam) {
    const out = new Array(MAX_GOLES + 1);
    const e = Math.exp(-lam);
    let pow = 1.0;
    for (let k = 0; k <= MAX_GOLES; k++) {
      out[k] = (e * pow) / FACTORIAL[k];
      pow *= lam;
    }
    return out;
  }

  function matrizDixonColes(lamL, lamV, rho) {
    const pl = poissonPmf(lamL);
    const pv = poissonPmf(lamV);
    const mat = Array.from({ length: MAX_GOLES + 1 }, (_, i) =>
      Array.from({ length: MAX_GOLES + 1 }, (_, j) => pl[i] * pv[j])
    );

    if (rho !== 0) {
      mat[0][0] *= Math.max(0.05, 1.0 - lamL * lamV * rho);
      mat[0][1] *= Math.max(0.05, 1.0 + lamL * rho);
      mat[1][0] *= Math.max(0.05, 1.0 + lamV * rho);
      mat[1][1] *= Math.max(0.05, 1.0 - rho);
    }

    let suma = 0;
    for (let i = 0; i <= MAX_GOLES; i++) {
      for (let j = 0; j <= MAX_GOLES; j++) {
        if (mat[i][j] < 0) mat[i][j] = 0;
        suma += mat[i][j];
      }
    }
    if (suma > 0) {
      for (let i = 0; i <= MAX_GOLES; i++) {
        for (let j = 0; j <= MAX_GOLES; j++) mat[i][j] /= suma;
      }
    }

    let pLoc = 0, pEmp = 0, pVis = 0;
    let over15 = 0, over25 = 0, over35 = 0, btts = 0, csLoc = 0, csVis = 0;
    const marcadores = [];

    for (let i = 0; i <= MAX_GOLES; i++) {
      for (let j = 0; j <= MAX_GOLES; j++) {
        const p = mat[i][j];
        if (i > j) pLoc += p;
        else if (i === j) pEmp += p;
        else pVis += p;

        if (i + j >= 2) over15 += p;
        if (i + j >= 3) over25 += p;
        if (i + j >= 4) over35 += p;
        if (i >= 1 && j >= 1) btts += p;
        if (j === 0) csLoc += p;
        if (i === 0) csVis += p;
        marcadores.push({ m: `${i}-${j}`, gl: i, gv: j, p: p * 100 });
      }
    }

    const dcRaw = [clip(pVis, 1e-6, 1), clip(pEmp, 1e-6, 1), clip(pLoc, 1e-6, 1)];
    const dcSum = dcRaw[0] + dcRaw[1] + dcRaw[2];
    const pDc = [dcRaw[0] / dcSum, dcRaw[1] / dcSum, dcRaw[2] / dcSum];

    marcadores.sort((a, b) => b.p - a.p);

    return {
      mat,
      pDc,
      top5: marcadores.slice(0, 5),
      over15: over15 * 100,
      over25: over25 * 100,
      over35: over35 * 100,
      btts: btts * 100,
      csLoc: csLoc * 100,
      csVis: csVis * 100,
    };
  }

  function calcularRegLog(featMap, modelo) {
    const z = modelo.features.map((fname, idx) => {
      const val = featMap[fname];
      return (val - modelo.scaler_mean[idx]) / (modelo.scaler_scale[idx] || 1);
    });
    const logits = modelo.clf_intercept.map((b, c) => {
      let s = b;
      const row = modelo.clf_coef[c];
      for (let i = 0; i < z.length; i++) s += row[i] * z[i];
      return s;
    });
    const maxL = Math.max(...logits);
    const exps = logits.map((l) => Math.exp(l - maxL));
    const sumE = exps.reduce((a, b) => a + b, 0);
    const probs = [1e-6, 1e-6, 1e-6];
    modelo.clf_classes.forEach((cls, idx) => {
      probs[cls] = exps[idx] / sumE;
    });
    return probs;
  }

  function crearBarraProb(pctL, pctE, pctV, thin = false) {
    const barra = el("div", thin ? "prob-bar thin" : "prob-bar");
    const segL = el("div", "prob-seg seg-loc", `${pctL.toFixed(1)}%`);
    const segE = el("div", "prob-seg seg-emp", `${pctE.toFixed(1)}%`);
    const segV = el("div", "prob-seg seg-vis", `${pctV.toFixed(1)}%`);
    segL.style.width = `${pctL}%`;
    segE.style.width = `${pctE}%`;
    segV.style.width = `${pctV}%`;
    barra.append(segL, segE, segV);
    return barra;
  }

  function crearFormPills(ultimos5) {
    const wrap = el("div", "form-pills");
    if (!ultimos5 || !ultimos5.length) {
      wrap.append(el("span", "muted", "—"));
      return wrap;
    }
    ultimos5.forEach((item) => {
      const p = el("span", `f-pill f-${item.r}`, item.r);
      p.title = `${item.f} · ${item.c === "L" ? "Local" : "Visit."} vs ${item.rival} (${item.m})`;
      wrap.append(p);
    });
    return wrap;
  }

  function calcularH2HGd(idL, idV, modelo) {
    const rows = state.datos.partidos_compactos || [];
    const maxP = Number.isFinite(modelo?.h2h_max_partidos) ? modelo.h2h_max_partidos : 5;
    const decay = Number.isFinite(modelo?.h2h_decay) ? modelo.h2h_decay : 0.65;
    const shrink = Number.isFinite(modelo?.h2h_shrink) ? modelo.h2h_shrink : 1.5;
    let sw = 0;
    let sg = 0;
    let rank = 0;
    for (let i = rows.length - 1; i >= 0 && rank < maxP; i--) {
      const [, a, b, ga, gb] = rows[i];
      if ((a === idL && b === idV) || (a === idV && b === idL)) {
        const esLocalA = a === idL;
        const gf = esLocalA ? ga : gb;
        const gCon = esLocalA ? gb : ga;
        const gd = Math.max(-3, Math.min(3, gf - gCon));
        const w = Math.pow(decay, rank);
        sw += w;
        sg += w * gd;
        rank++;
      }
    }
    return rank > 0 ? sg / (sw + shrink) : 0;
  }

  function haversineKm(lat1, lon1, lat2, lon2) {
    if (!Number.isFinite(lat1) || !Number.isFinite(lon1) || !Number.isFinite(lat2) || !Number.isFinite(lon2)) return 0;
    const rad = Math.PI / 180;
    const dLat = (lat2 - lat1) * rad;
    const dLon = (lon2 - lon1) * rad;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
    return 6371.0 * 2.0 * Math.asin(Math.min(1.0, Math.sqrt(a)));
  }

  function contarCong14(eq, fechaIso, aplicarPausa) {
    if (!aplicarPausa || !Array.isArray(eq.fechas_recientes)) return 0;
    let c = 0;
    for (const f of eq.fechas_recientes) {
      const diff = diasEntre(f, fechaIso);
      if (diff >= 0 && diff <= 14) c++;
    }
    return c;
  }

  function ratingDc(eq, campo) {
    const usaXg = Boolean(state.datos && state.datos.modelo && state.datos.modelo.dc_usa_xg);
    if (usaXg) {
      const k = `${campo}_dc`;
      if (Number.isFinite(eq && eq[k])) return eq[k];
    }
    return Number.isFinite(eq && eq[campo]) ? eq[campo] : 0;
  }

  function simularPartido(eqL, eqV, fechaIso, aplicarPausa) {
    const m = state.datos.modelo;
    const dcUsaXg = Boolean(m.dc_usa_xg);
    let eloL = eqL.elo, atkL = eqL.atk, defL = eqL.def;
    let eloV = eqV.elo, atkV = eqV.atk, defV = eqV.def;
    let atkLDc = dcUsaXg && Number.isFinite(eqL.atk_dc) ? eqL.atk_dc : eqL.atk;
    let defLDc = dcUsaXg && Number.isFinite(eqL.def_dc) ? eqL.def_dc : eqL.def;
    let atkVDc = dcUsaXg && Number.isFinite(eqV.atk_dc) ? eqV.atk_dc : eqV.atk;
    let defVDc = dcUsaXg && Number.isFinite(eqV.def_dc) ? eqV.def_dc : eqV.def;
    let descL = 7, descV = 7;
    let pausaL = false, pausaV = false;
    const diasL = diasEntre(eqL.ultimo_partido, fechaIso);
    const diasV = diasEntre(eqV.ultimo_partido, fechaIso);

    if (aplicarPausa) {
      if (eqL.ultimo_partido && diasL > 45) {
        eloL = eloL * 0.92 + m.elo_inicial * 0.08;
        atkL *= 0.85;
        defL *= 0.85;
        atkLDc *= 0.85;
        defLDc *= 0.85;
        pausaL = true;
      }
      if (eqV.ultimo_partido && diasV > 45) {
        eloV = eloV * 0.92 + m.elo_inicial * 0.08;
        atkV *= 0.85;
        defV *= 0.85;
        atkVDc *= 0.85;
        defVDc *= 0.85;
        pausaV = true;
      }
      descL = eqL.ultimo_partido ? clip(diasL, 1, 30) : 7;
      descV = eqV.ultimo_partido ? clip(diasV, 1, 30) : 7;
    }
    let pjEffL = Number.isFinite(eqL.pj_eff) ? eqL.pj_eff : 0;
    let pjEffV = Number.isFinite(eqV.pj_eff) ? eqV.pj_eff : 0;
    if (aplicarPausa) {
      if (eqL.ultimo_partido && diasL > 250) pjEffL *= 0.5;
      if (eqV.ultimo_partido && diasV > 250) pjEffV *= 0.5;
    }
    const cong14L = contarCong14(eqL, fechaIso, aplicarPausa);
    const cong14V = contarCong14(eqV, fechaIso, aplicarPausa);
    const muGdh = Number.isFinite(m.mu_gdh) ? m.mu_gdh : 0.27;
    const viajeLogV = Math.log1p(haversineKm(eqL.lat, eqL.lon, eqV.lat, eqV.lon));

    const lamL = clip(m.prom_l * Math.exp(atkL + defV), 0.2, 4.5);
    const lamV = clip(m.prom_v * Math.exp(atkV + defL), 0.2, 4.5);
    const promLDc = dcUsaXg && Number.isFinite(m.prom_l_dc) ? m.prom_l_dc : m.prom_l;
    const promVDc = dcUsaXg && Number.isFinite(m.prom_v_dc) ? m.prom_v_dc : m.prom_v;
    const lamLDc = dcUsaXg ? clip(promLDc * Math.exp(atkLDc + defVDc), 0.15, 4.5) : lamL;
    const lamVDc = dcUsaXg ? clip(promVDc * Math.exp(atkVDc + defLDc), 0.15, 4.5) : lamV;
    const rlUsaXg = Boolean(dcUsaXg && m.rl_usa_xg);
    const lamLRl = rlUsaXg ? lamLDc : lamL;
    const lamVRl = rlUsaXg ? lamVDc : lamV;
    const dc = matrizDixonColes(lamLDc, lamVDc, m.rho_dc);

    const h2hGd = calcularH2HGd(eqL.id, eqV.id, m);
    const featMap = {
      elo_diff: (eloL + m.ventaja_local_elo) - eloV,
      elo_abs: Math.abs((eloL + m.ventaja_local_elo) - eloV),
      lam_l: lamLRl,
      lam_v: lamVRl,
      log_lam_diff: Math.log(lamLRl / lamVRl),
      ema_dg_diff: eqL.ema_dg - eqV.ema_dg,
      ema_pts_diff: eqL.ema_pts - eqV.ema_pts,
      mom_dg_diff: (eqL.ema_dg_s - eqL.ema_dg_l) - (eqV.ema_dg_s - eqV.ema_dg_l),
      mom_pts_diff: (eqL.ema_pts_s - eqL.ema_pts_l) - (eqV.ema_pts_s - eqV.ema_pts_l),
      desc_log_diff: Math.log1p(descL) - Math.log1p(descV),
      h2h_gd: h2hGd,
      viaje_log_v: viajeLogV,
      desc_corto_diff: (descL <= 4 ? 1 : 0) - (descV <= 4 ? 1 : 0),
      cong14_diff: cong14L - cong14V,
      lv_dg_diff: (Number.isFinite(eqL.ema_gd_h) ? eqL.ema_gd_h : muGdh) - (Number.isFinite(eqV.ema_gd_a) ? eqV.ema_gd_a : -muGdh),
      novato_diff: Math.exp(-pjEffL / 15) - Math.exp(-pjEffV / 15),
    };

    const pRl = calcularRegLog(featMap, m);
    const rawMix = [0, 1, 2].map((i) => clip(m.peso_rl * pRl[i] + m.peso_dc * dc.pDc[i], 1e-6, 1));
    const sumMix = rawMix[0] + rawMix[1] + rawMix[2];
    const pFinal = rawMix.map((v) => v / sumMix);

    return {
      eloL, eloV, descL, descV, pausaL, pausaV, diasL, diasV,
      lamL: lamLDc, lamV: lamVDc, lamLRl: lamLRl, lamVRl: lamVRl, dcUsaXg, rlUsaXg,
      dc, pRl, pFinal, h2hGd,
    };
  }

  function calcularH2H(idL, idV) {
    const rows = state.datos.partidos_compactos || [];
    let wL = 0, emp = 0, wV = 0, gL = 0, gV = 0;
    const cruces = [];
    for (let i = rows.length - 1; i >= 0; i--) {
      const [fecha, a, b, ga, gb] = rows[i];
      if ((a === idL && b === idV) || (a === idV && b === idL)) {
        const esLocalA = a === idL;
        const golesA = esLocalA ? ga : gb;
        const golesB = esLocalA ? gb : ga;
        gL += golesA;
        gV += golesB;
        if (golesA > golesB) wL++;
        else if (golesA === golesB) emp++;
        else wV++;
        if (cruces.length < 6) {
          cruces.push({
            fecha,
            local: state.equiposById.get(a)?.nombre || "",
            visitante: state.equiposById.get(b)?.nombre || "",
            gl: ga,
            gv: gb,
          });
        }
      }
    }
    return { wL, emp, wV, gL, gV, total: wL + emp + wV, cruces };
  }

  function activarTab(tabId) {
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      const act = btn.dataset.tab === tabId;
      btn.classList.toggle("active", act);
      btn.setAttribute("aria-selected", act ? "true" : "false");
    });
    document.querySelectorAll(".tab-panel").forEach((panel) => {
      panel.classList.toggle("active", panel.id === `panel-${tabId}`);
    });
  }

  function abrirEnSimulador(local, visitante, fecha = null) {
    if (!state.datos) return;
    const chkHist = document.getElementById("chk-historicos");
    const eqL = state.equiposByName.get(local);
    const eqV = state.equiposByName.get(visitante);
    if ((eqL && !eqL.activo) || (eqV && !eqV.activo)) {
      if (chkHist) { chkHist.checked = true; }
      poblarSelects();
    }
    document.getElementById("sel-local").value = local;
    if (visitante) document.getElementById("sel-visitante").value = visitante;
    if (fecha) document.getElementById("sel-fecha-sim").value = fecha;
    renderSimulador();
    activarTab("simulador");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderHero() {
    const d = state.datos;
    document.getElementById("badge-modelo").textContent = d.modelo.nombre;
    document.getElementById("badge-fecha").textContent = `Datos hasta ${d.datos_hasta}`;

    document.getElementById("kpi-partidos").textContent = d.total_partidos.toLocaleString("es-AR");
    const anioIni = d.fecha_inicio ? d.fecha_inicio.slice(0, 4) : "2012";
    document.getElementById("kpi-partidos-sub").textContent = `Desde ${anioIni} · ${d.equipos.filter((e) => e.activo).length} clubes activos`;

    const met = d.metricas || {};
    if (met.logloss_test != null) {
      document.getElementById("kpi-logloss").textContent = met.logloss_test.toFixed(4);
      const sub = document.getElementById("kpi-logloss-sub");
      if (met.logloss_baseline != null) {
        const diff = met.logloss_test - met.logloss_baseline;
        sub.textContent = `${diff.toFixed(4)} vs baseline (${met.logloss_baseline.toFixed(4)})`;
        if (diff < 0) sub.classList.add("good");
      }
    }
    if (met.rps_test != null) {
      document.getElementById("kpi-rps").textContent = met.rps_test.toFixed(4);
      document.getElementById("kpi-rps-sub").textContent = `Dixon-Coles ρ = ${d.modelo.rho_dc >= 0 ? "+" : ""}${d.modelo.rho_dc.toFixed(3)}`;
    }

    const lider = d.equipos.find((e) => e.activo) || d.equipos[0];
    if (lider) {
      document.getElementById("kpi-lider").textContent = lider.nombre;
      document.getElementById("kpi-lider-sub").textContent = `Elo ${lider.elo.toFixed(1)}`;
    }
  }

  function renderFecha() {
    const filtro = document.getElementById("filtro-fecha");
    const cont = document.getElementById("lista-partidos");
    const meta = document.getElementById("fecha-meta");
    cont.replaceChildren();

    const todos = state.pred.partidos || [];
    if (todos.length === 0) {
      filtro.classList.add("hidden");
      meta.textContent = "";
      const pf = document.getElementById("panel-fecha");
      if (pf) pf.classList.add("v2-fecha-empty");
      const empty = el("div", "card empty-state v2-empty-only");
      empty.append(el("p", "v2-empty-text", "No hay partidos próximamente"));
      cont.append(empty);
      return;
    }
    const pfOk = document.getElementById("panel-fecha");
    if (pfOk) pfOk.classList.remove("v2-fecha-empty");

    filtro.classList.remove("hidden");
    meta.textContent = `Generado el ${state.pred.generado_en} · Modelo: ${state.pred.modelo}`;

    const q = norm(filtro.value.trim());
    const partidos = todos.filter((p) =>
      !q || norm(p.local).includes(q) || norm(p.visitante).includes(q)
    );

    if (!partidos.length) {
      const empty = el("div", "card empty-state");
      empty.append(el("p", "", "No se encontraron partidos con ese filtro."));
      cont.append(empty);
      return;
    }

    window.__LPF_LAST_PRED = partidos;
    setTimeout(() => window.dispatchEvent(new CustomEvent("lpf:pred-updated", { detail: partidos })), 0);
    partidos.forEach((p) => {
      const card = el("article", "match-card");

      let favText = `Parejo (${p.prob_empate}%)`;
      if (p.prob_local >= p.prob_empate && p.prob_local >= p.prob_visitante) {
        favText = `Fav: ${p.local} (${p.prob_local}%)`;
      } else if (p.prob_visitante >= p.prob_empate && p.prob_visitante > p.prob_local) {
        favText = `Fav: ${p.visitante} (${p.prob_visitante}%)`;
      }

      const top = el("div", "match-top");
      top.append(el("span", "date-tag", p.fecha), el("span", "fav-tag", favText));

      const teams = el("div", "match-teams");
      const sideL = el("div", "team-side");
      const infoL = el("div");
      infoL.append(
        el("div", "team-name", p.local),
        el("div", "team-elo", p.elo_local != null ? `Elo ${p.elo_local}` : "Local")
      );
      sideL.append(crearBadge(p.local), infoL);

      const sideV = el("div", "team-side away");
      const infoV = el("div");
      infoV.append(
        el("div", "team-name", p.visitante),
        el("div", "team-elo", p.elo_visitante != null ? `Elo ${p.elo_visitante}` : "Visitante")
      );
      sideV.append(infoV, crearBadge(p.visitante));

      teams.append(sideL, el("span", "vs-chip", "VS"), sideV);

      const barra = crearBarraProb(p.prob_local, p.prob_empate, p.prob_visitante);

      const leg = el("div", "prob-legend");
      const l1 = el("span"); l1.append(el("span", "dot loc"), document.createTextNode("Local"));
      const l2 = el("span"); l2.append(el("span", "dot emp"), document.createTextNode("Empate"));
      const l3 = el("span"); l3.append(el("span", "dot vis"), document.createTextNode("Visitante"));
      leg.append(l1, l2, l3);

      const statsRow = el("div", "match-stats-row");
      const addMini = (label, val) => {
        const box = el("div", "mini-stat");
        box.append(el("span", "", label), el("strong", "", val));
        statsRow.append(box);
      };
      addMini("xG esperado", `${p.xg_local} - ${p.xg_visitante}`);
      addMini("Más probable", `${p.marcador_probable} (${p.prob_marcador}%)`);
      addMini("+2.5 goles", p.over25 != null ? `${p.over25}%` : "—");
      addMini("Ambos anotan", p.btts != null ? `${p.btts}%` : "—");

      const acts = el("div", "match-actions");
      const btn = el("button", "btn btn-ghost", "Ver análisis completo");
      btn.type = "button";
      btn.addEventListener("click", () => abrirEnSimulador(p.local, p.visitante, p.fecha));
      acts.append(btn);

      card.append(top, teams, barra, leg, statsRow, acts);
      cont.append(card);
    });
  }

  function poblarSelects() {
    const selL = document.getElementById("sel-local");
    const selV = document.getElementById("sel-visitante");
    const prevL = selL.value;
    const prevV = selV.value;
    const incluirHist = false;

    const lista = state.datos.equipos
      .filter((e) => incluirHist || e.activo)
      .slice()
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

    selL.replaceChildren();
    selV.replaceChildren();

    lista.forEach((eq) => {
      const lbl = eq.activo ? eq.nombre : `${eq.nombre} (hist.)`;
      selL.append(new Option(lbl, eq.nombre));
      selV.append(new Option(lbl, eq.nombre));
    });

    const defL = state.equiposByName.has(prevL) && lista.some((e) => e.nombre === prevL)
      ? prevL
      : (lista.some((e) => e.nombre === "River Plate") ? "River Plate" : lista[0]?.nombre);
    const defV = state.equiposByName.has(prevV) && lista.some((e) => e.nombre === prevV)
      ? prevV
      : (lista.some((e) => e.nombre === "Boca Juniors") ? "Boca Juniors" : lista[1]?.nombre);

    if (defL) selL.value = defL;
    if (defV) selV.value = defV;
  }

  function renderPresets() {
    const cont = document.getElementById("presets-clasicos");
    cont.replaceChildren();
    const candidatos = [
      ["Superclásico", "River Plate", "Boca Juniors"],
      ["Avellaneda", "Racing Club", "Independiente"],
      ["Rosarino", "Rosario Central", "Newells Old Boys"],
      ["Vélez-CASLA", "Velez Sarsfield", "San Lorenzo"],
    ];
    candidatos.forEach(([label, loc, vis]) => {
      if (state.equiposByName.has(loc) && state.equiposByName.has(vis)) {
        const b = el("button", "preset-btn", label);
        b.type = "button";
        b.addEventListener("click", () => {
          document.getElementById("sel-local").value = loc;
          document.getElementById("sel-visitante").value = vis;
          renderSimulador();
        });
        cont.append(b);
      }
    });
  }

  function agregarCompRow(parent, label, vL, vV, fmtL, fmtV) {
    const row = el("div", "stat-comp-row");
    const head = el("div", "stat-comp-head");
    head.append(el("strong", "", fmtL), el("span", "muted", label), el("strong", "", fmtV));

    const maxV = Math.max(Math.abs(vL), Math.abs(vV), 1e-6);
    const wL = vL <= 0 && vV <= 0 ? 50 : clip((Math.max(0, vL) / (Math.max(0, vL) + Math.max(0, vV) || maxV)) * 100, 6, 100);
    const wV = vL <= 0 && vV <= 0 ? 50 : clip((Math.max(0, vV) / (Math.max(0, vL) + Math.max(0, vV) || maxV)) * 100, 6, 100);

    const dual = el("div", "dual-bar");
    const dl = el("div", "dual-left");
    const sl = el("span");
    sl.style.width = `${wL}%`;
    dl.append(sl);

    const dr = el("div", "dual-right");
    const sr = el("span");
    sr.style.width = `${wV}%`;
    dr.append(sr);

    dual.append(dl, dr);
    row.append(head, dual);
    parent.append(row);
  }

  function renderSimulador() {
    const localName = document.getElementById("sel-local").value;
    const visName = document.getElementById("sel-visitante").value;
    const fechaIso = document.getElementById("sel-fecha-sim").value || state.datos.fecha_defecto_sim;
    const aplicarPausa = document.getElementById("chk-pausa").checked;

    const avisoMismo = document.getElementById("aviso-mismo-equipo");
    const avisoPausa = document.getElementById("aviso-pausa");
    const cont = document.getElementById("sim-resultado");

    if (!localName || !visName || localName === visName) {
      avisoMismo.classList.remove("hidden");
      avisoPausa.classList.add("hidden");
      cont.replaceChildren();
      return;
    }
    avisoMismo.classList.add("hidden");

    const eqL = state.equiposByName.get(localName);
    const eqV = state.equiposByName.get(visName);
    const sim = simularPartido(eqL, eqV, fechaIso, aplicarPausa);
    const [pctL, pctE, pctV] = redondearPorcentajes(sim.pFinal[2], sim.pFinal[1], sim.pFinal[0]);
    const [rlL, rlE, rlV] = redondearPorcentajes(sim.pRl[2], sim.pRl[1], sim.pRl[0]);
    const [dcL, dcE, dcV] = redondearPorcentajes(sim.dc.pDc[2], sim.dc.pDc[1], sim.dc.pDc[0]);

    if (aplicarPausa && (sim.pausaL || sim.pausaV)) {
      const partes = [];
      if (sim.pausaL) partes.push(`${eqL.nombre} (${sim.diasL} días sin liga)`);
      if (sim.pausaV) partes.push(`${eqV.nombre} (${sim.diasV} días sin liga)`);
      avisoPausa.textContent = `Regresión leve por pausa larga (>45 días) aplicada a: ${partes.join(" y ")}. Coincide con src/predecir.py.`;
      avisoPausa.classList.remove("hidden");
    } else {
      avisoPausa.classList.add("hidden");
    }

    state.ultimoResumenTexto =
      `${eqL.nombre} vs ${eqV.nombre} (${fechaIso})\n` +
      `Local: ${pctL.toFixed(1)}% | Empate: ${pctE.toFixed(1)}% | Visitante: ${pctV.toFixed(1)}%\n` +
      `xG esperado: ${sim.lamL.toFixed(2)} - ${sim.lamV.toFixed(2)} | Más probable: ${sim.dc.top5[0].m} (${sim.dc.top5[0].p.toFixed(1)}%)\n` +
      `+2.5 goles: ${sim.dc.over25.toFixed(1)}% | Ambos anotan: ${sim.dc.btts.toFixed(1)}%\n` +
      `Predictor LPF ${sim.dcUsaXg ? "V6" : "V4"}: ${window.location.href}`;

    window.__LPF_LAST_SIM = { local: eqL.nombre, visitante: eqV.nombre, lamL: sim.lamL, lamV: sim.lamV, fecha: fechaIso };
    setTimeout(() => window.dispatchEvent(new CustomEvent("lpf:sim-updated", { detail: window.__LPF_LAST_SIM })), 0);
    cont.replaceChildren();

    const grid = el("div", "sim-grid");

    const leftCard = el("div", "card");
    const hdr = el("div", "sim-header");

    const cL = el("div", "sim-club");
    const iL = el("div");
    iL.append(
      el("div", "sim-club-name", eqL.nombre),
      el("div", "sim-club-meta", `Elo ${sim.eloL.toFixed(1)} · Local (+${state.datos.modelo.ventaja_local_elo})`)
    );
    const bSimL = crearBadge(eqL.nombre, "lg");
    bSimL.setAttribute("data-club-open", eqL.nombre);
    bSimL.setAttribute("role", "button");
    bSimL.setAttribute("tabindex", "0");
    bSimL.setAttribute("title", `Ver historia y palmarés de ${eqL.nombre}`);
    cL.append(bSimL, iL);

    const xgBox = el("div", "sim-xg-box");
    xgBox.append(
      el("span", "", sim.dcUsaXg ? "xG esperado (DC)" : "xG Poisson"),
      el("strong", "", `${sim.lamL.toFixed(2)} - ${sim.lamV.toFixed(2)}`)
    );

    const cV = el("div", "sim-club away");
    const iV = el("div");
    iV.append(
      el("div", "sim-club-name", eqV.nombre),
      el("div", "sim-club-meta", `Elo ${sim.eloV.toFixed(1)} · Visitante`)
    );
    const bSimV = crearBadge(eqV.nombre, "lg");
    bSimV.setAttribute("data-club-open", eqV.nombre);
    bSimV.setAttribute("role", "button");
    bSimV.setAttribute("tabindex", "0");
    bSimV.setAttribute("title", `Ver historia y palmarés de ${eqV.nombre}`);
    cV.append(iV, bSimV);

    hdr.append(cL, xgBox, cV);

    const bigCards = el("div", "big-prob-cards");
    const addBig = (cls, lbl, val) => {
      const box = el("div", `big-prob ${cls}`);
      box.append(el("div", "lbl", lbl), el("div", "val", `${val.toFixed(1)}%`));
      bigCards.append(box);
    };
    addBig("loc", `Gana ${eqL.nombre}`, pctL);
    addBig("emp", "Empate", pctE);
    addBig("vis", `Gana ${eqV.nombre}`, pctV);

    const mainBar = crearBarraProb(pctL, pctE, pctV);

    const bd = el("div", "breakdown-list");
    bd.append(el("div", "muted", `Desglose del ensamble híbrido ${sim.dcUsaXg ? "V6" : "V4"}:`));
    const addBd = (label, a, b, c) => {
      const row = el("div", "breakdown-row");
      row.append(el("span", "", label), crearBarraProb(a, b, c, true));
      bd.append(row);
    };
    addBd(`Reg. Logística (${Math.round(state.datos.modelo.peso_rl * 100)}%)`, rlL, rlE, rlV);
    addBd(`${sim.dcUsaXg ? "Dixon-Coles xG" : "Dixon-Coles"} (${Math.round(state.datos.modelo.peso_dc * 100)}%)`, dcL, dcE, dcV);

    const mkts = el("div", "markets-grid");
    const addMkt = (label, val) => {
      const box = el("div", "market-box");
      box.append(el("div", "ml", label), el("div", "mv", val));
      mkts.append(box);
    };
    addMkt("Más de 1.5 goles", `${sim.dc.over15.toFixed(1)}%`);
    addMkt("Más de 2.5 goles", `${sim.dc.over25.toFixed(1)}%`);
    addMkt("Más de 3.5 goles", `${sim.dc.over35.toFixed(1)}%`);
    addMkt("Ambos anotan", `${sim.dc.btts.toFixed(1)}%`);
    addMkt("1X (No pierde Local)", `${(pctL + pctE).toFixed(1)}%`);
    addMkt("X2 (No pierde Visit.)", `${(pctE + pctV).toFixed(1)}%`);
    addMkt("12 (Hay ganador)", `${(pctL + pctV).toFixed(1)}%`);
    addMkt(`Arco en 0 ${clubStyle(eqL.nombre).code}`, `${sim.dc.csLoc.toFixed(1)}%`);
    addMkt(`Arco en 0 ${clubStyle(eqV.nombre).code}`, `${sim.dc.csVis.toFixed(1)}%`);

    leftCard.append(hdr, bigCards, mainBar, bd, mkts);

    const rightCard = el("div", "card");
    rightCard.append(
      el("h3", "section-title", "Matriz de marcadores exactos (Dixon-Coles)"),
      el("p", "muted", `Filas: goles de ${eqL.nombre} · Columnas: goles de ${eqV.nombre}`)
    );

    let maxCell = 0;
    for (let i = 0; i <= HEAT_SIZE; i++) {
      for (let j = 0; j <= HEAT_SIZE; j++) {
        if (sim.dc.mat[i][j] > maxCell) maxCell = sim.dc.mat[i][j];
      }
    }

    const hmWrap = el("div", "heatmap-wrap");
    const tbl = el("table", "heatmap");
    const thead = el("thead");
    const hrow = el("tr");
    hrow.append(el("th", "", `${clubStyle(eqL.nombre).code} / ${clubStyle(eqV.nombre).code}`));
    for (let j = 0; j <= HEAT_SIZE; j++) hrow.append(el("th", "", String(j)));
    thead.append(hrow);

    const tbody = el("tbody");
    for (let i = 0; i <= HEAT_SIZE; i++) {
      const tr = el("tr");
      tr.append(el("th", "", String(i)));
      for (let j = 0; j <= HEAT_SIZE; j++) {
        const pct = sim.dc.mat[i][j] * 100;
        const rel = maxCell > 0 ? sim.dc.mat[i][j] / maxCell : 0;
        const td = el("td", "", `${pct.toFixed(1)}%`);
        const colorBase = i > j ? "56, 189, 248" : (i === j ? "203, 213, 225" : "245, 158, 11");
        td.style.background = `rgba(${colorBase}, ${(0.08 + rel * 0.62).toFixed(3)})`;
        td.style.color = rel > 0.5 ? "#061121" : "#f8fafc";
        td.title = `${eqL.nombre} ${i} - ${j} ${eqV.nombre}: ${pct.toFixed(2)}%`;
        tr.append(td);
      }
      tbody.append(tr);
    }
    tbl.append(thead, tbody);
    hmWrap.append(tbl);

    const topWrap = el("div", "top-scores");
    topWrap.append(el("div", "muted", "Top 5 marcadores más probables:"));
    const topMax = sim.dc.top5[0]?.p || 1;
    sim.dc.top5.forEach((sc, idx) => {
      const row = el("div", "score-row");
      const track = el("div", "bar-track");
      const fill = el("div", idx === 0 ? "bar-fill green" : "bar-fill");
      fill.style.width = `${(sc.p / topMax) * 100}%`;
      track.append(fill);
      row.append(el("span", "score-pill", sc.m), track, el("strong", "", `${sc.p.toFixed(1)}%`));
      topWrap.append(row);
    });

    rightCard.append(hmWrap, topWrap);
    grid.append(leftCard, rightCard);

    const compGrid = el("div", "compare-grid");

    const statsCard = el("div", "card");
    statsCard.append(el("h3", "section-title", "Comparativa de momento y fuerza"));
    const atkMultL = Math.exp(ratingDc(eqL, "atk"));
    const atkMultV = Math.exp(ratingDc(eqV, "atk"));
    const defMultL = Math.exp(ratingDc(eqL, "def"));
    const defMultV = Math.exp(ratingDc(eqV, "def"));

    agregarCompRow(statsCard, "Rating Elo", eqL.elo, eqV.elo, eqL.elo.toFixed(0), eqV.elo.toFixed(0));
    agregarCompRow(statsCard, sim.dcUsaXg ? "Poder ofensivo (xG vs media)" : "Poder ofensivo (vs media)", atkMultL, atkMultV, `${atkMultL.toFixed(2)}x`, `${atkMultV.toFixed(2)}x`);
    agregarCompRow(statsCard, sim.dcUsaXg ? "xG recibidos (menor=mejor)" : "Goles recibidos (menor=mejor)", 2 - defMultL, 2 - defMultV, `${defMultL.toFixed(2)}x`, `${defMultV.toFixed(2)}x`);
    agregarCompRow(statsCard, "Puntos recientes (EMA)", eqL.ema_pts, eqV.ema_pts, eqL.ema_pts.toFixed(2), eqV.ema_pts.toFixed(2));
    agregarCompRow(statsCard, "Promedio goles a favor (hist.)", eqL.gf_prom, eqV.gf_prom, eqL.gf_prom.toFixed(2), eqV.gf_prom.toFixed(2));

    const formRow = el("div");
    formRow.style.cssText = "display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.75rem; margin-top:0.85rem; padding-top:0.75rem; border-top:1px solid var(--border);";
    const fL = el("div");
    fL.append(el("div", "muted", `${eqL.nombre} (últimos 5)`), crearFormPills(eqL.ultimos_5));
    const fV = el("div");
    fV.style.textAlign = "right";
    fV.append(el("div", "muted", `${eqV.nombre} (últimos 5)`), crearFormPills(eqV.ultimos_5));
    formRow.append(fL, fV);
    statsCard.append(formRow);

    const h2hCard = el("div", "card");
    const h2h = calcularH2H(eqL.id, eqV.id);
    h2hCard.append(el("h3", "section-title", `Historial directo (${h2h.total} partidos desde 2012)`));

    const h2hSum = el("div", "h2h-summary");
    const addH2h = (lbl, val, color) => {
      const b = el("div", "h2h-box");
      const s = el("strong", "", String(val));
      if (color) s.style.color = color;
      b.append(s, el("span", "", lbl));
      h2hSum.append(b);
    };
    addH2h(`Triunfos ${clubStyle(eqL.nombre).code}`, h2h.wL, "#38bdf8");
    addH2h("Empates", h2h.emp, "#cbd5e1");
    addH2h(`Triunfos ${clubStyle(eqV.nombre).code}`, h2h.wV, "#fbbf24");
    h2hCard.append(h2hSum);

    const mH2h = state.datos.modelo;
    const h2hMax = Number.isFinite(mH2h?.h2h_max_partidos) ? mH2h.h2h_max_partidos : 5;
    const h2hDecay = Number.isFinite(mH2h?.h2h_decay) ? mH2h.h2h_decay : 0.65;
    const h2hScore = calcularH2HGd(eqL.id, eqV.id, mH2h);
    const h2hTag = Math.abs(h2hScore) < 0.02
      ? "neutro"
      : (h2hScore > 0 ? `ventaja ${clubStyle(eqL.nombre).code}` : `ventaja ${clubStyle(eqV.nombre).code}`);
    const h2hNote = el(
      "p",
      "muted",
      `Índice H2H últimos ${h2hMax} cruces: ${h2hScore >= 0 ? "+" : ""}${h2hScore.toFixed(2)} (${h2hTag} · factor ${h2hDecay}x por partido)`
    );
    h2hNote.style.margin = "8px 0 10px";
    h2hNote.style.fontSize = "12px";
    h2hCard.append(h2hNote);

    if (h2h.cruces.length) {
      const list = el("div", "compact-list");
      h2h.cruces.forEach((c, idx) => {
        const pesoTxt = idx < h2hMax
          ? ` · peso ${Math.round(Math.pow(h2hDecay, idx) * 100)}%`
          : " · solo ref.";
        const it = el("div", "compact-item");
        it.append(
          el("span", "muted", `${c.fecha}${pesoTxt}`),
          el("span", "", `${c.local} vs ${c.visitante}`),
          el("span", "score-badge", `${c.gl} - ${c.gv}`)
        );
        list.append(it);
      });
      h2hCard.append(list);
    } else {
      h2hCard.append(el("p", "muted", "No registran cruces en el dataset histórico (2012-actualidad)."));
    }

    compGrid.append(statsCard, h2hCard);
    cont.append(grid, compGrid);
  }

  function renderRanking() {
    const q = norm("");
    const soloActivos = true;
    const tbody = document.getElementById("tabla-ranking-body");
    tbody.replaceChildren();

    const rows = state.datos.equipos
      .filter((e) => (!soloActivos || e.activo) && (!q || norm(e.nombre).includes(q)))
      .slice();

    const dir = state.sortDir === "asc" ? 1 : -1;
    rows.sort((a, b) => {
      if (state.sortKey === "nombre") return a.nombre.localeCompare(b.nombre, "es") * dir;
      if (state.sortKey === "atk" || state.sortKey === "def") {
        return (ratingDc(a, state.sortKey) - ratingDc(b, state.sortKey)) * dir;
      }
      return (a[state.sortKey] - b[state.sortKey]) * dir;
    });

    const elos = state.datos.equipos.map((e) => e.elo);
    const minElo = Math.min(...elos);
    const maxElo = Math.max(...elos);

    rows.forEach((eq, idx) => {
      const tr = el("tr");
      const pos = idx + 1;
      const rCls = pos <= 3 && state.sortKey === "elo" && state.sortDir === "desc" ? `rank-num rank-${pos}` : "rank-num";
      const tdPos = el("td");
      tdPos.append(el("span", rCls, String(pos)));

      const tdClub = el("td");
      const wrapClub = el("div", "club-cell");
      wrapClub.append(crearBadge(eq.nombre, "sm"), el("span", "", eq.activo ? eq.nombre : `${eq.nombre} (hist.)`));
      tdClub.append(wrapClub);

      const tdElo = el("td");
      const eb = el("div", "elo-bar-wrap");
      const trk = el("div", "bar-track");
      const fill = el("div", "bar-fill");
      fill.style.width = `${clip(((eq.elo - minElo) / (maxElo - minElo || 1)) * 100, 6, 100)}%`;
      trk.append(fill);
      eb.append(el("strong", "", eq.elo.toFixed(1)), trk);
      tdElo.append(eb);

      const atkM = Math.exp(ratingDc(eq, "atk"));
      const defM = Math.exp(ratingDc(eq, "def"));
      const tdAtk = el("td", "", `${atkM.toFixed(2)}x`);
      const tdDef = el("td", "", `${defM.toFixed(2)}x`);
      const tdPts = el("td", "", eq.ema_pts.toFixed(2));
      const tdPj = el("td", "", String(eq.pj));
      const tdForm = el("td");
      tdForm.append(crearFormPills(eq.ultimos_5));

      tr.append(tdPos, tdClub, tdElo, tdAtk, tdDef, tdPts, tdPj, tdForm);
      tr.addEventListener("click", () => {
        const rival = eq.nombre === "Boca Juniors" ? "River Plate" : "Boca Juniors";
        abrirEnSimulador(eq.nombre, rival);
      });
      tbody.append(tr);
    });
  }

  function crearSvgEl(tag, attrs = {}) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, String(v)));
    return node;
  }

  function renderChartLogLoss(hist) {
    const wrap = document.getElementById("chart-logloss");
    if (!wrap) return;
    wrap.replaceChildren();
    const validos = hist.filter((h) => h.logloss_test != null && h.logloss_baseline != null);
    if (!validos.length) {
      wrap.append(el("p", "muted", "Sin historial cargado."));
      return;
    }

    const W = 560, H = 200, padL = 48, padR = 20, padT = 20, padB = 34;
    const vals = validos.flatMap((h) => [h.logloss_test, h.logloss_baseline]);
    const minY = Math.min(...vals) - 0.008;
    const maxY = Math.max(...vals) + 0.008;

    const xOf = (i) => validos.length === 1
      ? padL + (W - padL - padR) / 2
      : padL + (i / (validos.length - 1)) * (W - padL - padR);
    const yOf = (v) => padT + ((maxY - v) / (maxY - minY || 0.01)) * (H - padT - padB);

    const svg = crearSvgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Gráfico de Log Loss" });

    for (let g = 0; g <= 3; g++) {
      const yVal = minY + (g / 3) * (maxY - minY);
      const y = yOf(yVal);
      svg.append(crearSvgEl("line", { x1: padL, y1: y, x2: W - padR, y2: y, stroke: "rgba(148,163,184,0.16)", "stroke-width": 1 }));
      const lbl = crearSvgEl("text", { x: padL - 8, y: y + 4, fill: "#94a3b8", "font-size": 10, "text-anchor": "end" });
      lbl.textContent = yVal.toFixed(3);
      svg.append(lbl);
    }

    const basePts = validos.length === 1
      ? `${padL},${yOf(validos[0].logloss_baseline)} ${W - padR},${yOf(validos[0].logloss_baseline)}`
      : validos.map((h, i) => `${xOf(i)},${yOf(h.logloss_baseline)}`).join(" ");
    svg.append(crearSvgEl("polyline", { points: basePts, fill: "none", stroke: "#f59e0b", "stroke-width": 2, "stroke-dasharray": "5 4" }));

    if (validos.length > 1) {
      const modPts = validos.map((h, i) => `${xOf(i)},${yOf(h.logloss_test)}`).join(" ");
      svg.append(crearSvgEl("polyline", { points: modPts, fill: "none", stroke: "#38bdf8", "stroke-width": 2.6 }));
    }

    validos.forEach((h, i) => {
      const cx = xOf(i);
      const cy = yOf(h.logloss_test);
      const cb = yOf(h.logloss_baseline);

      svg.append(crearSvgEl("circle", { cx, cy: cb, r: 3.5, fill: "#f59e0b" }));
      svg.append(crearSvgEl("circle", { cx, cy, r: 5, fill: h.acepto_modelo ? "#38bdf8" : "#f43f5e", stroke: "#070d19", "stroke-width": 1.8 }));

      if (validos.length === 1) {
        const t1 = crearSvgEl("text", { x: cx + 10, y: cy + 4, fill: "#38bdf8", "font-size": 11, "font-weight": 700 });
        t1.textContent = `${state.datos.modelo?.rl_usa_xg ? "V7" : (state.datos.modelo?.dc_usa_xg ? "V6" : "V4")}: ${h.logloss_test.toFixed(4)}`;
        const t2 = crearSvgEl("text", { x: cx + 10, y: cb + 4, fill: "#f59e0b", "font-size": 11, "font-weight": 700 });
        t2.textContent = `Baseline: ${h.logloss_baseline.toFixed(4)}`;
        svg.append(t1, t2);
      }
      const xLbl = crearSvgEl("text", { x: cx, y: H - 10, fill: "#94a3b8", "font-size": 9.5, "text-anchor": "middle" });
      xLbl.textContent = (h.datos_hasta || "").slice(2);
      svg.append(xLbl);
    });

    wrap.append(svg);
    if (validos.length === 1) {
      wrap.append(el("p", "muted", "A medida que el robot reentrene con fechas nuevas, acá vas a ver la curva histórica de mejora."));
    }
  }

  function renderModelo() {
    const d = state.datos;
    const hist = d.historial_entrenamiento || [];
    renderChartLogLoss(hist);

    const tbodyH = document.getElementById("tabla-historial-body");
    if (!tbodyH) return;
    tbodyH.replaceChildren();
    hist.slice().reverse().slice(0, 12).forEach((h) => {
      const tr = el("tr");
      tr.append(
        el("td", "", h.fecha_corrida || "—"),
        el("td", "", h.datos_hasta || "—"),
        el("td", "", h.partidos_nuevos != null ? `+${h.partidos_nuevos}` : "—"),
        el("td", "", h.logloss_test != null ? h.logloss_test.toFixed(4) : "—"),
        el("td", "", h.logloss_baseline != null ? h.logloss_baseline.toFixed(4) : "—")
      );
      const tdEst = el("td");
      tdEst.append(el("span", h.acepto_modelo ? "badge-ok" : "badge-no", h.acepto_modelo ? "Aceptado" : "Rechazado"));
      tr.append(tdEst);
      tbodyH.append(tr);
    });

    const fWrap = document.getElementById("chart-features");
    if (!fWrap) return;
    fWrap.replaceChildren();
    const imps = d.modelo.importancias || [];
    const maxImp = Math.max(...imps.map((x) => x.peso), 1);
    imps.forEach((imp) => {
      const row = el("div", "feat-row");
      const trk = el("div", "bar-track");
      const fill = el("div", "bar-fill gold");
      fill.style.width = `${(imp.peso / maxImp) * 100}%`;
      trk.append(fill);
      row.append(el("span", "", imp.label), trk, el("strong", "", `${imp.peso.toFixed(1)}%`));
      fWrap.append(row);
    });

    const extra = document.getElementById("modelo-resumen-extra");
    extra.replaceChildren();
    const addEx = (lbl, val) => {
      const b = el("div", "market-box");
      b.append(el("div", "ml", lbl), el("div", "mv", val));
      extra.append(b);
    };
    const promLShow = d.modelo.dc_usa_xg && Number.isFinite(d.modelo.prom_l_dc) ? d.modelo.prom_l_dc : d.modelo.prom_l;
    const promVShow = d.modelo.dc_usa_xg && Number.isFinite(d.modelo.prom_v_dc) ? d.modelo.prom_v_dc : d.modelo.prom_v;
    addEx(d.modelo.dc_usa_xg ? "Media Local (DC xG)" : "Goles promedio Local", promLShow.toFixed(2));
    addEx(d.modelo.dc_usa_xg ? "Media Visit. (DC xG)" : "Goles promedio Visit.", promVShow.toFixed(2));
    addEx("Total liga / partido", (promLShow + promVShow).toFixed(2));

    const ultWrap = document.getElementById("lista-ultimos-partidos");
    ultWrap.replaceChildren();
    (d.ultimos_partidos || []).forEach((u) => {
      const it = el("div", "compact-item");
      it.append(
        el("span", "muted", u.fecha),
        el("span", "", `${u.local} vs ${u.visitante}`),
        el("span", "score-badge", `${u.gl} - ${u.gv}`)
      );
      ultWrap.append(it);
    });
  }

  async function iniciar() {
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => activarTab(btn.dataset.tab));
    });

    try {
      const [rPred, rDatos] = await Promise.all([
        fetch("./predicciones.json", { cache: "no-store" }),
        fetch("./datos_web.json", { cache: "no-store" }),
      ]);
      if (!rPred.ok) throw new Error("No se encontró predicciones.json");
      if (!rDatos.ok) throw new Error("No se encontró datos_web.json. Corré src/predecir.py para generarlo.");

      state.pred = await rPred.json();
      state.datos = await rDatos.json();

      state.datos.equipos.forEach((eq) => {
        state.equiposByName.set(eq.nombre, eq);
        state.equiposById.set(eq.id, eq);
      });

      document.getElementById("sel-fecha-sim").value = state.datos.fecha_defecto_sim || state.datos.datos_hasta;

      renderHero();
      renderFecha();
      poblarSelects();
      renderPresets();
      renderSimulador();
      renderRanking();
      renderModelo();
      if (window.LPFMapa && typeof window.LPFMapa.init === "function") {
        window.LPFMapa.init({
          datos: state.datos,
          abrirEnSimulador,
          crearBadge,
          crearFormPills,
          clubStyle,
          norm,
        });
      }

      if (window.LPFEfectividad && typeof window.LPFEfectividad.init === "function") {
        window.LPFEfectividad.init({ crearBadge, clubStyle });
      }

      if (window.LPFTorneo && typeof window.LPFTorneo.init === "function") {
        window.LPFTorneo.init({
          datos: state.datos,
          simularPartido,
          crearBadge,
          clubStyle,
          norm,
          toast,
        });
      }

      if (window.LPFPortada && typeof window.LPFPortada.init === "function") {
        window.LPFPortada.init({
          datos: state.datos,
          simularPartido,
          abrirEnSimulador,
          crearBadge,
          clubStyle,
        });
      }

      if (window.LPFConfig && typeof window.LPFConfig.init === "function") {
        window.LPFConfig.init({ datos: state.datos, crearBadge, simularPartido, abrirEnSimulador, norm, toast });
      }

      if (window.LPFClub && typeof window.LPFClub.init === "function") {
        window.LPFClub.init({ datos: state.datos, crearBadge, simularPartido, abrirEnSimulador, clubStyle, norm, toast });
      }

      if (window.LPFTablas && typeof window.LPFTablas.init === "function") {
        window.LPFTablas.init({ datos: state.datos, crearBadge, crearFormPills, abrirEnSimulador, norm });
      }

      document.getElementById("filtro-fecha").addEventListener("input", renderFecha);
      document.getElementById("sel-local").addEventListener("change", renderSimulador);
      document.getElementById("sel-visitante").addEventListener("change", renderSimulador);
      document.getElementById("sel-fecha-sim").addEventListener("change", renderSimulador);
      document.getElementById("chk-pausa").addEventListener("change", renderSimulador);
      document.getElementById("chk-historicos")?.addEventListener("change", () => {
        poblarSelects();
        renderSimulador();
      });
      document.getElementById("btn-invertir").addEventListener("click", () => {
        const sL = document.getElementById("sel-local");
        const sV = document.getElementById("sel-visitante");
        const tmp = sL.value;
        sL.value = sV.value;
        sV.value = tmp;
        renderSimulador();
      });
      document.getElementById("btn-copiar").addEventListener("click", async () => {
        if (!state.ultimoResumenTexto) return;
        try {
          await navigator.clipboard.writeText(state.ultimoResumenTexto);
          toast("Pronóstico copiado al portapapeles");
        } catch {
          const ta = document.createElement("textarea");
          ta.value = state.ultimoResumenTexto;
          document.body.append(ta);
          ta.select();
          document.execCommand("copy");
          ta.remove();
          toast("Pronóstico copiado");
        }
      });

      document.getElementById("filtro-ranking")?.addEventListener("input", renderRanking);
      document.getElementById("chk-solo-activos")?.addEventListener("change", renderRanking);
      document.querySelectorAll("th.sortable").forEach((th) => {
        th.addEventListener("click", () => {
          const key = th.dataset.sort;
          if (state.sortKey === key) {
            state.sortDir = state.sortDir === "desc" ? "asc" : "desc";
          } else {
            state.sortKey = key;
            state.sortDir = key === "nombre" || key === "def" ? "asc" : "desc";
          }
          renderRanking();
        });
      });
    } catch (err) {
      const box = document.getElementById("error-global");
      box.textContent = `Error al cargar los datos: ${err.message}`;
      box.classList.remove("hidden");
    }
  }

  iniciar();
})();