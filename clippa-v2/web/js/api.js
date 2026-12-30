// Typed HTTP API client for the Blood + C++20 backend (Phases 0, A, B, C, D + VEGAS Transitions).

async function reqJson(url, opts = {}) {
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

export const api = {
  // Core state & sync
  bootstrap: () => reqJson("/api/bootstrap"),
  state: () => reqJson("/api/state"),
  syncProject: (project, label = "Edit", record_history = true) =>
    reqJson("/api/project/sync", {
      method: "POST",
      body: JSON.stringify({ label, record_history, project }),
    }),
  undo: () => reqJson("/api/undo", { method: "POST", body: "{}" }),
  redo: () => reqJson("/api/redo", { method: "POST", body: "{}" }),
  clearLog: () => reqJson("/api/log/clear", { method: "POST", body: "{}" }),

  // Phase 0 Evaluator & Recovery / Versions
  evalFrame: (time_ms, width = 1920, height = 1080) =>
    reqJson(
      `/api/eval/frame?time_ms=${Math.max(0, Math.round(time_ms))}&width=${Math.round(width)}&height=${Math.round(height)}`
    ),
  evalAudioMix: (start_ms = 0, end_ms = 60000) =>
    reqJson(
      `/api/eval/audio-mix?start_ms=${Math.max(0, Math.round(start_ms))}&end_ms=${Math.max(0, Math.round(end_ms))}`
    ),
  saveVersion: (label = "Manual Checkpoint") =>
    reqJson("/api/project/save-version", {
      method: "POST",
      body: JSON.stringify({ label }),
    }),
  recoveryList: () => reqJson("/api/recovery/list"),
  recoveryRestore: (id) =>
    reqJson("/api/recovery/restore", {
      method: "POST",
      body: JSON.stringify({ id }),
    }),
  recoveryDismiss: (id) =>
    reqJson("/api/recovery/dismiss", {
      method: "POST",
      body: JSON.stringify({ id }),
    }),

  // Dialogs & media
  openMedia: (kind = "video", path = null) =>
    reqJson("/api/dialog/open-media", {
      method: "POST",
      body: JSON.stringify({ kind, path }),
    }),
  importSubs: () => reqJson("/api/dialog/import-subs", { method: "POST", body: "{}" }),
  exportSubs: () => reqJson("/api/dialog/export-subs", { method: "POST", body: "{}" }),
  saveProject: () => reqJson("/api/dialog/save-project", { method: "POST", body: "{}" }),
  loadProject: () => reqJson("/api/dialog/load-project", { method: "POST", body: "{}" }),
  saveFrame: (time_ms) =>
    reqJson("/api/dialog/save-frame", {
      method: "POST",
      body: JSON.stringify({ time_ms: Math.round(time_ms) }),
    }),
  pickLut: () => reqJson("/api/dialog/pick-lut", { method: "POST", body: "{}" }),

  // Editorial transactions (Phases A & B)
  split: (payload) =>
    reqJson("/api/edit/split", { method: "POST", body: JSON.stringify(payload) }),
  snapSpeech: (sub_id) =>
    reqJson("/api/edit/snap-speech", { method: "POST", body: JSON.stringify({ sub_id }) }),
  applyPreset: (payload) =>
    reqJson("/api/edit/apply-preset", { method: "POST", body: JSON.stringify(payload) }),
  editBatch: (payload) =>
    reqJson("/api/edit/batch", { method: "POST", body: JSON.stringify(payload) }),
  editRipple: (payload) =>
    reqJson("/api/edit/ripple", { method: "POST", body: JSON.stringify(payload) }),
  trimToPlayhead: (payload) =>
    reqJson("/api/edit/trim-to-playhead", { method: "POST", body: JSON.stringify(payload) }),
  slipSlideRoll: (payload) =>
    reqJson("/api/edit/slip-slide-roll", { method: "POST", body: JSON.stringify(payload) }),
  timeStretch: (payload) =>
    reqJson("/api/edit/time-stretch", { method: "POST", body: JSON.stringify(payload) }),
  editGroup: (payload) =>
    reqJson("/api/edit/group", { method: "POST", body: JSON.stringify(payload) }),
  editRetime: (payload) =>
    reqJson("/api/edit/retime", { method: "POST", body: JSON.stringify(payload) }),

  // VEGAS Transitions
  getOverlaps: () => reqJson("/api/transitions/overlaps"),
  applyTransition: (payload) =>
    reqJson("/api/transitions/apply", { method: "POST", body: JSON.stringify(payload) }),
  cutToOverlap: (payload) =>
    reqJson("/api/transitions/cut-to-overlap", { method: "POST", body: JSON.stringify(payload) }),
  removeTransition: (payload) =>
    reqJson("/api/transitions/remove", { method: "POST", body: JSON.stringify(payload) }),
  slideTransition: (payload) =>
    reqJson("/api/transitions/slide", { method: "POST", body: JSON.stringify(payload) }),

  // VOD / Source Trimmer / Regions / Search / Analysis / Batch Queue
  sourceRange: (payload) =>
    reqJson("/api/source/range", { method: "POST", body: JSON.stringify(payload) }),
  sourceInsert: (payload) =>
    reqJson("/api/source/insert", { method: "POST", body: JSON.stringify(payload) }),
  regions: (payload) =>
    reqJson("/api/regions", { method: "POST", body: JSON.stringify(payload) }),
  transcriptSearch: (q = "", assetId = "") =>
    reqJson(
      `/api/transcript/search?q=${encodeURIComponent(q)}&asset_id=${encodeURIComponent(assetId)}`
    ),
  timelineIndex: (q = "", kind = "", role = "") =>
    reqJson(
      `/api/timeline/index?q=${encodeURIComponent(q)}&kind=${encodeURIComponent(kind)}&role=${encodeURIComponent(role)}`
    ),
  analyzeSilence: (payload) =>
    reqJson("/api/analyze/silence", { method: "POST", body: JSON.stringify(payload) }),
  applySilenceCuts: (payload) =>
    reqJson("/api/analyze/apply-silence-cuts", { method: "POST", body: JSON.stringify(payload) }),
  analyzeScenes: (payload) =>
    reqJson("/api/analyze/scenes", { method: "POST", body: JSON.stringify(payload) }),
  analyzeBeats: (payload) =>
    reqJson("/api/analyze/beats", { method: "POST", body: JSON.stringify(payload) }),
  analyzeAudio: (payload) =>
    reqJson("/api/analyze/audio", { method: "POST", body: JSON.stringify(payload) }),
  exportQueueGet: () => reqJson("/api/export/queue"),
  exportQueuePost: (payload) =>
    reqJson("/api/export/queue", { method: "POST", body: JSON.stringify(payload) }),

  // Phase D: Compound, Multicam, Proxy, Replace, Audition, User Presets
  compoundCreate: (payload) =>
    reqJson("/api/compound/create", { method: "POST", body: JSON.stringify(payload) }),
  compoundExpand: (payload) =>
    reqJson("/api/compound/expand", { method: "POST", body: JSON.stringify(payload) }),
  multicam: (payload) =>
    reqJson("/api/multicam", { method: "POST", body: JSON.stringify(payload) }),
  mediaProxy: (payload) =>
    reqJson("/api/media/proxy", { method: "POST", body: JSON.stringify(payload) }),
  mediaReplace: (payload) =>
    reqJson("/api/media/replace", { method: "POST", body: JSON.stringify(payload) }),
  audition: (payload) =>
    reqJson("/api/audition", { method: "POST", body: JSON.stringify(payload) }),
  saveUserPreset: (payload) =>
    reqJson("/api/presets/save", { method: "POST", body: JSON.stringify(payload) }),

  // Waveforms, Export, Whisper, Native Chrome
  waveformWindow: (assetId, startMs, endMs, bins = 360, signal) =>
    reqJson(
      `/api/waveform/window?asset_id=${encodeURIComponent(assetId)}&start_ms=${Math.max(0, Math.round(startMs))}&end_ms=${Math.max(200, Math.round(endMs))}&bins=${Math.round(bins)}`,
      { signal }
    ),
  exportStart: (render_opts, out_path = null) =>
    reqJson("/api/export/start", {
      method: "POST",
      body: JSON.stringify({ render_opts, out_path }),
    }),
  exportStatus: () => reqJson("/api/export/status"),
  exportCancel: () => reqJson("/api/export/cancel", { method: "POST", body: "{}" }),
  transcribeStart: (payload) =>
    reqJson("/api/transcribe/start", { method: "POST", body: JSON.stringify(payload) }),
  transcribeStatus: () => reqJson("/api/transcribe/status"),
  transcribeCancel: () => reqJson("/api/transcribe/cancel", { method: "POST", body: "{}" }),
  setWindowTheme: (dark) =>
    reqJson("/api/window/theme", { method: "POST", body: JSON.stringify({ dark }) }),
};

export function fmtTime(rawMs, forceHours = false) {
  const ms = Math.max(0, Math.round(rawMs || 0));
  const totalS = Math.floor(ms / 1000);
  const remMs = ms % 1000;
  const s = totalS % 60;
  const m = Math.floor(totalS / 60) % 60;
  const h = Math.floor(totalS / 3600);
  const p2 = (n) => String(n).padStart(2, "0");
  const p3 = (n) => String(n).padStart(3, "0");
  if (h > 0 || forceHours) return `${p2(h)}:${p2(m)}:${p2(s)}.${p3(remMs)}`;
  return `${p2(m)}:${p2(s)}.${p3(remMs)}`;
}

export function fmtShortTime(rawMs, forceHours = false) {
  const ms = Math.max(0, Math.round(rawMs || 0));
  const totalS = Math.floor(ms / 1000);
  const s = totalS % 60;
  const m = Math.floor(totalS / 60) % 60;
  const h = Math.floor(totalS / 3600);
  const p2 = (n) => String(n).padStart(2, "0");
  if (h > 0 || forceHours) return `${p2(h)}:${p2(m)}:${p2(s)}`;
  return `${p2(m)}:${p2(s)}`;
}
