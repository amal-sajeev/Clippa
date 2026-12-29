// Live GPU Video Stage, Web Audio Stereo VU Meter, Multi-Stroke Caption Canvas,
// and Direct-Manipulation Transform Gizmo.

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
    st.font_size = Math.round((st.font_size || 50) * 1.18);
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
  const anySolo = project.tracks.some((t) => t.solo);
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

export class PreviewStage {
  constructor(app) {
    this.app = app;
    this.video = document.getElementById("main-video");
    this.canvas = document.getElementById("overlay-canvas");
    this.ctx = this.canvas.getContext("2d");
    this.gizmoLayer = document.getElementById("stage-gizmo");
    this.stageFrame = document.getElementById("stage-frame");
    this.emptyEl = document.getElementById("stage-empty");

    this.vuL = document.getElementById("vu-l");
    this.vuR = document.getElementById("vu-r");
    this.buildVuBars();

    this.loadedSrc = "";
    this.audioCtx = null;
    this.analyserL = null;
    this.analyserR = null;
    this.vuDataL = null;
    this.vuDataR = null;
    this.audioWired = false;

    this.activeGizmo = null; // { isSub, id, cx, cy, w, h, rot }
    this.drag = null;
    this.snapX = false;
    this.snapY = false;

    this.wireVideoEvents();
    this.wireGizmoPointer();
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
      const split = this.audioCtx.createChannelSplitter(2);
      this.analyserL = this.audioCtx.createAnalyser();
      this.analyserR = this.audioCtx.createAnalyser();
      this.analyserL.fftSize = 256;
      this.analyserR.fftSize = 256;
      this.vuDataL = new Uint8Array(this.analyserL.frequencyBinCount);
      this.vuDataR = new Uint8Array(this.analyserR.frequencyBinCount);
      src.connect(split);
      split.connect(this.analyserL, 0);
      split.connect(this.analyserR, 1);
      src.connect(this.audioCtx.destination);
      this.audioWired = true;
    } catch {
      // Cross-origin or unsupported Web Audio falls back gracefully to silent meter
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
      this.video.volume = Math.min(1, Math.max(0, this.app.volume));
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
    if (this.analyserL && this.analyserR && !this.video.paused) {
      this.analyserL.getByteTimeDomainData(this.vuDataL);
      this.analyserR.getByteTimeDomainData(this.vuDataR);
      let pkL = 0;
      let pkR = 0;
      for (let i = 0; i < this.vuDataL.length; i++) {
        pkL = Math.max(pkL, Math.abs(this.vuDataL[i] - 128) / 128);
        pkR = Math.max(pkR, Math.abs(this.vuDataR[i] - 128) / 128);
      }
      l = Math.min(1, pkL * 1.45 * this.app.volume);
      r = Math.min(1, pkR * 1.45 * this.app.volume);
    }
    const onL = Math.round(l * 12);
    const onR = Math.round(r * 12);
    for (let i = 0; i < 12; i++) {
      this.segsL[i].classList.toggle("on", i < onL);
      this.segsR[i].classList.toggle("on", i < onR);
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

    let scale = activeClip?.scale ?? 1;
    let tx = activeClip?.pos_x ?? 0;
    let ty = activeClip?.pos_y ?? 0;
    let rot = activeClip?.rotation_deg ?? 0;
    let sat = activeClip?.saturation ?? 1;
    let con = activeClip?.contrast ?? 1;
    let bri = 1 + (activeClip?.brightness ?? 0);
    let inv = activeClip?.invert_cursed ? 1 : 0;

    if (activeClip?.zoom_mode === "punch_in") {
      scale = activeClip.zoom_target_scale || 2.25;
      tx = (0.5 - (activeClip.zoom_focus_x ?? 0.5)) * 100 * (scale - 1);
      ty = (0.5 - (activeClip.zoom_focus_y ?? 0.5)) * 100 * (scale - 1);
    }

    for (const fx of fxClips) {
      sat *= fx.saturation ?? 1;
      con *= fx.contrast ?? 1;
      bri += fx.brightness ?? 0;
      if (fx.invert_cursed) inv = 1;
    }

    this.video.style.transform =
      Math.abs(scale - 1) > 0.001 || Math.abs(tx) > 0.1 || Math.abs(ty) > 0.1 || Math.abs(rot) > 0.05
        ? `translate(${tx / 19.2}%, ${ty / 10.8}%) scale(${scale}) rotate(${rot}deg)`
        : "none";
    const filter =
      Math.abs(sat - 1) > 0.01 || Math.abs(con - 1) > 0.01 || Math.abs(bri - 1) > 0.01 || inv
        ? `saturate(${sat.toFixed(2)}) contrast(${con.toFixed(2)}) brightness(${Math.max(0, bri).toFixed(2)})${inv ? " invert(1)" : ""}`
        : "none";
    this.video.style.filter = filter;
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
      (c) =>
        c.kind === "fx" &&
        c.vignette_mode &&
        c.vignette_mode !== "none" &&
        now >= c.start_ms &&
        now < c.end_ms &&
        trackIsVisible(proj, c.track_id)
    );
    if (vigClip) {
      const str = Math.max(0.15, Math.min(0.95, vigClip.vignette_strength || 0.65));
      const g = ctx.createRadialGradient(cw * 0.5, ch * 0.5, cw * 0.22, cw * 0.5, ch * 0.5, cw * 0.68);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(1, `rgba(0,0,0,${str})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, cw, ch);
    }

    // 2. Safe guides
    if (this.app.showSafeGuides) {
      ctx.save();
      ctx.strokeStyle = "rgba(181, 234, 215, 0.55)";
      ctx.lineWidth = Math.max(1, sx * 1.6);
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(cw * 0.05, ch * 0.05, cw * 0.9, ch * 0.9);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.3)";
      ctx.strokeRect(cw * 0.1, ch * 0.1, cw * 0.8, ch * 0.8);
      ctx.restore();
    }

    // 3. Snap center crosshairs while dragging gizmo
    if (this.drag) {
      ctx.save();
      ctx.strokeStyle = "rgba(181, 234, 215, 0.85)";
      ctx.lineWidth = Math.max(1, sx * 1.6);
      ctx.setLineDash([4, 4]);
      if (this.snapX) {
        ctx.beginPath();
        ctx.moveTo(cw * 0.5, 0);
        ctx.lineTo(cw * 0.5, ch);
        ctx.stroke();
      }
      if (this.snapY) {
        ctx.beginPath();
        ctx.moveTo(0, ch * 0.5);
        ctx.lineTo(cw, ch * 0.5);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. Multi-stroke WYSIWYG Captions
    let bottomStack = 0;
    let topStack = 0;
    this.activeGizmo = null;

    for (const sub of proj.subtitles) {
      if (now < sub.start_ms || now > sub.end_ms) continue;
      if (!sub.text || !sub.text.trim()) continue;
      if (sub.track_id && !trackIsVisible(proj, sub.track_id)) continue;

      const st = resolveSubStyle(proj, sub);
      const pos = st.position || {};
      const display = st.uppercase ? sub.text.toUpperCase() : sub.text;
      const lines = display.split("\n");

      // Corner fade envelope
      let alpha = st.opacity ?? 1;
      const elapsed = now - sub.start_ms;
      const remain = sub.end_ms - now;
      if (sub.fade_in_ms > 0 && elapsed < sub.fade_in_ms) {
        alpha *= Math.max(0, elapsed / sub.fade_in_ms);
      }
      if (sub.fade_out_ms > 0 && remain < sub.fade_out_ms) {
        alpha *= Math.max(0, remain / sub.fade_out_ms);
      }

      // Kinetic shake
      let kdx = 0;
      let kdy = 0;
      let krot = 0;
      const k = st.kinetic || {};
      if (k.shake_amp_x > 0 || k.shake_amp_y > 0) {
        const t = now / 1000;
        const f = k.shake_freq_hz || 28;
        kdx = Math.sin(t * f * 6.283) * (k.shake_amp_x || 0);
        kdy = Math.cos(t * (f * 1.13) * 6.283) * (k.shake_amp_y || 0);
        krot = Math.sin(t * f * 4.1) * (k.shake_rot_deg || 0);
      }

      const fontSize = Math.max(10, (st.font_size || 52) * sy);
      const lineHeight = fontSize * (st.line_height || 1.25);
      const weight = st.bold ? "800" : "500";
      const italic = st.italic ? "italic " : "";
      ctx.font = `${italic}${weight} ${fontSize}px "${st.font_family || "Inter Tight"}", "Segoe UI", sans-serif`;
      ctx.textBaseline = "bottom";
      const align = pos.alignment === "left" ? "left" : pos.alignment === "right" ? "right" : "center";
      ctx.textAlign = align;

      let baseX = cw * 0.5;
      if (pos.vertical === "custom" && pos.custom_x != null) {
        baseX = pos.custom_x * sx;
      } else if (align === "left") {
        baseX = (pos.margin_left ?? 48) * sx;
      } else if (align === "right") {
        baseX = cw - (pos.margin_right ?? 48) * sx;
      }

      let baseY = ch - (pos.margin_vertical ?? 54) * sy;
      if (pos.vertical === "custom" && pos.custom_y != null) {
        baseY = pos.custom_y * sy;
      } else if (pos.vertical === "top") {
        baseY = (pos.margin_vertical ?? 54) * sy + lines.length * lineHeight + topStack * lineHeight;
        topStack += lines.length;
      } else if (pos.vertical === "middle") {
        baseY = ch * 0.5 + (lines.length * lineHeight) * 0.5;
      } else {
        baseY = ch - (pos.margin_vertical ?? 54) * sy - bottomStack * lineHeight;
        bottomStack += lines.length;
      }

      let maxW = 0;
      for (const ln of lines) maxW = Math.max(maxW, ctx.measureText(ln).width);
      const totalH = lines.length * lineHeight;
      const boxCx =
        align === "left" ? baseX + maxW * 0.5 : align === "right" ? baseX - maxW * 0.5 : baseX;
      const boxCy = baseY - totalH * 0.5;

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.translate(boxCx + kdx * sx, boxCy + kdy * sy);
      ctx.rotate(((st.rotation_deg || 0) + krot) * (Math.PI / 180));
      ctx.scale((st.scale_x || 100) / 100, 1);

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

      // Widest-first multi-stroke outlines
      const strokes = [...(st.strokes || [])].sort((a, b) => (b.width || 0) - (a.width || 0));
      const shadows = st.shadows || [];

      for (let li = 0; li < lines.length; li++) {
        const line = lines[li];
        const ly = -totalH * 0.5 + (li + 1) * lineHeight;

        if (shadows.length > 0) {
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
        ctx.fillStyle = hexToRgba(st.color || "#FFFFFF", 1);
        ctx.fillText(line, drawX, ly);
      }

      ctx.restore();

      if (sub.id === this.app.selectedSubId) {
        const padX = 12 * sx;
        const padY = 8 * sy;
        this.activeGizmo = {
          id: sub.id,
          cx: boxCx / cw,
          cy: boxCy / ch,
          w: (maxW + padX * 2) / cw,
          h: (totalH + padY * 2) / ch,
          rot: st.rotation_deg || 0,
        };
      }
    }

    // 5. Direct Manipulation Gizmo Box
    if (this.activeGizmo) {
      const g = this.activeGizmo;
      const gx = g.cx * cw;
      const gy = g.cy * ch;
      const gw = g.w * cw;
      const gh = g.h * ch;
      const hs = Math.max(6, 8 * (cw / 960));
      ctx.save();
      ctx.translate(gx, gy);
      ctx.rotate((g.rot * Math.PI) / 180);
      ctx.strokeStyle = this.drag ? "#F25543" : "#B5EAD7";
      ctx.lineWidth = Math.max(1.5, cw / 640);
      ctx.strokeRect(-gw * 0.5, -gh * 0.5, gw, gh);
      ctx.fillStyle = "#FFFFFF";
      for (const [cxp, cyp] of [
        [-gw * 0.5, -gh * 0.5],
        [gw * 0.5, -gh * 0.5],
        [-gw * 0.5, gh * 0.5],
        [gw * 0.5, gh * 0.5],
      ]) {
        ctx.fillRect(cxp - hs * 0.5, cyp - hs * 0.5, hs, hs);
        ctx.strokeRect(cxp - hs * 0.5, cyp - hs * 0.5, hs, hs);
      }
      ctx.restore();
    }
  }

  wireGizmoPointer() {
    const getNorm = (ev) => {
      const r = this.gizmoLayer.getBoundingClientRect();
      return {
        x: (ev.clientX - r.left) / Math.max(1, r.width),
        y: (ev.clientY - r.top) / Math.max(1, r.height),
        w: r.width,
        h: r.height,
      };
    };

    const hitTest = (nx, ny) => {
      const g = this.activeGizmo;
      if (!g) return null;
      const x0 = g.cx - g.w * 0.5;
      const x1 = g.cx + g.w * 0.5;
      const y0 = g.cy - g.h * 0.5;
      const y1 = g.cy + g.h * 0.5;
      const tol = 0.024;
      const nearCorner =
        (Math.abs(nx - x0) < tol && Math.abs(ny - y0) < tol) ||
        (Math.abs(nx - x1) < tol && Math.abs(ny - y0) < tol) ||
        (Math.abs(nx - x0) < tol && Math.abs(ny - y1) < tol) ||
        (Math.abs(nx - x1) < tol && Math.abs(ny - y1) < tol);
      if (nearCorner) return "scale";
      if (nx >= x0 && nx <= x1 && ny >= y0 && ny <= y1) return "move";
      return null;
    };

    this.gizmoLayer.addEventListener("pointermove", (ev) => {
      const p = getNorm(ev);
      if (!this.drag) {
        const hit = hitTest(p.x, p.y);
        this.gizmoLayer.style.cursor = hit === "scale" ? "nwse-resize" : hit === "move" ? "grab" : "default";
        return;
      }
      const sub = this.app.project.subtitles.find((s) => s.id === this.drag.subId);
      if (!sub) return;
      if (!sub.style_override) {
        sub.style_override = structuredClone(resolveSubStyle(this.app.project, sub));
      }
      const st = sub.style_override;
      st.position = st.position || { alignment: "center", vertical: "custom" };
      st.position.vertical = "custom";
      st.position.alignment = "center";

      if (this.drag.mode === "move") {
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
      }
      this.drag.moved = true;
      this.renderOverlay();
      this.app.refreshInspectorValuesOnly();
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
      this.gizmoLayer.style.cursor = hit === "scale" ? "nwse-resize" : "grabbing";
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
        this.app.commitProject(mode === "scale" ? "Scale caption" : "Move caption");
      }
    };
    this.gizmoLayer.addEventListener("pointerup", endDrag);
    this.gizmoLayer.addEventListener("pointercancel", endDrag);
  }
}
