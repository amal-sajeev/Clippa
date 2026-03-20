import { getState, setState, undo, redo } from "./state.js";
import { togglePlay, frameStep, seekTo } from "./video-player.js";
import { deleteSubtitle, splitSubtitle, duplicateSubtitle, mergeSubtitles } from "./subtitle-list.js";

export function initHotkeys() {
  document.addEventListener("keydown", (e) => {
    const tag = e.target.tagName.toLowerCase();
    const isInput = tag === "input" || tag === "textarea" || tag === "select";

    if (e.ctrlKey && e.key === "z") {
      if (isInput) return;
      e.preventDefault();
      undo();
      return;
    }
    if (e.ctrlKey && e.key === "y") {
      if (isInput) return;
      e.preventDefault();
      redo();
      return;
    }
    if (e.ctrlKey && e.key === "s") {
      e.preventDefault();
      document.querySelector('[data-action="save-project"]')?.click();
      return;
    }
    if (e.ctrlKey && e.key === "d") {
      e.preventDefault();
      if (getState().selectedSubId) duplicateSubtitle(getState().selectedSubId);
      return;
    }
    if (e.ctrlKey && e.key === "b") {
      e.preventDefault();
      if (getState().selectedSubId) splitSubtitle(getState().selectedSubId);
      return;
    }
    if (e.ctrlKey && e.key === "m") {
      e.preventDefault();
      mergeSubtitles();
      return;
    }
    if (e.ctrlKey && e.key === "t") {
      e.preventDefault();
      const s = getState();
      if (s.tracks.length > 1) {
        const idx = s.tracks.findIndex(t => t.id === s.activeTrackId);
        const nextIdx = (idx + 1) % s.tracks.length;
        setState({ activeTrackId: s.tracks[nextIdx].id });
      }
      return;
    }

    if (isInput) return;

    switch (e.key) {
      case " ":
        e.preventDefault();
        togglePlay();
        break;
      case "ArrowLeft":
        e.preventDefault();
        seekTo(getState().currentTimeMs - (e.shiftKey ? 1000 : 5000));
        break;
      case "ArrowRight":
        e.preventDefault();
        seekTo(getState().currentTimeMs + (e.shiftKey ? 1000 : 5000));
        break;
      case ",":
        e.preventDefault();
        frameStep(-1);
        break;
      case ".":
        e.preventDefault();
        frameStep(1);
        break;
      case "Delete":
        e.preventDefault();
        if (getState().selectedSubId) {
          deleteSubtitle(getState().selectedSubId);
        }
        break;
      case "Enter":
        e.preventDefault();
        document.getElementById("btnAddSub")?.click();
        break;
    }

    if (!isNaN(e.key) && parseInt(e.key) >= 1 && parseInt(e.key) <= 9) {
      const s = getState();
      const sub = s.subtitles.find(su => su.id === s.selectedSubId);
      if (sub) {
        const idx = parseInt(e.key) - 1;
        const speaker = s.speakers[idx];
        if (speaker) {
          const subs = s.subtitles.map(su =>
            su.id === sub.id ? { ...su, speaker_id: speaker.id } : su
          );
          setState({ subtitles: subs });
        }
      }
    }
  });
}
