(() => {
  "use strict";

  const STORAGE_KEY = "esporahi_user_prefs_v1";
  const DEFAULTS = {
    miEquipo: null,
    onboardingDone: false,
    inicioTab: "fecha",
    mostrarBanner: true,
    resaltarTablas: true,
    tema: "oscuro",
  };

  const cState = {
    ctx: null,
    prefs: { ...DEFAULTS },
    predData: null,
    modalFiltro: "",
    confirmReset: false,
    observer: null,
    listeners: new Set(),
  };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function normTxt(s) {
    if (cState.ctx && typeof cState.ctx.norm === "function") return cState.ctx.norm(String(s || ""));
    return String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  }

  function leerPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULTS };
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return { ...DEFAULTS };
      return {
        miEquipo: typeof parsed.miEquipo === "string" && parsed.miEquipo.trim() ? parsed.miEquipo.trim() : null,
        onboardingDone: Boolean(parsed.onboardingDone),
        inicioTab: ["fecha", "simulador", "mapa", "ranking", "modelo"].includes(parsed.inicioTab)
          ? parsed.inicioTab
          : "fecha",
        mostrarBanner: parsed.mostrarBanner !== false,
        resaltarTablas: parsed.resaltarTablas !== false,
        tema: parsed.tema === "claro" ? "claro" : "oscuro",
      };
    } catch {
      return { ...DEFAULTS };
    }
  }

  function guardarPrefs() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cState.prefs));
    } catch {
      // Si el navegador bloquea almacenamiento local, sigue funcionando en memoria
    }
  }

  function avisar(msg) {
    if (cState.ctx && typeof cState.ctx.toast === "function") {
      cState.ctx.toast(msg);
    }
  }

  function badge(nombre, size = "sm") {
    if (cState.ctx && typeof cState.ctx.crearBadge === "function") {
      return cState.ctx.crearBadge(nombre, size);
    }
    return el("span", "ep-badge-fallback", String(nombre || "?").slice(0, 2).toUpperCase());
  }

  function obtenerEquiposActivos() {
    const lista = cState.ctx && cState.ctx.datos && Array.isArray(cState.ctx.datos.equipos)
      ? cState.ctx.datos.equipos
      : [];
    return lista.filter((e) => e.activo).slice().sort((a, b) => (b.elo || 0) - (a.elo || 0));
  }

  function obtenerTodosEquipos() {
    return cState.ctx && cState.ctx.datos && Array.isArray(cState.ctx.datos.equipos)
      ? cState.ctx.datos.equipos
      : [];
  }

  function buscarEquipo(nombre) {
    if (!nombre) return null;
    const todos = obtenerTodosEquipos();
    const exacto = todos.find((e) => e.nombre === nombre);
    if (exacto) return exacto;
    const q = normTxt(nombre);
    return todos.find((e) => normTxt(e.nombre) === q) || null;
  }

  function obtenerInfoRanking(nombre) {
    const activos = obtenerEquiposActivos();
    const q = normTxt(nombre);
    const idx = activos.findIndex((e) => normTxt(e.nombre) === q);
    if (idx === -1) return null;
    return { pos: idx + 1, total: activos.length, equipo: activos[idx] };
  }

  function normalizarProb(val) {
    if (typeof val !== "number" || !Number.isFinite(val)) return null;
    return val <= 1.001 ? val * 100 : val;
  }

  function extraerProbsItem(item, eqL, eqV) {
    const loc = normalizarProb(item.prob_local ?? item.p_local ?? (item.probs && item.probs.local));
    const emp = normalizarProb(item.prob_empate ?? item.p_empate ?? (item.probs && item.probs.empate));
    const vis = normalizarProb(item.prob_visitante ?? item.p_visitante ?? (item.probs && item.probs.visitante));
    if (loc !== null && emp !== null && vis !== null) {
      return { pL: loc, pE: emp, pV: vis };
    }
    const ctx = cState.ctx;
    if (eqL && eqV && ctx && typeof ctx.simularPartido === "function") {
      try {
        const fechaIso = item.fecha || (ctx.datos && (ctx.datos.fecha_defecto_sim || ctx.datos.datos_hasta)) || "2026-12-25";
        const sim = ctx.simularPartido(eqL, eqV, fechaIso, true);
        if (sim && Array.isArray(sim.pFinal) && sim.pFinal.length === 3) {
          return { pL: sim.pFinal[2] * 100, pE: sim.pFinal[1] * 100, pV: sim.pFinal[0] * 100 };
        }
      } catch {
        // Sigue sin probs calculadas
      }
    }
    return null;
  }

  function buscarProximoDeMiEquipo(nombreClub) {
    const q = normTxt(nombreClub);
    const fuentes = [];
    if (cState.predData) fuentes.push(cState.predData);
    if (cState.ctx && cState.ctx.datos) fuentes.push(cState.ctx.datos);

    const claves = ["predicciones", "proximos_partidos", "proximos", "fecha_proxima", "partidos_fecha", "partidos"];
    for (const src of fuentes) {
      let lista = null;
      if (Array.isArray(src)) {
        lista = src;
      } else if (src && typeof src === "object") {
        for (const k of claves) {
          if (Array.isArray(src[k]) && src[k].length) {
            lista = src[k];
            break;
          }
        }
      }
      if (!lista) continue;

      for (const item of lista) {
        if (!item || typeof item !== "object") continue;
        // Ignorar partidos ya jugados si tienen goles numericos cargados
        if (typeof item.goles_local === "number" || typeof item.gl === "number") continue;
        const nL = item.local || item.equipo_local;
        const nV = item.visitante || item.equipo_visitante;
        if (typeof nL !== "string" || typeof nV !== "string") continue;
        if (normTxt(nL) !== q && normTxt(nV) !== q) continue;
        const eqL = buscarEquipo(nL);
        const eqV = buscarEquipo(nV);
        return {
          local: nL,
          visitante: nV,
          esLocal: normTxt(nL) === q,
          rival: normTxt(nL) === q ? nV : nL,
          fecha: item.fecha ? String(item.fecha) : "",
          probs: extraerProbsItem(item, eqL, eqV),
        };
      }
    }
    return null;
  }

  function aplicarTema(tema) {
    const modo = tema === "claro" ? "claro" : "oscuro";
    document.documentElement.setAttribute("data-theme", modo);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute("content", modo === "claro" ? "#f1f5f9" : "#0b1221");
    }
    return modo;
  }

  function setTema(nuevoTema, silencioso = false) {
    const modo = aplicarTema(nuevoTema);
    cState.prefs.tema = modo;
    guardarPrefs();
    renderPanelConfig();
    cState.listeners.forEach((fn) => {
      try { fn({ ...cState.prefs }); } catch {}
    });
    if (!silencioso) {
      avisar(modo === "claro" ? "Tema claro activado" : "Tema oscuro activado");
    }
  }

  function crearIconoTema(tipo) {
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "16");
    svg.setAttribute("height", "16");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(svgNS, "path");
    if (tipo === "oscuro") {
      path.setAttribute("d", "M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z");
      svg.appendChild(path);
    } else {
      const circle = document.createElementNS(svgNS, "circle");
      circle.setAttribute("cx", "12");
      circle.setAttribute("cy", "12");
      circle.setAttribute("r", "4");
      path.setAttribute("d", "M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41");
      svg.appendChild(circle);
      svg.appendChild(path);
    }
    return svg;
  }

  function crearSelectorTema() {
    const wrap = el("div", "ep-cfg-field");
    wrap.append(el("span", "ep-cfg-field-lbl", "Tema de la app"));
    const picker = el("div", "ep-theme-picker");
    picker.setAttribute("role", "group");
    picker.setAttribute("aria-label", "Elegir tema de la app");
    const actual = cState.prefs.tema === "claro" ? "claro" : "oscuro";
    [
      ["oscuro", "Oscuro (original)"],
      ["claro", "Claro"],
    ].forEach(([valor, etiqueta]) => {
      const btn = el("button", actual === valor ? "ep-theme-btn active" : "ep-theme-btn");
      btn.type = "button";
      btn.setAttribute("aria-pressed", actual === valor ? "true" : "false");
      btn.append(crearIconoTema(valor), el("span", "", etiqueta));
      btn.addEventListener("click", () => {
        if (cState.prefs.tema !== valor) setTema(valor);
      });
      picker.append(btn);
    });
    wrap.append(
      picker,
      el("span", "ep-cfg-field-hint", "Por defecto abre en oscuro. Se guarda solo en este navegador.")
    );
    return wrap;
  }

  function irAPestana(tabName) {
    const btn = document.querySelector(`.tab-btn[data-tab="${tabName}"]`);
    if (btn) btn.click();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function setMiEquipo(nombreClub, silencioso = false) {
    cState.prefs.miEquipo = nombreClub || null;
    cState.prefs.onboardingDone = true;
    guardarPrefs();
    renderBanner();
    renderPanelConfig();
    resaltarTablas();
    cState.listeners.forEach((fn) => {
      try { fn({ ...cState.prefs }); } catch {}
    });
    if (!silencioso) {
      avisar(nombreClub ? `Tu equipo ahora es ${nombreClub}` : "Se quit\u00f3 tu equipo favorito");
    }
  }

  function renderBanner() {
    const slot = document.getElementById("mi-equipo-banner");
    if (!slot) return;
    slot.replaceChildren();

    if (!cState.prefs.mostrarBanner) {
      slot.classList.add("hidden");
      return;
    }
    slot.classList.remove("hidden");

    if (!cState.prefs.miEquipo) {
      const invite = el("div", "ep-mi-invite");
      const txt = el("div", "ep-mi-invite-txt");
      txt.append(
        el("strong", "", "\u00bfDe qu\u00e9 cuadro sos?"),
        el("span", "", "Elegilo una vez y se guarda solo en tu navegador.")
      );
      const btn = el("button", "ep-btn-accent", "Elegir mi equipo");
      btn.type = "button";
      btn.addEventListener("click", () => abrirModalEquipo(false));
      invite.append(txt, btn);
      slot.append(invite);
      return;
    }

    const eq = buscarEquipo(cState.prefs.miEquipo);
    const nombreMostrado = eq ? eq.nombre : cState.prefs.miEquipo;
    const rank = obtenerInfoRanking(nombreMostrado);
    const prox = buscarProximoDeMiEquipo(nombreMostrado);

    const card = el("div", "ep-mi-card");

    const top = el("div", "ep-mi-top");
    const clubInfo = el("div", "ep-mi-club");
    clubInfo.append(badge(nombreMostrado, "lg"));
    const meta = el("div", "ep-mi-meta");
    meta.append(el("span", "ep-mi-eyebrow", "Mi equipo"));
    meta.append(el("strong", "ep-mi-name", nombreMostrado));
    if (rank) {
      meta.append(el("span", "ep-mi-sub", `#${rank.pos} de ${rank.total} en el Power Ranking`));
    } else if (eq && !eq.activo) {
      meta.append(el("span", "ep-mi-sub", "Club hist\u00f3rico (sin actividad reciente)"));
    }
    clubInfo.append(meta);

    const btnEdit = el("button", "ep-mi-change", "Cambiar");
    btnEdit.type = "button";
    btnEdit.addEventListener("click", () => abrirModalEquipo(false));
    top.append(clubInfo, btnEdit);
    card.append(top);

    if (prox) {
      const matchBox = el("div", "ep-mi-match");
      const mHead = el("div", "ep-mi-match-head");
      mHead.append(
        el("span", "ep-mi-match-lbl", prox.esLocal ? `Pr\u00f3ximo: Local vs ${prox.rival}` : `Pr\u00f3ximo: Visitante vs ${prox.rival}`),
        el("span", "ep-mi-match-date", prox.fecha || "Pr\u00f3xima fecha")
      );
      matchBox.append(mHead);
      if (prox.probs) {
        const miChance = Math.round(prox.esLocal ? prox.probs.pL : prox.probs.pV);
        const empChance = Math.round(prox.probs.pE);
        const rivChance = Math.max(0, 100 - miChance - empChance);
        const pRow = el("div", "ep-mi-probs");
        pRow.append(
          el("span", "ok", `Gana ${miChance}%`),
          el("span", "emp", `Empate ${empChance}%`),
          el("span", "riv", `Rival ${rivChance}%`)
        );
        matchBox.append(pRow);
      }
      card.append(matchBox);
    }

    const actions = el("div", "ep-mi-actions");
    const btnSim = el("button", "ep-mi-act primary", prox ? "Simular cruce" : "Probar en simulador");
    btnSim.type = "button";
    btnSim.addEventListener("click", () => {
      const activos = obtenerEquiposActivos();
      const rivalObj = activos.find((e) => normTxt(e.nombre) !== normTxt(nombreMostrado));
      const loc = prox ? prox.local : nombreMostrado;
      const vis = prox ? prox.visitante : (rivalObj ? rivalObj.nombre : nombreMostrado);
      if (cState.ctx && typeof cState.ctx.abrirEnSimulador === "function") {
        cState.ctx.abrirEnSimulador(loc, vis);
      } else {
        irAPestana("simulador");
      }
      setTimeout(() => {
        const pBtn = document.querySelector('.sim-subtab-btn[data-simtab="partido"]');
        if (pBtn) pBtn.click();
      }, 45);
    });

    const btnRank = el("button", "ep-mi-act", "Ver tabla");
    btnRank.type = "button";
    btnRank.addEventListener("click", () => irAPestana("ranking"));

    const btnCfg = el("button", "ep-mi-act", "Ajustes");
    btnCfg.type = "button";
    btnCfg.addEventListener("click", () => irAPestana("config"));

    actions.append(btnSim, btnRank, btnCfg);
    card.append(actions);
    slot.append(card);
  }

  function crearToggleRow({ titulo, desc, checked, onChange }) {
    const row = el("label", "ep-cfg-toggle-row");
    const txt = el("div", "ep-cfg-toggle-txt");
    txt.append(el("strong", "", titulo), el("span", "", desc));
    const sw = el("span", "ep-switch");
    const inp = document.createElement("input");
    inp.type = "checkbox";
    inp.checked = Boolean(checked);
    inp.addEventListener("change", () => onChange(inp.checked));
    sw.append(inp, el("span", "ep-slider"));
    row.append(txt, sw);
    return row;
  }

  function renderPanelConfig() {
    const panel = document.getElementById("panel-config");
    if (!panel) return;
    panel.replaceChildren();

    const head = el("div", "panel-head");
    const hWrap = el("div");
    hWrap.append(
      el("h2", "", "Configuraci\u00f3n"),
      el("p", "", "Personaliz\u00e1 tu experiencia en Es por ah\u00ed. Todo se guarda solo en este dispositivo.")
    );
    head.append(hWrap);
    panel.append(head);

    // Card 1: Mi equipo
    const cardEq = el("div", "card ep-cfg-card");
    cardEq.append(el("h3", "section-title", "Mi equipo"));

    if (cState.prefs.miEquipo) {
      const rank = obtenerInfoRanking(cState.prefs.miEquipo);
      const preview = el("div", "ep-cfg-club-box");
      preview.append(badge(cState.prefs.miEquipo, "lg"));
      const info = el("div", "ep-cfg-club-info");
      info.append(
        el("strong", "", cState.prefs.miEquipo),
        el("span", "muted", rank ? `Puesto #${rank.pos} de ${rank.total} clubes activos` : "Guardado como tu equipo favorito")
      );
      preview.append(info);
      cardEq.append(preview);
    } else {
      cardEq.append(el("p", "muted", "Todav\u00eda no elegiste un club favorito. Al elegirlo vas a ver su tarjeta arriba de todo en Fecha y lo vamos a resaltar en las tablas."));
    }

    const eqBtns = el("div", "ep-cfg-btn-row");
    const bPick = el("button", "btn btn-primary", cState.prefs.miEquipo ? "Cambiar equipo" : "Elegir mi equipo");
    bPick.type = "button";
    bPick.addEventListener("click", () => abrirModalEquipo(false));
    eqBtns.append(bPick);

    if (cState.prefs.miEquipo) {
      const bClear = el("button", "btn", "Quitar equipo");
      bClear.type = "button";
      bClear.addEventListener("click", () => setMiEquipo(null));
      eqBtns.append(bClear);
    }
    cardEq.append(eqBtns);
    panel.append(cardEq);

    // Card 2: Preferencias de pantalla
    const cardUi = el("div", "card ep-cfg-card");
    cardUi.append(el("h3", "section-title", "Preferencias"));
    cardUi.append(crearSelectorTema());

    const fieldInicio = el("div", "ep-cfg-field");
    const lblInicio = el("label", "", "Pantalla que se abre al entrar");
    lblInicio.setAttribute("for", "cfg-inicio-tab");
    const selInicio = document.createElement("select");
    selInicio.id = "cfg-inicio-tab";
    selInicio.className = "select";
    [
      ["fecha", "Fecha (recomendado)"],
      ["simulador", "Simulador"],
      ["mapa", "Mapa"],
      ["ranking", "Ranking"],
      ["modelo", "Modelo"],
    ].forEach(([val, label]) => {
      const opt = document.createElement("option");
      opt.value = val;
      opt.textContent = label;
      if (cState.prefs.inicioTab === val) opt.selected = true;
      selInicio.append(opt);
    });
    selInicio.addEventListener("change", () => {
      cState.prefs.inicioTab = selInicio.value;
      guardarPrefs();
      avisar("Pantalla inicial actualizada");
    });
    fieldInicio.append(lblInicio, selInicio);
    cardUi.append(fieldInicio);

    cardUi.append(crearToggleRow({
      titulo: "Mostrar tarjeta \"Mi equipo\" en Fecha",
      desc: "Aparece arriba de la portada con accesos r\u00e1pidos a tu club.",
      checked: cState.prefs.mostrarBanner,
      onChange: (val) => {
        cState.prefs.mostrarBanner = val;
        guardarPrefs();
        renderBanner();
      },
    }));

    cardUi.append(crearToggleRow({
      titulo: "Resaltar mi equipo en las tablas",
      desc: "Destaca tu fila en el Ranking y en el Simulador de Torneo.",
      checked: cState.prefs.resaltarTablas,
      onChange: (val) => {
        cState.prefs.resaltarTablas = val;
        guardarPrefs();
        resaltarTablas();
      },
    }));

    panel.append(cardUi);

    // Card 3: Privacidad y datos locales
    const cardPriv = el("div", "card ep-cfg-card");
    cardPriv.append(
      el("h3", "section-title", "Tu privacidad y tus datos"),
      el(
        "p",
        "ep-cfg-privacy",
        "No hay cuentas ni base de datos compartida. Lo que configur\u00e1s ac\u00e1 se guarda \u00fanicamente en este navegador (localStorage): cambiar tu club no modifica lo que ven otras personas."
      )
    );

    const resetRow = el("div", "ep-cfg-btn-row");
    if (!cState.confirmReset) {
      const bReset = el("button", "btn ep-btn-danger-soft", "Restablecer mis preferencias");
      bReset.type = "button";
      bReset.addEventListener("click", () => {
        cState.confirmReset = true;
        renderPanelConfig();
      });
      resetRow.append(bReset);
    } else {
      const bConf = el("button", "btn ep-btn-danger", "Confirmar restablecimiento");
      bConf.type = "button";
      bConf.addEventListener("click", () => {
        cState.confirmReset = false;
        try { localStorage.removeItem(STORAGE_KEY); } catch {}
        cState.prefs = { ...DEFAULTS };
        aplicarTema(cState.prefs.tema);
        renderBanner();
        renderPanelConfig();
        resaltarTablas();
        avisar("Preferencias restablecidas en este dispositivo");
      });
      const bCanc = el("button", "btn", "Cancelar");
      bCanc.type = "button";
      bCanc.addEventListener("click", () => {
        cState.confirmReset = false;
        renderPanelConfig();
      });
      resetRow.append(bConf, bCanc);
    }
    cardPriv.append(resetRow);

    cardPriv.append(
      el("p", "ep-cfg-soon", "Pr\u00f3ximamente vas a encontrar m\u00e1s opciones personales en esta secci\u00f3n.")
    );
    panel.append(cardPriv);
  }

  function renderListaModal() {
    const grid = document.getElementById("ep-modal-grid");
    if (!grid) return;
    grid.replaceChildren();

    const q = normTxt(cState.modalFiltro);
    const activos = obtenerEquiposActivos()
      .slice()
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))
      .filter((e) => !q || normTxt(e.nombre).includes(q));

    if (!activos.length) {
      grid.append(el("p", "ep-modal-empty", "No se encontraron clubes con ese nombre."));
      return;
    }

    const actualNorm = normTxt(cState.prefs.miEquipo || "");
    activos.forEach((eq) => {
      const btn = el("button", "ep-club-option");
      btn.type = "button";
      if (actualNorm && normTxt(eq.nombre) === actualNorm) btn.classList.add("selected");
      btn.append(badge(eq.nombre, "sm"), el("span", "", eq.nombre));
      btn.addEventListener("click", () => {
        setMiEquipo(eq.nombre);
        cerrarModalEquipo(false);
      });
      grid.append(btn);
    });
  }

  function cerrarModalEquipo(marcarVisto = true) {
    const back = document.getElementById("esporahi-modal-equipo");
    if (back) back.classList.add("hidden");
    document.body.classList.remove("ep-modal-open");
    if (marcarVisto && !cState.prefs.onboardingDone) {
      cState.prefs.onboardingDone = true;
      guardarPrefs();
    }
  }

  function asegurarModal() {
    let back = document.getElementById("esporahi-modal-equipo");
    if (back) return back;

    back = el("div", "ep-modal-backdrop hidden");
    back.id = "esporahi-modal-equipo";
    back.addEventListener("click", (ev) => {
      if (ev.target === back) cerrarModalEquipo(true);
    });

    const dialog = el("div", "ep-modal-dialog");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "ep-modal-title");

    const head = el("div", "ep-modal-head");
    const hTxt = el("div");
    const title = el("h2", "", "\u00bfDe qu\u00e9 cuadro sos?");
    title.id = "ep-modal-title";
    hTxt.append(
      title,
      el("p", "", "Eleg\u00ed tu club para verlo primero al abrir la app. Se guarda solo en este dispositivo.")
    );
    const btnX = el("button", "ep-modal-x", "\u00d7");
    btnX.type = "button";
    btnX.setAttribute("aria-label", "Cerrar");
    btnX.addEventListener("click", () => cerrarModalEquipo(true));
    head.append(hTxt, btnX);

    const search = document.createElement("input");
    search.type = "search";
    search.id = "ep-modal-search";
    search.className = "input ep-modal-search";
    search.placeholder = "Buscar tu club...";
    search.setAttribute("aria-label", "Buscar club");
    search.addEventListener("input", () => {
      cState.modalFiltro = search.value;
      renderListaModal();
    });

    const grid = el("div", "ep-modal-grid");
    grid.id = "ep-modal-grid";

    const foot = el("div", "ep-modal-foot");
    const btnSkip = el("button", "btn", "Saltar por ahora");
    btnSkip.type = "button";
    btnSkip.id = "ep-modal-skip";
    btnSkip.addEventListener("click", () => cerrarModalEquipo(true));
    foot.append(btnSkip);

    dialog.append(head, search, grid, foot);
    back.append(dialog);
    document.body.append(back);

    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && !back.classList.contains("hidden")) {
        cerrarModalEquipo(true);
      }
    });
    return back;
  }

  function abrirModalEquipo(esOnboarding = false) {
    const back = asegurarModal();
    cState.modalFiltro = "";
    const search = document.getElementById("ep-modal-search");
    if (search) search.value = "";
    const skip = document.getElementById("ep-modal-skip");
    if (skip) skip.textContent = esOnboarding ? "Saltar por ahora" : "Cerrar";
    renderListaModal();
    back.classList.remove("hidden");
    document.body.classList.add("ep-modal-open");
  }

  function resaltarTablas() {
    const clubNorm = (cState.prefs.resaltarTablas && cState.prefs.miEquipo)
      ? normTxt(cState.prefs.miEquipo)
      : "";
    const selectores = ["#panel-ranking tbody tr", "#torneo-tabla-body tr"];
    selectores.forEach((sel) => {
      document.querySelectorAll(sel).forEach((tr) => {
        if (!clubNorm) {
          tr.classList.remove("mi-equipo-row");
          return;
        }
        const tdClub = tr.querySelector(".club-cell") || tr.children[1];
        const txt = tdClub ? normTxt(tdClub.textContent || "") : "";
        const match = Boolean(txt && (txt === clubNorm || txt.startsWith(clubNorm)));
        tr.classList.toggle("mi-equipo-row", match);
      });
    });
  }

  function iniciarObserver() {
    if (cState.observer || typeof MutationObserver !== "function") return;
    cState.observer = new MutationObserver(() => resaltarTablas());
    ["#panel-ranking tbody", "#torneo-tabla-body"].forEach((sel) => {
      const node = document.querySelector(sel);
      if (node) cState.observer.observe(node, { childList: true });
    });
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        setTimeout(resaltarTablas, 60);
        if (btn.dataset.tab === "config") renderPanelConfig();
      });
    });
  }

  async function cargarPredicciones() {
    try {
      const resp = await fetch("./predicciones.json", { cache: "no-store" });
      if (resp.ok) {
        cState.predData = await resp.json();
        renderBanner();
      }
    } catch {
      // Sin problema si no existe predicciones.json
    }
  }

  function init(ctx) {
    cState.ctx = ctx;
    cState.prefs = leerPrefs();
    aplicarTema(cState.prefs.tema);

    renderBanner();
    renderPanelConfig();
    iniciarObserver();
    resaltarTablas();
    cargarPredicciones();

    if (cState.prefs.inicioTab && cState.prefs.inicioTab !== "fecha") {
      const tgt = document.querySelector(`.tab-btn[data-tab="${cState.prefs.inicioTab}"]`);
      if (tgt) tgt.click();
    }

    if (!cState.prefs.onboardingDone) {
      setTimeout(() => abrirModalEquipo(true), 220);
    }
  }

  window.LPFConfig = {
    init,
    get: () => ({ ...cState.prefs }),
    abrirSelector: () => abrirModalEquipo(false),
    setMiEquipo,
    setTema,
    onChange: (fn) => {
      if (typeof fn === "function") cState.listeners.add(fn);
    },
  };
})();