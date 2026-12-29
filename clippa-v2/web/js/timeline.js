// Sony Vegas Multi-Track Timeline Engine:
// - Adaptive neutral Ruler (ms / sec / min / hours) + grabbable playhead cap
// - Ctrl+Wheel / Ruler-wheel zoom (plain wheel scrolls tracks vertically!)
// - Windowed Audio Waveform Canvas fetched on demand from /api/waveform/window
// - Role-appropriate quiet track headers (Track Motion icon, Eye, Mute, Solo, Lock, Rename, Delete)
// - Cross-track drag, slip-trim edges, separated corner fade dots, keyboard nudge & context menu

import { api, fmtShortTime } from "./api.js";

const ROLE_COLORS = {
  dialogue: "#4D9BFF",
  sign_tl: "#EAB308",
  pip: "#60A5FA",
  main_video: "#94A3B8",
  fx: "#C084FC",
  bgm: "#34D399",
  sfx: "#F87171",
};

const SVG_EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>';
const SVG_EYE_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.9 10.9 0 0 1 12 19c-6.5 0-10-7-10-7a18.5 18.5 0 0 1 5.06-5.94M9.9 4.24A9.1 9.1 0 0 1 12 4c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19M1 1l22 22"/></svg>';
const SVG_LOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
const SVG_MOTION = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="6" width="12" height="12" rx="1.5"/><path d="M12 12l8-6v12l-8-6z" opacity="0.55"/></svg>';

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
    this.playheadCapEl = document.getElementById("tl-playhead-cap");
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
    const thumbW = Math.max(28, ratio * this.widthPx());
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
      if (d < bestD) { bestD = d; best = p; guide = p; }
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
        this.app.inspector.updateTargetBanner();
      });

      const dot = document.createElement("span");
      dot.className = "tl-track-dot";
      dot.style.background = ROLE_COLORS[tr.role] || "#4D9BFF";

      const name = document.createElement("span");
      name.className = "tl-track-name";
      name.textContent = tr.name;
      name.setAttribute("data-tip", `${tr.name}::Double-click to rename this track`);
      name.addEventListener("dblclick", (ev) => {
        ev.stopPropagation();
        const inp = document.createElement("input");
        inp.className = "text-input";
        inp.style.padding = "2px 5px";
        inp.style.height = "24px";
        inp.value = tr.name;
        name.replaceWith(inp);
        inp.focus();
        inp.select();
        const commit = () => {
          const val = inp.value.trim();
          if (val && val !== tr.name) { tr.name = val; this.app.commitProject("Rename track"); }
          else this.renderHeaders();
        };
        inp.addEventListener("blur", commit);
        inp.addEventListener("keydown", (e) => {
          if (e.key === "Enter") inp.blur();
          if (e.key === "Escape") this.renderHeaders();
        });
      });

      const msv = document.createElement("div");
      msv.className = "msv-group";
      const makeBtn = (htmlOrTxt, cls, isOn, ariaLabel, tip, onClick) => {
        const b = document.createElement("button");
        b.className = `msv-btn ${cls}` + (isOn ? " on" : "");
        if (htmlOrTxt.startsWith("<")) b.innerHTML = htmlOrTxt;
        else b.textContent = htmlOrTxt;
        b.setAttribute("aria-label", ariaLabel);
        b.setAttribute("aria-pressed", isOn ? "true" : "false");
        b.setAttribute("data-tip", tip);
        b.addEventListener("click", (ev) => { ev.stopPropagation(); onClick(); });
        return b;
      };

      if (tr.kind === "audio") {
        msv.appendChild(
          makeBtn("M", "muted", tr.muted, `Mute ${tr.name}`, `Mute Track::Silence ${tr.name}`, () => {
            tr.muted = !tr.muted;
            this.app.commitProject(`Toggle mute: ${tr.name}`);
          })
        );
      } else {
        const hasMotion = Boolean(tr.motion?.enabled && (tr.motion.keyframes?.length || 0) > 0);
        msv.appendChild(
          makeBtn(
            SVG_MOTION,
            "motion",
            hasMotion,
            `Track Motion for ${tr.name}`,
            `Track Motion::Animate ${tr.name} with Sony Vegas position, scale, rotation & keyframes`,
            () => this.app.openTrackMotion("track", tr.id, true)
          )
        );
        msv.appendChild(
          makeBtn(
            tr.visible ? SVG_EYE : SVG_EYE_OFF,
            "eye" + (tr.visible ? "" : " hidden-trk"),
            !tr.visible,
            `${tr.visible ? "Hide" : "Show"} ${tr.name}`,
            `Visibility::Show or hide ${tr.name} in preview & export`,
            () => {
              tr.visible = !tr.visible;
              this.app.commitProject(`Toggle visibility: ${tr.name}`);
            }
          )
        );
      }

      msv.appendChild(
        makeBtn("S", "solo", tr.solo, `Solo ${tr.name}`, `Solo Track::Isolate ${tr.name} (dims other tracks)`, () => {
          tr.solo = !tr.solo;
          this.app.commitProject(`Toggle solo: ${tr.name}`);
        })
      );
      msv.appendChild(
        makeBtn(SVG_LOCK, "lock", tr.locked, `Lock ${tr.name}`, `Lock Track::Prevent accidental dragging or trimming on ${tr.name}`, () => {
          tr.locked = !tr.locked;
          this.app.commitProject(`Toggle lock: ${tr.name}`);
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
      lane.dataset.trackId = tr.id;
      lane.dataset.trackKind = tr.kind;

      // Click empty lane space to seek & clear selection
      lane.addEventListener("pointerdown", (ev) => {
        if (ev.target !== lane && ev.target !== this.waveCanvas) return;
        const r = this.viewport.getBoundingClientRect();
        const ms = this.xToMs(Math.max(0, Math.min(r.width, ev.clientX - r.left)));
        this.app.preview.seek(ms);
        this.app.selectedSubId = null;
        this.app.selectedClipId = null;
        this.app.activeTrackId = tr.id;
        this.app.renderAll();
      });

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
          el.tabIndex = 0;
          el.textContent = (sub.text || "(empty)").replace(/\n/g, " ");
          el.setAttribute("data-tip", `${(sub.text || "(empty caption)").slice(0, 60)}::Drag to move · edges trim · corner dots fade · right-click menu`);

          this.attachFadeOverlay(el, sub, bw);
          this.attachEventDrag(el, sub, true, tr);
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
          const kindCls = tr.kind === "video" ? "video" : tr.kind === "overlay" ? "overlay" : tr.kind === "fx" ? "fx" : "video";
          el.className = `tl-event ${kindCls}` + (cl.id === this.app.selectedClipId ? " selected" : "");
          el.style.left = `${x0}px`;
          el.style.width = `${bw}px`;
          el.tabIndex = 0;
          if (x0 < 0) el.style.paddingLeft = `${Math.abs(x0) + 12}px`;
          el.textContent = cl.label || cl.kind;
          el.setAttribute("data-tip", `${cl.label || cl.kind}::Drag to move · edges slip-trim · corner dots fade · right-click menu`);
          this.attachFadeOverlay(el, cl, bw);
          this.attachEventDrag(el, cl, false, tr);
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
          ${fi > 0 ? `<polygon points="0,0 ${fiFrac},0 0,100" fill="rgba(0,0,0,0.4)"/><line x1="0" y1="100" x2="${fiFrac}" y2="0" stroke="rgba(255,255,255,0.85)" stroke-width="2"/>` : ""}
          ${fo > 0 ? `<polygon points="${foFrac},0 100,0 100,100" fill="rgba(0,0,0,0.4)"/><line x1="${foFrac}" y1="0" x2="100" y2="100" stroke="rgba(255,255,255,0.85)" stroke-width="2"/>` : ""}
        </svg>`
      );
    }
    if (bw >= 26) {
      const hl = document.createElement("div");
      hl.className = "tl-trim-handle left";
      hl.dataset.mode = "trim-l";
      hl.setAttribute("data-tip", "Trim Start::Drag to trim event start");
      const hr = document.createElement("div");
      hr.className = "tl-trim-handle right";
      hr.dataset.mode = "trim-r";
      hr.setAttribute("data-tip", "Trim End::Drag to trim event end");
      el.append(hl, hr);
    }
    if (bw >= 48) {
      const fl = document.createElement("div");
      fl.className = "tl-fade-handle in";
      fl.dataset.mode = "fade-in";
      fl.setAttribute("data-tip", "Fade In::Drag top-left dot right to adjust fade-in duration");
      const fr = document.createElement("div");
      fr.className = "tl-fade-handle out";
      fr.dataset.mode = "fade-out";
      fr.setAttribute("data-tip", "Fade Out::Drag top-right dot left to adjust fade-out duration");
      el.append(fl, fr);
    }
  }

  attachEventDrag(el, item, isSub, track) {
    el.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.app.activeTrackId = track.id;
      if (isSub) this.app.selectSub(item.id, false);
      else { this.app.selectedClipId = item.id; this.app.selectedSubId = null; }
      this.app.showEventContextMenu(ev.clientX, ev.clientY, item, isSub, track);
    });

    el.addEventListener("keydown", (ev) => {
      if (track.locked) return;
      if (ev.altKey && (ev.key === "ArrowLeft" || ev.key === "ArrowRight")) {
        ev.preventDefault();
        const delta = ev.key === "ArrowLeft" ? -100 : 100;
        const dur = item.end_ms - item.start_ms;
        item.start_ms = Math.max(0, item.start_ms + delta);
        item.end_ms = item.start_ms + dur;
        this.app.commitProject("Nudge event");
      }
    });

    el.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      ev.stopPropagation();
      this.app.activeTrackId = track.id;
      if (isSub) {
        this.app.selectSub(item.id, false);
      } else {
        this.app.selectedClipId = item.id;
        this.app.selectedSubId = null;
      }
      if (track.locked) return;
      const mode = ev.target.dataset?.mode || "move";
      el.setPointerCapture(ev.pointerId);
      this.drag = {
        mode,
        isSub,
        item,
        el,
        startX: ev.clientX,
        startY: ev.clientY,
        origStart: item.start_ms,
        origEnd: item.end_ms,
        origSrcIn: item.source_in_ms || 0,
        origFadeIn: item.fade_in_ms || 0,
        origFadeOut: item.fade_out_ms || 0,
        targetTrackId: track.id,
        moved: false,
      };
      el.classList.add("dragging");
    });

    el.addEventListener("pointermove", (ev) => {
      if (!this.drag || this.drag.item.id !== item.id) return;
      const dxPx = ev.clientX - this.drag.startX;
      if (Math.abs(dxPx) > 2 || Math.abs(ev.clientY - this.drag.startY) > 6) this.drag.moved = true;
      const dMs = (dxPx / this.widthPx()) * this.visSpanMs;
      let guideMs = null;

      if (this.drag.mode === "move") {
        const dur = this.drag.origEnd - this.drag.origStart;
        const rawS = Math.max(0, this.drag.origStart + dMs);
        const sn = this.snapMs(rawS, item.id);
        guideMs = sn.guide;
        item.start_ms = Math.round(sn.ms);
        item.end_ms = Math.round(sn.ms + dur);

        // Cross-track drop highlight
        document.querySelectorAll(".tl-lane").forEach((l) => l.classList.remove("drop-target"));
        const under = document.elementsFromPoint(ev.clientX, ev.clientY).find((n) => n.classList?.contains("tl-lane"));
        if (under) {
          const wantKind = isSub ? "subtitle" : track.kind;
          if (under.dataset.trackKind === wantKind) {
            under.classList.add("drop-target");
            this.drag.targetTrackId = under.dataset.trackId;
          }
        }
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
      document.querySelectorAll(".tl-lane").forEach((l) => l.classList.remove("drop-target"));
      this.snapGuideEl.style.display = "none";
      if (d.moved) {
        if (d.mode === "move" && d.targetTrackId && d.targetTrackId !== item.track_id) {
          item.track_id = d.targetTrackId;
        }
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

    const cs = getComputedStyle(document.documentElement);
    const tickCol = cs.getPropertyValue("--ruler-tick").trim() || "rgba(180,184,196,0.34)";
    const textCol = cs.getPropertyValue("--ruler-text").trim() || "#B4B8C4";
    const markerCol = cs.getPropertyValue("--accent").trim() || "#C9352B";
    const forceHours = this.durationMs() >= 3600000;

    const steps = [250, 500, 1000, 2000, 5000, 10000, 15000, 30000, 60000, 120000, 300000, 600000, 1200000, 1800000];
    let majorMs = steps[steps.length - 1];
    for (const s of steps) {
      if ((s / this.visSpanMs) * r.width >= 90) { majorMs = s; break; }
    }
    const first = Math.floor(this.visStartMs / majorMs) * majorMs;
    ctx.font = '500 12px "JetBrains Mono", monospace';
    ctx.fillStyle = textCol;
    ctx.strokeStyle = tickCol;
    ctx.lineWidth = 1;

    for (let t = first; t <= this.visStartMs + this.visSpanMs + majorMs; t += majorMs) {
      if (t < 0) continue;
      const x = Math.round(this.msToX(t)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, r.height - 10);
      ctx.lineTo(x, r.height);
      ctx.stroke();
      ctx.fillText(fmtShortTime(t, forceHours), x + 4, 15);

      const minor = majorMs / 4;
      for (let k = 1; k < 4; k++) {
        const mx = Math.round(this.msToX(t + minor * k)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(mx, r.height - 5);
        ctx.lineTo(mx, r.height);
        ctx.stroke();
      }
    }

    for (const m of this.app.project.markers || []) {
      const mx = this.msToX(m.time_ms);
      if (mx < -6 || mx > r.width + 6) continue;
      ctx.fillStyle = markerCol;
      ctx.beginPath();
      ctx.moveTo(mx - 5, 0);
      ctx.lineTo(mx + 5, 0);
      ctx.lineTo(mx, 9);
      ctx.closePath();
      ctx.fill();
    }
  }

  renderPlayheadAndLoop() {
    const phX = this.msToX(this.app.playheadMs);
    const vis = phX >= -2 && phX <= this.widthPx() + 2;
    this.playheadEl.style.left = `${phX}px`;
    this.playheadEl.style.display = vis ? "block" : "none";
    this.playheadCapEl.style.left = `${phX}px`;
    this.playheadCapEl.style.display = vis ? "block" : "none";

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
    const startMs = Math.max(0, Math.round(this.visStartMs));
    const endMs = Math.min(this.durationMs(), startMs + Math.min(120000, Math.round(this.visSpanMs)));
    const key = `${asset.id}:${Math.round(startMs / 500)}:${Math.round(endMs / 500)}`;
    if (this.waveCache.key === key) { this.renderWaveform(); return; }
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
        // Ignore aborted requests during rapid zoom/pan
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
    if (wc.width !== w || wc.height !== h) { wc.width = w; wc.height = h; }
    const ctx = wc.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, r.width, r.height);

    const peaks = this.waveCache.peaks;
    if (!peaks || !peaks.length) return;
    const fill = getComputedStyle(document.documentElement).getPropertyValue("--wave-fill").trim() || "#6AA9FF";
    ctx.save();
    ctx.globalAlpha = 0.56;
    ctx.fillStyle = fill;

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
    ctx.restore();
  }

  wireEvents() {
    let scrubbing = false;
    const scrubTo = (ev) => {
      const r = this.rulerWrap.getBoundingClientRect();
      const ms = this.xToMs(Math.max(0, Math.min(r.width, ev.clientX - r.left)));
      this.app.preview.seek(ms);
      this.renderPlayheadAndLoop();
      this.app.updateTimecodeUI();
      if (!this.app.tmDrawer.hidden) this.app.refreshMotionViews();
    };
    this.rulerWrap.addEventListener("pointerdown", (ev) => {
      scrubbing = true;
      this.rulerWrap.setPointerCapture(ev.pointerId);
      scrubTo(ev);
    });
    this.rulerWrap.addEventListener("pointermove", (ev) => { if (scrubbing) scrubTo(ev); });
    this.rulerWrap.addEventListener("pointerup", () => (scrubbing = false));
    this.rulerWrap.addEventListener("pointercancel", () => (scrubbing = false));

    // Wheel: Ctrl+Wheel or Ruler-Wheel zooms horizontally; plain vertical wheel scrolls tracks naturally!
    this.viewport.addEventListener(
      "wheel",
      (ev) => {
        const overRuler = ev.target.closest?.("#tl-ruler-wrap");
        if (ev.ctrlKey || overRuler) {
          ev.preventDefault();
          const r = this.viewport.getBoundingClientRect();
          const frac = Math.max(0, Math.min(1, (ev.clientX - r.left) / Math.max(1, r.width)));
          const factor = ev.deltaY < 0 ? 1.28 : 1 / 1.28;
          this.zoomAt(factor, frac);
        } else if (ev.shiftKey || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) {
          ev.preventDefault();
          const r = this.viewport.getBoundingClientRect();
          this.visStartMs += (ev.deltaX || ev.deltaY) * (this.visSpanMs / r.width) * 0.85;
          this.clampView();
          this.render();
        }
      },
      { passive: false }
    );

    this.lanesWrap.addEventListener("scroll", () => {
      this.headerList.scrollTop = this.lanesWrap.scrollTop;
    });

    // Click scrollbar track to jump
    this.scrollbar.addEventListener("pointerdown", (ev) => {
      if (ev.target === this.scrollThumb) return;
      const r = this.scrollbar.getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (ev.clientX - r.left) / Math.max(1, r.width)));
      this.visStartMs = frac * this.durationMs() - this.visSpanMs * 0.5;
      this.clampView();
      this.render();
    });

    let sbDrag = null;
    this.scrollThumb.addEventListener("pointerdown", (ev) => {
      ev.stopPropagation();
      this.scrollThumb.setPointerCapture(ev.pointerId);
      sbDrag = { x: ev.clientX, start: this.visStartMs };
    });
    this.scrollThumb.addEventListener("pointermove", (ev) => {
      if (!sbDrag) return;
      const dx = ev.clientX - sbDrag.x;
      this.visStartMs = sbDrag.start + dx * (this.durationMs() / this.widthPx());
      this.clampView();
      this.render();
    });
    this.scrollThumb.addEventListener("pointerup", () => (sbDrag = null));
    this.scrollThumb.addEventListener("pointercancel", () => (sbDrag = null));
  }
}
