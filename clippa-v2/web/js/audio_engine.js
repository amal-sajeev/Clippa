// Phase 0 + Phase B Real Multi-Track Web Audio Mixer & 8-Band Parametric EQ UI.
// Zero-dependency browser ES module aligned 1:1 with Clippa v2 #8 JSON schema.

import { evaluateProjectFrame } from "./evaluator.js";

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function dbToLinear(db) {
  if (!Number.isFinite(db)) return 1;
  if (db <= -96) return 0;
  return Math.pow(10, db / 20);
}

function linearToDb(lin) {
  if (!Number.isFinite(lin) || lin <= 1e-6) return -96;
  return 20 * Math.log10(lin);
}

export const EQ_FILTER_TYPES = [
  { id: "high_pass", label: "High Pass", short: "HPF", biquad: "highpass" },
  { id: "low_shelf", label: "Low Shelf", short: "LS", biquad: "lowshelf" },
  { id: "bell", label: "Bell / Peak", short: "Bell", biquad: "peaking" },
  { id: "notch", label: "Notch", short: "Notch", biquad: "notch" },
  { id: "high_shelf", label: "High Shelf", short: "HS", biquad: "highshelf" },
  { id: "low_pass", label: "Low Pass", short: "LPF", biquad: "lowpass" },
];

export const EQ_CHANNELS = [
  { id: "stereo", label: "Stereo", short: "ST" },
  { id: "left", label: "Left", short: "L" },
  { id: "right", label: "Right", short: "R" },
  { id: "mid", label: "Mid", short: "M" },
  { id: "side", label: "Side", short: "S" },
];

export const BAND_COLORS = [
  "#5BA4FF",
  "#34D399",
  "#FBBF24",
  "#F472B6",
  "#A78BFA",
  "#FB923C",
  "#38BDF8",
  "#E879F9",
];

function mapFilterTypeToBiquad(filterType) {
  switch (filterType) {
    case "high_pass":
    case "highpass":
      return "highpass";
    case "low_pass":
    case "lowpass":
      return "lowpass";
    case "low_shelf":
    case "lowshelf":
      return "lowshelf";
    case "high_shelf":
    case "highshelf":
      return "highshelf";
    case "notch":
      return "notch";
    case "bell":
    case "peaking":
    default:
      return "peaking";
  }
}

export function normalizeEqBand(band = {}, idx = 0) {
  const defaultFreqs = [80, 180, 420, 1000, 2600, 5200, 9000, 14000];
  return {
    enabled: band.enabled !== false,
    filter_type: band.filter_type || band.type || (idx === 0 ? "high_pass" : idx === 7 ? "high_shelf" : "bell"),
    freq_hz: clamp(Number(band.freq_hz ?? defaultFreqs[idx % defaultFreqs.length]), 20, 20000),
    gain_db: clamp(Number(band.gain_db ?? 0), -24, 24),
    q: clamp(Number(band.q ?? 1.2), 0.15, 18),
    channel: band.channel || "stereo",
  };
}

export function defaultEqBands() {
  return [
    { enabled: false, filter_type: "high_pass", freq_hz: 80, gain_db: 0, q: 0.71, channel: "stereo" },
    { enabled: true, filter_type: "low_shelf", freq_hz: 160, gain_db: 0, q: 0.8, channel: "stereo" },
    { enabled: true, filter_type: "bell", freq_hz: 380, gain_db: 0, q: 1.4, channel: "stereo" },
    { enabled: true, filter_type: "bell", freq_hz: 1200, gain_db: 0, q: 1.2, channel: "stereo" },
    { enabled: true, filter_type: "bell", freq_hz: 3200, gain_db: 0, q: 1.4, channel: "stereo" },
    { enabled: true, filter_type: "high_shelf", freq_hz: 8500, gain_db: 0, q: 0.8, channel: "stereo" },
  ];
}

/** 8 Creator-Tuned Parametric EQ Presets (all editable 8-band #8 EqBand arrays). */
export const EQ_PRESETS = {
  "Flat": [
    { enabled: false, filter_type: "high_pass", freq_hz: 80, gain_db: 0, q: 0.71, channel: "stereo" },
    { enabled: true, filter_type: "bell", freq_hz: 250, gain_db: 0, q: 1.2, channel: "stereo" },
    { enabled: true, filter_type: "bell", freq_hz: 1000, gain_db: 0, q: 1.2, channel: "stereo" },
    { enabled: true, filter_type: "bell", freq_hz: 4000, gain_db: 0, q: 1.2, channel: "stereo" },
    { enabled: true, filter_type: "high_shelf", freq_hz: 9000, gain_db: 0, q: 0.8, channel: "stereo" },
  ],
  "Vocal Clarity": [
    { enabled: true, filter_type: "high_pass", freq_hz: 90, gain_db: 0, q: 0.75, channel: "stereo" },
    { enabled: true, filter_type: "bell", freq_hz: 260, gain_db: -2.8, q: 1.6, channel: "stereo" },
    { enabled: true, filter_type: "bell", freq_hz: 2800, gain_db: 2.6, q: 1.3, channel: "stereo" },
    { enabled: true, filter_type: "high_shelf", freq_hz: 8500, gain_db: 2.2, q: 0.75, channel: "stereo" },
  ],
  "De-Mud": [
    { enabled: true, filter_type: "high_pass", freq_hz: 100, gain_db: 0, q: 0.75, channel: "stereo" },
    { enabled: true, filter_type: "bell", freq_hz: 220, gain_db: -4.5, q: 1.3, channel: "stereo" },
    { enabled: true, filter_type: "bell", freq_hz: 420, gain_db: -3.2, q: 1.5, channel: "stereo" },
    { enabled: true, filter_type: "bell", freq_hz: 2400, gain_db: 1.5, q: 1.2, channel: "stereo" },
  ],
  "Reduce Harshness": [
    { enabled: true, filter_type: "high_pass", freq_hz: 80, gain_db: 0, q: 0.71, channel: "stereo" },
    { enabled: true, filter_type: "bell", freq_hz: 3200, gain_db: -3.5, q: 2.4, channel: "stereo" },
    { enabled: true, filter_type: "bell", freq_hz: 5800, gain_db: -4.2, q: 3.2, channel: "stereo" },
    { enabled: true, filter_type: "high_shelf", freq_hz: 10500, gain_db: -1.8, q: 0.8, channel: "stereo" },
  ],
  "Telephone": [
    { enabled: true, filter_type: "high_pass", freq_hz: 420, gain_db: 0, q: 1.1, channel: "stereo" },
    { enabled: true, filter_type: "bell", freq_hz: 1450, gain_db: 5.5, q: 1.5, channel: "stereo" },
    { enabled: true, filter_type: "low_pass", freq_hz: 3100, gain_db: 0, q: 1.1, channel: "stereo" },
  ],
  "Radio": [
    { enabled: true, filter_type: "high_pass", freq_hz: 260, gain_db: 0, q: 0.95, channel: "stereo" },
    { enabled: true, filter_type: "bell", freq_hz: 900, gain_db: 3.5, q: 1.2, channel: "stereo" },
    { enabled: true, filter_type: "bell", freq_hz: 2600, gain_db: 4.5, q: 1.6, channel: "stereo" },
    { enabled: true, filter_type: "low_pass", freq_hz: 4800, gain_db: 0, q: 1.0, channel: "stereo" },
  ],
  "Muffled": [
    { enabled: true, filter_type: "low_shelf", freq_hz: 220, gain_db: 3.0, q: 0.7, channel: "stereo" },
    { enabled: true, filter_type: "low_pass", freq_hz: 850, gain_db: 0, q: 0.85, channel: "stereo" },
    { enabled: true, filter_type: "high_shelf", freq_hz: 1600, gain_db: -12.0, q: 0.7, channel: "stereo" },
  ],
  "Underwater": [
    { enabled: true, filter_type: "low_shelf", freq_hz: 150, gain_db: 4.5, q: 0.8, channel: "stereo" },
    { enabled: true, filter_type: "bell", freq_hz: 320, gain_db: 3.2, q: 2.2, channel: "stereo" },
    { enabled: true, filter_type: "low_pass", freq_hz: 520, gain_db: 0, q: 1.4, channel: "stereo" },
  ],
  "Bass Boost": [
    { enabled: true, filter_type: "high_pass", freq_hz: 32, gain_db: 0, q: 0.71, channel: "stereo" },
    { enabled: true, filter_type: "low_shelf", freq_hz: 110, gain_db: 6.5, q: 0.85, channel: "stereo" },
    { enabled: true, filter_type: "bell", freq_hz: 65, gain_db: 3.5, q: 1.4, channel: "stereo" },
    { enabled: true, filter_type: "bell", freq_hz: 320, gain_db: -1.8, q: 1.4, channel: "stereo" },
  ],
};

export const AUDIO_FX_REGISTRY = {
  compressor: {
    kind: "compressor",
    label: "Compressor",
    defaults: { wet: 1, threshold_db: -18, ratio: 4, attack_ms: 8, release_ms: 140, knee_db: 6, makeup_db: 2 },
  },
  gate: {
    kind: "gate",
    label: "Noise Gate",
    defaults: { wet: 1, threshold_db: -42, attack_ms: 5, hold_ms: 45, release_ms: 160, range_db: -40 },
  },
  limiter: {
    kind: "limiter",
    label: "True-Peak Limiter",
    defaults: { wet: 1, ceiling_db: -1.0, release_ms: 60 },
  },
  reverb: {
    kind: "reverb",
    label: "Reverb",
    defaults: { wet: 0.25, room_size: 0.55, decay_s: 1.6, damping: 0.45, pre_delay_ms: 18 },
  },
  delay: {
    kind: "delay",
    label: "Delay / Echo",
    defaults: { wet: 0.28, delay_ms: 280, feedback: 0.35, damping: 0.35 },
  },
  distortion: {
    kind: "distortion",
    label: "Distortion (Limiter-Safe)",
    defaults: { wet: 0.6, drive: 18, ceiling_db: -2.0 },
  },
  bitcrusher: {
    kind: "bitcrusher",
    label: "Bitcrusher (Limiter-Safe)",
    defaults: { wet: 0.7, bits: 6, downsample: 4, ceiling_db: -2.0 },
  },
  voice_isolation: {
    kind: "voice_isolation",
    label: "Voice Isolation",
    defaults: { wet: 1, amount: 0.6 },
  },
  noise_removal: {
    kind: "noise_removal",
    label: "Noise Removal",
    defaults: { wet: 1, amount: 0.45, threshold_db: -46 },
  },
  hum_removal: {
    kind: "hum_removal",
    label: "Hum Removal (50/60 Hz)",
    defaults: { wet: 1, freq_hz: 60, amount: 0.85 },
  },
  high_pass: {
    kind: "high_pass",
    label: "High-Pass Filter",
    defaults: { wet: 1, freq_hz: 90 },
  },
};

export function createAudioFxNode(kind, overrides = {}) {
  const meta = AUDIO_FX_REGISTRY[kind] || AUDIO_FX_REGISTRY.compressor;
  return {
    id: `afx_${kind}_${Math.random().toString(36).slice(2, 8)}`,
    kind: meta.kind,
    enabled: true,
    wet: 1,
    threshold_db: -18,
    ratio: 4,
    attack_ms: 8,
    hold_ms: 40,
    release_ms: 140,
    knee_db: 6,
    makeup_db: 0,
    range_db: -40,
    ceiling_db: -1,
    room_size: 0.5,
    decay_s: 1.5,
    damping: 0.4,
    pre_delay_ms: 15,
    delay_ms: 280,
    feedback: 0.35,
    drive: 15,
    bits: 8,
    downsample: 2,
    freq_hz: 60,
    amount: 0.5,
    ...meta.defaults,
    ...overrides,
  };
}

/**
 * Exact digital biquad transfer-function magnitude in dB for one EqBand at `freqHz`.
 * Matches Audio EQ Cookbook formulas used by Web Audio `BiquadFilterNode` and FFmpeg.
 */
export function computeBandMagnitudeDb(band, freqHz, sampleRate = 48000) {
  if (!band || band.enabled === false) return 0;
  const f0 = clamp(Number(band.freq_hz) || 1000, 20, sampleRate * 0.48);
  const Q = clamp(Number(band.q) || 1.0, 0.15, 18);
  const gainDb = clamp(Number(band.gain_db) || 0, -24, 24);
  const type = mapFilterTypeToBiquad(band.filter_type || band.type);

  const w0 = (2 * Math.PI * f0) / sampleRate;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * Q);
  const A = Math.pow(10, gainDb / 40);

  let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;

  if (type === "peaking") {
    b0 = 1 + alpha * A;
    b1 = -2 * cosW0;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cosW0;
    a2 = 1 - alpha / A;
  } else if (type === "highpass") {
    b0 = (1 + cosW0) * 0.5;
    b1 = -(1 + cosW0);
    b2 = (1 + cosW0) * 0.5;
    a0 = 1 + alpha;
    a1 = -2 * cosW0;
    a2 = 1 - alpha;
  } else if (type === "lowpass") {
    b0 = (1 - cosW0) * 0.5;
    b1 = 1 - cosW0;
    b2 = (1 - cosW0) * 0.5;
    a0 = 1 + alpha;
    a1 = -2 * cosW0;
    a2 = 1 - alpha;
  } else if (type === "lowshelf") {
    const sqA = 2 * Math.sqrt(A) * alpha;
    b0 = A * (A + 1 - (A - 1) * cosW0 + sqA);
    b1 = 2 * A * (A - 1 - (A + 1) * cosW0);
    b2 = A * (A + 1 - (A - 1) * cosW0 - sqA);
    a0 = A + 1 + (A - 1) * cosW0 + sqA;
    a1 = -2 * (A - 1 + (A + 1) * cosW0);
    a2 = A + 1 + (A - 1) * cosW0 - sqA;
  } else if (type === "highshelf") {
    const sqA = 2 * Math.sqrt(A) * alpha;
    b0 = A * (A + 1 + (A - 1) * cosW0 + sqA);
    b1 = -2 * A * (A - 1 + (A + 1) * cosW0);
    b2 = A * (A + 1 + (A - 1) * cosW0 - sqA);
    a0 = A + 1 - (A - 1) * cosW0 + sqA;
    a1 = 2 * (A - 1 - (A + 1) * cosW0);
    a2 = A + 1 - (A - 1) * cosW0 - sqA;
  } else if (type === "notch") {
    b0 = 1;
    b1 = -2 * cosW0;
    b2 = 1;
    a0 = 1 + alpha;
    a1 = -2 * cosW0;
    a2 = 1 - alpha;
  }

  // Evaluate |H(e^{jw})|^2 at query frequency `freqHz`
  const w = (2 * Math.PI * clamp(freqHz, 10, sampleRate * 0.495)) / sampleRate;
  const cw = Math.cos(w);
  const c2w = Math.cos(2 * w);
  const sw = Math.sin(w);
  const s2w = Math.sin(2 * w);

  const numRe = b0 + b1 * cw + b2 * c2w;
  const numIm = -(b1 * sw + b2 * s2w);
  const denRe = a0 + a1 * cw + a2 * c2w;
  const denIm = -(a1 * sw + a2 * s2w);

  const numMag2 = numRe * numRe + numIm * numIm;
  const denMag2 = Math.max(1e-18, denRe * denRe + denIm * denIm);
  return 10 * Math.log10(Math.max(1e-12, numMag2 / denMag2));
}

export function computeEqMagnitudeDb(bands, freqHz, sampleRate = 48000) {
  if (!Array.isArray(bands) || bands.length === 0) return 0;
  let total = 0;
  for (const b of bands) {
    if (b && b.enabled !== false) {
      total += computeBandMagnitudeDb(b, freqHz, sampleRate);
    }
  }
  return clamp(total, -36, 36);
}

/** Procedural stereo impulse response generator for ConvolverNode Reverb. */
function buildProceduralImpulseResponse(ctx, decaySec = 1.6, damping = 0.45, preDelayMs = 18) {
  const sr = ctx.sampleRate || 48000;
  const preSamples = Math.max(0, Math.round((preDelayMs / 1000) * sr));
  const decaySamples = Math.max(256, Math.round(clamp(decaySec, 0.15, 6.0) * sr));
  const totalSamples = preSamples + decaySamples;
  const buf = ctx.createBuffer(2, totalSamples, sr);

  // Deterministic LCG for reproducible smooth diffuse tail
  let seed = 0x13579bdf;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  const dampAlpha = clamp(1 - damping * 0.85, 0.08, 0.98);
  for (let ch = 0; ch < 2; ch++) {
    const out = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < decaySamples; i++) {
      const t = i / decaySamples;
      const env = Math.pow(1 - t, 2.6) * Math.exp(-3.2 * t);
      const raw = nextRand();
      lp = lp + dampAlpha * (raw - lp);
      out[preSamples + i] = lp * env * 0.72;
    }
  }
  return buf;
}

/** WaveShaper transfer curve for distortion or bitcrusher quantization. */
function buildDistortionCurve(drive = 18, bits = 0) {
  const n = 2048;
  const curve = new Float32Array(n);
  if (bits > 0 && bits < 16) {
    const steps = Math.pow(2, clamp(Math.round(bits), 2, 14));
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = Math.round(x * steps) / steps;
    }
    return curve;
  }
  const k = clamp(drive, 1, 100) * 1.4;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = Math.tanh(x * (1 + k * 0.12)) / Math.tanh(1 + k * 0.12);
  }
  return curve;
}

/**
 * Per-clip Web Audio DSP channel strip:
 *   Source -> Channel Matrix (Stereo/Mono/L/R/Swap/InvertPhase)
 *          -> 8-Band Parametric EQ (with L/R/M/S routing + live FFT Analyser)
 *          -> Audio FX Chain (Hum/HPF/VoiceIso/Noise/Gate/Comp/Reverb/Delay/Dist/Crush + Safety Limiter)
 *          -> Clip Gain (Event + Volume Env + Equal-Power Fade)
 *          -> StereoPannerNode (Pan Env)
 *          -> Target Bus Input
 */
class ClipAudioChannel {
  constructor(ctx, clipId, assetId, url, isStreaming) {
    this.ctx = ctx;
    this.clipId = clipId;
    this.assetId = assetId;
    this.url = url;
    this.isStreaming = isStreaming;
    this.element = null;
    this.elementSource = null;
    this.bufferSource = null;
    this.bufferStartedAtCtx = 0;
    this.bufferOffsetSec = 0;
    this.bufferPlaying = false;
    this.currentBusId = null;

    // Input stage
    this.inputGain = ctx.createGain();

    // Channel routing matrix (2x2)
    this.chSplitter = ctx.createChannelSplitter(2);
    this.mLL = ctx.createGain();
    this.mLR = ctx.createGain();
    this.mRL = ctx.createGain();
    this.mRR = ctx.createGain();
    this.chMerger = ctx.createChannelMerger(2);

    this.inputGain.connect(this.chSplitter);
    this.chSplitter.connect(this.mLL, 0);
    this.chSplitter.connect(this.mLR, 1);
    this.chSplitter.connect(this.mRL, 0);
    this.chSplitter.connect(this.mRR, 1);
    this.mLL.connect(this.chMerger, 0, 0);
    this.mLR.connect(this.chMerger, 0, 0);
    this.mRL.connect(this.chMerger, 0, 1);
    this.mRR.connect(this.chMerger, 0, 1);

    // 8-band Parametric EQ with true Stereo / Left / Right / Mid / Side routing.
    // Each band splits cleanly into (L, R) or (Mid, Side) via a lightweight 2-filter pair!
    this.eqIn = ctx.createGain();
    this.eqOut = ctx.createGain();
    this.chMerger.connect(this.eqIn);

    this.eqStages = [];
    let prev = this.eqIn;
    for (let i = 0; i < 8; i++) {
      const stageIn = ctx.createGain();
      const stageOut = ctx.createGain();
      const fStereo = ctx.createBiquadFilter();
      const split = ctx.createChannelSplitter(2);
      const merge = ctx.createChannelMerger(2);
      const fA = ctx.createBiquadFilter();
      const fB = ctx.createBiquadFilter();
      // M/S matrix gains (switched between L/R passthrough and M/S encode/decode)
      const encAL = ctx.createGain();
      const encAR = ctx.createGain();
      const encBL = ctx.createGain();
      const encBR = ctx.createGain();
      const decLA = ctx.createGain();
      const decLB = ctx.createGain();
      const decRA = ctx.createGain();
      const decRB = ctx.createGain();

      // Default: stereo fast path wired
      prev.connect(stageIn);
      stageIn.connect(fStereo);
      fStereo.connect(stageOut);

      // Split path pre-wired internally (connected dynamically only when mode != "stereo")
      split.connect(encAL, 0);
      split.connect(encAR, 1);
      split.connect(encBL, 0);
      split.connect(encBR, 1);
      encAL.connect(fA);
      encAR.connect(fA);
      encBL.connect(fB);
      encBR.connect(fB);
      fA.connect(decLA);
      fB.connect(decLB);
      fA.connect(decRA);
      fB.connect(decRB);
      decLA.connect(merge, 0, 0);
      decLB.connect(merge, 0, 0);
      decRA.connect(merge, 0, 1);
      decRB.connect(merge, 0, 1);

      this.eqStages.push({
        mode: "stereo",
        stageIn,
        stageOut,
        fStereo,
        split,
        merge,
        fA,
        fB,
        encAL,
        encAR,
        encBL,
        encBR,
        decLA,
        decLB,
        decRA,
        decRB,
      });
      prev = stageOut;
    }
    prev.connect(this.eqOut);

    // Live FFT analyser post-EQ for Parametric EQ UI
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.8;
    this.eqOut.connect(this.analyser);

    // FX processors (always wired cleanly, bypassed via neutral params / wet=0 when inactive)
    this.hpfNode = ctx.createBiquadFilter();
    this.hpfNode.type = "highpass";
    this.hpfNode.frequency.value = 20;

    this.humNotch1 = ctx.createBiquadFilter();
    this.humNotch1.type = "notch";
    this.humNotch1.frequency.value = 60;
    this.humNotch1.Q.value = 30;
    this.humNotch2 = ctx.createBiquadFilter();
    this.humNotch2.type = "notch";
    this.humNotch2.frequency.value = 120;
    this.humNotch2.Q.value = 30;

    this.voicePresence = ctx.createBiquadFilter();
    this.voicePresence.type = "peaking";
    this.voicePresence.frequency.value = 2600;
    this.voicePresence.Q.value = 0.9;
    this.voicePresence.gain.value = 0;

    // Noise gate envelope-controlled gain + detector analyser
    this.gateDetector = ctx.createAnalyser();
    this.gateDetector.fftSize = 256;
    this.gateBuf = new Float32Array(this.gateDetector.fftSize);
    this.gateGain = ctx.createGain();
    this.gateHoldUntil = 0;

    // Compressor + makeup
    this.compNode = ctx.createDynamicsCompressor();
    this.compNode.threshold.value = 0;
    this.compNode.ratio.value = 1;
    this.compMakeup = ctx.createGain();

    // Distortion / Bitcrusher + Safety Limiter
    this.distDry = ctx.createGain();
    this.distWet = ctx.createGain();
    this.distWet.gain.value = 0;
    this.distShaper = ctx.createWaveShaper();
    this.distShaper.oversample = "2x";
    this.distLimiter = ctx.createDynamicsCompressor();
    this.distLimiter.threshold.value = -2;
    this.distLimiter.knee.value = 0;
    this.distLimiter.ratio.value = 20;
    this.distLimiter.attack.value = 0.001;
    this.distLimiter.release.value = 0.06;
    this.distMerge = ctx.createGain();
    this.lastDistSig = "";

    // Delay send/return
    this.delayDry = ctx.createGain();
    this.delayWet = ctx.createGain();
    this.delayWet.gain.value = 0;
    this.delayNode = ctx.createDelay(2.0);
    this.delayFeedback = ctx.createGain();
    this.delayFeedback.gain.value = 0;
    this.delayTone = ctx.createBiquadFilter();
    this.delayTone.type = "lowpass";
    this.delayTone.frequency.value = 6000;
    this.delayMerge = ctx.createGain();

    // Reverb send/return (ConvolverNode procedural IR)
    this.revDry = ctx.createGain();
    this.revWet = ctx.createGain();
    this.revWet.gain.value = 0;
    this.convolver = ctx.createConvolver();
    this.revMerge = ctx.createGain();
    this.lastIrSig = "";

    // Final clip gain + Stereo panner
    this.gainNode = ctx.createGain();
    this.panner = typeof ctx.createStereoPanner === "function" ? ctx.createStereoPanner() : null;
    this.outputNode = this.panner || this.gainNode;

    // Wire FX spine:
    // eqOut -> hpf -> hum1 -> hum2 -> voicePresence -> gateDetector -> gateGain -> comp -> compMakeup
    this.eqOut.connect(this.hpfNode);
    this.hpfNode.connect(this.humNotch1);
    this.humNotch1.connect(this.humNotch2);
    this.humNotch2.connect(this.voicePresence);
    this.voicePresence.connect(this.gateDetector);
    this.voicePresence.connect(this.gateGain);
    this.gateGain.connect(this.compNode);
    this.compNode.connect(this.compMakeup);

    // Distortion parallel blend -> safety limiter
    this.compMakeup.connect(this.distDry);
    this.distDry.connect(this.distMerge);
    this.compMakeup.connect(this.distShaper);
    this.distShaper.connect(this.distLimiter);
    this.distLimiter.connect(this.distWet);
    this.distWet.connect(this.distMerge);

    // Delay parallel blend
    this.distMerge.connect(this.delayDry);
    this.delayDry.connect(this.delayMerge);
    this.distMerge.connect(this.delayNode);
    this.delayNode.connect(this.delayTone);
    this.delayTone.connect(this.delayFeedback);
    this.delayFeedback.connect(this.delayNode);
    this.delayTone.connect(this.delayWet);
    this.delayWet.connect(this.delayMerge);

    // Reverb parallel blend
    this.delayMerge.connect(this.revDry);
    this.revDry.connect(this.revMerge);
    this.delayMerge.connect(this.convolver);
    this.convolver.connect(this.revWet);
    this.revWet.connect(this.revMerge);

    // Gain & Pan
    this.revMerge.connect(this.gainNode);
    if (this.panner) {
      this.gainNode.connect(this.panner);
    }

    if (isStreaming) {
      this.initStreamingElement(url);
    }
  }

  initStreamingElement(url) {
    const el = document.createElement("audio");
    el.crossOrigin = "anonymous";
    el.preload = "auto";
    el.src = url;
    this.element = el;
    try {
      this.elementSource = this.ctx.createMediaElementSource(el);
      this.elementSource.connect(this.inputGain);
    } catch {
      // If media element source fails in restricted env, keep element for fallback
    }
  }

  applyChannelMode(mode, invertPhase, components = null) {
    const sign = invertPhase ? -1 : 1;
    let ll = 1, lr = 0, rl = 0, rr = 1;
    switch (mode) {
      case "mono":
      case "dual_mono":
        ll = 0.5; lr = 0.5; rl = 0.5; rr = 0.5;
        break;
      case "left_only":
        ll = 1; lr = 0; rl = 1; rr = 0;
        break;
      case "right_only":
        ll = 0; lr = 1; rl = 0; rr = 1;
        break;
      case "swap":
        ll = 0; lr = 1; rl = 1; rr = 0;
        break;
      case "stereo":
      default:
        ll = 1; lr = 0; rl = 0; rr = 1;
        break;
    }
    let lScale = 1;
    let rScale = 1;
    if (Array.isArray(components) && components.length > 0) {
      for (const comp of components) {
        if (!comp) continue;
        const chName = String(comp.channel || "left").toLowerCase();
        const mult = comp.enabled === false ? 0 : dbToLinear(clamp(Number(comp.gain_db) || 0, -60, 24));
        if (chName === "right" || chName === "r") rScale *= mult;
        else lScale *= mult;
      }
    }
    const now = this.ctx.currentTime;
    this.mLL.gain.setTargetAtTime(ll * sign * lScale, now, 0.008);
    this.mLR.gain.setTargetAtTime(lr * sign * lScale, now, 0.008);
    this.mRL.gain.setTargetAtTime(rl * sign * rScale, now, 0.008);
    this.mRR.gain.setTargetAtTime(rr * sign * rScale, now, 0.008);
  }

  applyEqBands(bands) {
    const now = this.ctx.currentTime;
    const list = Array.isArray(bands) ? bands.slice(0, 8) : [];
    const setNeutral = (node) => {
      if (node.type !== "peaking") node.type = "peaking";
      node.frequency.setTargetAtTime(1000, now, 0.01);
      node.gain.setTargetAtTime(0, now, 0.01);
      node.Q.setTargetAtTime(1, now, 0.01);
    };
    const setFilter = (node, b) => {
      const bqType = mapFilterTypeToBiquad(b.filter_type || b.type);
      if (node.type !== bqType) node.type = bqType;
      node.frequency.setTargetAtTime(clamp(Number(b.freq_hz) || 1000, 20, 20000), now, 0.01);
      node.gain.setTargetAtTime(clamp(Number(b.gain_db) || 0, -24, 24), now, 0.01);
      node.Q.setTargetAtTime(clamp(Number(b.q) || 1.2, 0.15, 18), now, 0.01);
    };

    for (let i = 0; i < 8; i++) {
      const st = this.eqStages[i];
      const b = list[i];
      const wantMode = !b || b.enabled === false ? "stereo" : (b.channel || "stereo");
      const wantSplit = wantMode !== "stereo";
      const isSplit = st.mode !== "stereo";

      if (wantSplit !== isSplit) {
        try {
          st.stageIn.disconnect();
          st.fStereo.disconnect();
          st.merge.disconnect();
        } catch {
          // ignore
        }
        if (wantSplit) {
          st.stageIn.connect(st.split);
          st.merge.connect(st.stageOut);
        } else {
          st.stageIn.connect(st.fStereo);
          st.fStereo.connect(st.stageOut);
        }
      }
      st.mode = wantMode;

      if (!b || b.enabled === false) {
        setNeutral(st.fStereo);
        continue;
      }

      if (wantMode === "stereo") {
        setFilter(st.fStereo, b);
      } else if (wantMode === "left" || wantMode === "right") {
        // L/R passthrough matrix: A = L, B = R
        st.encAL.gain.setTargetAtTime(1, now, 0.005);
        st.encAR.gain.setTargetAtTime(0, now, 0.005);
        st.encBL.gain.setTargetAtTime(0, now, 0.005);
        st.encBR.gain.setTargetAtTime(1, now, 0.005);
        st.decLA.gain.setTargetAtTime(1, now, 0.005);
        st.decLB.gain.setTargetAtTime(0, now, 0.005);
        st.decRA.gain.setTargetAtTime(0, now, 0.005);
        st.decRB.gain.setTargetAtTime(1, now, 0.005);
        if (wantMode === "left") {
          setFilter(st.fA, b);
          setNeutral(st.fB);
        } else {
          setNeutral(st.fA);
          setFilter(st.fB, b);
        }
      } else {
        // Mid/Side matrix: A = Mid = 0.5(L+R), B = Side = 0.5(L-R); L = M+S, R = M-S
        st.encAL.gain.setTargetAtTime(0.5, now, 0.005);
        st.encAR.gain.setTargetAtTime(0.5, now, 0.005);
        st.encBL.gain.setTargetAtTime(0.5, now, 0.005);
        st.encBR.gain.setTargetAtTime(-0.5, now, 0.005);
        st.decLA.gain.setTargetAtTime(1, now, 0.005);
        st.decLB.gain.setTargetAtTime(1, now, 0.005);
        st.decRA.gain.setTargetAtTime(1, now, 0.005);
        st.decRB.gain.setTargetAtTime(-1, now, 0.005);
        if (wantMode === "mid") {
          setFilter(st.fA, b);
          setNeutral(st.fB);
        } else {
          setNeutral(st.fA);
          setFilter(st.fB, b);
        }
      }
    }
  }

  applyAudioFx(fxList, irCache) {
    const now = this.ctx.currentTime;
    const nodes = Array.isArray(fxList) ? fxList.filter((f) => f && f.enabled !== false) : [];

    // Defaults (bypassed)
    let hpfHz = 20;
    let humFreq = 0;
    let humAmount = 0;
    let voiceAmt = 0;
    let gateNode = null;
    let compNodeCfg = null;
    let revCfg = null;
    let delayCfg = null;
    let distCfg = null;
    let limCeiling = -1.0;

    for (const fx of nodes) {
      switch (fx.kind) {
        case "high_pass":
          hpfHz = Math.max(hpfHz, clamp(Number(fx.freq_hz) || 90, 20, 1200));
          break;
        case "hum_removal":
          humFreq = Number(fx.freq_hz) === 50 ? 50 : 60;
          humAmount = Math.max(humAmount, clamp(Number(fx.amount ?? fx.wet ?? 0.85), 0, 1));
          break;
        case "voice_isolation":
          voiceAmt = Math.max(voiceAmt, clamp(Number(fx.amount ?? fx.wet ?? 0.6), 0, 1));
          hpfHz = Math.max(hpfHz, 85);
          break;
        case "noise_removal":
          hpfHz = Math.max(hpfHz, 70);
          if (!gateNode) {
            gateNode = {
              threshold_db: Number(fx.threshold_db ?? -48) + clamp(Number(fx.amount ?? 0.4), 0, 1) * 10,
              attack_ms: 8,
              hold_ms: 80,
              release_ms: 180,
              range_db: -18 * clamp(Number(fx.amount ?? 0.4), 0, 1),
            };
          }
          break;
        case "gate":
          gateNode = fx;
          break;
        case "compressor":
          compNodeCfg = fx;
          break;
        case "limiter":
          limCeiling = Math.min(limCeiling, clamp(Number(fx.ceiling_db ?? -1), -24, 0));
          break;
        case "reverb":
          revCfg = fx;
          break;
        case "delay":
          delayCfg = fx;
          break;
        case "distortion":
        case "bitcrusher":
          distCfg = fx;
          break;
      }
    }

    // Apply HPF + Hum + Voice Isolation
    this.hpfNode.frequency.setTargetAtTime(hpfHz, now, 0.015);
    if (humFreq > 0 && humAmount > 0.01) {
      this.humNotch1.frequency.setTargetAtTime(humFreq, now, 0.01);
      this.humNotch1.Q.setTargetAtTime(clamp(16 / Math.max(0.2, humAmount), 4, 40), now, 0.01);
      this.humNotch2.frequency.setTargetAtTime(humFreq * 2, now, 0.01);
      this.humNotch2.Q.setTargetAtTime(clamp(20 / Math.max(0.2, humAmount), 5, 45), now, 0.01);
    } else {
      this.humNotch1.frequency.setTargetAtTime(10, now, 0.01);
      this.humNotch2.frequency.setTargetAtTime(10, now, 0.01);
    }
    this.voicePresence.gain.setTargetAtTime(voiceAmt * 3.5, now, 0.02);

    // Real-time Noise Gate envelope follower
    if (gateNode) {
      this.gateDetector.getFloatTimeDomainData(this.gateBuf);
      let sum = 0;
      for (let i = 0; i < this.gateBuf.length; i++) sum += this.gateBuf[i] * this.gateBuf[i];
      const rmsDb = linearToDb(Math.sqrt(sum / this.gateBuf.length));
      const thresh = Number(gateNode.threshold_db ?? -42);
      const holdSec = clamp(Number(gateNode.hold_ms ?? 45), 0, 1000) / 1000;
      const attSec = clamp(Number(gateNode.attack_ms ?? 5), 1, 200) / 1000;
      const relSec = clamp(Number(gateNode.release_ms ?? 160), 10, 2000) / 1000;
      const rangeLin = dbToLinear(clamp(Number(gateNode.range_db ?? -40), -80, 0));

      if (rmsDb >= thresh) {
        this.gateHoldUntil = now + holdSec;
        this.gateGain.gain.setTargetAtTime(1, now, attSec);
      } else if (now > this.gateHoldUntil) {
        this.gateGain.gain.setTargetAtTime(rangeLin, now, relSec);
      }
    } else {
      this.gateGain.gain.setTargetAtTime(1, now, 0.01);
    }

    // Compressor
    if (compNodeCfg) {
      this.compNode.threshold.setTargetAtTime(clamp(Number(compNodeCfg.threshold_db ?? -18), -60, 0), now, 0.015);
      this.compNode.ratio.setTargetAtTime(clamp(Number(compNodeCfg.ratio ?? 4), 1, 20), now, 0.015);
      this.compNode.knee.setTargetAtTime(clamp(Number(compNodeCfg.knee_db ?? 6), 0, 40), now, 0.015);
      this.compNode.attack.setTargetAtTime(clamp(Number(compNodeCfg.attack_ms ?? 8) / 1000, 0.001, 0.5), now, 0.015);
      this.compNode.release.setTargetAtTime(clamp(Number(compNodeCfg.release_ms ?? 140) / 1000, 0.01, 1.0), now, 0.015);
      this.compMakeup.gain.setTargetAtTime(dbToLinear(clamp(Number(compNodeCfg.makeup_db ?? 0), -12, 24)), now, 0.015);
    } else {
      this.compNode.threshold.setTargetAtTime(0, now, 0.015);
      this.compNode.ratio.setTargetAtTime(1, now, 0.015);
      this.compMakeup.gain.setTargetAtTime(1, now, 0.015);
    }

    // Distortion / Bitcrusher (always safety-limited!)
    if (distCfg) {
      const wet = clamp(Number(distCfg.wet ?? 0.6), 0, 1);
      const isCrush = distCfg.kind === "bitcrusher";
      const sig = isCrush ? `c_${Math.round(distCfg.bits ?? 6)}` : `d_${Math.round(distCfg.drive ?? 18)}`;
      if (sig !== this.lastDistSig) {
        this.distShaper.curve = buildDistortionCurve(distCfg.drive ?? 18, isCrush ? distCfg.bits ?? 6 : 0);
        this.lastDistSig = sig;
      }
      this.distLimiter.threshold.setTargetAtTime(Math.min(limCeiling, Number(distCfg.ceiling_db ?? -2)), now, 0.01);
      this.distDry.gain.setTargetAtTime(1 - wet * 0.85, now, 0.015);
      this.distWet.gain.setTargetAtTime(wet, now, 0.015);
    } else {
      this.distDry.gain.setTargetAtTime(1, now, 0.015);
      this.distWet.gain.setTargetAtTime(0, now, 0.015);
    }

    // Delay / Echo
    if (delayCfg) {
      const wet = clamp(Number(delayCfg.wet ?? 0.28), 0, 1);
      this.delayNode.delayTime.setTargetAtTime(clamp(Number(delayCfg.delay_ms ?? 280) / 1000, 0.01, 1.95), now, 0.02);
      this.delayFeedback.gain.setTargetAtTime(clamp(Number(delayCfg.feedback ?? 0.35), 0, 0.9), now, 0.02);
      this.delayTone.frequency.setTargetAtTime(lerpFreq(12000, 1400, clamp(Number(delayCfg.damping ?? 0.35), 0, 1)), now, 0.02);
      this.delayDry.gain.setTargetAtTime(1 - wet * 0.4, now, 0.015);
      this.delayWet.gain.setTargetAtTime(wet, now, 0.015);
    } else {
      this.delayFeedback.gain.setTargetAtTime(0, now, 0.015);
      this.delayDry.gain.setTargetAtTime(1, now, 0.015);
      this.delayWet.gain.setTargetAtTime(0, now, 0.015);
    }

    // Reverb (procedural ConvolverNode IR)
    if (revCfg) {
      const wet = clamp(Number(revCfg.wet ?? 0.25), 0, 1);
      const decay = clamp(Number(revCfg.decay_s ?? 1.6), 0.15, 6);
      const damp = clamp(Number(revCfg.damping ?? 0.45), 0, 1);
      const pre = clamp(Number(revCfg.pre_delay_ms ?? 18), 0, 200);
      const irSig = `${decay.toFixed(1)}_${damp.toFixed(1)}_${Math.round(pre / 5) * 5}`;
      if (irSig !== this.lastIrSig) {
        let ir = irCache.get(irSig);
        if (!ir) {
          ir = buildProceduralImpulseResponse(this.ctx, decay, damp, pre);
          irCache.set(irSig, ir);
        }
        this.convolver.buffer = ir;
        this.lastIrSig = irSig;
      }
      this.revDry.gain.setTargetAtTime(1 - wet * 0.45, now, 0.02);
      this.revWet.gain.setTargetAtTime(wet, now, 0.02);
    } else {
      this.revDry.gain.setTargetAtTime(1, now, 0.02);
      this.revWet.gain.setTargetAtTime(0, now, 0.02);
    }
  }

  stopPlayback() {
    if (this.element && !this.element.paused) {
      this.element.pause();
    }
    if (this.bufferSource) {
      try {
        this.bufferSource.stop();
        this.bufferSource.disconnect();
      } catch {
        // already stopped
      }
      this.bufferSource = null;
      this.bufferPlaying = false;
    }
  }

  dispose() {
    this.stopPlayback();
    try {
      this.outputNode.disconnect();
    } catch {
      // ignore
    }
    if (this.element) {
      this.element.removeAttribute("src");
      this.element.load();
      this.element = null;
    }
  }
}

function lerpFreq(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Audio Bus strip (`Dialogue`, `Music`, `Game`, `SFX`, or custom user bus)
 * with gain, pan, mute/solo, sidechain ducking gain node, and live RMS analyser.
 */
class AudioBusStrip {
  constructor(ctx, id) {
    this.ctx = ctx;
    this.id = id;
    this.input = ctx.createGain();
    this.duckGain = ctx.createGain();
    this.gainNode = ctx.createGain();
    this.panner = typeof ctx.createStereoPanner === "function" ? ctx.createStereoPanner() : null;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 512;
    this.rmsBuf = new Float32Array(this.analyser.fftSize);
    this.currentRmsDb = -96;

    this.input.connect(this.duckGain);
    this.duckGain.connect(this.gainNode);
    if (this.panner) {
      this.gainNode.connect(this.panner);
      this.panner.connect(this.analyser);
      this.output = this.panner;
    } else {
      this.gainNode.connect(this.analyser);
      this.output = this.gainNode;
    }
  }

  measureRmsDb() {
    this.analyser.getFloatTimeDomainData(this.rmsBuf);
    let sum = 0;
    for (let i = 0; i < this.rmsBuf.length; i++) sum += this.rmsBuf[i] * this.rmsBuf[i];
    this.currentRmsDb = linearToDb(Math.sqrt(sum / this.rmsBuf.length));
    return this.currentRmsDb;
  }

  dispose() {
    try {
      this.output.disconnect();
    } catch {
      // ignore
    }
  }
}

/**
 * MultiTrackAudioEngine:
 * Synced playback of ALL active timeline audio instances (video embedded audio +
 * music/voice/SFX), 8-band Parametric EQ, Compressor, Noise Gate, Reverb, Delay,
 * Limiter-protected Distortion/Bitcrusher, Bus Routing, Live Sidechain Ducking,
 * Master Loudness Chain, Stereo VU Meters, and optional 60ms Audio Scrubbing.
 */
export class MultiTrackAudioEngine {
  constructor(opts = {}) {
    this.ctx = null;
    this.initialized = false;
    this.playing = false;
    this.muted = false;
    this.masterVolume = Number(opts.masterVolume ?? 1.0);
    this.scrubEnabled = Boolean(opts.scrubEnabled ?? true);
    this.lastScrubTs = 0;

    this.channels = new Map(); // clipId -> ClipAudioChannel
    this.buses = new Map(); // busId -> AudioBusStrip
    this.bufferCache = new Map(); // assetId -> { status, buffer, reversedBuffer }
    this.irCache = new Map();

    // Master chain nodes
    this.masterBusIn = null;
    this.masterHpf = null;
    this.masterComp = null;
    this.masterLimiter = null;
    this.masterGain = null;
    this.masterSplit = null;
    this.analyserL = null;
    this.analyserR = null;
    this.vuBufL = null;
    this.vuBufR = null;
    this.masterEqAnalyser = null;
  }

  ensureContext() {
    if (this.initialized && this.ctx) {
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return true;
    }
    const AC = typeof window !== "undefined" ? window.AudioContext || window.webkitAudioContext : null;
    if (!AC) return false;
    this.ctx = new AC();

    this.masterBusIn = this.ctx.createGain();
    this.masterHpf = this.ctx.createBiquadFilter();
    this.masterHpf.type = "highpass";
    this.masterHpf.frequency.value = 90;

    this.masterComp = this.ctx.createDynamicsCompressor();
    this.masterComp.threshold.value = -14;
    this.masterComp.ratio.value = 4;
    this.masterComp.attack.value = 0.005;
    this.masterComp.release.value = 0.14;

    this.masterLimiter = this.ctx.createDynamicsCompressor();
    this.masterLimiter.threshold.value = -1.0;
    this.masterLimiter.knee.value = 0;
    this.masterLimiter.ratio.value = 20;
    this.masterLimiter.attack.value = 0.001;
    this.masterLimiter.release.value = 0.05;

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.masterVolume;

    this.masterSplit = this.ctx.createChannelSplitter(2);
    this.analyserL = this.ctx.createAnalyser();
    this.analyserR = this.ctx.createAnalyser();
    this.analyserL.fftSize = 256;
    this.analyserR.fftSize = 256;
    this.vuBufL = new Float32Array(this.analyserL.fftSize);
    this.vuBufR = new Float32Array(this.analyserR.fftSize);

    this.masterEqAnalyser = this.ctx.createAnalyser();
    this.masterEqAnalyser.fftSize = 2048;
    this.masterEqAnalyser.smoothingTimeConstant = 0.8;

    this.masterBusIn.connect(this.masterHpf);
    this.masterHpf.connect(this.masterComp);
    this.masterComp.connect(this.masterLimiter);
    this.masterLimiter.connect(this.masterGain);
    this.masterGain.connect(this.masterEqAnalyser);
    this.masterGain.connect(this.masterSplit);
    this.masterSplit.connect(this.analyserL, 0);
    this.masterSplit.connect(this.analyserR, 1);
    this.masterGain.connect(this.ctx.destination);

    // Ensure default 4 creator buses exist immediately
    for (const id of ["dialogue", "music", "game", "sfx"]) {
      this.getOrCreateBus(id);
    }

    this.initialized = true;
    return true;
  }

  getOrCreateBus(busId) {
    const key = String(busId || "dialogue").toLowerCase();
    let bus = this.buses.get(key);
    if (!bus && this.ctx) {
      bus = new AudioBusStrip(this.ctx, key);
      bus.output.connect(this.masterBusIn);
      this.buses.set(key, bus);
    }
    return bus;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.masterVolume, this.ctx.currentTime, 0.01);
    }
  }

  setMasterVolume(vol) {
    this.masterVolume = clamp(Number(vol ?? 1), 0, 2);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.masterVolume, this.ctx.currentTime, 0.01);
    }
  }

  setScrubEnabled(enabled) {
    this.scrubEnabled = Boolean(enabled);
  }

  /** Returns live FFT AnalyserNode for a specific clipId (or master bus fallback) for Parametric EQ UI. */
  getEqAnalyser(clipId = null) {
    if (clipId && this.channels.has(clipId)) {
      return this.channels.get(clipId).analyser;
    }
    return this.masterEqAnalyser;
  }

  /** Returns live stereo peak/RMS levels & compressor gain reduction for Studio VU meters. */
  getMasterLevels() {
    if (!this.initialized || !this.analyserL || !this.analyserR || !this.playing || this.muted) {
      return { peakL: 0, peakR: 0, rmsL: 0, rmsR: 0, gainReductionDb: 0 };
    }
    this.analyserL.getFloatTimeDomainData(this.vuBufL);
    this.analyserR.getFloatTimeDomainData(this.vuBufR);
    let pkL = 0, pkR = 0, sumL = 0, sumR = 0;
    for (let i = 0; i < this.vuBufL.length; i++) {
      const aL = Math.abs(this.vuBufL[i]);
      const aR = Math.abs(this.vuBufR[i]);
      if (aL > pkL) pkL = aL;
      if (aR > pkR) pkR = aR;
      sumL += aL * aL;
      sumR += aR * aR;
    }
    return {
      peakL: clamp(pkL, 0, 1.5),
      peakR: clamp(pkR, 0, 1.5),
      rmsL: Math.sqrt(sumL / this.vuBufL.length),
      rmsR: Math.sqrt(sumR / this.vuBufR.length),
      gainReductionDb: this.masterComp ? this.masterComp.reduction || 0 : 0,
    };
  }

  /** Preloads short audio assets into decoded AudioBuffers for sample-accurate reverse/scrub/SFX playback. */
  async preloadAudioBuffer(assetId, url) {
    if (!this.ensureContext()) return null;
    const existing = this.bufferCache.get(assetId);
    if (existing) return existing.buffer || null;
    const entry = { status: "loading", buffer: null, reversedBuffer: null };
    this.bufferCache.set(assetId, entry);
    try {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const contentLen = Number(resp.headers.get("content-length") || 0);
      if (contentLen > 24 * 1024 * 1024) {
        entry.status = "too_large";
        return null;
      }
      const arr = await resp.arrayBuffer();
      const decoded = await this.ctx.decodeAudioData(arr);
      entry.buffer = decoded;
      entry.status = "ready";
      return decoded;
    } catch {
      entry.status = "error";
      return null;
    }
  }

  getReversedBuffer(assetId) {
    const entry = this.bufferCache.get(assetId);
    if (!entry?.buffer || !this.ctx) return null;
    if (entry.reversedBuffer) return entry.reversedBuffer;
    const src = entry.buffer;
    const rev = this.ctx.createBuffer(src.numberOfChannels, src.length, src.sampleRate);
    for (let ch = 0; ch < src.numberOfChannels; ch++) {
      const s = src.getChannelData(ch);
      const d = rev.getChannelData(ch);
      for (let i = 0, n = s.length; i < n; i++) {
        d[i] = s[n - 1 - i];
      }
    }
    entry.reversedBuffer = rev;
    return rev;
  }

  /** Updates master config, bus settings, and live sidechain ducking from project state. */
  updateBusesAndMaster(project) {
    if (!this.initialized || !this.ctx) return;
    const now = this.ctx.currentTime;
    const master = project?.audio_master || {};
    this.masterHpf.frequency.setTargetAtTime(clamp(Number(master.hpf_hz ?? 90), 20, 400), now, 0.02);
    if (master.scream_compressor !== false) {
      this.masterComp.threshold.setTargetAtTime(-14, now, 0.02);
      this.masterComp.ratio.setTargetAtTime(4, now, 0.02);
    } else {
      this.masterComp.threshold.setTargetAtTime(0, now, 0.02);
      this.masterComp.ratio.setTargetAtTime(1, now, 0.02);
    }
    this.masterLimiter.threshold.setTargetAtTime(clamp(Number(master.limiter_ceiling_dbtp ?? -1.0), -12, 0), now, 0.01);
    const mVol = clamp(Number(master.master_volume ?? 1) * this.masterVolume, 0, 2);
    this.masterGain.gain.setTargetAtTime(this.muted ? 0 : mVol, now, 0.01);

    // Measure bus RMS levels first for live sidechain ducking
    for (const bus of this.buses.values()) {
      bus.measureRmsDb();
    }

    const projBuses = Array.isArray(project?.audio_buses) ? project.audio_buses : [];
    const anyBusSolo = projBuses.some((b) => b && b.solo);
    const busConfigMap = new Map(projBuses.map((b) => [String(b.id || b.role || "").toLowerCase(), b]));

    const dialogueRmsDb = this.buses.get("dialogue")?.currentRmsDb ?? -96;

    for (const [busId, strip] of this.buses.entries()) {
      const cfg = busConfigMap.get(busId);
      const busMuted = cfg ? Boolean(cfg.muted) || (anyBusSolo && !cfg.solo) : false;
      const gainLin = busMuted ? 0 : dbToLinear(Number(cfg?.gain_db ?? 0));
      strip.gainNode.gain.setTargetAtTime(gainLin, now, 0.015);
      if (strip.panner) {
        strip.panner.pan.setTargetAtTime(clamp(Number(cfg?.pan ?? 0), -1, 1), now, 0.015);
      }

      // Live Sidechain Ducking (explicit bus sidechain OR music/game auto-ducking against dialogue)
      let duckLin = 1;
      let attackSec = 0.025;
      let releaseSec = 0.25;
      if (cfg?.sidechain_source_bus_id) {
        const srcBus = this.buses.get(String(cfg.sidechain_source_bus_id).toLowerCase());
        const srcDb = srcBus ? srcBus.currentRmsDb : -96;
        const thresh = Number(cfg.duck_threshold_db ?? -28);
        if (srcDb > thresh) {
          duckLin = dbToLinear(clamp(Number(cfg.duck_amount_db ?? -12), -36, 0));
        }
        attackSec = clamp(Number(cfg.duck_attack_ms ?? 25) / 1000, 0.005, 0.5);
        releaseSec = clamp(Number(cfg.duck_release_ms ?? 250) / 1000, 0.02, 2.0);
      } else if (busId === "music" || busId === "game") {
        // Also support track-level auto_duck if any active track on this bus enables auto_duck
        const autoDuckTracks = (project?.tracks || []).filter(
          (t) => t && t.auto_duck && String(t.bus_id || t.role || "").toLowerCase() === busId
        );
        if (autoDuckTracks.length > 0 && dialogueRmsDb > -30) {
          const minDuck = Math.min(...autoDuckTracks.map((t) => Number(t.duck_amount_db ?? -12)));
          duckLin = dbToLinear(clamp(minDuck, -36, 0));
        }
      }
      const curDuck = strip.duckGain.gain.value;
      strip.duckGain.gain.setTargetAtTime(duckLin, now, duckLin < curDuck ? attackSec : releaseSec);
    }
  }

  /**
   * Synchronizes all active Web Audio clip channels to `playheadMs` and `playing` state.
   * Call once per animation frame during playback or on seek/edit.
   * Accepts an optional pre-evaluated `frame` from `evaluateProjectFrame(project, playheadMs)`
   * to avoid evaluating twice per frame.
   */
  sync(project, playheadMs, playing, globalRate = 1.0, frame = null) {
    this.playing = Boolean(playing);
    if (!playing) {
      for (const ch of this.channels.values()) {
        ch.stopPlayback();
      }
      return;
    }

    if (!this.ensureContext()) return;
    this.updateBusesAndMaster(project);

    const evaluated = frame || evaluateProjectFrame(project, playheadMs);
    const instances = evaluated.audioInstances || [];
    const activeIds = new Set();
    const nowCtx = this.ctx.currentTime;

    for (const inst of instances) {
      if (!inst || !inst.assetId) continue;
      activeIds.add(inst.clipId);

      // Use AudioBuffer for short audio-only SFX/music clips (or reversed clips); streaming <audio> for video/long files
      const asset = (project.assets || []).find((a) => a.id === inst.assetId);
      const preferBuffer =
        asset &&
        asset.kind === "audio" &&
        (asset.duration_ms || 0) > 0 &&
        (asset.duration_ms || 0) <= 180000;

      if (preferBuffer && !this.bufferCache.has(inst.assetId)) {
        this.preloadAudioBuffer(inst.assetId, inst.url);
      }

      const bufEntry = this.bufferCache.get(inst.assetId);
      const useBuffer = Boolean(preferBuffer && bufEntry?.status === "ready" && bufEntry.buffer);

      let ch = this.channels.get(inst.clipId);
      if (!ch || ch.url !== inst.url || ch.isStreaming === useBuffer) {
        if (ch) ch.dispose();
        ch = new ClipAudioChannel(this.ctx, inst.clipId, inst.assetId, inst.url, !useBuffer);
        this.channels.set(inst.clipId, ch);
      }

      // Route to target bus
      const targetBusId = String(inst.busId || "dialogue").toLowerCase();
      if (ch.currentBusId !== targetBusId) {
        try {
          ch.outputNode.disconnect();
        } catch {
          // ignore
        }
        const bus = this.getOrCreateBus(targetBusId);
        if (bus) {
          ch.outputNode.connect(bus.input);
          ch.currentBusId = targetBusId;
        }
      }

      // Update DSP parameters smoothly (including per-component L/R channel config & component EQ/cleanup)
      const comps = Array.isArray(inst.audioComponents) ? inst.audioComponents : [];
      ch.applyChannelMode(inst.channelMode, inst.invertPhase, comps);
      const mergedEq = Array.isArray(inst.eqBands) ? [...inst.eqBands] : [];
      const mergedFx = Array.isArray(inst.audioFx) ? [...inst.audioFx] : [];
      for (const comp of comps) {
        if (!comp || comp.enabled === false) continue;
        const chTag = String(comp.channel || "left").toLowerCase() === "right" ? "right" : "left";
        if (comp.eq_enabled && Array.isArray(comp.eq_bands)) {
          for (const b of comp.eq_bands) mergedEq.push({ ...b, channel: chTag });
        }
        if (Number(comp.voice_isolation) > 0.02) mergedFx.push({ kind: "voice_isolation", enabled: true, amount: Number(comp.voice_isolation) });
        if (Number(comp.noise_removal) > 0.02) mergedFx.push({ kind: "noise_removal", enabled: true, amount: Number(comp.noise_removal) });
        if (Number(comp.hum_removal) > 0.02) mergedFx.push({ kind: "hum_removal", enabled: true, amount: Number(comp.hum_removal), freq_hz: 60 });
      }
      ch.applyEqBands(mergedEq);
      ch.applyAudioFx(mergedFx, this.irCache);

      // Apply event gain + volume envelope + equal-power crossfade/corner fade
      ch.gainNode.gain.setTargetAtTime(clamp(inst.linearGain, 0, 8), nowCtx, 0.01);
      if (ch.panner) {
        ch.panner.pan.setTargetAtTime(clamp(inst.pan, -1, 1), nowCtx, 0.01);
      }

      // Playback rate + pitch shift
      const pitchFactor = inst.pitchSemitones ? Math.pow(2, inst.pitchSemitones / 12) : 1;
      const effRate = clamp(Math.abs(inst.speedRate * globalRate), 0.1, 8.0);
      const targetSrcSec = Math.max(0, inst.sourceTimeMs / 1000);

      if (useBuffer) {
        const buf = inst.reversed ? this.getReversedBuffer(inst.assetId) : bufEntry.buffer;
        if (buf) {
          const desiredOffset = inst.reversed
            ? clamp(buf.duration - targetSrcSec, 0, Math.max(0, buf.duration - 0.01))
            : clamp(targetSrcSec, 0, Math.max(0, buf.duration - 0.01));
          const expectedNow = ch.bufferOffsetSec + (nowCtx - ch.bufferStartedAtCtx) * effRate;
          const drift = Math.abs(expectedNow - desiredOffset);

          if (!ch.bufferPlaying || drift > 0.08) {
            ch.stopPlayback();
            const srcNode = this.ctx.createBufferSource();
            srcNode.buffer = buf;
            srcNode.playbackRate.value = effRate * (inst.preservePitch ? 1 : pitchFactor);
            if (inst.pitchSemitones && "detune" in srcNode) {
              srcNode.detune.value = inst.pitchSemitones * 100;
            }
            srcNode.connect(ch.inputGain);
            try {
              srcNode.start(nowCtx, desiredOffset);
              ch.bufferSource = srcNode;
              ch.bufferStartedAtCtx = nowCtx;
              ch.bufferOffsetSec = desiredOffset;
              ch.bufferPlaying = true;
              srcNode.onended = () => {
                if (ch.bufferSource === srcNode) ch.bufferPlaying = false;
              };
            } catch {
              ch.bufferPlaying = false;
            }
          } else if (ch.bufferSource) {
            ch.bufferSource.playbackRate.setTargetAtTime(effRate, nowCtx, 0.02);
          }
        }
      } else if (ch.element) {
        const el = ch.element;
        if ("preservesPitch" in el) el.preservesPitch = Boolean(inst.preservePitch);
        else if ("webkitPreservesPitch" in el) el.webkitPreservesPitch = Boolean(inst.preservePitch);

        const clampedRate = clamp(effRate, 0.25, 4.0);
        if (Math.abs(el.playbackRate - clampedRate) > 0.02) {
          el.playbackRate = clampedRate;
        }
        if (Number.isFinite(el.duration) && el.duration > 0) {
          const safeT = clamp(targetSrcSec, 0, Math.max(0, el.duration - 0.02));
          if (Math.abs(el.currentTime - safeT) > 0.09) {
            el.currentTime = safeT;
          }
        }
        if (el.paused) {
          el.play().catch(() => {});
        }
      }
    }

    // Pause inactive channels cleanly (keep pooled channels warm for instant re-entry)
    for (const [cid, ch] of this.channels.entries()) {
      if (!activeIds.has(cid)) {
        ch.stopPlayback();
      }
    }
  }

  /**
   * 60ms Audio Scrubbing grain when user drags the playhead or skims the timeline.
   */
  scrubAt(project, timeMs) {
    if (!this.scrubEnabled || this.playing || this.muted) return;
    const perfNow = performance.now();
    if (perfNow - this.lastScrubTs < 55) return;
    this.lastScrubTs = perfNow;

    if (!this.ensureContext()) return;
    const frame = evaluateProjectFrame(project, timeMs);
    const nowCtx = this.ctx.currentTime;
    const grainSec = 0.06;

    for (const inst of (frame.audioInstances || []).slice(0, 4)) {
      const entry = this.bufferCache.get(inst.assetId);
      if (entry?.status === "ready" && entry.buffer) {
        const src = this.ctx.createBufferSource();
        src.buffer = entry.buffer;
        const env = this.ctx.createGain();
        const peak = clamp(inst.linearGain * 0.75, 0, 1.2);
        env.gain.setValueAtTime(0.0001, nowCtx);
        env.gain.linearRampToValueAtTime(peak, nowCtx + 0.012);
        env.gain.setValueAtTime(peak, nowCtx + grainSec - 0.015);
        env.gain.linearRampToValueAtTime(0.0001, nowCtx + grainSec);
        src.connect(env);
        env.connect(this.masterBusIn);
        const off = clamp(inst.sourceTimeMs / 1000, 0, Math.max(0, entry.buffer.duration - grainSec));
        try {
          src.start(nowCtx, off, grainSec);
        } catch {
          // ignore
        }
      } else {
        // Streaming element micro-scrub pulse (60ms)
        let ch = this.channels.get(inst.clipId);
        if (ch?.element && Number.isFinite(ch.element.duration) && ch.element.duration > 0) {
          const el = ch.element;
          el.currentTime = clamp(inst.sourceTimeMs / 1000, 0, Math.max(0, el.duration - 0.05));
          ch.gainNode.gain.setTargetAtTime(clamp(inst.linearGain * 0.75, 0, 1.2), nowCtx, 0.005);
          el.play().catch(() => {});
          setTimeout(() => {
            if (!this.playing && ch.element === el && !el.paused) {
              el.pause();
            }
          }, 60);
        }
      }
    }
  }

  pauseAll() {
    this.playing = false;
    for (const ch of this.channels.values()) {
      ch.stopPlayback();
    }
  }

  dispose() {
    this.pauseAll();
    for (const ch of this.channels.values()) ch.dispose();
    this.channels.clear();
    for (const bus of this.buses.values()) bus.dispose();
    this.buses.clear();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.initialized = false;
  }
}

// =============================================================================
// Interactive 8-Band Parametric EQ Graph UI (VEGAS Modern Equalizer style)
// =============================================================================

const MIN_FREQ = 20;
const MAX_FREQ = 20000;
const MIN_DB = -24;
const MAX_DB = 24;

function freqToNormX(freq) {
  return Math.log(clamp(freq, MIN_FREQ, MAX_FREQ) / MIN_FREQ) / Math.log(MAX_FREQ / MIN_FREQ);
}

function normXToFreq(nx) {
  return MIN_FREQ * Math.pow(MAX_FREQ / MIN_FREQ, clamp(nx, 0, 1));
}

function dbToNormY(db) {
  return 1 - (clamp(db, MIN_DB, MAX_DB) - MIN_DB) / (MAX_DB - MIN_DB);
}

function normYToDb(ny) {
  return MAX_DB - clamp(ny, 0, 1) * (MAX_DB - MIN_DB);
}

function fmtFreq(hz) {
  return hz >= 1000 ? `${(hz / 1000).toFixed(hz >= 10000 ? 1 : 2)} kHz` : `${Math.round(hz)} Hz`;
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
 * Renders the interactive 8-band logarithmic Parametric EQ UI inside `container`.
 *
 * Features:
 * - Logarithmic 20Hz–20kHz canvas graph with live FFT spectrum analyser (toggleable)
 * - Double-click empty graph to add band (up to 8); drag node for freq/gain; mouse wheel for Q
 * - Band Type (HPF/LS/Bell/Notch/HS/LPF), L/R/M/S/Stereo routing, per-band bypass
 * - Global Bypass, A/B Compare + Copy A->B, and all 8 Creator Presets
 *
 * Callbacks:
 *   { onLive(bands, enabled), onCommit(bands, enabled), onBypassToggle(enabled) }
 *
 * Returns `{ destroy(), updateBands(bands, enabled), setAnalyser(analyser) }`.
 */
export function renderParametricEqUi(container, initialBands = [], initialAnalyser = null, callbacks = {}) {
  container.innerHTML = "";

  let stateA = (Array.isArray(initialBands) && initialBands.length > 0 ? initialBands : defaultEqBands())
    .slice(0, 8)
    .map((b, i) => normalizeEqBand(b, i));
  let stateB = stateA.map((b) => ({ ...b }));
  let activeSlot = "A";
  let eqEnabled = callbacks.enabled !== false;
  let showFft = true;
  let analyser = initialAnalyser;
  let selectedIdx = stateA.length > 0 ? 0 : -1;
  let dragIdx = -1;
  let hoverIdx = -1;
  let rafId = 0;
  let fftBins = null;

  const getBands = () => (activeSlot === "A" ? stateA : stateB);
  const setBands = (next) => {
    if (activeSlot === "A") stateA = next;
    else stateB = next;
  };

  const emitLive = () => {
    callbacks.onLive?.(getBands().map((b) => ({ ...b })), eqEnabled);
  };
  const emitCommit = () => {
    callbacks.onCommit?.(getBands().map((b) => ({ ...b })), eqEnabled);
  };

  // Top toolbar: Preset picker, Bypass, A/B Compare, FFT toggle
  const presetSel = el("select", {
    class: "eq-select",
    style: "flex:1;min-width:120px;height:28px;padding:0 8px;border-radius:5px;border:1px solid var(--border);background:var(--bg-control);color:var(--text);font-size:12px;",
    "aria-label": "EQ Preset",
    "data-tip": "Creator EQ Presets::Apply an editable starting voice or effect EQ curve",
    onChange: (e) => {
      const key = e.target.value;
      if (!key || !EQ_PRESETS[key]) return;
      const next = EQ_PRESETS[key].map((b, i) => normalizeEqBand(b, i));
      setBands(next);
      selectedIdx = next.length > 0 ? 0 : -1;
      eqEnabled = true;
      updateToolbarState();
      renderBandControls();
      drawGraph();
      emitLive();
      emitCommit();
    },
  }, [
    el("option", { value: "", text: "EQ Presets…" }),
    ...Object.keys(EQ_PRESETS).map((name) => el("option", { value: name, text: name })),
  ]);

  const bypassBtn = el("button", {
    type: "button",
    style: "height:28px;padding:0 10px;border-radius:5px;border:1px solid var(--border);background:var(--bg-control);color:var(--text);font-size:12px;font-weight:600;cursor:pointer;",
    "data-tip": "Bypass EQ::Toggle the entire 8-band Parametric EQ on or off",
    onClick: () => {
      eqEnabled = !eqEnabled;
      updateToolbarState();
      drawGraph();
      callbacks.onBypassToggle?.(eqEnabled);
      emitLive();
      emitCommit();
    },
  });

  const abBtn = el("button", {
    type: "button",
    style: "height:28px;padding:0 10px;border-radius:5px;border:1px solid var(--border);background:var(--bg-control);color:var(--text);font-size:12px;font-weight:600;cursor:pointer;",
    "data-tip": "A/B Compare::Switch between EQ Curve A and Curve B for instant comparison",
    onClick: () => {
      activeSlot = activeSlot === "A" ? "B" : "A";
      selectedIdx = Math.min(selectedIdx, getBands().length - 1);
      updateToolbarState();
      renderBandControls();
      drawGraph();
      emitLive();
      emitCommit();
    },
  });

  const copyAbBtn = el("button", {
    type: "button",
    text: "A→B",
    style: "height:28px;padding:0 8px;border-radius:5px;border:1px solid var(--border);background:var(--bg-control);color:var(--text-sec);font-size:12px;cursor:pointer;",
    "data-tip": "Copy Current Curve to Other Slot::Clone active A/B settings into the alternate comparison slot",
    onClick: () => {
      if (activeSlot === "A") stateB = stateA.map((b) => ({ ...b }));
      else stateA = stateB.map((b) => ({ ...b }));
    },
  });

  const fftBtn = el("button", {
    type: "button",
    text: "FFT",
    style: "height:28px;padding:0 8px;border-radius:5px;border:1px solid var(--border);background:var(--bg-control);color:var(--text);font-size:12px;cursor:pointer;",
    "data-tip": "Live Spectrum Analyser::Toggle real-time FFT spectrum overlay (turn off to save GPU)",
    onClick: () => {
      showFft = !showFft;
      updateToolbarState();
      drawGraph();
    },
  });

  const toolbar = el("div", {
    style: "display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:8px;",
  }, [presetSel, bypassBtn, abBtn, copyAbBtn, fftBtn]);

  // Interactive Canvas Graph
  const canvasWrap = el("div", {
    style: "position:relative;width:100%;height:196px;border-radius:6px;border:1px solid var(--border);background:var(--bg-well);overflow:hidden;",
  });
  const canvas = el("canvas", {
    style: "width:100%;height:100%;display:block;cursor:crosshair;",
    "aria-label": "8-Band Parametric EQ Graph",
    "data-tip": "Parametric EQ Graph::Double-click to add band · Drag node for Freq/Gain · Wheel over node for Q",
  });
  const hudEl = el("div", {
    style: "position:absolute;top:6px;right:8px;padding:2px 7px;border-radius:4px;background:var(--bg-elevated);border:1px solid var(--border);color:var(--text-sec);font-family:var(--font-mono);font-size:12px;pointer-events:none;",
    text: "Double-click to add band",
  });
  canvasWrap.appendChild(canvas);
  canvasWrap.appendChild(hudEl);

  // Band selector pills + selected band parameter editor
  const bandStrip = el("div", {
    style: "display:flex;flex-wrap:wrap;gap:4px;margin-top:8px;",
  });
  const bandDetail = el("div", {
    style: "margin-top:8px;padding-top:8px;border-top:1px solid var(--border);display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:12px;",
  });

  const root = el("div", { class: "parametric-eq-ui" }, [toolbar, canvasWrap, bandStrip, bandDetail]);
  container.appendChild(root);

  function updateToolbarState() {
    bypassBtn.textContent = eqEnabled ? "On" : "Bypassed";
    bypassBtn.style.background = eqEnabled ? "var(--brand)" : "var(--bg-control)";
    bypassBtn.style.color = eqEnabled ? "var(--brand-ink)" : "var(--text-dim)";
    bypassBtn.style.borderColor = eqEnabled ? "var(--brand)" : "var(--border)";

    abBtn.textContent = `Slot ${activeSlot}`;
    abBtn.style.borderColor = activeSlot === "B" ? "var(--brand)" : "var(--border)";
    copyAbBtn.textContent = activeSlot === "A" ? "A→B" : "B→A";

    fftBtn.style.borderColor = showFft ? "var(--brand)" : "var(--border)";
    fftBtn.style.color = showFft ? "var(--text)" : "var(--text-dim)";
  }

  function renderBandControls() {
    const bands = getBands();
    bandStrip.innerHTML = "";
    bands.forEach((b, idx) => {
      const active = idx === selectedIdx;
      const col = BAND_COLORS[idx % BAND_COLORS.length];
      const pill = el("button", {
        type: "button",
        text: `${idx + 1} · ${fmtFreq(b.freq_hz)}`,
        style: `height:26px;padding:0 8px;border-radius:4px;border:1px solid ${active ? col : "var(--border)"};background:${active ? "var(--bg-selected)" : "var(--bg-control)"};color:${b.enabled ? "var(--text)" : "var(--text-dim)"};font-family:var(--font-mono);font-size:12px;cursor:pointer;opacity:${b.enabled ? 1 : 0.6};`,
        "data-tip": `Band ${idx + 1}::Click to edit (${b.filter_type}, ${fmtFreq(b.freq_hz)}, ${b.gain_db.toFixed(1)} dB, Q ${b.q.toFixed(2)})`,
        onClick: () => {
          selectedIdx = idx;
          renderBandControls();
          drawGraph();
        },
      });
      bandStrip.appendChild(pill);
    });

    if (bands.length < 8) {
      bandStrip.appendChild(
        el("button", {
          type: "button",
          text: "+ Band",
          style: "height:26px;padding:0 8px;border-radius:4px;border:1px dashed var(--border-strong);background:transparent;color:var(--text-sec);font-size:12px;cursor:pointer;",
          "data-tip": "Add EQ Band::Add a new parametric filter node (up to 8 bands)",
          onClick: () => {
            const next = [...bands, normalizeEqBand({ enabled: true, filter_type: "bell", freq_hz: 1000, gain_db: 0, q: 1.2 }, bands.length)];
            setBands(next);
            selectedIdx = next.length - 1;
            renderBandControls();
            drawGraph();
            emitLive();
            emitCommit();
          },
        })
      );
    }

    bandDetail.innerHTML = "";
    const cur = bands[selectedIdx];
    if (!cur) {
      bandDetail.appendChild(el("div", { style: "grid-column:1/-1;color:var(--text-dim);font-size:12px;", text: "Double-click the graph or click + Band to add an EQ node." }));
      return;
    }

    const mkField = (label, ctrl) =>
      el("label", { style: "display:flex;flex-direction:column;gap:4px;color:var(--text-sec);font-size:12px;" }, [
        el("span", { text: label }),
        ctrl,
      ]);

    const inpStyle = "height:28px;padding:0 8px;border-radius:5px;border:1px solid var(--border);background:var(--bg-control);color:var(--text);font-family:var(--font-mono);font-size:12px;";

    const typeSel = el("select", {
      style: inpStyle,
      onChange: (e) => {
        cur.filter_type = e.target.value;
        drawGraph();
        emitLive();
        emitCommit();
      },
    }, EQ_FILTER_TYPES.map((t) => el("option", { value: t.id, text: t.label, selected: cur.filter_type === t.id })));

    const chSel = el("select", {
      style: inpStyle,
      onChange: (e) => {
        cur.channel = e.target.value;
        drawGraph();
        emitLive();
        emitCommit();
      },
    }, EQ_CHANNELS.map((c) => el("option", { value: c.id, text: c.label, selected: cur.channel === c.id })));

    const freqInp = el("input", {
      type: "number",
      min: 20,
      max: 20000,
      step: 1,
      value: Math.round(cur.freq_hz),
      style: inpStyle,
      onChange: (e) => {
        cur.freq_hz = clamp(parseFloat(e.target.value) || 1000, 20, 20000);
        renderBandControls();
        drawGraph();
        emitLive();
        emitCommit();
      },
    });

    const gainInp = el("input", {
      type: "number",
      min: -24,
      max: 24,
      step: 0.1,
      value: cur.gain_db.toFixed(1),
      style: inpStyle,
      onChange: (e) => {
        cur.gain_db = clamp(parseFloat(e.target.value) || 0, -24, 24);
        drawGraph();
        emitLive();
        emitCommit();
      },
    });

    const qInp = el("input", {
      type: "number",
      min: 0.15,
      max: 18,
      step: 0.05,
      value: cur.q.toFixed(2),
      style: inpStyle,
      onChange: (e) => {
        cur.q = clamp(parseFloat(e.target.value) || 1.2, 0.15, 18);
        drawGraph();
        emitLive();
        emitCommit();
      },
    });

    const actRow = el("div", { style: "display:flex;gap:6px;align-items:flex-end;" }, [
      el("button", {
        type: "button",
        text: cur.enabled ? "Band On" : "Band Off",
        style: `flex:1;height:28px;border-radius:5px;border:1px solid ${cur.enabled ? "var(--brand)" : "var(--border)"};background:var(--bg-control);color:var(--text);font-size:12px;cursor:pointer;`,
        onClick: () => {
          cur.enabled = !cur.enabled;
          renderBandControls();
          drawGraph();
          emitLive();
          emitCommit();
        },
      }),
      el("button", {
        type: "button",
        text: "Delete",
        style: "height:28px;padding:0 10px;border-radius:5px;border:1px solid var(--border);background:var(--bg-control);color:var(--accent);font-size:12px;cursor:pointer;",
        onClick: () => {
          const next = bands.filter((_, i) => i !== selectedIdx);
          setBands(next);
          selectedIdx = Math.min(selectedIdx, next.length - 1);
          renderBandControls();
          drawGraph();
          emitLive();
          emitCommit();
        },
      }),
    ]);

    bandDetail.appendChild(mkField("Filter Type", typeSel));
    bandDetail.appendChild(mkField("Channel Routing", chSel));
    bandDetail.appendChild(mkField("Frequency (Hz)", freqInp));
    bandDetail.appendChild(mkField("Gain (dB)", gainInp));
    bandDetail.appendChild(mkField("Q / Bandwidth", qInp));
    bandDetail.appendChild(actRow);
  }

  function canvasMetrics() {
    const r = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(240, Math.round(r.width * dpr));
    const h = Math.max(150, Math.round(r.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    return { w, h, dpr, padL: 34 * dpr, padR: 12 * dpr, padT: 14 * dpr, padB: 22 * dpr };
  }

  function drawGraph() {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { w, h, dpr, padL, padR, padT, padB } = canvasMetrics();
    const plotW = Math.max(10, w - padL - padR);
    const plotH = Math.max(10, h - padT - padB);
    const cs = getComputedStyle(document.documentElement);
    const bgWell = cs.getPropertyValue("--bg-well").trim() || "#060608";
    const borderCol = cs.getPropertyValue("--border").trim() || "#27272F";
    const brandCol = cs.getPropertyValue("--brand").trim() || "#4D9BFF";
    const textDim = cs.getPropertyValue("--text-dim").trim() || "#A1A5B2";
    const textCol = cs.getPropertyValue("--text").trim() || "#F5F5F7";

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = bgWell;
    ctx.fillRect(0, 0, w, h);

    // 1. Frequency & dB grid
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = Math.max(1, dpr * 0.8);
    ctx.font = `${Math.round(11 * dpr)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = textDim;

    const gridFreqs = [30, 60, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (const f of gridFreqs) {
      const gx = padL + freqToNormX(f) * plotW;
      ctx.beginPath();
      ctx.moveTo(gx, padT);
      ctx.lineTo(gx, padT + plotH);
      ctx.stroke();
      const lbl = f >= 1000 ? `${f / 1000}k` : String(f);
      ctx.fillText(lbl, gx, padT + plotH + 4 * dpr);
    }

    const gridDbs = [-18, -12, -6, 0, 6, 12, 18];
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const db of gridDbs) {
      const gy = padT + dbToNormY(db) * plotH;
      ctx.save();
      if (db === 0) {
        ctx.strokeStyle = textDim;
        ctx.globalAlpha = 0.55;
      }
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(padL + plotW, gy);
      ctx.stroke();
      ctx.restore();
      if (db % 12 === 0) {
        ctx.fillText(db > 0 ? `+${db}` : String(db), padL - 5 * dpr, gy);
      }
    }

    // 2. Live FFT Spectrum Analyser
    if (showFft && analyser) {
      const binCount = analyser.frequencyBinCount;
      if (!fftBins || fftBins.length !== binCount) {
        fftBins = new Uint8Array(binCount);
      }
      analyser.getByteFrequencyData(fftBins);
      const sr = analyser.context?.sampleRate || 48000;
      const nyquist = sr * 0.5;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(padL, padT + plotH);
      const steps = 96;
      for (let i = 0; i <= steps; i++) {
        const nx = i / steps;
        const freq = normXToFreq(nx);
        const bin = clamp(Math.round((freq / nyquist) * binCount), 0, binCount - 1);
        const mag = fftBins[bin] / 255;
        const x = padL + nx * plotW;
        const y = padT + plotH - mag * plotH * 0.88;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(padL + plotW, padT + plotH);
      ctx.closePath();
      ctx.fillStyle = brandCol;
      ctx.globalAlpha = 0.14;
      ctx.fill();
      ctx.restore();
    }

    const bands = getBands();
    const sr = analyser?.context?.sampleRate || 48000;

    // 3. Selected band individual curve highlight
    if (selectedIdx >= 0 && bands[selectedIdx]?.enabled) {
      const sb = bands[selectedIdx];
      const col = BAND_COLORS[selectedIdx % BAND_COLORS.length];
      ctx.save();
      ctx.beginPath();
      const zeroY = padT + dbToNormY(0) * plotH;
      ctx.moveTo(padL, zeroY);
      const steps = 128;
      for (let i = 0; i <= steps; i++) {
        const nx = i / steps;
        const db = computeBandMagnitudeDb(sb, normXToFreq(nx), sr);
        ctx.lineTo(padL + nx * plotW, padT + dbToNormY(db) * plotH);
      }
      ctx.lineTo(padL + plotW, zeroY);
      ctx.closePath();
      ctx.fillStyle = col;
      ctx.globalAlpha = eqEnabled ? 0.18 : 0.06;
      ctx.fill();
      ctx.restore();
    }

    // 4. Summed EQ Frequency Response Curve
    ctx.save();
    ctx.beginPath();
    const curveSteps = 160;
    for (let i = 0; i <= curveSteps; i++) {
      const nx = i / curveSteps;
      const db = eqEnabled ? computeEqMagnitudeDb(bands, normXToFreq(nx), sr) : 0;
      const x = padL + nx * plotW;
      const y = padT + dbToNormY(db) * plotH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = eqEnabled ? brandCol : textDim;
    ctx.lineWidth = 2.2 * dpr;
    ctx.stroke();
    ctx.restore();

    // 5. Draggable Band Nodes
    bands.forEach((b, idx) => {
      const nx = freqToNormX(b.freq_hz);
      const ny =
        b.filter_type === "high_pass" || b.filter_type === "low_pass" || b.filter_type === "notch"
          ? dbToNormY(0)
          : dbToNormY(b.gain_db);
      const cx = padL + nx * plotW;
      const cy = padT + ny * plotH;
      const col = BAND_COLORS[idx % BAND_COLORS.length];
      const isSel = idx === selectedIdx;
      const isHov = idx === hoverIdx;
      const r = (isSel ? 8.5 : isHov ? 7.5 : 6.5) * dpr;

      ctx.save();
      ctx.globalAlpha = eqEnabled && b.enabled ? 1 : 0.4;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = isSel ? col : bgWell;
      ctx.fill();
      ctx.lineWidth = 2 * dpr;
      ctx.strokeStyle = col;
      ctx.stroke();

      ctx.fillStyle = isSel ? "#060608" : textCol;
      ctx.font = `700 ${Math.round(9.5 * dpr)}px "Segoe UI", sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(idx + 1), cx, cy + 0.5 * dpr);
      ctx.restore();
    });
  }

  function pointerToPlot(e) {
    const r = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const px = (e.clientX - r.left) * dpr;
    const py = (e.clientY - r.top) * dpr;
    const { w, h, padL, padR, padT, padB } = canvasMetrics();
    const plotW = Math.max(10, w - padL - padR);
    const plotH = Math.max(10, h - padT - padB);
    return { px, py, dpr, padL, padT, plotW, plotH, nx: clamp((px - padL) / plotW, 0, 1), ny: clamp((py - padT) / plotH, 0, 1) };
  }

  function hitTestNode(px, py, padL, padT, plotW, plotH, dpr) {
    const bands = getBands();
    let best = -1;
    let bestDist = 14 * dpr;
    for (let i = 0; i < bands.length; i++) {
      const b = bands[i];
      const cx = padL + freqToNormX(b.freq_hz) * plotW;
      const ny =
        b.filter_type === "high_pass" || b.filter_type === "low_pass" || b.filter_type === "notch"
          ? dbToNormY(0)
          : dbToNormY(b.gain_db);
      const cy = padT + ny * plotH;
      const d = Math.hypot(px - cx, py - cy);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    return best;
  }

  function updateHud(band) {
    if (!band) {
      hudEl.textContent = "Double-click to add band";
      return;
    }
    const sign = band.gain_db >= 0 ? "+" : "";
    hudEl.textContent = `${fmtFreq(band.freq_hz)} · ${sign}${band.gain_db.toFixed(1)} dB · Q ${band.q.toFixed(2)}`;
  }

  canvas.addEventListener("pointerdown", (e) => {
    const m = pointerToPlot(e);
    const hit = hitTestNode(m.px, m.py, m.padL, m.padT, m.plotW, m.plotH, m.dpr);
    if (hit >= 0) {
      selectedIdx = hit;
      dragIdx = hit;
      canvas.setPointerCapture(e.pointerId);
      updateHud(getBands()[hit]);
      renderBandControls();
      drawGraph();
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    const m = pointerToPlot(e);
    if (dragIdx >= 0) {
      const b = getBands()[dragIdx];
      if (!b) return;
      b.freq_hz = Math.round(normXToFreq(m.nx));
      if (b.filter_type !== "high_pass" && b.filter_type !== "low_pass" && b.filter_type !== "notch") {
        b.gain_db = Math.round(normYToDb(m.ny) * 10) / 10;
      }
      updateHud(b);
      drawGraph();
      emitLive();
      return;
    }
    const hit = hitTestNode(m.px, m.py, m.padL, m.padT, m.plotW, m.plotH, m.dpr);
    if (hit !== hoverIdx) {
      hoverIdx = hit;
      canvas.style.cursor = hit >= 0 ? "grab" : "crosshair";
      updateHud(hit >= 0 ? getBands()[hit] : getBands()[selectedIdx]);
      drawGraph();
    }
  });

  const endDrag = () => {
    if (dragIdx >= 0) {
      dragIdx = -1;
      renderBandControls();
      emitCommit();
    }
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);

  canvas.addEventListener("dblclick", (e) => {
    const bands = getBands();
    if (bands.length >= 8) return;
    const m = pointerToPlot(e);
    const newBand = normalizeEqBand({
      enabled: true,
      filter_type: "bell",
      freq_hz: Math.round(normXToFreq(m.nx)),
      gain_db: Math.round(normYToDb(m.ny) * 10) / 10,
      q: 1.4,
      channel: "stereo",
    }, bands.length);
    const next = [...bands, newBand];
    setBands(next);
    selectedIdx = next.length - 1;
    updateHud(newBand);
    renderBandControls();
    drawGraph();
    emitLive();
    emitCommit();
  });

  canvas.addEventListener(
    "wheel",
    (e) => {
      const m = pointerToPlot(e);
      const hit = hitTestNode(m.px, m.py, m.padL, m.padT, m.plotW, m.plotH, m.dpr);
      const idx = hit >= 0 ? hit : selectedIdx;
      const b = getBands()[idx];
      if (!b) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      b.q = clamp(Math.round(b.q * factor * 100) / 100, 0.15, 18);
      updateHud(b);
      renderBandControls();
      drawGraph();
      emitLive();
      emitCommit();
    },
    { passive: false }
  );

  // Live FFT animation loop
  let destroyed = false;
  const tickFft = () => {
    if (destroyed) return;
    if (showFft && analyser) {
      drawGraph();
    }
    rafId = requestAnimationFrame(tickFft);
  };
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => drawGraph()) : null;
  ro?.observe(canvasWrap);

  updateToolbarState();
  renderBandControls();
  updateHud(getBands()[selectedIdx]);
  drawGraph();
  rafId = requestAnimationFrame(tickFft);

  return {
    destroy() {
      destroyed = true;
      cancelAnimationFrame(rafId);
      ro?.disconnect();
    },
    updateBands(nextBands, nextEnabled = eqEnabled) {
      const norm = (Array.isArray(nextBands) ? nextBands : []).slice(0, 8).map((b, i) => normalizeEqBand(b, i));
      setBands(norm);
      eqEnabled = Boolean(nextEnabled);
      selectedIdx = Math.min(selectedIdx, norm.length - 1);
      updateToolbarState();
      renderBandControls();
      drawGraph();
    },
    setAnalyser(nextAnalyser) {
      analyser = nextAnalyser;
    },
  };
}
