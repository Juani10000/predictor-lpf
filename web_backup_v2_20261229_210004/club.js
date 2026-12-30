(() => {
  "use strict";

  const mState = {
    ctx: null,
    infoMap: null,
    palmData: null,
    clubActual: null,
    historial: [],
    byNorm: new Map(),
    copaSelIdx: null,
  };

  const SVG_NS = "http://www.w3.org/2000/svg";
  let gradSeq = 0;

  const ORDEN_COPAS = {
    intercontinental: 1,
    mundial_clubes: 2,
    libertadores: 3,
    sudamericana: 4,
    recopa: 5,
    supercopa_sud: 6,
    conmebol: 7,
    mercosur: 8,
    interamericana: 9,
    master_supercopa: 10,
    copa_oro: 11,
    suruga: 12,
    rioplatense: 13,
    copa_int: 14,
    liga: 20,
    copa_argentina: 21,
    copa_liga: 22,
    trofeo_campeones: 23,
    supercopa_arg: 24,
    supercopa_int: 25,
    copa_nacional: 26,
    otros: 30,
  };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function svgNode(tag, attrs = {}, text = null) {
    const node = document.createElementNS(SVG_NS, tag);
    Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, String(v)));
    if (text !== null && text !== undefined) node.textContent = String(text);
    return node;
  }

  function normTxt(s) {
    if (mState.ctx && typeof mState.ctx.norm === "function") {
      return mState.ctx.norm(String(s || ""));
    }
    return String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function badge(nombre, size = "lg") {
    if (mState.ctx && typeof mState.ctx.crearBadge === "function") {
      return mState.ctx.crearBadge(nombre, size);
    }
    return el("span", "cf-badge-fallback", String(nombre || "?").slice(0, 2).toUpperCase());
  }

  function indexarEquipos() {
    const lista = (mState.ctx && mState.ctx.datos && Array.isArray(mState.ctx.datos.equipos))
      ? mState.ctx.datos.equipos
      : [];
    mState.byNorm = new Map();
    lista.forEach((eq) => {
      if (eq && eq.nombre) mState.byNorm.set(normTxt(eq.nombre), eq);
    });
  }

  function buscarEquipo(nombre) {
    if (!nombre) return null;
    const raw = String(nombre).replace(/\s*\(hist\.\)\s*$/i, "").trim();
    return mState.byNorm.get(normTxt(raw)) || null;
  }

  function buscarEnMapa(mapObj, nombre) {
    if (!mapObj || !nombre) return null;
    if (mapObj[nombre]) return mapObj[nombre];
    const q = normTxt(nombre);
    for (const [k, v] of Object.entries(mapObj)) {
      if (normTxt(k) === q) return v;
    }
    return null;
  }

  function obtenerInfoClub(nombre) {
    return buscarEnMapa(mState.infoMap, nombre);
  }

  function obtenerPalmClub(nombre) {
    if (!mState.palmData) return null;
    const root = (mState.palmData.clubes && typeof mState.palmData.clubes === "object")
      ? mState.palmData.clubes
      : mState.palmData;
    return buscarEnMapa(root, nombre);
  }

  function clasificarTipoPorNombre(texto) {
    const n = normTxt(texto);
    if (n.includes("supercopa internacional")) return "supercopa_int";
    if (n.includes("supercopa argentina")) return "supercopa_arg";
    if (n.includes("supercopa sudamericana") || n.includes("joao havelange")) return "supercopa_sud";
    if (n.includes("recopa")) return "recopa";
    if (n.includes("master de supercopa") || n.includes("master de conmebol")) return "master_supercopa";
    if (n.includes("copa de oro")) return "copa_oro";
    if (n.includes("mercosur")) return "mercosur";
    if (n.includes("suruga") || n.includes("j league")) return "suruga";
    if (n.includes("conmebol")) return "conmebol";
    if (n.includes("interamericana")) return "interamericana";
    if (n.includes("mundial de clubes")) return "mundial_clubes";
    if (n.includes("intercontinental") || n.includes("europea sudamericana")) return "intercontinental";
    if (n.includes("libertadores")) return "libertadores";
    if (n.includes("sudamericana")) return "sudamericana";
    if (n.includes("trofeo de campeones")) return "trofeo_campeones";
    if (n.includes("copa de la liga") || n.includes("copa de la superliga") || n.includes("diego armando maradona")) return "copa_liga";
    if (n.includes("copa argentina")) return "copa_argentina";
    if (n.includes("aldao") || n.includes("tie cup") || n.includes("cousenier") || n.includes("escobar gerona")) return "rioplatense";
    if (n.includes("primera division") || n.includes("liga profesional") || n === "ligas locales") return "liga";
    if (n.includes("internacional")) return "copa_int";
    if (n.includes("copa ")) return "copa_nacional";
    return "otros";
  }

  function parsearDetalleTitulos(arr) {
    if (!Array.isArray(arr) || !arr.length) return [];
    const out = [];
    arr.forEach((raw) => {
      const txt = String(raw || "").trim();
      if (!txt) return;
      const m1 = txt.match(/^([^:(]+?)\s*\((\d{1,2})\)(?:\s*:\s*(.*))?$/);
      const m2 = txt.match(/^(\d{1,2})\s*[x×]?\s+([^:(]+?)(?:\s*:\s*(.*))?$/i);
      let nombre = "";
      let cantidad = 0;
      let resto = "";
      if (m1) {
        nombre = m1[1].trim();
        cantidad = Number(m1[2]);
        resto = (m1[3] || "").trim();
      } else if (m2) {
        cantidad = Number(m2[1]);
        nombre = m2[2].trim();
        resto = (m2[3] || "").trim();
      }
      if (!nombre || !Number.isFinite(cantidad) || cantidad <= 0) return;
      const anios = resto.match(/\b(?:18|19|20)\d{2}(?:\s*[-–/]\s*(?:\d{2}|\d{4}))?\b/g) || [];
      out.push({
        tipo: clasificarTipoPorNombre(nombre),
        nombre,
        cantidad,
        anios: Array.from(new Set(anios)),
      });
    });
    return out;
  }

  function ordenarCopas(lista) {
    return lista.slice().sort((a, b) => {
      const oa = ORDEN_COPAS[a.tipo] ?? 29;
      const ob = ORDEN_COPAS[b.tipo] ?? 29;
      if (oa !== ob) return oa - ob;
      return (Number(b.cantidad) || 0) - (Number(a.cantidad) || 0);
    });
  }

  function obtenerCopasClub(info, palmInfo) {
    if (palmInfo && Array.isArray(palmInfo.copas) && palmInfo.copas.length) {
      const limpias = palmInfo.copas.filter((c) => Number(c.cantidad) > 0);
      if (limpias.length) {
        return {
          items: ordenarCopas(limpias),
          estado: "ok",
          actualizado: mState.palmData?.actualizado || palmInfo.actualizado || "",
        };
      }
    }

    if (info && Array.isArray(info.copas) && info.copas.length) {
      const limpias = info.copas.filter((c) => Number(c.cantidad) > 0);
      if (limpias.length) {
        return {
          items: ordenarCopas(limpias),
          estado: "ok",
          actualizado: info.actualizado || "",
        };
      }
    }

    if (info && Array.isArray(info.titulos_detalle) && info.titulos_detalle.length) {
      const parseadas = parsearDetalleTitulos(info.titulos_detalle);
      if (parseadas.length) {
        return {
          items: ordenarCopas(parseadas),
          estado: "ok",
          actualizado: info.actualizado || "",
        };
      }
    }

    const agregadas = [];
    if (info) {
      if (typeof info.copas_internacionales === "number" && info.copas_internacionales > 0) {
        agregadas.push({ tipo: "copa_int", nombre: "Copas internacionales", cantidad: info.copas_internacionales, anios: [] });
      }
      if (typeof info.ligas === "number" && info.ligas > 0) {
        agregadas.push({ tipo: "liga", nombre: "Ligas locales", cantidad: info.ligas, anios: [] });
      }
      if (typeof info.copas_nacionales === "number" && info.copas_nacionales > 0) {
        agregadas.push({ tipo: "copa_nacional", nombre: "Copas nacionales", cantidad: info.copas_nacionales, anios: [] });
      }
      if (typeof info.otros_titulos === "number" && info.otros_titulos > 0) {
        agregadas.push({ tipo: "otros", nombre: "Otros t\u00edtulos", cantidad: info.otros_titulos, anios: [] });
      }
    }
    if (agregadas.length) {
      return {
        items: ordenarCopas(agregadas),
        estado: "agregado",
        actualizado: info.actualizado || "",
      };
    }

    const sumaCero =
      (palmInfo && palmInfo.verificado === true && palmInfo.estado === "sin_titulos") ||
      (info &&
        typeof info.ligas === "number" && info.ligas === 0 &&
        typeof info.copas_nacionales === "number" && info.copas_nacionales === 0 &&
        typeof info.copas_internacionales === "number" && info.copas_internacionales === 0);

    return {
      items: [],
      estado: sumaCero ? "sin_titulos" : (palmInfo?.estado === "sin_detectar" ? "sin_detectar" : "pendiente"),
      actualizado: "",
    };
  }

  function crearTrofeoSvg(tipo) {
    const idBase = `cft-${++gradSeq}`;
    const sId = `${idBase}-sil`;
    const gId = `${idBase}-gld`;
    const wId = `${idBase}-wd`;
    const dId = `${idBase}-drk`;
    const cId = `${idBase}-cel`;

    const svg = svgNode("svg", {
      viewBox: "0 0 64 80",
      class: "cf-cup-svg",
      "aria-hidden": "true",
    });

    const defs = svgNode("defs");
    const addGrad = (id, stops) => {
      const lg = svgNode("linearGradient", { id, x1: "0%", y1: "0%", x2: "100%", y2: "0%" });
      stops.forEach(([off, col]) => lg.appendChild(svgNode("stop", { offset: off, "stop-color": col })));
      defs.appendChild(lg);
    };
    addGrad(sId, [["0%", "#7c8798"], ["30%", "#f3f6fa"], ["52%", "#cbd5e1"], ["82%", "#6b7688"], ["100%", "#94a3b8"]]);
    addGrad(gId, [["0%", "#9a6c11"], ["28%", "#fde68a"], ["54%", "#d4a017"], ["80%", "#8a5a0c"], ["100%", "#eab308"]]);
    addGrad(wId, [["0%", "#2b160d"], ["35%", "#6d3b21"], ["70%", "#472312"], ["100%", "#241109"]]);
    addGrad(dId, [["0%", "#111827"], ["40%", "#374151"], ["100%", "#0f172a"]]);
    addGrad(cId, [["0%", "#0284c7"], ["50%", "#7dd3fc"], ["100%", "#0369a1"]]);
    svg.appendChild(defs);

    const sil = `url(#${sId})`;
    const gld = `url(#${gId})`;
    const wd = `url(#${wId})`;
    const drk = `url(#${dId})`;
    const cel = `url(#${cId})`;

    if (tipo === "intercontinental" || tipo === "copa_int") {
      // Copa Intercontinental: globo plateado sobre cono concavo y base negra
      svg.appendChild(svgNode("ellipse", { cx: 32, cy: 71, rx: 16, ry: 4, fill: drk }));
      svg.appendChild(svgNode("rect", { x: 18, y: 63, width: 28, height: 8, rx: 2, fill: drk }));
      svg.appendChild(svgNode("path", { d: "M21 64 C23 52, 26 42, 22 33 L42 33 C38 42, 41 52, 43 64 Z", fill: sil }));
      svg.appendChild(svgNode("ellipse", { cx: 32, cy: 33, rx: 11, ry: 2.6, fill: "#e2e8f0" }));
      svg.appendChild(svgNode("circle", { cx: 32, cy: 20, r: 14.5, fill: sil, stroke: "#64748b", "stroke-width": 0.6 }));
      svg.appendChild(svgNode("path", { d: "M19 20 C24 14, 40 14, 45 20 M25 8 C29 14, 29 26, 25 32 M39 8 C35 14, 35 26, 39 32", fill: "none", stroke: "#94a3b8", "stroke-width": 0.9, opacity: 0.7 }));
      svg.appendChild(svgNode("circle", { cx: 32, cy: 22, r: 3.4, fill: "#facc15", stroke: "#92400e", "stroke-width": 0.7 }));
      svg.appendChild(svgNode("circle", { cx: 26, cy: 14, r: 2.5, fill: "#ffffff", opacity: 0.65 }));
    } else if (tipo === "libertadores") {
      // Copa Libertadores: base de madera escalonada con placas + anfora + pelotita/jugador
      svg.appendChild(svgNode("rect", { x: 14, y: 64, width: 36, height: 10, rx: 1.5, fill: wd }));
      svg.appendChild(svgNode("rect", { x: 17, y: 46, width: 30, height: 19, rx: 1, fill: wd }));
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 4; c++) {
          svg.appendChild(svgNode("rect", { x: 19 + c * 6.8, y: 48.5 + r * 5.2, width: 5, height: 3.6, rx: 0.4, fill: "#cbd5e1", opacity: 0.78 }));
        }
      }
      svg.appendChild(svgNode("path", { d: "M24 46 L26 39 L38 39 L40 46 Z", fill: sil }));
      svg.appendChild(svgNode("ellipse", { cx: 32, cy: 38.5, rx: 7.5, ry: 2, fill: "#94a3b8" }));
      svg.appendChild(svgNode("path", { d: "M21 19 C21 31, 25 38, 32 38 C39 38, 43 31, 43 19 Z", fill: sil }));
      svg.appendChild(svgNode("path", { d: "M22 22 C16 22, 16 32, 24 33 M42 22 C48 22, 48 32, 40 33", fill: "none", stroke: "#cbd5e1", "stroke-width": 2.4, "stroke-linecap": "round" }));
      svg.appendChild(svgNode("ellipse", { cx: 32, cy: 19, rx: 11.2, ry: 2.8, fill: "#e2e8f0" }));
      svg.appendChild(svgNode("circle", { cx: 32, cy: 13.5, r: 4.5, fill: sil, stroke: "#64748b", "stroke-width": 0.5 }));
      svg.appendChild(svgNode("path", { d: "M32 9 L32 4 M30 6.5 L34.5 5.5", stroke: "#e2e8f0", "stroke-width": 1.8, "stroke-linecap": "round" }));
    } else if (tipo === "sudamericana") {
      // Copa Sudamericana: esfera plateada grande sobre base escalonada
      svg.appendChild(svgNode("rect", { x: 16, y: 63, width: 32, height: 11, rx: 2, fill: wd }));
      svg.appendChild(svgNode("rect", { x: 20, y: 51, width: 24, height: 13, rx: 1.5, fill: sil }));
      svg.appendChild(svgNode("rect", { x: 22, y: 54, width: 20, height: 6, rx: 0.6, fill: "#475569", opacity: 0.45 }));
      svg.appendChild(svgNode("path", { d: "M23 51 L26 39 L38 39 L41 51 Z", fill: sil }));
      svg.appendChild(svgNode("circle", { cx: 32, cy: 25, r: 16, fill: sil, stroke: "#64748b", "stroke-width": 0.6 }));
      svg.appendChild(svgNode("path", { d: "M17 25 C25 22, 39 22, 47 25", fill: "none", stroke: "#64748b", "stroke-width": 1, opacity: 0.55 }));
      svg.appendChild(svgNode("circle", { cx: 26, cy: 18, r: 3.4, fill: "#ffffff", opacity: 0.65 }));
    } else if (tipo === "recopa") {
      // Recopa Sudamericana: soportes en V plateados + esfera dorada arriba
      svg.appendChild(svgNode("rect", { x: 14, y: 65, width: 36, height: 9, rx: 1.5, fill: drk }));
      svg.appendChild(svgNode("rect", { x: 22, y: 68, width: 20, height: 3.2, rx: 0.5, fill: "#cbd5e1", opacity: 0.75 }));
      svg.appendChild(svgNode("rect", { x: 19, y: 59, width: 26, height: 7, rx: 1, fill: sil }));
      svg.appendChild(svgNode("path", { d: "M22 59 L18 29 L24 29 L28 59 Z", fill: sil }));
      svg.appendChild(svgNode("path", { d: "M42 59 L46 29 L40 29 L36 59 Z", fill: sil }));
      svg.appendChild(svgNode("path", { d: "M30 59 L30 29 L34 29 L34 59 Z", fill: gld }));
      svg.appendChild(svgNode("rect", { x: 17, y: 26, width: 30, height: 4.5, rx: 1.5, fill: sil }));
      svg.appendChild(svgNode("circle", { cx: 32, cy: 16.5, r: 10.8, fill: gld, stroke: "#8a5a0c", "stroke-width": 0.6 }));
      svg.appendChild(svgNode("circle", { cx: 28, cy: 12.5, r: 2.5, fill: "#fef3c7", opacity: 0.7 }));
    } else if (tipo === "supercopa_sud") {
      // Supercopa Sudamericana: urna clasica plateada con tapa y dos asas sobre base oscura
      svg.appendChild(svgNode("ellipse", { cx: 32, cy: 69, rx: 16, ry: 5.5, fill: wd }));
      svg.appendChild(svgNode("rect", { x: 18, y: 60, width: 28, height: 9, rx: 2, fill: wd }));
      svg.appendChild(svgNode("path", { d: "M25 60 C27 52, 27 49, 25 45 L39 45 C37 49, 37 52, 39 60 Z", fill: sil }));
      svg.appendChild(svgNode("path", { d: "M19 21 L45 21 C45 36, 40 46, 32 46 C24 46, 19 36, 19 21 Z", fill: sil }));
      svg.appendChild(svgNode("path", { d: "M19 24 C11 23, 11 38, 21 37 M45 24 C53 23, 53 38, 43 37", fill: "none", stroke: "#cbd5e1", "stroke-width": 2.6, "stroke-linecap": "round" }));
      svg.appendChild(svgNode("path", { d: "M18 21 C20 13, 44 13, 46 21 Z", fill: sil }));
      svg.appendChild(svgNode("path", { d: "M29 14 L32 8 L35 14 Z", fill: "#e2e8f0" }));
    } else if (tipo === "trofeo_campeones" || tipo === "supercopa_int") {
      // Trofeo moderno alto dorado con esfera brillante arriba (estilo columna con balon)
      svg.appendChild(svgNode("rect", { x: 14, y: 65, width: 36, height: 9, rx: 1.5, fill: drk }));
      svg.appendChild(svgNode("rect", { x: 20, y: 58, width: 24, height: 8, rx: 1, fill: gld }));
      svg.appendChild(svgNode("rect", { x: 22, y: 29, width: 5.5, height: 30, rx: 1, fill: gld }));
      svg.appendChild(svgNode("rect", { x: 29.2, y: 27, width: 5.6, height: 32, rx: 1, fill: sil }));
      svg.appendChild(svgNode("rect", { x: 36.5, y: 29, width: 5.5, height: 30, rx: 1, fill: gld }));
      svg.appendChild(svgNode("circle", { cx: 32, cy: 18, r: 10.5, fill: gld, stroke: "#8a5a0c", "stroke-width": 0.6 }));
      svg.appendChild(svgNode("path", { d: "M27 14 L32 11 L37 14 L35 20 L29 20 Z", fill: "none", stroke: "#fef3c7", "stroke-width": 1.1, opacity: 0.75 }));
    } else if (tipo === "liga") {
      // Liga Profesional / Primera Division: copa dorada clasica con cinta celeste
      svg.appendChild(svgNode("rect", { x: 17, y: 63, width: 30, height: 10, rx: 2, fill: drk }));
      svg.appendChild(svgNode("rect", { x: 22, y: 66, width: 20, height: 3.4, rx: 0.6, fill: gld }));
      svg.appendChild(svgNode("path", { d: "M24 63 C26 53, 27 48, 26 42 L38 42 C37 48, 38 53, 40 63 Z", fill: gld }));
      svg.appendChild(svgNode("path", { d: "M16 14 L48 14 C48 31, 42 43, 32 43 C22 43, 16 31, 16 14 Z", fill: gld }));
      svg.appendChild(svgNode("rect", { x: 17.5, y: 24, width: 29, height: 4.5, rx: 1, fill: cel, opacity: 0.85 }));
      svg.appendChild(svgNode("path", { d: "M16 18 C8 18, 9 32, 19 33 M48 18 C56 18, 55 32, 45 33", fill: "none", stroke: "#eab308", "stroke-width": 2.9, "stroke-linecap": "round" }));
      svg.appendChild(svgNode("ellipse", { cx: 32, cy: 14, rx: 16, ry: 3, fill: "#fef08a" }));
    } else if (tipo === "copa_argentina") {
      // Copa Argentina: caliz plateado estilizado con detalle celeste
      svg.appendChild(svgNode("ellipse", { cx: 32, cy: 70, rx: 15, ry: 4.2, fill: drk }));
      svg.appendChild(svgNode("path", { d: "M22 69 L25 56 L39 56 L42 69 Z", fill: sil }));
      svg.appendChild(svgNode("rect", { x: 25, y: 50, width: 14, height: 6.5, rx: 1.5, fill: cel }));
      svg.appendChild(svgNode("path", { d: "M15 11 L49 11 L43 44 C41 49, 37 51, 32 51 C27 51, 23 49, 21 44 Z", fill: sil }));
      svg.appendChild(svgNode("path", { d: "M19 11 L45 11 L41 43 L23 43 Z", fill: "#ffffff", opacity: 0.22 }));
      svg.appendChild(svgNode("ellipse", { cx: 32, cy: 11, rx: 17, ry: 2.8, fill: "#f1f5f9" }));
    } else if (tipo === "copa_liga") {
      // Copa de la Liga: copa ancha moderna plateada
      svg.appendChild(svgNode("rect", { x: 18, y: 63, width: 28, height: 10, rx: 2, fill: drk }));
      svg.appendChild(svgNode("path", { d: "M26 63 L28 45 L36 45 L38 63 Z", fill: sil }));
      svg.appendChild(svgNode("path", { d: "M14 20 L50 20 L46 40 C44 45, 38 47, 32 47 C26 47, 20 45, 18 40 Z", fill: sil }));
      svg.appendChild(svgNode("path", { d: "M14 23 L9 23 L12 36 L19 36 M50 23 L55 23 L52 36 L45 36", fill: "none", stroke: "#cbd5e1", "stroke-width": 2.4, "stroke-linejoin": "round" }));
      svg.appendChild(svgNode("rect", { x: 17, y: 27, width: 30, height: 3.5, fill: cel, opacity: 0.8 }));
    } else if (tipo === "supercopa_arg") {
      // Supercopa Argentina: trofeo moderno dorado y plateado con estrella
      svg.appendChild(svgNode("rect", { x: 18, y: 64, width: 28, height: 9, rx: 2, fill: drk }));
      svg.appendChild(svgNode("path", { d: "M24 64 L27 32 L37 32 L40 64 Z", fill: sil }));
      svg.appendChild(svgNode("path", { d: "M27 34 L20 12 L44 12 L37 34 Z", fill: gld }));
      svg.appendChild(svgNode("polygon", { points: "32,16 34,21 39,21 35,24 36.5,29 32,26 27.5,29 29,24 25,21 30,21", fill: "#fef9c3" }));
    } else if (tipo === "mundial_clubes") {
      // Mundial de Clubes: anillo/orbe dorado moderno
      svg.appendChild(svgNode("rect", { x: 17, y: 64, width: 30, height: 9, rx: 2, fill: drk }));
      svg.appendChild(svgNode("rect", { x: 24, y: 55, width: 16, height: 10, rx: 1.5, fill: gld }));
      svg.appendChild(svgNode("circle", { cx: 32, cy: 32, r: 20, fill: "none", stroke: gld, "stroke-width": 5 }));
      svg.appendChild(svgNode("ellipse", { cx: 32, cy: 32, rx: 9, ry: 20, fill: "none", stroke: gld, "stroke-width": 3.5 }));
      svg.appendChild(svgNode("line", { x1: 12, y1: 32, x2: 52, y2: 32, stroke: "#fef08a", "stroke-width": 2.6 }));
    } else if (tipo === "master_supercopa" || tipo === "copa_oro" || tipo === "otros") {
      // Copa dorada con tapa clasica
      svg.appendChild(svgNode("rect", { x: 18, y: 63, width: 28, height: 10, rx: 2, fill: wd }));
      svg.appendChild(svgNode("path", { d: "M26 63 L28 45 L36 45 L38 63 Z", fill: gld }));
      svg.appendChild(svgNode("path", { d: "M19 21 L45 21 C45 36, 40 46, 32 46 C24 46, 19 36, 19 21 Z", fill: gld }));
      svg.appendChild(svgNode("path", { d: "M19 24 C11 23, 12 37, 21 37 M45 24 C53 23, 52 37, 43 37", fill: "none", stroke: "#eab308", "stroke-width": 2.5, "stroke-linecap": "round" }));
      svg.appendChild(svgNode("path", { d: "M20 21 C22 14, 42 14, 44 21 Z", fill: gld }));
      svg.appendChild(svgNode("circle", { cx: 32, cy: 11.5, r: 3, fill: "#fef08a" }));
    } else {
      // Generica elegante de plata (conmebol, mercosur, interamericana, rioplatense, copa_nacional)
      svg.appendChild(svgNode("rect", { x: 18, y: 63, width: 28, height: 10, rx: 2, fill: drk }));
      svg.appendChild(svgNode("path", { d: "M26 63 C27 53, 28 49, 27 43 L37 43 C36 49, 37 53, 38 63 Z", fill: sil }));
      svg.appendChild(svgNode("path", { d: "M17 16 L47 16 C47 32, 41 44, 32 44 C23 44, 17 32, 17 16 Z", fill: sil }));
      svg.appendChild(svgNode("path", { d: "M17 20 C9 20, 10 34, 20 35 M47 20 C55 20, 54 34, 44 35", fill: "none", stroke: "#cbd5e1", "stroke-width": 2.5, "stroke-linecap": "round" }));
      svg.appendChild(svgNode("ellipse", { cx: 32, cy: 16, rx: 15, ry: 2.8, fill: "#f1f5f9" }));
    }

    return svg;
  }

  function agregarItemDato(grid, label, valor) {
    if (valor === null || valor === undefined || valor === "") return;
    const box = el("div", "cf-fact");
    box.append(el("span", "cf-fact-lbl", label), el("strong", "cf-fact-val", String(valor)));
    grid.append(box);
  }

  function asegurarModal() {
    let back = document.getElementById("esporahi-club-modal");
    if (back) return back;

    back = el("div", "cf-backdrop hidden");
    back.id = "esporahi-club-modal";
    back.addEventListener("click", (ev) => {
      if (ev.target === back) cerrarModal();
    });

    const dialog = el("div", "cf-dialog");
    dialog.id = "cf-dialog";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-label", "Historia y palmar\u00e9s del club");
    back.append(dialog);
    document.body.append(back);

    document.addEventListener("keydown", (ev) => {
      if (ev.key !== "Escape") return;
      const selModal = document.getElementById("esporahi-modal-equipo");
      if (selModal && !selModal.classList.contains("hidden")) return;
      if (!back.classList.contains("hidden")) cerrarModal();
    });
    return back;
  }

  function renderPalmaresBar(container, eq, info, palmInfo) {
    const pal = obtenerCopasClub(info, palmInfo);

    const bar = el("div", "cf-palmares-bar");
    const shieldBox = el("div", "cf-palm-shield");
    shieldBox.append(badge(eq.nombre, "lg"));
    bar.append(shieldBox);

    if (!pal.items.length) {
      const msg = pal.estado === "sin_titulos"
        ? "Sin t\u00edtulos oficiales registrados."
        : "Copas pendientes de cargar para este club. Ejecut\u00e1 src/generar_palmares.py para actualizarlas.";
      bar.append(el("div", "cf-cup-empty", msg));
      container.append(bar);
      return;
    }

    const carousel = el("div", "cf-cup-carousel");
    const btnPrev = el("button", "cf-cup-nav prev hidden", "\u2039");
    btnPrev.type = "button";
    btnPrev.setAttribute("aria-label", "Ver copas anteriores");

    const strip = el("div", "cf-cup-strip");
    strip.setAttribute("role", "list");

    const btnNext = el("button", "cf-cup-nav next hidden", "\u203a");
    btnNext.type = "button";
    btnNext.setAttribute("aria-label", "Ver m\u00e1s copas");

    const detailBox = el("div", "cf-cup-detail hidden");

    const actualizarDetalle = () => {
      strip.querySelectorAll(".cf-cup-item").forEach((b, i) => {
        b.classList.toggle("active", i === mState.copaSelIdx);
      });
      if (mState.copaSelIdx === null || !pal.items[mState.copaSelIdx]) {
        detailBox.classList.add("hidden");
        detailBox.replaceChildren();
        return;
      }
      const c = pal.items[mState.copaSelIdx];
      const cant = Number(c.cantidad) || 0;
      const lblCant = `${cant} ${cant === 1 ? "t\u00edtulo" : "t\u00edtulos"}`;
      detailBox.replaceChildren();
      detailBox.append(el("strong", "", c.nombre || "Trofeo"), el("span", "cf-cup-det-cnt", lblCant));
      if (Array.isArray(c.anios) && c.anios.length) {
        detailBox.append(el("div", "cf-cup-det-yrs", c.anios.join(", ")));
      }
      detailBox.classList.remove("hidden");
    };

    pal.items.forEach((cup, idx) => {
      const btn = el("button", "cf-cup-item");
      btn.type = "button";
      btn.setAttribute("role", "listitem");
      btn.title = `${cup.nombre || "Trofeo"} (${cup.cantidad})`;
      btn.setAttribute("aria-label", `${cup.nombre || "Trofeo"}: ${cup.cantidad}`);

      if (cup.imagen) {
        const img = el("img", "cf-cup-img");
        img.src = cup.imagen;
        img.alt = cup.nombre || "Trofeo";
        img.loading = "lazy";
        img.decoding = "async";
        img.addEventListener("error", () => img.replaceWith(crearTrofeoSvg(cup.tipo)), { once: true });
        btn.append(img);
      } else {
        btn.append(crearTrofeoSvg(cup.tipo));
      }

      btn.append(el("span", "cf-cup-count", String(cup.cantidad)));
      btn.addEventListener("click", () => {
        mState.copaSelIdx = mState.copaSelIdx === idx ? null : idx;
        actualizarDetalle();
      });
      strip.append(btn);
    });

    const actualizarFlechas = () => {
      const maxScroll = Math.max(0, strip.scrollWidth - strip.clientWidth);
      btnPrev.classList.toggle("hidden", strip.scrollLeft <= 4 || maxScroll <= 4);
      btnNext.classList.toggle("hidden", strip.scrollLeft >= maxScroll - 4 || maxScroll <= 4);
    };

    btnPrev.addEventListener("click", () => {
      strip.scrollBy({ left: -Math.max(120, Math.round(strip.clientWidth * 0.72)), behavior: "smooth" });
    });
    btnNext.addEventListener("click", () => {
      strip.scrollBy({ left: Math.max(120, Math.round(strip.clientWidth * 0.72)), behavior: "smooth" });
    });
    strip.addEventListener("scroll", actualizarFlechas, { passive: true });

    carousel.append(btnPrev, strip, btnNext);
    bar.append(carousel);
    container.append(bar, detailBox);

    if (pal.actualizado) {
      container.append(el("p", "cf-palm-meta", `Toc\u00e1 una copa para ver el detalle \u00b7 Actualizado: ${pal.actualizado}`));
    } else {
      container.append(el("p", "cf-palm-meta", "Toc\u00e1 una copa para ver el nombre y los a\u00f1os."));
    }

    actualizarDetalle();
    requestAnimationFrame(actualizarFlechas);
    setTimeout(actualizarFlechas, 120);
  }

  function renderModal() {
    const dialog = document.getElementById("cf-dialog");
    if (!dialog || !mState.clubActual) return;
    dialog.replaceChildren();

    const eq = mState.clubActual;
    const info = obtenerInfoClub(eq.nombre);
    const palmInfo = obtenerPalmClub(eq.nombre);

    const hero = el("div", "cf-hero");

    const navRow = el("div", "cf-hero-nav");
    if (mState.historial.length) {
      const btnBack = el("button", "cf-icon-btn", "\u2190 Volver");
      btnBack.type = "button";
      btnBack.addEventListener("click", () => {
        const prev = mState.historial.pop();
        if (prev) {
          mState.clubActual = prev;
          mState.copaSelIdx = null;
          renderModal();
        }
      });
      navRow.append(btnBack);
    } else {
      const subParts = [];
      if (info && info.apodo) subParts.push(info.apodo);
      if (info && info.fundacion) subParts.push(`Est. ${info.fundacion}`);
      if (info && info.ciudad) subParts.push(info.ciudad);
      navRow.append(el("span", "cf-hero-kicker", subParts.join(" \u00b7 ") || "Historia y palmar\u00e9s"));
    }

    const btnClose = el("button", "cf-close-btn", "\u00d7");
    btnClose.type = "button";
    btnClose.setAttribute("aria-label", "Cerrar ficha");
    btnClose.addEventListener("click", cerrarModal);
    navRow.append(btnClose);
    hero.append(navRow);

    hero.append(el("h2", "cf-club-name", eq.nombre));
    renderPalmaresBar(hero, eq, info, palmInfo);

    const body = el("div", "cf-body");
    const bioSec = el("div", "cf-section");
    bioSec.append(el("h3", "", "Historia y datos institucionales"));

    if (
      info &&
      (info.resumen || info.fundacion || info.estadio || info.ciudad || info.apodo || info.capacidad || info.clasico)
    ) {
      if (info.resumen) {
        bioSec.append(el("p", "cf-bio-text", info.resumen));
      }
      const fGrid = el("div", "cf-facts-grid");
      agregarItemDato(fGrid, "Fundaci\u00f3n", info.fundacion);
      agregarItemDato(fGrid, "Ciudad / Barrio", info.ciudad);
      agregarItemDato(fGrid, "Apodo", info.apodo);
      agregarItemDato(fGrid, "Estadio", info.estadio);
      agregarItemDato(fGrid, "Capacidad", info.capacidad);
      agregarItemDato(fGrid, "Cl\u00e1sico rival", info.clasico);
      if (fGrid.children.length) bioSec.append(fGrid);
    } else {
      bioSec.append(
        el(
          "p",
          "cf-empty-note",
          "Todav\u00eda no se carg\u00f3 la rese\u00f1a hist\u00f3rica de este club. Ejecut\u00e1 src/generar_info_clubes.py para generar web/clubes_info.json."
        )
      );
    }

    body.append(bioSec);
    dialog.append(hero, body);
  }

  function abrirClub(nombreOObj, pushHistory = false) {
    const eq = typeof nombreOObj === "string" ? buscarEquipo(nombreOObj) : nombreOObj;
    if (!eq) return;
    if (pushHistory && mState.clubActual && mState.clubActual.nombre !== eq.nombre) {
      mState.historial.push(mState.clubActual);
    } else if (!pushHistory) {
      mState.historial = [];
    }
    mState.clubActual = eq;
    mState.copaSelIdx = null;
    const back = asegurarModal();
    renderModal();
    back.classList.remove("hidden");
    document.body.classList.add("cf-modal-open");
  }

  function cerrarModal() {
    const back = document.getElementById("esporahi-club-modal");
    if (back) back.classList.add("hidden");
    document.body.classList.remove("cf-modal-open");
    mState.historial = [];
    mState.copaSelIdx = null;
  }

  function detectarClubEnClick(target) {
    if (!(target instanceof Element)) return { club: null, push: false };

    const exp = target.closest("[data-club-open]");
    if (exp) {
      const dentroModal = Boolean(exp.closest("#esporahi-club-modal"));
      return { club: exp.getAttribute("data-club-open"), push: dentroModal };
    }

    if (target.closest("#esporahi-club-modal, #esporahi-modal-equipo, #panel-config, .tech-drawer, #rankpanel-goleadores")) {
      return { club: null, push: false };
    }

    // Escudo o badge dentro del Simulador
    const simBadge = target.closest(".sim-club .club-crest, .sim-club .club-badge");
    if (simBadge) {
      const box = simBadge.closest(".sim-club");
      const nm = box && box.querySelector(".sim-club-name");
      if (nm) return { club: nm.textContent.trim(), push: false };
    }

    const hookTeam = target.closest(".hook-team");
    if (hookTeam) {
      const nm = hookTeam.querySelector(".hook-team-name");
      if (nm) return { club: nm.textContent.trim(), push: false };
    }

    const miClub = target.closest(".ep-mi-club");
    if (miClub) {
      const nm = miClub.querySelector(".ep-mi-name");
      if (nm) return { club: nm.textContent.trim(), push: false };
    }

    const rankTr = target.closest("#rankpanel-poder tbody tr, #rankpanel-posiciones tbody tr, #tabla-ranking-body tr");
    if (rankTr && !target.closest("button, a, input, select")) {
      const td = rankTr.querySelector(".club-cell") || rankTr.children[1];
      if (td) {
        const raw = td.textContent.trim();
        const found = buscarEquipo(raw);
        if (found) return { club: found.nombre, push: false };
        for (const [k, eq] of mState.byNorm.entries()) {
          if (k.length >= 4 && normTxt(raw).includes(k)) return { club: eq.nombre, push: false };
        }
      }
    }

    const torneoBadge = target.closest("#torneo-tabla-body tr .club-badge, #torneo-tabla-body tr img, #torneo-tabla-body tr .badge");
    if (torneoBadge) {
      const tr = torneoBadge.closest("tr");
      const td = tr && (tr.querySelector(".club-cell") || tr.children[1]);
      if (td) {
        const raw = td.textContent.trim();
        const found = buscarEquipo(raw);
        if (found) return { club: found.nombre, push: false };
        for (const [k, eq] of mState.byNorm.entries()) {
          if (k.length >= 4 && normTxt(raw).includes(k)) return { club: eq.nombre, push: false };
        }
      }
    }

    const enFecha = target.closest("#panel-fecha");
    if (enFecha && !target.closest("button, a, input, select, #lpf-hook-root, #mi-equipo-banner")) {
      const cand = (target.getAttribute("alt") || target.getAttribute("title") || target.textContent || "").trim();
      if (cand && cand.length <= 40) {
        const eq = buscarEquipo(cand);
        if (eq) return { club: eq.nombre, push: false };
      }
    }

    return { club: null, push: false };
  }

  function enlazarClicks() {
    document.addEventListener("click", (ev) => {
      const { club, push } = detectarClubEnClick(ev.target);
      if (!club) return;
      const eq = buscarEquipo(club);
      if (!eq) return;
      ev.preventDefault();
      ev.stopPropagation();
      abrirClub(eq, push);
    }, true);

    document.addEventListener("keydown", (ev) => {
      if (ev.key !== "Enter" && ev.key !== " ") return;
      const target = ev.target;
      if (!(target instanceof Element)) return;
      const exp = target.closest("[data-club-open]");
      if (!exp) return;
      const eq = buscarEquipo(exp.getAttribute("data-club-open"));
      if (!eq) return;
      ev.preventDefault();
      abrirClub(eq, Boolean(exp.closest("#esporahi-club-modal")));
    });

    window.addEventListener("resize", () => {
      const strip = document.querySelector("#esporahi-club-modal .cf-cup-strip");
      if (!strip) return;
      strip.dispatchEvent(new Event("scroll"));
    });
  }

  async function cargarExtras() {
    const [rInfo, rPalm] = await Promise.allSettled([
      fetch("./clubes_info.json", { cache: "no-store" }),
      fetch("./palmares.json", { cache: "no-store" }),
    ]);
    if (rInfo.status === "fulfilled" && rInfo.value.ok) {
      try { mState.infoMap = await rInfo.value.json(); } catch {}
    }
    if (rPalm.status === "fulfilled" && rPalm.value.ok) {
      try { mState.palmData = await rPalm.value.json(); } catch {}
    }
    if (mState.clubActual) renderModal();
  }

  function init(ctx) {
    mState.ctx = ctx;
    indexarEquipos();
    enlazarClicks();
    cargarExtras();
    document.body.classList.add("cf-ready");
  }

  window.LPFClub = {
    init,
    abrir: (nombre) => abrirClub(nombre, false),
    cerrar: cerrarModal,
  };
})();
