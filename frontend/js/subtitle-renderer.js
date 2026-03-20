import { getState, setState, getStyleForSub } from "./state.js";
import { getVideoElement } from "./video-player.js";
import { computeTransitionState } from "./animation-engine.js";
import { applyCanvasEffects } from "./effects-preview.js";

const canvas = document.getElementById("subtitleCanvas");
const ctx = canvas.getContext("2d");

let animFrameId = null;

let isDragging = false;
let dragSubId = null;

export function initSubtitleRenderer() {
  startRenderLoop();
  window.addEventListener("resize", resizeCanvas);
  resizeCanvas();
  initDragToPosition();
}

function initDragToPosition() {
  canvas.style.pointerEvents = "auto";

  canvas.addEventListener("mousedown", (e) => {
    const s = getState();
    if (!s.videoLoaded) return;

    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    const currentMs = s.currentTimeMs;
    const hiddenTrackIds = new Set(
      (s.tracks || []).filter(t => !t.visible).map(t => t.id)
    );
    for (const sub of s.subtitles) {
      if (sub.track_id && hiddenTrackIds.has(sub.track_id)) continue;
      if (currentMs >= sub.start_ms && currentMs <= sub.end_ms) {
        isDragging = true;
        dragSubId = sub.id;
        canvas.style.cursor = "move";
        e.preventDefault();
        return;
      }
    }
  });

  canvas.addEventListener("mousemove", (e) => {
    if (!isDragging || !dragSubId) return;

    const video = getVideoElement();
    const videoRect = video.getBoundingClientRect();
    const containerRect = canvas.parentElement.getBoundingClientRect();

    const relX = e.clientX - videoRect.left;
    const relY = e.clientY - videoRect.top;

    const normX = (relX / videoRect.width) * 1920;
    const normY = (relY / videoRect.height) * 1080;

    const s = getState();
    const sub = s.subtitles.find(su => su.id === dragSubId);
    if (!sub) return;

    const style = getStyleForSub(sub);
    const newPosition = {
      ...style.position,
      vertical: "custom",
      custom_x: Math.round(normX),
      custom_y: Math.round(normY),
    };

    if (sub.speaker_id) {
      const speakers = s.speakers.map(sp => {
        if (sp.id === sub.speaker_id) {
          return { ...sp, style: { ...sp.style, position: newPosition } };
        }
        return sp;
      });
      setState({ speakers });
    } else if (sub.track_id) {
      const tracks = s.tracks.map(t => {
        if (t.id === sub.track_id) {
          return { ...t, style: { ...t.style, position: newPosition } };
        }
        return t;
      });
      setState({ tracks });
    } else {
      setState({ defaultStyle: { ...s.defaultStyle, position: newPosition } });
    }
  });

  canvas.addEventListener("mouseup", () => {
    isDragging = false;
    dragSubId = null;
    canvas.style.cursor = "default";
  });

  canvas.addEventListener("mouseleave", () => {
    isDragging = false;
    dragSubId = null;
    canvas.style.cursor = "default";
  });
}

function resizeCanvas() {
  const container = canvas.parentElement;
  canvas.width = container.clientWidth;
  canvas.height = container.clientHeight;
}

function startRenderLoop() {
  function frame() {
    render();
    animFrameId = requestAnimationFrame(frame);
  }
  frame();
}

function render() {
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);

  const s = getState();
  if (!s.videoLoaded || s.subtitles.length === 0) return;

  const currentMs = s.currentTimeMs;
  const video = getVideoElement();

  const videoRect = video.getBoundingClientRect();
  const containerRect = canvas.parentElement.getBoundingClientRect();
  const vx = videoRect.left - containerRect.left;
  const vy = videoRect.top - containerRect.top;
  const vw = videoRect.width;
  const vh = videoRect.height;

  const hiddenTrackIds = new Set(
    (s.tracks || []).filter(t => !t.visible).map(t => t.id)
  );

  for (const sub of s.subtitles) {
    if (currentMs < sub.start_ms || currentMs > sub.end_ms) continue;
    if (sub.track_id && hiddenTrackIds.has(sub.track_id)) continue;
    const style = getStyleForSub(sub);
    renderSubtitle(sub, style, vx, vy, vw, vh, currentMs);
  }

  const visibleActiveSub = s.subtitles.find(sub =>
    currentMs >= sub.start_ms && currentMs <= sub.end_ms &&
    !(sub.track_id && hiddenTrackIds.has(sub.track_id))
  );
  if (visibleActiveSub) {
    const anyStyle = getStyleForSub(visibleActiveSub);
    if (anyStyle && anyStyle.effects) {
      applyCanvasEffects(ctx, canvas, anyStyle.effects);
    }
  }
}

function renderSubtitle(sub, style, vx, vy, vw, vh, currentMs) {
  const text = sub.text || "";
  if (!text.trim()) return;

  const lines = text.split("\n");
  const fontSize = style.font_size * (vh / 1080);
  const fontStr = `${style.italic ? "italic " : ""}${style.bold ? "bold " : ""}${fontSize}px "${style.font_family}", sans-serif`;
  ctx.font = fontStr;
  ctx.textBaseline = "bottom";
  ctx.letterSpacing = `${style.letter_spacing}px`;

  const lineHeight = fontSize * 1.3;
  const totalHeight = lines.length * lineHeight;

  const pos = style.position || {};
  let baseX, baseY;

  const align = pos.alignment || "center";
  const vert = pos.vertical || "bottom";

  if (vert === "custom" && pos.custom_x != null) {
    ctx.textAlign = "center";
    baseX = vx + (pos.custom_x / 1920) * vw;
  } else {
    ctx.textAlign = align;
    if (align === "left") baseX = vx + (pos.margin_left || 20);
    else if (align === "right") baseX = vx + vw - (pos.margin_right || 20);
    else baseX = vx + vw / 2;
  }

  const mv = (pos.margin_vertical || 50) * (vh / 1080);
  if (vert === "custom" && pos.custom_y != null) {
    baseY = vy + (pos.custom_y / 1080) * vh;
  } else if (vert === "bottom") {
    baseY = vy + vh - mv;
  } else if (vert === "top") {
    baseY = vy + mv + totalHeight;
  } else if (vert === "middle") {
    baseY = vy + vh / 2 + totalHeight / 2;
  } else {
    baseY = vy + vh - mv;
  }

  const transition = style.transition || {};
  const anim = computeTransitionState(transition, sub, currentMs);

  ctx.save();

  if (anim.opacity < 1) ctx.globalAlpha = anim.opacity;
  if (anim.scale !== 1) {
    ctx.translate(baseX, baseY - totalHeight / 2);
    ctx.scale(anim.scale, anim.scale);
    ctx.translate(-baseX, -(baseY - totalHeight / 2));
  }
  if (anim.rotation !== 0) {
    ctx.translate(baseX, baseY - totalHeight / 2);
    ctx.rotate((anim.rotation * Math.PI) / 180);
    ctx.translate(-baseX, -(baseY - totalHeight / 2));
  }
  if (anim.blur > 0) {
    ctx.filter = `blur(${anim.blur}px)`;
  }

  const offsetX = anim.translateX * (vw / 1920);
  const offsetY = anim.translateY * (vh / 1080);

  const effects = style.effects || {};

  if (effects.outer_glow > 0) {
    ctx.save();
    ctx.shadowColor = effects.outer_glow_color || "#FFFFFF";
    ctx.shadowBlur = effects.outer_glow;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = effects.outer_glow_color || "#FFFFFF";
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], baseX + offsetX, baseY - (lines.length - 1 - i) * lineHeight + offsetY);
    }
    ctx.restore();
  }

  if (effects.neon_glow > 0) {
    ctx.save();
    ctx.shadowColor = effects.neon_glow_color || "#00FFFF";
    ctx.shadowBlur = effects.neon_glow;
    ctx.strokeStyle = effects.neon_glow_color || "#00FFFF";
    ctx.lineWidth = 2;
    for (let i = 0; i < lines.length; i++) {
      ctx.strokeText(lines[i], baseX + offsetX, baseY - (lines.length - 1 - i) * lineHeight + offsetY);
    }
    ctx.restore();
  }

  const bgBox = style.background_box;
  if (bgBox && bgBox.enabled) {
    drawBackgroundBox(lines, baseX + offsetX, baseY + offsetY, lineHeight, fontSize, bgBox, align);
  }

  const strokes = style.strokes || [];
  const sorted = [...strokes].sort((a, b) => b.width - a.width);

  for (const stroke of sorted) {
    if (stroke.width <= 0) continue;
    ctx.save();
    ctx.lineJoin = stroke.join || "round";
    ctx.lineWidth = stroke.width * 2 * (vh / 1080);
    ctx.strokeStyle = hexWithOpacity(stroke.color, stroke.opacity);
    for (let i = 0; i < lines.length; i++) {
      const y = baseY - (lines.length - 1 - i) * lineHeight + offsetY;
      ctx.strokeText(lines[i], baseX + offsetX, y);
    }
    ctx.restore();
  }

  const shadows = style.shadows || [];
  if (shadows.length > 0) {
    const s0 = shadows[0];
    ctx.shadowColor = hexWithOpacity(s0.color, s0.opacity);
    ctx.shadowOffsetX = s0.offset_x * (vh / 1080);
    ctx.shadowOffsetY = s0.offset_y * (vh / 1080);
    ctx.shadowBlur = s0.blur * (vh / 1080);
  }

  ctx.fillStyle = hexWithOpacity(style.color, style.opacity);
  for (let i = 0; i < lines.length; i++) {
    const y = baseY - (lines.length - 1 - i) * lineHeight + offsetY;
    ctx.fillText(lines[i], baseX + offsetX, y);
  }

  ctx.restore();
}

function drawBackgroundBox(lines, baseX, baseY, lineHeight, fontSize, box, align) {
  ctx.save();
  let maxWidth = 0;
  for (const line of lines) {
    maxWidth = Math.max(maxWidth, ctx.measureText(line).width);
  }
  const ph = box.padding_h || 12;
  const pv = box.padding_v || 6;
  const totalH = lines.length * lineHeight;
  let rx;
  if (align === "center") rx = baseX - maxWidth / 2 - ph;
  else if (align === "left") rx = baseX - ph;
  else rx = baseX - maxWidth - ph;
  const ry = baseY - totalH - pv;
  const rw = maxWidth + ph * 2;
  const rh = totalH + pv * 2;

  ctx.fillStyle = hexWithOpacity(box.color, box.opacity);
  if (box.border_radius > 0) {
    roundRect(ctx, rx, ry, rw, rh, box.border_radius);
    ctx.fill();
  } else {
    ctx.fillRect(rx, ry, rw, rh);
  }

  if (box.border_width > 0) {
    ctx.strokeStyle = box.border_color;
    ctx.lineWidth = box.border_width;
    if (box.border_radius > 0) {
      roundRect(ctx, rx, ry, rw, rh, box.border_radius);
      ctx.stroke();
    } else {
      ctx.strokeRect(rx, ry, rw, rh);
    }
  }
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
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
}

function hexWithOpacity(hex, opacity = 1) {
  if (opacity >= 1) return hex;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${opacity})`;
}
