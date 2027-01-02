// Phase 0 Multi-Layer Preview Compositor + MultiTrackAudioEngine + VEGAS Transitions +
// Stackable FX / 4-Way Color Wheels / Curves / .cube LUTs / Masks / 4-Corner Pin /
// Ken Burns Interactive Boxes / Split-Screen Before-After / Dual-Frame Trim Monitor /
// Video Scopes / Multi-Stroke WYSIWYG Captions & Rotated Direct-Manipulation Gizmo.

import { fmtTime } from "./api.js";
import { SVG_POPOUT } from "./popout.js";
import { evaluateProjectFrame, resolveSubtitleStyle } from "./evaluator.js";
import { MultiTrackAudioEngine } from "./audio_engine.js";
import { renderTransitionComposite } from "./transitions.js";
import {
  applyFxChainToCanvas,
  applyColorGradingToCanvas,
  applyMaskToCanvas,
  renderCornerPinCanvas,
  renderCornerPinOverlay,
  hitTestCornerPin,
  renderKenBurnsOverlay,
  hitTestKenBurnsOverlay,
  renderMaskOverlay,
  hitTestMaskOverlay,
  renderVideoScopes,
  parseCubeLut,
} from "./fx_color.js";
import { getMediaUrl } from "./vod_tools.js";

export function resolveSubStyle(project, sub) {
  return resolveSubtitleStyle(project, sub);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function hexToRgba(hex, alpha = 1) {
  const clean = (hex || "#FFFFFF").replace("#", "");
  if (clean.length < 6) return `rgba(255,255,255,${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${clamp(alpha, 0, 1)})`;
}

function mapBlendMode(mode) {
  switch (mode) {
    case "multiply": return "multiply";
    case "screen": return "screen";
    case "overlay": return "overlay";
    case "add": return "lighter";
    default: return "source-over";
  }
}

export class PreviewStage {
  constructor(app) {
    this.app = app;
    this.mediaPoolEl = document.getElementById("media-pool");
    this.video = document.getElementById("main-video");
    this.stageCanvas = document.getElementById("stage-canvas");
    this.sctx = this.stageCanvas.getContext("2d");
    this.canvas = document.getElementById("overlay-canvas");
    this.ctx = this.canvas.getContext("2d");
    this.gizmoLayer = document.getElementById("stage-gizmo");
    this.stageFrame = document.getElementById("stage-frame");
    this.stageWrap = document.getElementById("stage-wrap");
    this.emptyEl = document.getElementById("stage-empty");
    this.compareHandleEl = document.getElementById("stage-compare-handle");
    this.scopesDock = document.getElementById("scopes-dock");

    // Offscreen scratch buffers for transitions, masks, corner-pin & before/after compare
    this.scratchOut = document.createElement("canvas");
    this.scratchIn = document.createElement("canvas");
    this.scratchLayer = document.createElement("canvas");
    this.scratchRaw = document.createElement("canvas");
    this.scratchBlank = document.createElement("canvas");

    // Pooled media elements keyed by clipId (so overlapping same-asset clips decode independently!)
    this.videoPool = new Map(); // slotKey -> { el, url, lastUsedTs }
    this.imageCache = new Map(); // url -> { img, loaded }
    this.lutCache = new Map(); // lutPath -> parsedCubeLut

    if (this.video) {
      this.video.muted = true;
      this.video.volume = 0;
    }

    // Real Phase 0 + Phase B Multi-Track Web Audio Engine
    this.audioEngine = new MultiTrackAudioEngine({
      masterVolume: this.app.volume,
      scrubEnabled: true,
    });

    this.vuL = document.getElementById("vu-l");
    this.vuR = document.getElementById("vu-r");
    this.peakL = 0;
    this.peakR = 0;
    this.peakDecayTs = performance.now();
    this.buildVuBars();

    this.loadedSrc = "";
    this.activeGizmo = null;
    this.drag = null;
    this.stageOverlayDrag = null;
    this.snapX = false;
    this.snapY = false;

    // Split-Screen Before/After divider (0..1)
    this.compareSplitX = 0.5;
    // Dual-Frame Trim Monitor state during Slip / Roll drags
    this.trimMonitor = null;
    // Video Scopes state
    this.scopeCanvas = null;
    this.scopeMode = "both"; // "waveform" | "parade" | "vectorscope" | "both"
    this.lastScopeTs = 0;
    this.lastRenderedFrame = null;
    this.viewerZoomMode = "fit";

    this.wireCompareDivider();
    this.wireGizmoPointer();
    this.wireDragDrop();
    this.buildScopesDock();
    this.resizeCanvas();
    new ResizeObserver(() => this.resizeCanvas()).observe(this.stageWrap);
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

  buildScopesDock() {
    if (!this.scopesDock) return;
    this.scopesDock.innerHTML = "";
    const controls = document.createElement("div");
    controls.style.cssText = "display:flex;flex-direction:column;gap:5px;flex:0 0 116px;";
    const headRow = document.createElement("div");
    headRow.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:4px;";
    const title = document.createElement("div");
    title.className = "panel-title";
    title.textContent = "Scopes";
    const popBtn = document.createElement("button");
    popBtn.className = "btn ghost compact icon-only";
    popBtn.dataset.popoutScopes = "1";
    popBtn.innerHTML = SVG_POPOUT;
    popBtn.setAttribute("aria-label", "Pop out Video Scopes into separate window");
    popBtn.setAttribute("data-tip", "Pop Out Video Scopes::Detach Scopes into a separate floating window (Sony Vegas style)");
    popBtn.addEventListener("click", () => this.app.popouts?.togglePopOut("scopes"));
    headRow.append(title, popBtn);

    const mkBtn = (mode, label) => {
      const b = document.createElement("button");
      b.className = "btn compact" + (this.scopeMode === mode ? " active" : "");
      b.textContent = label;
      b.dataset.scopeMode = mode;
      b.addEventListener("click", () => {
        this.scopeMode = mode;
        controls.querySelectorAll("[data-scope-mode]").forEach((n) => n.classList.toggle("active", n.dataset.scopeMode === mode));
        this.updateScopes(true);
      });
      return b;
    };
    controls.append(headRow, mkBtn("both", "All Scopes"), mkBtn("parade", "RGB Parade"), mkBtn("waveform", "Luma Wave"), mkBtn("vectorscope", "Vectorscope"));

    const cv = document.createElement("canvas");
    cv.width = 480;
    cv.height = 140;
    cv.style.cssText = "flex:1;min-width:0;height:100%;border-radius:4px;border:1px solid var(--border);background:#050507;";
    this.scopeCanvas = cv;
    this.scopesDock.append(controls, cv);
    if (typeof ResizeObserver !== "undefined") {
      new ResizeObserver(() => this.resizeScopesCanvas()).observe(this.scopesDock);
    }
  }

  resizeScopesCanvas() {
    if (!this.scopeCanvas || !this.scopesDock || this.scopesDock.hidden) return;
    const rect = this.scopeCanvas.getBoundingClientRect();
    const w = Math.max(240, Math.min(1200, Math.round(rect.width)));
    const h = Math.max(120, Math.min(720, Math.round(rect.height)));
    if (Math.abs(this.scopeCanvas.width - w) > 8 || Math.abs(this.scopeCanvas.height - h) > 8) {
      this.scopeCanvas.width = w;
      this.scopeCanvas.height = h;
      this.updateScopes(true);
    }
  }

  ensureScratchSize(w, h) {
    for (const c of [this.scratchOut, this.scratchIn, this.scratchLayer, this.scratchRaw, this.scratchBlank]) {
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
    }
  }

  resizeCanvas() {
    const proj = this.app.project || { canvas_width: 1920, canvas_height: 1080 };
    const aspect = (Number(proj.canvas_width) || 1920) / Math.max(1, Number(proj.canvas_height) || 1080);
    const wrapW = Math.max(32, (this.stageWrap?.clientWidth || 640) - 20);
    const wrapH = Math.max(18, (this.stageWrap?.clientHeight || 360) - 20);

    let fw;
    let fh;
    if (this.viewerZoomMode === "fit") {
      fw = wrapW;
      fh = fw / aspect;
      if (fh > wrapH) {
        fh = wrapH;
        fw = fh * aspect;
      }
    } else {
      const z = parseFloat(this.viewerZoomMode) || 1;
      fw = Math.round(1280 * z);
      fh = Math.round(fw / aspect);
    }

    fw = Math.max(32, Math.floor(fw));
    fh = Math.max(18, Math.floor(fh));
    this.stageFrame.style.width = `${fw}px`;
    this.stageFrame.style.height = `${fh}px`;

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.max(16, Math.round(fw * dpr));
    const h = Math.max(9, Math.round(fh * dpr));
    if (this.stageCanvas.width !== w || this.stageCanvas.height !== h) {
      this.stageCanvas.width = w;
      this.stageCanvas.height = h;
    }
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.ensureScratchSize(w, h);
    this.renderStageAt(this.app.skimmerMs ?? this.app.playheadMs);
  }

  applyViewerZoom(mode) {
    this.viewerZoomMode = mode || "fit";
    this.resizeCanvas();
  }

  getPooledVideo(slotKey, url) {
    let entry = this.videoPool.get(slotKey);
    if (!entry) {
      const el =
        this.videoPool.size === 0 && this.video
          ? this.video
          : document.createElement("video");
      el.className = "pool-video";
      el.playsInline = true;
      el.muted = true;
      el.volume = 0;
      el.preload = "auto";
      el.crossOrigin = "anonymous";
      if (!el.parentNode && this.mediaPoolEl) this.mediaPoolEl.appendChild(el);
      el.addEventListener("loadeddata", () => this.renderStageAt(this.app.skimmerMs ?? this.app.playheadMs));
      el.addEventListener("seeked", () => this.renderStageAt(this.app.skimmerMs ?? this.app.playheadMs));
      entry = { el, url: "", lastUsedTs: performance.now() };
      this.videoPool.set(slotKey, entry);
    }
    entry.lastUsedTs = performance.now();
    if (url && entry.url !== url) {
      entry.url = url;
      entry.el.src = url;
      entry.el.load();
    }
    return entry.el;
  }

  getCachedImage(url) {
    if (!url) return null;
    let entry = this.imageCache.get(url);
    if (!entry) {
      const img = new Image();
      img.crossOrigin = "anonymous";
      entry = { img, loaded: false };
      img.onload = () => {
        entry.loaded = true;
        this.renderStageAt(this.app.skimmerMs ?? this.app.playheadMs);
      };
      img.src = url;
      this.imageCache.set(url, entry);
    }
    return entry.loaded ? entry.img : null;
  }

  registerCubeLut(lutPath, cubeText) {
    if (!lutPath || !cubeText) return null;
    try {
      const parsed = parseCubeLut(cubeText);
      if (parsed) this.lutCache.set(lutPath, parsed);
      return parsed;
    } catch {
      return null;
    }
  }

  getParsedLut(lutPath) {
    if (!lutPath) return null;
    return this.lutCache.get(lutPath) || null;
  }

  syncMediaSource(project) {
    const videoAsset = (project.assets || []).find((a) => a.kind === "video");
    const wantUrl = videoAsset ? getMediaUrl(videoAsset, this.app.useProxies) : "";
    this.loadedSrc = wantUrl;
    const hasContent =
      Boolean(wantUrl) ||
      (project.clips && project.clips.length > 0) ||
      (project.subtitles && project.subtitles.length > 0);
    this.emptyEl.hidden = hasContent;

    // Warm primary video slot so duration metadata & first frame appear immediately
    if (wantUrl && this.videoPool.size === 0) {
      this.getPooledVideo("__primary__", wantUrl);
    }
    this.renderStageAt(this.app.skimmerMs ?? this.app.playheadMs);
  }

  applyVolume() {
    this.audioEngine.setMuted(this.app.muted);
    this.audioEngine.setMasterVolume(this.app.volume);
  }

  setPlaying(play) {
    this.app.playing = Boolean(play);
    if (play) {
      const { loopEnabled, loopInMs, loopOutMs } = this.app;
      if (loopEnabled && loopInMs != null && loopOutMs != null && loopOutMs > loopInMs) {
        if (this.app.playheadMs < loopInMs || this.app.playheadMs >= loopOutMs) {
          this.app.playheadMs = loopInMs;
        }
      }
      this.audioEngine.ensureContext();
      this.applyVolume();
      const scopeProj = this.app.getEditingScopeProject();
      const frame = evaluateProjectFrame(scopeProj, this.app.playheadMs, {
        width: this.stageCanvas.width,
        height: this.stageCanvas.height,
      });
      this.audioEngine.sync(scopeProj, this.app.playheadMs, true, this.app.playbackSpeed, frame);
    } else {
      this.audioEngine.pauseAll();
      for (const entry of this.videoPool.values()) {
        if (!entry.el.paused) entry.el.pause();
      }
    }
    this.renderStageAt(this.app.playheadMs);
  }

  seek(ms, opts = {}) {
    const dur = Math.max(1000, this.app.getEditingScopeProject().duration_ms || 60000);
    const clamped = clamp(Math.round(ms), 0, dur);
    this.app.playheadMs = clamped;
    this.renderStageAt(clamped);
    if (opts.scrubAudio && !this.app.playing) {
      this.audioEngine.scrubAt(this.app.getEditingScopeProject(), clamped);
    }
  }

  skimTo(ms, scrubAudio = false) {
    this.renderStageAt(ms);
    if (scrubAudio && !this.app.playing) {
      this.audioEngine.scrubAt(this.app.getEditingScopeProject(), ms);
    }
  }

  setTrimMonitor(outClip, inClip, outTimeMs, inTimeMs) {
    this.trimMonitor = { outClip, inClip, outTimeMs, inTimeMs };
    const badge = document.getElementById("trim-monitor-badge");
    if (badge) badge.hidden = false;
    this.renderStageAt(this.app.playheadMs);
  }

  clearTrimMonitor() {
    if (!this.trimMonitor) return;
    this.trimMonitor = null;
    const badge = document.getElementById("trim-monitor-badge");
    if (badge) badge.hidden = true;
    this.renderStageAt(this.app.playheadMs);
  }

  checkLoopBoundary() {
    const { loopEnabled, loopInMs, loopOutMs } = this.app;
    if (loopEnabled && loopInMs != null && loopOutMs != null && loopOutMs > loopInMs) {
      if (this.app.playheadMs >= loopOutMs) {
        this.app.playheadMs = loopInMs;
      }
    }
  }

  tick(dtMs) {
    const scopeProj = this.app.getEditingScopeProject();
    if (this.app.playing) {
      this.app.playheadMs += dtMs * this.app.playbackSpeed;
      this.checkLoopBoundary();
      const dur = Math.max(1000, scopeProj.duration_ms || 60000);
      if (this.app.playheadMs >= dur) {
        this.app.playheadMs = dur;
        this.setPlaying(false);
        this.app.updateTransportUI();
      }
    }

    const displayMs = this.app.skimmerMs != null && !this.app.playing ? this.app.skimmerMs : this.app.playheadMs;
    const frame = this.renderStageAt(displayMs);

    if (this.app.playing) {
      this.audioEngine.sync(scopeProj, this.app.playheadMs, true, this.app.playbackSpeed, frame);
    }
    this.updateVu();

    // Sync Multicam panel tiles if visible
    if (this.app.multicamPanel && this.app.showMulticam) {
      this.app.multicamPanel.syncToPlayhead(this.app.playheadMs, this.app.playing, this.app.playbackSpeed);
    }
  }

  updateVu() {
    const lv = this.audioEngine.getMasterLevels();
    const l = clamp(lv.peakL * 1.15, 0, 1);
    const r = clamp(lv.peakR * 1.15, 0, 1);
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

  // Backwards-compatible alias called by motion.js / inspector.js live sliders
  applyVideoTransform() {
    this.renderStageAt(this.app.skimmerMs ?? this.app.playheadMs);
  }

  resolveLayerMediaSource(layer, activeSlots) {
    if (!layer) return null;
    const url = layer.asset ? getMediaUrl(layer.asset, this.app.useProxies) : layer.url;
    if (!url) return null;

    if (layer.isImage) {
      return this.getCachedImage(url);
    }
    const slotKey = layer.clipId || "__legacy_video__";
    activeSlots.add(slotKey);
    const vid = this.getPooledVideo(slotKey, url);
    const targetSec = Math.max(0, (layer.sourceTimeMs || 0) / 1000);
    const rate = Math.abs(layer.instantRate || 1) * this.app.playbackSpeed;
    const canPlayFluid =
      this.app.playing &&
      !layer.isFrozen &&
      !layer.isReversed &&
      rate >= 0.25 &&
      rate <= 4.0;

    if (canPlayFluid) {
      if (Math.abs(vid.playbackRate - rate) > 0.03) vid.playbackRate = clamp(rate, 0.25, 4.0);
      if (Number.isFinite(vid.duration) && vid.duration > 0) {
        const clampedT = clamp(targetSec, 0, Math.max(0, vid.duration - 0.02));
        if (Math.abs(vid.currentTime - clampedT) > 0.12) {
          vid.currentTime = clampedT;
        }
      }
      if (vid.paused) vid.play().catch(() => {});
    } else {
      if (!vid.paused) vid.pause();
      if (Number.isFinite(vid.duration) && vid.duration > 0) {
        const clampedT = clamp(targetSec, 0, Math.max(0, vid.duration - 0.02));
        if (Math.abs(vid.currentTime - clampedT) > 0.025) {
          vid.currentTime = clampedT;
        }
      }
    }
    return vid.readyState >= 2 ? vid : null;
  }

  drawSingleLayerToCtx(ctx, layer, cw, ch, nowMs, activeSlots, skipEffects = false) {
    const media = this.resolveLayerMediaSource(layer, activeSlots);
    if (!media) return;
    const srcW = media.videoWidth || media.naturalWidth || cw;
    const srcH = media.videoHeight || media.naturalHeight || ch;
    if (srcW <= 0 || srcH <= 0) return;

    const sx = (layer.cropL || 0) * srcW;
    const sy = (layer.cropT || 0) * srcH;
    const sw = Math.max(1, (1 - (layer.cropL || 0) - (layer.cropR || 0)) * srcW);
    const sh = Math.max(1, (1 - (layer.cropT || 0) - (layer.cropB || 0)) * srcH);

    const hasHeavyFx =
      !skipEffects &&
      ((layer.fxChain && layer.fxChain.length > 0) ||
        layer.colorWheels?.enabled ||
        layer.colorCurves?.enabled ||
        (layer.lutPath && this.getParsedLut(layer.lutPath)) ||
        layer.mask?.enabled ||
        layer.cornerPin?.enabled ||
        layer.fadeTransitionIn ||
        layer.fadeTransitionOut);

    // Build basic CSS filter string for fast-path grading
    const gr = layer.grading || {};
    const sat = skipEffects ? 1 : (gr.saturation ?? 1);
    const con = skipEffects ? 1 : (gr.contrast ?? 1);
    const bri = skipEffects ? 1 : Math.max(0, 1 + (gr.brightness ?? 0));
    const inv = !skipEffects && gr.invertCursed ? 1 : 0;
    const cssFilter =
      Math.abs(sat - 1) > 0.01 || Math.abs(con - 1) > 0.01 || Math.abs(bri - 1) > 0.01 || inv
        ? `saturate(${sat.toFixed(2)}) contrast(${con.toFixed(2)}) brightness(${bri.toFixed(2)})${inv ? " invert(1)" : ""}`
        : "none";

    const drawGeometry = (targetCtx, useFilter) => {
      targetCtx.save();
      targetCtx.globalAlpha = clamp(layer.opacity ?? 1, 0, 1);
      targetCtx.globalCompositeOperation = mapBlendMode(layer.blendMode);
      if (useFilter) targetCtx.filter = cssFilter;

      const cx = layer.dstX + layer.dstW * 0.5 + (layer.anchorX || 0);
      const cy = layer.dstY + layer.dstH * 0.5 + (layer.anchorY || 0);
      targetCtx.translate(cx, cy);
      if (layer.rotationDeg) targetCtx.rotate((layer.rotationDeg * Math.PI) / 180);
      if (layer.skewXDeg || layer.skewYDeg) {
        targetCtx.transform(
          1,
          Math.tan(((layer.skewYDeg || 0) * Math.PI) / 180),
          Math.tan(((layer.skewXDeg || 0) * Math.PI) / 180),
          1,
          0,
          0
        );
      }
      targetCtx.translate(-(layer.anchorX || 0), -(layer.anchorY || 0));

      const rx = -layer.dstW * 0.5;
      const ry = -layer.dstH * 0.5;
      if ((layer.cornerRadius || 0) > 0.5) {
        targetCtx.beginPath();
        targetCtx.roundRect(rx, ry, layer.dstW, layer.dstH, layer.cornerRadius);
        targetCtx.clip();
      }
      targetCtx.drawImage(media, sx, sy, sw, sh, rx, ry, layer.dstW, layer.dstH);
      targetCtx.filter = "none";

      if ((layer.borderWidth || 0) > 0.5) {
        targetCtx.strokeStyle = layer.borderColor || "#FFFFFF";
        targetCtx.lineWidth = layer.borderWidth;
        if ((layer.cornerRadius || 0) > 0.5) {
          targetCtx.beginPath();
          targetCtx.roundRect(rx, ry, layer.dstW, layer.dstH, layer.cornerRadius);
          targetCtx.stroke();
        } else {
          targetCtx.strokeRect(rx, ry, layer.dstW, layer.dstH);
        }
      }
      targetCtx.restore();
    };

    if (!hasHeavyFx) {
      drawGeometry(ctx, true);
      return;
    }

    // Offscreen compositing path for FX chain, Color Wheels, Curves, LUT, Corner Pin, Masks & Fade Transitions
    this.ensureScratchSize(cw, ch);
    const lctx = this.scratchLayer.getContext("2d");
    lctx.clearRect(0, 0, cw, ch);

    if (layer.cornerPin?.enabled) {
      const rctx = this.scratchRaw.getContext("2d");
      rctx.clearRect(0, 0, cw, ch);
      rctx.drawImage(media, sx, sy, sw, sh, 0, 0, cw, ch);
      renderCornerPinCanvas(lctx, this.scratchRaw, cw, ch, layer.cornerPin, 10);
    } else {
      drawGeometry(lctx, true);
    }

    // Save pre-FX canvas if mask is apply-to-FX-only
    if (layer.mask?.enabled && layer.mask.apply_to_fx_only) {
      const rctx = this.scratchRaw.getContext("2d");
      rctx.clearRect(0, 0, cw, ch);
      rctx.drawImage(this.scratchLayer, 0, 0);
    }

    if (layer.fxChain?.length || (layer.motionBlurShutter > 1 && Math.hypot(layer.motionVelX || 0, layer.motionVelY || 0) > 1.2)) {
      applyFxChainToCanvas(lctx, cw, ch, layer.fxChain || [], nowMs, {
        localMs: layer.localMs,
        shutterAngle: layer.motionBlurShutter || layer.clip?.motion_blur_shutter || 0,
        motionVelX: layer.motionVelX || 0,
        motionVelY: layer.motionVelY || 0,
      });
    }
    if (layer.colorWheels?.enabled || layer.colorCurves?.enabled || (layer.lutPath && this.getParsedLut(layer.lutPath))) {
      applyColorGradingToCanvas(lctx, cw, ch, {
        colorWheels: layer.colorWheels,
        colorCurves: layer.colorCurves,
        lut: this.getParsedLut(layer.lutPath),
        lutStrength: layer.lutStrength ?? 1,
      });
    }

    // Single-clip Fade-In / Fade-Out VEGAS transition (composites against transparent blank!)
    if (layer.fadeTransitionIn || layer.fadeTransitionOut) {
      const bctx = this.scratchBlank.getContext("2d");
      bctx.clearRect(0, 0, cw, ch);
      const outC = this.scratchOut;
      const octx = outC.getContext("2d");
      octx.clearRect(0, 0, cw, ch);
      if (layer.fadeTransitionIn) {
        renderTransitionComposite(octx, this.scratchBlank, this.scratchLayer, cw, ch, layer.fadeTransitionIn, layer.fadeTransitionIn.progress);
        lctx.clearRect(0, 0, cw, ch);
        lctx.drawImage(outC, 0, 0);
      }
      if (layer.fadeTransitionOut) {
        renderTransitionComposite(octx, this.scratchLayer, this.scratchBlank, cw, ch, layer.fadeTransitionOut, layer.fadeTransitionOut.progress);
        lctx.clearRect(0, 0, cw, ch);
        lctx.drawImage(outC, 0, 0);
      }
    }

    ctx.save();
    ctx.globalCompositeOperation = mapBlendMode(layer.blendMode);
    if (layer.mask?.enabled) {
      applyMaskToCanvas(ctx, this.scratchLayer, cw, ch, layer.mask, layer.mask.apply_to_fx_only ? this.scratchRaw : null);
    } else {
      ctx.drawImage(this.scratchLayer, 0, 0);
    }
    ctx.restore();
  }

  renderDualTrimMonitor(cw, ch, activeSlots) {
    const tm = this.trimMonitor;
    if (!tm) return;
    const ctx = this.sctx;
    ctx.clearRect(0, 0, cw, ch);
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, cw, ch);

    const drawHalf = (clip, timeMs, xOff, halfW, label) => {
      const asset = (this.app.project.assets || []).find((a) => a.id === clip?.asset_id);
      const url = asset ? getMediaUrl(asset, this.app.useProxies) : "";
      if (url) {
        const fakeLayer = {
          clipId: `trim_${label}_${clip.id}`,
          asset,
          url,
          isImage: asset?.kind === "image",
          sourceTimeMs: Math.max(0, timeMs),
          instantRate: 1,
          isFrozen: true,
        };
        const media = this.resolveLayerMediaSource(fakeLayer, activeSlots);
        if (media) {
          const mw = media.videoWidth || media.naturalWidth || 16;
          const mh = media.videoHeight || media.naturalHeight || 9;
          const scale = Math.min(halfW / mw, ch / mh);
          const dw = mw * scale;
          const dh = mh * scale;
          ctx.drawImage(media, xOff + (halfW - dw) * 0.5, (ch - dh) * 0.5, dw, dh);
        }
      }
      ctx.fillStyle = "rgba(11,11,13,0.85)";
      ctx.fillRect(xOff + 10, 10, 150, 26);
      ctx.fillStyle = "#F5F5F7";
      ctx.font = '600 12px "JetBrains Mono", monospace';
      ctx.fillText(`${label} · ${fmtTime(timeMs)}`, xOff + 18, 27);
    };

    const half = Math.floor(cw * 0.5);
    drawHalf(tm.outClip, tm.outTimeMs, 0, half - 1, "OUT");
    drawHalf(tm.inClip, tm.inTimeMs, half + 1, cw - half - 1, "IN");
    ctx.fillStyle = "#5BA4FF";
    ctx.fillRect(half - 1, 0, 2, ch);
  }

  renderStageAt(nowMs) {
    const scopeProj = this.app.getEditingScopeProject();
    const cw = this.stageCanvas.width;
    const ch = this.stageCanvas.height;
    const activeSlots = new Set();

    const frame = evaluateProjectFrame(scopeProj, nowMs, { width: cw, height: ch });
    this.lastRenderedFrame = frame;

    if (this.trimMonitor) {
      this.renderDualTrimMonitor(cw, ch, activeSlots);
      this.renderOverlay(frame);
      return frame;
    }

    const ctx = this.sctx;
    ctx.clearRect(0, 0, cw, ch);

    // Interleave standalone videoLayers and paired overlap transitions in exact track order
    const items = [
      ...frame.videoLayers.map((l) => ({ type: "layer", order: l.trackOrder ?? 0, data: l })),
      ...frame.transitions.map((t) => ({ type: "transition", order: t.trackOrder ?? 0, data: t })),
    ].sort((a, b) => b.order - a.order);

    const drawPipeline = (targetCtx, skipFx) => {
      for (const item of items) {
        if (item.type === "layer") {
          this.drawSingleLayerToCtx(targetCtx, item.data, cw, ch, nowMs, activeSlots, skipFx);
        } else {
          const tr = item.data;
          this.ensureScratchSize(cw, ch);
          const octx = this.scratchOut.getContext("2d");
          const ictx = this.scratchIn.getContext("2d");
          octx.clearRect(0, 0, cw, ch);
          ictx.clearRect(0, 0, cw, ch);
          this.drawSingleLayerToCtx(octx, tr.outLayer, cw, ch, nowMs, activeSlots, skipFx);
          this.drawSingleLayerToCtx(ictx, tr.inLayer, cw, ch, nowMs, activeSlots, skipFx);
          renderTransitionComposite(targetCtx, this.scratchOut, this.scratchIn, cw, ch, tr.overlap, tr.progress);
        }
      }

      if (!skipFx && frame.adjustmentFx?.length) {
        for (const afx of frame.adjustmentFx) {
          if (afx.fxChain?.length) {
            applyFxChainToCanvas(targetCtx, cw, ch, afx.fxChain, nowMs);
          }
          if (afx.colorWheels?.enabled || afx.colorCurves?.enabled || (afx.lutPath && this.getParsedLut(afx.lutPath))) {
            applyColorGradingToCanvas(targetCtx, cw, ch, {
              colorWheels: afx.colorWheels,
              colorCurves: afx.colorCurves,
              lut: this.getParsedLut(afx.lutPath),
              lutStrength: afx.lutStrength ?? 1,
            });
          }
          if (afx.vignetteMode && afx.vignetteMode !== "none" && afx.vignetteStrength > 0.01) {
            const str = clamp(afx.vignetteStrength, 0.1, 0.95);
            const g = targetCtx.createRadialGradient(cw * 0.5, ch * 0.5, cw * 0.22, cw * 0.5, ch * 0.5, cw * 0.68);
            g.addColorStop(0, "rgba(0,0,0,0)");
            g.addColorStop(1, `rgba(0,0,0,${str})`);
            targetCtx.fillStyle = g;
            targetCtx.fillRect(0, 0, cw, ch);
          }
          if (afx.fadeBlack > 0.01) {
            targetCtx.fillStyle = `rgba(0,0,0,${clamp(afx.fadeBlack, 0, 1)})`;
            targetCtx.fillRect(0, 0, cw, ch);
          }
          if (afx.fadeWhite > 0.01) {
            targetCtx.fillStyle = `rgba(255,255,255,${clamp(afx.fadeWhite, 0, 1)})`;
            targetCtx.fillRect(0, 0, cw, ch);
          }
        }
      }
    };

    if (this.app.compareSplitEnabled) {
      // Right side: full graded/FX output
      drawPipeline(ctx, false);
      // Left side: unprocessed source clipped at splitX
      const splitPx = Math.round(clamp(this.compareSplitX, 0.05, 0.95) * cw);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, splitPx, ch);
      ctx.clip();
      ctx.clearRect(0, 0, splitPx, ch);
      drawPipeline(ctx, true);
      ctx.restore();
      if (this.compareHandleEl) {
        this.compareHandleEl.hidden = false;
        this.compareHandleEl.style.left = `${(this.compareSplitX * 100).toFixed(2)}%`;
      }
    } else {
      if (this.compareHandleEl) this.compareHandleEl.hidden = true;
      drawPipeline(ctx, false);
    }

    // Pause idle pooled videos not active in current frame
    for (const [key, entry] of this.videoPool.entries()) {
      if (!activeSlots.has(key) && !entry.el.paused) {
        entry.el.pause();
      }
    }

    this.renderOverlay(frame);
    this.updateScopes(false);
    return frame;
  }

  updateScopes(force = false) {
    if (!this.app.showScopes || !this.scopeCanvas) return;
    const now = performance.now();
    if (!force && now - this.lastScopeTs < 66) return;
    this.lastScopeTs = now;
    renderVideoScopes(this.scopeCanvas, this.stageCanvas, this.scopeMode);
  }

  renderOverlay(preEvaluatedFrame = null) {
    const ctx = this.ctx;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    ctx.clearRect(0, 0, cw, ch);

    const sx = cw / 1920;
    const sy = ch / 1080;
    const scopeProj = this.app.getEditingScopeProject();
    const now = this.app.skimmerMs != null && !this.app.playing ? this.app.skimmerMs : this.app.playheadMs;
    const frame = preEvaluatedFrame || this.lastRenderedFrame || evaluateProjectFrame(scopeProj, now, { width: cw, height: ch });

    // 1. Safe Guides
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

    // 2. Snap center crosshairs while dragging
    if (this.drag) {
      ctx.save();
      ctx.strokeStyle = "rgba(91, 164, 255, 0.9)";
      ctx.lineWidth = Math.max(1, sx * 1.8);
      ctx.setLineDash([5, 4]);
      if (this.snapX) { ctx.beginPath(); ctx.moveTo(cw * 0.5, 0); ctx.lineTo(cw * 0.5, ch); ctx.stroke(); }
      if (this.snapY) { ctx.beginPath(); ctx.moveTo(0, ch * 0.5); ctx.lineTo(cw, ch * 0.5); ctx.stroke(); }
      ctx.restore();
    }

    // 3. Multi-stroke WYSIWYG Captions from unified Phase 0 evaluator
    let bottomStack = 0;
    let topStack = 0;
    this.activeGizmo = null;

    for (const cap of frame.captions || []) {
      const { sub, style: st, anim, motion: m } = cap;
      const pos = st.position || {};
      const mX = m.x || 0;
      const mY = m.y || 0;
      const mSX = (m.scale_x ?? 100) / 100;
      const mSY = (m.scale_y ?? 100) / 100;
      const mRot = m.rotation_deg || 0;
      const mSkewX = m.skew_x_deg || 0;
      const mSkewY = m.skew_y_deg || 0;
      const mAncX = (m.anchor_x || 0) * sx;
      const mAncY = (m.anchor_y || 0) * sy;
      let alpha = (st.opacity ?? 1) * (anim.opacity ?? 1) * (m.opacity ?? 1);
      if (cap.fadeTransitionIn) alpha *= cap.fadeTransitionIn.progress;
      if (cap.fadeTransitionOut) alpha *= 1 - cap.fadeTransitionOut.progress;

      let display = st.uppercase ? sub.text.toUpperCase() : sub.text;
      if (anim.revealChars >= 0) display = display.slice(0, anim.revealChars);
      const lines = display.split("\n");

      const fontSize = Math.max(12, (st.font_size || 52) * sy * (anim.scale || 1));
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
      const boxCx = (align === "left" ? baseX + maxW * 0.5 : align === "right" ? baseX - maxW * 0.5 : baseX) + ((anim.dx || 0) + mX) * sx;
      const boxCy = baseY - totalH * 0.5 + ((anim.dy || 0) + mY) * sy;
      const totalRot = (st.rotation_deg || 0) + (anim.rotDeg || 0) + mRot;
      const effSX = ((st.scale_x || 100) / 100) * mSX;
      const effSY = ((st.scale_y || 100) / 100) * mSY;

      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.translate(boxCx + mAncX, boxCy + mAncY);
      ctx.rotate((totalRot * Math.PI) / 180);
      ctx.transform(1, Math.tan((mSkewY * Math.PI) / 180), Math.tan((mSkewX * Math.PI) / 180), 1, 0, 0);
      ctx.scale(effSX, effSY);
      ctx.translate(-mAncX, -mAncY);

      const drawX = align === "left" ? -maxW * 0.5 : align === "right" ? maxW * 0.5 : 0;

      if (st.background_box?.enabled) {
        const px = (st.background_box.padding_h || 14) * sx;
        const py = (st.background_box.padding_v || 7) * sy;
        const rad = (st.background_box.border_radius || 6) * sy;
        ctx.fillStyle = hexToRgba(st.background_box.color || "#000000", st.background_box.opacity ?? 0.65);
        ctx.beginPath();
        ctx.roundRect(-maxW * 0.5 - px, -totalH * 0.5 - py, maxW + px * 2, totalH + py * 2, rad);
        ctx.fill();
      }

      const tr = sub.track_id ? (scopeProj.tracks || []).find((t) => t.id === sub.track_id) : null;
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
        if (anim.karaokeProgress >= 0 && st.secondary_color) {
          ctx.fillStyle = hexToRgba(st.color || "#FFFFFF", 1);
          ctx.fillText(line, drawX, ly);
          ctx.save();
          ctx.beginPath();
          const left = align === "left" ? 0 : align === "right" ? -maxW : -maxW * 0.5;
          ctx.rect(left, ly - lineHeight * 1.1, maxW * anim.karaokeProgress, lineHeight * 1.3);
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

    // 4. Interactive Clip Overlays (Ken Burns Start/End Boxes, 4-Corner Pin, Shape/Bézier Mask)
    const activeClip = this.app.getActiveVideoClip();
    if (activeClip && this.app.inspTab === "crop") {
      if (activeClip.ken_burns?.enabled) {
        renderKenBurnsOverlay(ctx, cw, ch, activeClip.ken_burns, this.stageOverlayDrag?.box || null);
      }
      if (activeClip.corner_pin?.enabled) {
        renderCornerPinOverlay(ctx, cw, ch, activeClip.corner_pin, this.stageOverlayDrag?.corner || null);
      }
      if (activeClip.mask?.enabled) {
        renderMaskOverlay(ctx, cw, ch, activeClip.mask, this.stageOverlayDrag?.index ?? -1);
      }
    }

    // 5. Rotated Caption Direct-Manipulation Gizmo + Rotation Handle + Live HUD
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
      ctx.beginPath(); ctx.moveTo(0, -gh * 0.5); ctx.lineTo(0, -gh * 0.5 - rotOff + hs * 0.6); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, -gh * 0.5 - rotOff, hs * 0.55, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();

      if (this.drag) {
        const sub = scopeProj.subtitles.find((s) => s.id === this.drag.subId);
        const st = sub ? resolveSubStyle(scopeProj, sub) : null;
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

  wireCompareDivider() {
    if (!this.compareHandleEl) return;
    let dragging = false;
    this.compareHandleEl.addEventListener("pointerdown", (ev) => {
      ev.stopPropagation();
      dragging = true;
      this.compareHandleEl.setPointerCapture(ev.pointerId);
    });
    this.compareHandleEl.addEventListener("pointermove", (ev) => {
      if (!dragging) return;
      const r = this.stageFrame.getBoundingClientRect();
      this.compareSplitX = clamp((ev.clientX - r.left) / Math.max(1, r.width), 0.05, 0.95);
      this.renderStageAt(this.app.skimmerMs ?? this.app.playheadMs);
    });
    const end = () => { dragging = false; };
    this.compareHandleEl.addEventListener("pointerup", end);
    this.compareHandleEl.addEventListener("pointercancel", end);
  }

  wireDragDrop() {
    this.stageWrap.addEventListener("dragover", (e) => {
      e.preventDefault();
      if (this.app.draggingMediaAssetIds?.length) e.dataTransfer.dropEffect = "copy";
      this.stageWrap.classList.add("drop-active");
    });
    this.stageWrap.addEventListener("dragleave", () => this.stageWrap.classList.remove("drop-active"));
    this.stageWrap.addEventListener("drop", (e) => {
      e.preventDefault();
      this.stageWrap.classList.remove("drop-active");
      let mediaIds = this.app.draggingMediaAssetIds;
      if (!mediaIds?.length) {
        try {
          const raw = e.dataTransfer?.getData("application/x-clippa-media");
          if (raw) mediaIds = JSON.parse(raw);
        } catch {
          mediaIds = null;
        }
      }
      if (Array.isArray(mediaIds) && mediaIds.length > 0) {
        this.app.dropAssetsOntoTimeline(mediaIds, null, Math.round(this.app.playheadMs));
        this.app.draggingMediaAssetIds = null;
        return;
      }
      this.app.setStatus("Use + Media or File → Open Media to link local files securely");
      this.app.openMedia("video");
    });
  }

  wireGizmoPointer() {
    const getNorm = (ev) => {
      const r = this.gizmoLayer.getBoundingClientRect();
      return {
        x: clamp((ev.clientX - r.left) / Math.max(1, r.width), 0, 1),
        y: clamp((ev.clientY - r.top) / Math.max(1, r.height), 0, 1),
      };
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
    const hitCaptionGizmo = (nx, ny) => {
      const g = this.activeGizmo;
      if (!g) return null;
      const { lx, ly } = toLocal(nx, ny, g);
      const hw = g.w * 1920 * 0.5;
      const hh = g.h * 1080 * 0.5;
      if (Math.hypot(lx, ly - (-hh - 52)) < 28) return "rotate";
      const tol = 28;
      if (Math.abs(Math.abs(lx) - hw) < tol && Math.abs(Math.abs(ly) - hh) < tol) return "scale";
      if (Math.abs(lx) <= hw && Math.abs(ly) <= hh) return "move";
      return null;
    };

    const syncKbRects = (kb) => {
      // Keep both schema field names synced (#8 start_rect/end_rect AND evaluator.js start/end)
      kb.start = kb.start_rect;
      kb.end = kb.end_rect;
      kb.curve = kb.easing || kb.curve || "smooth";
    };

    this.gizmoLayer.addEventListener("pointermove", (ev) => {
      const p = getNorm(ev);

      // 1. Active Clip Stage Overlay Drag (Ken Burns / Corner Pin / Mask)
      if (this.stageOverlayDrag) {
        const sd = this.stageOverlayDrag;
        sd.moved = true;
        if (sd.type === "ken_burns") {
          const rect = sd.box === "start" ? sd.clip.ken_burns.start_rect : sd.clip.ken_burns.end_rect;
          const dx = p.x - sd.startX;
          const dy = p.y - sd.startY;
          if (sd.handle === "move") {
            rect.x = clamp(sd.origRect.x + dx, 0, 1 - rect.w);
            rect.y = clamp(sd.origRect.y + dy, 0, 1 - rect.h);
          } else if (sd.handle === "br") {
            rect.w = clamp(sd.origRect.w + dx, 0.1, 1 - rect.x);
            rect.h = clamp(sd.origRect.h + dy, 0.1, 1 - rect.y);
          } else if (sd.handle === "tl") {
            const nx = clamp(sd.origRect.x + dx, 0, sd.origRect.x + sd.origRect.w - 0.1);
            const ny = clamp(sd.origRect.y + dy, 0, sd.origRect.y + sd.origRect.h - 0.1);
            rect.w = sd.origRect.x + sd.origRect.w - nx;
            rect.h = sd.origRect.y + sd.origRect.h - ny;
            rect.x = nx;
            rect.y = ny;
          } else if (sd.handle === "tr") {
            const ny = clamp(sd.origRect.y + dy, 0, sd.origRect.y + sd.origRect.h - 0.1);
            rect.w = clamp(sd.origRect.w + dx, 0.1, 1 - rect.x);
            rect.h = sd.origRect.y + sd.origRect.h - ny;
            rect.y = ny;
          } else if (sd.handle === "bl") {
            const nx = clamp(sd.origRect.x + dx, 0, sd.origRect.x + sd.origRect.w - 0.1);
            rect.w = sd.origRect.x + sd.origRect.w - nx;
            rect.x = nx;
            rect.h = clamp(sd.origRect.h + dy, 0.1, 1 - rect.y);
          }
          syncKbRects(sd.clip.ken_burns);
        } else if (sd.type === "corner_pin") {
          sd.clip.corner_pin[`${sd.corner}_x`] = Number(p.x.toFixed(4));
          sd.clip.corner_pin[`${sd.corner}_y`] = Number(p.y.toFixed(4));
        } else if (sd.type === "mask") {
          const m = sd.clip.mask;
          if (sd.hit.kind === "center") {
            m.x = Number(p.x.toFixed(4));
            m.y = Number(p.y.toFixed(4));
          } else if (m.points && m.points[sd.hit.index]) {
            const pt = m.points[sd.hit.index];
            if (sd.hit.kind === "point") {
              const dx = p.x - pt.x;
              const dy = p.y - pt.y;
              pt.x = p.x; pt.y = p.y;
              pt.in_x = (pt.in_x ?? pt.x) + dx;
              pt.in_y = (pt.in_y ?? pt.y) + dy;
              pt.out_x = (pt.out_x ?? pt.x) + dx;
              pt.out_y = (pt.out_y ?? pt.y) + dy;
            } else if (sd.hit.kind === "in") {
              pt.in_x = p.x; pt.in_y = p.y;
            } else if (sd.hit.kind === "out") {
              pt.out_x = p.x; pt.out_y = p.y;
            }
          }
        }
        this.renderStageAt(this.app.playheadMs);
        return;
      }

      // 2. Caption Gizmo Drag
      if (!this.drag) {
        const clip = this.app.getActiveVideoClip();
        if (clip && this.app.inspTab === "crop") {
          if (clip.corner_pin?.enabled && hitTestCornerPin(p.x, p.y, clip.corner_pin)) {
            this.gizmoLayer.style.cursor = "move";
            return;
          }
          if (clip.mask?.enabled && hitTestMaskOverlay(p.x, p.y, clip.mask)) {
            this.gizmoLayer.style.cursor = "move";
            return;
          }
          if (clip.ken_burns?.enabled && hitTestKenBurnsOverlay(p.x, p.y, clip.ken_burns)) {
            this.gizmoLayer.style.cursor = "grab";
            return;
          }
        }
        const hit = hitCaptionGizmo(p.x, p.y);
        this.gizmoLayer.style.cursor = hit === "scale" ? "nwse-resize" : hit === "rotate" ? "crosshair" : hit === "move" ? "grab" : "default";
        return;
      }

      const sub = this.app.getEditingScopeProject().subtitles.find((s) => s.id === this.drag.subId);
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
        st.position.custom_x = Math.round(clamp(nx, 80, 1840));
        st.position.custom_y = Math.round(clamp(ny, 80, 1040));
      } else if (this.drag.mode === "scale") {
        const dist = Math.hypot((p.x - this.drag.cx) * 1920, (p.y - this.drag.cy) * 1080);
        const ratio = clamp(dist / Math.max(24, this.drag.baseDist), 0.4, 3.5);
        st.font_size = Math.round(clamp(this.drag.origSize * ratio, 16, 180));
      } else if (this.drag.mode === "rotate") {
        const ang = (Math.atan2((p.y - this.drag.cy) * 1080, (p.x - this.drag.cx) * 1920) * 180) / Math.PI + 90;
        st.rotation_deg = Math.round(ang * 2) / 2;
      }
      this.drag.moved = true;
      this.renderOverlay();
    });

    this.gizmoLayer.addEventListener("pointerdown", (ev) => {
      const p = getNorm(ev);

      // Check Crop stage interactive overlays first when on Crop tab
      const clip = this.app.getActiveVideoClip();
      if (clip && this.app.inspTab === "crop") {
        if (clip.corner_pin?.enabled) {
          const cKey = hitTestCornerPin(p.x, p.y, clip.corner_pin);
          if (cKey) {
            ev.preventDefault();
            this.gizmoLayer.setPointerCapture(ev.pointerId);
            this.stageOverlayDrag = { type: "corner_pin", clip, corner: cKey, moved: false };
            return;
          }
        }
        if (clip.mask?.enabled) {
          const mHit = hitTestMaskOverlay(p.x, p.y, clip.mask);
          if (mHit) {
            ev.preventDefault();
            this.gizmoLayer.setPointerCapture(ev.pointerId);
            this.stageOverlayDrag = { type: "mask", clip, hit: mHit, index: mHit.index ?? -1, moved: false };
            return;
          }
        }
        if (clip.ken_burns?.enabled) {
          const kbHit = hitTestKenBurnsOverlay(p.x, p.y, clip.ken_burns);
          if (kbHit) {
            ev.preventDefault();
            this.gizmoLayer.setPointerCapture(ev.pointerId);
            const kb = clip.ken_burns;
            if (!kb.start_rect) kb.start_rect = { ...(kb.start || { x: 0, y: 0, w: 1, h: 1 }) };
            if (!kb.end_rect) kb.end_rect = { ...(kb.end || { x: 0.15, y: 0.12, w: 0.7, h: 0.7 }) };
            const origRect = structuredClone(kbHit.box === "start" ? kb.start_rect : kb.end_rect);
            this.stageOverlayDrag = {
              type: "ken_burns",
              clip,
              box: kbHit.box,
              handle: kbHit.handle,
              startX: p.x,
              startY: p.y,
              origRect,
              moved: false,
            };
            return;
          }
        }
      }

      const hit = hitCaptionGizmo(p.x, p.y);
      if (!hit || !this.activeGizmo) return;
      const sub = this.app.getEditingScopeProject().subtitles.find((s) => s.id === this.activeGizmo.id);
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
      if (this.stageOverlayDrag) {
        const sd = this.stageOverlayDrag;
        this.stageOverlayDrag = null;
        if (sd.moved) {
          const labels = {
            ken_burns: "Adjust Ken Burns box",
            corner_pin: "Adjust 4-Corner Pin",
            mask: "Adjust clip mask",
          };
          this.app.commitProject(labels[sd.type] || "Edit stage overlay");
        }
        return;
      }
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
