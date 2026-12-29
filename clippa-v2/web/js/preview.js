// Live GPU Video Stage, Web Audio GainNode + Peak-Hold VU Meter,
// Multi-Stroke Canvas Overlay with Full 1:1 Track Motion & Transitions,
// and Rotated Direct-Manipulation Gizmo with Rotation & Anchor handles.

import { evaluateMotion, identityMotion } from "./motion.js";

export function resolveSubStyle(project, sub) {
  let base = project.default_style;
  if (sub.style_override) {
    base = sub.style_override;
  } else if (sub.speaker_id) {
    const sp = project.speakers.find((s) => s.id === sub.speaker_id);
    if (sp) base = sp.style;
  } else if (sub.track_id) {
    const tr = project.tracks.find((t) => t.id === sub.track_id);
    if (tr) base = tr.style;
  }
  const st = structuredClone(base);
  if (sub.scream_active) {
    st.uppercase = true;
    st.font_size = Math.round((st.font_size || 50) * 1.24);
    if (!st.rotation_deg) st.rotation_deg = -3.5;
    st.kinetic = {
      ...(st.kinetic || {}),
      shake_amp_x: Math.max(st.kinetic?.shake_amp_x || 0, 5.5),
      shake_amp_y: Math.max(st.kinetic?.shake_amp_y || 0, 5.5),
      shake_rot_deg: Math.max(st.kinetic?.shake_rot_deg || 0, 2.2),
      shake_freq_hz: st.kinetic?.shake_freq_hz || 28,
    };
  }
  return st;
}

function trackIsVisible(project, trackId) {
  const anySolo = project.tracks.some((t) => t.kind !== "audio" && t.solo);
  const tr = project.tracks.find((t) => t.id === trackId);
  if (!tr) return true;
  if (!tr.visible || tr.muted) return false;
  if (anySolo && !tr.solo) return false;
  return true;
}

function hexToRgba(hex, alpha = 1) {
  const clean = (hex || "#FFFFFF").replace("#", "");
  if (clean.length < 6) return `rgba(255,255,255,${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha))})`;
}

function easeOutCubic(t) { const u = 1 - t; return 1 - u * u * u; }
function easeInCubic(t) { return t * t * t; }
function easeOutBack(t) { const c1 = 1.70158, c3 = c1 + 1, u = t - 1; return 1 + c3 * u * u * u + c1 * u * u; }
function bounceOut(t) {
  if (t < 1 / 2.75) return 7.5625 * t * t;
  if (t < 2 / 2.75) { const u = t - 1.5 / 2.75; return 7.5625 * u * u + 0.75; }
  if (t < 2.5 / 2.75) { const u = t - 2.25 / 2.75; return 7.5625 * u * u + 0.9375; }
  const u = t - 2.625 / 2.75;
  return 7.5625 * u * u + 0.984375;
}

function computeTransitionAnim(st, sub, nowMs) {
  const r = { opacity: 1, scale: 1, rot: 0, dx: 0, dy: 0, reveal: -1, karaoke: -1 };
  const tr = st.transition || {};
  const elapsed = nowMs - sub.start_ms;
  const rem = sub.end_ms - nowMs;
  const total = Math.max(100, sub.end_ms - sub.start_ms);

  if (tr.entry && tr.entry !== "none" && tr.entry_duration > 0 && elapsed < tr.entry_duration) {
    const t = Math.max(0, Math.min(1, elapsed / tr.entry_duration));
    if (tr.entry === "fade_in") r.opacity *= easeOutCubic(t);
    else if (tr.entry === "slide_left") r.dx -= 420 * (1 - easeOutCubic(t));
    else if (tr.entry === "slide_right") r.dx += 420 * (1 - easeOutCubic(t));
    else if (tr.entry === "slide_bottom") r.dy += 260 * (1 - easeOutCubic(t));
    else if (tr.entry === "slide_top") r.dy -= 260 * (1 - easeOutCubic(t));
    else if (tr.entry === "scale_up") r.scale *= easeOutBack(t);
    else if (tr.entry === "scale_down") r.scale *= 2 - easeOutCubic(t);
    else if (tr.entry === "bounce") r.dy += 240 * (1 - bounceOut(t));
    else if (tr.entry === "drop") r.dy -= 240 * (1 - bounceOut(t));
    else if (tr.entry === "rotate_in") r.rot += 90 * (1 - easeOutCubic(t));
    else if (tr.entry === "typewriter") r.reveal = Math.max(0, Math.floor(sub.text.length * t));
  }
  if (tr.entry === "karaoke") r.karaoke = Math.max(0, Math.min(1, elapsed / total));

  if (tr.exit && tr.exit !== "none" && tr.exit_duration > 0 && rem < tr.exit_duration) {
    const t = Math.max(0, Math.min(1, 1 - rem / tr.exit_duration));
    if (tr.exit === "fade_out") r.opacity *= 1 - easeInCubic(t);
    else if (tr.exit === "slide_left") r.dx -= 420 * easeInCubic(t);
    else if (tr.exit === "slide_right") r.dx += 420 * easeInCubic(t);
    else if (tr.exit === "slide_bottom") r.dy += 260 * easeInCubic(t);
    else if (tr.exit === "slide_top") r.dy -= 260 * easeInCubic(t);
    else if (tr.exit === "scale_up") r.scale *= 1 + easeInCubic(t);
    else if (tr.exit === "scale_down") r.scale *= 1 - 0.9 * easeInCubic(t);
    else if (tr.exit === "rotate_out") r.rot -= 90 * easeInCubic(t);
  }

  if (sub.fade_in_ms > 0 && elapsed < sub.fade_in_ms) {
    r.opacity *= Math.max(0, elapsed / sub.fade_in_ms);
  }
  if (sub.fade_out_ms > 0 && rem < sub.fade_out_ms) {
    r.opacity *= Math.max(0, rem / sub.fade_out_ms);
  }

  const k = st.kinetic || {};
  const ts = nowMs / 1000;
  if (k.shake_amp_x > 0 || k.shake_amp_y > 0) {
    const f = k.shake_freq_hz || 28;
    r.dx += Math.sin(ts * f * 6.283) * (k.shake_amp_x || 0);
    r.dy += Math.cos(ts * (f * 1.13) * 6.283) * (k.shake_amp_y || 0);
    r.rot += Math.sin(ts * f * 4.1) * (k.shake_rot_deg || 0);
  }
  if (k.wobble_amp_deg > 0) {
    r.rot += Math.sin(ts * (k.wobble_freq_hz || 3.5) * 6.283) * k.wobble_amp_deg;
  }
  if (k.pulse_amp > 0) {
    r.scale *= 1 + Math.sin(ts * (k.pulse_freq_hz || 2.5) * 6.283) * k.pulse_amp;
  }
  if (k.wave_amp_px > 0) {
    r.dy += Math.sin(ts * 2.8 * 6.283) * k.wave_amp_px;
  }
  return r;
}

export class PreviewStage {
  constructor(app) {
    this.app = app;
    this.video = document.getElementById("main-video");
    this.canvas = document.getElementById("overlay-canvas");
    this.ctx = this.canvas.getContext("2d");
    this.gizmoLayer = document.getElementById("stage-gizmo");
    this.stageFrame = document.getElementById("stage-frame");
    this.stageWrap = document.getElementById("stage-wrap");
    this.emptyEl = document.getElementById("stage-empty");

    this.vuL = document.getElementById("vu-l");
    this.vuR = document.getElementById("vu-r");
    this.peakL = 0;
    this.peakR = 0;
    this.peakDecayTs = performance.now();
    this.buildVuBars();

    this.loadedSrc = "";
    this.audioCtx = null;
    this.gainNode = null;
    this.analyserL = null;
    this.analyserR = null;
    this.vuDataL = null;
    this.vuDataR = null;
    this.audioWired = false;

    this.activeGizmo = null;
    this.drag = null;
    this.snapX = false;
    this.snapY = false;

    this.wireVideoEvents();
    this.wireGizmoPointer();
    this.wireDragDrop();
    this.resizeCanvas();
    new ResizeObserver(() => this.resizeCanvas()).observe(this.stageFrame);
  }

  buildVuBars() {
    this.segsL = [];
    this.segsR = [];
    for (let i = 0; i < 12; i++) {
      const sl = document.createElement("div");
      sl.className = "vu-seg" + (i >= 10 ? " clip" : i >= 8 ? " hot" : "");
      const sr = document.createElement("div");
      sr.className = "vu-seg" + (i >= 10 ? " clip" : i >= 8 ? " hot" : "");
      this.vuL.appendChild(sl);
      this.vuR.appendChild(sr);
      this.segsL.push(sl);
      this.segsR.push(sr);
    }
  }

  ensureWebAudio() {
    if (this.audioWired) {
      if (this.audioCtx?.state === "suspended") this.audioCtx.resume().catch(() => {});
      return;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.audioCtx = new AC();
      const src = this.audioCtx.createMediaElementSource(this.video);
      this.gainNode = this.audioCtx.createGain();
      this.gainNode.gain.value = this.app.muted ? 0 : this.app.volume;
      const split = this.audioCtx.createChannelSplitter(2);
      this.analyserL = this.audioCtx.createAnalyser();
      this.analyserR = this.audioCtx.createAnalyser();
      this.analyserL.fftSize = 256;
      this.analyserR.fftSize = 256;
      this.vuDataL = new Uint8Array(this.analyserL.frequencyBinCount);
      this.vuDataR = new Uint8Array(this.analyserR.frequencyBinCount);
      src.connect(this.gainNode);
      this.gainNode.connect(split);
      split.connect(this.analyserL, 0);
      split.connect(this.analyserR, 1);
      this.gainNode.connect(this.audioCtx.destination);
      this.audioWired = true;
    } catch {
      // Fallback to element volume if Web Audio is unavailable
    }
  }

  applyVolume() {
    const v = this.app.muted ? 0 : Math.max(0, Math.min(1.5, this.app.volume));
    if (this.gainNode) {
      this.gainNode.gain.value = v;
      this.video.volume = 1;
    } else {
      this.video.volume = Math.min(1, v);
    }
  }

  resizeCanvas() {
    const r = this.stageFrame.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(r.width * dpr));
    const h = Math.max(1, Math.round(r.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.renderOverlay();
  }

  applyViewerZoom(mode) {
    if (mode === "fit") {
      this.stageFrame.style.width = "100%";
      this.stageFrame.style.maxWidth = "100%";
      this.stageFrame.style.maxHeight = "100%";
    } else {
      const z = parseFloat(mode) || 1;
      this.stageFrame.style.maxWidth = "none";
      this.stageFrame.style.maxHeight = "none";
      this.stageFrame.style.width = `${Math.round(1280 * z)}px`;
    }
    this.resizeCanvas();
  }

  syncMediaSource(project) {
    const videoAsset = project.assets.find((a) => a.kind === "video");
    const wantUrl = videoAsset ? `/media/${encodeURIComponent(videoAsset.id)}` : "";
    if (wantUrl !== this.loadedSrc) {
      this.loadedSrc = wantUrl;
      if (wantUrl) {
        this.video.src = wantUrl;
        this.video.load();
      } else {
        this.video.removeAttribute("src");
        this.video.load();
      }
    }
    const hasContent = Boolean(wantUrl) || project.subtitles.length > 0;
    this.emptyEl.hidden = hasContent;
    this.video.style.visibility = wantUrl ? "visible" : "hidden";
  }

  setPlaying(play) {
    if (!this.loadedSrc) {
      this.app.playing = play;
      return;
    }
    if (play) {
      this.ensureWebAudio();
      this.video.playbackRate = this.app.playbackSpeed;
      this.applyVolume();
      this.video.play().catch(() => {});
      this.app.playing = true;
    } else {
      this.video.pause();
      this.app.playing = false;
    }
  }

  seek(ms) {
    const clamped = Math.max(0, Math.min(ms, Math.max(1000, this.app.project.duration_ms || 1000)));
    this.app.playheadMs = clamped;
    if (this.loadedSrc && Number.isFinite(this.video.duration)) {
      const targetSec = clamped / 1000;
      if (Math.abs(this.video.currentTime - targetSec) > 0.016) {
        this.video.currentTime = Math.min(targetSec, Math.max(0, this.video.duration - 0.01));
      }
    }
    this.renderOverlay();
  }

  wireVideoEvents() {
    this.video.addEventListener("loadedmetadata", () => {
      if (Number.isFinite(this.video.duration) && this.video.duration > 0) {
        const durMs = Math.round(this.video.duration * 1000);
        if (durMs > 1000 && (!this.app.project.duration_ms || Math.abs(this.app.project.duration_ms - 60000) < 50)) {
          this.app.project.duration_ms = durMs;
        }
      }
      this.app.updateTimecodeUI();
      this.renderOverlay();
    });
    this.video.addEventListener("ended", () => {
      this.app.playing = false;
      this.app.updateTransportUI();
    });
    if ("requestVideoFrameCallback" in HTMLVideoElement.prototype) {
      const onFrame = () => {
        if (!this.video.paused) {
          this.app.playheadMs = Math.round(this.video.currentTime * 1000);
          this.checkLoopBoundary();
          this.renderOverlay();
        }
        this.video.requestVideoFrameCallback(onFrame);
      };
      this.video.requestVideoFrameCallback(onFrame);
    }
  }

  wireDragDrop() {
    this.stageWrap.addEventListener("dragover", (e) => {
      e.preventDefault();
      this.stageWrap.classList.add("drop-active");
    });
    this.stageWrap.addEventListener("dragleave", () => this.stageWrap.classList.remove("drop-active"));
    this.stageWrap.addEventListener("drop", (e) => {
      e.preventDefault();
      this.stageWrap.classList.remove("drop-active");
      this.app.setStatus("Use + Media or File → Open Media to link local files securely");
      this.app.openMedia("video");
    });
  }

  checkLoopBoundary() {
    const { loopEnabled, loopInMs, loopOutMs } = this.app;
    if (loopEnabled && loopInMs != null && loopOutMs != null && loopOutMs > loopInMs) {
      if (this.app.playheadMs >= loopOutMs) {
        this.seek(loopInMs);
      }
    }
  }

  tick(dtMs) {
    if (this.loadedSrc && !this.video.paused) {
      this.app.playheadMs = Math.round(this.video.currentTime * 1000);
      this.checkLoopBoundary();
      this.app.playing = true;
    } else if (!this.loadedSrc && this.app.playing) {
      this.app.playheadMs += Math.round(dtMs * this.app.playbackSpeed);
      this.checkLoopBoundary();
      if (this.app.playheadMs >= (this.app.project.duration_ms || 60000)) {
        this.app.playheadMs = this.app.project.duration_ms || 60000;
        this.app.playing = false;
        this.app.updateTransportUI();
      }
    }
    this.updateVu();
    this.applyVideoTransform();
    this.renderOverlay();
  }

  updateVu() {
    let l = 0;
    let r = 0;
    if (this.analyserL && this.analyserR && !this.video.paused && !this.app.muted) {
      this.analyserL.getByteTimeDomainData(this.vuDataL);
      this.analyserR.getByteTimeDomainData(this.vuDataR);
      let pkL = 0;
      let pkR = 0;
      for (let i = 0; i < this.vuDataL.length; i++) {
        pkL = Math.max(pkL, Math.abs(this.vuDataL[i] - 128) / 128);
        pkR = Math.max(pkR, Math.abs(this.vuDataR[i] - 128) / 128);
      }
      l = Math.min(1, pkL * 1.45);
      r = Math.min(1, pkR * 1.45);
    }
    const now = performance.now();
    if (l >= this.peakL) this.peakL = l;
    if (r >= this.peakR) this.peakR = r;
    if (now - this.peakDecayTs > 420) {
      this.peakL = Math.max(l, this.peakL - 0.14);
      this.peakR = Math.max(r, this.peakR - 0.14);
      this.peakDecayTs = now;
    }
    const onL = Math.round(l * 12);
    const onR = Math.round(r * 12);
    const pkIdxL = Math.min(11, Math.floor(this.peakL * 12) - 1);
    const pkIdxR = Math.min(11, Math.floor(this.peakR * 12) - 1);
    for (let i = 0; i < 12; i++) {
      this.segsL[i].classList.toggle("on", i < onL);
      this.segsL[i].classList.toggle("peak", this.peakL > 0.08 && i === pkIdxL);
      this.segsR[i].classList.toggle("on", i < onR);
      this.segsR[i].classList.toggle("peak", this.peakR > 0.08 && i === pkIdxR);
    }
  }

  applyVideoTransform() {
    const proj = this.app.project;
    const now = this.app.playheadMs;
    const activeClip = proj.clips.find(
      (c) => c.kind === "video" && now >= c.start_ms && now < c.end_ms && trackIsVisible(proj, c.track_id)
    );
    const fxClips = proj.clips.filter(
      (c) => c.kind === "fx" && now >= c.start_ms && now < c.end_ms && trackIsVisible(proj, c.track_id)
    );

    let scaleX = activeClip?.scale ?? 1;
    let scaleY = activeClip?.scale ?? 1;
    let tx = activeClip?.pos_x ?? 0;
    let ty = activeClip?.pos_y ?? 0;
    let rot = activeClip?.rotation_deg ?? 0;
    let skewX = 0;
    let skewY = 0;
    let opacity = activeClip?.opacity ?? 1;
    let sat = activeClip?.saturation ?? 1;
    let con = activeClip?.contrast ?? 1;
    let bri = 1 + (activeClip?.brightness ?? 0);
    let inv = activeClip?.invert_cursed ? 1 : 0;

    if (activeClip?.zoom_mode === "punch_in") {
      scaleX = scaleY = activeClip.zoom_target_scale || 2.25;
      tx = (0.5 - (activeClip.zoom_focus_x ?? 0.5)) * 100 * (scaleX - 1);
      ty = (0.5 - (activeClip.zoom_focus_y ?? 0.5)) * 100 * (scaleY - 1);
    }

    if (activeClip) {
      const tr = proj.tracks.find((t) => t.id === activeClip.track_id);
      if (tr?.motion?.enabled) {
        const mv = evaluateMotion(tr.motion, now);
        tx += mv.x;
        ty += mv.y;
        scaleX *= mv.scale_x / 100;
        scaleY *= mv.scale_y / 100;
        rot += mv.rotation_deg;
        skewX += mv.skew_x_deg;
        skewY += mv.skew_y_deg;
        opacity *= mv.opacity;
      }
    }

    for (const fx of fxClips) {
      sat *= fx.saturation ?? 1;
      con *= fx.contrast ?? 1;
      bri += fx.brightness ?? 0;
      if (fx.invert_cursed) inv = 1;
    }

    this.video.style.opacity = String(Math.max(0, Math.min(1, opacity)));
    this.video.style.transform =
      Math.abs(scaleX - 1) > 0.001 || Math.abs(scaleY - 1) > 0.001 ||
      Math.abs(tx) > 0.1 || Math.abs(ty) > 0.1 || Math.abs(rot) > 0.05 ||
      Math.abs(skewX) > 0.05 || Math.abs(skewY) > 0.05
        ? `translate(${tx / 19.2}%, ${ty / 10.8}%) rotate(${rot}deg) skew(${skewX}deg, ${skewY}deg) scale(${scaleX}, ${scaleY})`
        : "none";
    this.video.style.filter =
      Math.abs(sat - 1) > 0.01 || Math.abs(con - 1) > 0.01 || Math.abs(bri - 1) > 0.01 || inv
        ? `saturate(${sat.toFixed(2)}) contrast(${con.toFixed(2)}) brightness(${Math.max(0, bri).toFixed(2)})${inv ? " invert(1)" : ""}`
        : "none";
  }

  renderOverlay() {
    const ctx = this.ctx;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    ctx.clearRect(0, 0, cw, ch);

    const sx = cw / 1920;
    const sy = ch / 1080;
    const proj = this.app.project;
    const now = this.app.playheadMs;

    // 1. Active FX Vignette
    const vigClip = proj.clips.find(
      (c) => c.kind === "fx" && c.vignette_mode && c.vignette_mode !== "none" && now >= c.start_ms && now < c.end_ms && trackIsVisible(proj, c.track_id)
    );
    if (vigClip) {
      const str = Math.max(0.15, Math.min(0.95, vigClip.vignette_strength || 0.65));
      const g = ctx.createRadialGradient(cw * 0.5, ch * 0.5, cw * 0.22, cw * 0.5, ch * 0.5, cw * 0.68);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(1, `rgba(0,0,0,${str})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, cw, ch);
    }

    // 2. Safe Guides
    if (this.app.showSafeGuides) {
      ctx.save();
      ctx.strokeStyle = "rgba(91, 164, 255, 0.72)";
      ctx.lineWidth = Math.max(1, sx * 1.8);
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(cw * 0.05, ch * 0.05, cw * 0.9, ch * 0.9);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.36)";
      ctx.strokeRect(cw * 0.1, ch * 0.1, cw * 0.8, ch * 0.8);
      ctx.restore();
    }

    // 3. Snap center crosshairs while dragging
    if (this.drag) {
      ctx.save();
      ctx.strokeStyle = "rgba(91, 164, 255, 0.9)";
      ctx.lineWidth = Math.max(1, sx * 1.8);
      ctx.setLineDash([5, 4]);
      if (this.snapX) { ctx.beginPath(); ctx.moveTo(cw * 0.5, 0); ctx.lineTo(cw * 0.5, ch); ctx.stroke(); }
      if (this.snapY) { ctx.beginPath(); ctx.moveTo(0, ch * 0.5); ctx.lineTo(cw, ch * 0.5); ctx.stroke(); }
      ctx.restore();
    }

    // 4. Multi-stroke WYSIWYG Captions + Track Motion + Transitions
    let bottomStack = 0;
    let topStack = 0;
    this.activeGizmo = null;

    for (const sub of proj.subtitles) {
      if (now < sub.start_ms || now > sub.end_ms) continue;
      if (!sub.text || !sub.text.trim()) continue;
      if (sub.track_id && !trackIsVisible(proj, sub.track_id)) continue;

      const st = resolveSubStyle(proj, sub);
      const pos = st.position || {};
      const anim = computeTransitionAnim(st, sub, now);
      const sm = evaluateMotion(sub.motion, now - sub.start_ms);
      const tr = sub.track_id ? proj.tracks.find((t) => t.id === sub.track_id) : null;
      const tm = tr?.motion?.enabled ? evaluateMotion(tr.motion, now) : identityMotion();

      const mX = sm.x + tm.x;
      const mY = sm.y + tm.y;
      const mSX = (sm.scale_x / 100) * (tm.scale_x / 100);
      const mSY = (sm.scale_y / 100) * (tm.scale_y / 100);
      const mRot = sm.rotation_deg + tm.rotation_deg;
      const mSkewX = sm.skew_x_deg + tm.skew_x_deg;
      const mSkewY = sm.skew_y_deg + tm.skew_y_deg;
      const mAncX = (sm.anchor_x + tm.anchor_x) * sx;
      const mAncY = (sm.anchor_y + tm.anchor_y) * sy;
      const alpha = (st.opacity ?? 1) * anim.opacity * sm.opacity * tm.opacity;

      let display = st.uppercase ? sub.text.toUpperCase() : sub.text;
      if (anim.reveal >= 0) display = display.slice(0, anim.reveal);
      const lines = display.split("\n");

      const fontSize = Math.max(10, (st.font_size || 52) * sy * anim.scale);
      const lineHeight = fontSize * (st.line_height || 1.25);
      const weight = st.bold ? "800" : "500";
      const italic = st.italic ? "italic " : "";
      ctx.font = `${italic}${weight} ${fontSize}px "${st.font_family || "Segoe UI"}", sans-serif`;
      ctx.textBaseline = "bottom";
      const align = pos.alignment === "left" ? "left" : pos.alignment === "right" ? "right" : "center";
      ctx.textAlign = align;

      let baseX = cw * 0.5;
      if (pos.vertical === "custom" && pos.custom_x != null) baseX = pos.custom_x * sx;
      else if (align === "left") baseX = (pos.margin_left ?? 48) * sx;
      else if (align === "right") baseX = cw - (pos.margin_right ?? 48) * sx;

      let baseY = ch - (pos.margin_vertical ?? 54) * sy;
      if (pos.vertical === "custom" && pos.custom_y != null) baseY = pos.custom_y * sy;
      else if (pos.vertical === "top") {
        baseY = (pos.margin_vertical ?? 54) * sy + lines.length * lineHeight + topStack * lineHeight;
        topStack += lines.length;
      } else if (pos.vertical === "middle") {
        baseY = ch * 0.5 + lines.length * lineHeight * 0.5;
      } else {
        baseY = ch - (pos.margin_vertical ?? 54) * sy - bottomStack * lineHeight;
        bottomStack += lines.length;
      }

      let maxW = 0;
      for (const ln of lines) maxW = Math.max(maxW, ctx.measureText(ln).width);
      const totalH = lines.length * lineHeight;
      const boxCx = (align === "left" ? baseX + maxW * 0.5 : align === "right" ? baseX - maxW * 0.5 : baseX) + (anim.dx + mX) * sx;
      const boxCy = baseY - totalH * 0.5 + (anim.dy + mY) * sy;
      const totalRot = (st.rotation_deg || 0) + anim.rot + mRot;
      const effSX = ((st.scale_x || 100) / 100) * mSX;
      const effSY = ((st.scale_y || 100) / 100) * mSY;

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      // Full affine matrix matching Direct2D MultiStrokeTextRenderer::build_matrix
      ctx.translate(boxCx + mAncX, boxCy + mAncY);
      ctx.rotate((totalRot * Math.PI) / 180);
      ctx.transform(1, Math.tan((mSkewY * Math.PI) / 180), Math.tan((mSkewX * Math.PI) / 180), 1, 0, 0);
      ctx.scale(effSX, effSY);
      ctx.translate(-mAncX, -mAncY);

      const drawX = align === "left" ? -maxW * 0.5 : align === "right" ? maxW * 0.5 : 0;

      // Background box
      if (st.background_box?.enabled) {
        const px = (st.background_box.padding_h || 14) * sx;
        const py = (st.background_box.padding_v || 7) * sy;
        const rad = (st.background_box.border_radius || 6) * sy;
        ctx.fillStyle = hexToRgba(st.background_box.color || "#000000", st.background_box.opacity ?? 0.65);
        ctx.beginPath();
        ctx.roundRect(-maxW * 0.5 - px, -totalH * 0.5 - py, maxW + px * 2, totalH + py * 2, rad);
        ctx.fill();
      }

      // 2D Glow from Track/Caption Motion
      const glowCfg =
        sub.motion?.enabled && sub.motion.glow_enabled
          ? sub.motion
          : tr?.motion?.enabled && tr.motion.glow_enabled
            ? tr.motion
            : null;
      const shadowCfg =
        sub.motion?.enabled && sub.motion.shadow_enabled
          ? sub.motion
          : tr?.motion?.enabled && tr.motion.shadow_enabled
            ? tr.motion
            : null;

      const strokes = [...(st.strokes || [])].sort((a, b) => (b.width || 0) - (a.width || 0));
      const shadows = st.shadows || [];

      for (let li = 0; li < lines.length; li++) {
        const line = lines[li];
        const ly = -totalH * 0.5 + (li + 1) * lineHeight;

        if (glowCfg) {
          ctx.save();
          ctx.shadowColor = hexToRgba(glowCfg.glow_color || "#FFFFFF", glowCfg.glow_opacity ?? 0.75);
          ctx.shadowBlur = (glowCfg.glow_blur || 14) * sy;
          ctx.fillStyle = hexToRgba(glowCfg.glow_color || "#FFFFFF", glowCfg.glow_opacity ?? 0.75);
          ctx.fillText(line, drawX, ly);
          ctx.restore();
        }

        if (shadowCfg) {
          ctx.shadowColor = hexToRgba(shadowCfg.shadow_color || "#000000", shadowCfg.shadow_opacity ?? 0.78);
          ctx.shadowBlur = (shadowCfg.shadow_blur || 10) * sy;
          ctx.shadowOffsetX = (shadowCfg.shadow_x || 6) * sx;
          ctx.shadowOffsetY = (shadowCfg.shadow_y || 8) * sy;
        } else if (shadows.length > 0) {
          const sh = shadows[0];
          ctx.shadowColor = hexToRgba(sh.color || "#000000", sh.opacity ?? 0.85);
          ctx.shadowBlur = (sh.blur || 5) * sy;
          ctx.shadowOffsetX = (sh.offset_x || 2) * sx;
          ctx.shadowOffsetY = (sh.offset_y || 3) * sy;
        }

        ctx.lineJoin = "round";
        ctx.miterLimit = 2;
        for (let si = 0; si < strokes.length; si++) {
          const sk = strokes[si];
          ctx.strokeStyle = hexToRgba(sk.color || "#000000", sk.opacity ?? 1);
          ctx.lineWidth = Math.max(1, (sk.width || 4) * 2 * sy);
          ctx.strokeText(line, drawX, ly);
          if (si === 0) {
            ctx.shadowColor = "transparent";
            ctx.shadowBlur = 0;
            ctx.shadowOffsetX = 0;
            ctx.shadowOffsetY = 0;
          }
        }
        if (anim.karaoke >= 0 && st.secondary_color) {
          ctx.fillStyle = hexToRgba(st.color || "#FFFFFF", 1);
          ctx.fillText(line, drawX, ly);
          ctx.save();
          ctx.beginPath();
          const left = align === "left" ? 0 : align === "right" ? -maxW : -maxW * 0.5;
          ctx.rect(left, ly - lineHeight * 1.1, maxW * anim.karaoke, lineHeight * 1.3);
          ctx.clip();
          ctx.fillStyle = hexToRgba(st.secondary_color, 1);
          ctx.fillText(line, drawX, ly);
          ctx.restore();
        } else {
          ctx.fillStyle = hexToRgba(st.color || "#FFFFFF", 1);
          ctx.fillText(line, drawX, ly);
        }
      }

      ctx.restore();

      if (sub.id === this.app.selectedSubId) {
        const padX = 12 * sx;
        const padY = 8 * sy;
        this.activeGizmo = {
          id: sub.id,
          cx: boxCx / cw,
          cy: boxCy / ch,
          w: (Math.abs(maxW * effSX) + padX * 2) / cw,
          h: (Math.abs(totalH * effSY) + padY * 2) / ch,
          rot: totalRot,
          baseRot: st.rotation_deg || 0,
        };
      }
    }

    // 5. Rotated Direct Manipulation Gizmo + Rotation Handle + Live HUD
    if (this.activeGizmo) {
      const g = this.activeGizmo;
      const gx = g.cx * cw;
      const gy = g.cy * ch;
      const gw = g.w * cw;
      const gh = g.h * ch;
      const hs = Math.max(7, 9 * (cw / 960));
      const rotOff = Math.max(20, 26 * (cw / 960));
      ctx.save();
      ctx.translate(gx, gy);
      ctx.rotate((g.rot * Math.PI) / 180);
      ctx.strokeStyle = this.drag ? "#FBBF24" : "#5BA4FF";
      ctx.lineWidth = Math.max(1.5, cw / 640);
      ctx.strokeRect(-gw * 0.5, -gh * 0.5, gw, gh);
      ctx.fillStyle = "#FFFFFF";
      for (const [cxp, cyp] of [[-gw * 0.5, -gh * 0.5], [gw * 0.5, -gh * 0.5], [-gw * 0.5, gh * 0.5], [gw * 0.5, gh * 0.5]]) {
        ctx.fillRect(cxp - hs * 0.5, cyp - hs * 0.5, hs, hs);
        ctx.strokeRect(cxp - hs * 0.5, cyp - hs * 0.5, hs, hs);
      }
      // Rotation handle above top edge
      ctx.beginPath(); ctx.moveTo(0, -gh * 0.5); ctx.lineTo(0, -gh * 0.5 - rotOff + hs * 0.6); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, -gh * 0.5 - rotOff, hs * 0.55, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      // Center crosshair (subtle so it doesn't obscure caption letters)
      ctx.strokeStyle = "rgba(91, 164, 255, 0.5)";
      ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(6, 0); ctx.moveTo(0, -6); ctx.lineTo(0, 6); ctx.stroke();
      ctx.restore();

      if (this.drag) {
        const sub = proj.subtitles.find((s) => s.id === this.drag.subId);
        const st = sub ? resolveSubStyle(proj, sub) : null;
        if (st) {
          const hud = `${Math.round(g.cx * 1920)}, ${Math.round(g.cy * 1080)} · ${Math.round(st.font_size || 52)}px · ${g.rot.toFixed(1)}°`;
          ctx.save();
          ctx.font = '600 13px "JetBrains Mono", monospace';
          const tw = ctx.measureText(hud).width + 16;
          ctx.fillStyle = "rgba(11,11,13,0.9)";
          ctx.beginPath(); ctx.roundRect(12, 12, tw, 26, 5); ctx.fill();
          ctx.fillStyle = "#F5F5F7";
          ctx.fillText(hud, 20, 29);
          ctx.restore();
        }
      }
    }
  }

  wireGizmoPointer() {
    const getNorm = (ev) => {
      const r = this.gizmoLayer.getBoundingClientRect();
      return { x: (ev.clientX - r.left) / Math.max(1, r.width), y: (ev.clientY - r.top) / Math.max(1, r.height) };
    };
    const toLocal = (nx, ny, g) => {
      const dx = (nx - g.cx) * 1920;
      const dy = (ny - g.cy) * 1080;
      const rad = (-g.rot * Math.PI) / 180;
      return {
        lx: dx * Math.cos(rad) - dy * Math.sin(rad),
        ly: dx * Math.sin(rad) + dy * Math.cos(rad),
      };
    };
    const hitTest = (nx, ny) => {
      const g = this.activeGizmo;
      if (!g) return null;
      const { lx, ly } = toLocal(nx, ny, g);
      const hw = (g.w * 1920) * 0.5;
      const hh = (g.h * 1080) * 0.5;
      if (Math.hypot(lx, ly - (-hh - 52)) < 28) return "rotate";
      const tol = 28;
      if (Math.abs(Math.abs(lx) - hw) < tol && Math.abs(Math.abs(ly) - hh) < tol) return "scale";
      if (Math.abs(lx) <= hw && Math.abs(ly) <= hh) return "move";
      return null;
    };

    this.gizmoLayer.addEventListener("pointermove", (ev) => {
      const p = getNorm(ev);
      if (!this.drag) {
        const hit = hitTest(p.x, p.y);
        this.gizmoLayer.style.cursor = hit === "scale" ? "nwse-resize" : hit === "rotate" ? "crosshair" : hit === "move" ? "grab" : "default";
        return;
      }
      const sub = this.app.project.subtitles.find((s) => s.id === this.drag.subId);
      if (!sub) return;
      if (!sub.style_override) sub.style_override = structuredClone(resolveSubStyle(this.app.project, sub));
      const st = sub.style_override;
      st.position = st.position || { alignment: "center", vertical: "custom" };

      if (this.drag.mode === "move") {
        st.position.vertical = "custom";
        st.position.alignment = "center";
        let nx = this.drag.origX + (p.x - this.drag.startX) * 1920;
        let ny = this.drag.origY + (p.y - this.drag.startY) * 1080;
        this.snapX = Math.abs(nx - 960) < 22;
        this.snapY = Math.abs(ny - 540) < 18;
        if (this.snapX) nx = 960;
        if (this.snapY) ny = 540;
        st.position.custom_x = Math.round(Math.max(80, Math.min(1840, nx)));
        st.position.custom_y = Math.round(Math.max(80, Math.min(1040, ny)));
      } else if (this.drag.mode === "scale") {
        const dist = Math.hypot((p.x - this.drag.cx) * 1920, (p.y - this.drag.cy) * 1080);
        const ratio = Math.max(0.4, Math.min(3.5, dist / Math.max(24, this.drag.baseDist)));
        st.font_size = Math.round(Math.max(16, Math.min(180, this.drag.origSize * ratio)));
      } else if (this.drag.mode === "rotate") {
        const ang = (Math.atan2((p.y - this.drag.cy) * 1080, (p.x - this.drag.cx) * 1920) * 180) / Math.PI + 90;
        st.rotation_deg = Math.round(ang * 2) / 2;
      }
      this.drag.moved = true;
      this.renderOverlay();
    });

    this.gizmoLayer.addEventListener("pointerdown", (ev) => {
      const p = getNorm(ev);
      const hit = hitTest(p.x, p.y);
      if (!hit || !this.activeGizmo) return;
      const sub = this.app.project.subtitles.find((s) => s.id === this.activeGizmo.id);
      if (!sub) return;
      ev.preventDefault();
      this.gizmoLayer.setPointerCapture(ev.pointerId);
      const st = resolveSubStyle(this.app.project, sub);
      this.drag = {
        mode: hit,
        subId: sub.id,
        startX: p.x,
        startY: p.y,
        origX: this.activeGizmo.cx * 1920,
        origY: (this.activeGizmo.cy + this.activeGizmo.h * 0.5) * 1080,
        cx: this.activeGizmo.cx,
        cy: this.activeGizmo.cy,
        origSize: st.font_size || 52,
        baseDist: Math.hypot((p.x - this.activeGizmo.cx) * 1920, (p.y - this.activeGizmo.cy) * 1080),
        moved: false,
      };
      this.gizmoLayer.style.cursor = hit === "scale" ? "nwse-resize" : hit === "rotate" ? "crosshair" : "grabbing";
    });

    const endDrag = () => {
      if (!this.drag) return;
      const didMove = this.drag.moved;
      const mode = this.drag.mode;
      this.drag = null;
      this.snapX = false;
      this.snapY = false;
      this.gizmoLayer.style.cursor = "default";
      this.renderOverlay();
      if (didMove) {
        this.app.commitProject(mode === "scale" ? "Scale caption" : mode === "rotate" ? "Rotate caption" : "Move caption");
      }
    };
    this.gizmoLayer.addEventListener("pointerup", endDrag);
    this.gizmoLayer.addEventListener("pointercancel", endDrag);
  }
}
