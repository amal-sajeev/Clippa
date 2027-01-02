// Sony Vegas–style Track Motion Engine, 8 Interpolation Curves,
// Nekomikuri Kinetic Recipes, Interactive 2D Canvas, and Keyframe Lane UI.

import { fmtTime } from "./api.js";
import { SVG_POPOUT, SVG_DOCK } from "./popout.js";

export const INTERP_CURVES = [
  { id: "linear", label: "Linear", tip: "Constant speed between keyframes", path: "M2 14 L22 2" },
  { id: "fast", label: "Fast", tip: "Starts fast, eases gently into target", path: "M2 14 Q4 2 22 2" },
  { id: "slow", label: "Slow", tip: "Starts slow, accelerates into target", path: "M2 14 Q18 14 22 2" },
  { id: "smooth", label: "Smooth", tip: "Balanced ease-in and ease-out (Vegas Smooth)", path: "M2 14 C10 14 14 2 22 2" },
  { id: "sharp", label: "Sharp", tip: "Punchy snap curve through midpoint", path: "M2 14 C12 14 12 2 22 2" },
  { id: "hold", label: "Hold", tip: "Instant step change at next keyframe", path: "M2 14 L18 14 L18 2 L22 2" },
  { id: "overshoot", label: "Pop", tip: "Overshoots target then settles back", path: "M2 14 C10 14 13 -1 17 1 C19 2 20 2 22 2" },
  { id: "bounce", label: "Bounce", tip: "Elastic floor bounce settle", path: "M2 14 L10 2 L14 8 L18 2 L20 4 L22 2" },
];

export function defaultMotionConfig() {
  return {
    enabled: false,
    lock_aspect: true,
    scale_about_center: true,
    keyframes: [],
    shadow_enabled: false,
    shadow_color: "#000000",
    shadow_opacity: 0.78,
    shadow_blur: 10,
    shadow_x: 6,
    shadow_y: 8,
    glow_enabled: false,
    glow_color: "#FFFFFF",
    glow_opacity: 0.75,
    glow_blur: 14,
  };
}

export function defaultKeyframe(time_ms = 0, interp = "smooth") {
  return {
    time_ms: Math.max(0, Math.round(time_ms)),
    x: 0,
    y: 0,
    scale_x: 100,
    scale_y: 100,
    rotation_deg: 0,
    skew_x_deg: 0,
    skew_y_deg: 0,
    anchor_x: 0,
    anchor_y: 0,
    opacity: 1,
    interp,
  };
}

function easeOutCubic(t) {
  const u = 1 - t;
  return 1 - u * u * u;
}
function easeInCubic(t) {
  return t * t * t;
}
function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const u = t - 1;
  return 1 + c3 * u * u * u + c1 * u * u;
}
function bounceOut(t) {
  if (t < 1 / 2.75) return 7.5625 * t * t;
  if (t < 2 / 2.75) { const u = t - 1.5 / 2.75; return 7.5625 * u * u + 0.75; }
  if (t < 2.5 / 2.75) { const u = t - 2.25 / 2.75; return 7.5625 * u * u + 0.9375; }
  const u = t - 2.625 / 2.75;
  return 7.5625 * u * u + 0.984375;
}

export function evalCurve(curve, rawT) {
  const t = Math.max(0, Math.min(1, rawT));
  switch (curve) {
    case "hold": return t >= 1 ? 1 : 0;
    case "fast": return easeOutCubic(t);
    case "slow": return easeInCubic(t);
    case "smooth": return t * t * (3 - 2 * t);
    case "sharp": return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    case "overshoot": return easeOutBack(t);
    case "bounce": return bounceOut(t);
    default: return t;
  }
}

function lerp(a, b, u) {
  return a + (b - a) * u;
}

export function identityMotion() {
  return {
    x: 0,
    y: 0,
    scale_x: 100,
    scale_y: 100,
    rotation_deg: 0,
    skew_x_deg: 0,
    skew_y_deg: 0,
    anchor_x: 0,
    anchor_y: 0,
    opacity: 1,
  };
}

/** 1:1 mirror of Blood `evaluate_motion_at` */
export function evaluateMotion(cfg, tMs) {
  if (!cfg || !cfg.enabled || !cfg.keyframes || cfg.keyframes.length === 0) {
    return identityMotion();
  }
  const sorted = [...cfg.keyframes].sort((a, b) => a.time_ms - b.time_ms);
  const pick = (k) => ({
    x: k.x ?? 0,
    y: k.y ?? 0,
    scale_x: k.scale_x ?? 100,
    scale_y: k.scale_y ?? 100,
    rotation_deg: k.rotation_deg ?? 0,
    skew_x_deg: k.skew_x_deg ?? 0,
    skew_y_deg: k.skew_y_deg ?? 0,
    anchor_x: k.anchor_x ?? 0,
    anchor_y: k.anchor_y ?? 0,
    opacity: k.opacity ?? 1,
  });
  if (sorted.length === 1 || tMs <= sorted[0].time_ms) return pick(sorted[0]);
  if (tMs >= sorted[sorted.length - 1].time_ms) return pick(sorted[sorted.length - 1]);
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (tMs >= a.time_ms && tMs <= b.time_ms) {
      const span = b.time_ms - a.time_ms;
      if (span <= 0) return pick(b);
      const u = evalCurve(a.interp || "smooth", (tMs - a.time_ms) / span);
      return {
        x: lerp(a.x ?? 0, b.x ?? 0, u),
        y: lerp(a.y ?? 0, b.y ?? 0, u),
        scale_x: lerp(a.scale_x ?? 100, b.scale_x ?? 100, u),
        scale_y: lerp(a.scale_y ?? 100, b.scale_y ?? 100, u),
        rotation_deg: lerp(a.rotation_deg ?? 0, b.rotation_deg ?? 0, u),
        skew_x_deg: lerp(a.skew_x_deg ?? 0, b.skew_x_deg ?? 0, u),
        skew_y_deg: lerp(a.skew_y_deg ?? 0, b.skew_y_deg ?? 0, u),
        anchor_x: lerp(a.anchor_x ?? 0, b.anchor_x ?? 0, u),
        anchor_y: lerp(a.anchor_y ?? 0, b.anchor_y ?? 0, u),
        opacity: Math.max(0, Math.min(1, lerp(a.opacity ?? 1, b.opacity ?? 1, u))),
      };
    }
  }
  return pick(sorted[sorted.length - 1]);
}

export const MOTION_RECIPES = [
  {
    id: "pop_bounce",
    label: "Pop-In Bounce",
    tip: "Classic Nekomikuri elastic pop from 35% to 100% with slight overshoot",
    build: (dur) => [
      { ...defaultKeyframe(0, "overshoot"), scale_x: 35, scale_y: 35, opacity: 0.25 },
      { ...defaultKeyframe(Math.min(260, Math.round(dur * 0.35)), "smooth"), scale_x: 100, scale_y: 100, opacity: 1 },
    ],
  },
  {
    id: "squash_slam",
    label: "Squash & Slam",
    tip: "Wide squash impact dropping into a crisp upright settle",
    build: (dur) => [
      { ...defaultKeyframe(0, "fast"), y: -110, scale_x: 82, scale_y: 132, opacity: 0.4 },
      { ...defaultKeyframe(Math.min(140, Math.round(dur * 0.18)), "overshoot"), y: 14, scale_x: 126, scale_y: 74, opacity: 1 },
      { ...defaultKeyframe(Math.min(310, Math.round(dur * 0.4)), "smooth"), y: 0, scale_x: 100, scale_y: 100, opacity: 1 },
    ],
  },
  {
    id: "whip_up",
    label: "Whip Slide Up",
    tip: "Snappy upward whip entrance with skew tilt",
    build: (dur) => [
      { ...defaultKeyframe(0, "fast"), y: 140, skew_x_deg: -12, opacity: 0 },
      { ...defaultKeyframe(Math.min(240, Math.round(dur * 0.32)), "smooth"), y: 0, skew_x_deg: 0, opacity: 1 },
    ],
  },
  {
    id: "whip_left",
    label: "Whip Slide Left",
    tip: "Fast lateral entry from the right edge with momentum slant",
    build: (dur) => [
      { ...defaultKeyframe(0, "fast"), x: 260, skew_x_deg: 18, opacity: 0 },
      { ...defaultKeyframe(Math.min(240, Math.round(dur * 0.32)), "smooth"), x: 0, skew_x_deg: 0, opacity: 1 },
    ],
  },
  {
    id: "comic_hold",
    label: "Comic Hold Pop",
    tip: "Stepped manga-style scale jump using Hold keyframes",
    build: (dur) => [
      { ...defaultKeyframe(0, "hold"), scale_x: 88, scale_y: 88, rotation_deg: -4 },
      { ...defaultKeyframe(Math.round(dur * 0.25), "hold"), scale_x: 112, scale_y: 112, rotation_deg: 3 },
      { ...defaultKeyframe(Math.round(dur * 0.5), "smooth"), scale_x: 100, scale_y: 100, rotation_deg: 0 },
    ],
  },
  {
    id: "panic_slam",
    label: "Panic Slam + Shake",
    tip: "Impactful zoom slam paired with continuous frantic shake",
    extraShake: true,
    build: (dur) => [
      { ...defaultKeyframe(0, "fast"), scale_x: 185, scale_y: 185, rotation_deg: -7, opacity: 0.5 },
      { ...defaultKeyframe(Math.min(180, Math.round(dur * 0.22)), "smooth"), scale_x: 108, scale_y: 108, rotation_deg: -2, opacity: 1 },
    ],
  },
  {
    id: "smooth_float",
    label: "Smooth Float",
    tip: "Gentle bobbing float across the caption duration",
    build: (dur) => [
      { ...defaultKeyframe(0, "smooth"), y: 8 },
      { ...defaultKeyframe(Math.round(dur * 0.5), "smooth"), y: -12 },
      { ...defaultKeyframe(dur, "smooth"), y: 8 },
    ],
  },
  {
    id: "exit_drop",
    label: "Bounce Drop Exit",
    tip: "Holds steady then drops out with a playful tilt at the end",
    build: (dur) => [
      { ...defaultKeyframe(0, "smooth"), y: 0, rotation_deg: 0, opacity: 1 },
      { ...defaultKeyframe(Math.max(100, Math.round(dur * 0.72)), "slow"), y: 0, rotation_deg: 0, opacity: 1 },
      { ...defaultKeyframe(dur, "smooth"), y: 150, rotation_deg: 10, opacity: 0 },
    ],
  },
];

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k === "html") node.innerHTML = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v !== false && v != null) node.setAttribute(k, v === true ? "" : String(v));
  }
  for (const ch of children) {
    if (ch == null) continue;
    node.appendChild(typeof ch === "string" ? document.createTextNode(ch) : ch);
  }
  return node;
}

export class TrackMotionPanel {
  constructor(app) {
    this.app = app;
    this.scope = "caption"; // "caption" | "track"
    this.targetTrackId = "trk_s1";
    this.axis = "xy"; // "xy" | "x" | "y"
    this.snapGrid = true;
    this.selectedKfIdx = 0;
    this.clipboardKf = null;
    this.clipboardMotion = null;
    this.canvasDrag = null;
    this.activeCanvas = null;
  }

  resolveTarget() {
    const proj = this.app.project;
    if (this.scope === "caption") {
      const sub = proj.subtitles.find((s) => s.id === this.app.selectedSubId);
      if (sub) {
        if (!sub.motion) sub.motion = defaultMotionConfig();
        const dur = Math.max(200, sub.end_ms - sub.start_ms);
        const relT = Math.max(0, Math.min(dur, Math.round(this.app.playheadMs - sub.start_ms)));
        return {
          scope: "caption",
          label: (sub.text || "(empty caption)").slice(0, 32),
          obj: sub,
          cfg: sub.motion,
          startMs: sub.start_ms,
          durMs: dur,
          curT: relT,
        };
      }
    }
    const tr =
      proj.tracks.find((t) => t.id === this.targetTrackId) ||
      proj.tracks.find((t) => t.id === this.app.activeTrackId) ||
      proj.tracks[0];
    if (!tr) return null;
    if (!tr.motion) tr.motion = defaultMotionConfig();
    const dur = Math.max(1000, proj.duration_ms || 60000);
    return {
      scope: "track",
      label: tr.name,
      obj: tr,
      cfg: tr.motion,
      startMs: 0,
      durMs: dur,
      curT: Math.max(0, Math.min(dur, Math.round(this.app.playheadMs))),
    };
  }

  ensureMotionAndKf(target) {
    target.cfg.enabled = true;
    if (!target.cfg.keyframes) target.cfg.keyframes = [];
    if (target.cfg.keyframes.length === 0) {
      target.cfg.keyframes.push(defaultKeyframe(0, "smooth"));
      this.selectedKfIdx = 0;
    }
    let idx = target.cfg.keyframes.findIndex((k) => Math.abs(k.time_ms - target.curT) <= 30);
    if (idx < 0) {
      const ev = evaluateMotion(target.cfg, target.curT);
      const nk = { ...defaultKeyframe(target.curT, "smooth"), ...ev };
      target.cfg.keyframes.push(nk);
      target.cfg.keyframes.sort((a, b) => a.time_ms - b.time_ms);
      idx = target.cfg.keyframes.findIndex((k) => k === nk);
    }
    this.selectedKfIdx = Math.max(0, idx);
    return target.cfg.keyframes[this.selectedKfIdx];
  }

  renderIntoDrawer(drawerEl) {
    if (this._canvasRO) {
      this._canvasRO.disconnect();
      this._canvasRO = null;
    }
    drawerEl.innerHTML = "";
    const target = this.resolveTarget();
    const popped = Boolean(this.app.popouts?.isPoppedOut("track_motion"));

    // Header
    const header = el("div", { class: "tm-header" }, [
      el("span", { class: "panel-title", text: "Track Motion" }),
      this.buildScopeSeg(),
      target
        ? el("span", { class: "badge", text: `${target.scope === "caption" ? "Caption" : "Track"}: ${target.label}` })
        : null,
      el("span", { style: "flex:1" }),
      el("button", {
        class: "btn compact",
        text: "Reset Frame",
        "data-tip": "Reset Keyframe::Reset X, Y, Scale, Rotation, Skew, and Anchor to neutral values",
        onClick: () => {
          if (!target) return;
          const kf = this.ensureMotionAndKf(target);
          Object.assign(kf, { x: 0, y: 0, scale_x: 100, scale_y: 100, rotation_deg: 0, skew_x_deg: 0, skew_y_deg: 0, anchor_x: 0, anchor_y: 0, opacity: 1 });
          this.app.commitProject("Reset Track Motion frame");
        },
      }),
      el("button", {
        class: "btn compact" + (popped ? " active" : ""),
        html: `${popped ? SVG_DOCK : SVG_POPOUT}<span>${popped ? "Dock" : "Pop Out"}</span>`,
        "data-tip": popped
          ? "Dock Track Motion::Return Track Motion back inside the main window"
          : "Pop Out Track Motion::Detach Track Motion into a separate floating window (Sony Vegas style)",
        onClick: () => this.app.popouts?.togglePopOut("track_motion"),
      }),
      el("button", {
        class: "btn ghost icon-only compact",
        text: "×",
        "aria-label": "Close Track Motion",
        "data-tip": "Close Track Motion::Close the Track Motion window",
        onClick: () => this.app.toggleTrackMotionDrawer(false),
      }),
    ]);
    drawerEl.appendChild(header);

    if (!target) {
      drawerEl.appendChild(el("div", { class: "empty-hint", text: "Select a caption or track to animate with Track Motion." }));
      return;
    }

    const body = el("div", { class: "tm-body" });

    // Left: Interactive 2D Vegas Track Motion Canvas
    const canvasCol = el("div", { class: "tm-canvas-col" });
    canvasCol.appendChild(this.buildCanvasToolbar(target));
    const wrap = el("div", { class: "tm-canvas-wrap" });
    const cv = el("canvas", { class: "tm-canvas", "aria-label": "Track Motion 2D canvas" });
    wrap.appendChild(cv);
    canvasCol.appendChild(wrap);
    this.activeCanvas = cv;
    this.wireCanvas(cv, target);
    body.appendChild(canvasCol);

    // Right: Properties + 2D Shadow + 2D Glow + Recipes
    const propsCol = el("div", { class: "tm-props-col" });
    this.appendMotionControls(propsCol, target, true);
    body.appendChild(propsCol);

    drawerEl.appendChild(body);
    drawerEl.appendChild(this.buildKeyframeLane(target));
    const redraw = () => this.drawCanvas(cv, this.resolveTarget() || target);
    requestAnimationFrame(redraw);
    if (typeof ResizeObserver !== "undefined") {
      this._canvasRO = new ResizeObserver(redraw);
      this._canvasRO.observe(wrap);
    }
  }

  renderIntoInspector(container) {
    container.innerHTML = "";
    const target = this.resolveTarget();
    const topBar = el("div", { class: "ctrl-inline", style: "justify-content:space-between" }, [
      this.buildScopeSeg(),
      el("button", {
        class: "btn compact primary",
        text: "Wide Editor",
        "data-tip": "Open Wide Track Motion::Expand the full Vegas Track Motion canvas and wide keyframe lane",
        onClick: () => this.app.toggleTrackMotionDrawer(true),
      }),
    ]);
    container.appendChild(topBar);

    if (!target) {
      container.appendChild(el("div", { class: "empty-hint", text: "Select a caption or switch to Track scope to animate." }));
      return;
    }

    this.appendMotionControls(container, target, false);
    container.appendChild(this.buildKeyframeLane(target));
  }

  buildScopeSeg() {
    const mk = (id, label, tip) =>
      el("button", {
        class: "seg-btn" + (this.scope === id ? " active" : ""),
        text: label,
        "data-tip": tip,
        onClick: () => {
          this.scope = id;
          if (id === "track") this.targetTrackId = this.app.activeTrackId;
          this.selectedKfIdx = 0;
          this.app.refreshMotionViews();
          this.app.inspector.renderRight();
        },
      });
    return el("div", { class: "seg-group" }, [
      mk("caption", "Caption", "Caption Motion::Animate only the selected subtitle (times relative to caption start)"),
      mk("track", "Track", "Track Motion::Animate every item on the active timeline track (Sony Vegas style)"),
    ]);
  }

  buildCanvasToolbar(target) {
    const axisBtn = (id, label, tip) =>
      el("button", {
        class: "seg-btn" + (this.axis === id ? " active" : ""),
        text: label,
        "data-tip": tip,
        onClick: () => {
          this.axis = id;
          this.app.refreshMotionViews();
        },
      });
    return el("div", { class: "tm-toolbar" }, [
      el("div", { class: "seg-group" }, [
        axisBtn("xy", "XY", "Move X & Y::Drag freely along both axes"),
        axisBtn("x", "X", "Lock X Only::Constrain dragging horizontally"),
        axisBtn("y", "Y", "Lock Y Only::Constrain dragging vertically"),
      ]),
      el("button", {
        class: "btn compact" + (target.cfg.lock_aspect ? " active" : ""),
        text: "Lock Aspect",
        "data-tip": "Lock Aspect Ratio::Scale X and Y together when dragging corners",
        onClick: () => {
          target.cfg.lock_aspect = !target.cfg.lock_aspect;
          this.app.commitProject("Toggle Lock Aspect");
        },
      }),
      el("button", {
        class: "btn compact" + (this.snapGrid ? " active" : ""),
        text: "Snap Grid",
        "data-tip": "Snap to Center/Grid::Magnetically snap dragged position to 0,0 center crosshairs",
        onClick: () => {
          this.snapGrid = !this.snapGrid;
          this.app.refreshMotionViews();
        },
      }),
      el("button", {
        class: "btn compact",
        text: "Center",
        "data-tip": "Restore to Center::Set Position X and Y back to 0",
        onClick: () => {
          const kf = this.ensureMotionAndKf(target);
          kf.x = 0;
          kf.y = 0;
          this.app.commitProject("Center Track Motion");
        },
      }),
    ]);
  }

  appendMotionControls(parent, target, isWide) {
    const cfg = target.cfg;
    const ev = evaluateMotion(cfg, target.curT);
    const activeKf =
      cfg.keyframes && cfg.keyframes[this.selectedKfIdx]
        ? cfg.keyframes[this.selectedKfIdx]
        : null;

    // Enable switch
    parent.appendChild(
      el("label", { class: "toggle-row", "data-tip": "Enable Track Motion::Turn keyframed 2D transforms, shadow, and glow on or off" }, [
        el("span", { text: "Enable Track Motion" }),
        el("input", {
          type: "checkbox",
          class: "switch-input",
          role: "switch",
          checked: Boolean(cfg.enabled),
          onChange: (e) => {
            cfg.enabled = e.target.checked;
            if (cfg.enabled && (!cfg.keyframes || cfg.keyframes.length === 0)) {
              cfg.keyframes = [defaultKeyframe(0, "smooth")];
              this.selectedKfIdx = 0;
            }
            this.app.commitProject(cfg.enabled ? "Enable Track Motion" : "Disable Track Motion");
          },
        }),
      ])
    );

    // Quick Nekomikuri Kinetic Recipes + Saved User Recipes
    const recipeGrid = el("div", { class: "recipe-grid" });
    for (const r of MOTION_RECIPES) {
      recipeGrid.appendChild(
        el("button", {
          class: "btn compact",
          text: r.label,
          "data-tip": `${r.label}::${r.tip}`,
          onClick: () => {
            cfg.enabled = true;
            cfg.keyframes = r.build(target.durMs);
            this.selectedKfIdx = 0;
            if (r.extraShake && target.scope === "caption") {
              target.obj.scream_active = true;
            }
            this.app.commitProject(`Motion: ${r.label}`);
          },
        })
      );
    }
    const savedRecipes = (this.app.project.fx_presets || []).filter((p) => p.kind === "motion" && p.motion);
    for (const sp of savedRecipes) {
      recipeGrid.appendChild(
        el("button", {
          class: "btn compact active",
          text: sp.name || "Saved Motion",
          "data-tip": `Saved Recipe: ${sp.name}::Click to apply saved motion curve (right-click to remove)`,
          onClick: () => {
            Object.assign(cfg, structuredClone(sp.motion), { enabled: true });
            this.selectedKfIdx = 0;
            this.app.commitProject(`Apply motion recipe: ${sp.name}`);
          },
          onContextmenu: (e) => {
            e.preventDefault();
            this.app.project.fx_presets = (this.app.project.fx_presets || []).filter((x) => x.id !== sp.id);
            this.app.commitProject(`Delete motion recipe: ${sp.name}`);
          },
        })
      );
    }

    const curveClipboardRow = el("div", { class: "action-strip" }, [
      el("button", {
        class: "btn compact",
        text: "Copy Curve",
        disabled: !cfg.keyframes?.length,
        "data-tip": "Copy Entire Motion Curve::Copy all keyframes, easing curves, shadow, and glow to paste onto another caption or track",
        onClick: () => {
          this.clipboardMotion = structuredClone(cfg);
          this.app.setStatus(`Copied motion curve (${cfg.keyframes.length} keyframes)`);
          this.app.inspector.renderRight();
          this.app.refreshMotionViews();
        },
      }),
      el("button", {
        class: "btn compact",
        text: "Paste Curve",
        disabled: !this.clipboardMotion,
        "data-tip": "Paste Entire Motion Curve::Apply the copied keyframe curve and easing to the current target",
        onClick: () => {
          if (!this.clipboardMotion) return;
          Object.assign(cfg, structuredClone(this.clipboardMotion), { enabled: true });
          this.selectedKfIdx = 0;
          this.app.commitProject("Paste motion curve");
        },
      }),
      el("button", {
        class: "btn compact",
        text: "+ Save Recipe",
        disabled: !cfg.keyframes?.length,
        "data-tip": "Save Motion Recipe::Save the current keyframe curve as a reusable studio motion recipe",
        onClick: () => {
          if (!this.app.project.fx_presets) this.app.project.fx_presets = [];
          const n = savedRecipes.length + 1;
          const name = window.prompt("Name for saved motion recipe:", `Motion Recipe ${n}`);
          if (!name || !name.trim()) return;
          this.app.project.fx_presets.push({
            id: `fxp_${Date.now()}`,
            name: name.trim(),
            kind: "motion",
            motion: structuredClone(cfg),
          });
          this.app.commitProject(`Save motion recipe: ${name.trim()}`);
        },
      }),
    ]);

    const recDetails = el("details", { class: "insp-group", open: true }, [
      el("summary", {}, [el("span", { class: "group-title-wrap" }, [el("span", { html: '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M9 18l6-6-6-6"/></svg>' }), el("span", { text: "Kinetic Presets & Curves" })])]),
      el("div", { class: "insp-group-body" }, [recipeGrid, curveClipboardRow]),
    ]);
    parent.appendChild(recDetails);

    // Motion Blur Shutter Angle (on selected video/overlay clip or track)
    const activeClip = this.app.getActiveVideoClip();
    if (activeClip || target.scope === "track") {
      const blurTarget = activeClip || target.obj;
      parent.appendChild(
        this.app.inspector.makeParamRow({
          label: "Motion Blur Shutter",
          tooltip: "Shutter angle for directional motion blur on animated/retimed footage (0° = off, 180° = natural cinema blur)",
          value: blurTarget.motion_blur_shutter ?? 0,
          defaultValue: 0,
          min: 0,
          max: 360,
          step: 5,
          unit: "°",
          decimals: 0,
          onLive: (v) => {
            blurTarget.motion_blur_shutter = v;
            this.app.preview.renderOverlay();
          },
          onCommit: () => this.app.commitProject("Adjust motion blur shutter"),
        })
      );
    }

    // Transform Parameter Rows
    const setProp = (prop, val, commit = false) => {
      const kf = this.ensureMotionAndKf(target);
      if (prop === "scale_x" && cfg.lock_aspect) {
        const ratio = (kf.scale_y || 100) / Math.max(1, kf.scale_x || 100);
        kf.scale_x = val;
        kf.scale_y = Math.max(5, Math.min(400, Math.round(val * ratio * 10) / 10));
      } else if (prop === "scale_y" && cfg.lock_aspect) {
        const ratio = (kf.scale_x || 100) / Math.max(1, kf.scale_y || 100);
        kf.scale_y = val;
        kf.scale_x = Math.max(5, Math.min(400, Math.round(val * ratio * 10) / 10));
      } else {
        kf[prop] = val;
      }
      this.app.preview.applyVideoTransform();
      this.app.preview.renderOverlay();
      if (this.activeCanvas) this.drawCanvas(this.activeCanvas, target);
      if (commit) this.app.commitProject("Edit Track Motion");
    };

    const mkP = (label, prop, def, min, max, step, unit, dec, tip) =>
      this.app.inspector.makeParamRow({
        label,
        tooltip: tip,
        value: ev[prop] ?? def,
        defaultValue: def,
        min,
        max,
        step,
        unit,
        decimals: dec,
        onLive: (v) => setProp(prop, v, false),
        onCommit: (v) => setProp(prop, v, true),
      });

    const tfGrid = el("div", { class: isWide ? "grid-2" : "insp-group-body" }, [
      mkP("Position X", "x", 0, -1200, 1200, 2, "px", 0, "Horizontal Track Motion offset in 1920×1080 canvas pixels"),
      mkP("Position Y", "y", 0, -800, 800, 2, "px", 0, "Vertical Track Motion offset in 1920×1080 canvas pixels"),
      mkP("Scale X", "scale_x", 100, 5, 350, 1, "%", 0, "Horizontal width scale (100% = original size)"),
      mkP("Scale Y", "scale_y", 100, 5, 350, 1, "%", 0, "Vertical height scale — unlock aspect for squash & stretch!"),
      mkP("Rotation", "rotation_deg", 0, -180, 180, 0.5, "°", 1, "2D rotation angle around Anchor point"),
      mkP("Opacity", "opacity", 1, 0, 1, 0.02, "", 2, "Layer transparency from 0.00 (hidden) to 1.00 (solid)"),
      mkP("Skew X", "skew_x_deg", 0, -45, 45, 0.5, "°", 1, "Horizontal slant for speed/whip motion effects"),
      mkP("Skew Y", "skew_y_deg", 0, -45, 45, 0.5, "°", 1, "Vertical shear distortion angle"),
      mkP("Anchor X", "anchor_x", 0, -600, 600, 2, "px", 0, "Horizontal pivot point for scaling and rotation"),
      mkP("Anchor Y", "anchor_y", 0, -400, 400, 2, "px", 0, "Vertical pivot point for scaling and rotation"),
    ]);

    parent.appendChild(
      el("details", { class: "insp-group", open: true }, [
        el("summary", {}, [
          el("span", { class: "group-title-wrap" }, [
            el("span", { html: '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M9 18l6-6-6-6"/></svg>' }),
            el("span", { text: "Position & Transform" }),
          ]),
          el("button", {
            class: "btn compact",
            text: "Reset All",
            "data-tip": "Reset Transform::Set Position, Scale, Rotation, Skew, Anchor, and Opacity to neutral",
            onClick: (e) => {
              e.preventDefault();
              e.stopPropagation();
              const kf = this.ensureMotionAndKf(target);
              Object.assign(kf, { x: 0, y: 0, scale_x: 100, scale_y: 100, rotation_deg: 0, skew_x_deg: 0, skew_y_deg: 0, anchor_x: 0, anchor_y: 0, opacity: 1 });
              this.app.commitProject("Reset Track Motion transform");
            },
          }),
        ]),
        el("div", { class: "insp-group-body" }, [
          el("label", { class: "toggle-row", "data-tip": "Lock Aspect Ratio::Keep Scale X and Y linked (turn off for squash & stretch)" }, [
            el("span", { text: "Lock Aspect Ratio" }),
            el("input", {
              type: "checkbox",
              class: "switch-input",
              role: "switch",
              checked: Boolean(cfg.lock_aspect),
              onChange: (e) => {
                cfg.lock_aspect = e.target.checked;
                this.app.commitProject("Toggle Lock Aspect");
              },
            }),
          ]),
          tfGrid,
        ]),
      ])
    );

    // Keyframe Interpolation Curves (Vegas Smooth / Fast / Slow / Sharp / Hold / Pop / Bounce)
    const curveGrid = el("div", { class: "curve-chip-grid" });
    const curInterp = activeKf?.interp || "smooth";
    for (const c of INTERP_CURVES) {
      curveGrid.appendChild(
        el("button", {
          class: "curve-chip" + (curInterp === c.id ? " active" : ""),
          "data-tip": `${c.label} Curve::${c.tip}`,
          onClick: () => {
            const kf = this.ensureMotionAndKf(target);
            kf.interp = c.id;
            this.app.commitProject(`Set keyframe curve: ${c.label}`);
          },
        }, [
          el("span", { html: `<svg width="24" height="16" viewBox="0 0 24 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="${c.path}"/></svg>` }),
          el("span", { text: c.label }),
        ])
      );
    }
    parent.appendChild(
      el("details", { class: "insp-group", open: true }, [
        el("summary", {}, [
          el("span", { class: "group-title-wrap" }, [
            el("span", { html: '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M9 18l6-6-6-6"/></svg>' }),
            el("span", { text: "Keyframe Curve" }),
          ]),
        ]),
        el("div", { class: "insp-group-body" }, [curveGrid]),
      ])
    );

    // Vegas 2D Shadow & 2D Glow
    const shBody = [
      el("label", { class: "toggle-row", "data-tip": "2D Drop Shadow::Sony Vegas Track Motion shadow rendered in preview and export" }, [
        el("span", { text: "2D Shadow" }),
        el("input", {
          type: "checkbox",
          class: "switch-input",
          role: "switch",
          checked: Boolean(cfg.shadow_enabled),
          onChange: (e) => {
            cfg.enabled = true;
            cfg.shadow_enabled = e.target.checked;
            this.app.commitProject("Toggle 2D Shadow");
          },
        }),
      ]),
    ];
    if (cfg.shadow_enabled) {
      shBody.push(
        el("div", { class: "ctrl-inline" }, [
          el("span", { class: "param-label", text: "Shadow Color", style: "flex:1" }),
          el("input", {
            type: "color",
            value: cfg.shadow_color || "#000000",
            "aria-label": "2D shadow color",
            "data-tip": "Shadow Color::Tint of the Track Motion drop shadow",
            onInput: (e) => { cfg.shadow_color = e.target.value; this.app.preview.renderOverlay(); },
            onChange: () => this.app.commitProject("Change shadow color"),
          }),
        ]),
        this.app.inspector.makeParamRow({
          label: "Shadow Blur", tooltip: "Softness radius of the 2D shadow", value: cfg.shadow_blur ?? 10, defaultValue: 10, min: 0, max: 40, step: 1, unit: "px", decimals: 0,
          onLive: (v) => { cfg.shadow_blur = v; this.app.preview.renderOverlay(); },
          onCommit: () => this.app.commitProject("Adjust shadow blur"),
        }),
        this.app.inspector.makeParamRow({
          label: "Shadow Offset X", tooltip: "Horizontal shadow distance", value: cfg.shadow_x ?? 6, defaultValue: 6, min: -40, max: 40, step: 1, unit: "px", decimals: 0,
          onLive: (v) => { cfg.shadow_x = v; this.app.preview.renderOverlay(); },
          onCommit: () => this.app.commitProject("Adjust shadow X"),
        }),
        this.app.inspector.makeParamRow({
          label: "Shadow Offset Y", tooltip: "Vertical shadow distance", value: cfg.shadow_y ?? 8, defaultValue: 8, min: -40, max: 40, step: 1, unit: "px", decimals: 0,
          onLive: (v) => { cfg.shadow_y = v; this.app.preview.renderOverlay(); },
          onCommit: () => this.app.commitProject("Adjust shadow Y"),
        })
      );
    }

    shBody.push(
      el("label", { class: "toggle-row", "data-tip": "2D Glow::Sony Vegas Track Motion outer glow halo rendered in preview and export" }, [
        el("span", { text: "2D Glow" }),
        el("input", {
          type: "checkbox",
          class: "switch-input",
          role: "switch",
          checked: Boolean(cfg.glow_enabled),
          onChange: (e) => {
            cfg.enabled = true;
            cfg.glow_enabled = e.target.checked;
            this.app.commitProject("Toggle 2D Glow");
          },
        }),
      ])
    );
    if (cfg.glow_enabled) {
      shBody.push(
        el("div", { class: "ctrl-inline" }, [
          el("span", { class: "param-label", text: "Glow Color", style: "flex:1" }),
          el("input", {
            type: "color",
            value: cfg.glow_color || "#FFFFFF",
            "aria-label": "2D glow color",
            "data-tip": "Glow Color::Color of the outer glow halo",
            onInput: (e) => { cfg.glow_color = e.target.value; this.app.preview.renderOverlay(); },
            onChange: () => this.app.commitProject("Change glow color"),
          }),
        ]),
        this.app.inspector.makeParamRow({
          label: "Glow Radius", tooltip: "Spread distance of the outer glow", value: cfg.glow_blur ?? 14, defaultValue: 14, min: 1, max: 48, step: 1, unit: "px", decimals: 0,
          onLive: (v) => { cfg.glow_blur = v; this.app.preview.renderOverlay(); },
          onCommit: () => this.app.commitProject("Adjust glow radius"),
        }),
        this.app.inspector.makeParamRow({
          label: "Glow Intensity", tooltip: "Opacity of the 2D glow", value: cfg.glow_opacity ?? 0.75, defaultValue: 0.75, min: 0.05, max: 1, step: 0.05, unit: "", decimals: 2,
          onLive: (v) => { cfg.glow_opacity = v; this.app.preview.renderOverlay(); },
          onCommit: () => this.app.commitProject("Adjust glow opacity"),
        })
      );
    }

    parent.appendChild(
      el("details", { class: "insp-group", open: cfg.shadow_enabled || cfg.glow_enabled }, [
        el("summary", {}, [
          el("span", { class: "group-title-wrap" }, [
            el("span", { html: '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M9 18l6-6-6-6"/></svg>' }),
            el("span", { text: "2D Shadow & Glow" }),
          ]),
        ]),
        el("div", { class: "insp-group-body" }, shBody),
      ])
    );
  }

  buildKeyframeLane(target) {
    const cfg = target.cfg;
    const kfs = cfg.keyframes || [];
    const bar = el("div", { class: "tm-kf-bar" });

    const controls = el("div", { class: "tm-kf-controls" }, [
      el("button", {
        class: "btn compact",
        text: "◀",
        "aria-label": "Previous keyframe",
        "data-tip": "Previous Keyframe::Jump playhead to the previous keyframe diamond",
        onClick: () => {
          if (!kfs.length) return;
          this.selectedKfIdx = Math.max(0, this.selectedKfIdx - 1);
          this.app.preview.seek(target.startMs + kfs[this.selectedKfIdx].time_ms);
          this.app.refreshMotionViews();
        },
      }),
      el("button", {
        class: "btn compact primary",
        text: "+ ◆",
        "data-tip": "Create / Update Keyframe::Add a keyframe diamond at the current playhead time",
        onClick: () => {
          this.ensureMotionAndKf(target);
          this.app.commitProject("Add keyframe");
        },
      }),
      el("button", {
        class: "btn compact danger",
        text: "− ◆",
        disabled: kfs.length === 0,
        "data-tip": "Delete Keyframe::Remove the selected keyframe diamond",
        onClick: () => {
          if (!kfs.length) return;
          kfs.splice(this.selectedKfIdx, 1);
          this.selectedKfIdx = Math.max(0, Math.min(this.selectedKfIdx, kfs.length - 1));
          this.app.commitProject("Delete keyframe");
        },
      }),
      el("button", {
        class: "btn compact",
        text: "▶",
        "aria-label": "Next keyframe",
        "data-tip": "Next Keyframe::Jump playhead to the next keyframe diamond",
        onClick: () => {
          if (!kfs.length) return;
          this.selectedKfIdx = Math.min(kfs.length - 1, this.selectedKfIdx + 1);
          this.app.preview.seek(target.startMs + kfs[this.selectedKfIdx].time_ms);
          this.app.refreshMotionViews();
        },
      }),
      el("button", {
        class: "btn compact",
        text: "Copy",
        disabled: !kfs[this.selectedKfIdx],
        "data-tip": "Copy Keyframe::Copy selected keyframe transform values",
        onClick: () => {
          if (kfs[this.selectedKfIdx]) this.clipboardKf = structuredClone(kfs[this.selectedKfIdx]);
          this.app.setStatus("Copied keyframe");
        },
      }),
      el("button", {
        class: "btn compact",
        text: "Paste",
        disabled: !this.clipboardKf,
        "data-tip": "Paste Keyframe::Paste copied transform values at current playhead",
        onClick: () => {
          if (!this.clipboardKf) return;
          const kf = this.ensureMotionAndKf(target);
          const t = kf.time_ms;
          Object.assign(kf, structuredClone(this.clipboardKf), { time_ms: t });
          this.app.commitProject("Paste keyframe");
        },
      }),
      el("span", { style: "flex:1" }),
      el("span", { class: "panel-meta mono", text: `${fmtTime(target.curT)} / ${fmtTime(target.durMs)}` }),
    ]);

    const lane = el("div", { class: "tm-kf-lane", "data-tip": "Keyframe Lane::Click to scrub; drag diamonds to re-time animations" });
    lane.appendChild(el("div", { class: "tm-kf-trackline" }));
    const cursorFrac = Math.max(0, Math.min(1, target.curT / Math.max(1, target.durMs)));
    lane.appendChild(el("div", { class: "tm-kf-cursor", style: `left:${cursorFrac * 100}%` }));

    lane.addEventListener("pointerdown", (ev) => {
      if (ev.target.classList.contains("tm-kf-diamond")) return;
      const r = lane.getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (ev.clientX - r.left) / Math.max(1, r.width)));
      const t = Math.round(frac * target.durMs);
      this.app.preview.seek(target.startMs + t);
      this.app.refreshMotionViews();
    });

    kfs.forEach((kf, idx) => {
      const frac = Math.max(0, Math.min(1, kf.time_ms / Math.max(1, target.durMs)));
      const dm = el("button", {
        class: "tm-kf-diamond" + (idx === this.selectedKfIdx ? " selected" : ""),
        style: `left:${frac * 100}%`,
        "aria-label": `Keyframe at ${fmtTime(kf.time_ms)} (${kf.interp})`,
        "data-tip": `Keyframe ${idx + 1} (${kf.interp})::${fmtTime(kf.time_ms)} — drag to re-time`,
      });
      let drag = null;
      dm.addEventListener("pointerdown", (ev) => {
        ev.stopPropagation();
        this.selectedKfIdx = idx;
        dm.setPointerCapture(ev.pointerId);
        drag = { moved: false };
      });
      dm.addEventListener("pointermove", (ev) => {
        if (!drag) return;
        drag.moved = true;
        const r = lane.getBoundingClientRect();
        const f = Math.max(0, Math.min(1, (ev.clientX - r.left) / Math.max(1, r.width)));
        kf.time_ms = Math.round(f * target.durMs);
        dm.style.left = `${f * 100}%`;
        this.app.preview.seek(target.startMs + kf.time_ms);
        this.app.preview.renderOverlay();
      });
      const finish = () => {
        if (!drag) return;
        const moved = drag.moved;
        drag = null;
        if (moved) {
          kfs.sort((a, b) => a.time_ms - b.time_ms);
          this.selectedKfIdx = kfs.indexOf(kf);
          this.app.commitProject("Re-time keyframe");
        } else {
          this.app.preview.seek(target.startMs + kf.time_ms);
          this.app.refreshMotionViews();
          this.app.inspector.renderRight();
        }
      };
      dm.addEventListener("pointerup", finish);
      dm.addEventListener("pointercancel", finish);
      lane.appendChild(dm);
    });

    bar.append(controls, lane);
    return bar;
  }

  getCanvasGeom(cv) {
    const view = cv.ownerDocument?.defaultView || window;
    const dpr = Math.min(view.devicePixelRatio || 1, 2);
    const rect = cv.getBoundingClientRect();
    const w = Math.max(100, Math.round(rect.width * dpr));
    const h = Math.max(80, Math.round(rect.height * dpr));
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
    }
    const aspect = 16 / 9;
    let frameW = rect.width * 0.72;
    let frameH = frameW / aspect;
    if (frameH > rect.height * 0.72) {
      frameH = rect.height * 0.72;
      frameW = frameH * aspect;
    }
    const ox = (rect.width - frameW) * 0.5;
    const oy = (rect.height - frameH) * 0.5;
    return { dpr, rw: rect.width, rh: rect.height, ox, oy, fw: frameW, fh: frameH, sx: frameW / 1920, sy: frameH / 1080 };
  }

  drawCanvas(cv, target) {
    if (!cv || !target) return;
    const g = this.getCanvasGeom(cv);
    const ctx = cv.getContext("2d");
    ctx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
    ctx.clearRect(0, 0, g.rw, g.rh);

    const isLight = document.documentElement.dataset.theme === "light";
    const bgGrid = isLight ? "rgba(20,30,26,0.08)" : "rgba(255,255,255,0.06)";
    const frameEdge = isLight ? "#176350" : "#5BA4FF";

    // Workspace grid
    ctx.strokeStyle = bgGrid;
    ctx.lineWidth = 1;
    const step = 28;
    for (let x = g.ox % step; x < g.rw; x += step) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, g.rh); ctx.stroke();
    }
    for (let y = g.oy % step; y < g.rh; y += step) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(g.rw, y); ctx.stroke();
    }

    // 1920x1080 output frame
    ctx.strokeStyle = isLight ? "rgba(20,30,26,0.35)" : "rgba(255,255,255,0.28)";
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(g.ox, g.oy, g.fw, g.fh);
    ctx.setLineDash([]);

    // Center axes
    const cx0 = g.ox + g.fw * 0.5;
    const cy0 = g.oy + g.fh * 0.5;
    ctx.strokeStyle = isLight ? "rgba(20,30,26,0.16)" : "rgba(255,255,255,0.14)";
    ctx.beginPath(); ctx.moveTo(cx0, 0); ctx.lineTo(cx0, g.rh); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, cy0); ctx.lineTo(g.rw, cy0); ctx.stroke();

    // Motion box transform
    const ev = evaluateMotion(target.cfg, target.curT);
    const bw = g.fw * (ev.scale_x / 100);
    const bh = g.fh * (ev.scale_y / 100);
    const bx = cx0 + ev.x * g.sx;
    const by = cy0 + ev.y * g.sy;

    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate((ev.rotation_deg * Math.PI) / 180);
    ctx.transform(1, Math.tan((ev.skew_y_deg * Math.PI) / 180), Math.tan((ev.skew_x_deg * Math.PI) / 180), 1, 0, 0);

    ctx.fillStyle = isLight ? "rgba(23,99,80,0.12)" : "rgba(77,155,255,0.12)";
    ctx.strokeStyle = frameEdge;
    ctx.lineWidth = 2;
    ctx.fillRect(-bw * 0.5, -bh * 0.5, bw, bh);
    ctx.strokeRect(-bw * 0.5, -bh * 0.5, bw, bh);

    // "F" orientation glyph inside box
    ctx.fillStyle = isLight ? "#176350" : "#D8E8FF";
    ctx.font = '700 18px "Inter Tight", "Segoe UI", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(target.scope === "caption" ? "Aa" : "F", 0, 0);

    // Corner handles
    ctx.fillStyle = "#FFFFFF";
    const corners = [
      [-bw * 0.5, -bh * 0.5],
      [bw * 0.5, -bh * 0.5],
      [-bw * 0.5, bh * 0.5],
      [bw * 0.5, bh * 0.5],
    ];
    for (const [cxp, cyp] of corners) {
      ctx.fillRect(cxp - 4, cyp - 4, 8, 8);
      ctx.strokeRect(cxp - 4, cyp - 4, 8, 8);
    }

    // Rotation stem & handle
    ctx.beginPath();
    ctx.moveTo(0, -bh * 0.5);
    ctx.lineTo(0, -bh * 0.5 - 20);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, -bh * 0.5 - 24, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Anchor crosshair
    const ax = ev.anchor_x * g.sx;
    const ay = ev.anchor_y * g.sy;
    ctx.strokeStyle = "#F59E0B";
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(ax, ay, 6, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ax - 9, ay); ctx.lineTo(ax + 9, ay); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ax, ay - 9); ctx.lineTo(ax, ay + 9); ctx.stroke();

    ctx.restore();

    // HUD readout
    ctx.fillStyle = isLight ? "#111614" : "#F5F5F7";
    ctx.font = '600 12px "JetBrains Mono", monospace';
    ctx.fillText(
      `X:${Math.round(ev.x)}  Y:${Math.round(ev.y)}  SX:${Math.round(ev.scale_x)}%  SY:${Math.round(ev.scale_y)}%  R:${ev.rotation_deg.toFixed(1)}°`,
      10,
      g.rh - 10
    );
  }

  wireCanvas(cv, target) {
    const getPos = (ev) => {
      const r = cv.getBoundingClientRect();
      return { x: ev.clientX - r.left, y: ev.clientY - r.top };
    };
    const toLocal = (px, py, evState, g) => {
      const bx = g.ox + g.fw * 0.5 + evState.x * g.sx;
      const by = g.oy + g.fh * 0.5 + evState.y * g.sy;
      const dx = px - bx;
      const dy = py - by;
      const rad = (-evState.rotation_deg * Math.PI) / 180;
      return {
        lx: dx * Math.cos(rad) - dy * Math.sin(rad),
        ly: dx * Math.sin(rad) + dy * Math.cos(rad),
        bx,
        by,
      };
    };

    cv.addEventListener("pointerdown", (ev) => {
      const g = this.getCanvasGeom(cv);
      const p = getPos(ev);
      const evState = evaluateMotion(target.cfg, target.curT);
      const loc = toLocal(p.x, p.y, evState, g);
      const bw = g.fw * (evState.scale_x / 100);
      const bh = g.fh * (evState.scale_y / 100);

      let mode = null;
      if (Math.hypot(loc.lx - evState.anchor_x * g.sx, loc.ly - evState.anchor_y * g.sy) < 11) {
        mode = "anchor";
      } else if (Math.hypot(loc.lx, loc.ly - (-bh * 0.5 - 24)) < 12) {
        mode = "rotate";
      } else if (
        Math.abs(Math.abs(loc.lx) - bw * 0.5) < 12 &&
        Math.abs(Math.abs(loc.ly) - bh * 0.5) < 12
      ) {
        mode = "scale";
      } else if (Math.abs(loc.lx) <= bw * 0.5 && Math.abs(loc.ly) <= bh * 0.5) {
        mode = "move";
      }
      if (!mode) return;
      cv.setPointerCapture(ev.pointerId);
      const kf = this.ensureMotionAndKf(target);
      this.canvasDrag = {
        mode,
        startP: p,
        origKf: structuredClone(kf),
        baseDist: Math.max(20, Math.hypot(loc.lx, loc.ly)),
        bx: loc.bx,
        by: loc.by,
        moved: false,
      };
    });

    cv.addEventListener("pointermove", (ev) => {
      if (!this.canvasDrag) return;
      const d = this.canvasDrag;
      const g = this.getCanvasGeom(cv);
      const p = getPos(ev);
      const kf = target.cfg.keyframes[this.selectedKfIdx];
      if (!kf) return;
      d.moved = true;

      if (d.mode === "move") {
        let nx = d.origKf.x + (p.x - d.startP.x) / g.sx;
        let ny = d.origKf.y + (p.y - d.startP.y) / g.sy;
        if (this.snapGrid) {
          if (Math.abs(nx) < 18) nx = 0;
          if (Math.abs(ny) < 18) ny = 0;
        }
        if (this.axis !== "y") kf.x = Math.round(nx);
        if (this.axis !== "x") kf.y = Math.round(ny);
      } else if (d.mode === "anchor") {
        kf.anchor_x = Math.round(d.origKf.anchor_x + (p.x - d.startP.x) / g.sx);
        kf.anchor_y = Math.round(d.origKf.anchor_y + (p.y - d.startP.y) / g.sy);
      } else if (d.mode === "rotate") {
        const ang = (Math.atan2(p.y - d.by, p.x - d.bx) * 180) / Math.PI + 90;
        kf.rotation_deg = Math.round(ang * 2) / 2;
      } else if (d.mode === "scale") {
        const dist = Math.hypot(p.x - d.bx, p.y - d.by);
        const factor = Math.max(0.08, Math.min(4, dist / d.baseDist));
        if (target.cfg.lock_aspect) {
          kf.scale_x = Math.round(d.origKf.scale_x * factor);
          kf.scale_y = Math.round(d.origKf.scale_y * factor);
        } else {
          kf.scale_x = Math.round(Math.max(5, d.origKf.scale_x + ((Math.abs(p.x - d.bx) - Math.abs(d.startP.x - d.bx)) / (g.fw * 0.5)) * 100));
          kf.scale_y = Math.round(Math.max(5, d.origKf.scale_y + ((Math.abs(p.y - d.by) - Math.abs(d.startP.y - d.by)) / (g.fh * 0.5)) * 100));
        }
      }
      this.drawCanvas(cv, target);
      this.app.preview.applyVideoTransform();
      this.app.preview.renderOverlay();
    });

    const end = () => {
      if (!this.canvasDrag) return;
      const moved = this.canvasDrag.moved;
      this.canvasDrag = null;
      if (moved) this.app.commitProject("Track Motion transform");
    };
    cv.addEventListener("pointerup", end);
    cv.addEventListener("pointercancel", end);
  }
}
