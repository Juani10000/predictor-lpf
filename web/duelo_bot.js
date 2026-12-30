(function () {
  "use strict";

  const STORAGE_KEY = "lpf_minijuegos_duelo_bot_v1";
  const EFF_URL = "efectividad.json";
  const DATOS_URL = "datos_web.json";
  const JUEGO_URL = "escudos_juego.json";

  const ALIAS = {
    "central cordoba sde": "central cordoba",
    "central cordoba santiago del estero": "central cordoba",
    "gimnasia y esgrima lp": "gimnasia lp",
    "gimnasia y esgrima la plata": "gimnasia lp",
    "gimnasia y esgrima mendoza": "gimnasia mendoza",
    "estudiantes la plata": "estudiantes lp",
    "estudiantes de la plata": "estudiantes lp",
    "estudiantes rc": "estudiantes rio cuarto",
    "independiente rivadavia": "ind rivadavia",
    "atletico tucuman": "atl tucuman",
    "atletico rafaela": "atl rafaela",
    "san martin san juan": "san martin sj",
    "san martin tucuman": "san martin t",
    "argentinos juniors": "argentinos jrs",
    "deportivo riestra": "dep riestra",
    "newell s old boys": "newells old boys",
    "union santa fe": "union de santa fe",
    "talleres de cordoba": "talleres cordoba",
    "sarmiento de junin": "sarmiento junin",
  };

  let partidosRaw = [];
  let datosHasta = "";
  let escudosMap = new Map();
  let datosCargados = false;
  let errorCarga = "";

  let estado = cargarEstado();
  let sesion = null;
  let resetArmado = false;
  let resetTimer = null;

  let backInterceptor = null;
  let activeBackBtn = null;
  let origBackHidden = false;
  let activeBody = null;
  let activeTitle = null;
  let activeVolver = null;

  function norm(s) {
    const base = String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[’'.]/g, " ")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return ALIAS[base] || base;
  }

  function cargarEstado() {
    const base = {
      modo: "1x2", // "1x2" | "ganador"
      largo: "10", // "10" | "todos"
      partidosUser: 0,
      partidosBot: 0,
      partidosJugados: 0,
      duelosGanados: 0,
      duelosEmpatados: 0,
      duelosPerdidos: 0,
    };
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return base;
      const p = JSON.parse(raw);
      if (p && typeof p === "object") {
        if (p.modo === "1x2" || p.modo === "ganador") base.modo = p.modo;
        if (p.largo === "10" || p.largo === "todos") base.largo = p.largo;
        [
          "partidosUser",
          "partidosBot",
          "partidosJugados",
          "duelosGanados",
          "duelosEmpatados",
          "duelosPerdidos",
        ].forEach((k) => {
          base[k] = Math.max(0, parseInt(p[k], 10) || 0);
        });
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
        if (k === "className") node.className = v;
        else if (k === "text") node.textContent = String(v);
        else if (k.startsWith("on") && typeof v === "function") {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else if (k === "disabled") node.disabled = Boolean(v);
        else if (k === "hidden") node.hidden = Boolean(v);
        else node.setAttribute(k, String(v));
      });
    }
    if (Array.isArray(children)) {
      children.forEach((ch) => {
        if (ch === undefined || ch === null || ch === false) return;
        node.appendChild(
          typeof ch === "string" || typeof ch === "number"
            ? document.createTextNode(String(ch))
            : ch
        );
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

  function hashColor(str) {
    let h = 0;
    const s = String(str || "x");
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    const palette = ["#1d4ed8", "#0f766e", "#b91c1c", "#7e22ce", "#c2410c", "#0369a1", "#15803d", "#4338ca"];
    return palette[Math.abs(h) % palette.length];
  }

  function iniciales(nombre) {
    const skip = new Set(["de", "del", "la", "el", "y", "los", "las", "club", "atletico", "atlético", "deportivo"]);
    const parts = String(nombre || "?")
      .replace(/\(.*?\)/g, "")
      .trim()
      .split(/\s+/)
      .filter((w) => w.length > 1 && !skip.has(w.toLowerCase()));
    if (!parts.length) return String(nombre || "?").slice(0, 2).toUpperCase();
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }

  function crearEscudoNode(nombre) {
    const box = el("div", { className: "vvb-crest-box" });
    const fallback = el("span", {
      className: "vvb-crest-mono",
      style: "background:" + hashColor(nombre) + ";",
      text: iniciales(nombre),
    });
    const imgSrc = escudosMap.get(norm(nombre)) || "";
    if (!imgSrc) {
      box.appendChild(fallback);
      return box;
    }
    const img = el("img", {
      className: "vvb-crest-img",
      src: imgSrc,
      alt: "Escudo de " + nombre,
      loading: "lazy",
    });
    img.addEventListener("error", () => {
      if (img.parentNode) img.parentNode.replaceChild(fallback, img);
    });
    box.appendChild(img);
    return box;
  }

  function fmtFecha(iso) {
    const p = String(iso || "").split("-");
    if (p.length !== 3) return iso || "";
    return p[2] + "/" + p[1] + "/" + p[0];
  }

  function etiquetaPick(code, match) {
    if (code === "L") return "Local (" + match.local + ")";
    if (code === "V") return "Visitante (" + match.visitante + ")";
    return "Empate";
  }

  function etiquetaPickCorta(code) {
    if (code === "L") return "Local";
    if (code === "V") return "Visitante";
    return "Empate";
  }

  function pickDelBot(match, modo) {
    const pl = Number(match.p_l || 0);
    const pe = Number(match.p_e || 0);
    const pv = Number(match.p_v || 0);
    if (modo === "ganador") {
      return pl >= pv ? "L" : "V";
    }
    if (match.pred === "L" || match.pred === "E" || match.pred === "V") {
      return match.pred;
    }
    if (pl >= pe && pl >= pv) return "L";
    if (pv >= pl && pv >= pe) return "V";
    return "E";
  }

  function poolPorModo(modo) {
    if (modo === "ganador") {
      return partidosRaw.filter((m) => m.real === "L" || m.real === "V");
    }
    return partidosRaw.filter((m) => m.real === "L" || m.real === "E" || m.real === "V");
  }

  async function cargarDatos() {
    if (datosCargados) return true;
    try {
      const [rEff, rDatos, rJuego] = await Promise.all([
        fetch(EFF_URL, { cache: "no-cache" }),
        fetch(DATOS_URL, { cache: "no-cache" }).catch(() => null),
        fetch(JUEGO_URL, { cache: "no-cache" }).catch(() => null),
      ]);
      if (!rEff.ok) throw new Error("No se encontró efectividad.json (HTTP " + rEff.status + ")");
      const eff = await rEff.json();
      partidosRaw = Array.isArray(eff.ultimos_evaluados)
        ? eff.ultimos_evaluados.filter(
            (m) => m && m.local && m.visitante && (m.real === "L" || m.real === "E" || m.real === "V")
          )
        : [];
      datosHasta = eff.datos_hasta || "";
      if (!partidosRaw.length) {
        throw new Error("Todavía no hay partidos evaluados en efectividad.json.");
      }

      escudosMap = new Map();
      if (rDatos && rDatos.ok) {
        const dw = await rDatos.json();
        (dw.equipos || []).forEach((eq) => {
          if (eq.nombre && eq.escudo) {
            const ruta = String(eq.escudo).replace(/^\.\//, "");
            escudosMap.set(norm(eq.nombre), ruta);
          }
        });
      }
      if (rJuego && rJuego.ok) {
        const jg = await rJuego.json();
        (jg.clubes || []).forEach((cl) => {
          if (cl.nombre && cl.img) {
            const key = norm(cl.nombre);
            if (!escudosMap.has(key)) escudosMap.set(key, String(cl.img).replace(/^\.\//, ""));
          }
        });
      }

      datosCargados = true;
      errorCarga = "";
      return true;
    } catch (err) {
      errorCarga = err && err.message ? err.message : "No se pudieron cargar los partidos evaluados.";
      return false;
    }
  }

  function iniciarSesion() {
    const pool = shuffle(poolPorModo(estado.modo));
    const maxLen = estado.largo === "10" ? Math.min(10, pool.length) : pool.length;
    sesion = {
      modo: estado.modo,
      largo: estado.largo,
      matches: pool.slice(0, maxLen),
      idx: 0,
      userPts: 0,
      botPts: 0,
      historial: [], // { match, userPick, botPick, userOk, botOk }
      finalizado: false,
      dueloRegistrado: false,
    };
  }

  function limpiarBackInterceptor() {
    if (activeBackBtn && backInterceptor) {
      activeBackBtn.removeEventListener("click", backInterceptor, true);
      activeBackBtn.hidden = origBackHidden;
    }
    activeBackBtn = null;
    backInterceptor = null;
  }

  function registrarBackInterceptor(backBtnEl, bodyEl, volverFn) {
    limpiarBackInterceptor();
    if (!backBtnEl || typeof volverFn !== "function") return;
    activeBackBtn = backBtnEl;
    origBackHidden = backBtnEl.hidden;
    backBtnEl.hidden = false;

    backInterceptor = function (ev) {
      if (!bodyEl || !bodyEl.querySelector(".vvb-root")) {
        limpiarBackInterceptor();
        return;
      }
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();
      limpiarBackInterceptor();
      volverFn();
    };
    backBtnEl.addEventListener("click", backInterceptor, true);
  }

  function copiarTexto(texto) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(texto)
        .then(() => toast("Resultado copiado"))
        .catch(() => fallbackCopy(texto));
    } else {
      fallbackCopy(texto);
    }
  }

  function fallbackCopy(texto) {
    try {
      const ta = document.createElement("textarea");
      ta.value = texto;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      toast("Resultado copiado");
    } catch (_) {
      toast("No se pudo copiar");
    }
  }

  function compartirResumen() {
    if (!sesion) return;
    const total = sesion.matches.length;
    const modoTxt = sesion.modo === "1x2" ? "1X2" : "Solo ganador";
    let veredicto = "Empate";
    if (sesion.userPts > sesion.botPts) veredicto = "¡Le gané al bot!";
    else if (sesion.botPts > sesion.userPts) veredicto = "Me ganó el bot";
    const msg =
      "Vos vs el Bot (" + modoTxt + ", " + total + " partidos): " +
      "Vos " + sesion.userPts + " - " + sesion.botPts + " Bot. " +
      veredicto + " | Historial: " + estado.partidosUser + " vs " + estado.partidosBot;
    copiarTexto(msg);
  }

  function crearControles() {
    const pills = el("div", { className: "mj-pills" }, [
      el("button", {
        type: "button",
        className: "mj-pill" + (estado.modo === "1x2" ? " active" : ""),
        text: "1X2 (con empate)",
        onClick: () => {
          if (estado.modo === "1x2") return;
          estado.modo = "1x2";
          guardarEstado();
          iniciarSesion();
          render();
        },
      }),
      el("button", {
        type: "button",
        className: "mj-pill" + (estado.modo === "ganador" ? " active" : ""),
        text: "Solo ganador",
        onClick: () => {
          if (estado.modo === "ganador") return;
          estado.modo = "ganador";
          guardarEstado();
          iniciarSesion();
          render();
        },
      }),
    ]);

    const toggle = el("div", { className: "mj-mode-toggle" }, [
      el("button", {
        type: "button",
        className: "mj-mode-btn" + (estado.largo === "10" ? " active" : ""),
        text: "10 partidos",
        onClick: () => {
          if (estado.largo === "10") return;
          estado.largo = "10";
          guardarEstado();
          iniciarSesion();
          render();
        },
      }),
      el("button", {
        type: "button",
        className: "mj-mode-btn" + (estado.largo === "todos" ? " active" : ""),
        text: "Todos (" + poolPorModo(estado.modo).length + ")",
        onClick: () => {
          if (estado.largo === "todos") return;
          estado.largo = "todos";
          guardarEstado();
          iniciarSesion();
          render();
        },
      }),
    ]);

    return el("div", { className: "mj-controls" }, [
      pills,
      el("div", { className: "mj-mode-row" }, [
        el("span", { style: "font-size:0.76rem;color:#94a3b8;font-weight:700;", text: "Duración" }),
        toggle,
      ]),
    ]);
  }

  function crearScoreboard() {
    const total = sesion.matches.length;
    const hechos = sesion.historial.length;
    const pct = total ? Math.round((hechos / total) * 100) : 0;
    const centerTxt = sesion.finalizado
      ? "Final (" + total + "/" + total + ")"
      : "Partido " + (sesion.idx + 1) + "/" + total;
    const histLbl = estado.partidosJugados
      ? "Global: " + estado.partidosUser + "–" + estado.partidosBot
      : "Primer duelo";

    return el("div", {}, [
      el("div", { className: "vvb-scoreboard" }, [
        el("div", { className: "vvb-side user" }, [
          el("span", { className: "vvb-side-lbl", text: "Vos" }),
          el("span", { className: "vvb-side-score", text: String(sesion.userPts) }),
        ]),
        el("div", { className: "vvb-center" }, [
          el("span", { className: "vvb-round-pill", text: centerTxt }),
          el("span", { className: "vvb-global-lbl", text: histLbl }),
        ]),
        el("div", { className: "vvb-side bot" }, [
          el("span", { className: "vvb-side-lbl", text: "Bot" }),
          el("span", { className: "vvb-side-score", text: String(sesion.botPts) }),
        ]),
      ]),
      el("div", { className: "vvb-progress-track", style: "margin-top:6px;" }, [
        el("div", { className: "vvb-progress-fill", style: "width:" + pct + "%;" }),
      ]),
    ]);
  }

  function renderPartido(root) {
    const match = sesion.matches[sesion.idx];
    const registro = sesion.historial[sesion.idx] || null;
    const respondido = Boolean(registro);
    const soloGanador = sesion.modo === "ganador";

    const stage = el("div", { className: "mj-stage-card" });

    stage.appendChild(
      el("div", { className: "vvb-match-meta" }, [
        el("span", {
          text: respondido
            ? "Jugado el " + fmtFecha(match.fecha)
            : "Partido real · fecha oculta",
        }),
        el("span", {
          className: "vvb-lock-pill" + (respondido ? " revealed" : ""),
          text: respondido ? "Resultado revelado" : "Bot ya eligió (oculto)",
        }),
      ])
    );

    const centerNode = respondido
      ? el("div", { className: "vvb-vs-box" }, [
          el("span", { className: "vvb-final-score", text: match.gl + " – " + match.gv }),
          el("span", { className: "vvb-final-tag", text: "Final" }),
        ])
      : el("div", { className: "vvb-vs-box" }, [
          el("span", { className: "vvb-vs-txt", text: "VS" }),
        ]);

    stage.appendChild(
      el("div", { className: "vvb-matchup" }, [
        el("div", { className: "vvb-team" }, [
          crearEscudoNode(match.local),
          el("div", { className: "vvb-team-name", text: match.local }),
          el("div", { className: "vvb-team-role", text: "Local" }),
        ]),
        centerNode,
        el("div", { className: "vvb-team" }, [
          crearEscudoNode(match.visitante),
          el("div", { className: "vvb-team-name", text: match.visitante }),
          el("div", { className: "vvb-team-role", text: "Visitante" }),
        ]),
      ])
    );

    if (!respondido) {
      stage.appendChild(
        el("div", {
          className: "vvb-bot-hint",
          text: soloGanador
            ? "¿Quién gana este partido? El bot eligió entre Local y Visitante según su mayor probabilidad."
            : "¿Cómo termina este partido? Elegí Local, Empate o Visitante y comparamos contra el bot.",
        })
      );
    }

    const opciones = soloGanador
      ? [
          { code: "L", main: "Local", sub: match.local },
          { code: "V", main: "Visitante", sub: match.visitante },
        ]
      : [
          { code: "L", main: "Local", sub: match.local },
          { code: "E", main: "Empate", sub: "Igualdad" },
          { code: "V", main: "Visitante", sub: match.visitante },
        ];

    const voteGrid = el("div", { className: "vvb-vote-grid " + (soloGanador ? "cols-2" : "cols-3") });

    opciones.forEach((op) => {
      let cls = "vvb-vote-btn";
      if (respondido) {
        if (op.code === match.real) cls += " is-real";
        else if (op.code === registro.userPick && !registro.userOk) cls += " is-wrong";
        else cls += " is-dim";
      }
      voteGrid.appendChild(
        el("button", {
          type: "button",
          className: cls,
          disabled: respondido,
          onClick: () => {
            if (sesion.historial[sesion.idx]) return;
            const botPick = pickDelBot(match, sesion.modo);
            const userOk = op.code === match.real;
            const botOk = botPick === match.real;
            if (userOk) sesion.userPts += 1;
            if (botOk) sesion.botPts += 1;
            estado.partidosJugados += 1;
            if (userOk) estado.partidosUser += 1;
            if (botOk) estado.partidosBot += 1;
            guardarEstado();

            sesion.historial[sesion.idx] = {
              match,
              userPick: op.code,
              botPick,
              userOk,
              botOk,
            };
            render();
          },
        }, [
          el("span", { className: "vvb-vote-main", text: op.main }),
          el("span", { className: "vvb-vote-sub", text: op.sub }),
        ])
      );
    });
    stage.appendChild(voteGrid);

    if (respondido) {
      let vCls = "tie-miss";
      let vTxt = "No acertó ninguno";
      if (registro.userOk && !registro.botOk) {
        vCls = "user";
        vTxt = "¡Punto para vos!";
      } else if (!registro.userOk && registro.botOk) {
        vCls = "bot";
        vTxt = "Punto para el bot";
      } else if (registro.userOk && registro.botOk) {
        vCls = "tie-ok";
        vTxt = "¡Acertaron ambos!";
      }

      const pl = Number(match.p_l || 0);
      const pe = Number(match.p_e || 0);
      const pv = Number(match.p_v || 0);
      const sum = Math.max(0.01, pl + pe + pv);

      stage.appendChild(
        el("div", { className: "vvb-reveal" }, [
          el("div", { className: "vvb-verdict-banner " + vCls, text: vTxt }),
          el("div", { className: "vvb-compare" }, [
            el("div", { className: "vvb-pick-card " + (registro.userOk ? "ok" : "err") }, [
              el("span", { className: "vvb-pick-who", text: "Vos elegiste" }),
              el("span", { className: "vvb-pick-val", text: etiquetaPickCorta(registro.userPick) }),
              el("span", { className: "vvb-pick-res", text: registro.userOk ? "Acierto (+1)" : "Sin puntos" }),
            ]),
            el("div", { className: "vvb-pick-card " + (registro.botOk ? "ok" : "err") }, [
              el("span", { className: "vvb-pick-who", text: "El bot eligió" }),
              el("span", { className: "vvb-pick-val", text: etiquetaPickCorta(registro.botPick) }),
              el("span", { className: "vvb-pick-res", text: registro.botOk ? "Acierto (+1)" : "Sin puntos" }),
            ]),
          ]),
          el("div", { className: "vvb-prob-wrap" }, [
            el("div", { className: "vvb-prob-lbls" }, [
              el("span", { text: "L " + pl.toFixed(1) + "%" }),
              el("span", { text: "E " + pe.toFixed(1) + "%" }),
              el("span", { text: "V " + pv.toFixed(1) + "%" }),
            ]),
            el("div", { className: "vvb-prob-bar" }, [
              el("div", { className: "vvb-prob-l", style: "width:" + ((pl / sum) * 100).toFixed(1) + "%;" }),
              el("div", { className: "vvb-prob-e", style: "width:" + ((pe / sum) * 100).toFixed(1) + "%;" }),
              el("div", { className: "vvb-prob-v", style: "width:" + ((pv / sum) * 100).toFixed(1) + "%;" }),
            ]),
          ]),
        ])
      );
    }

    root.appendChild(stage);

    const actions = el("div", { className: "mj-actions" });
    if (respondido) {
      const esUltimo = sesion.idx + 1 >= sesion.matches.length;
      actions.appendChild(
        el("button", {
          type: "button",
          className: "mj-btn-primary",
          text: esUltimo ? "Ver resultado final" : "Siguiente partido",
          onClick: () => {
            if (esUltimo) {
              sesion.finalizado = true;
              if (!sesion.dueloRegistrado) {
                sesion.dueloRegistrado = true;
                if (sesion.userPts > sesion.botPts) estado.duelosGanados += 1;
                else if (sesion.botPts > sesion.userPts) estado.duelosPerdidos += 1;
                else estado.duelosEmpatados += 1;
                guardarEstado();
              }
            } else {
              sesion.idx += 1;
            }
            render();
          },
        })
      );
    }
    actions.appendChild(
      el("button", {
        type: "button",
        className: "mj-btn-secondary",
        text: "Nuevo duelo",
        onClick: () => {
          iniciarSesion();
          render();
        },
      })
    );
    root.appendChild(actions);

    root.appendChild(
      el("p", {
        className: "vvb-note",
        text:
          "Pronósticos reales fuera de muestra de efectividad.json" +
          (datosHasta ? " (datos hasta " + fmtFecha(datosHasta) + ")" : "") +
          ". El bot no cambia sus elecciones.",
      })
    );
  }

  function renderResumen(root) {
    const total = sesion.matches.length;
    let heroCls = "draw";
    let title = "¡Empataste con el bot!";
    if (sesion.userPts > sesion.botPts) {
      heroCls = "win";
      title = "¡Le ganaste al bot!";
    } else if (sesion.botPts > sesion.userPts) {
      heroCls = "lose";
      title = "Ganó el bot esta vez";
    }
    const pctU = total ? Math.round((sesion.userPts / total) * 100) : 0;
    const pctB = total ? Math.round((sesion.botPts / total) * 100) : 0;

    root.appendChild(
      el("div", { className: "vvb-summary-hero " + heroCls }, [
        el("h3", { className: "vvb-summary-title", text: title }),
        el("p", { className: "vvb-summary-score", text: "Vos " + sesion.userPts + " – " + sesion.botPts + " Bot" }),
        el("p", {
          className: "vvb-summary-sub",
          text:
            "Acierto en este duelo: Vos " + pctU + "% · Bot " + pctB + "% (" +
            (sesion.modo === "1x2" ? "1X2" : "Solo ganador") + ", " + total + " partidos)",
        }),
      ])
    );

    const duelosTot = estado.duelosGanados + estado.duelosEmpatados + estado.duelosPerdidos;
    root.appendChild(
      el("div", { className: "vvb-hist-grid" }, [
        el("div", { className: "vvb-hist-box" }, [
          el("div", { className: "vvb-hist-val", text: estado.partidosUser + "–" + estado.partidosBot }),
          el("div", { className: "vvb-hist-lbl", text: "Aciertos totales" }),
        ]),
        el("div", { className: "vvb-hist-box" }, [
          el("div", { className: "vvb-hist-val", text: String(estado.duelosGanados) }),
          el("div", { className: "vvb-hist-lbl", text: "Duelos ganados" }),
        ]),
        el("div", { className: "vvb-hist-box" }, [
          el("div", { className: "vvb-hist-val", text: estado.duelosEmpatados + " / " + estado.duelosPerdidos }),
          el("div", { className: "vvb-hist-lbl", text: "Emp. / Perd. (" + duelosTot + ")" }),
        ]),
      ])
    );

    const recap = el("div", { className: "vvb-recap-list" }, sesion.historial.map((h) =>
      el("div", { className: "vvb-recap-row" }, [
        el("div", { className: "vvb-recap-match" }, [
          h.match.local + " " + h.match.gl + "-" + h.match.gv + " " + h.match.visitante,
          el("div", {
            className: "vvb-recap-sub",
            text:
              fmtFecha(h.match.fecha) + " · Vos: " + etiquetaPickCorta(h.userPick) +
              " · Bot: " + etiquetaPickCorta(h.botPick),
          }),
        ]),
        el("span", { className: "vvb-chip " + (h.userOk ? "ok" : "err"), text: "Vos: " + (h.userOk ? "OK" : "NO") }),
        el("span", { className: "vvb-chip " + (h.botOk ? "ok" : "err"), text: "Bot: " + (h.botOk ? "OK" : "NO") }),
      ])
    ));

    root.appendChild(
      el("div", { className: "mj-stage-card" }, [
        el("div", {
          style: "font-size:0.8rem;font-weight:800;color:#cbd5e1;margin-bottom:8px;",
          text: "Detalle del duelo",
        }),
        recap,
      ])
    );

    root.appendChild(
      el("div", { className: "mj-actions" }, [
        el("button", {
          type: "button",
          className: "mj-btn-primary",
          text: "Revancha",
          onClick: () => {
            iniciarSesion();
            render();
          },
        }),
        el("button", {
          type: "button",
          className: "mj-btn-secondary",
          text: "Compartir",
          onClick: compartirResumen,
        }),
      ])
    );

    const resetBtn = el("button", {
      type: "button",
      className: "vvb-reset-link" + (resetArmado ? " armed" : ""),
      text: resetArmado ? "¿Seguro? Tocá de nuevo para borrar historial" : "Reiniciar historial acumulado",
      onClick: () => {
        if (!resetArmado) {
          resetArmado = true;
          clearTimeout(resetTimer);
          resetTimer = setTimeout(() => {
            resetArmado = false;
            render();
          }, 3500);
          render();
          return;
        }
        clearTimeout(resetTimer);
        resetArmado = false;
        estado.partidosUser = 0;
        estado.partidosBot = 0;
        estado.partidosJugados = 0;
        estado.duelosGanados = 0;
        estado.duelosEmpatados = 0;
        estado.duelosPerdidos = 0;
        guardarEstado();
        toast("Historial reiniciado");
        render();
      },
    });

    root.appendChild(
      el("div", { className: "vvb-sub-actions" }, [
        resetBtn,
        activeVolver
          ? el("button", {
              type: "button",
              className: "vvb-reset-link",
              text: "Volver a minijuegos",
              onClick: () => {
                limpiarBackInterceptor();
                activeVolver();
              },
            })
          : null,
      ])
    );
  }

  function render() {
    if (!activeBody) return;
    activeBody.innerHTML = "";
    const container = el("div", { className: "mj-container" });
    const root = el("div", { className: "vvb-root" });

    root.appendChild(crearScoreboard());
    root.appendChild(crearControles());

    if (sesion.finalizado) {
      renderResumen(root);
    } else {
      renderPartido(root);
    }

    container.appendChild(root);
    activeBody.appendChild(container);
  }

  async function abrir(opts) {
    if (!opts || !opts.bodyEl) return;
    activeBody = opts.bodyEl;
    activeTitle = opts.titleEl || null;
    activeVolver = typeof opts.volver === "function" ? opts.volver : null;

    if (activeTitle) activeTitle.textContent = "Vos vs el Bot";
    registrarBackInterceptor(opts.backBtnEl, activeBody, activeVolver);

    activeBody.innerHTML = "";
    activeBody.appendChild(
      el("div", { className: "mj-container" }, [
        el("div", { className: "mj-notice", text: "Cargando partidos evaluados..." }),
      ])
    );

    const ok = await cargarDatos();
    if (!ok) {
      activeBody.innerHTML = "";
      activeBody.appendChild(
        el("div", { className: "mj-container" }, [
          el("div", { className: "mj-notice", text: errorCarga }),
        ])
      );
      return;
    }

    iniciarSesion();
    render();
  }

  function crearTarjeta(elFn, onOpen) {
    const create = elFn || el;
    const metas = [];
    if (estado.partidosJugados > 0) {
      metas.push(
        create("span", {
          className: "mj-badge",
          text: "Vos " + estado.partidosUser + " – " + estado.partidosBot + " Bot",
        })
      );
      if (estado.duelosGanados > 0) {
        metas.push(
          create("span", {
            className: "mj-badge mj-badge-muted",
            text: estado.duelosGanados + " duelo" + (estado.duelosGanados === 1 ? "" : "s") + " ganado" + (estado.duelosGanados === 1 ? "" : "s"),
          })
        );
      }
    } else {
      metas.push(create("span", { className: "mj-badge mj-badge-muted", text: "Partidos reales" }));
    }

    return create("button", { type: "button", className: "mj-card", onClick: onOpen }, [
      create("div", { className: "mj-card-icon vvb-card-icon", text: "VS" }),
      create("div", { className: "mj-card-content" }, [
        create("div", { className: "mj-card-title", text: "Vos vs el Bot" }),
        create("p", {
          className: "mj-card-desc",
          text: "Adiviná el resultado de partidos reales sin ver qué eligió el bot y fijate quién acierta más.",
        }),
        create("div", { className: "mj-card-meta" }, metas),
      ]),
      create("div", { className: "mj-card-arrow", text: "›" }),
    ]);
  }

  window.LPFDueloBot = {
    abrir,
    crearTarjeta,
  };
})();