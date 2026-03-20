import { getState, setState, getProjectData, loadProjectData, subscribe } from "./state.js";
import { initVideoPlayer } from "./video-player.js";
import { initSubtitleRenderer } from "./subtitle-renderer.js";
import { initSubtitleList } from "./subtitle-list.js";
import { initTimeline } from "./timeline.js";
import { initStyleEditor } from "./style-editor.js";
import { initHotkeys } from "./hotkeys.js";
import { initRenderDialog, showRenderDialog } from "./render-dialog.js";
import * as api from "./api.js";

document.addEventListener("DOMContentLoaded", () => {
  initTheme();
  initVideoPlayer();
  initSubtitleRenderer();
  initSubtitleList();
  initTimeline();
  initStyleEditor();
  initHotkeys();
  initRenderDialog();
  bindMenuActions();
  setupAutoSave();
});

function initTheme() {
  const saved = localStorage.getItem("clippa_theme") || "midnight-ember";
  document.body.dataset.theme = saved;
  const sel = document.getElementById("themeSelect");
  if (sel) {
    sel.value = saved;
    sel.addEventListener("change", () => {
      document.body.dataset.theme = sel.value;
      localStorage.setItem("clippa_theme", sel.value);
    });
  }
}

function bindMenuActions() {
  document.querySelectorAll("[data-action]").forEach(btn => {
    btn.addEventListener("click", () => {
      const action = btn.dataset.action;
      switch (action) {
        case "open-video": openVideo(); break;
        case "import-subs": importSubs(); break;
        case "export-subs": exportSubs(); break;
        case "save-project": saveProject(); break;
        case "load-project": loadProjectFromFile(); break;
        case "render": showRenderDialog(); break;
      }
    });
  });
}

async function nativeOpenDialog(title, fileTypes) {
  if (window.pywebview && window.pywebview.api) {
    return await window.pywebview.api.open_file_dialog(title, fileTypes);
  }
  return null;
}

async function nativeSaveDialog(title, fileTypes, defaultName) {
  if (window.pywebview && window.pywebview.api) {
    return await window.pywebview.api.save_file_dialog(title, fileTypes, defaultName);
  }
  return null;
}

async function openVideo() {
  const path = await nativeOpenDialog("Open Video", [
    "Video files (*.mp4;*.mkv;*.webm;*.mov;*.avi;*.ts;*.flv)",
    "All files (*.*)",
  ]);
  if (!path) return;

  try {
    const info = await api.loadVideo(path);
    setState({
      videoPath: path,
      videoInfo: info,
      duration: info.duration_ms || info.duration * 1000,
    });
  } catch (e) {
    alert("Failed to load video: " + e.message);
  }
}

async function importSubs() {
  const path = await nativeOpenDialog("Import Subtitles", [
    "Subtitle files (*.srt;*.ass;*.ssa;*.vtt)",
    "All files (*.*)",
  ]);
  if (!path) return;

  try {
    const data = await api.importSubtitles(path);
    const s = getState();
    setState({ subtitles: [...s.subtitles, ...data.subtitles] });
  } catch (e) {
    alert("Failed to import subtitles: " + e.message);
  }
}

async function exportSubs() {
  const s = getState();
  if (s.subtitles.length === 0) { alert("No subtitles to export."); return; }

  const path = await nativeSaveDialog("Export Subtitles", [
    "SRT (*.srt)",
    "ASS (*.ass)",
  ], "subtitles.srt");
  if (!path) return;

  const format = path.toLowerCase().endsWith(".ass") ? "ass" : "srt";
  api.exportSubtitles(s.subtitles, format, path)
    .then(() => alert(`Exported to: ${path}`))
    .catch(e => alert("Export failed: " + e.message));
}

async function saveProject() {
  const s = getState();
  let path = s.projectPath;

  if (!path) {
    const defaultName = s.videoPath
      ? s.videoPath.replace(/\.[^.]+$/, ".clippa").split(/[/\\]/).pop()
      : "project.clippa";
    path = await nativeSaveDialog("Save Project", [
      "ClippaClippa Project (*.clippa)",
    ], defaultName);
    if (!path) return;
  }

  api.saveProject(path, getProjectData())
    .then(() => {
      setState({ projectPath: path, dirty: false });
      document.title = "ClippaClippa - " + path.split(/[/\\]/).pop();
    })
    .catch(e => alert("Save failed: " + e.message));
}

async function loadProjectFromFile() {
  const path = await nativeOpenDialog("Open Project", [
    "ClippaClippa Project (*.clippa;*.json)",
    "All files (*.*)",
  ]);
  if (!path) return;

  try {
    const data = await api.loadProject(path);
    loadProjectData(data);
    setState({ projectPath: path });
    document.title = "ClippaClippa - " + path.split(/[/\\]/).pop();

    if (data.video_path) {
      try {
        const info = await api.loadVideo(data.video_path);
        setState({
          videoPath: data.video_path,
          videoInfo: info,
          duration: info.duration_ms || info.duration * 1000,
        });
      } catch {
        console.warn("Could not load video from project:", data.video_path);
      }
    }
  } catch (e) {
    alert("Failed to load project: " + e.message);
  }
}

function setupAutoSave() {
  setInterval(() => {
    const s = getState();
    if (s.dirty && s.projectPath) {
      api.saveProject(s.projectPath, getProjectData())
        .then(() => setState({ dirty: false }))
        .catch(e => console.error("Autosave failed:", e));
    }
  }, 60000);
}
