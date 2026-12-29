// ClippaClippa v2 — Main Studio Controller
import { api, fmtTime } from "./api.js";
import { PreviewStage } from "./preview.js";
import { TimelineView } from "./timeline.js";
import { InspectorView, initTooltipSystem } from "./inspector.js";
import { TrackMotionPanel, defaultMotionConfig } from "./motion.js";

const SVG_PLAY = '<path d="M7 5l13 7-13 7z"/>';
const SVG_PAUSE = '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>';
const SVG_MOON = '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>';
const SVG_SUN = '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>';
const SVG_VOL_ON = '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/>';
const SVG_VOL_OFF = '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>';

function parseTimecode(raw) {
  const s = (raw || "").trim().replace(",", ".");
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(parseFloat(s) * 1000);
  const parts = s.split(":").map(Number);
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) return Math.round((parts[0] * 60 + parts[1]) * 1000);
  if (parts.length === 3) return Math.round((parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000);
  return null;
}

class ClippaStudio {
  constructor() {
    this.project = {
      version: "2.0",
      title: "Untitled Project",
      canvas_width: 1920,
      canvas_height: 1080,
      canvas_fps: 60,
      duration_ms: 60000,
      assets: [],
      speakers: [],
      tracks: [],
      subtitles: [],
      clips: [],
      markers: [],
      user_presets: [],
      default_style: {},
      audio_master: { master_volume: 1, hpf_hz: 90, scream_compressor: true, normalize_lufs: true },
    };
    this.presets = [];
    this.systemFonts = [];
    this.activityLog = [];
    this.undoItems = [];
    this.overlappingIds = [];
    this.canUndo = false;
    this.canRedo = false;
    this.dirty = false;

    this.activeTrackId = "trk_s1";
    this.selectedSubId = null;
    this.selectedClipId = null;
    this.playheadMs = 0;
    this.playing = false;
    this.playbackSpeed = 1.0;
    this.volume = 1.0;
    this.muted = false;
    this.snapEnabled = true;
    this.showSafeGuides = false;
    this.alphaGrid = false;
    this.loopInMs = null;
    this.loopOutMs = null;
    this.loopEnabled = false;

    this.leftTab = "captions";
    this.inspTab = "text";
    this.theme = localStorage.getItem("clippa-theme") || "amoled";

    this.tmDrawer = document.getElementById("tm-drawer");
    this.splitTm = document.getElementById("split-tm");

    this.motionPanel = new TrackMotionPanel(this);
    this.preview = new PreviewStage(this);
    this.timeline = new TimelineView(this);
    this.inspector = new InspectorView(this);

    this.exportTimer = null;
    this.whTimer = null;
    this.lastFrameTs = performance.now();
  }

  /** Centralized error boundary for all async backend actions. */
  async runAction(label, fn) {
    try {
      return await fn();
    } catch (err) {
      const msg = err?.message || String(err);
      this.setStatus(`${label} failed: ${msg}`, "err");
      this.activityLog.push({ time_str: fmtTime(this.playheadMs), tone: "err", title: `${label} Failed`, detail: msg });
      document.getElementById("log-count").textContent = String(this.activityLog.length);
      return null;
    }
  }

  async init() {
    initTooltipSystem();
    this.applyTheme(this.theme, false);
    this.wireChrome();
    this.wireMenus();
    this.wireSplitters();
    this.wireKeyboard();
    this.wireDialogs();

    await this.runAction("Connect", async () => {
      const st = await api.bootstrap();
      this.applyBackendState(st, true);
      if (this.project.subtitles.length > 0) {
        this.selectedSubId = this.project.subtitles[0].id;
        this.playheadMs = Math.max(0, this.project.subtitles[0].start_ms + 300);
        this.preview.seek(this.playheadMs);
      }
      if (this.project.duration_ms > 300000 && this.project.subtitles.length > 0) {
        this.timeline.zoomToWindow(30000, this.playheadMs);
      } else {
        this.timeline.fit();
      }
      this.renderAll();
    });

    const loop = (ts) => {
      const dt = Math.min(100, ts - this.lastFrameTs);
      this.lastFrameTs = ts;
      this.preview.tick(dt);
      this.timeline.renderPlayheadAndLoop();
      this.updateTimecodeUI();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  applyBackendState(st, firstLoad = false) {
    if (!st) return;
    const prevDur = this.project.duration_ms;
    this.project = st.project || this.project;
    if (st.presets?.length) this.presets = st.presets;
    if (st.system_fonts?.length) this.systemFonts = st.system_fonts;
    this.activityLog = st.activity_log || [];
    this.undoItems = st.undo_items || [];
    this.overlappingIds = st.overlapping_ids || [];
    this.canUndo = Boolean(st.can_undo);
    this.canRedo = Boolean(st.can_redo);
    this.volume = this.project.audio_master?.master_volume ?? this.volume;

    document.getElementById("btn-undo").disabled = !this.canUndo;
    document.getElementById("btn-redo").disabled = !this.canRedo;
    document.getElementById("log-count").textContent = String(this.activityLog.length);
    document.getElementById("stage-res").textContent = `${this.project.canvas_width}×${this.project.canvas_height} · ${Math.round(this.project.canvas_fps)} fps`;

    const titleInp = document.getElementById("proj-title");
    if (document.activeElement !== titleInp) titleInp.value = this.project.title || "Untitled Project";
    document.getElementById("dirty-dot").hidden = !this.dirty;

    if (this.activityLog.length > 0) {
      const last = this.activityLog[this.activityLog.length - 1];
      this.setStatus(last.detail ? `${last.title} — ${last.detail}` : last.title, last.tone || "info");
    }

    this.preview.syncMediaSource(this.project);
    this.preview.applyVolume();
    if (firstLoad || prevDur !== this.project.duration_ms) this.timeline.fit();
    this.renderAll();
  }

  setStatus(txt, tone = "info") {
    const el = document.getElementById("status-line");
    el.textContent = txt || "Ready";
    el.className = "status-pill" + (tone === "err" ? " err" : tone === "ok" ? " ok" : "");
  }

  renderAll() {
    this.inspector.renderLeft();
    this.inspector.renderRight();
    this.timeline.render();
    this.preview.renderOverlay();
    this.refreshMotionViews();
    this.updateTransportUI();
    this.updateTimecodeUI();
  }

  refreshMotionViews() {
    if (!this.tmDrawer.hidden) this.motionPanel.renderIntoDrawer(this.tmDrawer);
  }

  toggleTrackMotionDrawer(forceState = null) {
    const open = forceState != null ? Boolean(forceState) : this.tmDrawer.hidden;
    this.tmDrawer.hidden = !open;
    this.splitTm.hidden = !open;
    document.body.classList.toggle("tm-open", open);
    document.getElementById("btn-toggle-tm").classList.toggle("active", open);
    if (open) {
      this.motionPanel.renderIntoDrawer(this.tmDrawer);
    }
    setTimeout(() => this.preview.resizeCanvas(), 40);
  }

  openTrackMotion(scope, targetId = null, openWide = false) {
    this.motionPanel.scope = scope;
    if (scope === "track" && targetId) {
      this.motionPanel.targetTrackId = targetId;
      this.activeTrackId = targetId;
    }
    this.motionPanel.selectedKfIdx = 0;
    this.inspTab = "motion";
    document.getElementById("dock-right").classList.remove("collapsed");
    document.getElementById("btn-toggle-right").classList.add("active");
    if (openWide) this.toggleTrackMotionDrawer(true);
    this.inspector.renderRight();
    this.refreshMotionViews();
  }

  updateTransportUI() {
    document.getElementById("play-label").textContent = this.playing ? "Pause" : "Play";
    document.getElementById("play-icon").innerHTML = this.playing ? SVG_PAUSE : SVG_PLAY;
    document.getElementById("btn-speed").textContent = `${this.playbackSpeed.toFixed(1)}×`;
    document.getElementById("vol-slider").value = String(this.volume);
    document.getElementById("vol-pct").textContent = this.muted ? "Mute" : `${Math.round(this.volume * 100)}%`;
    document.getElementById("mute-icon").innerHTML = this.muted || this.volume <= 0 ? SVG_VOL_OFF : SVG_VOL_ON;
    const lb = document.getElementById("loop-badge");
    if (this.loopEnabled && this.loopInMs != null && this.loopOutMs != null) {
      lb.hidden = false;
      lb.setAttribute("data-tip", `Loop Active::Repeating ${fmtTime(this.loopInMs)} → ${fmtTime(this.loopOutMs)}`);
    } else {
      lb.hidden = true;
    }
    document.getElementById("btn-tl-loop").classList.toggle("active", this.loopEnabled);
    document.getElementById("btn-tl-snap").classList.toggle("active", this.snapEnabled);
    document.getElementById("btn-safe-guides").classList.toggle("active", this.showSafeGuides);
    document.getElementById("btn-alpha-grid").classList.toggle("active", this.alphaGrid);
    document.getElementById("stage-frame").classList.toggle("alpha-grid", this.alphaGrid);
  }

  updateTimecodeUI() {
    const tcEl = document.getElementById("tc-now");
    if (tcEl && tcEl.tagName === "BUTTON") {
      const forceH = (this.project.duration_ms || 0) >= 3600000;
      tcEl.textContent = fmtTime(this.playheadMs, forceH);
      document.getElementById("tc-dur").textContent = fmtTime(this.project.duration_ms || 60000, forceH);
    }
  }

  async commitProject(label = "Edit", recordHistory = true) {
    this.dirty = true;
    await this.runAction(label, async () => {
      const st = await api.syncProject(this.project, label, recordHistory);
      this.applyBackendState(st);
    });
  }

  applyTheme(theme, notifyNative = true) {
    this.theme = theme === "light" ? "light" : "amoled";
    document.documentElement.dataset.theme = this.theme;
    localStorage.setItem("clippa-theme", this.theme);
    const icon = document.getElementById("theme-icon");
    if (icon) icon.innerHTML = this.theme === "amoled" ? SVG_MOON : SVG_SUN;
    document.getElementById("btn-theme").setAttribute(
      "data-tip",
      this.theme === "amoled" ? "Theme: AMOLED Dark::Click to switch to Paper Light mode" : "Theme: Paper Light::Click to switch to neutral AMOLED Dark mode"
    );
    this.timeline.renderRuler();
    this.timeline.renderWaveform();
    this.refreshMotionViews();
    if (notifyNative) api.setWindowTheme(this.theme === "amoled").catch(() => {});
  }

  selectSub(id, seek = true) {
    this.selectedSubId = id;
    this.selectedClipId = null;
    const sub = this.project.subtitles.find((s) => s.id === id);
    if (sub) {
      if (sub.track_id) this.activeTrackId = sub.track_id;
      if (seek) { this.preview.seek(sub.start_ms); this.timeline.ensurePlayheadVisible(); }
    }
    this.inspector.renderLeft();
    this.inspector.renderRight();
    this.timeline.render();
    this.preview.renderOverlay();
    this.refreshMotionViews();
  }

  addCaption() {
    const id = `sub_${Date.now()}`;
    const start = Math.round(this.playheadMs);
    const end = start + 2500;
    const tr =
      this.project.tracks.find((t) => t.id === this.activeTrackId && t.kind === "subtitle") ||
      this.project.tracks.find((t) => t.kind === "subtitle");
    this.project.subtitles.push({
      id,
      start_ms: start,
      end_ms: end,
      text: "New caption",
      speaker_id: this.project.speakers[0]?.id || null,
      track_id: tr?.id || "trk_s1",
      scream_active: false,
      fade_in_ms: 120,
      fade_out_ms: 120,
      motion: defaultMotionConfig(),
    });
    if (end > this.project.duration_ms) this.project.duration_ms = end;
    this.selectedSubId = id;
    this.commitProject("Add caption");
  }

  chainCaption() {
    const cur = this.project.subtitles.find((s) => s.id === this.selectedSubId);
    if (!cur) return this.addCaption();
    const dur = Math.max(1000, cur.end_ms - cur.start_ms);
    const id = `sub_${Date.now()}`;
    this.project.subtitles.push({
      id,
      start_ms: cur.end_ms,
      end_ms: cur.end_ms + dur,
      text: "",
      speaker_id: cur.speaker_id,
      track_id: cur.track_id,
      fade_in_ms: 0,
      fade_out_ms: 0,
      motion: defaultMotionConfig(),
    });
    this.selectedSubId = id;
    this.preview.seek(cur.end_ms);
    this.commitProject("Chain caption");
    setTimeout(() => this.inspector.subEditor.focus(), 40);
  }

  dupCaption() {
    const cur = this.project.subtitles.find((s) => s.id === this.selectedSubId);
    if (!cur) return;
    const dur = Math.max(800, cur.end_ms - cur.start_ms);
    const copy = structuredClone(cur);
    copy.id = `sub_${Date.now()}`;
    copy.start_ms = cur.end_ms;
    copy.end_ms = cur.end_ms + dur;
    this.project.subtitles.push(copy);
    this.selectedSubId = copy.id;
    this.commitProject("Duplicate caption");
  }

  mergeCaption() {
    const idx = this.project.subtitles.findIndex((s) => s.id === this.selectedSubId);
    if (idx < 0 || idx >= this.project.subtitles.length - 1) return;
    const a = this.project.subtitles[idx];
    const b = this.project.subtitles[idx + 1];
    a.end_ms = Math.max(a.end_ms, b.end_ms);
    a.text = [a.text, b.text].filter(Boolean).join("\n");
    this.project.subtitles.splice(idx + 1, 1);
    this.commitProject("Merge captions");
  }

  deleteSelected() {
    if (this.selectedSubId) {
      this.project.subtitles = this.project.subtitles.filter((s) => s.id !== this.selectedSubId);
      this.selectedSubId = null;
      this.commitProject("Delete caption (Ctrl+Z to undo)");
    } else if (this.selectedClipId) {
      const clip = this.project.clips.find((c) => c.id === this.selectedClipId);
      const videoCount = this.project.clips.filter((c) => c.kind === "video").length;
      if (clip?.kind === "video" && videoCount <= 1) {
        if (!window.confirm("Delete the only main video clip from the timeline? You can undo with Ctrl+Z.")) return;
      }
      this.project.clips = this.project.clips.filter((c) => c.id !== this.selectedClipId);
      this.selectedClipId = null;
      this.commitProject("Delete clip (Ctrl+Z to undo)");
    }
  }

  insertAssetAtPlayhead(ast) {
    const kind = ast.kind === "image" ? "overlay" : ast.kind === "audio" ? "audio" : "video";
    const tr = this.project.tracks.find((t) => t.kind === kind) || this.project.tracks[0];
    if (!tr) return;
    const dur = Math.max(2000, ast.duration_ms || 5000);
    this.project.clips.push({
      id: `clp_${Date.now()}`,
      track_id: tr.id,
      kind,
      label: ast.name,
      asset_id: ast.id,
      start_ms: Math.round(this.playheadMs),
      end_ms: Math.round(this.playheadMs + dur),
      source_in_ms: 0,
      scale: 1, pos_x: 0, pos_y: 0, rotation_deg: 0, opacity: 1,
      saturation: 1, contrast: 1, brightness: 0, fade_in_ms: 15, fade_out_ms: 15,
    });
    if (this.playheadMs + dur > this.project.duration_ms) this.project.duration_ms = Math.round(this.playheadMs + dur);
    this.commitProject(`Insert ${ast.name}`);
  }

  removeAsset(assetId) {
    this.project.assets = this.project.assets.filter((a) => a.id !== assetId);
    this.project.clips = this.project.clips.filter((c) => c.asset_id !== assetId);
    this.commitProject("Remove media asset");
  }

  async splitAtCursor() {
    await this.runAction("Split", async () => {
      const res = await api.split({
        playhead_ms: Math.round(this.playheadMs),
        selected_sub_id: this.selectedSubId,
        selected_clip_id: this.selectedClipId,
        active_track_id: this.activeTrackId,
      });
      if (res.new_sub_id) this.selectedSubId = res.new_sub_id;
      if (res.new_clip_id) this.selectedClipId = res.new_clip_id;
      this.applyBackendState(res.state);
    });
  }

  assignSpeaker(spId) {
    const sub = this.project.subtitles.find((s) => s.id === this.selectedSubId);
    if (!sub) { this.setStatus("Select a caption first to assign a speaker"); return; }
    sub.speaker_id = spId;
    sub.style_override = null;
    this.commitProject("Assign speaker");
  }

  getActiveVideoClip() {
    return (
      this.project.clips.find((c) => c.id === this.selectedClipId) ||
      this.project.clips.find((c) => c.kind === "video" && this.playheadMs >= c.start_ms && this.playheadMs < c.end_ms) ||
      this.project.clips.find((c) => c.kind === "video") ||
      null
    );
  }

  toggleSnapZoom() {
    const clip = this.getActiveVideoClip();
    if (!clip) return;
    clip.zoom_mode = clip.zoom_mode === "punch_in" ? "none" : "punch_in";
    clip.zoom_target_scale = clip.zoom_target_scale || 2.25;
    this.preview.applyVideoTransform();
    this.commitProject("Toggle snap zoom");
  }

  addFxClip(label, props) {
    const fxTrack = this.project.tracks.find((t) => t.kind === "fx");
    if (!fxTrack) return;
    const id = `clp_${Date.now()}`;
    this.project.clips.push({
      id,
      track_id: fxTrack.id,
      kind: "fx",
      label,
      start_ms: Math.round(this.playheadMs),
      end_ms: Math.min(this.project.duration_ms, Math.round(this.playheadMs + 3500)),
      source_in_ms: 0,
      scale: 1, pos_x: 0, pos_y: 0, rotation_deg: 0, opacity: 1,
      saturation: 1, contrast: 1, brightness: 0, fade_in_ms: 150, fade_out_ms: 150,
      ...props,
    });
    this.selectedClipId = id;
    this.selectedSubId = null;
    this.commitProject(`Add FX: ${label}`);
  }

  async applyPreset(idx, target = "selected") {
    await this.runAction("Apply preset", async () => {
      const st = await api.applyPreset({
        preset_idx: idx,
        target,
        selected_sub_id: this.selectedSubId,
        active_track_id: this.activeTrackId,
      });
      this.applyBackendState(st);
    });
  }

  applyStyleAll(style) {
    this.project.default_style = structuredClone(style);
    for (const sp of this.project.speakers) sp.style = structuredClone(style);
    for (const tr of this.project.tracks) if (tr.kind === "subtitle") tr.style = structuredClone(style);
    for (const s of this.project.subtitles) s.style_override = null;
    this.commitProject("Apply style to all");
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1.5, v));
    if (this.volume > 0) this.muted = false;
    this.preview.applyVolume();
    if (this.project.audio_master) this.project.audio_master.master_volume = this.volume;
    this.updateTransportUI();
  }

  async undo() { await this.runAction("Undo", async () => this.applyBackendState(await api.undo())); }
  async redo() { await this.runAction("Redo", async () => this.applyBackendState(await api.redo())); }

  async openMedia(kind = "video") {
    await this.runAction("Open Media", async () => {
      const res = await api.openMedia(kind);
      this.applyBackendState(res.state);
      if (res.ok && this.project.duration_ms > 300000) this.timeline.zoomToWindow(60000, 0);
    });
  }

  async importSubs() {
    await this.runAction("Import Subtitles", async () => {
      const res = await api.importSubs();
      this.applyBackendState(res.state);
    });
  }

  showMenuAt(menuEl, x, y) {
    document.querySelectorAll(".studio-menu").forEach((m) => { if (m !== menuEl) m.hidden = true; });
    menuEl.hidden = false;
    const r = menuEl.getBoundingClientRect();
    menuEl.style.left = `${Math.max(8, Math.min(window.innerWidth - r.width - 8, x))}px`;
    menuEl.style.top = `${Math.max(8, Math.min(window.innerHeight - r.height - 8, y))}px`;
  }

  showEventContextMenu(x, y, item, isSub, track) {
    const m = document.getElementById("menu-event-ctx");
    m.innerHTML = "";
    const add = (label, kbd, cls, onClick) => {
      const b = document.createElement("button");
      b.className = "menu-item" + (cls ? ` ${cls}` : "");
      b.innerHTML = `<span>${label}</span>${kbd ? `<span class="kbd">${kbd}</span>` : ""}`;
      b.addEventListener("click", () => { m.hidden = true; onClick(); });
      m.appendChild(b);
    };
    add("Split at Playhead", "S", "", () => this.splitAtCursor());
    if (isSub) {
      add("Duplicate", "Ctrl+D", "", () => this.dupCaption());
      add("Animate in Track Motion", "", "", () => this.openTrackMotion("caption", item.id, true));
    } else {
      add("Animate Track Motion", "", "", () => this.openTrackMotion("track", track.id, true));
    }
    const sep = document.createElement("div");
    sep.className = "menu-sep";
    m.appendChild(sep);
    add("Delete", "Del", "danger", () => this.deleteSelected());
    this.showMenuAt(m, x, y);
  }

  wireMenus() {
    const btnFile = document.getElementById("btn-file-menu");
    const menuFile = document.getElementById("menu-file");
    btnFile.addEventListener("click", (e) => {
      e.stopPropagation();
      const r = btnFile.getBoundingClientRect();
      this.showMenuAt(menuFile, r.left, r.bottom + 4);
      btnFile.setAttribute("aria-expanded", String(!menuFile.hidden));
    });
    menuFile.addEventListener("click", async (e) => {
      const act = e.target.closest?.("[data-file-action]")?.dataset.fileAction;
      if (!act) return;
      menuFile.hidden = true;
      if (act === "open-media") await this.openMedia("video");
      else if (act === "load-project") await this.runAction("Open Project", async () => { this.dirty = false; this.applyBackendState((await api.loadProject()).state); });
      else if (act === "save-project") await this.runAction("Save Project", async () => { const res = await api.saveProject(); if (res.ok) this.dirty = false; this.applyBackendState(res.state); });
      else if (act === "import-subs") await this.importSubs();
      else if (act === "export-subs") await this.runAction("Export Subtitles", async () => this.applyBackendState((await api.exportSubs()).state));
    });

    const btnAddTrk = document.getElementById("btn-add-track");
    const menuTrk = document.getElementById("menu-add-track");
    btnAddTrk.addEventListener("click", (e) => {
      e.stopPropagation();
      const r = btnAddTrk.getBoundingClientRect();
      this.showMenuAt(menuTrk, r.left, r.top - 170);
    });
    menuTrk.addEventListener("click", (e) => {
      const val = e.target.closest?.("[data-track-kind]")?.dataset.trackKind;
      if (!val) return;
      menuTrk.hidden = true;
      const [kind, role] = val.split(":");
      const n = this.project.tracks.length + 1;
      const names = { dialogue: "Captions", sign_tl: "Labels", pip: "Overlay / PiP", fx: "FX Bus", sfx: "Audio / SFX" };
      this.project.tracks.unshift({
        id: `trk_${Date.now()}`,
        name: `${names[role] || "Track"} ${n}`,
        kind, role, visible: true, muted: false, solo: false, locked: false,
        gain_db: 0, auto_duck: false, duck_amount_db: -12,
        style: structuredClone(this.project.default_style),
        motion: defaultMotionConfig(),
      });
      this.commitProject(`Add ${names[role] || kind} track`);
    });

    document.addEventListener("pointerdown", (e) => {
      if (!e.target.closest?.(".studio-menu") && !e.target.closest?.("#btn-file-menu") && !e.target.closest?.("#btn-add-track")) {
        document.querySelectorAll(".studio-menu").forEach((m) => (m.hidden = true));
        btnFile.setAttribute("aria-expanded", "false");
      }
    });
  }

  wireChrome() {
    document.getElementById("proj-title").addEventListener("change", (e) => {
      this.project.title = e.target.value.trim() || "Untitled Project";
      this.commitProject("Rename project", false);
    });
    document.getElementById("status-line").addEventListener("click", () => {
      if (document.getElementById("status-line").classList.contains("err")) {
        document.getElementById("dock-right").classList.remove("collapsed");
        document.getElementById("btn-toggle-right").classList.add("active");
        this.inspTab = "log";
        this.inspector.renderRight();
      }
    });

    document.getElementById("btn-open-media").addEventListener("click", () => this.openMedia("video"));
    document.getElementById("btn-empty-open").addEventListener("click", () => this.openMedia("video"));
    document.getElementById("btn-empty-sub").addEventListener("click", () => this.addCaption());
    document.getElementById("btn-undo").addEventListener("click", () => this.undo());
    document.getElementById("btn-redo").addEventListener("click", () => this.redo());
    document.getElementById("btn-theme").addEventListener("click", () => this.applyTheme(this.theme === "light" ? "amoled" : "light"));
    document.getElementById("btn-toggle-tm").addEventListener("click", () => this.toggleTrackMotionDrawer());

    const dockL = document.getElementById("dock-left");
    const dockR = document.getElementById("dock-right");
    document.getElementById("btn-toggle-left").addEventListener("click", (e) => {
      const collapsed = dockL.classList.toggle("collapsed");
      e.currentTarget.classList.toggle("active", !collapsed);
      setTimeout(() => this.preview.resizeCanvas(), 240);
    });
    document.getElementById("btn-toggle-right").addEventListener("click", (e) => {
      const collapsed = dockR.classList.toggle("collapsed");
      e.currentTarget.classList.toggle("active", !collapsed);
      setTimeout(() => this.preview.resizeCanvas(), 240);
    });

    document.querySelectorAll("[data-left-tab]").forEach((b) => {
      b.addEventListener("click", () => { this.leftTab = b.dataset.leftTab; this.inspector.renderLeft(); });
    });
    document.querySelectorAll("[data-insp-tab]").forEach((b) => {
      b.addEventListener("click", () => { this.inspTab = b.dataset.inspTab; this.inspector.renderRight(); });
    });

    // Inline caption editor
    let editTimer = null;
    this.inspector.subEditor.addEventListener("input", (e) => {
      const sub = this.project.subtitles.find((s) => s.id === this.selectedSubId);
      if (!sub) return;
      sub.text = e.target.value;
      this.preview.renderOverlay();
      clearTimeout(editTimer);
      editTimer = setTimeout(() => this.commitProject("Edit caption text", false), 500);
    });
    document.getElementById("btn-sub-scream").addEventListener("click", () => {
      const sub = this.project.subtitles.find((s) => s.id === this.selectedSubId);
      if (!sub) return;
      sub.scream_active = !sub.scream_active;
      this.commitProject("Toggle Kinetic Pop");
    });
    document.getElementById("btn-sub-snap").addEventListener("click", async () => {
      if (!this.selectedSubId) return;
      await this.runAction("Audio Snap", async () => this.applyBackendState((await api.snapSpeech(this.selectedSubId)).state));
    });
    document.getElementById("btn-sub-chain").addEventListener("click", () => this.chainCaption());
    document.getElementById("btn-sub-dup").addEventListener("click", () => this.dupCaption());
    document.getElementById("btn-sub-merge").addEventListener("click", () => this.mergeCaption());
    document.getElementById("btn-sub-del").addEventListener("click", () => this.deleteSelected());

    // Stage & Transport
    document.getElementById("btn-safe-guides").addEventListener("click", () => { this.showSafeGuides = !this.showSafeGuides; this.updateTransportUI(); this.preview.renderOverlay(); });
    document.getElementById("btn-alpha-grid").addEventListener("click", () => { this.alphaGrid = !this.alphaGrid; this.updateTransportUI(); });
    document.getElementById("viewer-zoom").addEventListener("change", (e) => this.preview.applyViewerZoom(e.target.value));
    document.getElementById("btn-save-frame").addEventListener("click", async () => {
      await this.runAction("Snapshot", async () => this.applyBackendState((await api.saveFrame(this.playheadMs)).state));
    });
    document.getElementById("btn-jump-start").addEventListener("click", () => { this.preview.seek(0); this.timeline.ensurePlayheadVisible(); });
    document.getElementById("btn-jump-end").addEventListener("click", () => { this.preview.seek(this.project.duration_ms || 60000); this.timeline.ensurePlayheadVisible(); });
    document.getElementById("btn-play").addEventListener("click", () => { this.preview.setPlaying(!this.playing); this.updateTransportUI(); });
    document.getElementById("btn-prev-frame").addEventListener("click", () => this.stepFrames(-1));
    document.getElementById("btn-next-frame").addEventListener("click", () => this.stepFrames(1));
    document.getElementById("btn-speed").addEventListener("click", () => {
      const spds = [0.5, 1.0, 1.5, 2.0, 4.0];
      this.playbackSpeed = spds[(spds.indexOf(this.playbackSpeed) + 1) % spds.length];
      this.preview.video.playbackRate = this.playbackSpeed;
      this.updateTransportUI();
    });
    document.getElementById("btn-mute").addEventListener("click", () => {
      this.muted = !this.muted;
      this.preview.applyVolume();
      this.updateTransportUI();
    });
    document.getElementById("vol-slider").addEventListener("input", (e) => this.setVolume(parseFloat(e.target.value)));

    // Click-to-edit timecode jump
    document.getElementById("tc-now").addEventListener("click", () => {
      const btn = document.getElementById("tc-now");
      const inp = document.createElement("input");
      inp.id = "tc-now";
      inp.className = "timecode-edit";
      inp.value = fmtTime(this.playheadMs, (this.project.duration_ms || 0) >= 3600000);
      btn.replaceWith(inp);
      inp.focus();
      inp.select();
      const restore = (commit) => {
        if (commit) {
          const ms = parseTimecode(inp.value);
          if (ms != null) { this.preview.seek(ms); this.timeline.ensurePlayheadVisible(); }
        }
        const nb = document.createElement("button");
        nb.id = "tc-now";
        nb.className = "timecode-btn";
        nb.setAttribute("data-tip", "Jump to Timecode::Click to type a timestamp");
        inp.replaceWith(nb);
        nb.addEventListener("click", () => document.getElementById("tc-now").click());
        this.updateTimecodeUI();
      };
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter") restore(true); if (e.key === "Escape") restore(false); });
      inp.addEventListener("blur", () => restore(true));
    });

    // Timeline toolbar
    document.getElementById("btn-tl-split").addEventListener("click", () => this.splitAtCursor());
    document.getElementById("btn-tl-snap").addEventListener("click", () => { this.snapEnabled = !this.snapEnabled; this.updateTransportUI(); });
    document.getElementById("btn-tl-marker").addEventListener("click", () => {
      this.project.markers.push({ id: `mk_${Date.now()}`, time_ms: Math.round(this.playheadMs), label: "Marker" });
      this.commitProject("Add marker");
    });
    document.getElementById("btn-tl-in").addEventListener("click", () => { this.loopInMs = Math.round(this.playheadMs); this.timeline.renderPlayheadAndLoop(); this.updateTransportUI(); });
    document.getElementById("btn-tl-out").addEventListener("click", () => {
      this.loopOutMs = Math.round(this.playheadMs);
      if (this.loopInMs != null && this.loopOutMs > this.loopInMs) this.loopEnabled = true;
      this.timeline.renderPlayheadAndLoop();
      this.updateTransportUI();
    });
    document.getElementById("btn-tl-loop").addEventListener("click", () => { this.loopEnabled = !this.loopEnabled; this.updateTransportUI(); });
    document.getElementById("btn-tl-30s").addEventListener("click", () => this.timeline.zoomToWindow(30000));
    document.getElementById("btn-tl-2m").addEventListener("click", () => this.timeline.zoomToWindow(120000));
    document.getElementById("btn-tl-in-zoom").addEventListener("click", () => this.timeline.zoomAt(1.6));
    document.getElementById("btn-tl-out-zoom").addEventListener("click", () => this.timeline.zoomAt(1 / 1.6));
    document.getElementById("btn-tl-fit").addEventListener("click", () => this.timeline.fit());
  }

  stepFrames(count) {
    this.preview.setPlaying(false);
    const frameMs = Math.round(1000 / Math.max(24, this.project.canvas_fps || 30));
    this.preview.seek(this.playheadMs + count * frameMs);
    this.refreshMotionViews();
    this.updateTransportUI();
  }

  wireSplitters() {
    const wireH = (id, cssVar, sign, minW, maxW) => {
      const el = document.getElementById(id);
      let drag = null;
      el.addEventListener("pointerdown", (ev) => {
        el.setPointerCapture(ev.pointerId);
        el.classList.add("dragging");
        drag = { x: ev.clientX, w: parseFloat(getComputedStyle(document.documentElement).getPropertyValue(cssVar)) || 320 };
      });
      el.addEventListener("pointermove", (ev) => {
        if (!drag) return;
        const next = Math.max(minW, Math.min(maxW, drag.w + (ev.clientX - drag.x) * sign));
        document.documentElement.style.setProperty(cssVar, `${next}px`);
        this.preview.resizeCanvas();
      });
      const done = () => { drag = null; el.classList.remove("dragging"); };
      el.addEventListener("pointerup", done);
      el.addEventListener("pointercancel", done);
    };
    wireH("split-left", "--left-w", 1, 240, 480);
    wireH("split-right", "--right-w", -1, 300, 520);

    const wireV = (id, cssVar, minH, maxH) => {
      const el = document.getElementById(id);
      let drag = null;
      el.addEventListener("pointerdown", (ev) => {
        el.setPointerCapture(ev.pointerId);
        el.classList.add("dragging");
        drag = { y: ev.clientY, h: parseFloat(getComputedStyle(document.documentElement).getPropertyValue(cssVar)) || 300 };
      });
      el.addEventListener("pointermove", (ev) => {
        if (!drag) return;
        const next = Math.max(minH, Math.min(maxH, drag.h - (ev.clientY - drag.y)));
        document.documentElement.style.setProperty(cssVar, `${next}px`);
        this.preview.resizeCanvas();
        this.refreshMotionViews();
      });
      const done = () => { drag = null; el.classList.remove("dragging"); };
      el.addEventListener("pointerup", done);
      el.addEventListener("pointercancel", done);
    };
    wireV("split-tl", "--tl-h", 170, 540);
    wireV("split-tm", "--tm-h", 220, 480);
  }

  wireDialogs() {
    document.querySelectorAll("[data-close-dialog]").forEach((b) => {
      b.addEventListener("click", () => document.getElementById(b.dataset.closeDialog).close());
    });
    // Backdrop click closes idle dialogs
    document.querySelectorAll("dialog.studio-dialog").forEach((dlg) => {
      dlg.addEventListener("click", (e) => {
        if (e.target === dlg) dlg.close();
      });
    });

    // Render modal
    const dlgRen = document.getElementById("dlg-render");
    const renCrf = document.getElementById("ren-crf");
    const renAlpha = document.getElementById("ren-alpha");
    const renCodec = document.getElementById("ren-codec");
    const updCrf = () => {
      const v = parseInt(renCrf.value, 10);
      const q = v <= 15 ? "Near Lossless" : v <= 20 ? "High" : v <= 25 ? "Balanced" : "Compact";
      document.getElementById("ren-crf-val").textContent = `${v} · ${q}`;
    };
    renCrf.addEventListener("input", updCrf);
    renAlpha.addEventListener("change", () => {
      if (renAlpha.checked) {
        renCodec.value = "prores_ks";
        renCodec.disabled = true;
      } else {
        renCodec.disabled = false;
      }
    });
    document.getElementById("btn-render").addEventListener("click", () => {
      const hasRange = this.loopInMs != null && this.loopOutMs != null && this.loopOutMs > this.loopInMs;
      const chk = document.getElementById("ren-range-only");
      chk.disabled = !hasRange;
      chk.checked = hasRange;
      document.getElementById("ren-range-lbl").textContent = hasRange
        ? `(${fmtTime(this.loopInMs)} → ${fmtTime(this.loopOutMs)})`
        : "(set In/Out first)";
      updCrf();
      dlgRen.showModal();
    });
    document.getElementById("btn-ren-start").addEventListener("click", async () => {
      const startBtn = document.getElementById("btn-ren-start");
      startBtn.disabled = true;
      const [w, h] = document.getElementById("ren-res").value.split("x").map(Number);
      const codec = renCodec.value;
      const fpsVal = document.getElementById("ren-fps").value;
      const alpha = renAlpha.checked || codec === "prores_ks";
      const rangeOnly = document.getElementById("ren-range-only").checked;
      const opts = {
        render_mode: alpha ? "subtitles_only" : "normal",
        subs_only_transparent: alpha,
        subs_only_bg_color: "#00FF00",
        codec: alpha ? "prores_ks" : codec,
        resolution: `${w}x${h}`,
        width: w, height: h, crf: parseInt(renCrf.value, 10), preset: "medium",
        fps: fpsVal === "source" ? Math.round(this.project.canvas_fps || 60) : parseInt(fpsVal, 10),
        use_source_fps: fpsVal === "source",
        audio_codec: "aac", audio_bitrate: "192k",
        container: alpha ? ".mov" : codec === "libvpx-vp9" ? ".webm" : ".mp4",
        range_only: rangeOnly,
        in_ms: rangeOnly ? this.loopInMs || 0 : 0,
        out_ms: rangeOnly ? this.loopOutMs || this.project.duration_ms : this.project.duration_ms,
      };
      const res = await this.runAction("Start Render", () => api.exportStart(opts));
      if (res) {
        this.applyBackendState(res.state);
        if (res.ok) this.pollExport();
        else startBtn.disabled = false;
      } else {
        startBtn.disabled = false;
      }
    });
    document.getElementById("btn-ren-cancel").addEventListener("click", async () => {
      await this.runAction("Cancel Render", async () => this.applyBackendState(await api.exportCancel()));
      clearInterval(this.exportTimer);
      document.getElementById("btn-ren-start").disabled = false;
    });

    // Whisper modal
    const dlgWh = document.getElementById("dlg-whisper");
    document.getElementById("btn-whisper").addEventListener("click", () => {
      const hasMedia = this.project.assets.some((a) => a.kind === "video" || a.kind === "audio");
      document.getElementById("btn-wh-start").disabled = !hasMedia;
      document.getElementById("wh-status").textContent = hasMedia
        ? "Ready to transcribe active video."
        : "Open a video or audio file first before running Whisper AI.";
      dlgWh.showModal();
    });
    document.getElementById("btn-wh-start").addEventListener("click", async () => {
      const startBtn = document.getElementById("btn-wh-start");
      startBtn.disabled = true;
      const res = await this.runAction("Whisper AI", () =>
        api.transcribeStart({
          lang: document.getElementById("wh-lang").value,
          translate: document.getElementById("wh-translate").checked,
          device: document.getElementById("wh-dev").value,
          batch_size: 24,
        })
      );
      if (res) {
        this.applyBackendState(res.state);
        if (res.ok) {
          document.getElementById("btn-wh-cancel").hidden = false;
          document.getElementById("wh-progress").hidden = false;
          this.pollWhisper();
        } else {
          startBtn.disabled = false;
        }
      } else {
        startBtn.disabled = false;
      }
    });
    document.getElementById("btn-wh-cancel").addEventListener("click", async () => {
      await this.runAction("Cancel Whisper", async () => this.applyBackendState(await api.transcribeCancel()));
      clearInterval(this.whTimer);
      document.getElementById("wh-progress").hidden = true;
      document.getElementById("btn-wh-start").disabled = false;
    });

    // Command palette with full ArrowUp / ArrowDown / Enter keyboard navigation
    const dlgCmd = document.getElementById("dlg-cmd");
    const cmdSearch = document.getElementById("cmd-search");
    const commands = [
      { label: "Open Media…", kbd: "", run: () => this.openMedia("video") },
      { label: "Import Subtitles…", kbd: "", run: () => this.importSubs() },
      { label: "Export Subtitles…", kbd: "", run: () => this.runAction("Export Subtitles", async () => this.applyBackendState((await api.exportSubs()).state)) },
      { label: "Whisper Auto-Transcribe", kbd: "", run: () => document.getElementById("btn-whisper").click() },
      { label: "Add Caption", kbd: "", run: () => this.addCaption() },
      { label: "Duplicate Selected Caption", kbd: "Ctrl+D", run: () => this.dupCaption() },
      { label: "Delete Selected Event", kbd: "Del", run: () => this.deleteSelected() },
      { label: "Open Track Motion Studio", kbd: "", run: () => this.openTrackMotion("caption", this.selectedSubId, true) },
      { label: "Split Event at Playhead", kbd: "S", run: () => this.splitAtCursor() },
      { label: "Toggle Magnetic Snap", kbd: "F8", run: () => { this.snapEnabled = !this.snapEnabled; this.updateTransportUI(); } },
      { label: "Toggle Safe Guides", kbd: "", run: () => document.getElementById("btn-safe-guides").click() },
      { label: "Toggle Alpha Grid", kbd: "", run: () => document.getElementById("btn-alpha-grid").click() },
      { label: "Zoom to 30s Window", kbd: "", run: () => this.timeline.zoomToWindow(30000) },
      { label: "Zoom to 2m Window", kbd: "", run: () => this.timeline.zoomToWindow(120000) },
      { label: "Fit Whole Timeline", kbd: "", run: () => this.timeline.fit() },
      { label: "Inspector: Text Tab", kbd: "", run: () => { this.inspTab = "text"; this.inspector.renderRight(); } },
      { label: "Inspector: Motion Tab", kbd: "", run: () => { this.inspTab = "motion"; this.inspector.renderRight(); } },
      { label: "Inspector: Log Tab", kbd: "", run: () => { this.inspTab = "log"; this.inspector.renderRight(); } },
      { label: "Toggle AMOLED / Paper Light Theme", kbd: "", run: () => this.applyTheme(this.theme === "light" ? "amoled" : "light") },
      { label: "Render Video", kbd: "", run: () => document.getElementById("btn-render").click() },
      { label: "Save Project", kbd: "Ctrl+S", run: () => this.runAction("Save Project", async () => { const res = await api.saveProject(); if (res.ok) this.dirty = false; this.applyBackendState(res.state); }) },
      { label: "Undo", kbd: "Ctrl+Z", run: () => this.undo() },
      { label: "Redo", kbd: "Ctrl+Y", run: () => this.redo() },
    ];
    let cmdIdx = 0;
    let filteredCmds = commands;
    const renderCmds = (q = "") => {
      filteredCmds = commands.filter((x) => x.label.toLowerCase().includes(q.toLowerCase()));
      cmdIdx = Math.max(0, Math.min(cmdIdx, Math.max(0, filteredCmds.length - 1)));
      const list = document.getElementById("cmd-list");
      list.innerHTML = "";
      filteredCmds.forEach((c, i) => {
        const b = document.createElement("button");
        b.className = "cmd-item" + (i === cmdIdx ? " active" : "");
        b.setAttribute("role", "option");
        b.setAttribute("aria-selected", i === cmdIdx ? "true" : "false");
        b.innerHTML = `<span>${c.label}</span>${c.kbd ? `<span class="kbd">${c.kbd}</span>` : ""}`;
        b.addEventListener("click", () => { dlgCmd.close(); c.run(); });
        list.appendChild(b);
      });
    };
    document.getElementById("btn-cmd").addEventListener("click", () => {
      cmdSearch.value = "";
      cmdIdx = 0;
      renderCmds("");
      dlgCmd.showModal();
      cmdSearch.focus();
    });
    cmdSearch.addEventListener("input", () => { cmdIdx = 0; renderCmds(cmdSearch.value); });
    cmdSearch.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); cmdIdx = (cmdIdx + 1) % Math.max(1, filteredCmds.length); renderCmds(cmdSearch.value); }
      else if (e.key === "ArrowUp") { e.preventDefault(); cmdIdx = (cmdIdx - 1 + Math.max(1, filteredCmds.length)) % Math.max(1, filteredCmds.length); renderCmds(cmdSearch.value); }
      else if (e.key === "Enter" && filteredCmds[cmdIdx]) { e.preventDefault(); const c = filteredCmds[cmdIdx]; dlgCmd.close(); c.run(); }
    });
  }

  pollExport() {
    clearInterval(this.exportTimer);
    document.getElementById("ren-progress-box").hidden = false;
    document.getElementById("btn-ren-cancel").hidden = false;
    this.exportTimer = setInterval(async () => {
      try {
        const st = await api.exportStatus();
        const pct = Math.round((st.progress || 0) * 100);
        document.getElementById("ren-pct").textContent = `${pct}%`;
        document.getElementById("ren-bar").style.width = `${pct}%`;
        document.getElementById("ren-status-txt").textContent = st.last_message || "Rendering…";
        if (!st.active) {
          clearInterval(this.exportTimer);
          document.getElementById("btn-ren-cancel").hidden = true;
          document.getElementById("btn-ren-start").disabled = false;
          this.applyBackendState(await api.state());
        }
      } catch (err) {
        clearInterval(this.exportTimer);
        document.getElementById("btn-ren-start").disabled = false;
        this.setStatus(`Render poll error: ${err.message}`, "err");
      }
    }, 250);
  }

  pollWhisper() {
    clearInterval(this.whTimer);
    this.whTimer = setInterval(async () => {
      try {
        const st = await api.transcribeStatus();
        document.getElementById("wh-status").textContent = st.status;
        if (!st.running) {
          clearInterval(this.whTimer);
          document.getElementById("btn-wh-cancel").hidden = true;
          document.getElementById("wh-progress").hidden = true;
          document.getElementById("btn-wh-start").disabled = false;
          this.applyBackendState(await api.state());
        }
      } catch (err) {
        clearInterval(this.whTimer);
        document.getElementById("wh-progress").hidden = true;
        document.getElementById("btn-wh-start").disabled = false;
        this.setStatus(`Whisper poll error: ${err.message}`, "err");
      }
    }, 500);
  }

  wireKeyboard() {
    window.addEventListener("keydown", (ev) => {
      const tag = ev.target.tagName;
      const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      if (ev.ctrlKey && ev.key.toLowerCase() === "k") { ev.preventDefault(); document.getElementById("btn-cmd").click(); return; }
      if (ev.ctrlKey && ev.key.toLowerCase() === "s") { ev.preventDefault(); this.runAction("Save Project", async () => { const res = await api.saveProject(); if (res.ok) this.dirty = false; this.applyBackendState(res.state); }); return; }
      if (ev.ctrlKey && ev.key.toLowerCase() === "d" && !typing) { ev.preventDefault(); this.dupCaption(); return; }
      if (ev.ctrlKey && ev.key.toLowerCase() === "z" && !typing) { ev.preventDefault(); if (ev.shiftKey) this.redo(); else this.undo(); return; }
      if (ev.ctrlKey && ev.key.toLowerCase() === "y" && !typing) { ev.preventDefault(); this.redo(); return; }
      if (ev.ctrlKey && ev.key === "Enter") { ev.preventDefault(); this.chainCaption(); return; }
      if (typing) return;

      const k = ev.key.toLowerCase();
      if (ev.key === " ") { ev.preventDefault(); this.preview.setPlaying(!this.playing); this.updateTransportUI(); }
      else if (ev.key === "," || ev.key === "ArrowLeft") { ev.preventDefault(); if (ev.shiftKey) this.preview.seek(this.playheadMs - 1000); else this.stepFrames(-1); }
      else if (ev.key === "." || ev.key === "ArrowRight") { ev.preventDefault(); if (ev.shiftKey) this.preview.seek(this.playheadMs + 1000); else this.stepFrames(1); }
      else if (ev.key === "Home") { ev.preventDefault(); this.preview.seek(0); this.timeline.ensurePlayheadVisible(); }
      else if (ev.key === "End") { ev.preventDefault(); this.preview.seek(this.project.duration_ms || 60000); this.timeline.ensurePlayheadVisible(); }
      else if (k === "s") { this.splitAtCursor(); }
      else if (ev.key === "F8") { ev.preventDefault(); this.snapEnabled = !this.snapEnabled; this.updateTransportUI(); }
      else if (k === "m") { document.getElementById("btn-tl-marker").click(); }
      else if (k === "i") { document.getElementById("btn-tl-in").click(); }
      else if (k === "o") { document.getElementById("btn-tl-out").click(); }
      else if (k === "q") { document.getElementById("btn-tl-loop").click(); }
      else if (k === "z") { this.toggleSnapZoom(); }
      else if (k === "k") { this.preview.setPlaying(false); this.updateTransportUI(); }
      else if (k === "l") { this.playbackSpeed = this.playing ? Math.min(4, this.playbackSpeed * 2) : 1; this.preview.setPlaying(true); this.updateTransportUI(); }
      else if (k === "j") { this.preview.seek(this.playheadMs - 2000); }
      else if (ev.key === "Delete" || ev.key === "Backspace") { this.deleteSelected(); }
      else if (k >= "1" && k <= "9") {
        const sp = this.project.speakers[parseInt(k, 10) - 1];
        if (sp) this.assignSpeaker(sp.id);
      }
    });
  }
}

window.addEventListener("DOMContentLoaded", () => {
  const studio = new ClippaStudio();
  window.clippa = studio;
  studio.init();
});
