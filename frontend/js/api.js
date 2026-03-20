const BASE = "";

export async function loadVideo(path) {
  const res = await fetch(`${BASE}/api/video/load`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path }),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export function getVideoStreamUrl(path) {
  return `${BASE}/api/video/stream?path=${encodeURIComponent(path)}`;
}

export async function importSubtitles(path) {
  const res = await fetch(`${BASE}/api/subtitles/import`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path }),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function importSubtitleFile(file) {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${BASE}/api/subtitles/import-upload`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function exportSubtitles(subtitles, format, outputPath) {
  const res = await fetch(`${BASE}/api/subtitles/export`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subtitles, format, output_path: outputPath }),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function getFontFamilies() {
  const res = await fetch(`${BASE}/api/fonts/families`);
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function saveProject(path, project) {
  const res = await fetch(`${BASE}/api/project/save`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, project }),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function loadProject(path) {
  const res = await fetch(`${BASE}/api/project/load`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path }),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export function createRenderWebSocket() {
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  return new WebSocket(`${protocol}//${location.host}/api/render/ws`);
}
