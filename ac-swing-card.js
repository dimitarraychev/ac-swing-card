/*
 * AC Swing Card
 * Graphical swing / fix control for an air conditioner.
 * Two views (Vertical = side view, Horizontal = top view). Tap a wedge to fix
 * the airflow in that direction, tap a chip to start a swing. Works with
 * `select` / `input_select` entities. Styling matches ac-control-card
 * (Mushroom or Bubble).
 */
const TAG = "ac-swing-card";
const EDITOR_TAG = "ac-swing-card-editor";
const CARD_VERSION = "0.1.0-beta";
const DEFAULT_RGB = "0,188,212";

const AXES = {
  vertical: { title: "Vertical", icon: "mdi:arrow-up-down", labels: ["Up", "M↑", "Mid", "M↓", "Down"] },
  horizontal: { title: "Horizontal", icon: "mdi:arrow-left-right", labels: ["Left", "M·L", "Mid", "M·R", "Right"] },
};
const AXIS_IDS = ["vertical", "horizontal"];
const UNAVAILABLE = ["unavailable", "unknown"];

// ---------- geometry ----------
// Angles are in degrees, SVG style: 0 = right, 90 = down, 180 = left.
// Every axis has 5 fixed positions ("slots") laid out as wedges around the outlet.
const GEO = {
  // side view: unit on the left wall, air goes from "up" (along the ceiling) to "down" (to the floor)
  vertical: { w: 270, h: 226, ox: 96, oy: 54, r: 165, r0: 34, span: (i) => [18 * i, 18 * (i + 1)] },
  // top view: unit on the top wall, air fans out left -> right
  horizontal: {
    w: 320, h: 190, ox: 160, oy: 32, r: 150, r0: 30,
    span: (i, flip) => { const k = flip ? 4 - i : i; return [180 - 36 * (k + 1), 180 - 36 * k]; },
  },
};
const rad = (d) => (d * Math.PI) / 180;
const pt = (g, r, deg) => [g.ox + r * Math.cos(rad(deg)), g.oy + r * Math.sin(rad(deg))];
const f1 = (n) => n.toFixed(1);

function sector(g, t1, t2, gap = 1.2) {
  const a = t1 + gap, b = t2 - gap;
  const [x1, y1] = pt(g, g.r, a), [x2, y2] = pt(g, g.r, b);
  const [x3, y3] = pt(g, g.r0, b), [x4, y4] = pt(g, g.r0, a);
  return `M${f1(x4)} ${f1(y4)}L${f1(x1)} ${f1(y1)}A${g.r} ${g.r} 0 0 1 ${f1(x2)} ${f1(y2)}L${f1(x3)} ${f1(y3)}A${g.r0} ${g.r0} 0 0 0 ${f1(x4)} ${f1(y4)}Z`;
}

function scenery(axis) {
  if (axis === "vertical") {
    return `
      <line class="sc" x1="0" y1="8" x2="270" y2="8"/>
      <line class="sc" x1="10" y1="0" x2="10" y2="226"/>
      <line class="sc" x1="10" y1="221" x2="270" y2="221"/>
      <rect class="unit" x="16" y="14" width="96" height="40" rx="10"/>
      <line class="slit" x1="64" y1="47" x2="106" y2="47"/>`;
  }
  return `
    <line class="sc" x1="6" y1="8" x2="314" y2="8"/>
    <line class="sc" x1="6" y1="8" x2="6" y2="190"/>
    <line class="sc" x1="314" y1="8" x2="314" y2="190"/>
    <rect class="unit" x="100" y="12" width="120" height="20" rx="8"/>
    <line class="slit" x1="116" y1="27" x2="204" y2="27"/>`;
}

// ---------- option recognition ----------
const isOff = (o) => o == null || /^(off|none|stop|disabled)$/i.test(String(o).trim());

// which of the 5 positions a "fix" option stands for (null = not recognised)
function fixSlot(axis, o) {
  const t = String(o).toLowerCase();
  if (axis === "horizontal") {
    if (/mid(dle)?[\s_-]*left/.test(t)) return 1;
    if (/mid(dle)?[\s_-]*right/.test(t)) return 3;
    if (/left/.test(t)) return 0;
    if (/right/.test(t)) return 4;
    if (/mid|cent/.test(t)) return 2;
  } else {
    if (/mid(dle)?[\s_-]*up/.test(t)) return 1;
    if (/mid(dle)?[\s_-]*down/.test(t)) return 3;
    if (/\bup\b/.test(t)) return 0;
    if (/down/.test(t)) return 4;
    if (/mid|cent/.test(t)) return 2;
  }
  return null;
}

// which positions a "swing" option sweeps across: [firstSlot, lastSlot]
function swingRange(axis, o) {
  const t = String(o).toLowerCase();
  if (/left.?right|up.?down|auto|all|^swing$/.test(t)) return [0, 4];
  if (axis === "horizontal") {
    if (/left/.test(t)) return [0, 2];
    if (/right/.test(t)) return [2, 4];
    if (/mid|cent/.test(t)) return [1, 3];
  } else {
    if (/up/.test(t)) return [0, 2];
    if (/down/.test(t)) return [2, 4];
    if (/mid|cent/.test(t)) return [1, 3];
  }
  return [0, 4];
}

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const chipLabel = (o) => String(o).replace(/\s*(swing|fix)\s*$/i, "") || String(o);

// Accepts "#rgb", "#rrggbb", "r,g,b" or "rgb(r,g,b)" -> "r,g,b"
const toRgb = (c) => {
  if (typeof c !== "string") return null;
  const s = c.trim();
  const hex = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = h.split("").map((x) => x + x).join("");
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).join(",");
  }
  const m = s.match(/^(?:rgb\()?\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)?$/i);
  return m ? `${m[1]},${m[2]},${m[3]}` : null;
};

class AcSwingCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; }
        ha-card {
          --rgb: 142,142,147;
          --icon-rgb: 142,142,147;
          position: relative; overflow: hidden; box-sizing: border-box; padding: 12px;
          display: flex; flex-direction: column; gap: 12px;
          background: rgba(var(--rgb), .06);
          border: none; box-shadow: none;
          -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px);
          transition: background .3s;
        }
        ha-card:not(.off) { background: rgba(var(--rgb), .08); }
        ha-card.active { animation: glow 3s ease-in-out infinite; }
        @keyframes glow {
          0%, 100% { box-shadow: inset 0 0 10px rgba(var(--rgb), .15); }
          50% { box-shadow: inset 0 0 25px rgba(var(--rgb), .38); }
        }
        ha-card.active.static { animation: none; box-shadow: inset 0 0 14px rgba(var(--rgb), .22); }

        [hidden] { display: none !important; }
        button { font: inherit; }
        button:focus, .wd:focus { outline: none; }
        ha-card.kbd button:focus-visible { outline: 2px solid rgb(var(--rgb)); outline-offset: 2px; }
        ha-card.kbd .wd:focus-visible { stroke: rgb(var(--rgb)); stroke-width: 2.5; }

        /* header (Mushroom-style icon tile) */
        .head { display: flex; align-items: center; gap: 12px; }
        .tile {
          flex: none; width: 65px; height: 65px; border-radius: 50%;
          margin: -18px -4px 0 -18px;
          display: flex; align-items: center; justify-content: center;
          color: rgb(var(--icon-rgb)); background: rgba(var(--icon-rgb), .2);
          transition: color .3s, background .3s, opacity .3s;
        }
        .tile ha-icon { --mdc-icon-size: 40px; display: flex; }
        ha-card.off .tile { opacity: .5; }
        .info { flex: 1; min-width: 0; }
        .name { font-size: 14px; font-weight: 500; line-height: 1.5; color: var(--primary-text-color); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .sub { font-size: 12px; line-height: 1.5; color: var(--secondary-text-color); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

        /* tabs */
        .track { padding: 4px; border-radius: 16px; background: color-mix(in srgb, var(--primary-text-color) 6%, transparent); }
        .seg { position: relative; display: grid; grid-template-columns: repeat(var(--n, 1), 1fr); }
        .ind {
          position: absolute; top: 0; bottom: 0; left: 0; width: calc(100% / var(--n, 1));
          transform: translateX(calc(var(--i, 0) * 100%)); border-radius: 12px; pointer-events: none;
          background: rgba(var(--icon-rgb), .2); box-shadow: inset 0 0 0 1px rgba(var(--icon-rgb), .4);
          transition: transform .3s cubic-bezier(.4, 0, .2, 1), background .3s;
        }
        .tab {
          all: unset; box-sizing: border-box; position: relative; z-index: 1; cursor: pointer; height: 44px;
          display: flex; align-items: center; justify-content: center; gap: 8px; border-radius: 12px;
          color: var(--secondary-text-color); font-size: 13px; font-weight: 600; --mdc-icon-size: 22px;
          transition: color .2s; -webkit-tap-highlight-color: transparent;
        }
        .tab.on { color: rgb(var(--icon-rgb)); }

        /* panels */
        .panels { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
        .panel { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
        .phead { display: flex; align-items: center; gap: 8px; color: var(--secondary-text-color); font-size: 13px; font-weight: 500; --mdc-icon-size: 18px; }
        .phead ha-icon { display: flex; }
        .phead .pv { margin-left: auto; font-size: 14px; font-weight: 600; color: var(--primary-text-color); text-align: right; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .off-val .pv { color: var(--secondary-text-color); font-weight: 500; }
        .stage { border-radius: 16px; background: color-mix(in srgb, var(--primary-text-color) 4%, transparent); padding: 6px; display: flex; justify-content: center; }
        svg { width: 100%; max-width: 360px; height: auto; display: block; -webkit-user-select: none; user-select: none; }
        .horizontal svg { max-width: 420px; }

        .sc { stroke: rgba(var(--rgb), .25); stroke-width: 2; stroke-linecap: round; }
        .unit { fill: rgba(var(--rgb), .18); stroke: rgba(var(--rgb), .55); stroke-width: 1.5; }
        .slit { stroke: rgba(var(--rgb), .55); stroke-width: 2.5; stroke-linecap: round; }

        .wd { fill: rgba(var(--rgb), .10); stroke: rgba(var(--rgb), .28); stroke-width: 1; cursor: pointer; transition: fill .2s, stroke .2s; -webkit-tap-highlight-color: transparent; }
        @media (hover: hover) { .wd:hover { fill: rgba(var(--rgb), .22); } }
        .wd:active { fill: rgba(var(--rgb), .34); }
        .wd.on { fill: rgba(var(--rgb), .38); stroke: rgb(var(--rgb)); stroke-width: 1.5; }
        .wd.empty { fill: rgba(var(--rgb), .04); stroke: rgba(var(--rgb), .1); pointer-events: none; cursor: default; }
        .wl { font-size: 10px; font-weight: 600; fill: var(--secondary-text-color); text-anchor: middle; dominant-baseline: central; pointer-events: none; opacity: .75; }
        .wl.on { fill: rgb(var(--rgb)); opacity: 1; }

        .band { fill: rgba(var(--rgb), .16); pointer-events: none; animation: pulse 2.4s ease-in-out infinite; }
        @keyframes pulse { 0%, 100% { opacity: .55; } 50% { opacity: 1; } }
        .sweep { transform-box: view-box; transform: rotate(var(--a0)); pointer-events: none; }
        .sweep.anim { animation: sweep 2.6s ease-in-out infinite alternate; }
        @keyframes sweep { from { transform: rotate(var(--a0)); } to { transform: rotate(var(--a1)); } }
        .beam-base { stroke: rgba(var(--rgb), .35); stroke-width: 1.5; stroke-linecap: round; pointer-events: none; }
        .beam { stroke: rgb(var(--rgb)); stroke-width: 4; stroke-linecap: round; stroke-dasharray: 1 10; pointer-events: none;
                filter: drop-shadow(0 0 4px rgba(var(--rgb), .8)); animation: flow .9s linear infinite; }
        @keyframes flow { to { stroke-dashoffset: -11; } }
        ha-card.static .beam, ha-card.static .band { animation: none; }
        @media (prefers-reduced-motion: reduce) {
          ha-card.active { animation: none; box-shadow: inset 0 0 14px rgba(var(--rgb), .22); }
          .beam, .band, .sweep.anim { animation: none; }
        }

        /* chips */
        .chips-label { font-size: 12px; color: var(--secondary-text-color); margin: 0 0 4px 4px; }
        .chips { display: grid; grid-template-columns: repeat(auto-fit, minmax(72px, 1fr)); gap: 4px; }
        .chip {
          all: unset; box-sizing: border-box; cursor: pointer; height: 40px; border-radius: 12px; padding: 0 6px;
          display: flex; align-items: center; justify-content: center; text-align: center;
          font-size: 12.5px; font-weight: 600; color: var(--secondary-text-color);
          transition: background .2s, color .2s, box-shadow .2s; -webkit-tap-highlight-color: transparent;
        }
        .chip:active { transform: scale(.97); }
        .chip.on { color: rgb(var(--icon-rgb)); background: rgba(var(--icon-rgb), .2); box-shadow: inset 0 0 0 1px rgba(var(--icon-rgb), .4); }

        .msg { text-align: center; font-size: 13px; color: var(--secondary-text-color); padding: 8px; }

        /* ---------- Bubble Card style ---------- */
        ha-card.bubble, ha-card.bubble:not(.off) {
          border-radius: 32px; padding: 8px; gap: 8px;
          background: var(--ha-card-background, var(--card-background-color, rgba(30,30,30,1)));
          -webkit-backdrop-filter: none; backdrop-filter: none;
        }
        ha-card.bubble .tile { width: 40px; height: 40px; margin: 0; }
        ha-card.bubble .tile ha-icon { --mdc-icon-size: 24px; }
        ha-card.bubble .track { border-radius: 24px; }
        ha-card.bubble .ind, ha-card.bubble .tab { border-radius: 20px; }
        ha-card.bubble .stage { border-radius: 24px; }
        ha-card.bubble .chip { border-radius: 20px; }
      </style>
      <ha-card>
        <div class="head">
          <div class="tile"><ha-icon></ha-icon></div>
          <div class="info"><div class="name"></div><div class="sub"></div></div>
        </div>
        <div class="track" hidden><div class="seg"></div></div>
        <div class="panels">
          <section class="panel vertical" hidden></section>
          <section class="panel horizontal" hidden></section>
        </div>
      </ha-card>`;
    const $ = (s) => this.shadowRoot.querySelector(s);
    this._card = $("ha-card");
    this._head = $(".head");
    this._tile = $(".tile ha-icon");
    this._name = $(".name");
    this._sub = $(".sub");
    this._tabs = $(".track");
    this._seg = $(".seg");
    this._panel = { vertical: $(".panel.vertical"), horizontal: $(".panel.horizontal") };
    this._pend = {};
    this._html = {};

    this.shadowRoot.addEventListener("pointerdown", () => this._card.classList.remove("kbd"), true);
    this.shadowRoot.addEventListener("keydown", (e) => {
      if (e.key === "Tab") this._card.classList.add("kbd");
      if ((e.key === "Enter" || e.key === " ") && e.target.matches?.("path[data-kind]")) {
        e.preventDefault();
        const t = e.target.dataset;
        this._act(t.axis, t.kind, t.opt);
      }
    }, true);
    this.shadowRoot.addEventListener("click", (e) => {
      const t = e.target.closest("[data-kind]");
      if (t) { this._act(t.dataset.axis, t.dataset.kind, t.dataset.opt); return; }
      const tab = e.target.closest("[data-view]");
      if (tab) { this._view = tab.dataset.view; this._render(); }
    });
  }

  // ---------- HA integration ----------
  static getConfigElement() { return document.createElement(EDITOR_TAG); }

  static getStubConfig(hass) {
    const ids = Object.keys(hass?.states || {}).filter((id) => /^(input_)?select\./.test(id));
    const pick = (re) => ids.find((id) => re.test(id));
    const cfg = {
      vertical_swing_entity: pick(/vertical.*swing|swing.*vertical/),
      vertical_fix_entity: pick(/vertical.*fix|fix.*vertical/),
      horizontal_swing_entity: pick(/horizontal.*swing|swing.*horizontal/),
      horizontal_fix_entity: pick(/horizontal.*fix|fix.*horizontal/),
    };
    Object.keys(cfg).forEach((k) => cfg[k] === undefined && delete cfg[k]);
    return cfg;
  }

  setConfig(config) {
    if (!config) throw new Error("Invalid configuration");
    const has = AXIS_IDS.some((a) => config[`${a}_swing_entity`] || config[`${a}_fix_entity`]);
    if (!has) throw new Error("Define at least one swing or fix entity (e.g. vertical_swing_entity)");
    this._config = { ...config };
    this._view = null;
    this._html = {};
    this._tabsKey = null;
    if (this._hass) this._render();
  }

  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  getCardSize() { return 6; }
  getGridOptions() { return { columns: 12, min_columns: 6 }; }

  // ---------- model ----------
  _sel(id) {
    const st = this._hass.states[id];
    if (!st) return { id, state: "unavailable", options: [], unavailable: true, missing: true };
    if (this._pend[id] != null && this._pend[id] === st.state) delete this._pend[id];
    const state = this._pend[id] ?? st.state;
    return { id, state, options: st.attributes?.options || [], unavailable: UNAVAILABLE.includes(st.state) };
  }

  _axisModel(axis) {
    const c = this._config;
    const swId = c[`${axis}_swing_entity`], fxId = c[`${axis}_fix_entity`];
    if (!swId && !fxId) return null;
    const sw = swId ? this._sel(swId) : null;
    const fx = fxId ? this._sel(fxId) : null;
    const slots = [null, null, null, null, null];
    const extraFix = [];
    (fx?.options || []).forEach((o) => {
      if (isOff(o)) return;
      const s = fixSlot(axis, o);
      if (s != null && !slots[s]) slots[s] = o;
      else extraFix.push(o);
    });
    const swings = (sw?.options || []).filter((o) => !isOff(o)).map((o) => ({ o, range: swingRange(axis, o) }));
    const swOn = !!sw && !sw.unavailable && !isOff(sw.state);
    const fxOn = !!fx && !fx.unavailable && !isOff(fx.state);
    const slot = fxOn ? slots.indexOf(fx.state) : -1;
    let text = "Off";
    if ((sw && sw.unavailable) || (fx && fx.unavailable)) text = sw?.missing || fx?.missing ? "Entity not found" : "Unavailable";
    else if (swOn && fxOn) text = `${sw.state} + ${fx.state}`;
    else if (swOn) text = sw.state;
    else if (fxOn) text = fx.state;
    return { axis, sw, fx, slots, extraFix, swings, swOn, fxOn, slot, text };
  }

  // ---------- render ----------
  _svg(m) {
    const g = GEO[m.axis];
    const flip = this._config.flip_horizontal === true && m.axis === "horizontal";
    const anim = this._config.animation !== false;
    const labels = AXES[m.axis].labels;
    const beam = (extra = "") => {
      const x1 = g.ox + g.r0 + 2, x2 = g.ox + g.r - 6;
      return `<line class="beam-base" x1="${x1}" y1="${g.oy}" x2="${x2}" y2="${g.oy}"/><line class="beam" x1="${x1}" y1="${g.oy}" x2="${x2}" y2="${g.oy}"/>`;
    };

    let s = `<svg viewBox="0 0 ${g.w} ${g.h}" role="group" aria-label="${esc(AXES[m.axis].title)} airflow direction">`;
    s += scenery(m.axis);

    for (let i = 0; i < 5; i++) {
      const [t1, t2] = g.span(i, flip);
      const opt = m.slots[i];
      const d = sector(g, t1, t2);
      if (!opt) { s += `<path class="wd empty" d="${d}"/>`; continue; }
      const on = i === m.slot;
      s += `<path class="wd${on ? " on" : ""}" data-kind="fix" data-axis="${m.axis}" data-opt="${esc(opt)}" tabindex="0" role="button" aria-pressed="${on}" aria-label="${esc(opt)}" d="${d}"><title>${esc(opt)}</title></path>`;
      const [lx, ly] = pt(g, (g.r + g.r0) / 2 + 8, (t1 + t2) / 2);
      s += `<text class="wl${on ? " on" : ""}" x="${f1(lx)}" y="${f1(ly)}">${esc(labels[i])}</text>`;
    }

    if (m.swOn) {
      const rg = m.swings.find((x) => x.o === m.sw.state)?.range || [0, 4];
      const all = [...g.span(rg[0], flip), ...g.span(rg[1], flip)];
      const lo = Math.min(...all), hi = Math.max(...all);
      const a0 = lo + 4, a1 = hi - 4;
      s += `<path class="band" d="${sector(g, lo, hi, 0)}"/>`;
      s += `<g class="sweep${anim ? " anim" : ""}" style="transform-origin:${g.ox}px ${g.oy}px;--a0:${f1(anim ? a0 : (a0 + a1) / 2)}deg;--a1:${f1(a1)}deg">${beam()}</g>`;
    }
    if (m.slot >= 0) {
      const [t1, t2] = g.span(m.slot, flip);
      s += `<g transform="rotate(${f1((t1 + t2) / 2)} ${g.ox} ${g.oy})" pointer-events="none">${beam()}</g>`;
    }
    return s + `</svg>`;
  }

  _panelHtml(m) {
    const a = AXES[m.axis];
    const chip = (kind, opt, label, on) =>
      `<button class="chip${on ? " on" : ""}" data-kind="${kind}" data-axis="${m.axis}" data-opt="${esc(opt)}" aria-pressed="${on}">${esc(label)}</button>`;
    const chips = [
      chip("off", "", "Off", !m.swOn && !m.fxOn),
      ...m.swings.map((x) => chip("swing", x.o, chipLabel(x.o), m.sw.state === x.o)),
      ...m.extraFix.map((o) => chip("fix", o, chipLabel(o), m.fx.state === o)),
    ].join("");
    const isOffVal = !m.swOn && !m.fxOn;
    return `
      <div class="phead${isOffVal ? " off-val" : ""}"><ha-icon icon="${a.icon}"></ha-icon><span>${a.title}</span><span class="pv">${esc(m.text)}</span></div>
      <div class="stage">${this._svg(m)}</div>
      <div>
        ${m.swings.length ? `<div class="chips-label">Swing</div>` : ""}
        <div class="track"><div class="chips">${chips}</div></div>
      </div>`;
  }

  _render() {
    if (!this._config || !this._hass) return;
    const cfg = this._config;
    const models = AXIS_IDS.map((a) => this._axisModel(a)).filter(Boolean);
    const layout = cfg.layout === "both" ? "both" : "tabs";
    if (!this._view || !models.some((m) => m.axis === this._view)) {
      this._view = models.some((m) => m.axis === cfg.default_view) ? cfg.default_view : models[0].axis;
    }
    const anyOn = models.some((m) => m.swOn || m.fxOn);
    const rgb = toRgb(cfg.color) || DEFAULT_RGB;

    this._card.classList.toggle("bubble", cfg.card_style === "bubble");
    this._card.classList.toggle("static", cfg.animation === false);
    this._card.classList.toggle("off", !anyOn);
    this._card.classList.toggle("active", anyOn);
    this._card.style.setProperty("--rgb", anyOn ? rgb : "142,142,147");
    this._card.style.setProperty("--icon-rgb", anyOn ? rgb : "142,142,147");

    // header
    this._head.hidden = cfg.show_header === false;
    this._tile.setAttribute("icon", cfg.icon || "mdi:weather-windy");
    this._name.textContent = cfg.name || "Swing mode";
    this._sub.textContent = models.map((m) => `${AXES[m.axis].title}: ${m.text}`).join(" · ");

    // tabs
    const showTabs = layout === "tabs" && models.length > 1;
    const tabsKey = models.map((m) => m.axis).join();
    if (tabsKey !== this._tabsKey) {
      this._tabsKey = tabsKey;
      this._seg.style.setProperty("--n", models.length);
      this._seg.innerHTML =
        `<div class="ind"></div>` +
        models.map((m) => `<button class="tab" data-view="${m.axis}" aria-label="${AXES[m.axis].title}"><ha-icon icon="${AXES[m.axis].icon}"></ha-icon>${AXES[m.axis].title}</button>`).join("");
    }
    this._tabs.hidden = !showTabs;
    this._seg.style.setProperty("--i", Math.max(models.findIndex((m) => m.axis === this._view), 0));
    this._seg.querySelectorAll(".tab").forEach((b) => b.classList.toggle("on", b.dataset.view === this._view));

    // panels
    AXIS_IDS.forEach((axis) => {
      const m = models.find((x) => x.axis === axis);
      const el = this._panel[axis];
      el.hidden = !m || (layout === "tabs" && axis !== this._view);
      if (!m) return;
      const html = this._panelHtml(m);
      if (html !== this._html[axis]) { this._html[axis] = html; el.innerHTML = html; }
    });
  }

  // ---------- actions ----------
  _call(id, option) {
    const domain = id.split(".")[0];
    this._hass.callService(domain, "select_option", { entity_id: id, option });
  }

  _act(axis, kind, opt) {
    const c = this._config;
    const swId = c[`${axis}_swing_entity`], fxId = c[`${axis}_fix_entity`];
    const sw = swId ? this._sel(swId) : null;
    const fx = fxId ? this._sel(fxId) : null;
    const offOf = (s) => s?.options.find(isOff);
    const set = (s, o) => {
      if (!s || o == null || s.state === o) return;
      this._pend[s.id] = o;
      this._call(s.id, o);
    };
    const exclusive = c.exclusive !== false;

    if (kind === "off") { set(sw, offOf(sw)); set(fx, offOf(fx)); }
    else if (kind === "swing" && sw) {
      const next = sw.state === opt ? offOf(sw) : opt;
      set(sw, next);
      if (exclusive && !isOff(next)) set(fx, offOf(fx));
    } else if (kind === "fix" && fx) {
      const next = fx.state === opt ? offOf(fx) : opt;
      set(fx, next);
      if (exclusive && !isOff(next)) set(sw, offOf(sw));
    }
    this.dispatchEvent(new CustomEvent("haptic", { detail: "light", bubbles: true, composed: true }));
    this._render();
    clearTimeout(this._pendTimer);
    this._pendTimer = setTimeout(() => { this._pend = {}; this._render(); }, 5000);
  }
}

// ---------- Visual editor ----------
const EDITOR_LABELS = {
  name: "Name",
  icon: "Icon",
  vertical_swing_entity: "Vertical swing entity",
  vertical_fix_entity: "Vertical fix entity",
  horizontal_swing_entity: "Horizontal swing entity",
  horizontal_fix_entity: "Horizontal fix entity",
  layout: "Layout",
  default_view: "Starting view (tabs layout)",
  card_style: "Card style",
  color: "Accent color override (e.g. #00bcd4)",
  show_header: "Show header",
  animation: "Airflow animation",
  exclusive: "Fix and swing are exclusive",
  flip_horizontal: "Flip left / right in the diagram",
};
const EDITOR_HELPERS = {
  exclusive: "Choosing a fix position turns the swing off, and the other way round.",
  flip_horizontal: "Turn on if “Left” on the diagram is your right.",
};
const EDITOR_DEFAULTS = {
  layout: "tabs", default_view: "vertical", card_style: "mushroom",
  show_header: true, animation: true, exclusive: true, flip_horizontal: false,
};
const ENT = { entity: { domain: ["select", "input_select"] } };
const EDITOR_SCHEMA = [
  { name: "name", selector: { text: {} } },
  { name: "icon", selector: { icon: {} } },
  { name: "vertical_swing_entity", selector: ENT },
  { name: "vertical_fix_entity", selector: ENT },
  { name: "horizontal_swing_entity", selector: ENT },
  { name: "horizontal_fix_entity", selector: ENT },
  {
    type: "expandable", name: "advanced", title: "Advanced settings", flatten: true,
    schema: [
      { name: "layout", selector: { select: { mode: "dropdown", options: [{ value: "tabs", label: "Tabs (one view at a time)" }, { value: "both", label: "Both views together" }] } } },
      { name: "default_view", selector: { select: { mode: "dropdown", options: [{ value: "vertical", label: "Vertical" }, { value: "horizontal", label: "Horizontal" }] } } },
      { name: "card_style", selector: { select: { mode: "dropdown", options: [{ value: "mushroom", label: "Mushroom" }, { value: "bubble", label: "Bubble" }] } } },
      { name: "color", selector: { text: {} } },
      { name: "show_header", selector: { boolean: {} } },
      { name: "animation", selector: { boolean: {} } },
      { name: "exclusive", selector: { boolean: {} } },
      { name: "flip_horizontal", selector: { boolean: {} } },
    ],
  },
];

class AcSwingCardEditor extends HTMLElement {
  setConfig(config) { this._config = config; this._sync(); }
  set hass(hass) {
    this._hass = hass;
    if (this._form) this._form.hass = hass; else this._sync();
  }
  _sync() {
    if (!this._config || !this._hass) return;
    if (!this._form) {
      const f = document.createElement("ha-form");
      f.computeLabel = (s) => EDITOR_LABELS[s.name] || s.name;
      f.computeHelper = (s) => EDITOR_HELPERS[s.name] || "";
      f.schema = EDITOR_SCHEMA;
      f.addEventListener("value-changed", (ev) => {
        ev.stopPropagation();
        const c = { ...ev.detail.value };
        for (const [k, v] of Object.entries(EDITOR_DEFAULTS)) if (c[k] === v) delete c[k];
        for (const k of Object.keys(c)) if (c[k] === "" || c[k] == null) delete c[k];
        this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: c }, bubbles: true, composed: true }));
      });
      this.appendChild(f);
      this._form = f;
    }
    this._form.hass = this._hass;
    this._form.data = { ...EDITOR_DEFAULTS, ...this._config };
  }
}

if (!customElements.get(TAG)) customElements.define(TAG, AcSwingCard);
if (!customElements.get(EDITOR_TAG)) customElements.define(EDITOR_TAG, AcSwingCardEditor);
window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === TAG)) {
  window.customCards.push({
    type: TAG,
    name: "AC Swing Card",
    description: "Graphical swing and fix control for an air conditioner (vertical side view, horizontal top view).",
    preview: true,
  });
}
console.info(`%c AC-SWING-CARD %c v${CARD_VERSION} `, "color:white;background:#00BCD4;font-weight:700", "color:#00BCD4;background:white");
