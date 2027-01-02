// ClippaClippa v2 — Main Studio Controller (Phases 0, A, B, C, D + VEGAS Transitions)
import { api, fmtTime } from "./api.js";
import { PreviewStage } from "./preview.js";
import { TimelineView } from "./timeline.js";
import { InspectorView, initTooltipSystem } from "./inspector.js";
import { TrackMotionPanel, defaultMotionConfig } from "./motion.js";
import { PopoutManager } from "./popout.js";
import { detectOverlaps, FADE_CURVES } from "./evaluator.js";
import {
  createTransitionDescriptor,
  createFadeTransitionDescriptor,
  computeCutToOverlap,
} from "./transitions.js";
import { KeymapManager, openKeymapEditor } from "./keymaps.js";
import {
  ensureProjectVodFields,
  SourceTrimmerPanel,
  MulticamViewerPanel,
  WorkspaceLayoutManager,
  openTranscriptSearchDialog,
  openSilenceDetectDialog,
  openSceneDetectDialog,
  openBeatDetectDialog,
  openVisualSearchDialog,
  createRegionFromSelection,
  openRegionsAndBatchExportDialog,
  getAllRenderPresets,
  copyEventAttributes,
  openPasteAttributesDialog,
  cycleAuditionTake,
  openAuditionsDialog,
  openReplaceMediaDialog,
  toggleProxyMode,
  saveVersionSnapshot,
  checkCrashRecovery,
  openRecoveryAndVersionsDialog,
  REGION_COLORS,
} from "./vod_tools.js";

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
    this.project = ensureProjectVodFields({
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
    });

    this.presets = [];
    this.systemFonts = [];
    this.activityLog = [];
    this.undoItems = [];
    this.overlappingIds = [];
    this.canUndo = false;
    this.canRedo = false;
    this.dirty = false;

    // Selection state (single + multi-select + overlap/fade transitions)
    this.activeTrackId = "trk_s1";
    this.selectedSubId = null;
    this.selectedClipId = null;
    this.selectedSubIds = new Set();
    this.selectedClipIds = new Set();
    this.selectedOverlapId = null;
    this.selectedFadeTransition = null; // { itemId, isSub, side: "in"|"out" }
    this.selectedAssetIds = new Set();
    this.lastSelectedAssetId = null;
    this.draggingMediaAssetIds = null;
    this.draggingTransition = null;
    this.copiedTransition = null;
    this.clipboardEvents = null;

    // Transport, range & skimmer state
    this.playheadMs = 0;
    this.skimmerMs = null;
    this.playing = false;
    this.playbackSpeed = 1.0;
    this.volume = 1.0;
    this.muted = false;
    this.loopInMs = null;
    this.loopOutMs = null;
    this.loopEnabled = false;
    this.rangeInMs = null;
    this.rangeOutMs = null;
    this.rangeTrackId = null;

    // Editorial toggles & modes
    this.snapEnabled = true;
    this.quantizeFrames = true;
    this.autoCrossfade = true;
    this.autoRipple = false;
    this.rippleScope = "affected_tracks";
    this.ignoreGrouping = false;
    this.focusRole = "all";
    this.useProxies = false;
    this.showRetimeBar = false;
    this.showVolumeEnv = false;
    this.showPanEnv = false;
    this.showVelocityEnv = false;
    this.skimEnabled = false;
    this.audioScrubEnabled = true;
    this.lastRippleCandidate = null;
    this.compoundStack = [];

    // Stage & chrome toggles
    this.showSafeGuides = false;
    this.alphaGrid = false;
    this.compareSplitEnabled = false;
    this.showSourceMonitor = false;
    this.showMulticam = false;
    this.showScopes = false;

    this.leftTab = "captions";
    this.inspTab = "text";
    this.theme = localStorage.getItem("clippa-theme") || "amoled";

    this.tmDrawer = document.getElementById("tm-drawer");
    this.splitTm = document.getElementById("split-tm");
    this.sourcePaneEl = document.getElementById("source-monitor-pane");
    this.multicamEl = document.getElementById("multicam-grid");
    this.scopesEl = document.getElementById("scopes-dock");
    this.dockLeftEl = document.getElementById("dock-left");
    this.dockRightEl = document.getElementById("dock-right");
    this.splitLeftEl = document.getElementById("split-left");
    this.splitRightEl = document.getElementById("split-right");
    this.logCountEl = document.getElementById("log-count");
    this.dlgWhisperEl = document.getElementById("dlg-whisper");
    this.transcribePanelEl = document.getElementById("transcribe-panel");
    this.tmOpen = false;

    this.popouts = new PopoutManager(this);
    this.motionPanel = new TrackMotionPanel(this);
    this.preview = new PreviewStage(this);
    this.timeline = new TimelineView(this);
    this.inspector = new InspectorView(this);
    this.sourceTrimmer = new SourceTrimmerPanel(this);
    this.multicamPanel = new MulticamViewerPanel(this);

    this.workspaceMgr = new WorkspaceLayoutManager(this, {
      onChange: (preset) => {
        this.toggleSourceMonitor(Boolean(preset.showSourceMonitor));
        this.toggleScopes(Boolean(preset.showScopes));
        this.toggleMulticam(Boolean(preset.showMulticam));
        const wsSel = document.getElementById("workspace-select");
        if (wsSel) wsSel.value = preset.id;
      },
    });

    this.keymaps = new KeymapManager({
      getContext: () => {
        if (this.showSourceMonitor && this.sourceTrimmer?.hasFocus?.()) return "source_monitor";
        if (this.showMulticam) return "multicam";
        return "timeline";
      },
      onChange: () => {
        if (this.project.prefs) this.project.prefs.keymap_profile = this.keymaps.getProfile();
        this.setStatus(`Keymap profile: ${this.keymaps.getProfileMeta().name}`);
      },
    });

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
      if (this.logCountEl) this.logCountEl.textContent = String(this.activityLog.length);
      return null;
    }
  }

  async init() {
    initTooltipSystem();
    this.applyTheme(this.theme, false);
    this.wireChrome();
    this.wireMenus();
    this.wireSplitters();
    this.wireKeymapHandlers();
    this.wireDialogs();

    await this.runAction("Connect", async () => {
      const st = await api.bootstrap();
      this.applyBackendState(st, true);
      if (this.project.subtitles.length > 0) {
        this.selectSingleEvent(this.project.subtitles[0].id, true, false);
        this.playheadMs = Math.max(0, this.project.subtitles[0].start_ms + 300);
        this.preview.seek(this.playheadMs);
      }
      if (this.project.duration_ms > 300000 && this.project.subtitles.length > 0) {
        this.timeline.zoomToWindow(30000, this.playheadMs);
      } else {
        this.timeline.fit();
      }
      this.renderAll();

      // Check for unclean crash-recovery snapshots non-intrusively after initial render
      if (st?.recovery_available) {
        setTimeout(() => checkCrashRecovery(this).catch(() => {}), 350);
      }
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

  /** Returns either the root project or the active nested compound timeline view. */
  getEditingScopeProject() {
    if (!this.compoundStack.length) return this.project;
    const cid = this.compoundStack[this.compoundStack.length - 1];
    const comp = (this.project.compounds || []).find((c) => c.id === cid);
    if (!comp) {
      this.compoundStack = [];
      return this.project;
    }
    return {
      ...this.project,
      duration_ms: comp.duration_ms || this.project.duration_ms,
      tracks: comp.tracks || [],
      clips: comp.clips || [],
      subtitles: comp.subtitles || [],
      overlaps: comp.overlaps || [],
    };
  }

  enterCompound(compoundId) {
    const comp = (this.project.compounds || []).find((c) => c.id === compoundId);
    if (!comp) return;
    this.compoundStack.push(compoundId);
    this.clearSelection();
    this.playheadMs = 0;
    this.timeline.fit();
    this.renderAll();
    this.setStatus(`Editing compound clip: ${comp.name}`);
  }

  exitCompound(targetDepth = 0) {
    this.compoundStack = this.compoundStack.slice(0, Math.max(0, targetDepth));
    this.clearSelection();
    this.timeline.fit();
    this.renderAll();
  }

  async createCompoundFromSelection() {
    const clipIds = [...this.selectedClipIds];
    const subIds = [...this.selectedSubIds];
    if (clipIds.length + subIds.length < 1) {
      this.setStatus("Select one or more clips/captions first to create a Compound Clip");
      return;
    }
    const name = window.prompt("Compound Clip name:", `Compound ${(this.project.compounds?.length || 0) + 1}`);
    if (!name || !name.trim()) return;

    try {
      const res = await api.compoundCreate({ name: name.trim(), clip_ids: clipIds, sub_ids: subIds });
      if (res?.state) {
        this.applyBackendState(res.state);
        return;
      }
    } catch {
      // Client-side fallback
    }

    const selClips = this.project.clips.filter((c) => clipIds.includes(c.id));
    const selSubs = this.project.subtitles.filter((s) => subIds.includes(s.id));
    const allStarts = [...selClips, ...selSubs].map((x) => x.start_ms);
    const allEnds = [...selClips, ...selSubs].map((x) => x.end_ms);
    const minS = Math.min(...allStarts);
    const maxE = Math.max(...allEnds);
    const cid = `cmp_${Date.now()}`;

    const nestedClips = selClips.map((c) => ({ ...structuredClone(c), start_ms: c.start_ms - minS, end_ms: c.end_ms - minS }));
    const nestedSubs = selSubs.map((s) => ({ ...structuredClone(s), start_ms: s.start_ms - minS, end_ms: s.end_ms - minS }));
    const usedTrackIds = new Set([...nestedClips, ...nestedSubs].map((x) => x.track_id));
    const nestedTracks = this.project.tracks.filter((t) => usedTrackIds.has(t.id)).map((t) => structuredClone(t));

    this.project.compounds.push({
      id: cid,
      name: name.trim(),
      duration_ms: Math.max(500, maxE - minS),
      tracks: nestedTracks.length ? nestedTracks : structuredClone(this.project.tracks.slice(0, 2)),
      clips: nestedClips,
      subtitles: nestedSubs,
      overlaps: [],
    });

    const hostTrack = this.project.tracks.find((t) => t.kind === "video") || this.project.tracks[0];
    this.project.clips = this.project.clips.filter((c) => !clipIds.includes(c.id));
    this.project.subtitles = this.project.subtitles.filter((s) => !subIds.includes(s.id));
    const newClipId = `clp_${Date.now()}`;
    this.project.clips.push({
      id: newClipId,
      track_id: hostTrack.id,
      kind: "compound",
      compound_id: cid,
      label: name.trim(),
      start_ms: minS,
      end_ms: maxE,
      source_in_ms: 0,
      speed_rate: 1,
      opacity: 1,
      scale: 1,
    });
    this.selectSingleEvent(newClipId, false, false);
    this.commitProject(`Create compound clip: ${name.trim()}`);
  }

  applyBackendState(st, firstLoad = false) {
    if (!st) return;
    const prevDur = this.project.duration_ms;
    this.project = ensureProjectVodFields(st.project || this.project);
    if (st.presets?.length) this.presets = st.presets;
    if (st.system_fonts?.length) this.systemFonts = st.system_fonts;
    this.activityLog = st.activity_log || [];
    this.undoItems = st.undo_items || [];
    this.overlappingIds = st.overlapping_ids || [];
    this.canUndo = Boolean(st.can_undo);
    this.canRedo = Boolean(st.can_redo);
    this.volume = this.project.audio_master?.master_volume ?? this.volume;

    // Sync preferences from project.prefs cleanly
    const prefs = this.project.prefs || {};
    this.autoCrossfade = prefs.auto_crossfade !== false;
    this.autoRipple = Boolean(prefs.auto_ripple);
    this.rippleScope = prefs.ripple_scope || "affected_tracks";
    this.quantizeFrames = prefs.quantize_frames !== false;
    this.useProxies = Boolean(prefs.use_proxies);
    this.ignoreGrouping = Boolean(prefs.ignore_grouping);
    this.lockEnvelopes = prefs.lock_envelopes !== false;
    this.focusRole = prefs.focus_role || "all";

    document.getElementById("btn-undo").disabled = !this.canUndo;
    document.getElementById("btn-redo").disabled = !this.canRedo;
    if (this.logCountEl) this.logCountEl.textContent = String(this.activityLog.length);
    document.getElementById("stage-res").textContent = `${this.project.canvas_width}×${this.project.canvas_height} · ${Math.round(this.project.canvas_fps)} fps`;
    if (this.preview?.resizeCanvas) this.preview.resizeCanvas();

    const titleInp = document.getElementById("proj-title");
    if (document.activeElement !== titleInp) titleInp.value = this.project.title || "Untitled Project";
    document.getElementById("dirty-dot").hidden = !this.dirty;

    if (this.activityLog.length > 0) {
      const last = this.activityLog[this.activityLog.length - 1];
      this.setStatus(last.detail ? `${last.title} — ${last.detail}` : last.title, last.tone || "info");
    }

    this.preview.syncMediaSource(this.project);
    this.preview.applyVolume();
    if (this.showSourceMonitor && this.sourceTrimmer) this.sourceTrimmer.render();
    if (this.showMulticam && this.multicamPanel) this.multicamPanel.render();
    if (firstLoad || prevDur !== this.project.duration_ms) this.timeline.fit();
    this.renderAll();
  }

  setStatus(txt, tone = "info") {
    const el = document.getElementById("status-line");
    if (!el) return;
    el.textContent = txt || "Ready";
    el.className = "status-pill" + (tone === "err" ? " err" : tone === "ok" ? " ok" : "");
  }

  renderAll() {
    this.inspector.renderLeft();
    this.inspector.renderRight();
    this.timeline.render();
    this.preview.renderStageAt(this.skimmerMs ?? this.playheadMs);
    this.refreshMotionViews();
    this.updateTransportUI();
    this.updateTimecodeUI();
  }

  refreshMotionViews() {
    if (!this.tmDrawer.hidden || this.popouts?.isPoppedOut("track_motion")) {
      this.motionPanel.renderIntoDrawer(this.tmDrawer);
    }
  }

  toggleTrackMotionDrawer(forceState = null, { forceDocked = false } = {}) {
    const isPopped = Boolean(this.popouts?.isPoppedOut("track_motion"));
    const currentlyOpen = isPopped || !this.tmDrawer.hidden;
    const open = forceState != null ? Boolean(forceState) : !currentlyOpen;
    if (!open) {
      this.tmOpen = false;
      if (isPopped) {
        this.popouts.dockBack("track_motion", { keepOpen: false });
      } else {
        this.tmDrawer.hidden = true;
        this.splitTm.hidden = true;
        document.body.classList.remove("tm-open");
        document.getElementById("btn-toggle-tm")?.classList.remove("active");
        setTimeout(() => this.preview.resizeCanvas(), 40);
      }
      return;
    }
    this.tmOpen = true;
    if (!forceDocked && this.popouts) {
      if (isPopped) {
        this.popouts.focus("track_motion");
        this.motionPanel.renderIntoDrawer(this.tmDrawer);
      } else {
        this.popouts.popOut("track_motion");
      }
      return;
    }
    this.tmDrawer.hidden = false;
    this.splitTm.hidden = false;
    document.body.classList.add("tm-open");
    document.getElementById("btn-toggle-tm")?.classList.add("active");
    this.motionPanel.renderIntoDrawer(this.tmDrawer);
    setTimeout(() => this.preview.resizeCanvas(), 40);
  }

  ensureInspectorVisible() {
    if (this.popouts?.isPoppedOut("inspector")) {
      this.popouts.focus("inspector");
    } else if (this.dockRightEl) {
      this.dockRightEl.classList.remove("collapsed");
    }
    document.getElementById("btn-toggle-right")?.classList.add("active");
  }

  ensureLibraryVisible() {
    if (this.popouts?.isPoppedOut("library")) {
      this.popouts.focus("library");
    } else if (this.dockLeftEl) {
      this.dockLeftEl.classList.remove("collapsed");
    }
    document.getElementById("btn-toggle-left")?.classList.add("active");
  }

  openTrackMotion(scope, targetId = null, openWide = true) {
    this.motionPanel.scope = scope;
    if (scope === "track" && targetId) {
      this.motionPanel.targetTrackId = targetId;
      this.activeTrackId = targetId;
    }
    this.motionPanel.selectedKfIdx = 0;
    this.inspTab = "motion";
    if (openWide) {
      this.toggleTrackMotionDrawer(true);
    } else {
      this.ensureInspectorVisible();
    }
    this.inspector.renderRight();
    this.refreshMotionViews();
  }

  toggleSourceMonitor(forceState = null) {
    const isPopped = Boolean(this.popouts?.isPoppedOut("source"));
    const next = forceState != null ? Boolean(forceState) : !(this.showSourceMonitor || isPopped);
    if (!next && isPopped) {
      this.popouts.dockBack("source", { keepOpen: false });
      return;
    }
    if (next && isPopped) {
      this.popouts.focus("source");
      return;
    }
    this.showSourceMonitor = next;
    this.sourcePaneEl.hidden = !next;
    document.getElementById("btn-toggle-source").classList.toggle("active", next);
    if (next) {
      this.sourceTrimmer.mount(this.sourcePaneEl);
    } else {
      this.sourceTrimmer.unmount();
    }
    setTimeout(() => this.preview.resizeCanvas(), 40);
  }

  openAssetInTrimmer(assetId) {
    if (!this.showSourceMonitor) this.toggleSourceMonitor(true);
    else if (this.popouts?.isPoppedOut("source")) this.popouts.focus("source");
    this.sourceTrimmer.loadAsset(assetId);
  }

  toggleMulticam(forceState = null) {
    const isPopped = Boolean(this.popouts?.isPoppedOut("multicam"));
    const next = forceState != null ? Boolean(forceState) : !(this.showMulticam || isPopped);
    if (!next && isPopped) {
      this.popouts.dockBack("multicam", { keepOpen: false });
      return;
    }
    if (next && isPopped) {
      this.popouts.focus("multicam");
      return;
    }
    this.showMulticam = next;
    this.multicamEl.hidden = !next;
    document.getElementById("btn-toggle-multicam").classList.toggle("active", next);
    if (next) {
      this.multicamPanel.mount(this.multicamEl);
    } else {
      this.multicamPanel.unmount();
    }
  }

  toggleScopes(forceState = null) {
    const isPopped = Boolean(this.popouts?.isPoppedOut("scopes"));
    const next = forceState != null ? Boolean(forceState) : !(this.showScopes || isPopped);
    if (!next && isPopped) {
      this.popouts.dockBack("scopes", { keepOpen: false });
      return;
    }
    if (next && isPopped) {
      this.popouts.focus("scopes");
      return;
    }
    this.showScopes = next;
    this.scopesEl.hidden = !next;
    document.getElementById("btn-toggle-scopes").classList.toggle("active", next);
    if (next) this.preview.updateScopes(true);
    setTimeout(() => this.preview.resizeCanvas(), 40);
  }

  toggleCompareSplit(forceState = null) {
    this.compareSplitEnabled = forceState != null ? Boolean(forceState) : !this.compareSplitEnabled;
    this.updateTransportUI();
    this.preview.renderStageAt(this.skimmerMs ?? this.playheadMs);
    if (this.inspTab === "fx") this.inspector.renderRight();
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

    const toggleActive = (id, state) => {
      const b = document.getElementById(id);
      if (b) b.classList.toggle("active", Boolean(state));
    };
    toggleActive("btn-tl-loop", this.loopEnabled);
    toggleActive("btn-tl-snap", this.snapEnabled);
    toggleActive("btn-tl-quantize", this.quantizeFrames);
    toggleActive("btn-tl-xfade", this.autoCrossfade);
    toggleActive("btn-tl-ripple", this.autoRipple);
    toggleActive("btn-tl-retime", this.showRetimeBar);
    toggleActive("btn-tl-env-vol", this.showVolumeEnv);
    toggleActive("btn-tl-env-pan", this.showPanEnv);
    toggleActive("btn-tl-env-vel", this.showVelocityEnv);
    toggleActive("btn-tl-skim", this.skimEnabled);
    toggleActive("btn-tl-lock-env", this.lockEnvelopes !== false);
    toggleActive("btn-tl-ignore-grp", this.ignoreGrouping);
    toggleActive("btn-audio-scrub", this.audioScrubEnabled);
    toggleActive("btn-safe-guides", this.showSafeGuides);
    toggleActive("btn-alpha-grid", this.alphaGrid);
    toggleActive("btn-proxy-mode", this.useProxies);
    toggleActive("btn-compare-fx", this.compareSplitEnabled);
    document.getElementById("stage-frame").classList.toggle("alpha-grid", this.alphaGrid);

    const ripSel = document.getElementById("tl-ripple-scope");
    if (ripSel) ripSel.value = this.rippleScope;
    const roleSel = document.getElementById("tl-role-focus");
    if (roleSel) roleSel.value = this.focusRole;
  }

  updateTimecodeUI() {
    const tcEl = document.getElementById("tc-now");
    if (tcEl && tcEl.tagName === "BUTTON") {
      const scopeDur = this.getEditingScopeProject().duration_ms || 60000;
      const forceH = scopeDur >= 3600000;
      const displayMs = this.skimmerMs != null && !this.playing ? this.skimmerMs : this.playheadMs;
      tcEl.textContent = fmtTime(displayMs, forceH);
      document.getElementById("tc-dur").textContent = fmtTime(scopeDur, forceH);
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
    this.popouts?.syncTheme(this.theme);
    if (notifyNative) api.setWindowTheme(this.theme === "amoled").catch(() => {});
  }

  // -------------------------------------------------------------------------
  // Selection Helpers (Single + Multi-Select + Overlaps)
  // -------------------------------------------------------------------------
  clearSelection() {
    this.selectedSubId = null;
    this.selectedClipId = null;
    this.selectedSubIds.clear();
    this.selectedClipIds.clear();
    this.selectedOverlapId = null;
    this.selectedFadeTransition = null;
  }

  selectSingleEvent(id, isSub, seek = false, skipTimelineRender = false) {
    this.clearSelection();
    const scopeProj = this.getEditingScopeProject();
    if (isSub) {
      this.selectedSubId = id;
      this.selectedSubIds.add(id);
      const sub = scopeProj.subtitles.find((s) => s.id === id);
      if (sub) {
        if (sub.track_id) this.activeTrackId = sub.track_id;
        if (seek) {
          this.preview.seek(sub.start_ms);
          this.timeline.ensurePlayheadVisible();
        }
      }
    } else {
      this.selectedClipId = id;
      this.selectedClipIds.add(id);
      const cl = scopeProj.clips.find((c) => c.id === id);
      if (cl) {
        if (cl.track_id) this.activeTrackId = cl.track_id;
        if (seek) {
          this.preview.seek(cl.start_ms);
          this.timeline.ensurePlayheadVisible();
        }
      }
    }
    if (skipTimelineRender) {
      this.timeline.syncSelectionClasses();
      this.inspector.renderLeft();
      this.inspector.renderRight();
      this.preview.renderStageAt(this.skimmerMs ?? this.playheadMs);
      this.refreshMotionViews();
      this.updateTransportUI();
    } else {
      this.renderAll();
    }
  }

  toggleEventSelection(id, isSub) {
    this.selectedOverlapId = null;
    this.selectedFadeTransition = null;
    if (isSub) {
      if (this.selectedSubIds.has(id)) {
        this.selectedSubIds.delete(id);
        this.selectedSubId = [...this.selectedSubIds].pop() || null;
      } else {
        this.selectedSubIds.add(id);
        this.selectedSubId = id;
      }
    } else {
      if (this.selectedClipIds.has(id)) {
        this.selectedClipIds.delete(id);
        this.selectedClipId = [...this.selectedClipIds].pop() || null;
      } else {
        this.selectedClipIds.add(id);
        this.selectedClipId = id;
      }
    }
    this.renderAll();
  }

  rangeSelectEvent(id, isSub, trackId) {
    const scopeProj = this.getEditingScopeProject();
    const list = (isSub ? scopeProj.subtitles : scopeProj.clips)
      .filter((x) => (x.track_id || "") === trackId)
      .sort((a, b) => a.start_ms - b.start_ms);
    const anchorId = isSub ? this.selectedSubId : this.selectedClipId;
    const i0 = list.findIndex((x) => x.id === anchorId);
    const i1 = list.findIndex((x) => x.id === id);
    if (i0 < 0 || i1 < 0) {
      this.selectSingleEvent(id, isSub, false);
      return;
    }
    const lo = Math.min(i0, i1);
    const hi = Math.max(i0, i1);
    for (let k = lo; k <= hi; k++) {
      if (isSub) this.selectedSubIds.add(list[k].id);
      else this.selectedClipIds.add(list[k].id);
    }
    if (isSub) this.selectedSubId = id;
    else this.selectedClipId = id;
    this.renderAll();
  }

  selectSub(id, seek = true) {
    this.selectSingleEvent(id, true, seek);
  }

  // -------------------------------------------------------------------------
  // VEGAS Transitions & Overlap Management
  // -------------------------------------------------------------------------
  ensureStoredOverlap(ov) {
    const scopeProj = this.getEditingScopeProject();
    if (!Array.isArray(scopeProj.overlaps)) scopeProj.overlaps = [];
    let found = scopeProj.overlaps.find(
      (d) =>
        d.id === ov.id ||
        (d.track_id === ov.track_id &&
          ((d.out_clip_id === ov.out_clip_id && d.in_clip_id === ov.in_clip_id) ||
            (d.out_clip_id === ov.in_clip_id && d.in_clip_id === ov.out_clip_id)))
    );
    if (!found) {
      found = {
        ...createTransitionDescriptor(ov.kind || "cross_dissolve"),
        id: ov.id || `ov_${Date.now()}`,
        track_id: ov.track_id,
        out_clip_id: ov.out_clip_id,
        in_clip_id: ov.in_clip_id,
        video_curve: ov.video_curve || "smooth",
        audio_curve: ov.audio_curve || "equal_power",
        params: structuredClone(ov.params || {}),
        progress_points: structuredClone(ov.progress_points || []),
      };
      scopeProj.overlaps.push(found);
    }
    return found;
  }

  selectOverlap(ovId, openInspector = true, skipTimelineRender = false) {
    this.selectedOverlapId = ovId;
    this.selectedFadeTransition = null;
    if (openInspector) {
      this.inspTab = "fx";
      this.ensureInspectorVisible();
    }
    if (skipTimelineRender) {
      this.timeline.syncSelectionClasses();
      this.inspector.renderRight();
      this.preview.renderStageAt(this.skimmerMs ?? this.playheadMs);
    } else {
      this.renderAll();
    }
  }

  selectFadeTransition(item, side, isSub) {
    this.selectedOverlapId = null;
    this.selectedFadeTransition = { itemId: item.id, isSub, side };
    this.inspTab = "fx";
    this.ensureInspectorVisible();
    this.renderAll();
  }

  getSelectedTransitionObject() {
    const scopeProj = this.getEditingScopeProject();
    if (this.selectedFadeTransition) {
      const { itemId, isSub, side } = this.selectedFadeTransition;
      const list = isSub ? scopeProj.subtitles : scopeProj.clips;
      const item = list.find((x) => x.id === itemId);
      const field = side === "in" ? "fade_in_transition" : "fade_out_transition";
      if (!item || !item[field]) return null;
      return {
        descriptor: item[field],
        apply: (updated) => {
          item[field] = updated;
        },
        convertToCrossfade: () => {
          item[field] = null;
          this.selectedFadeTransition = null;
          this.commitProject("Convert fade transition to standard fade");
        },
        convertToCut: () => {
          item[field] = null;
          if (side === "in") item.fade_in_ms = 0;
          else item.fade_out_ms = 0;
          this.selectedFadeTransition = null;
          this.commitProject("Remove fade transition");
        },
      };
    }
    if (this.selectedOverlapId) {
      const ov = detectOverlaps(scopeProj).find((o) => o.id === this.selectedOverlapId);
      if (!ov) return null;
      return {
        descriptor: ov,
        apply: (updated) => {
          const stored = this.ensureStoredOverlap(ov);
          Object.assign(stored, {
            kind: updated.kind,
            preset: updated.preset,
            video_curve: updated.video_curve,
            audio_curve: updated.audio_curve,
            params: structuredClone(updated.params || {}),
            progress_points: structuredClone(updated.progress_points || []),
          });
        },
        convertToCrossfade: () => {
          const stored = this.ensureStoredOverlap(ov);
          stored.kind = "cross_dissolve";
          stored.preset = "Default";
          stored.params = {};
          this.commitProject("Convert to Cross Dissolve");
        },
        convertToCut: () => this.convertOverlapToCut(ov),
      };
    }
    return null;
  }

  convertOverlapToCut(ov) {
    const scopeProj = this.getEditingScopeProject();
    const outCl = scopeProj.clips.find((c) => c.id === ov.out_clip_id);
    const inCl = scopeProj.clips.find((c) => c.id === ov.in_clip_id);
    if (outCl && inCl) {
      const mid = Math.round((ov.start_ms + ov.end_ms) * 0.5);
      const inShift = mid - inCl.start_ms;
      outCl.end_ms = mid;
      inCl.start_ms = mid;
      inCl.source_in_ms = Math.max(0, Math.round((inCl.source_in_ms || 0) + inShift * (inCl.speed_rate || 1)));
    }
    scopeProj.overlaps = (scopeProj.overlaps || []).filter((d) => d.id !== ov.id);
    this.selectedOverlapId = null;
    this.commitProject("Convert overlap to hard cut");
  }

  handleTransitionDrop(dropInfo, payload, silent = false) {
    const scopeProj = this.getEditingScopeProject();
    const kind = payload?.kind || "cross_dissolve";
    const desc = createTransitionDescriptor(kind, payload || {});

    if (dropInfo.mode === "overlap") {
      const stored = this.ensureStoredOverlap(dropInfo.overlap);
      stored.kind = desc.kind;
      stored.preset = desc.preset || "Default";
      stored.params = structuredClone(desc.params || {});
      if (!silent) this.selectOverlap(stored.id, true);
      this.commitProject(`Apply transition: ${desc.kind}`);
      return;
    }

    if (dropInfo.mode === "cut") {
      const durMs = this.project.prefs?.cut_to_overlap_ms || 500;
      const align = this.project.prefs?.cut_to_overlap_align || "center";
      const plan = computeCutToOverlap(scopeProj, dropInfo.trackId, dropInfo.cutMs, durMs, align);
      if (!plan.ok) {
        this.setStatus(plan.warning || "Insufficient media handles for Cut-to-Overlap", "err");
        return;
      }
      const outCl = scopeProj.clips.find((c) => c.id === plan.outClipId);
      const inCl = scopeProj.clips.find((c) => c.id === plan.inClipId);
      if (!outCl || !inCl) return;
      Object.assign(outCl, plan.outClipPatch);
      Object.assign(inCl, plan.inClipPatch);
      const stored = this.ensureStoredOverlap({
        id: `ov_${dropInfo.trackId}_${outCl.id}_${inCl.id}`,
        track_id: dropInfo.trackId,
        out_clip_id: outCl.id,
        in_clip_id: inCl.id,
        kind: desc.kind,
        params: desc.params,
      });
      stored.kind = desc.kind;
      stored.params = structuredClone(desc.params || {});
      if (plan.warning) this.setStatus(plan.warning, "info");
      if (!silent) this.selectOverlap(stored.id, true);
      this.commitProject(`Cut-to-Overlap: ${desc.kind}`);
      return;
    }

    if (dropInfo.mode === "fade_in" || dropInfo.mode === "fade_out") {
      const item = dropInfo.item;
      const isIn = dropInfo.mode === "fade_in";
      const fadeDesc = createFadeTransitionDescriptor(desc.kind, desc);
      if (isIn) {
        item.fade_in_transition = fadeDesc;
        if (!item.fade_in_ms || item.fade_in_ms < 80) {
          item.fade_in_ms = Math.min(500, Math.round((item.end_ms - item.start_ms) * 0.4));
        }
      } else {
        item.fade_out_transition = fadeDesc;
        if (!item.fade_out_ms || item.fade_out_ms < 80) {
          item.fade_out_ms = Math.min(500, Math.round((item.end_ms - item.start_ms) * 0.4));
        }
      }
      if (!silent) this.selectFadeTransition(item, isIn ? "in" : "out", dropInfo.isSub);
      this.commitProject(`Apply fade-${isIn ? "in" : "out"} transition: ${desc.kind}`);
    }
  }

  quickApplyTransition(descriptor, silent = false) {
    const scopeProj = this.getEditingScopeProject();
    if (this.selectedOverlapId) {
      const ov = detectOverlaps(scopeProj).find((o) => o.id === this.selectedOverlapId);
      if (ov) return this.handleTransitionDrop({ mode: "overlap", overlap: ov }, descriptor, silent);
    }
    // Try Cut-to-Overlap near playhead on active track
    const activeTr = scopeProj.tracks.find((t) => t.id === this.activeTrackId) || scopeProj.tracks.find((t) => t.kind === "video");
    if (activeTr) {
      const plan = computeCutToOverlap(scopeProj, activeTr.id, this.playheadMs, this.project.prefs?.cut_to_overlap_ms || 500, this.project.prefs?.cut_to_overlap_align || "center");
      if (plan.ok) {
        return this.handleTransitionDrop({ mode: "cut", trackId: activeTr.id, cutMs: this.playheadMs }, descriptor, silent);
      }
    }
    // Fallback: apply as fade-in transition on selected clip or caption
    const cl = scopeProj.clips.find((c) => c.id === this.selectedClipId);
    if (cl) return this.handleTransitionDrop({ mode: "fade_in", item: cl, isSub: false }, descriptor, silent);
    const sub = scopeProj.subtitles.find((s) => s.id === this.selectedSubId);
    if (sub) return this.handleTransitionDrop({ mode: "fade_in", item: sub, isSub: true }, descriptor, silent);
    this.setStatus("Select an overlap, park playhead on a hard cut, or select a clip first");
  }

  convertCutAtPlayheadToOverlap() {
    const scopeProj = this.getEditingScopeProject();
    const candidateTracks = [
      ...scopeProj.tracks.filter((t) => t.id === this.activeTrackId),
      ...scopeProj.tracks.filter((t) => t.id !== this.activeTrackId && (t.kind === "video" || t.kind === "overlay" || t.kind === "audio")),
    ];
    for (const tr of candidateTracks) {
      const plan = computeCutToOverlap(
        scopeProj,
        tr.id,
        this.playheadMs,
        this.project.prefs?.cut_to_overlap_ms || 500,
        this.project.prefs?.cut_to_overlap_align || "center"
      );
      if (plan.ok) {
        this.handleTransitionDrop({ mode: "cut", trackId: tr.id, cutMs: this.playheadMs }, createTransitionDescriptor("cross_dissolve"), false);
        return;
      }
    }
    this.setStatus("Park playhead on a touching hard cut (with available media handles) to run Cut-to-Overlap", "info");
  }

  // -------------------------------------------------------------------------
  // Ripple, Top & Tail Trim, Grouping, Retiming, Audio Tools
  // -------------------------------------------------------------------------
  recordRippleCandidate(atMs, deltaMs, trackIds) {
    this.lastRippleCandidate = { atMs: Math.round(atMs), deltaMs: Math.round(deltaMs), trackIds: [...new Set(trackIds)] };
  }

  applyLocalRipple(atMs, deltaMs, trackIds, scope = "affected_tracks", excludeId = null) {
    if (!deltaMs) return;
    const scopeProj = this.getEditingScopeProject();
    const allTracks = scope === "all_tracks_markers";
    const includeMarkers = scope === "affected_plus_markers" || scope === "all_tracks_markers";
    const trackSet = new Set(trackIds || []);

    for (const c of scopeProj.clips || []) {
      if (c.id === excludeId || c.locked) continue;
      if (!allTracks && !trackSet.has(c.track_id)) continue;
      if (c.start_ms >= atMs - 5) {
        const dur = c.end_ms - c.start_ms;
        c.start_ms = Math.max(0, Math.round(c.start_ms + deltaMs));
        c.end_ms = c.start_ms + dur;
      }
    }
    for (const s of scopeProj.subtitles || []) {
      if (s.id === excludeId || s.locked) continue;
      if (!allTracks && !trackSet.has(s.track_id)) continue;
      if (s.start_ms >= atMs - 5) {
        const dur = s.end_ms - s.start_ms;
        s.start_ms = Math.max(0, Math.round(s.start_ms + deltaMs));
        s.end_ms = s.start_ms + dur;
      }
    }
    if (includeMarkers) {
      for (const m of scopeProj.markers || []) {
        if (m.time_ms >= atMs - 5) m.time_ms = Math.max(0, Math.round(m.time_ms + deltaMs));
      }
      for (const reg of scopeProj.regions || []) {
        if (reg.start_ms >= atMs - 5) {
          const d = reg.end_ms - reg.start_ms;
          reg.start_ms = Math.max(0, Math.round(reg.start_ms + deltaMs));
          reg.end_ms = reg.start_ms + d;
        }
      }
    }
  }

  performPostEditRipple(scopeOverride = null) {
    const scope = scopeOverride || this.rippleScope || "affected_tracks";
    if (this.lastRippleCandidate) {
      const { atMs, deltaMs, trackIds } = this.lastRippleCandidate;
      this.applyLocalRipple(atMs, deltaMs, trackIds, scope);
      this.lastRippleCandidate = null;
      this.commitProject(`Post-Edit Ripple (${scope})`);
      return;
    }
    // Otherwise close gap at playhead on active track!
    const scopeProj = this.getEditingScopeProject();
    const trId = this.activeTrackId;
    const items = [
      ...(scopeProj.clips || []).filter((c) => c.track_id === trId),
      ...(scopeProj.subtitles || []).filter((s) => s.track_id === trId),
    ].sort((a, b) => a.start_ms - b.start_ms);
    const nextItem = items.find((it) => it.start_ms > this.playheadMs);
    const prevEnd = items.filter((it) => it.end_ms <= this.playheadMs).reduce((m, it) => Math.max(m, it.end_ms), 0);
    if (!nextItem || nextItem.start_ms <= prevEnd) {
      this.setStatus("No gap at playhead to ripple-close");
      return;
    }
    const delta = prevEnd - nextItem.start_ms;
    this.applyLocalRipple(nextItem.start_ms, delta, [trId], scope);
    this.commitProject(`Post-Edit Ripple gap (${scope})`);
  }

  topOrTailTrim(side) {
    const scopeProj = this.getEditingScopeProject();
    const ph = Math.round(this.playheadMs);
    const targetClips = [...this.selectedClipIds]
      .map((id) => scopeProj.clips.find((c) => c.id === id))
      .filter(Boolean);
    const targetSubs = [...this.selectedSubIds]
      .map((id) => scopeProj.subtitles.find((s) => s.id === id))
      .filter(Boolean);

    // Fallback to item under playhead on active track
    if (targetClips.length === 0 && targetSubs.length === 0) {
      const cl = scopeProj.clips.find((c) => c.track_id === this.activeTrackId && ph > c.start_ms && ph < c.end_ms);
      if (cl) targetClips.push(cl);
      const sub = scopeProj.subtitles.find((s) => s.track_id === this.activeTrackId && ph > s.start_ms && ph < s.end_ms);
      if (sub) targetSubs.push(sub);
    }
    if (targetClips.length === 0 && targetSubs.length === 0) {
      this.setStatus("Park playhead inside a selected event to Top/Tail trim");
      return;
    }

    let changed = 0;
    for (const c of targetClips) {
      if (c.locked) continue;
      if (side === "start" && ph > c.start_ms && ph < c.end_ms - 80) {
        const delta = ph - c.start_ms;
        c.source_in_ms = Math.max(0, Math.round((c.source_in_ms || 0) + delta * (c.speed_rate || 1)));
        c.start_ms = ph;
        this.recordRippleCandidate(ph, -delta, [c.track_id]);
        if (this.autoRipple) this.applyLocalRipple(c.start_ms, -delta, [c.track_id], this.rippleScope);
        changed++;
      } else if (side === "end" && ph > c.start_ms + 80 && ph < c.end_ms) {
        const delta = ph - c.end_ms;
        const origEnd = c.end_ms;
        c.end_ms = ph;
        this.recordRippleCandidate(origEnd, delta, [c.track_id]);
        if (this.autoRipple) this.applyLocalRipple(origEnd, delta, [c.track_id], this.rippleScope, c.id);
        changed++;
      }
    }
    for (const s of targetSubs) {
      if (s.locked) continue;
      if (side === "start" && ph > s.start_ms && ph < s.end_ms - 80) {
        s.start_ms = ph;
        changed++;
      } else if (side === "end" && ph > s.start_ms + 80 && ph < s.end_ms) {
        s.end_ms = ph;
        changed++;
      }
    }
    if (changed > 0) this.commitProject(side === "start" ? "Top trim to playhead" : "Tail trim to playhead");
  }

  trimEventsToRange() {
    const rIn = this.rangeInMs ?? this.loopInMs;
    const rOut = this.rangeOutMs ?? this.loopOutMs;
    if (rIn == null || rOut == null || rOut - rIn < 80) {
      this.setStatus("Create a time range (Ctrl+Shift+Drag) or Loop In/Out first");
      return;
    }
    const scopeProj = this.getEditingScopeProject();
    let n = 0;
    for (const id of this.selectedClipIds) {
      const c = scopeProj.clips.find((x) => x.id === id);
      if (!c || c.locked) continue;
      const newS = Math.max(c.start_ms, rIn);
      const newE = Math.min(c.end_ms, rOut);
      if (newE - newS >= 80) {
        c.source_in_ms = Math.max(0, Math.round((c.source_in_ms || 0) + (newS - c.start_ms) * (c.speed_rate || 1)));
        c.start_ms = newS;
        c.end_ms = newE;
        n++;
      }
    }
    for (const id of this.selectedSubIds) {
      const s = scopeProj.subtitles.find((x) => x.id === id);
      if (!s || s.locked) continue;
      const newS = Math.max(s.start_ms, rIn);
      const newE = Math.min(s.end_ms, rOut);
      if (newE - newS >= 80) {
        s.start_ms = newS;
        s.end_ms = newE;
        n++;
      }
    }
    if (n > 0) this.commitProject(`Trim ${n} event(s) to range`);
  }

  groupSelectedEvents() {
    const scopeProj = this.getEditingScopeProject();
    if (this.selectedClipIds.size + this.selectedSubIds.size < 2) {
      this.setStatus("Select 2 or more events (Ctrl+Click or Marquee drag) to Group");
      return;
    }
    const gid = `grp_${Date.now()}`;
    for (const cid of this.selectedClipIds) {
      const c = scopeProj.clips.find((x) => x.id === cid);
      if (c) c.group_id = gid;
    }
    for (const sid of this.selectedSubIds) {
      const s = scopeProj.subtitles.find((x) => x.id === sid);
      if (s) s.group_id = gid;
    }
    this.commitProject("Group selected events");
  }

  ungroupSelectedEvents() {
    const scopeProj = this.getEditingScopeProject();
    for (const cid of this.selectedClipIds) {
      const c = scopeProj.clips.find((x) => x.id === cid);
      if (c) c.group_id = "";
    }
    for (const sid of this.selectedSubIds) {
      const s = scopeProj.subtitles.find((x) => x.id === sid);
      if (s) s.group_id = "";
    }
    this.commitProject("Ungroup selected events");
  }

  clearGroupOfSelection() {
    const scopeProj = this.getEditingScopeProject();
    const gids = new Set();
    for (const cid of this.selectedClipIds) {
      const c = scopeProj.clips.find((x) => x.id === cid);
      if (c?.group_id) gids.add(c.group_id);
    }
    for (const sid of this.selectedSubIds) {
      const s = scopeProj.subtitles.find((x) => x.id === sid);
      if (s?.group_id) gids.add(s.group_id);
    }
    if (!gids.size) return;
    for (const c of scopeProj.clips) if (gids.has(c.group_id)) c.group_id = "";
    for (const s of scopeProj.subtitles) if (gids.has(s.group_id)) s.group_id = "";
    this.commitProject("Clear group");
  }

  attachItemToVideoAnchor(item) {
    const scopeProj = this.getEditingScopeProject();
    const anchor = scopeProj.clips.find(
      (c) => c.kind === "video" && c.id !== item.id && item.start_ms >= c.start_ms && item.start_ms < c.end_ms
    );
    if (!anchor) {
      this.setStatus("No underlying video clip found at this event's start time to attach to");
      return;
    }
    item.anchor_clip_id = anchor.id;
    item.anchor_offset_ms = item.start_ms - anchor.start_ms;
    this.commitProject(`Attach to ${anchor.label || "video clip"}`);
  }

  bladeSpeedAtPlayhead(clip = null) {
    const cl = clip || this.getActiveVideoClip();
    if (!cl) return;
    const localMs = Math.round(this.playheadMs - cl.start_ms);
    const dur = cl.end_ms - cl.start_ms;
    if (localMs <= 60 || localMs >= dur - 60) {
      this.setStatus("Park playhead inside the clip to Blade Speed");
      return;
    }
    if (!Array.isArray(cl.speed_segments) || cl.speed_segments.length === 0) {
      cl.speed_segments = [{ start_ms: 0, end_ms: dur, rate: Number(cl.speed_rate ?? 1), ramp_in_ms: 0, ramp_out_ms: 0, hold_source_ms: null, label: "" }];
    }
    const idx = cl.speed_segments.findIndex((s) => localMs > s.start_ms + 30 && localMs < s.end_ms - 30);
    if (idx < 0) return;
    const orig = cl.speed_segments[idx];
    const left = { ...orig, end_ms: localMs, ramp_out_ms: Math.min(120, Math.round((localMs - orig.start_ms) * 0.2)) };
    const right = { ...orig, start_ms: localMs, ramp_in_ms: left.ramp_out_ms };
    cl.speed_segments.splice(idx, 1, left, right);
    this.showRetimeBar = true;
    this.commitProject("Blade Speed segment");
  }

  insertHoldFrameAtPlayhead(clip = null) {
    const cl = clip || this.getActiveVideoClip();
    if (!cl) return;
    const localMs = Math.round(this.playheadMs - cl.start_ms);
    const dur = cl.end_ms - cl.start_ms;
    const holdDur = 1500;
    const insertAt = Math.max(40, Math.min(dur - 40, localMs));
    const rate = Number(cl.speed_rate ?? 1);
    const heldSrc = Math.round((cl.source_in_ms || 0) + insertAt * rate);
    cl.speed_segments = [
      { start_ms: 0, end_ms: insertAt, rate, ramp_in_ms: 0, ramp_out_ms: 0, hold_source_ms: null, label: "" },
      { start_ms: insertAt, end_ms: insertAt + holdDur, rate: 0, ramp_in_ms: 0, ramp_out_ms: 0, hold_source_ms: heldSrc, label: "Hold" },
      { start_ms: insertAt + holdDur, end_ms: dur + holdDur, rate, ramp_in_ms: 0, ramp_out_ms: 0, hold_source_ms: null, label: "" },
    ];
    cl.end_ms += holdDur;
    this.showRetimeBar = true;
    this.commitProject("Insert 1.5s Hold Frame");
  }

  expandClipAudio(clip) {
    if (!clip || clip.kind !== "video") {
      this.setStatus("Select a video clip with embedded audio to Expand Audio (J/L Cut)");
      return;
    }
    const scopeProj = this.getEditingScopeProject();
    let audioTr = scopeProj.tracks.find((t) => t.kind === "audio");
    if (!audioTr) {
      audioTr = {
        id: `trk_a_${Date.now()}`,
        name: "Dialogue Audio",
        kind: "audio",
        role: "dialogue",
        bus_id: "dialogue",
        visible: true,
        muted: false,
        solo: false,
        locked: false,
        gain_db: 0,
      };
      scopeProj.tracks.push(audioTr);
    }
    const newAudioId = `clp_aud_${Date.now()}`;
    const gid = clip.group_id || `grp_${Date.now()}`;
    clip.group_id = gid;
    clip.video_only = true;
    clip.linked_clip_id = newAudioId;

    scopeProj.clips.push({
      id: newAudioId,
      track_id: audioTr.id,
      kind: "audio",
      label: `${clip.label || "Video"} (Audio)`,
      asset_id: clip.asset_id,
      start_ms: clip.start_ms,
      end_ms: clip.end_ms,
      source_in_ms: clip.source_in_ms || 0,
      speed_rate: clip.speed_rate || 1,
      preserve_pitch: clip.preserve_pitch !== false,
      gain_db: clip.gain_db || 0,
      pan: clip.pan || 0,
      fade_in_ms: 15,
      fade_out_ms: 15,
      group_id: gid,
      linked_clip_id: clip.id,
    });
    this.commitProject("Expand audio for J/L cut");
  }

  async analyzeClipAudio(clip, applyNormalize = false) {
    if (!clip?.asset_id) return;
    await this.runAction(applyNormalize ? "Normalize Clip Audio" : "Analyze Audio", async () => {
      const res = await api.analyzeAudio({
        asset_id: clip.asset_id,
        start_ms: clip.source_in_ms || 0,
        dur_ms: clip.end_ms - clip.start_ms,
      });
      if (res) {
        const lufs = Number(res.lufs ?? res.integrated_lufs ?? -18);
        const peak = Number(res.peak_db ?? res.true_peak_db ?? -3);
        if (applyNormalize && Number.isFinite(lufs) && lufs > -70) {
          const target = Number(this.project.audio_master?.target_lufs ?? -14);
          const delta = Math.max(-24, Math.min(18, target - lufs));
          clip.gain_db = Number(Math.max(-24, Math.min(12, (Number(clip.gain_db) || 0) + delta)).toFixed(1));
          await this.commitProject(`Normalize clip to ${target.toFixed(1)} LUFS`);
          this.setStatus(`Normalized: ${lufs.toFixed(1)} → ${target.toFixed(1)} LUFS (Gain ${clip.gain_db >= 0 ? "+" : ""}${clip.gain_db} dB)`, "ok");
        } else {
          this.setStatus(`Audio Analysis: ${lufs.toFixed(1)} LUFS · Peak ${peak.toFixed(1)} dB`, "ok");
        }
      }
    });
  }

  async trimClipToAllFrames(clip) {
    const target = clip || this.getEditingScopeProject().clips.find((c) => c.id === this.selectedClipId);
    if (!target) return;
    const asset = (this.project.assets || []).find((a) => a.id === target.asset_id);
    if (!asset?.duration_ms) {
      this.setStatus("Clip has no source asset duration", "err");
      return;
    }
    const remSrc = Math.max(120, asset.duration_ms - (target.source_in_ms || 0));
    const rate = Math.max(0.05, Math.abs(Number(target.speed_rate) || 1));
    target.end_ms = target.start_ms + Math.max(120, Math.round(remSrc / rate));
    await this.commitProject("Trim event to include all frames");
    this.setStatus(`Extended "${target.label}" to include all remaining source frames`, "ok");
  }

  smartSplit() {
    if (this.rangeInMs != null && this.rangeOutMs != null && this.rangeOutMs > this.rangeInMs + 40) {
      const scopeProj = this.getEditingScopeProject();
      const inMs = Math.round(this.rangeInMs);
      const outMs = Math.round(this.rangeOutMs);
      const removed = outMs - inMs;
      const selIds = this.selectedClipIds.size > 0 ? this.selectedClipIds : null;
      const nextClips = [];
      const affectedTracks = new Set();
      let changed = false;

      for (const cl of scopeProj.clips) {
        if ((selIds && !selIds.has(cl.id)) || cl.locked || cl.end_ms <= inMs || cl.start_ms >= outMs) {
          nextClips.push(cl);
          continue;
        }
        changed = true;
        affectedTracks.add(cl.track_id);
        if (cl.start_ms < inMs - 40) {
          nextClips.push({ ...structuredClone(cl), end_ms: inMs });
        }
        if (cl.end_ms > outMs + 40) {
          const right = structuredClone(cl);
          right.id = `clp_${Date.now()}_${Math.floor(Math.random() * 999)}`;
          const trimDelta = outMs - cl.start_ms;
          right.source_in_ms = Math.max(0, Math.round((cl.source_in_ms || 0) + trimDelta * Math.abs(cl.speed_rate || 1)));
          right.start_ms = outMs;
          nextClips.push(right);
        }
      }
      if (changed) {
        scopeProj.clips = nextClips;
        this.applyLocalRipple(outMs, -removed, [...affectedTracks], this.rippleScope);
        this.rangeInMs = null;
        this.rangeOutMs = null;
        this.commitProject("Smart Split & extract range");
        return;
      }
    }
    this.splitAtCursor();
  }

  showRolesManagerMenu(x, y) {
    if (!this.project.prefs) this.project.prefs = {};
    const prefs = this.project.prefs;
    if (!Array.isArray(prefs.disabled_roles)) prefs.disabled_roles = [];
    const defaultRoles = ["dialogue", "main_video", "pip", "bgm", "music", "game", "sfx", "fx"];
    const order = Array.isArray(prefs.role_order) && prefs.role_order.length ? [...prefs.role_order] : [...defaultRoles];
    const items = [
      {
        label: prefs.show_audio_lanes === false ? "Show Audio Lanes" : "Hide Audio Lanes ✓",
        kbd: "",
        run: () => {
          prefs.show_audio_lanes = prefs.show_audio_lanes === false;
          this.commitProject(prefs.show_audio_lanes ? "Show audio lanes" : "Hide audio lanes");
        },
      },
      "sep",
      ...order.map((role, idx) => {
        const disabled = prefs.disabled_roles.includes(role);
        return {
          label: `${disabled ? "☐" : "☑"} Role: ${role.toUpperCase()} ${disabled ? "(Disabled)" : "(Active)"}`,
          kbd: idx > 0 ? "Toggle" : "Top",
          run: () => {
            if (disabled) prefs.disabled_roles = prefs.disabled_roles.filter((r) => r !== role);
            else prefs.disabled_roles = [...prefs.disabled_roles, role];
            this.commitProject(`${disabled ? "Enable" : "Disable"} role: ${role}`);
          },
        };
      }),
      "sep",
      {
        label: "Move Dialogue / Audio Lanes to Top",
        kbd: "Reorder",
        run: () => {
          prefs.role_order = ["dialogue", "bgm", "music", "game", "sfx", "main_video", "pip", "fx"];
          this.commitProject("Reorder role lanes: Audio first");
        },
      },
      {
        label: "Reset Role Lane Order (Default)",
        kbd: "Reset",
        run: () => {
          prefs.role_order = [];
          prefs.disabled_roles = [];
          prefs.show_audio_lanes = true;
          this.commitProject("Reset role lanes");
        },
      },
    ];
    this.buildCtxMenu(x, y, items);
  }

  // -------------------------------------------------------------------------
  // Caption & Clip CRUD
  // -------------------------------------------------------------------------
  addCaption() {
    const scopeProj = this.getEditingScopeProject();
    const id = `sub_${Date.now()}`;
    const start = Math.round(this.playheadMs);
    const end = start + 2500;
    const tr =
      scopeProj.tracks.find((t) => t.id === this.activeTrackId && t.kind === "subtitle") ||
      scopeProj.tracks.find((t) => t.kind === "subtitle");
    scopeProj.subtitles.push({
      id,
      start_ms: start,
      end_ms: end,
      text: "New caption",
      speaker_id: this.project.speakers[0]?.id || null,
      track_id: tr?.id || "trk_s1",
      scream_active: false,
      fade_in_ms: 120,
      fade_out_ms: 120,
      fade_in_curve: "fast",
      fade_out_curve: "fast",
      motion: defaultMotionConfig(),
    });
    if (end > this.project.duration_ms) this.project.duration_ms = end;
    this.selectSingleEvent(id, true, false);
    this.commitProject("Add caption");
  }

  chainCaption() {
    const scopeProj = this.getEditingScopeProject();
    const cur = scopeProj.subtitles.find((s) => s.id === this.selectedSubId);
    if (!cur) return this.addCaption();
    const dur = Math.max(1000, cur.end_ms - cur.start_ms);
    const id = `sub_${Date.now()}`;
    scopeProj.subtitles.push({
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
    this.selectSingleEvent(id, true, false);
    this.preview.seek(cur.end_ms);
    this.commitProject("Chain caption");
    setTimeout(() => this.inspector.subEditor.focus(), 40);
  }

  dupCaption() {
    const scopeProj = this.getEditingScopeProject();
    const cur = scopeProj.subtitles.find((s) => s.id === this.selectedSubId);
    if (!cur) return;
    const dur = Math.max(800, cur.end_ms - cur.start_ms);
    const copy = structuredClone(cur);
    copy.id = `sub_${Date.now()}`;
    copy.start_ms = cur.end_ms;
    copy.end_ms = cur.end_ms + dur;
    scopeProj.subtitles.push(copy);
    this.selectSingleEvent(copy.id, true, false);
    this.commitProject("Duplicate caption");
  }

  mergeCaption() {
    const scopeProj = this.getEditingScopeProject();
    const idx = scopeProj.subtitles.findIndex((s) => s.id === this.selectedSubId);
    if (idx < 0 || idx >= scopeProj.subtitles.length - 1) return;
    const a = scopeProj.subtitles[idx];
    const b = scopeProj.subtitles[idx + 1];
    a.end_ms = Math.max(a.end_ms, b.end_ms);
    a.text = [a.text, b.text].filter(Boolean).join("\n");
    scopeProj.subtitles.splice(idx + 1, 1);
    this.commitProject("Merge captions");
  }

  deleteSelected() {
    const scopeProj = this.getEditingScopeProject();
    const subDel = new Set(this.selectedSubIds);
    const clipDel = new Set(this.selectedClipIds);
    if (this.selectedSubId) subDel.add(this.selectedSubId);
    if (this.selectedClipId) clipDel.add(this.selectedClipId);
    if (subDel.size === 0 && clipDel.size === 0) return;

    // Expand group members if grouping is active
    if (!this.ignoreGrouping) {
      const gids = new Set();
      for (const c of scopeProj.clips) if (clipDel.has(c.id) && c.group_id) gids.add(c.group_id);
      for (const s of scopeProj.subtitles) if (subDel.has(s.id) && s.group_id) gids.add(s.group_id);
      for (const c of scopeProj.clips) if (gids.has(c.group_id)) clipDel.add(c.id);
      for (const s of scopeProj.subtitles) if (gids.has(s.group_id)) subDel.add(s.id);
    }

    const deletingClips = scopeProj.clips.filter((c) => clipDel.has(c.id));
    const remVideos = scopeProj.clips.filter((c) => c.kind === "video" && !clipDel.has(c.id)).length;
    if (deletingClips.some((c) => c.kind === "video") && remVideos === 0) {
      if (!window.confirm("Delete the only main video clip from the timeline? You can undo with Ctrl+Z.")) return;
    }

    // Track ripple span for Auto-Ripple / Post-Edit Ripple
    const deletedAll = [...deletingClips, ...scopeProj.subtitles.filter((s) => subDel.has(s.id))];
    const minStart = Math.min(...deletedAll.map((x) => x.start_ms));
    const maxEnd = Math.max(...deletedAll.map((x) => x.end_ms));
    const affectedTracks = deletedAll.map((x) => x.track_id);

    scopeProj.subtitles = scopeProj.subtitles.filter((s) => !subDel.has(s.id));
    scopeProj.clips = scopeProj.clips.filter((c) => !clipDel.has(c.id));
    this.clearSelection();

    const gapDelta = -(maxEnd - minStart);
    this.recordRippleCandidate(maxEnd, gapDelta, affectedTracks);
    if (this.autoRipple) {
      this.applyLocalRipple(maxEnd, gapDelta, affectedTracks, this.rippleScope);
    }
    this.commitProject(`Delete ${deletedAll.length} event(s) (Ctrl+Z to undo)`);
  }

  copySelectedEvents() {
    const scopeProj = this.getEditingScopeProject();
    const clips = scopeProj.clips.filter((c) => this.selectedClipIds.has(c.id));
    const subs = scopeProj.subtitles.filter((s) => this.selectedSubIds.has(s.id));
    if (!clips.length && !subs.length) return;
    this.clipboardEvents = { clips: structuredClone(clips), subs: structuredClone(subs) };
    if (clips[0]) copyEventAttributes(clips[0], "clip");
    else if (subs[0]) copyEventAttributes(subs[0], "sub");
    this.setStatus(`Copied ${clips.length + subs.length} event(s) & attributes`);
  }

  pasteClipboardEvents(rippleInsert = false) {
    if (!this.clipboardEvents) return;
    const scopeProj = this.getEditingScopeProject();
    const all = [...this.clipboardEvents.clips, ...this.clipboardEvents.subs];
    if (!all.length) return;
    const minS = Math.min(...all.map((x) => x.start_ms));
    const maxE = Math.max(...all.map((x) => x.end_ms));
    const span = maxE - minS;
    const at = Math.round(this.playheadMs);

    if (rippleInsert) {
      this.applyLocalRipple(at, span, all.map((x) => x.track_id), this.rippleScope);
    }
    this.clearSelection();
    for (const c of this.clipboardEvents.clips) {
      const nc = structuredClone(c);
      nc.id = `clp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      nc.start_ms = at + (c.start_ms - minS);
      nc.end_ms = at + (c.end_ms - minS);
      scopeProj.clips.push(nc);
      this.selectedClipIds.add(nc.id);
      this.selectedClipId = nc.id;
    }
    for (const s of this.clipboardEvents.subs) {
      const ns = structuredClone(s);
      ns.id = `sub_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      ns.start_ms = at + (s.start_ms - minS);
      ns.end_ms = at + (s.end_ms - minS);
      scopeProj.subtitles.push(ns);
      this.selectedSubIds.add(ns.id);
      this.selectedSubId = ns.id;
    }
    this.commitProject(rippleInsert ? "Paste Insert events" : "Paste events");
  }

  insertAssetAtPlayhead(ast) {
    this.dropAssetsOntoTimeline([ast.id], null, Math.round(this.playheadMs));
  }

  dropAssetsOntoTimeline(assetIds, targetTrackId, dropMs) {
    const ids = Array.isArray(assetIds) ? assetIds : [];
    const scopeProj = this.getEditingScopeProject();
    const assets = ids
      .map((id) => (this.project.assets || []).find((a) => a.id === id))
      .filter(Boolean);
    if (!assets.length) return;

    const preferredTrack = targetTrackId ? scopeProj.tracks.find((t) => t.id === targetTrackId) : null;
    const pickTrackForAsset = (ast) => {
      const wantKind = ast.kind === "image" ? "overlay" : ast.kind === "audio" ? "audio" : "video";
      if (preferredTrack && !preferredTrack.locked) {
        if (wantKind === "audio" && preferredTrack.kind === "audio") return preferredTrack;
        if ((wantKind === "video" || wantKind === "overlay") && (preferredTrack.kind === "video" || preferredTrack.kind === "overlay")) {
          return preferredTrack;
        }
      }
      const existing = scopeProj.tracks.find((t) => t.kind === wantKind && !t.locked)
        || scopeProj.tracks.find((t) => (wantKind === "overlay" ? t.kind === "video" : t.kind === wantKind) && !t.locked);
      if (existing) return existing;
      const newTr = {
        id: `trk_${wantKind}_${Date.now()}_${Math.floor(Math.random() * 999)}`,
        name: wantKind === "audio" ? "Audio Track" : wantKind === "overlay" ? "Video Overlay" : "Video Track",
        kind: wantKind,
        role: wantKind === "audio" ? "bgm" : wantKind === "overlay" ? "pip" : "main_video",
        bus_id: wantKind === "audio" ? "music" : "dialogue",
        visible: true,
        muted: false,
        solo: false,
        locked: false,
        gain_db: 0,
      };
      scopeProj.tracks.push(newTr);
      return newTr;
    };

    let cursorMs = Math.max(0, Math.round(dropMs ?? this.playheadMs));
    this.clearSelection();
    const addedIds = [];
    for (let i = 0; i < assets.length; i++) {
      const ast = assets[i];
      const tr = pickTrackForAsset(ast);
      const dur = Math.max(2000, ast.duration_ms || 5000);
      const id = `clp_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`;
      const clipKind = ast.kind === "audio" ? "audio" : tr.kind === "overlay" || ast.kind === "image" ? "overlay" : "video";
      scopeProj.clips.push({
        id,
        track_id: tr.id,
        kind: clipKind,
        label: ast.name,
        asset_id: ast.id,
        start_ms: cursorMs,
        end_ms: cursorMs + dur,
        source_in_ms: 0,
        speed_rate: 1,
        preserve_pitch: true,
        scale: 1,
        pos_x: 0,
        pos_y: 0,
        rotation_deg: 0,
        opacity: 1,
        saturation: 1,
        contrast: 1,
        brightness: 0,
        gain_db: 0,
        pan: 0,
        fade_in_ms: 15,
        fade_out_ms: 15,
      });
      addedIds.push(id);
      this.selectedClipIds.add(id);
      this.selectedClipId = id;
      this.activeTrackId = tr.id;
      cursorMs += dur;
    }

    if (cursorMs > this.project.duration_ms) this.project.duration_ms = cursorMs;
    const label = assets.length === 1 ? `Drop ${assets[0].name}` : `Drop ${assets.length} media items`;
    this.commitProject(label);
    this.setStatus(`${label} at ${fmtTime(Math.max(0, Math.round(dropMs ?? this.playheadMs)))}`, "ok");
  }

  setTimeSelection(inMs, outMs, opts = {}) {
    const lo = Math.max(0, Math.round(Math.min(inMs, outMs)));
    const hi = Math.max(lo, Math.round(Math.max(inMs, outMs)));
    this.rangeInMs = lo;
    this.rangeOutMs = hi;
    this.loopInMs = lo;
    this.loopOutMs = hi;
    if (opts.enableLoop != null) this.loopEnabled = Boolean(opts.enableLoop);
    this.timeline?.renderPlayheadAndLoop();
    this.timeline?.renderRangeBand();
    this.updateTransportUI();
  }

  clearTimeSelection() {
    this.rangeInMs = null;
    this.rangeOutMs = null;
    this.rangeTrackId = null;
    this.loopInMs = null;
    this.loopOutMs = null;
    this.loopEnabled = false;
    this.timeline?.renderPlayheadAndLoop();
    this.timeline?.renderRangeBand();
    this.updateTransportUI();
    this.setStatus("Cleared time selection");
  }

  showTimeSelectionContextMenu(x, y) {
    const lo = this.rangeInMs ?? this.loopInMs;
    const hi = this.rangeOutMs ?? this.loopOutMs;
    if (lo == null || hi == null || hi <= lo) return;
    this.buildCtxMenu(x, y, [
      {
        label: this.loopEnabled ? "Disable Loop Playback" : "Enable Loop Playback",
        kbd: "Q",
        run: () => {
          this.loopEnabled = !this.loopEnabled;
          this.updateTransportUI();
          this.setStatus(`Loop Playback: ${this.loopEnabled ? "On" : "Off"}`);
        },
      },
      {
        label: "Play Selection Looped",
        kbd: "Space",
        run: () => {
          this.loopEnabled = true;
          this.preview.seek(lo);
          this.preview.setPlaying(true);
          this.updateTransportUI();
        },
      },
      "sep",
      {
        label: "Split at Both Sides of Selection",
        kbd: "S",
        run: () => this.splitAtCursor(),
      },
      {
        label: "Smart Split & Delete Selection",
        kbd: "Alt+S",
        run: () => this.smartSplit(),
      },
      {
        label: "Trim Events to Selection",
        kbd: "Ctrl+T",
        run: () => this.trimEventsToRange(),
      },
      {
        label: "Create Named Region from Selection",
        kbd: "R",
        run: () => createRegionFromSelection(this),
      },
      "sep",
      {
        label: "Clear Time Selection",
        kbd: "Esc",
        cls: "danger",
        run: () => this.clearTimeSelection(),
      },
    ]);
  }

  removeAsset(assetId) {
    this.selectedAssetIds.delete(assetId);
    this.project.assets = this.project.assets.filter((a) => a.id !== assetId);
    this.project.clips = this.project.clips.filter((c) => c.asset_id !== assetId);
    this.commitProject("Remove media asset");
  }

  splitAtTimeSelection(selIn, selOut) {
    const scopeProj = this.getEditingScopeProject();
    const hasSelClips = this.selectedClipIds.size > 0;
    const hasSelSubs = this.selectedSubIds.size > 0;
    const hasExplicitSel = hasSelClips || hasSelSubs;
    const middleClipIds = [];
    const middleSubIds = [];
    let splitCount = 0;

    const splitClipAt = (cl, cutMs) => {
      if (cutMs <= cl.start_ms + 40 || cutMs >= cl.end_ms - 40) return [cl];
      const left = structuredClone(cl);
      left.end_ms = cutMs;
      const right = structuredClone(cl);
      right.id = `clp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const dt = cutMs - cl.start_ms;
      right.source_in_ms = Math.max(0, Math.round((cl.source_in_ms || 0) + dt * Math.abs(cl.speed_rate || 1)));
      right.start_ms = cutMs;
      return [left, right];
    };

    const nextClips = [];
    for (const cl of scopeProj.clips) {
      const tr = scopeProj.tracks.find((t) => t.id === cl.track_id);
      const targeted = hasExplicitSel ? this.selectedClipIds.has(cl.id) : true;
      const canCut = targeted && !cl.locked && !tr?.locked && cl.start_ms < selOut - 40 && cl.end_ms > selIn + 40;
      const cutsIn = canCut && selIn > cl.start_ms + 40 && selIn < cl.end_ms - 40;
      const cutsOut = canCut && selOut > cl.start_ms + 40 && selOut < cl.end_ms - 40;
      if (!cutsIn && !cutsOut) {
        nextClips.push(cl);
        continue;
      }
      splitCount++;
      let pieces = [cl];
      if (cutsIn) {
        const [a, b] = splitClipAt(pieces[0], selIn);
        pieces = [a, b];
      }
      if (cutsOut) {
        const last = pieces[pieces.length - 1];
        const [a, b] = splitClipAt(last, selOut);
        pieces = [...pieces.slice(0, -1), a, b];
      }
      for (const p of pieces) {
        nextClips.push(p);
        if (p.start_ms >= selIn - 2 && p.end_ms <= selOut + 2) {
          middleClipIds.push(p.id);
        }
      }
    }

    const nextSubs = [];
    for (const sub of scopeProj.subtitles) {
      const targeted = hasExplicitSel ? this.selectedSubIds.has(sub.id) : true;
      const canCut = targeted && !sub.locked && sub.start_ms < selOut - 40 && sub.end_ms > selIn + 40;
      const cutsIn = canCut && selIn > sub.start_ms + 40 && selIn < sub.end_ms - 40;
      const cutsOut = canCut && selOut > sub.start_ms + 40 && selOut < sub.end_ms - 40;
      if (!cutsIn && !cutsOut) {
        nextSubs.push(sub);
        continue;
      }
      splitCount++;
      const splitSub = (s, cutMs) => {
        const l = structuredClone(s);
        l.end_ms = cutMs;
        const r = structuredClone(s);
        r.id = `sub_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        r.start_ms = cutMs;
        return [l, r];
      };
      let pieces = [sub];
      if (cutsIn) pieces = splitSub(pieces[0], selIn);
      if (cutsOut) {
        const last = pieces[pieces.length - 1];
        pieces = [...pieces.slice(0, -1), ...splitSub(last, selOut)];
      }
      for (const p of pieces) {
        nextSubs.push(p);
        if (p.start_ms >= selIn - 2 && p.end_ms <= selOut + 2) {
          middleSubIds.push(p.id);
        }
      }
    }

    if (splitCount === 0) return false;
    scopeProj.clips = nextClips;
    scopeProj.subtitles = nextSubs;
    this.clearSelection();
    for (const id of middleClipIds) {
      this.selectedClipIds.add(id);
      this.selectedClipId = id;
    }
    for (const id of middleSubIds) {
      this.selectedSubIds.add(id);
      this.selectedSubId = id;
    }
    this.commitProject(`Split at selection (${fmtTime(selIn)} & ${fmtTime(selOut)})`);
    this.setStatus(`Split at both sides (${fmtTime(selIn)} & ${fmtTime(selOut)}) — middle segment selected`, "ok");
    return true;
  }

  async splitAtCursor() {
    // VEGAS behavior: if an active Time/Loop Selection spans across a clip, S splits BOTH sides!
    const selIn = this.rangeInMs ?? this.loopInMs;
    const selOut = this.rangeOutMs ?? this.loopOutMs;
    if (selIn != null && selOut != null && selOut - selIn >= 80) {
      if (this.splitAtTimeSelection(Math.round(selIn), Math.round(selOut))) return;
    }
    await this.runAction("Split", async () => {
      const res = await api.split({
        playhead_ms: Math.round(this.playheadMs),
        selected_sub_id: this.selectedSubId,
        selected_clip_id: this.selectedClipId,
        active_track_id: this.activeTrackId,
      });
      if (res.new_sub_id) this.selectSingleEvent(res.new_sub_id, true, false);
      if (res.new_clip_id) this.selectSingleEvent(res.new_clip_id, false, false);
      this.applyBackendState(res.state);
    });
  }

  assignSpeaker(spId) {
    const scopeProj = this.getEditingScopeProject();
    const targets = this.selectedSubIds.size
      ? [...this.selectedSubIds].map((id) => scopeProj.subtitles.find((s) => s.id === id)).filter(Boolean)
      : [scopeProj.subtitles.find((s) => s.id === this.selectedSubId)].filter(Boolean);
    if (!targets.length) {
      this.setStatus("Select a caption first to assign a speaker");
      return;
    }
    for (const sub of targets) {
      sub.speaker_id = spId;
      sub.style_override = null;
    }
    this.commitProject("Assign speaker");
  }

  getActiveVideoClip() {
    const scopeProj = this.getEditingScopeProject();
    return (
      scopeProj.clips.find((c) => c.id === this.selectedClipId) ||
      scopeProj.clips.find((c) => c.kind === "video" && this.playheadMs >= c.start_ms && this.playheadMs < c.end_ms) ||
      scopeProj.clips.find((c) => c.kind === "video") ||
      null
    );
  }

  getActiveAudioOrVideoClip() {
    const scopeProj = this.getEditingScopeProject();
    return (
      scopeProj.clips.find((c) => c.id === this.selectedClipId && (c.kind === "audio" || c.kind === "video")) ||
      scopeProj.clips.find((c) => (c.kind === "audio" || c.kind === "video") && this.playheadMs >= c.start_ms && this.playheadMs < c.end_ms) ||
      scopeProj.clips.find((c) => c.kind === "audio" || c.kind === "video") ||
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
    const scopeProj = this.getEditingScopeProject();
    const fxTrack = scopeProj.tracks.find((t) => t.kind === "fx");
    if (!fxTrack) return;
    const id = `clp_${Date.now()}`;
    scopeProj.clips.push({
      id,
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
    this.selectSingleEvent(id, false, false);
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

  // -------------------------------------------------------------------------
  // Context Menus (Event, Overlap Transition, Fade Curve, Retime, Track, Region)
  // -------------------------------------------------------------------------
  showMenuAt(menuEl, x, y) {
    document.querySelectorAll(".studio-menu").forEach((m) => { if (m !== menuEl) m.hidden = true; });
    menuEl.hidden = false;
    const r = menuEl.getBoundingClientRect();
    menuEl.style.left = `${Math.max(8, Math.min(window.innerWidth - r.width - 8, x))}px`;
    menuEl.style.top = `${Math.max(8, Math.min(window.innerHeight - r.height - 8, y))}px`;
  }

  buildCtxMenu(x, y, items) {
    const m = document.getElementById("menu-event-ctx");
    m.innerHTML = "";
    for (const it of items) {
      if (it === "sep") {
        const sep = document.createElement("div");
        sep.className = "menu-sep";
        m.appendChild(sep);
        continue;
      }
      const b = document.createElement("button");
      b.className = "menu-item" + (it.cls ? ` ${it.cls}` : "");
      b.innerHTML = `<span>${it.label}</span>${it.kbd ? `<span class="kbd">${it.kbd}</span>` : ""}`;
      b.addEventListener("click", () => {
        m.hidden = true;
        it.run();
      });
      m.appendChild(b);
    }
    this.showMenuAt(m, x, y);
  }

  showEventContextMenu(x, y, item, isSub, track) {
    const entries = [
      { label: "Split at Playhead", kbd: "S", run: () => this.splitAtCursor() },
      { label: "Top Trim to Playhead", kbd: "Alt+[", run: () => this.topOrTailTrim("start") },
      { label: "Tail Trim to Playhead", kbd: "Alt+]", run: () => this.topOrTailTrim("end") },
      "sep",
      { label: item.disabled ? "Enable Event" : "Disable / Mute Event", kbd: "", run: () => { item.disabled = !item.disabled; this.commitProject("Toggle event disable"); } },
      { label: item.locked ? "Unlock Event" : "Lock Event", kbd: "", run: () => { item.locked = !item.locked; this.commitProject("Toggle event lock"); } },
      { label: "Copy Event & Attributes", kbd: "Ctrl+C", run: () => this.copySelectedEvents() },
      { label: "Selective Paste Attributes…", kbd: "", run: () => openPasteAttributesDialog(this) },
      "sep",
      { label: "Group Selected", kbd: "G", run: () => this.groupSelectedEvents() },
      { label: "Ungroup", kbd: "U", run: () => this.ungroupSelectedEvents() },
      { label: item.anchor_clip_id ? "Detach Connected Clip" : "Attach to Video Clip Below", kbd: "", run: () => {
        if (item.anchor_clip_id) { item.anchor_clip_id = ""; this.commitProject("Detach clip"); }
        else this.attachItemToVideoAnchor(item);
      } },
    ];
    if (isSub) {
      entries.push(
        "sep",
        { label: "Duplicate Caption", kbd: "Ctrl+D", run: () => this.dupCaption() },
        { label: "Animate in Track Motion", kbd: "", run: () => this.openTrackMotion("caption", item.id, true) }
      );
    } else {
      entries.push(
        "sep",
        { label: "Blade Speed at Playhead", kbd: "", run: () => this.bladeSpeedAtPlayhead(item) },
        { label: "Insert Hold Frame (1.5s)", kbd: "", run: () => this.insertHoldFrameAtPlayhead(item) },
        { label: "Trim Event to Include All Frames", kbd: "", run: () => this.trimClipToAllFrames(item) },
        { label: item.reversed ? "Un-Reverse Clip" : "Reverse Clip", kbd: "", run: () => { item.reversed = !item.reversed; this.commitProject("Toggle reverse"); } },
        ...(track.kind === "video" ? [{ label: "Expand Audio (J/L Cut)", kbd: "", run: () => this.expandClipAudio(item) }] : []),
        { label: "Auditions / Takes…", kbd: "T", run: () => openAuditionsDialog(this, item.id) },
        { label: "Replace Media…", kbd: "", run: () => openReplaceMediaDialog(this, item.id) },
        { label: "New Compound Clip from Selection", kbd: "", run: () => this.createCompoundFromSelection() },
        { label: "Animate Track Motion", kbd: "", run: () => this.openTrackMotion("track", track.id, true) }
      );
    }
    entries.push("sep", { label: "Delete", kbd: "Del", cls: "danger", run: () => this.deleteSelected() });
    this.buildCtxMenu(x, y, entries);
  }

  showOverlapContextMenu(x, y, ov) {
    const hasProg = Array.isArray(ov.progress_points) && ov.progress_points.length > 0;
    const items = [
      { label: "Transition Properties…", kbd: "FX", run: () => this.selectOverlap(ov.id, true) },
      { label: "Browse Transitions…", kbd: "Alt+7", run: () => { this.leftTab = "transitions"; this.inspector.renderLeft(); } },
      "sep",
      ...["linear", "fast", "slow", "smooth", "sharp"].map((c) => ({
        label: `Fade Curve: ${c[0].toUpperCase() + c.slice(1)}${ov.video_curve === c ? " ✓" : ""}`,
        run: () => {
          const st = this.ensureStoredOverlap(ov);
          st.video_curve = c;
          this.commitProject(`Set overlap curve: ${c}`);
        },
      })),
      "sep",
      {
        label: hasProg ? "Remove Transition Progress Envelope" : "Insert Transition Progress Envelope",
        kbd: "0–100%",
        run: () => {
          const st = this.ensureStoredOverlap(ov);
          st.progress_points = hasProg
            ? []
            : [
                { time_ms: 0, value: 0, curve: "smooth" },
                { time_ms: Math.round(ov.duration_ms), value: 1, curve: "smooth" },
              ];
          this.commitProject(hasProg ? "Remove progress envelope" : "Insert progress envelope");
        },
      },
      {
        label: "Copy Transition",
        run: () => {
          this.copiedTransition = { kind: ov.kind, preset: ov.preset, video_curve: ov.video_curve, audio_curve: ov.audio_curve, params: structuredClone(ov.params || {}) };
          this.setStatus(`Copied transition: ${ov.kind}`);
        },
      },
      ...(this.copiedTransition
        ? [{
            label: `Paste Transition (${this.copiedTransition.kind})`,
            run: () => {
              const st = this.ensureStoredOverlap(ov);
              Object.assign(st, structuredClone(this.copiedTransition));
              this.commitProject("Paste transition");
            },
          }]
        : []),
      "sep",
      {
        label: "Convert to Crossfade",
        run: () => {
          const st = this.ensureStoredOverlap(ov);
          st.kind = "cross_dissolve";
          st.preset = "Default";
          st.params = {};
          this.commitProject("Convert to Cross Dissolve");
        },
      },
      { label: "Convert to Hard Cut", cls: "danger", run: () => this.convertOverlapToCut(ov) },
    ];
    this.buildCtxMenu(x, y, items);
  }

  showFadeContextMenu(x, y, item, side) {
    const field = side === "in" ? "fade_in_curve" : "fade_out_curve";
    const transField = side === "in" ? "fade_in_transition" : "fade_out_transition";
    const cur = item[field] || "linear";
    const items = [
      ...["linear", "fast", "slow", "smooth", "sharp"].map((c) => ({
        label: `Fade ${side === "in" ? "In" : "Out"} Curve: ${c[0].toUpperCase() + c.slice(1)}${cur === c ? " ✓" : ""}`,
        run: () => {
          item[field] = c;
          this.commitProject(`Set fade-${side} curve: ${c}`);
        },
      })),
    ];
    if (item[transField]) {
      items.push("sep", {
        label: "Remove Fade Transition",
        cls: "danger",
        run: () => {
          item[transField] = null;
          this.commitProject(`Remove fade-${side} transition`);
        },
      });
    }
    this.buildCtxMenu(x, y, items);
  }

  showRetimeSegmentMenu(x, y, clip, segIdx) {
    const dur = Math.max(1, clip.end_ms - clip.start_ms);
    const ensureSegs = () => {
      if (!Array.isArray(clip.speed_segments) || !clip.speed_segments.length) {
        clip.speed_segments = [{ start_ms: 0, end_ms: dur, rate: Number(clip.speed_rate ?? 1), ramp_in_ms: 0, ramp_out_ms: 0, hold_source_ms: null, label: "" }];
      }
      return clip.speed_segments;
    };
    const setRate = (r, lbl = "") => {
      const segs = ensureSegs();
      const s = segs[segIdx] || segs[0];
      s.rate = r;
      s.label = lbl;
      if (segs.length === 1 && r > 0) clip.speed_rate = r;
      this.commitProject(`Set speed ${r === 0 ? "Hold" : `${Math.round(r * 100)}%`}`);
    };
    this.buildCtxMenu(x, y, [
      ...[0.25, 0.5, 1.0, 1.5, 2.0, 4.0].map((r) => ({ label: `Speed ${Math.round(r * 100)}%`, run: () => setRate(r) })),
      "sep",
      { label: "Reverse Segment (-100%)", run: () => setRate(-1.0, "Rev") },
      { label: "Hold Frame (0%)", run: () => this.insertHoldFrameAtPlayhead(clip) },
      { label: "Blade Speed at Playhead", run: () => this.bladeSpeedAtPlayhead(clip) },
      {
        label: "Ramp to 0% Freeze",
        run: () => {
          clip.speed_segments = [
            { start_ms: 0, end_ms: Math.round(dur * 0.65), rate: 1.0, ramp_in_ms: 0, ramp_out_ms: 300, hold_source_ms: null, label: "Normal" },
            { start_ms: Math.round(dur * 0.65), end_ms: dur, rate: 0.0, ramp_in_ms: 300, ramp_out_ms: 0, hold_source_ms: Math.round((clip.source_in_ms || 0) + dur * 0.65), label: "Freeze" },
          ];
          this.commitProject("Speed preset: Ramp to 0%");
        },
      },
      {
        label: "Instant Replay (100% → 50%)",
        run: () => {
          clip.speed_segments = [
            { start_ms: 0, end_ms: Math.round(dur * 0.5), rate: 1.0, ramp_in_ms: 0, ramp_out_ms: 150, hold_source_ms: null, label: "Live" },
            { start_ms: Math.round(dur * 0.5), end_ms: dur, rate: 0.5, ramp_in_ms: 150, ramp_out_ms: 0, hold_source_ms: null, label: "Replay 50%" },
          ];
          this.commitProject("Speed preset: Instant Replay");
        },
      },
      "sep",
      {
        label: "Reset to 100% Constant",
        cls: "danger",
        run: () => {
          clip.speed_segments = [];
          clip.speed_rate = 1.0;
          clip.reversed = false;
          this.commitProject("Reset clip speed to 100%");
        },
      },
    ]);
  }

  showTrackContextMenu(x, y, tr) {
    const scopeProj = this.getEditingScopeProject();
    const idx = scopeProj.tracks.findIndex((t) => t.id === tr.id);
    const parentCandidate = idx > 0 ? scopeProj.tracks[idx - 1] : null;
    const items = [];
    if (parentCandidate && tr.kind !== "audio") {
      items.push({
        label: tr.parent_track_id ? "Unindent (Clear Parent Track)" : `Make Compositing Child of "${parentCandidate.name}"`,
        run: () => {
          tr.parent_track_id = tr.parent_track_id ? "" : parentCandidate.id;
          this.commitProject("Toggle parent-child track");
        },
      });
    }
    if (tr.kind === "audio") {
      items.push(
        ...["dialogue", "music", "game", "sfx"].map((busId) => ({
          label: `Route Bus: ${busId[0].toUpperCase() + busId.slice(1)}${(tr.bus_id || tr.role) === busId ? " ✓" : ""}`,
          run: () => {
            tr.bus_id = busId;
            this.commitProject(`Route ${tr.name} to ${busId} bus`);
          },
        }))
      );
    }
    if (scopeProj.tracks.length > 1) {
      items.push("sep", {
        label: "Delete Track",
        cls: "danger",
        run: () => {
          scopeProj.tracks = scopeProj.tracks.filter((t) => t.id !== tr.id);
          scopeProj.clips = scopeProj.clips.filter((c) => c.track_id !== tr.id);
          scopeProj.subtitles = scopeProj.subtitles.filter((s) => s.track_id !== tr.id);
          this.commitProject(`Delete track: ${tr.name}`);
        },
      });
    }
    if (items.length) this.buildCtxMenu(x, y, items);
  }

  showRegionContextMenu(x, y, reg) {
    this.buildCtxMenu(x, y, [
      {
        label: "Rename Region…",
        run: () => {
          const next = window.prompt("Region name:", reg.label || "Region");
          if (next && next.trim()) {
            reg.label = next.trim();
            this.commitProject("Rename region");
          }
        },
      },
      {
        label: "Cycle Region Color",
        run: () => {
          const idx = REGION_COLORS.indexOf(reg.color);
          reg.color = REGION_COLORS[(idx + 1) % REGION_COLORS.length];
          this.commitProject("Change region color");
        },
      },
      {
        label: "Batch Export Regions…",
        run: () => openRegionsAndBatchExportDialog(this, { initialTab: "regions" }),
      },
      "sep",
      {
        label: "Delete Region",
        cls: "danger",
        run: () => {
          this.project.regions = (this.project.regions || []).filter((r) => r.id !== reg.id);
          this.commitProject("Delete region");
        },
      },
    ]);
  }

  // -------------------------------------------------------------------------
  // Menus, Chrome, Splitters, Dialogs & Keymaps Wiring
  // -------------------------------------------------------------------------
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
      else if (act === "save-version") await saveVersionSnapshot(this);
      else if (act === "recovery") await openRecoveryAndVersionsDialog(this);
      else if (act === "import-subs") await this.importSubs();
      else if (act === "export-subs") await this.runAction("Export Subtitles", async () => this.applyBackendState((await api.exportSubs()).state));
      else if (act === "export-queue") openRegionsAndBatchExportDialog(this, { initialTab: "queue" });
      else if (act === "keymaps") openKeymapEditor(this.keymaps);
    });

    const btnTools = document.getElementById("btn-tools-menu");
    const menuTools = document.getElementById("menu-tools");
    btnTools.addEventListener("click", (e) => {
      e.stopPropagation();
      const r = btnTools.getBoundingClientRect();
      this.showMenuAt(menuTools, r.left, r.bottom + 4);
      btnTools.setAttribute("aria-expanded", String(!menuTools.hidden));
    });
    menuTools.addEventListener("click", (e) => {
      const act = e.target.closest?.("[data-tool-action]")?.dataset.toolAction;
      if (!act) return;
      menuTools.hidden = true;
      if (act === "transcript") openTranscriptSearchDialog(this, { sourceTrimmer: this.sourceTrimmer });
      else if (act === "visual") openVisualSearchDialog(this, { sourceTrimmer: this.sourceTrimmer });
      else if (act === "silence") openSilenceDetectDialog(this);
      else if (act === "scenes") openSceneDetectDialog(this);
      else if (act === "beats") openBeatDetectDialog(this);
      else if (act === "paste-attrs") openPasteAttributesDialog(this);
      else if (act === "auditions") openAuditionsDialog(this, this.selectedClipId);
      else if (act === "replace-media") openReplaceMediaDialog(this, this.selectedClipId);
      else if (act === "proxies") toggleProxyMode(this);
      else if (act === "compound-new") this.createCompoundFromSelection();
      else if (act === "keymaps") openKeymapEditor(this.keymaps);
    });

    const btnAddTrk = document.getElementById("btn-add-track");
    const menuTrk = document.getElementById("menu-add-track");
    btnAddTrk.addEventListener("click", (e) => {
      e.stopPropagation();
      const r = btnAddTrk.getBoundingClientRect();
      this.showMenuAt(menuTrk, r.left, r.top - 220);
    });
    menuTrk.addEventListener("click", (e) => {
      const val = e.target.closest?.("[data-track-kind]")?.dataset.trackKind;
      if (!val) return;
      menuTrk.hidden = true;
      const [kind, role] = val.split(":");
      const scopeProj = this.getEditingScopeProject();
      const n = scopeProj.tracks.length + 1;
      const names = { dialogue: "Captions", sign_tl: "Labels", main_video: "Video", pip: "Overlay / PiP", fx: "FX Bus", bgm: "Music", sfx: "Audio / SFX" };
      const busId = role === "bgm" ? "music" : role === "sfx" ? "sfx" : "dialogue";
      scopeProj.tracks.unshift({
        id: `trk_${Date.now()}`,
        name: `${names[role] || "Track"} ${n}`,
        kind,
        role,
        bus_id: busId,
        visible: true,
        muted: false,
        solo: false,
        locked: false,
        gain_db: 0,
        auto_duck: false,
        duck_amount_db: -12,
        style: structuredClone(this.project.default_style),
        motion: defaultMotionConfig(),
      });
      this.commitProject(`Add ${names[role] || kind} track`);
    });

    document.addEventListener("pointerdown", (e) => {
      if (!e.target.closest?.(".studio-menu") && !e.target.closest?.("#btn-file-menu") && !e.target.closest?.("#btn-tools-menu") && !e.target.closest?.("#btn-add-track")) {
        document.querySelectorAll(".studio-menu").forEach((m) => (m.hidden = true));
        btnFile.setAttribute("aria-expanded", "false");
        btnTools.setAttribute("aria-expanded", "false");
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
        this.ensureInspectorVisible();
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

    const wsSel = document.getElementById("workspace-select");
    wsSel.value = this.workspaceMgr.activeId || "default";
    wsSel.addEventListener("change", () => this.workspaceMgr.apply(wsSel.value));

    const dockL = this.dockLeftEl;
    const dockR = this.dockRightEl;
    document.getElementById("btn-toggle-left").addEventListener("click", (e) => {
      if (this.popouts.isPoppedOut("library")) {
        this.popouts.focus("library");
        return;
      }
      const collapsed = dockL.classList.toggle("collapsed");
      e.currentTarget.classList.toggle("active", !collapsed);
      setTimeout(() => this.preview.resizeCanvas(), 240);
    });
    document.getElementById("btn-toggle-right").addEventListener("click", (e) => {
      if (this.popouts.isPoppedOut("inspector")) {
        this.popouts.focus("inspector");
        return;
      }
      const collapsed = dockR.classList.toggle("collapsed");
      e.currentTarget.classList.toggle("active", !collapsed);
      setTimeout(() => this.preview.resizeCanvas(), 240);
    });
    document.getElementById("btn-popout-library")?.addEventListener("click", () => this.popouts.togglePopOut("library"));
    document.getElementById("btn-popout-inspector")?.addEventListener("click", () => this.popouts.togglePopOut("inspector"));

    document.querySelectorAll("[data-left-tab]").forEach((b) => {
      b.addEventListener("click", () => { this.leftTab = b.dataset.leftTab; this.inspector.renderLeft(); });
    });
    document.querySelectorAll("[data-insp-tab]").forEach((b) => {
      b.addEventListener("click", () => { this.inspTab = b.dataset.inspTab; this.inspector.renderRight(); });
    });

    // Inline caption editor
    let editTimer = null;
    this.inspector.subEditor.addEventListener("input", (e) => {
      const sub = this.getEditingScopeProject().subtitles.find((s) => s.id === this.selectedSubId);
      if (!sub) return;
      sub.text = e.target.value;
      this.preview.renderOverlay();
      clearTimeout(editTimer);
      editTimer = setTimeout(() => this.commitProject("Edit caption text", false), 500);
    });
    document.getElementById("btn-sub-scream").addEventListener("click", () => {
      const sub = this.getEditingScopeProject().subtitles.find((s) => s.id === this.selectedSubId);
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

    // Stage toolbar & Transport
    document.getElementById("btn-toggle-source").addEventListener("click", () => this.toggleSourceMonitor());
    document.getElementById("btn-toggle-multicam").addEventListener("click", () => this.toggleMulticam());
    document.getElementById("btn-toggle-scopes").addEventListener("click", () => this.toggleScopes());
    document.getElementById("btn-compare-fx").addEventListener("click", () => this.toggleCompareSplit());
    document.getElementById("btn-safe-guides").addEventListener("click", () => { this.showSafeGuides = !this.showSafeGuides; this.updateTransportUI(); this.preview.renderOverlay(); });
    document.getElementById("btn-alpha-grid").addEventListener("click", () => { this.alphaGrid = !this.alphaGrid; this.updateTransportUI(); });
    document.getElementById("btn-proxy-mode").addEventListener("click", () => toggleProxyMode(this));
    document.getElementById("viewer-zoom").addEventListener("change", (e) => this.preview.applyViewerZoom(e.target.value));
    document.getElementById("btn-save-frame").addEventListener("click", async () => {
      await this.runAction("Snapshot", async () => this.applyBackendState((await api.saveFrame(this.playheadMs)).state));
    });

    document.getElementById("btn-jump-start").addEventListener("click", () => { this.preview.seek(0); this.timeline.ensurePlayheadVisible(); });
    document.getElementById("btn-jump-end").addEventListener("click", () => { this.preview.seek(this.getEditingScopeProject().duration_ms || 60000); this.timeline.ensurePlayheadVisible(); });
    document.getElementById("btn-play").addEventListener("click", () => { this.preview.setPlaying(!this.playing); this.updateTransportUI(); });
    document.getElementById("btn-prev-frame").addEventListener("click", () => this.stepFrames(-1));
    document.getElementById("btn-next-frame").addEventListener("click", () => this.stepFrames(1));
    document.getElementById("btn-audio-scrub").addEventListener("click", () => {
      this.audioScrubEnabled = !this.audioScrubEnabled;
      this.preview.audioEngine.setScrubEnabled(this.audioScrubEnabled);
      this.updateTransportUI();
    });
    document.getElementById("btn-speed").addEventListener("click", () => {
      const spds = [0.5, 1.0, 1.5, 2.0, 4.0];
      this.playbackSpeed = spds[(spds.indexOf(this.playbackSpeed) + 1) % spds.length];
      this.updateTransportUI();
    });
    document.getElementById("btn-mute").addEventListener("click", () => {
      this.muted = !this.muted;
      this.preview.applyVolume();
      this.updateTransportUI();
    });
    document.getElementById("vol-slider").addEventListener("input", (e) => this.setVolume(parseFloat(e.target.value)));

    // Click-to-edit timecode jump
    const wireTimecodeBtn = () => {
      const btn = document.getElementById("tc-now");
      if (!btn) return;
      btn.addEventListener("click", () => {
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
          wireTimecodeBtn();
          this.updateTimecodeUI();
        };
        inp.addEventListener("keydown", (e) => { if (e.key === "Enter") restore(true); if (e.key === "Escape") restore(false); });
        inp.addEventListener("blur", () => restore(true));
      });
    };
    wireTimecodeBtn();

    // Timeline toolbar controls
    document.getElementById("btn-tl-split").addEventListener("click", () => this.splitAtCursor());
    document.getElementById("btn-tl-snap").addEventListener("click", () => { this.snapEnabled = !this.snapEnabled; this.updateTransportUI(); });
    document.getElementById("btn-tl-quantize").addEventListener("click", () => {
      this.quantizeFrames = !this.quantizeFrames;
      if (this.project.prefs) this.project.prefs.quantize_frames = this.quantizeFrames;
      this.updateTransportUI();
      this.setStatus(`Quantize to Frames: ${this.quantizeFrames ? "On" : "Off"}`);
    });
    document.getElementById("btn-tl-xfade").addEventListener("click", () => {
      this.autoCrossfade = !this.autoCrossfade;
      if (this.project.prefs) this.project.prefs.auto_crossfade = this.autoCrossfade;
      this.commitProject(`Auto-Crossfade ${this.autoCrossfade ? "On" : "Off"}`, false);
    });
    document.getElementById("btn-tl-ripple").addEventListener("click", () => {
      this.autoRipple = !this.autoRipple;
      if (this.project.prefs) this.project.prefs.auto_ripple = this.autoRipple;
      this.updateTransportUI();
      this.setStatus(`Auto-Ripple: ${this.autoRipple ? `On (${this.rippleScope})` : "Off"}`);
    });
    document.getElementById("tl-ripple-scope").addEventListener("change", (e) => {
      this.rippleScope = e.target.value;
      if (this.project.prefs) this.project.prefs.ripple_scope = this.rippleScope;
    });
    document.getElementById("btn-tl-post-ripple").addEventListener("click", () => this.performPostEditRipple());
    document.getElementById("btn-tl-retime").addEventListener("click", () => { this.showRetimeBar = !this.showRetimeBar; this.updateTransportUI(); this.timeline.render(); });
    document.getElementById("btn-tl-env-vol").addEventListener("click", () => { this.showVolumeEnv = !this.showVolumeEnv; this.updateTransportUI(); this.timeline.render(); });
    document.getElementById("btn-tl-env-pan").addEventListener("click", () => { this.showPanEnv = !this.showPanEnv; this.updateTransportUI(); this.timeline.render(); });
    document.getElementById("btn-tl-env-vel").addEventListener("click", () => { this.showVelocityEnv = !this.showVelocityEnv; this.updateTransportUI(); this.timeline.render(); });
    document.getElementById("btn-tl-skim").addEventListener("click", () => { this.skimEnabled = !this.skimEnabled; this.updateTransportUI(); });
    document.getElementById("btn-tl-lock-env")?.addEventListener("click", () => {
      this.lockEnvelopes = !this.lockEnvelopes;
      if (this.project.prefs) this.project.prefs.lock_envelopes = this.lockEnvelopes;
      this.updateTransportUI();
      this.setStatus(`Lock Envelopes to Events: ${this.lockEnvelopes ? "On" : "Off"}`);
    });
    document.getElementById("btn-tl-roles")?.addEventListener("click", (e) => {
      e.stopPropagation();
      const r = e.currentTarget.getBoundingClientRect();
      this.showRolesManagerMenu(r.left, r.bottom + 4);
    });
    document.getElementById("btn-tl-ignore-grp").addEventListener("click", () => {
      this.ignoreGrouping = !this.ignoreGrouping;
      if (this.project.prefs) this.project.prefs.ignore_grouping = this.ignoreGrouping;
      this.updateTransportUI();
    });
    document.getElementById("btn-tl-marker").addEventListener("click", () => {
      this.getEditingScopeProject().markers.push({ id: `mk_${Date.now()}`, time_ms: Math.round(this.playheadMs), label: "Marker", kind: "marker" });
      this.commitProject("Add marker");
    });
    document.getElementById("btn-tl-region").addEventListener("click", () => createRegionFromSelection(this));
    document.getElementById("btn-tl-in").addEventListener("click", () => {
      const t = Math.round(this.playheadMs);
      this.loopInMs = t;
      this.rangeInMs = t;
      if (this.loopOutMs != null && this.loopOutMs > t) this.rangeOutMs = this.loopOutMs;
      this.timeline.renderPlayheadAndLoop();
      this.timeline.renderRangeBand();
      this.updateTransportUI();
    });
    document.getElementById("btn-tl-out").addEventListener("click", () => {
      const t = Math.round(this.playheadMs);
      this.loopOutMs = t;
      this.rangeOutMs = t;
      if (this.loopInMs != null && t > this.loopInMs) {
        this.rangeInMs = this.loopInMs;
        this.loopEnabled = true;
      }
      this.timeline.renderPlayheadAndLoop();
      this.timeline.renderRangeBand();
      this.updateTransportUI();
    });
    document.getElementById("btn-tl-loop").addEventListener("click", () => {
      this.loopEnabled = !this.loopEnabled;
      this.updateTransportUI();
      this.setStatus(`Loop Playback: ${this.loopEnabled ? "On" : "Off"}`);
    });
    window.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && !document.querySelector("dialog[open], .modal-overlay")) {
        if (this.loopInMs != null || this.rangeInMs != null) {
          this.clearTimeSelection();
        }
      }
    });
    document.getElementById("tl-role-focus").addEventListener("change", (e) => {
      this.focusRole = e.target.value;
      if (this.project.prefs) this.project.prefs.focus_role = this.focusRole;
      this.timeline.render();
    });
    document.getElementById("btn-tl-30s").addEventListener("click", () => this.timeline.zoomToWindow(30000));
    document.getElementById("btn-tl-2m").addEventListener("click", () => this.timeline.zoomToWindow(120000));
    document.getElementById("btn-tl-in-zoom").addEventListener("click", () => this.timeline.zoomAt(1.6));
    document.getElementById("btn-tl-out-zoom").addEventListener("click", () => this.timeline.zoomAt(1 / 1.6));
    document.getElementById("btn-tl-fit").addEventListener("click", () => this.timeline.fit());
    document.getElementById("btn-tl-wave-zoom").addEventListener("click", () => {
      const next = this.timeline.waveZoom >= 3.5 ? 1.0 : this.timeline.waveZoom + 0.5;
      this.timeline.adjustWaveformZoom(next - this.timeline.waveZoom);
    });
  }

  stepFrames(count) {
    this.preview.setPlaying(false);
    const frameMs = Math.round(1000 / Math.max(24, this.project.canvas_fps || 30));
    this.preview.seek(this.playheadMs + count * frameMs, { scrubAudio: this.audioScrubEnabled });
    this.refreshMotionViews();
    this.updateTransportUI();
  }

  jumpToBoundary(dir, markersOnly = false) {
    const scopeProj = this.getEditingScopeProject();
    const pts = new Set([0, scopeProj.duration_ms || 60000]);
    for (const m of scopeProj.markers || []) pts.add(m.time_ms);
    for (const reg of scopeProj.regions || []) { pts.add(reg.start_ms); pts.add(reg.end_ms); }
    if (!markersOnly) {
      for (const c of scopeProj.clips || []) { pts.add(c.start_ms); pts.add(c.end_ms); }
      for (const s of scopeProj.subtitles || []) { pts.add(s.start_ms); pts.add(s.end_ms); }
    }
    const sorted = [...pts].sort((a, b) => a - b);
    const ph = Math.round(this.playheadMs);
    const target = dir < 0 ? [...sorted].reverse().find((t) => t < ph - 10) : sorted.find((t) => t > ph + 10);
    if (target != null) {
      this.preview.seek(target);
      this.timeline.ensurePlayheadVisible();
    }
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
    document.querySelectorAll("dialog.studio-dialog").forEach((dlg) => {
      dlg.addEventListener("click", (e) => {
        if (e.target === dlg) dlg.close();
      });
    });

    // Render & Batch Export Dialog
    const dlgRen = document.getElementById("dlg-render");
    const renPresetSel = document.getElementById("ren-preset");
    const renCrf = document.getElementById("ren-crf");
    const renAlpha = document.getElementById("ren-alpha");
    const renCodec = document.getElementById("ren-codec");
    const renStems = document.getElementById("ren-stems");

    const updCrf = () => {
      const v = parseInt(renCrf.value, 10);
      const q = v <= 15 ? "Near Lossless" : v <= 20 ? "High" : v <= 25 ? "Balanced" : "Compact";
      document.getElementById("ren-crf-val").textContent = `${v} · ${q}`;
    };
    renCrf.addEventListener("input", updCrf);
    renAlpha.addEventListener("change", () => {
      if (renAlpha.checked) { renCodec.value = "prores_ks"; renCodec.disabled = true; }
      else renCodec.disabled = false;
    });

    const populateRenderPresets = () => {
      const all = getAllRenderPresets(this.project);
      renPresetSel.innerHTML = "";
      for (const pr of all) {
        const opt = document.createElement("option");
        opt.value = pr.id;
        opt.textContent = pr.name;
        renPresetSel.appendChild(opt);
      }
    };
    renPresetSel.addEventListener("change", () => {
      const pr = getAllRenderPresets(this.project).find((p) => p.id === renPresetSel.value);
      if (!pr?.options) return;
      const o = pr.options;
      if (o.resolution) document.getElementById("ren-res").value = o.resolution;
      if (o.codec) renCodec.value = o.codec;
      if (o.crf != null) { renCrf.value = String(o.crf); updCrf(); }
      if (o.fps) document.getElementById("ren-fps").value = o.use_source_fps ? "source" : String(o.fps);
      renAlpha.checked = Boolean(o.subs_only_transparent || o.codec === "prores_ks");
      renCodec.disabled = renAlpha.checked;
      renStems.checked = Boolean(pr.export_stems || o.export_stems);
    });

    document.getElementById("btn-ren-save-preset").addEventListener("click", () => {
      const name = window.prompt("Save Render Preset name:", `Custom Preset ${(this.project.render_presets?.length || 0) + 1}`);
      if (!name || !name.trim()) return;
      const [w, h] = document.getElementById("ren-res").value.split("x").map(Number);
      this.project.render_presets.push({
        id: `rp_${Date.now()}`,
        name: name.trim(),
        category: "User",
        export_stems: renStems.checked,
        options: {
          resolution: `${w}x${h}`,
          width: w,
          height: h,
          codec: renCodec.value,
          crf: parseInt(renCrf.value, 10),
          fps: document.getElementById("ren-fps").value === "source" ? 60 : parseInt(document.getElementById("ren-fps").value, 10),
          use_source_fps: document.getElementById("ren-fps").value === "source",
          subs_only_transparent: renAlpha.checked,
          export_stems: renStems.checked,
        },
      });
      populateRenderPresets();
      this.commitProject(`Save render preset: ${name.trim()}`);
    });

    document.getElementById("btn-ren-queue").addEventListener("click", () => {
      dlgRen.close();
      openRegionsAndBatchExportDialog(this, { initialTab: "queue" });
    });

    document.getElementById("btn-render").addEventListener("click", () => {
      populateRenderPresets();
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
        export_stems: renStems.checked,
        stem_roles: renStems.checked ? ["dialogue", "music", "game", "sfx"] : [],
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

    // Transcribe Studio Options Window (Configure-Before-Execute + Floating OS Pop-Out)
    const tp = this.transcribePanelEl;
    const tq = (sel) => tp?.querySelector(sel);

    // Restore persisted user defaults (HF token, engine, diarization preferences)
    try {
      const saved = JSON.parse(localStorage.getItem("clippa-transcribe-prefs") || "{}");
      if (saved.engine && tq("#wh-engine")) tq("#wh-engine").value = saved.engine;
      if (saved.lang && tq("#wh-lang")) tq("#wh-lang").value = saved.lang;
      if (saved.device && tq("#wh-dev")) tq("#wh-dev").value = saved.device;
      if (saved.diarize_mode && tq("#wh-diar-mode")) tq("#wh-diar-mode").value = saved.diarize_mode;
      if (saved.max_words != null && tq("#wh-max-words")) tq("#wh-max-words").value = String(saved.max_words);
      if (saved.hf_token && tq("#wh-hf-token")) tq("#wh-hf-token").value = saved.hf_token;
      if (typeof saved.diarize === "boolean" && tq("#wh-diarize")) tq("#wh-diarize").checked = saved.diarize;
      if (typeof saved.vad_filter === "boolean" && tq("#wh-vad")) tq("#wh-vad").checked = saved.vad_filter;
      if (typeof saved.auto_assign_speakers === "boolean" && tq("#wh-auto-spk")) tq("#wh-auto-spk").checked = saved.auto_assign_speakers;
      if (typeof saved.split_overlap_tracks === "boolean" && tq("#wh-split-ov")) tq("#wh-split-ov").checked = saved.split_overlap_tracks;
    } catch {}

    const syncDiarVisibility = () => {
      const box = tq("#wh-diarize-opts");
      if (box && tq("#wh-diarize")) box.hidden = !tq("#wh-diarize").checked;
    };
    syncDiarVisibility();
    tq("#wh-diarize")?.addEventListener("change", syncDiarVisibility);

    const closeTranscribeWindow = () => {
      if (this.popouts.isPoppedOut("transcribe")) {
        this.popouts.dockBack("transcribe", { keepOpen: false });
      } else if (this.dlgWhisperEl?.open) {
        this.dlgWhisperEl.close();
        document.getElementById("btn-whisper")?.classList.remove("active");
      }
    };
    tq("#btn-wh-close")?.addEventListener("click", closeTranscribeWindow);
    tq("#btn-wh-close-top")?.addEventListener("click", closeTranscribeWindow);
    tq("#btn-popout-transcribe")?.addEventListener("click", () => this.popouts.togglePopOut("transcribe"));

    this.openTranscribeOptionsWindow = () => {
      const mediaAssets = (this.project.assets || []).filter((a) => a.kind === "video" || a.kind === "audio");
      const assetSel = tq("#wh-asset");
      if (assetSel) {
        const prevVal = assetSel.value;
        assetSel.innerHTML = "";
        if (!mediaAssets.length) {
          const o = document.createElement("option");
          o.value = "";
          o.textContent = "No video or audio imported yet";
          assetSel.appendChild(o);
        } else {
          for (const a of mediaAssets) {
            const o = document.createElement("option");
            o.value = a.id;
            o.textContent = `${a.name} (${a.kind})`;
            assetSel.appendChild(o);
          }
          if (mediaAssets.some((a) => a.id === prevVal)) assetSel.value = prevVal;
        }
      }

      const subTracks = (this.project.tracks || []).filter((t) => t.kind === "subtitle");
      const trkSel = tq("#wh-track");
      if (trkSel) {
        const prevTrk = trkSel.value;
        trkSel.innerHTML = "";
        for (const tr of subTracks) {
          const o = document.createElement("option");
          o.value = tr.id;
          o.textContent = tr.name;
          trkSel.appendChild(o);
        }
        if (subTracks.some((t) => t.id === prevTrk)) trkSel.value = prevTrk;
      }

      const selIn = this.loopInMs ?? this.rangeInMs;
      const selOut = this.loopOutMs ?? this.rangeOutMs;
      const hasRange = selIn != null && selOut != null && selOut > selIn;
      const rangeChk = tq("#wh-range-only");
      const rangeLbl = tq("#wh-range-lbl");
      if (rangeChk) {
        rangeChk.disabled = !hasRange;
        if (!hasRange) rangeChk.checked = false;
      }
      if (rangeLbl) {
        rangeLbl.textContent = hasRange ? `${fmtTime(selIn)} → ${fmtTime(selOut)}` : "(set In/Out on timeline)";
      }

      const hasMedia = mediaAssets.length > 0;
      const startBtn = tq("#btn-wh-start");
      if (startBtn) startBtn.disabled = !hasMedia;
      const stEl = tq("#wh-status");
      if (stEl && !this.whTimer) {
        stEl.textContent = hasMedia
          ? "Configure your model, speaker detection & timing options, then click Start Transcription."
          : "Open a video or audio file first before transcribing.";
      }

      // Open as a real separate floating OS window by default (Configure-Before-Execute + VEGAS windowing!)
      if (!this.popouts.popOut("transcribe")) {
        if (this.dlgWhisperEl && !this.dlgWhisperEl.open) this.dlgWhisperEl.showModal();
      }
    };

    document.getElementById("btn-whisper").addEventListener("click", () => this.openTranscribeOptionsWindow());

    tq("#btn-wh-start")?.addEventListener("click", async () => {
      const startBtn = tq("#btn-wh-start");
      startBtn.disabled = true;

      const selIn = this.loopInMs ?? this.rangeInMs;
      const selOut = this.loopOutMs ?? this.rangeOutMs;
      const useRange = Boolean(tq("#wh-range-only")?.checked && selIn != null && selOut != null && selOut > selIn);
      const maxWords = Number(tq("#wh-max-words")?.value ?? 8);

      const payload = {
        asset_id: tq("#wh-asset")?.value || "",
        track_id: tq("#wh-track")?.value || "trk_s1",
        engine: tq("#wh-engine")?.value || "faster_whisper_turbo",
        lang: tq("#wh-lang")?.value || "auto",
        translate: Boolean(tq("#wh-translate")?.checked),
        device: tq("#wh-dev")?.value || "0",
        batch_size: 16,
        vad_filter: Boolean(tq("#wh-vad")?.checked),
        word_timestamps: maxWords > 0,
        max_words_per_line: maxWords,
        initial_prompt: (tq("#wh-prompt")?.value || "").trim(),
        diarize: Boolean(tq("#wh-diarize")?.checked),
        diarize_mode: tq("#wh-diar-mode")?.value || "auto",
        min_speakers: Math.max(0, Number(tq("#wh-min-spk")?.value || 0)),
        max_speakers: Math.max(1, Number(tq("#wh-max-spk")?.value || 6)),
        hf_token: (tq("#wh-hf-token")?.value || "").trim(),
        auto_assign_speakers: Boolean(tq("#wh-auto-spk")?.checked),
        split_overlap_tracks: Boolean(tq("#wh-split-ov")?.checked),
        range_start_ms: useRange ? Math.round(selIn) : 0,
        range_end_ms: useRange ? Math.round(selOut) : 0,
      };

      try {
        localStorage.setItem(
          "clippa-transcribe-prefs",
          JSON.stringify({
            engine: payload.engine,
            lang: payload.lang,
            device: payload.device,
            diarize: payload.diarize,
            diarize_mode: payload.diarize_mode,
            vad_filter: payload.vad_filter,
            max_words: payload.max_words_per_line,
            auto_assign_speakers: payload.auto_assign_speakers,
            split_overlap_tracks: payload.split_overlap_tracks,
            hf_token: payload.hf_token,
          })
        );
      } catch {}

      const res = await this.runAction("Transcribe", () => api.transcribeStart(payload));
      if (res) {
        this.applyBackendState(res.state);
        if (res.ok) {
          if (tq("#btn-wh-cancel")) tq("#btn-wh-cancel").hidden = false;
          if (tq("#wh-progress")) tq("#wh-progress").hidden = false;
          this.pollWhisper();
        } else {
          startBtn.disabled = false;
        }
      } else {
        startBtn.disabled = false;
      }
    });

    tq("#btn-wh-cancel")?.addEventListener("click", async () => {
      await this.runAction("Cancel Transcription", async () => this.applyBackendState(await api.transcribeCancel()));
      clearInterval(this.whTimer);
      this.whTimer = null;
      if (tq("#wh-progress")) tq("#wh-progress").hidden = true;
      if (tq("#btn-wh-cancel")) tq("#btn-wh-cancel").hidden = true;
      if (tq("#btn-wh-start")) tq("#btn-wh-start").disabled = false;
    });

    // Command Palette (live keymap-annotated commands!)
    const dlgCmd = document.getElementById("dlg-cmd");
    const cmdSearch = document.getElementById("cmd-search");
    let cmdIdx = 0;
    let filteredCmds = [];

    const buildAllCommands = () => [
      ...this.keymaps.getCommandList().filter((c) => c.hasHandler),
      { label: "Open Media…", kbd: "", run: () => this.openMedia("video") },
      { label: "Import Subtitles…", kbd: "", run: () => this.importSubs() },
      { label: "Export Subtitles…", kbd: "", run: () => this.runAction("Export Subtitles", async () => this.applyBackendState((await api.exportSubs()).state)) },
      { label: "Transcribe Studio Options…", kbd: "", run: () => this.openTranscribeOptionsWindow() },
      { label: "Add Caption", kbd: "", run: () => this.addCaption() },
      { label: "Open Track Motion Studio (Pop-Out Window)", kbd: "", run: () => this.openTrackMotion("caption", this.selectedSubId, true) },
      { label: "Pop Out / Dock Track Motion Window", kbd: "", run: () => this.popouts.togglePopOut("track_motion") },
      { label: "Pop Out / Dock Inspector Window", kbd: "", run: () => this.popouts.togglePopOut("inspector") },
      { label: "Pop Out / Dock Library Window", kbd: "", run: () => this.popouts.togglePopOut("library") },
      { label: "Pop Out / Dock Video Scopes Window", kbd: "", run: () => this.popouts.togglePopOut("scopes") },
      { label: "Pop Out / Dock Source Trimmer Window", kbd: "", run: () => this.popouts.togglePopOut("source") },
      { label: "Pop Out / Dock Multicam Window", kbd: "", run: () => this.popouts.togglePopOut("multicam") },
      { label: "Dock All Floating Windows", kbd: "", run: () => this.popouts.dockAll() },
      { label: "Toggle Before / After FX Split Compare", kbd: "", run: () => this.toggleCompareSplit() },
      { label: "Toggle Video Scopes", kbd: "", run: () => this.toggleScopes() },
      { label: "Toggle Proxy Playback Mode", kbd: "", run: () => toggleProxyMode(this) },
      { label: "New Compound Clip from Selection", kbd: "", run: () => this.createCompoundFromSelection() },
      { label: "Recovery Snapshots & Versions…", kbd: "", run: () => openRecoveryAndVersionsDialog(this) },
      { label: "Fit Whole Timeline", kbd: "", run: () => this.timeline.fit() },
      { label: "Toggle AMOLED / Paper Light Theme", kbd: "", run: () => this.applyTheme(this.theme === "light" ? "amoled" : "light") },
      { label: "Render Video", kbd: "", run: () => document.getElementById("btn-render").click() },
    ];

    const renderCmds = (q = "") => {
      const all = buildAllCommands();
      filteredCmds = all.filter((x) => `${x.label} ${x.kbd || ""}`.toLowerCase().includes(q.toLowerCase()));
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
    this.openCommandPalette = () => {
      cmdSearch.value = "";
      cmdIdx = 0;
      renderCmds("");
      dlgCmd.showModal();
      cmdSearch.focus();
    };
    document.getElementById("btn-cmd").addEventListener("click", () => this.openCommandPalette());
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
    const tq = (sel) => this.transcribePanelEl?.querySelector(sel);
    this.whTimer = setInterval(async () => {
      try {
        const st = await api.transcribeStatus();
        if (tq("#wh-status")) tq("#wh-status").textContent = st.status;
        if (!st.running) {
          clearInterval(this.whTimer);
          this.whTimer = null;
          if (tq("#btn-wh-cancel")) tq("#btn-wh-cancel").hidden = true;
          if (tq("#wh-progress")) tq("#wh-progress").hidden = true;
          if (tq("#btn-wh-start")) tq("#btn-wh-start").disabled = false;
          this.applyBackendState(await api.state());
        }
      } catch (err) {
        clearInterval(this.whTimer);
        this.whTimer = null;
        if (tq("#wh-progress")) tq("#wh-progress").hidden = true;
        if (tq("#btn-wh-start")) tq("#btn-wh-start").disabled = false;
        this.setStatus(`Transcribe poll error: ${err.message}`, "err");
      }
    }, 500);
  }

  wireKeymapHandlers() {
    this.keymaps.registerHandlers({
      // Transport
      "transport.play_pause": () => { this.preview.setPlaying(!this.playing); this.updateTransportUI(); },
      "transport.shuttle_reverse": () => this.preview.seek(this.playheadMs - 2000),
      "transport.shuttle_pause": () => { this.preview.setPlaying(false); this.updateTransportUI(); },
      "transport.shuttle_forward": () => { this.playbackSpeed = this.playing ? Math.min(4, this.playbackSpeed * 2) : 1; this.preview.setPlaying(true); this.updateTransportUI(); },
      "transport.set_in": () => document.getElementById("btn-tl-in").click(),
      "transport.set_out": () => document.getElementById("btn-tl-out").click(),
      "transport.toggle_loop": () => document.getElementById("btn-tl-loop").click(),
      "transport.prev_frame": () => this.stepFrames(-1),
      "transport.next_frame": () => this.stepFrames(1),
      "transport.step_back_1s": () => this.preview.seek(this.playheadMs - 1000),
      "transport.step_forward_1s": () => this.preview.seek(this.playheadMs + 1000),
      "transport.jump_start": () => { this.preview.seek(0); this.timeline.ensurePlayheadVisible(); },
      "transport.jump_end": () => { this.preview.seek(this.getEditingScopeProject().duration_ms || 60000); this.timeline.ensurePlayheadVisible(); },

      // Editing & Trimming
      "edit.split": () => this.splitAtCursor(),
      "edit.smart_split": () => this.smartSplit(),
      "edit.top_trim": () => this.topOrTailTrim("start"),
      "edit.tail_trim": () => this.topOrTailTrim("end"),
      "edit.trim_to_range": () => this.trimEventsToRange(),
      "edit.delete": () => this.deleteSelected(),
      "edit.undo": () => this.undo(),
      "edit.redo": () => this.redo(),
      "edit.copy": () => this.copySelectedEvents(),
      "edit.paste": () => this.pasteClipboardEvents(false),
      "edit.paste_insert": () => this.pasteClipboardEvents(true),
      "edit.paste_attributes": () => openPasteAttributesDialog(this),
      "edit.disable_event": () => {
        const cl = this.getEditingScopeProject().clips.find((c) => c.id === this.selectedClipId);
        const sub = this.getEditingScopeProject().subtitles.find((s) => s.id === this.selectedSubId);
        const target = cl || sub;
        if (target) { target.disabled = !target.disabled; this.commitProject("Toggle event bypass"); }
      },
      "edit.toggle_retime_bar": () => document.getElementById("btn-tl-retime").click(),
      "edit.blade_speed": () => this.bladeSpeedAtPlayhead(),
      "edit.hold_frame": () => this.insertHoldFrameAtPlayhead(),
      "edit.next_take": () => cycleAuditionTake(this, this.selectedClipId, 1),
      "edit.prev_take": () => cycleAuditionTake(this, this.selectedClipId, -1),
      "edit.toggle_snap": () => document.getElementById("btn-tl-snap").click(),
      "edit.toggle_quantize_frames": () => document.getElementById("btn-tl-quantize").click(),

      // Ripple & VEGAS Transitions
      "ripple.toggle_auto": () => document.getElementById("btn-tl-ripple").click(),
      "ripple.post_affected": () => this.performPostEditRipple("affected_tracks"),
      "ripple.post_affected_markers": () => this.performPostEditRipple("affected_plus_markers"),
      "ripple.post_all": () => this.performPostEditRipple("all_tracks_markers"),
      "transition.toggle_auto_crossfade": () => document.getElementById("btn-tl-xfade").click(),
      "transition.cut_to_overlap": () => this.convertCutAtPlayheadToOverlap(),
      "view.transitions_browser": () => {
        this.ensureLibraryVisible();
        this.leftTab = "transitions";
        this.inspector.renderLeft();
      },

      // Envelopes & Waveforms
      "envelope.toggle_volume": () => document.getElementById("btn-tl-env-vol").click(),
      "envelope.toggle_pan": () => document.getElementById("btn-tl-env-pan").click(),
      "envelope.toggle_all": () => {
        const next = !(this.showVolumeEnv || this.showPanEnv || this.showVelocityEnv);
        this.showVolumeEnv = next;
        this.showPanEnv = next;
        this.showVelocityEnv = next;
        this.updateTransportUI();
        this.timeline.render();
      },
      "view.toggle_waveforms": () => {
        this.timeline.showWaveforms = !this.timeline.showWaveforms;
        this.timeline.render();
      },

      // Grouping
      "group.create": () => this.groupSelectedEvents(),
      "group.ungroup": () => this.ungroupSelectedEvents(),
      "group.ignore_toggle": () => document.getElementById("btn-tl-ignore-grp").click(),
      "group.clear": () => this.clearGroupOfSelection(),

      // Navigation & Zoom
      "zoom.in": () => this.timeline.zoomAt(1.4),
      "zoom.out": () => this.timeline.zoomAt(1 / 1.4),
      "zoom.in_large": () => this.timeline.zoomAt(2.2),
      "zoom.out_large": () => this.timeline.zoomAt(1 / 2.2),
      "zoom.waveform_up": () => this.timeline.adjustWaveformZoom(0.5),
      "zoom.waveform_down": () => this.timeline.adjustWaveformZoom(-0.5),
      "zoom.frame_detail": () => this.timeline.zoomToWindow(2000),
      "zoom.snap_toggle": () => this.toggleSnapZoom(),
      "nav.prev_marker": () => this.jumpToBoundary(-1, true),
      "nav.next_marker": () => this.jumpToBoundary(1, true),
      "nav.prev_edit": () => this.jumpToBoundary(-1, false),
      "nav.next_edit": () => this.jumpToBoundary(1, false),

      // Markers & Regions
      "marker.add": () => document.getElementById("btn-tl-marker").click(),
      "region.insert": () => createRegionFromSelection(this),

      // Captions & Speakers
      "caption.duplicate": () => this.dupCaption(),
      "caption.chain": () => this.chainCaption(),
      ...[1, 2, 3, 4, 5, 6, 7, 8, 9].reduce((acc, n) => {
        acc[`speaker.assign_${n}`] = () => {
          const sp = this.project.speakers[n - 1];
          if (sp) this.assignSpeaker(sp.id);
        };
        return acc;
      }, {}),

      // VOD, Source Monitor & Multicam
      "vod.toggle_source_monitor": () => this.toggleSourceMonitor(),
      "vod.toggle_multicam": () => this.toggleMulticam(),
      "vod.transcript_search": () => openTranscriptSearchDialog(this, { sourceTrimmer: this.sourceTrimmer }),
      "vod.visual_search": () => openVisualSearchDialog(this, { sourceTrimmer: this.sourceTrimmer }),
      "vod.timeline_index": () => {
        this.ensureLibraryVisible();
        this.leftTab = "index";
        this.inspector.renderLeft();
      },
      "vod.silence_detect": () => openSilenceDetectDialog(this),
      "vod.scene_detect": () => openSceneDetectDialog(this),
      "vod.beat_detect": () => openBeatDetectDialog(this),
      "vod.batch_export": () => openRegionsAndBatchExportDialog(this, { initialTab: "regions" }),

      // Scoped Source Monitor actions
      "source.play_pause": () => this.sourceTrimmer?.setPlaying(!this.sourceTrimmer.playing),
      "source.shuttle_reverse": () => this.sourceTrimmer?.shuttle(-1),
      "source.shuttle_pause": () => this.sourceTrimmer?.shuttle(0),
      "source.shuttle_forward": () => this.sourceTrimmer?.shuttle(1),
      "source.set_in": () => this.sourceTrimmer?.setIn(),
      "source.set_out": () => this.sourceTrimmer?.setOut(),
      "source.mark_favorite": () => this.sourceTrimmer?.markRange("favorite"),
      "source.mark_reject": () => this.sourceTrimmer?.markRange("reject"),
      "source.create_subclip": () => this.sourceTrimmer?.markRange("subclip"),

      // Scoped Multicam actions
      "multicam.angle_1": () => this.multicamPanel?.switchAngle(0),
      "multicam.angle_2": () => this.multicamPanel?.switchAngle(1),
      "multicam.angle_3": () => this.multicamPanel?.switchAngle(2),
      "multicam.angle_4": () => this.multicamPanel?.switchAngle(3),

      // Project & Application
      "project.save": () => this.runAction("Save Project", async () => { const res = await api.saveProject(); if (res.ok) this.dirty = false; this.applyBackendState(res.state); }),
      "project.save_version": () => saveVersionSnapshot(this),
      "app.command_palette": () => this.openCommandPalette(),
      "app.keymap_editor": () => openKeymapEditor(this.keymaps),
    });

    this.keymaps.attach(window);
  }
}

window.addEventListener("DOMContentLoaded", () => {
  const studio = new ClippaStudio();
  window.clippa = studio;
  studio.init();
});

export { detectOverlaps, FADE_CURVES };
