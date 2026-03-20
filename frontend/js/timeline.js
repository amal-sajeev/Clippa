import { getState, setState, subscribe, pushUndo } from "./state.js";
import { seekTo } from "./video-player.js";

const canvas = document.getElementById("timelineCanvas");
const ctx = canvas.getContext("2d");
const panel = document.getElementById("timelinePanel");

let zoom = 1;
let scrollOffset = 0;
let dragging = null;
let hoveredEdge = null;
const EDGE_HIT_PX = 8;
const RULER_H = 20;
const LABEL_W = 60;
const LANE_GAP = 2;

const TRACK_COLORS = [
  "#3e5e8e", "#4ecdc4", "#f7b731", "#a55eea",
  "#26de81", "#fc5c65", "#45aaf2", "#fed330",
];

const SPEAKER_COLORS = [
  "#e94560", "#4ecdc4", "#f7b731", "#a55eea",
  "#26de81", "#fc5c65", "#45aaf2", "#fed330",
];

export function initTimeline() {
  resizeCanvas();
  window.addEventListener("resize", resizeCanvas);

  canvas.addEventListener("mousedown", onMouseDown);
  canvas.addEventListener("mousemove", onMouseMove);
  window.addEventListener("mouseup", onMouseUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("mouseleave", onMouseLeave);
  canvas.addEventListener("contextmenu", onContextMenu);

  subscribe("subtitles", renderTimeline);
  subscribe("currentTimeMs", renderTimeline);
  subscribe("selectedSubId", renderTimeline);
  subscribe("tracks", renderTimeline);
  subscribe("activeTrackId", renderTimeline);

  startRenderLoop();
}

function resizeCanvas() {
  canvas.width = panel.clientWidth;
  canvas.height = panel.clientHeight;
}

function startRenderLoop() {
  function frame() {
    renderTimeline();
    requestAnimationFrame(frame);
  }
  frame();
}

function getLaneLayout(s, height) {
  const tracks = s.tracks || [];
  const numTracks = Math.max(1, tracks.length);
  const available = height - RULER_H - 4;
  const laneH = Math.max(16, (available - (numTracks - 1) * LANE_GAP) / numTracks);
  return { tracks, numTracks, laneH };
}

function getLaneY(laneIndex, laneH) {
  return RULER_H + 4 + laneIndex * (laneH + LANE_GAP);
}

function renderTimeline() {
  const { width, height } = canvas;
  const s = getState();
  ctx.clearRect(0, 0, width, height);

  ctx.fillStyle = "#16213e";
  ctx.fillRect(0, 0, width, height);

  if (!s.duration) return;

  const { tracks, numTracks, laneH } = getLaneLayout(s, height);
  const contentX = LABEL_W;
  const contentW = width - LABEL_W;
  const pxPerMs = (contentW * zoom) / s.duration;
  const visibleStart = scrollOffset;
  const visibleEnd = scrollOffset + contentW / pxPerMs;

  // Ruler
  ctx.fillStyle = "#1a1a2e";
  ctx.fillRect(0, 0, width, RULER_H);
  ctx.strokeStyle = "#2e2e5e";
  ctx.lineWidth = 1;

  const interval = getTickInterval(s.duration, contentW, zoom);
  const startTick = Math.floor(visibleStart / interval) * interval;
  ctx.fillStyle = "#6a6a8a";
  ctx.font = "10px Consolas, monospace";
  ctx.textAlign = "center";
  for (let t = startTick; t <= visibleEnd; t += interval) {
    const x = contentX + (t - scrollOffset) * pxPerMs;
    if (x < LABEL_W) continue;
    ctx.beginPath();
    ctx.moveTo(x, 15);
    ctx.lineTo(x, RULER_H);
    ctx.stroke();
    const sec = Math.floor(t / 1000);
    const m = Math.floor(sec / 60);
    const ss = sec % 60;
    ctx.fillText(`${m}:${String(ss).padStart(2, "0")}`, x, 12);
  }

  // Track lanes
  for (let i = 0; i < numTracks; i++) {
    const track = tracks[i];
    if (!track) continue;
    const ly = getLaneY(i, laneH);
    const trackColor = TRACK_COLORS[i % TRACK_COLORS.length];

    // Lane background
    ctx.fillStyle = s.activeTrackId === track.id
      ? "rgba(255,255,255,0.04)"
      : "rgba(0,0,0,0.15)";
    ctx.fillRect(LABEL_W, ly, contentW, laneH);

    // Lane separator
    if (i > 0) {
      ctx.strokeStyle = "#2a2a50";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(LABEL_W, ly);
      ctx.lineTo(width, ly);
      ctx.stroke();
    }

    // Track label area
    ctx.fillStyle = s.activeTrackId === track.id
      ? "rgba(255,255,255,0.08)"
      : "rgba(0,0,0,0.25)";
    ctx.fillRect(0, ly, LABEL_W, laneH);

    // Visibility indicator
    if (!track.visible) {
      ctx.globalAlpha = 0.4;
    }

    // Track name
    ctx.fillStyle = s.activeTrackId === track.id ? "#fff" : "#8888aa";
    ctx.font = "10px 'Segoe UI', sans-serif";
    ctx.textAlign = "left";
    const label = track.name.length > 8 ? track.name.slice(0, 7) + "\u2026" : track.name;
    ctx.fillText(label, 4, ly + laneH / 2 + 4);

    // Subtitle blocks for this track
    const trackSubs = s.subtitles.filter(sub => sub.track_id === track.id);
    trackSubs.forEach((sub, idx) => {
      const x1 = contentX + (sub.start_ms - scrollOffset) * pxPerMs;
      const x2 = contentX + (sub.end_ms - scrollOffset) * pxPerMs;
      if (x2 < LABEL_W || x1 > width) return;

      const speakerIdx = sub.speaker_id
        ? s.speakers.findIndex(sp => sp.id === sub.speaker_id)
        : -1;
      const color = speakerIdx >= 0
        ? SPEAKER_COLORS[speakerIdx % SPEAKER_COLORS.length]
        : trackColor;

      ctx.fillStyle = s.selectedSubId === sub.id
        ? adjustBrightness(color, 1.3)
        : color;
      ctx.globalAlpha = track.visible ? 0.8 : 0.3;

      const clippedX1 = Math.max(x1, LABEL_W);
      const bw = Math.max(x2 - clippedX1, 2);
      const blockY = ly + 2;
      const blockH = laneH - 4;
      roundRectFill(ctx, clippedX1, blockY, bw, blockH, 3);
      ctx.globalAlpha = track.visible ? 1 : 0.4;

      if (bw > 40) {
        ctx.fillStyle = "#fff";
        ctx.font = "10px 'Segoe UI', sans-serif";
        ctx.textAlign = "left";
        ctx.save();
        ctx.beginPath();
        ctx.rect(clippedX1 + 2, blockY, bw - 4, blockH);
        ctx.clip();
        ctx.fillText(sub.text || `#${idx + 1}`, clippedX1 + 4, blockY + blockH / 2 + 4);
        ctx.restore();
      }

      if (s.selectedSubId === sub.id) {
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 1.5;
        roundRectStroke(ctx, clippedX1, blockY, bw, blockH, 3);

        if (bw > 20) {
          drawResizeHandle(clippedX1, blockY, blockH);
          drawResizeHandle(clippedX1 + bw, blockY, blockH);
        }
      }
    });

    ctx.globalAlpha = 1;
  }

  // Label / content divider
  ctx.strokeStyle = "#2e2e5e";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(LABEL_W, RULER_H);
  ctx.lineTo(LABEL_W, height);
  ctx.stroke();

  // Playhead
  const playX = contentX + (s.currentTimeMs - scrollOffset) * pxPerMs;
  if (playX >= LABEL_W) {
    ctx.strokeStyle = "#e94560";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(playX, 0);
    ctx.lineTo(playX, height);
    ctx.stroke();
  }
}

function hitTestBlocks(mx, my, s, pxPerMs) {
  if (my < RULER_H) return null;

  const { tracks, laneH } = getLaneLayout(s, canvas.height);
  const contentX = LABEL_W;

  for (let i = 0; i < tracks.length; i++) {
    const track = tracks[i];
    const ly = getLaneY(i, laneH);
    if (my < ly || my > ly + laneH) continue;

    const trackSubs = s.subtitles.filter(sub => sub.track_id === track.id);
    for (const sub of trackSubs) {
      const x1 = contentX + (sub.start_ms - scrollOffset) * pxPerMs;
      const x2 = contentX + (sub.end_ms - scrollOffset) * pxPerMs;
      if (mx >= x1 - EDGE_HIT_PX && mx <= x2 + EDGE_HIT_PX) {
        if (mx - x1 < EDGE_HIT_PX && mx - x1 >= -EDGE_HIT_PX) {
          return { sub, edge: "start", trackId: track.id };
        } else if (x2 - mx < EDGE_HIT_PX && x2 - mx >= -EDGE_HIT_PX) {
          return { sub, edge: "end", trackId: track.id };
        } else if (mx >= x1 && mx <= x2) {
          return { sub, edge: null, trackId: track.id };
        }
      }
    }

    return { sub: null, edge: null, trackId: track.id };
  }
  return null;
}

function getTrackIdAtY(my, s) {
  const { tracks, laneH } = getLaneLayout(s, canvas.height);
  for (let i = 0; i < tracks.length; i++) {
    const ly = getLaneY(i, laneH);
    if (my >= ly && my <= ly + laneH) return tracks[i].id;
  }
  return null;
}

function onMouseDown(e) {
  const s = getState();
  if (!s.duration) return;

  const rect = canvas.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  const my = e.clientY - rect.top;
  const contentW = canvas.width - LABEL_W;
  const pxPerMs = (contentW * zoom) / s.duration;

  if (my < RULER_H) {
    const ms = scrollOffset + (mx - LABEL_W) / pxPerMs;
    seekTo(Math.max(0, ms));
    dragging = { type: "seek" };
    return;
  }

  // Click on track label area sets active track
  if (mx < LABEL_W) {
    const trackId = getTrackIdAtY(my, s);
    if (trackId) setState({ activeTrackId: trackId });
    return;
  }

  const hit = hitTestBlocks(mx, my, s, pxPerMs);

  if (hit && hit.trackId) {
    setState({ activeTrackId: hit.trackId });
  }

  if (hit && hit.sub) {
    setState({ selectedSubId: hit.sub.id });
    const snapshotBefore = s.subtitles.map(su => ({ ...su }));

    if (hit.edge === "start") {
      dragging = { type: "resize-start", subId: hit.sub.id, snapshot: snapshotBefore };
    } else if (hit.edge === "end") {
      dragging = { type: "resize-end", subId: hit.sub.id, snapshot: snapshotBefore };
    } else {
      dragging = { type: "move", subId: hit.sub.id, offsetMs: scrollOffset + (mx - LABEL_W) / pxPerMs - hit.sub.start_ms, originalTrackId: hit.sub.track_id, snapshot: snapshotBefore };
    }
    return;
  }

  const ms = scrollOffset + (mx - LABEL_W) / pxPerMs;
  seekTo(Math.max(0, ms));
  dragging = { type: "seek" };
}

function onMouseMove(e) {
  const s = getState();
  const rect = canvas.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  const my = e.clientY - rect.top;

  if (!s.duration) return;
  const contentW = canvas.width - LABEL_W;
  const pxPerMs = (contentW * zoom) / s.duration;

  if (!dragging) {
    if (mx < LABEL_W) {
      canvas.style.cursor = "pointer";
      hoveredEdge = null;
      return;
    }
    const hit = hitTestBlocks(mx, my, s, pxPerMs);
    if (hit && hit.sub && hit.edge) {
      canvas.style.cursor = "col-resize";
      hoveredEdge = { subId: hit.sub.id, edge: hit.edge };
    } else if (hit && hit.sub) {
      canvas.style.cursor = "grab";
      hoveredEdge = null;
    } else {
      canvas.style.cursor = "default";
      hoveredEdge = null;
    }
    return;
  }

  canvas.style.cursor = dragging.type.startsWith("resize") ? "col-resize" : "grabbing";
  const ms = scrollOffset + (mx - LABEL_W) / pxPerMs;

  if (dragging.type === "seek") {
    seekTo(Math.max(0, ms));
  } else if (dragging.type === "move") {
    const newStart = Math.max(0, ms - dragging.offsetMs);
    const sub = s.subtitles.find(su => su.id === dragging.subId);
    if (sub) {
      const dur = sub.end_ms - sub.start_ms;
      const clamped = Math.min(newStart, s.duration - dur);
      const targetTrackId = getTrackIdAtY(my, s) || sub.track_id;
      const updates = {
        start_ms: Math.round(Math.max(0, clamped)),
        end_ms: Math.round(Math.max(0, clamped) + dur),
        track_id: targetTrackId,
      };
      const subs = s.subtitles.map(su =>
        su.id === dragging.subId ? { ...su, ...updates } : su
      );
      const stateUpdates = { subtitles: subs };
      if (targetTrackId !== sub.track_id) {
        stateUpdates.activeTrackId = targetTrackId;
      }
      setState(stateUpdates);
    }
  } else if (dragging.type === "resize-start") {
    const sub = s.subtitles.find(su => su.id === dragging.subId);
    if (sub) {
      const newStart = Math.max(0, Math.min(ms, sub.end_ms - 100));
      const subs = s.subtitles.map(su =>
        su.id === dragging.subId ? { ...su, start_ms: Math.round(newStart) } : su
      );
      setState({ subtitles: subs });
    }
  } else if (dragging.type === "resize-end") {
    const sub = s.subtitles.find(su => su.id === dragging.subId);
    if (sub) {
      const newEnd = Math.max(sub.start_ms + 100, Math.min(ms, s.duration));
      const subs = s.subtitles.map(su =>
        su.id === dragging.subId ? { ...su, end_ms: Math.round(newEnd) } : su
      );
      setState({ subtitles: subs });
    }
  }
}

function onMouseUp() {
  if (dragging && dragging.snapshot) {
    const s = getState();
    const snapshotAfter = s.subtitles.map(su => ({ ...su }));
    const before = dragging.snapshot;
    const afterById = new Map(snapshotAfter.map(su => [su.id, su]));
    const changed = before.some(b => {
      const a = afterById.get(b.id);
      return !a || b.start_ms !== a.start_ms || b.end_ms !== a.end_ms || b.track_id !== a.track_id;
    });
    if (changed) {
      pushUndo({
        type: "timeline_drag",
        data: before,
        after: snapshotAfter,
        restore: (data) => setState({ subtitles: data }),
      });
    }
  }
  dragging = null;
  canvas.style.cursor = "default";
}

function onMouseLeave() {
  if (!dragging) {
    canvas.style.cursor = "default";
    hoveredEdge = null;
  }
}

function onWheel(e) {
  e.preventDefault();
  const s = getState();
  if (!s.duration) return;

  const contentW = canvas.width - LABEL_W;

  if (e.ctrlKey) {
    const oldZoom = zoom;
    zoom = Math.max(0.1, Math.min(20, zoom * (e.deltaY < 0 ? 1.2 : 0.833)));
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left - LABEL_W;
    const pxPerMsOld = (contentW * oldZoom) / s.duration;
    const msAtMouse = scrollOffset + mx / pxPerMsOld;
    const pxPerMsNew = (contentW * zoom) / s.duration;
    scrollOffset = msAtMouse - mx / pxPerMsNew;
  } else {
    const pxPerMs = (contentW * zoom) / s.duration;
    scrollOffset += e.deltaY / pxPerMs * 50;
  }

  const pxPerMsClamped = (contentW * zoom) / s.duration;
  const maxOffset = Math.max(0, s.duration - contentW / pxPerMsClamped);
  scrollOffset = Math.max(0, Math.min(maxOffset, scrollOffset));
}

// ---- Context menu ----

let activeContextMenu = null;

function dismissContextMenu() {
  if (activeContextMenu) {
    activeContextMenu.remove();
    activeContextMenu = null;
  }
}

function onContextMenu(e) {
  e.preventDefault();
  dismissContextMenu();

  const s = getState();
  if (!s.duration) return;

  const rect = canvas.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  const my = e.clientY - rect.top;
  const contentW = canvas.width - LABEL_W;
  const pxPerMs = (contentW * zoom) / s.duration;

  const hit = hitTestBlocks(mx, my, s, pxPerMs);
  if (!hit || !hit.sub) return;

  setState({ selectedSubId: hit.sub.id, activeTrackId: hit.trackId });
  showContextMenu(e.clientX, e.clientY, hit.sub, s);
}

function showContextMenu(x, y, sub, s) {
  const menu = document.createElement("div");
  menu.className = "timeline-context-menu";
  menu.style.left = x + "px";
  menu.style.top = y + "px";

  // "Assign Speaker" with submenu
  const speakerItem = document.createElement("div");
  speakerItem.className = "ctx-menu-item ctx-menu-has-sub";
  speakerItem.textContent = "Assign Speaker";

  const speakerSub = document.createElement("div");
  speakerSub.className = "ctx-menu-submenu";

  const noneOption = document.createElement("div");
  noneOption.className = "ctx-menu-item" + (!sub.speaker_id ? " ctx-menu-active" : "");
  noneOption.textContent = "None";
  noneOption.addEventListener("click", () => {
    const current = getState();
    const subs = current.subtitles.map(su =>
      su.id === sub.id ? { ...su, speaker_id: null } : su
    );
    setState({ subtitles: subs });
    dismissContextMenu();
  });
  speakerSub.appendChild(noneOption);

  for (const speaker of s.speakers) {
    const opt = document.createElement("div");
    opt.className = "ctx-menu-item" + (sub.speaker_id === speaker.id ? " ctx-menu-active" : "");
    opt.textContent = speaker.name;
    opt.addEventListener("click", () => {
      const current = getState();
      const subs = current.subtitles.map(su =>
        su.id === sub.id ? { ...su, speaker_id: speaker.id } : su
      );
      setState({ subtitles: subs });
      dismissContextMenu();
    });
    speakerSub.appendChild(opt);
  }

  if (s.speakers.length === 0) {
    const empty = document.createElement("div");
    empty.className = "ctx-menu-item ctx-menu-disabled";
    empty.textContent = "No speakers defined";
    speakerSub.appendChild(empty);
  }

  speakerItem.appendChild(speakerSub);
  menu.appendChild(speakerItem);

  // "Match to Track Style" — clears speaker_id so track style applies
  if (sub.speaker_id) {
    const trackStyleItem = document.createElement("div");
    trackStyleItem.className = "ctx-menu-item";
    const track = s.tracks.find(t => t.id === sub.track_id);
    trackStyleItem.textContent = "Match to Track Style" + (track ? ` (${track.name})` : "");
    trackStyleItem.addEventListener("click", () => {
      const current = getState();
      const subs = current.subtitles.map(su =>
        su.id === sub.id ? { ...su, speaker_id: null, style_override: null } : su
      );
      setState({ subtitles: subs });
      dismissContextMenu();
    });
    menu.appendChild(trackStyleItem);
  }

  document.body.appendChild(menu);
  activeContextMenu = menu;

  // Clamp to viewport
  const menuRect = menu.getBoundingClientRect();
  if (menuRect.right > window.innerWidth) {
    menu.style.left = (x - menuRect.width) + "px";
  }
  if (menuRect.bottom > window.innerHeight) {
    menu.style.top = (y - menuRect.height) + "px";
  }

  // Dismiss on outside click (next tick so this click doesn't trigger it)
  requestAnimationFrame(() => {
    function onDismiss(ev) {
      if (!menu.contains(ev.target)) {
        dismissContextMenu();
        document.removeEventListener("mousedown", onDismiss, true);
      }
    }
    document.addEventListener("mousedown", onDismiss, true);
  });
}

function getTickInterval(durationMs, width, z) {
  const targets = [100, 250, 500, 1000, 2000, 5000, 10000, 30000, 60000, 120000, 300000];
  const visibleMs = durationMs / z;
  const idealPx = 80;
  const idealMs = (visibleMs / width) * idealPx;
  return targets.find(t => t >= idealMs) || 300000;
}

function drawResizeHandle(x, blockY, blockH) {
  const handleH = Math.min(12, blockH * 0.5);
  const cy = blockY + blockH / 2;
  ctx.fillStyle = "rgba(255,255,255,0.7)";
  roundRectFill(ctx, x - 1.5, cy - handleH / 2, 3, handleH, 1.5);
}

function adjustBrightness(hex, factor) {
  const r = Math.min(255, Math.round(parseInt(hex.slice(1, 3), 16) * factor));
  const g = Math.min(255, Math.round(parseInt(hex.slice(3, 5), 16) * factor));
  const b = Math.min(255, Math.round(parseInt(hex.slice(5, 7), 16) * factor));
  return `rgb(${r},${g},${b})`;
}

function roundRectFill(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.fill();
}

function roundRectStroke(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.stroke();
}
