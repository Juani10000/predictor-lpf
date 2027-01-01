from __future__ import annotations

import json
from pathlib import Path
import re
import shutil
import subprocess
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

RAIZ = Path.cwd()
WEB = RAIZ / "web"
P_HTML = WEB / "index.html"
P_CSS = WEB / "sim_vivo.css"
P_JS = WEB / "sim_vivo.js"
P_MT_JS = WEB / "mapa_tiros.js"
P_DW = WEB / "datos_web.json"

if not P_HTML.exists():
    raise SystemExit("[ABORT] No existe web/index.html")

bak_html = P_HTML.with_name(P_HTML.name + ".bak_pre_simvivo")
if not bak_html.exists():
    shutil.copy2(P_HTML, bak_html)
    print(f"[BAK] {bak_html}")

# ---------------------------------------------------------
# 1) Detectar indices reales de decodeShot en mapa_tiros.js
# ---------------------------------------------------------
shot_idx: dict[str, object] = {}
if P_MT_JS.exists():
    mt_txt = P_MT_JS.read_text(encoding="utf-8", errors="replace")
    m_fn = re.search(r"function\s+decodeShot\s*\([^)]*\)\s*\{(.*?)\n\s*\}", mt_txt, flags=re.DOTALL)
    if m_fn:
        body = m_fn.group(1)
        for field in ("side", "min", "x", "y", "xg", "xgot", "inBox", "onTgt"):
            m_f = re.search(rf"\b{field}\s*:\s*(?:Boolean\(|Number\(|!!)?\s*raw\[(\d+)\]", body)
            if m_f:
                shot_idx[field] = int(m_f.group(1))
        for field, pat in (
            ("ev", r"meta\.([a-zA-Z0-9_]+)\[raw\[(\d+)\]\]"),
            ("player", r"player\s*:\s*meta\.([a-zA-Z0-9_]+)\[raw\[(\d+)\]\]"),
            ("ev_line", r"evRaw\s*=\s*meta\.([a-zA-Z0-9_]+)\[raw\[(\d+)\]\]"),
            ("ev_order", r"(?:ev_order|evOrder|eventos)\[raw\[(\d+)\]\]"),
        ):
            m_m = re.search(pat, body)
            if m_m:
                if field == "player":
                    shot_idx["player_idx"] = int(m_m.group(2))
                    shot_idx["player_key"] = m_m.group(1)
                elif field == "ev_line":
                    shot_idx["ev_idx"] = int(m_m.group(2))
                    shot_idx["ev_key"] = m_m.group(1)
                elif field == "ev_order":
                    shot_idx["ev_idx"] = int(m_m.group(1))
        # Capturar jugador si vino via variable local (var jug = meta.xxx[raw[N]])
        if "player_idx" not in shot_idx:
            m_pl = re.search(r"meta\.(players|jugadores|jug)\[raw\[(\d+)\]\]", body, flags=re.IGNORECASE)
            if m_pl:
                shot_idx["player_key"] = m_pl.group(1)
                shot_idx["player_idx"] = int(m_pl.group(2))
        if "xg" not in shot_idx:
            m_xg = re.search(r"xg\s*:\s*[^,\n]*raw\[(\d+)\]", body, flags=re.IGNORECASE)
            if m_xg:
                shot_idx["xg"] = int(m_xg.group(1))
        if "ev_idx" not in shot_idx:
            m_ev = re.search(r"ev\s*:\s*[^,\n]*raw\[(\d+)\]", body, flags=re.IGNORECASE)
            if m_ev:
                shot_idx["ev_idx"] = int(m_ev.group(1))
print(f"[INFO] Mapa de campos decodeShot detectado: {shot_idx}")

# ---------------------------------------------------------
# 2) Detectar clave de equipos en datos_web.json (si existe)
# ---------------------------------------------------------
dw_hint = ""
if P_DW.exists():
    try:
        dw = json.loads(P_DW.read_text(encoding="utf-8"))
        if isinstance(dw, dict):
            for k in ("equipos", "clubes", "ranking", "teams", "tabla", "fuerzas", "stats_equipos"):
                if isinstance(dw.get(k), (list, dict)) and len(dw[k]) >= 10:
                    dw_hint = k
                    break
            if not dw_hint:
                for k, v in dw.items():
                    if isinstance(v, list) and len(v) >= 16 and isinstance(v[0], dict):
                        dw_hint = k
                        break
    except Exception:
        pass
print(f"[INFO] Clave de equipos en datos_web.json: '{dw_hint or 'auto'}'")

# ---------------------------------------------------------
# 3) web/sim_vivo.css
# ---------------------------------------------------------
CSS_CODE = r'''/* === SIMULADOR EN VIVO 2D (estilo FM / PC Futbol) === */
.sv-launch-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 15px;
  margin: 12px 0;
  border-radius: 12px;
  border: 1.5px solid rgba(251, 191, 36, 0.55);
  background: linear-gradient(135deg, rgba(16, 40, 28, 0.96), rgba(9, 25, 18, 0.98));
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.34);
  flex-wrap: wrap;
}

.sv-launch-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 190px;
  flex: 1 1 220px;
}

.sv-launch-title {
  font-size: 14.5px;
  font-weight: 900;
  letter-spacing: 0.02em;
  color: #fef3c7;
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.sv-launch-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #22c55e;
  box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.28);
  animation: svPulse 1.6s infinite ease-in-out;
}

@keyframes svPulse {
  0%, 100% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.22); opacity: 0.65; }
}

.sv-launch-sub {
  font-size: 12px;
  color: #b7d2c3;
}

.sv-launch-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 42px;
  padding: 9px 18px;
  border-radius: 9px;
  border: none;
  background: linear-gradient(135deg, #fbbf24, #f59e0b);
  color: #0b1b14;
  font-family: inherit;
  font-size: 13.5px;
  font-weight: 900;
  letter-spacing: 0.03em;
  text-transform: uppercase;
  cursor: pointer;
  box-shadow: 0 6px 18px rgba(245, 158, 11, 0.32);
  transition: transform 0.14s ease, filter 0.14s ease;
  white-space: nowrap;
}

.sv-launch-btn:hover { transform: translateY(-1px); filter: brightness(1.06); }
.sv-launch-btn:active { transform: translateY(0); }

html[data-theme="claro"] .sv-launch-bar {
  background: linear-gradient(135deg, #f8fafc, #e6f0ea);
  border-color: #d97706;
  box-shadow: 0 6px 18px rgba(15, 23, 42, 0.12);
}
html[data-theme="claro"] .sv-launch-title { color: #10243e; }
html[data-theme="claro"] .sv-launch-sub { color: #334155; }

/* Overlay modal */
.sv-overlay {
  position: fixed;
  inset: 0;
  z-index: 10050;
  background: rgba(4, 10, 8, 0.9);
  backdrop-filter: blur(6px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 10px;
}

.sv-overlay.hidden { display: none !important; }

.sv-modal {
  width: min(1120px, 100%);
  max-height: 96dvh;
  background: #0d1d16;
  border: 1.5px solid rgba(251, 191, 36, 0.45);
  border-radius: 16px;
  color: #edf5f0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-shadow: 0 24px 68px rgba(0, 0, 0, 0.72);
}

/* Header & selectors */
.sv-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 14px;
  background: #08140f;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
}

.sv-head-left {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  min-width: 0;
  flex: 1 1 auto;
}

.sv-badge-live {
  background: #ef4444;
  color: #fff;
  font-size: 10.5px;
  font-weight: 900;
  letter-spacing: 0.08em;
  padding: 3px 7px;
  border-radius: 4px;
  text-transform: uppercase;
}

.sv-badge-live.is-ft { background: #334155; }

.sv-pick-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  min-width: 0;
}

.sv-team-sel {
  background: #12281e;
  color: #f1f5f9;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 7px;
  padding: 5px 8px;
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 700;
  max-width: 175px;
}

.sv-vs {
  font-size: 11px;
  font-weight: 900;
  color: #fbbf24;
}

.sv-venue-btn {
  background: rgba(56, 189, 248, 0.14);
  color: #bae6fd;
  border: 1px solid rgba(56, 189, 248, 0.35);
  border-radius: 7px;
  padding: 5px 9px;
  font-family: inherit;
  font-size: 11.5px;
  font-weight: 700;
  cursor: pointer;
}

.sv-close {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: rgba(255, 255, 255, 0.06);
  color: #fff;
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
  flex: 0 0 auto;
}
.sv-close:hover { background: rgba(255, 255, 255, 0.15); }

/* Scrollable body */
.sv-scroll {
  overflow-y: auto;
  padding: 10px 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

/* Scoreboard */
.sv-board {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  padding: 9px 12px;
  border-radius: 12px;
  background: linear-gradient(180deg, #13281f, #0d1d16);
  border: 1px solid rgba(255, 255, 255, 0.12);
}

.sv-club {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.sv-club.away {
  justify-content: flex-end;
  text-align: right;
}

.sv-shield {
  width: 32px;
  height: 32px;
  object-fit: contain;
  flex: 0 0 auto;
}

.sv-club-meta { min-width: 0; }
.sv-club-name {
  font-size: 14px;
  font-weight: 900;
  color: #fff;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sv-club-sub {
  font-size: 11px;
  color: #9dc0ae;
  display: flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}

.sv-club.away .sv-club-sub { justify-content: flex-end; }

.sv-swatch {
  display: inline-block;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  border: 1.5px solid #fff;
  flex: 0 0 auto;
}

.sv-red-pill {
  background: #dc2626;
  color: #fff;
  font-size: 9.5px;
  font-weight: 900;
  padding: 1px 4px;
  border-radius: 3px;
}

.sv-center-score {
  text-align: center;
  padding: 0 6px;
}

.sv-scoreline {
  font-size: 27px;
  font-weight: 900;
  letter-spacing: 0.04em;
  line-height: 1;
  color: #fff;
  font-variant-numeric: tabular-nums;
}

.sv-clock-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin-top: 3px;
  font-size: 11.5px;
  font-weight: 800;
  color: #fbbf24;
  font-variant-numeric: tabular-nums;
}

.sv-xg-row {
  font-size: 10.5px;
  color: #94b8a6;
  font-variant-numeric: tabular-nums;
}

/* Main grid */
.sv-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.85fr) minmax(260px, 1fr);
  gap: 10px;
  align-items: start;
}

/* Pitch card */
.sv-pitch-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sv-pitch-wrap {
  position: relative;
  width: 100%;
  border-radius: 12px;
  overflow: hidden;
  border: 2px solid rgba(255, 255, 255, 0.16);
  background: #14532d;
  box-shadow: inset 0 0 28px rgba(0, 0, 0, 0.32);
}

#sv-canvas {
  display: block;
  width: 100%;
  height: auto;
  aspect-ratio: 105 / 68;
}

/* Banner overlay on pitch for key calls */
.sv-banner {
  position: absolute;
  left: 50%;
  top: 14%;
  transform: translateX(-50%) scale(0.85);
  padding: 7px 18px;
  border-radius: 999px;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  white-space: nowrap;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.18s ease, transform 0.2s cubic-bezier(0.22, 1.25, 0.36, 1);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.52);
  text-align: center;
  max-width: 92%;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sv-banner.show { opacity: 1; transform: translateX(-50%) scale(1); }
.sv-banner.kind-goal { background: linear-gradient(135deg, #fbbf24, #f59e0b); color: #0b1610; border: 2px solid #fff; }
.sv-banner.kind-saved { background: rgba(14, 116, 144, 0.94); color: #e0f2fe; border: 1.5px solid #38bdf8; }
.sv-banner.kind-post { background: rgba(234, 88, 12, 0.95); color: #fff; border: 1.5px solid #fed7aa; }
.sv-banner.kind-miss { background: rgba(30, 41, 59, 0.92); color: #e2e8f0; border: 1px solid rgba(255, 255, 255, 0.25); }
.sv-banner.kind-yellow { background: rgba(250, 204, 21, 0.96); color: #1f2937; border: 1.5px solid #fff; }
.sv-banner.kind-red { background: rgba(220, 38, 38, 0.96); color: #fff; border: 1.5px solid #fecaca; }
.sv-banner.kind-penalty { background: rgba(15, 23, 42, 0.96); color: #fbbf24; border: 1.5px solid #fbbf24; }
.sv-banner.kind-info { background: rgba(9, 25, 18, 0.94); color: #bae6fd; border: 1.5px solid #38bdf8; }

.sv-banner-sub {
  display: block;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.01em;
  text-transform: none;
  opacity: 0.92;
  margin-top: 1px;
}

/* xG / timeline progress bar */
.sv-timeline-bar {
  position: relative;
  height: 10px;
  background: #08150f;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  overflow: visible;
}

.sv-timeline-fill {
  height: 100%;
  width: 0%;
  border-radius: 999px;
  background: linear-gradient(90deg, #22c55e, #38bdf8);
  transition: width 0.12s linear;
}

.sv-tl-mark {
  position: absolute;
  top: -3px;
  width: 6px;
  height: 14px;
  border-radius: 2px;
  transform: translateX(-50%);
  border: 1px solid rgba(0, 0, 0, 0.55);
}
.sv-tl-mark.m-goal { background: #fbbf24; width: 7px; }
.sv-tl-mark.m-red { background: #ef4444; }
.sv-tl-mark.m-yellow { background: #fde047; height: 9px; top: 0; width: 4px; }

/* Controls */
.sv-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.sv-btn-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
}

.sv-ctrl {
  min-height: 36px;
  padding: 5px 11px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: #142a20;
  color: #e6f2ec;
  font-family: inherit;
  font-size: 12px;
  font-weight: 800;
  cursor: pointer;
  transition: background 0.12s ease, border-color 0.12s ease;
  white-space: nowrap;
}

.sv-ctrl:hover { border-color: rgba(56, 189, 248, 0.65); }
.sv-ctrl.active {
  background: #38bdf8;
  color: #062118;
  border-color: #38bdf8;
}
.sv-ctrl.primary {
  background: #fbbf24;
  color: #0b1912;
  border-color: #fbbf24;
}
.sv-ctrl.accent {
  background: rgba(34, 197, 94, 0.18);
  color: #86efac;
  border-color: rgba(34, 197, 94, 0.5);
}

/* Side panel (commentary + stats) */
.sv-side {
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: #0a1812;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
  padding: 9px;
}

.sv-side-tabs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
}

.sv-side-tab {
  min-height: 34px;
  border-radius: 7px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: #11241c;
  color: #9ec0ae;
  font-family: inherit;
  font-size: 12px;
  font-weight: 800;
  cursor: pointer;
}

.sv-side-tab.active {
  background: rgba(251, 191, 36, 0.18);
  border-color: rgba(251, 191, 36, 0.6);
  color: #fde68a;
}

.sv-feed {
  display: flex;
  flex-direction: column;
  gap: 5px;
  max-height: 360px;
  overflow-y: auto;
  padding-right: 2px;
}

.sv-ev {
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr);
  gap: 6px;
  align-items: start;
  padding: 6px 7px;
  border-radius: 7px;
  background: #12261d;
  border-left: 3px solid rgba(255, 255, 255, 0.16);
  font-size: 12px;
  line-height: 1.3;
}

.sv-ev.ev-goal { background: rgba(251, 191, 36, 0.15); border-left-color: #fbbf24; }
.sv-ev.ev-red { background: rgba(220, 38, 38, 0.15); border-left-color: #ef4444; }
.sv-ev.ev-yellow { border-left-color: #fde047; }
.sv-ev.ev-saved, .sv-ev.ev-post { border-left-color: #38bdf8; }
.sv-ev.ev-penalty { background: rgba(56, 189, 248, 0.1); border-left-color: #38bdf8; }

.sv-ev-min {
  font-weight: 900;
  color: #fbbf24;
  font-variant-numeric: tabular-nums;
  font-size: 11.5px;
}

.sv-ev-txt { color: #e2ede7; }
.sv-ev-txt strong { color: #fff; }

/* Stats panel */
.sv-stats {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.sv-stat-row {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.sv-stat-nums {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) 44px;
  align-items: center;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.sv-stat-nums .l { font-weight: 900; text-align: left; color: #fff; }
.sv-stat-nums .r { font-weight: 900; text-align: right; color: #fff; }
.sv-stat-nums .lbl { text-align: center; font-size: 11px; color: #9ab9a8; font-weight: 700; }

.sv-stat-track {
  display: flex;
  height: 5px;
  border-radius: 999px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.1);
}

.sv-stat-track .bar-l { height: 100%; background: #38bdf8; }
.sv-stat-track .bar-r { height: 100%; background: #fbbf24; }

.sv-model-box {
  margin-top: 4px;
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(56, 189, 248, 0.08);
  border: 1px solid rgba(56, 189, 248, 0.28);
  font-size: 11.5px;
  line-height: 1.4;
  color: #dbeafe;
}

.sv-model-title {
  font-weight: 900;
  color: #7dd3fc;
  margin-bottom: 3px;
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.sv-prob-strip {
  display: flex;
  height: 6px;
  border-radius: 999px;
  overflow: hidden;
  margin: 5px 0 4px;
}

.sv-prob-labels {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}

.sv-ft-note {
  margin-top: 5px;
  padding-top: 5px;
  border-top: 1px solid rgba(255, 255, 255, 0.1);
  color: #fde68a;
  font-weight: 800;
}

@media (max-width: 820px) {
  .sv-overlay { padding: 4px; align-items: stretch; }
  .sv-modal { max-height: 100dvh; border-radius: 12px; }
  .sv-scroll { padding: 8px; }
  .sv-grid { grid-template-columns: 1fr; }
  .sv-board { padding: 7px 8px; gap: 4px; }
  .sv-club-name { font-size: 12.5px; }
  .sv-shield { width: 24px; height: 24px; }
  .sv-scoreline { font-size: 21px; }
  .sv-team-sel { max-width: 132px; font-size: 12px; }
  .sv-banner { font-size: 13px; padding: 5px 12px; }
  .sv-feed { max-height: 220px; }
  .sv-ctrl { min-height: 38px; padding: 6px 10px; font-size: 11.5px; }
}
'''

# ---------------------------------------------------------
# 4) web/sim_vivo.js
# ---------------------------------------------------------
JS_TEMPLATE = r'''/* === SIMULADOR DE PARTIDO EN VIVO 2D (estilo FM / PC Futbol) === */
(function () {
  "use strict";
  if (window.__simVivoLoaded) return;
  window.__simVivoLoaded = true;

  var MT_SHOT_IDX = __MT_SHOT_IDX__;
  var DW_TEAM_KEY = __DW_TEAM_KEY__;

  var RHO_DC = -0.08;
  var BASE_LAM_L = 1.24;
  var BASE_LAM_V = 0.94;

  // Colores clasicos de camisetas LPF + alternativo si hay choque visual
  var CLUB_KITS = {
    "river plate": { p: "#f8fafc", s: "#dc2626", t: "#111827", a: "#111827", as: "#dc2626", at: "#f8fafc" },
    "boca juniors": { p: "#0d2b6b", s: "#fbbf24", t: "#fef08a", a: "#f8fafc", as: "#0d2b6b", at: "#0d2b6b" },
    "racing club": { p: "#67b7dc", s: "#ffffff", t: "#0b2545", a: "#0b2545", as: "#67b7dc", at: "#f8fafc" },
    "independiente": { p: "#c81e1e", s: "#ffffff", t: "#ffffff", a: "#0f172a", as: "#c81e1e", at: "#f8fafc" },
    "san lorenzo": { p: "#1d3b8b", s: "#c81e1e", t: "#ffffff", a: "#f8fafc", as: "#1d3b8b", at: "#1d3b8b" },
    "huracan": { p: "#f8fafc", s: "#dc2626", t: "#991b1b", a: "#dc2626", as: "#ffffff", at: "#ffffff" },
    "estudiantes": { p: "#dc2626", s: "#ffffff", t: "#ffffff", a: "#111827", as: "#dc2626", at: "#f8fafc" },
    "gimnasia lp": { p: "#f8fafc", s: "#1e3a8a", t: "#1e3a8a", a: "#1e3a8a", as: "#ffffff", at: "#ffffff" },
    "velez sarsfield": { p: "#f8fafc", s: "#1d4ed8", t: "#1d4ed8", a: "#1e3a8a", as: "#ffffff", at: "#ffffff" },
    "argentinos jrs": { p: "#dc2626", s: "#ffffff", t: "#ffffff", a: "#f8fafc", as: "#dc2626", at: "#b91c1c" },
    "rosario central": { p: "#1d4ed8", s: "#facc15", t: "#fef08a", a: "#facc15", as: "#1d4ed8", at: "#1e3a8a" },
    "newells": { p: "#b91c1c", s: "#111827", t: "#ffffff", a: "#f8fafc", as: "#b91c1c", at: "#111827" },
    "newell s old boys": { p: "#b91c1c", s: "#111827", t: "#ffffff", a: "#f8fafc", as: "#b91c1c", at: "#111827" },
    "talleres": { p: "#1e3a8a", s: "#ffffff", t: "#ffffff", a: "#f8fafc", as: "#1e3a8a", at: "#1e3a8a" },
    "belgrano": { p: "#38bdf8", s: "#0f172a", t: "#0b1929", a: "#111827", as: "#38bdf8", at: "#f8fafc" },
    "instituto": { p: "#dc2626", s: "#ffffff", t: "#ffffff", a: "#111827", as: "#dc2626", at: "#f8fafc" },
    "lanus": { p: "#7f1d1d", s: "#f8fafc", t: "#fef2f2", a: "#f8fafc", as: "#7f1d1d", at: "#7f1d1d" },
    "banfield": { p: "#15803d", s: "#ffffff", t: "#ffffff", a: "#f8fafc", as: "#15803d", at: "#14532d" },
    "defensa y justicia": { p: "#facc15", s: "#15803d", t: "#14532d", a: "#15803d", as: "#facc15", at: "#fef08a" },
    "tigre": { p: "#1e3a8a", s: "#dc2626", t: "#ffffff", a: "#f8fafc", as: "#1e3a8a", at: "#1e3a8a" },
    "platense": { p: "#f8fafc", s: "#78350f", t: "#78350f", a: "#78350f", as: "#ffffff", at: "#ffffff" },
    "union": { p: "#dc2626", s: "#ffffff", t: "#ffffff", a: "#1e3a8a", as: "#dc2626", at: "#ffffff" },
    "atletico tucuman": { p: "#38bdf8", s: "#ffffff", t: "#0b2545", a: "#0f172a", as: "#38bdf8", at: "#f8fafc" },
    "central cordoba": { p: "#111827", s: "#ffffff", t: "#ffffff", a: "#f8fafc", as: "#111827", at: "#111827" },
    "godoy cruz": { p: "#1d4ed8", s: "#ffffff", t: "#ffffff", a: "#0f172a", as: "#38bdf8", at: "#ffffff" },
    "independiente rivadavia": { p: "#1e3a8a", s: "#f8fafc", t: "#ffffff", a: "#f8fafc", as: "#1e3a8a", at: "#1e3a8a" },
    "sarmiento": { p: "#15803d", s: "#ffffff", t: "#ffffff", a: "#f8fafc", as: "#15803d", at: "#14532d" },
    "barracas central": { p: "#dc2626", s: "#ffffff", t: "#ffffff", a: "#1e293b", as: "#dc2626", at: "#f8fafc" },
    "deportivo riestra": { p: "#111827", s: "#f8fafc", t: "#f8fafc", a: "#f8fafc", as: "#111827", at: "#111827" },
    "aldosivi": { p: "#facc15", s: "#15803d", t: "#14532d", a: "#15803d", as: "#facc15", at: "#fef08a" },
    "san martin sj": { p: "#15803d", s: "#111827", t: "#ffffff", a: "#f8fafc", as: "#15803d", at: "#111827" },
    "san martin tucuman": { p: "#dc2626", s: "#ffffff", t: "#ffffff", a: "#111827", as: "#dc2626", at: "#ffffff" },
    "colon": { p: "#b91c1c", s: "#111827", t: "#ffffff", a: "#f8fafc", as: "#b91c1c", at: "#111827" },
    "gimnasia mendoza": { p: "#111827", s: "#ffffff", t: "#ffffff", a: "#f8fafc", as: "#111827", at: "#111827" }
  };

  var FORMATIONS = {
    "4-3-3": [
      { n: 1, r: "ARQ", x: 0.045, y: 0.50 },
      { n: 4, r: "LAT", x: 0.19, y: 0.16 },
      { n: 2, r: "DFC", x: 0.165, y: 0.38 },
      { n: 6, r: "DFC", x: 0.165, y: 0.62 },
      { n: 3, r: "LAT", x: 0.19, y: 0.84 },
      { n: 5, r: "MC", x: 0.34, y: 0.50 },
      { n: 8, r: "MC", x: 0.39, y: 0.28 },
      { n: 10, r: "MC", x: 0.39, y: 0.72 },
      { n: 7, r: "DEL", x: 0.54, y: 0.20 },
      { n: 9, r: "DEL", x: 0.57, y: 0.50 },
      { n: 11, r: "DEL", x: 0.54, y: 0.80 }
    ],
    "4-4-2": [
      { n: 1, r: "ARQ", x: 0.045, y: 0.50 },
      { n: 4, r: "LAT", x: 0.19, y: 0.16 },
      { n: 2, r: "DFC", x: 0.165, y: 0.38 },
      { n: 6, r: "DFC", x: 0.165, y: 0.62 },
      { n: 3, r: "LAT", x: 0.19, y: 0.84 },
      { n: 7, r: "MC", x: 0.38, y: 0.17 },
      { n: 5, r: "MC", x: 0.35, y: 0.39 },
      { n: 8, r: "MC", x: 0.35, y: 0.61 },
      { n: 11, r: "MC", x: 0.38, y: 0.83 },
      { n: 9, r: "DEL", x: 0.56, y: 0.38 },
      { n: 10, r: "DEL", x: 0.54, y: 0.62 }
    ],
    "4-2-3-1": [
      { n: 1, r: "ARQ", x: 0.045, y: 0.50 },
      { n: 4, r: "LAT", x: 0.19, y: 0.16 },
      { n: 2, r: "DFC", x: 0.165, y: 0.38 },
      { n: 6, r: "DFC", x: 0.165, y: 0.62 },
      { n: 3, r: "LAT", x: 0.19, y: 0.84 },
      { n: 5, r: "MC", x: 0.32, y: 0.38 },
      { n: 8, r: "MC", x: 0.32, y: 0.62 },
      { n: 7, r: "MC", x: 0.46, y: 0.20 },
      { n: 10, r: "MC", x: 0.45, y: 0.50 },
      { n: 11, r: "MC", x: 0.46, y: 0.80 },
      { n: 9, r: "DEL", x: 0.58, y: 0.50 }
    ]
  };

  var st = {
    dataReady: false,
    loading: false,
    datosWeb: null,
    mapaTiros: null,
    teams: [],
    teamsByNorm: {},
    homeName: "",
    awayName: "",
    neutral: false,
    mode: "key",      // "key" (solo jugadas) | "full" (partido corrido)
    speed: 1,         // 1 | 2 | 4
    playing: true,
    muted: true,
    sideTab: "feed",  // "feed" | "stats"
    audioCtx: null,
    overlayEl: null,
    canvasEl: null,
    ctx: null,
    rafId: 0,
    lastTs: 0,
    match: null,      // generado por generateMatchScript
    sim: null         // estado vivo de reproduccion
  };

  function norm(s) {
    return String(s || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
  function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function rand(lo, hi) { return lo + Math.random() * (hi - lo); }
  function esc(s) {
    return String(s || "").replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
    });
  }

  function shortSurname(rawName, fallback) {
    var s = String(rawName || "").trim();
    if (!s) return fallback;
    var parts = s.replace(/\./g, "").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return fallback;
    var last = parts[parts.length - 1];
    if (last.length === 1 && parts.length > 1) last = parts[parts.length - 2];
    if (parts.length >= 2 && /^(jr|sr|ii|iii)$/i.test(last)) last = parts[parts.length - 2];
    if (parts.length >= 3 && /^(de|la|del|san|los|las)$/i.test(parts[parts.length - 2])) {
      last = parts[parts.length - 2] + " " + last;
    }
    if (last.length > 11) last = last.slice(0, 10) + ".";
    return last.toUpperCase();
  }

  function hexToRgb(h) {
    var m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(h || "");
    if (!m) return [128, 128, 128];
    return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
  }

  function colorDist(c1, c2) {
    var a = hexToRgb(c1), b = hexToRgb(c2);
    return Math.sqrt(Math.pow(a[0] - b[0], 2) + Math.pow(a[1] - b[1], 2) + Math.pow(a[2] - b[2], 2));
  }

  function hashColor(name) {
    var h = 0;
    for (var i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
    var palette = ["#2563eb", "#dc2626", "#16a34a", "#7c3aed", "#d97706", "#0891b2", "#be123c"];
    var p = palette[Math.abs(h) % palette.length];
    return { p: p, s: "#ffffff", t: "#ffffff", a: "#f8fafc", as: p, at: "#0f172a" };
  }

  function getKitFor(name) {
    var n = norm(name);
    if (CLUB_KITS[n]) return CLUB_KITS[n];
    var keys = Object.keys(CLUB_KITS);
    for (var i = 0; i < keys.length; i++) {
      if (n.indexOf(keys[i]) !== -1 || keys[i].indexOf(n) !== -1) return CLUB_KITS[keys[i]];
    }
    return hashColor(name);
  }

  function resolveKits(homeName, awayName) {
    var kh = getKitFor(homeName);
    var ka = getKitFor(awayName);
    var homeKit = { p: kh.p, s: kh.s, t: kh.t };
    var awayKit = { p: ka.p, s: ka.s, t: ka.t };
    if (colorDist(homeKit.p, awayKit.p) < 120) {
      awayKit = { p: ka.a, s: ka.as, t: ka.at };
      if (colorDist(homeKit.p, awayKit.p) < 110) {
        awayKit = colorDist(homeKit.p, "#f8fafc") > 140
          ? { p: "#f8fafc", s: "#1e293b", t: "#0f172a" }
          : { p: "#0f172a", s: "#fbbf24", t: "#fef08a" };
      }
    }
    return { home: homeKit, away: awayKit };
  }

  // =========================================================
  // SONIDO SINTETIZADO (opcional, arranca muteado)
  // =========================================================
  function ensureAudio() {
    if (st.muted) return null;
    if (!st.audioCtx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { st.audioCtx = new AC(); } catch (_e) { return null; }
    }
    if (st.audioCtx.state === "suspended") {
      try { st.audioCtx.resume(); } catch (_e) {}
    }
    return st.audioCtx;
  }

  function playSfx(kind) {
    var ac = ensureAudio();
    if (!ac) return;
    var now = ac.currentTime;
    try {
      if (kind === "whistle" || kind === "whistle_long") {
        var dur = kind === "whistle_long" ? 0.42 : 0.2;
        var o = ac.createOscillator(), g = ac.createGain(), lfo = ac.createOscillator(), lg = ac.createGain();
        o.type = "triangle"; o.frequency.setValueAtTime(2680, now);
        lfo.frequency.setValueAtTime(34, now); lg.gain.setValueAtTime(90, now);
        lfo.connect(lg); lg.connect(o.frequency);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.exponentialRampToValueAtTime(0.08, now + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        o.connect(g); g.connect(ac.destination);
        o.start(now); lfo.start(now); o.stop(now + dur + 0.02); lfo.stop(now + dur + 0.02);
      } else if (kind === "kick") {
        var o2 = ac.createOscillator(), g2 = ac.createGain();
        o2.type = "sine"; o2.frequency.setValueAtTime(165, now);
        o2.frequency.exponentialRampToValueAtTime(52, now + 0.09);
        g2.gain.setValueAtTime(0.11, now); g2.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
        o2.connect(g2); g2.connect(ac.destination);
        o2.start(now); o2.stop(now + 0.12);
      } else if (kind === "post") {
        [760, 1130].forEach(function (freq) {
          var op = ac.createOscillator(), gp = ac.createGain();
          op.type = "square"; op.frequency.setValueAtTime(freq, now);
          gp.gain.setValueAtTime(0.045, now); gp.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
          op.connect(gp); gp.connect(ac.destination); op.start(now); op.stop(now + 0.3);
        });
      } else if (kind === "goal") {
        var bufLen = Math.floor(ac.sampleRate * 1.4);
        var buf = ac.createBuffer(1, bufLen, ac.sampleRate);
        var ch = buf.getChannelData(0);
        for (var i = 0; i < bufLen; i++) ch[i] = Math.random() * 2 - 1;
        var src = ac.createBufferSource(); src.buffer = buf;
        var flt = ac.createBiquadFilter(); flt.type = "bandpass"; flt.frequency.value = 620; flt.Q.value = 0.7;
        var gg = ac.createGain();
        gg.gain.setValueAtTime(0.001, now);
        gg.gain.linearRampToValueAtTime(0.16, now + 0.18);
        gg.gain.exponentialRampToValueAtTime(0.001, now + 1.35);
        src.connect(flt); flt.connect(gg); gg.connect(ac.destination);
        src.start(now); src.stop(now + 1.4);
      }
    } catch (_e) {}
  }

  // =========================================================
  // CARGA Y PERFILES DE EQUIPOS (datos_web.json + mapa_tiros.json)
  // =========================================================
  function pickNum(obj, keys) {
    for (var i = 0; i < keys.length; i++) {
      var v = obj[keys[i]];
      if (v !== undefined && v !== null && v !== "" && isFinite(Number(v))) return Number(v);
    }
    return null;
  }

  function pickStr(obj, keys) {
    for (var i = 0; i < keys.length; i++) {
      var v = obj[keys[i]];
      if (typeof v === "string" && v.trim()) return v.trim();
    }
    return "";
  }

  function extractTeamEntriesFromDatosWeb(dw) {
    var out = {};
    if (!dw || typeof dw !== "object") return out;

    var cand = null;
    if (DW_TEAM_KEY && dw[DW_TEAM_KEY]) cand = dw[DW_TEAM_KEY];
    if (!cand) {
      var kOrder = ["equipos", "clubes", "ranking", "teams", "tabla", "fuerzas", "stats_equipos"];
      for (var i = 0; i < kOrder.length; i++) {
        if (dw[kOrder[i]] && typeof dw[kOrder[i]] === "object") { cand = dw[kOrder[i]]; break; }
      }
    }
    if (!cand) return out;

    var list = [];
    if (Array.isArray(cand)) {
      list = cand;
    } else {
      Object.keys(cand).forEach(function (k) {
        var val = cand[k];
        if (val && typeof val === "object" && !Array.isArray(val)) {
          var copy = Object.assign({}, val);
          if (!copy.nombre && !copy.equipo && !copy.name && !copy.n) copy.nombre = k;
          list.push(copy);
        }
      });
    }

    list.forEach(function (row) {
      if (!row || typeof row !== "object") return;
      var name = pickStr(row, ["nombre", "equipo", "team", "name", "club", "n"]);
      if (!name) return;
      var n = norm(name);
      out[n] = {
        name: name,
        shield: pickStr(row, ["escudo", "logo", "img", "shield", "e"]),
        elo: pickNum(row, ["elo", "rating", "elo_actual", "puntos_elo"]),
        atk: pickNum(row, ["ataque", "atk", "att", "ataque_dc", "atq", "fuerza_ataque"]),
        def: pickNum(row, ["defensa", "def", "defensa_dc", "fuerza_defensa"]),
        gfPg: pickNum(row, ["gf_pg", "gf_prom", "goles_favor_prom", "xg_favor", "xg_pg"]),
        gcPg: pickNum(row, ["gc_pg", "gc_prom", "goles_contra_prom", "xg_contra"])
      };
    });
    return out;
  }

  function extractFromMapaTiros(mt) {
    var out = {};
    if (!mt || !Array.isArray(mt.equipos) || !Array.isArray(mt.partidos)) return out;
    var meta = mt.meta || {};
    var pw = Number(meta.pitch_w) || 105;
    var ph = Number(meta.pitch_h) || 68;
    var idx = MT_SHOT_IDX || {};
    var pKey = idx.player_key && Array.isArray(meta[idx.player_key]) ? idx.player_key : (Array.isArray(meta.players) ? "players" : (Array.isArray(meta.jugadores) ? "jugadores" : ""));
    var playersList = pKey ? meta[pKey] : null;
    var hasCoords = typeof idx.x === "number" && typeof idx.y === "number";
    var hasPlIdx = typeof idx.player_idx === "number" && playersList;
    var hasXgIdx = typeof idx.xg === "number";

    var eqAgg = mt.equipos.map(function (eq) {
      return {
        name: eq.n,
        shield: eq.e || "",
        pj: 0,
        shotsFor: 0,
        shotsAg: 0,
        sotFor: 0,
        xgFor: 0,
        xgAg: 0,
        gFor: 0,
        gAg: 0,
        xgotAg: 0,
        players: {},
        zones: []
      };
    });

    mt.partidos.forEach(function (m) {
      var L = eqAgg[m.l], V = eqAgg[m.v];
      if (!L || !V) return;
      L.pj++; V.pj++;
      var tL = 0, tV = 0;
      var shots = Array.isArray(m.t) ? m.t : [];
      for (var j = 0; j < shots.length; j++) {
        var r = shots[j];
        var side = r[0];
        var target = side === 0 ? L : V;
        if (side === 0) tL++; else tV++;
        if (hasPlIdx) {
          var pName = playersList[r[idx.player_idx]];
          if (pName && typeof pName === "string") {
            var sxg = hasXgIdx && isFinite(Number(r[idx.xg])) ? Number(r[idx.xg]) : 0.08;
            if (!target.players[pName]) target.players[pName] = { n: pName, t: 0, xg: 0 };
            target.players[pName].t++;
            target.players[pName].xg += sxg;
          }
        }
        if (hasCoords && target.zones.length < 180) {
          var rx = Number(r[idx.x]), ry = Number(r[idx.y]);
          if (isFinite(rx) && isFinite(ry)) {
            var nx = rx / pw, ny = ry / ph;
            if (nx < 0.5) { nx = 1 - nx; ny = 1 - ny; }
            nx = clamp(nx, 0.55, 0.985);
            ny = clamp(ny, 0.08, 0.92);
            var zxg = hasXgIdx && isFinite(Number(r[idx.xg])) ? Number(r[idx.xg]) : 0.09;
            target.zones.push([nx, ny, zxg]);
          }
        }
      }
      L.shotsFor += tL; L.shotsAg += tV;
      V.shotsFor += tV; V.shotsAg += tL;
      L.sotFor += Number(m.sotl) || 0; V.sotFor += Number(m.sotv) || 0;
      L.xgFor += Number(m.xgl) || 0; L.xgAg += Number(m.xgv) || 0;
      V.xgFor += Number(m.xgv) || 0; V.xgAg += Number(m.xgl) || 0;
      L.gFor += Number(m.gl) || 0; L.gAg += Number(m.gv) || 0;
      V.gFor += Number(m.gv) || 0; V.gAg += Number(m.gl) || 0;
      L.xgotAg += Number(m.xgotv) || 0; V.xgotAg += Number(m.xgotl) || 0;
    });

    eqAgg.forEach(function (a) {
      if (!a.name) return;
      var pj = Math.max(1, a.pj);
      var topPl = Object.keys(a.players).map(function (k) { return a.players[k]; })
        .sort(function (x, y) { return y.t - x.t || y.xg - x.xg; })
        .slice(0, 12)
        .map(function (p) { return { name: shortSurname(p.n, "JUG"), full: p.n, weight: Math.max(1, p.t) }; });
      var shotsPG = a.pj ? clamp(a.shotsFor / pj, 6.5, 19.5) : 11.5;
      var xgForPG = a.pj ? clamp(a.xgFor / pj, 0.55, 2.2) : 1.09;
      var xgAgPG = a.pj ? clamp(a.xgAg / pj, 0.55, 2.1) : 1.09;
      var sotRate = a.shotsFor > 0 ? clamp(a.sotFor / a.shotsFor, 0.22, 0.52) : 0.34;
      var gkFactor = (a.pj >= 4 && a.xgotAg > 2) ? clamp(1 + (a.xgotAg - a.gAg) / (a.xgotAg * 3.5), 0.85, 1.18) : 1.0;
      out[norm(a.name)] = {
        name: a.name,
        shield: a.shield,
        pj: a.pj,
        shotsPG: shotsPG,
        xgForPG: xgForPG,
        xgAgPG: xgAgPG,
        sotRate: sotRate,
        gkFactor: gkFactor,
        shooters: topPl,
        zones: a.zones
      };
    });
    return out;
  }

  function buildTeamsCatalog(dw, mt) {
    var fromDw = extractTeamEntriesFromDatosWeb(dw);
    var fromMt = extractFromMapaTiros(mt);
    var keys = {};
    Object.keys(fromDw).forEach(function (k) { keys[k] = true; });
    Object.keys(fromMt).forEach(function (k) { keys[k] = true; });

    var avgElo = 1500;
    var elos = Object.keys(fromDw).map(function (k) { return fromDw[k].elo; }).filter(function (x) { return x !== null; });
    if (elos.length) {
      avgElo = elos.reduce(function (s, x) { return s + x; }, 0) / elos.length;
    }

    var teams = [];
    var byNorm = {};
    Object.keys(keys).forEach(function (k) {
      var d = fromDw[k] || {};
      var m = fromMt[k] || {};
      var name = d.name || m.name;
      if (!name) return;
      var team = {
        key: k,
        name: name,
        shield: d.shield || m.shield || "",
        elo: d.elo !== null && d.elo !== undefined ? d.elo : avgElo,
        atkRaw: d.atk !== null && d.atk !== undefined ? d.atk : null,
        defRaw: d.def !== null && d.def !== undefined ? d.def : null,
        gfPg: d.gfPg !== null && d.gfPg !== undefined ? d.gfPg : null,
        gcPg: d.gcPg !== null && d.gcPg !== undefined ? d.gcPg : null,
        shotsPG: m.shotsPG || 11.5,
        xgForPG: m.xgForPG || 1.09,
        xgAgPG: m.xgAgPG || 1.09,
        sotRate: m.sotRate || 0.34,
        gkFactor: m.gkFactor || 1.0,
        shooters: m.shooters || [],
        zones: m.zones || [],
        pj: m.pj || 0
      };
      teams.push(team);
      byNorm[k] = team;
    });

    if (!teams.length) {
      Object.keys(CLUB_KITS).slice(0, 28).forEach(function (k) {
        var nm = k.replace(/\b\w/g, function (c) { return c.toUpperCase(); });
        var t = {
          key: k, name: nm, shield: "", elo: 1500, atkRaw: null, defRaw: null, gfPg: null, gcPg: null,
          shotsPG: 11.5, xgForPG: 1.09, xgAgPG: 1.09, sotRate: 0.34, gkFactor: 1.0, shooters: [], zones: [], pj: 0
        };
        teams.push(t);
        byNorm[k] = t;
      });
    }

    teams.sort(function (a, b) { return a.name.localeCompare(b.name); });
    st.teams = teams;
    st.teamsByNorm = byNorm;
  }

  function findTeam(name) {
    if (!name) return st.teams[0] || null;
    var n = norm(name);
    if (st.teamsByNorm[n]) return st.teamsByNorm[n];
    for (var i = 0; i < st.teams.length; i++) {
      if (st.teams[i].key.indexOf(n) !== -1 || n.indexOf(st.teams[i].key) !== -1) return st.teams[i];
    }
    return st.teams[0] || null;
  }

  function loadAllData() {
    if (st.dataReady || st.loading) return Promise.resolve();
    st.loading = true;
    var p1 = fetch("./datos_web.json", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    var p2 = fetch("./mapa_tiros.json", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    return Promise.all([p1, p2]).then(function (res) {
      st.datosWeb = res[0];
      st.mapaTiros = res[1];
      buildTeamsCatalog(res[0], res[1]);
      st.loading = false;
      st.dataReady = true;
    });
  }

  // =========================================================
  // DIXON-COLES (lambdas y probabilidades 1X2 pre-partido)
  // =========================================================
  function computeMatchExpectations(home, away, neutral) {
    var avgXg = 1.09;
    var avgElo = 1500;
    if (st.teams.length) {
      avgXg = st.teams.reduce(function (s, t) { return s + t.xgForPG; }, 0) / st.teams.length || 1.09;
      avgElo = st.teams.reduce(function (s, t) { return s + t.elo; }, 0) / st.teams.length || 1500;
    }

    var hXgMult = Math.sqrt(clamp((home.xgForPG / avgXg) * (away.xgAgPG / avgXg), 0.45, 2.3));
    var aXgMult = Math.sqrt(clamp((away.xgForPG / avgXg) * (home.xgAgPG / avgXg), 0.45, 2.3));

    var eloDiff = (home.elo - away.elo) / 260;
    var eloFactorL = Math.exp(clamp(eloDiff * 0.42, -0.75, 0.75));
    var eloFactorV = Math.exp(clamp(-eloDiff * 0.42, -0.75, 0.75));

    var wXg = (home.pj >= 4 && away.pj >= 4) ? 0.58 : 0.25;
    var baseL = neutral ? 1.09 : BASE_LAM_L;
    var baseV = neutral ? 1.09 : BASE_LAM_V;

    var lamL = baseL * lerp(eloFactorL, hXgMult, wXg);
    var lamV = baseV * lerp(eloFactorV, aXgMult, wXg);

    // Suave ajuste extra si existen ataque/defensa de datos_web
    if (home.atkRaw !== null && away.defRaw !== null && Math.abs(home.atkRaw) < 3 && Math.abs(away.defRaw) < 3) {
      var dcL = Math.exp(clamp(home.atkRaw - away.defRaw, -1.0, 1.0));
      var dcV = Math.exp(clamp((away.atkRaw || 0) - (home.defRaw || 0), -1.0, 1.0));
      lamL = lerp(lamL, baseL * dcL, 0.45);
      lamV = lerp(lamV, baseV * dcV, 0.45);
    }

    lamL = clamp(lamL, 0.42, 2.75);
    lamV = clamp(lamV, 0.35, 2.55);

    var probs = dixonColes1X2(lamL, lamV, RHO_DC);
    return { lamL: lamL, lamV: lamV, pL: probs.pL, pE: probs.pE, pV: probs.pV };
  }

  function fact(n) { var r = 1; for (var i = 2; i <= n; i++) r *= i; return r; }
  function pois(k, lam) { return Math.exp(-lam) * Math.pow(lam, k) / fact(k); }

  function tauDC(x, y, lh, la, rho) {
    if (x === 0 && y === 0) return Math.max(0.01, 1 - lh * la * rho);
    if (x === 0 && y === 1) return Math.max(0.01, 1 + lh * rho);
    if (x === 1 && y === 0) return Math.max(0.01, 1 + la * rho);
    if (x === 1 && y === 1) return Math.max(0.01, 1 - rho);
    return 1.0;
  }

  function dixonColes1X2(lh, la, rho) {
    var sum = 0, pL = 0, pE = 0, pV = 0;
    for (var x = 0; x <= 9; x++) {
      var px = pois(x, lh);
      for (var y = 0; y <= 9; y++) {
        var py = pois(y, la);
        var p = px * py * tauDC(x, y, lh, la, rho);
        sum += p;
        if (x > y) pL += p;
        else if (x === y) pE += p;
        else pV += p;
      }
    }
    if (sum <= 0) return { pL: 0.42, pE: 0.30, pV: 0.28 };
    return { pL: pL / sum, pE: pE / sum, pV: pV / sum };
  }

  // =========================================================
  // GENERADOR DE ALINEACION Y GUION DE PARTIDO (Capa 1)
  // =========================================================
  function pickFormation(team) {
    var opts = ["4-3-3", "4-4-2", "4-2-3-1"];
    var h = 0;
    for (var i = 0; i < team.name.length; i++) h += team.name.charCodeAt(i);
    return opts[h % opts.length];
  }

  function buildLineup(team, side, kit) {
    var formName = pickFormation(team);
    var slots = FORMATIONS[formName];
    var shooters = (team.shooters || []).slice();
    // Asignar nombres reales de mapa_tiros a delanteros y volantes ofensivos
    var assignOrder = [9, 10, 7, 11, 8, 5, 4, 3, 2, 6];
    var assigned = {};
    var si = 0;
    assignOrder.forEach(function (num) {
      if (si < shooters.length) {
        assigned[num] = shooters[si];
        si++;
      }
    });

    return {
      formName: formName,
      players: slots.map(function (sl, idx) {
        var realP = assigned[sl.n];
        return {
          id: side + "_" + idx,
          side: side,
          idx: idx,
          num: sl.n,
          role: sl.r,
          name: realP ? realP.name : sl.r,
          fullName: realP ? realP.full : (sl.r + " #" + sl.n),
          shotWeight: realP ? Math.max(2, realP.weight) : (sl.r === "DEL" ? 9 : (sl.r === "MC" ? 4 : (sl.r === "LAT" ? 2 : (sl.r === "DFC" ? 1 : 0)))),
          baseX: sl.x,
          baseY: sl.y,
          x: sl.x,
          y: sl.y,
          yellow: 0,
          red: false,
          exitTarget: null,
          kit: kit
        };
      })
    };
  }

  function pickShooter(players) {
    var cands = players.filter(function (p) { return !p.red && p.role !== "ARQ"; });
    if (!cands.length) return players[0];
    var total = cands.reduce(function (s, p) { return s + p.shotWeight; }, 0);
    var r = Math.random() * total;
    for (var i = 0; i < cands.length; i++) {
      r -= cands[i].shotWeight;
      if (r <= 0) return cands[i];
    }
    return cands[cands.length - 1];
  }

  function pickTeammate(players, excludeId, rolePref) {
    var cands = players.filter(function (p) {
      return !p.red && p.id !== excludeId && p.role !== "ARQ" && (!rolePref || p.role === rolePref);
    });
    if (!cands.length) cands = players.filter(function (p) { return !p.red && p.id !== excludeId && p.role !== "ARQ"; });
    return cands[Math.floor(Math.random() * cands.length)] || players[1];
  }

  function pickOpponentDefender(players) {
    var defs = players.filter(function (p) { return !p.red && (p.role === "DFC" || p.role === "LAT" || p.role === "MC"); });
    if (!defs.length) defs = players.filter(function (p) { return !p.red && p.role !== "ARQ"; });
    return defs[Math.floor(Math.random() * defs.length)] || players[1];
  }

  function sampleShotZone(team, targetXg) {
    if (team.zones && team.zones.length >= 12) {
      var z = team.zones[Math.floor(Math.random() * team.zones.length)];
      return { ax: clamp(z[0], 0.62, 0.96), ay: clamp(z[1], 0.14, 0.86), xg: z[2] || targetXg };
    }
    // Sintetico coherente con el xG del tiro
    if (targetXg >= 0.22) {
      return { ax: rand(0.84, 0.95), ay: rand(0.35, 0.65), xg: targetXg };
    }
    if (targetXg >= 0.10) {
      return { ax: rand(0.76, 0.90), ay: rand(0.24, 0.76), xg: targetXg };
    }
    return { ax: rand(0.68, 0.83), ay: rand(0.18, 0.82), xg: targetXg };
  }

  function toPitch(ax, ay, side, period) {
    var attackRight = period === 1 ? side === 0 : side === 1;
    return attackRight ? { x: ax, y: ay } : { x: 1 - ax, y: 1 - ay };
  }

  function generateMatchScript(home, away, neutral) {
    var exp = computeMatchExpectations(home, away, neutral);
    var kits = resolveKits(home.name, away.name);
    var lHome = buildLineup(home, 0, kits.home);
    var lAway = buildLineup(away, 1, kits.away);
    var players = [lHome.players, lAway.players];

    var extra1 = Math.floor(rand(1, 4));
    var extra2 = Math.floor(rand(3, 6));
    var totalMin = 90 + extra2;

    // Estado dinamico mientras se genera el guion
    var gl = 0, gv = 0;
    var redCnt = [0, 0];
    var yellowMap = {};
    var redMap = {};
    var rawEvents = [];

    function teamActiveFactor(side) {
      var oppRed = redCnt[1 - side];
      var ownRed = redCnt[side];
      return clamp(1 + oppRed * 0.22 - ownRed * 0.26, 0.45, 1.55);
    }

    var baseShots = [clamp(home.shotsPG, 7.5, 17.5), clamp(away.shotsPG, 7.0, 16.5)];
    var baseLam = [exp.lamL, exp.lamV];
    var teamObj = [home, away];

    // Recorrido minuto a minuto para fidelidad tactica y efecto real de expulsiones
    for (var m = 1; m <= totalMin; m++) {
      var period = m <= 45 ? 1 : 2;
      var dispMin = m;

      for (var side = 0; side <= 1; side++) {
        var opp = 1 - side;
        var diff = side === 0 ? (gl - gv) : (gv - gl);
        var latePush = (m >= 70 && diff < 0) ? 1.18 : (m >= 75 && diff > 1 ? 0.90 : 1.0);
        var fac = teamActiveFactor(side) * latePush;
        var pShot = (baseShots[side] / 90) * fac;

        if (Math.random() < pShot) {
          var xgPerShot = baseLam[side] / baseShots[side];
          // Distribucion sesgada: muchos tiros chicos, algunos mano a mano
          var roll = Math.random();
          var shotXg;
          if (roll > 0.88) shotXg = clamp(xgPerShot * rand(2.2, 4.1), 0.19, 0.54);
          else if (roll > 0.55) shotXg = clamp(xgPerShot * rand(0.95, 1.9), 0.08, 0.24);
          else shotXg = clamp(xgPerShot * rand(0.25, 0.95), 0.025, 0.11);

          // Sutil ajuste Dixon-Coles para bajas anotaciones (0-0, 1-0, 0-1, 1-1)
          var dcMult = 1.0;
          if (gl === 0 && gv === 0) dcMult = 1.08;
          else if (gl <= 1 && gv <= 1) dcMult = 0.97;
          var gkMult = clamp(teamObj[opp].gkFactor || 1.0, 0.85, 1.18);
          var pGoal = clamp((shotXg * dcMult) / gkMult, 0.015, 0.68);

          var shooter = pickShooter(players[side].filter(function (p) { return !redMap[p.id]; }));
          var creator = pickTeammate(players[side].filter(function (p) { return !redMap[p.id]; }), shooter.id);
          var oppDef = pickOpponentDefender(players[opp].filter(function (p) { return !redMap[p.id]; }));
          var oppGk = players[opp][0];
          var z = sampleShotZone(teamObj[side], shotXg);

          var outKind;
          if (Math.random() < pGoal) {
            outKind = "goal";
            if (side === 0) gl++; else gv++;
          } else {
            var r2 = Math.random();
            var sotR = clamp(teamObj[side].sotRate || 0.34, 0.22, 0.50);
            if (r2 < sotR * 0.82) outKind = "saved";
            else if (r2 < sotR * 0.82 + 0.065) outKind = "post";
            else if (r2 < sotR * 0.82 + 0.27) outKind = "blocked";
            else outKind = "miss";
          }

          var isCorner = outKind !== "goal" && Math.random() < 0.22;
          rawEvents.push({
            min: dispMin,
            period: period,
            side: side,
            kind: outKind,
            isCorner: isCorner,
            xg: Number(shotXg.toFixed(3)),
            shooterId: shooter.id,
            shooterName: shooter.fullName,
            creatorId: creator.id,
            creatorName: creator.fullName,
            defId: oppDef.id,
            gkId: oppGk.id,
            ax: z.ax,
            ay: z.ay
          });
          // Evitar dos jugadas pegadas en el mismo minuto
          break;
        }
      }

      // Faltas destacadas / tarjetas / penal ocasional
      if (Math.random() < 0.052) {
        var fSide = Math.random() < 0.5 ? 0 : 1;
        var fOpp = 1 - fSide;
        var offender = pickOpponentDefender(players[fSide].filter(function (p) { return !redMap[p.id]; }));
        var victim = pickShooter(players[fOpp].filter(function (p) { return !redMap[p.id]; }));
        var inBoxPen = Math.random() < 0.022 && (gl + gv < 6);
        if (inBoxPen) {
          var penGoal = Math.random() < 0.77;
          if (penGoal) { if (fOpp === 0) gl++; else gv++; }
          var penKeeper = players[fSide][0];
          rawEvents.push({
            min: dispMin,
            period: period,
            side: fOpp,
            kind: "penalty",
            scored: penGoal,
            xg: 0.78,
            shooterId: victim.id,
            shooterName: victim.fullName,
            offenderId: offender.id,
            offenderName: offender.fullName,
            gkId: penKeeper.id,
            ax: 0.895,
            ay: 0.50
          });
        } else {
          var cardRoll = Math.random();
          if (cardRoll < 0.026 && redCnt[fSide] < 2) {
            redMap[offender.id] = true;
            redCnt[fSide]++;
            rawEvents.push({
              min: dispMin, period: period, side: fSide, kind: "red", secondYellow: false,
              offenderId: offender.id, offenderName: offender.fullName, victimId: victim.id,
              ax: rand(0.32, 0.72), ay: rand(0.16, 0.84)
            });
          } else if (cardRoll < 0.78) {
            yellowMap[offender.id] = (yellowMap[offender.id] || 0) + 1;
            var is2nd = yellowMap[offender.id] >= 2 && redCnt[fSide] < 2;
            if (is2nd) { redMap[offender.id] = true; redCnt[fSide]++; }
            rawEvents.push({
              min: dispMin, period: period, side: fSide, kind: is2nd ? "red" : "yellow", secondYellow: is2nd,
              offenderId: offender.id, offenderName: offender.fullName, victimId: victim.id,
              ax: rand(0.28, 0.76), ay: rand(0.14, 0.86)
            });
          } else {
            rawEvents.push({
              min: dispMin, period: period, side: fSide, kind: "foul",
              offenderId: offender.id, offenderName: offender.fullName, victimId: victim.id,
              ax: rand(0.28, 0.76), ay: rand(0.14, 0.86)
            });
          }
        }
      }
    }

    // Limitar excesos de tarjetas amarillas/faltas sueltas para ritmo limpio pero mantener goles/tiros
    var filtered = [];
    var nonShotCount = 0;
    rawEvents.forEach(function (ev) {
      if (ev.kind === "foul" && nonShotCount >= 5) return;
      if (ev.kind === "foul") nonShotCount++;
      filtered.push(ev);
    });

    // Insertar kickoff + halftime + fulltime y armar escenas continuas
    filtered.sort(function (a, b) { return a.min - b.min; });

    var scenes = [];
    var curMin = 0;
    var htDone = false;

    scenes.push({
      startMin: 0, endMin: 1, period: 1, kind: "kickoff", side: 0, key: false,
      durKey: 1.5, durFull: 2.2, label: "ARRANCA EL PARTIDO"
    });
    curMin = 1;

    function pushAmbient(toMin, period) {
      if (toMin <= curMin) return;
      var gap = toMin - curMin;
      var steps = Math.max(1, Math.min(3, Math.ceil(gap / 8)));
      for (var s = 0; s < steps; s++) {
        var m0 = curMin + (gap * s) / steps;
        var m1 = curMin + (gap * (s + 1)) / steps;
        var poss = (Math.random() < (exp.pL + 0.15)) ? 0 : 1;
        scenes.push({
          startMin: m0, endMin: m1, period: period, kind: "ambient", side: poss, key: false,
          durKey: clamp(gap / steps * 0.28, 0.55, 1.35),
          durFull: clamp(gap / steps * 0.75, 1.4, 3.2),
          seed: Math.random()
        });
      }
      curMin = toMin;
    }

    filtered.forEach(function (ev) {
      if (!htDone && ev.min > 45) {
        pushAmbient(45, 1);
        scenes.push({
          startMin: 45, endMin: 45, period: 1, kind: "halftime", side: 1, key: true,
          durKey: 1.7, durFull: 2.4, label: "ENTRETIEMPO", extra1: extra1
        });
        htDone = true;
      }
      pushAmbient(ev.min, ev.period);

      var isKey = ev.kind === "goal" || ev.kind === "saved" || ev.kind === "post" || ev.kind === "penalty" || ev.kind === "red" || ev.kind === "yellow" || ev.kind === "miss" || ev.kind === "blocked" || ev.kind === "foul";
      var durK = 3.2, durF = 4.4;
      if (ev.kind === "goal") { durK = 4.6; durF = 5.4; }
      else if (ev.kind === "penalty") { durK = 4.8; durF = 5.8; }
      else if (ev.kind === "red") { durK = 3.6; durF = 4.2; }
      else if (ev.kind === "foul" || ev.kind === "yellow") { durK = 2.6; durF = 3.4; }
      else if (ev.kind === "blocked" || ev.kind === "miss") { durK = 2.9; durF = 3.8; }

      scenes.push(Object.assign({}, ev, {
        startMin: ev.min,
        endMin: Math.min(totalMin, ev.min + 1),
        key: isKey,
        durKey: durK,
        durFull: durF,
        seed: Math.random()
      }));
      curMin = Math.min(totalMin, ev.min + 1);
    });

    if (!htDone) {
      pushAmbient(45, 1);
      scenes.push({ startMin: 45, endMin: 45, period: 1, kind: "halftime", side: 1, key: true, durKey: 1.6, durFull: 2.4, label: "ENTRETIEMPO", extra1: extra1 });
    }
    pushAmbient(totalMin, 2);
    scenes.push({ startMin: totalMin, endMin: totalMin, period: 2, kind: "fulltime", side: 0, key: true, durKey: 1.4, durFull: 1.8, label: "FINAL DEL PARTIDO" });

    // Calcular posesion base realista segun fuerza
    var posBaseL = Math.round(clamp(50 + (exp.lamL - exp.lamV) * 11 + (Math.random() * 6 - 3), 36, 65));

    // Reiniciar yellow/red en objetos de jugadores antes de reproducir
    players[0].concat(players[1]).forEach(function (p) { p.yellow = 0; p.red = false; p.exitTarget = null; });

    return {
      home: home,
      away: away,
      neutral: neutral,
      exp: exp,
      kits: kits,
      forms: [lHome.formName, lAway.formName],
      playersBySide: players,
      playersAll: lHome.players.concat(lAway.players),
      extra1: extra1,
      extra2: extra2,
      totalMin: totalMin,
      scenes: scenes,
      targetPosL: posBaseL,
      baseFouls: [Math.round(rand(7, 11)), Math.round(rand(7, 11))],
      baseCorners: [Math.round(rand(2, 4)), Math.round(rand(2, 4))]
    };
  }

  function findPlayerById(match, id) {
    for (var i = 0; i < match.playersAll.length; i++) {
      if (match.playersAll[i].id === id) return match.playersAll[i];
    }
    return match.playersAll[0];
  }

  // =========================================================
  // ESTADO VIVO DE REPRODUCCION Y COMMIT DE EVENTOS
  // =========================================================
  function createSimState(match) {
    return {
      sceneIdx: 0,
      sceneTime: 0,
      displayMin: 0,
      period: 1,
      finished: false,
      committed: {},
      score: [0, 0],
      xg: [0, 0],
      shots: [0, 0],
      sot: [0, 0],
      fouls: [0, 0],
      yellows: [0, 0],
      reds: [0, 0],
      corners: [0, 0],
      feed: [],
      markers: [],
      ballX: 0.5,
      ballY: 0.5,
      ballZ: 0,
      ballTrail: [],
      banner: null,
      bannerTimer: 0,
      netShake: [0, 0],  // left goal, right goal
      pulseFx: null
    };
  }

  function showBanner(text, sub, kind, dur) {
    if (!st.sim) return;
    st.sim.banner = { text: text, sub: sub || "", kind: kind || "info" };
    st.sim.bannerTimer = dur || 2.1;
    renderBannerEl();
  }

  function commitScene(idx, silent) {
    var m = st.match, s = st.sim;
    if (!m || !s || s.committed[idx]) return;
    s.committed[idx] = true;
    var sc = m.scenes[idx];
    if (!sc) return;

    var tName = sc.side === 0 ? m.home.name : m.away.name;
    var oppName = sc.side === 0 ? m.away.name : m.home.name;
    var minTag = sc.min ? (sc.min > 90 ? "90+" + (sc.min - 90) + "'" : sc.min + "'") : (sc.endMin >= 90 ? "90+'" : Math.round(sc.endMin) + "'");

    if (sc.kind === "kickoff") {
      if (!silent) { playSfx("whistle"); showBanner("ARRANCA EL PARTIDO", m.home.name + " vs " + m.away.name, "info", 1.8); }
      s.feed.unshift({ min: "0'", cls: "", html: "Arranca el partido entre <strong>" + esc(m.home.name) + "</strong> y <strong>" + esc(m.away.name) + "</strong>." });
    } else if (sc.kind === "halftime") {
      s.period = 2;
      if (!silent) { playSfx("whistle"); showBanner("ENTRETIEMPO", s.score[0] + " - " + s.score[1] + " · Cambian de lado", "info", 1.7); }
      s.feed.unshift({ min: "45'", cls: "", html: "<strong>Entretiempo.</strong> Parcial: " + s.score[0] + " - " + s.score[1] + "." });
    } else if (sc.kind === "goal") {
      s.score[sc.side]++;
      s.shots[sc.side]++;
      s.sot[sc.side]++;
      s.xg[sc.side] += sc.xg || 0.2;
      s.markers.push({ min: sc.min, cls: "m-goal", side: sc.side });
      var goalTxt = "<strong>¡GOL de " + esc(tName) + "!</strong> " + esc(sc.shooterName) + " (xG " + (sc.xg || 0).toFixed(2) + ") · " + s.score[0] + "-" + s.score[1];
      s.feed.unshift({ min: minTag, cls: "ev-goal", html: goalTxt });
      if (!silent) { playSfx("goal"); showBanner("¡GOOOL!", sc.shooterName + " · " + tName, "goal", 2.3); }
    } else if (sc.kind === "saved") {
      s.shots[sc.side]++;
      s.sot[sc.side]++;
      s.xg[sc.side] += sc.xg || 0.12;
      if (sc.isCorner) s.corners[sc.side]++;
      s.feed.unshift({ min: minTag, cls: "ev-saved", html: "Atajada del arquero de " + esc(oppName) + " ante <strong>" + esc(sc.shooterName) + "</strong> (xG " + (sc.xg || 0).toFixed(2) + ")" + (sc.isCorner ? " · Córner." : ".") });
      if (!silent) showBanner("¡ATAJADÓN!", "Remate de " + sc.shooterName, "saved", 1.4);
    } else if (sc.kind === "post") {
      s.shots[sc.side]++;
      s.xg[sc.side] += sc.xg || 0.14;
      s.feed.unshift({ min: minTag, cls: "ev-post", html: "<strong>¡Al palo!</strong> Se salvó " + esc(oppName) + " tras el remate de " + esc(sc.shooterName) + "." });
      if (!silent) { playSfx("post"); showBanner("¡PALO!", sc.shooterName + " lo tuvo", "post", 1.6); }
    } else if (sc.kind === "blocked") {
      s.shots[sc.side]++;
      s.xg[sc.side] += sc.xg || 0.07;
      if (sc.isCorner) s.corners[sc.side]++;
      s.feed.unshift({ min: minTag, cls: "", html: "Remate bloqueado de " + esc(sc.shooterName) + " (" + esc(tName) + ")." });
    } else if (sc.kind === "miss") {
      s.shots[sc.side]++;
      s.xg[sc.side] += sc.xg || 0.08;
      s.feed.unshift({ min: minTag, cls: "", html: "Se fue desviado el disparo de " + esc(sc.shooterName) + " (" + esc(tName) + ")." });
    } else if (sc.kind === "penalty") {
      s.shots[sc.side]++;
      s.xg[sc.side] += 0.78;
      if (sc.scored) {
        s.score[sc.side]++;
        s.sot[sc.side]++;
        s.markers.push({ min: sc.min, cls: "m-goal", side: sc.side });
        s.feed.unshift({ min: minTag, cls: "ev-goal", html: "<strong>¡GOL de penal!</strong> " + esc(sc.shooterName) + " convierte para " + esc(tName) + " (" + s.score[0] + "-" + s.score[1] + ")." });
        if (!silent) { playSfx("goal"); showBanner("¡GOL DE PENAL!", sc.shooterName + " · " + tName, "goal", 2.3); }
      } else {
        s.sot[sc.side]++;
        s.feed.unshift({ min: minTag, cls: "ev-saved", html: "<strong>¡Penal atajado/errado!</strong> " + esc(sc.shooterName) + " no pudo convertir para " + esc(tName) + "." });
        if (!silent) showBanner("¡FALLÓ EL PENAL!", sc.shooterName, "saved", 1.9);
      }
    } else if (sc.kind === "yellow") {
      s.fouls[sc.side]++;
      s.yellows[sc.side]++;
      s.markers.push({ min: sc.min, cls: "m-yellow", side: sc.side });
      var py = findPlayerById(m, sc.offenderId);
      if (py) py.yellow++;
      s.feed.unshift({ min: minTag, cls: "ev-yellow", html: "Amarilla para <strong>" + esc(sc.offenderName) + "</strong> (" + esc(tName) + ") por infracción." });
      if (!silent) { playSfx("whistle"); showBanner("AMARILLA", sc.offenderName + " (" + tName + ")", "yellow", 1.5); }
    } else if (sc.kind === "red") {
      s.fouls[sc.side]++;
      s.reds[sc.side]++;
      if (sc.secondYellow) s.yellows[sc.side]++;
      s.markers.push({ min: sc.min, cls: "m-red", side: sc.side });
      var pr = findPlayerById(m, sc.offenderId);
      if (pr) { pr.red = true; pr.exitTarget = { x: clamp(pr.x, 0.15, 0.85), y: pr.y < 0.5 ? -0.05 : 1.05 }; }
      s.feed.unshift({ min: minTag, cls: "ev-red", html: "<strong>¡ROJA!</strong> Expulsado " + esc(sc.offenderName) + " (" + esc(tName) + ")" + (sc.secondYellow ? " por doble amarilla." : ".") + " Quedan con 10." });
      if (!silent) { playSfx("whistle_long"); showBanner("¡EXPULSADO!", sc.offenderName + " (" + tName + ")", "red", 2.2); }
    } else if (sc.kind === "foul") {
      s.fouls[sc.side]++;
      s.feed.unshift({ min: minTag, cls: "", html: "Infracción de " + esc(sc.offenderName) + " (" + esc(tName) + "). Tiro libre." });
      if (!silent) playSfx("whistle");
    } else if (sc.kind === "fulltime") {
      s.finished = true;
      s.displayMin = m.totalMin;
      // Sumar faltas y corners de tramite para totales realistas de LPF
      s.fouls[0] = Math.max(s.fouls[0], m.baseFouls[0]);
      s.fouls[1] = Math.max(s.fouls[1], m.baseFouls[1]);
      s.corners[0] = Math.max(s.corners[0], m.baseCorners[0]);
      s.corners[1] = Math.max(s.corners[1], m.baseCorners[1]);
      s.feed.unshift({ min: "FT", cls: "", html: "<strong>Final del partido.</strong> " + esc(m.home.name) + " " + s.score[0] + " - " + s.score[1] + " " + esc(m.away.name) + "." });
      if (!silent) { playSfx("whistle_long"); showBanner("FINAL", s.score[0] + " - " + s.score[1], "info", 2.4); }
      st.playing = false;
    }

    if (!silent) {
      updateHudDom();
      renderTimelineMarkers();
      renderSideContent();
    }
  }

  function jumpToEnd() {
    if (!st.match || !st.sim) return;
    for (var i = 0; i < st.match.scenes.length; i++) {
      commitScene(i, true);
    }
    st.sim.sceneIdx = st.match.scenes.length - 1;
    st.sim.finished = true;
    st.sim.displayMin = st.match.totalMin;
    st.sim.period = 2;
    st.playing = false;
    showBanner("FINAL DEL PARTIDO", st.sim.score[0] + " - " + st.sim.score[1], "info", 2.2);
    updateHudDom();
    renderTimelineMarkers();
    renderSideContent();
    updateControlButtons();
  }

  // =========================================================
  // COREOGRAFIA TACTICA Y RENDER CANVAS (Capa 2)
  // =========================================================
  function stepFrame(dt) {
    var m = st.match, s = st.sim;
    if (!m || !s) return;

    // Decaer efectos visuales
    if (s.bannerTimer > 0) {
      s.bannerTimer -= dt;
      if (s.bannerTimer <= 0) { s.banner = null; renderBannerEl(); }
    }
    s.netShake[0] = Math.max(0, s.netShake[0] - dt * 2.4);
    s.netShake[1] = Math.max(0, s.netShake[1] - dt * 2.4);
    if (s.pulseFx) {
      s.pulseFx.t += dt;
      if (s.pulseFx.t > 0.75) s.pulseFx = null;
    }

    var sc = m.scenes[s.sceneIdx];
    if (!sc) return;

    var dur = (st.mode === "key" ? sc.durKey : sc.durFull) / st.speed;
    dur = Math.max(0.28, dur);

    if (st.playing && !s.finished) {
      s.sceneTime += dt;
      var prog = clamp(s.sceneTime / dur, 0, 1);
      s.displayMin = lerp(sc.startMin, sc.endMin, prog);
      s.period = sc.period;

      // Disparar efectos a mitad de escena (shot / collision / penalty kick)
      if (!sc._midFired) {
        if ((sc.kind === "goal" || sc.kind === "saved" || sc.kind === "post" || sc.kind === "miss" || sc.kind === "blocked") && prog >= 0.54) {
          sc._midFired = true;
          playSfx("kick");
        } else if (sc.kind === "penalty" && prog >= 0.28 && !sc._penAnnounced) {
          sc._penAnnounced = true;
          showBanner("¡PENAL!", (sc.side === 0 ? m.home.name : m.away.name) + " · Patea " + sc.shooterName, "penalty", 1.5);
        }
      }
      if (!sc._impactFired) {
        var attackRight = sc.period === 1 ? sc.side === 0 : sc.side === 1;
        var goalIdx = attackRight ? 1 : 0;
        if (sc.kind === "goal" && prog >= 0.74) {
          sc._impactFired = true;
          s.netShake[goalIdx] = 1.0;
          commitScene(s.sceneIdx, false);
        } else if (sc.kind === "post" && prog >= 0.73) {
          sc._impactFired = true;
          s.netShake[goalIdx] = 0.6;
          commitScene(s.sceneIdx, false);
        } else if ((sc.kind === "saved" || sc.kind === "miss" || sc.kind === "blocked") && prog >= 0.76) {
          sc._impactFired = true;
          commitScene(s.sceneIdx, false);
        } else if (sc.kind === "penalty" && prog >= 0.70) {
          sc._impactFired = true;
          if (sc.scored) s.netShake[goalIdx] = 1.0;
          commitScene(s.sceneIdx, false);
        } else if ((sc.kind === "yellow" || sc.kind === "red" || sc.kind === "foul") && prog >= 0.44) {
          sc._impactFired = true;
          var fp = toPitch(sc.ax, sc.ay, sc.side, sc.period);
          s.pulseFx = { x: fp.x, y: fp.y, t: 0, color: sc.kind === "red" ? "#ef4444" : (sc.kind === "yellow" ? "#facc15" : "#ffffff") };
          commitScene(s.sceneIdx, false);
        }
      }

      if (prog >= 1) {
        commitScene(s.sceneIdx, false);
        if (s.sceneIdx < m.scenes.length - 1) {
          s.sceneIdx++;
          s.sceneTime = 0;
        }
      }
      updateClockDom();
    }

    // Actualizar posiciones objetivo de pelota y jugadores
    updatePositions(dt, sc, clamp(s.sceneTime / dur, 0, 1));
  }

  function updatePositions(dt, sc, prog) {
    var m = st.match, s = st.sim;
    var bx = s.ballX, by = s.ballY, bz = 0;
    var actorTargets = {};

    var side = sc.side || 0;
    var opp = 1 - side;
    var period = sc.period || s.period;
    var attackRight = period === 1 ? side === 0 : side === 1;
    var goalX = attackRight ? 0.995 : 0.005;

    if (sc.kind === "kickoff" || sc.kind === "halftime" || sc.kind === "fulltime") {
      bx = 0.5; by = 0.5; bz = 0;
    } else if (sc.kind === "ambient") {
      var wave = (sc.seed - 0.5) * 0.25;
      var axA = 0.36 + Math.sin(prog * Math.PI * 2 + sc.seed * 6) * 0.16;
      var ayA = 0.50 + Math.cos(prog * Math.PI * 1.5 + sc.seed * 8) * 0.26 + wave;
      var pt = toPitch(clamp(axA, 0.2, 0.72), clamp(ayA, 0.14, 0.86), side, period);
      bx = pt.x; by = pt.y;
      bz = Math.abs(Math.sin(prog * Math.PI * 3)) * 0.12;
      var carrier = m.playersBySide[side].filter(function (p) { return !p.red && p.role !== "ARQ"; });
      if (carrier.length) {
        var cP = carrier[Math.floor(sc.seed * carrier.length) % carrier.length];
        actorTargets[cP.id] = { x: bx, y: by };
      }
    } else if (sc.kind === "goal" || sc.kind === "saved" || sc.kind === "post" || sc.kind === "miss" || sc.kind === "blocked") {
      var pMid = toPitch(0.46 + (sc.seed - 0.5) * 0.1, 0.5 + (sc.seed - 0.5) * 0.35, side, period);
      var pShot = toPitch(sc.ax, sc.ay, side, period);
      var aimY = sc.kind === "miss" ? (sc.seed > 0.5 ? 0.38 : 0.62) : (sc.kind === "post" ? (sc.seed > 0.5 ? 0.448 : 0.552) : (0.46 + (sc.seed - 0.5) * 0.065));
      var pGoal = { x: sc.kind === "blocked" ? lerp(pShot.x, goalX, 0.34) : (sc.kind === "saved" ? (attackRight ? 0.968 : 0.032) : goalX), y: aimY };

      if (prog < 0.30) {
        var t0 = easeInOut(prog / 0.30);
        bx = lerp(0.5, pMid.x, t0); by = lerp(0.5, pMid.y, t0);
        actorTargets[sc.creatorId] = { x: pMid.x, y: pMid.y };
        actorTargets[sc.shooterId] = { x: lerp(pMid.x, pShot.x, 0.55), y: lerp(pMid.y, pShot.y, 0.55) };
      } else if (prog < 0.54) {
        var t1 = easeInOut((prog - 0.30) / 0.24);
        bx = lerp(pMid.x, pShot.x, t1); by = lerp(pMid.y, pShot.y, t1);
        bz = Math.sin(t1 * Math.PI) * 0.32;
        actorTargets[sc.creatorId] = { x: pMid.x, y: pMid.y };
        actorTargets[sc.shooterId] = { x: pShot.x, y: pShot.y };
        actorTargets[sc.defId] = { x: lerp(pShot.x, goalX, 0.32), y: lerp(pShot.y, 0.5, 0.25) };
      } else if (prog < 0.75) {
        var t2 = easeOutCubic((prog - 0.54) / 0.21);
        bx = lerp(pShot.x, pGoal.x, t2); by = lerp(pShot.y, pGoal.y, t2);
        bz = Math.sin(t2 * Math.PI) * 0.45;
        actorTargets[sc.shooterId] = { x: pShot.x, y: pShot.y };
        actorTargets[sc.gkId] = { x: attackRight ? 0.97 : 0.03, y: lerp(0.5, pGoal.y, t2 * 0.85) };
        if (sc.kind === "blocked") actorTargets[sc.defId] = { x: pGoal.x, y: pGoal.y };
      } else {
        var t3 = (prog - 0.75) / 0.25;
        if (sc.kind === "goal") {
          bx = pGoal.x; by = pGoal.y;
          // Festejo hacia el corner!
          var celX = attackRight ? 0.86 : 0.14;
          var celY = sc.ay < 0.5 ? 0.14 : 0.86;
          actorTargets[sc.shooterId] = { x: lerp(pShot.x, celX, t3), y: lerp(pShot.y, celY, t3) };
          actorTargets[sc.creatorId] = { x: lerp(pMid.x, celX, t3 * 0.75), y: lerp(pMid.y, celY, t3 * 0.75) };
        } else if (sc.kind === "post") {
          bx = lerp(pGoal.x, pShot.x + (attackRight ? -0.14 : 0.14), easeOutCubic(t3));
          by = lerp(pGoal.y, pGoal.y + (sc.seed > 0.5 ? -0.14 : 0.14), easeOutCubic(t3));
          bz = (1 - t3) * 0.35;
        } else if (sc.kind === "saved") {
          bx = lerp(pGoal.x, attackRight ? 0.92 : 0.08, t3);
          by = lerp(pGoal.y, pGoal.y + (sc.seed > 0.5 ? -0.11 : 0.11), t3);
        } else {
          bx = pGoal.x; by = pGoal.y;
        }
      }
    } else if (sc.kind === "penalty") {
      var spot = toPitch(0.895, 0.50, side, period);
      var aimPY = sc.scored ? (sc.seed > 0.5 ? 0.455 : 0.545) : (sc.seed > 0.5 ? 0.44 : 0.56);
      var pLine = { x: attackRight ? 0.972 : 0.028, y: 0.50 };
      var runStart = { x: attackRight ? spot.x - 0.055 : spot.x + 0.055, y: 0.52 };
      // Todos fuera del area
      m.playersAll.forEach(function (pl) {
        if (pl.red || pl.id === sc.shooterId || pl.id === sc.gkId) return;
        var outX = attackRight ? rand(0.76, 0.82) : rand(0.18, 0.24);
        var edgeY = 0.24 + ((pl.idx * 0.055) % 0.52);
        actorTargets[pl.id] = { x: outX, y: edgeY };
      });
      actorTargets[sc.gkId] = pLine;
      if (prog < 0.35) {
        bx = spot.x; by = spot.y;
        actorTargets[sc.shooterId] = runStart;
      } else if (prog < 0.55) {
        var rT = easeInOut((prog - 0.35) / 0.20);
        bx = spot.x; by = spot.y;
        actorTargets[sc.shooterId] = { x: lerp(runStart.x, spot.x, rT), y: lerp(runStart.y, spot.y, rT) };
      } else if (prog < 0.72) {
        var kT = easeOutCubic((prog - 0.55) / 0.17);
        bx = lerp(spot.x, goalX, kT); by = lerp(spot.y, aimPY, kT);
        bz = Math.sin(kT * Math.PI) * 0.25;
        actorTargets[sc.gkId] = { x: pLine.x, y: lerp(0.50, sc.scored ? (aimPY > 0.5 ? 0.455 : 0.545) : aimPY, kT) };
      } else {
        bx = goalX; by = aimPY;
        if (sc.scored) {
          actorTargets[sc.shooterId] = { x: attackRight ? 0.82 : 0.18, y: 0.25 };
        }
      }
    } else if (sc.kind === "yellow" || sc.kind === "red" || sc.kind === "foul") {
      var pf = toPitch(sc.ax, sc.ay, side, period);
      bx = pf.x; by = pf.y;
      var runOff = (prog < 0.42) ? (1 - prog / 0.42) * 0.08 : 0;
      actorTargets[sc.victimId] = { x: pf.x + (attackRight ? -runOff : runOff), y: pf.y };
      actorTargets[sc.offenderId] = { x: pf.x + (attackRight ? runOff : -runOff), y: pf.y + (prog < 0.42 ? 0.04 : 0.025) };
    }

    s.ballX = lerp(s.ballX, bx, Math.min(1, dt * 11));
    s.ballY = lerp(s.ballY, by, Math.min(1, dt * 11));
    s.ballZ = lerp(s.ballZ, bz, Math.min(1, dt * 10));
    s.ballTrail.push({ x: s.ballX, y: s.ballY, z: s.ballZ });
    if (s.ballTrail.length > 14) s.ballTrail.shift();

    // Mover 22 jugadores hacia sus anclas tacticas dinamicas
    var moveRate = Math.min(1, dt * (sc.kind === "ambient" ? 3.5 : 5.6));
    var shiftX = (s.ballX - 0.5) * 0.40;
    var shiftY = (s.ballY - 0.5) * 0.26;

    for (var i = 0; i < m.playersAll.length; i++) {
      var p = m.playersAll[i];
      if (p.red) {
        if (p.exitTarget) {
          p.x = lerp(p.x, p.exitTarget.x, dt * 1.4);
          p.y = lerp(p.y, p.exitTarget.y, dt * 1.4);
        }
        continue;
      }

      var tx, ty;
      if (actorTargets[p.id]) {
        tx = actorTargets[p.id].x;
        ty = actorTargets[p.id].y;
      } else {
        var attackR = period === 1 ? p.side === 0 : p.side === 1;
        var ax = p.baseX, ay = p.baseY;
        var bxHome = attackR ? ax : 1 - ax;
        var byHome = attackR ? ay : 1 - ay;
        if (p.role === "ARQ") {
          tx = attackR ? 0.036 : 0.964;
          ty = clamp(0.5 + (s.ballY - 0.5) * 0.16, 0.40, 0.60);
        } else {
          // Desplazamiento tactico + compactacion
          var push = p.side === sc.side ? (attackR ? 0.055 : -0.055) : (attackR ? -0.045 : 0.045);
          tx = clamp(bxHome + shiftX + push, 0.07, 0.93);
          ty = clamp(byHome + shiftY, 0.07, 0.93);
        }
      }
      p.x = lerp(p.x, tx, moveRate);
      p.y = lerp(p.y, ty, moveRate);
    }
  }

  function renderCanvas() {
    var cv = st.canvasEl, ctx = st.ctx, m = st.match, s = st.sim;
    if (!cv || !ctx || !m || !s) return;

    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var rect = cv.getBoundingClientRect();
    var w = Math.max(300, Math.round(rect.width));
    var h = Math.round((w * 68) / 105);
    if (cv.width !== w * dpr || cv.height !== h * dpr) {
      cv.width = w * dpr;
      cv.height = h * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var padX = w * 0.042;
    var padY = h * 0.055;
    var pw = w - padX * 2;
    var ph = h - padY * 2;

    function px(nx) { return padX + nx * pw; }
    function py(ny) { return padY + ny * ph; }

    // 1) Cesped con franjas tipo estadio
    ctx.fillStyle = "#114728";
    ctx.fillRect(0, 0, w, h);
    var stripes = 12;
    var sw = pw / stripes;
    for (var i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? "#186a3b" : "#145a32";
      ctx.fillRect(padX + i * sw, padY, sw + 0.5, ph);
    }

    // 2) Lineas reglamentarias
    ctx.strokeStyle = "rgba(255,255,255,0.78)";
    ctx.lineWidth = Math.max(1.1, w * 0.0022);
    ctx.strokeRect(padX, padY, pw, ph);

    // Mitad de cancha + circulo central
    ctx.beginPath(); ctx.moveTo(px(0.5), padY); ctx.lineTo(px(0.5), padY + ph); ctx.stroke();
    var rMid = (9.15 / 105) * pw;
    ctx.beginPath(); ctx.arc(px(0.5), py(0.5), rMid, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.beginPath(); ctx.arc(px(0.5), py(0.5), 2.5, 0, Math.PI * 2); ctx.fill();

    // Areas grandes y chicas
    var boxW = (16.5 / 105) * pw, boxH = (40.32 / 68) * ph;
    var sixW = (5.5 / 105) * pw, sixH = (18.32 / 68) * ph;
    ctx.strokeRect(padX, py(0.5) - boxH / 2, boxW, boxH);
    ctx.strokeRect(padX, py(0.5) - sixH / 2, sixW, sixH);
    ctx.strokeRect(padX + pw - boxW, py(0.5) - boxH / 2, boxW, boxH);
    ctx.strokeRect(padX + pw - sixW, py(0.5) - sixH / 2, sixW, sixH);

    // Puntos penales + medialunas
    var pSpotL = px(11 / 105), pSpotR = px(1 - 11 / 105);
    ctx.beginPath(); ctx.arc(pSpotL, py(0.5), 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(pSpotR, py(0.5), 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(pSpotL, py(0.5), rMid, -0.66, 0.66); ctx.stroke();
    ctx.beginPath(); ctx.arc(pSpotR, py(0.5), rMid, Math.PI - 0.66, Math.PI + 0.66); ctx.stroke();

    // Arcos con animacion de red al hacer gol
    var gH = (7.32 / 68) * ph, gD = padX * 0.56;
    var shL = Math.sin(s.netShake[0] * 35) * s.netShake[0] * 4;
    var shR = Math.sin(s.netShake[1] * 35) * s.netShake[1] * 4;
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = Math.max(1.5, w * 0.0028);
    ctx.fillRect(padX - gD + shL, py(0.5) - gH / 2, gD, gH);
    ctx.strokeRect(padX - gD + shL, py(0.5) - gH / 2, gD, gH);
    ctx.fillRect(padX + pw + shR, py(0.5) - gH / 2, gD, gH);
    ctx.strokeRect(padX + pw + shR, py(0.5) - gH / 2, gD, gH);

    // 3) Onda de falta / tarjeta
    if (s.pulseFx) {
      var pf = s.pulseFx;
      var rad = 6 + pf.t * 42;
      ctx.save();
      ctx.strokeStyle = pf.color;
      ctx.globalAlpha = Math.max(0, 1 - pf.t / 0.75);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(px(pf.x), py(pf.y), rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 4) Jugadores (22 circulitos con dorsal + apellido)
    var pR = clamp(w * 0.0175, 8.5, 13.5);
    var showLabels = w >= 330;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    for (var j = 0; j < m.playersAll.length; j++) {
      var pl = m.playersAll[j];
      var cx = px(pl.x), cy = py(pl.y);
      if (cy < -18 || cy > h + 18) continue;

      ctx.save();
      if (pl.red) ctx.globalAlpha = 0.4;

      // Sombra
      ctx.fillStyle = "rgba(0,0,0,0.34)";
      ctx.beginPath(); ctx.ellipse(cx, cy + pR * 0.8, pR * 0.85, pR * 0.36, 0, 0, Math.PI * 2); ctx.fill();

      // Circulo camiseta (ARQ con buzo distinto)
      var fillC = pl.role === "ARQ" ? (pl.side === 0 ? "#84cc16" : "#a855f7") : pl.kit.p;
      var rimC = pl.role === "ARQ" ? "#0f172a" : pl.kit.s;
      var txtC = pl.role === "ARQ" ? "#0f172a" : pl.kit.t;

      ctx.fillStyle = fillC;
      ctx.beginPath(); ctx.arc(cx, cy, pR, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = Math.max(1.8, pR * 0.22);
      ctx.strokeStyle = rimC;
      ctx.stroke();

      // Dorsal
      ctx.fillStyle = txtC;
      ctx.font = "900 " + Math.round(pR * 0.92) + "px system-ui, -apple-system, sans-serif";
      ctx.fillText(String(pl.num), cx, cy + 0.5);

      // Tarjeta amarilla chiquita sobre el borde
      if (pl.yellow > 0 && !pl.red) {
        ctx.fillStyle = "#fde047";
        ctx.strokeStyle = "#111";
        ctx.lineWidth = 0.8;
        ctx.fillRect(cx + pR * 0.52, cy - pR * 0.98, 5, 7);
        ctx.strokeRect(cx + pR * 0.52, cy - pR * 0.98, 5, 7);
      }

      // Apellido debajo
      if (showLabels && !pl.red) {
        var fSize = Math.max(8, Math.round(w * 0.0112));
        ctx.font = "800 " + fSize + "px system-ui, -apple-system, sans-serif";
        var lbl = pl.name;
        var tw = ctx.measureText(lbl).width;
        var lx = cx, ly = cy + pR + fSize * 0.78;
        ctx.fillStyle = "rgba(6,18,12,0.72)";
        ctx.fillRect(lx - tw / 2 - 2.5, ly - fSize * 0.58, tw + 5, fSize * 1.15);
        ctx.fillStyle = "#f1f5f9";
        ctx.fillText(lbl, lx, ly + 0.3);
      }
      ctx.restore();
    }

    // 5) Rastro + pelota
    if (s.ballTrail.length > 1) {
      for (var t = 1; t < s.ballTrail.length; t++) {
        var a = s.ballTrail[t - 1], b = s.ballTrail[t];
        ctx.strokeStyle = "rgba(255,255,255," + ((t / s.ballTrail.length) * 0.42).toFixed(2) + ")";
        ctx.lineWidth = Math.max(1, (t / s.ballTrail.length) * 3.5);
        ctx.beginPath();
        ctx.moveTo(px(a.x), py(a.y) - a.z * 14);
        ctx.lineTo(px(b.x), py(b.y) - b.z * 14);
        ctx.stroke();
      }
    }
    var bx = px(s.ballX), by = py(s.ballY);
    var br = clamp(w * 0.0085, 4.2, 6.2);
    ctx.fillStyle = "rgba(0,0,0,0.42)";
    ctx.beginPath(); ctx.ellipse(bx, by + 2.5, br * 0.9, br * 0.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(bx, by - s.ballZ * 14, br + s.ballZ * 1.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }

  function loop(ts) {
    if (!st.overlayEl || st.overlayEl.classList.contains("hidden")) { st.rafId = 0; return; }
    if (!st.lastTs) st.lastTs = ts;
    var dt = clamp((ts - st.lastTs) / 1000, 0, 0.05);
    st.lastTs = ts;
    stepFrame(dt);
    renderCanvas();
    st.rafId = requestAnimationFrame(loop);
  }

  // =========================================================
  // INTERFAZ MODAL Y CONTROLES
  // =========================================================
  function renderBannerEl() {
    if (!st.overlayEl) return;
    var el = st.overlayEl.querySelector("#sv-banner");
    if (!el) return;
    var b = st.sim && st.sim.banner;
    if (!b) { el.className = "sv-banner"; el.innerHTML = ""; return; }
    el.className = "sv-banner show kind-" + b.kind;
    el.innerHTML = esc(b.text) + (b.sub ? '<span class="sv-banner-sub">' + esc(b.sub) + "</span>" : "");
  }

  function updateClockDom() {
    if (!st.overlayEl || !st.sim || !st.match) return;
    var minInt = Math.floor(st.sim.displayMin);
    var txt;
    if (st.sim.finished) txt = "FT";
    else if (minInt > 90) txt = "90+" + (minInt - 90) + "'";
    else txt = minInt + "'";
    var cl = st.overlayEl.querySelector("#sv-clock");
    if (cl) cl.textContent = txt;
    var fill = st.overlayEl.querySelector("#sv-tl-fill");
    if (fill) fill.style.width = clamp((st.sim.displayMin / st.match.totalMin) * 100, 0, 100).toFixed(1) + "%";
  }

  function renderTimelineMarkers() {
    if (!st.overlayEl || !st.sim || !st.match) return;
    var wrap = st.overlayEl.querySelector("#sv-tl-marks");
    if (!wrap) return;
    wrap.innerHTML = st.sim.markers.map(function (mk) {
      var pct = clamp((mk.min / st.match.totalMin) * 100, 1, 99).toFixed(1);
      return '<span class="sv-tl-mark ' + mk.cls + '" style="left:' + pct + '%"></span>';
    }).join("");
  }

  function updateHudDom() {
    if (!st.overlayEl || !st.sim || !st.match) return;
    var s = st.sim, m = st.match;
    var q = function (sel) { return st.overlayEl.querySelector(sel); };
    var scEl = q("#sv-score"); if (scEl) scEl.textContent = s.score[0] + " - " + s.score[1];
    var xgEl = q("#sv-xg-live"); if (xgEl) xgEl.textContent = "xG " + s.xg[0].toFixed(2) + " — " + s.xg[1].toFixed(2);
    var liveB = q("#sv-live-badge");
    if (liveB) {
      liveB.textContent = s.finished ? "FINAL" : "EN VIVO";
      liveB.classList.toggle("is-ft", s.finished);
    }
    var rH = q("#sv-home-reds");
    if (rH) rH.innerHTML = s.reds[0] > 0 ? '<span class="sv-red-pill">' + s.reds[0] + " ROJA</span>" : "";
    var rA = q("#sv-away-reds");
    if (rA) rA.innerHTML = s.reds[1] > 0 ? '<span class="sv-red-pill">' + s.reds[1] + " ROJA</span>" : "";
    updateClockDom();
  }

  function statRowHtml(lbl, a, b, isFloat) {
    var va = isFloat ? a.toFixed(2) : String(a);
    var vb = isFloat ? b.toFixed(2) : String(b);
    var sum = a + b;
    var pl = sum > 0 ? (a / sum) * 100 : 50;
    return '<div class="sv-stat-row">' +
      '<div class="sv-stat-nums"><span class="l">' + va + '</span><span class="lbl">' + lbl + '</span><span class="r">' + vb + '</span></div>' +
      '<div class="sv-stat-track"><span class="bar-l" style="width:' + pl.toFixed(1) + '%"></span><span class="bar-r" style="width:' + (100 - pl).toFixed(1) + '%"></span></div>' +
    '</div>';
  }

  function renderSideContent() {
    if (!st.overlayEl || !st.sim || !st.match) return;
    var body = st.overlayEl.querySelector("#sv-side-body");
    if (!body) return;
    st.overlayEl.querySelectorAll(".sv-side-tab").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-svt") === st.sideTab);
    });

    var s = st.sim, m = st.match;
    if (st.sideTab === "feed") {
      body.innerHTML = '<div class="sv-feed">' +
        (s.feed.length
          ? s.feed.slice(0, 60).map(function (ev) {
              return '<div class="sv-ev ' + ev.cls + '"><span class="sv-ev-min">' + esc(ev.min) + '</span><span class="sv-ev-txt">' + ev.html + '</span></div>';
            }).join("")
          : '<div style="color:#8db09e;font-size:12px;padding:10px;text-align:center">Esperando el pitazo inicial…</div>') +
      '</div>';
      return;
    }

    var e = m.exp;
    var pL = Math.round(e.pL * 100), pE = Math.round(e.pE * 100), pV = Math.max(0, 100 - pL - pE);
    var ftHtml = "";
    if (s.finished) {
      var res = s.score[0] > s.score[1] ? "L" : (s.score[0] < s.score[1] ? "V" : "E");
      var fav = (e.pL >= e.pE && e.pL >= e.pV) ? "L" : (e.pV >= e.pL && e.pV >= e.pE ? "V" : "E");
      var msg = res === fav
        ? "Se cumplió el favorito del modelo."
        : (res === "E" ? "Empate cerrado en cancha." : "¡Sorpresa! Ganó el no favorito.");
      ftHtml = '<div class="sv-ft-note">' + msg + "</div>";
    }

    body.innerHTML = '<div class="sv-stats">' +
      statRowHtml("Posesión %", m.targetPosL, 100 - m.targetPosL, false) +
      statRowHtml("xG", s.xg[0], s.xg[1], true) +
      statRowHtml("Tiros", s.shots[0], s.shots[1], false) +
      statRowHtml("Al arco", s.sot[0], s.sot[1], false) +
      statRowHtml("Córners", s.corners[0], s.corners[1], false) +
      statRowHtml("Faltas", s.fouls[0], s.fouls[1], false) +
      statRowHtml("Amarillas", s.yellows[0], s.yellows[1], false) +
      statRowHtml("Rojas", s.reds[0], s.reds[1], false) +
      '<div class="sv-model-box">' +
        '<div class="sv-model-title">Pronóstico previo (Dixon-Coles)</div>' +
        '<div>xG esperado: <strong>' + e.lamL.toFixed(2) + ' — ' + e.lamV.toFixed(2) + '</strong></div>' +
        '<div class="sv-prob-strip">' +
          '<span style="width:' + pL + '%;background:#38bdf8"></span>' +
          '<span style="width:' + pE + '%;background:#94a3b8"></span>' +
          '<span style="width:' + pV + '%;background:#fbbf24"></span>' +
        '</div>' +
        '<div class="sv-prob-labels">' +
          '<span style="color:#7dd3fc">L ' + pL + '%</span>' +
          '<span style="color:#cbd5e1">E ' + pE + '%</span>' +
          '<span style="color:#fde68a">V ' + pV + '%</span>' +
        '</div>' +
        ftHtml +
      '</div>' +
    '</div>';
  }

  function updateControlButtons() {
    if (!st.overlayEl) return;
    var playB = st.overlayEl.querySelector("#sv-play");
    if (playB) playB.textContent = st.playing ? "⏸ Pausa" : (st.sim && st.sim.finished ? "▶ Repetir" : "▶ Seguir");
    var mKey = st.overlayEl.querySelector("#sv-mode-key");
    var mFull = st.overlayEl.querySelector("#sv-mode-full");
    if (mKey) mKey.classList.toggle("active", st.mode === "key");
    if (mFull) mFull.classList.toggle("active", st.mode === "full");
    st.overlayEl.querySelectorAll("[data-sv-spd]").forEach(function (b) {
      b.classList.toggle("active", Number(b.getAttribute("data-sv-spd")) === st.speed);
    });
    var snd = st.overlayEl.querySelector("#sv-sound");
    if (snd) snd.textContent = st.muted ? "🔇" : "🔊";
    var vb = st.overlayEl.querySelector("#sv-venue");
    if (vb) vb.textContent = st.neutral ? "Cancha neutral" : "Con localía";
  }

  function populateTeamSelectors() {
    if (!st.overlayEl) return;
    var sH = st.overlayEl.querySelector("#sv-sel-home");
    var sA = st.overlayEl.querySelector("#sv-sel-away");
    if (!sH || !sA) return;
    var opts = st.teams.map(function (t) { return '<option value="' + esc(t.name) + '">' + esc(t.name) + '</option>'; }).join("");
    sH.innerHTML = opts;
    sA.innerHTML = opts;
    sH.value = st.homeName;
    sA.value = st.awayName;
  }

  function startNewMatch() {
    var home = findTeam(st.homeName);
    var away = findTeam(st.awayName);
    if (!home || !away) return;
    if (home.key === away.key && st.teams.length > 1) {
      away = st.teams.find(function (t) { return t.key !== home.key; }) || away;
      st.awayName = away.name;
    }
    st.homeName = home.name;
    st.awayName = away.name;

    st.match = generateMatchScript(home, away, st.neutral);
    st.sim = createSimState(st.match);
    st.playing = true;
    st.lastTs = 0;

    var q = function (sel) { return st.overlayEl.querySelector(sel); };
    var hn = q("#sv-home-name"); if (hn) hn.textContent = home.name;
    var an = q("#sv-away-name"); if (an) an.textContent = away.name;
    var hf = q("#sv-home-form"); if (hf) hf.textContent = st.match.forms[0];
    var af = q("#sv-away-form"); if (af) af.textContent = st.match.forms[1];
    var hs = q("#sv-home-shield"); if (hs) { hs.src = home.shield || ""; hs.style.display = home.shield ? "" : "none"; }
    var as = q("#sv-away-shield"); if (as) { as.src = away.shield || ""; as.style.display = away.shield ? "" : "none"; }
    var hsw = q("#sv-home-sw"); if (hsw) hsw.style.background = st.match.kits.home.p;
    var asw = q("#sv-away-sw"); if (asw) asw.style.background = st.match.kits.away.p;

    populateTeamSelectors();
    updateHudDom();
    renderTimelineMarkers();
    renderSideContent();
    updateControlButtons();
    renderBannerEl();

    if (!st.rafId) st.rafId = requestAnimationFrame(loop);
  }

  function ensureOverlay() {
    if (st.overlayEl) return st.overlayEl;
    var ov = document.createElement("div");
    ov.id = "sv-overlay";
    ov.className = "sv-overlay hidden";
    ov.innerHTML = '' +
      '<div class="sv-modal" role="dialog" aria-modal="true" aria-label="Simulador en vivo 2D">' +
        '<div class="sv-head">' +
          '<div class="sv-head-left">' +
            '<span class="sv-badge-live" id="sv-live-badge">EN VIVO</span>' +
            '<div class="sv-pick-row">' +
              '<select id="sv-sel-home" class="sv-team-sel" aria-label="Equipo local"></select>' +
              '<span class="sv-vs">VS</span>' +
              '<select id="sv-sel-away" class="sv-team-sel" aria-label="Equipo visitante"></select>' +
              '<button type="button" id="sv-venue" class="sv-venue-btn">Con localía</button>' +
            '</div>' +
          '</div>' +
          '<button type="button" class="sv-close" id="sv-close" aria-label="Cerrar">×</button>' +
        '</div>' +
        '<div class="sv-scroll">' +
          '<div class="sv-board">' +
            '<div class="sv-club">' +
              '<img id="sv-home-shield" class="sv-shield" alt="" onerror="this.style.display=\'none\'">' +
              '<div class="sv-club-meta">' +
                '<div class="sv-club-name" id="sv-home-name">Local</div>' +
                '<div class="sv-club-sub"><span id="sv-home-sw" class="sv-swatch"></span><span id="sv-home-form">4-3-3</span><span id="sv-home-reds"></span></div>' +
              '</div>' +
            '</div>' +
            '<div class="sv-center-score">' +
              '<div class="sv-scoreline" id="sv-score">0 - 0</div>' +
              '<div class="sv-clock-row"><span id="sv-clock">0\'</span></div>' +
              '<div class="sv-xg-row" id="sv-xg-live">xG 0.00 — 0.00</div>' +
            '</div>' +
            '<div class="sv-club away">' +
              '<div class="sv-club-meta">' +
                '<div class="sv-club-name" id="sv-away-name">Visitante</div>' +
                '<div class="sv-club-sub"><span id="sv-away-reds"></span><span id="sv-away-form">4-4-2</span><span id="sv-away-sw" class="sv-swatch"></span></div>' +
              '</div>' +
              '<img id="sv-away-shield" class="sv-shield" alt="" onerror="this.style.display=\'none\'">' +
            '</div>' +
          '</div>' +
          '<div class="sv-grid">' +
            '<div class="sv-pitch-card">' +
              '<div class="sv-pitch-wrap">' +
                '<canvas id="sv-canvas"></canvas>' +
                '<div id="sv-banner" class="sv-banner"></div>' +
              '</div>' +
              '<div class="sv-timeline-bar"><div id="sv-tl-fill" class="sv-timeline-fill"></div><div id="sv-tl-marks"></div></div>' +
              '<div class="sv-controls">' +
                '<div class="sv-btn-group">' +
                  '<button type="button" class="sv-ctrl primary" id="sv-play">⏸ Pausa</button>' +
                  '<button type="button" class="sv-ctrl active" id="sv-mode-key">⚡ Solo jugadas</button>' +
                  '<button type="button" class="sv-ctrl" id="sv-mode-full">Partido corrido</button>' +
                '</div>' +
                '<div class="sv-btn-group">' +
                  '<button type="button" class="sv-ctrl active" data-sv-spd="1">x1</button>' +
                  '<button type="button" class="sv-ctrl" data-sv-spd="2">x2</button>' +
                  '<button type="button" class="sv-ctrl" data-sv-spd="4">x4</button>' +
                  '<button type="button" class="sv-ctrl" id="sv-sound" title="Activar/silenciar sonido">🔇</button>' +
                  '<button type="button" class="sv-ctrl" id="sv-skip">Resultado ya</button>' +
                  '<button type="button" class="sv-ctrl accent" id="sv-replay">Revancha</button>' +
                '</div>' +
              '</div>' +
            '</div>' +
            '<div class="sv-side">' +
              '<div class="sv-side-tabs">' +
                '<button type="button" class="sv-side-tab active" data-svt="feed">Relato en vivo</button>' +
                '<button type="button" class="sv-side-tab" data-svt="stats">Stats y Modelo</button>' +
              '</div>' +
              '<div id="sv-side-body"></div>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';

    document.body.appendChild(ov);
    st.overlayEl = ov;
    st.canvasEl = ov.querySelector("#sv-canvas");
    st.ctx = st.canvasEl.getContext("2d");

    ov.querySelector("#sv-close").addEventListener("click", close);
    ov.addEventListener("click", function (ev) { if (ev.target === ov) close(); });
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && !ov.classList.contains("hidden")) close();
    });

    ov.querySelector("#sv-play").addEventListener("click", function () {
      if (st.sim && st.sim.finished) { startNewMatch(); return; }
      st.playing = !st.playing;
      updateControlButtons();
    });
    ov.querySelector("#sv-mode-key").addEventListener("click", function () { st.mode = "key"; updateControlButtons(); });
    ov.querySelector("#sv-mode-full").addEventListener("click", function () { st.mode = "full"; updateControlButtons(); });
    ov.querySelectorAll("[data-sv-spd]").forEach(function (b) {
      b.addEventListener("click", function () { st.speed = Number(b.getAttribute("data-sv-spd")) || 1; updateControlButtons(); });
    });
    ov.querySelector("#sv-sound").addEventListener("click", function () { st.muted = !st.muted; if (!st.muted) ensureAudio(); updateControlButtons(); });
    ov.querySelector("#sv-skip").addEventListener("click", jumpToEnd);
    ov.querySelector("#sv-replay").addEventListener("click", startNewMatch);
    ov.querySelector("#sv-venue").addEventListener("click", function () { st.neutral = !st.neutral; startNewMatch(); });
    ov.querySelector("#sv-sel-home").addEventListener("change", function (e) { st.homeName = e.target.value; startNewMatch(); });
    ov.querySelector("#sv-sel-away").addEventListener("change", function (e) { st.awayName = e.target.value; startNewMatch(); });
    ov.querySelectorAll(".sv-side-tab").forEach(function (b) {
      b.addEventListener("click", function () { st.sideTab = b.getAttribute("data-svt"); renderSideContent(); });
    });
    return ov;
  }

  function detectTeamsFromSimPanel() {
    var panel = document.getElementById("panel-simulador");
    if (!panel) return null;
    var sels = Array.prototype.slice.call(panel.querySelectorAll("select")).filter(function (s) {
      return s.options && s.options.length >= 10 && s.offsetParent !== null;
    });
    if (sels.length < 2) sels = Array.prototype.slice.call(panel.querySelectorAll("select")).filter(function (s) {
      return s.options && s.options.length >= 10;
    });
    if (sels.length >= 2) {
      var a = (sels[0].options[sels[0].selectedIndex] || {}).text || sels[0].value;
      var b = (sels[1].options[sels[1].selectedIndex] || {}).text || sels[1].value;
      if (a && b) return [a.trim(), b.trim()];
    }
    return null;
  }

  function open(localOpt, awayOpt) {
    ensureOverlay();
    st.overlayEl.classList.remove("hidden");
    document.body.style.overflow = "hidden";

    loadAllData().then(function () {
      var picked = (localOpt && awayOpt) ? [localOpt, awayOpt] : detectTeamsFromSimPanel();
      if (picked) {
        st.homeName = findTeam(picked[0]).name;
        st.awayName = findTeam(picked[1]).name;
      } else {
        st.homeName = findTeam("River Plate").name;
        st.awayName = findTeam("Boca Juniors").name;
      }
      startNewMatch();
    });
  }

  function close() {
    if (!st.overlayEl) return;
    st.overlayEl.classList.add("hidden");
    document.body.style.overflow = "";
    st.playing = false;
    if (st.rafId) { cancelAnimationFrame(st.rafId); st.rafId = 0; }
  }

  function mountLaunchBar() {
    if (document.getElementById("sv-launch-bar")) return true;
    var panel = document.getElementById("panel-simulador");
    if (!panel) return false;

    var bar = document.createElement("div");
    bar.id = "sv-launch-bar";
    bar.className = "sv-launch-bar";
    bar.innerHTML = '' +
      '<div class="sv-launch-info">' +
        '<div class="sv-launch-title"><span class="sv-launch-dot"></span><span>Partido en Vivo 2D</span></div>' +
        '<div class="sv-launch-sub">Mirá el cruce recreado en cancha con jugadores, tiros reales, tarjetas y relato usando los datos del modelo.</div>' +
      '</div>' +
      '<button type="button" id="sv-launch-btn" class="sv-launch-btn">▶ Simular en vivo</button>';

    bar.querySelector("#sv-launch-btn").addEventListener("click", function () { open(); });

    // Colocar justo debajo de las subpestañas (si existen) o del encabezado del simulador
    var subtabs = panel.querySelector(".sim-subtabs");
    if (subtabs && subtabs.parentNode) {
      subtabs.parentNode.insertBefore(bar, subtabs.nextSibling);
    } else {
      var head = panel.querySelector(".panel-head");
      if (head && head.parentNode) head.parentNode.insertBefore(bar, head.nextSibling);
      else panel.insertBefore(bar, panel.firstChild);
    }
    return true;
  }

  function boot() {
    if (!mountLaunchBar()) {
      var tries = 0;
      var t = setInterval(function () {
        tries++;
        if (mountLaunchBar() || tries > 20) clearInterval(t);
      }, 300);
    }
  }

  window.abrirSimEnVivo = open;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
'''

# Inyectar detecciones locales
JS_FINAL = (
    JS_TEMPLATE
    .replace("__MT_SHOT_IDX__", json.dumps(shot_idx, ensure_ascii=False))
    .replace("__DW_TEAM_KEY__", json.dumps(dw_hint, ensure_ascii=False))
)

P_CSS.write_text(CSS_CODE.lstrip("\n"), encoding="utf-8", newline="\n")
P_JS.write_text(JS_FINAL.lstrip("\n"), encoding="utf-8", newline="\n")
print("[OK] web/sim_vivo.css creado")
print("[OK] web/sim_vivo.js creado")

# ---------------------------------------------------------
# 5) Enganchar sim_vivo.css y sim_vivo.js en web/index.html
# ---------------------------------------------------------
html = P_HTML.read_text(encoding="utf-8").replace("\r\n", "\n")
ver = "sv1_20270101"

if "sim_vivo.css" not in html:
    if "mapa_tiros.css" in html:
        html = re.sub(
            r'(<link[^>]*mapa_tiros\.css[^>]*>)',
            rf'\1\n  <link rel="stylesheet" href="./sim_vivo.css?v={ver}" />',
            html,
            count=1,
        )
    else:
        html = html.replace("</head>", f'  <link rel="stylesheet" href="./sim_vivo.css?v={ver}" />\n</head>', 1)
else:
    html = re.sub(r'(sim_vivo\.css)(\?v=[^"]*)?', rf'\1?v={ver}', html)

if "sim_vivo.js" not in html:
    if "mapa_tiros.js" in html:
        html = re.sub(
            r'(<script[^>]*mapa_tiros\.js[^>]*></script>)',
            rf'\1\n  <script src="./sim_vivo.js?v={ver}" defer></script>',
            html,
            count=1,
        )
    else:
        html = html.replace("</body>", f'  <script src="./sim_vivo.js?v={ver}" defer></script>\n</body>', 1)
else:
    html = re.sub(r'(sim_vivo\.js)(\?v=[^"]*)?', rf'\1?v={ver}', html)

P_HTML.write_text(html, encoding="utf-8", newline="\n")
print("[OK] web/index.html actualizado")

if shutil.which("node"):
    res = subprocess.run(["node", "--check", str(P_JS)], capture_output=True, text=True)
    if res.returncode != 0:
        raise SystemExit(f"[ABORT] Error sintaxis en sim_vivo.js:\n{res.stderr}")
    print("[OK] node --check web/sim_vivo.js sin errores")