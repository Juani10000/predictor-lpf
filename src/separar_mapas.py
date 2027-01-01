from __future__ import annotations

from pathlib import Path
import re
import shutil
import subprocess
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

WEB = Path("web")
P_HTML = WEB / "index.html"
P_JS = WEB / "mapa_tiros.js"
P_CSS = WEB / "mapa_tiros.css"

TARGETS = (P_HTML, P_JS, P_CSS)
for p in TARGETS:
    if not p.exists():
        raise SystemExit(f"[ABORT] No existe {p}")

# Respaldo unico previo
for p in TARGETS:
    bak = p.with_name(p.name + ".bak_pre_submapas")
    if not bak.exists():
        shutil.copy2(p, bak)
        print(f"[BAK] {bak}")

def restaurar():
    for p in TARGETS:
        bak = p.with_name(p.name + ".bak_pre_submapas")
        if bak.exists():
            shutil.copy2(bak, p)

def sub_once(txt: str, pat: str, repl: str, label: str, flags: int = 0) -> str:
    out, n = re.subn(pat, repl, txt, count=1, flags=flags)
    if n != 1:
        raise RuntimeError(f"Patron '{label}' coincidio {n} veces (esperaba 1)")
    return out

try:
    # ---------------------------------------------------------
    # 1) web/index.html: subpestañas + dos subpaneles en #panel-mapa
    # ---------------------------------------------------------
    html = P_HTML.read_text(encoding="utf-8").replace("\r\n", "\n")
    if 'id="mapapanel-tiros"' in html:
        print("[INFO] index.html ya tiene las subsecciones de Mapa")
    else:
        m = re.search(
            r'(<section id="panel-mapa" class="tab-panel" role="tabpanel">\n)(.*?)(\n    </section>)',
            html,
            flags=re.DOTALL,
        )
        if not m:
            raise RuntimeError("No encontre <section id=\"panel-mapa\"> en index.html")
        inner = m.group(2)
        if 'id="mapa-svg-wrap"' not in inner or 'id="btn-mapa-zoom"' not in inner:
            raise RuntimeError("El contenido de #panel-mapa no coincide con lo esperado")

        indented = "\n".join(("  " + l if l.strip() else l) for l in inner.splitlines())
        nuevo_panel = (
            m.group(1)
            + '      <div class="mapa-subtabs" role="tablist" aria-label="Tipos de mapa">\n'
            + '        <button type="button" class="mapa-subtab-btn active" role="tab" aria-selected="true" data-mapatab="ataque">Ataque y defensa</button>\n'
            + '        <button type="button" class="mapa-subtab-btn" role="tab" aria-selected="false" data-mapatab="tiros">Mapa de tiros</button>\n'
            + '      </div>\n\n'
            + '      <div id="mapapanel-ataque" class="mapa-subtab-panel active" role="tabpanel">\n'
            + indented + '\n'
            + '      </div>\n\n'
            + '      <div id="mapapanel-tiros" class="mapa-subtab-panel" role="tabpanel">\n'
            + '        <div class="mt-empty">Tocá "Mapa de tiros" para cargar los remates.</div>\n'
            + '      </div>'
            + m.group(3)
        )
        html = html[:m.start()] + nuevo_panel + html[m.end():]

    html = re.sub(r'(mapa_tiros\.css)(\?v=[^"]*)?', r'\1?v=mt4_20270101', html)
    html = re.sub(r'(mapa_tiros\.js)(\?v=[^"]*)?', r'\1?v=mt4_20270101', html)
    P_HTML.write_text(html, encoding="utf-8", newline="\n")
    print("[OK] web/index.html actualizado")

    # ---------------------------------------------------------
    # 2) web/mapa_tiros.js: modo embebido dentro de #mapapanel-tiros (sin FAB)
    # ---------------------------------------------------------
    js = P_JS.read_text(encoding="utf-8").replace("\r\n", "\n")
    if "function ensureInline()" in js:
        print("[INFO] mapa_tiros.js ya esta en modo subseccion embebida")
    else:
        js = sub_once(
            js,
            r'var reSrch = st\.overlayEl\.querySelector\("#mt-search"\);',
            'var rootEl = getRootEl();\n        var reSrch = rootEl ? rootEl.querySelector("#mt-search") : null;',
            "reSrch",
        )
        js = sub_once(
            js,
            r'  function render\(\) \{\n    if \(!st\.overlayEl\) return;\n    var body = st\.overlayEl\.querySelector\("#mt-body"\);\n    var sub = st\.overlayEl\.querySelector\("#mt-sub"\);\n    st\.overlayEl\.querySelectorAll\("\.mt-tab"\)\.forEach\(function \(b\) \{',
            '''  function getRootEl() {
    return st.inlineEl || st.overlayEl;
  }

  function render() {
    var root = getRootEl();
    if (!root) return;
    var body = root.querySelector("#mt-body");
    var sub = root.querySelector("#mt-sub");
    if (!body) return;
    root.querySelectorAll(".mt-tab").forEach(function (b) {''',
            "render_root",
        )
        js = sub_once(
            js,
            r'  function open\(\) \{\n    var ov = ensureOverlay\(\);\n    ov\.classList\.remove\("hidden"\);\n    document\.body\.style\.overflow = "hidden";\n    if \(st\.fabEl\) st\.fabEl\.classList\.add\("is-hidden"\);\n    if \(!st\.data\) loadData\(\);\n    else render\(\);\n  \}',
            '''  function ensureInline() {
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
  }''',
            "open_inline",
        )
        js = sub_once(
            js,
            r'  function boot\(\) \{\n    var btn = document\.createElement\("button"\);',
            '''  function boot() {
    var inlineHost = document.getElementById("mapapanel-tiros");
    if (inlineHost) {
      initMapaSubtabs();
      if (inlineHost.classList.contains("active")) {
        ensureInline();
        if (!st.data) loadData();
      }
      return;
    }
    var btn = document.createElement("button");''',
            "boot_inline",
        )
        P_JS.write_text(js, encoding="utf-8", newline="\n")
        print("[OK] web/mapa_tiros.js actualizado (sin boton flotante)")

    # ---------------------------------------------------------
    # 3) web/mapa_tiros.css: estilos de subpestañas y layout mobile
    # ---------------------------------------------------------
    css = P_CSS.read_text(encoding="utf-8").replace("\r\n", "\n")
    marker = "/* === SUBSECCIONES DENTRO DE MAPA"
    if marker in css:
        print("[INFO] mapa_tiros.css ya tiene los estilos de subsecciones")
    else:
        extra = '''

/* === SUBSECCIONES DENTRO DE MAPA (reemplaza boton flotante) === */
#panel-mapa .mapa-subtabs {
  order: 0;
  display: flex !important;
  flex-direction: row !important;
  flex-wrap: nowrap !important;
  gap: 5px !important;
  padding: 5px !important;
  margin-bottom: 4px !important;
  background: var(--v2-ink-box, rgba(9, 24, 18, 0.9)) !important;
  border: 1px solid var(--v2-border, rgba(255, 255, 255, 0.14)) !important;
  border-radius: 3px !important;
  overflow-x: auto !important;
  scrollbar-width: none;
}

#panel-mapa .mapa-subtabs::-webkit-scrollbar {
  display: none;
}

#panel-mapa .mapa-subtab-btn {
  flex: 1 1 50% !important;
  min-height: 42px !important;
  padding: 8px 12px !important;
  border-radius: 0 !important;
  border: none !important;
  background: transparent !important;
  color: rgba(245, 247, 242, 0.78) !important;
  font-family: var(--v2-font-display, inherit) !important;
  font-size: 1rem !important;
  font-weight: 800 !important;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  white-space: nowrap !important;
  cursor: pointer !important;
  text-align: center;
  transition: background 0.16s ease, color 0.16s ease;
}

#panel-mapa .mapa-subtab-btn.active {
  background: var(--v5-celeste, #75b2e6) !important;
  color: #071a13 !important;
  clip-path: polygon(6px 0, 100% 0, calc(100% - 6px) 100%, 0 100%);
}

html[data-theme="claro"] #panel-mapa .mapa-subtabs {
  background: #e2e8f0 !important;
  border-color: #cbd5e1 !important;
}

html[data-theme="claro"] #panel-mapa .mapa-subtab-btn {
  color: #10243e !important;
}

html[data-theme="claro"] #panel-mapa .mapa-subtab-btn.active {
  background: #e6a117 !important;
  color: #10243e !important;
}

#panel-mapa .mapa-subtab-panel {
  order: 1;
  display: none !important;
  min-width: 0;
}

#panel-mapa .mapa-subtab-panel.active {
  display: flex !important;
  flex-direction: column;
  gap: 12px;
  animation: fadeIn 0.2s ease;
}

.mt-inline {
  width: 100%;
  background: #10201a;
  border: 1.5px solid rgba(251, 191, 36, 0.45);
  border-radius: 14px;
  color: #eaf2f8;
  overflow: hidden;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
}

.mt-inline .mt-body {
  max-height: none !important;
  overflow: visible !important;
}

.mt-inline .mt-tabs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.mt-inline .mt-tab {
  min-height: 42px;
  text-align: center;
}

@media (max-width: 820px) {
  #panel-mapa .mapa-subtab-btn {
    font-size: 0.92rem !important;
    padding: 8px 8px !important;
  }

  .mt-inline .mt-head {
    padding: 12px 14px;
  }

  .mt-inline .mt-title {
    font-size: 16px;
  }

  .mt-inline .mt-controls {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .mt-inline .mt-input,
  .mt-inline .mt-select {
    flex: 1 1 auto;
    width: 100%;
    min-height: 42px;
    font-size: 16px;
    box-sizing: border-box;
  }

  .mt-inline .mt-pill {
    min-height: 36px;
    padding: 6px 11px;
    font-size: 12.5px;
  }

  .mt-inline .mt-kpis {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
  }

  .mt-inline .mt-kpi-val {
    font-size: 16px;
  }

  .mt-inline .mt-card {
    padding: 10px;
  }

  .mt-inline .mt-card-title {
    font-size: 12px;
    gap: 6px;
  }
}

@media (max-width: 390px) {
  .mt-inline .mt-kpis {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
'''
        P_CSS.write_text(css.rstrip() + extra, encoding="utf-8", newline="\n")
        print("[OK] web/mapa_tiros.css actualizado")

    # Chequeo rapido de sintaxis JS si Node esta instalado
    if shutil.which("node"):
        res = subprocess.run(["node", "--check", str(P_JS)], capture_output=True, text=True)
        if res.returncode != 0:
            raise RuntimeError(f"Error de sintaxis en mapa_tiros.js:\n{res.stderr}")
        print("[OK] node --check web/mapa_tiros.js sin errores")

except Exception as exc:
    restaurar()
    raise SystemExit(f"[ABORT] {exc}\nArchivos restaurados desde .bak_pre_submapas.")