// ClippaClippa v2 — VOD Triage, Organization, Batch Workflows, Multicam, Recovery & Workspaces
// Zero-dependency browser ES module aligned with Clippa v2 JSON schema & REST endpoints (#8).

import { api, fmtTime, fmtShortTime } from "./api.js";
import { SVG_POPOUT, SVG_DOCK } from "./popout.js";

/* --------------------------------------------------------------------------
   SVG Icons (crisp 2px stroke set — zero Unicode/emoji glyphs)
   -------------------------------------------------------------------------- */
const ICONS = {
  play: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5l13 7-13 7z"/></svg>',
  pause: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
  close: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>',
  star: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
  reject: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><line x1="5.6" y1="5.6" x2="18.4" y2="18.4"/></svg>',
  scissors: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/></svg>',
  search: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>',
  film: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><line x1="7" y1="4" x2="7" y2="20"/><line x1="17" y1="4" x2="17" y2="20"/><line x1="2" y1="12" x2="22" y2="12"/></svg>',
  music: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
  layers: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>',
  grid: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>',
  history: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></svg>',
  plus: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  trash: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/></svg>',
  swap: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>',
  check: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>',
};

/* --------------------------------------------------------------------------
   Shared HTTP, Project Normalization & DOM Helpers
   -------------------------------------------------------------------------- */
async function reqVodJson(url, opts = {}) {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    ...opts,
  });
  if (!res.ok) {
    const err = await res.text().catch(() => res.statusText);
    throw new Error(err || `HTTP ${res.status}`);
  }
  return res.json();
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k === "html") node.innerHTML = v;
    else if (k.startsWith("on") && typeof v === "function") {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (v !== false && v != null) {
      node.setAttribute(k, v === true ? "" : String(v));
    }
  }
  for (const ch of children) {
    if (ch == null) continue;
    node.appendChild(typeof ch === "string" ? document.createTextNode(ch) : ch);
  }
  return node;
}

function uid(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function parseTimecodeInput(raw) {
  const s = String(raw || "").trim().replace(",", ".");
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(parseFloat(s) * 1000);
  const parts = s.split(":").map(Number);
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) return Math.round((parts[0] * 60 + parts[1]) * 1000);
  if (parts.length === 3) return Math.round((parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000);
  return null;
}

export function ensureProjectVodFields(project) {
  if (!project) return project;
  if (!Array.isArray(project.assets)) project.assets = [];
  if (!Array.isArray(project.tracks)) project.tracks = [];
  if (!Array.isArray(project.clips)) project.clips = [];
  if (!Array.isArray(project.subtitles)) project.subtitles = [];
  if (!Array.isArray(project.markers)) project.markers = [];
  if (!Array.isArray(project.regions)) project.regions = [];
  if (!Array.isArray(project.overlaps)) project.overlaps = [];
  if (!Array.isArray(project.multicam_groups)) project.multicam_groups = [];
  if (!Array.isArray(project.render_presets)) project.render_presets = [];
  if (!Array.isArray(project.export_queue)) project.export_queue = [];
  if (!project.prefs || typeof project.prefs !== "object") {
    project.prefs = {
      auto_crossfade: true,
      auto_ripple: false,
      ripple_scope: "affected_tracks",
      quantize_frames: true,
      cut_to_overlap_ms: 500,
      cut_to_overlap_align: "center",
      spacebar_play_stop: false,
      keymap_profile: "vegas_familiar",
      use_proxies: false,
      ignore_grouping: false,
      lock_envelopes: true,
      focus_role: "",
      disabled_roles: [],
      role_order: [],
      show_audio_lanes: true,
      beat_snap: false,
    };
  }
  for (const a of project.assets) {
    if (!Array.isArray(a.source_ranges)) a.source_ranges = [];
    if (!Array.isArray(a.transcript)) a.transcript = [];
    if (!Array.isArray(a.beats_ms)) a.beats_ms = [];
    if (!Array.isArray(a.visual_tags)) a.visual_tags = [];
  }
  return project;
}

export function getMediaUrl(asset, useProxy = false) {
  if (!asset || !asset.id) return "";
  if (useProxy && asset.proxy_status === "ready" && asset.proxy_path) {
    return `/media/${encodeURIComponent(`${asset.id}_proxy`)}`;
  }
  return `/media/${encodeURIComponent(asset.id)}`;
}

function notifyStatus(app, text, tone = "info") {
  if (app && typeof app.setStatus === "function") app.setStatus(text, tone);
}

async function commitOrSync(app, label) {
  if (app && typeof app.commitProject === "function") {
    await app.commitProject(label);
  }
}

function seekTimeline(app, ms) {
  const clamped = Math.max(0, Math.round(ms || 0));
  if (app?.preview?.seek) app.preview.seek(clamped);
  else if (app) app.playheadMs = clamped;
  if (app?.timeline?.ensurePlayheadVisible) app.timeline.ensurePlayheadVisible();
}

function collectSelectedTargets(app) {
  const proj = app?.project;
  if (!proj) return { clips: [], subs: [] };
  const clipIds = new Set();
  const subIds = new Set();
  if (app.selectedClipIds && typeof app.selectedClipIds[Symbol.iterator] === "function") {
    for (const id of app.selectedClipIds) clipIds.add(id);
  }
  if (app.selectedSubIds && typeof app.selectedSubIds[Symbol.iterator] === "function") {
    for (const id of app.selectedSubIds) subIds.add(id);
  }
  if (app.selectedClipId) clipIds.add(app.selectedClipId);
  if (app.selectedSubId) subIds.add(app.selectedSubId);
  return {
    clips: (proj.clips || []).filter((c) => clipIds.has(c.id)),
    subs: (proj.subtitles || []).filter((s) => subIds.has(s.id)),
  };
}

/* --------------------------------------------------------------------------
   Scoped Studio Styles (pure CSS tokens, >= 12px font floor, zero nested cards)
   -------------------------------------------------------------------------- */
let vodStylesInjected = false;
export function ensureVodStyles() {
  if (vodStylesInjected || typeof document === "undefined") return;
  if (document.getElementById("clippa-vod-styles")) {
    vodStylesInjected = true;
    return;
  }
  const style = document.createElement("style");
  style.id = "clippa-vod-styles";
  style.textContent = `
dialog.vod-dialog {
  width: min(760px, 94vw);
  max-height: 86vh;
}
dialog.vod-dialog.wide {
  width: min(920px, 95vw);
}
.vod-dialog .dlg-body {
  max-height: 70vh;
  gap: 12px;
}
.vod-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.vod-list {
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-panel);
  overflow-y: auto;
  max-height: 300px;
}
.vod-list-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 12px;
  border-bottom: 1px solid var(--border);
  font-size: 13px;
}
.vod-list-item:last-child {
  border-bottom: none;
}
.vod-list-item.clickable {
  cursor: pointer;
}
.vod-list-item.clickable:hover {
  background: var(--bg-elevated);
}
.vod-list-item.selected {
  background: var(--bg-selected);
}
.vod-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 4px;
  border: 1px solid var(--border);
  background: var(--bg-control);
  color: var(--text-sec);
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
}
.vod-pill.ok {
  border-color: var(--ok);
  color: var(--ok);
}
.vod-pill.warn {
  border-color: var(--warn);
  color: var(--warn);
}
.vod-pill.danger {
  border-color: var(--accent);
  color: var(--accent);
}
.vod-impact-bar {
  padding: 8px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  color: var(--text-sec);
  font-size: 12.5px;
  line-height: 1.4;
}
.vod-trimmer {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--bg-panel);
  color: var(--text);
}
.vod-trimmer-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--border);
  background: var(--bg-elevated);
  flex-wrap: wrap;
}
.vod-trimmer-video-wrap {
  position: relative;
  flex: 1 1 180px;
  min-height: 150px;
  background: var(--bg-monitor);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
.vod-trimmer-video {
  max-width: 100%;
  max-height: 100%;
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.vod-trimmer-wave-wrap {
  position: relative;
  height: 68px;
  background: var(--bg-well);
  border-top: 1px solid var(--border);
  border-bottom: 1px solid var(--border);
  cursor: ew-resize;
  overflow: hidden;
}
.vod-trimmer-wave-canvas {
  display: block;
  width: 100%;
  height: 100%;
}
.vod-trimmer-ranges {
  max-height: 138px;
  overflow-y: auto;
  border-top: 1px solid var(--border);
}
.vod-mc-grid {
  display: grid;
  gap: 8px;
  padding: 10px;
  background: var(--bg-well);
  flex: 1 1 auto;
  min-height: 220px;
}
.vod-mc-tile {
  position: relative;
  border: 2px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-monitor);
  overflow: hidden;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 120px;
}
.vod-mc-tile:hover {
  border-color: var(--border-strong);
}
.vod-mc-tile.active {
  border-color: var(--brand);
}
.vod-mc-tile video {
  width: 100%;
  height: 100%;
  object-fit: contain;
  pointer-events: none;
}
.vod-mc-badge {
  position: absolute;
  top: 8px;
  left: 8px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px;
  border-radius: 4px;
  background: rgba(11, 11, 13, 0.86);
  color: #F5F5F7;
  font-size: 12px;
  font-weight: 600;
}
.vod-mc-live {
  padding: 2px 6px;
  border-radius: 3px;
  background: var(--accent);
  color: #FFFFFF;
  font-size: 12px;
  font-weight: 700;
}
.vod-scene-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(156px, 1fr));
  gap: 8px;
  max-height: 310px;
  overflow-y: auto;
  padding: 4px;
}
.vod-scene-tile {
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.vod-scene-tile.checked {
  border-color: var(--border-focus);
}
.vod-scene-thumb {
  width: 100%;
  aspect-ratio: 16 / 9;
  background: var(--bg-monitor);
  display: block;
  object-fit: cover;
}
.vod-scene-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 8px;
  font-size: 12px;
}
.vod-mark {
  background: var(--brand-soft);
  color: var(--text);
  border-radius: 3px;
  padding: 0 3px;
  font-weight: 600;
}
.vod-color-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  flex-shrink: 0;
}
.vod-index-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
  height: 100%;
  min-height: 0;
}
.vod-index-list {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-panel);
}
.vod-check-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.vod-check-item {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 9px 11px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  cursor: pointer;
  font-size: 13px;
}
.vod-check-item:hover {
  border-color: var(--border-strong);
}
.vod-check-item input[type="checkbox"] {
  margin-top: 2px;
  accent-color: var(--brand);
}
.vod-check-sub {
  font-size: 12px;
  color: var(--text-dim);
  margin-top: 2px;
}
.vod-beat-strip {
  width: 100%;
  height: 48px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-well);
  display: block;
}
`;
  document.head.appendChild(style);
  vodStylesInjected = true;
}

/* ==========================================================================
   1. SOURCE / TRIMMER MONITOR (SourceTrimmerPanel)
   ========================================================================== */
export class SourceTrimmerPanel {
  constructor(app, containerEl = null) {
    this.app = app;
    this.container = null;
    this.assetId = null;
    this.playheadMs = 0;
    this.durationMs = 0;
    this.sourceInMs = null;
    this.sourceOutMs = null;
    this.playing = false;
    this.shuttleRate = 0; // -4, -2, -1, 0, 1, 2, 4
    this.reversedSubclip = false;
    this.streamMode = "both"; // "both" | "video_only" | "audio_only"
    this.rangeFilter = "all"; // "all" | "favorite" | "subclip" | "reject"

    this.visStartMs = 0;
    this.visSpanMs = 60000;
    this.wavePeaks = [];
    this.waveAbort = null;
    this.waveKey = "";
    this._rafId = 0;
    this._lastTs = 0;
    this._focused = false;
    this._videoEl = null;
    this._waveCanvas = null;
    this._tcEl = null;
    this._rangeInfoEl = null;
    this._impactEl = null;
    this._rangesListEl = null;
    this._playBtn = null;
    this._shuttleLbl = null;
    this._assetSelect = null;

    if (containerEl) this.mount(containerEl);
  }

  getAsset() {
    const assets = this.app?.project?.assets || [];
    if (this.assetId) {
      const found = assets.find((a) => a.id === this.assetId);
      if (found) return found;
    }
    return assets.find((a) => a.kind === "video") || assets.find((a) => a.kind === "audio") || assets[0] || null;
  }

  hasFocus() {
    if (!this.container) return false;
    const ownerDoc = this.container.ownerDocument || document;
    const ae = ownerDoc ? ownerDoc.activeElement : null;
    return this._focused || Boolean(ae && this.container.contains(ae));
  }

  updatePopoutButton() {
    if (!this._popoutBtn) return;
    const popped = Boolean(this.app?.popouts?.isPoppedOut("source"));
    this._popoutBtn.innerHTML = popped ? SVG_DOCK : SVG_POPOUT;
    this._popoutBtn.classList.toggle("active", popped);
    this._popoutBtn.setAttribute("aria-label", popped ? "Dock Source Trimmer back into main window" : "Pop out Source Trimmer into separate window");
    this._popoutBtn.setAttribute(
      "data-tip",
      popped
        ? "Dock Source Trimmer::Return Source Trimmer back inside the main Studio window"
        : "Pop Out Source Trimmer::Detach Source Trimmer into a separate floating window (Sony Vegas style)"
    );
  }

  mount(containerEl) {
    ensureVodStyles();
    this.unmount();
    this.container = containerEl;
    if (!this.container) return;
    this.container.tabIndex = -1;
    this._onFocusIn = () => { this._focused = true; };
    this._onFocusOut = () => { this._focused = false; };
    this.container.addEventListener("focusin", this._onFocusIn);
    this.container.addEventListener("focusout", this._onFocusOut);
    this.buildDom();
    const initial = this.getAsset();
    if (initial) this.loadAsset(initial.id);
    else this.render();
    this._startLoop();
  }

  unmount() {
    if (this._rafId) cancelAnimationFrame(this._rafId);
    this._rafId = 0;
    if (this._videoEl) {
      this._videoEl.pause();
      this._videoEl.removeAttribute("src");
      this._videoEl.load();
    }
    if (this.waveAbort) this.waveAbort.abort();
    if (this.container && this._onFocusIn) {
      this.container.removeEventListener("focusin", this._onFocusIn);
      this.container.removeEventListener("focusout", this._onFocusOut);
    }
    this.container = null;
  }

  destroy() {
    this.unmount();
  }

  buildDom() {
    if (!this.container) return;
    this.container.innerHTML = "";
    const root = el("div", { class: "vod-trimmer", role: "region", "aria-label": "Source Trimmer Monitor" });

    // Top bar: Asset picker + stream mode + reversed toggle
    this._assetSelect = el("select", {
      class: "select-input",
      style: "max-width:210px;height:28px;padding:0 8px",
      "aria-label": "Source media asset",
      "data-tip": "Source Asset::Choose a VOD, clip, or audio file to review independently of the timeline",
      onChange: (e) => this.loadAsset(e.target.value),
    });

    const mkStreamBtn = (mode, label, tip) =>
      el("button", {
        class: "btn compact" + (this.streamMode === mode ? " active" : ""),
        text: label,
        "data-stream-mode": mode,
        "data-tip": tip,
        onClick: () => {
          this.streamMode = mode;
          this.updateToolbarStates();
        },
      });

    const revBtn = el("button", {
      class: "btn compact",
      text: "Rev",
      "data-rev-toggle": "1",
      "data-tip": "Reversed Subclip::Create subclips or insert edits that play in reverse",
      onClick: () => {
        this.reversedSubclip = !this.reversedSubclip;
        this.updateToolbarStates();
      },
    });

    const popped = Boolean(this.app?.popouts?.isPoppedOut("source"));
    this._popoutBtn = el("button", {
      class: "btn ghost compact icon-only" + (popped ? " active" : ""),
      html: popped ? SVG_DOCK : SVG_POPOUT,
      "aria-label": popped ? "Dock Source Trimmer back into main window" : "Pop out Source Trimmer into separate window",
      "data-tip": popped
        ? "Dock Source Trimmer::Return Source Trimmer back inside the main Studio window"
        : "Pop Out Source Trimmer::Detach Source Trimmer into a separate floating window (Sony Vegas style)",
      onClick: () => this.app?.popouts?.togglePopOut("source"),
    });

    const topBar = el("div", { class: "vod-trimmer-bar" }, [
      el("span", { class: "panel-title", text: "Source" }),
      this._assetSelect,
      mkStreamBtn("both", "A+V", "Video + Audio::Insert both video and audio from the source selection"),
      mkStreamBtn("video_only", "V Only", "Video Only::Insert video stream without embedded audio"),
      mkStreamBtn("audio_only", "A Only", "Audio Only::Insert audio stream onto an audio lane"),
      revBtn,
      el("span", { style: "flex:1" }),
      this._popoutBtn,
    ]);

    // Independent video element
    this._videoEl = el("video", {
      class: "vod-trimmer-video",
      playsinline: true,
      preload: "auto",
      crossorigin: "anonymous",
    });
    this._videoEl.addEventListener("loadedmetadata", () => {
      if (Number.isFinite(this._videoEl.duration) && this._videoEl.duration > 0) {
        const ms = Math.round(this._videoEl.duration * 1000);
        if (ms > 0) {
          this.durationMs = ms;
          if (this.visSpanMs <= 0 || this.visSpanMs > ms) this.visSpanMs = ms;
          this.renderWaveform();
          this.updateReadouts();
        }
      }
    });
    this._videoEl.addEventListener("ended", () => {
      this.setPlaying(false);
    });
    this._videoEl.addEventListener("error", () => {
      const a = this.getAsset();
      if (a && this._videoEl.src.includes("_proxy")) {
        this._videoEl.src = getMediaUrl(a, false);
        this._videoEl.load();
      }
    });

    const videoWrap = el("div", { class: "vod-trimmer-video-wrap" }, [this._videoEl]);

    // Zoomable source waveform canvas
    this._waveCanvas = el("canvas", {
      class: "vod-trimmer-wave-canvas",
      "aria-label": "Source audio waveform and range selector",
      "data-tip": "Source Waveform::Click or drag to scrub source playhead; scroll wheel to zoom waveform",
    });
    const waveWrap = el("div", { class: "vod-trimmer-wave-wrap" }, [this._waveCanvas]);
    this._wireWaveformInteraction(waveWrap);

    // Transport + I/O + Tagging bar
    this._playBtn = el("button", {
      class: "btn compact primary",
      html: `${ICONS.play}<span>Play</span>`,
      "data-tip": "Source Play / Pause|Space|Play or pause inside the Source Monitor",
      onClick: () => this.setPlaying(!this.playing),
    });
    this._shuttleLbl = el("span", { class: "vod-pill mono", text: "0×" });
    this._tcEl = el("button", {
      class: "timecode-btn",
      text: "00:00.000",
      "data-tip": "Source Timecode::Click to type a source timestamp to jump to",
      onClick: () => {
        const raw = window.prompt("Jump Source Monitor to timecode (mm:ss.ms or seconds):", fmtTime(this.playheadMs));
        const ms = parseTimecodeInput(raw);
        if (ms != null) this.seek(ms);
      },
    });
    this._rangeInfoEl = el("span", { class: "panel-meta mono", text: "I/O: Full Asset" });

    const transportBar = el("div", { class: "vod-trimmer-bar" }, [
      el("button", {
        class: "btn compact mono",
        text: "J",
        "data-tip": "Shuttle Reverse|J|Reverse shuttle in Source Monitor (-1×, -2×, -4×)",
        onClick: () => this.shuttle(-1),
      }),
      el("button", {
        class: "btn compact mono",
        text: "K",
        "data-tip": "Shuttle Pause|K|Pause Source Monitor immediately",
        onClick: () => this.shuttle(0),
      }),
      this._playBtn,
      el("button", {
        class: "btn compact mono",
        text: "L",
        "data-tip": "Shuttle Forward|L|Forward shuttle in Source Monitor (1×, 2×, 4×)",
        onClick: () => this.shuttle(1),
      }),
      this._shuttleLbl,
      this._tcEl,
      el("button", {
        class: "btn compact",
        text: "In (I)",
        "data-tip": "Source In Point|I|Set source-relative In point at current Source playhead",
        onClick: () => this.setIn(),
      }),
      el("button", {
        class: "btn compact",
        text: "Out (O)",
        "data-tip": "Source Out Point|O|Set source-relative Out point at current Source playhead",
        onClick: () => this.setOut(),
      }),
      el("button", {
        class: "btn compact ghost",
        text: "Clear I/O",
        "data-tip": "Clear Source I/O::Reset selection to full asset",
        onClick: () => this.clearInOut(),
      }),
      this._rangeInfoEl,
      el("span", { style: "flex:1" }),
      el("button", {
        class: "btn compact",
        text: "Zoom +",
        "data-tip": "Zoom In Source Waveform::Inspect fine audio transients",
        onClick: () => this.zoomWaveform(1.8),
      }),
      el("button", {
        class: "btn compact",
        text: "Fit",
        "data-tip": "Fit Source Waveform::Show full source duration",
        onClick: () => this.fitWaveform(),
      }),
    ]);

    // Tagging + Timeline 3-Point Insert bar (with ripple impact preview!)
    const tagAndInsertBar = el("div", { class: "vod-trimmer-bar" }, [
      el("button", {
        class: "btn compact",
        html: `${ICONS.star}<span>Favorite (F)</span>`,
        "data-tip": "Mark Favorite Range|F|Save active source I/O range as a Favorite on this MediaAsset",
        onClick: () => this.markRange("favorite"),
      }),
      el("button", {
        class: "btn compact",
        html: `${ICONS.reject}<span>Reject</span>`,
        "data-tip": "Mark Reject Range::Tag active source I/O range as Reject / dead air",
        onClick: () => this.markRange("reject"),
      }),
      el("button", {
        class: "btn compact",
        html: `${ICONS.plus}<span>Subclip</span>`,
        "data-tip": "Create Subclip|Ctrl+B|Save active source I/O range as a reusable named subclip (supports reversed & A/V-only)",
        onClick: () => {
          const name = window.prompt("Subclip name:", `Subclip ${((this.getAsset()?.source_ranges?.length || 0) + 1)}`);
          if (name !== null) this.markRange("subclip", { label: name.trim() || "Subclip" });
        },
      }),
      el("span", { class: "bar-sep" }),
      this._makeInsertBtn("append", "Append", "Append to End::Add source range at the end of the timeline (No ripple)"),
      this._makeInsertBtn("insert", "Insert", "Insert & Ripple::Insert source range at timeline playhead and ripple downstream clips right"),
      this._makeInsertBtn("overwrite", "Overwrite", "Overwrite at Playhead::Replace active track span starting at playhead (No ripple)"),
      this._makeInsertBtn("connect", "Connect Above", "Connect Above::Place connected overlay/audio clip anchored to primary clip at playhead (No ripple)"),
    ]);

    this._impactEl = el("div", { class: "vod-impact-bar", role: "status" });

    // Source ranges list
    this._rangesListEl = el("div", { class: "vod-trimmer-ranges" });

    root.append(topBar, videoWrap, waveWrap, transportBar, tagAndInsertBar, this._impactEl, this._rangesListEl);
    this.container.appendChild(root);
    this.updateToolbarStates();
    this.updateImpactPreview("append");
  }

  _makeInsertBtn(mode, label, tip) {
    return el("button", {
      class: mode === "append" ? "btn compact primary" : "btn compact",
      text: label,
      "data-tip": tip,
      onPointerenter: () => this.updateImpactPreview(mode),
      onFocus: () => this.updateImpactPreview(mode),
      onClick: () => this.insertToTimeline(mode),
    });
  }

  _wireWaveformInteraction(waveWrap) {
    let dragging = false;
    const scrub = (ev) => {
      const rect = waveWrap.getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
      this.seek(this.visStartMs + frac * this.visSpanMs);
    };
    waveWrap.addEventListener("pointerdown", (ev) => {
      waveWrap.setPointerCapture(ev.pointerId);
      dragging = true;
      scrub(ev);
    });
    waveWrap.addEventListener("pointermove", (ev) => {
      if (dragging) scrub(ev);
    });
    const end = () => { dragging = false; };
    waveWrap.addEventListener("pointerup", end);
    waveWrap.addEventListener("pointercancel", end);
    waveWrap.addEventListener(
      "wheel",
      (ev) => {
        ev.preventDefault();
        const factor = ev.deltaY < 0 ? 1.35 : 1 / 1.35;
        const rect = waveWrap.getBoundingClientRect();
        const frac = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
        this.zoomWaveform(factor, frac);
      },
      { passive: false }
    );
  }

  loadAsset(assetId, opts = {}) {
    ensureProjectVodFields(this.app?.project);
    const asset = (this.app?.project?.assets || []).find((a) => a.id === assetId);
    if (!asset) {
      this.assetId = null;
      this.render();
      return;
    }
    this.assetId = asset.id;
    this.durationMs = Math.max(1000, asset.duration_ms || 60000);
    this.visStartMs = 0;
    this.visSpanMs = this.durationMs;
    this.sourceInMs = opts.inMs ?? null;
    this.sourceOutMs = opts.outMs ?? null;
    this.playheadMs = Math.max(0, Math.min(this.durationMs, opts.seekMs ?? opts.inMs ?? 0));
    this.setPlaying(false);

    if (this._videoEl) {
      const useProxy = Boolean(this.app?.project?.prefs?.use_proxies);
      const url = getMediaUrl(asset, useProxy);
      if (this._videoEl.dataset.loadedUrl !== url) {
        this._videoEl.dataset.loadedUrl = url;
        this._videoEl.src = url;
        this._videoEl.load();
      }
      if (this._videoEl.readyState >= 1) {
        this._videoEl.currentTime = this.playheadMs / 1000;
      }
    }
    this.fetchSourceWaveform();
    this.render();
  }

  seek(ms) {
    const dur = Math.max(1000, this.durationMs || 60000);
    this.playheadMs = Math.max(0, Math.min(dur, Math.round(ms || 0)));
    if (this._videoEl && this._videoEl.readyState >= 1) {
      this._videoEl.currentTime = this.playheadMs / 1000;
    }
    if (this.playheadMs < this.visStartMs || this.playheadMs > this.visStartMs + this.visSpanMs) {
      this.visStartMs = Math.max(0, Math.min(dur - this.visSpanMs, this.playheadMs - this.visSpanMs * 0.25));
      this.fetchSourceWaveform();
    }
    this.updateReadouts();
    this.renderWaveform();
  }

  setPlaying(play) {
    this.playing = Boolean(play);
    if (!this.playing) {
      this.shuttleRate = 0;
      if (this._videoEl) this._videoEl.pause();
    } else {
      if (this.shuttleRate === 0) this.shuttleRate = 1;
      if (this._videoEl && this.shuttleRate > 0) {
        this._videoEl.playbackRate = Math.min(4, Math.max(0.25, this.shuttleRate));
        this._videoEl.play().catch(() => {});
      }
    }
    this.updateToolbarStates();
  }

  shuttle(dir) {
    if (dir === 0) {
      this.setPlaying(false);
      return;
    }
    if (dir > 0) {
      const steps = [1, 2, 4];
      const idx = steps.indexOf(this.shuttleRate);
      this.shuttleRate = idx >= 0 ? steps[Math.min(steps.length - 1, idx + 1)] : 1;
      this.playing = true;
      if (this._videoEl) {
        this._videoEl.playbackRate = this.shuttleRate;
        this._videoEl.play().catch(() => {});
      }
    } else {
      const steps = [-1, -2, -4];
      const idx = steps.indexOf(this.shuttleRate);
      this.shuttleRate = idx >= 0 ? steps[Math.min(steps.length - 1, idx + 1)] : -1;
      this.playing = true;
      if (this._videoEl) this._videoEl.pause(); // stepped cleanly in rAF for smooth reverse
    }
    this.updateToolbarStates();
  }

  setIn(ms = this.playheadMs) {
    this.sourceInMs = Math.max(0, Math.round(ms));
    if (this.sourceOutMs != null && this.sourceOutMs <= this.sourceInMs) {
      this.sourceOutMs = Math.min(this.durationMs, this.sourceInMs + 2000);
    }
    this.updateReadouts();
    this.renderWaveform();
    this.updateImpactPreview("insert");
  }

  setOut(ms = this.playheadMs) {
    this.sourceOutMs = Math.max(0, Math.round(ms));
    if (this.sourceInMs != null && this.sourceOutMs <= this.sourceInMs) {
      this.sourceInMs = Math.max(0, this.sourceOutMs - 2000);
    }
    this.updateReadouts();
    this.renderWaveform();
    this.updateImpactPreview("insert");
  }

  clearInOut() {
    this.sourceInMs = null;
    this.sourceOutMs = null;
    this.updateReadouts();
    this.renderWaveform();
    this.updateImpactPreview("append");
  }

  getActiveSourceRange() {
    const asset = this.getAsset();
    const dur = Math.max(500, asset?.duration_ms || this.durationMs || 5000);
    const inMs = this.sourceInMs != null ? this.sourceInMs : 0;
    const outMs = this.sourceOutMs != null && this.sourceOutMs > inMs ? this.sourceOutMs : Math.min(dur, inMs + Math.min(dur - inMs, 10000));
    return { inMs: Math.max(0, Math.round(inMs)), outMs: Math.max(inMs + 100, Math.round(outMs)) };
  }

  zoomWaveform(factor, anchorFrac = 0.5) {
    const dur = Math.max(1000, this.durationMs || 60000);
    const anchor = this.visStartMs + this.visSpanMs * anchorFrac;
    this.visSpanMs = Math.max(2000, Math.min(dur, this.visSpanMs / factor));
    this.visStartMs = Math.max(0, Math.min(dur - this.visSpanMs, anchor - this.visSpanMs * anchorFrac));
    this.fetchSourceWaveform();
    this.renderWaveform();
  }

  fitWaveform() {
    this.visStartMs = 0;
    this.visSpanMs = Math.max(1000, this.durationMs || 60000);
    this.fetchSourceWaveform();
    this.renderWaveform();
  }

  async fetchSourceWaveform() {
    const asset = this.getAsset();
    if (!asset || !asset.id) {
      this.wavePeaks = [];
      this.renderWaveform();
      return;
    }
    const start = Math.max(0, Math.round(this.visStartMs));
    const end = Math.max(start + 200, Math.round(this.visStartMs + this.visSpanMs));
    const key = `${asset.id}:${start}:${end}`;
    if (key === this.waveKey) return;
    this.waveKey = key;
    if (this.waveAbort) this.waveAbort.abort();
    this.waveAbort = new AbortController();
    try {
      const resp = await api.waveformWindow(asset.id, start, end, 280, this.waveAbort.signal);
      if (resp?.ok && Array.isArray(resp.peaks)) {
        this.wavePeaks = resp.peaks;
        this.renderWaveform();
      }
    } catch {
      // Aborted or unavailable — draw clean baseline
    }
  }

  async markRange(kind = "favorite", opts = {}) {
    const asset = this.getAsset();
    if (!asset) {
      notifyStatus(this.app, "Load a source video or audio asset first", "err");
      return null;
    }
    ensureProjectVodFields(this.app.project);
    const { inMs, outMs } = this.getActiveSourceRange();
    const colorMap = { favorite: "#34D399", reject: "#EF4444", subclip: "#4D9BFF", review: "#FBBF24" };
    const defaultLabel =
      kind === "favorite"
        ? `Fav ${fmtShortTime(inMs)}`
        : kind === "reject"
        ? `Reject ${fmtShortTime(inMs)}`
        : `Subclip ${(asset.source_ranges.length || 0) + 1}`;

    const range = {
      id: uid("sr"),
      label: opts.label || defaultLabel,
      kind,
      in_ms: inMs,
      out_ms: outMs,
      reversed: Boolean(opts.reversed ?? this.reversedSubclip),
      audio_only: Boolean(opts.audio_only ?? this.streamMode === "audio_only"),
      video_only: Boolean(opts.video_only ?? this.streamMode === "video_only"),
      color: opts.color || colorMap[kind] || "#4D9BFF",
      notes: opts.notes || "",
      tags: Array.isArray(opts.tags) ? opts.tags : [kind],
    };

    try {
      const res = await reqVodJson("/api/source/range", {
        method: "POST",
        body: JSON.stringify({ op: "add", asset_id: asset.id, range }),
      });
      if (res?.ok && res?.state && typeof this.app.applyBackendState === "function") {
        this.app.applyBackendState(res.state);
        this.render();
        return range;
      }
    } catch {
      // Fallback to direct project mutation + sync
    }

    asset.source_ranges.push(range);
    await commitOrSync(this.app, `Mark source ${kind}: ${range.label}`);
    this.render();
    return range;
  }

  async deleteRange(rangeId) {
    const asset = this.getAsset();
    if (!asset) return;
    try {
      const res = await reqVodJson("/api/source/range", {
        method: "POST",
        body: JSON.stringify({ op: "delete", asset_id: asset.id, range_id: rangeId }),
      });
      if (res?.ok && res?.state && typeof this.app.applyBackendState === "function") {
        this.app.applyBackendState(res.state);
        this.render();
        return;
      }
    } catch {
      // Fallback local delete
    }
    asset.source_ranges = (asset.source_ranges || []).filter((r) => r.id !== rangeId);
    await commitOrSync(this.app, "Delete source range");
    this.render();
  }

  updateImpactPreview(mode = "append") {
    if (!this._impactEl) return;
    const asset = this.getAsset();
    if (!asset) {
      this._impactEl.textContent = "Open a video or audio file in Media Bin to review and log source ranges.";
      return;
    }
    const { inMs, outMs } = this.getActiveSourceRange();
    const span = Math.max(100, outMs - inMs);
    const ph = Math.round(this.app?.playheadMs || 0);
    const streamTxt =
      this.streamMode === "audio_only" ? "Audio only" : this.streamMode === "video_only" ? "Video only" : "Video + Audio";
    const revTxt = this.reversedSubclip ? " · Reversed" : "";

    let desc = "";
    if (mode === "append") {
      desc = `Append (${streamTxt}${revTxt}): places ${fmtTime(span)} at the end of the timeline — No ripple impact.`;
    } else if (mode === "insert") {
      desc = `Insert (${streamTxt}${revTxt}): splices ${fmtTime(span)} at ${fmtTime(ph)} and RIPPLES downstream events right by +${(span / 1000).toFixed(2)}s.`;
    } else if (mode === "overwrite") {
      desc = `Overwrite (${streamTxt}${revTxt}): replaces ${fmtTime(ph)} → ${fmtTime(ph + span)} on the target track — No ripple shift.`;
    } else {
      desc = `Connect Above (${streamTxt}${revTxt}): adds a connected overlay/audio clip at ${fmtTime(ph)} anchored to the primary storyline — No ripple.`;
    }
    this._impactEl.textContent = desc;
  }

  async insertToTimeline(mode = "append") {
    const asset = this.getAsset();
    if (!asset) {
      notifyStatus(this.app, "Select a source asset before inserting to timeline", "err");
      return;
    }
    ensureProjectVodFields(this.app.project);
    const { inMs, outMs } = this.getActiveSourceRange();
    const durMs = Math.max(100, outMs - inMs);
    const ph = Math.max(0, Math.round(this.app?.playheadMs || 0));

    const payload = {
      mode,
      asset_id: asset.id,
      in_ms: inMs,
      out_ms: outMs,
      playhead_ms: ph,
      track_id: this.app?.activeTrackId || null,
      video_only: this.streamMode === "video_only",
      audio_only: this.streamMode === "audio_only",
      reversed: this.reversedSubclip,
      label: asset.name || "Clip",
    };

    try {
      const res = await reqVodJson("/api/source/insert", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      if (res?.ok && res?.state && typeof this.app.applyBackendState === "function") {
        this.app.applyBackendState(res.state);
        notifyStatus(this.app, `${mode.toUpperCase()} inserted ${fmtTime(durMs)} from ${asset.name}`, "ok");
        return;
      }
    } catch {
      // Deterministic client-side insertion fallback
    }

    const proj = this.app.project;
    const wantAudio = this.streamMode === "audio_only" || asset.kind === "audio";
    const wantOverlay = mode === "connect" && !wantAudio;

    let track = null;
    if (wantAudio) {
      track = proj.tracks.find((t) => t.kind === "audio");
      if (!track) {
        track = { id: uid("trk_a"), name: "Audio 1", kind: "audio", role: "sfx", visible: true, muted: false, solo: false, locked: false, gain_db: 0 };
        proj.tracks.push(track);
      }
    } else if (wantOverlay) {
      track = proj.tracks.find((t) => t.kind === "overlay");
      if (!track) {
        track = { id: uid("trk_ov"), name: "Overlay 1", kind: "overlay", role: "pip", visible: true, muted: false, solo: false, locked: false, gain_db: 0 };
        proj.tracks.unshift(track);
      }
    } else {
      track = proj.tracks.find((t) => t.kind === "video") || proj.tracks.find((t) => t.kind === "overlay");
      if (!track) {
        track = { id: uid("trk_v"), name: "Video 1", kind: "video", role: "main_video", visible: true, muted: false, solo: false, locked: false, gain_db: 0 };
        proj.tracks.push(track);
      }
    }

    let startMs = ph;
    if (mode === "append") {
      let maxEnd = 0;
      for (const c of proj.clips) {
        if (c.track_id === track.id && c.end_ms > maxEnd) maxEnd = c.end_ms;
      }
      startMs = maxEnd;
    } else if (mode === "insert") {
      // Ripple downstream clips on target track right by durMs (splitting clip under cursor if needed)
      const splitAdded = [];
      for (const c of proj.clips) {
        if (c.track_id !== track.id) continue;
        if (c.start_ms < startMs && c.end_ms > startMs) {
          const right = structuredClone(c);
          right.id = uid("clp");
          const leftDur = startMs - c.start_ms;
          right.source_in_ms = Math.round((c.source_in_ms || 0) + leftDur * (c.speed_rate || 1));
          right.start_ms = startMs + durMs;
          right.end_ms = c.end_ms + durMs;
          c.end_ms = startMs;
          splitAdded.push(right);
        } else if (c.start_ms >= startMs) {
          c.start_ms += durMs;
          c.end_ms += durMs;
        }
      }
      proj.clips.push(...splitAdded);
    } else if (mode === "overwrite") {
      const endMs = startMs + durMs;
      const nextClips = [];
      for (const c of proj.clips) {
        if (c.track_id !== track.id || c.end_ms <= startMs || c.start_ms >= endMs) {
          nextClips.push(c);
          continue;
        }
        if (c.start_ms < startMs && c.end_ms > endMs) {
          const right = structuredClone(c);
          right.id = uid("clp");
          right.source_in_ms = Math.round((c.source_in_ms || 0) + (endMs - c.start_ms) * (c.speed_rate || 1));
          right.start_ms = endMs;
          c.end_ms = startMs;
          nextClips.push(c, right);
        } else if (c.start_ms < startMs) {
          c.end_ms = startMs;
          nextClips.push(c);
        } else if (c.end_ms > endMs) {
          const trimDelta = endMs - c.start_ms;
          c.source_in_ms = Math.round((c.source_in_ms || 0) + trimDelta * (c.speed_rate || 1));
          c.start_ms = endMs;
          nextClips.push(c);
        }
      }
      proj.clips = nextClips;
    }

    let anchorClipId = null;
    let anchorOffsetMs = 0;
    if (mode === "connect") {
      const primary = proj.clips.find(
        (c) => (c.kind === "video" || c.kind === "main_video") && c.start_ms <= startMs && c.end_ms >= startMs
      );
      if (primary) {
        anchorClipId = primary.id;
        anchorOffsetMs = startMs - primary.start_ms;
      }
    }

    const newClip = {
      id: uid("clp"),
      track_id: track.id,
      kind: wantAudio ? "audio" : wantOverlay ? "overlay" : "video",
      label: `${asset.name}${this.reversedSubclip ? " (Rev)" : ""}`,
      asset_id: asset.id,
      start_ms: startMs,
      end_ms: startMs + durMs,
      source_in_ms: inMs,
      speed_rate: 1.0,
      preserve_pitch: true,
      reversed: this.reversedSubclip,
      gain_db: this.streamMode === "video_only" ? -96.0 : 0.0,
      opacity: 1.0,
      scale: 1.0,
      anchor_clip_id: anchorClipId,
      anchor_offset_ms: anchorOffsetMs,
    };
    proj.clips.push(newClip);
    if (newClip.end_ms > (proj.duration_ms || 0)) proj.duration_ms = newClip.end_ms;
    await commitOrSync(this.app, `Source ${mode}: ${asset.name}`);
    notifyStatus(this.app, `${mode} added ${fmtTime(durMs)} to ${track.name}`, "ok");
  }

  _startLoop() {
    this._lastTs = performance.now();
    const tick = (now) => {
      const dt = Math.min(100, now - this._lastTs);
      this._lastTs = now;
      if (this.playing) {
        if (this.shuttleRate < 0) {
          this.playheadMs = Math.max(0, this.playheadMs + dt * this.shuttleRate);
          if (this._videoEl && this._videoEl.readyState >= 1) {
            this._videoEl.currentTime = this.playheadMs / 1000;
          }
          if (this.playheadMs <= 0) this.setPlaying(false);
        } else if (this._videoEl && !this._videoEl.paused) {
          this.playheadMs = Math.round(this._videoEl.currentTime * 1000);
        } else {
          this.playheadMs = Math.min(this.durationMs, this.playheadMs + dt * Math.max(1, this.shuttleRate));
        }
        this.updateReadouts();
        this.renderWaveform();
      }
      this._rafId = requestAnimationFrame(tick);
    };
    this._rafId = requestAnimationFrame(tick);
  }

  updateToolbarStates() {
    if (!this.container) return;
    this.container.querySelectorAll("[data-stream-mode]").forEach((b) => {
      b.classList.toggle("active", b.getAttribute("data-stream-mode") === this.streamMode);
    });
    const revBtn = this.container.querySelector("[data-rev-toggle]");
    if (revBtn) revBtn.classList.toggle("active", this.reversedSubclip);
    if (this._playBtn) {
      this._playBtn.innerHTML = this.playing ? `${ICONS.pause}<span>Pause</span>` : `${ICONS.play}<span>Play</span>`;
    }
    if (this._shuttleLbl) {
      this._shuttleLbl.textContent = this.playing ? `${this.shuttleRate}×` : "0×";
    }
  }

  updateReadouts() {
    const forceH = (this.durationMs || 0) >= 3600000;
    if (this._tcEl) this._tcEl.textContent = fmtTime(this.playheadMs, forceH);
    if (this._rangeInfoEl) {
      if (this.sourceInMs != null || this.sourceOutMs != null) {
        const { inMs, outMs } = this.getActiveSourceRange();
        this._rangeInfoEl.textContent = `I ${fmtShortTime(inMs, forceH)} → O ${fmtShortTime(outMs, forceH)} (${fmtTime(outMs - inMs)})`;
      } else {
        this._rangeInfoEl.textContent = `Dur ${fmtShortTime(this.durationMs, forceH)}`;
      }
    }
  }

  renderWaveform() {
    const canvas = this._waveCanvas;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(10, Math.round(rect.width * dpr));
    const h = Math.max(10, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext("2d");
    const cs = getComputedStyle(document.documentElement);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = cs.getPropertyValue("--wave-bg").trim() || "#070709";
    ctx.fillRect(0, 0, w, h);

    const msToX = (ms) => ((ms - this.visStartMs) / Math.max(100, this.visSpanMs)) * w;

    // Draw saved Favorite / Reject / Subclip source ranges on strip
    const asset = this.getAsset();
    for (const r of asset?.source_ranges || []) {
      const x1 = Math.max(0, msToX(r.in_ms));
      const x2 = Math.min(w, msToX(r.out_ms));
      if (x2 <= x1) continue;
      ctx.fillStyle = r.kind === "reject" ? "rgba(239,68,68,0.22)" : r.kind === "favorite" ? "rgba(52,211,153,0.22)" : "rgba(77,155,255,0.22)";
      ctx.fillRect(x1, 0, x2 - x1, 10 * dpr);
      ctx.fillStyle = r.color || "#4D9BFF";
      ctx.fillRect(x1, 0, x2 - x1, 3 * dpr);
    }

    // Draw waveform bars
    const midY = h * 0.54;
    const maxAmp = h * 0.36;
    ctx.fillStyle = cs.getPropertyValue("--wave-fill").trim() || "#6AA9FF";
    if (this.wavePeaks.length > 0) {
      const bw = w / this.wavePeaks.length;
      for (let i = 0; i < this.wavePeaks.length; i++) {
        const amp = Math.max(1, (this.wavePeaks[i] / 255) * maxAmp);
        ctx.fillRect(i * bw, midY - amp, Math.max(1, bw - 0.5), amp * 2);
      }
    } else {
      ctx.fillStyle = cs.getPropertyValue("--border-strong").trim() || "#3B3B47";
      ctx.fillRect(0, midY - 1, w, 2);
    }

    // Draw active In/Out selection
    if (this.sourceInMs != null || this.sourceOutMs != null) {
      const { inMs, outMs } = this.getActiveSourceRange();
      const ix = msToX(inMs);
      const ox = msToX(outMs);
      ctx.fillStyle = cs.getPropertyValue("--loop-bg").trim() || "rgba(77,155,255,0.16)";
      ctx.fillRect(ix, 0, Math.max(2, ox - ix), h);
      ctx.fillStyle = cs.getPropertyValue("--loop-edge").trim() || "#5BA4FF";
      ctx.fillRect(ix, 0, 2 * dpr, h);
      ctx.fillRect(ox - 2 * dpr, 0, 2 * dpr, h);
    }

    // Draw source playhead
    const px = msToX(this.playheadMs);
    if (px >= 0 && px <= w) {
      ctx.fillStyle = cs.getPropertyValue("--accent").trim() || "#C9352B";
      ctx.fillRect(px - dpr, 0, 2 * dpr, h);
    }
  }

  render() {
    if (!this.container) return;
    ensureProjectVodFields(this.app?.project);
    const assets = (this.app?.project?.assets || []).filter((a) => a.kind === "video" || a.kind === "audio");
    if (this._assetSelect) {
      this._assetSelect.innerHTML = "";
      if (assets.length === 0) {
        this._assetSelect.appendChild(el("option", { value: "", text: "No video/audio media" }));
      } else {
        for (const a of assets) {
          const opt = el("option", { value: a.id, text: `${a.name} (${fmtShortTime(a.duration_ms || 0)})` });
          if (a.id === this.assetId) opt.selected = true;
          this._assetSelect.appendChild(opt);
        }
      }
    }

    this.updateToolbarStates();
    this.updateReadouts();
    this.renderWaveform();

    // Source ranges list
    if (this._rangesListEl) {
      this._rangesListEl.innerHTML = "";
      const asset = this.getAsset();
      const ranges = (asset?.source_ranges || []).filter(
        (r) => this.rangeFilter === "all" || r.kind === this.rangeFilter
      );
      const filterBar = el("div", { class: "vod-trimmer-bar", style: "padding:6px 10px" }, [
        el("span", { class: "panel-meta", text: `Logged Ranges (${asset?.source_ranges?.length || 0})` }),
        el("span", { style: "flex:1" }),
        ...["all", "favorite", "subclip", "reject"].map((f) =>
          el("button", {
            class: "btn compact" + (this.rangeFilter === f ? " active" : ""),
            text: f === "all" ? "All" : f === "favorite" ? "Fav" : f === "subclip" ? "Subclips" : "Reject",
            onClick: () => {
              this.rangeFilter = f;
              this.render();
            },
          })
        ),
      ]);
      this._rangesListEl.appendChild(filterBar);

      if (ranges.length === 0) {
        this._rangesListEl.appendChild(
          el("div", {
            style: "padding:10px 12px;color:var(--text-dim);font-size:12.5px",
            text: "Set I/O points and press F (Favorite), Reject, or + Subclip to log highlights.",
          })
        );
      } else {
        for (const r of ranges) {
          const flags = [];
          if (r.reversed) flags.push("Rev");
          if (r.audio_only) flags.push("A-Only");
          if (r.video_only) flags.push("V-Only");
          const row = el(
            "div",
            {
              class: "vod-list-item clickable",
              onClick: () => {
                this.sourceInMs = r.in_ms;
                this.sourceOutMs = r.out_ms;
                this.reversedSubclip = Boolean(r.reversed);
                this.streamMode = r.audio_only ? "audio_only" : r.video_only ? "video_only" : "both";
                this.seek(r.in_ms);
                this.updateToolbarStates();
                this.updateImpactPreview("append");
              },
            },
            [
              el("span", { class: "vod-color-dot", style: `background:${r.color || "#4D9BFF"}` }),
              el("span", { style: "flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500", text: r.label }),
              flags.length ? el("span", { class: "vod-pill", text: flags.join(" · ") }) : null,
              el("span", { class: "mono panel-meta", text: `${fmtShortTime(r.in_ms)}–${fmtShortTime(r.out_ms)}` }),
              el("button", {
                class: "btn compact ghost icon-only",
                html: ICONS.trash,
                "aria-label": `Delete ${r.label}`,
                "data-tip": "Delete Logged Range::Remove this source range from the asset",
                onClick: (ev) => {
                  ev.stopPropagation();
                  this.deleteRange(r.id);
                },
              }),
            ]
          );
          this._rangesListEl.appendChild(row);
        }
      }
    }
  }
}

/* ==========================================================================
   2. TRANSCRIPT SEARCH & NAVIGATION
   ========================================================================== */
export function searchTranscripts(project, query, opts = {}) {
  ensureProjectVodFields(project);
  const q = String(query || "").trim();
  if (!q) return [];
  const exactWord = Boolean(opts.exactWord);
  const assetFilter = opts.assetId || "all";
  const qLower = q.toLowerCase();
  const qWords = qLower.split(/\s+/).filter(Boolean);
  const results = [];

  const matchesWord = (word, needle) => {
    const clean = String(word || "").toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    return exactWord ? clean === needle : clean.includes(needle);
  };

  // Search MediaAsset.transcript word arrays (supports multi-word phrase matching!)
  for (const asset of project.assets || []) {
    if (assetFilter !== "all" && assetFilter !== asset.id) continue;
    const words = asset.transcript || [];
    if (words.length === 0) continue;
    for (let i = 0; i < words.length; i++) {
      if (qWords.length === 1) {
        if (!matchesWord(words[i].text, qWords[0])) continue;
        const ctxStart = Math.max(0, i - 4);
        const ctxEnd = Math.min(words.length, i + 6);
        results.push({
          id: `tr_${asset.id}_${i}`,
          source: "asset",
          asset_id: asset.id,
          asset_name: asset.name,
          start_ms: words[i].start_ms,
          end_ms: words[i].end_ms,
          speaker: words[i].speaker || "",
          matched_text: words[i].text,
          snippet: words.slice(ctxStart, ctxEnd).map((w) => w.text).join(" "),
        });
      } else if (i + qWords.length <= words.length) {
        let allOk = true;
        for (let k = 0; k < qWords.length; k++) {
          if (!matchesWord(words[i + k].text, qWords[k])) {
            allOk = false;
            break;
          }
        }
        if (!allOk) continue;
        const ctxStart = Math.max(0, i - 3);
        const ctxEnd = Math.min(words.length, i + qWords.length + 4);
        results.push({
          id: `tr_${asset.id}_${i}`,
          source: "asset",
          asset_id: asset.id,
          asset_name: asset.name,
          start_ms: words[i].start_ms,
          end_ms: words[i + qWords.length - 1].end_ms,
          speaker: words[i].speaker || "",
          matched_text: words.slice(i, i + qWords.length).map((w) => w.text).join(" "),
          snippet: words.slice(ctxStart, ctxEnd).map((w) => w.text).join(" "),
        });
      }
    }
  }

  // Search project.subtitles (Whisper captions & edited subtitles)
  if (assetFilter === "all" || assetFilter === "captions") {
    const escaped = qLower.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const rx = exactWord ? new RegExp(`\\b${escaped}\\b`, "i") : new RegExp(escaped, "i");
    for (const sub of project.subtitles || []) {
      const txt = String(sub.text || "");
      if (!rx.test(txt)) continue;
      const sp = (project.speakers || []).find((s) => s.id === sub.speaker_id);
      results.push({
        id: `sub_${sub.id}`,
        source: "caption",
        sub_id: sub.id,
        asset_id: null,
        asset_name: sp ? `Caption · ${sp.name}` : "Caption",
        start_ms: sub.start_ms,
        end_ms: sub.end_ms,
        speaker: sp?.name || "",
        matched_text: q,
        snippet: txt,
      });
    }
  }

  results.sort((a, b) => a.start_ms - b.start_ms);
  return results;
}

function buildHighlightedSnippet(snippet, query) {
  const frag = document.createDocumentFragment();
  const s = String(snippet || "");
  const q = String(query || "").trim();
  if (!q) {
    frag.appendChild(document.createTextNode(s));
    return frag;
  }
  const low = s.toLowerCase();
  const needle = q.toLowerCase();
  let pos = 0;
  while (pos < s.length) {
    const idx = low.indexOf(needle, pos);
    if (idx < 0) {
      frag.appendChild(document.createTextNode(s.slice(pos)));
      break;
    }
    if (idx > pos) frag.appendChild(document.createTextNode(s.slice(pos, idx)));
    frag.appendChild(el("mark", { class: "vod-mark", text: s.slice(idx, idx + needle.length) }));
    pos = idx + needle.length;
  }
  return frag;
}

export function renderTranscriptSearch(container, app, opts = {}) {
  if (!container || !app) return;
  ensureVodStyles();
  ensureProjectVodFields(app.project);
  container.innerHTML = "";

  let query = opts.initialQuery || "";
  let assetFilter = "all";
  let exactWord = false;
  let padMs = 250;
  let remoteResults = [];

  const searchInp = el("input", {
    type: "search",
    class: "text-input",
    style: "flex:1 1 200px",
    placeholder: "Search spoken words or phrases in Whisper transcripts & captions…",
    value: query,
    "aria-label": "Search transcripts",
  });
  const assetSel = el("select", { class: "select-input", style: "width:170px", "aria-label": "Transcript source filter" }, [
    el("option", { value: "all", text: "All Sources & Captions" }),
    el("option", { value: "captions", text: "Timeline Captions" }),
    ...(app.project.assets || []).map((a) => el("option", { value: a.id, text: a.name })),
  ]);
  const exactChk = el("input", { type: "checkbox", checked: exactWord });
  const padInp = el("input", {
    type: "number",
    class: "text-input mono",
    style: "width:82px",
    min: 0,
    max: 5000,
    step: 50,
    value: String(padMs),
    "aria-label": "Range padding milliseconds",
    "data-tip": "I/O Range Padding::Extra milliseconds added before and after a match when turning it into an I/O range",
  });
  const metaLine = el("div", { class: "panel-meta", text: "Type a word or phrase to search transcripts." });
  const listEl = el("div", { class: "vod-list" });

  const applyMatchRange = (hit, target) => {
    const inMs = Math.max(0, Math.round(hit.start_ms - padMs));
    const outMs = Math.max(inMs + 100, Math.round(hit.end_ms + padMs));
    if (target === "source" && hit.asset_id && opts.sourceTrimmer) {
      opts.sourceTrimmer.loadAsset(hit.asset_id, { seekMs: hit.start_ms, inMs, outMs });
      notifyStatus(app, `Source I/O set to ${fmtTime(inMs)} → ${fmtTime(outMs)}`, "ok");
    } else {
      app.loopInMs = inMs;
      app.loopOutMs = outMs;
      app.loopEnabled = true;
      seekTimeline(app, inMs);
      if (app.timeline?.renderPlayheadAndLoop) app.timeline.renderPlayheadAndLoop();
      if (app.updateTransportUI) app.updateTransportUI();
      notifyStatus(app, `Timeline I/O set to ${fmtTime(inMs)} → ${fmtTime(outMs)}`, "ok");
    }
  };

  const renderResults = () => {
    const local = searchTranscripts(app.project, query, { exactWord, assetId: assetFilter });
    const seen = new Set(local.map((x) => `${x.asset_id || "cap"}:${x.start_ms}:${x.end_ms}`));
    const merged = [...local];
    for (const r of remoteResults) {
      const k = `${r.asset_id || "cap"}:${r.start_ms}:${r.end_ms}`;
      if (!seen.has(k)) {
        seen.add(k);
        merged.push(r);
      }
    }
    merged.sort((a, b) => a.start_ms - b.start_ms);

    listEl.innerHTML = "";
    if (!query.trim()) {
      const totalWords = (app.project.assets || []).reduce((n, a) => n + (a.transcript?.length || 0), 0);
      metaLine.textContent = `${totalWords} source transcript words · ${(app.project.subtitles || []).length} timeline captions ready to search.`;
      return;
    }
    metaLine.textContent = `${merged.length} match${merged.length === 1 ? "" : "es"} for "${query.trim()}"`;
    if (merged.length === 0) {
      listEl.appendChild(el("div", { style: "padding:14px;color:var(--text-dim);font-size:13px", text: "No transcript matches found. Try disabling Exact Word or run Whisper AI first." }));
      return;
    }
    for (const hit of merged.slice(0, 200)) {
      const snippetEl = el("div", { style: "flex:1;min-width:0;line-height:1.4" });
      snippetEl.appendChild(buildHighlightedSnippet(hit.snippet, query));
      const row = el(
        "div",
        {
          class: "vod-list-item clickable",
          onClick: () => {
            if (hit.source === "asset" && opts.sourceTrimmer) {
              opts.sourceTrimmer.loadAsset(hit.asset_id, { seekMs: hit.start_ms });
            } else {
              if (hit.sub_id && typeof app.selectSub === "function") app.selectSub(hit.sub_id, true);
              else seekTimeline(app, hit.start_ms);
            }
          },
        },
        [
          el("div", { style: "flex:1;min-width:0" }, [
            snippetEl,
            el("div", { class: "panel-meta mono", style: "margin-top:3px", text: `${hit.asset_name} · ${fmtTime(hit.start_ms)} → ${fmtTime(hit.end_ms)}` }),
          ]),
          hit.source === "asset" && opts.sourceTrimmer
            ? el("button", {
                class: "btn compact",
                text: "Source I/O",
                "data-tip": "Load Match as Source I/O::Jump Source Monitor and turn this match into an In/Out range",
                onClick: (ev) => {
                  ev.stopPropagation();
                  applyMatchRange(hit, "source");
                },
              })
            : null,
          el("button", {
            class: "btn compact",
            text: "Timeline I/O",
            "data-tip": "Turn Match into Timeline I/O::Set timeline loop In/Out around this match and jump playhead",
            onClick: (ev) => {
              ev.stopPropagation();
              applyMatchRange(hit, "timeline");
            },
          }),
          el("button", {
            class: "btn compact",
            text: "+ Region",
            "data-tip": "Create Named Region::Turn this transcript match into a named TimelineRegion for batch export",
            onClick: (ev) => {
              ev.stopPropagation();
              createRegionFromSelection(app, {
                startMs: Math.max(0, hit.start_ms - padMs),
                endMs: hit.end_ms + padMs,
                label: hit.matched_text.slice(0, 32),
              });
            },
          }),
        ]
      );
      listEl.appendChild(row);
    }
  };

  let fetchTimer = null;
  const triggerSearch = () => {
    remoteResults = [];
    renderResults();
    clearTimeout(fetchTimer);
    if (!query.trim()) return;
    fetchTimer = setTimeout(async () => {
      try {
        const aid = assetFilter === "all" || assetFilter === "captions" ? "" : assetFilter;
        const res = await reqVodJson(
          `/api/transcript/search?q=${encodeURIComponent(query.trim())}&asset_id=${encodeURIComponent(aid)}`
        );
        const list = Array.isArray(res?.hits) ? res.hits : Array.isArray(res?.matches) ? res.matches : [];
        if (list.length > 0) {
          remoteResults = list.map((m, i) => ({
            id: m.id || `rem_${i}`,
            source: m.source === "asset" || (m.asset_id && m.source !== "subtitle") ? "asset" : "caption",
            asset_id: m.asset_id || null,
            sub_id: m.source === "subtitle" ? m.id || m.sub_id || null : m.sub_id || null,
            asset_name: m.asset_name || m.speaker || (m.source === "subtitle" ? "Caption" : "Transcript"),
            start_ms: m.start_ms || 0,
            end_ms: m.end_ms || (m.start_ms || 0) + 1000,
            matched_text: m.matched_text || query.trim(),
            snippet: m.text || m.snippet || query.trim(),
          }));
          renderResults();
        }
      } catch {
        // Local results already rendered cleanly
      }
    }, 180);
  };

  searchInp.addEventListener("input", () => { query = searchInp.value; triggerSearch(); });
  assetSel.addEventListener("change", () => { assetFilter = assetSel.value; triggerSearch(); });
  exactChk.addEventListener("change", () => { exactWord = exactChk.checked; renderResults(); });
  padInp.addEventListener("change", () => { padMs = Math.max(0, parseInt(padInp.value, 10) || 0); });

  const controls = el("div", { class: "vod-row" }, [
    searchInp,
    assetSel,
    el("label", { class: "vod-row", style: "gap:5px;font-size:12.5px;cursor:pointer" }, [exactChk, "Exact word"]),
    el("label", { class: "vod-row", style: "gap:5px;font-size:12.5px" }, ["Pad (ms):", padInp]),
  ]);

  container.append(controls, metaLine, listEl);
  renderResults();
  return { focus: () => searchInp.focus(), refresh: renderResults };
}

export function openTranscriptSearchDialog(app, opts = {}) {
  ensureVodStyles();
  const existing = document.getElementById("dlg-transcript-search");
  if (existing) existing.remove();
  const dlg = el("dialog", { id: "dlg-transcript-search", class: "studio-dialog vod-dialog" });
  const body = el("div", { class: "dlg-body" });
  dlg.append(
    el("div", { class: "dlg-header" }, [
      el("span", { class: "dlg-title", style: "display:inline-flex;align-items:center;gap:8px", html: `${ICONS.search}<span>Transcript Search</span>` }),
      el("button", { class: "btn ghost icon-only", html: ICONS.close, "aria-label": "Close transcript search", onClick: () => dlg.close() }),
    ]),
    body,
    el("div", { class: "dlg-footer" }, [
      el("button", { class: "btn primary", text: "Done", onClick: () => dlg.close() }),
    ])
  );
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  document.body.appendChild(dlg);
  const ctrl = renderTranscriptSearch(body, app, opts);
  dlg.showModal();
  ctrl?.focus();
  return dlg;
}

/* ==========================================================================
   3A. SILENCE DETECTION MODAL (with previewable cut list before ripple!)
   ========================================================================== */
export function openSilenceDetectDialog(app, opts = {}) {
  ensureVodStyles();
  ensureProjectVodFields(app.project);
  const existing = document.getElementById("dlg-silence-detect");
  if (existing) existing.remove();

  const assets = (app.project.assets || []).filter((a) => a.kind === "video" || a.kind === "audio");
  let selectedAssetId = opts.assetId || assets[0]?.id || "";
  let thresholdDb = -38;
  let minDurMs = 450;
  let prePadMs = 90;
  let postPadMs = 90;
  let cuts = []; // { id, start_ms, end_ms, keepCut: true }

  const dlg = el("dialog", { id: "dlg-silence-detect", class: "studio-dialog vod-dialog" });
  const body = el("div", { class: "dlg-body" });
  const statusEl = el("div", { class: "vod-impact-bar", text: "Adjust threshold, duration, and padding, then click Analyze Audio to preview cuts before applying." });
  const listEl = el("div", { class: "vod-list" });
  const applyBtn = el("button", { class: "btn primary", text: "Apply Ripple Cuts (0)", disabled: true });

  const assetSel = el("select", { class: "select-input", "aria-label": "Asset to analyze" },
    assets.length
      ? assets.map((a) => el("option", { value: a.id, text: `${a.name} (${fmtShortTime(a.duration_ms || 0)})`, selected: a.id === selectedAssetId }))
      : [el("option", { value: "", text: "No video or audio assets in project" })]
  );
  assetSel.addEventListener("change", () => { selectedAssetId = assetSel.value; });

  const mkSlider = (label, min, max, step, val, unit, onVal) => {
    const out = el("span", { class: "ctrl-val mono", text: `${val} ${unit}` });
    const inp = el("input", {
      type: "range",
      min,
      max,
      step,
      value: val,
      onInput: () => {
        const n = parseFloat(inp.value);
        out.textContent = `${n} ${unit}`;
        onVal(n);
      },
    });
    return el("div", { class: "ctrl-row" }, [
      el("label", { class: "ctrl-label" }, [el("span", { text: label }), out]),
      inp,
    ]);
  };

  const renderCutList = () => {
    listEl.innerHTML = "";
    const chosen = cuts.filter((c) => c.keepCut);
    const savedMs = chosen.reduce((sum, c) => sum + Math.max(0, c.end_ms - c.start_ms), 0);
    applyBtn.disabled = chosen.length === 0;
    applyBtn.textContent = `Apply Ripple Cuts (${chosen.length})`;

    if (cuts.length === 0) {
      listEl.appendChild(el("div", { style: "padding:14px;color:var(--text-dim);font-size:13px", text: "No silence intervals analyzed yet." }));
      return;
    }
    statusEl.textContent = `Detected ${cuts.length} quiet pauses · ${chosen.length} selected for ripple cut (${fmtTime(savedMs)} total removed).`;

    const hdr = el("div", { class: "vod-list-item", style: "background:var(--bg-elevated)" }, [
      el("button", { class: "btn compact", text: "Select All", onClick: () => { cuts.forEach((c) => { c.keepCut = true; }); renderCutList(); } }),
      el("button", { class: "btn compact", text: "Select None", onClick: () => { cuts.forEach((c) => { c.keepCut = false; }); renderCutList(); } }),
      el("span", { class: "panel-meta mono", style: "margin-left:auto", text: `Saves ${fmtTime(savedMs)}` }),
    ]);
    listEl.appendChild(hdr);

    for (const c of cuts) {
      const chk = el("input", {
        type: "checkbox",
        checked: c.keepCut,
        onChange: () => { c.keepCut = chk.checked; renderCutList(); },
      });
      const dur = Math.max(0, c.end_ms - c.start_ms);
      listEl.appendChild(
        el("div", { class: "vod-list-item" }, [
          chk,
          el("span", { class: "mono", style: "flex:1", text: `${fmtTime(c.start_ms)} → ${fmtTime(c.end_ms)}` }),
          el("span", { class: "vod-pill mono", text: `${(dur / 1000).toFixed(2)}s` }),
          el("button", {
            class: "btn compact",
            html: `${ICONS.play}<span>Preview</span>`,
            "data-tip": "Preview Pause::Jump playhead 500ms before this silence region to verify before cutting",
            onClick: () => {
              seekTimeline(app, Math.max(0, c.start_ms - 500));
              if (app.preview?.setPlaying) app.preview.setPlaying(true);
            },
          }),
        ])
      );
    }
  };

  const analyzeBtn = el("button", {
    class: "btn",
    text: "Analyze Audio",
    disabled: !selectedAssetId,
    onClick: async () => {
      if (!selectedAssetId) return;
      analyzeBtn.disabled = true;
      statusEl.textContent = "Analyzing audio waveform for silent intervals…";
      let rawIntervals = [];
      let alreadyPadded = false;
      try {
        const res = await reqVodJson("/api/analyze/silence", {
          method: "POST",
          body: JSON.stringify({
            asset_id: selectedAssetId,
            threshold_db: thresholdDb,
            min_duration_ms: minDurMs,
            pad_pre_ms: prePadMs,
            pad_post_ms: postPadMs,
          }),
        });
        if (res?.ok && Array.isArray(res.intervals)) {
          rawIntervals = res.intervals;
          alreadyPadded = true;
        } else if (Array.isArray(res?.intervals)) {
          rawIntervals = res.intervals;
        }
      } catch {
        // Waveform-based honest fallback when native FFmpeg endpoint is unavailable
        const asset = assets.find((a) => a.id === selectedAssetId);
        const dur = Math.max(1000, asset?.duration_ms || app.project.duration_ms || 60000);
        try {
          const wf = await api.waveformWindow(selectedAssetId, 0, dur, 600);
          if (wf?.ok && Array.isArray(wf.peaks) && wf.peaks.length > 0) {
            const linThresh = Math.pow(10, thresholdDb / 20) * 255;
            const stepMs = dur / wf.peaks.length;
            let runStart = null;
            for (let i = 0; i <= wf.peaks.length; i++) {
              const silent = i < wf.peaks.length && wf.peaks[i] <= linThresh;
              if (silent && runStart == null) runStart = Math.round(i * stepMs);
              else if (!silent && runStart != null) {
                const runEnd = Math.round(i * stepMs);
                if (runEnd - runStart >= minDurMs) rawIntervals.push({ start_ms: runStart, end_ms: runEnd });
                runStart = null;
              }
            }
          }
        } catch {
          // Handled below
        }
      }

      cuts = rawIntervals
        .map((iv, idx) => {
          const s = Math.round((iv.start_ms || 0) + (alreadyPadded ? 0 : prePadMs));
          const e = Math.round((iv.end_ms || 0) - (alreadyPadded ? 0 : postPadMs));
          return e - s >= 80 ? { id: `sil_${idx}`, start_ms: s, end_ms: e, keepCut: true } : null;
        })
        .filter(Boolean);

      if (cuts.length === 0) {
        statusEl.textContent = "No pauses exceeded the threshold & minimum duration (try raising threshold dB or lowering min duration).";
      }
      renderCutList();
      analyzeBtn.disabled = false;
    },
  });

  applyBtn.addEventListener("click", async () => {
    const selectedCuts = cuts.filter((c) => c.keepCut).map(({ start_ms, end_ms }) => ({ start_ms, end_ms }));
    if (selectedCuts.length === 0) return;
    applyBtn.disabled = true;
    const targetClipId =
      app.selectedClipId ||
      (app.project.clips || []).find((c) => c.asset_id === selectedAssetId)?.id ||
      "";
    try {
      const res = await reqVodJson("/api/analyze/apply-silence-cuts", {
        method: "POST",
        body: JSON.stringify({
          clip_id: targetClipId,
          intervals: selectedCuts,
          ripple: true,
          ripple_scope: app.project.prefs?.ripple_scope || "affected_tracks",
        }),
      });
      if (res?.ok && res?.state && typeof app.applyBackendState === "function") {
        app.applyBackendState(res.state);
        notifyStatus(app, `Removed ${selectedCuts.length} silence pauses with ripple`, "ok");
        dlg.close();
        return;
      }
    } catch {
      // Client-side transactional ripple cut fallback
    }

    const sorted = [...selectedCuts].sort((a, b) => b.start_ms - a.start_ms);
    const proj = app.project;
    for (const cut of sorted) {
      const span = cut.end_ms - cut.start_ms;
      if (span <= 0) continue;
      const nextClips = [];
      for (const c of proj.clips) {
        if (c.end_ms <= cut.start_ms) {
          nextClips.push(c);
        } else if (c.start_ms >= cut.end_ms) {
          c.start_ms -= span;
          c.end_ms -= span;
          nextClips.push(c);
        } else if (c.start_ms < cut.start_ms && c.end_ms > cut.end_ms) {
          const right = structuredClone(c);
          right.id = uid("clp");
          right.source_in_ms = Math.round((c.source_in_ms || 0) + (cut.end_ms - c.start_ms) * (c.speed_rate || 1));
          right.start_ms = cut.start_ms;
          right.end_ms = c.end_ms - span;
          c.end_ms = cut.start_ms;
          nextClips.push(c, right);
        } else if (c.start_ms < cut.start_ms) {
          c.end_ms = cut.start_ms;
          nextClips.push(c);
        } else if (c.end_ms > cut.end_ms) {
          c.source_in_ms = Math.round((c.source_in_ms || 0) + (cut.end_ms - c.start_ms) * (c.speed_rate || 1));
          c.start_ms = cut.start_ms;
          c.end_ms -= span;
          nextClips.push(c);
        }
      }
      proj.clips = nextClips;
      for (const s of proj.subtitles || []) {
        if (s.start_ms >= cut.end_ms) {
          s.start_ms -= span;
          s.end_ms -= span;
        }
      }
    }
    await commitOrSync(app, `Ripple remove ${selectedCuts.length} silence pauses`);
    notifyStatus(app, `Removed ${selectedCuts.length} silence pauses`, "ok");
    dlg.close();
  });

  body.append(
    el("div", { class: "ctrl-row" }, [el("label", { class: "ctrl-label", text: "Source Asset" }), assetSel]),
    el("div", { class: "grid-2" }, [
      mkSlider("Silence Threshold", -60, -15, 1, thresholdDb, "dB", (v) => { thresholdDb = v; }),
      mkSlider("Min Pause Duration", 150, 3000, 50, minDurMs, "ms", (v) => { minDurMs = v; }),
      mkSlider("Pre-Cut Padding", 0, 500, 10, prePadMs, "ms", (v) => { prePadMs = v; }),
      mkSlider("Post-Cut Padding", 0, 500, 10, postPadMs, "ms", (v) => { postPadMs = v; }),
    ]),
    el("div", { class: "vod-row" }, [analyzeBtn]),
    statusEl,
    listEl
  );

  dlg.append(
    el("div", { class: "dlg-header" }, [
      el("span", { class: "dlg-title", style: "display:inline-flex;align-items:center;gap:8px", html: `${ICONS.scissors}<span>Silence Detection</span>` }),
      el("button", { class: "btn ghost icon-only", html: ICONS.close, "aria-label": "Close silence detection", onClick: () => dlg.close() }),
    ]),
    body,
    el("div", { class: "dlg-footer" }, [
      el("button", { class: "btn", text: "Close", onClick: () => dlg.close() }),
      applyBtn,
    ])
  );
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  document.body.appendChild(dlg);
  renderCutList();
  dlg.showModal();
  return dlg;
}

/* ==========================================================================
   3B. SCENE / EDIT DETECTION MODAL (with filmstrip cut review!)
   ========================================================================== */
export function openSceneDetectDialog(app, opts = {}) {
  ensureVodStyles();
  ensureProjectVodFields(app.project);
  const existing = document.getElementById("dlg-scene-detect");
  if (existing) existing.remove();

  const videoAssets = (app.project.assets || []).filter((a) => a.kind === "video");
  let selectedAssetId = opts.assetId || videoAssets[0]?.id || "";
  let threshold = 0.35;
  let cuts = []; // { id, time_ms, score, keep: true, thumbUrl: "" }
  let thumbAbort = false;

  const dlg = el("dialog", { id: "dlg-scene-detect", class: "studio-dialog vod-dialog wide" });
  const statusEl = el("div", { class: "vod-impact-bar", text: "Detect hard cuts and scene changes, review the filmstrip, then create Subclips or Named Regions." });
  const gridEl = el("div", { class: "vod-scene-grid" });

  const assetSel = el("select", { class: "select-input", "aria-label": "Video asset for scene detection" },
    videoAssets.length
      ? videoAssets.map((a) => el("option", { value: a.id, text: `${a.name} (${fmtShortTime(a.duration_ms || 0)})`, selected: a.id === selectedAssetId }))
      : [el("option", { value: "", text: "No video assets loaded" })]
  );
  assetSel.addEventListener("change", () => { selectedAssetId = assetSel.value; });

  const threshVal = el("span", { class: "ctrl-val mono", text: threshold.toFixed(2) });
  const threshInp = el("input", {
    type: "range",
    min: 0.1,
    max: 0.85,
    step: 0.05,
    value: threshold,
    onInput: () => {
      threshold = parseFloat(threshInp.value);
      threshVal.textContent = threshold.toFixed(2);
    },
  });

  const generateFilmstripThumbs = async () => {
    const asset = videoAssets.find((a) => a.id === selectedAssetId);
    if (!asset || cuts.length === 0) return;
    const vid = document.createElement("video");
    vid.muted = true;
    vid.crossOrigin = "anonymous";
    vid.preload = "auto";
    vid.src = getMediaUrl(asset, Boolean(app.project.prefs?.use_proxies));

    await new Promise((resolve) => {
      vid.addEventListener("loadedmetadata", resolve, { once: true });
      vid.addEventListener("error", resolve, { once: true });
    });
    if (!vid.videoWidth || thumbAbort) return;

    const canvas = document.createElement("canvas");
    canvas.width = 224;
    canvas.height = 126;
    const ctx = canvas.getContext("2d");

    for (const cut of cuts.slice(0, 48)) {
      if (thumbAbort) break;
      await new Promise((resolve) => {
        const done = () => resolve();
        vid.addEventListener("seeked", done, { once: true });
        vid.addEventListener("error", done, { once: true });
        vid.currentTime = Math.max(0, cut.time_ms / 1000);
        setTimeout(done, 700);
      });
      if (thumbAbort) break;
      try {
        ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
        cut.thumbUrl = canvas.toDataURL("image/jpeg", 0.72);
        const img = gridEl.querySelector(`[data-scene-img="${cut.id}"]`);
        if (img) img.src = cut.thumbUrl;
      } catch {
        // Ignore CORS/tainted canvas fallback
      }
    }
    vid.removeAttribute("src");
    vid.load();
  };

  const renderGrid = () => {
    gridEl.innerHTML = "";
    const kept = cuts.filter((c) => c.keep);
    btnSubclips.disabled = kept.length === 0;
    btnRegions.disabled = kept.length === 0;
    btnSplit.disabled = kept.length === 0;

    if (cuts.length === 0) {
      gridEl.appendChild(el("div", { style: "padding:14px;color:var(--text-dim);font-size:13px;grid-column:1/-1", text: "Click Detect Scenes to populate filmstrip cut cards, or add manual cut points at the playhead." }));
      return;
    }
    statusEl.textContent = `${cuts.length} scene boundaries found · ${kept.length} selected (${kept.length + 1} resulting segments).`;

    for (const c of cuts) {
      const chk = el("input", {
        type: "checkbox",
        checked: c.keep,
        onChange: () => { c.keep = chk.checked; renderGrid(); },
      });
      const thumb = c.thumbUrl
        ? el("img", { class: "vod-scene-thumb", src: c.thumbUrl, alt: `Scene cut at ${fmtTime(c.time_ms)}`, "data-scene-img": c.id })
        : el("img", { class: "vod-scene-thumb", alt: `Scene cut at ${fmtTime(c.time_ms)}`, "data-scene-img": c.id });
      const tile = el("div", { class: "vod-scene-tile" + (c.keep ? " checked" : "") }, [
        el("div", { style: "cursor:pointer", onClick: () => seekTimeline(app, c.time_ms) }, [thumb]),
        el("div", { class: "vod-scene-meta" }, [
          el("label", { class: "vod-row", style: "gap:6px;cursor:pointer" }, [chk, el("span", { class: "mono", text: fmtShortTime(c.time_ms) })]),
          el("span", { class: "panel-meta mono", text: `${Math.round((c.score || threshold) * 100)}%` }),
        ]),
      ]);
      gridEl.appendChild(tile);
    }
  };

  const getSceneSegments = () => {
    const asset = videoAssets.find((a) => a.id === selectedAssetId);
    const dur = Math.max(1000, asset?.duration_ms || app.project.duration_ms || 60000);
    const pts = [0, ...cuts.filter((c) => c.keep).map((c) => c.time_ms).sort((a, b) => a - b), dur];
    const segs = [];
    for (let i = 0; i < pts.length - 1; i++) {
      if (pts[i + 1] - pts[i] >= 150) segs.push({ start_ms: pts[i], end_ms: pts[i + 1] });
    }
    return segs;
  };

  const detectBtn = el("button", {
    class: "btn primary",
    text: "Detect Scenes",
    disabled: !selectedAssetId,
    onClick: async () => {
      if (!selectedAssetId) return;
      detectBtn.disabled = true;
      statusEl.textContent = "Scanning video frames for scene cuts…";
      try {
        const res = await reqVodJson("/api/analyze/scenes", {
          method: "POST",
          body: JSON.stringify({ asset_id: selectedAssetId, threshold }),
        });
        const list = Array.isArray(res?.scenes) ? res.scenes : Array.isArray(res?.cuts) ? res.cuts : Array.isArray(res) ? res : [];
        cuts = list.map((item, i) => ({
          id: `scn_${i}_${Date.now()}`,
          time_ms: Math.round(typeof item === "number" ? item : item.time_ms || 0),
          score: typeof item === "object" && item.score != null ? item.score : threshold,
          keep: true,
          thumbUrl: "",
        }));
      } catch (err) {
        statusEl.textContent = `Scene detection backend error: ${err.message}. You can still add cuts manually at the playhead.`;
      }
      renderGrid();
      detectBtn.disabled = false;
      generateFilmstripThumbs();
    },
  });

  const addManualBtn = el("button", {
    class: "btn",
    text: "+ Add Cut at Playhead",
    onClick: () => {
      const t = Math.round(app.playheadMs || 0);
      if (!cuts.some((c) => Math.abs(c.time_ms - t) < 100)) {
        cuts.push({ id: uid("scn"), time_ms: t, score: 1.0, keep: true, thumbUrl: "" });
        cuts.sort((a, b) => a.time_ms - b.time_ms);
        renderGrid();
        generateFilmstripThumbs();
      }
    },
  });

  const btnSubclips = el("button", {
    class: "btn",
    text: "Create Subclips",
    disabled: true,
    onClick: async () => {
      const asset = videoAssets.find((a) => a.id === selectedAssetId);
      if (!asset) return;
      const segs = getSceneSegments();
      segs.forEach((seg, idx) => {
        asset.source_ranges.push({
          id: uid("sr"),
          label: `Scene ${String(idx + 1).padStart(2, "0")}`,
          kind: "subclip",
          in_ms: seg.start_ms,
          out_ms: seg.end_ms,
          reversed: false,
          audio_only: false,
          video_only: false,
          color: "#4D9BFF",
          notes: "Created via Scene Detection",
          tags: ["scene"],
        });
      });
      await commitOrSync(app, `Create ${segs.length} scene subclips`);
      notifyStatus(app, `Created ${segs.length} subclips on ${asset.name}`, "ok");
      dlg.close();
    },
  });

  const btnRegions = el("button", {
    class: "btn",
    text: "Create Named Regions",
    disabled: true,
    onClick: async () => {
      const segs = getSceneSegments();
      const palette = REGION_COLORS;
      segs.forEach((seg, idx) => {
        app.project.regions.push({
          id: uid("reg"),
          start_ms: seg.start_ms,
          end_ms: seg.end_ms,
          label: `Scene ${String(idx + 1).padStart(2, "0")}`,
          color: palette[idx % palette.length],
          notes: "Scene Detection",
          status: "todo",
        });
      });
      await commitOrSync(app, `Create ${segs.length} scene regions`);
      notifyStatus(app, `Created ${segs.length} named regions`, "ok");
      dlg.close();
    },
  });

  const btnSplit = el("button", {
    class: "btn primary",
    text: "Add Scene Markers & Split",
    disabled: true,
    onClick: async () => {
      const keptTimes = cuts.filter((c) => c.keep).map((c) => c.time_ms).sort((a, b) => a - b);
      keptTimes.forEach((t, i) => {
        app.project.markers.push({
          id: uid("mk_scn"),
          time_ms: t,
          label: `Scene ${i + 1}`,
          color: "#A78BFA",
          notes: "Detected scene cut",
          status: "",
          kind: "scene",
        });
      });
      // Split clips referencing this asset at detected cut points
      for (const t of keptTimes) {
        const added = [];
        for (const c of app.project.clips) {
          if (c.asset_id !== selectedAssetId) continue;
          if (c.start_ms + 80 < t && c.end_ms - 80 > t) {
            const right = structuredClone(c);
            right.id = uid("clp");
            right.source_in_ms = Math.round((c.source_in_ms || 0) + (t - c.start_ms) * (c.speed_rate || 1));
            right.start_ms = t;
            c.end_ms = t;
            added.push(right);
          }
        }
        app.project.clips.push(...added);
      }
      await commitOrSync(app, `Split at ${keptTimes.length} scene cuts`);
      notifyStatus(app, `Split clip & added ${keptTimes.length} scene markers`, "ok");
      dlg.close();
    },
  });

  const body = el("div", { class: "dlg-body" }, [
    el("div", { class: "grid-2" }, [
      el("div", { class: "ctrl-row" }, [el("label", { class: "ctrl-label", text: "Video Asset" }), assetSel]),
      el("div", { class: "ctrl-row" }, [
        el("label", { class: "ctrl-label" }, [el("span", { text: "Cut Sensitivity" }), threshVal]),
        threshInp,
      ]),
    ]),
    el("div", { class: "vod-row" }, [detectBtn, addManualBtn]),
    statusEl,
    gridEl,
  ]);

  dlg.append(
    el("div", { class: "dlg-header" }, [
      el("span", { class: "dlg-title", style: "display:inline-flex;align-items:center;gap:8px", html: `${ICONS.film}<span>Scene / Edit Detection</span>` }),
      el("button", { class: "btn ghost icon-only", html: ICONS.close, "aria-label": "Close scene detection", onClick: () => dlg.close() }),
    ]),
    body,
    el("div", { class: "dlg-footer" }, [
      btnSubclips,
      btnRegions,
      btnSplit,
      el("button", { class: "btn", text: "Close", onClick: () => dlg.close() }),
    ])
  );
  dlg.addEventListener("close", () => { thumbAbort = true; });
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  document.body.appendChild(dlg);
  renderGrid();
  dlg.showModal();
  return dlg;
}

/* ==========================================================================
   3C. BEAT DETECTION & BEAT SNAP MODAL
   ========================================================================== */
export function openBeatDetectDialog(app, opts = {}) {
  ensureVodStyles();
  ensureProjectVodFields(app.project);
  const existing = document.getElementById("dlg-beat-detect");
  if (existing) existing.remove();

  const assets = (app.project.assets || []).filter((a) => a.kind === "audio" || a.kind === "video");
  let selectedAssetId = opts.assetId || assets.find((a) => a.kind === "audio")?.id || assets[0]?.id || "";
  let curAsset = assets.find((a) => a.id === selectedAssetId) || null;
  let bpm = curAsset?.bpm || 120;
  let beatsMs = [...(curAsset?.beats_ms || [])];
  let downbeatsOnly = false;
  let offsetMs = 0;
  let tapTimes = [];

  const dlg = el("dialog", { id: "dlg-beat-detect", class: "studio-dialog vod-dialog" });
  const statusEl = el("div", { class: "vod-impact-bar", text: "Analyze music tempo and overlay beat markers on the timeline with optional Beat Snap." });
  const stripCanvas = el("canvas", { class: "vod-beat-strip" });
  const bpmInp = el("input", {
    type: "number",
    class: "text-input mono",
    style: "width:96px",
    min: 40,
    max: 260,
    step: 0.5,
    value: String(bpm),
    "aria-label": "Beats per minute",
  });
  const offsetInp = el("input", {
    type: "number",
    class: "text-input mono",
    style: "width:92px",
    step: 10,
    value: "0",
    "aria-label": "Beat grid offset milliseconds",
  });
  const beatSnapChk = el("input", {
    type: "checkbox",
    class: "switch-input",
    role: "switch",
    checked: Boolean(app.project.prefs.beat_snap),
  });
  const downbeatChk = el("input", { type: "checkbox", class: "switch-input", role: "switch", checked: downbeatsOnly });

  const assetSel = el("select", { class: "select-input", "aria-label": "Audio asset for beat detection" },
    assets.length
      ? assets.map((a) => el("option", { value: a.id, text: `${a.name} (${fmtShortTime(a.duration_ms || 0)})`, selected: a.id === selectedAssetId }))
      : [el("option", { value: "", text: "No audio or video assets" })]
  );

  const rebuildGridFromBpm = () => {
    const dur = Math.max(5000, curAsset?.duration_ms || app.project.duration_ms || 60000);
    const interval = 60000 / Math.max(40, Math.min(260, bpm));
    const out = [];
    for (let t = Math.max(0, offsetMs); t < dur; t += interval) {
      out.push(Math.round(t));
    }
    beatsMs = out;
    drawBeatStrip();
  };

  const drawBeatStrip = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = stripCanvas.getBoundingClientRect();
    const w = Math.max(200, Math.round((rect.width || 520) * dpr));
    const h = Math.max(40, Math.round(48 * dpr));
    stripCanvas.width = w;
    stripCanvas.height = h;
    const ctx = stripCanvas.getContext("2d");
    const cs = getComputedStyle(document.documentElement);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = cs.getPropertyValue("--bg-well").trim() || "#060608";
    ctx.fillRect(0, 0, w, h);

    const dur = Math.max(1000, curAsset?.duration_ms || app.project.duration_ms || 60000);
    const activeBeats = downbeatsOnly ? beatsMs.filter((_, i) => i % 4 === 0) : beatsMs;
    const brand = cs.getPropertyValue("--brand").trim() || "#4D9BFF";
    const warn = cs.getPropertyValue("--warn").trim() || "#FBBF24";
    activeBeats.forEach((b, idx) => {
      const t = b + offsetMs;
      if (t < 0 || t > dur) return;
      const x = (t / dur) * w;
      const isBar = idx % 4 === 0;
      ctx.fillStyle = isBar ? warn : brand;
      ctx.fillRect(x, isBar ? 4 * dpr : 14 * dpr, Math.max(1.5, 2 * dpr), isBar ? h - 8 * dpr : h - 18 * dpr);
    });
    statusEl.textContent = `${bpm.toFixed(1)} BPM · ${activeBeats.length} beat markers ready · Beat Snap is ${beatSnapChk.checked ? "ON" : "OFF"}.`;
  };

  assetSel.addEventListener("change", () => {
    selectedAssetId = assetSel.value;
    curAsset = assets.find((a) => a.id === selectedAssetId) || null;
    if (curAsset?.bpm) {
      bpm = curAsset.bpm;
      bpmInp.value = String(bpm);
    }
    beatsMs = [...(curAsset?.beats_ms || [])];
    drawBeatStrip();
  });
  bpmInp.addEventListener("change", () => {
    bpm = Math.max(40, Math.min(260, parseFloat(bpmInp.value) || 120));
    rebuildGridFromBpm();
  });
  offsetInp.addEventListener("change", () => {
    offsetMs = parseInt(offsetInp.value, 10) || 0;
    drawBeatStrip();
  });
  downbeatChk.addEventListener("change", () => { downbeatsOnly = downbeatChk.checked; drawBeatStrip(); });
  beatSnapChk.addEventListener("change", async () => {
    app.project.prefs.beat_snap = beatSnapChk.checked;
    drawBeatStrip();
    await commitOrSync(app, `Beat snap ${beatSnapChk.checked ? "on" : "off"}`);
  });

  const detectBtn = el("button", {
    class: "btn primary",
    text: "Detect Beats",
    disabled: !selectedAssetId,
    onClick: async () => {
      if (!selectedAssetId) return;
      detectBtn.disabled = true;
      statusEl.textContent = "Estimating tempo & beat onsets…";
      try {
        const res = await reqVodJson("/api/analyze/beats", {
          method: "POST",
          body: JSON.stringify({ asset_id: selectedAssetId }),
        });
        if (res?.bpm > 0) {
          bpm = Number(res.bpm);
          bpmInp.value = bpm.toFixed(1);
        }
        if (Array.isArray(res?.beats_ms) && res.beats_ms.length > 0) {
          beatsMs = res.beats_ms.map((v) => Math.round(v));
        } else {
          rebuildGridFromBpm();
        }
      } catch {
        rebuildGridFromBpm();
      }
      drawBeatStrip();
      detectBtn.disabled = false;
    },
  });

  const tapBtn = el("button", {
    class: "btn",
    text: "Tap Tempo",
    "data-tip": "Tap Tempo::Click repeatedly in rhythm to set exact BPM manually",
    onClick: () => {
      const now = performance.now();
      if (tapTimes.length > 0 && now - tapTimes[tapTimes.length - 1] > 2500) tapTimes = [];
      tapTimes.push(now);
      if (tapTimes.length > 8) tapTimes.shift();
      if (tapTimes.length >= 2) {
        const avg = (tapTimes[tapTimes.length - 1] - tapTimes[0]) / (tapTimes.length - 1);
        bpm = Math.round((60000 / Math.max(200, avg)) * 10) / 10;
        bpmInp.value = bpm.toFixed(1);
        rebuildGridFromBpm();
      }
    },
  });

  const overlayBtn = el("button", {
    class: "btn primary",
    text: "Apply Beat Markers to Timeline",
    onClick: async () => {
      if (beatsMs.length === 0) rebuildGridFromBpm();
      const activeBeats = (downbeatsOnly ? beatsMs.filter((_, i) => i % 4 === 0) : beatsMs)
        .map((t) => Math.max(0, Math.round(t + offsetMs)));
      if (curAsset) {
        curAsset.bpm = bpm;
        curAsset.beats_ms = activeBeats;
      }
      // Replace previous beat markers cleanly
      app.project.markers = (app.project.markers || []).filter((m) => m.kind !== "beat");
      activeBeats.forEach((t, i) => {
        app.project.markers.push({
          id: uid("mk_beat"),
          time_ms: t,
          label: i % 4 === 0 ? `Bar ${Math.floor(i / 4) + 1}` : `Beat ${(i % 4) + 1}`,
          color: i % 4 === 0 ? "#FBBF24" : "#4D9BFF",
          notes: `${bpm.toFixed(1)} BPM`,
          status: "",
          kind: "beat",
        });
      });
      app.project.prefs.beat_snap = beatSnapChk.checked;
      await commitOrSync(app, `Overlay ${activeBeats.length} beat markers (${bpm.toFixed(1)} BPM)`);
      notifyStatus(app, `Applied ${activeBeats.length} beat markers (${bpm.toFixed(1)} BPM)`, "ok");
      dlg.close();
    },
  });

  const clearBeatsBtn = el("button", {
    class: "btn danger",
    text: "Clear Beat Markers",
    onClick: async () => {
      app.project.markers = (app.project.markers || []).filter((m) => m.kind !== "beat");
      if (curAsset) curAsset.beats_ms = [];
      beatsMs = [];
      await commitOrSync(app, "Clear beat markers");
      drawBeatStrip();
    },
  });

  const body = el("div", { class: "dlg-body" }, [
    el("div", { class: "ctrl-row" }, [el("label", { class: "ctrl-label", text: "Audio / Music Asset" }), assetSel]),
    el("div", { class: "vod-row" }, [
      detectBtn,
      tapBtn,
      el("span", { class: "ctrl-label", text: "BPM:" }),
      bpmInp,
      el("button", { class: "btn compact", text: "÷2", onClick: () => { bpm = Math.max(40, bpm / 2); bpmInp.value = bpm.toFixed(1); rebuildGridFromBpm(); } }),
      el("button", { class: "btn compact", text: "×2", onClick: () => { bpm = Math.min(260, bpm * 2); bpmInp.value = bpm.toFixed(1); rebuildGridFromBpm(); } }),
      el("span", { class: "ctrl-label", text: "Offset (ms):" }),
      offsetInp,
    ]),
    stripCanvas,
    el("label", { class: "toggle-row" }, [el("span", { text: "Enable Beat Snap on timeline drag & trim" }), beatSnapChk]),
    el("label", { class: "toggle-row" }, [el("span", { text: "Downbeats only (1 marker per 4-beat bar)" }), downbeatChk]),
    statusEl,
  ]);

  dlg.append(
    el("div", { class: "dlg-header" }, [
      el("span", { class: "dlg-title", style: "display:inline-flex;align-items:center;gap:8px", html: `${ICONS.music}<span>Beat Detection &amp; Grid</span>` }),
      el("button", { class: "btn ghost icon-only", html: ICONS.close, "aria-label": "Close beat detection", onClick: () => dlg.close() }),
    ]),
    body,
    el("div", { class: "dlg-footer" }, [
      clearBeatsBtn,
      el("span", { style: "flex:1" }),
      el("button", { class: "btn", text: "Close", onClick: () => dlg.close() }),
      overlayBtn,
    ])
  );
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  document.body.appendChild(dlg);
  dlg.showModal();
  requestAnimationFrame(drawBeatStrip);
  return dlg;
}

/* ==========================================================================
   4. NAMED REGIONS, SAVEABLE RENDER PRESETS & BATCH EXPORT QUEUE
   ========================================================================== */
export const REGION_COLORS = ["#4D9BFF", "#34D399", "#FBBF24", "#C084FC", "#F87171", "#38BDF8"];

export const BUILT_IN_RENDER_PRESETS = [
  {
    id: "preset_yt_1080p60",
    name: "YouTube 1080p60",
    category: "Delivery",
    builtIn: true,
    export_stems: false,
    options: {
      render_mode: "normal",
      subs_only_transparent: false,
      codec: "libx264",
      resolution: "1920x1080",
      width: 1920,
      height: 1080,
      crf: 18,
      preset: "medium",
      fps: 60,
      use_source_fps: false,
      audio_codec: "aac",
      audio_bitrate: "192k",
      container: ".mp4",
      audio_only: false,
      export_stems: false,
      stem_roles: [],
    },
  },
  {
    id: "preset_shorts_9x16",
    name: "Shorts 9:16",
    category: "Vertical",
    builtIn: true,
    export_stems: false,
    options: {
      render_mode: "normal",
      subs_only_transparent: false,
      codec: "libx264",
      resolution: "1080x1920",
      width: 1080,
      height: 1920,
      crf: 18,
      preset: "medium",
      fps: 60,
      use_source_fps: false,
      audio_codec: "aac",
      audio_bitrate: "192k",
      container: ".mp4",
      audio_only: false,
      export_stems: false,
      stem_roles: [],
    },
  },
  {
    id: "preset_alpha_prores",
    name: "Alpha ProRes",
    category: "Overlay",
    builtIn: true,
    export_stems: false,
    options: {
      render_mode: "subtitles_only",
      subs_only_transparent: true,
      codec: "prores_ks",
      resolution: "1920x1080",
      width: 1920,
      height: 1080,
      crf: 14,
      preset: "medium",
      fps: 60,
      use_source_fps: true,
      audio_codec: "aac",
      audio_bitrate: "192k",
      container: ".mov",
      audio_only: false,
      export_stems: false,
      stem_roles: [],
    },
  },
  {
    id: "preset_audio_stems_wav",
    name: "Audio Stems WAV",
    category: "Audio",
    builtIn: true,
    export_stems: true,
    options: {
      render_mode: "normal",
      subs_only_transparent: false,
      codec: "libx264",
      resolution: "1920x1080",
      width: 1920,
      height: 1080,
      crf: 18,
      preset: "medium",
      fps: 60,
      use_source_fps: true,
      audio_codec: "pcm_s16le",
      audio_bitrate: "1536k",
      container: ".wav",
      audio_only: true,
      export_stems: true,
      stem_roles: ["dialogue", "bgm", "game", "sfx"],
    },
  },
];

export function getAllRenderPresets(project) {
  ensureProjectVodFields(project);
  return [...BUILT_IN_RENDER_PRESETS, ...(project.render_presets || [])];
}

/** Triggered by R shortcut or toolbar button: turns active range or selected item into a Named TimelineRegion. */
export async function createRegionFromSelection(app, opts = {}) {
  if (!app?.project) return null;
  ensureProjectVodFields(app.project);
  let startMs = opts.startMs;
  let endMs = opts.endMs;
  if (startMs == null || endMs == null || endMs <= startMs) {
    if (app.loopInMs != null && app.loopOutMs != null && app.loopOutMs > app.loopInMs) {
      startMs = app.loopInMs;
      endMs = app.loopOutMs;
    } else {
      const { clips, subs } = collectSelectedTargets(app);
      const items = [...clips, ...subs];
      if (items.length > 0) {
        startMs = Math.min(...items.map((x) => x.start_ms));
        endMs = Math.max(...items.map((x) => x.end_ms));
      } else {
        startMs = Math.round(app.playheadMs || 0);
        endMs = Math.min(app.project.duration_ms || startMs + 10000, startMs + 10000);
      }
    }
  }
  const idx = app.project.regions.length + 1;
  const region = {
    id: uid("reg"),
    start_ms: Math.max(0, Math.round(startMs)),
    end_ms: Math.max(Math.round(startMs) + 200, Math.round(endMs)),
    label: opts.label || `Region ${String(idx).padStart(2, "0")}`,
    color: opts.color || REGION_COLORS[(idx - 1) % REGION_COLORS.length],
    notes: opts.notes || "",
    status: opts.status || "todo",
  };

  try {
    const res = await reqVodJson("/api/regions", {
      method: "POST",
      body: JSON.stringify({ op: "add", region_data: region }),
    });
    if (res?.ok && res?.state && typeof app.applyBackendState === "function") {
      app.applyBackendState(res.state);
      notifyStatus(app, `Created region "${region.label}"`, "ok");
      return region;
    }
  } catch {
    // Fallback local push + sync
  }
  app.project.regions.push(region);
  await commitOrSync(app, `Insert region: ${region.label}`);
  notifyStatus(app, `Created region "${region.label}" (${fmtShortTime(region.start_ms)}–${fmtShortTime(region.end_ms)})`, "ok");
  return region;
}

export function openRegionsAndBatchExportDialog(app, opts = {}) {
  ensureVodStyles();
  ensureProjectVodFields(app.project);
  const existing = document.getElementById("dlg-regions-batch");
  if (existing) existing.remove();

  let activeTab = opts.initialTab || "regions"; // "regions" | "queue" | "presets"
  const selectedRegionIds = new Set((app.project.regions || []).map((r) => r.id));
  let queueRunning = false;
  let queueCancelRequested = false;

  const dlg = el("dialog", { id: "dlg-regions-batch", class: "studio-dialog vod-dialog wide" });
  const tabsWrap = el("div", { class: "tab-bar", role: "tablist" });
  const contentWrap = el("div", { class: "dlg-body" });

  const syncQueueBackend = async (op, payload = {}) => {
    try {
      const res = await reqVodJson("/api/export/queue", {
        method: "POST",
        body: JSON.stringify({ op, ...payload }),
      });
      if (res?.ok && res?.state && typeof app.applyBackendState === "function") {
        app.applyBackendState(res.state);
        return true;
      }
    } catch {
      // Handled by local sync
    }
    return false;
  };

  const runBatchQueue = async () => {
    if (queueRunning) return;
    queueRunning = true;
    queueCancelRequested = false;
    render();
    for (const job of app.project.export_queue) {
      if (queueCancelRequested) break;
      if (job.status !== "queued") continue;
      job.status = "running";
      job.progress = 0.02;
      job.error = "";
      render();
      try {
        const reg = app.project.regions.find((r) => r.id === job.region_id);
        const renderOpts = {
          ...job.options,
          range_only: Boolean(reg),
          in_ms: reg ? reg.start_ms : 0,
          out_ms: reg ? reg.end_ms : app.project.duration_ms || 60000,
          export_stems: Boolean(job.export_stems || job.options?.export_stems),
        };
        const startRes = await api.exportStart(renderOpts, job.out_path || null);
        if (!startRes?.ok) {
          throw new Error(startRes?.message || "Export failed to start");
        }
        // Poll until complete
        let done = false;
        while (!done && !queueCancelRequested) {
          await new Promise((r) => setTimeout(r, 300));
          const st = await api.exportStatus();
          job.progress = Number(st?.progress || 0);
          render();
          if (!st?.active) {
            done = true;
            if (st?.last_message && st.last_message.toLowerCase().includes("error")) {
              throw new Error(st.last_message);
            }
          }
        }
        if (queueCancelRequested) {
          await api.exportCancel().catch(() => {});
          job.status = "canceled";
        } else {
          job.status = "done";
          job.progress = 1;
        }
      } catch (err) {
        job.status = "error";
        job.error = err.message || String(err);
      }
      render();
    }
    queueRunning = false;
    await commitOrSync(app, "Update export queue");
    render();
  };

  const renderRegionsTab = () => {
    const presets = getAllRenderPresets(app.project);
    let chosenPresetId = presets[0]?.id || "preset_yt_1080p60";

    const presetSel = el("select", { class: "select-input", style: "width:210px" },
      presets.map((p) => el("option", { value: p.id, text: `${p.name} (${p.category})` }))
    );
    presetSel.addEventListener("change", () => { chosenPresetId = presetSel.value; });

    const topActions = el("div", { class: "vod-row" }, [
      el("button", {
        class: "btn primary",
        html: `${ICONS.plus}<span>New Region from I/O (R)</span>`,
        onClick: async () => {
          const r = await createRegionFromSelection(app);
          if (r) selectedRegionIds.add(r.id);
          render();
        },
      }),
      el("span", { style: "flex:1" }),
      presetSel,
      el("button", {
        class: "btn",
        text: "Queue Selected Regions",
        disabled: app.project.regions.length === 0,
        onClick: async () => {
          const preset = presets.find((p) => p.id === chosenPresetId) || presets[0];
          const chosen = app.project.regions.filter((r) => selectedRegionIds.has(r.id));
          if (chosen.length === 0) {
            notifyStatus(app, "Check at least one region to queue", "err");
            return;
          }
          for (const reg of chosen) {
            const safeSlug = reg.label.replace(/[^a-z0-9_-]+/gi, "_").replace(/^_+|_+$/g, "") || reg.id;
            const job = {
              id: uid("job"),
              label: `${reg.label} · ${preset.name}`,
              region_id: reg.id,
              out_path: `${safeSlug}_${preset.name.replace(/[^a-z0-9]+/gi, "_")}${preset.options.container || ".mp4"}`,
              options: structuredClone(preset.options),
              export_stems: Boolean(preset.export_stems),
              status: "queued",
              progress: 0,
              error: "",
            };
            app.project.export_queue.push(job);
            await syncQueueBackend("add", { job });
          }
          await commitOrSync(app, `Queue ${chosen.length} region export(s)`);
          activeTab = "queue";
          render();
        },
      }),
    ]);

    const list = el("div", { class: "vod-list" });
    if (app.project.regions.length === 0) {
      list.appendChild(el("div", { style: "padding:16px;color:var(--text-dim);font-size:13px", text: "No named regions yet. Set In/Out points on the timeline and press R to create a named highlight region." }));
    } else {
      for (const reg of app.project.regions) {
        const chk = el("input", {
          type: "checkbox",
          checked: selectedRegionIds.has(reg.id),
          onChange: () => {
            if (chk.checked) selectedRegionIds.add(reg.id);
            else selectedRegionIds.delete(reg.id);
          },
        });
        const nameInp = el("input", {
          class: "text-input",
          style: "width:170px;height:28px",
          value: reg.label,
          "aria-label": "Region name",
          onChange: async () => {
            reg.label = nameInp.value.trim() || "Region";
            await commitOrSync(app, `Rename region: ${reg.label}`);
          },
        });
        const statusSel = el("select", { class: "select-input", style: "width:112px;height:28px" }, [
          el("option", { value: "todo", text: "To Review", selected: reg.status === "todo" }),
          el("option", { value: "approved", text: "Approved", selected: reg.status === "approved" }),
          el("option", { value: "rejected", text: "Rejected", selected: reg.status === "rejected" }),
        ]);
        statusSel.addEventListener("change", async () => {
          reg.status = statusSel.value;
          await commitOrSync(app, `Update region status: ${reg.label}`);
        });

        list.appendChild(
          el("div", { class: "vod-list-item" }, [
            chk,
            el("button", {
              class: "vod-color-dot",
              style: `background:${reg.color || "#4D9BFF"};border:none;cursor:pointer;padding:0`,
              "aria-label": "Cycle region color",
              "data-tip": "Cycle Region Color::Click to switch highlight badge color",
              onClick: async () => {
                const ci = REGION_COLORS.indexOf(reg.color);
                reg.color = REGION_COLORS[(ci + 1) % REGION_COLORS.length];
                await commitOrSync(app, "Change region color");
                render();
              },
            }),
            nameInp,
            el("span", { class: "mono panel-meta", text: `${fmtShortTime(reg.start_ms)} → ${fmtShortTime(reg.end_ms)}` }),
            statusSel,
            el("button", {
              class: "btn compact",
              text: "Loop",
              "data-tip": "Jump & Loop Region::Set timeline In/Out to this region and jump playhead",
              onClick: () => {
                app.loopInMs = reg.start_ms;
                app.loopOutMs = reg.end_ms;
                app.loopEnabled = true;
                seekTimeline(app, reg.start_ms);
                if (app.timeline?.renderPlayheadAndLoop) app.timeline.renderPlayheadAndLoop();
              },
            }),
            el("button", {
              class: "btn compact ghost icon-only",
              html: ICONS.trash,
              "aria-label": `Delete ${reg.label}`,
              onClick: async () => {
                try {
                  const res = await reqVodJson("/api/regions", {
                    method: "POST",
                    body: JSON.stringify({ op: "delete", region_id: reg.id }),
                  });
                  if (res?.ok && res?.state && typeof app.applyBackendState === "function") {
                    app.applyBackendState(res.state);
                    selectedRegionIds.delete(reg.id);
                    render();
                    return;
                  }
                } catch {
                  // Local delete fallback
                }
                app.project.regions = app.project.regions.filter((r) => r.id !== reg.id);
                selectedRegionIds.delete(reg.id);
                await commitOrSync(app, `Delete region: ${reg.label}`);
                render();
              },
            }),
          ])
        );
      }
    }
    contentWrap.append(topActions, list);
  };

  const renderQueueTab = () => {
    const presets = getAllRenderPresets(app.project);
    let quickPresetId = presets[0]?.id;
    const presetSel = el("select", { class: "select-input", style: "width:210px" },
      presets.map((p) => el("option", { value: p.id, text: p.name }))
    );
    presetSel.addEventListener("change", () => { quickPresetId = presetSel.value; });

    const bar = el("div", { class: "vod-row" }, [
      presetSel,
      el("button", {
        class: "btn",
        text: "+ Queue Full Timeline",
        onClick: async () => {
          const p = presets.find((x) => x.id === quickPresetId) || presets[0];
          const job = {
            id: uid("job"),
            label: `Full Timeline · ${p.name}`,
            region_id: null,
            out_path: `${(app.project.title || "Clippa").replace(/[^a-z0-9]+/gi, "_")}_${p.name.replace(/[^a-z0-9]+/gi, "_")}${p.options.container || ".mp4"}`,
            options: structuredClone(p.options),
            export_stems: Boolean(p.export_stems),
            status: "queued",
            progress: 0,
            error: "",
          };
          app.project.export_queue.push(job);
          await syncQueueBackend("add", { job });
          await commitOrSync(app, `Queue export: ${job.label}`);
          render();
        },
      }),
      el("span", { style: "flex:1" }),
      queueRunning
        ? el("button", {
            class: "btn danger",
            text: "Cancel Queue",
            onClick: async () => {
              queueCancelRequested = true;
              await syncQueueBackend("cancel", { job_id: "" });
              api.exportCancel().catch(() => {});
            },
          })
        : el("button", {
            class: "btn primary",
            text: "Start Batch Queue",
            disabled: !app.project.export_queue.some((j) => j.status === "queued"),
            onClick: () => runBatchQueue(),
          }),
      el("button", {
        class: "btn",
        text: "Clear Completed",
        onClick: async () => {
          const synced = await syncQueueBackend("clear_done");
          if (!synced) {
            app.project.export_queue = app.project.export_queue.filter(
              (j) => j.status !== "done" && j.status !== "canceled" && j.status !== "cancelled"
            );
            await commitOrSync(app, "Clear completed export jobs");
          }
          render();
        },
      }),
    ]);

    const list = el("div", { class: "vod-list" });
    if (app.project.export_queue.length === 0) {
      list.appendChild(el("div", { style: "padding:16px;color:var(--text-dim);font-size:13px", text: "Export queue is empty. Queue named regions or the full timeline with any render preset." }));
    } else {
      for (const job of app.project.export_queue) {
        const pct = Math.round((job.progress || 0) * 100);
        const isErrOrCanceled =
          job.status === "error" || job.status === "failed" || job.status === "canceled" || job.status === "cancelled";
        const pillCls =
          job.status === "done" ? "vod-pill ok" : isErrOrCanceled ? "vod-pill danger" : job.status === "running" ? "vod-pill warn" : "vod-pill";
        list.appendChild(
          el("div", { class: "vod-list-item", style: "flex-direction:column;align-items:stretch;gap:6px" }, [
            el("div", { class: "vod-row" }, [
              el("span", { style: "font-weight:600;flex:1", text: job.label }),
              el("span", { class: pillCls, text: job.status === "running" ? `Rendering ${pct}%` : job.status.toUpperCase() }),
              isErrOrCanceled
                ? el("button", {
                    class: "btn compact",
                    text: "Retry",
                    onClick: async () => {
                      const synced = await syncQueueBackend("retry", { job_id: job.id });
                      if (!synced) {
                        job.status = "queued";
                        job.progress = 0;
                        job.error = "";
                      }
                      render();
                    },
                  })
                : null,
              job.status !== "running"
                ? el("button", {
                    class: "btn compact ghost icon-only",
                    html: ICONS.trash,
                    "aria-label": `Remove ${job.label}`,
                    onClick: async () => {
                      const synced = await syncQueueBackend("remove", { job_id: job.id });
                      if (!synced) {
                        app.project.export_queue = app.project.export_queue.filter((j) => j.id !== job.id);
                        await commitOrSync(app, "Remove queued job");
                      }
                      render();
                    },
                  })
                : null,
            ]),
            el("div", { class: "panel-meta mono", text: job.error ? `Error: ${job.error}` : `Output: ${job.out_path || "Auto"}` }),
            job.status === "running" || job.status === "done"
              ? el("div", { class: "progress-track" }, [el("div", { class: "progress-fill", style: `width:${pct}%` })])
              : null,
          ])
        );
      }
    }
    contentWrap.append(bar, list);
  };

  const renderPresetsTab = () => {
    const nameInp = el("input", { class: "text-input", placeholder: "Preset name (e.g. Twitch 1440p60 NVENC)" });
    const resSel = el("select", { class: "select-input" }, [
      el("option", { value: "1920x1080", text: "1920 × 1080 (16:9)" }),
      el("option", { value: "1080x1920", text: "1080 × 1920 (Shorts 9:16)" }),
      el("option", { value: "2560x1440", text: "2560 × 1440 (1440p)" }),
      el("option", { value: "3840x2160", text: "3840 × 2160 (4K)" }),
    ]);
    const codecSel = el("select", { class: "select-input" }, [
      el("option", { value: "libx264", text: "H.264 (libx264)" }),
      el("option", { value: "h264_nvenc", text: "H.264 NVENC (GPU)" }),
      el("option", { value: "libvpx-vp9", text: "VP9 (WebM)" }),
      el("option", { value: "prores_ks", text: "ProRes 4444 (Alpha)" }),
    ]);
    const fpsSel = el("select", { class: "select-input" }, [
      el("option", { value: "60", text: "60 fps" }),
      el("option", { value: "30", text: "30 fps" }),
    ]);
    const stemsChk = el("input", { type: "checkbox", class: "switch-input", role: "switch" });

    const saveBtn = el("button", {
      class: "btn primary",
      text: "Save Custom Render Preset",
      onClick: async () => {
        const name = nameInp.value.trim();
        if (!name) { notifyStatus(app, "Enter a preset name first", "err"); return; }
        const [w, h] = resSel.value.split("x").map(Number);
        const codec = codecSel.value;
        const alpha = codec === "prores_ks";
        const preset = {
          id: uid("rpre"),
          name,
          category: "Custom",
          export_stems: stemsChk.checked,
          options: {
            render_mode: alpha ? "subtitles_only" : "normal",
            subs_only_transparent: alpha,
            codec,
            resolution: resSel.value,
            width: w,
            height: h,
            crf: 18,
            preset: "medium",
            fps: parseInt(fpsSel.value, 10),
            use_source_fps: false,
            audio_codec: stemsChk.checked ? "pcm_s16le" : "aac",
            audio_bitrate: "192k",
            container: stemsChk.checked ? ".wav" : alpha ? ".mov" : codec === "libvpx-vp9" ? ".webm" : ".mp4",
            audio_only: stemsChk.checked,
            export_stems: stemsChk.checked,
            stem_roles: stemsChk.checked ? ["dialogue", "bgm", "game", "sfx"] : [],
          },
        };
        try {
          const res = await reqVodJson("/api/presets/save", {
            method: "POST",
            body: JSON.stringify({ kind: "render", render_preset: preset }),
          });
          if (res?.ok && res?.state && typeof app.applyBackendState === "function") {
            app.applyBackendState(res.state);
            notifyStatus(app, `Saved render preset "${name}"`, "ok");
            render();
            return;
          }
        } catch {
          // Local save
        }
        app.project.render_presets.push(preset);
        await commitOrSync(app, `Save render preset: ${name}`);
        notifyStatus(app, `Saved render preset "${name}"`, "ok");
        render();
      },
    });

    const list = el("div", { class: "vod-list" });
    for (const p of getAllRenderPresets(app.project)) {
      list.appendChild(
        el("div", { class: "vod-list-item" }, [
          el("div", { style: "flex:1" }, [
            el("div", { style: "font-weight:600", text: p.name }),
            el("div", {
              class: "panel-meta mono",
              text: p.export_stems
                ? "Audio Stems WAV (Dialogue, Music, Game, SFX)"
                : `${p.options.resolution} · ${p.options.fps}fps · ${p.options.codec}${p.options.subs_only_transparent ? " · Alpha" : ""}`,
            }),
          ]),
          el("span", { class: "vod-pill", text: p.builtIn ? "Built-in" : "Custom" }),
          !p.builtIn
            ? el("button", {
                class: "btn compact ghost icon-only",
                html: ICONS.trash,
                "aria-label": `Delete preset ${p.name}`,
                onClick: async () => {
                  app.project.render_presets = app.project.render_presets.filter((x) => x.id !== p.id);
                  await commitOrSync(app, `Delete render preset: ${p.name}`);
                  render();
                },
              })
            : null,
        ])
      );
    }

    contentWrap.append(
      list,
      el("div", { class: "grid-2" }, [
        el("div", { class: "ctrl-row" }, [el("label", { class: "ctrl-label", text: "New Preset Name" }), nameInp]),
        el("div", { class: "ctrl-row" }, [el("label", { class: "ctrl-label", text: "Resolution" }), resSel]),
        el("div", { class: "ctrl-row" }, [el("label", { class: "ctrl-label", text: "Codec" }), codecSel]),
        el("div", { class: "ctrl-row" }, [el("label", { class: "ctrl-label", text: "Frame Rate" }), fpsSel]),
      ]),
      el("label", { class: "toggle-row" }, [el("span", { text: "Export Audio Stems WAV only" }), stemsChk]),
      el("div", { class: "vod-row" }, [saveBtn])
    );
  };

  const render = () => {
    tabsWrap.innerHTML = "";
    const tabs = [
      ["regions", `Regions (${app.project.regions.length})`],
      ["queue", `Batch Queue (${app.project.export_queue.length})`],
      ["presets", `Render Presets (${getAllRenderPresets(app.project).length})`],
    ];
    for (const [id, lbl] of tabs) {
      tabsWrap.appendChild(
        el("button", {
          class: "tab-btn" + (activeTab === id ? " active" : ""),
          role: "tab",
          "aria-selected": activeTab === id ? "true" : "false",
          text: lbl,
          onClick: () => { activeTab = id; render(); },
        })
      );
    }
    contentWrap.innerHTML = "";
    if (activeTab === "regions") renderRegionsTab();
    else if (activeTab === "queue") renderQueueTab();
    else renderPresetsTab();
  };

  dlg.append(
    el("div", { class: "dlg-header" }, [
      el("span", { class: "dlg-title", style: "display:inline-flex;align-items:center;gap:8px", html: `${ICONS.layers}<span>Regions, Batch Export &amp; Render Presets</span>` }),
      el("button", { class: "btn ghost icon-only", html: ICONS.close, "aria-label": "Close regions dialog", onClick: () => dlg.close() }),
    ]),
    tabsWrap,
    contentWrap,
    el("div", { class: "dlg-footer" }, [
      el("button", { class: "btn", text: "Close", onClick: () => dlg.close() }),
    ])
  );
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  document.body.appendChild(dlg);
  render();
  dlg.showModal();
  return dlg;
}

/* ==========================================================================
   5. SEARCHABLE TIMELINE INDEX (Clips, Captions, Markers, Regions, FX, Audio)
   ========================================================================== */
export function buildTimelineIndexItems(project) {
  ensureProjectVodFields(project);
  const trackById = new Map((project.tracks || []).map((t) => [t.id, t]));
  const assetById = new Map((project.assets || []).map((a) => [a.id, a]));
  const speakerById = new Map((project.speakers || []).map((s) => [s.id, s]));
  const items = [];

  for (const c of project.clips || []) {
    const tr = trackById.get(c.track_id);
    const asset = c.asset_id ? assetById.get(c.asset_id) : null;
    const isAudio = c.kind === "audio" || tr?.kind === "audio";
    const isFx = c.kind === "fx" || tr?.kind === "fx";
    const fxCount = (c.fx_chain?.length || 0) + (c.audio_fx?.length || 0);
    items.push({
      uid: `clip:${c.id}`,
      id: c.id,
      itemType: isFx ? "fx" : isAudio ? "audio" : "clip",
      secondaryTypes: [
        "clip",
        ...(isAudio || asset?.has_audio ? ["audio"] : []),
        ...(isFx || fxCount > 0 || c.color_wheels?.enabled || c.lut_path ? ["fx"] : []),
      ],
      label: c.label || asset?.name || "Clip",
      detail: `${tr?.name || "Track"}${asset ? ` · ${asset.name}` : ""}${fxCount ? ` · ${fxCount} FX` : ""}`,
      track_id: c.track_id || "",
      track_name: tr?.name || "",
      role: tr?.role || c.kind || "video",
      start_ms: c.start_ms || 0,
      end_ms: c.end_ms || 0,
      color: isAudio ? "#34D399" : isFx ? "#C084FC" : "#4D9BFF",
      badges: [
        ...(c.disabled ? ["Disabled"] : []),
        ...(c.locked ? ["Locked"] : []),
        ...(c.reversed ? ["Rev"] : []),
      ],
    });
  }

  for (const s of project.subtitles || []) {
    const tr = trackById.get(s.track_id);
    const sp = s.speaker_id ? speakerById.get(s.speaker_id) : null;
    items.push({
      uid: `caption:${s.id}`,
      id: s.id,
      itemType: "caption",
      secondaryTypes: ["caption"],
      label: s.text || "(Empty caption)",
      detail: `${tr?.name || "Captions"}${sp ? ` · ${sp.name}` : ""}`,
      track_id: s.track_id || "",
      track_name: tr?.name || "Captions",
      role: tr?.role || "dialogue",
      start_ms: s.start_ms || 0,
      end_ms: s.end_ms || 0,
      color: sp?.badge_color || "#4D9BFF",
      badges: [
        ...(s.scream_active ? ["Kinetic"] : []),
        ...(s.disabled ? ["Disabled"] : []),
      ],
    });
  }

  for (const m of project.markers || []) {
    items.push({
      uid: `marker:${m.id}`,
      id: m.id,
      itemType: "marker",
      secondaryTypes: ["marker"],
      label: m.label || "Marker",
      detail: `${m.kind ? m.kind.toUpperCase() : "Marker"}${m.notes ? ` · ${m.notes}` : ""}`,
      track_id: "",
      track_name: "Ruler",
      role: m.kind || "marker",
      start_ms: m.time_ms || 0,
      end_ms: m.time_ms || 0,
      color: m.color || "#E94560",
      badges: m.kind && m.kind !== "marker" ? [m.kind] : [],
    });
  }

  for (const r of project.regions || []) {
    items.push({
      uid: `region:${r.id}`,
      id: r.id,
      itemType: "region",
      secondaryTypes: ["region"],
      label: r.label || "Region",
      detail: `Region${r.notes ? ` · ${r.notes}` : ""}`,
      track_id: "",
      track_name: "Ruler",
      role: "region",
      start_ms: r.start_ms || 0,
      end_ms: r.end_ms || 0,
      color: r.color || "#4D9BFF",
      badges: r.status ? [r.status] : [],
    });
  }

  items.sort((a, b) => a.start_ms - b.start_ms);
  return items;
}

export function renderTimelineIndex(container, app, opts = {}) {
  if (!container || !app) return null;
  ensureVodStyles();
  ensureProjectVodFields(app.project);

  const state = opts._state || { q: "", type: "all", role: "all", trackId: "all" };
  container.innerHTML = "";
  const wrap = el("div", { class: "vod-index-wrap" });

  const searchInp = el("input", {
    type: "search",
    class: "text-input",
    placeholder: "Search clips, captions, markers, regions, FX, audio…",
    value: state.q,
    "aria-label": "Search timeline index",
  });

  const typePills = el("div", { class: "vod-row", style: "gap:4px" });
  const types = [
    ["all", "All"],
    ["clip", "Clips"],
    ["caption", "Captions"],
    ["marker", "Markers"],
    ["region", "Regions"],
    ["fx", "FX"],
    ["audio", "Audio"],
  ];

  const roleSel = el("select", { class: "select-input", style: "flex:1;height:28px", "aria-label": "Filter by role" }, [
    el("option", { value: "all", text: "All Roles" }),
    ...["dialogue", "sign_tl", "main_video", "pip", "fx", "bgm", "sfx", "marker", "region"].map((r) =>
      el("option", { value: r, text: r, selected: state.role === r })
    ),
  ]);
  const trackSel = el("select", { class: "select-input", style: "flex:1;height:28px", "aria-label": "Filter by track" }, [
    el("option", { value: "all", text: "All Tracks" }),
    ...(app.project.tracks || []).map((t) =>
      el("option", { value: t.id, text: t.name, selected: state.trackId === t.id })
    ),
  ]);
  const countEl = el("div", { class: "panel-meta mono" });
  const listEl = el("div", { class: "vod-index-list", role: "listbox", "aria-label": "Timeline index items" });

  const renderList = () => {
    const all = buildTimelineIndexItems(app.project);
    const q = state.q.trim().toLowerCase();
    const filtered = all.filter((item) => {
      if (state.type !== "all" && item.itemType !== state.type && !(item.secondaryTypes || []).includes(state.type)) {
        return false;
      }
      if (state.role !== "all" && item.role !== state.role) return false;
      if (state.trackId !== "all" && item.track_id !== state.trackId) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.detail.toLowerCase().includes(q) ||
        item.role.toLowerCase().includes(q) ||
        fmtShortTime(item.start_ms).includes(q)
      );
    });

    typePills.innerHTML = "";
    for (const [id, lbl] of types) {
      typePills.appendChild(
        el("button", {
          class: "btn compact" + (state.type === id ? " active" : ""),
          text: lbl,
          onClick: () => { state.type = id; renderList(); },
        })
      );
    }

    countEl.textContent = `Showing ${filtered.length} of ${all.length} timeline items`;
    listEl.innerHTML = "";
    if (filtered.length === 0) {
      listEl.appendChild(el("div", { style: "padding:14px;color:var(--text-dim);font-size:12.5px", text: "No timeline items match the current filters." }));
      return;
    }

    for (const item of filtered.slice(0, 300)) {
      const isSelected =
        (item.itemType === "caption" && app.selectedSubId === item.id) ||
        ((item.itemType === "clip" || item.itemType === "audio" || item.itemType === "fx") && app.selectedClipId === item.id);
      const row = el(
        "div",
        {
          class: "vod-list-item clickable" + (isSelected ? " selected" : ""),
          role: "option",
          "aria-selected": isSelected ? "true" : "false",
          onClick: () => {
            if (item.itemType === "caption") {
              if (typeof app.selectSub === "function") app.selectSub(item.id, true);
              else seekTimeline(app, item.start_ms);
            } else if (item.itemType === "clip" || item.itemType === "audio" || item.itemType === "fx") {
              app.selectedClipId = item.id;
              app.selectedSubId = null;
              if (item.track_id) app.activeTrackId = item.track_id;
              seekTimeline(app, item.start_ms);
              if (typeof app.renderAll === "function") app.renderAll();
            } else if (item.itemType === "region") {
              app.loopInMs = item.start_ms;
              app.loopOutMs = item.end_ms;
              app.loopEnabled = true;
              seekTimeline(app, item.start_ms);
              if (app.timeline?.renderPlayheadAndLoop) app.timeline.renderPlayheadAndLoop();
            } else {
              seekTimeline(app, item.start_ms);
            }
            if (typeof opts.onSelect === "function") opts.onSelect(item);
            renderList();
          },
        },
        [
          el("span", { class: "vod-color-dot", style: `background:${item.color}` }),
          el("div", { style: "flex:1;min-width:0" }, [
            el("div", { style: "font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis", text: item.label }),
            el("div", { class: "panel-meta", style: "white-space:nowrap;overflow:hidden;text-overflow:ellipsis", text: item.detail }),
          ]),
          ...item.badges.map((b) => el("span", { class: "vod-pill", text: b })),
          el("span", { class: "mono panel-meta", text: fmtShortTime(item.start_ms) }),
        ]
      );
      listEl.appendChild(row);
    }
  };

  searchInp.addEventListener("input", () => { state.q = searchInp.value; renderList(); });
  roleSel.addEventListener("change", () => { state.role = roleSel.value; renderList(); });
  trackSel.addEventListener("change", () => { state.trackId = trackSel.value; renderList(); });

  wrap.append(searchInp, typePills, el("div", { class: "vod-row" }, [roleSel, trackSel]), countEl, listEl);
  container.appendChild(wrap);
  renderList();
  return { refresh: renderList, focus: () => searchInp.focus(), state };
}

/* ==========================================================================
   6. TRUE MULTICAM / MULTI-POV TILED VIEWER (MulticamViewerPanel)
   ========================================================================== */
export class MulticamViewerPanel {
  constructor(app, containerEl = null) {
    this.app = app;
    this.container = null;
    this.groupId = null;
    this.activeAngleIdx = 0;
    this.switchMode = "cut"; // "cut" | "crossfade"
    this.crossfadeMs = 250;
    this.videoTiles = new Map(); // assetId -> <video>
    this._gridEl = null;
    this._statusEl = null;
    this._keyHandler = (ev) => {
      if (!this.container || this.container.hidden) return;
      const tag = ev.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const digit = /^[1-9]$/.test(ev.key) ? parseInt(ev.key, 10) : null;
      if (digit != null) {
        const grp = this.getActiveGroup();
        if (grp && digit <= grp.angles.length) {
          ev.preventDefault();
          this.switchAngle(digit - 1);
        }
      }
    };
    if (containerEl) this.mount(containerEl);
  }

  getActiveGroup() {
    ensureProjectVodFields(this.app?.project);
    const groups = this.app.project.multicam_groups || [];
    if (this.groupId) {
      const found = groups.find((g) => g.id === this.groupId);
      if (found) return found;
    }
    return groups[0] || null;
  }

  mount(containerEl) {
    ensureVodStyles();
    this.unmount();
    this.container = containerEl;
    if (!this.container) return;
    window.addEventListener("keydown", this._keyHandler);
    this.render();
  }

  unmount() {
    window.removeEventListener("keydown", this._keyHandler);
    for (const v of this.videoTiles.values()) {
      v.pause();
      v.removeAttribute("src");
      v.load();
    }
    this.videoTiles.clear();
    this.container = null;
  }

  destroy() {
    this.unmount();
  }

  async createGroupFromVideoAssets() {
    ensureProjectVodFields(this.app.project);
    const videos = (this.app.project.assets || []).filter((a) => a.kind === "video");
    if (videos.length === 0) {
      notifyStatus(this.app, "Import 2 or more video angles into Media Bin first", "err");
      return null;
    }
    const group = {
      id: uid("mc"),
      name: `Multicam ${this.app.project.multicam_groups.length + 1}`,
      angles: videos.slice(0, 9).map((a, idx) => ({
        asset_id: a.id,
        label: a.name || `Angle ${idx + 1}`,
        sync_offset_ms: a.sync_offset_ms || 0,
        audio_enabled: idx === 0,
      })),
      active_audio_angle: 0,
    };
    try {
      const res = await reqVodJson("/api/multicam", {
        method: "POST",
        body: JSON.stringify({
          op: "create",
          name: group.name,
          asset_ids: group.angles.map((a) => a.asset_id),
        }),
      });
      if (res?.ok && res?.state && typeof this.app.applyBackendState === "function") {
        this.app.applyBackendState(res.state);
        this.groupId = res.message || this.app.project.multicam_groups?.slice(-1)[0]?.id || group.id;
        this.render();
        return this.getActiveGroup();
      }
    } catch {
      // Local create
    }
    this.app.project.multicam_groups.push(group);
    this.groupId = group.id;
    await commitOrSync(this.app, `Create multicam group: ${group.name}`);
    this.render();
    return group;
  }

  /** Cross-correlate audio waveform peaks across angles against Angle 1 to estimate sync offsets automatically. */
  async syncAnglesByAudio() {
    const grp = this.getActiveGroup();
    if (!grp || grp.angles.length < 2) return;
    notifyStatus(this.app, "Synchronizing multicam angles by audio peaks…", "info");
    try {
      const res = await reqVodJson("/api/multicam", {
        method: "POST",
        body: JSON.stringify({ op: "sync_audio", group_id: grp.id }),
      });
      if (res?.ok && res?.state && typeof this.app.applyBackendState === "function") {
        this.app.applyBackendState(res.state);
        notifyStatus(this.app, "Synchronized multicam angles by audio", "ok");
        this.render();
        return;
      }
    } catch {
      // Waveform cross-correlation fallback
    }
    try {
      const spanMs = 30000;
      const bins = 300; // 100ms per bin
      const refWf = await api.waveformWindow(grp.angles[0].asset_id, 0, spanMs, bins);
      const ref = refWf?.peaks || [];
      if (ref.length > 20) {
        for (let aIdx = 1; aIdx < grp.angles.length; aIdx++) {
          const wf = await api.waveformWindow(grp.angles[aIdx].asset_id, 0, spanMs, bins);
          const p = wf?.peaks || [];
          if (p.length < 20) continue;
          let bestLag = 0;
          let bestScore = -Infinity;
          const maxLag = 50; // ±5s
          for (let lag = -maxLag; lag <= maxLag; lag++) {
            let score = 0;
            for (let i = 0; i < ref.length; i++) {
              const j = i + lag;
              if (j >= 0 && j < p.length) score += ref[i] * p[j];
            }
            if (score > bestScore) { bestScore = score; bestLag = lag; }
          }
          grp.angles[aIdx].sync_offset_ms = Math.round(bestLag * (spanMs / bins));
        }
        await commitOrSync(this.app, "Sync multicam angles by audio");
        notifyStatus(this.app, "Aligned multicam offsets using waveform peaks", "ok");
      }
    } catch {
      notifyStatus(this.app, "Adjust sync offset (ms) per angle manually if audio streams are silent", "info");
    }
    this.render();
  }

  /** Sync all tiled <video> elements to the studio playhead + each angle's sync_offset_ms. */
  syncToPlayhead(playheadMs, isPlaying = false, playbackRate = 1.0) {
    const grp = this.getActiveGroup();
    if (!grp) return;
    for (const angle of grp.angles) {
      const vid = this.videoTiles.get(angle.asset_id);
      if (!vid || vid.readyState < 1) continue;
      const targetSec = Math.max(0, (playheadMs + (angle.sync_offset_ms || 0)) / 1000);
      if (Math.abs(vid.currentTime - targetSec) > (isPlaying ? 0.25 : 0.04)) {
        vid.currentTime = targetSec;
      }
      vid.playbackRate = Math.max(0.25, Math.min(4, playbackRate || 1));
      if (isPlaying && vid.paused) vid.play().catch(() => {});
      else if (!isPlaying && !vid.paused) vid.pause();
    }
  }

  /** Hot-switch angle (0-based index) at current playhead as a hard cut OR overlap crossfade! */
  async switchAngle(angleIdx) {
    const grp = this.getActiveGroup();
    if (!grp || angleIdx < 0 || angleIdx >= grp.angles.length) return;
    const angle = grp.angles[angleIdx];
    this.activeAngleIdx = angleIdx;
    const ph = Math.max(0, Math.round(this.app?.playheadMs || 0));

    try {
      const res = await reqVodJson("/api/multicam", {
        method: "POST",
        body: JSON.stringify({
          op: "cut_angle",
          group_id: grp.id,
          angle_index: angleIdx,
          at_ms: ph,
          crossfade_ms: this.switchMode === "crossfade" ? Math.max(60, this.crossfadeMs) : 0,
        }),
      });
      if (res?.ok && res?.state && typeof this.app.applyBackendState === "function") {
        this.app.applyBackendState(res.state);
        notifyStatus(this.app, `Multicam switched to Angle ${angleIdx + 1}: ${angle.label}`, "ok");
        this.render();
        return;
      }
    } catch {
      // Deterministic client-side multicam cut/crossfade fallback
    }

    const proj = this.app.project;
    let videoTrack = proj.tracks.find((t) => t.kind === "video");
    if (!videoTrack) {
      videoTrack = { id: uid("trk_v"), name: "Multicam Video", kind: "video", role: "main_video", visible: true, muted: false, solo: false, locked: false, gain_db: 0 };
      proj.tracks.push(videoTrack);
    }

    const activeClip = proj.clips.find(
      (c) => c.track_id === videoTrack.id && c.start_ms <= ph && c.end_ms > ph
    );
    const xfade = this.switchMode === "crossfade" ? Math.max(60, this.crossfadeMs) : 0;

    if (activeClip) {
      const origEnd = activeClip.end_ms;
      const newStart = Math.max(activeClip.start_ms + 80, ph - Math.round(xfade * 0.5));
      activeClip.end_ms = Math.min(origEnd, ph + Math.round(xfade * 0.5));
      const nextClip = {
        ...structuredClone(activeClip),
        id: uid("clp"),
        asset_id: angle.asset_id,
        label: angle.label,
        multicam_group_id: grp.id,
        start_ms: newStart,
        end_ms: Math.max(newStart + 500, origEnd),
        source_in_ms: Math.max(0, newStart + (angle.sync_offset_ms || 0)),
      };
      proj.clips.push(nextClip);
      if (xfade > 0) {
        proj.overlaps.push({
          id: uid("ovl"),
          track_id: videoTrack.id,
          out_clip_id: activeClip.id,
          in_clip_id: nextClip.id,
          kind: "cross_dissolve",
          preset: "Default",
          video_curve: "smooth",
          audio_curve: "equal_power",
          params: {},
          progress_points: [],
        });
      }
    } else {
      proj.clips.push({
        id: uid("clp"),
        track_id: videoTrack.id,
        kind: "video",
        label: angle.label,
        asset_id: angle.asset_id,
        multicam_group_id: grp.id,
        start_ms: ph,
        end_ms: Math.max(ph + 5000, proj.duration_ms || ph + 10000),
        source_in_ms: Math.max(0, ph + (angle.sync_offset_ms || 0)),
        speed_rate: 1.0,
        opacity: 1.0,
        scale: 1.0,
      });
    }

    await commitOrSync(this.app, `Multicam ${this.switchMode}: Angle ${angleIdx + 1}`);
    notifyStatus(this.app, `Switched to Angle ${angleIdx + 1} (${angle.label}) at ${fmtTime(ph)}`, "ok");
    this.render();
  }

  /** Expand multicam group back into individual synchronized tracks! */
  async expandToTracks(groupId = null) {
    const grp = groupId
      ? (this.app.project.multicam_groups || []).find((g) => g.id === groupId)
      : this.getActiveGroup();
    if (!grp) return;

    try {
      const res = await reqVodJson("/api/multicam", {
        method: "POST",
        body: JSON.stringify({ op: "expand", group_id: grp.id }),
      });
      if (res?.ok && res?.state && typeof this.app.applyBackendState === "function") {
        this.app.applyBackendState(res.state);
        notifyStatus(this.app, `Expanded "${grp.name}" into ${grp.angles.length} tracks`, "ok");
        return;
      }
    } catch {
      // Client-side expand fallback
    }

    const proj = this.app.project;
    grp.angles.forEach((angle, idx) => {
      const asset = proj.assets.find((a) => a.id === angle.asset_id);
      const tr = {
        id: uid("trk_mc"),
        name: `${grp.name} · Angle ${idx + 1}`,
        kind: idx === 0 ? "video" : "overlay",
        role: idx === 0 ? "main_video" : "pip",
        visible: true,
        muted: !angle.audio_enabled,
        solo: false,
        locked: false,
        gain_db: 0,
      };
      proj.tracks.push(tr);
      proj.clips.push({
        id: uid("clp"),
        track_id: tr.id,
        kind: tr.kind,
        label: angle.label,
        asset_id: angle.asset_id,
        start_ms: Math.max(0, -(angle.sync_offset_ms || 0)),
        end_ms: Math.max(1000, (asset?.duration_ms || proj.duration_ms || 30000) - (angle.sync_offset_ms || 0)),
        source_in_ms: Math.max(0, angle.sync_offset_ms || 0),
        speed_rate: 1.0,
        opacity: 1.0,
        scale: 1.0,
      });
    });
    await commitOrSync(this.app, `Expand multicam "${grp.name}" to tracks`);
    notifyStatus(this.app, `Expanded "${grp.name}" into ${grp.angles.length} individual tracks`, "ok");
  }

  render() {
    if (!this.container) return;
    ensureProjectVodFields(this.app?.project);
    this.container.innerHTML = "";
    const grp = this.getActiveGroup();

    const root = el("div", { class: "vod-trimmer", role: "region", "aria-label": "Multicam Tiled Viewer" });

    const topBar = el("div", { class: "vod-trimmer-bar" }, [
      el("span", { class: "panel-title", style: "display:inline-flex;align-items:center;gap:6px", html: `${ICONS.grid}<span>Multicam</span>` }),
      el("button", {
        class: "btn compact",
        html: `${ICONS.plus}<span>New Group</span>`,
        "data-tip": "Create Multicam Group::Group all imported video angles into a synchronized multicam grid",
        onClick: () => this.createGroupFromVideoAssets(),
      }),
      grp
        ? el("button", {
            class: "btn compact",
            text: "Sync by Audio",
            "data-tip": "Auto-Sync by Audio::Estimate angle offsets using audio waveform cross-correlation",
            onClick: () => this.syncAnglesByAudio(),
          })
        : null,
      el("button", {
        class: "btn compact" + (this.switchMode === "cut" ? " active" : ""),
        text: "Hard Cut",
        onClick: () => { this.switchMode = "cut"; this.render(); },
      }),
      el("button", {
        class: "btn compact" + (this.switchMode === "crossfade" ? " active" : ""),
        text: `Crossfade (${this.crossfadeMs}ms)`,
        onClick: () => { this.switchMode = "crossfade"; this.render(); },
      }),
      el("span", { style: "flex:1" }),
      grp
        ? el("button", {
            class: "btn compact",
            text: "Expand to Tracks",
            "data-tip": "Expand Multicam::Convert multicam group back into individual synchronized tracks",
            onClick: () => this.expandToTracks(grp.id),
          })
        : null,
      (() => {
        const popped = Boolean(this.app?.popouts?.isPoppedOut("multicam"));
        return el("button", {
          class: "btn ghost compact icon-only" + (popped ? " active" : ""),
          html: popped ? SVG_DOCK : SVG_POPOUT,
          "aria-label": popped ? "Dock Multicam back into main window" : "Pop out Multicam into separate window",
          "data-tip": popped
            ? "Dock Multicam::Return Multicam Viewer back inside the main Studio window"
            : "Pop Out Multicam::Detach Multicam Viewer into a separate floating window (Sony Vegas style)",
          onClick: () => this.app?.popouts?.togglePopOut("multicam"),
        });
      })(),
    ]);

    root.appendChild(topBar);

    if (!grp) {
      root.appendChild(
        el("div", { style: "padding:20px;color:var(--text-dim);font-size:13px;text-align:center" }, [
          el("div", { text: "No Multicam Group yet. Import multiple POV video angles and click New Group." }),
        ])
      );
      this.container.appendChild(root);
      return;
    }

    const cols = grp.angles.length <= 4 ? 2 : 3;
    this._gridEl = el("div", {
      class: "vod-mc-grid",
      style: `grid-template-columns:repeat(${cols}, minmax(0, 1fr))`,
    });

    const useProxy = Boolean(this.app.project.prefs?.use_proxies);
    grp.angles.forEach((angle, idx) => {
      const asset = (this.app.project.assets || []).find((a) => a.id === angle.asset_id);
      let vid = this.videoTiles.get(angle.asset_id);
      if (!vid) {
        vid = document.createElement("video");
        vid.muted = true;
        vid.playsInline = true;
        vid.preload = "auto";
        vid.crossOrigin = "anonymous";
        if (asset) vid.src = getMediaUrl(asset, useProxy);
        this.videoTiles.set(angle.asset_id, vid);
      }

      const isActive = idx === this.activeAngleIdx;
      const tile = el(
        "div",
        {
          class: "vod-mc-tile" + (isActive ? " active" : ""),
          role: "button",
          tabIndex: 0,
          "aria-label": `Switch to Angle ${idx + 1}: ${angle.label}`,
          "data-tip": `Angle ${idx + 1} (${angle.label})|${idx + 1}|Click or press ${idx + 1} during playback to switch camera (${this.switchMode})`,
          onClick: () => this.switchAngle(idx),
        },
        [
          vid,
          el("div", { class: "vod-mc-badge" }, [
            el("span", { class: "kbd", text: String(idx + 1) }),
            el("span", { text: angle.label }),
            isActive ? el("span", { class: "vod-mc-live", text: "LIVE" }) : null,
          ]),
        ]
      );
      this._gridEl.appendChild(tile);
    });

    // Offset calibration bar
    const offsetsBar = el("div", { class: "vod-trimmer-bar" }, [
      el("span", { class: "panel-meta", text: "Offsets (ms):" }),
      ...grp.angles.map((angle, idx) => {
        const inp = el("input", {
          type: "number",
          class: "text-input mono",
          style: "width:76px;height:26px;padding:0 6px",
          value: String(angle.sync_offset_ms || 0),
          "aria-label": `Angle ${idx + 1} sync offset milliseconds`,
          onChange: async () => {
            angle.sync_offset_ms = parseInt(inp.value, 10) || 0;
            this.syncToPlayhead(this.app.playheadMs || 0, this.app.playing, this.app.playbackSpeed);
            await commitOrSync(this.app, `Adjust angle ${idx + 1} sync offset`);
          },
        });
        return el("label", { class: "vod-row", style: "gap:4px;font-size:12px" }, [`A${idx + 1}`, inp]);
      }),
    ]);

    this._statusEl = el("div", {
      class: "vod-impact-bar",
      text: `Press keys 1–${grp.angles.length} or click any tile while playing to hot-switch (${this.switchMode === "cut" ? "Hard Cut" : `Crossfade ${this.crossfadeMs}ms`}).`,
    });

    root.append(this._gridEl, offsetsBar, this._statusEl);
    this.container.appendChild(root);
    this.syncToPlayhead(this.app.playheadMs || 0, this.app.playing, this.app.playbackSpeed);
  }
}

/* ==========================================================================
   7. SELECTIVE PASTE EVENT ATTRIBUTES DIALOG (8 Exact Categories)
   ========================================================================== */
export const PASTE_ATTRIBUTE_CATEGORIES = [
  { id: "motion", label: "Track Motion", detail: "2D keyframes, anchor, shadow, glow & motion blur shutter" },
  { id: "text_style", label: "Text Style", detail: "Font, color swatches, strokes, shadows, backdrop box & kinetic pop" },
  { id: "crop", label: "Pan/Crop", detail: "Position, scale, rotation, crop margins, Ken Burns, 4-Corner Pin & Mask" },
  { id: "color", label: "Color & LUT", detail: "4-Way Color Wheels, Color Curves, .cube LUT, tint, vignette & saturation" },
  { id: "fx", label: "FX Chain", detail: "Stackable video FX chain, shake, pixelate & chroma key" },
  { id: "audio", label: "Audio EQ & Gain", detail: "Clip gain, pan, channel mode, invert phase, envelopes, 8-band EQ & audio FX" },
  { id: "speed", label: "Speed/Retime", detail: "Speed rate, speed segments, velocity curve, reverse, loop & preserve pitch" },
  { id: "transitions", label: "Transitions", detail: "Fade durations, fade curve shapes & fade-in/fade-out transitions" },
];

let copiedAttrClipboard = null; // { kind: "clip"|"sub", source: object, label: string }

export function copyEventAttributes(item, kind = "clip") {
  if (!item) return false;
  copiedAttrClipboard = {
    kind,
    label: item.label || item.text?.slice(0, 32) || item.id || "Event",
    source: structuredClone(item),
  };
  return true;
}

export function getCopiedEventAttributes() {
  return copiedAttrClipboard;
}

/** Pure helper that applies selected attribute categories from source onto target clips/captions. */
export function applyEventAttributes(source, targets, categories) {
  if (!source || !Array.isArray(categories) || categories.length === 0) return 0;
  const cats = new Set(categories);
  let count = 0;

  const copyKeys = (dst, src, keys) => {
    for (const k of keys) {
      if (src[k] !== undefined) dst[k] = structuredClone(src[k]);
    }
  };

  for (const dst of targets.clips || []) {
    if (dst.id === source.id) continue;
    if (cats.has("motion")) copyKeys(dst, source, ["motion", "motion_blur_shutter"]);
    if (cats.has("crop")) {
      copyKeys(dst, source, [
        "pos_x", "pos_y", "scale", "rotation_deg", "opacity",
        "zoom_mode", "zoom_target_scale", "zoom_focus_x", "zoom_focus_y",
        "crop_l", "crop_r", "crop_t", "crop_b",
        "corner_radius", "border_width", "border_color", "blend_mode",
        "ken_burns", "corner_pin", "mask",
      ]);
    }
    if (cats.has("color")) {
      copyKeys(dst, source, [
        "saturation", "contrast", "brightness", "tint_color", "tint_strength",
        "invert_cursed", "vignette_mode", "vignette_strength",
        "color_wheels", "color_curves", "lut_path", "lut_strength",
      ]);
    }
    if (cats.has("fx")) copyKeys(dst, source, ["fx_chain", "camera_shake", "pixelate", "chroma_key_mode", "chroma_tolerance"]);
    if (cats.has("audio")) {
      copyKeys(dst, source, [
        "gain_db", "pan", "audio_channel_mode", "invert_phase", "pitch_semitones",
        "volume_points", "pan_points", "eq_enabled", "eq_bands", "audio_fx",
      ]);
    }
    if (cats.has("speed")) {
      copyKeys(dst, source, [
        "speed_rate", "preserve_pitch", "speed_segments", "velocity_points",
        "reversed", "loop_extend", "freeze_frame_ms", "resample_mode",
      ]);
    }
    if (cats.has("transitions")) {
      copyKeys(dst, source, [
        "fade_in_ms", "fade_out_ms", "fade_in_curve", "fade_out_curve",
        "fade_in_transition", "fade_out_transition",
        "transition_in", "transition_in_ms", "transition_out", "transition_out_ms",
      ]);
    }
    count++;
  }

  for (const dst of targets.subs || []) {
    if (dst.id === source.id) continue;
    if (cats.has("motion")) copyKeys(dst, source, ["motion"]);
    if (cats.has("text_style") || cats.has("style")) copyKeys(dst, source, ["style_override", "scream_active", "speaker_id"]);
    if (cats.has("transitions")) {
      copyKeys(dst, source, [
        "fade_in_ms", "fade_out_ms", "fade_in_curve", "fade_out_curve",
        "fade_in_transition", "fade_out_transition",
      ]);
    }
    count++;
  }
  return count;
}

export function openPasteAttributesDialog(app, opts = {}) {
  ensureVodStyles();
  const existing = document.getElementById("dlg-paste-attrs");
  if (existing) existing.remove();

  const clipObj = opts.source || copiedAttrClipboard?.source || null;
  const sourceLabel = opts.sourceLabel || copiedAttrClipboard?.label || clipObj?.label || clipObj?.text?.slice(0, 28) || "None copied";
  const targets = opts.targets || collectSelectedTargets(app);
  const totalTargets = (targets.clips?.length || 0) + (targets.subs?.length || 0);

  const selectedCats = new Set(opts.defaultCategories || ["motion", "crop", "color", "fx", "audio", "transitions"]);

  const dlg = el("dialog", { id: "dlg-paste-attrs", class: "studio-dialog vod-dialog" });
  const grid = el("div", { class: "vod-check-grid" });
  const checkboxes = new Map();

  for (const cat of PASTE_ATTRIBUTE_CATEGORIES) {
    const chk = el("input", {
      type: "checkbox",
      checked: selectedCats.has(cat.id),
      onChange: () => {
        if (chk.checked) selectedCats.add(cat.id);
        else selectedCats.delete(cat.id);
        updateApplyBtn();
      },
    });
    checkboxes.set(cat.id, chk);
    grid.appendChild(
      el("label", { class: "vod-check-item" }, [
        chk,
        el("div", {}, [
          el("div", { style: "font-weight:600", text: cat.label }),
          el("div", { class: "vod-check-sub", text: cat.detail }),
        ]),
      ])
    );
  }

  const applyBtn = el("button", { class: "btn primary", text: "Paste Attributes" });
  const updateApplyBtn = () => {
    applyBtn.disabled = !clipObj || totalTargets === 0 || selectedCats.size === 0;
    applyBtn.textContent = `Apply ${selectedCats.size} Categor${selectedCats.size === 1 ? "y" : "ies"} to ${totalTargets} Item${totalTargets === 1 ? "" : "s"}`;
  };

  applyBtn.addEventListener("click", async () => {
    const categories = [...selectedCats];
    try {
      const res = await reqVodJson("/api/edit/batch", {
        method: "POST",
        body: JSON.stringify({
          op: "paste_attributes",
          source_clip_id: copiedAttrClipboard?.kind === "clip" ? clipObj.id : null,
          source_sub_id: copiedAttrClipboard?.kind === "sub" ? clipObj.id : null,
          clip_ids: (targets.clips || []).map((c) => c.id),
          sub_ids: (targets.subs || []).map((s) => s.id),
          categories,
        }),
      });
      if (res?.ok && res?.state && typeof app.applyBackendState === "function") {
        app.applyBackendState(res.state);
        notifyStatus(app, `Pasted ${categories.length} attribute categories onto ${totalTargets} item(s)`, "ok");
        dlg.close();
        return;
      }
    } catch {
      // Client-side exact fallback
    }
    const n = applyEventAttributes(clipObj, targets, categories);
    await commitOrSync(app, `Selective paste attributes (${n} items)`);
    notifyStatus(app, `Pasted ${categories.length} attribute categories onto ${n} item(s)`, "ok");
    dlg.close();
  });

  const body = el("div", { class: "dlg-body" }, [
    el("div", {
      class: "vod-impact-bar",
      text: clipObj
        ? `Source: "${sourceLabel}" → Target: ${targets.clips.length} clip(s), ${targets.subs.length} caption(s) selected.`
        : "Copy an event first (Ctrl+C or Copy Event Attributes), then select target events to paste onto.",
    }),
    el("div", { class: "vod-row" }, [
      el("button", {
        class: "btn compact",
        text: "Select All",
        onClick: () => {
          PASTE_ATTRIBUTE_CATEGORIES.forEach((c) => { selectedCats.add(c.id); checkboxes.get(c.id).checked = true; });
          updateApplyBtn();
        },
      }),
      el("button", {
        class: "btn compact",
        text: "Clear All",
        onClick: () => {
          selectedCats.clear();
          PASTE_ATTRIBUTE_CATEGORIES.forEach((c) => { checkboxes.get(c.id).checked = false; });
          updateApplyBtn();
        },
      }),
    ]),
    grid,
  ]);

  dlg.append(
    el("div", { class: "dlg-header" }, [
      el("span", { class: "dlg-title", text: "Selective Paste Event Attributes" }),
      el("button", { class: "btn ghost icon-only", html: ICONS.close, "aria-label": "Close paste attributes dialog", onClick: () => dlg.close() }),
    ]),
    body,
    el("div", { class: "dlg-footer" }, [
      el("button", { class: "btn", text: "Cancel", onClick: () => dlg.close() }),
      applyBtn,
    ])
  );
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  document.body.appendChild(dlg);
  updateApplyBtn();
  dlg.showModal();
  return dlg;
}

/* ==========================================================================
   8A. AUDITIONS CHOOSER (Alternate Takes per Clip — T / Shift+T)
   ========================================================================== */
function ensureAuditionSeed(clip) {
  if (!Array.isArray(clip.audition_takes)) clip.audition_takes = [];
  if (clip.audition_takes.length === 0) {
    clip.audition_takes.push({
      id: uid("tk"),
      label: "Original Take",
      asset_id: clip.asset_id || "",
      source_in_ms: clip.source_in_ms || 0,
      speed_rate: clip.speed_rate || 1.0,
      gain_db: clip.gain_db || 0.0,
      notes: "",
    });
    clip.active_take = 0;
  }
}

export async function cycleAuditionTake(app, clipId = null, delta = 1) {
  const id = clipId || app?.selectedClipId;
  const clip = (app?.project?.clips || []).find((c) => c.id === id);
  if (!clip || !Array.isArray(clip.audition_takes) || clip.audition_takes.length < 2) return false;
  const next = ((clip.active_take || 0) + delta + clip.audition_takes.length) % clip.audition_takes.length;
  const take = clip.audition_takes[next];
  clip.active_take = next;
  if (take.asset_id) clip.asset_id = take.asset_id;
  clip.source_in_ms = take.source_in_ms ?? clip.source_in_ms;
  clip.speed_rate = take.speed_rate ?? clip.speed_rate;
  clip.gain_db = take.gain_db ?? clip.gain_db;
  await commitOrSync(app, `Switch audition take: ${take.label}`);
  notifyStatus(app, `Active take: ${take.label} (${next + 1}/${clip.audition_takes.length})`, "ok");
  return true;
}

export function openAuditionsDialog(app, clipId = null) {
  ensureVodStyles();
  const id = clipId || app?.selectedClipId;
  const clip = (app?.project?.clips || []).find((c) => c.id === id);
  if (!clip) {
    notifyStatus(app, "Select a timeline clip to manage alternate Audition takes", "err");
    return null;
  }
  ensureAuditionSeed(clip);

  const existing = document.getElementById("dlg-auditions");
  if (existing) existing.remove();
  const dlg = el("dialog", { id: "dlg-auditions", class: "studio-dialog vod-dialog" });
  const listEl = el("div", { class: "vod-list" });
  const assetSel = el("select", { class: "select-input", style: "flex:1" },
    (app.project.assets || []).map((a) => el("option", { value: a.id, text: `${a.name} (${a.kind})` }))
  );
  const labelInp = el("input", { class: "text-input", style: "width:160px", placeholder: "Take label" });

  const activateTake = async (idx) => {
    const take = clip.audition_takes[idx];
    if (!take) return;
    try {
      const res = await reqVodJson("/api/audition", {
        method: "POST",
        body: JSON.stringify({ op: "switch", clip_id: clip.id, take_index: idx }),
      });
      if (res?.ok && res?.state && typeof app.applyBackendState === "function") {
        app.applyBackendState(res.state);
        render();
        return;
      }
    } catch {
      // Local activation
    }
    clip.active_take = idx;
    if (take.asset_id) clip.asset_id = take.asset_id;
    clip.source_in_ms = take.source_in_ms ?? clip.source_in_ms;
    clip.speed_rate = take.speed_rate ?? clip.speed_rate;
    clip.gain_db = take.gain_db ?? clip.gain_db;
    await commitOrSync(app, `Audition pick: ${take.label}`);
    render();
  };

  const render = () => {
    listEl.innerHTML = "";
    clip.audition_takes.forEach((tk, idx) => {
      const isAct = (clip.active_take || 0) === idx;
      const asset = (app.project.assets || []).find((a) => a.id === tk.asset_id);
      listEl.appendChild(
        el("div", { class: "vod-list-item clickable" + (isAct ? " selected" : ""), onClick: () => activateTake(idx) }, [
          isAct ? el("span", { class: "vod-pill ok", html: `${ICONS.check}<span>Active</span>` }) : el("span", { class: "vod-pill", text: `Take ${idx + 1}` }),
          el("div", { style: "flex:1;min-width:0" }, [
            el("div", { style: "font-weight:600", text: tk.label }),
            el("div", { class: "panel-meta mono", text: `${asset?.name || "Media"} · In ${fmtShortTime(tk.source_in_ms || 0)} · ${(tk.speed_rate || 1).toFixed(2)}× · ${(tk.gain_db || 0).toFixed(1)} dB` }),
          ]),
          clip.audition_takes.length > 1
            ? el("button", {
                class: "btn compact ghost icon-only",
                html: ICONS.trash,
                "aria-label": `Delete ${tk.label}`,
                onClick: async (ev) => {
                  ev.stopPropagation();
                  try {
                    const res = await reqVodJson("/api/audition", {
                      method: "POST",
                      body: JSON.stringify({ op: "remove_take", clip_id: clip.id, take_index: idx }),
                    });
                    if (res?.ok && res?.state && typeof app.applyBackendState === "function") {
                      app.applyBackendState(res.state);
                      render();
                      return;
                    }
                  } catch {
                    // Local fallback
                  }
                  clip.audition_takes.splice(idx, 1);
                  clip.active_take = Math.min(clip.active_take || 0, clip.audition_takes.length - 1);
                  await commitOrSync(app, `Remove audition take: ${tk.label}`);
                  render();
                },
              })
            : null,
        ])
      );
    });
  };

  const addBtn = el("button", {
    class: "btn primary",
    text: "+ Add Take",
    onClick: async () => {
      const take = {
        id: uid("tk"),
        label: labelInp.value.trim() || `Take ${clip.audition_takes.length + 1}`,
        asset_id: assetSel.value || clip.asset_id || "",
        source_in_ms: clip.source_in_ms || 0,
        speed_rate: clip.speed_rate || 1.0,
        gain_db: clip.gain_db || 0.0,
        notes: "",
      };
      labelInp.value = "";
      try {
        const res = await reqVodJson("/api/audition", {
          method: "POST",
          body: JSON.stringify({ op: "add_take", clip_id: clip.id, take }),
        });
        if (res?.ok && res?.state && typeof app.applyBackendState === "function") {
          app.applyBackendState(res.state);
          render();
          return;
        }
      } catch {
        // Local fallback
      }
      clip.audition_takes.push(take);
      await activateTake(clip.audition_takes.length - 1);
    },
  });

  const finalizeBtn = el("button", {
    class: "btn",
    text: "Finalize Active Pick",
    "data-tip": "Finalize Audition::Keep the active take and remove alternate takes from this slot",
    onClick: async () => {
      try {
        const res = await reqVodJson("/api/audition", {
          method: "POST",
          body: JSON.stringify({ op: "finalize", clip_id: clip.id }),
        });
        if (res?.ok && res?.state && typeof app.applyBackendState === "function") {
          app.applyBackendState(res.state);
          dlg.close();
          return;
        }
      } catch {
        // Local fallback
      }
      const cur = clip.audition_takes[clip.active_take || 0];
      clip.audition_takes = cur ? [cur] : [];
      clip.active_take = 0;
      await commitOrSync(app, "Finalize audition pick");
      dlg.close();
    },
  });

  dlg.append(
    el("div", { class: "dlg-header" }, [
      el("span", { class: "dlg-title", text: `Auditions — ${clip.label}` }),
      el("button", { class: "btn ghost icon-only", html: ICONS.close, "aria-label": "Close auditions", onClick: () => dlg.close() }),
    ]),
    el("div", { class: "dlg-body" }, [
      el("div", { class: "panel-meta", text: "Compare alternate takes in one clip slot. Use T / Shift+T on the timeline to cycle takes." }),
      listEl,
      el("div", { class: "vod-row" }, [labelInp, assetSel, addBtn]),
    ]),
    el("div", { class: "dlg-footer" }, [
      finalizeBtn,
      el("span", { style: "flex:1" }),
      el("button", { class: "btn primary", text: "Done", onClick: () => dlg.close() }),
    ])
  );
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  document.body.appendChild(dlg);
  render();
  dlg.showModal();
  return dlg;
}

/* ==========================================================================
   8B. REPLACE MEDIA HELPER (Preserves all edit properties!)
   ========================================================================== */
export function openReplaceMediaDialog(app, assetOrClipId = null) {
  ensureVodStyles();
  ensureProjectVodFields(app.project);
  const existing = document.getElementById("dlg-replace-media");
  if (existing) existing.remove();

  const assets = app.project.assets || [];
  let targetAsset = assets.find((a) => a.id === assetOrClipId);
  if (!targetAsset) {
    const clp = (app.project.clips || []).find((c) => c.id === (assetOrClipId || app.selectedClipId));
    if (clp) targetAsset = assets.find((a) => a.id === clp.asset_id);
  }
  if (!targetAsset) targetAsset = assets[0];

  const dlg = el("dialog", { id: "dlg-replace-media", class: "studio-dialog vod-dialog" });
  const srcSel = el("select", { class: "select-input" },
    assets.map((a) => el("option", { value: a.id, text: `${a.name} (${fmtShortTime(a.duration_ms || 0)})`, selected: targetAsset && a.id === targetAsset.id }))
  );
  const replSel = el("select", { class: "select-input" }, [
    el("option", { value: "__disk__", text: "Browse file on disk…" }),
    ...assets.map((a) => el("option", { value: a.id, text: `Swap to Media Bin: ${a.name} (${fmtShortTime(a.duration_ms || 0)})` })),
  ]);
  const warnEl = el("div", { class: "vod-impact-bar" });

  const updateWarning = () => {
    const orig = assets.find((a) => a.id === srcSel.value);
    const affected = (app.project.clips || []).filter((c) => c.asset_id === orig?.id);
    const repl = assets.find((a) => a.id === replSel.value);
    let msg = `Replaces media on ${affected.length} timeline clip(s) while preserving trims, Track Motion, Pan/Crop, Color/LUT, FX Chain, Audio EQ, and Speed.`;
    if (orig && repl) {
      const maxNeed = affected.reduce((m, c) => Math.max(m, (c.source_in_ms || 0) + (c.end_ms - c.start_ms) * (c.speed_rate || 1)), 0);
      if ((repl.duration_ms || 0) < maxNeed) {
        msg += ` Warning: replacement duration (${fmtShortTime(repl.duration_ms)}) is shorter than max used source range (${fmtShortTime(maxNeed)}).`;
      }
      if (Math.round(repl.fps || 0) !== Math.round(orig.fps || 0)) {
        msg += ` Note: FPS differs (${Math.round(orig.fps || 0)} → ${Math.round(repl.fps || 0)} fps).`;
      }
    }
    warnEl.textContent = msg;
  };
  srcSel.addEventListener("change", updateWarning);
  replSel.addEventListener("change", updateWarning);

  const replaceBtn = el("button", {
    class: "btn primary",
    html: `${ICONS.swap}<span>Replace Media</span>`,
    disabled: assets.length === 0,
    onClick: async () => {
      const origId = srcSel.value;
      const choice = replSel.value;
      if (!origId) return;
      if (choice === "__disk__") {
        try {
          const res = await reqVodJson("/api/media/replace", {
            method: "POST",
            body: JSON.stringify({ asset_id: origId, new_path: null }),
          });
          if (res?.ok && res?.state && typeof app.applyBackendState === "function") {
            app.applyBackendState(res.state);
            notifyStatus(app, res.warning ? `Replaced media (${res.warning})` : "Replaced media file while keeping all clip edits", "ok");
            dlg.close();
            return;
          }
        } catch (err) {
          notifyStatus(app, `Replace media error: ${err.message}`, "err");
        }
        return;
      }
      if (choice === origId) { dlg.close(); return; }
      const replAsset = assets.find((a) => a.id === choice);
      if (replAsset?.path) {
        try {
          const res = await reqVodJson("/api/media/replace", {
            method: "POST",
            body: JSON.stringify({ asset_id: origId, new_path: replAsset.path }),
          });
          if (res?.ok && res?.state && typeof app.applyBackendState === "function") {
            app.applyBackendState(res.state);
            notifyStatus(app, res.warning ? `Swapped media (${res.warning})` : "Swapped clip media while preserving edits", "ok");
            dlg.close();
            return;
          }
        } catch {
          // Local swap fallback
        }
      }
      for (const c of app.project.clips || []) {
        if (c.asset_id === origId) c.asset_id = choice;
      }
      await commitOrSync(app, "Replace media asset");
      notifyStatus(app, "Replaced media asset on timeline clips", "ok");
      dlg.close();
    },
  });

  dlg.append(
    el("div", { class: "dlg-header" }, [
      el("span", { class: "dlg-title", style: "display:inline-flex;align-items:center;gap:8px", html: `${ICONS.swap}<span>Replace Media</span>` }),
      el("button", { class: "btn ghost icon-only", html: ICONS.close, "aria-label": "Close replace media", onClick: () => dlg.close() }),
    ]),
    el("div", { class: "dlg-body" }, [
      el("div", { class: "ctrl-row" }, [el("label", { class: "ctrl-label", text: "Current Asset to Replace" }), srcSel]),
      el("div", { class: "ctrl-row" }, [el("label", { class: "ctrl-label", text: "Replacement Media" }), replSel]),
      warnEl,
    ]),
    el("div", { class: "dlg-footer" }, [
      el("button", { class: "btn", text: "Cancel", onClick: () => dlg.close() }),
      replaceBtn,
    ])
  );
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  document.body.appendChild(dlg);
  updateWarning();
  dlg.showModal();
  return dlg;
}

/* ==========================================================================
   8C. PROXY WORKFLOW HELPERS
   ========================================================================== */
export async function toggleProxyMode(app, enabled = null) {
  ensureProjectVodFields(app.project);
  const next = enabled != null ? Boolean(enabled) : !app.project.prefs.use_proxies;
  app.project.prefs.use_proxies = next;
  await commitOrSync(app, `Proxy playback ${next ? "ON" : "OFF"}`);
  notifyStatus(app, next ? "Proxy Mode ON (720p fast edit proxies where available)" : "Proxy Mode OFF (Original full-resolution media)", "ok");
  return next;
}

export async function generateProxyForAsset(app, assetId, maxHeight = 720) {
  ensureProjectVodFields(app.project);
  const asset = (app.project.assets || []).find((a) => a.id === assetId);
  if (!asset) return false;
  asset.proxy_status = "generating";
  notifyStatus(app, `Generating ${maxHeight}p edit proxy for ${asset.name}…`, "info");
  try {
    const res = await reqVodJson("/api/media/proxy", {
      method: "POST",
      body: JSON.stringify({ asset_id: assetId, max_height: maxHeight }),
    });
    if (res?.state && typeof app.applyBackendState === "function") {
      app.applyBackendState(res.state);
    }
    if (res?.ok) {
      asset.proxy_status = "ready";
      if (res.proxy_path) asset.proxy_path = res.proxy_path;
      notifyStatus(app, `Proxy ready for ${asset.name}`, "ok");
      return true;
    }
    asset.proxy_status = "error";
    notifyStatus(app, res?.message || `Proxy generation failed for ${asset.name}`, "err");
    return false;
  } catch (err) {
    asset.proxy_status = "error";
    notifyStatus(app, `Proxy generation failed: ${err.message}`, "err");
    return false;
  }
}

export function renderProxyControls(container, app) {
  if (!container || !app) return;
  ensureVodStyles();
  ensureProjectVodFields(app.project);
  container.innerHTML = "";
  const useProx = Boolean(app.project.prefs.use_proxies);
  const toggleBtn = el("button", {
    class: "btn compact" + (useProx ? " active" : ""),
    text: useProx ? "Proxy: ON" : "Proxy: OFF",
    "data-tip": "Proxy Playback Toggle::Switch live preview between 720p edit proxies and original media (final export always uses original)",
    onClick: async () => {
      await toggleProxyMode(app);
      renderProxyControls(container, app);
    },
  });
  container.appendChild(toggleBtn);
}

/* ==========================================================================
   8D. CRASH RECOVERY & MANUAL SAVE VERSION DIALOG (Ctrl+Alt+S)
   ========================================================================== */
export async function saveVersionSnapshot(app, label = "") {
  const now = new Date();
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const finalLabel = (label || "").trim() || `Version ${stamp}`;
  try {
    const res = await reqVodJson("/api/project/save-version", {
      method: "POST",
      body: JSON.stringify({ label: finalLabel }),
    });
    if (res?.ok) {
      if (res.state && typeof app.applyBackendState === "function") {
        app.applyBackendState(res.state);
      }
      notifyStatus(app, `Saved version snapshot: ${finalLabel}`, "ok");
      return res;
    }
    throw new Error(res?.message || "Save version failed");
  } catch (err) {
    // Graceful localStorage backup snapshot if backend endpoint is offline
    try {
      const key = "clippa-v2-local-versions";
      const prev = JSON.parse(localStorage.getItem(key) || "[]");
      prev.unshift({
        id: uid("ver"),
        label: finalLabel,
        timestamp: stamp,
        kind: "manual",
        project: structuredClone(app.project),
      });
      localStorage.setItem(key, JSON.stringify(prev.slice(0, 8)));
      notifyStatus(app, `Saved local snapshot: ${finalLabel}`, "ok");
      return { ok: true, local: true, label: finalLabel };
    } catch {
      notifyStatus(app, `Save version failed: ${err.message}`, "err");
      return { ok: false, error: err.message };
    }
  }
}

export async function fetchRecoveryList() {
  let serverItems = [];
  let hasUnclean = false;
  try {
    const res = await reqVodJson("/api/recovery/list");
    hasUnclean = Boolean(res?.has_unclean_session);
    const raw = Array.isArray(res?.snapshots) ? res.snapshots : Array.isArray(res?.items) ? res.items : Array.isArray(res) ? res : [];
    serverItems = raw.map((s) => ({
      ...s,
      unclean: hasUnclean && (s.kind === "autosave" || s.kind === "pre_op"),
      timestamp: s.timestamp || (s.created_at_ms ? new Date(s.created_at_ms).toLocaleString() : "Recent"),
    }));
  } catch {
    serverItems = [];
  }
  let localItems = [];
  try {
    localItems = JSON.parse(localStorage.getItem("clippa-v2-local-versions") || "[]").map((x) => ({
      ...x,
      local: true,
    }));
  } catch {
    localItems = [];
  }
  return [...serverItems, ...localItems];
}

/** Called at studio startup: shows recovery dialog ONLY if an unclean rolling recovery snapshot exists. */
export async function checkCrashRecovery(app) {
  let hasUncleanSession = false;
  try {
    const res = await reqVodJson("/api/recovery/list");
    hasUncleanSession = Boolean(res?.has_unclean_session);
  } catch {
    hasUncleanSession = false;
  }
  const snapshots = await fetchRecoveryList();
  const unclean = snapshots.filter((s) => !s.local && (s.unclean || hasUncleanSession));
  if (!hasUncleanSession && unclean.length === 0) return null;
  if (snapshots.filter((s) => !s.local).length === 0) return null;
  return openRecoveryAndVersionsDialog(app, { startupPrompt: true, initialSnapshots: snapshots });
}

export async function openRecoveryAndVersionsDialog(app, opts = {}) {
  ensureVodStyles();
  const existing = document.getElementById("dlg-recovery-versions");
  if (existing) existing.remove();

  let snapshots = opts.initialSnapshots || (await fetchRecoveryList());
  const dlg = el("dialog", { id: "dlg-recovery-versions", class: "studio-dialog vod-dialog" });
  const listEl = el("div", { class: "vod-list" });
  const labelInp = el("input", {
    class: "text-input",
    style: "flex:1",
    placeholder: "Version label (e.g. Before silence ripple / Rough cut v2)",
    "aria-label": "Manual version snapshot label",
  });

  const renderList = () => {
    listEl.innerHTML = "";
    if (snapshots.length === 0) {
      listEl.appendChild(el("div", { style: "padding:14px;color:var(--text-dim);font-size:13px", text: "No recovery or manual version snapshots found yet." }));
      return;
    }
    for (const snap of snapshots) {
      const badgeText =
        snap.unclean || snap.kind === "recovery"
          ? "Crash Recovery"
          : snap.kind === "version" || snap.kind === "manual"
          ? "Manual Version"
          : snap.kind === "pre_op"
          ? "Pre-Edit Safety"
          : "Autosave";
      const badgeCls = snap.unclean || snap.kind === "recovery" ? "vod-pill warn" : "vod-pill";
      listEl.appendChild(
        el("div", { class: "vod-list-item" }, [
          el("div", { style: "flex:1;min-width:0" }, [
            el("div", { style: "font-weight:600", text: snap.label || snap.title || snap.id }),
            el("div", { class: "panel-meta mono", text: `${snap.timestamp || snap.saved_at || "Recent"}${snap.clip_count != null ? ` · ${snap.clip_count} clips` : ""}` }),
          ]),
          el("span", { class: badgeCls, text: badgeText }),
          el("button", {
            class: "btn compact primary",
            text: "Restore",
            onClick: async () => {
              if (snap.local && snap.project) {
                app.project = structuredClone(snap.project);
                await commitOrSync(app, `Restore version: ${snap.label}`);
                notifyStatus(app, `Restored snapshot "${snap.label}"`, "ok");
                dlg.close();
                return;
              }
              try {
                const res = await reqVodJson("/api/recovery/restore", {
                  method: "POST",
                  body: JSON.stringify({ id: snap.id }),
                });
                if (!res?.ok) {
                  notifyStatus(app, res?.message || `Restore failed for "${snap.label || snap.id}"`, "err");
                  return;
                }
                if (res.state && typeof app.applyBackendState === "function") {
                  app.applyBackendState(res.state);
                }
                notifyStatus(app, `Restored snapshot "${snap.label || snap.id}"`, "ok");
                dlg.close();
              } catch (err) {
                notifyStatus(app, `Restore failed: ${err.message}`, "err");
              }
            },
          }),
          el("button", {
            class: "btn compact ghost",
            text: "Dismiss",
            onClick: async () => {
              if (snap.local) {
                const key = "clippa-v2-local-versions";
                const prev = JSON.parse(localStorage.getItem(key) || "[]").filter((x) => x.id !== snap.id);
                localStorage.setItem(key, JSON.stringify(prev));
              } else {
                await reqVodJson("/api/recovery/dismiss", {
                  method: "POST",
                  body: JSON.stringify({ id: snap.id }),
                }).catch(() => {});
              }
              snapshots = snapshots.filter((s) => s.id !== snap.id);
              renderList();
            },
          }),
        ])
      );
    }
  };

  const saveNowBtn = el("button", {
    class: "btn primary",
    text: "Save Version (Ctrl+Alt+S)",
    onClick: async () => {
      await saveVersionSnapshot(app, labelInp.value);
      labelInp.value = "";
      snapshots = await fetchRecoveryList();
      renderList();
    },
  });

  const body = el("div", { class: "dlg-body" }, [
    opts.startupPrompt
      ? el("div", { class: "vod-impact-bar", text: "An automatic recovery snapshot was found from a previous session. Restore it below or keep your current project." })
      : null,
    el("div", { class: "vod-row" }, [labelInp, saveNowBtn]),
    listEl,
  ]);

  dlg.append(
    el("div", { class: "dlg-header" }, [
      el("span", { class: "dlg-title", style: "display:inline-flex;align-items:center;gap:8px", html: `${ICONS.history}<span>${opts.startupPrompt ? "Crash Recovery &amp; Versions" : "Save Version &amp; Recovery Snapshots"}</span>` }),
      el("button", { class: "btn ghost icon-only", html: ICONS.close, "aria-label": "Close version dialog", onClick: () => dlg.close() }),
    ]),
    body,
    el("div", { class: "dlg-footer" }, [
      el("button", { class: "btn", text: opts.startupPrompt ? "Keep Current" : "Close", onClick: () => dlg.close() }),
    ])
  );
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  document.body.appendChild(dlg);
  renderList();
  dlg.showModal();
  return dlg;
}

/* ==========================================================================
   8E. WORKSPACE LAYOUT PRESETS (Default, VOD Logging, Captioning, Audio Mix, Color/FX)
   ========================================================================== */
export const WORKSPACE_STORAGE_KEY = "clippa-v2-workspace";

export const WORKSPACE_PRESETS = {
  default: {
    id: "default",
    name: "Default",
    description: "Balanced Library, Preview Stage, Inspector, and Multi-Track Timeline.",
    leftW: 320,
    rightW: 372,
    tlH: 324,
    leftCollapsed: false,
    rightCollapsed: false,
    leftTab: "captions",
    inspTab: "text",
    showSourceMonitor: false,
    showScopes: false,
    showMulticam: false,
  },
  vod_logging: {
    id: "vod_logging",
    name: "VOD Logging",
    description: "Source/Trimmer Monitor active with Media & Index library for rapid highlight triage.",
    leftW: 340,
    rightW: 310,
    tlH: 340,
    leftCollapsed: false,
    rightCollapsed: true,
    leftTab: "media",
    inspTab: "log",
    showSourceMonitor: true,
    showScopes: false,
    showMulticam: false,
  },
  captioning: {
    id: "captioning",
    name: "Captioning",
    description: "Wide Captions & Speakers library paired with Text Style Inspector.",
    leftW: 380,
    rightW: 384,
    tlH: 300,
    leftCollapsed: false,
    rightCollapsed: false,
    leftTab: "captions",
    inspTab: "text",
    showSourceMonitor: false,
    showScopes: false,
    showMulticam: false,
  },
  audio_mix: {
    id: "audio_mix",
    name: "Audio Mix",
    description: "Tall waveform timeline with wide 8-band Parametric EQ & Mixer Inspector.",
    leftW: 280,
    rightW: 430,
    tlH: 410,
    leftCollapsed: true,
    rightCollapsed: false,
    leftTab: "index",
    inspTab: "audio",
    showSourceMonitor: false,
    showScopes: false,
    showMulticam: false,
  },
  color_fx: {
    id: "color_fx",
    name: "Color/FX",
    description: "Large preview stage with Video Scopes and wide 4-Way Color Wheels / FX Chain Inspector.",
    leftW: 280,
    rightW: 430,
    tlH: 230,
    leftCollapsed: true,
    rightCollapsed: false,
    leftTab: "transitions",
    inspTab: "fx",
    showSourceMonitor: false,
    showScopes: true,
    showMulticam: false,
  },
};

export class WorkspaceLayoutManager {
  constructor(app, opts = {}) {
    this.app = app;
    this.storageKey = opts.storageKey || WORKSPACE_STORAGE_KEY;
    this.onChange = typeof opts.onChange === "function" ? opts.onChange : null;
    this.activeId = "default";
    try {
      const saved = typeof localStorage !== "undefined" ? localStorage.getItem(this.storageKey) : null;
      if (saved && WORKSPACE_PRESETS[saved]) this.activeId = saved;
    } catch {
      this.activeId = "default";
    }
  }

  getActivePreset() {
    return WORKSPACE_PRESETS[this.activeId] || WORKSPACE_PRESETS.default;
  }

  apply(presetId) {
    const preset = WORKSPACE_PRESETS[presetId] || WORKSPACE_PRESETS.default;
    this.activeId = preset.id;
    try {
      if (typeof localStorage !== "undefined") localStorage.setItem(this.storageKey, preset.id);
    } catch {
      // Ignore storage failures
    }

    if (typeof document !== "undefined") {
      const root = document.documentElement;
      root.style.setProperty("--left-w", `${preset.leftW}px`);
      root.style.setProperty("--right-w", `${preset.rightW}px`);
      root.style.setProperty("--tl-h", `${preset.tlH}px`);
      const dockL = document.getElementById("dock-left");
      const dockR = document.getElementById("dock-right");
      if (dockL) dockL.classList.toggle("collapsed", preset.leftCollapsed);
      if (dockR) dockR.classList.toggle("collapsed", preset.rightCollapsed);
      const btnL = document.getElementById("btn-toggle-left");
      const btnR = document.getElementById("btn-toggle-right");
      if (btnL) btnL.classList.toggle("active", !preset.leftCollapsed);
      if (btnR) btnR.classList.toggle("active", !preset.rightCollapsed);
    }

    if (this.app) {
      if (preset.leftTab) this.app.leftTab = preset.leftTab;
      if (preset.inspTab) this.app.inspTab = preset.inspTab;
      if (typeof this.app.renderAll === "function") this.app.renderAll();
      if (this.app.preview?.resizeCanvas) setTimeout(() => this.app.preview.resizeCanvas(), 40);
    }
    if (this.onChange) this.onChange(preset);
    notifyStatus(this.app, `Workspace: ${preset.name}`, "info");
    return preset;
  }
}

export function renderWorkspaceSwitcher(container, layoutManager) {
  if (!container || !layoutManager) return null;
  ensureVodStyles();
  container.innerHTML = "";
  const sel = el("select", {
    class: "select-input",
    style: "height:28px;padding:0 8px;width:136px",
    "aria-label": "Workspace layout preset",
    "data-tip": "Workspace Layout::Switch panel sizes and docks for VOD Logging, Captioning, Audio Mix, or Color/FX",
    onChange: () => layoutManager.apply(sel.value),
  });
  for (const preset of Object.values(WORKSPACE_PRESETS)) {
    sel.appendChild(
      el("option", {
        value: preset.id,
        text: preset.name,
        selected: preset.id === layoutManager.activeId,
      })
    );
  }
  container.appendChild(sel);
  return sel;
}

// =============================================================================
// 11. Local Visual Search & Sampled Thumbnail Tagging (Section 9E #2)
// =============================================================================

function classifyVisualFrame(imgData, prevLuma) {
  const d = imgData.data;
  const n = d.length / 4;
  let sumR = 0, sumG = 0, sumB = 0, sumL = 0, sumS = 0, skinPx = 0, edgeSum = 0;
  let motionAcc = 0;
  const lumaBuf = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const r = d[i * 4] / 255;
    const g = d[i * 4 + 1] / 255;
    const b = d[i * 4 + 2] / 255;
    sumR += r; sumG += g; sumB += b;
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    lumaBuf[i] = l;
    sumL += l;
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    sumS += mx > 0.01 ? (mx - mn) / mx : 0;
    if (r > 0.38 && g > 0.2 && b > 0.14 && r > g && r > b && r - g > 0.05) skinPx++;
    if (i > 0) edgeSum += Math.abs(l - lumaBuf[i - 1]);
    if (prevLuma) motionAcc += Math.abs(l - prevLuma[i]);
  }

  const avgR = sumR / n, avgG = sumG / n, avgB = sumB / n;
  const luma = sumL / n;
  const sat = sumS / n;
  const motion = prevLuma ? motionAcc / n : 0;
  const edge = edgeSum / n;

  const hex = `#${[avgR, avgG, avgB].map((v) => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, "0")).join("")}`;
  let domColor = "neutral";
  if (sat > 0.16) {
    if (avgR >= avgG && avgR >= avgB) domColor = avgG > avgB + 0.1 ? "warm" : "red";
    else if (avgG >= avgR && avgG >= avgB) domColor = "green";
    else domColor = "blue";
  }

  const tags = [domColor];
  if (luma < 0.22) tags.push("dark", "night");
  else if (luma > 0.72) tags.push("bright", "flash");
  else tags.push("midtone");
  if (sat > 0.42) tags.push("vivid", "colorful");
  else if (sat < 0.1) tags.push("monochrome");
  if (motion > 0.085) tags.push("action", "motion", "cut");
  else if (prevLuma && motion < 0.015) tags.push("static", "still");
  if (skinPx / n > 0.18) tags.push("character", "avatar", "face");
  if (edge > 0.08) tags.push("ui", "text", "detailed");

  return { tags, luma: Number(luma.toFixed(3)), sat: Number(sat.toFixed(3)), dominant_hex: hex, dominant_color: domColor, motion: Number(motion.toFixed(3)), lumaBuf };
}

export function openVisualSearchDialog(app, opts = {}) {
  ensureVodStyles();
  const project = ensureProjectVodFields(app?.project || {});
  const videoAssets = (project.assets || []).filter((a) => a.kind === "video");
  const thumbCache = new Map();

  const overlay = el("div", { class: "modal-overlay vod-modal" });
  const card = el("div", { class: "modal-card", style: "width:min(860px,94vw);max-height:86vh;display:flex;flex-direction:column;gap:10px" });

  let selectedAssetId = opts.assetId || videoAssets[0]?.id || "";
  let query = "";
  let indexing = false;

  const statusLbl = el("div", { class: "vod-meta", text: "Index sampled thumbnails locally (zero cloud calls) or search colors, brightness, motion & custom tags." });
  const assetSel = el("select", { class: "select-input", style: "height:30px;min-width:180px", "aria-label": "Source video asset" }, [
    ...(videoAssets.length
      ? videoAssets.map((a) => el("option", { value: a.id, text: a.name || a.id, selected: a.id === selectedAssetId }))
      : [el("option", { value: "", text: "No video assets loaded" })]),
  ]);
  const stepSel = el("select", { class: "select-input", style: "height:30px;width:110px", "aria-label": "Sample interval" }, [
    el("option", { value: "1000", text: "Every 1s" }),
    el("option", { value: "2000", text: "Every 2s", selected: true }),
    el("option", { value: "5000", text: "Every 5s" }),
    el("option", { value: "10000", text: "Every 10s" }),
  ]);
  const searchInp = el("input", {
    class: "text-input",
    type: "search",
    style: "flex:1;height:30px",
    placeholder: "Search visual tags: bright, dark, action, avatar, red, blue, ui, or custom note…",
    "aria-label": "Search visual index",
  });
  const grid = el("div", { style: "display:grid;grid-template-columns:repeat(auto-fill,minmax(168px,1fr));gap:10px;overflow-y:auto;padding:4px;min-height:220px;max-height:54vh" });

  const renderGrid = () => {
    grid.innerHTML = "";
    const asset = videoAssets.find((a) => a.id === selectedAssetId);
    if (!asset) {
      grid.appendChild(el("div", { class: "vod-empty", text: "Import a video asset first to run local Visual Search." }));
      return;
    }
    const items = Array.isArray(asset.visual_tags) ? asset.visual_tags : [];
    if (!items.length) {
      grid.appendChild(el("div", { class: "vod-empty", text: "Not indexed yet. Click 'Index Frames' to scan thumbnails locally." }));
      return;
    }
    const q = query.trim().toLowerCase();
    const filtered = q
      ? items.filter((it) => `${(it.tags || []).join(" ")} ${it.dominant_color || ""} ${it.notes || ""}`.toLowerCase().includes(q))
      : items;
    if (!filtered.length) {
      grid.appendChild(el("div", { class: "vod-empty", text: `No visual frames matched "${query}".` }));
      return;
    }

    for (const it of filtered.slice(0, 120)) {
      const key = `${asset.id}_${it.time_ms}`;
      const thumbUrl = thumbCache.get(key);
      const thumbBox = thumbUrl
        ? el("img", { src: thumbUrl, alt: fmtTime(it.time_ms), style: "width:100%;height:90px;object-fit:cover;border-radius:4px;display:block;background:#000" })
        : el("div", { style: `width:100%;height:90px;border-radius:4px;background:${it.dominant_hex || "#1e1f24"};display:flex;align-items:center;justify-content:center;font-family:var(--font-mono);font-size:12px;color:#fff;text-shadow:0 1px 2px #000`, text: fmtTime(it.time_ms) });

      const tagBtn = el("button", {
        type: "button",
        class: "btn compact",
        text: "+ Tag",
        style: "height:22px;padding:0 6px;font-size:12px",
        onClick: (ev) => {
          ev.stopPropagation();
          const note = window.prompt(`Add visual tag / note for ${fmtTime(it.time_ms)}:`, it.notes || "");
          if (note == null) return;
          it.notes = note.trim();
          commitOrSync(app, "Update visual search tag");
          renderGrid();
        },
      });
      const ioBtn = el("button", {
        type: "button",
        class: "btn compact",
        text: "I/O",
        style: "height:22px;padding:0 6px;font-size:12px",
        onClick: (ev) => {
          ev.stopPropagation();
          if (opts.sourceTrimmer) {
            opts.sourceTrimmer.loadAsset(asset.id, { seekMs: it.time_ms, inMs: Math.max(0, it.time_ms - 1500), outMs: it.time_ms + 3500 });
          } else {
            app.rangeInMs = Math.max(0, it.time_ms - 1500);
            app.rangeOutMs = it.time_ms + 3500;
            app.timeline?.render?.();
          }
          notifyStatus(app, `Visual match range set around ${fmtTime(it.time_ms)}`, "ok");
        },
      });

      const tile = el("div", {
        style: "display:flex;flex-direction:column;gap:5px;padding:7px;border-radius:6px;border:1px solid var(--border);background:var(--bg-elevated);cursor:pointer",
        onClick: () => {
          if (opts.sourceTrimmer && app?.sourceMonitorOpen) {
            opts.sourceTrimmer.loadAsset(asset.id, { seekMs: it.time_ms });
          } else {
            seekTimeline(app, it.time_ms);
          }
        },
      }, [
        thumbBox,
        el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:4px" }, [
          el("span", { style: "font-family:var(--font-mono);font-size:12px;color:var(--text)", text: fmtTime(it.time_ms) }),
          el("div", { style: "display:flex;gap:4px" }, [tagBtn, ioBtn]),
        ]),
        el("div", { style: "font-size:12px;color:var(--text-sec);white-space:nowrap;overflow:hidden;text-overflow:ellipsis", text: [...(it.tags || []).slice(0, 4), it.notes].filter(Boolean).join(" · ") }),
      ]);
      grid.appendChild(tile);
    }
  };

  const runLocalIndex = async () => {
    const asset = videoAssets.find((a) => a.id === selectedAssetId);
    if (!asset || indexing) return;
    indexing = true;
    statusLbl.textContent = `Indexing ${asset.name || asset.id} locally…`;
    try {
      const stepMs = Math.max(500, parseInt(stepSel.value, 10) || 2000);
      const vid = document.createElement("video");
      vid.muted = true;
      vid.preload = "auto";
      vid.crossOrigin = "anonymous";
      vid.src = getMediaUrl(asset, Boolean(app?.useProxies));
      await new Promise((res, rej) => {
        vid.onloadedmetadata = res;
        vid.onerror = () => rej(new Error("Could not load video for indexing"));
        setTimeout(() => rej(new Error("Timed out loading video")), 8000);
      });
      const durMs = Math.min(Math.round((vid.duration || (asset.duration_ms || 10000) / 1000) * 1000), 600000);
      const maxSamples = 90;
      const effStep = Math.max(stepMs, Math.ceil(durMs / maxSamples));
      const c = document.createElement("canvas");
      c.width = 160;
      c.height = 90;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      const results = [];
      let prevLuma = null;

      for (let t = 0; t <= durMs; t += effStep) {
        vid.currentTime = t / 1000;
        await new Promise((res) => {
          const onSeek = () => { vid.removeEventListener("seeked", onSeek); res(); };
          vid.addEventListener("seeked", onSeek, { once: true });
          setTimeout(res, 220);
        });
        ctx.drawImage(vid, 0, 0, c.width, c.height);
        const feat = classifyVisualFrame(ctx.getImageData(0, 0, c.width, c.height), prevLuma);
        prevLuma = feat.lumaBuf;
        thumbCache.set(`${asset.id}_${t}`, c.toDataURL("image/jpeg", 0.65));
        results.push({
          time_ms: t,
          tags: feat.tags,
          luma: feat.luma,
          sat: feat.sat,
          dominant_hex: feat.dominant_hex,
          dominant_color: feat.dominant_color,
          motion: feat.motion,
          notes: "",
        });
        statusLbl.textContent = `Indexed ${results.length} frame(s) (${fmtTime(t)} / ${fmtTime(durMs)})…`;
      }
      asset.visual_tags = results;
      await commitOrSync(app, "Index visual search frames");
      statusLbl.textContent = `Indexed ${results.length} visual frames on ${asset.name || asset.id}.`;
      renderGrid();
    } catch (err) {
      statusLbl.textContent = `Visual indexing failed: ${err.message || err}`;
    } finally {
      indexing = false;
    }
  };

  assetSel.addEventListener("change", () => { selectedAssetId = assetSel.value; renderGrid(); });
  searchInp.addEventListener("input", () => { query = searchInp.value; renderGrid(); });

  card.append(
    el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:8px" }, [
      el("h3", { style: "margin:0;font-size:15px", text: "Local Visual Search & Frame Index" }),
      el("button", { type: "button", class: "btn compact", text: "Close", onClick: () => overlay.remove() }),
    ]),
    el("div", { style: "display:flex;flex-wrap:wrap;gap:8px;align-items:center" }, [
      assetSel,
      stepSel,
      el("button", { type: "button", class: "btn primary compact", text: "Index Frames", onClick: runLocalIndex }),
      searchInp,
    ]),
    statusLbl,
    grid
  );
  overlay.appendChild(card);
  overlay.addEventListener("click", (e) => { if (e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);
  renderGrid();
  return overlay;
}
