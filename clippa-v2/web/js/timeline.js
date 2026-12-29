// Sony Vegas Multi-Track Timeline Engine:
// - Adaptive Ruler (ms / sec / min / hours — handles 4-hour VODs effortlessly!)
// - Cursor-centered wheel zoom (up to ~5s window on a 4h video)
// - Windowed Audio Waveform Canvas fetched on demand from /api/waveform/window
// - Direct Manipulation: drag move, slip-trim edges, top-corner fade envelopes, F8 magnetic snap

import { api, fmtShortTime } from "./api.js";

const ROLE_COLORS = {
  dialogue: "#2A8F73",
  sign_tl: "#C48A18",
  pip: "#4B86B4",
  main_video: "#3E7A69",
  fx: "#A45D8B",
  bgm: "#1F7A63",
  sfx: "#DC3E2E",
};

export class TimelineView {
  constructor(app) {
    this.app = app;
    this.headerList = document.getElementById("tl-header-list");
    this.viewport = document.getElementById("tl-viewport");
    this.rulerWrap = document.getElementById("tl-ruler-wrap");
    this.rulerCanvas = document.getElementById("tl-ruler-canvas");
    this.rctx = this.rulerCanvas.getContext("2d");
    this.lanesWrap = document.getElementById("tl-lanes-wrap");
    this.lanesInner = document.getElementById("tl-lanes-inner");
    this.playheadEl = document.getElementById("tl-playhead");
    this.snapGuideEl = document.getElementById("tl-snap-guide");
    this.loopRulerEl = document.getElementById("tl-loop-ruler");
    this.loopLanesEl = document.getElementById("tl-loop-lanes");
    this.scrollbar = document.getElementById("tl-scrollbar");
    this.scrollThumb = document.getElementById("tl-scroll-thumb");
    this.zoomLbl = document.getElementById("tl-zoom-lbl");

    this.visStartMs = 0;
    this.visSpanMs = 60000;
    this.initializedFit = false;
    this.drag = null;

    // Debounced waveform cache
    this.waveCache = { key: "", assetId: "", startMs: 0, endMs: 0, peaks: [] };
    this.waveTimer = null;
    this.waveAbort = null;
    this.waveCanvas = null;

    this.wireEvents();
    new ResizeObserver(() => {
      this.renderRuler();
      this.renderPlayheadAndLoop();
      this.renderWaveform();
    }).observe(this.viewport);
  }

  durationMs() {
    return Math.max(1000, this.app.project.duration_ms || 60000);
  }

  widthPx() {
    return Math.max(100, this.viewport.clientWidth);
  }

  msToX(ms) {
    return ((ms - this.visStartMs) / Math.max(100, this.visSpanMs)) * this.widthPx();
  }

  xToMs(x) {
    return this.visStartMs + (x / this.widthPx()) * this.visSpanMs;
  }

  clampView() {
    const dur = this.durationMs();
    this.visSpanMs = Math.max(2000, Math.min(dur, this.visSpanMs));
    this.visStartMs = Math.max(0, Math.min(dur - this.visSpanMs, this.visStartMs));
    const ratio = this.visSpanMs / dur;
    if (ratio >= 0.995) {
      this.zoomLbl.textContent = "Fit";
    } else if (this.visSpanMs < 60000) {
      this.zoomLbl.textContent = `${(this.visSpanMs / 1000).toFixed(1)}s window`;
    } else {
      this.zoomLbl.textContent = `${Math.round(this.visSpanMs / 60000)}m window`;
    }
    const thumbW = Math.max(24, ratio * this.widthPx());
    const maxScroll = Math.max(1, dur - this.visSpanMs);
    const thumbX = (this.visStartMs / maxScroll) * (this.widthPx() - thumbW);
    this.scrollThumb.style.width = `${thumbW}px`;
    this.scrollThumb.style.left = `${Math.max(0, thumbX)}px`;
  }

  fit() {
    this.visStartMs = 0;
    this.visSpanMs = this.durationMs();
    this.initializedFit = true;
    this.render();
  }

  zoomToWindow(spanMs, centerMs = null) {
    const c = centerMs ?? this.app.playheadMs;
    this.visSpanMs = Math.max(2000, Math.min(this.durationMs(), spanMs));
    this.visStartMs = c - this.visSpanMs * 0.5;
    this.clampView();
    this.render();
  }

  zoomAt(factor, anchorFrac = 0.5) {
    const anchorMs = this.visStartMs + this.visSpanMs * anchorFrac;
    this.visSpanMs = Math.max(2000, Math.min(this.durationMs(), this.visSpanMs / factor));
    this.visStartMs = anchorMs - this.visSpanMs * anchorFrac;
    this.clampView();
    this.render();
  }

  ensurePlayheadVisible() {
    const ph = this.app.playheadMs;
    if (ph < this.visStartMs || ph > this.visStartMs + this.visSpanMs) {
      this.visStartMs = ph - this.visSpanMs * 0.2;
      this.clampView();
      this.render();
    }
  }

  collectSnapPoints(excludeId) {
    const pts = [0, this.app.playheadMs];
    if (this.app.loopInMs != null) pts.push(this.app.loopInMs);
    if (this.app.loopOutMs != null) pts.push(this.app.loopOutMs);
    for (const m of this.app.project.markers || []) pts.push(m.time_ms);
    for (const s of this.app.project.subtitles || []) {
      if (s.id === excludeId) continue;
      pts.push(s.start_ms, s.end_ms);
    }
    for (const c of this.app.project.clips || []) {
      if (c.id === excludeId) continue;
      pts.push(c.start_ms, c.end_ms);
    }
    return pts;
  }

  snapMs(rawMs, excludeId) {
    if (!this.app.snapEnabled) return { ms: rawMs, guide: null };
    const tolMs = (10 / this.widthPx()) * this.visSpanMs;
    let best = rawMs;
    let bestD = tolMs;
    let guide = null;
    for (const p of this.collectSnapPoints(excludeId)) {
      const d = Math.abs(p - rawMs);
      if (d < bestD) {
        bestD = d;
        best = p;
        guide = p;
      }
    }
    return { ms: best, guide };
  }

  render() {
    if (!this.initializedFit) {
      this.visStartMs = 0;
      this.visSpanMs = this.durationMs();
      this.initializedFit = true;
    }
    this.clampView();
    this.renderHeaders();
    this.renderLanes();
    this.renderRuler();
    this.renderPlayheadAndLoop();
    this.scheduleWaveformFetch();
  }

  renderHeaders() {
    const proj = this.app.project;
    this.headerList.innerHTML = "";
    for (const tr of proj.tracks) {
      const row = document.createElement("div");
      row.className = "tl-track-hdr" + (tr.id === this.app.activeTrackId ? " active" : "");
      row.addEventListener("click", () => {
        this.app.activeTrackId = tr.id;
        this.renderHeaders();
      });

      const dot = document.createElement("span");
      dot.className = "tl-track-dot";
      dot.style.background = ROLE_COLORS[tr.role] || "#2A8F73";

      const name = document.createElement("span");
      name.className = "tl-track-name";
      name.textContent = tr.name;
      name.title = tr.name;

      const msv = document.createElement("div");
      msv.className = "msv-group";
      const makeBtn = (lbl, isOn, extraCls, onClick) => {
        const b = document.createElement("button");
        b.className = `msv-btn ${extraCls}` + (isOn ? " on" : "");
        b.textContent = lbl;
        b.addEventListener("click", (ev) => {
          ev.stopPropagation();
          onClick();
        });
        return b;
      };
      msv.appendChild(
        makeBtn("M", tr.muted, "muted", () => {
          tr.muted = !tr.muted;
          this.app.commitProject(`Toggle mute: ${tr.name}`);
        })
      );
      msv.appendChild(
        makeBtn("S", tr.solo, "", () => {
          tr.solo = !tr.solo;
          this.app.commitProject(`Toggle solo: ${tr.name}`);
        })
      );
      msv.appendChild(
        makeBtn("V", tr.visible, "", () => {
          tr.visible = !tr.visible;
          this.app.commitProject(`Toggle visible: ${tr.name}`);
        })
      );

      row.append(dot, name, msv);
      this.headerList.appendChild(row);
    }
  }

  renderLanes() {
    const proj = this.app.project;
    this.lanesInner.innerHTML = "";
    this.waveCanvas = null;
    const w = this.widthPx();
    const viewEnd = this.visStartMs + this.visSpanMs;

    proj.tracks.forEach((tr, ti) => {
      const lane = document.createElement("div");
      lane.className = "tl-lane" + (ti % 2 === 1 ? " alt" : "");

      // Waveform overlay on Main Audio lane (or Video lane)
      if (tr.id === "trk_a1" || (tr.kind === "audio" && !this.waveCanvas)) {
        const wc = document.createElement("canvas");
        wc.className = "tl-wave-canvas";
        lane.appendChild(wc);
        this.waveCanvas = wc;
      }

      if (tr.kind === "subtitle") {
        for (const sub of proj.subtitles) {
          if ((sub.track_id || "trk_s1") !== tr.id) continue;
          if (sub.end_ms < this.visStartMs || sub.start_ms > viewEnd) continue;
          const x0 = Math.max(-20, this.msToX(sub.start_ms));
          const x1 = Math.min(w + 20, this.msToX(sub.end_ms));
          const bw = Math.max(6, x1 - x0);

          const el = document.createElement("div");
          el.className =
            "tl-event " +
            (tr.role === "sign_tl" ? "label" : "sub") +
            (sub.id === this.app.selectedSubId ? " selected" : "") +
            (sub.scream_active ? " scream" : "");
          el.style.left = `${x0}px`;
          el.style.width = `${bw}px`;
          el.textContent = (sub.text || "(empty)").replace(/\n/g, " ");
          el.title = `${sub.text || "(empty)"}`;

          this.attachFadeOverlay(el, sub, bw);
          this.attachEventDrag(el, sub, true, tr.id);
          lane.appendChild(el);
        }
      } else {
        for (const cl of proj.clips) {
          if (cl.track_id !== tr.id) continue;
          if (cl.end_ms < this.visStartMs || cl.start_ms > viewEnd) continue;
          const x0 = Math.max(-20, this.msToX(cl.start_ms));
          const x1 = Math.min(w + 20, this.msToX(cl.end_ms));
          const bw = Math.max(6, x1 - x0);

          const el = document.createElement("div");
          const kindCls =
            tr.kind === "video" ? "video" : tr.kind === "overlay" ? "overlay" : tr.kind === "fx" ? "fx" : "video";
          el.className =
            `tl-event ${kindCls}` + (cl.id === this.app.selectedClipId ? " selected" : "");
          el.style.left = `${x0}px`;
          el.style.width = `${bw}px`;
          if (x0 < 0) el.style.paddingLeft = `${Math.abs(x0) + 10}px`;
          el.textContent = cl.label || cl.kind;
          this.attachFadeOverlay(el, cl, bw);
          this.attachEventDrag(el, cl, false, tr.id);
          lane.appendChild(el);
        }
      }

      this.lanesInner.appendChild(lane);
    });
    this.renderWaveform();
  }

  attachFadeOverlay(el, item, bw) {
    const dur = Math.max(1, item.end_ms - item.start_ms);
    const fi = Math.max(0, Math.min(dur * 0.5, item.fade_in_ms || 0));
    const fo = Math.max(0, Math.min(dur * 0.5, item.fade_out_ms || 0));
    if (fi > 0 || fo > 0) {
      const fiFrac = (fi / dur) * 100;
      const foFrac = 100 - (fo / dur) * 100;
      el.insertAdjacentHTML(
        "beforeend",
        `<svg class="tl-fade-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
          ${fi > 0 ? `<polygon points="0,0 ${fiFrac},0 0,100" fill="rgba(0,0,0,0.38)"/><line x1="0" y1="100" x2="${fiFrac}" y2="0" stroke="rgba(255,255,255,0.8)" stroke-width="2"/>` : ""}
          ${fo > 0 ? `<polygon points="${foFrac},0 100,0 100,100" fill="rgba(0,0,0,0.38)"/><line x1="${foFrac}" y1="0" x2="100" y2="100" stroke="rgba(255,255,255,0.8)" stroke-width="2"/>` : ""}
        </svg>`
      );
    }
    if (bw >= 24) {
      const hl = document.createElement("div");
      hl.className = "tl-trim-handle left";
      hl.dataset.mode = "trim-l";
      const hr = document.createElement("div");
      hr.className = "tl-trim-handle right";
      hr.dataset.mode = "trim-r";
      el.append(hl, hr);
    }
    if (bw >= 44) {
      const fl = document.createElement("div");
      fl.className = "tl-fade-handle in";
      fl.dataset.mode = "fade-in";
      fl.title = "Drag to adjust Fade In";
      const fr = document.createElement("div");
      fr.className = "tl-fade-handle out";
      fr.dataset.mode = "fade-out";
      fr.title = "Drag to adjust Fade Out";
      el.append(fl, fr);
    }
  }

  attachEventDrag(el, item, isSub, trackId) {
    el.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      ev.stopPropagation();
      const mode = ev.target.dataset?.mode || "move";
      el.setPointerCapture(ev.pointerId);
      this.app.activeTrackId = trackId;
      if (isSub) {
        this.app.selectSub(item.id, false);
      } else {
        this.app.selectedClipId = item.id;
        this.app.selectedSubId = null;
      }
      this.drag = {
        mode,
        isSub,
        item,
        el,
        startX: ev.clientX,
        origStart: item.start_ms,
        origEnd: item.end_ms,
        origSrcIn: item.source_in_ms || 0,
        origFadeIn: item.fade_in_ms || 0,
        origFadeOut: item.fade_out_ms || 0,
        moved: false,
      };
      el.classList.add("dragging");
    });

    el.addEventListener("pointermove", (ev) => {
      if (!this.drag || this.drag.item.id !== item.id) return;
      const dxPx = ev.clientX - this.drag.startX;
      if (Math.abs(dxPx) > 2) this.drag.moved = true;
      const dMs = (dxPx / this.widthPx()) * this.visSpanMs;
      let guideMs = null;

      if (this.drag.mode === "move") {
        const dur = this.drag.origEnd - this.drag.origStart;
        const rawS = Math.max(0, this.drag.origStart + dMs);
        const sn = this.snapMs(rawS, item.id);
        guideMs = sn.guide;
        item.start_ms = Math.round(sn.ms);
        item.end_ms = Math.round(sn.ms + dur);
      } else if (this.drag.mode === "trim-l") {
        const rawS = Math.max(0, Math.min(this.drag.origEnd - 150, this.drag.origStart + dMs));
        const sn = this.snapMs(rawS, item.id);
        guideMs = sn.guide;
        const newStart = Math.round(Math.min(this.drag.origEnd - 150, Math.max(0, sn.ms)));
        if (!isSub) item.source_in_ms = Math.max(0, this.drag.origSrcIn + (newStart - this.drag.origStart));
        item.start_ms = newStart;
      } else if (this.drag.mode === "trim-r") {
        const rawE = Math.max(this.drag.origStart + 150, this.drag.origEnd + dMs);
        const sn = this.snapMs(rawE, item.id);
        guideMs = sn.guide;
        item.end_ms = Math.round(Math.max(this.drag.origStart + 150, sn.ms));
      } else if (this.drag.mode === "fade-in") {
        const dur = item.end_ms - item.start_ms;
        item.fade_in_ms = Math.round(Math.max(0, Math.min(dur * 0.5, this.drag.origFadeIn + dMs)));
      } else if (this.drag.mode === "fade-out") {
        const dur = item.end_ms - item.start_ms;
        item.fade_out_ms = Math.round(Math.max(0, Math.min(dur * 0.5, this.drag.origFadeOut - dMs)));
      }

      if (guideMs != null) {
        this.snapGuideEl.style.display = "block";
        this.snapGuideEl.style.left = `${this.msToX(guideMs)}px`;
      } else {
        this.snapGuideEl.style.display = "none";
      }

      const x0 = this.msToX(item.start_ms);
      const x1 = this.msToX(item.end_ms);
      el.style.left = `${x0}px`;
      el.style.width = `${Math.max(6, x1 - x0)}px`;
      this.app.preview.renderOverlay();
    });

    const end = () => {
      if (!this.drag || this.drag.item.id !== item.id) return;
      const d = this.drag;
      this.drag = null;
      d.el.classList.remove("dragging");
      this.snapGuideEl.style.display = "none";
      if (d.moved) {
        this.app.commitProject(
          d.mode === "move" ? "Move timeline event" : d.mode.startsWith("fade") ? "Adjust event fade" : "Trim event"
        );
      } else {
        this.render();
      }
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  }

  renderRuler() {
    const r = this.rulerWrap.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(r.width * dpr));
    const h = Math.max(1, Math.round(r.height * dpr));
    if (this.rulerCanvas.width !== w || this.rulerCanvas.height !== h) {
      this.rulerCanvas.width = w;
      this.rulerCanvas.height = h;
    }
    const ctx = this.rctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, r.width, r.height);

    const isDark = document.documentElement.dataset.theme === "amoled";
    const tickCol = isDark ? "rgba(161,181,175,0.32)" : "rgba(61,75,71,0.28)";
    const textCol = isDark ? "#8AA099" : "#4D5E58";
    const forceHours = this.durationMs() >= 3600000;

    // Adaptive tick spacing
    const steps = [250, 500, 1000, 2000, 5000, 10000, 15000, 30000, 60000, 120000, 300000, 600000, 1200000, 1800000];
    let majorMs = steps[steps.length - 1];
    for (const s of steps) {
      if ((s / this.visSpanMs) * r.width >= 78) {
        majorMs = s;
        break;
      }
    }
    const first = Math.floor(this.visStartMs / majorMs) * majorMs;
    ctx.font = '500 10.5px "JetBrains Mono", monospace';
    ctx.fillStyle = textCol;
    ctx.strokeStyle = tickCol;
    ctx.lineWidth = 1;

    for (let t = first; t <= this.visStartMs + this.visSpanMs + majorMs; t += majorMs) {
      if (t < 0) continue;
      const x = Math.round(this.msToX(t)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, r.height - 11);
      ctx.lineTo(x, r.height);
      ctx.stroke();
      ctx.fillText(fmtShortTime(t, forceHours), x + 4, 13);

      // Minor ticks
      const minor = majorMs / 4;
      for (let k = 1; k < 4; k++) {
        const mx = Math.round(this.msToX(t + minor * k)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(mx, r.height - 5);
        ctx.lineTo(mx, r.height);
        ctx.stroke();
      }
    }

    // Markers
    for (const m of this.app.project.markers || []) {
      const mx = this.msToX(m.time_ms);
      if (mx < -4 || mx > r.width + 4) continue;
      ctx.fillStyle = isDark ? "#F25543" : "#DC3E2E";
      ctx.beginPath();
      ctx.moveTo(mx - 4, 0);
      ctx.lineTo(mx + 4, 0);
      ctx.lineTo(mx, 8);
      ctx.closePath();
      ctx.fill();
    }
  }

  renderPlayheadAndLoop() {
    const phX = this.msToX(this.app.playheadMs);
    this.playheadEl.style.left = `${phX}px`;
    this.playheadEl.style.display = phX >= -2 && phX <= this.widthPx() + 2 ? "block" : "none";

    const { loopInMs, loopOutMs } = this.app;
    if (loopInMs != null && loopOutMs != null && loopOutMs > loopInMs) {
      const x0 = Math.max(0, this.msToX(loopInMs));
      const x1 = Math.min(this.widthPx(), this.msToX(loopOutMs));
      const w = Math.max(0, x1 - x0);
      for (const el of [this.loopRulerEl, this.loopLanesEl]) {
        el.style.display = w > 1 ? "block" : "none";
        el.style.left = `${x0}px`;
        el.style.width = `${w}px`;
      }
    } else {
      this.loopRulerEl.style.display = "none";
      this.loopLanesEl.style.display = "none";
    }
  }

  scheduleWaveformFetch() {
    const asset = this.app.project.assets.find((a) => a.kind === "video" || a.kind === "audio");
    if (!asset) return;
    // Cap request to 120s around viewport start so even a 4h VOD responds in ~120ms!
    const startMs = Math.max(0, Math.round(this.visStartMs));
    const endMs = Math.min(this.durationMs(), startMs + Math.min(120000, Math.round(this.visSpanMs)));
    const key = `${asset.id}:${Math.round(startMs / 500)}:${Math.round(endMs / 500)}`;
    if (this.waveCache.key === key) {
      this.renderWaveform();
      return;
    }
    clearTimeout(this.waveTimer);
    this.waveTimer = setTimeout(async () => {
      if (this.waveAbort) this.waveAbort.abort();
      this.waveAbort = new AbortController();
      try {
        const res = await api.waveformWindow(asset.id, startMs, endMs, 360, this.waveAbort.signal);
        if (res.ok && res.peaks?.length) {
          this.waveCache = { key, assetId: asset.id, startMs: res.start_ms, endMs: res.end_ms, peaks: res.peaks };
          this.renderWaveform();
        }
      } catch {
        // Ignore aborted window requests during rapid zoom/pan
      }
    }, 120);
  }

  renderWaveform() {
    const wc = this.waveCanvas;
    if (!wc) return;
    const r = wc.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(r.width * dpr));
    const h = Math.max(1, Math.round(r.height * dpr));
    if (wc.width !== w || wc.height !== h) {
      wc.width = w;
      wc.height = h;
    }
    const ctx = wc.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, r.width, r.height);

    const peaks = this.waveCache.peaks;
    if (!peaks || !peaks.length) return;
    const isDark = document.documentElement.dataset.theme === "amoled";
    ctx.fillStyle = isDark ? "rgba(124,217,184,0.48)" : "rgba(23,99,80,0.42)";

    const mid = r.height * 0.5;
    const span = Math.max(1, this.waveCache.endMs - this.waveCache.startMs);
    for (let i = 0; i < peaks.length; i++) {
      const t0 = this.waveCache.startMs + (i / peaks.length) * span;
      const t1 = this.waveCache.startMs + ((i + 1) / peaks.length) * span;
      const x0 = this.msToX(t0);
      const x1 = this.msToX(t1);
      if (x1 < 0 || x0 > r.width) continue;
      const amp = (peaks[i] / 255) * (r.height * 0.44);
      const barW = Math.max(1.2, x1 - x0 - 0.6);
      ctx.fillRect(x0, mid - amp, barW, Math.max(1.5, amp * 2));
    }
  }

  wireEvents() {
    // Ruler scrub
    let scrubbing = false;
    const scrubTo = (ev) => {
      const r = this.rulerWrap.getBoundingClientRect();
      const ms = this.xToMs(Math.max(0, Math.min(r.width, ev.clientX - r.left)));
      this.app.preview.seek(ms);
      this.renderPlayheadAndLoop();
      this.app.updateTimecodeUI();
    };
    this.rulerWrap.addEventListener("pointerdown", (ev) => {
      scrubbing = true;
      this.rulerWrap.setPointerCapture(ev.pointerId);
      scrubTo(ev);
    });
    this.rulerWrap.addEventListener("pointermove", (ev) => {
      if (scrubbing) scrubTo(ev);
    });
    this.rulerWrap.addEventListener("pointerup", () => (scrubbing = false));
    this.rulerWrap.addEventListener("pointercancel", () => (scrubbing = false));

    // Wheel zoom (Ctrl+Wheel or plain Wheel) + Shift+Wheel pan
    this.viewport.addEventListener(
      "wheel",
      (ev) => {
        ev.preventDefault();
        const r = this.viewport.getBoundingClientRect();
        const frac = Math.max(0, Math.min(1, (ev.clientX - r.left) / Math.max(1, r.width)));
        if (ev.shiftKey || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) {
          const pan = (ev.deltaX || ev.deltaY) * (this.visSpanMs / r.width) * 0.85;
          this.visStartMs += pan;
          this.clampView();
          this.render();
        } else {
          const factor = ev.deltaY < 0 ? 1.28 : 1 / 1.28;
          this.zoomAt(factor, frac);
        }
      },
      { passive: false }
    );

    // Sync header scroll with lanes scroll
    this.lanesWrap.addEventListener("scroll", () => {
      this.headerList.scrollTop = this.lanesWrap.scrollTop;
    });

    // Horizontal scrollbar thumb drag
    let sbDrag = null;
    this.scrollThumb.addEventListener("pointerdown", (ev) => {
      ev.stopPropagation();
      this.scrollThumb.setPointerCapture(ev.pointerId);
      sbDrag = { x: ev.clientX, start: this.visStartMs };
    });
    this.scrollThumb.addEventListener("pointermove", (ev) => {
      if (!sbDrag) return;
      const dx = ev.clientX - sbDrag.x;
      const msPerPx = this.durationMs() / this.widthPx();
      this.visStartMs = sbDrag.start + dx * msPerPx;
      this.clampView();
      this.render();
    });
    this.scrollThumb.addEventListener("pointerup", () => (sbDrag = null));
    this.scrollThumb.addEventListener("pointercancel", () => (sbDrag = null));
  }
}
