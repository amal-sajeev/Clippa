import { getState, setState, subscribe, pushUndo } from "./state.js";
import { seekTo, fmtTime } from "./video-player.js";

const listEl = document.getElementById("subtitleList");
const btnAddSub = document.getElementById("btnAddSub");

let pendingFocusSubId = null;

export function initSubtitleList() {
  btnAddSub.addEventListener("click", addSubtitle);
  document.getElementById("btnDupSub").addEventListener("click", () => {
    const s = getState();
    if (s.selectedSubId) duplicateSubtitle(s.selectedSubId);
  });
  document.getElementById("btnSplitSub").addEventListener("click", () => {
    const s = getState();
    if (s.selectedSubId) splitSubtitle(s.selectedSubId);
  });
  document.getElementById("btnMergeSubs").addEventListener("click", () => mergeSubtitles());

  bindTrackControls();
  subscribe("subtitles", renderList);
  subscribe("selectedSubId", renderList);
  subscribe("tracks", syncTrackSelect);
  subscribe("activeTrackId", syncTrackSelect);
  subscribe("currentTimeMs", highlightPlaying);
  syncTrackSelect();
  renderList();
}

function bindTrackControls() {
  const trackSelect = document.getElementById("trackSelect");
  trackSelect.addEventListener("change", (e) => {
    setState({ activeTrackId: e.target.value });
  });

  document.getElementById("btnAddTrack").addEventListener("click", () => {
    const s = getState();
    const newTrack = {
      id: crypto.randomUUID(),
      name: `Track ${s.tracks.length + 1}`,
      style: { ...s.defaultStyle },
      visible: true,
    };
    setState({ tracks: [...s.tracks, newTrack], activeTrackId: newTrack.id });
  });

  document.getElementById("btnRenameTrack").addEventListener("click", () => {
    const s = getState();
    const track = s.tracks.find(t => t.id === s.activeTrackId);
    if (!track) return;
    const name = prompt("Track name:", track.name);
    if (!name) return;
    setState({ tracks: s.tracks.map(t => t.id === track.id ? { ...t, name } : t) });
  });

  document.getElementById("btnToggleTrackVis").addEventListener("click", () => {
    const s = getState();
    setState({
      tracks: s.tracks.map(t =>
        t.id === s.activeTrackId ? { ...t, visible: !t.visible } : t
      ),
    });
  });

  document.getElementById("btnDeleteTrack").addEventListener("click", () => {
    const s = getState();
    if (s.tracks.length <= 1) { alert("Cannot delete the last track."); return; }
    const remaining = s.tracks.filter(t => t.id !== s.activeTrackId);
    const subs = s.subtitles.filter(su => su.track_id !== s.activeTrackId);
    setState({
      tracks: remaining,
      subtitles: subs,
      activeTrackId: remaining[0].id,
      selectedSubId: null,
    });
  });
}

function syncTrackSelect() {
  const s = getState();
  const sel = document.getElementById("trackSelect");
  const currentVal = sel.value;
  sel.innerHTML = "";
  for (const track of s.tracks) {
    const opt = document.createElement("option");
    opt.value = track.id;
    opt.textContent = track.name + (track.visible ? "" : " (hidden)");
    sel.appendChild(opt);
  }
  sel.value = s.activeTrackId || (s.tracks[0] && s.tracks[0].id) || "";
}

function addSubtitle() {
  const s = getState();
  const currentMs = Math.round(s.currentTimeMs);
  const newSub = {
    id: crypto.randomUUID(),
    start_ms: currentMs,
    end_ms: currentMs + 2000,
    text: "",
    speaker_id: null,
    track_id: s.activeTrackId || (s.tracks[0] && s.tracks[0].id) || null,
    style_override: null,
  };

  const prev = [...s.subtitles];
  const next = [...s.subtitles, newSub].sort((a, b) => a.start_ms - b.start_ms);

  pushUndo({
    type: "add_sub",
    data: prev,
    after: next,
    restore: (data) => setState({ subtitles: data }),
  });

  setState({ subtitles: next, selectedSubId: newSub.id });
}

export function continueAfterSubtitle(id) {
  const s = getState();
  const sub = s.subtitles.find(su => su.id === id);
  if (!sub) return;

  const duration = sub.end_ms - sub.start_ms;
  const newSub = {
    id: crypto.randomUUID(),
    start_ms: sub.end_ms,
    end_ms: sub.end_ms + duration,
    text: "",
    speaker_id: sub.speaker_id,
    track_id: sub.track_id,
    style_override: null,
  };

  const prev = [...s.subtitles];
  const next = [...prev, newSub].sort((a, b) => a.start_ms - b.start_ms);
  pushUndo({ type: "continue_sub", data: prev, after: next, restore: (d) => setState({ subtitles: d }) });
  pendingFocusSubId = newSub.id;
  setState({ subtitles: next, selectedSubId: newSub.id });
}

export function duplicateSubtitle(id) {
  const s = getState();
  const sub = s.subtitles.find(su => su.id === id);
  if (!sub) return;

  const dup = {
    ...sub,
    id: crypto.randomUUID(),
    start_ms: sub.end_ms,
    end_ms: sub.end_ms + (sub.end_ms - sub.start_ms),
  };

  const prev = [...s.subtitles];
  const next = [...prev, dup].sort((a, b) => a.start_ms - b.start_ms);
  pushUndo({ type: "dup_sub", data: prev, after: next, restore: (d) => setState({ subtitles: d }) });
  setState({ subtitles: next, selectedSubId: dup.id });
}

export function splitSubtitle(id) {
  const s = getState();
  const sub = s.subtitles.find(su => su.id === id);
  if (!sub) return;

  const mid = Math.round((sub.start_ms + sub.end_ms) / 2);
  const splitMs = Math.round(s.currentTimeMs);
  const splitAt = (splitMs > sub.start_ms && splitMs < sub.end_ms) ? splitMs : mid;

  const first = { ...sub, end_ms: splitAt };
  const second = {
    ...sub,
    id: crypto.randomUUID(),
    start_ms: splitAt,
  };

  const prev = [...s.subtitles];
  const next = prev.map(su => su.id === id ? first : su);
  next.push(second);
  next.sort((a, b) => a.start_ms - b.start_ms);

  pushUndo({ type: "split_sub", data: prev, after: next, restore: (d) => setState({ subtitles: d }) });
  setState({ subtitles: next });
}

export function mergeSubtitles() {
  const s = getState();
  if (!s.selectedSubId) return;

  const idx = s.subtitles.findIndex(su => su.id === s.selectedSubId);
  if (idx < 0) return;

  const a = s.subtitles[idx];
  const b = s.subtitles.find((su, i) => i > idx && su.track_id === a.track_id);
  if (!b) return;

  const merged = {
    ...a,
    end_ms: Math.max(a.end_ms, b.end_ms),
    text: a.text + (a.text && b.text ? "\n" : "") + b.text,
  };

  const prev = [...s.subtitles];
  const next = prev.filter(su => su.id !== b.id).map(su => su.id === a.id ? merged : su);

  pushUndo({ type: "merge_sub", data: prev, after: next, restore: (d) => setState({ subtitles: d }) });
  setState({ subtitles: next });
}

export function deleteSubtitle(id) {
  const s = getState();
  const prev = [...s.subtitles];
  const next = prev.filter(sub => sub.id !== id);

  pushUndo({
    type: "delete_sub",
    data: prev,
    after: next,
    restore: (data) => setState({ subtitles: data }),
  });

  setState({
    subtitles: next,
    selectedSubId: s.selectedSubId === id ? null : s.selectedSubId,
  });
}

export function updateSubtitle(id, updates) {
  const s = getState();
  const prev = [...s.subtitles];
  const next = prev.map(sub => sub.id === id ? { ...sub, ...updates } : sub);

  pushUndo({
    type: "update_sub",
    data: prev,
    after: next,
    restore: (data) => setState({ subtitles: data }),
  });

  setState({ subtitles: next });
}

function detectOverlaps(subtitles) {
  const overlaps = new Set();
  const byTrack = new Map();
  for (const sub of subtitles) {
    const tid = sub.track_id || "_default";
    if (!byTrack.has(tid)) byTrack.set(tid, []);
    byTrack.get(tid).push(sub);
  }
  for (const subs of byTrack.values()) {
    const sorted = [...subs].sort((a, b) => a.start_ms - b.start_ms);
    for (let i = 0; i < sorted.length - 1; i++) {
      if (sorted[i].end_ms > sorted[i + 1].start_ms) {
        overlaps.add(sorted[i].id);
        overlaps.add(sorted[i + 1].id);
      }
    }
  }
  return overlaps;
}

function renderList() {
  const s = getState();
  listEl.innerHTML = "";

  const overlaps = detectOverlaps(s.subtitles);

  s.subtitles.forEach((sub, idx) => {
    const el = document.createElement("div");
    const hasOverlap = overlaps.has(sub.id);
    el.className = "sub-item"
      + (s.selectedSubId === sub.id ? " active" : "")
      + (hasOverlap ? " overlap-warning" : "");
    el.dataset.id = sub.id;

    const idxSpan = document.createElement("span");
    idxSpan.className = "sub-idx";
    idxSpan.textContent = idx + 1;

    const timeDiv = document.createElement("div");
    timeDiv.className = "sub-time";
    const startInput = document.createElement("input");
    startInput.type = "text";
    startInput.value = fmtTime(sub.start_ms);
    startInput.title = "Start time";
    startInput.addEventListener("change", () => {
      const ms = parseTimeInput(startInput.value);
      if (ms !== null) updateSubtitle(sub.id, { start_ms: ms });
    });
    startInput.addEventListener("click", (e) => e.stopPropagation());

    const endInput = document.createElement("input");
    endInput.type = "text";
    endInput.value = fmtTime(sub.end_ms);
    endInput.title = "End time";
    endInput.addEventListener("change", () => {
      const ms = parseTimeInput(endInput.value);
      if (ms !== null) updateSubtitle(sub.id, { end_ms: ms });
    });
    endInput.addEventListener("click", (e) => e.stopPropagation());

    timeDiv.appendChild(startInput);
    timeDiv.appendChild(document.createTextNode(" - "));
    timeDiv.appendChild(endInput);

    const textDiv = document.createElement("div");
    textDiv.className = "sub-text";
    const textInput = document.createElement("input");
    textInput.type = "text";
    textInput.value = sub.text;
    textInput.placeholder = "Subtitle text...";
    textInput.dataset.subId = sub.id;
    textInput.addEventListener("change", () => {
      updateSubtitle(sub.id, { text: textInput.value });
    });
    textInput.addEventListener("click", (e) => e.stopPropagation());
    textInput.addEventListener("keydown", (e) => {
      if (e.ctrlKey && e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        if (textInput.value !== sub.text) {
          updateSubtitle(sub.id, { text: textInput.value });
        }
        continueAfterSubtitle(sub.id);
      }
    });
    textDiv.appendChild(textInput);

    const delBtn = document.createElement("button");
    delBtn.className = "sub-delete";
    delBtn.textContent = "\u00D7";
    delBtn.title = "Delete";
    delBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      deleteSubtitle(sub.id);
    });

    const trackBadge = document.createElement("span");
    trackBadge.className = "sub-track-badge";
    const track = s.tracks.find(t => t.id === sub.track_id);
    trackBadge.textContent = track ? track.name : "?";
    trackBadge.title = track ? track.name : "No track";

    el.addEventListener("click", () => {
      setState({ selectedSubId: sub.id });
      seekTo(sub.start_ms);
    });

    el.appendChild(idxSpan);
    el.appendChild(trackBadge);
    el.appendChild(timeDiv);
    el.appendChild(textDiv);
    el.appendChild(delBtn);
    listEl.appendChild(el);
  });

  if (pendingFocusSubId) {
    const target = listEl.querySelector(`input[data-sub-id="${pendingFocusSubId}"]`);
    if (target) {
      target.focus();
      target.scrollIntoView({ block: "nearest" });
    }
    pendingFocusSubId = null;
  }
}

function highlightPlaying() {
  const s = getState();
  const items = listEl.querySelectorAll(".sub-item");
  items.forEach(el => {
    const sub = s.subtitles.find(sub => sub.id === el.dataset.id);
    if (sub && s.currentTimeMs >= sub.start_ms && s.currentTimeMs <= sub.end_ms) {
      el.classList.add("playing");
    } else {
      el.classList.remove("playing");
    }
  });
}

function parseTimeInput(str) {
  str = str.trim();
  const match = str.match(/^(\d+):(\d+)\.(\d+)$/);
  if (match) {
    const m = parseInt(match[1]);
    const s = parseInt(match[2]);
    const ms = parseInt(match[3].padEnd(3, "0").slice(0, 3));
    return m * 60000 + s * 1000 + ms;
  }
  const match2 = str.match(/^(\d+):(\d+):(\d+)\.(\d+)$/);
  if (match2) {
    const h = parseInt(match2[1]);
    const m = parseInt(match2[2]);
    const s = parseInt(match2[3]);
    const ms = parseInt(match2[4].padEnd(3, "0").slice(0, 3));
    return h * 3600000 + m * 60000 + s * 1000 + ms;
  }
  return null;
}
