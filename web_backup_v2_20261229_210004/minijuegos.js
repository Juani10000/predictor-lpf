(function () {
  "use strict";

  const STORAGE_KEY = "lpf_minijuegos_escudos_v1";
  const DATA_URL = "escudos_juego.json";

  const FILTROS = [
    { id: "primera", label: "1ª", titulo: "Primera División", maxNivel: 1 },
    { id: "nacional", label: "1ª–2ª", titulo: "1ª + Primera Nacional", maxNivel: 2 },
    { id: "tercera", label: "1ª–3ª", titulo: "Hasta 3ª (B Metro + Fed. A)", maxNivel: 3 },
    { id: "todas", label: "1ª–4ª", titulo: "Todo el ascenso (incl. Primera C)", maxNivel: 4 },
  ];

  let clubesData = [];
  let datosCargados = false;
  let errorCarga = "";

  let overlayAbierto = false;
  let vistaActual = "hub"; // "hub" | "escudos"
  let rondaToken = 0;

  let clubActual = null;
  let respondido = false;
  let pistasMostradas = 0;
  let bolsaIds = {};
  let ultimoIdPorFiltro = {};

  let estado = cargarEstado();

  let fabEl = null;
  let overlayEl = null;
  let titleEl = null;
  let backBtnEl = null;
  let bodyEl = null;

  function cargarEstado() {
    const base = {
      filtro: "todas",
      modo: "silueta", // "silueta" | "blur"
      stats: {},
    };
    FILTROS.forEach((f) => {
      base.stats[f.id] = { aciertos: 0, jugadas: 0, racha: 0, mejorRacha: 0 };
    });
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        if (FILTROS.some((f) => f.id === parsed.filtro)) base.filtro = parsed.filtro;
        if (parsed.modo === "silueta" || parsed.modo === "blur") base.modo = parsed.modo;
        if (parsed.stats && typeof parsed.stats === "object") {
          FILTROS.forEach((f) => {
            const st = parsed.stats[f.id];
            if (st && typeof st === "object") {
              base.stats[f.id] = {
                aciertos: Math.max(0, parseInt(st.aciertos, 10) || 0),
                jugadas: Math.max(0, parseInt(st.jugadas, 10) || 0),
                racha: Math.max(0, parseInt(st.racha, 10) || 0),
                mejorRacha: Math.max(0, parseInt(st.mejorRacha, 10) || 0),
              };
            }
          });
        }
      }
    } catch (_) {
      // Ignorar errores de almacenamiento
    }
    return base;
  }

  function guardarEstado() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(estado));
    } catch (_) {
      // Ignorar
    }
  }

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach((k) => {
        const v = attrs[k];
        if (v === undefined || v === null || v === false) return;
        if (k === "className") {
          node.className = v;
        } else if (k === "text") {
          node.textContent = String(v);
        } else if (k.startsWith("on") && typeof v === "function") {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else if (k === "disabled") {
          node.disabled = Boolean(v);
        } else if (k === "hidden") {
          node.hidden = Boolean(v);
        } else {
          node.setAttribute(k, String(v));
        }
      });
    }
    if (Array.isArray(children)) {
      children.forEach((ch) => {
        if (ch === undefined || ch === null || ch === false) return;
        node.appendChild(typeof ch === "string" || typeof ch === "number"
          ? document.createTextNode(String(ch))
          : ch);
      });
    }
    return node;
  }

  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function toast(msg) {
    const old = document.querySelector(".mj-toast");
    if (old) old.remove();
    const t = el("div", { className: "mj-toast", text: msg });
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2200);
  }

  function poolPorFiltro(filtroId) {
    const f = FILTROS.find((x) => x.id === filtroId) || FILTROS[FILTROS.length - 1];
    return clubesData.filter((c) => Number(c.nivel || 4) <= f.maxNivel);
  }

  function asegurarFiltroValido() {
    if (poolPorFiltro(estado.filtro).length >= 4) return true;
    const alterno = FILTROS.slice().reverse().find((f) => poolPorFiltro(f.id).length >= 4);
    if (alterno) {
      estado.filtro = alterno.id;
      guardarEstado();
      return true;
    }
    return false;
  }

  function elegirSiguienteClub(filtroId) {
    const pool = poolPorFiltro(filtroId);
    if (!pool.length) return null;

    let bolsa = bolsaIds[filtroId];
    if (!Array.isArray(bolsa) || bolsa.length === 0) {
      bolsa = shuffle(pool.map((c) => c.id));
      const ultimo = ultimoIdPorFiltro[filtroId];
      if (bolsa.length > 1 && bolsa[bolsa.length - 1] === ultimo) {
        const tmp = bolsa[0];
        bolsa[0] = bolsa[bolsa.length - 1];
        bolsa[bolsa.length - 1] = tmp;
      }
      bolsaIds[filtroId] = bolsa;
    }

    const nextId = bolsa.pop();
    const club = pool.find((c) => c.id === nextId) || pool[Math.floor(Math.random() * pool.length)];
    ultimoIdPorFiltro[filtroId] = club.id;
    return club;
  }

  function armarOpciones(correcto, pool) {
    const usados = new Set([correcto.id]);
    const opciones = [correcto];

    const mismaDiv = shuffle(pool.filter((c) => c.division_id === correcto.division_id && !usados.has(c.id)));
    const mismoNivel = shuffle(pool.filter((c) => Number(c.nivel) === Number(correcto.nivel) && !usados.has(c.id)));
    const resto = shuffle(pool.filter((c) => !usados.has(c.id)));

    const candidatos = mismaDiv.concat(mismoNivel, resto);
    for (let i = 0; i < candidatos.length && opciones.length < 4; i++) {
      const c = candidatos[i];
      if (!usados.has(c.id)) {
        usados.add(c.id);
        opciones.push(c);
      }
    }
    return shuffle(opciones);
  }

  function formatearLugar(club) {
    const ciu = (club.ciudad || "").trim();
    const prov = (club.provincia || "").trim();
    if (ciu && prov && !ciu.toLowerCase().includes(prov.toLowerCase())) {
      return ciu + " (" + prov + ")";
    }
    return ciu || prov;
  }

  function construirPistas(club) {
    const pistas = [];
    const lugar = formatearLugar(club);
    const p1 = [club.division || "", lugar].filter(Boolean).join(" · ");
    if (p1) pistas.push("Categoría / lugar: " + p1);
    if (club.fundacion) pistas.push("Fundado en " + club.fundacion);
    if (club.apodo) pistas.push("Apodo: " + club.apodo);
    return pistas;
  }

  function claseFiltroEscudo(club) {
    if (respondido) return "mj-fx-visible";
    if (estado.modo === "blur") return "mj-fx-blur-color";
    return club.tiene_transparencia ? "mj-fx-silueta" : "mj-fx-blur-gris";
  }

  async function cargarDatos() {
    if (datosCargados) return true;
    errorCarga = "";
    try {
      const resp = await fetch(DATA_URL, { cache: "no-cache" });
      if (!resp.ok) throw new Error("HTTP " + resp.status);
      const json = await resp.json();
      const lista = Array.isArray(json.clubes) ? json.clubes : [];
      clubesData = lista.filter((c) => c && c.id && c.nombre && c.img);
      datosCargados = true;
      if (clubesData.length < 4) {
        errorCarga = "El archivo escudos_juego.json tiene muy pocos clubes (" + clubesData.length + ").";
      }
      return true;
    } catch (err) {
      errorCarga = "Todavía no se encontró web/escudos_juego.json (o se abrió como archivo local).";
      return false;
    }
  }

  function mejorRecordGlobal() {
    return FILTROS.reduce((max, f) => Math.max(max, estado.stats[f.id].mejorRacha || 0), 0);
  }

  function construirUI() {
    if (overlayEl) return;

    fabEl = el("button", {
      type: "button",
      id: "mj-fab",
      className: "mj-fab",
      "aria-label": "Abrir minijuegos",
      onClick: () => abrir("hub"),
    }, ["Minijuegos"]);

    backBtnEl = el("button", {
      type: "button",
      className: "mj-header-btn",
      onClick: onHeaderBack,
    }, ["← Volver"]);

    titleEl = el("div", { className: "mj-header-title", text: "Minijuegos" });

    const closeBtn = el("button", {
      type: "button",
      className: "mj-header-btn",
      "aria-label": "Cerrar minijuegos",
      onClick: cerrar,
    }, ["✕"]);

    const header = el("div", { className: "mj-header" }, [backBtnEl, titleEl, closeBtn]);
    bodyEl = el("div", { className: "mj-body" });

    overlayEl = el("div", {
      id: "mj-overlay",
      className: "mj-overlay",
      hidden: true,
      role: "dialog",
      "aria-modal": "true",
      "aria-label": "Minijuegos",
    }, [header, bodyEl]);

    document.body.appendChild(fabEl);
    document.body.appendChild(overlayEl);

    window.addEventListener("popstate", (ev) => {
      if (overlayAbierto && !(ev.state && ev.state.mjOpen)) {
        cerrarOverlayDOM();
      }
    });

    document.addEventListener("keydown", (ev) => {
      if (!overlayAbierto) return;
      if (ev.key === "Escape") {
        cerrar();
      } else if (vistaActual === "escudos" && respondido && (ev.key === "Enter" || ev.key === " ")) {
        if (document.activeElement && document.activeElement.tagName === "BUTTON") return;
        ev.preventDefault();
        siguienteRonda();
      }
    });

    // Enganchar cualquier boton futuro con [data-open-minijuegos]
    document.addEventListener("click", (ev) => {
      const trigger = ev.target && ev.target.closest ? ev.target.closest("[data-open-minijuegos]") : null;
      if (trigger) {
        ev.preventDefault();
        abrir(trigger.getAttribute("data-open-minijuegos") || "hub");
      }
    });
  }

  function onHeaderBack() {
    if (vistaActual === "escudos") {
      renderHub();
    } else {
      cerrar();
    }
  }

  function abrir(vista) {
    construirUI();
    if (!overlayAbierto) {
      overlayAbierto = true;
      overlayEl.hidden = false;
      fabEl.classList.add("mj-hidden");
      document.body.classList.add("mj-lock-scroll");
      try {
        history.pushState({ mjOpen: true }, "", "");
      } catch (_) {
        // Ignorar en contextos sin history
      }
    }
    if (vista === "escudos") {
      abrirJuegoEscudos();
    } else {
      renderHub();
    }
  }

  function cerrarOverlayDOM() {
    overlayAbierto = false;
    if (overlayEl) overlayEl.hidden = true;
    if (fabEl) fabEl.classList.remove("mj-hidden");
    document.body.classList.remove("mj-lock-scroll");
  }

  function cerrar() {
    if (!overlayAbierto) return;
    try {
      if (history.state && history.state.mjOpen) {
        history.back();
        return;
      }
    } catch (_) {
      // Fallback directo
    }
    cerrarOverlayDOM();
  }

  async function renderHub() {
    vistaActual = "hub";
    titleEl.textContent = "Minijuegos";
    backBtnEl.textContent = "← App";

    const container = el("div", { className: "mj-container" });
    container.appendChild(
      el("p", {
        className: "mj-hub-intro",
        text: "Desafíos rápidos del fútbol argentino. Todo tu progreso y récords se guardan en este dispositivo.",
      })
    );

    const metas = [];
    if (datosCargados && clubesData.length >= 4) {
      metas.push(el("span", { className: "mj-badge", text: clubesData.length + " escudos" }));
    } else {
      metas.push(el("span", { className: "mj-badge", text: "1ª a 4ª división" }));
    }
    const best = mejorRecordGlobal();
    if (best > 0) {
      metas.push(el("span", { className: "mj-badge mj-badge-muted", text: "Récord: " + best }));
    }

    const cards = el("div", { className: "mj-cards" }, [
      el("button", {
        type: "button",
        className: "mj-card",
        onClick: abrirJuegoEscudos,
      }, [
        el("div", { className: "mj-card-icon", text: "🛡️" }),
        el("div", { className: "mj-card-content" }, [
          el("div", { className: "mj-card-title", text: "Adiviná el escudo" }),
          el("p", { className: "mj-card-desc", text: "Primera, Nacional, B Metro, Federal A y Primera C. Con silueta, desenfoque y pistas." }),
          el("div", { className: "mj-card-meta" }, metas),
        ]),
        el("div", { className: "mj-card-arrow", text: "›" }),
      ]),
      window.LPFDueloBot && window.LPFDueloBot.crearTarjeta
        ? window.LPFDueloBot.crearTarjeta(el, () => window.LPFDueloBot.abrir({ bodyEl, titleEl, backBtnEl, volver: () => abrir("hub") }))
        : null,
      el("div", { className: "mj-card mj-card-soon" }, [
        el("div", { className: "mj-card-icon", text: "✨" }),
        el("div", { className: "mj-card-content" }, [
          el("div", { className: "mj-card-title", text: "Más minijuegos próximamente" }),
          el("p", { className: "mj-card-desc", text: "Esta sección ya quedó preparada para sumar el próximo juego cuando quieras." }),
        ]),
      ]),
    ]);

    container.appendChild(cards);
    bodyEl.innerHTML = "";
    bodyEl.appendChild(container);

    if (!datosCargados) {
      const ok = await cargarDatos();
      if (ok && vistaActual === "hub" && overlayAbierto) {
        renderHub();
      }
    }
  }

  async function abrirJuegoEscudos() {
    vistaActual = "escudos";
    titleEl.textContent = "Adiviná el escudo";
    backBtnEl.textContent = "← Minijuegos";

    bodyEl.innerHTML = "";
    const loading = el("div", { className: "mj-container" }, [
      el("div", { className: "mj-notice", text: "Cargando escudos del fútbol argentino..." }),
    ]);
    bodyEl.appendChild(loading);

    await cargarDatos();
    if (vistaActual !== "escudos" || !overlayAbierto) return;

    if (errorCarga || clubesData.length < 4) {
      bodyEl.innerHTML = "";
      bodyEl.appendChild(
        el("div", { className: "mj-container" }, [
          el("div", { className: "mj-notice" }, [
            el("strong", { text: "Faltan los escudos para empezar. " }),
            errorCarga,
            el("br"),
            el("br"),
            "Corré en PowerShell (parado en ",
            el("code", { text: "predictor-lpf" }),
            "):",
            el("br"),
            el("code", { text: ".\\.venv\\Scripts\\python.exe src\\generar_escudos_juego.py" }),
            el("br"),
            el("br"),
            "Si ya los generaste, subí ",
            el("code", { text: "web/escudos_juego.json" }),
            " y ",
            el("code", { text: "web/assets/escudos_juego" }),
            " a GitHub Pages (o probá la web con un servidor local).",
          ]),
          el("button", {
            type: "button",
            className: "mj-btn-secondary",
            onClick: () => {
              datosCargados = false;
              abrirJuegoEscudos();
            },
          }, ["Reintentar"]),
        ])
      );
      return;
    }

    asegurarFiltroValido();
    siguienteRonda();
  }

  function compartirProgreso() {
    const f = FILTROS.find((x) => x.id === estado.filtro) || FILTROS[FILTROS.length - 1];
    const st = estado.stats[estado.filtro];
    const pct = st.jugadas > 0 ? Math.round((st.aciertos / st.jugadas) * 100) : 0;
    const texto = [
      "Adiviná el escudo (" + f.label + ") - LPF Predictor",
      "Racha actual: " + st.racha + " | Récord: " + st.mejorRacha,
      "Efectividad: " + st.aciertos + "/" + st.jugadas + " (" + pct + "%)",
    ].join("\n");

    if (navigator.share) {
      navigator.share({ title: "Adiviná el escudo", text: texto }).catch(() => {});
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(texto)
        .then(() => toast("Resultado copiado"))
        .catch(() => toast("No se pudo copiar"));
    } else {
      toast("Tu navegador no permite compartir directo");
    }
  }

  function siguienteRonda() {
    rondaToken += 1;
    const token = rondaToken;
    respondido = false;
    pistasMostradas = 0;

    const pool = poolPorFiltro(estado.filtro);
    clubActual = elegirSiguienteClub(estado.filtro);
    if (!clubActual) return;

    const opciones = armarOpciones(clubActual, pool);
    const pistas = construirPistas(clubActual);
    const st = estado.stats[estado.filtro];

    const pct = st.jugadas > 0 ? Math.round((st.aciertos / st.jugadas) * 100) + "%" : "—";

    const rachaVal = el("div", { className: "mj-stat-val", text: String(st.racha) });
    const recordVal = el("div", { className: "mj-stat-val", text: String(st.mejorRacha) });
    const pctVal = el("div", { className: "mj-stat-val", text: pct });

    const statsBar = el("div", { className: "mj-stats" }, [
      el("div", { className: "mj-stat" }, [rachaVal, el("div", { className: "mj-stat-lbl", text: "Racha" })]),
      el("div", { className: "mj-stat" }, [recordVal, el("div", { className: "mj-stat-lbl", text: "Récord" })]),
      el("div", { className: "mj-stat" }, [pctVal, el("div", { className: "mj-stat-lbl", text: st.aciertos + "/" + st.jugadas })]),
    ]);
    const pctLbl = statsBar.children[2].children[1];

    const pills = el("div", { className: "mj-pills" }, FILTROS.map((f) => {
      const cnt = poolPorFiltro(f.id).length;
      return el("button", {
        type: "button",
        className: "mj-pill" + (estado.filtro === f.id ? " active" : ""),
        disabled: cnt < 4,
        title: f.titulo,
        onClick: () => {
          if (estado.filtro === f.id) return;
          estado.filtro = f.id;
          guardarEstado();
          siguienteRonda();
        },
      }, [f.label + " (" + cnt + ")"]);
    }));

    const imgEl = el("img", {
      className: "mj-escudo-img " + claseFiltroEscudo(clubActual),
      src: clubActual.img,
      alt: "Escudo oculto",
      draggable: "false",
    });

    const loaderEl = el("div", { className: "mj-escudo-loader", text: "Cargando..." });
    imgEl.addEventListener("load", () => {
      if (token === rondaToken) loaderEl.hidden = true;
    });
    imgEl.addEventListener("error", () => {
      if (token !== rondaToken) return;
      loaderEl.textContent = "Sin imagen";
      loaderEl.hidden = false;
    });

    const modeSiluetaBtn = el("button", {
      type: "button",
      className: "mj-mode-btn" + (estado.modo === "silueta" ? " active" : ""),
      onClick: () => {
        if (estado.modo === "silueta") return;
        estado.modo = "silueta";
        guardarEstado();
        modeSiluetaBtn.classList.add("active");
        modeBlurBtn.classList.remove("active");
        imgEl.className = "mj-escudo-img " + claseFiltroEscudo(clubActual);
      },
    }, ["Silueta"]);

    const modeBlurBtn = el("button", {
      type: "button",
      className: "mj-mode-btn" + (estado.modo === "blur" ? " active" : ""),
      onClick: () => {
        if (estado.modo === "blur") return;
        estado.modo = "blur";
        guardarEstado();
        modeBlurBtn.classList.add("active");
        modeSiluetaBtn.classList.remove("active");
        imgEl.className = "mj-escudo-img " + claseFiltroEscudo(clubActual);
      },
    }, ["Blur color"]);

    const modeRow = el("div", { className: "mj-mode-row" }, [
      el("span", { style: "font-size:12px;color:#94a3b8;font-weight:600;", text: "¿Qué club es?" }),
      el("div", { className: "mj-mode-toggle" }, [modeSiluetaBtn, modeBlurBtn]),
    ]);

    const hintsListEl = el("div", { className: "mj-hints-box" });
    const hintBtn = el("button", {
      type: "button",
      className: "mj-hint-btn",
      disabled: pistas.length === 0,
      onClick: () => {
        if (respondido || pistasMostradas >= pistas.length) return;
        const txt = pistas[pistasMostradas];
        pistasMostradas += 1;
        hintsListEl.appendChild(el("div", { className: "mj-hint-item", text: txt }));
        if (pistasMostradas >= pistas.length) {
          hintBtn.disabled = true;
          hintBtn.textContent = "Sin más pistas";
        } else {
          hintBtn.textContent = "💡 Pista (" + (pistasMostradas + 1) + "/" + pistas.length + ")";
        }
      },
    }, [pistas.length ? "💡 Pista (1/" + pistas.length + ")" : "Sin pistas disponibles"]);

    const revealSlot = el("div", { style: "width:100%;" });

    const stageCard = el("div", { className: "mj-stage-card" }, [
      el("div", { className: "mj-escudo-stage" }, [imgEl, loaderEl]),
      hintsListEl,
      pistas.length ? hintBtn : null,
      revealSlot,
    ]);

    const nextBtn = el("button", {
      type: "button",
      className: "mj-btn-primary",
      hidden: true,
      onClick: siguienteRonda,
    }, ["Siguiente escudo →"]);

    const shareBtn = el("button", {
      type: "button",
      className: "mj-btn-secondary",
      onClick: compartirProgreso,
    }, ["Compartir"]);

    const optBtns = [];
    const optionsGrid = el("div", { className: "mj-options" }, opciones.map((opt) => {
      const btn = el("button", {
        type: "button",
        className: "mj-opt",
        onClick: () => elegirOpcion(opt, btn),
      }, [opt.nombre]);
      optBtns.push({ opt, btn });
      return btn;
    }));

    function elegirOpcion(elegida, btnClick) {
      if (respondido) return;
      respondido = true;

      const acerto = elegida.id === clubActual.id;
      const curSt = estado.stats[estado.filtro];
      curSt.jugadas += 1;
      if (acerto) {
        curSt.aciertos += 1;
        curSt.racha += 1;
        if (curSt.racha > curSt.mejorRacha) curSt.mejorRacha = curSt.racha;
      } else {
        curSt.racha = 0;
      }
      guardarEstado();

      rachaVal.textContent = String(curSt.racha);
      recordVal.textContent = String(curSt.mejorRacha);
      pctVal.textContent = Math.round((curSt.aciertos / curSt.jugadas) * 100) + "%";
      pctLbl.textContent = curSt.aciertos + "/" + curSt.jugadas;

      imgEl.className = "mj-escudo-img mj-fx-visible";
      imgEl.alt = "Escudo de " + clubActual.nombre;
      if (hintBtn) hintBtn.hidden = true;

      optBtns.forEach(({ opt, btn }) => {
        btn.disabled = true;
        if (opt.id === clubActual.id) {
          btn.classList.add("ok");
        } else if (btn === btnClick && !acerto) {
          btn.classList.add("err");
        } else {
          btn.classList.add("dim");
        }
      });

      const detalle = [
        clubActual.division || "",
        formatearLugar(clubActual),
        clubActual.fundacion ? "Fund. " + clubActual.fundacion : "",
        clubActual.apodo ? "\"" + clubActual.apodo + "\"" : "",
      ].filter(Boolean).join(" · ");

      revealSlot.innerHTML = "";
      revealSlot.appendChild(
        el("div", { className: "mj-reveal " + (acerto ? "ok" : "err") }, [
          el("span", { className: "mj-reveal-name", text: (acerto ? "¡Correcto! " : "Era ") + clubActual.nombre }),
          detalle,
        ])
      );

      nextBtn.hidden = false;
    }

    const actions = el("div", { className: "mj-actions" }, [nextBtn, shareBtn]);

    const container = el("div", { className: "mj-container" }, [
      statsBar,
      el("div", { className: "mj-controls" }, [pills, modeRow]),
      stageCard,
      optionsGrid,
      actions,
    ]);

    bodyEl.innerHTML = "";
    bodyEl.appendChild(container);
  }

  window.LPFMinijuegos = {
    abrir,
    cerrar,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", construirUI);
  } else {
    construirUI();
  }
})();