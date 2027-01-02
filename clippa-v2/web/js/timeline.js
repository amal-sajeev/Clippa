// Sony Vegas + FCP Multi-Track Timeline Engine (Phases A, B, C, D + VEGAS Transitions):
// - Multi-select (Ctrl/Shift-click) + Marquee Box drag on empty lane space + batch move/edit
// - VEGAS Direct Clip Handles: Ctrl+Drag Time Stretch, Top-Edge Gain/Opacity, Corner Fade Curves, Compact Event Header
// - VEGAS Transitions on Timeline: Auto-Crossfade X-curves, clickable Transition Properties badge,
//   drop transitions onto Overlaps / Straight Cuts (Cut-to-Overlap) / Fade Corners (Shift+Drop silent),
//   Ctrl+Alt+Drag slide transition, Transition Progress Envelope
// - Inline Retime Bar + Blade Speed + Ramp Handles + Velocity Envelope + Volume (V) & Pan (P) Envelopes
// - Ctrl+Shift+Drag Range Selection with 4-Keyframe Instant Audio Ducking
// - Slip / Slide / Roll (with Dual-Frame Trim Monitor trigger), Quantize to Frames, Hover Skimming,
//   Named Regions on Ruler, Beat Grid Overlay, Role Focus, Parent-Child Indent, Connected Stems,
//   Compound Clip Breadcrumbs, and Vertical Waveform Zoom.

import { api, fmtShortTime, fmtTime } from "./api.js";
import {
  FADE_CURVES,
  detectOverlaps,
  evalCurve,
  evalEnvelopePoints,
} from "./evaluator.js";

const ROLE_COLORS = {
  dialogue: "#4D9BFF",
  sign_tl: "#EAB308",
  pip: "#60A5FA",
  main_video: "#94A3B8",
  fx: "#C084FC",
  bgm: "#34D399",
  music: "#34D399",
  game: "#38BDF8",
  sfx: "#F87171",
};

const SVG_EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>';
const SVG_EYE_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.9 10.9 0 0 1 12 19c-6.5 0-10-7-10-7a18.5 18.5 0 0 1 5.06-5.94M9.9 4.24A9.1 9.1 0 0 1 12 4c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19M1 1l22 22"/></svg>';
const SVG_LOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
const SVG_MOTION = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="6" width="12" height="12" rx="1.5"/><path d="M12 12l8-6v12l-8-6z" opacity="0.55"/></svg>';

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function prettyTransitionName(kind) {
  if (!kind || kind === "none") return "Cut";
  return String(kind)
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function inkForBgHex(hex) {
  const clean = String(hex || "").replace("#", "");
  if (clean.length !== 6) return "#06111F";
  const rgb = [0, 2, 4]
    .map((i) => parseInt(clean.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  const lum = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  return lum > 0.22 ? "#06111F" : "#FFFFFF";
}

function buildCurvePolyline(curve, x0, x1, y0, y1, steps = 14) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = evalCurve(curve || "linear", t);
    const x = x0 + (x1 - x0) * t;
    const y = y0 + (y1 - y0) * u;
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return pts.join(" ");
}

export class TimelineView {
  constructor(app) {
    this.app = app;
    this.headerList = document.getElementById("tl-header-list");
    this.viewport = document.getElementById("tl-viewport");
    this.rulerWrap = document.getElementById("tl-ruler-wrap");
    this.rulerCanvas = document.getElementById("tl-ruler-canvas");
    this.rctx = this.rulerCanvas.getContext("2d");
    this.regionStrip = document.getElementById("tl-region-strip");
    this.lanesWrap = document.getElementById("tl-lanes-wrap");
    this.lanesInner = document.getElementById("tl-lanes-inner");
    this.playheadEl = document.getElementById("tl-playhead");
    this.playheadCapEl = document.getElementById("tl-playhead-cap");
    this.skimmerEl = document.getElementById("tl-skimmer");
    this.skimmerCapEl = document.getElementById("tl-skimmer-cap");
    this.snapGuideEl = document.getElementById("tl-snap-guide");
    this.loopRulerEl = document.getElementById("tl-loop-ruler");
    this.loopLanesEl = document.getElementById("tl-loop-lanes");
    this.rangeBandEl = document.getElementById("tl-range-band");
    this.marqueeEl = document.getElementById("tl-marquee-box");
    this.dragHudEl = document.getElementById("tl-drag-hud");
    this.breadcrumbsEl = document.getElementById("tl-breadcrumbs");
    this.scrollbar = document.getElementById("tl-scrollbar");
    this.scrollThumb = document.getElementById("tl-scroll-thumb");
    this.zoomLbl = document.getElementById("tl-zoom-lbl");

    this.visStartMs = 0;
    this.visSpanMs = 60000;
    this.initializedFit = false;
    this.drag = null;
    this.marquee = null;
    this.rangeDrag = null;
    this.waveZoom = 1.0;
    this.showWaveforms = true;
    this.expandedKfClipIds = new Set();
    this.thumbCache = new Map();
    this.thumbQueue = [];
    this.thumbBusy = false;
    this.thumbVideo = null;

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

  activeProjectView() {
    return this.app.getEditingScopeProject();
  }

  durationMs() {
    return Math.max(1000, this.activeProjectView().duration_ms || 60000);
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

  quantizeMs(ms, isAudio = false) {
    if (isAudio || !this.app.quantizeFrames) return Math.round(ms);
    const fps = Math.max(1, Number(this.app.project.canvas_fps || 60));
    const frameMs = 1000 / fps;
    return Math.round(Math.round(ms / frameMs) * frameMs);
  }

  showHud(clientX, clientY, text) {
    if (!this.dragHudEl) return;
    this.dragHudEl.textContent = text;
    this.dragHudEl.hidden = false;
    const x = clamp(clientX + 14, 8, window.innerWidth - 220);
    const y = clamp(clientY - 34, 8, window.innerHeight - 36);
    this.dragHudEl.style.left = `${x}px`;
    this.dragHudEl.style.top = `${y}px`;
  }

  hideHud() {
    if (this.dragHudEl) this.dragHudEl.hidden = true;
  }

  clampView() {
    const dur = this.durationMs();
    this.visSpanMs = Math.max(500, Math.min(dur, this.visSpanMs));
    this.visStartMs = Math.max(0, Math.min(dur - this.visSpanMs, this.visStartMs));
    const ratio = this.visSpanMs / dur;
    if (ratio >= 0.995) {
      this.zoomLbl.textContent = "Fit";
    } else if (this.visSpanMs < 10000) {
      this.zoomLbl.textContent = `${(this.visSpanMs / 1000).toFixed(2)}s`;
    } else if (this.visSpanMs < 60000) {
      this.zoomLbl.textContent = `${(this.visSpanMs / 1000).toFixed(1)}s`;
    } else {
      this.zoomLbl.textContent = `${Math.round(this.visSpanMs / 60000)}m`;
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
    this.visSpanMs = Math.max(500, Math.min(this.durationMs(), spanMs));
    this.visStartMs = c - this.visSpanMs * 0.5;
    this.clampView();
    this.render();
  }

  zoomAt(factor, anchorFrac = 0.5) {
    const anchorMs = this.visStartMs + this.visSpanMs * anchorFrac;
    this.visSpanMs = Math.max(500, Math.min(this.durationMs(), this.visSpanMs / factor));
    this.visStartMs = anchorMs - this.visSpanMs * anchorFrac;
    this.clampView();
    this.render();
  }

  adjustWaveformZoom(delta) {
    this.waveZoom = clamp(Math.round((this.waveZoom + delta) * 2) / 2, 1.0, 4.0);
    const laneH = Math.round(36 + (this.waveZoom - 1) * 18);
    document.documentElement.style.setProperty("--audio-lane-h", `${laneH}px`);
    const btn = document.getElementById("btn-tl-wave-zoom");
    if (btn) btn.textContent = `W:${this.waveZoom.toFixed(this.waveZoom % 1 ? 1 : 0)}×`;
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

  collectBeatPoints() {
    const beats = [];
    for (const ast of this.app.project.assets || []) {
      if (Array.isArray(ast.beats_ms) && ast.beats_ms.length) {
        for (const b of ast.beats_ms) beats.push(b);
      }
    }
    return beats;
  }

  collectSnapPoints(excludeIds) {
    const ex = excludeIds instanceof Set ? excludeIds : new Set(excludeIds ? [excludeIds] : []);
    const proj = this.activeProjectView();
    const pts = [0, this.app.playheadMs];
    if (this.app.loopInMs != null) pts.push(this.app.loopInMs);
    if (this.app.loopOutMs != null) pts.push(this.app.loopOutMs);
    if (this.app.rangeInMs != null) pts.push(this.app.rangeInMs);
    if (this.app.rangeOutMs != null) pts.push(this.app.rangeOutMs);
    for (const m of proj.markers || []) pts.push(m.time_ms);
    for (const reg of proj.regions || []) pts.push(reg.start_ms, reg.end_ms);
    for (const s of proj.subtitles || []) {
      if (ex.has(s.id)) continue;
      pts.push(s.start_ms, s.end_ms);
    }
    for (const c of proj.clips || []) {
      if (ex.has(c.id)) continue;
      pts.push(c.start_ms, c.end_ms);
    }
    if (this.app.project.prefs?.beat_snap) {
      for (const b of this.collectBeatPoints()) pts.push(b);
    }
    return pts;
  }

  snapMs(rawMs, excludeIds, isAudio = false) {
    const base = this.quantizeMs(rawMs, isAudio);
    if (!this.app.snapEnabled) return { ms: base, guide: null };
    const tolMs = (10 / this.widthPx()) * this.visSpanMs;
    let best = base;
    let bestD = tolMs;
    let guide = null;
    for (const p of this.collectSnapPoints(excludeIds)) {
      const d = Math.abs(p - rawMs);
      if (d < bestD) {
        bestD = d;
        best = p;
        guide = p;
      }
    }
    return { ms: guide != null ? best : base, guide };
  }

  render() {
    if (!this.initializedFit) {
      this.visStartMs = 0;
      this.visSpanMs = this.durationMs();
      this.initializedFit = true;
    }
    this.clampView();
    this.renderBreadcrumbs();
    this.renderHeaders();
    this.renderLanes();
    this.renderRuler();
    this.renderRegions();
    this.renderPlayheadAndLoop();
    this.renderRangeBand();
    this.scheduleWaveformFetch();
  }

  renderBreadcrumbs() {
    if (!this.breadcrumbsEl) return;
    const stack = this.app.compoundStack || [];
    if (!stack.length) {
      this.breadcrumbsEl.hidden = true;
      return;
    }
    this.breadcrumbsEl.hidden = false;
    this.breadcrumbsEl.innerHTML = "";
    const rootBtn = document.createElement("button");
    rootBtn.className = "btn compact ghost";
    rootBtn.textContent = "Main Timeline";
    rootBtn.addEventListener("click", () => this.app.exitCompound(0));
    this.breadcrumbsEl.appendChild(rootBtn);

    stack.forEach((cid, idx) => {
      const sep = document.createElement("span");
      sep.textContent = "›";
      const comp = (this.app.project.compounds || []).find((c) => c.id === cid);
      const b = document.createElement("button");
      b.className = "btn compact" + (idx === stack.length - 1 ? " active" : " ghost");
      b.textContent = comp?.name || `Compound ${idx + 1}`;
      b.addEventListener("click", () => this.app.exitCompound(idx + 1));
      this.breadcrumbsEl.append(sep, b);
    });

    const spacer = document.createElement("span");
    spacer.style.flex = "1";
    const exitBtn = document.createElement("button");
    exitBtn.className = "btn compact";
    exitBtn.textContent = "Exit Compound";
    exitBtn.addEventListener("click", () => this.app.exitCompound(stack.length - 1));
    this.breadcrumbsEl.append(spacer, exitBtn);
  }

  getOrderedVisibleTracks() {
    const proj = this.activeProjectView();
    const prefs = this.app.project?.prefs || {};
    let tracks = [...(proj.tracks || [])];
    if (prefs.show_audio_lanes === false) {
      tracks = tracks.filter((t) => t.kind !== "audio");
    }
    if (Array.isArray(prefs.role_order) && prefs.role_order.length > 0) {
      const rank = (r) => {
        const idx = prefs.role_order.indexOf(String(r || "").toLowerCase());
        return idx >= 0 ? idx : 999;
      };
      tracks.sort((a, b) => rank(a.role) - rank(b.role));
    }
    return tracks;
  }

  isTrackRoleDimmed(tr) {
    const prefs = this.app.project?.prefs || {};
    const role = String(tr.role || "").toLowerCase();
    if (Array.isArray(prefs.disabled_roles) && prefs.disabled_roles.includes(role)) return true;
    const focus = this.app.focusRole || "all";
    if (focus === "all") return false;
    if (focus === "bgm") return role !== "bgm" && role !== "music";
    return role !== focus;
  }

  syncSelectionClasses() {
    this.lanesInner.querySelectorAll(".tl-event").forEach((node) => {
      const id = node.dataset.eventId;
      const isSub = node.dataset.isSub === "1";
      const sel = isSub
        ? this.app.selectedSubIds.has(id) || this.app.selectedSubId === id
        : this.app.selectedClipIds.has(id) || this.app.selectedClipId === id;
      node.classList.toggle("selected", sel);
    });
    this.lanesInner.querySelectorAll(".tl-overlap-zone").forEach((node) => {
      node.classList.toggle("selected", node.dataset.overlapId === this.app.selectedOverlapId);
    });
    this.renderHeaders();
  }

  renderHeaders() {
    const tracks = this.getOrderedVisibleTracks();
    this.headerList.innerHTML = "";
    for (const tr of tracks) {
      const isChild = Boolean(tr.parent_track_id);
      const dimmed = this.isTrackRoleDimmed(tr);
      const tallAudio = tr.kind === "audio" && this.waveZoom > 1.05;
      const row = document.createElement("div");
      row.className =
        "tl-track-hdr" +
        (tr.id === this.app.activeTrackId ? " active" : "") +
        (isChild ? " child-track" : "") +
        (dimmed ? " role-dimmed" : "") +
        (tallAudio ? " tall-wave" : "");
      if (Number(tr.height_px) >= 36) {
        row.style.height = `${Math.min(140, Math.round(Number(tr.height_px)))}px`;
      }
      row.addEventListener("click", () => {
        this.app.activeTrackId = tr.id;
        this.renderHeaders();
        this.app.inspector.updateTargetBanner();
      });
      row.addEventListener("contextmenu", (ev) => {
        ev.preventDefault();
        this.app.activeTrackId = tr.id;
        this.app.showTrackContextMenu(ev.clientX, ev.clientY, tr);
      });

      const dot = document.createElement("span");
      dot.className = "tl-track-dot";
      dot.style.background = ROLE_COLORS[tr.role] || "#4D9BFF";

      const name = document.createElement("span");
      name.className = "tl-track-name";
      name.textContent = (isChild ? "└ " : "") + tr.name;
      name.setAttribute("data-tip", `${tr.name} (${tr.role || tr.kind})::Double-click to rename · Right-click for parent-child, bus, or role options`);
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
          if (val && val !== tr.name) {
            tr.name = val;
            this.app.commitProject("Rename track");
          } else {
            this.renderHeaders();
          }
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
        b.addEventListener("click", (ev) => {
          ev.stopPropagation();
          onClick();
        });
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
            `Track Motion::Animate ${tr.name} with position, scale, rotation & keyframes`,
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
        makeBtn("S", "solo", tr.solo, `Solo ${tr.name}`, `Solo Track::Isolate ${tr.name}`, () => {
          tr.solo = !tr.solo;
          this.app.commitProject(`Toggle solo: ${tr.name}`);
        })
      );
      msv.appendChild(
        makeBtn(SVG_LOCK, "lock", tr.locked, `Lock ${tr.name}`, `Lock Track::Prevent dragging or trimming on ${tr.name}`, () => {
          tr.locked = !tr.locked;
          this.app.commitProject(`Toggle lock: ${tr.name}`);
        })
      );

      const resizer = document.createElement("div");
      resizer.className = "tl-track-resize";
      resizer.setAttribute("data-tip", "Resize Track Height::Drag vertically to adjust track lane height (double-click to reset)");
      resizer.addEventListener("pointerdown", (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
        resizer.setPointerCapture(ev.pointerId);
        const startY = ev.clientY;
        const laneEl = this.lanesInner.querySelector(`.tl-lane[data-track-id="${CSS.escape(tr.id)}"]`);
        const origH = laneEl?.getBoundingClientRect().height || row.getBoundingClientRect().height || 36;
        const onMove = (me) => {
          const nextH = Math.round(clamp(origH + (me.clientY - startY), 36, 140));
          tr.height_px = nextH;
          row.style.height = `${nextH}px`;
          if (laneEl) laneEl.style.height = `${nextH}px`;
          this.headerList.scrollTop = this.lanesWrap.scrollTop;
        };
        const onUp = () => {
          resizer.removeEventListener("pointermove", onMove);
          resizer.removeEventListener("pointerup", onUp);
          resizer.removeEventListener("pointercancel", onUp);
          this.app.commitProject("Resize track height");
        };
        resizer.addEventListener("pointermove", onMove);
        resizer.addEventListener("pointerup", onUp);
        resizer.addEventListener("pointercancel", onUp);
      });
      resizer.addEventListener("dblclick", (ev) => {
        ev.stopPropagation();
        tr.height_px = 0;
        this.app.commitProject("Reset track height");
      });

      row.append(dot, name, msv, resizer);
      this.headerList.appendChild(row);
    }
  }

  renderLanes() {
    const proj = this.activeProjectView();
    const tracks = this.getOrderedVisibleTracks();
    this.lanesInner.innerHTML = "";
    this.waveCanvas = null;
    const w = this.widthPx();
    const viewEnd = this.visStartMs + this.visSpanMs;
    const overlaps = detectOverlaps(proj, { includeDisabled: false });
    const beats = this.collectBeatPoints();

    tracks.forEach((tr, ti) => {
      const dimmed = this.isTrackRoleDimmed(tr);
      const tallAudio = tr.kind === "audio" && this.waveZoom > 1.05;
      const lane = document.createElement("div");
      lane.className =
        "tl-lane" +
        (ti % 2 === 1 ? " alt" : "") +
        (dimmed ? " role-dimmed" : "") +
        (tallAudio ? " tall-wave" : "") +
        (this.app.draggingTransition ? " trans-dragging" : "");
      if (Number(tr.height_px) >= 36) {
        lane.style.height = `${Math.min(140, Math.round(Number(tr.height_px)))}px`;
      }
      lane.dataset.trackId = tr.id;
      lane.dataset.trackKind = tr.kind;

      // Subtle beat grid markers across lanes when detected
      if (beats.length > 0 && this.visSpanMs <= 180000) {
        const beatSvgLines = [];
        for (const bm of beats) {
          if (bm < this.visStartMs || bm > viewEnd) continue;
          const bx = this.msToX(bm);
          beatSvgLines.push(`<line x1="${bx.toFixed(1)}" y1="0" x2="${bx.toFixed(1)}" y2="100%" stroke="rgba(251,191,36,0.2)" stroke-width="1"/>`);
        }
        if (beatSvgLines.length) {
          lane.insertAdjacentHTML("beforeend", `<svg class="tl-fade-svg">${beatSvgLines.join("")}</svg>`);
        }
      }

      // Free Media Bin Drag-and-Drop directly onto ANY timeline lane & timestamp
      lane.addEventListener("dragover", (ev) => {
        const hasMedia =
          Boolean(this.app.draggingMediaAssetIds?.length) ||
          Array.from(ev.dataTransfer?.types || []).includes("application/x-clippa-media");
        if (!hasMedia) return;
        ev.preventDefault();
        ev.dataTransfer.dropEffect = "copy";
        lane.classList.add("media-drop-target");

        const r = this.viewport.getBoundingClientRect();
        const rawMs = this.xToMs(clamp(ev.clientX - r.left, 0, r.width));
        const snapped = this.snap(rawMs, null);
        const dropMs = this.quantizeMs(snapped.ms, tr.kind === "audio");

        const ids = this.app.draggingMediaAssetIds || [];
        const assets = ids.map((id) => (this.app.project?.assets || []).find((a) => a.id === id)).filter(Boolean);
        const totalDur = assets.reduce((acc, a) => acc + Math.max(2000, a.duration_ms || 5000), 0) || 5000;

        let ghost = lane.querySelector(".tl-media-drop-ghost");
        if (!ghost) {
          document.querySelectorAll(".tl-media-drop-ghost").forEach((g) => g.remove());
          ghost = document.createElement("div");
          ghost.className = "tl-media-drop-ghost";
          lane.appendChild(ghost);
        }
        const gx0 = this.msToX(dropMs);
        const gx1 = this.msToX(dropMs + totalDur);
        ghost.style.left = `${gx0}px`;
        ghost.style.width = `${Math.max(36, gx1 - gx0)}px`;
        ghost.textContent = assets.length > 1 ? `${assets.length} media items` : (assets[0]?.name || "Drop media");
        this.showHud(
          ev.clientX,
          ev.clientY,
          `Drop ${assets.length || 1} item${assets.length === 1 ? "" : "s"} → ${tr.name} @ ${fmtTime(dropMs)}`
        );
      });
      lane.addEventListener("dragleave", (ev) => {
        if (lane.contains(ev.relatedTarget)) return;
        lane.classList.remove("media-drop-target");
        lane.querySelector(".tl-media-drop-ghost")?.remove();
        this.hideHud();
      });
      lane.addEventListener("drop", (ev) => {
        let mediaIds = this.app.draggingMediaAssetIds;
        if (!mediaIds?.length) {
          try {
            const raw = ev.dataTransfer?.getData("application/x-clippa-media");
            if (raw) mediaIds = JSON.parse(raw);
          } catch {
            mediaIds = null;
          }
        }
        if (!Array.isArray(mediaIds) || mediaIds.length === 0) return;
        ev.preventDefault();
        ev.stopPropagation();
        lane.classList.remove("media-drop-target");
        document.querySelectorAll(".tl-media-drop-ghost").forEach((g) => g.remove());
        this.hideHud();

        const r = this.viewport.getBoundingClientRect();
        const rawMs = this.xToMs(clamp(ev.clientX - r.left, 0, r.width));
        const snapped = this.snap(rawMs, null);
        const dropMs = this.quantizeMs(snapped.ms, tr.kind === "audio");
        this.app.draggingMediaAssetIds = null;
        this.app.dropAssetsOntoTimeline(mediaIds, tr.id, dropMs);
      });

      // Empty lane pointerdown: Ctrl+Shift+Drag = Range selection; Plain drag = Marquee box; Click = seek & clear
      lane.addEventListener("pointerdown", (ev) => {
        if (ev.target !== lane && ev.target !== this.waveCanvas) return;
        const r = this.viewport.getBoundingClientRect();
        const lanesRect = this.lanesWrap.getBoundingClientRect();
        const rawX = clamp(ev.clientX - r.left, 0, r.width);
        const startMs = this.xToMs(rawX);

        if (ev.ctrlKey && ev.shiftKey) {
          ev.preventDefault();
          lane.setPointerCapture(ev.pointerId);
          this.rangeDrag = {
            anchorMs: startMs,
            trackId: tr.id,
          };
          this.app.rangeInMs = Math.round(startMs);
          this.app.rangeOutMs = Math.round(startMs);
          this.app.rangeTrackId = tr.id;
          this.renderRangeBand();
          return;
        }

        lane.setPointerCapture(ev.pointerId);
        this.marquee = {
          startX: ev.clientX - lanesRect.left,
          startY: ev.clientY - lanesRect.top + this.lanesWrap.scrollTop,
          curX: ev.clientX - lanesRect.left,
          curY: ev.clientY - lanesRect.top + this.lanesWrap.scrollTop,
          shift: ev.shiftKey,
          moved: false,
          clickMs: startMs,
          trackId: tr.id,
        };
      });

      if (this.showWaveforms && (tr.id === "trk_a1" || (tr.kind === "audio" && !this.waveCanvas))) {
        const wc = document.createElement("canvas");
        wc.className = "tl-wave-canvas";
        lane.appendChild(wc);
        this.waveCanvas = wc;
      }

      if (tr.kind === "subtitle") {
        for (const sub of proj.subtitles || []) {
          if ((sub.track_id || "trk_s1") !== tr.id) continue;
          if (sub.end_ms < this.visStartMs || sub.start_ms > viewEnd) continue;
          const el = this.buildEventElement(sub, true, tr, w);
          lane.appendChild(el);
        }
      } else {
        const trackClips = (proj.clips || [])
          .filter((c) => c.track_id === tr.id)
          .sort((a, b) => a.start_ms - b.start_ms);

        for (const cl of trackClips) {
          if (cl.end_ms < this.visStartMs || cl.start_ms > viewEnd) continue;
          const el = this.buildEventElement(cl, false, tr, w, overlaps);
          lane.appendChild(el);
        }

        // Render Straight-Cut Drop Zones between touching clips for Cut-to-Overlap conversion
        for (let i = 0; i < trackClips.length - 1; i++) {
          const a = trackClips[i];
          const b = trackClips[i + 1];
          if (Math.abs(a.end_ms - b.start_ms) <= 40) {
            const cutMs = Math.round((a.end_ms + b.start_ms) * 0.5);
            if (cutMs >= this.visStartMs && cutMs <= viewEnd) {
              const dz = document.createElement("div");
              dz.className = "tl-cut-dropzone";
              dz.style.left = `${this.msToX(cutMs)}px`;
              dz.dataset.cutMs = String(cutMs);
              dz.setAttribute("data-tip", "Straight Cut::Drop a transition here (or press NumPad /) for Cut-to-Overlap conversion");
              this.wireTransitionDropTarget(dz, { mode: "cut", trackId: tr.id, cutMs, outClip: a, inClip: b });
              lane.appendChild(dz);
            }
          }
        }

        // Render VEGAS Overlap Crossfade Zones on this track
        for (const ov of overlaps) {
          if (ov.track_id !== tr.id) continue;
          if (ov.end_ms < this.visStartMs || ov.start_ms > viewEnd) continue;
          const ovEl = this.buildOverlapElement(ov, tr, w);
          lane.appendChild(ovEl);
        }
      }

      this.lanesInner.appendChild(lane);
    });
    this.renderWaveform();
  }

  buildEventElement(item, isSub, track, viewW, overlaps = []) {
    const x0 = Math.max(-24, this.msToX(item.start_ms));
    const x1 = Math.min(viewW + 24, this.msToX(item.end_ms));
    const bw = Math.max(8, x1 - x0);
    const selected = isSub
      ? this.app.selectedSubIds.has(item.id) || this.app.selectedSubId === item.id
      : this.app.selectedClipIds.has(item.id) || this.app.selectedClipId === item.id;

    const kindCls = isSub
      ? track.role === "sign_tl"
        ? "label"
        : "sub"
      : track.kind === "audio"
        ? "audio"
        : track.kind === "overlay"
          ? "overlay"
          : track.kind === "fx"
            ? "fx"
            : "video";

    const el = document.createElement("div");
    el.className =
      `tl-event ${kindCls}` +
      (selected ? " selected" : "") +
      (item.scream_active ? " scream" : "") +
      (item.disabled ? " disabled" : "") +
      (item.locked ? " locked" : "") +
      (item.compound_id || item.kind === "compound" ? " compound" : "") +
      (item.group_id ? " grouped" : "");
    el.style.left = `${x0}px`;
    el.style.width = `${bw}px`;
    el.dataset.eventId = item.id;
    el.dataset.isSub = isSub ? "1" : "0";
    el.dataset.trackId = track.id;
    el.tabIndex = 0;
    let padLeft = x0 < 0 ? Math.abs(x0) + 12 : 11;
    let padRight = 11;
    if (!isSub && Array.isArray(overlaps) && overlaps.length > 0) {
      for (const ov of overlaps) {
        if (ov.track_id !== track.id) continue;
        const ox0 = this.msToX(ov.start_ms);
        const ox1 = this.msToX(ov.end_ms);
        const ow = Math.max(12, ox1 - ox0);
        const badgeHalf = ow >= 84 ? Math.max(ow * 0.5, 58) : ow >= 34 ? Math.max(ow * 0.5, 22) : ow * 0.5;
        const midX = (ox0 + ox1) * 0.5;
        if (ov.in_clip_id === item.id) {
          const rightEdge = Math.max(ox1, midX + badgeHalf);
          padLeft = Math.max(padLeft, Math.ceil(rightEdge - x0) + 12);
        }
        if (ov.out_clip_id === item.id) {
          const leftEdge = Math.min(ox0, midX - badgeHalf);
          padRight = Math.max(padRight, Math.ceil(x1 - leftEdge) + 12);
        }
      }
    }
    const maxPadL = Math.max(11, Math.floor(bw - 14));
    padLeft = Math.min(padLeft, maxPadL);
    padRight = Math.min(padRight, Math.max(11, Math.floor(bw - padLeft - 4)));
    el.style.paddingLeft = `${padLeft}px`;
    el.style.paddingRight = `${padRight}px`;

    const textSpan = document.createElement("span");
    textSpan.className = "tl-event-body-label";
    const baseText = isSub ? (item.text || "(empty)").replace(/\n/g, " ") : item.label || item.kind || "Clip";
    const flags = [];
    if (item.disabled) flags.push("Muted");
    if (item.reversed) flags.push("Rev");
    if (item.loop_extend) flags.push("Loop");
    if (item.freeze_frame_ms != null) flags.push("Hold");
    textSpan.textContent = bw - padLeft - padRight >= 24 ? (flags.length ? `[${flags.join("·")}] ${baseText}` : baseText) : "";
    el.appendChild(textSpan);

    // Speed rate badge when stretched or retimed
    const rate = Number(item.speed_rate ?? 1);
    if (!isSub && (Math.abs(rate - 1) > 0.015 || (item.speed_segments && item.speed_segments.length > 0))) {
      const rateBadge = document.createElement("span");
      rateBadge.className = "tl-event-rate-tag";
      rateBadge.textContent = item.speed_segments?.length ? "Ramp" : `${rate.toFixed(2)}×`;
      el.appendChild(rateBadge);
    }

    el.setAttribute(
      "data-tip",
      `${baseText.slice(0, 64)}::Drag to move · Ctrl+Edge time-stretch · Alt+Drag slip · Top bar gain/opacity · Corner dots fade · Right-click menu`
    );

    // Double-click compound clip to open internal timeline
    if (!isSub && (item.compound_id || item.kind === "compound")) {
      el.addEventListener("dblclick", (ev) => {
        ev.stopPropagation();
        this.app.enterCompound(item.compound_id || item.asset_id);
      });
    }

    // Connected clip stem indicator
    if (item.anchor_clip_id) {
      const stem = document.createElement("div");
      stem.className = "tl-connect-stem";
      el.appendChild(stem);
    }

    // Fade curves & fade corner transition drop targets
    this.attachFadeOverlay(el, item, bw, isSub, track);

    // Top-edge Gain (audio dB) or Opacity (video %) direct drag bar
    if (bw >= 44 && !track.locked && !item.locked) {
      const topH = document.createElement("div");
      topH.className = "tl-top-handle";
      const isAudioClip = !isSub && track.kind === "audio";
      if (isAudioClip) {
        const db = Number(item.gain_db ?? 0);
        const topPct = clamp(((12 - db) / 36) * 70 + 6, 4, 78);
        topH.style.top = `${topPct}%`;
        topH.dataset.mode = "gain";
        topH.setAttribute("data-tip", `Event Gain (${db >= 0 ? "+" : ""}${db.toFixed(1)} dB)::Drag up/down to adjust gain (hold Ctrl for fine 0.1 dB)`);
      } else {
        const op = clamp(Number(item.opacity ?? 1), 0, 1);
        const topPct = clamp((1 - op) * 76 + 4, 4, 80);
        topH.style.top = `${topPct}%`;
        topH.dataset.mode = "opacity";
        topH.setAttribute("data-tip", `Event Opacity (${Math.round(op * 100)}%)::Drag up/down to adjust opacity (hold Ctrl for fine 1%)`);
      }
      el.appendChild(topH);
    }

    // Compact Event Header switches (Mute, Lock, Loop, Reverse, Invert Phase, FX, Crop)
    if (bw >= 120) {
      const hdr = document.createElement("div");
      hdr.className = "tl-event-hdr";
      const mkMini = (txt, active, tip, fn) => {
        const b = document.createElement("button");
        b.className = "tl-evt-btn" + (active ? " on" : "");
        b.textContent = txt;
        b.setAttribute("data-tip", tip);
        b.addEventListener("pointerdown", (e) => e.stopPropagation());
        b.addEventListener("click", (e) => {
          e.stopPropagation();
          fn();
        });
        return b;
      };
      hdr.appendChild(
        mkMini("M", Boolean(item.disabled), "Mute / Bypass Event::Disable this single event without deleting it", () => {
          item.disabled = !item.disabled;
          this.app.commitProject(item.disabled ? "Mute event" : "Unmute event");
        })
      );
      hdr.appendChild(
        mkMini("L", Boolean(item.locked), "Lock Event::Prevent moving or trimming this event", () => {
          item.locked = !item.locked;
          this.app.commitProject(item.locked ? "Lock event" : "Unlock event");
        })
      );
      if (!isSub) {
        if (bw >= 145) {
          hdr.appendChild(
            mkMini("R", Boolean(item.reversed), "Reverse Switch::Play this clip in reverse", () => {
              item.reversed = !item.reversed;
              this.app.commitProject(item.reversed ? "Reverse clip" : "Un-reverse clip");
            })
          );
          hdr.appendChild(
            mkMini("∞", Boolean(item.loop_extend), "Loop Switch::Repeat source media when extending right edge", () => {
              item.loop_extend = !item.loop_extend;
              this.app.commitProject("Toggle loop switch");
            })
          );
        }
        if (track.kind === "audio" && bw >= 165) {
          hdr.appendChild(
            mkMini("Ø", Boolean(item.invert_phase), "Invert Phase::Flip audio polarity 180°", () => {
              item.invert_phase = !item.invert_phase;
              this.app.commitProject("Toggle invert phase");
            })
          );
        }
        if (track.kind !== "audio") {
          hdr.appendChild(
            mkMini("FX", (item.fx_chain?.length || 0) > 0, "Event FX Chain::Open FX & Color Inspector for this clip", () => {
              this.app.selectSingleEvent(item.id, false);
              this.app.inspTab = "fx";
              this.app.inspector.renderRight();
            })
          );
          hdr.appendChild(
            mkMini("Crop", false, "Event Pan/Crop::Open Crop, Ken Burns & Mask Inspector", () => {
              this.app.selectSingleEvent(item.id, false);
              this.app.inspTab = "crop";
              this.app.inspector.renderRight();
            })
          );
          hdr.appendChild(
            mkMini("KF", this.expandedKfClipIds.has(item.id), "Inline Keyframes::Expand or collapse inline Opacity envelope & Motion keyframe diamonds on this clip", () => {
              if (this.expandedKfClipIds.has(item.id)) this.expandedKfClipIds.delete(item.id);
              else this.expandedKfClipIds.add(item.id);
              this.render();
            })
          );
        }
      }
      el.appendChild(hdr);
    }

    // Video Event Filmstrip Thumbnails (Section 9B — throttled background sampler)
    if (!isSub && (track.kind === "video" || track.kind === "overlay") && bw >= 96 && item.asset_id) {
      this.attachFilmstrip(el, item, bw);
    }

    // Inline Retime Bar (when toggled on selected video/overlay clip or when clip has speed_segments)
    if (!isSub && (track.kind === "video" || track.kind === "overlay") && (this.app.showRetimeBar && selected || (item.speed_segments && item.speed_segments.length > 0))) {
      this.attachRetimeBar(el, item);
    }

    // Event Envelopes: Volume (V), Pan (P), Velocity, and Inline Keyframe Expansion (Opacity + Motion Diamonds)
    if (!isSub) {
      if (this.app.showVolumeEnv && (track.kind === "audio" || track.kind === "video")) {
        this.attachEnvelopeOverlay(el, item, "volume_points", "vol", -24, 12, 0, "dB");
      }
      if (this.app.showPanEnv && (track.kind === "audio" || track.kind === "video")) {
        this.attachEnvelopeOverlay(el, item, "pan_points", "pan", -1, 1, 0, "pan");
      }
      if (this.app.showVelocityEnv && (track.kind === "video" || track.kind === "overlay")) {
        this.attachEnvelopeOverlay(el, item, "velocity_points", "vel", -2, 4, 1, "×");
      }
      if (this.expandedKfClipIds.has(item.id)) {
        this.attachEnvelopeOverlay(el, item, "opacity_points", "op", 0, 1, 1, "");
        this.attachInlineMotionKeyframes(el, item, track);
      }
    }

    this.attachEventDrag(el, item, isSub, track);
    return el;
  }

  attachFadeOverlay(el, item, bw, isSub, track) {
    const dur = Math.max(1, item.end_ms - item.start_ms);
    const fi = clamp(item.fade_in_ms || 0, 0, dur * 0.5);
    const fo = clamp(item.fade_out_ms || 0, 0, dur * 0.5);
    if (fi > 0 || fo > 0) {
      const fiFrac = (fi / dur) * 100;
      const foFrac = 100 - (fo / dur) * 100;
      const inCurve = buildCurvePolyline(item.fade_in_curve || "linear", 0, fiFrac, 100, 0);
      const outCurve = buildCurvePolyline(item.fade_out_curve || "linear", foFrac, 100, 0, 100);
      el.insertAdjacentHTML(
        "beforeend",
        `<svg class="tl-fade-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
          ${fi > 0 ? `<polygon points="0,0 ${inCurve}" fill="rgba(0,0,0,0.42)"/><polyline points="${inCurve}" fill="none" stroke="rgba(255,255,255,0.88)" stroke-width="1.6" vector-effect="non-scaling-stroke"/>` : ""}
          ${fo > 0 ? `<polygon points="100,0 ${outCurve}" fill="rgba(0,0,0,0.42)"/><polyline points="${outCurve}" fill="none" stroke="rgba(255,255,255,0.88)" stroke-width="1.6" vector-effect="non-scaling-stroke"/>` : ""}
        </svg>`
      );
    }

    if (bw >= 26) {
      const hl = document.createElement("div");
      hl.className = "tl-trim-handle left";
      hl.dataset.mode = "trim-l";
      hl.setAttribute("data-tip", "Trim Start::Drag to trim · Ctrl+Drag to Time Stretch · Ctrl+Alt+Drag to Roll cut");
      const hr = document.createElement("div");
      hr.className = "tl-trim-handle right";
      hr.dataset.mode = "trim-r";
      hr.setAttribute("data-tip", "Trim End::Drag to trim · Ctrl+Drag to Time Stretch · Ctrl+Alt+Drag to Roll cut");
      el.append(hl, hr);
    }

    if (bw >= 44) {
      const fl = document.createElement("div");
      fl.className = "tl-fade-handle in";
      fl.dataset.mode = "fade-in";
      fl.setAttribute(
        "data-tip",
        `Fade In (${item.fade_in_ms || 0}ms · ${item.fade_in_curve || "linear"})::Drag right to fade · Drop a transition here · Right-click for curve`
      );
      fl.addEventListener("contextmenu", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.app.showFadeContextMenu(ev.clientX, ev.clientY, item, "in");
      });
      this.wireTransitionDropTarget(fl, { mode: "fade_in", item, isSub, trackId: track.id });

      const fr = document.createElement("div");
      fr.className = "tl-fade-handle out";
      fr.dataset.mode = "fade-out";
      fr.setAttribute(
        "data-tip",
        `Fade Out (${item.fade_out_ms || 0}ms · ${item.fade_out_curve || "linear"})::Drag left to fade · Drop a transition here · Right-click for curve`
      );
      fr.addEventListener("contextmenu", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.app.showFadeContextMenu(ev.clientX, ev.clientY, item, "out");
      });
      this.wireTransitionDropTarget(fr, { mode: "fade_out", item, isSub, trackId: track.id });
      el.append(fl, fr);
    }

    // Visual badge if a VEGAS Transition is attached to Fade-In or Fade-Out corner
    if (item.fade_in_transition?.kind && item.fade_in_transition.kind !== "none") {
      const d = document.createElement("button");
      d.className = "tl-fade-trans-dot in";
      d.setAttribute("aria-label", `Fade-In Transition: ${prettyTransitionName(item.fade_in_transition.kind)}`);
      d.setAttribute("data-tip", `Fade-In Transition (${prettyTransitionName(item.fade_in_transition.kind)})::Click to edit properties`);
      d.addEventListener("pointerdown", (e) => e.stopPropagation());
      d.addEventListener("click", (e) => {
        e.stopPropagation();
        this.app.selectFadeTransition(item, "in", isSub);
      });
      el.appendChild(d);
    }
    if (item.fade_out_transition?.kind && item.fade_out_transition.kind !== "none") {
      const d = document.createElement("button");
      d.className = "tl-fade-trans-dot out";
      d.setAttribute("aria-label", `Fade-Out Transition: ${prettyTransitionName(item.fade_out_transition.kind)}`);
      d.setAttribute("data-tip", `Fade-Out Transition (${prettyTransitionName(item.fade_out_transition.kind)})::Click to edit properties`);
      d.addEventListener("pointerdown", (e) => e.stopPropagation());
      d.addEventListener("click", (e) => {
        e.stopPropagation();
        this.app.selectFadeTransition(item, "out", isSub);
      });
      el.appendChild(d);
    }
  }

  buildOverlapElement(ov, track, viewW) {
    const x0 = Math.max(-10, this.msToX(ov.start_ms));
    const x1 = Math.min(viewW + 10, this.msToX(ov.end_ms));
    const ow = Math.max(12, x1 - x0);
    const isSel = this.app.selectedOverlapId === ov.id;

    const el = document.createElement("div");
    el.className = "tl-overlap-zone" + (isSel ? " selected" : "");
    el.style.left = `${x0}px`;
    el.style.width = `${ow}px`;
    el.dataset.overlapId = ov.id;
    el.setAttribute(
      "data-tip",
      `${prettyTransitionName(ov.kind)} (${Math.round(ov.duration_ms)}ms)::Click badge for properties · Drop transition to swap · Ctrl+Alt+Drag to slide · Right-click menu`
    );

    // VEGAS X-curve crossfade graphic + optional green Transition Progress Envelope
    const outCurve = buildCurvePolyline(ov.video_curve || "smooth", 0, 100, 0, 100);
    const inCurve = buildCurvePolyline(ov.video_curve || "smooth", 0, 100, 100, 0);
    let progLine = "";
    if (Array.isArray(ov.progress_points) && ov.progress_points.length > 0) {
      const pts = [];
      for (let i = 0; i <= 16; i++) {
        const t = i / 16;
        const val = clamp(evalEnvelopePoints(ov.progress_points, t * ov.duration_ms, t), 0, 1);
        pts.push(`${(t * 100).toFixed(1)},${((1 - val) * 100).toFixed(1)}`);
      }
      progLine = `<polyline points="${pts.join(" ")}" fill="none" stroke="#34D399" stroke-width="2.4"/>`;
    }

    el.insertAdjacentHTML(
      "beforeend",
      `<svg class="tl-overlap-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
        <polyline points="${outCurve}" fill="none" stroke="rgba(255,255,255,0.72)" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
        <polyline points="${inCurve}" fill="none" stroke="rgba(91,164,255,0.92)" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
        ${progLine}
      </svg>`
    );

    // Clickable Transition Properties Badge
    if (ow >= 34) {
      const badge = document.createElement("button");
      badge.className = "tl-overlap-badge";
      badge.textContent = ow >= 84 ? prettyTransitionName(ov.kind) : "FX";
      badge.setAttribute("data-tip", `Transition Properties (${prettyTransitionName(ov.kind)})::Click to open direction, feather, border, preset & progress envelope controls`);
      badge.addEventListener("pointerdown", (e) => e.stopPropagation());
      badge.addEventListener("click", (e) => {
        e.stopPropagation();
        this.app.selectOverlap(ov.id, true);
      });
      el.appendChild(badge);
    }

    // Transition Progress Envelope draggable points if enabled
    if (Array.isArray(ov.progress_points) && ov.progress_points.length > 0) {
      this.attachOverlapProgressPoints(el, ov);
    }

    // Double-click overlap to add progress keyframe when progress envelope is active
    el.addEventListener("dblclick", (ev) => {
      ev.stopPropagation();
      const rect = el.getBoundingClientRect();
      const frac = clamp((ev.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
      const val = clamp(1 - (ev.clientY - rect.top) / Math.max(1, rect.height), 0, 1);
      const stored = this.app.ensureStoredOverlap(ov);
      if (!Array.isArray(stored.progress_points)) stored.progress_points = [];
      stored.progress_points.push({ time_ms: Math.round(frac * ov.duration_ms), value: Number(val.toFixed(3)), curve: "smooth" });
      stored.progress_points.sort((a, b) => a.time_ms - b.time_ms);
      this.app.commitProject("Add transition progress point");
    });

    // Ctrl+Alt+Drag overlap to Slide Transition across cut
    el.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      ev.stopPropagation();
      this.app.selectOverlap(ov.id, false, true);
      if (!ev.ctrlKey || !ev.altKey || track.locked) return;
      if (el.isConnected) el.setPointerCapture(ev.pointerId);
      const proj = this.activeProjectView();
      const outCl = proj.clips.find((c) => c.id === ov.out_clip_id);
      const inCl = proj.clips.find((c) => c.id === ov.in_clip_id);
      if (!outCl || !inCl) return;
      this.drag = {
        mode: "slide-overlap",
        ov,
        outCl,
        inCl,
        el,
        startX: ev.clientX,
        origOutEnd: outCl.end_ms,
        origInStart: inCl.start_ms,
        origInSrc: inCl.source_in_ms || 0,
        moved: false,
      };
    });

    el.addEventListener("pointermove", (ev) => {
      if (!this.drag || this.drag.mode !== "slide-overlap" || this.drag.ov.id !== ov.id) return;
      const dMs = Math.round(((ev.clientX - this.drag.startX) / this.widthPx()) * this.visSpanMs);
      if (Math.abs(dMs) > 5) this.drag.moved = true;
      const { outCl, inCl, origOutEnd, origInStart, origInSrc } = this.drag;
      const minDelta = Math.max(outCl.start_ms + 100 - origOutEnd, -origInSrc);
      const maxDelta = inCl.end_ms - 100 - origInStart;
      const clamped = clamp(dMs, minDelta, maxDelta);
      outCl.end_ms = Math.round(origOutEnd + clamped);
      inCl.start_ms = Math.round(origInStart + clamped);
      inCl.source_in_ms = Math.max(0, Math.round(origInSrc + clamped * (inCl.speed_rate || 1)));
      this.showHud(ev.clientX, ev.clientY, `Slide Transition ${clamped >= 0 ? "+" : ""}${(clamped / 1000).toFixed(2)}s`);
      this.app.preview.renderStageAt(this.app.playheadMs);
    });

    const finishSlide = () => {
      if (!this.drag || this.drag.mode !== "slide-overlap" || this.drag.ov.id !== ov.id) return;
      const moved = this.drag.moved;
      this.drag = null;
      this.hideHud();
      if (moved) this.app.commitProject("Slide overlap transition");
    };
    el.addEventListener("pointerup", finishSlide);
    el.addEventListener("pointercancel", finishSlide);

    // Right-click VEGAS overlap menu
    el.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.app.selectOverlap(ov.id, false);
      this.app.showOverlapContextMenu(ev.clientX, ev.clientY, ov);
    });

    this.wireTransitionDropTarget(el, { mode: "overlap", overlap: ov, trackId: track.id });
    return el;
  }

  attachOverlapProgressPoints(ovEl, ov) {
    const dur = Math.max(1, ov.duration_ms);
    ov.progress_points.forEach((pt, idx) => {
      const dot = document.createElement("div");
      dot.className = "tl-env-pt prog";
      const tFrac = clamp((pt.time_ms || 0) / dur, 0, 1);
      const vFrac = clamp(pt.value ?? tFrac, 0, 1);
      dot.style.left = `${tFrac * 100}%`;
      dot.style.top = `${(1 - vFrac) * 100}%`;
      dot.setAttribute("data-tip", `Progress ${Math.round(vFrac * 100)}% @ ${Math.round(pt.time_ms)}ms::Drag to shape transition · Right-click to remove`);
      let ptDrag = null;
      dot.addEventListener("pointerdown", (ev) => {
        if (ev.button !== 0) return;
        ev.stopPropagation();
        dot.setPointerCapture(ev.pointerId);
        ptDrag = { moved: false };
      });
      dot.addEventListener("pointermove", (ev) => {
        if (!ptDrag) return;
        ptDrag.moved = true;
        const r = ovEl.getBoundingClientRect();
        const fx = clamp((ev.clientX - r.left) / Math.max(1, r.width), 0, 1);
        const fv = clamp(1 - (ev.clientY - r.top) / Math.max(1, r.height), 0, 1);
        const stored = this.app.ensureStoredOverlap(ov);
        if (stored.progress_points[idx]) {
          stored.progress_points[idx].time_ms = Math.round(fx * dur);
          stored.progress_points[idx].value = Number(fv.toFixed(3));
        }
        dot.style.left = `${fx * 100}%`;
        dot.style.top = `${(1 - fv) * 100}%`;
        this.showHud(ev.clientX, ev.clientY, `Progress ${Math.round(fv * 100)}%`);
        this.app.preview.renderStageAt(this.app.playheadMs);
      });
      const done = () => {
        if (!ptDrag) return;
        const m = ptDrag.moved;
        ptDrag = null;
        this.hideHud();
        if (m) {
          const stored = this.app.ensureStoredOverlap(ov);
          stored.progress_points.sort((a, b) => a.time_ms - b.time_ms);
          this.app.commitProject("Edit transition progress curve");
        }
      };
      dot.addEventListener("pointerup", done);
      dot.addEventListener("pointercancel", done);
      dot.addEventListener("contextmenu", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const stored = this.app.ensureStoredOverlap(ov);
        stored.progress_points.splice(idx, 1);
        this.app.commitProject("Delete transition progress point");
      });
      ovEl.appendChild(dot);
    });
  }

  wireTransitionDropTarget(targetEl, dropInfo) {
    targetEl.addEventListener("dragover", (ev) => {
      const types = ev.dataTransfer?.types || [];
      if (!this.app.draggingTransition && !Array.from(types).includes("application/x-clippa-transition")) return;
      ev.preventDefault();
      ev.stopPropagation();
      targetEl.classList.add("drop-hover");
    });
    targetEl.addEventListener("dragleave", () => {
      targetEl.classList.remove("drop-hover");
    });
    targetEl.addEventListener("drop", (ev) => {
      targetEl.classList.remove("drop-hover");
      let payload = this.app.draggingTransition;
      const raw = ev.dataTransfer?.getData("application/x-clippa-transition");
      if (raw) {
        try {
          payload = JSON.parse(raw);
        } catch {
          // ignore
        }
      }
      if (!payload) return;
      ev.preventDefault();
      ev.stopPropagation();
      const silent = Boolean(ev.shiftKey);
      this.app.draggingTransition = null;
      this.app.handleTransitionDrop(dropInfo, payload, silent);
    });
  }

  attachFilmstrip(el, clip, bw) {
    const asset = (this.app.project?.assets || []).find((a) => a.id === clip.asset_id && a.kind === "video");
    if (!asset) return;
    const canvas = document.createElement("canvas");
    canvas.className = "tl-filmstrip";
    const tileW = 64;
    const count = Math.min(8, Math.max(2, Math.floor(bw / tileW)));
    canvas.width = count * tileW;
    canvas.height = 36;
    el.insertBefore(canvas, el.firstChild);

    const ctx = canvas.getContext("2d");
    const dur = Math.max(100, clip.end_ms - clip.start_ms);
    const rate = Math.max(0.1, Math.abs(Number(clip.speed_rate) || 1));
    const url = this.app.useProxies && asset.proxy_status === "ready" && asset.proxy_path
      ? `/media/${encodeURIComponent(`${asset.id}_proxy`)}`
      : `/media/${encodeURIComponent(asset.id)}`;

    for (let i = 0; i < count; i++) {
      const frac = count === 1 ? 0.5 : i / (count - 1);
      const srcMs = Math.round(((clip.source_in_ms || 0) + frac * dur * rate) / 500) * 500;
      const key = `${asset.id}_${srcMs}`;
      const cached = this.thumbCache.get(key);
      if (cached) {
        ctx.drawImage(cached, i * tileW, 0, tileW, 36);
      } else {
        this.enqueueThumb(key, url, srcMs, canvas, i * tileW, tileW, 36);
      }
    }
  }

  enqueueThumb(key, url, timeMs, canvas, dx, dw, dh) {
    if (this.thumbQueue.length > 48) return;
    this.thumbQueue.push({ key, url, timeMs, canvas, dx, dw, dh });
    if (!this.thumbBusy) this.processThumbQueue();
  }

  async processThumbQueue() {
    if (this.thumbBusy) return;
    this.thumbBusy = true;
    try {
      while (this.thumbQueue.length > 0) {
        const job = this.thumbQueue.shift();
        if (!job || !job.canvas.isConnected) continue;
        let bmp = this.thumbCache.get(job.key);
        if (!bmp) {
          if (!this.thumbVideo) {
            this.thumbVideo = document.createElement("video");
            this.thumbVideo.muted = true;
            this.thumbVideo.crossOrigin = "anonymous";
            this.thumbVideo.preload = "auto";
          }
          const v = this.thumbVideo;
          if (v.dataset.srcUrl !== job.url) {
            v.dataset.srcUrl = job.url;
            v.src = job.url;
            await new Promise((res) => {
              v.onloadeddata = res;
              v.onerror = res;
              setTimeout(res, 600);
            });
          }
          if (!v.videoWidth) continue;
          v.currentTime = Math.max(0, job.timeMs / 1000);
          await new Promise((res) => {
            v.addEventListener("seeked", res, { once: true });
            setTimeout(res, 180);
          });
          const tc = document.createElement("canvas");
          tc.width = job.dw;
          tc.height = job.dh;
          tc.getContext("2d").drawImage(v, 0, 0, job.dw, job.dh);
          if (this.thumbCache.size >= 64) {
            const firstKey = this.thumbCache.keys().next().value;
            this.thumbCache.delete(firstKey);
          }
          this.thumbCache.set(job.key, tc);
          bmp = tc;
        }
        if (bmp && job.canvas.isConnected) {
          job.canvas.getContext("2d")?.drawImage(bmp, job.dx, 0, job.dw, job.dh);
        }
      }
    } finally {
      this.thumbBusy = false;
    }
  }

  attachInlineMotionKeyframes(el, clip, track) {
    const kfs = track?.motion?.keyframes || [];
    if (!kfs.length) return;
    const dur = Math.max(1, clip.end_ms - clip.start_ms);
    const strip = document.createElement("div");
    strip.className = "tl-inline-kf-strip";
    kfs.forEach((kf) => {
      if (kf.time_ms < clip.start_ms || kf.time_ms > clip.end_ms) return;
      const pct = clamp(((kf.time_ms - clip.start_ms) / dur) * 100, 1, 99);
      const dm = document.createElement("button");
      dm.type = "button";
      dm.className = "tl-inline-kf-dot";
      dm.style.left = `${pct.toFixed(2)}%`;
      dm.setAttribute("data-tip", `Motion Keyframe (${fmtTime(kf.time_ms)})::Click to jump · Drag horizontally to retime`);
      dm.addEventListener("pointerdown", (ev) => {
        ev.stopPropagation();
        dm.setPointerCapture(ev.pointerId);
        const startX = ev.clientX;
        const origT = kf.time_ms;
        let moved = false;
        const onMove = (me) => {
          if (Math.abs(me.clientX - startX) < 3) return;
          moved = true;
          const dMs = ((me.clientX - startX) / this.widthPx()) * this.visSpanMs;
          kf.time_ms = Math.round(clamp(origT + dMs, clip.start_ms, clip.end_ms));
          dm.style.left = `${clamp(((kf.time_ms - clip.start_ms) / dur) * 100, 1, 99).toFixed(2)}%`;
          this.showHud(me.clientX, me.clientY, `KF: ${fmtTime(kf.time_ms)}`);
        };
        const onUp = () => {
          dm.removeEventListener("pointermove", onMove);
          dm.removeEventListener("pointerup", onUp);
          this.hideHud();
          if (moved) {
            kfs.sort((a, b) => a.time_ms - b.time_ms);
            this.app.commitProject("Retime inline motion keyframe");
          } else {
            this.app.preview.seek(kf.time_ms);
          }
        };
        dm.addEventListener("pointermove", onMove);
        dm.addEventListener("pointerup", onUp);
      });
      strip.appendChild(dm);
    });
    el.appendChild(strip);
  }

  attachRetimeBar(el, clip) {
    const dur = Math.max(1, clip.end_ms - clip.start_ms);
    const segs =
      Array.isArray(clip.speed_segments) && clip.speed_segments.length > 0
        ? clip.speed_segments
        : [{ start_ms: 0, end_ms: dur, rate: Number(clip.speed_rate ?? 1), ramp_in_ms: 0, ramp_out_ms: 0 }];

    const bar = document.createElement("div");
    bar.className = "tl-retime-bar";
    bar.addEventListener("pointerdown", (e) => e.stopPropagation());

    segs.forEach((seg, idx) => {
      const wPct = Math.max(6, ((seg.end_ms - seg.start_ms) / dur) * 100);
      const r = Number(seg.rate ?? 1);
      const cls = r === 0 ? "hold" : r < 0 ? "rev" : r < 0.99 ? "slow" : r > 1.01 ? "fast" : "";
      const segEl = document.createElement("div");
      segEl.className = `tl-retime-seg ${cls}`;
      segEl.style.width = `${wPct}%`;
      segEl.textContent = r === 0 ? "HOLD" : `${Math.round(r * 100)}%`;
      segEl.setAttribute("data-tip", `Speed Segment (${r === 0 ? "Hold Frame" : `${Math.round(r * 100)}%`})::Click for speed presets, Blade Speed, Hold Frame, or Reverse`);
      segEl.addEventListener("click", (ev) => {
        ev.stopPropagation();
        this.app.showRetimeSegmentMenu(ev.clientX, ev.clientY, clip, idx);
      });

      // Draggable ramp transition handle between adjacent speed segments
      if (idx < segs.length - 1) {
        const rh = document.createElement("div");
        rh.className = "tl-retime-ramp";
        rh.setAttribute("data-tip", `Speed Transition Ramp (${Math.round(seg.ramp_out_ms || 0)}ms)::Drag horizontally to adjust smooth acceleration duration`);
        let rDrag = null;
        rh.addEventListener("pointerdown", (ev) => {
          ev.stopPropagation();
          rh.setPointerCapture(ev.pointerId);
          rDrag = { x: ev.clientX, orig: Number(seg.ramp_out_ms || 120), moved: false };
        });
        rh.addEventListener("pointermove", (ev) => {
          if (!rDrag) return;
          rDrag.moved = true;
          const dMs = ((ev.clientX - rDrag.x) / this.widthPx()) * this.visSpanMs;
          const maxRamp = Math.max(40, (seg.end_ms - seg.start_ms) * 0.45);
          seg.ramp_out_ms = Math.round(clamp(rDrag.orig + dMs, 0, maxRamp));
          if (segs[idx + 1]) segs[idx + 1].ramp_in_ms = seg.ramp_out_ms;
          this.showHud(ev.clientX, ev.clientY, `Speed Ramp: ${seg.ramp_out_ms} ms`);
        });
        const finishR = () => {
          if (!rDrag) return;
          const m = rDrag.moved;
          rDrag = null;
          this.hideHud();
          if (m) this.app.commitProject("Adjust speed ramp transition");
        };
        rh.addEventListener("pointerup", finishR);
        rh.addEventListener("pointercancel", finishR);
        segEl.appendChild(rh);
      }

      bar.appendChild(segEl);
    });
    el.appendChild(bar);
  }

  attachEnvelopeOverlay(el, clip, fieldName, kindCls, minVal, maxVal, defVal, unit) {
    const dur = Math.max(1, clip.end_ms - clip.start_ms);
    const pts = Array.isArray(clip[fieldName]) ? clip[fieldName] : [];
    const span = maxVal - minVal;
    const valToY = (v) => clamp(1 - (v - minVal) / span, 0.04, 0.96) * 100;
    const yToVal = (frac) => clamp(minVal + (1 - frac) * span, minVal, maxVal);
    const strokeCol = kindCls === "vol" ? "#60A5FA" : kindCls === "pan" ? "#FBBF24" : kindCls === "op" ? "#A78BFA" : "#34D399";

    const poly = [];
    const samples = 24;
    for (let i = 0; i <= samples; i++) {
      const t = (i / samples) * dur;
      const v = pts.length ? evalEnvelopePoints(pts, t, defVal) : defVal;
      poly.push(`${((t / dur) * 100).toFixed(1)},${valToY(v).toFixed(1)}`);
    }
    const baseLineY = valToY(defVal).toFixed(1);
    el.insertAdjacentHTML(
      "beforeend",
      `<svg class="tl-env-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
        <line x1="0" y1="${baseLineY}" x2="100" y2="${baseLineY}" stroke="rgba(255,255,255,0.22)" stroke-dasharray="3,3" stroke-width="1"/>
        <polyline points="${poly.join(" ")}" fill="none" stroke="${strokeCol}" stroke-width="2"/>
      </svg>`
    );

    // Double-click event to insert envelope keyframe
    if (!el.dataset.envDblWired) {
      el.dataset.envDblWired = "1";
      el.addEventListener("dblclick", (ev) => {
        if (clip.locked) return;
        const activeEnv = this.app.showVolumeEnv
          ? ["volume_points", -24, 12, 0]
          : this.app.showPanEnv
            ? ["pan_points", -1, 1, 0]
            : this.app.showVelocityEnv
              ? ["velocity_points", -2, 4, 1]
              : this.expandedKfClipIds.has(clip.id)
                ? ["opacity_points", 0, 1, 1]
                : null;
        if (!activeEnv) return;
        ev.stopPropagation();
        const [fName, lo, hi] = activeEnv;
        const r = el.getBoundingClientRect();
        const fx = clamp((ev.clientX - r.left) / Math.max(1, r.width), 0, 1);
        const fy = clamp((ev.clientY - r.top) / Math.max(1, r.height), 0, 1);
        if (!Array.isArray(clip[fName])) clip[fName] = [];
        clip[fName].push({
          time_ms: Math.round(fx * dur),
          value: Number((lo + (1 - fy) * (hi - lo)).toFixed(2)),
          curve: "smooth",
        });
        clip[fName].sort((a, b) => a.time_ms - b.time_ms);
        this.app.commitProject(`Add ${fName.replace("_points", "")} point`);
      });
    }

    pts.forEach((pt, idx) => {
      const dot = document.createElement("div");
      dot.className = `tl-env-pt ${kindCls}`;
      dot.style.left = `${clamp((pt.time_ms || 0) / dur, 0, 1) * 100}%`;
      dot.style.top = `${valToY(pt.value ?? defVal)}%`;
      const fmtVal = (v) =>
        unit === "pan"
          ? v === 0 ? "Center" : v < 0 ? `L ${Math.round(-v * 100)}%` : `R ${Math.round(v * 100)}%`
          : `${v.toFixed(1)}${unit}`;
      dot.setAttribute("data-tip", `${fmtVal(pt.value ?? defVal)} @ ${fmtTime(pt.time_ms || 0)}::Drag to edit · Right-click to remove`);

      let pDrag = null;
      dot.addEventListener("pointerdown", (ev) => {
        if (ev.button !== 0) return;
        ev.stopPropagation();
        dot.setPointerCapture(ev.pointerId);
        pDrag = { moved: false };
      });
      dot.addEventListener("pointermove", (ev) => {
        if (!pDrag) return;
        pDrag.moved = true;
        const r = el.getBoundingClientRect();
        const fx = clamp((ev.clientX - r.left) / Math.max(1, r.width), 0, 1);
        const fy = clamp((ev.clientY - r.top) / Math.max(1, r.height), 0, 1);
        pt.time_ms = Math.round(fx * dur);
        pt.value = Number(yToVal(fy).toFixed(2));
        dot.style.left = `${fx * 100}%`;
        dot.style.top = `${fy * 100}%`;
        this.showHud(ev.clientX, ev.clientY, fmtVal(pt.value));
      });
      const done = () => {
        if (!pDrag) return;
        const m = pDrag.moved;
        pDrag = null;
        this.hideHud();
        if (m) {
          clip[fieldName].sort((a, b) => a.time_ms - b.time_ms);
          this.app.commitProject(`Edit ${kindCls} envelope`);
        }
      };
      dot.addEventListener("pointerup", done);
      dot.addEventListener("pointercancel", done);
      dot.addEventListener("contextmenu", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        clip[fieldName].splice(idx, 1);
        this.app.commitProject(`Delete ${kindCls} envelope point`);
      });
      el.appendChild(dot);
    });
  }

  collectMoveSet(leadItem, isSub, ignoreGrouping) {
    const proj = this.activeProjectView();
    const clipsMap = new Map((proj.clips || []).map((c) => [c.id, c]));
    const subsMap = new Map((proj.subtitles || []).map((s) => [s.id, s]));
    const selectedClips = new Set(this.app.selectedClipIds);
    const selectedSubs = new Set(this.app.selectedSubIds);

    if (isSub) selectedSubs.add(leadItem.id);
    else selectedClips.add(leadItem.id);

    // Expand group_id & linked_clip_id & anchored/connected clips unless ignoreGrouping
    if (!ignoreGrouping) {
      const groupIds = new Set();
      for (const cid of selectedClips) {
        const c = clipsMap.get(cid);
        if (c?.group_id) groupIds.add(c.group_id);
        if (c?.linked_clip_id && clipsMap.has(c.linked_clip_id)) selectedClips.add(c.linked_clip_id);
      }
      for (const sid of selectedSubs) {
        const s = subsMap.get(sid);
        if (s?.group_id) groupIds.add(s.group_id);
      }
      if (groupIds.size > 0) {
        for (const c of proj.clips || []) if (c.group_id && groupIds.has(c.group_id)) selectedClips.add(c.id);
        for (const s of proj.subtitles || []) if (s.group_id && groupIds.has(s.group_id)) selectedSubs.add(s.id);
      }
      // Pull connected/anchored clips & captions along with their anchor clip
      for (const c of proj.clips || []) {
        if (c.anchor_clip_id && selectedClips.has(c.anchor_clip_id)) selectedClips.add(c.id);
      }
      for (const s of proj.subtitles || []) {
        if (s.anchor_clip_id && selectedClips.has(s.anchor_clip_id)) selectedSubs.add(s.id);
      }
    }

    const entries = [];
    for (const cid of selectedClips) {
      const c = clipsMap.get(cid);
      if (c && !c.locked) entries.push({ item: c, isSub: false, origStart: c.start_ms, origEnd: c.end_ms });
    }
    for (const sid of selectedSubs) {
      const s = subsMap.get(sid);
      if (s && !s.locked) entries.push({ item: s, isSub: true, origStart: s.start_ms, origEnd: s.end_ms });
    }
    return entries;
  }

  findTouchingNeighbor(clip, side) {
    const proj = this.activeProjectView();
    return (proj.clips || []).find(
      (c) =>
        c.id !== clip.id &&
        c.track_id === clip.track_id &&
        (side === "left" ? Math.abs(c.end_ms - clip.start_ms) <= 45 : Math.abs(c.start_ms - clip.end_ms) <= 45)
    );
  }

  attachEventDrag(el, item, isSub, track) {
    el.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.app.activeTrackId = track.id;
      if (isSub && !this.app.selectedSubIds.has(item.id)) this.app.selectSingleEvent(item.id, true, false);
      else if (!isSub && !this.app.selectedClipIds.has(item.id)) this.app.selectSingleEvent(item.id, false, false);
      this.app.showEventContextMenu(ev.clientX, ev.clientY, item, isSub, track);
    });

    el.addEventListener("keydown", (ev) => {
      if (track.locked || item.locked) return;
      if (ev.altKey && (ev.key === "ArrowLeft" || ev.key === "ArrowRight")) {
        ev.preventDefault();
        const delta = ev.key === "ArrowLeft" ? -100 : 100;
        const moveSet = this.collectMoveSet(item, isSub, this.app.ignoreGrouping);
        for (const m of moveSet) {
          const dur = m.origEnd - m.origStart;
          m.item.start_ms = Math.max(0, m.origStart + delta);
          m.item.end_ms = m.item.start_ms + dur;
        }
        this.app.commitProject("Nudge event(s)");
      }
    });

    el.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      ev.stopPropagation();
      this.app.activeTrackId = track.id;
      this.app.selectedOverlapId = null;

      // Ctrl+Shift+Drag over event creates unified VEGAS Time/Loop Selection
      if (ev.ctrlKey && ev.shiftKey && !ev.target.dataset?.mode) {
        const r = this.viewport.getBoundingClientRect();
        const startMs = Math.round(this.snap(this.xToMs(clamp(ev.clientX - r.left, 0, r.width)), null).ms);
        el.setPointerCapture(ev.pointerId);
        this.rangeDrag = { anchorMs: startMs, trackId: track.id };
        this.app.rangeTrackId = track.id;
        this.app.setTimeSelection(startMs, startMs);
        return;
      }

      // Multi-select handling: Ctrl+Click toggles, Shift+Click range-selects
      if (ev.ctrlKey && !ev.target.dataset?.mode) {
        this.app.toggleEventSelection(item.id, isSub);
        return;
      }
      if (ev.shiftKey && !ev.target.dataset?.mode) {
        this.app.rangeSelectEvent(item.id, isSub, track.id);
        return;
      }

      const alreadySelected = isSub
        ? this.app.selectedSubIds.has(item.id)
        : this.app.selectedClipIds.has(item.id);
      if (!alreadySelected) {
        this.app.selectSingleEvent(item.id, isSub, false, true);
      }

      if (track.locked || item.locked) return;

      let mode = ev.target.dataset?.mode || "move";
      const ignoreGrp = this.app.ignoreGrouping || ev.shiftKey;

      // Modifier-driven VEGAS gesture modes
      if ((mode === "trim-l" || mode === "trim-r") && !isSub) {
        if (ev.ctrlKey && ev.altKey) mode = mode === "trim-l" ? "roll-l" : "roll-r";
        else if (ev.ctrlKey) mode = mode === "trim-l" ? "stretch-l" : "stretch-r";
        else if (ev.altKey) mode = mode === "trim-l" ? "sliptrim-l" : "sliptrim-r";
      } else if (mode === "move" && !isSub) {
        if (ev.ctrlKey && ev.altKey) mode = "slide";
        else if (ev.altKey) mode = "slip";
      }

      // Check for range-based 4-keyframe instant ducking when dragging top gain bar inside active range!
      const isRangeDuck =
        mode === "gain" &&
        this.app.rangeInMs != null &&
        this.app.rangeOutMs != null &&
        this.app.rangeOutMs - this.app.rangeInMs > 120 &&
        this.app.rangeInMs < item.end_ms &&
        this.app.rangeOutMs > item.start_ms;

      const moveSet = mode === "move" ? this.collectMoveSet(item, isSub, ignoreGrp) : [];
      const leftNeighbor = !isSub ? this.findTouchingNeighbor(item, "left") : null;
      const rightNeighbor = !isSub ? this.findTouchingNeighbor(item, "right") : null;

      if (el.isConnected) el.setPointerCapture(ev.pointerId);
      this.drag = {
        mode: isRangeDuck ? "range-duck" : mode,
        isSub,
        track,
        item,
        el,
        moveSet,
        leftNeighbor,
        rightNeighbor,
        leftOrigEnd: leftNeighbor?.end_ms || 0,
        rightOrigStart: rightNeighbor?.start_ms || 0,
        rightOrigSrc: rightNeighbor?.source_in_ms || 0,
        startX: ev.clientX,
        startY: ev.clientY,
        origStart: item.start_ms,
        origEnd: item.end_ms,
        origSrcIn: item.source_in_ms || 0,
        origSpeed: Number(item.speed_rate ?? 1),
        origFadeIn: item.fade_in_ms || 0,
        origFadeOut: item.fade_out_ms || 0,
        origGain: Number(item.gain_db ?? 0),
        origOpacity: Number(item.opacity ?? 1),
        origVolPoints: structuredClone(item.volume_points || []),
        targetTrackId: track.id,
        moved: false,
      };
      el.classList.add("dragging");
    });

    el.addEventListener("pointermove", (ev) => {
      if (this.rangeDrag) {
        const r = this.viewport.getBoundingClientRect();
        const curMs = Math.round(this.snap(this.xToMs(clamp(ev.clientX - r.left, 0, r.width)), null).ms);
        const lo = Math.min(this.rangeDrag.anchorMs, curMs);
        const hi = Math.max(this.rangeDrag.anchorMs, curMs);
        this.app.setTimeSelection(lo, hi);
        this.showHud(ev.clientX, ev.clientY, `Selection: ${fmtTime(lo)} → ${fmtTime(hi)} · Q Loop · S Split Both Sides`);
        return;
      }
      if (!this.drag || this.drag.item.id !== item.id) return;

      const d = this.drag;
      const dxPx = ev.clientX - d.startX;
      const dyPx = ev.clientY - d.startY;
      if (Math.abs(dxPx) > 2 || Math.abs(dyPx) > 2) d.moved = true;
      const dMs = (dxPx / this.widthPx()) * this.visSpanMs;
      const isAudio = !isSub && track.kind === "audio";
      let guideMs = null;

      if (d.mode === "move") {
        const excludeIds = new Set(d.moveSet.map((m) => m.item.id));
        const rawS = Math.max(0, d.origStart + dMs);
        const sn = this.snapMs(rawS, excludeIds, isAudio);
        guideMs = sn.guide;
        let actualDelta = Math.round(sn.ms - d.origStart);
        // Clamp so no event in batch moves below 0ms
        const minStart = Math.min(...d.moveSet.map((m) => m.origStart));
        if (minStart + actualDelta < 0) actualDelta = -minStart;

        for (const m of d.moveSet) {
          const dur = m.origEnd - m.origStart;
          m.item.start_ms = Math.round(m.origStart + actualDelta);
          m.item.end_ms = Math.round(m.item.start_ms + dur);
        }

        // Cross-track drop highlight (for lead item when single or same-kind)
        document.querySelectorAll(".tl-lane").forEach((l) => l.classList.remove("drop-target"));
        const under = document.elementsFromPoint(ev.clientX, ev.clientY).find((n) => n.classList?.contains("tl-lane"));
        if (under) {
          const wantKind = isSub ? "subtitle" : track.kind;
          if (under.dataset.trackKind === wantKind) {
            under.classList.add("drop-target");
            d.targetTrackId = under.dataset.trackId;
          }
        }
        this.showHud(
          ev.clientX,
          ev.clientY,
          `${fmtTime(item.start_ms)} (${actualDelta >= 0 ? "+" : ""}${(actualDelta / 1000).toFixed(2)}s)${d.moveSet.length > 1 ? ` · ${d.moveSet.length} items` : ""}`
        );
      } else if (d.mode === "trim-l") {
        const rawS = Math.max(0, Math.min(d.origEnd - 100, d.origStart + dMs));
        const sn = this.snapMs(rawS, item.id, isAudio);
        guideMs = sn.guide;
        const newStart = Math.round(clamp(sn.ms, 0, d.origEnd - 100));
        if (!isSub) {
          item.source_in_ms = Math.max(0, Math.round(d.origSrcIn + (newStart - d.origStart) * (item.speed_rate || 1)));
        }
        item.start_ms = newStart;
        this.showHud(ev.clientX, ev.clientY, `Trim In: ${fmtTime(newStart)} (${((item.end_ms - newStart) / 1000).toFixed(2)}s)`);
      } else if (d.mode === "trim-r") {
        const rawE = Math.max(d.origStart + 100, d.origEnd + dMs);
        const sn = this.snapMs(rawE, item.id, isAudio);
        guideMs = sn.guide;
        item.end_ms = Math.round(Math.max(d.origStart + 100, sn.ms));
        this.showHud(ev.clientX, ev.clientY, `Trim Out: ${fmtTime(item.end_ms)} (${((item.end_ms - item.start_ms) / 1000).toFixed(2)}s)`);
      } else if (d.mode === "stretch-l" || d.mode === "stretch-r") {
        // VEGAS Ctrl+Drag Time Stretch!
        const origDur = Math.max(100, d.origEnd - d.origStart);
        let newStart = d.origStart;
        let newEnd = d.origEnd;
        if (d.mode === "stretch-l") {
          newStart = Math.round(clamp(d.origStart + dMs, 0, d.origEnd - 120));
        } else {
          newEnd = Math.round(Math.max(d.origStart + 120, d.origEnd + dMs));
        }
        const newDur = Math.max(120, newEnd - newStart);
        const newRate = clamp(d.origSpeed * (origDur / newDur), 0.1, 16.0);
        item.start_ms = newStart;
        item.end_ms = newEnd;
        item.speed_rate = Number(newRate.toFixed(3));
        this.showHud(ev.clientX, ev.clientY, `Time Stretch: ${newRate.toFixed(2)}× · ${fmtTime(newDur)}`);
      } else if (d.mode === "slip") {
        // Alt+Drag clip body: move source_in_ms inside fixed timeline bounds
        const newSrc = Math.max(0, Math.round(d.origSrcIn - dMs * (item.speed_rate || 1)));
        item.source_in_ms = newSrc;
        this.showHud(ev.clientX, ev.clientY, `Slip Source In: ${fmtTime(newSrc)}`);
        this.app.preview.setTrimMonitor(item, item, newSrc, newSrc + (item.end_ms - item.start_ms));
      } else if (d.mode === "sliptrim-l" || d.mode === "sliptrim-r") {
        // Alt+Drag edge: shift source while trimming edge
        const delta = Math.round(dMs);
        if (d.mode === "sliptrim-l") {
          item.start_ms = Math.round(clamp(d.origStart + delta, 0, d.origEnd - 100));
        } else {
          item.end_ms = Math.round(Math.max(d.origStart + 100, d.origEnd + delta));
        }
        item.source_in_ms = Math.max(0, Math.round(d.origSrcIn + delta));
        this.showHud(ev.clientX, ev.clientY, `Slip-Trim: Src ${fmtTime(item.source_in_ms)}`);
      } else if (d.mode === "roll-l" || d.mode === "roll-r") {
        // Ctrl+Alt+Drag shared edge: Roll edit with Dual-Frame Trim Monitor
        const delta = Math.round(dMs);
        if (d.mode === "roll-l" && d.leftNeighbor) {
          const minD = d.leftNeighbor.start_ms + 100 - d.leftOrigEnd;
          const maxD = d.origEnd - 100 - d.origStart;
          const c = clamp(delta, minD, maxD);
          d.leftNeighbor.end_ms = Math.round(d.leftOrigEnd + c);
          item.start_ms = Math.round(d.origStart + c);
          item.source_in_ms = Math.max(0, Math.round(d.origSrcIn + c * (item.speed_rate || 1)));
          this.app.preview.setTrimMonitor(d.leftNeighbor, item, d.leftNeighbor.end_ms - 1, item.start_ms);
          this.showHud(ev.clientX, ev.clientY, `Roll Cut ${c >= 0 ? "+" : ""}${(c / 1000).toFixed(2)}s`);
        } else if (d.mode === "roll-r" && d.rightNeighbor) {
          const minD = d.origStart + 100 - d.origEnd;
          const maxD = d.rightNeighbor.end_ms - 100 - d.rightOrigStart;
          const c = clamp(delta, minD, maxD);
          item.end_ms = Math.round(d.origEnd + c);
          d.rightNeighbor.start_ms = Math.round(d.rightOrigStart + c);
          d.rightNeighbor.source_in_ms = Math.max(0, Math.round(d.rightOrigSrc + c * (d.rightNeighbor.speed_rate || 1)));
          this.app.preview.setTrimMonitor(item, d.rightNeighbor, item.end_ms - 1, d.rightNeighbor.start_ms);
          this.showHud(ev.clientX, ev.clientY, `Roll Cut ${c >= 0 ? "+" : ""}${(c / 1000).toFixed(2)}s`);
        }
      } else if (d.mode === "slide") {
        // Ctrl+Alt+Drag body: Slide clip while trimming left & right touching neighbours
        const delta = Math.round(dMs);
        const dur = d.origEnd - d.origStart;
        const minD = d.leftNeighbor ? d.leftNeighbor.start_ms + 100 - d.leftOrigEnd : -d.origStart;
        const maxD = d.rightNeighbor ? d.rightNeighbor.end_ms - 100 - d.rightOrigStart : 600000;
        const c = clamp(delta, minD, maxD);
        item.start_ms = Math.round(d.origStart + c);
        item.end_ms = Math.round(item.start_ms + dur);
        if (d.leftNeighbor) d.leftNeighbor.end_ms = Math.round(d.leftOrigEnd + c);
        if (d.rightNeighbor) {
          d.rightNeighbor.start_ms = Math.round(d.rightOrigStart + c);
          d.rightNeighbor.source_in_ms = Math.max(0, Math.round(d.rightOrigSrc + c * (d.rightNeighbor.speed_rate || 1)));
        }
        this.showHud(ev.clientX, ev.clientY, `Slide ${c >= 0 ? "+" : ""}${(c / 1000).toFixed(2)}s`);
      } else if (d.mode === "fade-in") {
        const dur = item.end_ms - item.start_ms;
        item.fade_in_ms = Math.round(clamp(d.origFadeIn + dMs, 0, dur * 0.5));
        this.showHud(ev.clientX, ev.clientY, `Fade In: ${item.fade_in_ms} ms (${item.fade_in_curve || "linear"})`);
      } else if (d.mode === "fade-out") {
        const dur = item.end_ms - item.start_ms;
        item.fade_out_ms = Math.round(clamp(d.origFadeOut - dMs, 0, dur * 0.5));
        this.showHud(ev.clientX, ev.clientY, `Fade Out: ${item.fade_out_ms} ms (${item.fade_out_curve || "linear"})`);
      } else if (d.mode === "gain") {
        const sens = ev.ctrlKey ? 0.08 : 0.25;
        const nextDb = Number(clamp(d.origGain - dyPx * sens, -24, 12).toFixed(1));
        item.gain_db = nextDb;
        // Adjust all selected audio clips together
        for (const cid of this.app.selectedClipIds) {
          const other = this.activeProjectView().clips.find((c) => c.id === cid);
          if (other && other.id !== item.id && other.kind === "audio") other.gain_db = nextDb;
        }
        this.showHud(ev.clientX, ev.clientY, `Gain: ${nextDb >= 0 ? "+" : ""}${nextDb.toFixed(1)} dB`);
      } else if (d.mode === "range-duck") {
        // Instant 4-keyframe Range Audio Ducking!
        const sens = ev.ctrlKey ? 0.08 : 0.22;
        const duckDb = Number(clamp(-dyPx * sens, -24, 6).toFixed(1));
        const rIn = Math.max(0, this.app.rangeInMs - item.start_ms);
        const rOut = Math.min(item.end_ms - item.start_ms, this.app.rangeOutMs - item.start_ms);
        const ramp = Math.min(180, Math.round((rOut - rIn) * 0.2));
        const kept = d.origVolPoints.filter((p) => p.time_ms < rIn - ramp || p.time_ms > rOut + ramp);
        kept.push(
          { time_ms: Math.max(0, rIn - ramp), value: 0, curve: "smooth" },
          { time_ms: rIn + ramp, value: duckDb, curve: "linear" },
          { time_ms: Math.max(rIn + ramp + 10, rOut - ramp), value: duckDb, curve: "smooth" },
          { time_ms: Math.min(item.end_ms - item.start_ms, rOut + ramp), value: 0, curve: "smooth" }
        );
        kept.sort((a, b) => a.time_ms - b.time_ms);
        item.volume_points = kept;
        this.app.showVolumeEnv = true;
        this.showHud(ev.clientX, ev.clientY, `Range Duck (4-KF): ${duckDb >= 0 ? "+" : ""}${duckDb.toFixed(1)} dB`);
      } else if (d.mode === "opacity") {
        const sens = ev.ctrlKey ? 0.003 : 0.01;
        const nextOp = Number(clamp(d.origOpacity - dyPx * sens, 0, 1).toFixed(2));
        item.opacity = nextOp;
        // Adjust all selected visual clips together (Section 9B)
        for (const cid of this.app.selectedClipIds) {
          const other = this.activeProjectView().clips.find((c) => c.id === cid);
          if (other && other.id !== item.id && other.kind !== "audio") other.opacity = nextOp;
        }
        this.showHud(ev.clientX, ev.clientY, `Opacity: ${Math.round(nextOp * 100)}%`);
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
      el.style.width = `${Math.max(8, x1 - x0)}px`;
      this.app.preview.renderStageAt(this.app.playheadMs);
    });

    const end = () => {
      if (this.rangeDrag) {
        this.rangeDrag = null;
        this.hideHud();
        this.renderRangeBand();
        return;
      }
      if (!this.drag || this.drag.item.id !== item.id) return;
      const d = this.drag;
      this.drag = null;
      d.el.classList.remove("dragging");
      document.querySelectorAll(".tl-lane").forEach((l) => l.classList.remove("drop-target"));
      this.snapGuideEl.style.display = "none";
      this.hideHud();
      this.app.preview.clearTrimMonitor();

      if (d.moved) {
        if (d.mode === "move" && d.targetTrackId && d.targetTrackId !== item.track_id && d.moveSet.length === 1) {
          item.track_id = d.targetTrackId;
        }
        // Lock Envelopes to Events (Section 4C): when OFF, counter-shift clip-local envelopes so automation stays fixed in timeline time
        if (d.mode === "move" && this.app.lockEnvelopes === false) {
          const shiftPts = (pts, off) =>
            Array.isArray(pts)
              ? pts.map((p) => ({ ...p, time_ms: Math.round(p.time_ms + off) })).filter((p) => p.time_ms >= 0)
              : pts;
          for (const entry of d.moveSet) {
            if (entry.isSub) continue;
            const movedBy = entry.item.start_ms - entry.origStart;
            if (!movedBy) continue;
            const c = entry.item;
            if (c.volume_points?.length) c.volume_points = shiftPts(c.volume_points, -movedBy);
            if (c.pan_points?.length) c.pan_points = shiftPts(c.pan_points, -movedBy);
            if (c.opacity_points?.length) c.opacity_points = shiftPts(c.opacity_points, -movedBy);
            if (c.velocity_points?.length) c.velocity_points = shiftPts(c.velocity_points, -movedBy);
            if (Array.isArray(c.fx_chain)) {
              for (const fx of c.fx_chain) {
                if (fx?.keyframes?.length) fx.keyframes = shiftPts(fx.keyframes, -movedBy);
              }
            }
          }
        }
        // Track last edit delta for Post-Edit Ripple (F / Ctrl+F / Ctrl+Shift+F) and Auto-Ripple (Ctrl+L)
        const durDelta = (item.end_ms - item.start_ms) - (d.origEnd - d.origStart);
        if ((d.mode === "trim-l" || d.mode === "trim-r" || d.mode.startsWith("stretch")) && durDelta !== 0) {
          this.app.recordRippleCandidate(d.origEnd, durDelta, [item.track_id]);
          if (this.app.autoRipple) {
            this.app.applyLocalRipple(d.origEnd, durDelta, [item.track_id], this.app.rippleScope, item.id);
          }
        }
        const labels = {
          move: d.moveSet.length > 1 ? `Move ${d.moveSet.length} events` : "Move event",
          "trim-l": "Trim event start",
          "trim-r": "Trim event end",
          "stretch-l": "Time-stretch clip",
          "stretch-r": "Time-stretch clip",
          slip: "Slip clip source",
          "sliptrim-l": "Slip-trim start",
          "sliptrim-r": "Slip-trim end",
          "roll-l": "Roll cut",
          "roll-r": "Roll cut",
          slide: "Slide clip",
          "fade-in": "Adjust fade in",
          "fade-out": "Adjust fade out",
          gain: "Adjust event gain",
          "range-duck": "Range audio ducking (4 keyframes)",
          opacity: "Adjust event opacity",
        };
        this.app.commitProject(labels[d.mode] || "Edit event");
      } else {
        this.render();
      }
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  }

  renderRegions() {
    if (!this.regionStrip) return;
    this.regionStrip.innerHTML = "";
    const proj = this.activeProjectView();
    const w = this.widthPx();
    const viewEnd = this.visStartMs + this.visSpanMs;

    for (const reg of proj.regions || []) {
      if (reg.end_ms < this.visStartMs || reg.start_ms > viewEnd) continue;
      const x0 = Math.max(0, this.msToX(reg.start_ms));
      const x1 = Math.min(w, this.msToX(reg.end_ms));
      const rw = Math.max(14, x1 - x0);
      const bar = document.createElement("div");
      bar.className = "tl-region-bar";
      bar.style.left = `${x0}px`;
      bar.style.width = `${rw}px`;
      if (reg.color) {
        bar.style.background = reg.color;
        bar.style.color = inkForBgHex(reg.color);
      }
      bar.textContent = reg.label || "Region";
      bar.setAttribute(
        "data-tip",
        `Region: ${reg.label || "Region"} (${fmtTime(reg.start_ms)} → ${fmtTime(reg.end_ms)})::Click to set Loop In/Out · Double-click to rename · Right-click to queue export or delete`
      );
      bar.addEventListener("pointerdown", (e) => e.stopPropagation());
      bar.addEventListener("click", (e) => {
        e.stopPropagation();
        this.app.loopInMs = reg.start_ms;
        this.app.loopOutMs = reg.end_ms;
        this.app.loopEnabled = true;
        this.app.preview.seek(reg.start_ms);
        this.renderPlayheadAndLoop();
        this.app.updateTransportUI();
      });
      bar.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        const next = window.prompt("Rename region:", reg.label || "Region");
        if (next && next.trim()) {
          reg.label = next.trim();
          this.app.commitProject("Rename region");
        }
      });
      bar.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.app.showRegionContextMenu(e.clientX, e.clientY, reg);
      });
      this.regionStrip.appendChild(bar);
    }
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

    const steps = [100, 250, 500, 1000, 2000, 5000, 10000, 15000, 30000, 60000, 120000, 300000, 600000, 1200000, 1800000];
    let majorMs = steps[steps.length - 1];
    for (const s of steps) {
      if ((s / this.visSpanMs) * r.width >= 90) {
        majorMs = s;
        break;
      }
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
      ctx.moveTo(x, r.height - 8);
      ctx.lineTo(x, r.height);
      ctx.stroke();
      ctx.fillText(fmtShortTime(t, forceHours), x + 4, 29);

      const minor = majorMs / 4;
      for (let k = 1; k < 4; k++) {
        const mx = Math.round(this.msToX(t + minor * k)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(mx, r.height - 5);
        ctx.lineTo(mx, r.height);
        ctx.stroke();
      }
    }

    // Beat ticks on ruler
    const beats = this.collectBeatPoints();
    if (beats.length > 0 && this.visSpanMs <= 180000) {
      ctx.fillStyle = "#FBBF24";
      for (const bm of beats) {
        const bx = this.msToX(bm);
        if (bx < 0 || bx > r.width) continue;
        ctx.fillRect(bx - 0.5, r.height - 4, 1.5, 4);
      }
    }

    const proj = this.activeProjectView();
    for (const m of proj.markers || []) {
      const mx = this.msToX(m.time_ms);
      if (mx < -6 || mx > r.width + 6) continue;
      ctx.fillStyle = m.kind === "beat" ? "#FBBF24" : m.kind === "scene" ? "#60A5FA" : markerCol;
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
      if (!this.loopRulerEl.querySelector(".tl-loop-handle")) {
        const hl = document.createElement("div");
        hl.className = "tl-loop-handle left";
        hl.dataset.loopSide = "in";
        const hr = document.createElement("div");
        hr.className = "tl-loop-handle right";
        hr.dataset.loopSide = "out";
        this.loopRulerEl.append(hl, hr);
      }
    } else {
      this.loopRulerEl.style.display = "none";
      this.loopLanesEl.style.display = "none";
    }
  }

  renderRangeBand() {
    if (!this.rangeBandEl) return;
    const { rangeInMs, rangeOutMs } = this.app;
    if (rangeInMs != null && rangeOutMs != null && rangeOutMs > rangeInMs + 20) {
      const x0 = Math.max(0, this.msToX(rangeInMs));
      const x1 = Math.min(this.widthPx(), this.msToX(rangeOutMs));
      const w = Math.max(0, x1 - x0);
      this.rangeBandEl.hidden = w <= 1;
      this.rangeBandEl.style.left = `${x0}px`;
      this.rangeBandEl.style.width = `${w}px`;
    } else {
      this.rangeBandEl.hidden = true;
    }
  }

  scheduleWaveformFetch() {
    if (!this.showWaveforms) return;
    const asset = this.app.project.assets.find((a) => a.kind === "video" || a.kind === "audio");
    if (!asset) return;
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
    if (wc.width !== w || wc.height !== h) {
      wc.width = w;
      wc.height = h;
    }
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
      const amp = Math.min(r.height * 0.48, (peaks[i] / 255) * (r.height * 0.44) * this.waveZoom);
      const barW = Math.max(1.2, x1 - x0 - 0.6);
      ctx.fillRect(x0, mid - amp, barW, Math.max(1.5, amp * 2));
    }
    ctx.restore();
  }

  wireEvents() {
    let scrubbing = false;
    let rulerSel = null; // VEGAS ruler time/loop selection drag
    let loopEdgeDrag = null; // Resizing left/right handle of loop region

    const scrubTo = (ev) => {
      const r = this.rulerWrap.getBoundingClientRect();
      const ms = this.xToMs(clamp(ev.clientX - r.left, 0, r.width));
      this.app.preview.seek(ms, { scrubAudio: this.app.audioScrubEnabled });
      this.renderPlayheadAndLoop();
      this.app.updateTimecodeUI();
      if (!this.app.tmDrawer.hidden) this.app.refreshMotionViews();
    };

    // Dragging the red Playhead Cap scrubs continuously
    if (this.playheadCapEl) {
      this.playheadCapEl.style.pointerEvents = "auto";
      this.playheadCapEl.style.cursor = "ew-resize";
      this.playheadCapEl.addEventListener("pointerdown", (ev) => {
        if (ev.button !== 0) return;
        ev.stopPropagation();
        scrubbing = true;
        this.playheadCapEl.setPointerCapture(ev.pointerId);
        scrubTo(ev);
      });
      this.playheadCapEl.addEventListener("pointermove", (ev) => {
        if (scrubbing) scrubTo(ev);
      });
      this.playheadCapEl.addEventListener("pointerup", () => { scrubbing = false; });
      this.playheadCapEl.addEventListener("pointercancel", () => { scrubbing = false; });
    }

    // Loop Region ruler bar: drag left/right handles to resize, dblclick to toggle loop, right-click for VEGAS menu
    if (this.loopRulerEl) {
      this.loopRulerEl.addEventListener("pointerdown", (ev) => {
        const side = ev.target.dataset?.loopSide;
        if (side && ev.button === 0) {
          ev.stopPropagation();
          loopEdgeDrag = { side };
          this.loopRulerEl.setPointerCapture(ev.pointerId);
        }
      });
      this.loopRulerEl.addEventListener("pointermove", (ev) => {
        if (!loopEdgeDrag) return;
        const r = this.rulerWrap.getBoundingClientRect();
        const rawMs = this.xToMs(clamp(ev.clientX - r.left, 0, r.width));
        const ms = Math.round(this.snap(rawMs, null).ms);
        let a = this.app.loopInMs ?? 0;
        let b = this.app.loopOutMs ?? 0;
        if (loopEdgeDrag.side === "in") a = ms;
        else b = ms;
        this.app.setTimeSelection(Math.min(a, b), Math.max(a, b));
        const durS = (Math.abs(b - a) / 1000).toFixed(2);
        this.showHud(ev.clientX, ev.clientY, `Loop/Selection: ${fmtTime(Math.min(a, b))} → ${fmtTime(Math.max(a, b))} (${durS}s)`);
      });
      const endLoopEdge = () => {
        if (!loopEdgeDrag) return;
        loopEdgeDrag = null;
        this.hideHud();
      };
      this.loopRulerEl.addEventListener("pointerup", endLoopEdge);
      this.loopRulerEl.addEventListener("pointercancel", endLoopEdge);
      this.loopRulerEl.addEventListener("dblclick", (ev) => {
        ev.stopPropagation();
        this.app.loopEnabled = !this.app.loopEnabled;
        this.app.updateTransportUI();
        this.app.setStatus(`Loop Playback: ${this.app.loopEnabled ? "On" : "Off"}`);
      });
      this.loopRulerEl.addEventListener("contextmenu", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.app.showTimeSelectionContextMenu(ev.clientX, ev.clientY);
      });
    }

    // Time Ruler: Click = seek playhead; Drag horizontally (>= 6px) = VEGAS Time Selection / Loop Region; Alt+Drag = scrub
    this.rulerWrap.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      if (ev.target.closest?.(".tl-region-bar") || ev.target.dataset?.loopSide) return;
      this.rulerWrap.setPointerCapture(ev.pointerId);
      if (ev.altKey) {
        scrubbing = true;
        scrubTo(ev);
        return;
      }
      const r = this.rulerWrap.getBoundingClientRect();
      const startX = clamp(ev.clientX - r.left, 0, r.width);
      const anchorMs = Math.round(this.snap(this.xToMs(startX), null).ms);
      rulerSel = { startX, anchorMs, moved: false };
      this.app.preview.seek(anchorMs, { scrubAudio: this.app.audioScrubEnabled });
      this.renderPlayheadAndLoop();
      this.app.updateTimecodeUI();
      if (!this.app.tmDrawer.hidden) this.app.refreshMotionViews();
    });
    this.rulerWrap.addEventListener("pointermove", (ev) => {
      if (scrubbing) {
        scrubTo(ev);
        return;
      }
      if (!rulerSel) return;
      const r = this.rulerWrap.getBoundingClientRect();
      const curX = clamp(ev.clientX - r.left, 0, r.width);
      if (!rulerSel.moved && Math.abs(curX - rulerSel.startX) < 6) return;
      rulerSel.moved = true;
      const curMs = Math.round(this.snap(this.xToMs(curX), null).ms);
      const lo = Math.min(rulerSel.anchorMs, curMs);
      const hi = Math.max(rulerSel.anchorMs, curMs);
      this.app.setTimeSelection(lo, hi);
      const durS = ((hi - lo) / 1000).toFixed(2);
      this.showHud(ev.clientX, ev.clientY, `Selection: ${fmtTime(lo)} → ${fmtTime(hi)} (${durS}s) · Q Loop · S Split Both Sides`);
    });
    const endRuler = () => {
      scrubbing = false;
      if (rulerSel) {
        if (rulerSel.moved && this.app.loopInMs != null && this.app.loopOutMs != null && this.app.loopOutMs - this.app.loopInMs >= 80) {
          this.app.setStatus(`Time selection: ${fmtTime(this.app.loopInMs)} → ${fmtTime(this.app.loopOutMs)} — press Q to loop or S to split both sides`);
        }
        rulerSel = null;
        this.hideHud();
      }
    };
    this.rulerWrap.addEventListener("pointerup", endRuler);
    this.rulerWrap.addEventListener("pointercancel", endRuler);

    // Marquee drag, Range drag & Hover Skimming on lanesWrap
    let lastSkimTs = 0;
    this.lanesWrap.addEventListener("pointermove", (ev) => {
      const lanesRect = this.lanesWrap.getBoundingClientRect();

      if (this.rangeDrag) {
        const r = this.viewport.getBoundingClientRect();
        const curMs = this.xToMs(clamp(ev.clientX - r.left, 0, r.width));
        const lo = Math.round(Math.min(this.rangeDrag.anchorMs, curMs));
        const hi = Math.round(Math.max(this.rangeDrag.anchorMs, curMs));
        this.app.setTimeSelection(lo, hi);
        this.showHud(ev.clientX, ev.clientY, `Selection: ${fmtTime(lo)} → ${fmtTime(hi)} · Q Loop · S Split Both Sides`);
        return;
      }

      if (this.marquee) {
        this.marquee.curX = ev.clientX - lanesRect.left;
        this.marquee.curY = ev.clientY - lanesRect.top + this.lanesWrap.scrollTop;
        if (Math.hypot(this.marquee.curX - this.marquee.startX, this.marquee.curY - this.marquee.startY) > 5) {
          this.marquee.moved = true;
          const lx = Math.min(this.marquee.startX, this.marquee.curX);
          const ly = Math.min(this.marquee.startY, this.marquee.curY);
          const mw = Math.abs(this.marquee.curX - this.marquee.startX);
          const mh = Math.abs(this.marquee.curY - this.marquee.startY);
          this.marqueeEl.hidden = false;
          this.marqueeEl.style.left = `${lx}px`;
          this.marqueeEl.style.top = `${ly}px`;
          this.marqueeEl.style.width = `${mw}px`;
          this.marqueeEl.style.height = `${mh}px`;
        }
        return;
      }

      // Hover Skimming (without moving parked playhead!)
      if (this.app.skimEnabled && !this.drag && !this.app.playing) {
        const r = this.viewport.getBoundingClientRect();
        const px = clamp(ev.clientX - r.left, 0, r.width);
        const ms = this.xToMs(px);
        this.app.skimmerMs = ms;
        if (this.skimmerEl) {
          this.skimmerEl.hidden = false;
          this.skimmerEl.style.left = `${px}px`;
        }
        if (this.skimmerCapEl) {
          this.skimmerCapEl.hidden = false;
          this.skimmerCapEl.style.left = `${px}px`;
        }
        const now = performance.now();
        if (now - lastSkimTs > 36) {
          lastSkimTs = now;
          this.app.preview.skimTo(ms, this.app.audioScrubEnabled);
        }
      }
    });

    this.lanesWrap.addEventListener("pointerleave", () => {
      if (this.app.skimmerMs != null) {
        this.app.skimmerMs = null;
        if (this.skimmerEl) this.skimmerEl.hidden = true;
        if (this.skimmerCapEl) this.skimmerCapEl.hidden = true;
        this.app.preview.renderStageAt(this.app.playheadMs);
      }
    });

    const endLanesPointer = () => {
      if (this.rangeDrag) {
        this.rangeDrag = null;
        this.hideHud();
        this.renderRangeBand();
      }
      if (!this.marquee) return;
      const m = this.marquee;
      this.marquee = null;
      this.marqueeEl.hidden = true;

      if (!m.moved) {
        this.app.preview.seek(m.clickMs);
        this.app.clearSelection();
        this.app.activeTrackId = m.trackId;
        this.app.renderAll();
        return;
      }

      // Compute intersecting events inside marquee box
      const x0 = Math.min(m.startX, m.curX);
      const x1 = Math.max(m.startX, m.curX);
      const y0 = Math.min(m.startY, m.curY);
      const y1 = Math.max(m.startY, m.curY);
      const lanesRect = this.lanesWrap.getBoundingClientRect();

      if (!m.shift) this.app.clearSelection();
      this.lanesInner.querySelectorAll(".tl-event").forEach((node) => {
        const nr = node.getBoundingClientRect();
        const ex0 = nr.left - lanesRect.left;
        const ex1 = nr.right - lanesRect.left;
        const ey0 = nr.top - lanesRect.top + this.lanesWrap.scrollTop;
        const ey1 = nr.bottom - lanesRect.top + this.lanesWrap.scrollTop;
        const hits = ex1 >= x0 && ex0 <= x1 && ey1 >= y0 && ey0 <= y1;
        if (hits) {
          const id = node.dataset.eventId;
          if (node.dataset.isSub === "1") {
            this.app.selectedSubIds.add(id);
            this.app.selectedSubId = id;
          } else {
            this.app.selectedClipIds.add(id);
            this.app.selectedClipId = id;
          }
        }
      });
      this.app.renderAll();
    };
    this.lanesWrap.addEventListener("pointerup", endLanesPointer);
    this.lanesWrap.addEventListener("pointercancel", endLanesPointer);

    // Wheel: Ctrl+Wheel or Ruler-Wheel zooms horizontally; plain vertical wheel scrolls tracks naturally!
    this.viewport.addEventListener(
      "wheel",
      (ev) => {
        const overRuler = ev.target.closest?.("#tl-ruler-wrap");
        if (ev.ctrlKey || overRuler) {
          ev.preventDefault();
          const r = this.viewport.getBoundingClientRect();
          const frac = clamp((ev.clientX - r.left) / Math.max(1, r.width), 0, 1);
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
    this.headerList.addEventListener(
      "wheel",
      (ev) => {
        if (Math.abs(ev.deltaY) > 0) {
          this.lanesWrap.scrollTop += ev.deltaY;
          this.headerList.scrollTop = this.lanesWrap.scrollTop;
        }
      },
      { passive: true }
    );

    this.scrollbar.addEventListener("pointerdown", (ev) => {
      if (ev.target === this.scrollThumb) return;
      const r = this.scrollbar.getBoundingClientRect();
      const frac = clamp((ev.clientX - r.left) / Math.max(1, r.width), 0, 1);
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

export { FADE_CURVES };
