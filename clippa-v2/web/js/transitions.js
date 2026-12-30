// Complete VEGAS Transitions Engine (17 Transitions), 60fps Canvas2D Compositor,
// Cut-to-Overlap Media Handle Validator, Hover-Animated Browser UI (Alt+7),
// and Transition Properties + Transition Progress Envelope Editor.
// Aligned 1:1 with Clippa v2 #8 JSON Schema.

import { evalCurve, evalOverlapProgress, evalClipTimeMap } from "./evaluator.js";

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

export const TRANSITION_CATEGORIES = [
  "All",
  "Dissolves & Fades",
  "Motion & Blur",
  "Geometric & Stylized",
];

/** Default #8 TransitionParams object. */
export function defaultTransitionParams(overrides = {}) {
  return {
    direction: "left",
    angle_deg: 0,
    feather: 0.04,
    border_width: 0,
    border_color: "#FFFFFF",
    flash_color: "#FFFFFF",
    intensity: 1.0,
    shape: "circle",
    reverse: false,
    ...overrides,
  };
}

/** Complete typed registry of all 17 VEGAS-familiar transitions. */
export const TRANSITION_REGISTRY = {
  cross_dissolve: {
    id: "cross_dissolve",
    name: "Cross Dissolve",
    category: "Dissolves & Fades",
    description: "Smooth optical opacity blend between outgoing and incoming clips",
    defaultDurationMs: 500,
    paramSchema: [],
    defaults: defaultTransitionParams(),
    presets: [
      { name: "Default", video_curve: "smooth", params: {} },
      { name: "Linear Cut Blend", video_curve: "linear", params: {} },
      { name: "Fast Punch Dissolve", video_curve: "fast", params: {} },
    ],
  },
  additive_dissolve: {
    id: "additive_dissolve",
    name: "Additive Dissolve",
    category: "Dissolves & Fades",
    description: "Bright linear-light additive bloom crossover",
    defaultDurationMs: 550,
    paramSchema: [
      { key: "intensity", label: "Bloom Strength", type: "number", min: 0.2, max: 2.0, step: 0.05, unit: "×" },
    ],
    defaults: defaultTransitionParams({ intensity: 1.0 }),
    presets: [
      { name: "Default", video_curve: "smooth", params: { intensity: 1.0 } },
      { name: "Soft Glow", video_curve: "smooth", params: { intensity: 0.65 } },
      { name: "Hot Exposure", video_curve: "fast", params: { intensity: 1.6 } },
    ],
  },
  film_dissolve: {
    id: "film_dissolve",
    name: "Film Dissolve",
    category: "Dissolves & Fades",
    description: "Gamma-weighted optical film dissolve with rich midtone retention",
    defaultDurationMs: 650,
    paramSchema: [
      { key: "intensity", label: "Film Gamma", type: "number", min: 0.4, max: 2.0, step: 0.05, unit: "" },
    ],
    defaults: defaultTransitionParams({ intensity: 1.15 }),
    presets: [
      { name: "Default", video_curve: "smooth", params: { intensity: 1.15 } },
      { name: "Warm Cinema", video_curve: "slow", params: { intensity: 1.55 } },
    ],
  },
  dip_black: {
    id: "dip_black",
    name: "Dip to Black",
    category: "Dissolves & Fades",
    description: "Fade outgoing clip cleanly to pure black, then fade in incoming clip",
    defaultDurationMs: 650,
    paramSchema: [
      { key: "intensity", label: "Black Hold", type: "number", min: 0, max: 0.6, step: 0.02, unit: "" },
    ],
    defaults: defaultTransitionParams({ intensity: 0.12 }),
    presets: [
      { name: "Default", video_curve: "smooth", params: { intensity: 0.12 } },
      { name: "Quick Blink", video_curve: "fast", params: { intensity: 0.0 } },
      { name: "Dramatic Pause", video_curve: "smooth", params: { intensity: 0.35 } },
    ],
  },
  dip_white: {
    id: "dip_white",
    name: "Dip to White",
    category: "Dissolves & Fades",
    description: "Fade through clean studio white between scenes",
    defaultDurationMs: 550,
    paramSchema: [
      { key: "intensity", label: "White Hold", type: "number", min: 0, max: 0.6, step: 0.02, unit: "" },
    ],
    defaults: defaultTransitionParams({ intensity: 0.1 }),
    presets: [
      { name: "Default", video_curve: "smooth", params: { intensity: 0.1 } },
      { name: "Camera Strobe", video_curve: "fast", params: { intensity: 0.0 } },
    ],
  },
  flash: {
    id: "flash",
    name: "Flash",
    category: "Dissolves & Fades",
    description: "High-energy additive flash bloom with customizable flash color and peak",
    defaultDurationMs: 360,
    paramSchema: [
      { key: "flash_color", label: "Flash Color", type: "color" },
      { key: "intensity", label: "Peak Exposure", type: "number", min: 0.3, max: 2.5, step: 0.05, unit: "×" },
    ],
    defaults: defaultTransitionParams({ flash_color: "#FFFFFF", intensity: 1.35 }),
    presets: [
      { name: "Hard White Flash", video_curve: "fast", params: { flash_color: "#FFFFFF", intensity: 1.6 } },
      { name: "Warm Amber Flash", video_curve: "smooth", params: { flash_color: "#FFAE42", intensity: 1.25 } },
      { name: "Neon Cyan Flash", video_curve: "fast", params: { flash_color: "#38BDF8", intensity: 1.4 } },
    ],
  },
  push: {
    id: "push",
    name: "Push",
    category: "Motion & Blur",
    description: "Incoming frame pushes outgoing frame off screen smoothly",
    defaultDurationMs: 420,
    paramSchema: [
      { key: "direction", label: "Direction", type: "select", options: ["left", "right", "up", "down"] },
      { key: "feather", label: "Edge Blur", type: "number", min: 0, max: 0.25, step: 0.01, unit: "" },
      { key: "border_width", label: "Divider Width", type: "number", min: 0, max: 24, step: 1, unit: "px" },
      { key: "border_color", label: "Divider Color", type: "color" },
    ],
    defaults: defaultTransitionParams({ direction: "left", feather: 0, border_width: 0 }),
    presets: [
      { name: "Push Left", video_curve: "smooth", params: { direction: "left" } },
      { name: "Push Right", video_curve: "smooth", params: { direction: "right" } },
      { name: "Push Up", video_curve: "fast", params: { direction: "up" } },
      { name: "Push Down", video_curve: "fast", params: { direction: "down" } },
    ],
  },
  slide: {
    id: "slide",
    name: "Slide",
    category: "Motion & Blur",
    description: "Incoming clip glides over stationary outgoing clip (or reverse slide-out)",
    defaultDurationMs: 420,
    paramSchema: [
      { key: "direction", label: "Direction", type: "select", options: ["left", "right", "up", "down"] },
      { key: "reverse", label: "Slide Out Instead", type: "boolean" },
      { key: "border_width", label: "Edge Border", type: "number", min: 0, max: 24, step: 1, unit: "px" },
      { key: "border_color", label: "Border Color", type: "color" },
    ],
    defaults: defaultTransitionParams({ direction: "left", reverse: false, border_width: 0 }),
    presets: [
      { name: "Slide In Left", video_curve: "fast", params: { direction: "left", reverse: false } },
      { name: "Slide In Up", video_curve: "fast", params: { direction: "up", reverse: false } },
      { name: "Slide Out Right", video_curve: "smooth", params: { direction: "right", reverse: true } },
    ],
  },
  whip_pan: {
    id: "whip_pan",
    name: "Whip Pan",
    category: "Motion & Blur",
    description: "High-velocity directional camera swipe with kinetic streak blur",
    defaultDurationMs: 320,
    paramSchema: [
      { key: "direction", label: "Swipe Direction", type: "select", options: ["left", "right", "up", "down"] },
      { key: "intensity", label: "Motion Blur", type: "number", min: 0.2, max: 2.5, step: 0.05, unit: "×" },
    ],
    defaults: defaultTransitionParams({ direction: "left", intensity: 1.25 }),
    presets: [
      { name: "Whip Left", video_curve: "sharp", params: { direction: "left", intensity: 1.35 } },
      { name: "Whip Right", video_curve: "sharp", params: { direction: "right", intensity: 1.35 } },
      { name: "Whip Up", video_curve: "sharp", params: { direction: "up", intensity: 1.2 } },
    ],
  },
  zoom_blur: {
    id: "zoom_blur",
    name: "Zoom Blur",
    category: "Motion & Blur",
    description: "Kinetic punch-zoom crossover with radial speed blur",
    defaultDurationMs: 360,
    paramSchema: [
      { key: "direction", label: "Zoom Direction", type: "select", options: ["in", "out"] },
      { key: "intensity", label: "Zoom & Blur", type: "number", min: 0.2, max: 2.5, step: 0.05, unit: "×" },
    ],
    defaults: defaultTransitionParams({ direction: "in", intensity: 1.15 }),
    presets: [
      { name: "Punch Zoom In", video_curve: "sharp", params: { direction: "in", intensity: 1.25 } },
      { name: "Pull Zoom Out", video_curve: "sharp", params: { direction: "out", intensity: 1.15 } },
      { name: "Hyper Warp", video_curve: "fast", params: { direction: "in", intensity: 2.0 } },
    ],
  },
  linear_wipe: {
    id: "linear_wipe",
    name: "Linear Wipe",
    category: "Geometric & Stylized",
    description: "Directional wipe at any angle with soft feathered edge and optional border",
    defaultDurationMs: 500,
    paramSchema: [
      { key: "angle_deg", label: "Angle", type: "number", min: 0, max: 360, step: 1, unit: "°" },
      { key: "feather", label: "Soft Edge", type: "number", min: 0, max: 0.4, step: 0.01, unit: "" },
      { key: "border_width", label: "Border Width", type: "number", min: 0, max: 32, step: 1, unit: "px" },
      { key: "border_color", label: "Border Color", type: "color" },
      { key: "reverse", label: "Reverse", type: "boolean" },
    ],
    defaults: defaultTransitionParams({ angle_deg: 0, feather: 0.06, border_width: 0, border_color: "#FFFFFF" }),
    presets: [
      { name: "Left to Right", video_curve: "smooth", params: { angle_deg: 0, feather: 0.06, border_width: 0 } },
      { name: "Soft Diagonal 45°", video_curve: "smooth", params: { angle_deg: 45, feather: 0.14, border_width: 0 } },
      { name: "Hard Bar Wipe", video_curve: "linear", params: { angle_deg: 0, feather: 0, border_width: 8, border_color: "#FFFFFF" } },
    ],
  },
  clock_wipe: {
    id: "clock_wipe",
    name: "Clock Wipe",
    category: "Geometric & Stylized",
    description: "Radial clock-hand sweep revealing incoming clip around center",
    defaultDurationMs: 550,
    paramSchema: [
      { key: "angle_deg", label: "Start Angle", type: "number", min: -180, max: 180, step: 5, unit: "°" },
      { key: "feather", label: "Soft Edge", type: "number", min: 0, max: 0.25, step: 0.01, unit: "" },
      { key: "border_width", label: "Sweep Line", type: "number", min: 0, max: 20, step: 1, unit: "px" },
      { key: "border_color", label: "Line Color", type: "color" },
      { key: "reverse", label: "Counter-Clockwise", type: "boolean" },
    ],
    defaults: defaultTransitionParams({ angle_deg: -90, feather: 0.02, border_width: 0, reverse: false }),
    presets: [
      { name: "12 O'Clock CW", video_curve: "linear", params: { angle_deg: -90, reverse: false } },
      { name: "12 O'Clock CCW", video_curve: "linear", params: { angle_deg: -90, reverse: true } },
    ],
  },
  barn_door: {
    id: "barn_door",
    name: "Barn Door",
    category: "Geometric & Stylized",
    description: "Symmetrical horizontal or vertical curtain doors opening or closing",
    defaultDurationMs: 500,
    paramSchema: [
      { key: "direction", label: "Orientation", type: "select", options: ["horizontal", "vertical"] },
      { key: "feather", label: "Soft Edge", type: "number", min: 0, max: 0.25, step: 0.01, unit: "" },
      { key: "border_width", label: "Door Border", type: "number", min: 0, max: 24, step: 1, unit: "px" },
      { key: "border_color", label: "Border Color", type: "color" },
      { key: "reverse", label: "Close Inward", type: "boolean" },
    ],
    defaults: defaultTransitionParams({ direction: "horizontal", feather: 0.03, border_width: 0, reverse: false }),
    presets: [
      { name: "Horizontal Open", video_curve: "smooth", params: { direction: "horizontal", reverse: false } },
      { name: "Vertical Open", video_curve: "smooth", params: { direction: "vertical", reverse: false } },
      { name: "Horizontal Close", video_curve: "smooth", params: { direction: "horizontal", reverse: true } },
    ],
  },
  iris: {
    id: "iris",
    name: "Iris",
    category: "Geometric & Stylized",
    description: "Expanding or contracting geometric iris reveal (Circle, Rectangle, Diamond)",
    defaultDurationMs: 500,
    paramSchema: [
      { key: "shape", label: "Shape", type: "select", options: ["circle", "rect", "diamond"] },
      { key: "feather", label: "Soft Edge", type: "number", min: 0, max: 0.25, step: 0.01, unit: "" },
      { key: "border_width", label: "Ring Border", type: "number", min: 0, max: 28, step: 1, unit: "px" },
      { key: "border_color", label: "Border Color", type: "color" },
      { key: "reverse", label: "Iris Close", type: "boolean" },
    ],
    defaults: defaultTransitionParams({ shape: "circle", feather: 0.04, border_width: 0, reverse: false }),
    presets: [
      { name: "Circle Open", video_curve: "smooth", params: { shape: "circle", reverse: false, feather: 0.04 } },
      { name: "Cartoon Circle Close", video_curve: "fast", params: { shape: "circle", reverse: true, feather: 0 } },
      { name: "Diamond Reveal", video_curve: "smooth", params: { shape: "diamond", reverse: false, border_width: 4 } },
      { name: "Rect Reveal", video_curve: "smooth", params: { shape: "rect", reverse: false } },
    ],
  },
  split: {
    id: "split",
    name: "Split",
    category: "Geometric & Stylized",
    description: "Splits the outgoing frame into two halves parting away to unveil the incoming clip",
    defaultDurationMs: 460,
    paramSchema: [
      { key: "direction", label: "Split Axis", type: "select", options: ["horizontal", "vertical"] },
      { key: "border_width", label: "Seam Border", type: "number", min: 0, max: 20, step: 1, unit: "px" },
      { key: "border_color", label: "Border Color", type: "color" },
      { key: "reverse", label: "Clamp In", type: "boolean" },
    ],
    defaults: defaultTransitionParams({ direction: "horizontal", border_width: 0, reverse: false }),
    presets: [
      { name: "Horizontal Part", video_curve: "fast", params: { direction: "horizontal", reverse: false } },
      { name: "Vertical Part", video_curve: "fast", params: { direction: "vertical", reverse: false } },
      { name: "Clamp Close", video_curve: "fast", params: { direction: "horizontal", reverse: true } },
    ],
  },
  glitch: {
    id: "glitch",
    name: "Glitch / Channel Shift",
    category: "Geometric & Stylized",
    description: "Deterministic digital tear slices, RGB channel separation, and signal jitter",
    defaultDurationMs: 360,
    paramSchema: [
      { key: "intensity", label: "Glitch Intensity", type: "number", min: 0.2, max: 2.5, step: 0.05, unit: "×" },
      { key: "flash_color", label: "Accent Tint", type: "color" },
    ],
    defaults: defaultTransitionParams({ intensity: 1.1, flash_color: "#00FFFF" }),
    presets: [
      { name: "Digital Cut", video_curve: "linear", params: { intensity: 1.1, flash_color: "#00FFFF" } },
      { name: "Heavy VHS Tear", video_curve: "sharp", params: { intensity: 1.9, flash_color: "#FF2A6D" } },
    ],
  },
  page_peel: {
    id: "page_peel",
    name: "Page Peel",
    category: "Geometric & Stylized",
    description: "Diagonal corner peel with glossy curled page-back highlight and cast shadow",
    defaultDurationMs: 650,
    paramSchema: [
      { key: "direction", label: "Corner", type: "select", options: ["bottom_right", "bottom_left", "top_right", "top_left"] },
      { key: "intensity", label: "Curl Shadow", type: "number", min: 0.1, max: 1.5, step: 0.05, unit: "" },
      { key: "border_color", label: "Page Back Color", type: "color" },
      { key: "reverse", label: "Unpeel", type: "boolean" },
    ],
    defaults: defaultTransitionParams({ direction: "bottom_right", intensity: 0.85, border_color: "#E4E7EC", reverse: false }),
    presets: [
      { name: "Book Peel BR", video_curve: "smooth", params: { direction: "bottom_right", intensity: 0.85 } },
      { name: "Top Corner Peel", video_curve: "smooth", params: { direction: "top_right", intensity: 0.75 } },
    ],
  },
};

export const TRANSITION_LIST = Object.values(TRANSITION_REGISTRY);

export function createTransitionDescriptor(kind = "cross_dissolve", overrides = {}) {
  const meta = TRANSITION_REGISTRY[kind] || TRANSITION_REGISTRY.cross_dissolve;
  return {
    id: overrides.id || `ov_${Math.random().toString(36).slice(2, 9)}`,
    track_id: overrides.track_id || "",
    out_clip_id: overrides.out_clip_id || "",
    in_clip_id: overrides.in_clip_id || "",
    kind: meta.id,
    preset: overrides.preset || "Default",
    video_curve: overrides.video_curve || meta.presets?.[0]?.video_curve || "smooth",
    audio_curve: overrides.audio_curve || "equal_power",
    params: defaultTransitionParams({ ...meta.defaults, ...(overrides.params || {}) }),
    progress_points: Array.isArray(overrides.progress_points) ? overrides.progress_points : [],
  };
}

export function createFadeTransitionDescriptor(kind = "cross_dissolve", overrides = {}) {
  const meta = TRANSITION_REGISTRY[kind] || TRANSITION_REGISTRY.cross_dissolve;
  return {
    kind: meta.id,
    preset: overrides.preset || "Default",
    curve: overrides.curve || meta.presets?.[0]?.video_curve || "smooth",
    params: defaultTransitionParams({ ...meta.defaults, ...(overrides.params || {}) }),
    progress_points: Array.isArray(overrides.progress_points) ? overrides.progress_points : [],
  };
}

/**
 * Evaluates a transition's normalized progress in [0, 1], respecting
 * Transition Progress Envelope keyframes (`progress_points`) if defined.
 */
export function evalTransitionProgress(tr, rawT, durationMs = null) {
  return evalOverlapProgress(tr, rawT, durationMs);
}

// =============================================================================
// Reusable Scratch Canvases (Zero Per-Frame Allocation for 60fps Canvas2D)
// =============================================================================

let _scratchA = null;
let _scratchB = null;
let _scratchMask = null;

function ensureScratch(which, w, h) {
  const create = () => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  };
  if (which === "A") {
    if (!_scratchA) _scratchA = create();
    if (_scratchA.width !== w || _scratchA.height !== h) {
      _scratchA.width = w;
      _scratchA.height = h;
    }
    return _scratchA;
  }
  if (which === "B") {
    if (!_scratchB) _scratchB = create();
    if (_scratchB.width !== w || _scratchB.height !== h) {
      _scratchB.width = w;
      _scratchB.height = h;
    }
    return _scratchB;
  }
  if (!_scratchMask) _scratchMask = create();
  if (_scratchMask.width !== w || _scratchMask.height !== h) {
    _scratchMask.width = w;
    _scratchMask.height = h;
  }
  return _scratchMask;
}

function drawSafe(ctx, img, x, y, w, h, alpha = 1) {
  if (!img || alpha <= 0.001) return;
  ctx.save();
  ctx.globalAlpha *= clamp(alpha, 0, 1);
  ctx.drawImage(img, x, y, w, h);
  ctx.restore();
}

function hash01(seed) {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Renders any of the 17 VEGAS transitions at 60fps in Canvas2D.
 *
 * Supports:
 * - Paired overlap transitions (`outCanvas` AND `inCanvas` provided)
 * - Single-clip Fade-In transitions (`outCanvas == null`, `inCanvas != null`)
 * - Single-clip Fade-Out transitions (`outCanvas != null`, `inCanvas == null`)
 */
export function renderTransitionComposite(ctx, outCanvas, inCanvas, w, h, transition, progress) {
  const kind = transition?.kind || "cross_dissolve";
  const p = clamp(Number.isFinite(progress) ? progress : 0, 0, 1);
  const meta = TRANSITION_REGISTRY[kind] || TRANSITION_REGISTRY.cross_dissolve;
  const params = defaultTransitionParams({ ...meta.defaults, ...(transition?.params || {}) });

  if (p <= 0.0005) {
    drawSafe(ctx, outCanvas, 0, 0, w, h, 1);
    return;
  }
  if (p >= 0.9995) {
    drawSafe(ctx, inCanvas, 0, 0, w, h, 1);
    return;
  }

  ctx.save();

  switch (kind) {
    case "cross_dissolve": {
      drawSafe(ctx, outCanvas, 0, 0, w, h, 1 - p);
      drawSafe(ctx, inCanvas, 0, 0, w, h, p);
      break;
    }

    case "additive_dissolve": {
      const boost = clamp(Number(params.intensity ?? 1.0), 0.2, 2.0);
      const outA = clamp(1 - Math.max(0, (p - 0.5) * 2), 0, 1);
      const inA = clamp(Math.min(1, p * 2), 0, 1);
      drawSafe(ctx, outCanvas, 0, 0, w, h, outA);
      ctx.globalCompositeOperation = "lighter";
      drawSafe(ctx, inCanvas, 0, 0, w, h, inA * Math.min(1, boost));
      if (boost > 1) {
        const peak = Math.sin(p * Math.PI) * (boost - 1) * 0.45;
        ctx.fillStyle = `rgba(255,255,255,${clamp(peak, 0, 0.85)})`;
        ctx.fillRect(0, 0, w, h);
      }
      break;
    }

    case "film_dissolve": {
      const g = clamp(Number(params.intensity ?? 1.15), 0.4, 2.0);
      const outA = Math.pow(1 - p, 1 / g);
      const inA = Math.pow(p, 1 / g);
      drawSafe(ctx, outCanvas, 0, 0, w, h, outA);
      drawSafe(ctx, inCanvas, 0, 0, w, h, inA);
      const warmPeak = Math.sin(p * Math.PI) * 0.08 * g;
      ctx.globalCompositeOperation = "screen";
      ctx.fillStyle = `rgba(255,228,196,${clamp(warmPeak, 0, 0.35)})`;
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case "dip_black":
    case "dip_white": {
      const hold = clamp(Number(params.intensity ?? 0.1), 0, 0.6);
      const half = (1 - hold) * 0.5;
      const fillCol = kind === "dip_white" ? "#FFFFFF" : "#000000";
      ctx.fillStyle = fillCol;
      ctx.fillRect(0, 0, w, h);
      if (p < half) {
        const a = 1 - clamp(p / Math.max(0.01, half), 0, 1);
        drawSafe(ctx, outCanvas, 0, 0, w, h, a);
      } else if (p > 1 - half) {
        const a = clamp((p - (1 - half)) / Math.max(0.01, half), 0, 1);
        drawSafe(ctx, inCanvas, 0, 0, w, h, a);
      }
      break;
    }

    case "flash": {
      const peak = clamp(Number(params.intensity ?? 1.35), 0.3, 2.5);
      const flashAlpha = clamp(Math.pow(Math.sin(p * Math.PI), 1.35) * peak, 0, 1);
      if (p < 0.5) {
        drawSafe(ctx, outCanvas, 0, 0, w, h, 1);
      } else {
        drawSafe(ctx, inCanvas, 0, 0, w, h, 1);
      }
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = params.flash_color || "#FFFFFF";
      ctx.globalAlpha = clamp(flashAlpha * 0.85, 0, 1);
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = clamp(flashAlpha * 0.65, 0, 1);
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case "push": {
      const dir = params.direction || "left";
      let dx = 0, dy = 0;
      if (dir === "left") dx = -p * w;
      else if (dir === "right") dx = p * w;
      else if (dir === "up") dy = -p * h;
      else dy = p * h;

      const inX = dir === "left" ? dx + w : dir === "right" ? dx - w : 0;
      const inY = dir === "up" ? dy + h : dir === "down" ? dy - h : 0;

      drawSafe(ctx, outCanvas, dx, dy, w, h, 1);
      drawSafe(ctx, inCanvas, inX, inY, w, h, 1);

      const bw = Number(params.border_width) || 0;
      if (bw > 0) {
        ctx.fillStyle = params.border_color || "#FFFFFF";
        if (dir === "left" || dir === "right") {
          const seamX = dir === "left" ? inX : dx;
          ctx.fillRect(seamX - bw * 0.5, 0, bw, h);
        } else {
          const seamY = dir === "up" ? inY : dy;
          ctx.fillRect(0, seamY - bw * 0.5, w, bw);
        }
      }
      break;
    }

    case "slide": {
      const dir = params.direction || "left";
      const slideOut = Boolean(params.reverse);
      let ox = 0, oy = 0;
      const amt = slideOut ? p : 1 - p;
      if (dir === "left") ox = (slideOut ? -1 : 1) * amt * w;
      else if (dir === "right") ox = (slideOut ? 1 : -1) * amt * w;
      else if (dir === "up") oy = (slideOut ? -1 : 1) * amt * h;
      else oy = (slideOut ? 1 : -1) * amt * h;

      if (slideOut) {
        drawSafe(ctx, inCanvas, 0, 0, w, h, 1);
        ctx.shadowColor = "rgba(0,0,0,0.45)";
        ctx.shadowBlur = 18;
        drawSafe(ctx, outCanvas, ox, oy, w, h, 1);
      } else {
        drawSafe(ctx, outCanvas, 0, 0, w, h, 1);
        ctx.shadowColor = "rgba(0,0,0,0.45)";
        ctx.shadowBlur = 18;
        drawSafe(ctx, inCanvas, ox, oy, w, h, 1);
      }
      const bw = Number(params.border_width) || 0;
      if (bw > 0) {
        ctx.shadowBlur = 0;
        ctx.strokeStyle = params.border_color || "#FFFFFF";
        ctx.lineWidth = bw;
        ctx.strokeRect(ox, oy, w, h);
      }
      break;
    }

    case "whip_pan": {
      const dir = params.direction || "left";
      const blurStrength = clamp(Number(params.intensity ?? 1.25), 0.2, 2.5);
      const velocity = Math.sin(p * Math.PI);
      const taps = 6;
      const maxShift = (dir === "left" || dir === "right" ? w : h) * 0.09 * velocity * blurStrength;

      let baseDx = 0, baseDy = 0;
      if (dir === "left") baseDx = -p * w;
      else if (dir === "right") baseDx = p * w;
      else if (dir === "up") baseDy = -p * h;
      else baseDy = p * h;

      const inDx = dir === "left" ? baseDx + w : dir === "right" ? baseDx - w : 0;
      const inDy = dir === "up" ? baseDy + h : dir === "down" ? baseDy - h : 0;

      // Multi-tap directional motion blur
      for (let i = 0; i < taps; i++) {
        const off = ((i / (taps - 1)) - 0.5) * maxShift;
        const ox = dir === "left" || dir === "right" ? off : 0;
        const oy = dir === "up" || dir === "down" ? off : 0;
        const a = 1 / taps;
        drawSafe(ctx, outCanvas, baseDx + ox, baseDy + oy, w, h, a);
        drawSafe(ctx, inCanvas, inDx + ox, inDy + oy, w, h, a);
      }
      break;
    }

    case "zoom_blur": {
      const zoomIn = (params.direction || "in") !== "out";
      const strength = clamp(Number(params.intensity ?? 1.15), 0.2, 2.5);
      const peak = Math.sin(p * Math.PI);
      const taps = 5;

      const drawZoomLayer = (img, scaleCenter, alpha) => {
        if (!img || alpha <= 0.001) return;
        for (let i = 0; i < taps; i++) {
          const frac = (i / (taps - 1)) - 0.5;
          const sc = Math.max(0.25, scaleCenter * (1 + frac * 0.16 * peak * strength));
          const dw = w * sc;
          const dh = h * sc;
          drawSafe(ctx, img, (w - dw) * 0.5, (h - dh) * 0.5, dw, dh, alpha / taps);
        }
      };

      const outScale = zoomIn ? 1 + p * 0.9 * strength : Math.max(0.45, 1 - p * 0.45 * strength);
      const inScale = zoomIn ? Math.max(0.45, 1 - (1 - p) * 0.45 * strength) : 1 + (1 - p) * 0.9 * strength;

      drawZoomLayer(outCanvas, outScale, 1 - p);
      drawZoomLayer(inCanvas, inScale, p);
      break;
    }

    case "linear_wipe": {
      const angleRad = ((Number(params.angle_deg) || 0) * Math.PI) / 180;
      const rev = Boolean(params.reverse);
      const effP = rev ? 1 - p : p;
      const feather = clamp(Number(params.feather ?? 0.06), 0, 0.4);
      const cosA = Math.cos(angleRad);
      const sinA = Math.sin(angleRad);
      const diag = Math.abs(w * cosA) + Math.abs(h * sinA);
      const halfDiag = diag * 0.5;
      const cx = w * 0.5;
      const cy = h * 0.5;
      const fPx = feather * diag;
      const pos = lerp(-halfDiag - fPx, halfDiag + fPx, effP);

      // Base outgoing layer
      drawSafe(ctx, rev ? inCanvas : outCanvas, 0, 0, w, h, 1);

      // Masked incoming layer with feather gradient
      const topImg = rev ? outCanvas : inCanvas;
      if (topImg) {
        const sc = ensureScratch("A", w, h);
        const sctx = sc.getContext("2d");
        sctx.clearRect(0, 0, w, h);
        sctx.drawImage(topImg, 0, 0, w, h);

        sctx.globalCompositeOperation = "destination-in";
        const x0 = cx + cosA * (pos - fPx * 0.5 - 1);
        const y0 = cy + sinA * (pos - fPx * 0.5 - 1);
        const x1 = cx + cosA * (pos + fPx * 0.5 + 1);
        const y1 = cy + sinA * (pos + fPx * 0.5 + 1);
        const grad = sctx.createLinearGradient(x0, y0, x1, y1);
        grad.addColorStop(0, "rgba(255,255,255,1)");
        grad.addColorStop(1, "rgba(255,255,255,0)");
        sctx.fillStyle = grad;
        sctx.fillRect(0, 0, w, h);
        sctx.globalCompositeOperation = "source-over";
        ctx.drawImage(sc, 0, 0, w, h);
      }

      const bw = Number(params.border_width) || 0;
      if (bw > 0) {
        ctx.save();
        ctx.translate(cx + cosA * pos, cy + sinA * pos);
        ctx.rotate(angleRad + Math.PI * 0.5);
        ctx.fillStyle = params.border_color || "#FFFFFF";
        ctx.fillRect(-diag, -bw * 0.5, diag * 2, bw);
        ctx.restore();
      }
      break;
    }

    case "clock_wipe": {
      const startRad = ((Number(params.angle_deg ?? -90)) * Math.PI) / 180;
      const ccw = Boolean(params.reverse);
      const cx = w * 0.5;
      const cy = h * 0.5;
      const rad = Math.hypot(w, h);
      const sweep = p * Math.PI * 2;
      const endRad = ccw ? startRad - sweep : startRad + sweep;

      drawSafe(ctx, outCanvas, 0, 0, w, h, 1);

      if (inCanvas) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, rad, startRad, endRad, ccw);
        ctx.closePath();
        ctx.clip();
        drawSafe(ctx, inCanvas, 0, 0, w, h, 1);
        ctx.restore();
      }

      const bw = Number(params.border_width) || 0;
      if (bw > 0) {
        ctx.strokeStyle = params.border_color || "#FFFFFF";
        ctx.lineWidth = bw;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(endRad) * rad, cy + Math.sin(endRad) * rad);
        ctx.stroke();
      }
      break;
    }

    case "barn_door": {
      const horiz = (params.direction || "horizontal") !== "vertical";
      const closeIn = Boolean(params.reverse);
      const baseImg = closeIn ? inCanvas : outCanvas;
      const revealImg = closeIn ? outCanvas : inCanvas;
      const frac = closeIn ? 1 - p : p;

      drawSafe(ctx, baseImg, 0, 0, w, h, 1);

      if (revealImg) {
        ctx.save();
        ctx.beginPath();
        if (horiz) {
          const rw = w * frac;
          ctx.rect((w - rw) * 0.5, 0, rw, h);
        } else {
          const rh = h * frac;
          ctx.rect(0, (h - rh) * 0.5, w, rh);
        }
        ctx.clip();
        drawSafe(ctx, revealImg, 0, 0, w, h, 1);
        ctx.restore();
      }

      const bw = Number(params.border_width) || 0;
      if (bw > 0) {
        ctx.fillStyle = params.border_color || "#FFFFFF";
        if (horiz) {
          const rw = w * frac;
          ctx.fillRect((w - rw) * 0.5 - bw * 0.5, 0, bw, h);
          ctx.fillRect((w + rw) * 0.5 - bw * 0.5, 0, bw, h);
        } else {
          const rh = h * frac;
          ctx.fillRect(0, (h - rh) * 0.5 - bw * 0.5, w, bw);
          ctx.fillRect(0, (h + rh) * 0.5 - bw * 0.5, w, bw);
        }
      }
      break;
    }

    case "iris": {
      const shape = params.shape || "circle";
      const closeMode = Boolean(params.reverse);
      const baseImg = closeMode ? inCanvas : outCanvas;
      const topImg = closeMode ? outCanvas : inCanvas;
      const frac = closeMode ? 1 - p : p;
      const cx = w * 0.5;
      const cy = h * 0.5;
      const maxR = Math.hypot(w * 0.5, h * 0.5) * 1.05;
      const featherPx = clamp(Number(params.feather ?? 0.04), 0, 0.25) * Math.min(w, h) * 0.5;

      drawSafe(ctx, baseImg, 0, 0, w, h, 1);

      const traceShape = (c) => {
        c.beginPath();
        if (shape === "rect") {
          const rw = w * frac;
          const rh = h * frac;
          c.rect(cx - rw * 0.5, cy - rh * 0.5, rw, rh);
        } else if (shape === "diamond") {
          const rx = w * frac * 1.02;
          const ry = h * frac * 1.02;
          c.moveTo(cx, cy - ry);
          c.lineTo(cx + rx, cy);
          c.lineTo(cx, cy + ry);
          c.lineTo(cx - rx, cy);
          c.closePath();
        } else {
          c.arc(cx, cy, Math.max(0.5, maxR * frac), 0, Math.PI * 2);
        }
      };

      if (topImg) {
        if (featherPx > 1.5 && shape === "circle") {
          const sc = ensureScratch("A", w, h);
          const sctx = sc.getContext("2d");
          sctx.clearRect(0, 0, w, h);
          sctx.drawImage(topImg, 0, 0, w, h);
          sctx.globalCompositeOperation = "destination-in";
          const rOuter = Math.max(1, maxR * frac + featherPx * 0.5);
          const rInner = Math.max(0, rOuter - featherPx);
          const grad = sctx.createRadialGradient(cx, cy, rInner, cx, cy, rOuter);
          grad.addColorStop(0, "rgba(255,255,255,1)");
          grad.addColorStop(1, "rgba(255,255,255,0)");
          sctx.fillStyle = grad;
          sctx.fillRect(0, 0, w, h);
          sctx.globalCompositeOperation = "source-over";
          ctx.drawImage(sc, 0, 0, w, h);
        } else {
          ctx.save();
          traceShape(ctx);
          ctx.clip();
          drawSafe(ctx, topImg, 0, 0, w, h, 1);
          ctx.restore();
        }
      }

      const bw = Number(params.border_width) || 0;
      if (bw > 0) {
        ctx.save();
        traceShape(ctx);
        ctx.strokeStyle = params.border_color || "#FFFFFF";
        ctx.lineWidth = bw;
        ctx.stroke();
        ctx.restore();
      }
      break;
    }

    case "split": {
      const horiz = (params.direction || "horizontal") !== "vertical";
      const clampIn = Boolean(params.reverse);
      const backImg = clampIn ? outCanvas : inCanvas;
      const splitImg = clampIn ? inCanvas : outCanvas;
      const shift = clampIn ? 1 - p : p;

      drawSafe(ctx, backImg, 0, 0, w, h, 1);
      if (splitImg) {
        if (horiz) {
          const halfW = w * 0.5;
          const off = shift * halfW;
          // Left half sliding left
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, Math.max(0, halfW - off), h);
          ctx.clip();
          drawSafe(ctx, splitImg, -off, 0, w, h, 1);
          ctx.restore();
          // Right half sliding right
          ctx.save();
          ctx.beginPath();
          ctx.rect(halfW + off, 0, Math.max(0, halfW - off), h);
          ctx.clip();
          drawSafe(ctx, splitImg, off, 0, w, h, 1);
          ctx.restore();
        } else {
          const halfH = h * 0.5;
          const off = shift * halfH;
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, w, Math.max(0, halfH - off));
          ctx.clip();
          drawSafe(ctx, splitImg, 0, -off, w, h, 1);
          ctx.restore();
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, halfH + off, w, Math.max(0, halfH - off));
          ctx.clip();
          drawSafe(ctx, splitImg, 0, off, w, h, 1);
          ctx.restore();
        }
      }

      const bw = Number(params.border_width) || 0;
      if (bw > 0) {
        ctx.fillStyle = params.border_color || "#FFFFFF";
        if (horiz) {
          const off = shift * w * 0.5;
          ctx.fillRect(w * 0.5 - off - bw * 0.5, 0, bw, h);
          ctx.fillRect(w * 0.5 + off - bw * 0.5, 0, bw, h);
        } else {
          const off = shift * h * 0.5;
          ctx.fillRect(0, h * 0.5 - off - bw * 0.5, w, bw);
          ctx.fillRect(0, h * 0.5 + off - bw * 0.5, w, bw);
        }
      }
      break;
    }

    case "glitch": {
      const intensity = clamp(Number(params.intensity ?? 1.1), 0.2, 2.5);
      const peak = Math.sin(p * Math.PI);
      const seedBase = Math.floor(p * 60) + 1;
      const baseImg = p < 0.5 ? outCanvas : inCanvas;
      const altImg = p < 0.5 ? inCanvas : outCanvas;

      drawSafe(ctx, baseImg, 0, 0, w, h, 1);

      // Horizontal deterministic tear slices swapping between A and B
      const slices = 14;
      for (let i = 0; i < slices; i++) {
        const r = hash01(seedBase * 31 + i * 17);
        const y0 = Math.floor((i / slices) * h);
        const sh = Math.ceil(h / slices) + 1;
        const jitter = (hash01(seedBase * 73 + i * 29) - 0.5) * w * 0.16 * peak * intensity;
        const src = r < p ? inCanvas : outCanvas;
        if (src) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, y0, w, sh);
          ctx.clip();
          drawSafe(ctx, src, jitter, 0, w, h, 1);
          ctx.restore();
        }
      }

      // RGB channel shift ghosting
      const rgbShift = w * 0.018 * peak * intensity;
      if (altImg && rgbShift > 0.5) {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = clamp(0.28 * peak, 0, 0.5);
        ctx.drawImage(altImg, rgbShift, 0, w, h);
        ctx.drawImage(altImg, -rgbShift, 0, w, h);
        ctx.restore();
      }

      // Accent digital scan blocks
      ctx.fillStyle = params.flash_color || "#00FFFF";
      ctx.globalAlpha = clamp(0.22 * peak * intensity, 0, 0.45);
      for (let b = 0; b < 5; b++) {
        const bx = hash01(seedBase * 11 + b * 43) * w;
        const by = hash01(seedBase * 19 + b * 59) * h;
        const bw = (0.08 + hash01(seedBase * 23 + b * 7) * 0.25) * w;
        const bh = Math.max(2, hash01(seedBase * 37 + b * 13) * 14);
        ctx.fillRect(bx, by, bw, bh);
      }
      break;
    }

    case "page_peel": {
      const corner = params.direction || "bottom_right";
      const rev = Boolean(params.reverse);
      const effP = rev ? 1 - p : p;
      const shadowAmt = clamp(Number(params.intensity ?? 0.85), 0.1, 1.5);
      const backColor = params.border_color || "#E4E7EC";

      // Corner orientation: flip canvas coordinates cleanly to bottom-right canonical peel
      const flipX = corner === "bottom_left" || corner === "top_left";
      const flipY = corner === "top_right" || corner === "top_left";

      // Draw revealed incoming frame underneath
      drawSafe(ctx, inCanvas, 0, 0, w, h, 1);

      ctx.save();
      if (flipX) {
        ctx.translate(w, 0);
        ctx.scale(-1, 1);
      }
      if (flipY) {
        ctx.translate(0, h);
        ctx.scale(1, -1);
      }

      // Fold line runs from (fx, h) to (w, fy) sweeping diagonally across rectangle
      const span = effP * 2.0; // 0 -> 2 sweeps fully past top-left
      const ax = w * (1 - span);
      const ay = h;
      const bx = w;
      const by = h * (1 - span);

      // Clip & draw remaining unpeeled portion of outgoing frame
      if (outCanvas) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(w, 0);
        ctx.lineTo(bx, by);
        ctx.lineTo(ax, ay);
        ctx.lineTo(0, h);
        ctx.closePath();
        ctx.clip();
        // Undo mirror when drawing source image pixels so image stays unflipped
        ctx.save();
        if (flipY) { ctx.translate(0, h); ctx.scale(1, -1); }
        if (flipX) { ctx.translate(w, 0); ctx.scale(-1, 1); }
        drawSafe(ctx, outCanvas, 0, 0, w, h, 1);
        ctx.restore();
        ctx.restore();
      }

      // Cast drop shadow onto revealed incoming frame along fold line
      const dx = bx - ax;
      const dy = by - ay;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len; // normal pointing toward peeled bottom-right corner
      const ny = dx / len;
      const shadowW = Math.min(w, h) * 0.12 * shadowAmt * Math.sin(effP * Math.PI);

      if (shadowW > 1) {
        const mx = (ax + bx) * 0.5;
        const my = (ay + by) * 0.5;
        const sGrad = ctx.createLinearGradient(mx, my, mx + nx * shadowW, my + ny * shadowW);
        sGrad.addColorStop(0, `rgba(0,0,0,${clamp(0.42 * shadowAmt, 0, 0.7)})`);
        sGrad.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = sGrad;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.lineTo(bx + nx * shadowW, by + ny * shadowW);
        ctx.lineTo(ax + nx * shadowW, ay + ny * shadowW);
        ctx.closePath();
        ctx.fill();
      }

      // Glossy curled page-back triangle reflected across the fold line
      // Reflect bottom-right corner (w, h) across line AB
      const px = w - ax;
      const py = h - ay;
      const ux = dx / len;
      const uy = dy / len;
      const proj = px * ux + py * uy;
      const fx = ax + proj * ux;
      const fy = ay + proj * uy;
      const rx = 2 * fx - w;
      const ry = 2 * fy - h;

      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.lineTo(rx, ry);
      ctx.closePath();

      const curlGrad = ctx.createLinearGradient(rx, ry, fx, fy);
      curlGrad.addColorStop(0, backColor);
      curlGrad.addColorStop(0.65, "#FFFFFF");
      curlGrad.addColorStop(1, "#9BA3AF");
      ctx.fillStyle = curlGrad;
      ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,0.22)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.restore();
      break;
    }

    default: {
      drawSafe(ctx, outCanvas, 0, 0, w, h, 1 - p);
      drawSafe(ctx, inCanvas, 0, 0, w, h, p);
      break;
    }
  }

  ctx.restore();
}

// =============================================================================
// Cut-to-Overlap Honest Media Handle Validator (VEGAS NumPad / & Cut Drop)
// =============================================================================

/**
 * Checks real media handles on two adjacent/touching clips on `trackId` at `cutMs`,
 * computing exact non-destructive overlap coordinates without inventing frames.
 *
 * `align`: "center" | "before" | "after"
 */
export function computeCutToOverlap(project, trackId, cutMs, durationMs = 500, align = "center") {
  const reqDur = Math.max(40, Math.round(Number(durationMs) || 500));
  const clips = (project?.clips || []).filter((c) => c && c.track_id === trackId && !c.disabled);
  const assets = new Map((project?.assets || []).map((a) => [a.id, a]));
  const tolMs = 45;

  // Find outgoing clip ending at cutMs and incoming clip starting at cutMs
  const outClip = clips.find((c) => Math.abs(c.end_ms - cutMs) <= tolMs);
  const inClip = clips.find((c) => Math.abs(c.start_ms - cutMs) <= tolMs && c.id !== outClip?.id);

  if (!outClip || !inClip) {
    return {
      ok: false,
      clamped: false,
      warning: "No touching cut found at this position on the track.",
      actualDurationMs: 0,
    };
  }

  const outAsset = outClip.asset_id ? assets.get(outClip.asset_id) : null;
  const inAsset = inClip.asset_id ? assets.get(inClip.asset_id) : null;

  // Compute true available media handle (in timeline ms) for each side
  const outDur = Math.max(1, outClip.end_ms - outClip.start_ms);
  const inDur = Math.max(1, inClip.end_ms - inClip.start_ms);
  const outRate = Math.max(0.05, Math.abs(Number(outClip.speed_rate) || 1));
  const inRate = Math.max(0.05, Math.abs(Number(inClip.speed_rate) || 1));

  let availableOutHandleMs = Infinity;
  if (!outClip.loop_extend && outAsset && outAsset.kind !== "image" && outAsset.duration_ms > 0) {
    const endMap = evalClipTimeMap(outClip, outDur, outAsset.duration_ms);
    const remainingSrc = outClip.reversed
      ? Math.max(0, endMap.sourceMs)
      : Math.max(0, outAsset.duration_ms - endMap.sourceMs);
    availableOutHandleMs = Math.floor(remainingSrc / outRate);
  }

  let availableInHandleMs = Infinity;
  if (!inClip.loop_extend && inAsset && inAsset.kind !== "image" && inAsset.duration_ms > 0) {
    const srcIn = Math.max(0, Number(inClip.source_in_ms) || 0);
    availableInHandleMs = Math.floor(srcIn / inRate);
  }

  // Also never extend past the clip's own body duration (leave at least 40ms non-overlapping body)
  const maxOutPull = Math.max(0, Math.min(availableOutHandleMs, inDur - 40));
  const maxInPull = Math.max(0, Math.min(availableInHandleMs, outDur - 40, inClip.start_ms));

  let reqOutExt = 0;
  let reqInPull = 0;
  if (align === "before") {
    reqInPull = reqDur;
  } else if (align === "after") {
    reqOutExt = reqDur;
  } else {
    reqOutExt = Math.round(reqDur * 0.5);
    reqInPull = reqDur - reqOutExt;
  }

  let actualOutExt = Math.min(reqOutExt, maxOutPull);
  let actualInPull = Math.min(reqInPull, maxInPull);

  // If centered and one side ran out of handle, borrow remaining duration from the other side if available
  if (align === "center" && actualOutExt + actualInPull < reqDur) {
    const shortfall = reqDur - (actualOutExt + actualInPull);
    if (actualOutExt < reqOutExt && maxInPull > actualInPull) {
      actualInPull = Math.min(maxInPull, actualInPull + shortfall);
    } else if (actualInPull < reqInPull && maxOutPull > actualOutExt) {
      actualOutExt = Math.min(maxOutPull, actualOutExt + shortfall);
    }
  }

  const actualDurationMs = actualOutExt + actualInPull;
  if (actualDurationMs < 20) {
    return {
      ok: false,
      clamped: true,
      warning: "Insufficient media handles on both clips — trim edges first or enable Loop Extend to create an overlap.",
      actualDurationMs: 0,
      availableOutHandleMs: Number.isFinite(availableOutHandleMs) ? availableOutHandleMs : null,
      availableInHandleMs: Number.isFinite(availableInHandleMs) ? availableInHandleMs : null,
    };
  }

  const clamped = actualDurationMs < reqDur;
  const newOutEndMs = outClip.end_ms + actualOutExt;
  const newInStartMs = inClip.start_ms - actualInPull;
  const newInSourceInMs = Math.max(0, Math.round((Number(inClip.source_in_ms) || 0) - actualInPull * inRate));

  return {
    ok: true,
    clamped,
    warning: clamped
      ? `Clamped overlap to ${actualDurationMs} ms due to available media handles (requested ${reqDur} ms).`
      : "",
    trackId,
    outClipId: outClip.id,
    inClipId: inClip.id,
    overlapStartMs: newInStartMs,
    overlapEndMs: newOutEndMs,
    actualDurationMs,
    outClipPatch: { end_ms: newOutEndMs },
    inClipPatch: { start_ms: newInStartMs, source_in_ms: newInSourceInMs },
    availableOutHandleMs: Number.isFinite(availableOutHandleMs) ? availableOutHandleMs : null,
    availableInHandleMs: Number.isFinite(availableInHandleMs) ? availableInHandleMs : null,
  };
}

// =============================================================================
// VEGAS Transitions Browser UI (Alt+7) with Hover-Animated Previews
// =============================================================================

function buildPreviewSampleFrames(w = 136, h = 76) {
  const mk = (label, gradA, gradB, shape) => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, gradA);
    g.addColorStop(1, gradB);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Subtle geometric studio pattern so wipes/pushes/peels read unmistakably
    ctx.fillStyle = "rgba(255,255,255,0.14)";
    if (shape === "circle") {
      ctx.beginPath();
      ctx.arc(w * 0.72, h * 0.42, h * 0.34, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillRect(w * 0.1, h * 0.52, w * 0.36, h * 0.3);
      ctx.fillRect(w * 0.52, h * 0.18, w * 0.36, h * 0.3);
    }

    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.font = '700 22px "Inter Tight", "Segoe UI", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, w * 0.5, h * 0.52);
    return c;
  };
  return {
    outSample: mk("A", "#1E3A5F", "#3B6EA8", "circle"),
    inSample: mk("B", "#6D2849", "#C84B5B", "rect"),
  };
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k === "style" && typeof v === "string") node.setAttribute("style", v);
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v !== false && v != null) node.setAttribute(k, v === true ? "" : String(v));
  }
  for (const ch of children) {
    if (ch == null) continue;
    node.appendChild(typeof ch === "string" ? document.createTextNode(ch) : ch);
  }
  return node;
}

/**
 * Renders the VEGAS-style Transitions Browser (`Alt+7`) with hover-animated miniature canvas previews.
 *
 * - `onDragStart(descriptor, event)`: called on tile dragstart (also populates `application/x-clippa-transition`)
 * - `onQuickApply(descriptor, event)`: called on double-click or Apply click
 * Returns `{ destroy(), filter(q), setCategory(cat) }`.
 */
export function renderTransitionsBrowser(container, onDragStart, onQuickApply, opts = {}) {
  container.innerHTML = "";

  let activeCat = "All";
  let searchQuery = "";
  let hoveredTile = null;
  let animRaf = 0;
  let hoverStartTs = 0;
  const samples = buildPreviewSampleFrames(144, 80);

  const searchInp = el("input", {
    type: "search",
    placeholder: "Search 17 VEGAS transitions…",
    style: "width:100%;height:30px;padding:0 10px;border-radius:6px;border:1px solid var(--border);background:var(--bg-control);color:var(--text);font-size:12.5px;",
    "aria-label": "Search Transitions",
    onInput: (e) => {
      searchQuery = e.target.value.trim().toLowerCase();
      renderGrid();
    },
  });

  const catRow = el("div", {
    style: "display:flex;flex-wrap:wrap;gap:4px;margin:8px 0;",
  });

  const hintBar = el("div", {
    style: "font-size:12px;color:var(--text-dim);margin-bottom:8px;line-height:1.35;",
    text: "Drag onto an overlap, hard cut, or clip fade corner · Hold Shift to apply silently",
  });

  const grid = el("div", {
    style: "display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;",
  });

  container.appendChild(el("div", { class: "transitions-browser" }, [searchInp, catRow, hintBar, grid]));

  function renderCats() {
    catRow.innerHTML = "";
    for (const cat of TRANSITION_CATEGORIES) {
      const isAct = cat === activeCat;
      const shortLabel = cat === "Dissolves & Fades" ? "Dissolves" : cat === "Geometric & Stylized" ? "Geometric" : cat;
      catRow.appendChild(
        el("button", {
          type: "button",
          text: shortLabel,
          style: `height:26px;padding:0 9px;border-radius:5px;border:1px solid ${isAct ? "var(--brand)" : "var(--border)"};background:${isAct ? "var(--brand-soft)" : "var(--bg-control)"};color:${isAct ? "var(--text)" : "var(--text-sec)"};font-size:12px;font-weight:${isAct ? 600 : 400};cursor:pointer;`,
          onClick: () => {
            activeCat = cat;
            renderCats();
            renderGrid();
          },
        })
      );
    }
  }

  function animateHover(nowTs) {
    if (!hoveredTile) {
      animRaf = 0;
      return;
    }
    const elapsed = (nowTs - hoverStartTs) % 1400;
    const rawT = elapsed < 1100 ? elapsed / 1100 : 1;
    const p = evalTransitionProgress(hoveredTile.descriptor, rawT);
    const ctx = hoveredTile.canvas.getContext("2d");
    if (ctx) {
      ctx.clearRect(0, 0, hoveredTile.canvas.width, hoveredTile.canvas.height);
      renderTransitionComposite(
        ctx,
        samples.outSample,
        samples.inSample,
        hoveredTile.canvas.width,
        hoveredTile.canvas.height,
        hoveredTile.descriptor,
        p
      );
    }
    animRaf = requestAnimationFrame(animateHover);
  }

  function renderResting(canvas, descriptor) {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    renderTransitionComposite(ctx, samples.outSample, samples.inSample, canvas.width, canvas.height, descriptor, 0.45);
  }

  function renderGrid() {
    hoveredTile = null;
    if (animRaf) {
      cancelAnimationFrame(animRaf);
      animRaf = 0;
    }
    grid.innerHTML = "";

    const items = TRANSITION_LIST.filter((tr) => {
      if (activeCat !== "All" && tr.category !== activeCat) return false;
      if (searchQuery) {
        const hay = `${tr.name} ${tr.id} ${tr.category} ${tr.description}`.toLowerCase();
        if (!hay.includes(searchQuery)) return false;
      }
      return true;
    });

    if (items.length === 0) {
      grid.appendChild(
        el("div", {
          style: "grid-column:1/-1;padding:18px 8px;text-align:center;color:var(--text-dim);font-size:12.5px;",
          text: "No matching transitions.",
        })
      );
      return;
    }

    for (const tr of items) {
      const descriptor = createTransitionDescriptor(tr.id);
      const thumb = el("canvas", {
        width: 144,
        height: 80,
        style: "width:100%;aspect-ratio:16/9;display:block;border-radius:4px;background:#08080A;",
      });
      renderResting(thumb, descriptor);

      const tile = el("div", {
        draggable: "true",
        tabindex: "0",
        role: "button",
        style: "display:flex;flex-direction:column;gap:5px;padding:6px;border-radius:6px;border:1px solid var(--border);background:var(--bg-elevated);cursor:grab;transition:border-color 120ms ease;",
        "data-transition-kind": tr.id,
        "data-tip": `${tr.name}::${tr.description} · Drag to overlap/cut/fade (Shift+Drag = silent apply) or double-click`,
      }, [
        thumb,
        el("div", {
          style: "display:flex;align-items:center;justify-content:space-between;gap:4px;",
        }, [
          el("span", {
            text: tr.name,
            style: "font-size:12px;font-weight:600;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;",
          }),
          el("span", {
            text: `${tr.defaultDurationMs}ms`,
            style: "font-size:12px;font-family:var(--font-mono);color:var(--text-dim);flex-shrink:0;",
          }),
        ]),
      ]);

      const startHover = () => {
        tile.style.borderColor = "var(--brand)";
        hoveredTile = { canvas: thumb, descriptor };
        hoverStartTs = performance.now();
        if (!animRaf) animRaf = requestAnimationFrame(animateHover);
      };
      const stopHover = () => {
        tile.style.borderColor = "var(--border)";
        if (hoveredTile && hoveredTile.canvas === thumb) {
          hoveredTile = null;
          if (animRaf) {
            cancelAnimationFrame(animRaf);
            animRaf = 0;
          }
          renderResting(thumb, descriptor);
        }
      };

      tile.addEventListener("pointerenter", startHover);
      tile.addEventListener("pointerleave", stopHover);
      tile.addEventListener("focus", startHover);
      tile.addEventListener("blur", stopHover);

      tile.addEventListener("dragstart", (e) => {
        const payload = createTransitionDescriptor(tr.id);
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = "copy";
          e.dataTransfer.setData("application/x-clippa-transition", JSON.stringify(payload));
          e.dataTransfer.setData("text/plain", tr.id);
        }
        onDragStart?.(payload, e);
      });

      tile.addEventListener("dblclick", (e) => {
        onQuickApply?.(createTransitionDescriptor(tr.id), e);
      });
      tile.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onQuickApply?.(createTransitionDescriptor(tr.id), e);
        }
      });

      grid.appendChild(tile);
    }
  }

  renderCats();
  renderGrid();

  return {
    destroy() {
      hoveredTile = null;
      if (animRaf) cancelAnimationFrame(animRaf);
    },
    filter(q) {
      searchQuery = String(q || "").trim().toLowerCase();
      searchInp.value = q || "";
      renderGrid();
    },
    setCategory(cat) {
      if (TRANSITION_CATEGORIES.includes(cat)) {
        activeCat = cat;
        renderCats();
        renderGrid();
      }
    },
  };
}

// =============================================================================
// VEGAS Transition Properties Panel & Progress Envelope Editor
// =============================================================================

/**
 * Renders interactive Transition Properties UI for an OverlapTransition or FadeTransition.
 *
 * Callbacks:
 *   {
 *     onLive(updatedTransition),
 *     onCommit(updatedTransition),
 *     onConvertToCrossfade?(),
 *     onConvertToCut?(),
 *     onSavePreset?(transition),
 *   }
 */
export function renderTransitionProperties(container, transition, callbacks = {}) {
  container.innerHTML = "";
  if (!transition) {
    container.appendChild(
      el("div", {
        style: "padding:12px 6px;color:var(--text-dim);font-size:12.5px;",
        text: "Select an overlap transition or drag a transition from the Transitions tab (Alt+7).",
      })
    );
    return { destroy() {} };
  }

  const isFade = !transition.out_clip_id && !transition.in_clip_id;
  const working = {
    ...createTransitionDescriptor(transition.kind || "cross_dissolve", transition),
    ...transition,
    params: defaultTransitionParams({
      ...(TRANSITION_REGISTRY[transition.kind]?.defaults || {}),
      ...(transition.params || {}),
    }),
    progress_points: Array.isArray(transition.progress_points)
      ? transition.progress_points.map((p) => ({ ...p }))
      : [],
  };

  const emitLive = () => callbacks.onLive?.(structuredClone(working));
  const emitCommit = () => callbacks.onCommit?.(structuredClone(working));

  const ctrlStyle =
    "height:28px;padding:0 8px;border-radius:5px;border:1px solid var(--border);background:var(--bg-control);color:var(--text);font-size:12px;";

  const root = el("div", {
    class: "transition-props-ui",
    style: "display:flex;flex-direction:column;gap:10px;",
  });
  container.appendChild(root);

  function rebuild() {
    root.innerHTML = "";
    const meta = TRANSITION_REGISTRY[working.kind] || TRANSITION_REGISTRY.cross_dissolve;

    // 1. Transition Kind & Preset row
    const kindSel = el("select", {
      style: `${ctrlStyle}flex:1;`,
      "aria-label": "Transition Type",
      "data-tip": "Transition Kind::Swap this overlap to any of the 17 VEGAS transitions",
      onChange: (e) => {
        const nextKind = e.target.value;
        const nextMeta = TRANSITION_REGISTRY[nextKind] || TRANSITION_REGISTRY.cross_dissolve;
        working.kind = nextMeta.id;
        working.preset = "Default";
        working.params = defaultTransitionParams({ ...nextMeta.defaults });
        rebuild();
        emitLive();
        emitCommit();
      },
    }, TRANSITION_LIST.map((t) => el("option", { value: t.id, text: t.name, selected: t.id === working.kind })));

    const presetSel = el("select", {
      style: `${ctrlStyle}flex:1;`,
      "aria-label": "Transition Preset",
      "data-tip": "Preset::Apply a curated starting preset for this transition",
      onChange: (e) => {
        const pr = (meta.presets || []).find((p) => p.name === e.target.value);
        if (!pr) return;
        working.preset = pr.name;
        if (pr.video_curve) {
          if (isFade) working.curve = pr.video_curve;
          else working.video_curve = pr.video_curve;
        }
        working.params = defaultTransitionParams({ ...meta.defaults, ...(pr.params || {}) });
        rebuild();
        emitLive();
        emitCommit();
      },
    }, (meta.presets || [{ name: "Default" }]).map((p) => el("option", { value: p.name, text: p.name, selected: p.name === working.preset })));

    root.appendChild(
      el("div", { style: "display:flex;gap:6px;" }, [kindSel, presetSel])
    );

    // 2. Curves row (Video Curve + Audio Curve)
    const vCurveVal = isFade ? (working.curve || "smooth") : (working.video_curve || "smooth");
    const vCurveSel = el("select", {
      style: `${ctrlStyle}width:100%;`,
      onChange: (e) => {
        if (isFade) working.curve = e.target.value;
        else working.video_curve = e.target.value;
        emitLive();
        emitCommit();
      },
    }, ["linear", "fast", "slow", "smooth", "sharp"].map((c) =>
      el("option", { value: c, text: c[0].toUpperCase() + c.slice(1), selected: c === vCurveVal })
    ));

    const curveGrid = el("div", { style: "display:grid;grid-template-columns:1fr 1fr;gap:8px;" }, [
      el("label", { style: "display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--text-sec);" }, [
        el("span", { text: "Video Curve" }),
        vCurveSel,
      ]),
    ]);

    if (!isFade) {
      const aCurveVal = working.audio_curve || "equal_power";
      const aCurveSel = el("select", {
        style: `${ctrlStyle}width:100%;`,
        onChange: (e) => {
          working.audio_curve = e.target.value;
          emitLive();
          emitCommit();
        },
      }, [
        { id: "equal_power", label: "Equal Power" },
        { id: "linear", label: "Linear" },
        { id: "fast", label: "Fast" },
        { id: "slow", label: "Slow" },
        { id: "smooth", label: "Smooth" },
      ].map((c) => el("option", { value: c.id, text: c.label, selected: c.id === aCurveVal })));

      curveGrid.appendChild(
        el("label", { style: "display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--text-sec);" }, [
          el("span", { text: "Audio Crossfade" }),
          aCurveSel,
        ])
      );
    }
    root.appendChild(curveGrid);

    // 3. Dynamic typed parameter controls from registry
    if (meta.paramSchema && meta.paramSchema.length > 0) {
      const paramWrap = el("div", {
        style: "display:flex;flex-direction:column;gap:8px;padding-top:8px;border-top:1px solid var(--border);",
      });
      for (const spec of meta.paramSchema) {
        const curVal = working.params[spec.key] ?? meta.defaults[spec.key];
        if (spec.type === "select") {
          const sel = el("select", {
            style: `${ctrlStyle}width:100%;`,
            onChange: (e) => {
              working.params[spec.key] = e.target.value;
              emitLive();
              emitCommit();
            },
          }, spec.options.map((o) =>
            el("option", { value: o, text: o.replace(/_/g, " "), selected: o === curVal })
          ));
          paramWrap.appendChild(
            el("label", { style: "display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--text-sec);" }, [
              el("span", { text: spec.label }),
              sel,
            ])
          );
        } else if (spec.type === "boolean") {
          const chk = el("input", {
            type: "checkbox",
            checked: Boolean(curVal),
            onChange: (e) => {
              working.params[spec.key] = e.target.checked;
              emitLive();
              emitCommit();
            },
          });
          paramWrap.appendChild(
            el("label", { style: "display:flex;align-items:center;gap:8px;font-size:12.5px;color:var(--text);cursor:pointer;" }, [
              chk,
              el("span", { text: spec.label }),
            ])
          );
        } else if (spec.type === "color") {
          const colInp = el("input", {
            type: "color",
            value: String(curVal || "#FFFFFF"),
            style: "width:36px;height:28px;border:1px solid var(--border);border-radius:5px;background:var(--bg-control);cursor:pointer;padding:2px;",
            onInput: (e) => {
              working.params[spec.key] = e.target.value;
              emitLive();
            },
            onChange: (e) => {
              working.params[spec.key] = e.target.value;
              emitCommit();
            },
          });
          paramWrap.appendChild(
            el("div", { style: "display:flex;align-items:center;justify-content:space-between;font-size:12px;color:var(--text-sec);" }, [
              el("span", { text: spec.label }),
              colInp,
            ])
          );
        } else if (spec.type === "number") {
          const valReadout = el("span", {
            style: "font-family:var(--font-mono);font-size:12px;color:var(--text);",
            text: `${Number(curVal).toFixed(spec.step < 1 ? 2 : 0)}${spec.unit || ""}`,
          });
          const rng = el("input", {
            type: "range",
            min: spec.min,
            max: spec.max,
            step: spec.step,
            value: curVal,
            style: "width:100%;",
            onInput: (e) => {
              const n = parseFloat(e.target.value);
              working.params[spec.key] = n;
              valReadout.textContent = `${n.toFixed(spec.step < 1 ? 2 : 0)}${spec.unit || ""}`;
              emitLive();
            },
            onChange: () => emitCommit(),
          });
          paramWrap.appendChild(
            el("div", { style: "display:flex;flex-direction:column;gap:4px;" }, [
              el("div", { style: "display:flex;justify-content:space-between;font-size:12px;color:var(--text-sec);" }, [
                el("span", { text: spec.label }),
                valReadout,
              ]),
              rng,
            ])
          );
        }
      }
      root.appendChild(paramWrap);
    }

    // 4. Transition Progress Envelope Toggle & Interactive 0%-100% Curve Editor
    const envEnabled = working.progress_points.length > 0;
    const envToggle = el("button", {
      type: "button",
      text: envEnabled ? "Progress Envelope: On" : "Insert Progress Envelope",
      style: `height:28px;padding:0 10px;border-radius:5px;border:1px solid ${envEnabled ? "var(--ok)" : "var(--border)"};background:${envEnabled ? "var(--brand-soft)" : "var(--bg-control)"};color:var(--text);font-size:12px;font-weight:600;cursor:pointer;`,
      "data-tip": "Transition Progress Envelope::Animate, pause, bounce, or reverse transition progress 0%–100%",
      onClick: () => {
        if (working.progress_points.length > 0) {
          working.progress_points = [];
        } else {
          working.progress_points = [
            { time_ms: 0, value: 0, curve: "smooth" },
            { time_ms: 1, value: 1, curve: "smooth" },
          ];
        }
        rebuild();
        emitLive();
        emitCommit();
      },
    });

    const envSection = el("div", {
      style: "display:flex;flex-direction:column;gap:6px;padding-top:8px;border-top:1px solid var(--border);",
    }, [envToggle]);

    if (envEnabled) {
      const envCanvas = el("canvas", {
        width: 300,
        height: 112,
        style: "width:100%;height:112px;border-radius:5px;border:1px solid var(--border);background:var(--bg-well);cursor:crosshair;",
        "data-tip": "Progress Curve::Double-click to add keyframe · Drag point · Right-click point to delete",
      });
      renderProgressEnvelopeCanvas(envCanvas, working, emitLive, emitCommit);
      envSection.appendChild(envCanvas);
    }
    root.appendChild(envSection);

    // 5. Quick VEGAS Action Row
    const actions = [];
    if (callbacks.onConvertToCrossfade) {
      actions.push(
        el("button", {
          type: "button",
          text: "Crossfade",
          style: `${ctrlStyle}flex:1;cursor:pointer;`,
          "data-tip": "Convert to Crossfade::Reset this overlap back to a standard cross dissolve",
          onClick: () => callbacks.onConvertToCrossfade(),
        })
      );
    }
    if (callbacks.onConvertToCut) {
      actions.push(
        el("button", {
          type: "button",
          text: "Convert to Cut",
          style: `${ctrlStyle}flex:1;cursor:pointer;color:var(--accent);`,
          "data-tip": "Convert to Cut::Remove overlap and restore a hard cut at midpoint",
          onClick: () => callbacks.onConvertToCut(),
        })
      );
    }
    if (callbacks.onSavePreset) {
      actions.push(
        el("button", {
          type: "button",
          text: "Save Preset",
          style: `${ctrlStyle}flex:1;cursor:pointer;`,
          "data-tip": "Save Transition Preset::Store current transition settings to your project preset library",
          onClick: () => callbacks.onSavePreset(structuredClone(working)),
        })
      );
    }
    if (actions.length > 0) {
      root.appendChild(el("div", { style: "display:flex;gap:6px;padding-top:6px;border-top:1px solid var(--border);" }, actions));
    }
  }

  rebuild();
  return { destroy() {} };
}

function renderProgressEnvelopeCanvas(canvas, working, emitLive, emitCommit) {
  let dragIdx = -1;
  const pad = 12;

  const draw = () => {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const pw = w - pad * 2;
    const ph = h - pad * 2;
    ctx.clearRect(0, 0, w, h);

    // Subtle grid
    ctx.strokeStyle = "rgba(160,165,178,0.2)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const gx = pad + (i / 4) * pw;
      const gy = pad + (i / 4) * ph;
      ctx.beginPath();
      ctx.moveTo(gx, pad);
      ctx.lineTo(gx, pad + ph);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(pad, gy);
      ctx.lineTo(pad + pw, gy);
      ctx.stroke();
    }

    // Diagonal linear reference
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = "rgba(160,165,178,0.35)";
    ctx.beginPath();
    ctx.moveTo(pad, pad + ph);
    ctx.lineTo(pad + pw, pad);
    ctx.stroke();
    ctx.restore();

    // Evaluated green progress curve (VEGAS green progress envelope!)
    ctx.beginPath();
    for (let i = 0; i <= 64; i++) {
      const t = i / 64;
      const val = evalTransitionProgress(working, t, 1);
      const x = pad + t * pw;
      const y = pad + (1 - val) * ph;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = "#34D399";
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Control nodes
    for (const pt of working.progress_points) {
      const x = pad + clamp(pt.time_ms, 0, 1) * pw;
      const y = pad + (1 - clamp(pt.value, 0, 1)) * ph;
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fillStyle = "#34D399";
      ctx.fill();
      ctx.strokeStyle = "#060608";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  };

  const toNorm = (e) => {
    const r = canvas.getBoundingClientRect();
    const sx = canvas.width / Math.max(1, r.width);
    const sy = canvas.height / Math.max(1, r.height);
    const px = (e.clientX - r.left) * sx;
    const py = (e.clientY - r.top) * sy;
    return {
      px,
      py,
      t: clamp((px - pad) / (canvas.width - pad * 2), 0, 1),
      v: clamp(1 - (py - pad) / (canvas.height - pad * 2), 0, 1),
    };
  };

  const hitPt = (px, py) => {
    const pw = canvas.width - pad * 2;
    const ph = canvas.height - pad * 2;
    return working.progress_points.findIndex((pt) => {
      const x = pad + clamp(pt.time_ms, 0, 1) * pw;
      const y = pad + (1 - clamp(pt.value, 0, 1)) * ph;
      return Math.hypot(px - x, py - y) <= 10;
    });
  };

  canvas.addEventListener("pointerdown", (e) => {
    const m = toNorm(e);
    const hit = hitPt(m.px, m.py);
    if (e.button === 2 && hit >= 0 && working.progress_points.length > 2) {
      working.progress_points.splice(hit, 1);
      draw();
      emitLive();
      emitCommit();
      return;
    }
    if (hit >= 0) {
      dragIdx = hit;
      canvas.setPointerCapture(e.pointerId);
    }
  });

  canvas.addEventListener("contextmenu", (e) => e.preventDefault());

  canvas.addEventListener("pointermove", (e) => {
    if (dragIdx < 0) return;
    const m = toNorm(e);
    const pt = working.progress_points[dragIdx];
    if (!pt) return;
    pt.time_ms = Math.round(m.t * 1000) / 1000;
    pt.value = Math.round(m.v * 1000) / 1000;
    working.progress_points.sort((a, b) => a.time_ms - b.time_ms);
    dragIdx = working.progress_points.indexOf(pt);
    draw();
    emitLive();
  });

  const finish = () => {
    if (dragIdx >= 0) {
      dragIdx = -1;
      emitCommit();
    }
  };
  canvas.addEventListener("pointerup", finish);
  canvas.addEventListener("pointercancel", finish);

  canvas.addEventListener("dblclick", (e) => {
    const m = toNorm(e);
    working.progress_points.push({
      time_ms: Math.round(m.t * 1000) / 1000,
      value: Math.round(m.v * 1000) / 1000,
      curve: "smooth",
    });
    working.progress_points.sort((a, b) => a.time_ms - b.time_ms);
    draw();
    emitLive();
    emitCommit();
  });

  draw();
}
