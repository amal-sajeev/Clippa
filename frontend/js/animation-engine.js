/**
 * Animation engine for subtitle entry/exit transitions.
 * Provides easing functions and animation state computation
 * used by the subtitle renderer.
 */

export function computeTransitionState(transition, sub, currentMs) {
  const result = {
    opacity: 1, scale: 1, rotation: 0,
    translateX: 0, translateY: 0, blur: 0,
    clipProgress: 1,
  };
  if (!transition) return result;

  const elapsed = currentMs - sub.start_ms;
  const remaining = sub.end_ms - currentMs;

  if (transition.entry !== "none" && elapsed < transition.entry_duration) {
    const t = Math.max(0, Math.min(1, elapsed / transition.entry_duration));
    applyEntry(transition.entry, t, result);
  }

  if (transition.exit !== "none" && remaining < transition.exit_duration) {
    const t = Math.max(0, Math.min(1, 1 - remaining / transition.exit_duration));
    applyExit(transition.exit, t, result);
  }

  return result;
}

function applyEntry(type, rawT, r) {
  switch (type) {
    case "fade_in":
      r.opacity = easeOutCubic(rawT);
      break;
    case "slide_left":
      r.translateX = -600 * (1 - easeOutCubic(rawT));
      break;
    case "slide_right":
      r.translateX = 600 * (1 - easeOutCubic(rawT));
      break;
    case "slide_bottom":
      r.translateY = 400 * (1 - easeOutCubic(rawT));
      break;
    case "slide_top":
      r.translateY = -400 * (1 - easeOutCubic(rawT));
      break;
    case "scale_up":
      r.scale = easeOutBack(rawT);
      break;
    case "scale_down":
      r.scale = 2 - easeOutCubic(rawT);
      break;
    case "blur_in":
      r.blur = 20 * (1 - easeOutCubic(rawT));
      break;
    case "typewriter":
      r.clipProgress = easeLinear(rawT);
      break;
    case "bounce":
      r.translateY = 400 * (1 - elasticOut(rawT));
      break;
    case "drop":
      r.translateY = -400 * (1 - bounceOut(rawT));
      break;
    case "rotate_in":
      r.rotation = 90 * (1 - easeOutCubic(rawT));
      break;
  }
}

function applyExit(type, rawT, r) {
  switch (type) {
    case "fade_out":
      r.opacity = 1 - easeInCubic(rawT);
      break;
    case "slide_left":
      r.translateX = -600 * easeInCubic(rawT);
      break;
    case "slide_right":
      r.translateX = 600 * easeInCubic(rawT);
      break;
    case "slide_bottom":
      r.translateY = 400 * easeInCubic(rawT);
      break;
    case "slide_top":
      r.translateY = -400 * easeInCubic(rawT);
      break;
    case "scale_up":
      r.scale = 1 + easeInCubic(rawT);
      break;
    case "scale_down":
      r.scale = 1 - easeInCubic(rawT) * 0.9;
      break;
    case "blur_out":
      r.blur = 20 * easeInCubic(rawT);
      break;
    case "rotate_out":
      r.rotation = -90 * easeInCubic(rawT);
      break;
  }
}

function easeLinear(t) { return t; }
function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
function easeInCubic(t) { return t * t * t; }
function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}
function elasticOut(t) {
  if (t === 0 || t === 1) return t;
  return Math.pow(2, -10 * t) * Math.sin((t - 0.075) * (2 * Math.PI) / 0.3) + 1;
}
function bounceOut(t) {
  if (t < 1 / 2.75) return 7.5625 * t * t;
  if (t < 2 / 2.75) return 7.5625 * (t -= 1.5 / 2.75) * t + 0.75;
  if (t < 2.5 / 2.75) return 7.5625 * (t -= 2.25 / 2.75) * t + 0.9375;
  return 7.5625 * (t -= 2.625 / 2.75) * t + 0.984375;
}

export const easings = {
  linear: easeLinear,
  easeOutCubic,
  easeInCubic,
  easeOutBack,
  elasticOut,
  bounceOut,
};
