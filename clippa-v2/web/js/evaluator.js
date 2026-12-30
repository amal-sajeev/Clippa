// Phase 0 Unified Client Timeline Evaluator — 1:1 with Blood `compositor.blood`.
// Zero-dependency browser ES module for deterministic frame, time-map, overlap,
// parent-child track, compound clip, caption, and multi-track audio evaluation.

export const FADE_CURVES = [
  "linear",
  "fast",
  "slow",
  "smooth",
  "sharp",
  "equal_power_in",
  "equal_power_out",
];

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, u) {
  return a + (b - a) * u;
}

function easeOutCubic(t) {
  const u = 1 - t;
  return 1 - u * u * u;
}

function easeInCubic(t) {
  return t * t * t;
}

function easeOutBack(t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const u = t - 1;
  return 1 + c3 * u * u * u + c1 * u * u;
}

function elasticOut(t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return Math.pow(2, -10 * t) * Math.sin((t - 0.075) * (Math.PI * 2) / 0.3) + 1;
}

function bounceOut(t) {
  if (t < 1 / 2.75) return 7.5625 * t * t;
  if (t < 2 / 2.75) {
    const u = t - 1.5 / 2.75;
    return 7.5625 * u * u + 0.75;
  }
  if (t < 2.5 / 2.75) {
    const u = t - 2.25 / 2.75;
    return 7.5625 * u * u + 0.9375;
  }
  const u = t - 2.625 / 2.75;
  return 7.5625 * u * u + 0.984375;
}

/**
 * Evaluates a named curve at normalized progress `t` in [0, 1].
 * Supports: linear, fast, slow, smooth, sharp, hold, overshoot, bounce,
 * equal_power_in (sin(t * pi/2): 0 -> 1), equal_power_out (cos(t * pi/2): 1 -> 0).
 */
export function evalCurve(curveName, rawT) {
  const t = clamp(Number.isFinite(rawT) ? rawT : 0, 0, 1);
  switch (curveName) {
    case "hold":
      return t >= 1 ? 1 : 0;
    case "fast":
      return easeOutCubic(t);
    case "slow":
      return easeInCubic(t);
    case "smooth":
      return t * t * (3 - 2 * t);
    case "sharp":
      return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    case "overshoot":
      return easeOutBack(t);
    case "bounce":
      return bounceOut(t);
    case "equal_power_in":
      return Math.sin(t * Math.PI * 0.5);
    case "equal_power_out":
      return Math.cos(t * Math.PI * 0.5);
    case "linear":
    default:
      return t;
  }
}

/**
 * Exact analytical integral of `evalCurve(curveName, s)` from s = 0 to s = u in [0, 1].
 * Used for drift-free source-time integration over speed ramps and velocity curves.
 */
export function integrateCurveUnit(curveName, rawU) {
  const u = clamp(Number.isFinite(rawU) ? rawU : 0, 0, 1);
  switch (curveName) {
    case "hold":
      return 0;
    case "linear":
      return 0.5 * u * u;
    case "fast":
      // integral of 1 - (1 - s)^3 = u - 0.25 * (1 - (1 - u)^4)
      return u - 0.25 * (1 - Math.pow(1 - u, 4));
    case "slow":
      // integral of s^3 = 0.25 * u^4
      return 0.25 * u * u * u * u;
    case "smooth":
      // integral of 3s^2 - 2s^3 = u^3 - 0.5 * u^4
      return u * u * u - 0.5 * u * u * u * u;
    case "sharp":
      if (u <= 0.5) {
        return u * u * u * u;
      }
      return 0.0625 + (u - 0.5) - 0.0625 * (1 - Math.pow(2 - 2 * u, 4));
    case "equal_power_in":
      // integral of sin(s * pi/2) = (2/pi) * (1 - cos(u * pi/2))
      return (2 / Math.PI) * (1 - Math.cos(u * Math.PI * 0.5));
    case "equal_power_out":
      // integral of cos(s * pi/2) = (2/pi) * sin(u * pi/2)
      return (2 / Math.PI) * Math.sin(u * Math.PI * 0.5);
    default:
      return 0.5 * u * u;
  }
}

/**
 * Evaluates a clip fade-in or fade-out envelope multiplier in [0, 1].
 * For fade-out, `progress` runs 0 -> 1 from start of fade-out to clip end.
 */
export function evalFadeMultiplier(elapsedMs, remainingMs, fadeInMs, fadeOutMs, fadeInCurve, fadeOutCurve, isAudio = false) {
  let mult = 1;
  const fi = Number(fadeInMs) || 0;
  const fo = Number(fadeOutMs) || 0;
  const inCurve = fadeInCurve || (isAudio ? "equal_power_in" : "linear");
  const outCurve = fadeOutCurve || (isAudio ? "equal_power_out" : "linear");

  if (fi > 0 && elapsedMs < fi) {
    const t = clamp(elapsedMs / fi, 0, 1);
    mult *= evalCurve(inCurve === "equal_power" ? "equal_power_in" : inCurve, t);
  }
  if (fo > 0 && remainingMs < fo) {
    const progOut = clamp(1 - remainingMs / fo, 0, 1);
    if (outCurve === "equal_power_out" || outCurve === "equal_power") {
      mult *= Math.cos(progOut * Math.PI * 0.5);
    } else if (outCurve === "equal_power_in") {
      mult *= Math.sin((1 - progOut) * Math.PI * 0.5);
    } else {
      // Standard VEGAS fade-out curves operate on remaining fraction (1 -> 0)
      mult *= evalCurve(outCurve, 1 - progOut);
    }
  }
  return clamp(mult, 0, 1);
}

/**
 * Evaluates paired crossfade gains { outGain, inGain } across normalized overlap t in [0, 1].
 */
export function evalCrossfadePair(curveName, rawT, isAudio = false) {
  const t = clamp(Number.isFinite(rawT) ? rawT : 0, 0, 1);
  const c = curveName || (isAudio ? "equal_power" : "linear");
  if (c === "equal_power" || c === "equal_power_in" || c === "equal_power_out") {
    return {
      outGain: Math.cos(t * Math.PI * 0.5),
      inGain: Math.sin(t * Math.PI * 0.5),
    };
  }
  const u = evalCurve(c, t);
  return {
    outGain: clamp(1 - u, 0, 1),
    inGain: clamp(u, 0, 1),
  };
}

function readPointTime(pt) {
  if (pt == null) return 0;
  if (typeof pt.time_ms === "number") return pt.time_ms;
  if (typeof pt.t_ms === "number") return pt.t_ms;
  if (typeof pt.t === "number") return pt.t;
  return 0;
}

function readPointValue(pt, fallback = 0) {
  if (pt == null) return fallback;
  if (typeof pt.value === "number") return pt.value;
  if (typeof pt.rate === "number") return pt.rate;
  if (typeof pt.velocity === "number") return pt.velocity;
  if (typeof pt.db === "number") return pt.db;
  if (typeof pt.pan === "number") return pt.pan;
  if (typeof pt.v === "number") return pt.v;
  return fallback;
}

/**
 * Generic keyframe envelope evaluator for volume_points, pan_points, progress_points, etc.
 */
export function evalEnvelopePoints(points, localMs, defaultValue = 0) {
  if (!Array.isArray(points) || points.length === 0) return defaultValue;
  const sorted = [...points].sort((a, b) => readPointTime(a) - readPointTime(b));
  if (sorted.length === 1 || localMs <= readPointTime(sorted[0])) {
    return readPointValue(sorted[0], defaultValue);
  }
  const last = sorted[sorted.length - 1];
  if (localMs >= readPointTime(last)) {
    return readPointValue(last, defaultValue);
  }
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    const ta = readPointTime(a);
    const tb = readPointTime(b);
    if (localMs >= ta && localMs <= tb) {
      const span = tb - ta;
      if (span <= 0) return readPointValue(b, defaultValue);
      const u = evalCurve(a.curve || a.interp || "linear", (localMs - ta) / span);
      return lerp(readPointValue(a, defaultValue), readPointValue(b, defaultValue), u);
    }
  }
  return readPointValue(last, defaultValue);
}

/**
 * Normalizes a velocity point's rate value.
 * Supports rate in multiplier units (1.0 = normal, 0.0 = hold, -1.0 = reverse)
 * as well as legacy `velocity_pct` (100 = normal).
 */
function readVelocityRate(pt) {
  if (pt == null) return 1;
  if (typeof pt.rate === "number") return pt.rate;
  if (typeof pt.velocity_pct === "number") return pt.velocity_pct / 100;
  if (typeof pt.velocity === "number") return pt.velocity;
  if (typeof pt.value === "number") return pt.value;
  return 1;
}

/**
 * Integrates continuous `velocity_points` from clip-local 0 to `targetMs`.
 * Returns { deltaMs, instantRate }.
 */
function integrateVelocityPoints(points, targetMs) {
  const sorted = [...points].sort((a, b) => readPointTime(a) - readPointTime(b));
  if (sorted.length === 0) return { deltaMs: targetMs, instantRate: 1 };
  const tEnd = Math.max(0, targetMs);
  const t0 = Math.max(0, readPointTime(sorted[0]));
  const r0 = readVelocityRate(sorted[0]);

  if (tEnd <= t0) {
    return { deltaMs: r0 * tEnd, instantRate: r0 };
  }

  let acc = r0 * t0;
  let instantRate = r0;

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    const ta = Math.max(0, readPointTime(a));
    const tb = Math.max(ta, readPointTime(b));
    const ra = readVelocityRate(a);
    const rb = readVelocityRate(b);
    const curve = a.curve || a.interp || "smooth";
    const span = tb - ta;

    if (tEnd <= ta) break;
    if (span <= 0) {
      instantRate = rb;
      continue;
    }

    const u = clamp((tEnd - ta) / span, 0, 1);
    const curveIntegral = integrateCurveUnit(curve, u);
    acc += span * (ra * u + (rb - ra) * curveIntegral);

    if (tEnd <= tb) {
      instantRate = lerp(ra, rb, evalCurve(curve, u));
      return { deltaMs: acc, instantRate };
    }
    instantRate = rb;
  }

  const last = sorted[sorted.length - 1];
  const tLast = Math.max(0, readPointTime(last));
  const rLast = readVelocityRate(last);
  if (tEnd > tLast) {
    acc += rLast * (tEnd - tLast);
    instantRate = rLast;
  }
  return { deltaMs: acc, instantRate };
}

/**
 * Integrates piecewise `speed_segments` with smooth cubic speed transition ramps
 * from clip-local 0 to `targetMs`.
 *
 * Segment format (#8 schema):
 *   { start_ms, end_ms, rate, ramp_in_ms, ramp_out_ms, hold_source_ms: i64|null, label }
 * (also tolerates legacy `ramp_ms` / `transition_ms` / `freeze_source_ms`).
 *
 * Smooth cubic transition uses smoothstep(3s^2 - 2s^3) whose exact analytical integral
 * over [0, u] is u^3 - 0.5*u^4, ensuring 100% drift-free source-time evaluation.
 */
function integrateSpeedSegments(segments, targetMs, baseRate = 1) {
  const sorted = [...segments]
    .filter((s) => s != null)
    .sort((a, b) => (a.start_ms ?? 0) - (b.start_ms ?? 0));
  if (sorted.length === 0) {
    return { deltaMs: targetMs * baseRate, instantRate: baseRate, frozenSourceMs: null };
  }

  const tEnd = Math.max(0, targetMs);
  let acc = 0;
  let cursor = 0;
  let prevRate = baseRate;
  let instantRate = baseRate;

  for (let i = 0; i < sorted.length; i++) {
    const seg = sorted[i];
    const nextSeg = i + 1 < sorted.length ? sorted[i + 1] : null;
    const segStart = Math.max(cursor, Number(seg.start_ms) || 0);
    const segEnd = Math.max(segStart, Number(seg.end_ms) || segStart);
    const segRate = typeof seg.rate === "number" ? seg.rate : baseRate;
    const nextRate = nextSeg && typeof nextSeg.rate === "number" ? nextSeg.rate : baseRate;
    const rawRampIn = Math.max(0, Number(seg.ramp_in_ms ?? seg.ramp_ms ?? seg.transition_ms ?? 0));
    const rawRampOut = Math.max(0, Number(seg.ramp_out_ms ?? 0));
    const holdSrc = seg.hold_source_ms ?? seg.freeze_source_ms ?? null;

    // Gap before this segment runs at prevRate (or baseRate before first segment)
    if (segStart > cursor) {
      const gapRate = i === 0 ? baseRate : prevRate;
      const dt = Math.min(tEnd, segStart) - cursor;
      if (dt > 0) {
        acc += dt * gapRate;
        instantRate = gapRate;
      }
      if (tEnd <= segStart) {
        return { deltaMs: acc, instantRate, frozenSourceMs: null };
      }
      cursor = segStart;
    }

    const segSpan = segEnd - segStart;
    if (segSpan <= 0) {
      prevRate = segRate;
      continue;
    }

    // Explicit per-segment hold/freeze frame override
    if (holdSrc != null && Number.isFinite(Number(holdSrc)) && Number(holdSrc) >= 0 && tEnd >= segStart && tEnd <= segEnd) {
      return { deltaMs: acc, instantRate: 0, frozenSourceMs: Number(holdSrc) };
    }

    // Clamp ramp_in and ramp_out so they never overlap inside the segment
    let rampIn = Math.min(rawRampIn, segSpan);
    let rampOut = Math.min(rawRampOut, Math.max(0, segSpan - rampIn));
    if (rawRampIn + rawRampOut > segSpan && rawRampIn + rawRampOut > 0) {
      const scale = segSpan / (rawRampIn + rawRampOut);
      rampIn = rawRampIn * scale;
      rampOut = rawRampOut * scale;
    }

    const rampInEnd = segStart + rampIn;
    const rampOutStart = segEnd - rampOut;

    // 1. Ramp-in: prevRate -> segRate via smoothstep
    if (rampIn > 0 && tEnd > segStart) {
      const u = clamp((tEnd - segStart) / rampIn, 0, 1);
      const smoothInt = u * u * u - 0.5 * u * u * u * u;
      acc += rampIn * (prevRate * u + (segRate - prevRate) * smoothInt);
      if (tEnd <= rampInEnd) {
        instantRate = lerp(prevRate, segRate, u * u * (3 - 2 * u));
        return { deltaMs: acc, instantRate, frozenSourceMs: null };
      }
    }

    // 2. Steady middle at segRate
    if (tEnd > rampInEnd && rampOutStart > rampInEnd) {
      const dt = Math.min(tEnd, rampOutStart) - rampInEnd;
      acc += dt * segRate;
      instantRate = segRate;
      if (tEnd <= rampOutStart) {
        return { deltaMs: acc, instantRate, frozenSourceMs: null };
      }
    }

    // 3. Ramp-out: segRate -> nextRate via smoothstep
    if (rampOut > 0 && tEnd > rampOutStart) {
      const u = clamp((tEnd - rampOutStart) / rampOut, 0, 1);
      const smoothInt = u * u * u - 0.5 * u * u * u * u;
      acc += rampOut * (segRate * u + (nextRate - segRate) * smoothInt);
      if (tEnd <= segEnd) {
        instantRate = lerp(segRate, nextRate, u * u * (3 - 2 * u));
        return { deltaMs: acc, instantRate, frozenSourceMs: null };
      }
    }

    cursor = segEnd;
    prevRate = rampOut > 0 ? nextRate : segRate;
  }

  // Trailing time beyond last segment continues at last effective rate
  if (tEnd > cursor) {
    acc += (tEnd - cursor) * prevRate;
    instantRate = prevRate;
  }
  return { deltaMs: acc, instantRate, frozenSourceMs: null };
}

/**
 * Full time-map evaluation for a clip at clip-local `localMs` (`nowMs - clip.start_ms`).
 * Returns { sourceMs, instantRate, isFrozen, isReversed, clamped }.
 */
export function evalClipTimeMap(clip, localMs, assetDurationMs = null) {
  if (!clip) {
    return { sourceMs: Math.max(0, localMs || 0), instantRate: 1, isFrozen: false, isReversed: false, clamped: false };
  }

  // 1. Explicit freeze frame overrides entire clip to a held source timestamp
  if (clip.freeze_frame_ms != null && Number.isFinite(Number(clip.freeze_frame_ms)) && Number(clip.freeze_frame_ms) >= 0) {
    return {
      sourceMs: Math.max(0, Math.round(Number(clip.freeze_frame_ms))),
      instantRate: 0,
      isFrozen: true,
      isReversed: false,
      clamped: false,
    };
  }

  const clipDur = Math.max(1, (Number(clip.end_ms) || 0) - (Number(clip.start_ms) || 0));
  const tLocal = Math.max(0, Number.isFinite(localMs) ? localMs : 0);
  const baseRate = Number.isFinite(Number(clip.speed_rate)) && Number(clip.speed_rate) !== 0
    ? Number(clip.speed_rate)
    : 1.0;
  const srcIn = Math.max(0, Number(clip.source_in_ms) || 0);
  const hasVelocity = Array.isArray(clip.velocity_points) && clip.velocity_points.length > 0;
  const hasSegments = Array.isArray(clip.speed_segments) && clip.speed_segments.length > 0;

  let deltaMs = 0;
  let totalSpanMs = 0;
  let instantRate = baseRate;

  if (hasVelocity) {
    const res = integrateVelocityPoints(clip.velocity_points, tLocal);
    deltaMs = res.deltaMs;
    instantRate = res.instantRate;
    if (clip.reversed) {
      totalSpanMs = integrateVelocityPoints(clip.velocity_points, clipDur).deltaMs;
    }
  } else if (hasSegments) {
    const res = integrateSpeedSegments(clip.speed_segments, tLocal, baseRate);
    if (res.frozenSourceMs != null) {
      return {
        sourceMs: Math.max(0, Math.round(res.frozenSourceMs)),
        instantRate: 0,
        isFrozen: true,
        isReversed: false,
        clamped: false,
      };
    }
    deltaMs = res.deltaMs;
    instantRate = res.instantRate;
    if (clip.reversed) {
      totalSpanMs = integrateSpeedSegments(clip.speed_segments, clipDur, baseRate).deltaMs;
    }
  } else {
    deltaMs = tLocal * baseRate;
    instantRate = baseRate;
    if (clip.reversed) {
      totalSpanMs = clipDur * baseRate;
    }
  }

  let rawSourceMs;
  if (clip.reversed) {
    const explicitOut =
      clip.source_out_ms != null && Number(clip.source_out_ms) > srcIn
        ? Number(clip.source_out_ms)
        : srcIn + Math.abs(totalSpanMs);
    const maxOut = assetDurationMs && assetDurationMs > 0 ? Math.min(explicitOut, assetDurationMs) : explicitOut;
    rawSourceMs = maxOut - deltaMs;
    instantRate = -instantRate;
  } else {
    rawSourceMs = srcIn + deltaMs;
  }

  // Handle loop_extend wrapping across source range
  const hasAssetDur = Number.isFinite(assetDurationMs) && assetDurationMs > 0;
  let clamped = false;
  let finalMs = rawSourceMs;

  if (clip.loop_extend) {
    const loopEnd =
      clip.source_out_ms != null && Number(clip.source_out_ms) > srcIn
        ? Number(clip.source_out_ms)
        : hasAssetDur
          ? assetDurationMs
          : 0;
    const loopSpan = loopEnd > srcIn ? loopEnd - srcIn : hasAssetDur ? assetDurationMs : 0;
    if (loopSpan > 0) {
      const offset = rawSourceMs - srcIn;
      finalMs = srcIn + (((offset % loopSpan) + loopSpan) % loopSpan);
    }
  }

  if (finalMs < 0) {
    finalMs = 0;
    clamped = true;
  } else if (hasAssetDur && finalMs > assetDurationMs) {
    finalMs = assetDurationMs;
    clamped = true;
  }

  return {
    sourceMs: Math.round(finalMs),
    instantRate,
    isFrozen: Math.abs(instantRate) < 1e-4,
    isReversed: instantRate < -1e-4,
    clamped,
  };
}

/**
 * Computes exact source timestamp in ms for a clip at clip-local `localMs`.
 * Supports constant `speed_rate`, piecewise `speed_segments` with smooth cubic ramps,
 * continuous `velocity_points` (including 0% hold and negative reverse),
 * `reversed`, `loop_extend`, and `freeze_frame_ms`.
 */
export function evalClipSourceTime(clip, localMs, assetDurationMs = null) {
  return evalClipTimeMap(clip, localMs, assetDurationMs).sourceMs;
}

/**
 * Evaluates Track Motion keyframes (1:1 with Blood `evaluate_motion_at` & `motion.js`).
 */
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

export function evaluateMotionAt(cfg, tMs) {
  if (!cfg || !cfg.enabled || !Array.isArray(cfg.keyframes) || cfg.keyframes.length === 0) {
    return identityMotion();
  }
  const sorted = [...cfg.keyframes].sort((a, b) => (a.time_ms ?? 0) - (b.time_ms ?? 0));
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
    opacity: clamp(k.opacity ?? 1, 0, 1),
  });
  if (sorted.length === 1 || tMs <= (sorted[0].time_ms ?? 0)) return pick(sorted[0]);
  const last = sorted[sorted.length - 1];
  if (tMs >= (last.time_ms ?? 0)) return pick(last);
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    const ta = a.time_ms ?? 0;
    const tb = b.time_ms ?? 0;
    if (tMs >= ta && tMs <= tb) {
      const span = tb - ta;
      if (span <= 0) return pick(b);
      const u = evalCurve(a.interp || "smooth", (tMs - ta) / span);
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
        opacity: clamp(lerp(a.opacity ?? 1, b.opacity ?? 1, u), 0, 1),
      };
    }
  }
  return pick(last);
}

/**
 * Composes parent motion over child motion cleanly.
 */
export function composeMotions(parent, child) {
  return {
    x: parent.x + child.x,
    y: parent.y + child.y,
    scale_x: (parent.scale_x / 100) * (child.scale_x / 100) * 100,
    scale_y: (parent.scale_y / 100) * (child.scale_y / 100) * 100,
    rotation_deg: parent.rotation_deg + child.rotation_deg,
    skew_x_deg: parent.skew_x_deg + child.skew_x_deg,
    skew_y_deg: parent.skew_y_deg + child.skew_y_deg,
    anchor_x: parent.anchor_x + child.anchor_x,
    anchor_y: parent.anchor_y + child.anchor_y,
    opacity: clamp(parent.opacity * child.opacity, 0, 1),
  };
}

/**
 * Resolves the effective audition take of a clip without mutating the project.
 */
export function resolveClipTake(clip) {
  if (!clip || !Array.isArray(clip.audition_takes) || clip.audition_takes.length === 0) {
    return clip;
  }
  const idx = clamp(Math.floor(Number(clip.active_take) || 0), 0, clip.audition_takes.length - 1);
  const take = clip.audition_takes[idx];
  if (!take || typeof take !== "object") return clip;
  return {
    ...clip,
    asset_id: take.asset_id !== undefined && take.asset_id !== "" ? take.asset_id : clip.asset_id,
    source_in_ms: take.source_in_ms !== undefined ? take.source_in_ms : clip.source_in_ms,
    speed_rate: take.speed_rate !== undefined ? take.speed_rate : clip.speed_rate,
    gain_db: take.gain_db !== undefined ? take.gain_db : clip.gain_db,
    label: take.label !== undefined && take.label !== "" ? take.label : clip.label,
    fx_chain: take.fx_chain !== undefined ? take.fx_chain : clip.fx_chain,
    eq_bands: take.eq_bands !== undefined ? take.eq_bands : clip.eq_bands,
  };
}

/**
 * Detects all same-track clip overlap windows across the project and pairs them
 * with explicit descriptors in `project.overlaps` (or clean cross_dissolve defaults).
 */
export function detectOverlaps(project, opts = {}) {
  const { includeDisabled = false } = opts;
  const clips = Array.isArray(project?.clips) ? project.clips : [];
  const stored = Array.isArray(project?.overlaps) ? project.overlaps : [];
  const autoCrossfade = project?.prefs?.auto_crossfade !== false;

  const byTrack = new Map();
  for (const raw of clips) {
    if (!raw || raw.end_ms <= raw.start_ms) continue;
    if (!includeDisabled && raw.disabled) continue;
    const tid = raw.track_id || "";
    if (!byTrack.has(tid)) byTrack.set(tid, []);
    byTrack.get(tid).push(raw);
  }

  const results = [];
  for (const [trackId, list] of byTrack.entries()) {
    const sorted = [...list].sort((a, b) => (a.start_ms - b.start_ms) || String(a.id).localeCompare(String(b.id)));
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const a = sorted[i];
        const b = sorted[j];
        if (b.start_ms >= a.end_ms) break;
        const ovStart = Math.max(a.start_ms, b.start_ms);
        const ovEnd = Math.min(a.end_ms, b.end_ms);
        if (ovEnd <= ovStart) continue;

        // Determine outgoing vs incoming clip: earlier-starting clip is outgoing
        const outClip = a;
        const inClip = b;

        const desc = stored.find(
          (d) =>
            d &&
            d.track_id === trackId &&
            ((d.out_clip_id === outClip.id && d.in_clip_id === inClip.id) ||
              (d.out_clip_id === inClip.id && d.in_clip_id === outClip.id))
        );

        const isDefault = !desc;
        results.push({
          id: desc?.id || `ov_${trackId}_${outClip.id}_${inClip.id}`,
          track_id: trackId,
          out_clip_id: outClip.id,
          in_clip_id: inClip.id,
          start_ms: ovStart,
          end_ms: ovEnd,
          duration_ms: ovEnd - ovStart,
          kind: desc?.kind || (autoCrossfade ? "cross_dissolve" : "none"),
          preset: desc?.preset || "Default",
          video_curve: desc?.video_curve || "smooth",
          audio_curve: desc?.audio_curve || "equal_power",
          params: desc?.params ? { ...desc.params } : {},
          progress_points: Array.isArray(desc?.progress_points) ? desc.progress_points : [],
          is_default: isDefault,
          auto_crossfade: autoCrossfade,
        });
      }
    }
  }
  return results;
}

/**
 * Evaluates a transition's normalized progress in [0, 1], respecting
 * Transition Progress Envelope (`progress_points`) if present.
 */
export function evalOverlapProgress(overlap, rawT, durationMs = null) {
  const t = clamp(Number.isFinite(rawT) ? rawT : 0, 0, 1);
  const pts = overlap?.progress_points;
  if (Array.isArray(pts) && pts.length > 0) {
    const dur = durationMs || overlap?.duration_ms || 1;
    // Detect if points use normalized [0..1] times or ms times
    const maxTime = Math.max(...pts.map((p) => readPointTime(p)));
    const query = maxTime <= 1.001 ? t : t * dur;
    return clamp(evalEnvelopePoints(pts, query, t), 0, 1);
  }
  return clamp(evalCurve(overlap?.video_curve || overlap?.curve || "smooth", t), 0, 1);
}

/**
 * Walks parent-child track chain (with cycle guard) returning root-to-leaf array.
 */
function getTrackAncestry(trackMap, trackId) {
  const chain = [];
  const seen = new Set();
  let cur = trackMap.get(trackId);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    chain.push(cur);
    cur = cur.parent_track_id ? trackMap.get(cur.parent_track_id) : null;
  }
  chain.reverse(); // root parent first, child leaf last
  return chain;
}

function isRoleEnabled(role, disabledRoles) {
  if (!disabledRoles || disabledRoles.size === 0) return true;
  if (!role) return true;
  return !disabledRoles.has(String(role).toLowerCase());
}

/**
 * Evaluates track visibility (visual) and audibility (audio) respecting
 * solo, mute, visible, parent-child tracks, and disabled roles.
 */
function buildTrackStateMap(project, disabledRoles) {
  const tracks = Array.isArray(project?.tracks) ? project.tracks : [];
  const trackMap = new Map(tracks.map((t) => [t.id, t]));

  const anyVisualSolo = tracks.some((t) => t.kind !== "audio" && t.solo);
  const anyAudioSolo = tracks.some((t) => (t.kind === "audio" || t.kind === "video" || t.kind === "overlay") && t.solo);

  const stateMap = new Map();
  for (const tr of tracks) {
    const ancestry = getTrackAncestry(trackMap, tr.id);
    let visualActive = true;
    let audioActive = true;
    let combinedGainDb = 0;
    let combinedPan = 0;
    let combinedOpacity = 1;
    const inheritedFx = [];

    for (const node of ancestry) {
      if (node.visible === false) visualActive = false;
      if (node.muted === true) {
        visualActive = false;
        audioActive = false;
      }
      if (!isRoleEnabled(node.role, disabledRoles)) {
        visualActive = false;
        audioActive = false;
      }
      combinedGainDb += Number(node.gain_db) || 0;
      combinedPan += Number(node.pan) || 0;
      combinedOpacity *= clamp(node.opacity ?? 1, 0, 1);
      if (Array.isArray(node.fx_chain) && node.fx_chain.length > 0) {
        inheritedFx.push(...node.fx_chain.filter((f) => f && f.enabled !== false));
      }
    }

    if (anyVisualSolo && tr.kind !== "audio") {
      const soloInChain = ancestry.some((n) => n.solo);
      if (!soloInChain) visualActive = false;
    }
    if (anyAudioSolo) {
      const soloInChain = ancestry.some((n) => n.solo);
      if (!soloInChain) audioActive = false;
    }

    stateMap.set(tr.id, {
      track: tr,
      ancestry,
      visualActive,
      audioActive,
      combinedGainDb,
      combinedPan: clamp(combinedPan, -1, 1),
      combinedOpacity: clamp(combinedOpacity, 0, 1),
      inheritedFx,
    });
  }
  return { trackMap, stateMap };
}

/**
 * Resolves effective subtitle style (1:1 with `model.blood` & `preview.js`).
 */
export function resolveSubtitleStyle(project, sub) {
  let base = project?.default_style || {};
  if (sub?.style_override) {
    base = sub.style_override;
  } else if (sub?.speaker_id && Array.isArray(project?.speakers)) {
    const sp = project.speakers.find((s) => s.id === sub.speaker_id);
    if (sp?.style) base = sp.style;
  } else if (sub?.track_id && Array.isArray(project?.tracks)) {
    const tr = project.tracks.find((t) => t.id === sub.track_id);
    if (tr?.style) base = tr.style;
  }
  const st = typeof structuredClone === "function" ? structuredClone(base) : JSON.parse(JSON.stringify(base));
  if (sub?.scream_active) {
    st.uppercase = true;
    st.font_size = (st.font_size || 52) * 1.42;
    st.position = st.position || {};
    if ((st.position.vertical || "bottom") === "bottom" && (st.position.margin_vertical || 52) < 96) {
      st.position.margin_vertical = 96;
    }
    if (!st.rotation_deg) st.rotation_deg = -4.5;
    st.kinetic = {
      ...(st.kinetic || {}),
      shake_amp_x: Math.max(st.kinetic?.shake_amp_x || 0, 6.5),
      shake_amp_y: Math.max(st.kinetic?.shake_amp_y || 0, 5.5),
      shake_rot_deg: Math.max(st.kinetic?.shake_rot_deg || 0, 2.2),
      shake_freq_hz: st.kinetic?.shake_freq_hz || 28,
    };
    st.effects = {
      ...(st.effects || {}),
      directional_blur: Math.max(st.effects?.directional_blur || 0, 3.5),
    };
    st.transition = { ...(st.transition || {}) };
    if (!st.transition.entry || st.transition.entry === "none") {
      st.transition.entry = "scale_up";
      st.transition.entry_duration = 110;
    }
  }
  return st;
}

/**
 * Evaluates subtitle entry/exit transitions, corner fades with curves, and continuous kinetics
 * (1:1 mirror of `compositor.blood::compute_sub_anim_state`).
 */
export function computeSubAnimState(style, sub, nowMs) {
  const r = {
    opacity: 1,
    scale: 1,
    rotDeg: 0,
    dx: 0,
    dy: 0,
    blur: 0,
    revealChars: -1,
    karaokeProgress: -1,
  };
  const tr = style?.transition || {};
  const elapsed = nowMs - sub.start_ms;
  const rem = sub.end_ms - nowMs;
  const totalDur = Math.max(100, sub.end_ms - sub.start_ms);
  const textLen = [...(sub.text || "")].length;

  if (tr.entry && tr.entry !== "none" && tr.entry_duration > 0 && elapsed < tr.entry_duration) {
    const rawT = clamp(elapsed / tr.entry_duration, 0, 1);
    switch (tr.entry) {
      case "fade_in": r.opacity *= easeOutCubic(rawT); break;
      case "slide_left": r.dx -= 420 * (1 - easeOutCubic(rawT)); break;
      case "slide_right": r.dx += 420 * (1 - easeOutCubic(rawT)); break;
      case "slide_bottom": r.dy += 260 * (1 - easeOutCubic(rawT)); break;
      case "slide_top": r.dy -= 260 * (1 - easeOutCubic(rawT)); break;
      case "scale_up": r.scale *= easeOutBack(rawT); break;
      case "scale_down": r.scale *= 2 - easeOutCubic(rawT); break;
      case "blur_in": r.blur += 18 * (1 - easeOutCubic(rawT)); break;
      case "typewriter": r.revealChars = Math.max(0, Math.floor(textLen * rawT)); break;
      case "bounce": r.dy += 280 * (1 - elasticOut(rawT)); break;
      case "drop": r.dy -= 280 * (1 - bounceOut(rawT)); break;
      case "rotate_in": r.rotDeg += 90 * (1 - easeOutCubic(rawT)); break;
    }
  }

  if (tr.entry === "karaoke") {
    r.karaokeProgress = clamp(elapsed / totalDur, 0, 1);
  }

  if (tr.exit && tr.exit !== "none" && tr.exit_duration > 0 && rem < tr.exit_duration) {
    const rawT = clamp(1 - rem / tr.exit_duration, 0, 1);
    switch (tr.exit) {
      case "fade_out": r.opacity *= 1 - easeInCubic(rawT); break;
      case "slide_left": r.dx -= 420 * easeInCubic(rawT); break;
      case "slide_right": r.dx += 420 * easeInCubic(rawT); break;
      case "slide_bottom": r.dy += 260 * easeInCubic(rawT); break;
      case "slide_top": r.dy -= 260 * easeInCubic(rawT); break;
      case "scale_up": r.scale *= 1 + easeInCubic(rawT); break;
      case "scale_down": r.scale *= 1 - 0.9 * easeInCubic(rawT); break;
      case "blur_out": r.blur += 18 * easeInCubic(rawT); break;
      case "rotate_out": r.rotDeg -= 90 * easeInCubic(rawT); break;
    }
  }

  // VEGAS corner fade-in / fade-out with configurable fade curves
  r.opacity *= evalFadeMultiplier(
    elapsed,
    rem,
    sub.fade_in_ms || 0,
    sub.fade_out_ms || 0,
    sub.fade_in_curve || "fast",
    sub.fade_out_curve || "fast",
    false
  );

  // Continuous kinetic modifiers
  const k = style?.kinetic || {};
  const ts = nowMs / 1000;
  if ((k.shake_amp_x || 0) > 0.01 || (k.shake_amp_y || 0) > 0.01 || (k.shake_rot_deg || 0) > 0.01) {
    const ph = ts * (k.shake_freq_hz || 28) * Math.PI * 2;
    r.dx += Math.sin(ph * 1.13) * (k.shake_amp_x || 0);
    r.dy += Math.cos(ph * 1.47 + 0.7) * (k.shake_amp_y || 0);
    r.rotDeg += Math.sin(ph * 0.91 + 1.9) * (k.shake_rot_deg || 0);
  }
  if ((k.wobble_amp_deg || 0) > 0.01) {
    const ph = ts * (k.wobble_freq_hz || 3.5) * Math.PI * 2;
    r.rotDeg += Math.sin(ph) * k.wobble_amp_deg;
  }
  if ((k.pulse_amp || 0) > 0.001) {
    const ph = ts * (k.pulse_freq_hz || 2.5) * Math.PI * 2;
    r.scale *= 1 + Math.sin(ph) * k.pulse_amp;
  }
  if ((k.wave_amp_px || 0) > 0.01) {
    const ph = ts * 2.8 * Math.PI * 2;
    r.dy += Math.sin(ph) * k.wave_amp_px;
  }
  return r;
}

/**
 * Computes layer draw transform, crop, Ken Burns, PiP, fade curves, and Track Motion
 * (1:1 mirror of `compositor.blood::compute_layer_draw_spec`).
 */
export function computeLayerDrawSpec(clip, outW, outH, nowMs, trackAncestry = [], asset = null, speechLevel = 0, ignoreCornerFades = false) {
  const elapsed = nowMs - clip.start_ms;
  const dur = Math.max(1, clip.end_ms - clip.start_ms);
  const prog = clamp(elapsed / dur, 0, 1);
  const rem = clip.end_ms - nowMs;

  const timeMap = evalClipTimeMap(clip, elapsed, asset?.duration_ms ?? null);

  const effScale = Math.max(0.05, Number(clip.scale ?? 1));
  const offX = (Number(clip.pos_x) || 0) * (outW / 1920);
  const offY = (Number(clip.pos_y) || 0) * (outH / 1080);

  let dstX = 0;
  let dstY = 0;
  let dstW = outW;
  let dstH = outH;
  let effOpacity = clamp(clip.opacity ?? 1, 0, 1);

  let cl = Number(clip.crop_l) || 0;
  let cr = Number(clip.crop_r) || 0;
  let ct = Number(clip.crop_t) || 0;
  let cb = Number(clip.crop_b) || 0;

  // Custom Ken Burns Start/End boxes take precedence when enabled (#8 schema: start_rect, end_rect, easing)
  const kb = clip.ken_burns;
  const kbStart = kb?.start_rect || kb?.start;
  const kbEnd = kb?.end_rect || kb?.end;
  if (kb && kb.enabled && kbStart && kbEnd) {
    const u = evalCurve(kb.easing || kb.curve || "smooth", prog);
    const rx = lerp(kbStart.x ?? 0, kbEnd.x ?? 0, u);
    const ry = lerp(kbStart.y ?? 0, kbEnd.y ?? 0, u);
    const rw = clamp(lerp(kbStart.w ?? 1, kbEnd.w ?? 1, u), 0.05, 1);
    const rh = clamp(lerp(kbStart.h ?? 1, kbEnd.h ?? 1, u), 0.05, 1);
    cl = clamp(rx, 0, 1 - rw);
    ct = clamp(ry, 0, 1 - rh);
    cr = clamp(1 - (cl + rw), 0, 1);
    cb = clamp(1 - (ct + rh), 0, 1);
  } else {
    const zm = clip.zoom_mode || "none";
    if (zm === "avatar_punch" || zm === "punch_in" || zm === "ken_burns_in" || zm === "ken_burns_out" || zm === "three_beat_boom") {
      const zTarget = clamp(Number(clip.zoom_target_scale) || 2.25, 1.05, 4.0);
      let zCur = 1.0;
      if (zm === "avatar_punch" || zm === "punch_in") {
        zCur = zTarget;
      } else if (zm === "ken_burns_in") {
        zCur = lerp(1.0, zTarget, easeOutCubic(prog));
      } else if (zm === "ken_burns_out") {
        zCur = lerp(zTarget, 1.0, easeOutCubic(prog));
      } else {
        zCur = prog < 0.333 ? 1.35 : prog < 0.666 ? 1.75 : zTarget;
      }
      const fx = clamp(Number(clip.zoom_focus_x ?? 0.5), 0, 1);
      const fy = clamp(Number(clip.zoom_focus_y ?? 0.5), 0, 1);
      const winW = 1 / zCur;
      const winH = 1 / zCur;
      const x0 = clamp(fx - winW * 0.5, 0, 1 - winW);
      const y0 = clamp(fy - winH * 0.5, 0, 1 - winH);
      cl = x0;
      cr = 1 - (x0 + winW);
      ct = y0;
      cb = 1 - (y0 + winH);
    } else if (zm === "pip_tr") {
      dstW = outW * 0.30; dstH = outH * 0.30;
      dstX = outW - dstW - outW * 0.025; dstY = outH * 0.04;
    } else if (zm === "pip_br") {
      dstW = outW * 0.30; dstH = outH * 0.30;
      dstX = outW - dstW - outW * 0.025; dstY = outH - dstH - outH * 0.06;
    } else if (zm === "pip_tl") {
      dstW = outW * 0.30; dstH = outH * 0.30;
      dstX = outW * 0.025; dstY = outH * 0.04;
    } else if (zm === "pip_bl") {
      dstW = outW * 0.30; dstH = outH * 0.30;
      dstX = outW * 0.025; dstY = outH - dstH - outH * 0.06;
    } else if (zm === "avatar_bl") {
      dstW = outW * 0.28; dstH = outH * 0.56;
      dstX = outW * 0.02; dstY = outH - dstH;
    } else if (zm === "split_left") {
      dstX = 0; dstY = 0; dstW = outW * 0.5; dstH = outH;
      cl = 0.25; cr = 0.25;
    } else if (zm === "split_right") {
      dstX = outW * 0.5; dstY = 0; dstW = outW * 0.5; dstH = outH;
      cl = 0.25; cr = 0.25;
    }
  }

  // Center-pivot scale & drag offset
  const bCx = dstX + dstW * 0.5;
  const bCy = dstY + dstH * 0.5;
  dstW *= effScale;
  dstH *= effScale;
  dstX = bCx - dstW * 0.5 + offX;
  dstY = bCy - dstH * 0.5 + offY;

  // Reactive avatar bounce
  if (clip.kind === "avatar") {
    const bounce = speechLevel * (Number(clip.reactive_bounce_px) || 14) * (outH / 1080);
    const talkS = 1 + speechLevel * ((Number(clip.reactive_talk_scale) || 1.05) - 1);
    dstY -= bounce;
    const cx = dstX + dstW * 0.5;
    const cy = dstY + dstH;
    dstW *= talkS;
    dstH *= talkS;
    dstX = cx - dstW * 0.5;
    dstY = cy - dstH;
    if (clip.reactive_dim_silent !== false && speechLevel < 0.12) {
      effOpacity *= 0.72;
    }
  }

  // Legacy per-clip camera shake
  if ((Number(clip.camera_shake) || 0) > 0.1) {
    const ts = nowMs / 1000;
    const amp = Number(clip.camera_shake) * (outW / 1920);
    dstX += Math.sin(ts * 97) * amp;
    dstY += Math.cos(ts * 121) * amp;
  }

  // Single-clip Fade-In / Fade-Out Transitions (VEGAS corner transition drops)
  let fadeTransitionIn = null;
  let fadeTransitionOut = null;
  const fiMs = Number(clip.fade_in_ms) || 0;
  const foMs = Number(clip.fade_out_ms) || 0;

  if (!ignoreCornerFades) {
    const hasCustomIn = clip.fade_in_transition && clip.fade_in_transition.kind && clip.fade_in_transition.kind !== "none";
    const hasCustomOut = clip.fade_out_transition && clip.fade_out_transition.kind && clip.fade_out_transition.kind !== "none";

    if (hasCustomIn && fiMs > 0 && elapsed < fiMs) {
      const rawT = clamp(elapsed / fiMs, 0, 1);
      fadeTransitionIn = {
        ...clip.fade_in_transition,
        rawProgress: rawT,
        progress: evalOverlapProgress(clip.fade_in_transition, rawT, fiMs),
        durationMs: fiMs,
      };
    } else if (fiMs > 25 && elapsed < fiMs) {
      effOpacity *= evalFadeMultiplier(elapsed, dur, fiMs, 0, clip.fade_in_curve || "linear", "linear", false);
    } else if (clip.transition_in === "crossfade" && clip.transition_in_ms > 0 && elapsed < clip.transition_in_ms) {
      effOpacity *= clamp(elapsed / clip.transition_in_ms, 0, 1);
    }

    if (hasCustomOut && foMs > 0 && rem < foMs) {
      const rawT = clamp(1 - rem / foMs, 0, 1);
      fadeTransitionOut = {
        ...clip.fade_out_transition,
        rawProgress: rawT,
        progress: evalOverlapProgress(clip.fade_out_transition, rawT, foMs),
        durationMs: foMs,
      };
    } else if (foMs > 25 && rem < foMs) {
      effOpacity *= evalFadeMultiplier(dur, rem, 0, foMs, "linear", clip.fade_out_curve || "linear", false);
    } else if (clip.transition_out === "crossfade" && clip.transition_out_ms > 0 && rem < clip.transition_out_ms) {
      effOpacity *= clamp(rem / clip.transition_out_ms, 0, 1);
    }
  }

  // Legacy whip_zoom entry transition
  if (clip.transition_in === "whip_zoom" && clip.transition_in_ms > 0 && elapsed < clip.transition_in_ms) {
    const wt = easeOutCubic(clamp(elapsed / clip.transition_in_ms, 0, 1));
    const zs = 1 + (1 - wt) * 0.55;
    const cx = dstX + dstW * 0.5;
    const cy = dstY + dstH * 0.5;
    dstW *= zs;
    dstH *= zs;
    dstX = cx - dstW * 0.5;
    dstY = cy - dstH * 0.5;
  }

  let rotDeg = Number(clip.rotation_deg) || 0;
  let skewXDeg = 0;
  let skewYDeg = 0;
  let anchorX = 0;
  let anchorY = 0;

  // Apply clip-level motion (if present) + Track Motion from child up through parent tracks
  let combinedMotion = identityMotion();
  if (clip.motion?.enabled) {
    combinedMotion = composeMotions(combinedMotion, evaluateMotionAt(clip.motion, elapsed));
  }
  for (const trNode of trackAncestry) {
    if (trNode?.motion?.enabled) {
      combinedMotion = composeMotions(combinedMotion, evaluateMotionAt(trNode.motion, nowMs));
    }
  }

  const mSx = Math.max(0.05, combinedMotion.scale_x / 100);
  const mSy = Math.max(0.05, combinedMotion.scale_y / 100);
  const axPx = combinedMotion.anchor_x * (outW / 1920);
  const ayPx = combinedMotion.anchor_y * (outH / 1080);
  const mCx = dstX + dstW * 0.5 + axPx;
  const mCy = dstY + dstH * 0.5 + ayPx;
  const nw = dstW * mSx;
  const nh = dstH * mSy;
  dstX = mCx - nw * 0.5 + combinedMotion.x * (outW / 1920) - axPx;
  dstY = mCy - nh * 0.5 + combinedMotion.y * (outH / 1080) - ayPx;
  dstW = nw;
  dstH = nh;
  rotDeg += combinedMotion.rotation_deg;
  skewXDeg += combinedMotion.skew_x_deg;
  skewYDeg += combinedMotion.skew_y_deg;
  anchorX = axPx;
  anchorY = ayPx;
  effOpacity = clamp(effOpacity * combinedMotion.opacity, 0, 1);
  if (Array.isArray(clip.opacity_points) && clip.opacity_points.length > 0) {
    effOpacity = clamp(effOpacity * clamp(evalEnvelopePoints(clip.opacity_points, elapsed, 1), 0, 1), 0, 1);
  }

  return {
    clipId: clip.id,
    trackId: clip.track_id,
    kind: clip.kind || "video",
    assetId: clip.asset_id || null,
    asset,
    path: asset?.path || "",
    url: clip.asset_id ? `/media/${encodeURIComponent(clip.asset_id)}` : "",
    isImage: asset?.kind === "image",
    sourceTimeMs: timeMap.sourceMs,
    instantRate: timeMap.instantRate,
    isFrozen: timeMap.isFrozen,
    isReversed: timeMap.isReversed,
    localMs: elapsed,
    durationMs: dur,
    progress: prog,
    dstX,
    dstY,
    dstW,
    dstH,
    cropL: clamp(cl, 0, 0.95),
    cropR: clamp(cr, 0, 0.95),
    cropT: clamp(ct, 0, 0.95),
    cropB: clamp(cb, 0, 0.95),
    rotationDeg: rotDeg,
    skewXDeg,
    skewYDeg,
    anchorX,
    anchorY,
    opacity: clamp(effOpacity, 0, 1),
    cornerRadius: (Number(clip.corner_radius) || 0) * (outH / 1080),
    borderWidth: (Number(clip.border_width) || 0) * (outH / 1080),
    borderColor: clip.border_color || "#FFFFFF",
    blendMode: clip.blend_mode || "normal",
    chromaKeyMode: clip.chroma_key_mode || "none",
    chromaTolerance: Number(clip.chroma_tolerance ?? 0.22),
    grading: {
      saturation: Number(clip.saturation ?? 1),
      contrast: Number(clip.contrast ?? 1),
      brightness: Number(clip.brightness ?? 0),
      tintColor: clip.tint_color || "#FF1A1A",
      tintStrength: Number(clip.tint_strength ?? 0),
      invertCursed: Boolean(clip.invert_cursed),
      pixelate: Number(clip.pixelate ?? 0),
    },
    colorWheels: clip.color_wheels || null,
    colorCurves: clip.color_curves || null,
    lutPath: clip.lut_path || "",
    lutStrength: Number(clip.lut_strength ?? 1),
    fxChain: Array.isArray(clip.fx_chain) ? clip.fx_chain.filter((f) => f && f.enabled !== false) : [],
    mask: clip.mask || null,
    cornerPin: clip.corner_pin || null,
    kenBurns: clip.ken_burns || null,
    resampleMode: clip.resample_mode || "off",
    motionBlurShutter: Number(clip.motion_blur_shutter) || 0,
    motionVelX: 0,
    motionVelY: 0,
    fadeTransitionIn,
    fadeTransitionOut,
    inOverlapId: null,
    clip,
  };
}

function dbToLinear(db) {
  if (!Number.isFinite(db)) return 1;
  if (db <= -96) return 0;
  return Math.pow(10, db / 20);
}

function inferBusId(track) {
  if (track?.bus_id) return track.bus_id;
  const role = String(track?.role || "").toLowerCase();
  if (role === "music" || role === "bgm") return "music";
  if (role === "game" || role === "gameplay") return "game";
  if (role === "sfx" || role === "effects") return "sfx";
  return "dialogue";
}

/**
 * Unified Phase 0 deterministic project frame evaluator.
 *
 * Returns:
 *   {
 *     timeMs,
 *     width,
 *     height,
 *     videoLayers,     // Ordered back-to-front visual layers (excluding clips consumed into `transitions`)
 *     transitions,     // Active overlap transition pairs { id, overlap, outLayer, inLayer, rawProgress, progress, audioOutGain, audioInGain }
 *     adjustmentFx,    // Active adjustment FX clips & aggregated legacy post-FX state
 *     captions,        // Active evaluated caption draw objects with resolved styles, motion & fade curves
 *     audioInstances,  // All active audio mix instances (embedded video audio + music/voice/SFX)
 *     activeOverlaps,  // Raw overlap descriptors active at `nowMs`
 *   }
 */
export function evaluateProjectFrame(project, nowMs, opts = {}) {
  const safeNow = Math.max(0, Number.isFinite(nowMs) ? nowMs : 0);
  const outW = Number(opts.width || project?.canvas_width || 1920);
  const outH = Number(opts.height || project?.canvas_height || 1080);
  const speechLevel = Number(opts.speechLevel || 0);
  const depth = Number(opts._depth || 0);

  if (!project || depth > 4) {
    return {
      timeMs: safeNow,
      width: outW,
      height: outH,
      videoLayers: [],
      transitions: [],
      adjustmentFx: [],
      captions: [],
      audioInstances: [],
      activeOverlaps: [],
    };
  }

  const disabledRoles = new Set(
    [
      ...(project.prefs?.disabled_roles || []),
      ...(project.disabled_roles || []),
      ...(opts.disabledRoles || []),
    ].map((r) => String(r).toLowerCase())
  );
  const useProxies = Boolean(project.prefs?.use_proxies);
  const assets = Array.isArray(project.assets) ? project.assets : [];
  const assetMap = new Map(assets.map((a) => [a.id, a]));
  const tracks = Array.isArray(project.tracks) ? project.tracks : [];
  const trackOrder = new Map(tracks.map((t, idx) => [t.id, idx]));
  const { stateMap } = buildTrackStateMap(project, disabledRoles);
  const compounds = Array.isArray(project.compounds) ? project.compounds : [];
  const compoundMap = new Map(compounds.map((c) => [c.id, c]));

  const allOverlaps = detectOverlaps(project, { includeDisabled: false });
  const activeOverlaps = allOverlaps.filter((ov) => safeNow >= ov.start_ms && safeNow < ov.end_ms);

  // Map clipId -> active visual overlap & active audio overlap
  const visualOverlapByClip = new Map();
  const audioOverlapGainByClip = new Map();
  for (const ov of activeOverlaps) {
    const tState = stateMap.get(ov.track_id);
    const tKind = tState?.track?.kind || "video";
    const rawT = clamp((safeNow - ov.start_ms) / Math.max(1, ov.duration_ms), 0, 1);

    // Audio crossfade gain (applies to audio tracks AND video tracks with embedded audio)
    if (ov.kind !== "none" || ov.auto_crossfade) {
      const pair = evalCrossfadePair(ov.audio_curve || "equal_power", rawT, true);
      audioOverlapGainByClip.set(ov.out_clip_id, (audioOverlapGainByClip.get(ov.out_clip_id) ?? 1) * pair.outGain);
      audioOverlapGainByClip.set(ov.in_clip_id, (audioOverlapGainByClip.get(ov.in_clip_id) ?? 1) * pair.inGain);
    }

    if ((tKind === "video" || tKind === "overlay") && ov.kind && ov.kind !== "none") {
      visualOverlapByClip.set(ov.out_clip_id, { ov, role: "out", rawT });
      visualOverlapByClip.set(ov.in_clip_id, { ov, role: "in", rawT });
    }
  }

  const rawClips = Array.isArray(project.clips) ? project.clips : [];
  const activeClips = [];
  for (const c of rawClips) {
    if (!c || c.disabled) continue;
    if (safeNow < c.start_ms || safeNow >= c.end_ms) continue;
    activeClips.push(resolveClipTake(c));
  }

  // 1. Adjustment FX clips
  const adjustmentFx = [];
  for (const clip of activeClips) {
    const tState = stateMap.get(clip.track_id);
    const tKind = tState?.track?.kind || clip.kind || "video";
    if (tKind !== "fx" && clip.kind !== "fx") continue;
    if (tState && !tState.visualActive) continue;

    const elapsed = safeNow - clip.start_ms;
    const rem = clip.end_ms - safeNow;
    const dur = Math.max(1, clip.end_ms - clip.start_ms);
    const fadeMult = evalFadeMultiplier(
      elapsed,
      rem,
      clip.fade_in_ms || 0,
      clip.fade_out_ms || 0,
      clip.fade_in_curve || "linear",
      clip.fade_out_curve || "linear",
      false
    );
    const strength = clamp((clip.opacity ?? 1) * fadeMult, 0, 1);

    let fadeBlack = 0;
    let fadeWhite = 0;
    let tvStatic = 0;
    if (clip.transition_in === "tv_static") tvStatic = 0.85 * strength;
    if (clip.transition_in === "dip_black" && clip.transition_in_ms > 0 && elapsed < clip.transition_in_ms) {
      fadeBlack = Math.max(fadeBlack, clamp(elapsed / clip.transition_in_ms, 0, 1));
    }
    if (clip.transition_out === "dip_black" && clip.transition_out_ms > 0 && rem < clip.transition_out_ms) {
      fadeBlack = Math.max(fadeBlack, clamp(rem / clip.transition_out_ms, 0, 1));
    }
    if (clip.transition_in === "dip_white" && dur > 0) {
      const half = dur * 0.5;
      fadeWhite = clamp(1 - Math.abs(elapsed - half) / half, 0, 1);
    }

    adjustmentFx.push({
      clipId: clip.id,
      trackId: clip.track_id,
      strength,
      saturation: Number(clip.saturation ?? 1),
      contrast: Number(clip.contrast ?? 1),
      brightness: Number(clip.brightness ?? 0),
      tintColor: clip.tint_color || "#FF1A1A",
      tintStrength: Number(clip.tint_strength ?? 0) * strength,
      invertCursed: Boolean(clip.invert_cursed),
      vignetteMode: clip.vignette_mode || "none",
      vignetteStrength: Number(clip.vignette_strength ?? 0) * strength,
      fadeBlack,
      fadeWhite,
      tvStatic,
      fxChain: [
        ...(tState?.inheritedFx || []),
        ...(Array.isArray(clip.fx_chain) ? clip.fx_chain.filter((f) => f && f.enabled !== false) : []),
      ],
      colorWheels: clip.color_wheels || null,
      colorCurves: clip.color_curves || null,
      lutPath: clip.lut_path || "",
      lutStrength: Number(clip.lut_strength ?? 1) * strength,
      mask: clip.mask || null,
      clip,
    });
  }

  // 2. Visual Layers (Video base tracks first, then Overlay / PiP / Avatar / Compound tracks)
  const rawVideoLayers = [];
  const rawOverlayLayers = [];
  const audioInstances = [];

  for (const clip of activeClips) {
    const tState = stateMap.get(clip.track_id);
    const tKind = tState?.track?.kind || clip.kind || "video";

    // Handle nested Compound Clips recursively
    if ((clip.kind === "compound" || clip.compound_id) && compoundMap.has(clip.compound_id || clip.asset_id)) {
      const comp = compoundMap.get(clip.compound_id || clip.asset_id);
      const compTimeMs = evalClipSourceTime(clip, safeNow - clip.start_ms, comp.duration_ms ?? null);
      const nestedProj = {
        ...project,
        tracks: comp.tracks || project.tracks,
        clips: comp.clips || [],
        subtitles: comp.subtitles || [],
        overlaps: comp.overlaps || [],
      };
      const nestedFrame = evaluateProjectFrame(nestedProj, compTimeMs, {
        ...opts,
        width: outW,
        height: outH,
        _depth: depth + 1,
      });
      const parentSpec = computeLayerDrawSpec(clip, outW, outH, safeNow, tState?.ancestry || [], null, speechLevel);

      if (!tState || tState.visualActive) {
        const trackOp = tState ? tState.combinedOpacity : 1;
        for (const nl of nestedFrame.videoLayers) {
          const composed = {
            ...nl,
            opacity: clamp(nl.opacity * parentSpec.opacity * trackOp, 0, 1),
            rotationDeg: nl.rotationDeg + parentSpec.rotationDeg,
            fxChain: [...(nl.fxChain || []), ...(tState?.inheritedFx || []), ...(parentSpec.fxChain || [])],
            compoundClipId: clip.id,
          };
          if (tKind === "overlay") rawOverlayLayers.push(composed);
          else rawVideoLayers.push(composed);
        }
      }
      if (!tState || tState.audioActive) {
        const compGainLin = dbToLinear((Number(clip.gain_db) || 0) + (tState?.combinedGainDb || 0));
        for (const na of nestedFrame.audioInstances) {
          audioInstances.push({
            ...na,
            linearGain: na.linearGain * compGainLin,
            compoundClipId: clip.id,
          });
        }
      }
      continue;
    }

    // Visual clip processing (video / overlay / avatar / image)
    if (tKind === "video" || tKind === "overlay") {
      const asset = clip.asset_id ? assetMap.get(clip.asset_id) || null : null;
      if (!tState || tState.visualActive) {
        const inOv = visualOverlapByClip.get(clip.id);
        const spec = computeLayerDrawSpec(
          clip,
          outW,
          outH,
          safeNow,
          tState?.ancestry || [],
          asset,
          speechLevel,
          Boolean(inOv) // overlap transition handles blending instead of double-fading
        );
        if (tState?.inheritedFx?.length) {
          spec.fxChain = [...spec.fxChain, ...tState.inheritedFx];
        }
        if (tState && tState.combinedOpacity < 0.9999) {
          spec.opacity = clamp(spec.opacity * tState.combinedOpacity, 0, 1);
        }
        // Transform Motion Blur velocity vector (1:1 with compositor.blood)
        if (spec.motionBlurShutter > 1) {
          const dtMs = Math.max(8, Math.round(1000 / Math.max(1, Number(project.canvas_fps) || 60)));
          const prevSpec = computeLayerDrawSpec(
            clip,
            outW,
            outH,
            Math.max(clip.start_ms, safeNow - dtMs),
            tState?.ancestry || [],
            asset,
            speechLevel,
            Boolean(inOv)
          );
          spec.motionVelX = (spec.dstX - prevSpec.dstX) + (spec.cropL - prevSpec.cropL) * outW;
          spec.motionVelY = (spec.dstY - prevSpec.dstY) + (spec.cropT - prevSpec.cropT) * outH;
        }
        if (useProxies && asset?.proxy_path && asset.proxy_status === "ready") {
          spec.useProxy = true;
          spec.proxyPath = asset.proxy_path;
          spec.url = `/media/${encodeURIComponent(`${clip.asset_id}_proxy`)}`;
        }
        spec.trackOrder = trackOrder.get(clip.track_id) ?? 0;
        spec.inOverlapId = inOv ? inOv.ov.id : null;
        if (tKind === "overlay") rawOverlayLayers.push(spec);
        else rawVideoLayers.push(spec);
      }

      // Embedded audio from video clip (unless image, muted, audio_disabled, has_audio === false, or video-only)
      const hasEmbeddedAudio =
        asset &&
        asset.kind === "video" &&
        asset.has_audio !== false &&
        !clip.audio_disabled &&
        !clip.video_only &&
        (!tState || tState.audioActive);
      if (hasEmbeddedAudio) {
        const inst = buildAudioInstance(clip, asset, tState, safeNow, audioOverlapGainByClip.get(clip.id) ?? 1, true);
        if (inst) audioInstances.push(inst);
      }
    } else if (tKind === "audio" || clip.kind === "audio") {
      if (!tState || tState.audioActive) {
        const asset = clip.asset_id ? assetMap.get(clip.asset_id) || null : null;
        if (asset) {
          const inst = buildAudioInstance(clip, asset, tState, safeNow, audioOverlapGainByClip.get(clip.id) ?? 1, false);
          if (inst) audioInstances.push(inst);
        }
      }
    }
  }

  // Fallback to legacy `project.video_path` if no video clips exist anywhere in the project
  const hasAnyVideoClip = rawClips.some((c) => {
    const ts = stateMap.get(c.track_id);
    const k = ts?.track?.kind || c.kind;
    return k === "video";
  });
  if (!hasAnyVideoClip && rawVideoLayers.length === 0 && project.video_path) {
    const fallbackAsset = assets.find((a) => a.kind === "video") || null;
    rawVideoLayers.push({
      clipId: "__legacy_video__",
      trackId: "",
      kind: "video",
      assetId: fallbackAsset?.id || null,
      asset: fallbackAsset,
      path: project.video_path,
      url: fallbackAsset ? `/media/${encodeURIComponent(fallbackAsset.id)}` : "",
      isImage: false,
      sourceTimeMs: safeNow,
      instantRate: 1,
      isFrozen: false,
      isReversed: false,
      localMs: safeNow,
      durationMs: project.duration_ms || 60000,
      progress: clamp(safeNow / Math.max(1, project.duration_ms || 60000), 0, 1),
      dstX: 0,
      dstY: 0,
      dstW: outW,
      dstH: outH,
      cropL: 0,
      cropR: 0,
      cropT: 0,
      cropB: 0,
      rotationDeg: 0,
      skewXDeg: 0,
      skewYDeg: 0,
      anchorX: 0,
      anchorY: 0,
      opacity: 1,
      cornerRadius: 0,
      borderWidth: 0,
      borderColor: "#FFFFFF",
      blendMode: "normal",
      chromaKeyMode: "none",
      chromaTolerance: 0.22,
      grading: { saturation: 1, contrast: 1, brightness: 0, tintColor: "#FF1A1A", tintStrength: 0, invertCursed: false, pixelate: 0 },
      colorWheels: null,
      colorCurves: null,
      lutPath: "",
      lutStrength: 1,
      fxChain: [],
      mask: null,
      cornerPin: null,
      kenBurns: null,
      resampleMode: "off",
      fadeTransitionIn: null,
      fadeTransitionOut: null,
      inOverlapId: null,
      trackOrder: 0,
      clip: null,
    });
    if (fallbackAsset && audioInstances.length === 0) {
      audioInstances.push({
        clipId: "__legacy_video__",
        trackId: "",
        assetId: fallbackAsset.id,
        path: fallbackAsset.path || project.video_path,
        url: `/media/${encodeURIComponent(fallbackAsset.id)}`,
        startMs: 0,
        endMs: fallbackAsset.duration_ms || project.duration_ms || 60000,
        localMs: safeNow,
        sourceInMs: 0,
        sourceTimeMs: safeNow,
        speedRate: 1,
        preservePitch: true,
        reversed: false,
        invertPhase: false,
        channelMode: "stereo",
        pitchSemitones: 0,
        gainDb: 0,
        linearGain: 1,
        pan: 0,
        eqBands: [],
        audioFx: [],
        role: "dialogue",
        busId: "dialogue",
        autoDuck: false,
        duckAmountDb: -12,
        fadeInMs: 0,
        fadeOutMs: 0,
        isEmbeddedAudio: true,
      });
    }
  }

  // Sort back-to-front: video tracks in track order, then overlay tracks in track order
  const sortByTrack = (a, b) => (b.trackOrder ?? 0) - (a.trackOrder ?? 0);
  rawVideoLayers.sort(sortByTrack);
  rawOverlayLayers.sort(sortByTrack);
  const allLayers = [...rawVideoLayers, ...rawOverlayLayers];

  // Extract paired visual overlap transitions cleanly
  const layerByClipId = new Map(allLayers.map((l) => [l.clipId, l]));
  const consumedClipIds = new Set();
  const transitions = [];

  for (const ov of activeOverlaps) {
    if (!ov.kind || ov.kind === "none") continue;
    const outLayer = layerByClipId.get(ov.out_clip_id);
    const inLayer = layerByClipId.get(ov.in_clip_id);
    if (!outLayer || !inLayer) continue;

    const rawProgress = clamp((safeNow - ov.start_ms) / Math.max(1, ov.duration_ms), 0, 1);
    const progress = evalOverlapProgress(ov, rawProgress, ov.duration_ms);
    const audioPair = evalCrossfadePair(ov.audio_curve || "equal_power", rawProgress, true);

    consumedClipIds.add(outLayer.clipId);
    consumedClipIds.add(inLayer.clipId);

    transitions.push({
      id: ov.id,
      trackId: ov.track_id,
      trackOrder: outLayer.trackOrder ?? 0,
      overlap: ov,
      outLayer,
      inLayer,
      rawProgress,
      progress,
      audioOutGain: audioPair.outGain,
      audioInGain: audioPair.inGain,
    });
  }

  const videoLayers = allLayers.filter((l) => !consumedClipIds.has(l.clipId));

  // 3. Captions / Subtitles
  const captions = [];
  const subs = Array.isArray(project.subtitles) ? project.subtitles : [];
  let bottomStackIdx = 0;
  let topStackIdx = 0;

  for (const sub of subs) {
    if (!sub || sub.disabled) continue;
    if (safeNow < sub.start_ms || safeNow > sub.end_ms) continue;
    if (!sub.text || !sub.text.trim()) continue;
    const tState = sub.track_id ? stateMap.get(sub.track_id) : null;
    if (tState && !tState.visualActive) continue;

    const style = resolveSubtitleStyle(project, sub);
    const anim = computeSubAnimState(style, sub, safeNow);
    const sm = evaluateMotionAt(sub.motion, safeNow - sub.start_ms);

    let tm = identityMotion();
    if (tState?.ancestry) {
      for (const trNode of tState.ancestry) {
        if (trNode?.motion?.enabled) {
          tm = composeMotions(tm, evaluateMotionAt(trNode.motion, safeNow));
        }
      }
    }
    const motion = composeMotions(tm, sm);

    const vertical = style.position?.vertical || "bottom";
    let stackIdx = 0;
    if (vertical === "top") {
      stackIdx = topStackIdx++;
    } else if (vertical === "bottom") {
      stackIdx = bottomStackIdx++;
    }

    const elapsed = safeNow - sub.start_ms;
    const rem = sub.end_ms - safeNow;
    let fadeTransitionIn = null;
    let fadeTransitionOut = null;
    if (sub.fade_in_transition?.kind && sub.fade_in_transition.kind !== "none" && (sub.fade_in_ms || 0) > 0 && elapsed < sub.fade_in_ms) {
      const rawT = clamp(elapsed / sub.fade_in_ms, 0, 1);
      fadeTransitionIn = {
        ...sub.fade_in_transition,
        rawProgress: rawT,
        progress: evalOverlapProgress(sub.fade_in_transition, rawT, sub.fade_in_ms),
      };
    }
    if (sub.fade_out_transition?.kind && sub.fade_out_transition.kind !== "none" && (sub.fade_out_ms || 0) > 0 && rem < sub.fade_out_ms) {
      const rawT = clamp(1 - rem / sub.fade_out_ms, 0, 1);
      fadeTransitionOut = {
        ...sub.fade_out_transition,
        rawProgress: rawT,
        progress: evalOverlapProgress(sub.fade_out_transition, rawT, sub.fade_out_ms),
      };
    }

    captions.push({
      id: sub.id,
      sub,
      style,
      anim,
      motion,
      stackIdx,
      fadeTransitionIn,
      fadeTransitionOut,
    });
  }

  return {
    timeMs: safeNow,
    width: outW,
    height: outH,
    videoLayers,
    transitions,
    adjustmentFx,
    captions,
    audioInstances,
    activeOverlaps,
  };
}

function buildAudioInstance(clip, asset, tState, nowMs, overlapGain, isEmbeddedAudio) {
  const elapsed = nowMs - clip.start_ms;
  const rem = clip.end_ms - nowMs;
  const timeMap = evalClipTimeMap(clip, elapsed, asset?.duration_ms ?? null);

  // Skip audio when frozen (0% hold produces silence)
  if (timeMap.isFrozen) return null;

  const clipGainDb = Number(clip.gain_db) || 0;
  const trackGainDb = Number(tState?.combinedGainDb) || 0;
  const tr = tState?.track || null;

  // Clip-local and track-level volume envelopes (in dB)
  const volEnvDb =
    Array.isArray(clip.volume_points) && clip.volume_points.length > 0
      ? evalEnvelopePoints(clip.volume_points, elapsed, 0)
      : 0;
  const trackVolEnvDb =
    Array.isArray(tr?.volume_points) && tr.volume_points.length > 0
      ? evalEnvelopePoints(tr.volume_points, nowMs, 0)
      : 0;

  const fadeGain =
    overlapGain < 0.9999
      ? overlapGain
      : evalFadeMultiplier(
          elapsed,
          rem,
          clip.fade_in_ms ?? 15,
          clip.fade_out_ms ?? 15,
          clip.fade_in_curve || "equal_power_in",
          clip.fade_out_curve || "equal_power_out",
          true
        );

  const totalDb = clipGainDb + trackGainDb + volEnvDb + trackVolEnvDb;
  const linearGain = clamp(dbToLinear(totalDb) * fadeGain, 0, 8);

  const clipPan =
    Array.isArray(clip.pan_points) && clip.pan_points.length > 0
      ? evalEnvelopePoints(clip.pan_points, elapsed, Number(clip.pan) || 0)
      : Number(clip.pan) || 0;
  const trackPanEnv =
    Array.isArray(tr?.pan_points) && tr.pan_points.length > 0
      ? evalEnvelopePoints(tr.pan_points, nowMs, Number(tState?.combinedPan) || 0)
      : Number(tState?.combinedPan) || 0;
  const panVal = clamp(clipPan + trackPanEnv, -1, 1);

  const clipEq = clip.eq_enabled !== false && Array.isArray(clip.eq_bands) ? clip.eq_bands : [];
  const trackEq = tr?.eq_enabled !== false && Array.isArray(tr?.eq_bands) ? tr.eq_bands : [];
  const eqBands = [...clipEq, ...trackEq];
  const audioFx = [
    ...(Array.isArray(clip.audio_fx) ? clip.audio_fx : []),
    ...(Array.isArray(tr?.audio_fx) ? tr.audio_fx : []),
  ];

  return {
    clipId: clip.id,
    trackId: clip.track_id || "",
    assetId: clip.asset_id,
    path: asset?.path || "",
    url: `/media/${encodeURIComponent(clip.asset_id)}`,
    startMs: clip.start_ms,
    endMs: clip.end_ms,
    localMs: elapsed,
    sourceInMs: Number(clip.source_in_ms) || 0,
    sourceTimeMs: timeMap.sourceMs,
    speedRate: timeMap.instantRate,
    preservePitch: clip.preserve_pitch !== false,
    reversed: timeMap.isReversed,
    invertPhase: Boolean(clip.invert_phase),
    channelMode: clip.audio_channel_mode || "stereo",
    pitchSemitones: Number(clip.pitch_semitones) || 0,
    gainDb: totalDb,
    linearGain,
    pan: panVal,
    eqBands,
    audioFx,
    audioComponents: Array.isArray(clip.audio_components) ? clip.audio_components : [],
    role: tr?.role || (isEmbeddedAudio ? "dialogue" : "sfx"),
    busId: inferBusId(tr),
    autoDuck: Boolean(tr?.auto_duck),
    duckAmountDb: Number(tr?.duck_amount_db ?? -12),
    fadeInMs: Number(clip.fade_in_ms ?? 15),
    fadeOutMs: Number(clip.fade_out_ms ?? 15),
    isEmbeddedAudio,
  };
}
