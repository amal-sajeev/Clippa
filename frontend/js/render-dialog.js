import { getState, getProjectData } from "./state.js";
import { createRenderWebSocket } from "./api.js";

const modal = document.getElementById("renderModal");
const closeBtn = document.getElementById("renderModalClose");
const startBtn = document.getElementById("btnStartRender");
const progressDiv = document.getElementById("renderProgress");
const progressBar = document.getElementById("renderProgressBar");
const progressText = document.getElementById("renderProgressText");
const subsOnlyOptions = document.getElementById("subsOnlyOptions");

export function initRenderDialog() {
  closeBtn.addEventListener("click", () => { modal.style.display = "none"; });
  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.style.display = "none";
  });

  document.querySelectorAll('input[name="renderMode"]').forEach(radio => {
    radio.addEventListener("change", () => {
      subsOnlyOptions.style.display = radio.value === "subtitles_only" && radio.checked ? "block" : "none";
    });
  });

  document.querySelectorAll(".val-display[data-for]").forEach(el => {
    const input = document.getElementById(el.dataset.for);
    if (input) {
      input.addEventListener("input", () => { el.textContent = input.value; });
    }
  });

  startBtn.addEventListener("click", startRender);
}

export function showRenderDialog() {
  modal.style.display = "flex";
  progressDiv.style.display = "none";
  startBtn.disabled = false;
  progressBar.style.width = "0%";
  progressText.textContent = "0%";
}

async function startRender() {
  const s = getState();
  if (!s.videoPath && document.querySelector('input[name="renderMode"]:checked').value !== "subtitles_only") {
    alert("No video loaded.");
    return;
  }

  const container = document.getElementById("renderContainer").value;
  const defaultName = s.videoPath
    ? s.videoPath.replace(/\.[^.]+$/, "").split(/[/\\]/).pop() + "_subtitled" + container
    : "subtitles_render" + container;

  let outputPath = null;
  if (window.pywebview && window.pywebview.api) {
    outputPath = await window.pywebview.api.save_file_dialog(
      "Save Rendered Video",
      ["Video files (*" + container + ")"],
      defaultName,
    );
  }
  if (!outputPath) {
    outputPath = (s.videoPath ? s.videoPath.replace(/\.[^.]+$/, "") + "_subtitled" : "subtitles_render") + container;
  }

  const renderMode = document.querySelector('input[name="renderMode"]:checked').value;
  const resolution = document.getElementById("renderResolution").value;
  let width, height;
  if (resolution !== "source") {
    [width, height] = resolution.split("x").map(Number);
  } else if (s.videoInfo) {
    width = s.videoInfo.width;
    height = s.videoInfo.height;
  } else {
    width = 1920;
    height = 1080;
  }

  const options = {
    render_mode: renderMode,
    codec: document.getElementById("renderCodec").value,
    width, height,
    crf: parseInt(document.getElementById("renderCRF").value),
    preset: document.getElementById("renderPreset").value,
    fps: document.getElementById("renderFPS").value || null,
    audio_codec: document.getElementById("renderAudioCodec").value,
    audio_bitrate: document.getElementById("renderAudioBitrate").value,
    pixel_format: "yuv420p",
    duration_ms: s.duration || (s.videoInfo?.duration_ms) || 10000,
  };

  if (renderMode === "subtitles_only") {
    const bgType = document.getElementById("subsOnlyBg").value;
    options.transparent = bgType === "transparent";
    options.bg_color = document.getElementById("subsOnlyBgColor").value;
    options.no_audio = true;
    if (options.transparent) {
      options.codec = "prores_ks";
      options.pixel_format = "yuva444p10le";
    }
  }

  startBtn.disabled = true;
  progressDiv.style.display = "block";
  progressBar.style.width = "0%";
  progressText.textContent = "Starting...";

  try {
    const ws = createRenderWebSocket();

    ws.onopen = () => {
      ws.send(JSON.stringify({
        project: getProjectData(),
        options,
        output_path: outputPath,
      }));
    };

    let renderComplete = false;

    ws.onmessage = (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      if (msg.status === "rendering") {
        progressBar.style.width = msg.progress + "%";
        progressText.textContent = `${msg.progress.toFixed(1)}%`;
      } else if (msg.status === "complete") {
        renderComplete = true;
        progressBar.style.width = "100%";
        progressText.textContent = `Complete! Saved to: ${msg.output_path}`;
        startBtn.disabled = false;
      } else if (msg.status === "error") {
        renderComplete = true;
        progressText.textContent = `Error: ${msg.error}`;
        startBtn.disabled = false;
      }
    };

    ws.onerror = () => {
      renderComplete = true;
      progressText.textContent = "WebSocket connection error.";
      startBtn.disabled = false;
    };

    ws.onclose = () => {
      if (!renderComplete) {
        progressText.textContent = "Connection lost during render.";
        startBtn.disabled = false;
      }
    };
  } catch (err) {
    progressText.textContent = `Error: ${err.message}`;
    startBtn.disabled = false;
  }
}
