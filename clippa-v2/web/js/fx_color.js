// Stackable Event/Track FX Chain (14 Effects), 4-Way Color Wheels, Luma/RGB Curves,
// .cube 3D/1D LUT Parser & Applier, Live Video Scopes (Luma Waveform + RGB Parade),
// Ken Burns Start/End Boxes, 4-Corner Perspective Pin, and Shape/Bézier Mask Engine.
// Zero-dependency browser ES module aligned 1:1 with Clippa v2 #8 JSON Schema.

import { evalCurve, evalEnvelopePoints } from "./evaluator.js";

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function hexToRgb(hex) {
  const clean = String(hex || "#FFFFFF").replace("#", "");
  if (clean.length < 6) return { r: 255, g: 255, b: 255 };
  return {
    r: parseInt(clean.slice(0, 2), 16) || 0,
    g: parseInt(clean.slice(2, 4), 16) || 0,
    b: parseInt(clean.slice(4, 6), 16) || 0,
  };
}

function hash01(seed) {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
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

// =============================================================================
// 1. Stackable Event / Track Video FX Registry (14 Effects, #8 VideoFxNode)
// =============================================================================

export const FX_REGISTRY = {
  shake: {
    kind: "shake",
    name: "Camera Shake",
    category: "Motion",
    description: "Procedural impact or handheld camera shake",
    defaults: { amount: 12, radius: 18, angle_deg: 2.5, mode: "handheld" },
    controls: [
      { key: "amount", label: "Amplitude", type: "number", min: 0, max: 60, step: 0.5, unit: "px" },
      { key: "radius", label: "Frequency", type: "number", min: 1, max: 60, step: 1, unit: "Hz" },
      { key: "angle_deg", label: "Roll", type: "number", min: 0, max: 20, step: 0.5, unit: "°" },
    ],
  },
  gaussian_blur: {
    kind: "gaussian_blur",
    name: "Gaussian Blur",
    category: "Blur",
    description: "Smooth isotropic Gaussian blur",
    defaults: { radius: 8, amount: 1 },
    controls: [
      { key: "radius", label: "Blur Radius", type: "number", min: 0, max: 60, step: 0.5, unit: "px" },
    ],
  },
  radial_blur: {
    kind: "radial_blur",
    name: "Radial Zoom Blur",
    category: "Blur",
    description: "Center-focused kinetic zoom streaks",
    defaults: { amount: 0.45, center_x: 0.5, center_y: 0.5, radius: 8 },
    controls: [
      { key: "amount", label: "Strength", type: "number", min: 0, max: 1.5, step: 0.02, unit: "" },
      { key: "center_x", label: "Center X", type: "number", min: 0, max: 1, step: 0.01, unit: "" },
      { key: "center_y", label: "Center Y", type: "number", min: 0, max: 1, step: 0.01, unit: "" },
    ],
  },
  motion_blur: {
    kind: "motion_blur",
    name: "Directional Motion Blur",
    category: "Blur",
    description: "Linear directional smear blur at any angle",
    defaults: { amount: 18, angle_deg: 0, radius: 8 },
    controls: [
      { key: "amount", label: "Distance", type: "number", min: 0, max: 80, step: 1, unit: "px" },
      { key: "angle_deg", label: "Angle", type: "number", min: -180, max: 180, step: 1, unit: "°" },
    ],
  },
  chromatic_aberration: {
    kind: "chromatic_aberration",
    name: "Chromatic Aberration",
    category: "Stylize",
    description: "RGB color-fringe lens offset for impact & retro looks",
    defaults: { amount: 8, angle_deg: 0, mode: "linear" },
    controls: [
      { key: "amount", label: "Shift", type: "number", min: 0, max: 40, step: 0.5, unit: "px" },
      { key: "angle_deg", label: "Angle", type: "number", min: 0, max: 360, step: 5, unit: "°" },
    ],
  },
  glow: {
    kind: "glow",
    name: "Glow / Bloom",
    category: "Stylize",
    description: "Luminous highlight bloom overlay",
    defaults: { amount: 0.65, radius: 18, color: "#FFFFFF" },
    controls: [
      { key: "amount", label: "Intensity", type: "number", min: 0, max: 2.0, step: 0.05, unit: "" },
      { key: "radius", label: "Spread", type: "number", min: 2, max: 60, step: 1, unit: "px" },
      { key: "color", label: "Tint", type: "color" },
    ],
  },
  fisheye: {
    kind: "fisheye",
    name: "Fisheye Lens",
    category: "Distort",
    description: "Wide-angle barrel or pincushion lens warp",
    defaults: { amount: 0.55, center_x: 0.5, center_y: 0.5, radius: 1.0 },
    controls: [
      { key: "amount", label: "Curvature", type: "number", min: -1.0, max: 1.5, step: 0.02, unit: "" },
      { key: "center_x", label: "Center X", type: "number", min: 0, max: 1, step: 0.01, unit: "" },
      { key: "center_y", label: "Center Y", type: "number", min: 0, max: 1, step: 0.01, unit: "" },
    ],
  },
  pinch_punch: {
    kind: "pinch_punch",
    name: "Pinch / Punch",
    category: "Distort",
    description: "Localized meme bulge or pinch distortion",
    defaults: { amount: 0.65, radius: 0.42, center_x: 0.5, center_y: 0.5 },
    controls: [
      { key: "amount", label: "Strength", type: "number", min: -1.0, max: 1.0, step: 0.02, unit: "" },
      { key: "radius", label: "Radius", type: "number", min: 0.08, max: 1.0, step: 0.01, unit: "" },
      { key: "center_x", label: "Center X", type: "number", min: 0, max: 1, step: 0.01, unit: "" },
      { key: "center_y", label: "Center Y", type: "number", min: 0, max: 1, step: 0.01, unit: "" },
    ],
  },
  vhs_crt: {
    kind: "vhs_crt",
    name: "VHS / CRT Retro",
    category: "Stylize",
    description: "CRT scanlines, chroma bleed, analog noise, and tracking jitter",
    defaults: { amount: 0.6, radius: 4, color: "#00FFCC", mode: "vhs" },
    controls: [
      { key: "amount", label: "Intensity", type: "number", min: 0, max: 1.5, step: 0.05, unit: "" },
      { key: "radius", label: "Scanline Gap", type: "number", min: 2, max: 10, step: 1, unit: "px" },
    ],
  },
  glitch: {
    kind: "glitch",
    name: "Digital Glitch",
    category: "Stylize",
    description: "Horizontal tear slices, RGB channel displacement, and static bursts",
    defaults: { amount: 0.55, radius: 12, color: "#00FFFF" },
    controls: [
      { key: "amount", label: "Intensity", type: "number", min: 0, max: 1.5, step: 0.05, unit: "" },
      { key: "radius", label: "Slice Count", type: "number", min: 4, max: 32, step: 1, unit: "" },
      { key: "color", label: "Accent", type: "color" },
    ],
  },
  pixelate: {
    kind: "pixelate",
    name: "Pixelate / Mosaic",
    category: "Stylize",
    description: "Retro mosaic censor or 8-bit downsampling",
    defaults: { amount: 14, radius: 14 },
    controls: [
      { key: "amount", label: "Block Size", type: "number", min: 2, max: 80, step: 1, unit: "px" },
    ],
  },
  mirror: {
    kind: "mirror",
    name: "Mirror / Symmetry",
    category: "Distort",
    description: "Horizontal, vertical, or 4-quadrant kaleidoscope mirror",
    defaults: { mode: "horizontal", center_x: 0.5, center_y: 0.5 },
    controls: [
      { key: "mode", label: "Mode", type: "select", options: ["horizontal", "vertical", "quad", "flip_h", "flip_v"] },
    ],
  },
  chroma_key: {
    kind: "chroma_key",
    name: "Chroma Key",
    category: "Keying",
    description: "Color key transparency with tolerance and edge spill suppression",
    defaults: { mode: "green", color: "#00FF00", amount: 0.28, radius: 0.08 },
    controls: [
      { key: "mode", label: "Key Preset", type: "select", options: ["green", "blue", "white", "black", "custom"] },
      { key: "color", label: "Custom Color", type: "color" },
      { key: "amount", label: "Tolerance", type: "number", min: 0.02, max: 0.75, step: 0.01, unit: "" },
      { key: "radius", label: "Edge Softness", type: "number", min: 0, max: 0.3, step: 0.01, unit: "" },
    ],
  },
  vignette: {
    kind: "vignette",
    name: "Vignette",
    category: "Color",
    description: "Soft oval lens shading or stylized dark edge frame",
    defaults: { amount: 0.55, radius: 0.65, color: "#000000", mode: "soft" },
    controls: [
      { key: "amount", label: "Strength", type: "number", min: 0, max: 1.0, step: 0.02, unit: "" },
      { key: "radius", label: "Spread", type: "number", min: 0.15, max: 1.0, step: 0.02, unit: "" },
      { key: "color", label: "Color", type: "color" },
      { key: "mode", label: "Style", type: "select", options: ["soft", "torn"] },
    ],
  },
};

export const FX_LIST = Object.values(FX_REGISTRY);

/** Creates a #8-compliant `VideoFxNode`. */
export function createFxNode(kind, overrides = {}) {
  const meta = FX_REGISTRY[kind] || FX_REGISTRY.gaussian_blur;
  return {
    id: `vfx_${meta.kind}_${Math.random().toString(36).slice(2, 8)}`,
    kind: meta.kind,
    enabled: true,
    pre_crop: false,
    amount: 0.5,
    radius: 8,
    angle_deg: 0,
    center_x: 0.5,
    center_y: 0.5,
    color: "#FFFFFF",
    secondary: "#000000",
    mode: "normal",
    keyframes: [],
    ...meta.defaults,
    ...overrides,
  };
}

let _fxScratchA = null;
let _fxScratchB = null;
function ensureFxScratch(which, w, h) {
  const mk = () => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  };
  if (which === "A") {
    if (!_fxScratchA) _fxScratchA = mk();
    if (_fxScratchA.width !== w || _fxScratchA.height !== h) {
      _fxScratchA.width = w;
      _fxScratchA.height = h;
    }
    return _fxScratchA;
  }
  if (!_fxScratchB) _fxScratchB = mk();
  if (_fxScratchB.width !== w || _fxScratchB.height !== h) {
    _fxScratchB.width = w;
    _fxScratchB.height = h;
  }
  return _fxScratchB;
}

/**
 * Applies a stackable `VideoFxNode[]` chain in-place onto `ctx` (width `w`, height `h`).
 * Pass `phase: "pre" | "post" | "all"` to honor each node's `pre_crop` toggle cleanly!
 */
export function applyFxChainToCanvas(ctx, w, h, fxChain = [], timeMs = 0, opts = {}) {
  const phase = opts.phase || "all";
  const localMs = opts.localMs ?? timeMs;
  const activeNodes = Array.isArray(fxChain)
    ? fxChain.filter((n) => {
        if (!n || n.enabled === false) return false;
        if (phase === "pre" && !n.pre_crop) return false;
        if (phase === "post" && n.pre_crop) return false;
        return true;
      })
    : [];

  // Transform Motion Blur (Sections 4F & 9K — 1:1 with compositor.blood)
  const shutter = Number(opts.shutterAngle || 0);
  if (shutter > 1 && phase !== "pre") {
    const vx = Number(opts.motionVelX || 0);
    const vy = Number(opts.motionVelY || 0);
    const speed = Math.hypot(vx, vy);
    if (speed > 1.2) {
      activeNodes.push({
        id: "_auto_motion_blur",
        kind: "motion_blur",
        enabled: true,
        amount: 1,
        radius: clamp(speed * (shutter / 360), 1, 48),
        angle_deg: (Math.atan2(vy, vx) * 180) / Math.PI,
      });
    }
  }
  if (activeNodes.length === 0) return;

  const scA = ensureFxScratch("A", w, h);
  const sctxA = scA.getContext("2d");

  for (const node of activeNodes) {
    const amt =
      Array.isArray(node.keyframes) && node.keyframes.length > 0
        ? evalEnvelopePoints(node.keyframes, localMs, Number(node.amount ?? 0))
        : Number(node.amount ?? 0);
    const rad = Number(node.radius ?? 8);
    const ang = Number(node.angle_deg ?? 0);
    const cx = clamp(Number(node.center_x ?? 0.5), 0, 1) * w;
    const cy = clamp(Number(node.center_y ?? 0.5), 0, 1) * h;

    // Copy current framebuffer into scratchA before transforming back onto ctx
    sctxA.clearRect(0, 0, w, h);
    sctxA.drawImage(ctx.canvas, 0, 0, w, h);

    switch (node.kind) {
      case "shake": {
        if (amt <= 0.05) break;
        const ts = timeMs / 1000;
        const freq = clamp(rad || 18, 1, 60);
        const scalePx = w / 1920;
        const dx = Math.sin(ts * freq * 6.283 * 1.13) * amt * scalePx;
        const dy = Math.cos(ts * freq * 6.283 * 1.47 + 0.7) * amt * scalePx;
        const rot = ((Math.sin(ts * freq * 6.283 * 0.91 + 1.9) * ang) * Math.PI) / 180;
        const padScale = 1 + (amt * scalePx * 2.2) / Math.max(1, Math.min(w, h));
        ctx.save();
        ctx.clearRect(0, 0, w, h);
        ctx.translate(w * 0.5 + dx, h * 0.5 + dy);
        ctx.rotate(rot);
        ctx.scale(padScale, padScale);
        ctx.drawImage(scA, -w * 0.5, -h * 0.5, w, h);
        ctx.restore();
        break;
      }

      case "gaussian_blur": {
        const blurPx = clamp(rad * (w / 1920), 0, 60);
        if (blurPx < 0.2) break;
        ctx.save();
        ctx.clearRect(0, 0, w, h);
        ctx.filter = `blur(${blurPx.toFixed(1)}px)`;
        ctx.drawImage(scA, 0, 0, w, h);
        ctx.filter = "none";
        ctx.restore();
        break;
      }

      case "radial_blur": {
        if (amt <= 0.01) break;
        const taps = 7;
        ctx.save();
        ctx.clearRect(0, 0, w, h);
        for (let i = 0; i < taps; i++) {
          const frac = i / (taps - 1);
          const sc = 1 + frac * amt * 0.22;
          ctx.globalAlpha = 1 / taps;
          ctx.save();
          ctx.translate(cx, cy);
          ctx.scale(sc, sc);
          ctx.drawImage(scA, -cx, -cy, w, h);
          ctx.restore();
        }
        ctx.restore();
        break;
      }

      case "motion_blur": {
        const dist = clamp(amt * (w / 1920), 0, 80);
        if (dist < 0.5) break;
        const taps = 7;
        const aRad = (ang * Math.PI) / 180;
        const ux = Math.cos(aRad);
        const uy = Math.sin(aRad);
        ctx.save();
        ctx.clearRect(0, 0, w, h);
        for (let i = 0; i < taps; i++) {
          const off = (i / (taps - 1) - 0.5) * dist;
          ctx.globalAlpha = 1 / taps;
          ctx.drawImage(scA, ux * off, uy * off, w, h);
        }
        ctx.restore();
        break;
      }

      case "chromatic_aberration": {
        const shift = clamp(amt * (w / 1920), 0, 48);
        if (shift < 0.5) break;
        const aRad = (ang * Math.PI) / 180;
        const dx = Math.round(Math.cos(aRad) * shift);
        const dy = Math.round(Math.sin(aRad) * shift);
        const img = ctx.getImageData(0, 0, w, h);
        const src = new Uint8ClampedArray(img.data);
        const dst = img.data;
        for (let y = 0; y < h; y++) {
          const yR = clamp(y + dy, 0, h - 1);
          const yB = clamp(y - dy, 0, h - 1);
          for (let x = 0; x < w; x++) {
            const xR = clamp(x + dx, 0, w - 1);
            const xB = clamp(x - dx, 0, w - 1);
            const idx = (y * w + x) * 4;
            dst[idx] = src[(yR * w + xR) * 4];
            dst[idx + 2] = src[(yB * w + xB) * 4 + 2];
          }
        }
        ctx.putImageData(img, 0, 0);
        break;
      }

      case "glow": {
        if (amt <= 0.01) break;
        const blurPx = clamp(rad * (w / 1920), 1, 60);
        const scB = ensureFxScratch("B", w, h);
        const sctxB = scB.getContext("2d");
        sctxB.clearRect(0, 0, w, h);
        sctxB.filter = `brightness(1.25) contrast(1.35) blur(${blurPx.toFixed(1)}px)`;
        sctxB.drawImage(scA, 0, 0, w, h);
        sctxB.filter = "none";
        if (node.color && node.color.toLowerCase() !== "#ffffff") {
          sctxB.globalCompositeOperation = "source-atop";
          sctxB.fillStyle = node.color;
          sctxB.globalAlpha = 0.45;
          sctxB.fillRect(0, 0, w, h);
          sctxB.globalCompositeOperation = "source-over";
          sctxB.globalAlpha = 1;
        }
        ctx.save();
        ctx.globalCompositeOperation = "screen";
        ctx.globalAlpha = clamp(amt * 0.75, 0, 1);
        ctx.drawImage(scB, 0, 0, w, h);
        ctx.restore();
        break;
      }

      case "fisheye":
      case "pinch_punch": {
        if (Math.abs(amt) < 0.01) break;
        const img = ctx.getImageData(0, 0, w, h);
        const src = new Uint8ClampedArray(img.data);
        const dst = img.data;
        const isFisheye = node.kind === "fisheye";
        const maxR = isFisheye ? Math.hypot(w * 0.5, h * 0.5) : clamp(rad || 0.42, 0.05, 1) * Math.min(w, h);
        const invMaxR = 1 / Math.max(1, maxR);

        for (let y = 0; y < h; y++) {
          const dy = y - cy;
          for (let x = 0; x < w; x++) {
            const dx = x - cx;
            const dist = Math.hypot(dx, dy);
            const rNorm = dist * invMaxR;
            let sx = x;
            let sy = y;
            if (isFisheye) {
              const factor = amt >= 0
                ? Math.pow(Math.max(1e-4, rNorm), amt * 0.65)
                : 1 + amt * 0.45 * (1 - rNorm);
              sx = cx + dx * factor;
              sy = cy + dy * factor;
            } else if (rNorm < 1 && dist > 0.001) {
              const k = Math.pow(Math.sin(rNorm * Math.PI * 0.5), -amt * 1.4);
              sx = cx + dx * k;
              sy = cy + dy * k;
            }
            const ix = clamp(Math.round(sx), 0, w - 1);
            const iy = clamp(Math.round(sy), 0, h - 1);
            const sIdx = (iy * w + ix) * 4;
            const dIdx = (y * w + x) * 4;
            dst[dIdx] = src[sIdx];
            dst[dIdx + 1] = src[sIdx + 1];
            dst[dIdx + 2] = src[sIdx + 2];
            dst[dIdx + 3] = src[sIdx + 3];
          }
        }
        ctx.putImageData(img, 0, 0);
        break;
      }

      case "vhs_crt": {
        if (amt <= 0.01) break;
        const seed = Math.floor(timeMs / 40) + 1;
        const jitter = (hash01(seed * 19) - 0.5) * 6 * amt;
        ctx.save();
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(scA, jitter, 0, w, h);
        // Subtle chroma bleed
        ctx.globalCompositeOperation = "screen";
        ctx.globalAlpha = clamp(0.24 * amt, 0, 0.45);
        ctx.drawImage(scA, jitter + 4 * amt, 0, w, h);
        ctx.globalCompositeOperation = "source-over";
        // CRT scanlines
        const gap = Math.max(2, Math.round(rad || 4));
        ctx.fillStyle = `rgba(0,0,0,${clamp(0.26 * amt, 0, 0.55)})`;
        for (let y = 0; y < h; y += gap) {
          ctx.fillRect(0, y, w, Math.max(1, Math.floor(gap * 0.45)));
        }
        // Tracking band roll
        const bandY = ((timeMs * 0.08) % (h + 60)) - 30;
        ctx.fillStyle = `rgba(255,255,255,${clamp(0.1 * amt, 0, 0.25)})`;
        ctx.fillRect(0, bandY, w, 18);
        ctx.restore();
        break;
      }

      case "glitch": {
        if (amt <= 0.01) break;
        const seed = Math.floor(timeMs / 48) + 1;
        const slices = clamp(Math.round(rad || 12), 4, 32);
        ctx.save();
        for (let i = 0; i < slices; i++) {
          if (hash01(seed * 23 + i * 17) > clamp(amt * 0.55, 0.1, 0.85)) continue;
          const y0 = Math.floor((i / slices) * h);
          const sh = Math.ceil(h / slices);
          const shift = (hash01(seed * 53 + i * 31) - 0.5) * w * 0.12 * amt;
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, y0, w, sh);
          ctx.clip();
          ctx.drawImage(scA, shift, 0, w, h);
          ctx.restore();
        }
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = clamp(0.18 * amt, 0, 0.4);
        ctx.fillStyle = node.color || "#00FFFF";
        const bx = hash01(seed * 71) * w * 0.7;
        const by = hash01(seed * 89) * h * 0.85;
        ctx.fillRect(bx, by, w * 0.25, 8);
        ctx.restore();
        break;
      }

      case "pixelate": {
        const blk = clamp(Math.round(amt * (w / 1920)), 2, 120);
        if (blk < 2) break;
        const sw = Math.max(2, Math.floor(w / blk));
        const sh = Math.max(2, Math.floor(h / blk));
        const scB = ensureFxScratch("B", sw, sh);
        const sctxB = scB.getContext("2d");
        sctxB.imageSmoothingEnabled = false;
        sctxB.clearRect(0, 0, sw, sh);
        sctxB.drawImage(scA, 0, 0, sw, sh);
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(scB, 0, 0, sw, sh, 0, 0, w, h);
        ctx.restore();
        break;
      }

      case "mirror": {
        const mode = node.mode || "horizontal";
        ctx.save();
        ctx.clearRect(0, 0, w, h);
        if (mode === "flip_h") {
          ctx.translate(w, 0);
          ctx.scale(-1, 1);
          ctx.drawImage(scA, 0, 0, w, h);
        } else if (mode === "flip_v") {
          ctx.translate(0, h);
          ctx.scale(1, -1);
          ctx.drawImage(scA, 0, 0, w, h);
        } else if (mode === "vertical") {
          ctx.drawImage(scA, 0, 0, w, h * 0.5, 0, 0, w, h * 0.5);
          ctx.translate(0, h);
          ctx.scale(1, -1);
          ctx.drawImage(scA, 0, 0, w, h * 0.5, 0, 0, w, h * 0.5);
        } else if (mode === "quad") {
          const hw = w * 0.5, hh = h * 0.5;
          ctx.drawImage(scA, 0, 0, hw, hh, 0, 0, hw, hh);
          ctx.save(); ctx.translate(w, 0); ctx.scale(-1, 1); ctx.drawImage(scA, 0, 0, hw, hh, 0, 0, hw, hh); ctx.restore();
          ctx.save(); ctx.translate(0, h); ctx.scale(1, -1); ctx.drawImage(scA, 0, 0, hw, hh, 0, 0, hw, hh); ctx.restore();
          ctx.save(); ctx.translate(w, h); ctx.scale(-1, -1); ctx.drawImage(scA, 0, 0, hw, hh, 0, 0, hw, hh); ctx.restore();
        } else {
          // horizontal mirror (left mirrored to right)
          ctx.drawImage(scA, 0, 0, w * 0.5, h, 0, 0, w * 0.5, h);
          ctx.translate(w, 0);
          ctx.scale(-1, 1);
          ctx.drawImage(scA, 0, 0, w * 0.5, h, 0, 0, w * 0.5, h);
        }
        ctx.restore();
        break;
      }

      case "chroma_key": {
        const mode = node.mode || "green";
        const tol = clamp(amt || 0.28, 0.02, 0.85);
        const soft = clamp(rad || 0.08, 0.001, 0.4);
        let keyRgb = { r: 0, g: 255, b: 0 };
        if (mode === "blue") keyRgb = { r: 0, g: 0, b: 255 };
        else if (mode === "white") keyRgb = { r: 255, g: 255, b: 255 };
        else if (mode === "black") keyRgb = { r: 0, g: 0, b: 0 };
        else if (mode === "custom") keyRgb = hexToRgb(node.color || "#00FF00");

        const kr = keyRgb.r / 255;
        const kg = keyRgb.g / 255;
        const kb = keyRgb.b / 255;
        const img = ctx.getImageData(0, 0, w, h);
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i] / 255;
          const g = d[i + 1] / 255;
          const b = d[i + 2] / 255;
          const dist = Math.hypot(r - kr, g - kg, b - kb) / 1.732;
          if (dist < tol) {
            d[i + 3] = 0;
          } else if (dist < tol + soft) {
            const a = (dist - tol) / soft;
            d[i + 3] = Math.round(d[i + 3] * a);
          }
          // Gentle green spill suppression when keying green
          if (mode === "green" && d[i + 3] > 0) {
            const maxRB = Math.max(d[i], d[i + 2]);
            if (d[i + 1] > maxRB) {
              d[i + 1] = Math.round(lerp(d[i + 1], maxRB, 0.45));
            }
          }
        }
        ctx.putImageData(img, 0, 0);
        break;
      }

      case "vignette": {
        if (amt <= 0.01) break;
        const rgb = hexToRgb(node.color || "#000000");
        const innerR = Math.min(w, h) * clamp(rad || 0.65, 0.1, 1.0) * 0.45;
        const outerR = Math.hypot(w * 0.5, h * 0.5) * 1.05;
        const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, innerR, w * 0.5, h * 0.5, outerR);
        grad.addColorStop(0, `rgba(${rgb.r},${rgb.g},${rgb.b},0)`);
        grad.addColorStop(1, `rgba(${rgb.r},${rgb.g},${rgb.b},${clamp(amt, 0, 0.98)})`);
        ctx.save();
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
        break;
      }
    }
  }
}

/**
 * Renders the Stackable Event/Track FX Chain UI (reorderable cards, Bypass, Pre/Post Crop toggle,
 * Save FX Preset, Load Preset, Add FX picker, and live parameter controls).
 */
export function renderFxChainUi(container, fxChain = [], userPresets = [], callbacks = {}) {
  container.innerHTML = "";
  let list = Array.isArray(fxChain) ? fxChain.map((n) => ({ ...n })) : [];
  let dragFromIdx = -1;

  const ctrlStyle =
    "height:28px;padding:0 8px;border-radius:5px;border:1px solid var(--border);background:var(--bg-control);color:var(--text);font-size:12px;";

  const emitLive = () => callbacks.onLive?.(list.map((n) => ({ ...n })));
  const emitCommit = () => callbacks.onCommit?.(list.map((n) => ({ ...n })));

  const root = el("div", { class: "fx-chain-ui", style: "display:flex;flex-direction:column;gap:8px;" });
  container.appendChild(root);

  function rebuild() {
    root.innerHTML = "";

    // Top Add FX + Preset bar
    const addSel = el("select", {
      style: `${ctrlStyle}flex:1;min-width:120px;`,
      "aria-label": "Add Video FX",
      "data-tip": "Add Video FX::Append a stackable effect card to this clip or track",
      onChange: (e) => {
        if (!e.target.value) return;
        list.push(createFxNode(e.target.value));
        e.target.value = "";
        rebuild();
        emitLive();
        emitCommit();
      },
    }, [
      el("option", { value: "", text: "+ Add Video FX…" }),
      ...FX_LIST.map((f) => el("option", { value: f.kind, text: `${f.category} · ${f.name}` })),
    ]);

    const saveBtn = el("button", {
      type: "button",
      text: "Save Preset",
      style: `${ctrlStyle}cursor:pointer;font-weight:600;`,
      "data-tip": "Save FX Chain Preset::Save this ordered effect stack as a reusable preset",
      onClick: () => callbacks.onSavePreset?.(list.map((n) => ({ ...n }))),
    });

    const topRow = el("div", { style: "display:flex;gap:6px;flex-wrap:wrap;" }, [addSel, saveBtn]);

    const videoPresets = (Array.isArray(userPresets) ? userPresets : []).filter(
      (p) => p && Array.isArray(p.video_fx) && p.video_fx.length > 0
    );
    if (videoPresets.length > 0) {
      const presetSel = el("select", {
        style: `${ctrlStyle}width:100%;`,
        onChange: (e) => {
          const pr = videoPresets.find((p) => p.id === e.target.value || p.name === e.target.value);
          if (!pr) return;
          list = pr.video_fx.map((n) => ({ ...n, id: `vfx_${n.kind}_${Math.random().toString(36).slice(2, 7)}` }));
          rebuild();
          emitLive();
          emitCommit();
        },
      }, [
        el("option", { value: "", text: "Load FX Preset…" }),
        ...videoPresets.map((p) => el("option", { value: p.id || p.name, text: p.name })),
      ]);
      topRow.appendChild(presetSel);
    }
    root.appendChild(topRow);

    if (list.length === 0) {
      root.appendChild(
        el("div", {
          style: "padding:12px 8px;border:1px dashed var(--border);border-radius:6px;color:var(--text-dim);font-size:12px;text-align:center;",
          text: "No stacked FX active. Choose an effect above to build a reorderable chain.",
        })
      );
      return;
    }

    // Reorderable flat FX rows (zero nested cards; crisp hairline dividers)
    const stackEl = el("div", {
      style: "display:flex;flex-direction:column;border:1px solid var(--border);border-radius:6px;overflow:hidden;",
    });

    list.forEach((node, idx) => {
      const meta = FX_REGISTRY[node.kind] || { name: node.kind, controls: [] };
      const row = el("div", {
        draggable: "true",
        style: `padding:8px 10px;background:${node.enabled ? "var(--bg-elevated)" : "var(--bg-well)"};${idx > 0 ? "border-top:1px solid var(--border);" : ""}opacity:${node.enabled ? 1 : 0.62};`,
      });

      row.addEventListener("dragstart", () => { dragFromIdx = idx; });
      row.addEventListener("dragover", (e) => e.preventDefault());
      row.addEventListener("drop", (e) => {
        e.preventDefault();
        if (dragFromIdx < 0 || dragFromIdx === idx) return;
        const [moved] = list.splice(dragFromIdx, 1);
        list.splice(idx, 0, moved);
        dragFromIdx = -1;
        rebuild();
        emitLive();
        emitCommit();
      });

      const header = el("div", {
        style: "display:flex;align-items:center;gap:6px;margin-bottom:6px;",
      }, [
        el("span", {
          text: "⋮⋮",
          style: "cursor:grab;color:var(--text-dim);font-size:12px;",
          "data-tip": "Reorder FX::Drag to change processing order in the chain",
        }),
        el("input", {
          type: "checkbox",
          checked: node.enabled !== false,
          "aria-label": `Enable ${meta.name}`,
          "data-tip": `Bypass ${meta.name}::Toggle this effect on or off`,
          onChange: (e) => {
            node.enabled = e.target.checked;
            rebuild();
            emitLive();
            emitCommit();
          },
        }),
        el("span", {
          text: meta.name,
          style: "flex:1;font-size:12.5px;font-weight:600;color:var(--text);",
        }),
        el("button", {
          type: "button",
          text: Array.isArray(node.keyframes) && node.keyframes.length > 0 ? `◆ ${node.keyframes.length}` : "◆",
          style: `height:24px;padding:0 6px;border-radius:4px;border:1px solid ${Array.isArray(node.keyframes) && node.keyframes.length > 0 ? "var(--brand)" : "var(--border)"};background:var(--bg-control);color:${Array.isArray(node.keyframes) && node.keyframes.length > 0 ? "var(--brand)" : "var(--text-sec)"};font-size:12px;cursor:pointer;`,
          "data-tip": "Animate FX Amount::Insert a keyframe for this effect's intensity at the current playhead time",
          onClick: () => {
            if (!Array.isArray(node.keyframes)) node.keyframes = [];
            const tMs = Math.max(0, Math.round(callbacks.getLocalTimeMs ? callbacks.getLocalTimeMs() : 0));
            const curVal = Number(node.amount ?? meta.defaults?.amount ?? 0.5);
            const existing = node.keyframes.find((k) => Math.abs(k.time_ms - tMs) < 40);
            if (existing) existing.value = curVal;
            else node.keyframes.push({ time_ms: tMs, value: curVal, curve: "smooth" });
            node.keyframes.sort((a, b) => a.time_ms - b.time_ms);
            rebuild();
            emitLive();
            emitCommit();
          },
        }),
        el("button", {
          type: "button",
          text: node.pre_crop ? "Pre-Crop" : "Post-Crop",
          style: `height:24px;padding:0 7px;border-radius:4px;border:1px solid ${node.pre_crop ? "var(--brand)" : "var(--border)"};background:var(--bg-control);color:var(--text-sec);font-size:12px;cursor:pointer;`,
          "data-tip": "Pre/Post Crop Order::Toggle whether this effect runs before or after Pan/Crop",
          onClick: () => {
            node.pre_crop = !node.pre_crop;
            rebuild();
            emitLive();
            emitCommit();
          },
        }),
        el("button", {
          type: "button",
          text: "↑",
          disabled: idx === 0,
          style: "width:24px;height:24px;border-radius:4px;border:1px solid var(--border);background:var(--bg-control);color:var(--text-sec);font-size:12px;cursor:pointer;",
          "aria-label": "Move FX Up",
          onClick: () => {
            if (idx === 0) return;
            [list[idx - 1], list[idx]] = [list[idx], list[idx - 1]];
            rebuild();
            emitLive();
            emitCommit();
          },
        }),
        el("button", {
          type: "button",
          text: "↓",
          disabled: idx === list.length - 1,
          style: "width:24px;height:24px;border-radius:4px;border:1px solid var(--border);background:var(--bg-control);color:var(--text-sec);font-size:12px;cursor:pointer;",
          "aria-label": "Move FX Down",
          onClick: () => {
            if (idx >= list.length - 1) return;
            [list[idx + 1], list[idx]] = [list[idx], list[idx + 1]];
            rebuild();
            emitLive();
            emitCommit();
          },
        }),
        el("button", {
          type: "button",
          text: "×",
          style: "width:24px;height:24px;border-radius:4px;border:1px solid var(--border);background:var(--bg-control);color:var(--accent);font-size:13px;cursor:pointer;",
          "aria-label": `Remove ${meta.name}`,
          onClick: () => {
            list.splice(idx, 1);
            rebuild();
            emitLive();
            emitCommit();
          },
        }),
      ]);

      row.appendChild(header);

      if (Array.isArray(node.keyframes) && node.keyframes.length > 0) {
        const kfRow = el("div", {
          style: "display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin-bottom:6px;padding:4px 6px;border-radius:4px;background:var(--bg-well);",
        }, [
          el("span", { text: "KF:", style: "font-size:12px;color:var(--text-dim);font-family:var(--font-mono);" }),
          ...node.keyframes.map((kf, kIdx) =>
            el("button", {
              type: "button",
              text: `${(kf.time_ms / 1000).toFixed(2)}s:${Number(kf.value).toFixed(2)} ×`,
              style: "height:22px;padding:0 6px;border-radius:3px;border:1px solid var(--border);background:var(--bg-control);color:var(--text);font-family:var(--font-mono);font-size:12px;cursor:pointer;",
              "data-tip": "FX Keyframe::Click to remove this FX intensity keyframe",
              onClick: () => {
                node.keyframes.splice(kIdx, 1);
                rebuild();
                emitLive();
                emitCommit();
              },
            })
          ),
        ]);
        row.appendChild(kfRow);
      }

      const controlsWrap = el("div", { style: "display:flex;flex-direction:column;gap:6px;" });
      for (const spec of meta.controls || []) {
        const val = node[spec.key] ?? meta.defaults?.[spec.key] ?? 0;
        if (spec.type === "select") {
          controlsWrap.appendChild(
            el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;color:var(--text-sec);" }, [
              el("span", { text: spec.label }),
              el("select", {
                style: `${ctrlStyle}min-width:110px;`,
                onChange: (e) => {
                  node[spec.key] = e.target.value;
                  emitLive();
                  emitCommit();
                },
              }, spec.options.map((o) => el("option", { value: o, text: o, selected: o === val }))),
            ])
          );
        } else if (spec.type === "color") {
          controlsWrap.appendChild(
            el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;color:var(--text-sec);" }, [
              el("span", { text: spec.label }),
              el("input", {
                type: "color",
                value: String(val || "#FFFFFF"),
                style: "width:34px;height:26px;border:1px solid var(--border);border-radius:4px;background:var(--bg-control);cursor:pointer;",
                onInput: (e) => {
                  node[spec.key] = e.target.value;
                  emitLive();
                },
                onChange: (e) => {
                  node[spec.key] = e.target.value;
                  emitCommit();
                },
              }),
            ])
          );
        } else {
          const readout = el("span", {
            style: "font-family:var(--font-mono);font-size:12px;color:var(--text);",
            text: `${Number(val).toFixed(spec.step < 1 ? 2 : 0)}${spec.unit || ""}`,
          });
          controlsWrap.appendChild(
            el("div", { style: "display:flex;flex-direction:column;gap:3px;" }, [
              el("div", { style: "display:flex;justify-content:space-between;font-size:12px;color:var(--text-sec);" }, [
                el("span", { text: spec.label }),
                readout,
              ]),
              el("input", {
                type: "range",
                min: spec.min,
                max: spec.max,
                step: spec.step,
                value: val,
                style: "width:100%;",
                onInput: (e) => {
                  const n = parseFloat(e.target.value);
                  node[spec.key] = n;
                  readout.textContent = `${n.toFixed(spec.step < 1 ? 2 : 0)}${spec.unit || ""}`;
                  emitLive();
                },
                onChange: () => emitCommit(),
              }),
            ])
          );
        }
      }
      row.appendChild(controlsWrap);
      stackEl.appendChild(row);
    });

    root.appendChild(stackEl);
  }

  rebuild();
  return {
    destroy() {},
    update(nextChain) {
      list = Array.isArray(nextChain) ? nextChain.map((n) => ({ ...n })) : [];
      rebuild();
    },
  };
}

// =============================================================================
// 2. 4-Way Color Wheels (#8 ColorWheelsConfig: { r, g, b, luma, sat })
// =============================================================================

export function defaultColorWheelValue() {
  return { r: 0, g: 0, b: 0, luma: 0, sat: 1.0 };
}

export function defaultColorWheels() {
  return {
    enabled: false,
    global: defaultColorWheelValue(),
    shadows: defaultColorWheelValue(),
    midtones: defaultColorWheelValue(),
    highlights: defaultColorWheelValue(),
    temperature: 0,
    tint: 0,
  };
}

/** Projects wheel unit-disk puck (x, y) -> zero-mean RGB offset { r, g, b }. */
export function wheelXYToRgb(x, y) {
  const rad = Math.min(1, Math.hypot(x, y));
  if (rad < 1e-4) return { r: 0, g: 0, b: 0 };
  const ang = Math.atan2(y, x);
  const r = Math.cos(ang) * rad;
  const g = Math.cos(ang - (2 * Math.PI) / 3) * rad;
  const b = Math.cos(ang + (2 * Math.PI) / 3) * rad;
  return { r, g, b };
}

/** Exact inverse projection from { r, g, b } back to wheel unit-disk (x, y). */
export function rgbToWheelXY(r = 0, g = 0, b = 0) {
  const x = (2 / 3) * (r - 0.5 * g - 0.5 * b);
  const y = (2 / 3) * (0.8660254 * g - 0.8660254 * b);
  const mag = Math.hypot(x, y);
  if (mag > 1) return { x: x / mag, y: y / mag };
  return { x, y };
}

/**
 * Renders the interactive 4-Way Color Wheels panel (Global, Shadows, Midtones, Highlights)
 * plus Temperature, Tint, Bypass, and Reset All.
 */
export function renderColorWheelsUi(container, initialWheels, callbacks = {}) {
  container.innerHTML = "";
  const wCfg = {
    ...defaultColorWheels(),
    ...(initialWheels || {}),
    global: { ...defaultColorWheelValue(), ...(initialWheels?.global || {}) },
    shadows: { ...defaultColorWheelValue(), ...(initialWheels?.shadows || {}) },
    midtones: { ...defaultColorWheelValue(), ...(initialWheels?.midtones || {}) },
    highlights: { ...defaultColorWheelValue(), ...(initialWheels?.highlights || {}) },
  };

  const emitLive = () => {
    wCfg.enabled = true;
    callbacks.onLive?.(structuredClone(wCfg));
  };
  const emitCommit = () => {
    callbacks.onCommit?.(structuredClone(wCfg));
  };

  const topRow = el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;" });
  const enBtn = el("button", {
    type: "button",
    style: "height:28px;padding:0 10px;border-radius:5px;border:1px solid var(--border);background:var(--bg-control);color:var(--text);font-size:12px;font-weight:600;cursor:pointer;",
    onClick: () => {
      wCfg.enabled = !wCfg.enabled;
      syncTop();
      callbacks.onLive?.(structuredClone(wCfg));
      emitCommit();
    },
  });
  const resetBtn = el("button", {
    type: "button",
    text: "Reset Wheels",
    style: "height:28px;padding:0 10px;border-radius:5px;border:1px solid var(--border);background:var(--bg-control);color:var(--text-sec);font-size:12px;cursor:pointer;",
    onClick: () => {
      Object.assign(wCfg, defaultColorWheels(), { enabled: wCfg.enabled });
      drawAll();
      callbacks.onLive?.(structuredClone(wCfg));
      emitCommit();
    },
  });
  topRow.appendChild(enBtn);
  topRow.appendChild(resetBtn);

  function syncTop() {
    enBtn.textContent = wCfg.enabled ? "Color Wheels: On" : "Color Wheels: Off";
    enBtn.style.background = wCfg.enabled ? "var(--brand)" : "var(--bg-control)";
    enBtn.style.color = wCfg.enabled ? "var(--brand-ink)" : "var(--text-dim)";
    enBtn.style.borderColor = wCfg.enabled ? "var(--brand)" : "var(--border)";
  }

  const grid = el("div", { style: "display:grid;grid-template-columns:1fr 1fr;gap:10px;" });
  const wheelDrawers = [];

  const defs = [
    { key: "global", label: "Global" },
    { key: "shadows", label: "Shadows (Lift)" },
    { key: "midtones", label: "Midtones (Gamma)" },
    { key: "highlights", label: "Highlights (Gain)" },
  ];

  for (const d of defs) {
    const canvas = el("canvas", {
      width: 140,
      height: 140,
      style: "width:100%;max-width:136px;aspect-ratio:1/1;display:block;margin:0 auto;cursor:crosshair;",
      "aria-label": `${d.label} Color Wheel`,
      "data-tip": `${d.label}::Drag puck to tint · Hold Shift for fine control · Double-click to reset`,
    });

    const lumaInp = el("input", {
      type: "range",
      min: -0.5,
      max: 0.5,
      step: 0.01,
      value: wCfg[d.key].luma ?? 0,
      style: "width:100%;",
      "aria-label": `${d.label} Luma`,
      "data-tip": `${d.label} Brightness::Adjust luminance offset (-0.50 to +0.50)`,
      onInput: (e) => {
        wCfg[d.key].luma = parseFloat(e.target.value);
        syncTop();
        emitLive();
      },
      onChange: () => emitCommit(),
    });
    lumaInp.addEventListener("dblclick", () => {
      wCfg[d.key].luma = 0;
      lumaInp.value = "0";
      emitLive();
      emitCommit();
    });

    const satInp = el("input", {
      type: "range",
      min: 0,
      max: 2,
      step: 0.02,
      value: wCfg[d.key].sat ?? 1,
      style: "width:100%;",
      "aria-label": `${d.label} Saturation`,
      "data-tip": `${d.label} Saturation::Adjust color intensity (0 to 2.0×)`,
      onInput: (e) => {
        wCfg[d.key].sat = parseFloat(e.target.value);
        syncTop();
        emitLive();
      },
      onChange: () => emitCommit(),
    });
    satInp.addEventListener("dblclick", () => {
      wCfg[d.key].sat = 1;
      satInp.value = "1";
      emitLive();
      emitCommit();
    });

    const drawWheel = () => {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const w = canvas.width;
      const h = canvas.height;
      const cx = w * 0.5;
      const cy = h * 0.5;
      const rad = w * 0.44;
      ctx.clearRect(0, 0, w, h);

      // Subtle color spectrum ring
      for (let deg = 0; deg < 360; deg += 3) {
        const a0 = (deg * Math.PI) / 180;
        const a1 = ((deg + 4) * Math.PI) / 180;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, rad, a0, a1);
        ctx.closePath();
        ctx.fillStyle = `hsl(${deg}, 78%, 54%)`;
        ctx.fill();
      }
      // Radial white-to-neutral fade to center
      const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, rad);
      grad.addColorStop(0, "rgba(22,22,26,0.92)");
      grad.addColorStop(0.75, "rgba(22,22,26,0.38)");
      grad.addColorStop(1, "rgba(22,22,26,0.05)");
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();

      // Crosshairs + ring outline
      ctx.strokeStyle = "rgba(255,255,255,0.22)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.moveTo(cx - rad, cy);
      ctx.lineTo(cx + rad, cy);
      ctx.moveTo(cx, cy - rad);
      ctx.lineTo(cx, cy + rad);
      ctx.stroke();

      // Puck
      const val = wCfg[d.key];
      const pt = rgbToWheelXY(val.r, val.g, val.b);
      const px = cx + pt.x * rad;
      const py = cy + pt.y * rad;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(px, py);
      ctx.strokeStyle = "rgba(255,255,255,0.6)";
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(px, py, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = "#FFFFFF";
      ctx.fill();
      ctx.strokeStyle = "#060608";
      ctx.lineWidth = 2;
      ctx.stroke();
    };

    wheelDrawers.push(() => {
      lumaInp.value = String(wCfg[d.key].luma ?? 0);
      satInp.value = String(wCfg[d.key].sat ?? 1);
      drawWheel();
    });

    let dragging = false;
    const updateFromEvent = (e) => {
      const r = canvas.getBoundingClientRect();
      const nx = ((e.clientX - r.left) / Math.max(1, r.width) - 0.5) * 2.25;
      const ny = ((e.clientY - r.top) / Math.max(1, r.height) - 0.5) * 2.25;
      const scale = e.shiftKey ? 0.35 : 1.0;
      const rgb = wheelXYToRgb(nx * scale, ny * scale);
      wCfg[d.key].r = Math.round(rgb.r * 1000) / 1000;
      wCfg[d.key].g = Math.round(rgb.g * 1000) / 1000;
      wCfg[d.key].b = Math.round(rgb.b * 1000) / 1000;
      syncTop();
      drawWheel();
      emitLive();
    };

    canvas.addEventListener("pointerdown", (e) => {
      dragging = true;
      canvas.setPointerCapture(e.pointerId);
      updateFromEvent(e);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (dragging) updateFromEvent(e);
    });
    const end = () => {
      if (dragging) {
        dragging = false;
        emitCommit();
      }
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
    canvas.addEventListener("dblclick", () => {
      wCfg[d.key].r = 0;
      wCfg[d.key].g = 0;
      wCfg[d.key].b = 0;
      drawWheel();
      emitLive();
      emitCommit();
    });

    grid.appendChild(
      el("div", { style: "display:flex;flex-direction:column;gap:4px;padding:6px;border:1px solid var(--border);border-radius:6px;background:var(--bg-well);" }, [
        el("div", { style: "font-size:12px;font-weight:600;color:var(--text-sec);text-align:center;", text: d.label }),
        canvas,
        el("div", { style: "display:flex;justify-content:space-between;font-size:12px;color:var(--text-dim);" }, [
          el("span", { text: "Luma" }),
          el("span", { text: "Sat" }),
        ]),
        lumaInp,
        satInp,
      ])
    );
  }

  // Temperature & Tint sliders
  const tempInp = el("input", {
    type: "range", min: -1, max: 1, step: 0.02, value: wCfg.temperature ?? 0, style: "width:100%;",
    onInput: (e) => { wCfg.temperature = parseFloat(e.target.value); syncTop(); emitLive(); },
    onChange: () => emitCommit(),
  });
  const tintInp = el("input", {
    type: "range", min: -1, max: 1, step: 0.02, value: wCfg.tint ?? 0, style: "width:100%;",
    onInput: (e) => { wCfg.tint = parseFloat(e.target.value); syncTop(); emitLive(); },
    onChange: () => emitCommit(),
  });

  const wbRow = el("div", { style: "display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;font-size:12px;color:var(--text-sec);" }, [
    el("label", { style: "display:flex;flex-direction:column;gap:4px;" }, [el("span", { text: "Temperature" }), tempInp]),
    el("label", { style: "display:flex;flex-direction:column;gap:4px;" }, [el("span", { text: "Tint" }), tintInp]),
  ]);

  const drawAll = () => {
    syncTop();
    tempInp.value = String(wCfg.temperature ?? 0);
    tintInp.value = String(wCfg.tint ?? 0);
    wheelDrawers.forEach((fn) => fn());
  };

  container.appendChild(el("div", { class: "color-wheels-ui" }, [topRow, grid, wbRow]));
  drawAll();
  return { destroy() {} };
}

// =============================================================================
// 3. Draggable Luma / RGB Color Curves (Fritsch-Carlson Monotone Cubic Spline)
// =============================================================================

export function defaultColorCurves() {
  return {
    enabled: false,
    luma: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    red: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    green: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    blue: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
  };
}

function normalizeCurvePoints(pts) {
  if (!Array.isArray(pts) || pts.length === 0) return [{ x: 0, y: 0 }, { x: 1, y: 1 }];
  return pts
    .map((p) => (Array.isArray(p) ? { x: clamp(Number(p[0]) || 0, 0, 1), y: clamp(Number(p[1]) || 0, 0, 1) } : { x: clamp(Number(p?.x) || 0, 0, 1), y: clamp(Number(p?.y) || 0, 0, 1) }))
    .sort((a, b) => a.x - b.x);
}

/** Builds a smooth overshoot-free 256-entry LUT from CurvePoint[]. */
export function buildCurveLut256(rawPoints) {
  const pts = normalizeCurvePoints(rawPoints);
  const lut = new Uint8Array(256);
  const n = pts.length;
  if (n === 1) {
    lut.fill(Math.round(pts[0].y * 255));
    return lut;
  }

  // Fritsch-Carlson monotone cubic tangents
  const dx = new Float64Array(n - 1);
  const dy = new Float64Array(n - 1);
  const m = new Float64Array(n - 1);
  for (let i = 0; i < n - 1; i++) {
    dx[i] = Math.max(1e-5, pts[i + 1].x - pts[i].x);
    dy[i] = pts[i + 1].y - pts[i].y;
    m[i] = dy[i] / dx[i];
  }
  const tang = new Float64Array(n);
  tang[0] = m[0];
  tang[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) tang[i] = 0;
    else tang[i] = (m[i - 1] + m[i]) * 0.5;
  }
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(m[i]) < 1e-6) {
      tang[i] = 0;
      tang[i + 1] = 0;
    } else {
      const a = tang[i] / m[i];
      const b = tang[i + 1] / m[i];
      const h = Math.hypot(a, b);
      if (h > 3) {
        const tau = 3 / h;
        tang[i] = tau * a * m[i];
        tang[i + 1] = tau * b * m[i];
      }
    }
  }

  for (let idx = 0; idx < 256; idx++) {
    const x = idx / 255;
    let y;
    if (x <= pts[0].x) {
      y = pts[0].y;
    } else if (x >= pts[n - 1].x) {
      y = pts[n - 1].y;
    } else {
      let seg = 0;
      while (seg < n - 2 && x > pts[seg + 1].x) seg++;
      const h = dx[seg];
      const t = (x - pts[seg].x) / h;
      const t2 = t * t;
      const t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1;
      const h10 = t3 - 2 * t2 + t;
      const h01 = -2 * t3 + 3 * t2;
      const h11 = t3 - t2;
      y = h00 * pts[seg].y + h10 * h * tang[seg] + h01 * pts[seg + 1].y + h11 * h * tang[seg + 1];
    }
    lut[idx] = Math.round(clamp(y, 0, 1) * 255);
  }
  return lut;
}

function normalizeFlatCurvePoints(pts) {
  if (!Array.isArray(pts) || pts.length < 2) {
    return [{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }];
  }
  return pts
    .map((p) => ({ x: clamp(Number(p.x) || 0, 0, 1), y: clamp(Number(p.y ?? 0.5), 0, 1) }))
    .sort((a, b) => a.x - b.x);
}

function rgbToHsv(r, g, b) {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const d = mx - mn;
  const v = mx;
  const s = mx > 1e-5 ? d / mx : 0;
  let h = 0;
  if (d > 1e-5) {
    if (mx === r) h = (((g - b) / d) + 6) % 6 / 6;
    else if (mx === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  return [h, s, v];
}

function hsvToRgb(h, s, v) {
  const hh = ((h % 1) + 1) % 1;
  const c = v * s;
  const hp = hh * 6;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const m = v - c;
  let r = 0, g = 0, b = 0;
  if (hp < 1) { r = c; g = x; }
  else if (hp < 2) { r = x; g = c; }
  else if (hp < 3) { g = c; b = x; }
  else if (hp < 4) { g = x; b = c; }
  else if (hp < 5) { r = x; b = c; }
  else { r = c; b = x; }
  return [clamp(r + m, 0, 1), clamp(g + m, 0, 1), clamp(b + m, 0, 1)];
}

/** Interactive Luma/RGB + Hue/Saturation Color Curves canvas editor. */
export function renderColorCurvesUi(container, initialCurves, callbacks = {}) {
  container.innerHTML = "";
  const cfg = {
    enabled: Boolean(initialCurves?.enabled),
    luma: normalizeCurvePoints(initialCurves?.luma),
    red: normalizeCurvePoints(initialCurves?.red),
    green: normalizeCurvePoints(initialCurves?.green),
    blue: normalizeCurvePoints(initialCurves?.blue),
    hue_vs_hue: normalizeFlatCurvePoints(initialCurves?.hue_vs_hue),
    hue_vs_sat: normalizeFlatCurvePoints(initialCurves?.hue_vs_sat),
    hue_vs_luma: normalizeFlatCurvePoints(initialCurves?.hue_vs_luma),
  };

  let activeCh = "luma";
  let dragIdx = -1;
  const pad = 12;
  const chMeta = {
    luma: { label: "Luma", color: "#F5F5F7", flat: false },
    red: { label: "R", color: "#EF4444", flat: false },
    green: { label: "G", color: "#22C55E", flat: false },
    blue: { label: "B", color: "#3B82F6", flat: false },
    hue_vs_hue: { label: "H×H", color: "#F59E0B", flat: true },
    hue_vs_sat: { label: "H×S", color: "#EC4899", flat: true },
    hue_vs_luma: { label: "H×L", color: "#38BDF8", flat: true },
  };

  const emitLive = () => {
    cfg.enabled = true;
    callbacks.onLive?.(structuredClone(cfg));
  };
  const emitCommit = () => callbacks.onCommit?.(structuredClone(cfg));

  const tabsRow = el("div", { style: "display:flex;flex-wrap:wrap;gap:4px;margin-bottom:8px;align-items:center;" });
  const canvas = el("canvas", {
    width: 280,
    height: 184,
    style: "width:100%;height:184px;border-radius:6px;border:1px solid var(--border);background:var(--bg-well);cursor:crosshair;display:block;",
    "data-tip": "Color & Hue/Sat Curves::Click to add point · Drag to shape · Right-click point to remove",
  });

  function renderTabs() {
    tabsRow.innerHTML = "";
    for (const [k, m] of Object.entries(chMeta)) {
      const act = k === activeCh;
      tabsRow.appendChild(
        el("button", {
          type: "button",
          text: m.label,
          style: `height:26px;padding:0 7px;border-radius:5px;border:1px solid ${act ? m.color : "var(--border)"};background:${act ? "var(--bg-selected)" : "var(--bg-control)"};color:var(--text);font-size:12px;font-weight:600;cursor:pointer;`,
          onClick: () => {
            activeCh = k;
            renderTabs();
            draw();
          },
        })
      );
    }
    tabsRow.appendChild(
      el("button", {
        type: "button",
        text: "Reset",
        style: "margin-left:auto;height:26px;padding:0 8px;border-radius:5px;border:1px solid var(--border);background:var(--bg-control);color:var(--text-sec);font-size:12px;cursor:pointer;",
        onClick: () => {
          cfg[activeCh] = chMeta[activeCh].flat ? [{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }] : [{ x: 0, y: 0 }, { x: 1, y: 1 }];
          draw();
          emitLive();
          emitCommit();
        },
      })
    );
  }

  function draw() {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const pw = w - pad * 2;
    const ph = h - pad * 2;
    ctx.clearRect(0, 0, w, h);

    // Rainbow hue guide bar for Hue vs Hue/Sat/Luma tabs
    if (chMeta[activeCh].flat) {
      const rg = ctx.createLinearGradient(pad, 0, pad + pw, 0);
      rg.addColorStop(0, "rgba(239,68,68,0.22)");
      rg.addColorStop(0.17, "rgba(234,179,8,0.22)");
      rg.addColorStop(0.33, "rgba(34,197,94,0.22)");
      rg.addColorStop(0.5, "rgba(6,182,212,0.22)");
      rg.addColorStop(0.67, "rgba(59,130,246,0.22)");
      rg.addColorStop(0.83, "rgba(217,70,239,0.22)");
      rg.addColorStop(1, "rgba(239,68,68,0.22)");
      ctx.fillStyle = rg;
      ctx.fillRect(pad, pad, pw, ph);
    }

    // 4x4 grid
    ctx.strokeStyle = "rgba(160,165,178,0.18)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const gx = pad + (i / 4) * pw;
      const gy = pad + (i / 4) * ph;
      ctx.beginPath(); ctx.moveTo(gx, pad); ctx.lineTo(gx, pad + ph); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(pad, gy); ctx.lineTo(pad + pw, gy); ctx.stroke();
    }
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = "rgba(160,165,178,0.34)";
    ctx.beginPath();
    if (chMeta[activeCh].flat) {
      ctx.moveTo(pad, pad + ph * 0.5); ctx.lineTo(pad + pw, pad + ph * 0.5);
    } else {
      ctx.moveTo(pad, pad + ph); ctx.lineTo(pad + pw, pad);
    }
    ctx.stroke();
    ctx.restore();

    // Ghost inactive channels of same family
    for (const [k, m] of Object.entries(chMeta)) {
      if (m.flat !== chMeta[activeCh].flat) continue;
      const lut = buildCurveLut256(cfg[k]);
      ctx.save();
      ctx.strokeStyle = m.color;
      ctx.globalAlpha = k === activeCh ? 1.0 : 0.25;
      ctx.lineWidth = k === activeCh ? 2.2 : 1.2;
      ctx.beginPath();
      for (let i = 0; i < 256; i += 2) {
        const x = pad + (i / 255) * pw;
        const y = pad + (1 - lut[i] / 255) * ph;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Active control points
    const col = chMeta[activeCh].color;
    for (const pt of cfg[activeCh]) {
      const x = pad + pt.x * pw;
      const y = pad + (1 - pt.y) * ph;
      ctx.beginPath();
      ctx.arc(x, y, 5.2, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.strokeStyle = "#060608";
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }

  const toNorm = (e) => {
    const r = canvas.getBoundingClientRect();
    const sx = canvas.width / Math.max(1, r.width);
    const sy = canvas.height / Math.max(1, r.height);
    const px = (e.clientX - r.left) * sx;
    const py = (e.clientY - r.top) * sy;
    return {
      px,
      py,
      x: clamp((px - pad) / (canvas.width - pad * 2), 0, 1),
      y: clamp(1 - (py - pad) / (canvas.height - pad * 2), 0, 1),
    };
  };

  const hitPt = (px, py) => {
    const pw = canvas.width - pad * 2;
    const ph = canvas.height - pad * 2;
    return cfg[activeCh].findIndex((pt) => Math.hypot(px - (pad + pt.x * pw), py - (pad + (1 - pt.y) * ph)) <= 10);
  };

  canvas.addEventListener("pointerdown", (e) => {
    const m = toNorm(e);
    const hit = hitPt(m.px, m.py);
    if (e.button === 2 && hit > 0 && hit < cfg[activeCh].length - 1) {
      cfg[activeCh].splice(hit, 1);
      draw();
      emitLive();
      emitCommit();
      return;
    }
    if (hit >= 0) {
      dragIdx = hit;
      canvas.setPointerCapture(e.pointerId);
    } else if (e.button === 0) {
      const pt = { x: Math.round(m.x * 1000) / 1000, y: Math.round(m.y * 1000) / 1000 };
      cfg[activeCh].push(pt);
      cfg[activeCh].sort((a, b) => a.x - b.x);
      dragIdx = cfg[activeCh].indexOf(pt);
      canvas.setPointerCapture(e.pointerId);
      draw();
      emitLive();
    }
  });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("pointermove", (e) => {
    if (dragIdx < 0) return;
    const m = toNorm(e);
    const list = cfg[activeCh];
    const pt = list[dragIdx];
    if (!pt) return;
    if (dragIdx === 0) pt.x = 0;
    else if (dragIdx === list.length - 1) pt.x = 1;
    else pt.x = clamp(m.x, list[dragIdx - 1].x + 0.01, list[dragIdx + 1].x - 0.01);
    pt.y = Math.round(m.y * 1000) / 1000;
    draw();
    emitLive();
  });
  const endDrag = () => {
    if (dragIdx >= 0) {
      dragIdx = -1;
      emitCommit();
    }
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);

  container.appendChild(el("div", { class: "color-curves-ui" }, [tabsRow, canvas]));
  renderTabs();
  draw();
  return { destroy() {} };
}

// =============================================================================
// 4. Adobe .cube 3D & 1D LUT Parser + Fused Color Grading Pass
// =============================================================================

/** Parses an Adobe `.cube` 3D or 1D LUT file string into a fast typed lookup structure. */
export function parseCubeLut(cubeText) {
  const lines = String(cubeText || "").split(/\r?\n/);
  let title = "Untitled LUT";
  let kind = null;
  let size = 0;
  let domainMin = [0, 0, 0];
  let domainMax = [1, 1, 1];
  const values = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("TITLE")) {
      const m = line.match(/TITLE\s+"?([^"]+)"?/i);
      if (m) title = m[1].trim();
      continue;
    }
    if (line.startsWith("LUT_3D_SIZE")) {
      kind = "3d";
      size = parseInt(line.split(/\s+/)[1], 10) || 0;
      continue;
    }
    if (line.startsWith("LUT_1D_SIZE")) {
      kind = "1d";
      size = parseInt(line.split(/\s+/)[1], 10) || 0;
      continue;
    }
    if (line.startsWith("DOMAIN_MIN")) {
      const p = line.split(/\s+/).slice(1).map(Number);
      if (p.length >= 3 && p.every(Number.isFinite)) domainMin = [p[0], p[1], p[2]];
      continue;
    }
    if (line.startsWith("DOMAIN_MAX")) {
      const p = line.split(/\s+/).slice(1).map(Number);
      if (p.length >= 3 && p.every(Number.isFinite)) domainMax = [p[0], p[1], p[2]];
      continue;
    }
    const parts = line.split(/\s+/);
    if (parts.length >= 3) {
      const r = parseFloat(parts[0]);
      const g = parseFloat(parts[1]);
      const b = parseFloat(parts[2]);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        values.push(r, g, b);
      }
    }
  }

  if (!kind || size < 2) {
    throw new Error("Invalid .cube LUT: missing LUT_3D_SIZE or LUT_1D_SIZE");
  }
  const expected = kind === "3d" ? size * size * size * 3 : size * 3;
  if (values.length < expected) {
    throw new Error(`Incomplete .cube LUT: expected ${expected / 3} triples, found ${Math.floor(values.length / 3)}`);
  }

  return {
    title,
    kind,
    size,
    domainMin,
    domainMax,
    data: new Float32Array(values.slice(0, expected)),
  };
}

/** Samples a parsed `.cube` LUT with trilinear (3D) or linear (1D) interpolation. */
export function sampleCubeLut(lut, rIn, gIn, bIn) {
  const s = lut.size;
  const rn = clamp((rIn - lut.domainMin[0]) / Math.max(1e-5, lut.domainMax[0] - lut.domainMin[0]), 0, 1);
  const gn = clamp((gIn - lut.domainMin[1]) / Math.max(1e-5, lut.domainMax[1] - lut.domainMin[1]), 0, 1);
  const bn = clamp((bIn - lut.domainMin[2]) / Math.max(1e-5, lut.domainMax[2] - lut.domainMin[2]), 0, 1);
  const data = lut.data;

  if (lut.kind === "1d") {
    const sample1 = (v, ch) => {
      const pos = v * (s - 1);
      const i0 = Math.floor(pos);
      const i1 = Math.min(s - 1, i0 + 1);
      return lerp(data[i0 * 3 + ch], data[i1 * 3 + ch], pos - i0);
    };
    return [sample1(rn, 0), sample1(gn, 1), sample1(bn, 2)];
  }

  // Adobe .cube 3D layout: R varies fastest, then G, then B: idx = (b*s*s + g*s + r) * 3
  const rx = rn * (s - 1);
  const gx = gn * (s - 1);
  const bx = bn * (s - 1);
  const r0 = Math.floor(rx), r1 = Math.min(s - 1, r0 + 1), fr = rx - r0;
  const g0 = Math.floor(gx), g1 = Math.min(s - 1, g0 + 1), fg = gx - g0;
  const b0 = Math.floor(bx), b1 = Math.min(s - 1, b0 + 1), fb = bx - b0;

  const at = (ri, gi, bi, ch) => data[((bi * s + gi) * s + ri) * 3 + ch];
  const out = [0, 0, 0];
  for (let ch = 0; ch < 3; ch++) {
    const c000 = at(r0, g0, b0, ch);
    const c100 = at(r1, g0, b0, ch);
    const c010 = at(r0, g1, b0, ch);
    const c110 = at(r1, g1, b0, ch);
    const c001 = at(r0, g0, b1, ch);
    const c101 = at(r1, g0, b1, ch);
    const c011 = at(r0, g1, b1, ch);
    const c111 = at(r1, g1, b1, ch);
    const c00 = lerp(c000, c100, fr);
    const c10 = lerp(c010, c110, fr);
    const c01 = lerp(c001, c101, fr);
    const c11 = lerp(c011, c111, fr);
    out[ch] = lerp(lerp(c00, c10, fg), lerp(c01, c11, fg), fb);
  }
  return out;
}

/**
 * Single fused pixel grading pass: 4-Way Color Wheels + Color Curves + .cube LUT + basic grading.
 * No-ops immediately (zero CPU cost) when all grading controls are neutral.
 */
export function applyColorGradingToCanvas(ctx, w, h, opts = {}) {
  const wheels = opts.colorWheels?.enabled ? opts.colorWheels : null;
  const curves = opts.colorCurves?.enabled ? opts.colorCurves : null;
  const lut = opts.lut && (opts.lutStrength ?? 1) > 0.001 ? opts.lut : null;
  const lutStr = clamp(Number(opts.lutStrength ?? 1), 0, 1);

  if (!wheels && !curves && !lut) return;

  const lutL = curves ? buildCurveLut256(curves.luma) : null;
  const lutR = curves ? buildCurveLut256(curves.red) : null;
  const lutG = curves ? buildCurveLut256(curves.green) : null;
  const lutB = curves ? buildCurveLut256(curves.blue) : null;
  const hasFlat = (arr) => Array.isArray(arr) && arr.length >= 2 && arr.some((p) => Math.abs((p.y ?? 0.5) - 0.5) > 0.004);
  const lutHH = curves && hasFlat(curves.hue_vs_hue) ? buildCurveLut256(curves.hue_vs_hue) : null;
  const lutHS = curves && hasFlat(curves.hue_vs_sat) ? buildCurveLut256(curves.hue_vs_sat) : null;
  const lutHL = curves && hasFlat(curves.hue_vs_luma) ? buildCurveLut256(curves.hue_vs_luma) : null;

  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;

  const sh = wheels?.shadows || defaultColorWheelValue();
  const md = wheels?.midtones || defaultColorWheelValue();
  const hi = wheels?.highlights || defaultColorWheelValue();
  const gl = wheels?.global || defaultColorWheelValue();
  const temp = Number(wheels?.temperature || 0);
  const tint = Number(wheels?.tint || 0);

  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    let r = d[i] / 255;
    let g = d[i + 1] / 255;
    let b = d[i + 2] / 255;

    if (wheels) {
      // Temperature / Tint white balance
      r += temp * 0.14 + tint * 0.06;
      g -= tint * 0.1;
      b -= temp * 0.14 + tint * 0.06;

      // Lift (Shadows), Gamma (Midtones), Gain (Highlights), Global
      const liftR = (sh.r * 0.25 + sh.luma * 0.5);
      const liftG = (sh.g * 0.25 + sh.luma * 0.5);
      const liftB = (sh.b * 0.25 + sh.luma * 0.5);
      const gainR = 1 + hi.r * 0.45 + hi.luma * 0.6;
      const gainG = 1 + hi.g * 0.45 + hi.luma * 0.6;
      const gainB = 1 + hi.b * 0.45 + hi.luma * 0.6;
      const gamR = Math.pow(2, -(md.r * 0.5 + md.luma * 0.7));
      const gamG = Math.pow(2, -(md.g * 0.5 + md.luma * 0.7));
      const gamB = Math.pow(2, -(md.b * 0.5 + md.luma * 0.7));

      r = Math.pow(clamp(r * gainR + liftR * (1 - r) + gl.r * 0.22 + gl.luma * 0.4, 0, 1), gamR);
      g = Math.pow(clamp(g * gainG + liftG * (1 - g) + gl.g * 0.22 + gl.luma * 0.4, 0, 1), gamG);
      b = Math.pow(clamp(b * gainB + liftB * (1 - b) + gl.b * 0.22 + gl.luma * 0.4, 0, 1), gamB);

      const sat = clamp((gl.sat ?? 1) * (md.sat ?? 1), 0, 2.5);
      if (Math.abs(sat - 1) > 0.005) {
        const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = clamp(y + (r - y) * sat, 0, 1);
        g = clamp(y + (g - y) * sat, 0, 1);
        b = clamp(y + (b - y) * sat, 0, 1);
      }
    }

    if (curves) {
      r = lutR[lutL[Math.round(clamp(r, 0, 1) * 255)]] / 255;
      g = lutG[lutL[Math.round(clamp(g, 0, 1) * 255)]] / 255;
      b = lutB[lutL[Math.round(clamp(b, 0, 1) * 255)]] / 255;
      if (lutHH || lutHS || lutHL) {
        let [h, s, v] = rgbToHsv(r, g, b);
        if (s > 0.01) {
          const hi = Math.min(255, Math.max(0, Math.round(h * 255)));
          let nh = h, ns = s, nv = v;
          if (lutHH) nh = h + (lutHH[hi] / 255 - 0.5) * 0.5;
          if (lutHS) ns = clamp(s * ((lutHS[hi] / 255) * 2.0), 0, 1);
          if (lutHL) nv = clamp(v + (lutHL[hi] / 255 - 0.5) * 0.6, 0, 1);
          [r, g, b] = hsvToRgb(nh, ns, nv);
        }
      }
    }

    if (lut) {
      const [lr, lg, lb] = sampleCubeLut(lut, r, g, b);
      r = lerp(r, lr, lutStr);
      g = lerp(g, lg, lutStr);
      b = lerp(b, lb, lutStr);
    }

    d[i] = Math.round(clamp(r, 0, 1) * 255);
    d[i + 1] = Math.round(clamp(g, 0, 1) * 255);
    d[i + 2] = Math.round(clamp(b, 0, 1) * 255);
  }

  ctx.putImageData(img, 0, 0);
}

// =============================================================================
// 5. Live Video Scopes (Luma Waveform + RGB Parade)
// =============================================================================

let _scopeSampleCanvas = null;

/**
 * Renders live Luma Waveform (`mode: "waveform"`), RGB Parade (`mode: "parade"`),
 * or side-by-side (`mode: "both"`) onto `scopeCanvas` from `sourceCanvas`.
 */
export function renderVideoScopes(scopeCanvas, sourceCanvas, mode = "parade") {
  if (!scopeCanvas || !sourceCanvas || sourceCanvas.width === 0 || sourceCanvas.height === 0) return;
  const sw = 180;
  const sh = 102;
  if (!_scopeSampleCanvas) {
    _scopeSampleCanvas = document.createElement("canvas");
    _scopeSampleCanvas.width = sw;
    _scopeSampleCanvas.height = sh;
  }
  const sctx = _scopeSampleCanvas.getContext("2d", { willReadFrequently: true });
  sctx.drawImage(sourceCanvas, 0, 0, sw, sh);
  const srcData = sctx.getImageData(0, 0, sw, sh).data;

  const ctx = scopeCanvas.getContext("2d");
  const W = scopeCanvas.width;
  const H = scopeCanvas.height;
  ctx.fillStyle = "#060608";
  ctx.fillRect(0, 0, W, H);

  const padT = 10;
  const padB = 14;
  const padL = 26;
  const padR = 8;
  const plotW = Math.max(10, W - padL - padR);
  const plotH = Math.max(10, H - padT - padB);

  // Graticules (0, 25, 50, 75, 100 IRE)
  ctx.strokeStyle = "rgba(160,165,178,0.22)";
  ctx.fillStyle = "#A1A5B2";
  ctx.font = '10px "JetBrains Mono", monospace';
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (const ire of [0, 25, 50, 75, 100]) {
    const gy = padT + (1 - ire / 100) * plotH;
    ctx.beginPath();
    ctx.moveTo(padL, gy);
    ctx.lineTo(padL + plotW, gy);
    ctx.stroke();
    ctx.fillText(String(ire), padL - 4, gy);
  }

  const drawLumaWave = (x0, width) => {
    ctx.fillStyle = "rgba(198, 224, 255, 0.28)";
    for (let x = 0; x < sw; x++) {
      const px = x0 + (x / sw) * width;
      for (let y = 0; y < sh; y++) {
        const idx = (y * sw + x) * 4;
        const luma = (0.2126 * srcData[idx] + 0.7152 * srcData[idx + 1] + 0.0722 * srcData[idx + 2]) / 255;
        const py = padT + (1 - luma) * plotH;
        ctx.fillRect(px, py, 1.5, 1.5);
      }
    }
  };

  const drawParade = (x0, width) => {
    const third = width / 3;
    const cols = ["rgba(239,68,68,0.34)", "rgba(34,197,94,0.34)", "rgba(59,130,246,0.38)"];
    for (let ch = 0; ch < 3; ch++) {
      ctx.fillStyle = cols[ch];
      const baseX = x0 + ch * third;
      for (let x = 0; x < sw; x += 2) {
        const px = baseX + (x / sw) * (third - 4);
        for (let y = 0; y < sh; y++) {
          const val = srcData[(y * sw + x) * 4 + ch] / 255;
          const py = padT + (1 - val) * plotH;
          ctx.fillRect(px, py, 1.5, 1.5);
        }
      }
    }
  };

  const drawVectorscope = (x0, width) => {
    const cx = x0 + width * 0.5;
    const cy = padT + plotH * 0.5;
    const rad = Math.max(12, Math.min(width, plotH) * 0.46);

    // Circular graticule + crosshairs + skin-tone I-line
    ctx.save();
    ctx.strokeStyle = "rgba(160,165,178,0.28)";
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, rad * 0.5, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - rad, cy); ctx.lineTo(cx + rad, cy); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx, cy - rad); ctx.lineTo(cx, cy + rad); ctx.stroke();

    // Skin-tone I-line (~123° in Cb/Cr plane)
    ctx.strokeStyle = "rgba(245, 180, 120, 0.48)";
    const skinAng = -2.14;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(skinAng) * rad, cy + Math.sin(skinAng) * rad);
    ctx.stroke();

    // Broadcast color target markers (R, Mg, B, Cy, G, Yl)
    const targets = [
      ["R", -0.169, 0.5, "#EF4444"],
      ["Mg", 0.331, 0.419, "#EC4899"],
      ["B", 0.5, -0.081, "#3B82F6"],
      ["Cy", 0.169, -0.5, "#06B6D4"],
      ["G", -0.331, -0.419, "#22C55E"],
      ["Yl", -0.5, 0.081, "#EAB308"],
    ];
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const [lbl, cb, cr, col] of targets) {
      const tx = cx + cb * 1.5 * rad;
      const ty = cy - cr * 1.5 * rad;
      ctx.strokeStyle = col;
      ctx.strokeRect(tx - 4, ty - 4, 8, 8);
      ctx.fillStyle = col;
      ctx.fillText(lbl, tx, ty - 9);
    }

    // Plot Rec.709 Cb/Cr chroma cloud
    for (let y = 0; y < sh; y += 2) {
      for (let x = 0; x < sw; x += 2) {
        const idx = (y * sw + x) * 4;
        const r = srcData[idx] / 255;
        const g = srcData[idx + 1] / 255;
        const b = srcData[idx + 2] / 255;
        const cb = -0.1146 * r - 0.3854 * g + 0.5 * b;
        const cr = 0.5 * r - 0.4542 * g - 0.0458 * b;
        const px = cx + cb * 1.85 * rad;
        const py = cy - cr * 1.85 * rad;
        ctx.fillStyle = `rgba(${srcData[idx]},${srcData[idx + 1]},${srcData[idx + 2]},0.45)`;
        ctx.fillRect(px, py, 1.8, 1.8);
      }
    }
    ctx.restore();
  };

  if (mode === "waveform") {
    drawLumaWave(padL, plotW);
  } else if (mode === "vectorscope") {
    drawVectorscope(padL, plotW);
  } else if (mode === "both" || mode === "all") {
    const third = plotW * 0.31;
    drawLumaWave(padL, third);
    drawParade(padL + plotW * 0.34, third);
    drawVectorscope(padL + plotW * 0.68, third);
  } else {
    drawParade(padL, plotW);
  }
}

// =============================================================================
// 6. Ken Burns Start (Green) / End (Red) Box Math & Stage Renderer
// =============================================================================

export function defaultKenBurnsConfig() {
  return {
    enabled: false,
    start_rect: { x: 0.0, y: 0.0, w: 1.0, h: 1.0 },
    end_rect: { x: 0.15, y: 0.12, w: 0.7, h: 0.7 },
    easing: "smooth",
  };
}

export function swapKenBurnsBoxes(kb) {
  if (!kb) return defaultKenBurnsConfig();
  const s = kb.start_rect || kb.start || { x: 0, y: 0, w: 1, h: 1 };
  const e = kb.end_rect || kb.end || { x: 0.15, y: 0.12, w: 0.7, h: 0.7 };
  return {
    ...kb,
    start_rect: { ...e },
    end_rect: { ...s },
  };
}

export function evalKenBurnsRect(kb, rawProgress) {
  const s = kb?.start_rect || kb?.start || { x: 0, y: 0, w: 1, h: 1 };
  const e = kb?.end_rect || kb?.end || { x: 0.15, y: 0.12, w: 0.7, h: 0.7 };
  const u = evalCurve(kb?.easing || kb?.curve || "smooth", clamp(rawProgress, 0, 1));
  const w = clamp(lerp(s.w ?? 1, e.w ?? 1, u), 0.05, 1);
  const h = clamp(lerp(s.h ?? 1, e.h ?? 1, u), 0.05, 1);
  const x = clamp(lerp(s.x ?? 0, e.x ?? 0, u), 0, 1 - w);
  const y = clamp(lerp(s.y ?? 0, e.y ?? 0, u), 0, 1 - h);
  return { x, y, w, h, crop_l: x, crop_t: y, crop_r: 1 - (x + w), crop_b: 1 - (y + h) };
}

/** Draws interactive Ken Burns Start (green) & End (red) framing rectangles on stage. */
export function renderKenBurnsOverlay(ctx, w, h, kb, activeBox = null) {
  if (!kb || !kb.enabled) return;
  const start = kb.start_rect || kb.start || { x: 0, y: 0, w: 1, h: 1 };
  const end = kb.end_rect || kb.end || { x: 0.15, y: 0.12, w: 0.7, h: 0.7 };

  const drawBox = (rect, color, label, isActive) => {
    const x = rect.x * w;
    const y = rect.y * h;
    const bw = rect.w * w;
    const bh = rect.h * h;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = isActive ? 3 : 2;
    ctx.strokeRect(x, y, bw, bh);

    // Label pill
    ctx.fillStyle = color;
    ctx.fillRect(x, Math.max(0, y - 20), 58, 20);
    ctx.fillStyle = "#060608";
    ctx.font = '700 11px "Segoe UI", sans-serif';
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(label, x + 6, Math.max(10, y - 10));

    // Corner handles
    const hs = 8;
    ctx.fillStyle = "#FFFFFF";
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    for (const [hx, hy] of [[x, y], [x + bw, y], [x, y + bh], [x + bw, y + bh]]) {
      ctx.fillRect(hx - hs * 0.5, hy - hs * 0.5, hs, hs);
      ctx.strokeRect(hx - hs * 0.5, hy - hs * 0.5, hs, hs);
    }
    ctx.restore();
  };

  drawBox(start, "#22C55E", "START", activeBox === "start");
  drawBox(end, "#EF4444", "END", activeBox === "end");

  // Directional arrow from Start center to End center
  const scx = (start.x + start.w * 0.5) * w;
  const scy = (start.y + start.h * 0.5) * h;
  const ecx = (end.x + end.w * 0.5) * w;
  const ecy = (end.y + end.h * 0.5) * h;
  ctx.save();
  ctx.strokeStyle = "#F5F5F7";
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(scx, scy);
  ctx.lineTo(ecx, ecy);
  ctx.stroke();
  ctx.setLineDash([]);
  const ang = Math.atan2(ecy - scy, ecx - scx);
  ctx.fillStyle = "#EF4444";
  ctx.beginPath();
  ctx.moveTo(ecx, ecy);
  ctx.lineTo(ecx - Math.cos(ang - 0.45) * 12, ecy - Math.sin(ang - 0.45) * 12);
  ctx.lineTo(ecx - Math.cos(ang + 0.45) * 12, ecy - Math.sin(ang + 0.45) * 12);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function hitTestKenBurnsOverlay(nx, ny, kb, tol = 0.025) {
  if (!kb || !kb.enabled) return null;
  const checks = [
    { box: "end", r: kb.end_rect || kb.end },
    { box: "start", r: kb.start_rect || kb.start },
  ];
  for (const { box, r } of checks) {
    if (!r) continue;
    const corners = [
      { handle: "tl", x: r.x, y: r.y },
      { handle: "tr", x: r.x + r.w, y: r.y },
      { handle: "bl", x: r.x, y: r.y + r.h },
      { handle: "br", x: r.x + r.w, y: r.y + r.h },
    ];
    for (const c of corners) {
      if (Math.hypot(nx - c.x, ny - c.y) <= tol) return { box, handle: c.handle };
    }
    if (nx >= r.x && nx <= r.x + r.w && ny >= r.y && ny <= r.y + r.h) {
      return { box, handle: "move" };
    }
  }
  return null;
}

// =============================================================================
// 7. 4-Corner Perspective Pin Homography Math & Renderer (#8 CornerPinConfig)
// =============================================================================

export function defaultCornerPinConfig() {
  return {
    enabled: false,
    tl_x: 0, tl_y: 0,
    tr_x: 1, tr_y: 0,
    bl_x: 0, bl_y: 1,
    br_x: 1, br_y: 1,
  };
}

/**
 * Computes exact 3x3 projective homography matrix H mapping 4 source points -> 4 dest points.
 * Solves 8x8 linear system via Gaussian elimination with partial pivoting.
 */
export function computeHomography(srcPts, dstPts) {
  const A = [];
  const B = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = srcPts[i];
    const { x: u, y: v } = dstPts[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    B.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    B.push(v);
  }
  const n = 8;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(A[row][col]) > Math.abs(A[pivot][col])) pivot = row;
    }
    if (pivot !== col) {
      [A[col], A[pivot]] = [A[pivot], A[col]];
      [B[col], B[pivot]] = [B[pivot], B[col]];
    }
    const diag = A[col][col];
    if (Math.abs(diag) < 1e-10) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
    for (let row = col + 1; row < n; row++) {
      const f = A[row][col] / diag;
      for (let k = col; k < n; k++) A[row][k] -= f * A[col][k];
      B[row] -= f * B[col];
    }
  }
  const h = new Float64Array(9);
  h[8] = 1;
  for (let i = n - 1; i >= 0; i--) {
    let sum = B[i];
    for (let k = i + 1; k < n; k++) sum -= A[i][k] * h[k];
    h[i] = sum / A[i][i];
  }
  return Array.from(h);
}

export function projectPoint(H, x, y) {
  const denom = H[6] * x + H[7] * y + H[8];
  if (Math.abs(denom) < 1e-8) return { x, y };
  return {
    x: (H[0] * x + H[1] * y + H[2]) / denom,
    y: (H[3] * x + H[4] * y + H[5]) / denom,
  };
}

function drawTexturedTriangle(ctx, img, s0, s1, s2, d0, d1, d2) {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(d0.x, d0.y);
  ctx.lineTo(d1.x, d1.y);
  ctx.lineTo(d2.x, d2.y);
  ctx.closePath();
  ctx.clip();

  const det = s0.x * (s1.y - s2.y) - s1.x * (s0.y - s2.y) + s2.x * (s0.y - s1.y);
  if (Math.abs(det) > 1e-5) {
    const a = (d0.x * (s1.y - s2.y) - d1.x * (s0.y - s2.y) + d2.x * (s0.y - s1.y)) / det;
    const b = (d0.y * (s1.y - s2.y) - d1.y * (s0.y - s2.y) + d2.y * (s0.y - s1.y)) / det;
    const c = (s0.x * (d1.x - d2.x) - s1.x * (d0.x - d2.x) + s2.x * (d0.x - d1.x)) / det;
    const d = (s0.x * (d1.y - d2.y) - s1.x * (d0.y - d2.y) + s2.x * (d0.y - d1.y)) / det;
    const e = (s0.x * (s1.y * d2.x - s2.y * d1.x) - s1.x * (s0.y * d2.x - s2.y * d0.x) + s2.x * (s0.y * d1.x - s1.y * d0.x)) / det;
    const f = (s0.x * (s1.y * d2.y - s2.y * d1.y) - s1.x * (s0.y * d2.y - s2.y * d0.y) + s2.x * (s0.y * d1.y - s1.y * d0.y)) / det;
    ctx.transform(a, b, c, d, e, f);
    ctx.drawImage(img, 0, 0);
  }
  ctx.restore();
}

/**
 * Renders `srcCanvas` warped into any 4-corner perspective quad at 60fps
 * using projective homography subdivision mesh.
 */
export function renderCornerPinCanvas(ctx, srcCanvas, w, h, cornerPin, gridDivs = 10) {
  if (!cornerPin || !cornerPin.enabled) {
    ctx.drawImage(srcCanvas, 0, 0, w, h);
    return;
  }
  const sw = srcCanvas.width;
  const sh = srcCanvas.height;
  const srcPts = [
    { x: 0, y: 0 },
    { x: sw, y: 0 },
    { x: sw, y: sh },
    { x: 0, y: sh },
  ];
  const dstPts = [
    { x: (cornerPin.tl_x ?? 0) * w, y: (cornerPin.tl_y ?? 0) * h },
    { x: (cornerPin.tr_x ?? 1) * w, y: (cornerPin.tr_y ?? 0) * h },
    { x: (cornerPin.br_x ?? 1) * w, y: (cornerPin.br_y ?? 1) * h },
    { x: (cornerPin.bl_x ?? 0) * w, y: (cornerPin.bl_y ?? 1) * h },
  ];
  const H = computeHomography(srcPts, dstPts);

  const n = clamp(Math.round(gridDivs), 4, 24);
  const gridS = [];
  const gridD = [];
  for (let j = 0; j <= n; j++) {
    const rowS = [];
    const rowD = [];
    const sy = (j / n) * sh;
    for (let i = 0; i <= n; i++) {
      const sx = (i / n) * sw;
      rowS.push({ x: sx, y: sy });
      rowD.push(projectPoint(H, sx, sy));
    }
    gridS.push(rowS);
    gridD.push(rowD);
  }

  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      drawTexturedTriangle(ctx, srcCanvas, gridS[j][i], gridS[j][i + 1], gridS[j + 1][i + 1], gridD[j][i], gridD[j][i + 1], gridD[j + 1][i + 1]);
      drawTexturedTriangle(ctx, srcCanvas, gridS[j][i], gridS[j + 1][i + 1], gridS[j + 1][i], gridD[j][i], gridD[j + 1][i + 1], gridD[j + 1][i]);
    }
  }
}

export function renderCornerPinOverlay(ctx, w, h, pin, activeCorner = null) {
  if (!pin || !pin.enabled) return;
  const pts = [
    { key: "tl", x: (pin.tl_x ?? 0) * w, y: (pin.tl_y ?? 0) * h },
    { key: "tr", x: (pin.tr_x ?? 1) * w, y: (pin.tr_y ?? 0) * h },
    { key: "br", x: (pin.br_x ?? 1) * w, y: (pin.br_y ?? 1) * h },
    { key: "bl", x: (pin.bl_x ?? 0) * w, y: (pin.bl_y ?? 1) * h },
  ];
  ctx.save();
  ctx.strokeStyle = "#5BA4FF";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  ctx.lineTo(pts[1].x, pts[1].y);
  ctx.lineTo(pts[2].x, pts[2].y);
  ctx.lineTo(pts[3].x, pts[3].y);
  ctx.closePath();
  ctx.stroke();

  for (const p of pts) {
    const act = activeCorner === p.key;
    ctx.beginPath();
    ctx.arc(p.x, p.y, act ? 8 : 6.5, 0, Math.PI * 2);
    ctx.fillStyle = act ? "#5BA4FF" : "#FFFFFF";
    ctx.fill();
    ctx.strokeStyle = "#060608";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.restore();
}

export function hitTestCornerPin(nx, ny, pin, tol = 0.03) {
  if (!pin || !pin.enabled) return null;
  const pts = [
    { key: "tl", x: pin.tl_x ?? 0, y: pin.tl_y ?? 0 },
    { key: "tr", x: pin.tr_x ?? 1, y: pin.tr_y ?? 0 },
    { key: "br", x: pin.br_x ?? 1, y: pin.br_y ?? 1 },
    { key: "bl", x: pin.bl_x ?? 0, y: pin.bl_y ?? 1 },
  ];
  for (const p of pts) {
    if (Math.hypot(nx - p.x, ny - p.y) <= tol) return p.key;
  }
  return null;
}

// =============================================================================
// 8. Shape / Bézier Mask Engine & Stage Renderer (#8 ClipMaskConfig)
// =============================================================================

export function defaultMaskConfig(shape = "rect") {
  return {
    enabled: false,
    shape, // "rect" | "ellipse" | "bezier"
    x: 0.5,
    y: 0.5,
    w: 0.55,
    h: 0.55,
    rotation_deg: 0,
    feather: 0,
    invert: false,
    apply_to_fx_only: false,
    points: [
      { x: 0.25, y: 0.25, in_x: 0.25, in_y: 0.25, out_x: 0.25, out_y: 0.25 },
      { x: 0.75, y: 0.25, in_x: 0.75, in_y: 0.25, out_x: 0.75, out_y: 0.25 },
      { x: 0.75, y: 0.75, in_x: 0.75, in_y: 0.75, out_x: 0.75, out_y: 0.75 },
      { x: 0.25, y: 0.75, in_x: 0.25, in_y: 0.75, out_x: 0.25, out_y: 0.75 },
    ],
  };
}

/** Traces a rect, ellipse, or cubic Bézier polygon mask path onto `ctx`. */
export function traceMaskPath(ctx, w, h, mask) {
  const shape = mask?.shape || "rect";
  ctx.beginPath();
  if (shape === "bezier" && Array.isArray(mask.points) && mask.points.length >= 3) {
    const pts = mask.points;
    ctx.moveTo(pts[0].x * w, pts[0].y * h);
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      ctx.bezierCurveTo(
        (a.out_x ?? a.x) * w,
        (a.out_y ?? a.y) * h,
        (b.in_x ?? b.x) * w,
        (b.in_y ?? b.y) * h,
        b.x * w,
        b.y * h
      );
    }
    ctx.closePath();
    return;
  }

  const cx = (mask?.x ?? 0.5) * w;
  const cy = (mask?.y ?? 0.5) * h;
  const mw = Math.max(4, (mask?.w ?? 0.55) * w);
  const mh = Math.max(4, (mask?.h ?? 0.55) * h);
  const rot = ((Number(mask?.rotation_deg) || 0) * Math.PI) / 180;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  if (shape === "ellipse") {
    ctx.ellipse(0, 0, mw * 0.5, mh * 0.5, 0, 0, Math.PI * 2);
  } else {
    ctx.rect(-mw * 0.5, -mh * 0.5, mw, mh);
  }
  ctx.restore();
}

/**
 * Applies a positive/inverted feathered mask onto `fgCanvas` into `ctx`.
 * When `mask.apply_to_fx_only` is true and `bgCanvas` (unprocessed footage) is supplied,
 * draws `bgCanvas` outside the mask and `fgCanvas` inside the mask!
 */
export function applyMaskToCanvas(ctx, fgCanvas, w, h, mask, bgCanvas = null) {
  if (!mask || !mask.enabled) {
    ctx.drawImage(fgCanvas, 0, 0, w, h);
    return;
  }

  const scMask = ensureFxScratch("A", w, h);
  const mctx = scMask.getContext("2d");
  mctx.clearRect(0, 0, w, h);

  const featherPx = clamp(Number(mask.feather || 0) * (w / 1920), 0, 80);
  mctx.save();
  if (featherPx > 0.4) mctx.filter = `blur(${featherPx.toFixed(1)}px)`;
  if (mask.invert) {
    mctx.fillStyle = "#FFFFFF";
    mctx.fillRect(0, 0, w, h);
    mctx.globalCompositeOperation = "destination-out";
    traceMaskPath(mctx, w, h, mask);
    mctx.fill();
  } else {
    mctx.fillStyle = "#FFFFFF";
    traceMaskPath(mctx, w, h, mask);
    mctx.fill();
  }
  mctx.filter = "none";
  mctx.restore();

  const scComp = ensureFxScratch("B", w, h);
  const cctx = scComp.getContext("2d");
  cctx.clearRect(0, 0, w, h);
  cctx.drawImage(fgCanvas, 0, 0, w, h);
  cctx.globalCompositeOperation = "destination-in";
  cctx.drawImage(scMask, 0, 0, w, h);
  cctx.globalCompositeOperation = "source-over";

  ctx.save();
  if (mask.apply_to_fx_only && bgCanvas) {
    ctx.drawImage(bgCanvas, 0, 0, w, h);
  }
  ctx.drawImage(scComp, 0, 0, w, h);
  ctx.restore();
}

/** Draws interactive Shape / Bézier Mask outline, vertices, and Bézier tangent handles on stage. */
export function renderMaskOverlay(ctx, w, h, mask, selectedPtIdx = -1) {
  if (!mask || !mask.enabled) return;
  ctx.save();
  traceMaskPath(ctx, w, h, mask);
  ctx.strokeStyle = "#38BDF8";
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.stroke();
  ctx.setLineDash([]);

  if (mask.shape === "bezier" && Array.isArray(mask.points)) {
    mask.points.forEach((pt, i) => {
      const px = pt.x * w;
      const py = pt.y * h;
      const ix = (pt.in_x ?? pt.x) * w;
      const iy = (pt.in_y ?? pt.y) * h;
      const ox = (pt.out_x ?? pt.x) * w;
      const oy = (pt.out_y ?? pt.y) * h;

      if (Math.hypot(ix - px, iy - py) > 2 || Math.hypot(ox - px, oy - py) > 2) {
        ctx.strokeStyle = "rgba(56,189,248,0.65)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(ix, iy);
        ctx.lineTo(px, py);
        ctx.lineTo(ox, oy);
        ctx.stroke();
        ctx.fillStyle = "#38BDF8";
        ctx.beginPath(); ctx.arc(ix, iy, 4, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(ox, oy, 4, 0, Math.PI * 2); ctx.fill();
      }

      ctx.beginPath();
      ctx.arc(px, py, i === selectedPtIdx ? 7 : 5.5, 0, Math.PI * 2);
      ctx.fillStyle = i === selectedPtIdx ? "#38BDF8" : "#FFFFFF";
      ctx.fill();
      ctx.strokeStyle = "#060608";
      ctx.lineWidth = 1.8;
      ctx.stroke();
    });
  } else {
    const cx = (mask.x ?? 0.5) * w;
    const cy = (mask.y ?? 0.5) * h;
    ctx.beginPath();
    ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = "#38BDF8";
    ctx.fill();
    ctx.strokeStyle = "#060608";
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
  ctx.restore();
}

export function hitTestMaskOverlay(nx, ny, mask, tol = 0.025) {
  if (!mask || !mask.enabled) return null;
  if (mask.shape === "bezier" && Array.isArray(mask.points)) {
    for (let i = 0; i < mask.points.length; i++) {
      const pt = mask.points[i];
      if (Math.hypot(nx - pt.x, ny - pt.y) <= tol) return { kind: "point", index: i };
      if (Math.hypot(nx - (pt.in_x ?? pt.x), ny - (pt.in_y ?? pt.y)) <= tol) return { kind: "in", index: i };
      if (Math.hypot(nx - (pt.out_x ?? pt.x), ny - (pt.out_y ?? pt.y)) <= tol) return { kind: "out", index: i };
    }
    return null;
  }
  const mx = mask.x ?? 0.5;
  const my = mask.y ?? 0.5;
  if (Math.hypot(nx - mx, ny - my) <= tol * 1.5) return { kind: "center" };
  return null;
}
