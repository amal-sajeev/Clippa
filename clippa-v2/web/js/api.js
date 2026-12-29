// Typed HTTP API client for the Blood + C++20 backend.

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
  split: (payload) =>
    reqJson("/api/edit/split", { method: "POST", body: JSON.stringify(payload) }),
  snapSpeech: (sub_id) =>
    reqJson("/api/edit/snap-speech", { method: "POST", body: JSON.stringify({ sub_id }) }),
  applyPreset: (payload) =>
    reqJson("/api/edit/apply-preset", { method: "POST", body: JSON.stringify(payload) }),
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
