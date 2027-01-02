(function () {
  "use strict";

  function norm(s) {
    return (s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function hideEl(el) {
    if (!el || el.nodeType !== 1 || el.getAttribute("data-limpio") === "1") return;
    el.style.setProperty("display", "none", "important");
    el.setAttribute("data-limpio", "1");
    el.setAttribute("aria-hidden", "true");
  }

  function hasInnerMatch(el, fn) {
    for (var i = 0; i < el.children.length; i++) {
      if (fn(el.children[i])) return true;
    }
    return false;
  }

  function isEmptyBox(el) {
    if (!el || el.nodeType !== 1 || el.getAttribute("data-limpio") === "1") return false;
    if (!/^(DIV|SECTION|ASIDE|P|ARTICLE)$/.test(el.tagName)) return false;
    if (norm(el.textContent) !== "") return false;
    if (el.querySelector("input, select, button, textarea, img, svg, canvas, iframe, table, video, audio")) return false;
    var r = el.getBoundingClientRect();
    return r.height >= 12;
  }

  function limpiarBloques() {
    var all = document.querySelectorAll("div, section, article, aside, header, label, h1, h2, h3, h4, p, span, button");

    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (el.getAttribute("data-limpio") === "1" || el.closest("[data-limpio='1']")) continue;
      var t = norm(el.textContent);
      if (!t || t.length > 260) continue;

      // 1) Desglose del ensamble (Reg. Logistica / Dixon-Coles xG)
      if (t.indexOf("desglose del ensamble") !== -1) {
        if (hasInnerMatch(el, function (c) { return norm(c.textContent).indexOf("desglose del ensamble") !== -1; })) continue;
        var target = el;
        var p = el.parentElement;
        while (p && p !== document.body && !/^(SECTION|MAIN)$/.test(p.tagName)) {
          var pt = norm(p.textContent);
          if (pt.length > 420) break;
          if (/probabilidad|marcador|h2h|goles esperados|elegi dos clubes|simulador de partidos/.test(pt)) break;
          target = p;
          if (pt.indexOf("dixon-coles") !== -1 && (pt.indexOf("logistica") !== -1 || pt.indexOf("reg.") !== -1)) {
            break;
          }
          p = p.parentElement;
        }
        if (target === el) {
          var sib = el.nextElementSibling;
          var steps = 0;
          while (sib && steps < 4) {
            var st = norm(sib.textContent);
            if (/reg\.?\s*logistica|regresion logistica|dixon[\s\-]*coles/.test(st) && st.length < 140) {
              var nxt = sib.nextElementSibling;
              hideEl(sib);
              sib = nxt;
              steps++;
            } else {
              break;
            }
          }
        }
        hideEl(target);
        continue;
      }

      // 2) Tira de clasicos (SUPERCLASICO / AVELLANEDA / ROSARINO / VELEZ-CASLA)
      if (el.tagName === "BUTTON" && t === "superclasico") {
        var row = el.parentElement;
        var guard = 0;
        while (row && row !== document.body && guard < 3) {
          var btns = row.querySelectorAll("button");
          var rt = norm(row.textContent);
          if (
            btns.length >= 2 &&
            btns.length <= 6 &&
            !row.querySelector("select, input") &&
            rt.indexOf("simulador de partidos") === -1 &&
            rt.indexOf("avellaneda") !== -1 &&
            (rt.indexOf("rosarino") !== -1 || rt.indexOf("velez") !== -1 || rt.indexOf("casla") !== -1)
          ) {
            hideEl(row);
            break;
          }
          row = row.parentElement;
          guard++;
        }
        continue;
      }

      // 3) FECHA SIMULADA (oculta el bloque visual, conserva el input en el DOM)
      if (t === "fecha simulada" && /^(LABEL|SPAN|DIV|P)$/.test(el.tagName)) {
        if (hasInnerMatch(el, function (c) { return norm(c.textContent) === "fecha simulada"; })) continue;
        var fw = el.parentElement;
        var fg = 0;
        while (fw && fw !== document.body && !/^(SECTION|MAIN)$/.test(fw.tagName) && fg < 4) {
          var ft = norm(fw.textContent);
          if (ft.length > 90 || fw.querySelector("select") || ft.indexOf("simulador de partidos") !== -1) break;
          if (fw.querySelector("input")) {
            hideEl(fw);
            // Ocultar recuadro vacio inmediatamente debajo si existe
            var nx = fw.nextElementSibling;
            for (var k = 0; k < 2 && nx; k++) {
              if (isEmptyBox(nx)) hideEl(nx);
              nx = nx.nextElementSibling;
            }
            // Si el padre quedo solo con cosas ocultas/vacias, ocultarlo tambien
            if (fw.parentElement && fw.parentElement !== document.body && !/^(SECTION|MAIN)$/.test(fw.parentElement.tagName)) {
              var parentVis = false;
              var ch = fw.parentElement.children;
              for (var m = 0; m < ch.length; m++) {
                if (ch[m].getAttribute("data-limpio") !== "1" && !isEmptyBox(ch[m]) && norm(ch[m].textContent) !== "") {
                  parentVis = true;
                  break;
                }
              }
              if (!parentVis && fw.parentElement.textContent.trim().length <= 40) {
                hideEl(fw.parentElement);
              }
            }
            break;
          }
          fw = fw.parentElement;
          fg++;
        }
        continue;
      }

      // 4) Tarjeta LOCAL, EMPATE O VISITANTE (Efectividad)
      if (t === "local, empate o visitante") {
        if (hasInnerMatch(el, function (c) { return norm(c.textContent) === "local, empate o visitante"; })) continue;
        var card = el.parentElement;
        var cg = 0;
        while (card && card !== document.body && !/^(SECTION|MAIN)$/.test(card.tagName) && cg < 4) {
          var ct = norm(card.textContent);
          if (ct.length > 650) break;
          if (ct.indexOf("paso ") !== -1 && ct.indexOf("cuando lo eligio") !== -1) {
            hideEl(card);
            break;
          }
          card = card.parentElement;
          cg++;
        }
        continue;
      }

      // 5) Recuadro vacio justo arriba de SIMULADOR DE PARTIDOS
      if (t === "simulador de partidos" && /^(H1|H2|H3|H4|DIV)$/.test(el.tagName)) {
        if (hasInnerMatch(el, function (c) { return norm(c.textContent) === "simulador de partidos"; })) continue;
        var hdr = el.parentElement && norm(el.parentElement.textContent).length < 220 ? el.parentElement : el;
        var pv = hdr.previousElementSibling;
        for (var q = 0; q < 2 && pv; q++) {
          if (isEmptyBox(pv)) hideEl(pv);
          pv = pv.previousElementSibling;
        }
      }
    }
  }

  var queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    setTimeout(function () {
      queued = false;
      limpiarBloques();
    }, 60);
  }

  function init() {
    limpiarBloques();
    var obs = new MutationObserver(schedule);
    obs.observe(document.body, { childList: true, subtree: true, characterData: true });
    setTimeout(limpiarBloques, 400);
    setTimeout(limpiarBloques, 1200);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();