// ClippaClippa v2 — Main Studio Controller
import { api, fmtTime } from "./api.js";
import { PreviewStage } from "./preview.js";
import { TimelineView } from "./timeline.js";
import { InspectorView } from "./inspector.js";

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

    this.activeTrackId = "trk_s1";
    this.selectedSubId = null;
    this.selectedClipId = null;
    this.playheadMs = 0;
    this.playing = false;
    this.playbackSpeed = 1.0;
    this.volume = 1.0;
    this.snapEnabled = true;
    this.showSafeGuides = false;
    this.loopInMs = null;
    this.loopOutMs = null;
    this.loopEnabled = false;

    this.leftTab = "captions";
    this.inspTab = "text";
    this.theme = localStorage.getItem("clippa-theme") || "light";

    this.preview = new PreviewStage(this);
    this.timeline = new TimelineView(this);
    this.inspector = new InspectorView(this);

    this.exportTimer = null;
    this.whTimer = null;
    this.lastFrameTs = performance.now();
  }

  async init() {
    this.applyTheme(this.theme, false);
    this.wireChrome();
    this.wireSplitters();
    this.wireKeyboard();
    this.wireDialogs();

    try {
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
    } catch (err) {
      this.setStatus(`Connection failed: ${err.message}`);
    }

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

    if (this.activityLog.length > 0) {
      const last = this.activityLog[this.activityLog.length - 1];
      this.setStatus(last.detail ? `${last.title} — ${last.detail}` : last.title);
    }

    this.preview.syncMediaSource(this.project);
    if (firstLoad || prevDur !== this.project.duration_ms) {
      this.timeline.fit();
    }
    this.renderAll();
  }

  setStatus(txt) {
    document.getElementById("status-line").textContent = txt || "Ready";
  }

  renderAll() {
    this.inspector.renderLeft();
    this.inspector.renderRight();
    this.timeline.render();
    this.preview.renderOverlay();
    this.updateTransportUI();
    this.updateTimecodeUI();
  }

  refreshInspectorValuesOnly() {
    if (this.inspTab === "text") this.inspector.renderRight();
  }

  updateTransportUI() {
    document.getElementById("btn-play").textContent = this.playing ? "Pause" : "Play";
    document.getElementById("btn-speed").textContent = `${this.playbackSpeed.toFixed(1)}×`;
    document.getElementById("vol-slider").value = String(this.volume);
    const lb = document.getElementById("loop-badge");
    if (this.loopEnabled && this.loopInMs != null && this.loopOutMs != null) {
      lb.hidden = false;
      lb.textContent = `Loop`;
      lb.title = `Loop ${fmtTime(this.loopInMs)} → ${fmtTime(this.loopOutMs)}`;
    } else {
      lb.hidden = true;
    }
    document.getElementById("btn-tl-loop").classList.toggle("active", this.loopEnabled);
    document.getElementById("btn-tl-snap").classList.toggle("active", this.snapEnabled);
    document.getElementById("btn-safe-guides").classList.toggle("active", this.showSafeGuides);
  }

  updateTimecodeUI() {
    const forceH = (this.project.duration_ms || 0) >= 3600000;
    document.getElementById("tc-now").textContent = fmtTime(this.playheadMs, forceH);
    document.getElementById("tc-dur").textContent = fmtTime(this.project.duration_ms || 60000, forceH);
  }

  async commitProject(label = "Edit", recordHistory = true) {
    try {
      const st = await api.syncProject(this.project, label, recordHistory);
      this.applyBackendState(st);
    } catch (err) {
      this.setStatus(`Sync error: ${err.message}`);
    }
  }

  applyTheme(theme, notifyNative = true) {
    this.theme = theme === "amoled" ? "amoled" : "light";
    document.documentElement.dataset.theme = this.theme;
    localStorage.setItem("clippa-theme", this.theme);
    document.getElementById("btn-theme").textContent = this.theme === "amoled" ? "AMOLED" : "Light";
    this.timeline.renderRuler();
    this.timeline.renderWaveform();
    if (notifyNative) {
      api.setWindowTheme(this.theme === "amoled").catch(() => {});
    }
  }

  // Editing Actions
  selectSub(id, seek = true) {
    this.selectedSubId = id;
    this.selectedClipId = null;
    const sub = this.project.subtitles.find((s) => s.id === id);
    if (sub) {
      if (sub.track_id) this.activeTrackId = sub.track_id;
      if (seek) {
        this.preview.seek(sub.start_ms);
        this.timeline.ensurePlayheadVisible();
      }
    }
    this.inspector.renderLeft();
    this.inspector.renderRight();
    this.timeline.render();
    this.preview.renderOverlay();
  }

  addCaption() {
    const id = `sub_${Date.now()}`;
    const start = Math.round(this.playheadMs);
    const end = start + 2500;
    const tr = this.project.tracks.find((t) => t.id === this.activeTrackId && t.kind === "subtitle") ||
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
      this.commitProject("Delete caption");
    } else if (this.selectedClipId) {
      this.project.clips = this.project.clips.filter((c) => c.id !== this.selectedClipId);
      this.selectedClipId = null;
      this.commitProject("Delete clip");
    }
  }

  async splitAtCursor() {
    const res = await api.split({
      playhead_ms: Math.round(this.playheadMs),
      selected_sub_id: this.selectedSubId,
      selected_clip_id: this.selectedClipId,
      active_track_id: this.activeTrackId,
    });
    if (res.new_sub_id) this.selectedSubId = res.new_sub_id;
    if (res.new_clip_id) this.selectedClipId = res.new_clip_id;
    this.applyBackendState(res.state);
  }

  assignSpeaker(spId) {
    const sub = this.project.subtitles.find((s) => s.id === this.selectedSubId);
    if (!sub) return;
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
    this.project.clips.push({
      id: `clp_${Date.now()}`,
      track_id: fxTrack.id,
      kind: "fx",
      label,
      start_ms: Math.round(this.playheadMs),
      end_ms: Math.min(this.project.duration_ms, Math.round(this.playheadMs + 3500)),
      source_in_ms: 0,
      scale: 1,
      pos_x: 0,
      pos_y: 0,
      rotation_deg: 0,
      opacity: 1,
      saturation: 1,
      contrast: 1,
      brightness: 0,
      fade_in_ms: 150,
      fade_out_ms: 150,
      ...props,
    });
    this.commitProject(`Add FX: ${label}`);
  }

  async applyPreset(idx, target = "selected") {
    const st = await api.applyPreset({
      preset_idx: idx,
      target,
      selected_sub_id: this.selectedSubId,
      active_track_id: this.activeTrackId,
    });
    this.applyBackendState(st);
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
    this.preview.video.volume = Math.min(1, this.volume);
    if (this.project.audio_master) this.project.audio_master.master_volume = this.volume;
  }

  async undo() {
    this.applyBackendState(await api.undo());
  }

  async redo() {
    this.applyBackendState(await api.redo());
  }

  async openMedia(kind = "video") {
    const res = await api.openMedia(kind);
    this.applyBackendState(res.state);
    if (res.ok && this.project.duration_ms > 300000) {
      this.timeline.zoomToWindow(60000, 0);
    }
  }

  async importSubs() {
    const res = await api.importSubs();
    this.applyBackendState(res.state);
  }

  wireChrome() {
    document.getElementById("btn-open-media").addEventListener("click", () => this.openMedia("video"));
    document.getElementById("btn-empty-open").addEventListener("click", () => this.openMedia("video"));
    document.getElementById("btn-empty-sub").addEventListener("click", () => this.addCaption());
    document.getElementById("btn-import-subs").addEventListener("click", () => this.importSubs());
    document.getElementById("btn-export-subs").addEventListener("click", async () => {
      this.applyBackendState((await api.exportSubs()).state);
    });
    document.getElementById("btn-save").addEventListener("click", async () => {
      this.applyBackendState((await api.saveProject()).state);
    });
    document.getElementById("btn-load").addEventListener("click", async () => {
      this.applyBackendState((await api.loadProject()).state);
    });
    document.getElementById("btn-undo").addEventListener("click", () => this.undo());
    document.getElementById("btn-redo").addEventListener("click", () => this.redo());
    document.getElementById("btn-theme").addEventListener("click", () => {
      this.applyTheme(this.theme === "light" ? "amoled" : "light");
    });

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
    document.getElementById("btn-open-log").addEventListener("click", () => {
      dockR.classList.remove("collapsed");
      document.getElementById("btn-toggle-right").classList.add("active");
      this.inspTab = "log";
      this.inspector.renderRight();
    });

    // Tabs
    document.querySelectorAll("[data-left-tab]").forEach((b) => {
      b.addEventListener("click", () => {
        this.leftTab = b.dataset.leftTab;
        this.inspector.renderLeft();
      });
    });
    document.querySelectorAll("[data-insp-tab]").forEach((b) => {
      b.addEventListener("click", () => {
        this.inspTab = b.dataset.inspTab;
        this.inspector.renderRight();
      });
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
      this.commitProject("Toggle emphasis");
    });
    document.getElementById("btn-sub-snap").addEventListener("click", async () => {
      if (!this.selectedSubId) return;
      const res = await api.snapSpeech(this.selectedSubId);
      this.applyBackendState(res.state);
    });
    document.getElementById("btn-sub-chain").addEventListener("click", () => this.chainCaption());
    document.getElementById("btn-sub-dup").addEventListener("click", () => this.dupCaption());
    document.getElementById("btn-sub-merge").addEventListener("click", () => this.mergeCaption());
    document.getElementById("btn-sub-del").addEventListener("click", () => this.deleteSelected());

    // Stage & Transport
    document.getElementById("btn-safe-guides").addEventListener("click", () => {
      this.showSafeGuides = !this.showSafeGuides;
      this.updateTransportUI();
      this.preview.renderOverlay();
    });
    document.getElementById("btn-snap-zoom").addEventListener("click", () => this.toggleSnapZoom());
    document.getElementById("btn-stage-split").addEventListener("click", () => this.splitAtCursor());
    document.getElementById("btn-save-frame").addEventListener("click", async () => {
      this.applyBackendState((await api.saveFrame(this.playheadMs)).state);
    });
    document.getElementById("btn-play").addEventListener("click", () => {
      this.preview.setPlaying(!this.playing);
      this.updateTransportUI();
    });
    document.getElementById("btn-prev-frame").addEventListener("click", () => {
      this.preview.setPlaying(false);
      this.preview.seek(this.playheadMs - Math.round(1000 / Math.max(24, this.project.canvas_fps || 30)));
      this.updateTransportUI();
    });
    document.getElementById("btn-next-frame").addEventListener("click", () => {
      this.preview.setPlaying(false);
      this.preview.seek(this.playheadMs + Math.round(1000 / Math.max(24, this.project.canvas_fps || 30)));
      this.updateTransportUI();
    });
    document.getElementById("btn-speed").addEventListener("click", () => {
      const spds = [0.5, 1.0, 1.5, 2.0, 4.0];
      const next = spds[(spds.indexOf(this.playbackSpeed) + 1) % spds.length];
      this.playbackSpeed = next;
      this.preview.video.playbackRate = next;
      this.updateTransportUI();
    });
    document.getElementById("vol-slider").addEventListener("input", (e) => {
      this.setVolume(parseFloat(e.target.value));
    });

    // Timeline toolbar
    document.getElementById("btn-tl-split").addEventListener("click", () => this.splitAtCursor());
    document.getElementById("btn-tl-snap").addEventListener("click", () => {
      this.snapEnabled = !this.snapEnabled;
      this.updateTransportUI();
    });
    document.getElementById("btn-tl-marker").addEventListener("click", () => {
      this.project.markers.push({ id: `mk_${Date.now()}`, time_ms: Math.round(this.playheadMs), label: "Marker" });
      this.commitProject("Add marker");
    });
    document.getElementById("btn-tl-in").addEventListener("click", () => {
      this.loopInMs = Math.round(this.playheadMs);
      this.timeline.renderPlayheadAndLoop();
      this.updateTransportUI();
    });
    document.getElementById("btn-tl-out").addEventListener("click", () => {
      this.loopOutMs = Math.round(this.playheadMs);
      if (this.loopInMs != null && this.loopOutMs > this.loopInMs) this.loopEnabled = true;
      this.timeline.renderPlayheadAndLoop();
      this.updateTransportUI();
    });
    document.getElementById("btn-tl-loop").addEventListener("click", () => {
      this.loopEnabled = !this.loopEnabled;
      this.updateTransportUI();
    });
    document.getElementById("btn-tl-30s").addEventListener("click", () => this.timeline.zoomToWindow(30000));
    document.getElementById("btn-tl-2m").addEventListener("click", () => this.timeline.zoomToWindow(120000));
    document.getElementById("btn-tl-in-zoom").addEventListener("click", () => this.timeline.zoomAt(1.6));
    document.getElementById("btn-tl-out-zoom").addEventListener("click", () => this.timeline.zoomAt(1 / 1.6));
    document.getElementById("btn-tl-fit").addEventListener("click", () => this.timeline.fit());
    document.getElementById("btn-add-track").addEventListener("click", () => {
      const n = this.project.tracks.length + 1;
      this.project.tracks.unshift({
        id: `trk_${Date.now()}`,
        name: `Captions ${n}`,
        kind: "subtitle",
        role: "dialogue",
        visible: true,
        muted: false,
        solo: false,
        locked: false,
        style: structuredClone(this.project.default_style),
      });
      this.commitProject("Add track");
    });
  }

  wireSplitters() {
    const wireH = (id, cssVar, sign, minW, maxW) => {
      const el = document.getElementById(id);
      let drag = null;
      el.addEventListener("pointerdown", (ev) => {
        el.setPointerCapture(ev.pointerId);
        el.classList.add("dragging");
        const cur = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(cssVar)) || 320;
        drag = { x: ev.clientX, w: cur };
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
    wireH("split-right", "--right-w", -1, 260, 480);

    const stl = document.getElementById("split-tl");
    let dragT = null;
    stl.addEventListener("pointerdown", (ev) => {
      stl.setPointerCapture(ev.pointerId);
      stl.classList.add("dragging");
      const cur = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--tl-h")) || 276;
      dragT = { y: ev.clientY, h: cur };
    });
    stl.addEventListener("pointermove", (ev) => {
      if (!dragT) return;
      const next = Math.max(160, Math.min(520, dragT.h - (ev.clientY - dragT.y)));
      document.documentElement.style.setProperty("--tl-h", `${next}px`);
      this.preview.resizeCanvas();
    });
    const doneT = () => { dragT = null; stl.classList.remove("dragging"); };
    stl.addEventListener("pointerup", doneT);
    stl.addEventListener("pointercancel", doneT);
  }

  wireDialogs() {
    document.querySelectorAll("[data-close-dialog]").forEach((b) => {
      b.addEventListener("click", () => document.getElementById(b.dataset.closeDialog).close());
    });

    // Render modal
    const dlgRen = document.getElementById("dlg-render");
    const renCrf = document.getElementById("ren-crf");
    renCrf.addEventListener("input", () => {
      document.getElementById("ren-crf-val").textContent = renCrf.value;
    });
    document.getElementById("btn-render").addEventListener("click", () => {
      const hasRange = this.loopInMs != null && this.loopOutMs != null && this.loopOutMs > this.loopInMs;
      const chk = document.getElementById("ren-range-only");
      chk.disabled = !hasRange;
      chk.checked = hasRange;
      document.getElementById("ren-range-lbl").textContent = hasRange
        ? `(${fmtTime(this.loopInMs)} → ${fmtTime(this.loopOutMs)})`
        : "(set In/Out first)";
      dlgRen.showModal();
    });
    document.getElementById("btn-ren-start").addEventListener("click", async () => {
      const [w, h] = document.getElementById("ren-res").value.split("x").map(Number);
      const codec = document.getElementById("ren-codec").value;
      const fpsVal = document.getElementById("ren-fps").value;
      const alpha = document.getElementById("ren-alpha").checked || codec === "prores_ks";
      const rangeOnly = document.getElementById("ren-range-only").checked;
      const opts = {
        render_mode: alpha ? "subtitles_only" : "normal",
        subs_only_transparent: alpha,
        subs_only_bg_color: "#00FF00",
        codec: alpha ? "prores_ks" : codec,
        resolution: `${w}x${h}`,
        width: w,
        height: h,
        crf: parseInt(renCrf.value, 10),
        preset: "medium",
        fps: fpsVal === "source" ? Math.round(this.project.canvas_fps || 60) : parseInt(fpsVal, 10),
        use_source_fps: fpsVal === "source",
        audio_codec: "aac",
        audio_bitrate: "192k",
        container: alpha ? ".mov" : codec === "libvpx-vp9" ? ".webm" : ".mp4",
        range_only: rangeOnly,
        in_ms: rangeOnly ? this.loopInMs || 0 : 0,
        out_ms: rangeOnly ? this.loopOutMs || this.project.duration_ms : this.project.duration_ms,
      };
      const res = await api.exportStart(opts);
      this.applyBackendState(res.state);
      if (res.ok) this.pollExport();
    });
    document.getElementById("btn-ren-cancel").addEventListener("click", async () => {
      this.applyBackendState(await api.exportCancel());
      clearInterval(this.exportTimer);
    });

    // Whisper modal
    const dlgWh = document.getElementById("dlg-whisper");
    document.getElementById("btn-whisper").addEventListener("click", () => dlgWh.showModal());
    document.getElementById("btn-wh-start").addEventListener("click", async () => {
      const res = await api.transcribeStart({
        lang: document.getElementById("wh-lang").value,
        translate: document.getElementById("wh-translate").checked,
        device: document.getElementById("wh-dev").value,
        batch_size: 24,
      });
      this.applyBackendState(res.state);
      if (res.ok) {
        document.getElementById("btn-wh-cancel").hidden = false;
        this.pollWhisper();
      }
    });
    document.getElementById("btn-wh-cancel").addEventListener("click", async () => {
      this.applyBackendState(await api.transcribeCancel());
      clearInterval(this.whTimer);
    });

    // Command palette
    const dlgCmd = document.getElementById("dlg-cmd");
    const cmdSearch = document.getElementById("cmd-search");
    const commands = [
      { label: "Open Media", kbd: "", run: () => this.openMedia("video") },
      { label: "Add Caption", kbd: "", run: () => this.addCaption() },
      { label: "Split Event at Playhead", kbd: "S", run: () => this.splitAtCursor() },
      { label: "Toggle Magnetic Snap", kbd: "F8", run: () => { this.snapEnabled = !this.snapEnabled; this.updateTransportUI(); } },
      { label: "Zoom to 30s Window", kbd: "", run: () => this.timeline.zoomToWindow(30000) },
      { label: "Fit Whole Timeline", kbd: "", run: () => this.timeline.fit() },
      { label: "Toggle Light / AMOLED Theme", kbd: "", run: () => this.applyTheme(this.theme === "light" ? "amoled" : "light") },
      { label: "Open Inspector Log", kbd: "", run: () => { this.inspTab = "log"; this.inspector.renderRight(); } },
      { label: "Render Video", kbd: "", run: () => document.getElementById("btn-render").click() },
      { label: "Save Project", kbd: "Ctrl+S", run: () => document.getElementById("btn-save").click() },
      { label: "Undo", kbd: "Ctrl+Z", run: () => this.undo() },
      { label: "Redo", kbd: "Ctrl+Y", run: () => this.redo() },
    ];
    const renderCmds = (q = "") => {
      const list = document.getElementById("cmd-list");
      list.innerHTML = "";
      for (const c of commands.filter((x) => x.label.toLowerCase().includes(q.toLowerCase()))) {
        const b = document.createElement("button");
        b.className = "cmd-item";
        b.innerHTML = `<span>${c.label}</span>${c.kbd ? `<span class="kbd">${c.kbd}</span>` : ""}`;
        b.addEventListener("click", () => { dlgCmd.close(); c.run(); });
        list.appendChild(b);
      }
    };
    document.getElementById("btn-cmd").addEventListener("click", () => {
      cmdSearch.value = "";
      renderCmds("");
      dlgCmd.showModal();
      cmdSearch.focus();
    });
    cmdSearch.addEventListener("input", () => renderCmds(cmdSearch.value));
  }

  pollExport() {
    clearInterval(this.exportTimer);
    document.getElementById("ren-progress-box").hidden = false;
    document.getElementById("btn-ren-cancel").hidden = false;
    this.exportTimer = setInterval(async () => {
      const st = await api.exportStatus();
      const pct = Math.round((st.progress || 0) * 100);
      document.getElementById("ren-pct").textContent = `${pct}%`;
      document.getElementById("ren-bar").style.width = `${pct}%`;
      document.getElementById("ren-status-txt").textContent = st.last_message || "Rendering...";
      if (!st.active) {
        clearInterval(this.exportTimer);
        document.getElementById("btn-ren-cancel").hidden = true;
        this.applyBackendState(await api.state());
      }
    }, 250);
  }

  pollWhisper() {
    clearInterval(this.whTimer);
    this.whTimer = setInterval(async () => {
      const st = await api.transcribeStatus();
      document.getElementById("wh-status").textContent = st.status;
      if (!st.running) {
        clearInterval(this.whTimer);
        document.getElementById("btn-wh-cancel").hidden = true;
        this.applyBackendState(await api.state());
      }
    }, 500);
  }

  wireKeyboard() {
    window.addEventListener("keydown", (ev) => {
      const tag = ev.target.tagName;
      const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      if (ev.ctrlKey && ev.key.toLowerCase() === "k") {
        ev.preventDefault();
        document.getElementById("btn-cmd").click();
        return;
      }
      if (ev.ctrlKey && ev.key.toLowerCase() === "s") {
        ev.preventDefault();
        document.getElementById("btn-save").click();
        return;
      }
      if (ev.ctrlKey && ev.key.toLowerCase() === "z" && !typing) {
        ev.preventDefault();
        if (ev.shiftKey) this.redo(); else this.undo();
        return;
      }
      if (ev.ctrlKey && ev.key.toLowerCase() === "y" && !typing) {
        ev.preventDefault();
        this.redo();
        return;
      }
      if (ev.ctrlKey && ev.key === "Enter") {
        ev.preventDefault();
        this.chainCaption();
        return;
      }
      if (typing) return;

      const k = ev.key.toLowerCase();
      if (ev.key === " ") {
        ev.preventDefault();
        this.preview.setPlaying(!this.playing);
        this.updateTransportUI();
      } else if (k === "s") {
        this.splitAtCursor();
      } else if (ev.key === "F8") {
        ev.preventDefault();
        this.snapEnabled = !this.snapEnabled;
        this.updateTransportUI();
      } else if (k === "m") {
        document.getElementById("btn-tl-marker").click();
      } else if (k === "i") {
        document.getElementById("btn-tl-in").click();
      } else if (k === "o") {
        document.getElementById("btn-tl-out").click();
      } else if (k === "q") {
        document.getElementById("btn-tl-loop").click();
      } else if (k === "z") {
        this.toggleSnapZoom();
      } else if (k === "k") {
        this.preview.setPlaying(false);
        this.updateTransportUI();
      } else if (k === "l") {
        this.playbackSpeed = this.playing ? Math.min(4, this.playbackSpeed * 2) : 1;
        this.preview.setPlaying(true);
        this.updateTransportUI();
      } else if (k === "j") {
        this.preview.seek(this.playheadMs - 2000);
      } else if (ev.key === "Delete" || ev.key === "Backspace") {
        this.deleteSelected();
      } else if (k === "d" && ev.ctrlKey) {
        ev.preventDefault();
        this.dupCaption();
      } else if (/^[1-9]$/.test(ev.key)) {
        const idx = parseInt(ev.key, 10) - 1;
        if (this.project.speakers[idx]) this.assignSpeaker(this.project.speakers[idx].id);
      }
    });
  }
}

window.addEventListener("DOMContentLoaded", () => {
  const app = new ClippaStudio();
  window.clippa = app;
  app.init();
});
