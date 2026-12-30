// ClippaClippa v2 — Windows-First Keyboard Shortcut & Gesture Manager
// Profiles ("vegas_familiar" default, "clippa_default", "custom") persist strictly in localStorage,
// never in project JSON. Aligns with Section 6 of NLE_FEATURES_RESEARCH.md.

export const KEYMAP_STORAGE_KEY = "clippa-v2-keymaps";

export const KEYMAP_PROFILES = {
  vegas_familiar: {
    id: "vegas_familiar",
    name: "VEGAS Familiar",
    description:
      "Windows-first VEGAS Pro editing muscle memory: S split, R region, V/P envelopes, F/Ctrl+F/Ctrl+Shift+F ripple, Ctrl+L auto-ripple, Ctrl+Shift+X auto-crossfade, Alt+7 transitions, NumPad / cut-to-overlap.",
  },
  clippa_default: {
    id: "clippa_default",
    name: "Clippa Default",
    description:
      "VEGAS core timeline bindings plus convenient Windows bindings for Retime Bar, Blade Speed, Selective Paste Attributes, Disable Event, and Hold Frame.",
  },
  custom: {
    id: "custom",
    name: "Custom",
    description:
      "Your customized Windows shortcut bindings stored locally in browser preferences.",
  },
};

const SVG_SEARCH =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>';
const SVG_CLOSE =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>';
const SVG_RESET =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>';
const SVG_WARN =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';
const SVG_KEYBOARD =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M8 13h.01M12 13h.01M16 13h.01M7 16h10"/></svg>';

/**
 * Complete catalog of studio actions.
 * Contexts:
 *   "global"         - active across the studio unless overridden by focused panel context
 *   "timeline"       - active in main timeline / studio view
 *   "source_monitor" - active when the Source / Trimmer Monitor has focus
 *   "multicam"       - active when Multicam Tiled View is live-switching
 */
export const ACTION_CATALOG = [
  // Transport
  { id: "transport.play_pause", category: "Transport", label: "Play / Pause", description: "Toggle timeline playback (or Play/Stop when VEGAS Play/Stop preference is active)", context: "timeline" },
  { id: "transport.shuttle_reverse", category: "Transport", label: "Shuttle Reverse (J)", description: "Step backward or shuttle in reverse", context: "timeline" },
  { id: "transport.shuttle_pause", category: "Transport", label: "Shuttle Pause (K)", description: "Pause playback immediately", context: "timeline" },
  { id: "transport.shuttle_forward", category: "Transport", label: "Shuttle Forward (L)", description: "Start playback or increase forward shuttle speed", context: "timeline" },
  { id: "transport.set_in", category: "Transport", label: "Set Loop In Point", description: "Mark loop / range start at the playhead", context: "timeline" },
  { id: "transport.set_out", category: "Transport", label: "Set Loop Out Point", description: "Mark loop / range end at the playhead", context: "timeline" },
  { id: "transport.toggle_loop", category: "Transport", label: "Toggle Loop Playback", description: "Repeat playback within the active In/Out range", context: "timeline" },
  { id: "transport.prev_frame", category: "Transport", label: "Previous Frame", description: "Step playhead backward by one project frame", context: "timeline" },
  { id: "transport.next_frame", category: "Transport", label: "Next Frame", description: "Step playhead forward by one project frame", context: "timeline" },
  { id: "transport.step_back_1s", category: "Transport", label: "Step Back 1 Second", description: "Jump playhead backward by 1.0 second", context: "timeline" },
  { id: "transport.step_forward_1s", category: "Transport", label: "Step Forward 1 Second", description: "Jump playhead forward by 1.0 second", context: "timeline" },
  { id: "transport.jump_start", category: "Transport", label: "Jump to Project Start", description: "Move playhead to 00:00.000", context: "timeline" },
  { id: "transport.jump_end", category: "Transport", label: "Jump to Project End", description: "Move playhead to the end of the timeline", context: "timeline" },

  // Editing & Trimming
  { id: "edit.split", category: "Editing", label: "Split at Playhead", description: "Split selected events (or event on active track) at the playhead", context: "timeline" },
  { id: "edit.smart_split", category: "Editing", label: "Smart Split", description: "Split and remove the active selection with seamless edit cleanup", context: "timeline" },
  { id: "edit.top_trim", category: "Editing", label: "Top Trim to Playhead", description: "Trim selected event start edge directly to the playhead", context: "timeline" },
  { id: "edit.tail_trim", category: "Editing", label: "Tail Trim to Playhead", description: "Trim selected event end edge directly to the playhead", context: "timeline" },
  { id: "edit.trim_to_range", category: "Editing", label: "Trim Events to Time Range", description: "Trim selected events to the active In/Out or range selection", context: "timeline" },
  { id: "edit.delete", category: "Editing", label: "Delete Selected Events", description: "Remove selected clips, captions, or markers", context: "timeline" },
  { id: "edit.undo", category: "Editing", label: "Undo", description: "Revert the previous project edit", context: "global" },
  { id: "edit.redo", category: "Editing", label: "Redo", description: "Re-apply the last undone project edit", context: "global" },
  { id: "edit.copy", category: "Editing", label: "Copy Selected Events", description: "Copy selected events and their attributes to clipboard", context: "timeline" },
  { id: "edit.paste", category: "Editing", label: "Paste Events", description: "Paste copied events at the playhead", context: "timeline" },
  { id: "edit.paste_insert", category: "Editing", label: "Paste Insert", description: "Paste copied events at the playhead and ripple downstream events", context: "timeline" },
  { id: "edit.paste_attributes", category: "Editing", label: "Selective Paste Event Attributes", description: "Choose Motion, Style, Crop, Color/LUT, FX, Audio, Speed, or Transitions to paste across selected events", context: "timeline" },
  { id: "edit.disable_event", category: "Editing", label: "Disable / Bypass Event", description: "Bypass selected clip(s) without deleting them (kept separate from V Volume Envelope)", context: "timeline" },
  { id: "edit.toggle_retime_bar", category: "Editing", label: "Toggle Inline Retime Bar", description: "Show or hide the inline speed segment bar on the selected clip", context: "timeline" },
  { id: "edit.blade_speed", category: "Editing", label: "Blade Speed Segment", description: "Insert a speed-segment split at the playhead without cutting the clip", context: "timeline" },
  { id: "edit.hold_frame", category: "Editing", label: "Insert Hold / Freeze Frame", description: "Freeze the frame at the playhead inside the selected clip", context: "timeline" },
  { id: "edit.next_take", category: "Editing", label: "Next Take / Audition Pick", description: "Switch selected event to the next alternate take or audition pick", context: "timeline" },
  { id: "edit.prev_take", category: "Editing", label: "Previous Take / Audition Pick", description: "Switch selected event to the previous alternate take or audition pick", context: "timeline" },
  { id: "edit.toggle_snap", category: "Editing", label: "Toggle Magnetic Snapping", description: "Enable or disable snapping to clips, markers, beats, and playhead", context: "timeline" },
  { id: "edit.toggle_quantize_frames", category: "Editing", label: "Toggle Quantize to Frames", description: "Align video edit boundaries to project frame intervals while keeping audio subframe accuracy", context: "timeline" },

  // Ripple & Crossfades
  { id: "ripple.toggle_auto", category: "Ripple & Transitions", label: "Toggle Auto Ripple", description: "Automatically close or shift downstream gaps on trim, split, delete, or move", context: "timeline" },
  { id: "ripple.post_affected", category: "Ripple & Transitions", label: "Post-Edit Ripple: Affected Tracks", description: "Ripple downstream edits on affected tracks only", context: "timeline" },
  { id: "ripple.post_affected_markers", category: "Ripple & Transitions", label: "Post-Edit Ripple: Affected + Markers/Regions", description: "Ripple affected tracks together with bus tracks, markers, and regions", context: "timeline" },
  { id: "ripple.post_all", category: "Ripple & Transitions", label: "Post-Edit Ripple: All Tracks, Markers & Regions", description: "Ripple every track, marker, and region across the entire project", context: "timeline" },
  { id: "transition.toggle_auto_crossfade", category: "Ripple & Transitions", label: "Toggle Automatic Crossfades", description: "Automatically generate video dissolve + equal-power audio crossfade when overlapping same-track clips", context: "timeline" },
  { id: "transition.cut_to_overlap", category: "Ripple & Transitions", label: "Cut-to-Overlap Crossfade", description: "Convert the touching straight cut at the playhead into a default overlap crossfade (handle-checked)", context: "timeline" },
  { id: "view.transitions_browser", category: "Ripple & Transitions", label: "Open Transitions Browser", description: "Focus the Transitions library tab with hover-animated VEGAS transition presets", context: "global" },

  // Envelopes & Waveforms
  { id: "envelope.toggle_volume", category: "Envelopes & View", label: "Show / Hide Volume Envelope", description: "Toggle audio event/track volume automation envelope", context: "timeline" },
  { id: "envelope.toggle_pan", category: "Envelopes & View", label: "Show / Hide Pan Envelope", description: "Toggle stereo pan automation envelope", context: "timeline" },
  { id: "envelope.toggle_all", category: "Envelopes & View", label: "Show / Hide All Envelopes", description: "Toggle visibility of all event and track automation envelopes", context: "timeline" },
  { id: "view.toggle_waveforms", category: "Envelopes & View", label: "Show / Hide Timeline Waveforms", description: "Toggle audio waveform drawing in timeline lanes", context: "timeline" },

  // Grouping
  { id: "group.create", category: "Grouping", label: "Group Selected Events", description: "Link selected clips, captions, and SFX so they move and edit together", context: "timeline" },
  { id: "group.ungroup", category: "Grouping", label: "Ungroup Selected Events", description: "Remove selected events from their group", context: "timeline" },
  { id: "group.ignore_toggle", category: "Grouping", label: "Ignore Event Grouping", description: "Temporarily bypass grouping for independent J/L cuts without breaking groups", context: "timeline" },
  { id: "group.clear", category: "Grouping", label: "Clear Group", description: "Dissolve the entire group containing the selection without deleting events", context: "timeline" },

  // Navigation & Zoom
  { id: "zoom.in", category: "Navigation & Zoom", label: "Horizontal Timeline Zoom In", description: "Zoom closer into the timeline", context: "timeline" },
  { id: "zoom.out", category: "Navigation & Zoom", label: "Horizontal Timeline Zoom Out", description: "Zoom out to see more timeline duration", context: "timeline" },
  { id: "zoom.in_large", category: "Navigation & Zoom", label: "Large Horizontal Zoom In / Selection", description: "Zoom in by a large step or fit the active selection", context: "timeline" },
  { id: "zoom.out_large", category: "Navigation & Zoom", label: "Large Horizontal Zoom Out", description: "Zoom out by a large step", context: "timeline" },
  { id: "zoom.waveform_up", category: "Navigation & Zoom", label: "Vertical Waveform Zoom In", description: "Magnify audio waveform peaks vertically without changing audio gain", context: "timeline" },
  { id: "zoom.waveform_down", category: "Navigation & Zoom", label: "Vertical Waveform Zoom Out", description: "Shrink audio waveform display scale vertically", context: "timeline" },
  { id: "zoom.frame_detail", category: "Navigation & Zoom", label: "Zoom to Frame-Level Detail", description: "Zoom timeline to individual frame precision around the playhead", context: "timeline" },
  { id: "zoom.snap_toggle", category: "Navigation & Zoom", label: "Toggle Snap Zoom", description: "Toggle between fitted overview and close-up edit window", context: "timeline" },
  { id: "nav.prev_marker", category: "Navigation & Zoom", label: "Previous Marker", description: "Jump playhead to the previous marker or region boundary", context: "timeline" },
  { id: "nav.next_marker", category: "Navigation & Zoom", label: "Next Marker", description: "Jump playhead to the next marker or region boundary", context: "timeline" },
  { id: "nav.prev_edit", category: "Navigation & Zoom", label: "Previous Event Edit Point", description: "Jump playhead to the previous clip or caption boundary", context: "timeline" },
  { id: "nav.next_edit", category: "Navigation & Zoom", label: "Next Event Edit Point", description: "Jump playhead to the next clip or caption boundary", context: "timeline" },

  // Markers & Regions
  { id: "marker.add", category: "Markers & Regions", label: "Add Marker", description: "Insert a named timeline marker at the playhead", context: "timeline" },
  { id: "region.insert", category: "Markers & Regions", label: "Insert Named Region", description: "Create a named, colored TimelineRegion from the active range or selection", context: "timeline" },

  // Captions & Speakers
  { id: "caption.duplicate", category: "Captions & Speakers", label: "Duplicate Caption", description: "Duplicate selected caption right after it", context: "timeline" },
  { id: "caption.chain", category: "Captions & Speakers", label: "Chain Next Caption", description: "Create a new caption immediately following the current one", context: "global", allowInInput: true },
  { id: "speaker.assign_1", category: "Captions & Speakers", label: "Assign Speaker 1", description: "Apply Speaker 1 profile to selected caption(s)", context: "timeline" },
  { id: "speaker.assign_2", category: "Captions & Speakers", label: "Assign Speaker 2", description: "Apply Speaker 2 profile to selected caption(s)", context: "timeline" },
  { id: "speaker.assign_3", category: "Captions & Speakers", label: "Assign Speaker 3", description: "Apply Speaker 3 profile to selected caption(s)", context: "timeline" },
  { id: "speaker.assign_4", category: "Captions & Speakers", label: "Assign Speaker 4", description: "Apply Speaker 4 profile to selected caption(s)", context: "timeline" },
  { id: "speaker.assign_5", category: "Captions & Speakers", label: "Assign Speaker 5", description: "Apply Speaker 5 profile to selected caption(s)", context: "timeline" },
  { id: "speaker.assign_6", category: "Captions & Speakers", label: "Assign Speaker 6", description: "Apply Speaker 6 profile to selected caption(s)", context: "timeline" },
  { id: "speaker.assign_7", category: "Captions & Speakers", label: "Assign Speaker 7", description: "Apply Speaker 7 profile to selected caption(s)", context: "timeline" },
  { id: "speaker.assign_8", category: "Captions & Speakers", label: "Assign Speaker 8", description: "Apply Speaker 8 profile to selected caption(s)", context: "timeline" },
  { id: "speaker.assign_9", category: "Captions & Speakers", label: "Assign Speaker 9", description: "Apply Speaker 9 profile to selected caption(s)", context: "timeline" },

  // VOD, Source Monitor & Multicam
  { id: "vod.toggle_source_monitor", category: "VOD & Multicam", label: "Toggle Source / Trimmer Monitor", description: "Open or focus the independent Source Monitor for VOD triage", context: "global" },
  { id: "vod.toggle_multicam", category: "VOD & Multicam", label: "Toggle Multicam Tiled View", description: "Switch live multi-POV angle grid on or off", context: "global" },
  { id: "vod.transcript_search", category: "VOD & Multicam", label: "Transcript Search", description: "Search Whisper transcripts and jump to spoken words", context: "global" },
  { id: "vod.visual_search", category: "VOD & Multicam", label: "Local Visual Search", description: "Index sampled video thumbnails and search by color, brightness, motion, or custom tags", context: "global" },
  { id: "vod.timeline_index", category: "VOD & Multicam", label: "Focus Timeline Index", description: "Open the unified searchable Timeline Index tab", context: "global" },
  { id: "vod.silence_detect", category: "VOD & Multicam", label: "Silence Detection…", description: "Detect and preview quiet pauses before ripple cutting", context: "global" },
  { id: "vod.scene_detect", category: "VOD & Multicam", label: "Scene / Edit Detection…", description: "Detect scene cuts and turn them into subclips or regions", context: "global" },
  { id: "vod.beat_detect", category: "VOD & Multicam", label: "Beat Detection & Grid…", description: "Detect music BPM/beats and overlay beat markers on the timeline", context: "global" },
  { id: "vod.batch_export", category: "VOD & Multicam", label: "Regions & Batch Export Queue…", description: "Manage named regions, saveable render presets, and batch export jobs", context: "global" },

  // Source Monitor context actions (scoped so they never collide with timeline keys!)
  { id: "source.play_pause", category: "Source Monitor", label: "Source Play / Pause", description: "Play or pause inside the Source Monitor", context: "source_monitor" },
  { id: "source.shuttle_reverse", category: "Source Monitor", label: "Source Shuttle Reverse (J)", description: "Reverse shuttle inside the Source Monitor", context: "source_monitor" },
  { id: "source.shuttle_pause", category: "Source Monitor", label: "Source Shuttle Pause (K)", description: "Pause inside the Source Monitor", context: "source_monitor" },
  { id: "source.shuttle_forward", category: "Source Monitor", label: "Source Shuttle Forward (L)", description: "Forward shuttle inside the Source Monitor", context: "source_monitor" },
  { id: "source.set_in", category: "Source Monitor", label: "Source Set In (I)", description: "Mark source-relative In point", context: "source_monitor" },
  { id: "source.set_out", category: "Source Monitor", label: "Source Set Out (O)", description: "Mark source-relative Out point", context: "source_monitor" },
  { id: "source.mark_favorite", category: "Source Monitor", label: "Mark Source Favorite (F)", description: "Tag active Source I/O range as Favorite", context: "source_monitor" },
  { id: "source.mark_reject", category: "Source Monitor", label: "Mark Source Reject (Backspace)", description: "Tag active Source I/O range as Reject", context: "source_monitor" },
  { id: "source.create_subclip", category: "Source Monitor", label: "Create Subclip from Range", description: "Save active Source I/O range as a reusable subclip", context: "source_monitor" },

  // Multicam context actions (scoped so 1..9 switch camera angles during multicam review)
  { id: "multicam.angle_1", category: "VOD & Multicam", label: "Multicam Switch Angle 1", description: "Hot-switch to angle 1 during multicam playback", context: "multicam" },
  { id: "multicam.angle_2", category: "VOD & Multicam", label: "Multicam Switch Angle 2", description: "Hot-switch to angle 2 during multicam playback", context: "multicam" },
  { id: "multicam.angle_3", category: "VOD & Multicam", label: "Multicam Switch Angle 3", description: "Hot-switch to angle 3 during multicam playback", context: "multicam" },
  { id: "multicam.angle_4", category: "VOD & Multicam", label: "Multicam Switch Angle 4", description: "Hot-switch to angle 4 during multicam playback", context: "multicam" },

  // Project & Application
  { id: "project.save", category: "Project & App", label: "Save Project", description: "Save the current .clippa project", context: "global", allowInInput: true },
  { id: "project.save_version", category: "Project & App", label: "Save Version Snapshot", description: "Create a manual versioned snapshot & open Version/Recovery dialog", context: "global", allowInInput: true },
  { id: "app.command_palette", category: "Project & App", label: "Command Palette", description: "Search and run any studio command by name", context: "global", allowInInput: true },
  { id: "app.keymap_editor", category: "Project & App", label: "Keyboard Shortcuts Editor", description: "Switch keymap profile, search bindings, and resolve conflicts", context: "global", allowInInput: true },
];

export const POINTER_GESTURE_REFERENCE = [
  { gesture: "Ctrl + Drag Event Edge", action: "Time-stretch / compress clip speed with live rate HUD" },
  { gesture: "Alt + Drag Inside Event", action: "Slip source media within fixed timeline boundaries" },
  { gesture: "Alt + Drag Event Edge", action: "Slip-trim source media while adjusting event edge" },
  { gesture: "Ctrl+Alt + Drag Event Body", action: "Slide event while trimming adjacent neighbours" },
  { gesture: "Ctrl+Alt + Drag Shared Edge", action: "Roll / adjacent trim shared cut point" },
  { gesture: "Ctrl+Alt + Drag Overlap", action: "Slide transition window across the cut" },
  { gesture: "Shift + Drag Event Edge", action: "Temporarily ignore grouping for independent J/L cuts" },
  { gesture: "Ctrl+Shift + Drag Timeline", action: "Create a time / range selection (preserves R for Region)" },
  { gesture: "Shift + Drag Transition", action: "Apply transition silently without opening properties" },
  { gesture: "Drag Top Edge of Event", action: "Adjust audio event gain (dB) or video opacity (%)" },
];

/** Default bindings for "VEGAS Familiar" — exact Section 6 Windows-first mapping. */
export const VEGAS_FAMILIAR_BINDINGS = {
  "transport.play_pause": ["Space"],
  "transport.shuttle_reverse": ["KeyJ"],
  "transport.shuttle_pause": ["KeyK"],
  "transport.shuttle_forward": ["KeyL"],
  "transport.set_in": ["KeyI"],
  "transport.set_out": ["KeyO"],
  "transport.toggle_loop": ["KeyQ"],
  "transport.prev_frame": ["Alt+ArrowLeft", "Comma", "ArrowLeft"],
  "transport.next_frame": ["Alt+ArrowRight", "Period", "ArrowRight"],
  "transport.step_back_1s": ["Shift+ArrowLeft"],
  "transport.step_forward_1s": ["Shift+ArrowRight"],
  "transport.jump_start": ["Home"],
  "transport.jump_end": ["End"],

  "edit.split": ["KeyS"],
  "edit.smart_split": ["Alt+KeyS"],
  "edit.top_trim": ["Alt+BracketLeft"],
  "edit.tail_trim": ["Alt+BracketRight"],
  "edit.trim_to_range": ["Ctrl+KeyT"],
  "edit.delete": ["Delete", "Backspace"],
  "edit.undo": ["Ctrl+KeyZ"],
  "edit.redo": ["Ctrl+KeyY", "Ctrl+Shift+KeyZ"],
  "edit.copy": ["Ctrl+KeyC"],
  "edit.paste": ["Ctrl+KeyV"],
  "edit.paste_insert": ["Ctrl+Shift+KeyV"],
  "edit.paste_attributes": [],
  "edit.disable_event": [],
  "edit.toggle_retime_bar": [],
  "edit.blade_speed": [],
  "edit.hold_frame": [],
  "edit.next_take": ["KeyT"],
  "edit.prev_take": ["Shift+KeyT"],
  "edit.toggle_snap": ["F8"],
  "edit.toggle_quantize_frames": ["Alt+F8"],

  "ripple.toggle_auto": ["Ctrl+KeyL"],
  "ripple.post_affected": ["KeyF"],
  "ripple.post_affected_markers": ["Ctrl+KeyF"],
  "ripple.post_all": ["Ctrl+Shift+KeyF"],
  "transition.toggle_auto_crossfade": ["Ctrl+Shift+KeyX"],
  "transition.cut_to_overlap": ["NumpadDivide"],
  "view.transitions_browser": ["Alt+Digit7"],

  "envelope.toggle_volume": ["KeyV"],
  "envelope.toggle_pan": ["KeyP"],
  "envelope.toggle_all": ["Ctrl+Shift+KeyE"],
  "view.toggle_waveforms": ["Ctrl+Shift+KeyW"],

  "group.create": ["KeyG"],
  "group.ungroup": ["KeyU"],
  "group.ignore_toggle": ["Ctrl+Shift+KeyU"],
  "group.clear": ["Ctrl+KeyU"],

  "zoom.in": ["ArrowUp"],
  "zoom.out": ["ArrowDown"],
  "zoom.in_large": ["Ctrl+ArrowUp"],
  "zoom.out_large": ["Ctrl+ArrowDown"],
  "zoom.waveform_up": ["Shift+ArrowUp"],
  "zoom.waveform_down": ["Shift+ArrowDown"],
  "zoom.frame_detail": ["Alt+ArrowUp"],
  "zoom.snap_toggle": ["KeyZ"],
  "nav.prev_marker": ["Ctrl+ArrowLeft"],
  "nav.next_marker": ["Ctrl+ArrowRight"],
  "nav.prev_edit": ["Ctrl+Alt+ArrowLeft"],
  "nav.next_edit": ["Ctrl+Alt+ArrowRight"],

  "marker.add": ["KeyM"],
  "region.insert": ["KeyR"],

  "caption.duplicate": ["Ctrl+KeyD"],
  "caption.chain": ["Ctrl+Enter"],
  "speaker.assign_1": ["Digit1"],
  "speaker.assign_2": ["Digit2"],
  "speaker.assign_3": ["Digit3"],
  "speaker.assign_4": ["Digit4"],
  "speaker.assign_5": ["Digit5"],
  "speaker.assign_6": ["Digit6"],
  "speaker.assign_7": ["Digit7"],
  "speaker.assign_8": ["Digit8"],
  "speaker.assign_9": ["Digit9"],

  "vod.toggle_source_monitor": ["Alt+Digit2"],
  "vod.toggle_multicam": ["Ctrl+Shift+KeyD"],
  "vod.transcript_search": ["Ctrl+Shift+KeyT"],
  "vod.timeline_index": ["Alt+Digit3"],
  "vod.silence_detect": [],
  "vod.scene_detect": [],
  "vod.beat_detect": [],
  "vod.batch_export": [],

  "source.play_pause": ["Space"],
  "source.shuttle_reverse": ["KeyJ"],
  "source.shuttle_pause": ["KeyK"],
  "source.shuttle_forward": ["KeyL"],
  "source.set_in": ["KeyI"],
  "source.set_out": ["KeyO"],
  "source.mark_favorite": ["KeyF"],
  "source.mark_reject": ["Backspace"],
  "source.create_subclip": ["Ctrl+KeyB"],

  "multicam.angle_1": ["Digit1", "Numpad1"],
  "multicam.angle_2": ["Digit2", "Numpad2"],
  "multicam.angle_3": ["Digit3", "Numpad3"],
  "multicam.angle_4": ["Digit4", "Numpad4"],

  "project.save": ["Ctrl+KeyS"],
  "project.save_version": ["Ctrl+Alt+KeyS"],
  "app.command_palette": ["Ctrl+KeyK"],
  "app.keymap_editor": ["Ctrl+Alt+KeyK"],
};

/** "Clippa Default" preserves every VEGAS core key and adds conflict-free creator shortcuts. */
export const CLIPPA_DEFAULT_BINDINGS = {
  ...VEGAS_FAMILIAR_BINDINGS,
  "edit.paste_attributes": ["Ctrl+Alt+KeyV"],
  "edit.disable_event": ["Shift+KeyD"],
  "edit.toggle_retime_bar": ["Alt+KeyR"],
  "edit.blade_speed": ["Alt+KeyB"],
  "edit.hold_frame": ["Shift+KeyH"],
  "vod.silence_detect": ["Alt+Shift+KeyS"],
  "vod.scene_detect": ["Alt+Shift+KeyC"],
  "vod.beat_detect": ["Alt+Shift+KeyB"],
  "vod.batch_export": ["Ctrl+Shift+KeyR"],
};

const MODIFIER_CODES = new Set([
  "ControlLeft",
  "ControlRight",
  "ShiftLeft",
  "ShiftRight",
  "AltLeft",
  "AltRight",
  "MetaLeft",
  "MetaRight",
]);

const CODE_DISPLAY_MAP = {
  Space: "Space",
  Enter: "Enter",
  NumpadEnter: "NumPad Enter",
  Backspace: "Backspace",
  Delete: "Del",
  Escape: "Esc",
  Home: "Home",
  End: "End",
  PageUp: "PgUp",
  PageDown: "PgDn",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  BracketLeft: "[",
  BracketRight: "]",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backslash: "\\",
  Minus: "-",
  Equal: "=",
  Semicolon: ";",
  Quote: "'",
  Backquote: "`",
  NumpadDivide: "NumPad /",
  NumpadMultiply: "NumPad *",
  NumpadSubtract: "NumPad -",
  NumpadAdd: "NumPad +",
  NumpadDecimal: "NumPad .",
};

const HUMAN_TO_CODE_MAP = {
  space: "Space",
  enter: "Enter",
  return: "Enter",
  del: "Delete",
  delete: "Delete",
  backspace: "Backspace",
  esc: "Escape",
  escape: "Escape",
  home: "Home",
  end: "End",
  up: "ArrowUp",
  arrowup: "ArrowUp",
  down: "ArrowDown",
  arrowdown: "ArrowDown",
  left: "ArrowLeft",
  arrowleft: "ArrowLeft",
  right: "ArrowRight",
  arrowright: "ArrowRight",
  "[": "BracketLeft",
  bracketleft: "BracketLeft",
  "]": "BracketRight",
  bracketright: "BracketRight",
  ",": "Comma",
  comma: "Comma",
  ".": "Period",
  period: "Period",
  "/": "Slash",
  slash: "Slash",
  "numpad /": "NumpadDivide",
  "numpad/": "NumpadDivide",
  numpaddivide: "NumpadDivide",
  "numpad *": "NumpadMultiply",
  numpadmultiply: "NumpadMultiply",
  "numpad +": "NumpadAdd",
  numpadadd: "NumpadAdd",
  "numpad -": "NumpadSubtract",
  numpadsubtract: "NumpadSubtract",
};

/** Normalize any human-readable or code-based combo string into canonical form (e.g. "Ctrl+Alt+KeyS"). */
export function normalizeCombo(raw) {
  if (!raw || typeof raw !== "string") return "";
  const cleaned = raw.trim();
  if (!cleaned) return "";
  const parts = cleaned.split("+").map((p) => p.trim()).filter(Boolean);
  let ctrl = false;
  let alt = false;
  let shift = false;
  let main = "";
  for (const part of parts) {
    const low = part.toLowerCase();
    if (low === "ctrl" || low === "control") ctrl = true;
    else if (low === "alt") alt = true;
    else if (low === "shift") shift = true;
    else main = part;
  }
  if (!main) return "";
  const lowMain = main.toLowerCase();
  let code = "";
  if (HUMAN_TO_CODE_MAP[lowMain]) {
    code = HUMAN_TO_CODE_MAP[lowMain];
  } else if (/^key[a-z]$/i.test(main)) {
    code = `Key${main.slice(3).toUpperCase()}`;
  } else if (/^[a-z]$/i.test(main)) {
    code = `Key${main.toUpperCase()}`;
  } else if (/^digit[0-9]$/i.test(main)) {
    code = `Digit${main.slice(5)}`;
  } else if (/^[0-9]$/.test(main)) {
    code = `Digit${main}`;
  } else if (/^numpad[0-9]$/i.test(main)) {
    code = `Numpad${main.slice(6)}`;
  } else if (/^f([1-9]|1[0-2])$/i.test(main)) {
    code = main.toUpperCase();
  } else {
    code = main;
  }

  const out = [];
  if (ctrl) out.push("Ctrl");
  if (alt) out.push("Alt");
  if (shift) out.push("Shift");
  out.push(code);
  return out.join("+");
}

/** Convert a DOM KeyboardEvent to canonical combo string (Windows-first, Numpad-aware). */
export function eventToCombo(ev) {
  if (!ev) return "";
  const code = ev.code || "";
  if (MODIFIER_CODES.has(code)) return "";

  let canonicalCode = code;
  if (!canonicalCode) {
    // Fallback if synthetic KeyboardEvent didn't populate event.code
    canonicalCode = normalizeCombo(ev.key || "").split("+").pop() || "";
  }
  if (!canonicalCode) return "";

  const parts = [];
  if (ev.ctrlKey) parts.push("Ctrl");
  if (ev.altKey) parts.push("Alt");
  if (ev.shiftKey) parts.push("Shift");
  parts.push(canonicalCode);
  return parts.join("+");
}

/** Format a canonical combo into clean Windows keycap display text (e.g. "Ctrl+Shift+X", "NumPad /", "Alt+["). */
export function formatCombo(combo) {
  const norm = normalizeCombo(combo);
  if (!norm) return "";
  const parts = norm.split("+");
  const code = parts.pop();
  let label = CODE_DISPLAY_MAP[code] || code;
  if (/^Key[A-Z]$/.test(code)) label = code.slice(3);
  else if (/^Digit[0-9]$/.test(code)) label = code.slice(5);
  else if (/^Numpad[0-9]$/.test(code)) label = `NumPad ${code.slice(6)}`;
  return [...parts, label].join("+");
}

function cloneBindings(src) {
  const out = {};
  for (const act of ACTION_CATALOG) {
    const list = Array.isArray(src?.[act.id]) ? src[act.id] : [];
    out[act.id] = list.map(normalizeCombo).filter(Boolean);
  }
  return out;
}

function defaultIsTyping(ev) {
  const el = ev?.target;
  if (!el) return false;
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return Boolean(el.isContentEditable);
}

/**
 * Windows-first KeymapManager.
 * Stores active profile & custom overrides strictly in localStorage.
 */
export class KeymapManager {
  constructor(opts = {}) {
    this.storageKey = opts.storageKey || KEYMAP_STORAGE_KEY;
    this.onChange = typeof opts.onChange === "function" ? opts.onChange : null;
    this.getContext = typeof opts.getContext === "function" ? opts.getContext : () => "timeline";
    this.isTyping = typeof opts.isTyping === "function" ? opts.isTyping : defaultIsTyping;

    this.profile = "vegas_familiar";
    this.customBindings = cloneBindings(VEGAS_FAMILIAR_BINDINGS);
    this.handlers = new Map();
    this._attachedTarget = null;
    this._boundKeydown = (ev) => this.handleKeydown(ev);
    this._captureActive = false;

    this.loadFromStorage();
  }

  loadFromStorage() {
    try {
      const raw = typeof localStorage !== "undefined" ? localStorage.getItem(this.storageKey) : null;
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && KEYMAP_PROFILES[parsed.profile]) {
        this.profile = parsed.profile;
      }
      if (parsed?.customBindings && typeof parsed.customBindings === "object") {
        const merged = { ...VEGAS_FAMILIAR_BINDINGS, ...parsed.customBindings };
        this.customBindings = cloneBindings(merged);
      }
    } catch {
      this.profile = "vegas_familiar";
      this.customBindings = cloneBindings(VEGAS_FAMILIAR_BINDINGS);
    }
  }

  saveToStorage() {
    try {
      if (typeof localStorage === "undefined") return;
      localStorage.setItem(
        this.storageKey,
        JSON.stringify({
          version: 1,
          profile: this.profile,
          customBindings: this.customBindings,
        })
      );
    } catch {
      // Ignore storage quota / privacy errors gracefully
    }
  }

  _notify() {
    this.saveToStorage();
    if (this.onChange) this.onChange(this.profile, this);
  }

  getProfile() {
    return this.profile;
  }

  getProfileMeta(profileId = this.profile) {
    return KEYMAP_PROFILES[profileId] || KEYMAP_PROFILES.vegas_familiar;
  }

  setProfile(profileId) {
    if (!KEYMAP_PROFILES[profileId]) return false;
    this.profile = profileId;
    this._notify();
    return true;
  }

  getActiveBindingsMap() {
    if (this.profile === "clippa_default") return cloneBindings(CLIPPA_DEFAULT_BINDINGS);
    if (this.profile === "custom") return cloneBindings(this.customBindings);
    return cloneBindings(VEGAS_FAMILIAR_BINDINGS);
  }

  getBindings(actionId) {
    const map = this.getActiveBindingsMap();
    return map[actionId] || [];
  }

  getPrimaryBinding(actionId) {
    const list = this.getBindings(actionId);
    return list.length > 0 ? list[0] : "";
  }

  getDisplayBinding(actionId) {
    const primary = this.getPrimaryBinding(actionId);
    return primary ? formatCombo(primary) : "";
  }

  setBinding(actionId, combos, { switchToCustom = true } = {}) {
    if (!ACTION_CATALOG.some((a) => a.id === actionId)) return false;
    const normalized = (Array.isArray(combos) ? combos : [combos])
      .map(normalizeCombo)
      .filter(Boolean);
    const unique = [...new Set(normalized)];

    if (this.profile !== "custom" && switchToCustom) {
      this.customBindings = this.getActiveBindingsMap();
      this.profile = "custom";
    }
    this.customBindings[actionId] = unique;
    this._notify();
    return true;
  }

  addBinding(actionId, combo) {
    const norm = normalizeCombo(combo);
    if (!norm) return false;
    const cur = this.getBindings(actionId);
    if (cur.includes(norm)) return true;
    return this.setBinding(actionId, [...cur, norm]);
  }

  removeBinding(actionId, combo) {
    const norm = normalizeCombo(combo);
    const cur = this.getBindings(actionId).filter((c) => c !== norm);
    return this.setBinding(actionId, cur);
  }

  resetAction(actionId, baseProfile = "vegas_familiar") {
    const base = baseProfile === "clippa_default" ? CLIPPA_DEFAULT_BINDINGS : VEGAS_FAMILIAR_BINDINGS;
    return this.setBinding(actionId, base[actionId] || [], { switchToCustom: this.profile === "custom" });
  }

  resetAllToProfile(profileId = "vegas_familiar") {
    const base = profileId === "clippa_default" ? CLIPPA_DEFAULT_BINDINGS : VEGAS_FAMILIAR_BINDINGS;
    this.customBindings = cloneBindings(base);
    this.profile = KEYMAP_PROFILES[profileId] ? profileId : "vegas_familiar";
    this._notify();
  }

  /**
   * Detect shortcut conflicts within overlapping contexts.
   * Actions in mutually exclusive panel contexts (e.g. "source_monitor" vs "timeline") do not conflict,
   * while "global" conflicts with any context.
   */
  detectConflicts(bindingsMap = null) {
    const map = bindingsMap || this.getActiveBindingsMap();
    const byCombo = new Map();
    for (const act of ACTION_CATALOG) {
      const combos = map[act.id] || [];
      for (const combo of combos) {
        if (!byCombo.has(combo)) byCombo.set(combo, []);
        byCombo.get(combo).push(act);
      }
    }

    const conflicts = [];
    for (const [combo, acts] of byCombo.entries()) {
      if (acts.length < 2) continue;
      const conflictingIds = new Set();
      for (let i = 0; i < acts.length; i++) {
        for (let j = i + 1; j < acts.length; j++) {
          const a = acts[i];
          const b = acts[j];
          const overlaps =
            a.context === b.context || a.context === "global" || b.context === "global";
          if (overlaps) {
            conflictingIds.add(a.id);
            conflictingIds.add(b.id);
          }
        }
      }
      if (conflictingIds.size >= 2) {
        conflicts.push({
          combo,
          displayCombo: formatCombo(combo),
          actionIds: [...conflictingIds],
        });
      }
    }
    return conflicts;
  }

  getActionConflicts(actionId) {
    return this.detectConflicts().filter((c) => c.actionIds.includes(actionId));
  }

  registerHandler(actionId, fn) {
    if (typeof fn === "function") this.handlers.set(actionId, fn);
  }

  registerHandlers(map) {
    if (!map || typeof map !== "object") return;
    for (const [id, fn] of Object.entries(map)) {
      if (typeof fn === "function") this.handlers.set(id, fn);
    }
  }

  unregisterHandler(actionId) {
    this.handlers.delete(actionId);
  }

  /** Match a KeyboardEvent against the active profile and context. */
  matchEvent(ev, activeContext = null) {
    const combo = eventToCombo(ev);
    if (!combo) return null;
    const ctx = activeContext || this.getContext(ev) || "timeline";
    const typing = this.isTyping(ev);
    const map = this.getActiveBindingsMap();

    // Prefer exact panel context first, then "global"
    const candidates = ACTION_CATALOG.filter((a) => (map[a.id] || []).includes(combo));
    if (candidates.length === 0) return null;

    const ordered = [
      ...candidates.filter((a) => a.context === ctx),
      ...candidates.filter((a) => a.context === "global"),
    ];
    for (const act of ordered) {
      if (typing && !act.allowInInput) continue;
      return act;
    }
    return null;
  }

  handleKeydown(ev, activeContext = null) {
    if (this._captureActive) return false;
    const act = this.matchEvent(ev, activeContext);
    if (!act) return false;
    const fn = this.handlers.get(act.id);
    if (!fn) return false;
    ev.preventDefault();
    fn(ev, act);
    return true;
  }

  attach(target = typeof window !== "undefined" ? window : null) {
    this.detach();
    if (!target || typeof target.addEventListener !== "function") return;
    this._attachedTarget = target;
    target.addEventListener("keydown", this._boundKeydown);
  }

  detach() {
    if (this._attachedTarget && typeof this._attachedTarget.removeEventListener === "function") {
      this._attachedTarget.removeEventListener("keydown", this._boundKeydown);
    }
    this._attachedTarget = null;
  }

  /** Return command-palette items annotated with live active shortcut strings. */
  getCommandList() {
    return ACTION_CATALOG.map((act) => ({
      id: act.id,
      label: act.label,
      category: act.category,
      description: act.description,
      context: act.context,
      kbd: this.getDisplayBinding(act.id),
      hasHandler: this.handlers.has(act.id),
      run: () => {
        const fn = this.handlers.get(act.id);
        if (fn) fn(null, act);
      },
    }));
  }

  exportProfileJson() {
    return JSON.stringify(
      {
        format: "clippa-v2-keymap",
        version: 1,
        profile: this.profile,
        bindings: this.getActiveBindingsMap(),
      },
      null,
      2
    );
  }

  importProfileJson(rawJson) {
    const parsed = typeof rawJson === "string" ? JSON.parse(rawJson) : rawJson;
    if (!parsed || typeof parsed !== "object" || !parsed.bindings) {
      throw new Error("Invalid keymap JSON: missing 'bindings' object.");
    }
    this.customBindings = cloneBindings({ ...VEGAS_FAMILIAR_BINDINGS, ...parsed.bindings });
    this.profile = "custom";
    this._notify();
    return this.detectConflicts();
  }

  openEditor(opts = {}) {
    return openKeymapEditor(this, opts);
  }
}

/* --------------------------------------------------------------------------
   Scoped Styles for Keymap Editor (uses existing Clippa studio CSS tokens)
   -------------------------------------------------------------------------- */
let keymapStylesInjected = false;
function ensureKeymapStyles() {
  if (keymapStylesInjected || typeof document === "undefined") return;
  if (document.getElementById("clippa-keymap-styles")) {
    keymapStylesInjected = true;
    return;
  }
  const style = document.createElement("style");
  style.id = "clippa-keymap-styles";
  style.textContent = `
dialog.km-dialog {
  width: min(820px, 94vw);
  max-height: 86vh;
}
.km-dialog .dlg-body {
  max-height: 68vh;
  gap: 10px;
}
.km-top-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.km-profile-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.km-profile-desc {
  font-size: 12.5px;
  color: var(--text-dim);
  line-height: 1.4;
}
.km-search-wrap {
  position: relative;
  flex: 1 1 220px;
  display: flex;
  align-items: center;
}
.km-search-icon {
  position: absolute;
  left: 9px;
  color: var(--text-dim);
  pointer-events: none;
  display: inline-flex;
}
.km-search-input {
  width: 100%;
  height: 32px;
  padding: 0 10px 0 30px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-well);
  color: var(--text);
  font-size: 13px;
}
.km-search-input:focus {
  border-color: var(--border-focus);
  outline: none;
}
.km-cats {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}
.km-table-wrap {
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-panel);
  overflow-y: auto;
  max-height: 340px;
}
.km-row {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(170px, 0.9fr) auto;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border);
  font-size: 13px;
}
.km-row:last-child {
  border-bottom: none;
}
.km-row:hover {
  background: var(--bg-elevated);
}
.km-row.conflict {
  background: var(--accent-soft);
}
.km-act-name {
  font-weight: 600;
  color: var(--text);
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.km-act-desc {
  font-size: 12px;
  color: var(--text-dim);
  margin-top: 2px;
}
.km-ctx-tag {
  font-size: 12px;
  font-weight: 500;
  padding: 2px 7px;
  border-radius: 4px;
  border: 1px solid var(--border);
  background: var(--bg-control);
  color: var(--text-sec);
}
.km-conflict-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border: 1px solid var(--accent);
  border-radius: var(--radius-sm);
  background: var(--accent-soft);
  color: var(--text);
  font-size: 12.5px;
}
.km-keys-cell {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}
.km-key-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 26px;
  padding: 2px 8px;
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  background: var(--bg-control);
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 12px;
  cursor: pointer;
}
.km-key-btn:hover {
  border-color: var(--border-focus);
  background: var(--bg-control-hover);
}
.km-key-btn.recording {
  border-color: var(--border-focus);
  background: var(--brand-soft);
  color: var(--text);
  font-weight: 600;
}
.km-key-btn.unbound {
  color: var(--text-dim);
  border-style: dashed;
}
.km-gestures-details {
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-elevated);
}
.km-gestures-details > summary {
  padding: 8px 12px;
  cursor: pointer;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-sec);
}
.km-gesture-row {
  display: grid;
  grid-template-columns: 230px 1fr;
  gap: 10px;
  padding: 6px 12px;
  border-top: 1px solid var(--border);
  font-size: 12.5px;
}
.km-gesture-key {
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--text);
}
.km-gesture-desc {
  color: var(--text-sec);
}
`;
  document.head.appendChild(style);
  keymapStylesInjected = true;
}

/**
 * Open the searchable, accessible Windows-First Keymap Editor modal.
 */
export function openKeymapEditor(manager, opts = {}) {
  if (typeof document === "undefined" || !manager) return null;
  ensureKeymapStyles();

  let dlg = document.getElementById("dlg-keymap-editor");
  if (dlg) dlg.remove();

  dlg = document.createElement("dialog");
  dlg.id = "dlg-keymap-editor";
  dlg.className = "studio-dialog km-dialog";
  dlg.setAttribute("aria-label", "Keyboard Shortcuts Editor");

  let searchQuery = "";
  let activeCategory = "All";
  let conflictsOnly = false;
  let recordingActionId = null;

  const categories = ["All", ...new Set(ACTION_CATALOG.map((a) => a.category))];

  dlg.innerHTML = `
    <div class="dlg-header">
      <span class="dlg-title" style="display:inline-flex;align-items:center;gap:8px">${SVG_KEYBOARD}<span>Keyboard Shortcuts</span></span>
      <button class="btn ghost icon-only" data-km-close aria-label="Close shortcuts editor" data-tip="Close|Esc|Close Keyboard Shortcuts Editor">${SVG_CLOSE}</button>
    </div>
    <div class="dlg-body">
      <div class="km-top-row">
        <div class="km-profile-bar" role="radiogroup" aria-label="Shortcut profile"></div>
        <span style="flex:1"></span>
        <button class="btn compact" id="km-btn-conflicts" data-tip="Filter Conflicts::Show only actions with colliding bindings in the same context"></button>
        <button class="btn compact" id="km-btn-reset" data-tip="Reset Profile::Restore VEGAS Familiar defaults">${SVG_RESET}<span>Reset</span></button>
      </div>
      <div id="km-profile-desc" class="km-profile-desc"></div>
      <div id="km-conflict-banner" class="km-conflict-banner" hidden></div>
      <div class="km-top-row">
        <div class="km-search-wrap">
          <span class="km-search-icon">${SVG_SEARCH}</span>
          <input id="km-search" class="km-search-input" type="search" placeholder="Search action, description, or shortcut (e.g. ripple, Alt+7, NumPad /)…" aria-label="Search keyboard shortcuts" autocomplete="off" />
        </div>
      </div>
      <div id="km-cats" class="km-cats" role="tablist" aria-label="Shortcut categories"></div>
      <div id="km-list" class="km-table-wrap" role="region" aria-label="Shortcut bindings"></div>
      <details class="km-gestures-details">
        <summary>Windows Pointer &amp; Modifier Gestures (Reference)</summary>
        <div id="km-gestures-body"></div>
      </details>
    </div>
    <div class="dlg-footer">
      <button class="btn compact" id="km-btn-export" data-tip="Export Keymap JSON::Copy active bindings JSON to clipboard">Copy JSON</button>
      <button class="btn compact" id="km-btn-import" data-tip="Import Keymap JSON::Load custom bindings from a JSON string">Import JSON</button>
      <span style="flex:1"></span>
      <span class="panel-meta">Stored locally in user preferences (never in project files)</span>
      <button class="btn primary" data-km-close>Done</button>
    </div>
  `;

  document.body.appendChild(dlg);

  const profileBar = dlg.querySelector(".km-profile-bar");
  const profileDesc = dlg.querySelector("#km-profile-desc");
  const conflictBanner = dlg.querySelector("#km-conflict-banner");
  const btnConflicts = dlg.querySelector("#km-btn-conflicts");
  const searchInp = dlg.querySelector("#km-search");
  const catsWrap = dlg.querySelector("#km-cats");
  const listWrap = dlg.querySelector("#km-list");
  const gesturesBody = dlg.querySelector("#km-gestures-body");

  for (const g of POINTER_GESTURE_REFERENCE) {
    const row = document.createElement("div");
    row.className = "km-gesture-row";
    const k = document.createElement("span");
    k.className = "km-gesture-key";
    k.textContent = g.gesture;
    const d = document.createElement("span");
    d.className = "km-gesture-desc";
    d.textContent = g.action;
    row.append(k, d);
    gesturesBody.appendChild(row);
  }

  const stopRecording = () => {
    recordingActionId = null;
    manager._captureActive = false;
  };

  const render = () => {
    const curProf = manager.getProfile();
    const conflicts = manager.detectConflicts();
    const conflictActionIds = new Set(conflicts.flatMap((c) => c.actionIds));

    // Profile selector buttons
    profileBar.innerHTML = "";
    for (const prof of Object.values(KEYMAP_PROFILES)) {
      const b = document.createElement("button");
      b.className = "btn compact" + (prof.id === curProf ? " active" : "");
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", prof.id === curProf ? "true" : "false");
      b.setAttribute("data-tip", `${prof.name}::${prof.description}`);
      b.textContent = prof.name;
      b.addEventListener("click", () => {
        stopRecording();
        manager.setProfile(prof.id);
        render();
      });
      profileBar.appendChild(b);
    }

    profileDesc.textContent = manager.getProfileMeta().description;

    btnConflicts.textContent =
      conflicts.length > 0 ? `Conflicts (${conflicts.length})` : "No Conflicts";
    btnConflicts.className =
      "btn compact" + (conflictsOnly ? " active" : "") + (conflicts.length > 0 ? " danger" : "");
    btnConflicts.disabled = conflicts.length === 0 && !conflictsOnly;

    if (conflicts.length > 0) {
      conflictBanner.hidden = false;
      const summary = conflicts
        .slice(0, 3)
        .map((c) => `${c.displayCombo} (${c.actionIds.length} actions)`)
        .join(" · ");
      conflictBanner.innerHTML = `${SVG_WARN}<span><strong>${conflicts.length} shortcut conflict${conflicts.length > 1 ? "s" : ""}:</strong> ${summary}${conflicts.length > 3 ? "…" : ""}</span>`;
    } else {
      conflictBanner.hidden = true;
    }

    // Category tabs
    catsWrap.innerHTML = "";
    for (const cat of categories) {
      const b = document.createElement("button");
      b.className = "btn compact" + (cat === activeCategory ? " active" : "");
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", cat === activeCategory ? "true" : "false");
      b.textContent = cat;
      b.addEventListener("click", () => {
        activeCategory = cat;
        render();
      });
      catsWrap.appendChild(b);
    }

    // Filter rows
    const q = searchQuery.trim().toLowerCase();
    const filtered = ACTION_CATALOG.filter((act) => {
      if (activeCategory !== "All" && act.category !== activeCategory) return false;
      if (conflictsOnly && !conflictActionIds.has(act.id)) return false;
      if (!q) return true;
      const binds = manager.getBindings(act.id).map(formatCombo).join(" ").toLowerCase();
      return (
        act.label.toLowerCase().includes(q) ||
        act.description.toLowerCase().includes(q) ||
        act.category.toLowerCase().includes(q) ||
        act.id.toLowerCase().includes(q) ||
        binds.includes(q)
      );
    });

    listWrap.innerHTML = "";
    if (filtered.length === 0) {
      const empty = document.createElement("div");
      empty.style.padding = "18px 14px";
      empty.style.color = "var(--text-dim)";
      empty.style.fontSize = "13px";
      empty.textContent = "No shortcuts match your filter.";
      listWrap.appendChild(empty);
      return;
    }

    for (const act of filtered) {
      const binds = manager.getBindings(act.id);
      const isConflict = conflictActionIds.has(act.id);
      const isRec = recordingActionId === act.id;

      const row = document.createElement("div");
      row.className = "km-row" + (isConflict ? " conflict" : "");

      const info = document.createElement("div");
      const nameWrap = document.createElement("div");
      nameWrap.className = "km-act-name";
      const nameSpan = document.createElement("span");
      nameSpan.textContent = act.label;
      nameWrap.appendChild(nameSpan);
      if (act.context !== "timeline" && act.context !== "global") {
        const ctxTag = document.createElement("span");
        ctxTag.className = "km-ctx-tag";
        ctxTag.textContent = act.context === "source_monitor" ? "Source" : "Multicam";
        nameWrap.appendChild(ctxTag);
      }
      const desc = document.createElement("div");
      desc.className = "km-act-desc";
      desc.textContent = act.description;
      info.append(nameWrap, desc);

      const keysCell = document.createElement("div");
      keysCell.className = "km-keys-cell";

      const keyBtn = document.createElement("button");
      keyBtn.className =
        "km-key-btn" + (isRec ? " recording" : binds.length === 0 ? " unbound" : "");
      keyBtn.setAttribute(
        "data-tip",
        isRec
          ? "Recording Shortcut::Press your desired Windows key combo (Esc to cancel, Backspace to clear)"
          : `Rebind ${act.label}::Click then press a new key combination (auto-switches to Custom profile)`
      );
      if (isRec) {
        keyBtn.textContent = "Press keys… (Esc cancel)";
      } else if (binds.length > 0) {
        keyBtn.textContent = binds.map(formatCombo).join(" / ");
      } else {
        keyBtn.textContent = "Unbound — Click to bind";
      }
      keyBtn.addEventListener("click", () => {
        if (recordingActionId === act.id) {
          stopRecording();
        } else {
          recordingActionId = act.id;
          manager._captureActive = true;
        }
        render();
      });
      keysCell.appendChild(keyBtn);

      const actionsCell = document.createElement("div");
      actionsCell.style.display = "flex";
      actionsCell.style.gap = "4px";
      if (binds.length > 0) {
        const clearBtn = document.createElement("button");
        clearBtn.className = "btn compact ghost";
        clearBtn.textContent = "Clear";
        clearBtn.setAttribute("data-tip", `Unbind ${act.label}::Remove all keyboard bindings for this action`);
        clearBtn.addEventListener("click", () => {
          stopRecording();
          manager.setBinding(act.id, []);
          render();
        });
        actionsCell.appendChild(clearBtn);
      }
      const rstBtn = document.createElement("button");
      rstBtn.className = "btn compact ghost icon-only";
      rstBtn.innerHTML = SVG_RESET;
      rstBtn.setAttribute("aria-label", `Reset ${act.label}`);
      rstBtn.setAttribute("data-tip", `Reset ${act.label}::Restore VEGAS Familiar default binding`);
      rstBtn.addEventListener("click", () => {
        stopRecording();
        manager.resetAction(act.id, "vegas_familiar");
        render();
      });
      actionsCell.appendChild(rstBtn);

      row.append(info, keysCell, actionsCell);
      listWrap.appendChild(row);
    }
  };

  const onCaptureKeydown = (ev) => {
    if (!recordingActionId) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (ev.code === "Escape") {
      stopRecording();
      render();
      return;
    }
    const combo = eventToCombo(ev);
    if (!combo) return; // modifier-only press
    if (combo === "Backspace" && !ev.ctrlKey && !ev.altKey && !ev.shiftKey) {
      manager.setBinding(recordingActionId, []);
    } else {
      manager.setBinding(recordingActionId, [combo]);
    }
    stopRecording();
    render();
  };

  window.addEventListener("keydown", onCaptureKeydown, true);

  dlg.querySelectorAll("[data-km-close]").forEach((b) =>
    b.addEventListener("click", () => dlg.close())
  );
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg) dlg.close();
  });
  dlg.addEventListener("close", () => {
    stopRecording();
    window.removeEventListener("keydown", onCaptureKeydown, true);
    if (typeof opts.onClose === "function") opts.onClose();
  });

  btnConflicts.addEventListener("click", () => {
    conflictsOnly = !conflictsOnly;
    render();
  });
  dlg.querySelector("#km-btn-reset").addEventListener("click", () => {
    stopRecording();
    manager.resetAllToProfile("vegas_familiar");
    conflictsOnly = false;
    render();
  });
  searchInp.addEventListener("input", () => {
    searchQuery = searchInp.value;
    render();
  });
  dlg.querySelector("#km-btn-export").addEventListener("click", async () => {
    const json = manager.exportProfileJson();
    try {
      await navigator.clipboard.writeText(json);
      if (typeof opts.onStatus === "function") opts.onStatus("Keymap JSON copied to clipboard", "ok");
    } catch {
      window.prompt("Copy your Clippa keymap JSON:", json);
    }
  });
  dlg.querySelector("#km-btn-import").addEventListener("click", () => {
    const raw = window.prompt("Paste exported Clippa keymap JSON:");
    if (!raw) return;
    try {
      const conflicts = manager.importProfileJson(raw);
      render();
      if (typeof opts.onStatus === "function") {
        opts.onStatus(
          conflicts.length > 0
            ? `Imported keymap with ${conflicts.length} conflict(s)`
            : "Imported custom keymap",
          conflicts.length > 0 ? "info" : "ok"
        );
      }
    } catch (err) {
      if (typeof opts.onStatus === "function") opts.onStatus(`Import failed: ${err.message}`, "err");
    }
  });

  render();
  dlg.showModal();
  searchInp.focus();
  return dlg;
}
