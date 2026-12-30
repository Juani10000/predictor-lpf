/* === MINIJUEGO: EL IMPOSTOR (autonomo + enganche al hub de Juegos) === */
(function () {
  "use strict";

  var BEST_KEY = "esporahi_impostor_best_v1";
  var MODE_KEY = "esporahi_impostor_total_v1";
  var DATA_URL = "./impostor_data.json?v=imp1";

  var REGLAS = [
    {
      key: "copa_argentina",
      tagLabel: "Copa Arg.",
      invertir: true,
      normal: "Tres ganaron la Copa Argentina. ¿Cual no?",
      inversa: "Tres nunca ganaron la Copa Argentina. ¿Cual si?",
      detalle: "Titulos oficiales de Copa Argentina (base hasta 2024).",
      okTxt: "gano la Copa Argentina",
      noTxt: "nunca gano la Copa Argentina",
      chipTrue: "La gano",
      chipFalse: "Sin titulo"
    },
    {
      key: "liga_prof",
      tagLabel: "Liga Prof.",
      invertir: true,
      normal: "Tres fueron campeones de Liga (prof.). ¿Cual no?",
      inversa: "Tres nunca ganaron una Liga (prof.). ¿Cual si?",
      detalle: "Solo Primera Division desde 1931 (sin copas nacionales).",
      okTxt: "gano al menos una Liga profesional",
      noTxt: "nunca gano una Liga profesional",
      chipTrue: "Campeon",
      chipFalse: "Nunca gano"
    },
    {
      key: "final_int_o_ca",
      tagLabel: "Finales",
      invertir: true,
      normal: "Tres jugaron una final int. o de Copa Arg. ¿Cual no?",
      inversa: "Tres nunca jugaron final int. ni Copa Arg. ¿Cual si?",
      detalle: "Vale ganada o perdida (base hasta 2024).",
      okTxt: "jugo una final internacional o de Copa Argentina",
      noTxt: "no registra finales internacionales ni de Copa Argentina",
      chipTrue: "Finalista",
      chipFalse: "Sin final"
    },
    {
      key: "jugo_libertadores",
      tagLabel: "Libertadores",
      invertir: true,
      normal: "Tres jugaron la Copa Libertadores. ¿Cual no?",
      inversa: "Tres nunca jugaron la Copa Libertadores. ¿Cual si?",
      detalle: "Incluye fase previa o grupos (base hasta 2024).",
      okTxt: "jugo la Copa Libertadores",
      noTxt: "nunca jugo la Copa Libertadores",
      chipTrue: "La jugo",
      chipFalse: "Nunca jugo"
    },
    {
      key: "campeon_siglo_xxi",
      tagLabel: "Siglo XXI",
      invertir: true,
      normal: "Tres salieron campeones en el siglo XXI. ¿Cual no?",
      inversa: "Tres no salieron campeones en el siglo XXI. ¿Cual si?",
      detalle: "Primera Division o copas oficiales desde el 2000 (hasta 2024).",
      okTxt: "salio campeon en el siglo XXI",
      noTxt: "no salio campeon en el siglo XXI",
      chipTrue: "Campeon XXI",
      chipFalse: "Sin vuelta XXI"
    },
    {
      key: "apodo_animal",
      tagLabel: "Apodo Animal",
      invertir: false,
      normal: "Tres tienen un animal en su apodo. ¿Cual no?",
      detalle: "Apodo clasico e historico del club.",
      okTxt: "tiene un animal en su apodo",
      noTxt: "no tiene un animal en su apodo",
      chipTrue: "Animal",
      chipFalse: "No es animal"
    },
    {
      key: "apodo_humano_oficio",
      tagLabel: "Apodo / Oficio",
      invertir: false,
      normal: "Tres tienen apodo de oficio o figura humana. ¿Cual no?",
      detalle: "Ej.: Ferroviario, Pirata, Cervecero, Sabalero, Pincha.",
      okTxt: "tiene apodo de oficio o figura humana",
      noTxt: "no tiene apodo de oficio o figura humana",
      chipTrue: "Oficio/Figura",
      chipFalse: "Otro apodo"
    },
    {
      key: "inferiores_campeon_mundo",
      tagLabel: "Inferiores CM",
      invertir: false,
      normal: "Tres formaron a un campeon del mundo. ¿Cual no?",
      detalle: "Inferiores con la Seleccion Argentina (1978, 1986 o 2022).",
      okTxt: "formo a un campeon del mundo",
      noTxt: "no registra campeones del mundo de sus inferiores",
      chipTrue: "Formo CM",
      chipFalse: "Sin CM"
    }
  ];

  var state = {
    data: null,
    ronda: null,
    streak: 0,
    best: parseInt(localStorage.getItem(BEST_KEY) || "0", 10) || 0,
    total: parseInt(localStorage.getItem(MODE_KEY) || "4", 10) === 5 ? 5 : 4,
    lastCat: null,
    answered: false,
    crestUid: 0
  };

  function mezclar(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = a[i];
      a[i] = a[j];
      a[j] = tmp;
    }
    return a;
  }

  function generarRonda() {
    if (!state.data || !state.data.clubes) return null;
    var necesitan = state.total - 1;
    var clubes = state.data.clubes;
    var cands = [];

    REGLAS.forEach(function (regla) {
      var trues = clubes.filter(function (c) { return c.tags && c.tags[regla.key] === true; });
      var falses = clubes.filter(function (c) { return c.tags && c.tags[regla.key] === false; });

      if (trues.length >= necesitan && falses.length >= 1) {
        cands.push({ tipo: "tag", catId: regla.key, regla: regla, invertida: false, comunes: trues, impostores: falses });
      }
      if (regla.invertir && falses.length >= necesitan && trues.length >= 1) {
        cands.push({ tipo: "tag", catId: regla.key, regla: regla, invertida: true, comunes: falses, impostores: trues });
      }
    });

    (state.data.leyendas || []).forEach(function (ley) {
      var set = {};
      (ley.clubes || []).forEach(function (n) { set[n] = true; });
      var si = clubes.filter(function (c) { return !!set[c.id]; });
      var no = clubes.filter(function (c) { return !set[c.id]; });
      if (si.length >= necesitan && no.length >= 1) {
        cands.push({ tipo: "leyenda", catId: "leyenda:" + ley.nombre, ley: ley, invertida: false, comunes: si, impostores: no });
      }
    });

    if (!cands.length) return null;

    var sinRep = cands.filter(function (x) { return x.catId !== state.lastCat; });
    var pool = sinRep.length ? sinRep : cands;
    var quiereInv = Math.random() < 0.35;
    var filt = pool.filter(function (x) { return x.invertida === quiereInv; });
    var elegido = mezclar(filt.length ? filt : pool)[0];

    var comunes = mezclar(elegido.comunes).slice(0, necesitan);
    var impostor = mezclar(elegido.impostores)[0];
    var opciones = mezclar(comunes.concat([impostor]));
    state.lastCat = elegido.catId;

    var palabra = necesitan === 3 ? "Tres" : "Cuatro";

    if (elegido.tipo === "leyenda") {
      var verbo = elegido.ley.rol === "DT" ? "dirigio" : "jugo";
      return {
        tagLabel: elegido.ley.rol === "DT" ? "DT en comun" : "Jugador",
        invertida: false,
        consigna: palabra + " clubes donde " + verbo + " " + elegido.ley.nombre + ". ¿Cual no?",
        detalle: elegido.ley.rol + " · paso confirmado en el futbol argentino.",
        opciones: opciones,
        impostorId: impostor.id,
        explicacion: impostor.id + " es el impostor: " + elegido.ley.nombre + " no " + verbo + " ahi.",
        chipFor: function (c) {
          return c.id === impostor.id ? "No " + verbo : "Si " + verbo;
        }
      };
    }

    var r = elegido.regla;
    var cons = (elegido.invertida ? r.inversa : r.normal).replace(/^Tres\b/, palabra);
    var motivo = elegido.invertida ? r.okTxt : r.noTxt;
    var notaImp = impostor.notas && impostor.notas[r.key] ? " (" + impostor.notas[r.key] + ")" : "";

    return {
      tagLabel: r.tagLabel,
      invertida: elegido.invertida,
      consigna: cons,
      detalle: r.detalle || "",
      opciones: opciones,
      impostorId: impostor.id,
      explicacion: impostor.id + " es el impostor: " + motivo + notaImp + ".",
      chipFor: function (c) {
        var val = c.tags ? c.tags[r.key] : null;
        if (c.notas && c.notas[r.key]) return c.notas[r.key];
        return val ? r.chipTrue : r.chipFalse;
      }
    };
  }

  function makeCrestSvg(club) {
    state.crestUid++;
    var cid = "impClip_" + state.crestUid;
    var abbr = club.abbr || club.id.slice(0, 3).toUpperCase();
    var fs = abbr.length >= 4 ? 11.5 : 14;
    return (
      '<svg class="imp-crest" viewBox="0 0 40 46" aria-hidden="true">' +
      '<defs><clipPath id="' + cid + '"><path d="M20 2L37 8v16c0 10.5-7 17.5-17 20C10 41.5 3 34.5 3 24V8L20 2z"/></clipPath></defs>' +
      '<g clip-path="url(#' + cid + ')">' +
        '<rect width="40" height="46" fill="' + (club.c1 || "#0b2c6b") + '"/>' +
        '<polygon points="40,0 40,46 0,46" fill="' + (club.c2 || "#f4b942") + '"/>' +
      '</g>' +
      '<path d="M20 2L37 8v16c0 10.5-7 17.5-17 20C10 41.5 3 34.5 3 24V8L20 2z" fill="none" stroke="rgba(255,255,255,0.72)" stroke-width="1.8"/>' +
      '<text x="20" y="27" text-anchor="middle" fill="#ffffff" stroke="rgba(0,0,0,0.82)" stroke-width="3.2" paint-order="stroke" font-size="' + fs + '" font-weight="900" font-family="Big Shoulders Display, sans-serif">' + abbr + '</text>' +
      '</svg>'
    );
  }

  function buildOverlay() {
    var existing = document.getElementById("imp-overlay");
    if (existing) return existing;

    var ov = document.createElement("div");
    ov.id = "imp-overlay";
    ov.className = "imp-overlay hidden";
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    ov.setAttribute("aria-label", "Minijuego El Impostor");

    ov.innerHTML =
      '<div class="imp-shell">' +
        '<div class="imp-head">' +
          '<div class="imp-head-left">' +
            '<span class="imp-kicker">Trivia LPF · Es por ahi</span>' +
            '<h2 class="imp-title">El Impostor</h2>' +
          '</div>' +
          '<button type="button" class="imp-close" id="imp-close-btn">Cerrar</button>' +
        '</div>' +
        '<div class="imp-body" id="imp-body"></div>' +
      '</div>';

    document.body.appendChild(ov);
    ov.querySelector("#imp-close-btn").addEventListener("click", closeImpostor);

    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && !ov.classList.contains("hidden")) closeImpostor();
    });

    return ov;
  }

  function renderRonda() {
    var body = document.getElementById("imp-body");
    if (!body) return;

    if (!state.data) {
      body.innerHTML = '<div class="imp-prompt-card"><p class="imp-consigna">Cargando clubes...</p></div>';
      return;
    }

    var r = state.ronda;
    if (!r) {
      body.innerHTML = '<div class="imp-prompt-card"><p class="imp-consigna">Sin rondas disponibles.</p></div>';
      return;
    }

    body.innerHTML =
      '<div class="imp-topbar">' +
        '<div class="imp-stats">' +
          '<span class="imp-stat">Racha <strong id="imp-streak">' + state.streak + '</strong></span>' +
          '<span class="imp-stat">Record <strong id="imp-best">' + state.best + '</strong></span>' +
        '</div>' +
        '<div class="imp-mode-switch" role="group" aria-label="Cantidad de clubes">' +
          '<button type="button" class="imp-mode-btn' + (state.total === 4 ? " active" : "") + '" data-imp-tot="4">4 clubes</button>' +
          '<button type="button" class="imp-mode-btn' + (state.total === 5 ? " active" : "") + '" data-imp-tot="5">5 clubes</button>' +
        '</div>' +
      '</div>' +
      '<div class="imp-prompt-card' + (r.invertida ? " is-reverse" : "") + '">' +
        '<div class="imp-badges">' +
          (r.invertida ? '<span class="imp-badge is-rev">Al reves</span>' : "") +
          '<span class="imp-badge">' + r.tagLabel + '</span>' +
        '</div>' +
        '<p class="imp-consigna">' + r.consigna + '</p>' +
        (r.detalle ? '<p class="imp-detalle">' + r.detalle + '</p>' : "") +
      '</div>' +
      '<div class="imp-grid' + (state.total === 5 ? " is-5" : "") + '" id="imp-grid"></div>' +
      '<div id="imp-fb-slot"></div>' +
      '<p class="imp-footnote">Datos historicos base hasta 2024 (titulos/copas).</p>';

    body.querySelectorAll(".imp-mode-btn").forEach(function (mb) {
      mb.addEventListener("click", function () {
        var next = parseInt(mb.getAttribute("data-imp-tot"), 10) === 5 ? 5 : 4;
        if (next === state.total) return;
        state.total = next;
        try { localStorage.setItem(MODE_KEY, String(next)); } catch (e) {}
        nextRonda();
      });
    });

    var grid = body.querySelector("#imp-grid");
    r.opciones.forEach(function (club) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "imp-club-btn";
      btn.setAttribute("data-club-id", club.id);
      btn.innerHTML = makeCrestSvg(club) + '<span class="imp-club-name">' + club.id + '</span>';
      btn.addEventListener("click", function () { onPick(club.id); });
      grid.appendChild(btn);
    });
  }

  function onPick(pickedId) {
    if (state.answered || !state.ronda) return;
    state.answered = true;

    var r = state.ronda;
    var ok = pickedId === r.impostorId;
    if (ok) {
      state.streak++;
      if (state.streak > state.best) {
        state.best = state.streak;
        try { localStorage.setItem(BEST_KEY, String(state.best)); } catch (e) {}
      }
    } else {
      state.streak = 0;
    }

    var stEl = document.getElementById("imp-streak");
    var beEl = document.getElementById("imp-best");
    if (stEl) stEl.textContent = String(state.streak);
    if (beEl) beEl.textContent = String(state.best);

    document.querySelectorAll("#imp-grid .imp-club-btn").forEach(function (b) {
      b.disabled = true;
      var cid = b.getAttribute("data-club-id");
      var clubObj = r.opciones.filter(function (c) { return c.id === cid; })[0];

      if (cid === pickedId && ok) {
        b.classList.add("is-correct");
      } else if (cid === pickedId && !ok) {
        b.classList.add("is-wrong");
      } else if (cid === r.impostorId && !ok) {
        b.classList.add("is-reveal-ok");
      } else {
        b.classList.add("is-dim");
      }

      if (clubObj) {
        var note = document.createElement("span");
        note.className = "imp-club-note";
        note.textContent = r.chipFor(clubObj);
        b.appendChild(note);
      }
    });

    var slot = document.getElementById("imp-fb-slot");
    if (slot) {
      slot.innerHTML =
        '<div class="imp-feedback ' + (ok ? "is-win" : "is-lose") + '">' +
          '<p class="imp-fb-title">' + (ok ? "Impostor detectado" : "Le erraste") + '</p>' +
          '<p class="imp-fb-text">' + r.explicacion + '</p>' +
          '<button type="button" class="imp-next-btn" id="imp-next-btn">Siguiente ronda</button>' +
        '</div>';
      slot.querySelector("#imp-next-btn").addEventListener("click", nextRonda);
    }
  }

  function nextRonda() {
    state.answered = false;
    state.ronda = generarRonda();
    renderRonda();
  }

  function loadDataAndStart() {
    if (state.data) {
      nextRonda();
      return;
    }
    var body = document.getElementById("imp-body");
    if (body) body.innerHTML = '<div class="imp-prompt-card"><p class="imp-consigna">Cargando clubes...</p></div>';

    fetch(DATA_URL, { cache: "no-store" })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (json) {
        state.data = json;
        nextRonda();
      })
      .catch(function () {
        if (body) {
          body.innerHTML =
            '<div class="imp-prompt-card is-reverse">' +
              '<p class="imp-consigna">No se pudo cargar impostor_data.json</p>' +
              '<p class="imp-detalle">Abrilo desde http://localhost:8000 o GitHub Pages.</p>' +
            '</div>';
        }
      });
  }

  function openImpostor() {
    var ov = buildOverlay();
    ov.classList.remove("hidden");
    document.body.style.overflow = "hidden";
    loadDataAndStart();
  }

  function closeImpostor() {
    var ov = document.getElementById("imp-overlay");
    if (!ov) return;
    ov.classList.add("hidden");
    var mjOv = document.getElementById("mj-overlay");
    var mjOpen = mjOv && !mjOv.classList.contains("hidden") && getComputedStyle(mjOv).display !== "none";
    if (!mjOpen) document.body.style.overflow = "";
  }

  function injectHubCard() {
    var mjOv = document.getElementById("mj-overlay");
    if (!mjOv || mjOv.querySelector("[data-imp-launcher]")) return;

    var sampleCard = mjOv.querySelector(".mj-card");
    if (sampleCard && sampleCard.parentElement) {
      var card = document.createElement("button");
      card.type = "button";
      card.className = "mj-card";
      card.setAttribute("data-imp-launcher", "1");
      card.innerHTML =
        '<div class="mj-card-icon">' +
          '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
            '<circle cx="12" cy="8" r="4"/><path d="M5 20a7 7 0 0 1 14 0"/><path d="M18 4l3 3m0-3l-3 3"/>' +
          '</svg>' +
        '</div>' +
        '<div class="mj-card-body">' +
          '<div class="mj-card-title">El Impostor</div>' +
          '<div class="mj-card-desc">Descubri que club no encaja: copas, apodos, leyendas y modo al reves.</div>' +
        '</div>';
      card.addEventListener("click", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        openImpostor();
      });
      sampleCard.parentElement.appendChild(card);
      return;
    }

    var panel = mjOv.querySelector(".mj-panel, .mj-shell") || mjOv;
    var fb = document.createElement("button");
    fb.type = "button";
    fb.className = "imp-hub-fallback";
    fb.setAttribute("data-imp-launcher", "1");
    fb.textContent = "Jugar: El Impostor";
    fb.addEventListener("click", openImpostor);
    panel.appendChild(fb);
  }

  window.abrirImpostor = openImpostor;

  function boot() {
    document.addEventListener("click", function (ev) {
      if (ev.target.closest && ev.target.closest("[data-open-impostor]")) {
        ev.preventDefault();
        openImpostor();
        return;
      }
      if (ev.target.closest && ev.target.closest('[data-open-minijuegos], .v2-nav-juegos')) {
        setTimeout(injectHubCard, 60);
        setTimeout(injectHubCard, 250);
      }
    });

    if ("MutationObserver" in window) {
      new MutationObserver(function () {
        var mjOv = document.getElementById("mj-overlay");
        if (mjOv) injectHubCard();
      }).observe(document.body, { childList: true, subtree: true });
    }
    injectHubCard();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
