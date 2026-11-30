/*
 * AC Swing Card
 * Compact graphical swing / fix control for an air conditioner.
 * Both axes are shown as the same half-circle dial. Inner wedges fix the airflow in
 * one direction, the outer arcs start a swing over that range. Tap an active
 * wedge / arc again to turn it off. Works with `select` / `input_select`
 * entities. Styling matches ac-control-card (Mushroom or Bubble).
 */
const TAG = "ac-swing-card";
const EDITOR_TAG = "ac-swing-card-editor";
const CARD_VERSION = "0.5.1-beta";
const DEFAULT_RGB = "0,188,212";
// when only one diagram is shown (tabs), each diagram is drawn exactly this many px high at size 100%
// (shrunk if needed so the widest one still fits the card), so both tabs look the same size.
const LONE_H = 230;

const AXES = {
  vertical: { title: "Vertical", icon: "mdi:arrow-up-down", labels: ["Up", "M↑", "Mid", "M↓", "Down"] },
  horizontal: { title: "Horizontal", icon: "mdi:arrow-left-right", labels: ["Left", "M←", "Mid", "M→", "Right"] },
};
const AXIS_IDS = ["vertical", "horizontal"];
const UNAVAILABLE = ["unavailable", "unknown"];

// ---------- geometry ----------
// Angles are in degrees, SVG style: 0 = right, 90 = down, 180 = left.
// Every axis has 5 fixed positions ("slots") laid out as wedges around the outlet.
// Swing options are drawn as arcs in rings around the wedges.
// Both axes are drawn as the same half-circle dial (outlet at the top centre), so they are always the
// same size and use the full card width. Vertical runs Up (right) -> Down (left), horizontal Left -> Right.
// Wedges (fixed positions) sit inside, swing rings outside; rings share the space left over.
const R_OUT = 160, RING_GAP = 3, RING_MAX = 24, WEDGE_R0 = 20, WEDGE_MIN = 84, PAD = 4, PAD_B = 8;
function makeGeo(axis, rings) {
  const n = Math.max(rings, 1);
  const T = Math.min(RING_MAX, (R_OUT - WEDGE_MIN) / n - RING_GAP);
  const R = R_OUT, rw = R - rings * (T + RING_GAP), base = rw + RING_GAP;
  return {
    axis, rw, r0: WEDGE_R0, base, R, T,
    ox: R + PAD, oy: PAD, w: 2 * R + 2 * PAD, h: R + PAD + PAD_B,
    span: (i, flip) => { const k = flip ? 4 - i : i; return [180 - 36 * (k + 1), 180 - 36 * k]; },
  };
}
const ringIn = (g, k) => g.base + k * (g.T + RING_GAP);
const rad = (d) => (d * Math.PI) / 180;
const pt = (g, r, deg) => [g.ox + r * Math.cos(rad(deg)), g.oy + r * Math.sin(rad(deg))];
const f1 = (n) => n.toFixed(1);

// ring sector between radii ri..ro and angles t1..t2
function sector(g, ri, ro, t1, t2, gap = 1.2) {
  const a = t1 + gap, b = t2 - gap;
  const [x1, y1] = pt(g, ro, a), [x2, y2] = pt(g, ro, b);
  const [x3, y3] = pt(g, ri, b), [x4, y4] = pt(g, ri, a);
  return `M${f1(x4)} ${f1(y4)}L${f1(x1)} ${f1(y1)}A${ro} ${ro} 0 0 1 ${f1(x2)} ${f1(y2)}L${f1(x3)} ${f1(y3)}A${ri} ${ri} 0 0 0 ${f1(x4)} ${f1(y4)}Z`;
}

// place swing arcs in rings so that overlapping ranges never share a ring; returns ring count
function packRings(items) {
  const sorted = [...items].sort((a, b) => (a.range[1] - a.range[0]) - (b.range[1] - b.range[0]) || a.range[0] - b.range[0]);
  const rings = [];
  sorted.forEach((it) => {
    let r = rings.find((ring) => ring.every((x) => x.range[1] < it.range[0] || x.range[0] > it.range[1]));
    if (!r) { r = []; rings.push(r); }
    r.push(it);
    it.ring = rings.indexOf(r);
  });
  return rings.length;
}

// small outlet marker at the origin instead of a full AC unit drawing
function scenery(g) {
  const r = g.r0 - 6;
  const [x1, y1] = pt(g, r, 0), [x2, y2] = pt(g, r, 180);
  return `<path class="unit" d="M${f1(x1)} ${f1(y1)}A${r} ${r} 0 0 1 ${f1(x2)} ${f1(y2)}Z"/>`;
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
          position: relative; overflow: hidden; box-sizing: border-box; padding: 8px 10px;
          display: flex; flex-direction: column; gap: 6px;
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
        /* "Card mode coloring" off: plain card, no tint, no glow */
        ha-card.plain, ha-card.plain:not(.off) {
          background: var(--ha-card-background, var(--card-background-color)); -webkit-backdrop-filter: none; backdrop-filter: none;
          animation: none; box-shadow: none;
        }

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
        ha-card:not(.bubble) .head { min-height: 40px; }
        ha-card.off .tile { opacity: .5; }
        .info { flex: 1; min-width: 0; }
        .name { font-size: 14px; font-weight: 500; line-height: 1.5; color: var(--primary-text-color); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .sub { font-size: 12px; line-height: 1.5; color: var(--secondary-text-color); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

        /* tabs: one view at a time, the current state of each axis is shown inside its tab */
        .track { padding: 3px; border-radius: 14px; background: color-mix(in srgb, var(--primary-text-color) 6%, transparent); }
        .seg { position: relative; display: grid; grid-template-columns: repeat(var(--n, 1), 1fr); }
        .ind {
          position: absolute; top: 0; bottom: 0; left: 0; width: calc(100% / var(--n, 1));
          transform: translateX(calc(var(--i, 0) * 100%)); border-radius: 11px; pointer-events: none;
          background: rgba(var(--icon-rgb), .2); box-shadow: inset 0 0 0 1px rgba(var(--icon-rgb), .4);
          transition: transform .3s cubic-bezier(.4, 0, .2, 1), background .3s;
        }
        .tab {
          all: unset; box-sizing: border-box; position: relative; z-index: 1; cursor: pointer; min-height: 42px; min-width: 0;
          display: flex; align-items: center; justify-content: center; gap: 8px; padding: 4px 8px; border-radius: 11px;
          color: var(--secondary-text-color); --mdc-icon-size: 20px;
          transition: color .2s; -webkit-tap-highlight-color: transparent;
        }
        .tab ha-icon { flex: none; display: flex; }
        .tab .tl { display: flex; flex-direction: column; min-width: 0; line-height: 1.25; text-align: left; }
        .tab .tt { font-size: 13px; font-weight: 600; }
        .tab .ts { font-size: 11px; font-weight: 500; opacity: .75; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .tab .ts.act { color: rgb(var(--icon-rgb)); opacity: 1; }
        .tab.on { color: var(--primary-text-color); }
        .tab.on ha-icon { color: rgb(var(--icon-rgb)); }

        /* panels */
        .panels { display: flex; flex-wrap: wrap; justify-content: center; align-items: flex-end; gap: 8px 12px; }
        ha-card.tabbed .panels { align-items: center; touch-action: pan-y; }
        ha-card.tabbed .panel { width: 100%; align-items: center; animation: fadein .25s ease-out; }
        ha-card.tabbed .phead { display: none; }
        @keyframes fadein { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
        .panel { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
        .phead { display: flex; align-items: center; gap: 6px; padding: 0 4px; color: var(--secondary-text-color); font-size: 12px; font-weight: 500; --mdc-icon-size: 16px; }
        .phead ha-icon { display: flex; }
        .phead .pv { margin-left: auto; font-size: 12.5px; font-weight: 600; color: rgb(var(--icon-rgb)); text-align: right; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .phead.off-val .pv { color: var(--secondary-text-color); font-weight: 500; }
        svg { width: 100%; height: auto; display: block; -webkit-user-select: none; user-select: none; }

        .unit { fill: rgba(var(--icon-rgb), .18); stroke: rgba(var(--icon-rgb), .55); stroke-width: 1.5; }

        /* fix wedges + swing arcs share the same look */
        .wd, .ar { fill: rgba(var(--icon-rgb), .10); stroke: rgba(var(--icon-rgb), .28); stroke-width: 1; cursor: pointer; transition: fill .2s, stroke .2s; -webkit-tap-highlight-color: transparent; }
        @media (hover: hover) { .wd:hover, .ar:hover { fill: rgba(var(--icon-rgb), .22); } }
        .wd:active, .ar:active { fill: rgba(var(--icon-rgb), .34); }
        .wd.on, .ar.on { fill: rgba(var(--icon-rgb), .38); stroke: rgb(var(--icon-rgb)); stroke-width: 1.5; }
        .wl { font-size: 11.5px; font-weight: 600; fill: var(--primary-text-color); text-anchor: middle; dominant-baseline: central; pointer-events: none; opacity: .7; }
        .wl.on { opacity: 1; font-weight: 700; }
        .wd.empty { fill: rgba(var(--icon-rgb), .04); stroke: rgba(var(--icon-rgb), .1); pointer-events: none; cursor: default; }
        .al { font-size: 11.5px; font-weight: 600; letter-spacing: .2px; fill: var(--secondary-text-color); text-anchor: middle; dominant-baseline: central; pointer-events: none; opacity: .85; }
        .al.on { fill: rgb(var(--icon-rgb)); opacity: 1; }

        .band { fill: rgba(var(--icon-rgb), .12); pointer-events: none; animation: pulse 2.4s ease-in-out infinite; }
        @keyframes pulse { 0%, 100% { opacity: .55; } 50% { opacity: 1; } }
        .sweep { transform-box: view-box; transform: rotate(var(--a0)); pointer-events: none; }
        .sweep.anim { animation: sweep 2.6s ease-in-out infinite alternate; }
        @keyframes sweep { from { transform: rotate(var(--a0)); } to { transform: rotate(var(--a1)); } }
        .beam-base { stroke: rgba(var(--icon-rgb), .35); stroke-width: 1.5; stroke-linecap: round; pointer-events: none; }
        .beam { stroke: rgb(var(--icon-rgb)); stroke-width: 4; stroke-linecap: round; stroke-dasharray: 1 10; pointer-events: none;
                filter: drop-shadow(0 0 4px rgba(var(--icon-rgb), .8)); animation: flow .9s linear infinite; }
        .dot { fill: rgb(var(--icon-rgb)); filter: drop-shadow(0 0 3px rgba(var(--icon-rgb), .9)); }
        @keyframes flow { to { stroke-dashoffset: -11; } }
        ha-card.flat .beam, ha-card.flat .band { animation: none; }
        @media (prefers-reduced-motion: reduce) {
          ha-card.active { animation: none; box-shadow: inset 0 0 14px rgba(var(--rgb), .22); }
          .beam, .band, .sweep.anim, ha-card.tabbed .panel { animation: none; }
        }

        /* ---------- Bubble Card style ---------- */
        ha-card.bubble, ha-card.bubble:not(.off) {
          border-radius: 32px; padding: 8px 12px; gap: 4px;
          background: var(--ha-card-background, var(--card-background-color, rgba(30,30,30,1)));
          -webkit-backdrop-filter: none; backdrop-filter: none;
        }
        ha-card.bubble .tile { width: 40px; height: 40px; margin: 0; }
        ha-card.bubble .tile ha-icon { --mdc-icon-size: 24px; }
        ha-card.bubble .track { border-radius: 24px; }
        ha-card.bubble .ind, ha-card.bubble .tab { border-radius: 20px; }
      </style>
      <ha-card>
        <div class="head">
          <div class="tile"><ha-icon></ha-icon></div>
          <div class="info"><div class="name"></div><div class="sub"></div></div>
        </div>
        <div class="track" hidden><div class="seg" role="tablist"></div></div>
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
    this._panels = $(".panels");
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
    // swipe left / right on the diagram to switch tabs
    this._panels.addEventListener("pointerdown", (e) => {
      this._swipe = this._card.classList.contains("tabbed") ? { x: e.clientX, y: e.clientY } : null;
    });
    this._panels.addEventListener("pointerup", (e) => {
      const s = this._swipe;
      this._swipe = null;
      if (!s) return;
      const dx = e.clientX - s.x, dy = e.clientY - s.y;
      if (Math.abs(dx) < 50 || Math.abs(dx) < 1.5 * Math.abs(dy)) return;
      const axes = this._models?.map((m) => m.axis) || [];
      const i = axes.indexOf(this._view) + (dx < 0 ? 1 : -1);
      if (i < 0 || i >= axes.length) return;
      this._swiped = true;
      setTimeout(() => (this._swiped = false), 400);
      this._view = axes[i];
      this.dispatchEvent(new CustomEvent("haptic", { detail: "selection", bubbles: true, composed: true }));
      this._render();
    });
    this._panels.addEventListener("pointercancel", () => (this._swipe = null));

    this.shadowRoot.addEventListener("click", (e) => {
      if (this._swiped) { this._swiped = false; return; }
      const t = e.target.closest("[data-kind]");
      if (t) { this._act(t.dataset.axis, t.dataset.kind, t.dataset.opt); return; }
      const tab = e.target.closest("[data-view]");
      if (tab) { this._view = tab.dataset.view; this._render(); }
    });
  }

  connectedCallback() {
    if (!this._ro) {
      this._ro = new ResizeObserver(() => {
        const w = this._card.clientWidth;
        if (Math.abs(w - (this._cw || 0)) > 1) { this._cw = w; this._render(); }
      });
    }
    this._ro.observe(this._card);
  }

  disconnectedCallback() { this._ro?.disconnect(); }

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

  getCardSize() { return 4; }
  getGridOptions() { return { columns: 12, min_columns: 4, rows: "auto" }; }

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
    (fx?.options || []).forEach((o) => {
      if (isOff(o)) return;
      const s = fixSlot(axis, o);
      if (s != null && !slots[s]) slots[s] = o;
    });
    const swings = (sw?.options || []).filter((o) => !isOff(o)).map((o) => ({ o, range: swingRange(axis, o) }));
    const g = makeGeo(axis, packRings(swings));
    const swOn = !!sw && !sw.unavailable && !isOff(sw.state);
    const fxOn = !!fx && !fx.unavailable && !isOff(fx.state);
    const slot = fxOn ? slots.indexOf(fx.state) : -1;
    let text = "Off";
    if ((sw && sw.unavailable) || (fx && fx.unavailable)) text = sw?.missing || fx?.missing ? "Entity not found" : "Unavailable";
    else if (swOn && fxOn) text = `${sw.state} + ${fx.state}`;
    else if (swOn) text = sw.state;
    else if (fxOn) text = fx.state;
    return { axis, g, sw, fx, slots, swings, swOn, fxOn, slot, text };
  }

  // ---------- render ----------
  _svg(m) {
    const g = m.g;
    // vertical: Up on the right, Down on the left (flip_vertical: true puts Up on the left)
    const flip = m.axis === "horizontal" ? this._config.flip_horizontal === true : this._config.flip_vertical !== true;
    const flow = this._config.airflow_animation !== false;
    const beam = () => {
      const x1 = g.ox + g.r0 + 2, x2 = g.ox + g.rw - 6;
      return `<line class="beam-base" x1="${x1}" y1="${g.oy}" x2="${x2}" y2="${g.oy}"/><line class="beam" x1="${x1}" y1="${g.oy}" x2="${x2}" y2="${g.oy}"/>`;
    };

    let s = `<svg viewBox="0 0 ${f1(g.w)} ${f1(g.h)}" role="group" aria-label="${esc(AXES[m.axis].title)} airflow direction">`;
    s += scenery(g);

    // fix wedges
    let labels = "";
    for (let i = 0; i < 5; i++) {
      const [t1, t2] = g.span(i, flip);
      const opt = m.slots[i];
      const d = sector(g, g.r0, g.rw, t1, t2);
      if (!opt) { s += `<path class="wd empty" d="${d}"/>`; continue; }
      const on = i === m.slot;
      s += `<path class="wd${on ? " on" : ""}" data-kind="fix" data-axis="${m.axis}" data-opt="${esc(opt)}" tabindex="0" role="button" aria-pressed="${on}" aria-label="${esc(opt)}" d="${d}"><title>${esc(opt)}</title></path>`;
      // short label inside each wedge so the fixed positions are readable without hovering
      const [lx, ly] = pt(g, g.r0 + (g.rw - g.r0) * 0.62, (t1 + t2) / 2);
      labels += `<text class="wl${on ? " on" : ""}" x="${f1(lx)}" y="${f1(ly)}">${esc(AXES[m.axis].labels[i])}</text>`;
    }

    // swing arcs, one ring per non-overlapping group, labelled along the arc
    const span = (rg) => {
      const all = [...g.span(rg[0], flip), ...g.span(rg[1], flip)];
      return [Math.min(...all), Math.max(...all)];
    };
    let active = null;
    m.swings.forEach((x) => {
      const [lo, hi] = span(x.range);
      const ri = ringIn(g, x.ring), ro = ri + g.T;
      const on = m.swOn && m.sw.state === x.o;
      if (on) active = { x, lo, hi, ri, ro };
      s += `<path class="ar${on ? " on" : ""}" data-kind="swing" data-axis="${m.axis}" data-opt="${esc(x.o)}" tabindex="0" role="button" aria-pressed="${on}" aria-label="${esc(x.o)}" d="${sector(g, ri, ro, lo, hi)}"><title>${esc(x.o)}</title></path>`;
      const c = (lo + hi) / 2, [tx, ty] = pt(g, (ri + ro) / 2, c);
      s += `<text class="al${on ? " on" : ""}" transform="translate(${f1(tx)} ${f1(ty)}) rotate(${f1(c - 90)})">${esc(chipLabel(x.o))}</text>`;
    });

    // active swing: tint over the covered wedges + a beam and a dot sweeping back and forth
    if (active) {
      const { lo, hi, ri, ro } = active;
      s += `<path class="band" d="${sector(g, g.r0, g.rw, lo, hi, 0)}"/>`;
      if (flow) {
        const a0 = lo + 4, a1 = hi - 4, rm = (ri + ro) / 2;
        s += `<g class="sweep anim" style="transform-origin:${f1(g.ox)}px ${f1(g.oy)}px;--a0:${f1(a0)}deg;--a1:${f1(a1)}deg">${beam()}<circle class="dot" cx="${f1(g.ox + rm)}" cy="${f1(g.oy)}" r="3.2"/></g>`;
      }
    }
    // active fix: steady airflow line through the chosen wedge
    if (m.slot >= 0) {
      const [t1, t2] = g.span(m.slot, flip);
      s += `<g transform="rotate(${f1((t1 + t2) / 2)} ${f1(g.ox)} ${f1(g.oy)})" pointer-events="none">${beam()}</g>`;
    }
    return s + labels + `</svg>`;
  }

  _panelHtml(m, k, H) {
    const a = AXES[m.axis];
    const off = !m.swOn && !m.fxOn;
    // H set: fit to that exact height (both tabs identical height); otherwise use the px-per-unit scale k
    const w = Math.round(H ? (m.g.w * H) / m.g.h : m.g.w * k);
    return `
      <div class="phead${off ? " off-val" : ""}"><ha-icon icon="${a.icon}"></ha-icon><span>${a.title}</span><span class="pv">${esc(m.text)}</span></div>
      <div style="width:${w}px;max-width:100%">${this._svg(m)}</div>`;
  }

  _render() {
    if (!this._config || !this._hass) return;
    const cfg = this._config;
    const models = AXIS_IDS.map((a) => this._axisModel(a)).filter(Boolean);
    const scale = Math.min(Math.max(Number(cfg.size) || 85, 50), 130) / 100;
    if (!this._view || !models.some((m) => m.axis === this._view)) {
      this._view = models.some((m) => m.axis === cfg.default_view) ? cfg.default_view : models[0].axis;
    }

    this._models = models;

    // tabs by default (one view at a time); "both" = always side by side; "auto" = side by side only if they fit
    const layout = cfg.layout === "both" || cfg.layout === "auto" ? cfg.layout : "tabs";
    const need = models.reduce((s, m) => s + m.g.w * scale, 0) + 12 * (models.length - 1) + 24;
    const both = models.length < 2 || layout === "both" || (layout === "auto" && (!this._cw || this._cw >= need));
    const tabbed = !both;
    this._card.classList.toggle("tabbed", tabbed);

    const anyOn = models.some((m) => m.swOn || m.fxOn);
    const rgb = toRgb(cfg.color) || DEFAULT_RGB;
    const accent = anyOn && cfg.icon_coloring !== false ? rgb : "142,142,147";

    this._card.classList.toggle("bubble", cfg.card_style === "bubble");
    this._card.classList.toggle("static", cfg.animation === false);   // glow animation off -> steady glow
    this._card.classList.toggle("plain", cfg.coloring === false);     // card coloring off -> no tint, no glow
    this._card.classList.toggle("flat", cfg.airflow_animation === false);
    this._card.classList.toggle("off", !anyOn);
    this._card.classList.toggle("active", anyOn);
    this._card.style.setProperty("--rgb", anyOn ? rgb : "142,142,147");
    this._card.style.setProperty("--icon-rgb", accent);

    // header (optional)
    this._head.hidden = cfg.show_header !== true;
    this._tile.setAttribute("icon", cfg.icon || "mdi:weather-windy");
    this._name.textContent = cfg.name || "Swing mode";
    this._sub.textContent = models.map((m) => `${AXES[m.axis].title}: ${m.text}`).join(" · ");

    // tabs
    const tabsKey = models.map((m) => m.axis).join();
    if (tabsKey !== this._tabsKey) {
      this._tabsKey = tabsKey;
      this._seg.style.setProperty("--n", models.length);
      this._seg.innerHTML =
        `<div class="ind"></div>` +
        models.map((m) => `<button class="tab" role="tab" data-view="${m.axis}"><ha-icon icon="${AXES[m.axis].icon}"></ha-icon><span class="tl"><span class="tt">${AXES[m.axis].title}</span><span class="ts"></span></span></button>`).join("");
    }
    this._tabs.hidden = both;
    this._seg.style.setProperty("--i", Math.max(models.findIndex((m) => m.axis === this._view), 0));
    this._seg.querySelectorAll(".tab").forEach((b) => {
      const m = models.find((x) => x.axis === b.dataset.view);
      const sel = b.dataset.view === this._view;
      b.classList.toggle("on", sel);
      b.setAttribute("aria-selected", sel);
      const ts = b.querySelector(".ts");
      if (m && ts.textContent !== m.text) ts.textContent = m.text;
      ts.classList.toggle("act", !!m && (m.swOn || m.fxOn));
    });

    // single-view mode: every diagram is drawn at exactly the same height H (shrunk if the widest would not fit)
    const lone = tabbed || (models.length === 1 && layout !== "both");
    let H = 0;
    if (lone) {
      const avail = this._cw ? Math.max(this._cw - (cfg.card_style === "bubble" ? 24 : 20), 0) : Infinity;
      H = Math.floor(Math.min(LONE_H * scale, ...models.map((m) => (avail * m.g.h) / m.g.w)));
    }

    // panels
    AXIS_IDS.forEach((axis) => {
      const m = models.find((x) => x.axis === axis);
      const el = this._panel[axis];
      el.hidden = !m || (!both && axis !== this._view);
      if (!m) return;
      const html = this._panelHtml(m, scale, H);
      if (html !== this._html[axis]) { this._html[axis] = html; el.innerHTML = html; }
    });

    // keep the card the same height whichever tab is open (the two diagrams have different aspect ratios)
    const minH = tabbed ? `${H}px` : "";
    if (this._panels.style.minHeight !== minH) this._panels.style.minHeight = minH;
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

    if (kind === "swing" && sw) {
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
  default_view: "Starting tab",
  card_style: "Card style (icon, icon box and borders)",
  color: "Accent color override (e.g. #00bcd4)",
  size: "Diagram size (%)",
  show_header: "Show header",
  animation: "Glow animation",
  coloring: "Card mode coloring",
  icon_coloring: "Diagram mode coloring",
  airflow_animation: "Airflow animation (moving beams)",
  exclusive: "Fix and swing are exclusive",
  flip_horizontal: "Flip left / right in the diagram",
  flip_vertical: "Put Up on the left (vertical dial)",
};
const EDITOR_HELPERS = {
  exclusive: "Choosing a fix position turns the swing off, and the other way round.",
  flip_horizontal: "Turn on if “Left” on the diagram is your right.",
};
const EDITOR_DEFAULTS = {
  layout: "tabs", default_view: "vertical", card_style: "mushroom", size: 85,
  show_header: false, animation: true, coloring: true, icon_coloring: true, airflow_animation: true,
  exclusive: true, flip_horizontal: false, flip_vertical: false,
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
      { name: "layout", selector: { select: { mode: "dropdown", options: [{ value: "tabs", label: "Tabs, one view at a time (best for mobile)" }, { value: "auto", label: "Auto (side by side if they fit)" }, { value: "both", label: "Always side by side" }] } } },
      { name: "default_view", selector: { select: { mode: "dropdown", options: [{ value: "vertical", label: "Vertical" }, { value: "horizontal", label: "Horizontal" }] } } },
      { name: "card_style", selector: { select: { mode: "dropdown", options: [{ value: "mushroom", label: "Mushroom" }, { value: "bubble", label: "Bubble" }] } } },
      { name: "size", selector: { number: { min: 50, max: 130, step: 5, mode: "box", unit_of_measurement: "%" } } },
      { name: "color", selector: { text: {} } },
      { name: "show_header", selector: { boolean: {} } },
      { name: "animation", selector: { boolean: {} } },
      { name: "coloring", selector: { boolean: {} } },
      { name: "icon_coloring", selector: { boolean: {} } },
      { name: "airflow_animation", selector: { boolean: {} } },
      { name: "exclusive", selector: { boolean: {} } },
      { name: "flip_horizontal", selector: { boolean: {} } },
      { name: "flip_vertical", selector: { boolean: {} } },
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
    description: "Compact graphical swing and fix control for an air conditioner (vertical and horizontal, one tab each).",
    preview: true,
  });
}
console.info(`%c AC-SWING-CARD %c v${CARD_VERSION} `, "color:white;background:#00BCD4;font-weight:700", "color:#00BCD4;background:white");
