import { getState, setState, subscribe, notify } from "./state.js";
import { getVideoStreamUrl } from "./api.js";

const video = document.getElementById("videoElement");
const seekBar = document.getElementById("seekBar");
const timeDisplay = document.getElementById("timeDisplay");
const btnPlayPause = document.getElementById("btnPlayPause");
const btnFrameBack = document.getElementById("btnFrameBack");
const btnFrameForward = document.getElementById("btnFrameForward");
const speedSelect = document.getElementById("speedSelect");
const volumeSlider = document.getElementById("volumeSlider");
const noVideoMsg = document.getElementById("noVideoMsg");

let animFrameId = null;

export function initVideoPlayer() {
  btnPlayPause.addEventListener("click", togglePlay);
  btnFrameBack.addEventListener("click", () => frameStep(-1));
  btnFrameForward.addEventListener("click", () => frameStep(1));

  seekBar.addEventListener("input", () => {
    const s = getState();
    if (!s.videoLoaded) return;
    const t = (seekBar.value / 1000) * video.duration;
    video.currentTime = t;
  });

  speedSelect.addEventListener("change", () => {
    video.playbackRate = parseFloat(speedSelect.value);
  });

  volumeSlider.addEventListener("input", () => {
    video.volume = volumeSlider.value / 100;
  });

  video.addEventListener("loadedmetadata", () => {
    setState({
      videoLoaded: true,
      duration: video.duration * 1000,
    });
    noVideoMsg.style.display = "none";
    startTimeLoop();
  });

  video.addEventListener("play", () => {
    setState({ playing: true });
    btnPlayPause.textContent = "\u23F8";
  });

  video.addEventListener("pause", () => {
    setState({ playing: false });
    btnPlayPause.textContent = "\u25B6";
  });

  video.addEventListener("ended", () => {
    setState({ playing: false });
    btnPlayPause.textContent = "\u25B6";
  });

  subscribe("videoPath", (s) => {
    if (s.videoPath) {
      const url = getVideoStreamUrl(s.videoPath);
      video.src = url;
      video.load();
    }
  });
}

function togglePlay() {
  if (!getState().videoLoaded) return;
  if (video.paused) video.play();
  else video.pause();
}

function frameStep(dir) {
  if (!getState().videoLoaded) return;
  const fps = getState().videoInfo?.fps || 30;
  video.currentTime += dir / fps;
}

function startTimeLoop() {
  function tick() {
    if (!video.paused) {
      updateTime();
    }
    animFrameId = requestAnimationFrame(tick);
  }
  if (animFrameId) cancelAnimationFrame(animFrameId);
  tick();
}

function updateTime() {
  const ms = video.currentTime * 1000;
  const s = getState();
  s.currentTimeMs = ms;
  notify("currentTimeMs");
  seekBar.value = video.duration ? (video.currentTime / video.duration) * 1000 : 0;
  timeDisplay.textContent = `${fmtTime(ms)} / ${fmtTime(s.duration)}`;
}

export function seekTo(ms) {
  const s = getState();
  if (!s.videoLoaded) return;
  const clamped = Math.max(0, Math.min(ms, s.duration || Infinity));
  video.currentTime = clamped / 1000;
  updateTime();
}

function fmtTime(ms) {
  const totalSec = Math.floor(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  const millis = Math.floor(ms % 1000);
  return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}.${String(millis).padStart(3, "0")}`;
}

export function getVideoElement() {
  return video;
}

export { togglePlay, frameStep, fmtTime };
