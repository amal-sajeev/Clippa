/**
 * Centralized reactive state management.
 * Components subscribe to changes and react accordingly.
 */

const listeners = new Map();

const DEFAULT_STYLE = {
  font_family: "Arial",
  font_size: 48,
  bold: true,
  italic: false,
  color: "#FFFFFF",
  opacity: 1.0,
  letter_spacing: 0,
  secondary_color: "#FFFF00",
  strokes: [{ width: 4, color: "#000000", opacity: 1, join: "round" }],
  shadows: [{ offset_x: 2, offset_y: 2, blur: 4, color: "#000000", opacity: 0.8 }],
  background_box: {
    enabled: false, color: "#000000", opacity: 0.6,
    padding_h: 12, padding_v: 6, border_radius: 4,
    border_color: "#000000", border_width: 0,
  },
  position: {
    alignment: "center", vertical: "bottom", custom_y: null, custom_x: null,
    margin_left: 20, margin_right: 20, margin_vertical: 50,
  },
  transition: {
    entry: "none", entry_duration: 300,
    exit: "none", exit_duration: 300,
  },
  effects: {
    gaussian_blur: 0, outer_glow: 0, outer_glow_color: "#FFFFFF",
    neon_glow: 0, neon_glow_color: "#00FFFF",
    chromatic_aberration: 0, glitch_intensity: 0, pixelate: 0,
  },
};

const defaultTrackId = crypto.randomUUID();

const state = {
  videoPath: null,
  videoInfo: null,
  videoLoaded: false,
  currentTimeMs: 0,
  duration: 0,
  playing: false,

  subtitles: [],
  selectedSubId: null,
  selectedSubIds: new Set(),

  speakers: [],

  tracks: [
    { id: defaultTrackId, name: "Track 1", style: { ...DEFAULT_STYLE }, visible: true },
  ],
  activeTrackId: defaultTrackId,

  defaultStyle: { ...DEFAULT_STYLE },

  undoStack: [],
  redoStack: [],

  projectPath: null,
  dirty: false,
};

export function getState() {
  return state;
}

export function setState(partial) {
  const explicitDirty = "dirty" in partial;
  Object.assign(state, partial);
  if (!explicitDirty) state.dirty = true;
  notify("*");
  for (const key of Object.keys(partial)) {
    notify(key);
  }
}

export function subscribe(key, fn) {
  if (!listeners.has(key)) listeners.set(key, []);
  listeners.get(key).push(fn);
}

export function notify(key) {
  const fns = listeners.get(key) || [];
  for (const fn of fns) {
    try { fn(state); } catch (e) { console.error("State listener error:", e); }
  }
}

export function getSelectedSub() {
  if (!state.selectedSubId) return null;
  return state.subtitles.find(s => s.id === state.selectedSubId) || null;
}

export function getStyleForSub(sub) {
  if (!sub) return { ...state.defaultStyle };
  if (sub.speaker_id) {
    const speaker = state.speakers.find(s => s.id === sub.speaker_id);
    if (speaker) return { ...speaker.style };
  }
  if (sub.track_id) {
    const track = state.tracks.find(t => t.id === sub.track_id);
    if (track) return { ...track.style };
  }
  return { ...state.defaultStyle };
}

export function getTrackForSub(sub) {
  if (!sub || !sub.track_id) return null;
  return state.tracks.find(t => t.id === sub.track_id) || null;
}

export function getCurrentStyle() {
  const sub = getSelectedSub();
  return getStyleForSub(sub);
}

export function pushUndo(action) {
  state.undoStack.push(action);
  state.redoStack = [];
  if (state.undoStack.length > 200) state.undoStack.shift();
}

export function undo() {
  const action = state.undoStack.pop();
  if (!action) return;
  state.redoStack.push({ type: action.type, data: action.after, after: action.data });
  action.restore(action.data);
  notify("*");
}

export function redo() {
  const action = state.redoStack.pop();
  if (!action) return;
  state.undoStack.push({ type: action.type, data: action.after, after: action.data });
  action.restore(action.data);
  notify("*");
}

export function getProjectData() {
  return {
    version: "1.1",
    video_path: state.videoPath,
    subtitles: state.subtitles,
    speakers: state.speakers,
    tracks: state.tracks,
    default_style: state.defaultStyle,
  };
}

export function loadProjectData(data) {
  let tracks = data.tracks;
  let subtitles = data.subtitles || [];
  const style = data.default_style || state.defaultStyle;

  if (!tracks || tracks.length === 0) {
    const migrationTrackId = crypto.randomUUID();
    tracks = [{ id: migrationTrackId, name: "Track 1", style: { ...style }, visible: true }];
    subtitles = subtitles.map(s => ({ ...s, track_id: s.track_id || migrationTrackId }));
  }

  setState({
    subtitles,
    speakers: data.speakers || [],
    tracks,
    activeTrackId: tracks[0].id,
    defaultStyle: style,
    videoPath: data.video_path || null,
    selectedSubId: null,
    undoStack: [],
    redoStack: [],
    dirty: false,
  });
}
