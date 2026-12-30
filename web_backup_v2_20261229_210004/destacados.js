(() => {
  "use strict";

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function irAPestana(tabName, subSelector) {
    const tabBtn = document.querySelector(`.tab-btn[data-tab="${tabName}"]`);
    if (tabBtn) tabBtn.click();
    if (subSelector) {
      setTimeout(() => {
        const subBtn = document.querySelector(subSelector);
        if (subBtn) subBtn.click();
      }, 40);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function crearTarjeta({ label, valor, sub, badgeNombre, accent, onClick, ctx }) {
    const card = el("button", accent ? `dest-card dest-${accent}` : "dest-card");
    card.type = "button";
    card.append(el("span", "dest-label", label));

    const valRow = el("div", "dest-val-row");
    if (badgeNombre && ctx && typeof ctx.crearBadge === "function") {
      valRow.append(ctx.crearBadge(badgeNombre, "sm"));
    }
    valRow.append(el("strong", "dest-val", valor));
    card.append(valRow);

    if (sub) card.append(el("span", "dest-sub", sub));
    if (typeof onClick === "function") card.addEventListener("click", onClick);
    return card;
  }

  function renderTarjetas(ctx, eff) {
    const grid = document.getElementById("dest-grid");
    if (!grid) return;
    grid.replaceChildren();

    const equipos = (ctx && ctx.datos && Array.isArray(ctx.datos.equipos))
      ? ctx.datos.equipos.filter((e) => e.activo).slice().sort((a, b) => b.elo - a.elo)
      : [];
    const lider = equipos[0] || null;
    const r = eff && eff.resumen ? eff.resumen : null;

    if (lider) {
      grid.append(crearTarjeta({
        label: "Equipo #1 hoy",
        valor: lider.nombre,
        sub: "Ver tabla completa",
        badgeNombre: lider.nombre,
        accent: "celeste",
        ctx,
        onClick: () => irAPestana("ranking"),
      }));
    }

    if (r && r.racha_20) {
      grid.append(crearTarjeta({
        label: "\u00daltimos 20 partidos",
        valor: `${r.racha_20.pct.toFixed(0)}%`,
        sub: `${r.racha_20.aciertos} de ${r.racha_20.total} aciertos`,
        accent: r.racha_20.pct >= 45 ? "green" : "",
        ctx,
        onClick: () => irAPestana("modelo", '.subtab-btn[data-subtab="efectividad"]'),
      }));
    }

    if (r && r.acc_alta_conf != null) {
      grid.append(crearTarjeta({
        label: "En partidos claros",
        valor: `${r.acc_alta_conf.toFixed(1)}%`,
        sub: "Cuando un club pasa el 50%",
        accent: "green",
        ctx,
        onClick: () => irAPestana("modelo", '.subtab-btn[data-subtab="efectividad"]'),
      }));
    }

    if (r && r.acc_doble_op != null) {
      grid.append(crearTarjeta({
        label: "Doble oportunidad",
        valor: `${r.acc_doble_op.toFixed(1)}%`,
        sub: "Top 2 chances del partido",
        ctx,
        onClick: () => irAPestana("modelo", '.subtab-btn[data-subtab="efectividad"]'),
      }));
    }

    const wrap = document.getElementById("lpf-destacados-wrap");
    if (wrap && !grid.children.length) {
      grid.classList.add("hidden");
    } else if (wrap) {
      grid.classList.remove("hidden");
    }
  }

  function enlazarAcciones() {
    const bTorneo = document.getElementById("dest-btn-torneo");
    if (bTorneo) {
      bTorneo.addEventListener("click", () =>
        irAPestana("simulador", '.sim-subtab-btn[data-simtab="torneo"]')
      );
    }

    const bCruce = document.getElementById("dest-btn-cruce");
    if (bCruce) {
      bCruce.addEventListener("click", () =>
        irAPestana("simulador", '.sim-subtab-btn[data-simtab="partido"]')
      );
    }

    const bMapa = document.getElementById("dest-btn-mapa");
    if (bMapa) {
      bMapa.addEventListener("click", () => irAPestana("mapa"));
    }
  }

  async function init(ctx) {
    enlazarAcciones();
    let eff = null;
    try {
      const resp = await fetch("./efectividad.json", { cache: "no-store" });
      if (resp.ok) eff = await resp.json();
    } catch {
      eff = null;
    }
    renderTarjetas(ctx, eff);
  }

  window.LPFDestacados = { init };
})();