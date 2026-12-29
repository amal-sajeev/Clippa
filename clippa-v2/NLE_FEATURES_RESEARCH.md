# ClippaClippa v2: Windows-First NLE Review, Research Compendium, and Implementation Roadmap

**Scope:** `clippa-v2/` only  
**Repository:** `amal-sajeev/Clippa`, branch `master`  
**Source snapshot:** recursive tree SHA `61e27ff4f9ebeeaa0e3c0005335531c05a642f06`  
**Research references:** official VEGAS Pro 23 Help and current Final Cut Pro release notes/User Guide (up to 13.0.1, released 14 December 2026)

---

## Executive assessment

ClippaClippa v2 has a useful foundation for a creator-focused NLE: a multi-track event model, a draggable timeline, snapping, trim and fade handles, windowed waveforms, markers and loop ranges, a caption system, Track Motion, basic compositing, an undo history, and a native FFmpeg export path.

Kiara's compendium identifies many of the right capabilities. Its implementation-status claims are too optimistic, however. Several items are labelled as ready or close to ready because a similarly named field exists in `model.blood`. A model field does not prove that the feature has a working UI gesture, preview implementation, and export implementation.

The two highest-priority gaps are architectural:

1. **Timeline preview and render do not currently share one full composition path.** `preview.js` loads the first video asset into one HTML `<video>` element. It applies the first active video clip's transform and draws caption overlays. The export compositor in `compositor.blood` evaluates timeline clips and draws video and overlay layers through the native renderer. Per-clip source offsets and speed are used in export, while the HTML preview seeks by project time and uses a global playback rate. Multi-layer preview can therefore diverge from the exported result.
2. **The export audio path is not a multi-track timeline mixer.** `server.blood` passes `project.video_path` to the native exporter as its single audio source. The native FFmpeg command maps that one audio stream. It does not mix audio-kind timeline clips, track gain, clip gain, pan automation, or sidechain ducking. The Inspector exposes some audio-track fields, but those controls are not proof of an actual mix engine.

These gaps should be fixed before building sophisticated speed ramps, transitions, audio FX, or proxy workflows. They affect the trustworthiness of every edit made in the application.

**Recommended direction:** preserve VEGAS-style direct manipulation as Clippa's default editing language, borrow Final Cut's source-browser, range, skimming, connected-clip, and retiming concepts, and make the shortcuts configurable. The Windows app should use a deliberately designed Windows keymap rather than copying macOS key combinations literally.

---

## 1. Review method and status definitions

This is a static source review of files under `clippa-v2/`, including the Blood project model, editorial operations, compositor, server routes, frontend timeline, preview, Inspector, and native C++ audio/export code. I did not change the repository or run the Windows build/test scripts. Runtime behaviour, performance claims, and preview/export parity should still be tested in the application.

Status labels used below:

- **Implemented:** the user-facing interaction and the relevant data/render behaviour are both present in the code reviewed.
- **Partial:** one layer exists, or the feature works only for a narrow case. This includes model-only fields, UI-only switches, render-only behaviour, and mismatched preview/export paths.
- **Missing:** no meaningful implementation was found in the reviewed `clippa-v2` source.
- **Needs runtime verification:** source code indicates an implementation, but it should be exercised in a built application before being treated as release-ready.

A claim is only considered fully implemented when the feature has a coherent path through interaction, persisted data, live preview, and export where applicable.

---

## 2. What ClippaClippa v2 already has

| Area | Current state | Evidence in `clippa-v2/` | Assessment |
|---|---|---|---|
| Multi-track project model | Tracks, media assets, captions, clips, markers, style presets, and audio master settings | `model.blood` | Implemented as a data model. The actual audio mix remains incomplete. |
| Timeline event movement | Drag-to-move, cross-track drop for compatible track kinds, magnetic snapping | `web/js/timeline.js`, `editorial.blood` | Implemented. Cross-track drop checks that the target track kind matches. |
| Trim | Left and right trim handles; left trim advances a clip's `source_in_ms` using `speed_rate` | `web/js/timeline.js`, `editorial.blood` | Implemented as edge trimming. It is not a complete slip, slide, or roll toolset. |
| Fade handles | Dedicated corner dots adjust fade-in and fade-out durations | `web/js/timeline.js` | Implemented as a duration gesture. The compositor applies linear opacity fades. There is no fade-curve picker. |
| Split | `S` splits the selected event or an event on the active track at the playhead | `app.js`, `server.blood`, `editorial.blood` | Implemented. |
| Snapping | F8 toggle, snapping to playhead, markers, project boundaries, and other event edges | `timeline.js`, `editorial.blood`, `app.js` | Implemented. No frame-quantize mode was found. |
| Waveforms | On-demand waveform windows from the native FFmpeg extractor | `timeline.js`, `server.blood`, `native/clippa_native.cpp` | Implemented. This is a real foundation for audio editing and VOD review. |
| Loop range and range render | I/O set loop boundaries, Q toggles loop, render dialog can render that one selected range | `app.js`, `server.blood`, `model.blood` | Implemented for one in/out pair. Named regions and batch rendering are missing. |
| Markers | `M` creates a timeline marker | `app.js`, `model.blood` | Implemented. Named regions are missing. |
| Caption editing | Add, split, merge, duplicate, chain, delete, assign speaker, speech snap, and Whisper transcription | `editorial.blood`, `server.blood`, `inspector.js`, `app.js` | Implemented. This is a notable Clippa-specific strength. |
| Track Motion | Keyframe model, interpolation, 2D transform controls, preview evaluation, native render support | `model.blood`, `motion.js`, `compositor.blood`, `native/clippa_native.cpp` | Implemented in the source. Needs runtime parity testing. |
| Basic video compositing | Video and overlay layers, PiP layouts, crop, transform, opacity, blend modes, chroma key, basic color adjustments, pixelation, vignette, shake | `model.blood`, `compositor.blood`, native renderer, `inspector.js` | Partial to implemented on export. The live preview is not the same multi-layer compositor. |
| Basic audio controls | Master volume in preview, high-pass setting, compressor/limiter toggle, loudness normalization toggle, VU meters, per-track gain and auto-duck controls | `inspector.js`, `model.blood`, `preview.js`, native exporter | Partial. The track mixer controls are not wired into a multi-track export mix. |
| Project Undo/Redo | Snapshot history with up to 200 steps | `history.blood`, `server.blood` | Implemented in source. |
| Autosave | Saves a dirty project every 60 seconds if it already has a saved project path | `main.blood` | Partial. It overwrites the saved project file; no crash-recovery snapshot rotation was found. |
| Large-file media access | Native HTTP byte-range serving and windowed waveform extraction | `README.md`, `native/clippa_http.cpp`, `native/clippa_native.cpp` | Implemented in source. The documented performance figures still need repeatable benchmark tests. |
| Export | Native FFmpeg video render from compositor-produced RGBA frames; export range, codec, size, FPS, alpha options | `server.blood`, `compositor.blood`, `native/clippa_native.cpp` | Implemented for the current video compositor and one base audio source. Not a complete multi-track NLE export pipeline. |

### Important implementation details

**Timeline interaction:** `timeline.js` has five pointer modes: `move`, `trim-l`, `trim-r`, `fade-in`, and `fade-out`. This is the concrete gesture set today. It does not have a Ctrl-drag retime mode, top-edge gain/opacity mode, range tool, or multi-event drag selection.

**Constant speed metadata:** `TimelineClip.speed_rate` is used by `compositor.blood` to calculate `source_time_ms`, and by some split/trim operations to maintain source offsets. This is a constant per-clip rate. It is not a variable-speed envelope or speed-ramp implementation.

**Pitch preservation:** `preserve_pitch` exists in the model, but the inspected native audio setter explicitly ignores its `preserve_pitch` argument. The HTML preview uses a global `video.playbackRate`. Do not describe pitch preservation as implemented.

**Audio mixer metadata:** `Track` contains `gain_db`, `auto_duck`, and `duck_amount_db`, and the Inspector exposes controls for gain and auto-duck. The export route nevertheless passes one source path, `project.video_path`, to FFmpeg. The native export command does not assemble the imported audio clips into a timeline mix.

**Fades and transitions:** the timeline's fade dots write `fade_in_ms` and `fade_out_ms`. The visual compositor applies linear opacity ramps. A clip's transition fields can request limited behaviours such as crossfade-like opacity fades and whip zoom. There is no automatic overlap detection that creates paired incoming/outgoing video and audio crossfades, and no general transition library.

**Autosave:** `main.blood` writes every 60 seconds only when the project is dirty and `project_path` exists. A new unsaved project does not get an automatic recovery file. The write is to the current project path, not to a versioned recovery snapshot.

---

## 3. P0 architecture work: make the editor truthful

These should be treated as foundational engineering priorities. They will unlock the later features and prevent users from making edits that look correct in the preview but render differently.

### 3.1 One timeline evaluator for preview and export

**Problem:** the HTML preview and native export currently calculate the displayed frame through different paths. The preview loads one video asset and seeks by global timeline time. The exporter decodes the asset referenced by each active timeline clip using its source-time calculation.

**Recommendation:** define a shared, deterministic timeline evaluation contract. At a given project time, it should return the active layer stack, each clip's source timestamp, crop, transform, opacity, compositing mode, FX chain, and z-order. Both preview and export should consume the same evaluated result.

Suggested internal interface:

```text
evaluate_project_frame(project, project_time_ms, output_profile)
  -> ordered video layers
  -> active adjustment layers
  -> caption and graphic layers
  -> audio clip instances
```

The preview renderer may use a GPU-friendly implementation and export may use Direct2D, but the transform and timing calculations must be shared. A parity test should render the same frame through both routes and compare output within a defined tolerance.

**Acceptance tests:**

- Two overlapping video clips show the same composite in preview and export.
- A PiP overlay, image overlay, chroma key, opacity fade, and Track Motion keyframe match between preview and export.
- Moving the playhead across a cut shows the correct source frame, not the same global timestamp from the first imported video.
- Scrubbing, seeking, and export all use the same frame-rate and source-time rules.

### 3.2 Build the real audio timeline mixer

**Problem:** the project model can represent audio tracks and audio clips, but the render path maps only the base project's video audio. Per-track gain and auto-duck are not part of a mix graph.

**Recommendation:** make audio clips first-class render instances. Each one needs source media, source in-point, timeline start/end, playback rate, channel mapping, gain, pan, fades, automation, and FX. The mix graph should route clip instances into track buses and the master bus.

A first viable audio graph should support:

- Multiple simultaneous audio assets, including embedded video audio, music, voice, and sound effects.
- Per-clip and per-track gain.
- Clip fades and volume automation.
- Pan and mono/stereo channel mapping.
- Track mute, solo, and bus routing.
- The same audio graph in live preview and final export.

**Acceptance tests:**

- A music clip and two SFX clips play at their timeline positions and are audible in the render.
- Muting or soloing a track changes preview and export identically.
- A clip gain change and a track gain change are audible in both routes.
- A timeline audio clip can be moved independently of the source video's embedded audio.

### 3.3 Separate source time, timeline time, and clip duration

The existing `source_in_ms`, `start_ms`, `end_ms`, and `speed_rate` fields are a useful first step. Variable retiming needs an explicit mapping from clip-local timeline time to source time. Do not overload `end_ms` with source duration or silently change the meaning of an existing field.

Suggested conceptual model:

```text
TimelineClip
  timeline_start_ms
  timeline_duration_ms
  source_in_ms
  source_out_ms
  time_map: constant_rate | speed_segments | velocity_curve
```

For a constant rate, source time can be calculated directly. For a changing rate, source time must be the integral of the speed function over clip-local timeline time. This is essential for smooth ramps and reverse playback. Define how the map behaves at source boundaries before exposing reverse and freeze-frame controls.

### 3.4 Make edits transactional and frame-aware

Every gesture should commit as one undo step. Pointer-move updates can be transient; pointer-up should commit the resulting operation once. Add a project-frame quantization helper for video edit points, with an explicit audio subframe mode so dialogue and SFX can still be aligned more precisely than the video frame grid.

Add invariant tests for:

- No negative source timestamps unless a defined reverse map requires them.
- No zero or negative timeline durations.
- No accidental gaps or overlaps introduced by ripple edits.
- Group and attachment relationships remain valid after cut, delete, duplicate, and ripple.
- Undo and redo restore both timeline state and relationship metadata.

---

## 4. Improved feature compendium

Priorities assume the preview and audio foundations above are addressed first. P0 means high editing-speed value and should be delivered early. P1 adds more advanced editorial control. P2 is a specialist or polish feature.

### A. Direct timeline manipulation and clip handles

| Priority | Feature | Desired interaction | Current Clippa status | Implementation guidance |
|---|---|---|---|---|
| P0 | Multi-select and marquee selection | Ctrl-click toggles events; Shift-click selects a contiguous range; drag on empty lane space draws a marquee. Move, delete, nudge, or apply attributes to the selected set. | **Missing.** App state stores one selected caption ID and one selected clip ID. | Add a selection set in `app.js`; define keyboard focus and selection rules; make every operation accept a list of event IDs. Add undoable batch operations. |
| P0 | Ctrl-drag time stretch | Hold Ctrl and drag a clip edge. Inward shortens duration and increases speed; outward lengthens duration and slows playback. Show the speed rate live on the clip. | **Partial foundation.** `speed_rate` is in the model and used by export; no gesture is wired and preview does not map source time per clip. | Implement only after preview/export share the same source-time evaluator. Keep the original clip duration and source range semantics explicit. Use a modifier cursor and tooltip. |
| P0 | Automatic crossfade on overlap | When enabled, dragging one event over another event on the same track creates a transition over the overlap. Right-click the overlap to choose fade curve or transition. | **Missing as an automatic feature.** Fade fields exist; no overlap detector or paired transition editor exists. | Add a preference and explicit overlap interval. For audio use equal-power crossfade curves; for video use complementary opacity or a selected transition. Do not silently create a transition when the mode is off. |
| P0 | Corner fade handles with curve types | Keep the existing fade dots, add a curve picker and duration tooltip. Offer Linear, Fast, Slow, Smooth, and Sharp. | **Partial.** Fade duration gesture exists; compositor uses linear opacity. | Store the curve type per fade. Apply the same curve evaluator to preview and export. VEGAS supports right-click fade-curve selection. |
| P0 | Top-edge gain and opacity handles | Drag the upper envelope line on an audio event to set dB; drag video opacity line to set percentage. Hold Ctrl for fine adjustment. | **Partial.** Inspector has clip opacity and track gain controls. No top-edge gesture; track gain is not in export mix. | Add separate event gain/opacity handles and numeric HUD. Keep static trim separate from automation values. |
| P0 | Top-and-tail trim to playhead | Put the playhead or skimmer over a clip and use one command to trim its start or end to that point. Provide a ripple option. | **Missing.** | Implement `trim_start_to_playhead` and `trim_end_to_playhead` as editorial transactions. Respect linked audio, groups, and selected clip context. VEGAS already uses Alt+[ and Alt+] on Windows, so Clippa can adopt the native VEGAS bindings directly. |
| P1 | True slip edit | Drag the clip body with a modifier to change the source media inside fixed timeline boundaries. The clip stays in the same timeline position and retains its duration. | **Missing.** Current left trim advances source-in while changing the event's start. | Implement source-window movement independently of the timeline boundaries. Display source-frame preview while dragging. |
| P1 | Roll edit | Drag a shared cut between two adjacent clips. The outgoing clip gets shorter as the incoming clip gets longer, or vice versa; the overall sequence duration stays constant. | **Missing.** | Implement as a paired edit with source-headroom validation on both events. Show both sides of the edit in a split viewer. |
| P1 | Slide edit | Move a selected clip in time while trimming its immediate neighbours to preserve the total sequence duration. | **Missing.** | Treat as a three-event transaction. Require valid source handles on both neighbours. |
| P0 | Disable event | Press a shortcut or use a context-menu command to bypass one clip without deleting it. The event remains on the timeline and is visibly dimmed. | **Missing.** Track mute/visibility exists, not per-event disabled state. | Add event-level `enabled`/`bypassed` for media and FX. Clarify difference between disable, mute, and track visibility. |
| P1 | Clip switches | Per-clip Reverse, Freeze Frame, Loop on Extend, and Resample mode. | **Missing or partial.** Constant speed metadata exists; no complete switch set. | Add each switch only when the decoder, preview, and render paths support it. Keep frame interpolation selectable: off, frame blend, optical flow. |
| P1 | Copy / selective paste attributes | Copy one clip's visual, audio, motion, speed, crop, and effect attributes. Paste all or use a checklist to paste selected categories to many clips. | **Missing.** | Create typed attribute bundles and batch apply them to multi-selection. Include a preview of which categories will change. VEGAS supports selective event-attribute pasting. |

**Design detail: fade and crossfade behaviour**

Do not treat a single fade-in as a crossfade. A crossfade requires both outgoing and incoming events to be evaluated over the same overlap window. For audio, linear amplitude fades can create a perceived dip; use an equal-power pair as the default, with a linear option. For video, make the overlap and transition progress explicit. Allow the user to turn automatic crossfades off for hard cuts and intentional overlaps.

### B. Speed control and retiming

| Priority | Feature | Desired interaction | Current Clippa status | Implementation guidance |
|---|---|---|---|---|
| P0 | Constant time stretch | Ctrl-drag either clip edge to set a constant rate; show `0.75×`, `1.25×`, `2.00×` while dragging. | **Partial.** Constant rate export mapping exists, but no gesture and no equivalent preview path. | Start with positive constant rates. Define whether the user changes event duration or changes source-time sampling while the event keeps its duration. VEGAS edge-drag is the former. |
| P0 | Inline retime editor | Toggle a compact bar on the clip with the current rate and editable speed segments. | **Missing.** | FCP's Retime Editor is a useful visual interaction model. Put the retime toggle directly on the selected clip and in the command palette; do not take `Ctrl+R` without considering that VEGAS assigns it to Record. |
| P1 | Blade Speed | Split the speed map at the playhead without splitting the underlying event into separate timeline clips. | **Missing.** | Implement a speed-segment boundary in the retime map. A dedicated Blade Speed button in the retime bar is preferable to copying another editor's shortcut, because Shift+B already has a VEGAS preview function. |
| P1 | Speed transition handles | Drag the shaded boundary region between speed segments to set acceleration/deceleration duration. | **Missing.** | Use an ease curve over a transition interval and integrate that curve into the source-time map. Avoid simply lerping source timestamps, which can produce incorrect motion. |
| P1 | Speed presets | 25%, 50%, 100%, 150%, 200%, 400%, Reverse, Freeze, Ramp to 0, Instant Replay. Presets should remain editable. | **Missing.** | Presets should create normal editable speed maps, not destructive pre-rendered assets. |
| P1 | Velocity envelope | Draw a continuous speed curve, including slow, fast, hold, and reverse sections. | **Missing.** | VEGAS uses an event velocity envelope. Define source bounds and freeze behaviour when the curve crosses zero or becomes negative. |
| P1 | Preserve pitch | Choose whether audio pitch remains stable or follows tape-speed changes when retiming audio. | **Missing in effective processing.** Model field exists, but the inspected native setter ignores the flag. | Implement with a real time-stretch algorithm such as a Rubber Band based pipeline where licensed/available, or clearly label a lower-quality fallback. Test speech, music, and short SFX separately. |
| P2 | Slow-motion frame synthesis | Choose Frame Blend or Optical Flow for slowed footage. | **Missing.** | Keep this export-time at first. Warn about artefacts on fast motion, text, fine UI, and gameplay footage. Avoid claiming optical flow can always make low-frame-rate footage smooth. |
| P1 | Hold frame / freeze frame | Create a still segment inside a clip without manually exporting a still image. | **Missing.** | Represent as a zero-rate segment with a defined held source frame. Expose duration on the timeline. |

**Recommended data model:** a speed segment should define a clip-local timeline interval and a rate function. Source time should be computed from the integral of that rate function. This provides consistent source-frame selection for preview, thumbnails, scrubbing, and export. Reverse playback additionally needs source-out bounds and a clear policy when the reverse map reaches the beginning of the source file.

### C. Ripple editing, grouping, and clip relationships

| Priority | Feature | Desired interaction | Current Clippa status | Implementation guidance |
|---|---|---|---|---|
| P0 | Auto Ripple | Toggle automatic ripple after trim, split, delete, move, paste, or duration changes. Scope options: affected tracks; affected tracks plus markers/regions; all tracks plus markers/regions. | **Missing.** | Add an explicit toolbar toggle with a highly visible state. Store the active scope. Every edit operation must report its timeline delta and affected range. |
| P0 | Post-edit Ripple | After an edit, press a single command to close the gap caused by that edit. Offer the same three scopes. | **Missing.** | VEGAS uses F for affected tracks, Ctrl+F for affected tracks plus bus tracks/markers/regions, and Ctrl+Shift+F for all tracks/markers/regions. These can be adopted as a Windows-compatible profile. |
| P0 | Groups | Link selected clips, captions, and SFX so moving, trimming, copying, or deleting one applies to the group. Temporarily ignore group behaviour without destroying the group. | **Missing.** | Use stable group IDs and transactional operations. Support ungrouping and removing one member. Do not make every overlay permanently follow its original video clip. |
| P0 | Connected / anchored clips | Attach caption, overlay, or SFX to a specific clip at a relative time offset. When the anchor moves or ripples, its connected items follow. | **Missing.** | Model this separately from generic groups. An attached caption may need to preserve its position relative to the clip while still being independently style-editable. FCP's connected clips provide a good reference. |
| P1 | Link / unlink audio and video | Treat embedded audio and video as linked by default, but allow independent timing for J-cuts and L-cuts. | **Missing.** | Make audio components separately visible and trim-able. The source clip should retain a relationship to its audio component unless explicitly detached. |
| P1 | Lock envelopes to events | When a clip moves, its automation points should move with it. Allow track automation to remain fixed when appropriate. | **Missing.** | VEGAS has a dedicated Lock Envelopes to Events control. Distinguish event automation from track automation in the data model. |
| P1 | Frame quantization | Toggle frame quantization for video cuts, trims, and movement. Preserve finer audio edit resolution. | **Missing.** | Use project FPS for video event edges. Do not round all audio events to the video frame grid. VEGAS exposes Quantize to Frames as a separate control. |

**Important distinction:** FCP connected clips and VEGAS event groups solve related problems through different relationships. Clippa should implement both: groups for user-selected objects that move together, and attachments for objects that belong to a particular source clip or storyline item.

### D. Long-form VOD review and highlight extraction

This should be one of Clippa's signature workflows. The native range streaming and windowed waveform code give the project a credible base for fast review of large source files.

| Priority | Feature | Desired interaction | Current Clippa status | Implementation guidance |
|---|---|---|---|---|
| P0 | Source / Trimmer monitor | Preview a source asset independently of the timeline. Scrub it, set I/O, play at variable speed, and add a selected range to the project. | **Missing.** Media Bin exists, but there is no source-monitor workflow. | Add a source viewer that shares the same decoder/cache as the timeline. Do not repurpose the project playhead for source review. |
| P0 | Favorite and reject ranges | Mark moments in the source as Favorite, Reject, or To Review. Add an optional label/note. | **Missing.** | Store source-relative ranges on the MediaAsset, not only project-relative timeline times. |
| P0 | Append, insert, and connect source selections | Append a selected range to the end; insert at the playhead and ripple following material; connect as an overlay or audio item. | **Missing.** | FCP's append/insert/connect workflows are useful models. Keep the commands visually distinct because they have different ripple effects. |
| P0 | Audio and video skimming | Hover over the timeline or source filmstrip to preview frames without moving the parked playhead. Add a separate audio-skimming toggle. | **Missing.** | Use a separate skimmer cursor and throttle seeks. Start with a visible toggle. Do not reassign Clippa's S Split key to skimming. |
| P0 | Silence / pause detection | Analyse source audio, preview detected quiet regions, and let the editor select which pauses to remove with ripple. | **Missing.** | Use FFmpeg silence detection or a VAD pass. Expose threshold, minimum duration, pre/post padding, and a review step. Do not auto-delete all quiet regions without a preview. |
| P1 | Transcript-based navigation | Search transcript text, click a word/line to jump to its source time, and mark ranges from transcript results. | **Partial foundation.** Whisper transcription and subtitles exist, but there is no source transcript navigator. | Preserve source timecodes in transcript records and make them searchable independently of final caption timings. |
| P1 | Named regions | Create named, coloured in/out ranges such as `Short 01`, `Reaction`, `Intro`, or `Sponsor`. | **Missing.** Only one loop in/out pair and individual markers exist. | Add a `TimelineRegion` collection. Keep regions separate from the active loop range. |
| P1 | Batch region export | Queue all selected regions and render them one after another with per-region names and export settings. | **Missing.** Export currently runs one range per job and rejects a second concurrent job. | Add a persistent export queue, status, retry, cancel, and collision-safe output naming. |
| P2 | Source comments and review tags | Attach notes or tags to source ranges for later editing. | **Missing.** | Useful for handoff and multi-session editing. Keep lightweight; do not require cloud services. |

**Silence detection defaults to test, not hardcode:** Kiara suggested `-38 dB`, `450 ms`, and `90 ms` padding. Those are reasonable starting values for an initial preset, not universal values. Stream VODs may contain quiet speech, background game audio, room tone, or intentional pauses. Make the controls adjustable and show the detected regions before applying edits.

### E. Audio editing and sound design

Audio deserves a real timeline mixer before a large collection of effects. At present, the Inspector's audio panel is ahead of the export engine.

#### E1. Audio clip and mixer essentials

| Priority | Feature | Desired interaction | Current Clippa status | Implementation guidance |
|---|---|---|---|---|
| P0 | Multi-track audio playback and export | Mix embedded source audio, imported music, voice tracks, and SFX according to timeline positions and track states. | **Missing in export.** The exporter maps only the main project audio source. | Build a shared preview/export audio graph. This is the single most important audio feature. |
| P0 | Event gain line | Drag the audio event's top envelope line to set event gain in dB. Ctrl-drag or right mouse modifier makes fine adjustments. | **Missing as timeline interaction.** Track gain slider exists. | Use an event trim gain separate from its volume automation. Show dB in a floating HUD. |
| P0 | Volume envelope | Double-click to add envelope points; drag points and segments. Provide quick range ducking. | **Missing.** No volume keyframe list in `TimelineClip`. | Add an event-local automation curve and a track-level automation curve. Use cubic or selectable interpolation with constant/linear segments. |
| P0 | Stereo pan envelope | Draw left/right pan automation on an audio event or track. | **Missing.** | Add a pan curve and channel configuration. Support stereo pan first; surround panning can wait. |
| P0 | Range-based audio ducking | Select a range on the music bed and drag gain down. Clippa creates a smooth fade-down, hold, and fade-up envelope automatically. | **Missing.** | Implement as an envelope macro built from the range selection tool. Allow editing the generated points. |
| P1 | Parametric EQ | Interactive frequency graph with up to 8 bands, band type, frequency, gain, Q, channel routing, bypass, A/B, and saveable presets. | **Missing.** Current master high-pass is a single setting, not a parametric EQ. | VEGAS Pro 23's Modern Equalizer is a strong reference: eight bands, filter graph, frequency/gain/Q, Left/Right/Mid/Side routing, presets, A/B, and bypass. Start with an event EQ and track EQ. |
| P1 | Quick voice EQ presets | One-click `Voice Clarity`, `De-mud`, `Reduce Harshness`, `Telephone`, `Radio`, `Muffled`, and `Bass Boost`. | **Missing.** | Presets should be simple saved EQ settings, not opaque magic. Let users inspect and adjust the bands. |
| P1 | Voice isolation | Amount slider for attenuating non-speech background content. | **Missing.** | FCP has a Voice Isolation control. Treat this as an opt-in processor with CPU/GPU cost and artefact warnings. Do not promise that it removes every keyboard click or game sound cleanly. |
| P1 | Noise removal and hum removal | Adjustable background noise reduction and 50/60 Hz hum removal. | **Missing.** Current high-pass filter only removes lower frequencies beneath a cutoff. | FCP exposes background noise removal and 50/60 Hz hum removal separately. Keep these as distinct processors. |
| P1 | Noise gate / expander | Threshold, attack, hold, release, and range. | **Missing.** | Use a gate/expander for quiet sections, with a visual threshold preview. It is not a substitute for voice isolation. |
| P1 | Compressor and limiter controls | Threshold, ratio, attack, release, knee, makeup gain, gain-reduction meter, true-peak limiter. | **Partial.** Export uses hardcoded compressor and limiter values; only a simple enable toggle is exposed. | Expose controls and store the settings. Avoid hardcoding the same filter values for every creator's material. |
| P1 | Channel configuration | Mono, stereo, dual mono, left-only, right-only, swap, and component enable/disable. | **Missing.** | Show a waveform per audio component. FCP treats channel configuration and components as first-class inspector concepts. |
| P1 | Loudness and peak tools | Analyse clip peak and integrated loudness; normalise to a chosen target; include a true-peak ceiling. | **Partial.** Project loudness normalization is set to -14 LUFS in the exporter; no per-clip analysis/normalise workflow. | Keep integrated loudness, sample peak, and true peak as separate measurements. Let users select targets rather than assume every delivery uses -14 LUFS. |
| P1 | Reverb, echo, delay, distortion, bitcrusher | Add non-destructive audio FX to an event or track, reorder them, bypass them, and save presets. | **Missing.** | Add after the real audio graph exists. Ensure output limiting is available, but do not automatically squash dynamics after every creative effect. |
| P1 | Audio buses / submixes | Route tracks to `Dialogue`, `Music`, `Game`, `SFX`, and custom buses. Adjust each bus once. | **Missing.** Track `role` exists, but bus routing does not. | Combine VEGAS-style buses with FCP-style roles. Roles classify media; buses route and process signals. They are complementary. |
| P1 | Sidechain auto-ducking | Dialogue bus triggers gain reduction on music/game ambience, with threshold, attack, release, ratio, and amount. | **UI/model scaffold only.** `auto_duck` and `duck_amount_db` exist, but no real sidechain mix was found. | Add only after the audio graph supports a detector feed and gain-control envelope. Include manual ducking as a reliable fallback. |
| P1 | Stem export | Export Dialogue, Music, Game, and SFX as separate WAV files, or as a multitrack audio file. | **Missing.** | Use track roles and bus routing to generate stems. FCP uses roles for timeline lanes and media stem export. |

#### E2. Suggested parametric EQ design

A useful Clippa EQ should be faster to operate than a rack of numeric fields:

- Show a logarithmic frequency graph and a live spectrum analyser that can be disabled to save GPU time.
- Add a band by double-clicking the graph. Drag the node horizontally for frequency and vertically for gain. Use the mouse wheel over the node for Q/bandwidth.
- Offer High Pass, Low Pass, Low Shelf, High Shelf, Bell/Peaking, and Notch filters.
- Provide Left, Right, Mid, Side, and Stereo routing.
- Include per-band enable/bypass, global bypass, A/B comparison, undo, and saveable user presets.
- Provide numeric entry for precise adjustments, plus double-click reset on parameters.

A voice preset might start with a gentle high-pass to remove handling rumble, a modest low-mid reduction to reduce muddiness, and a restrained presence lift. The exact frequencies and gains should be tuned against representative source material and should remain editable.

#### E3. Suggested creator audio workflow

1. Drop the VOD onto the timeline and separate the game/source sound from any external voice/music assets.
2. Use channel configuration to fix left-only or dual-mono recordings.
3. Apply a high-pass and EQ preset to dialogue, then adjust by ear.
4. Add moderate compression and a true-peak limiter for inconsistent voice levels.
5. Put BGM and ambience on their own tracks and use ducking or manual range envelopes beneath speech.
6. Put meme SFX on a dedicated track or bus. Use clip gain and local effects for one-off gags.
7. Export the full mix or separate stems.

### F. Compositing, video effects, colour, and animation

| Priority | Feature | Desired interaction | Current Clippa status | Implementation guidance |
|---|---|---|---|---|
| P0 | Copy/selective paste attributes | Apply transform, crop, motion, FX, colour, speed, or audio settings to multiple selected events. | **Missing.** | Use typed categories and multi-select. This is a particularly high-leverage feature for repeated zooms and caption treatments. |
| P1 | Stackable event and track FX chain | Ordered list of effect cards. Drag to reorder, bypass individually, copy/paste chain, and save presets. | **Partial.** Adjustment FX clips exist, but there is no general ordered event FX chain. | Define a typed `FxNode` registry. Keep event FX separate from adjustment layers and track FX. |
| P1 | Before/after FX viewer | Toggle a split divider or hold a key to temporarily view the unprocessed source. | **Missing.** | Render both states from the same frame evaluation. Include a full bypass mode. |
| P1 | Ken Burns on-screen boxes | Drag start and end framing rectangles directly on the preview canvas; swap start/end and choose easing. | **Partial.** `zoom_mode` supports Ken Burns modes in compositor code and a macro exists. The inspector has quick framing and punch-in controls, not the paired start/end rectangle tool. | Expose the existing model capability. Ensure preview and export use the same motion map. |
| P1 | Four-corner perspective pin | Drag the four corners of an image/video overlay to match a screen, sign, or angled surface. | **Missing.** | Requires a projective transform/homography in both preview and export. Add tracking later, not in the first version. |
| P1 | Shape and Bézier masks | Rectangle, ellipse, and pen masks with invert, feather, and apply-to-FX-only options. | **Missing for video-event compositing.** Caption effects exist, but there is no general media-layer mask. | Use a common mask representation and share evaluation between preview and export. |
| P1 | Parent/child tracks | Parent motion, opacity, and FX affect child tracks as a group. | **Missing.** | Useful for title cards and multi-layer meme compositions. Ensure child track order and solo/mute behaviour remain understandable. |
| P1 | Nested / compound timelines | Collapse selected events into a compound event; double-click to edit its internal sequence. | **Missing.** | A compound should render as a nested project graph, not a flattened intermediate by default. Add breadcrumbs and clear nesting navigation. |
| P0/P1 | VEGAS-style transitions & transition library | Overlap two clips to create an automatic crossfade, then drag any transition (`Dissolve`, `Additive Dissolve`, `Dip to Black/White`, `Linear Wipe`, `Clock Wipe`, `Barn Door`, `Iris`, `Push`, `Slide`, `Zoom`, `Flash`, `Whip Blur`, `Glitch`, `Page Peel`) onto an overlap, a straight cut (Cut-to-Overlap conversion), or a clip's fade-in/fade-out corner. See **Section 9L**. | **Partial.** Limited crossfade-like, whip-zoom, dip-black/white, and TV-static behaviours exist in code; no overlap detector, drag-and-drop Transitions browser, Cut-to-Overlap conversion, or transition properties editor exists. | Ship core overlap crossfade + drag-onto-overlap/cut/fade in Phase A alongside fade curves; expand the full preset library, hover-animated previews, and Transition Progress Envelope in Phase D. Evaluate via the shared Phase 0 frame evaluator so preview and export match 1:1. |
| P1 | Colour wheels | Global, Shadows, Midtones, and Highlights wheels with brightness and saturation adjustment. | **Missing.** Current controls are basic saturation, contrast, brightness, tint, and invert. | FCP's four-wheel model is intuitive and is a strong first advanced colour panel. |
| P2 | Colour curves and hue/saturation curves | Add draggable control points to luma/R/G/B curves and selected hue ranges. | **Missing.** | Add scopes and colour-managed processing before presenting these as professional-grade grading tools. |
| P2 | LUT support | Load `.cube` LUTs, set intensity, enable/disable, and save looks as presets. | **Missing.** | Define input colour space and output transform. LUT support without colour-space handling can produce inconsistent output. |
| P2 | Advanced creative effects | Gaussian/radial/motion blur, glow, chromatic aberration, VHS/CRT, fisheye, distortion, and advanced keying. | **Partial.** There are basic chroma key, pixelation, vignette, shake, and caption-only blur/glow effects. | Separate caption FX from media FX. Add GPU/native implementations only when preview/export parity is maintained. |
| P2 | Motion blur and transform polish | Shutter angle, sample count, edge handling, and blur on animated transforms. | **Partial.** Caption directional blur exists; no general media-motion blur control was found. | Tie blur to motion evaluation so it behaves consistently at different FPS values. |

**Track Motion is worth keeping as a Clippa strength.** It is one of the more developed parts of the current v2 code. The 2D canvas, handles, anchors, keyframes, interpolation, shadow/glow, preview evaluation, and native compositing provide a strong base. The next improvements should be copy/paste motion, saved motion recipes, motion blur, and a small number of practical one-click moves. Test frame parity before claiming perfect WYSIWYG behaviour.

### G. Workflow, organization, and reliability

| Priority | Feature | Desired interaction | Current Clippa status | Implementation guidance |
|---|---|---|---|---|
| P0 | Searchable timeline index | Search clips, captions, markers, regions, FX, and audio items; click a result to select and jump to it. | **Partial.** Caption list search exists; no full timeline index was found. | Build one searchable event index over the project model. Include track, type, source asset, and time. |
| P1 | Replace media while keeping edit properties | Replace a missing or low-resolution source asset while keeping timeline position, trims, motion, crop, effects, and timing. | **Missing.** | Reassign `asset_id` without rebuilding the event. Warn if source duration or frame rate is incompatible. |
| P2 | Auditions / alternate takes | Keep alternate clips, SFX, captions, or effect treatments in one event slot and switch the active pick. | **Missing.** | FCP's Auditions are a useful pattern. Use an explicit context action to create an audition, then show the available alternatives in a small chooser. Keep Ctrl+Y reserved for Redo. |
| P1 | Inline keyframe access | Expand a selected clip to reveal opacity, volume, pan, and motion keyframes near the event. | **Partial.** Track Motion has a separate editor; the main timeline does not expose general event automation lanes. | Allow envelope lanes to be expanded independently without forcing every lane to remain visible. |
| P1 | Recovery snapshots | Keep a rolling sequence of autosave snapshots and recover the most recent valid file after a crash. | **Partial.** Current autosave overwrites a saved project every 60 seconds; no rolling snapshots found. | Write atomic temp files, rotate snapshots, keep the last known good project, and expose recovery on startup. |
| P1 | Proxy workflow | Generate low-resolution proxies in the background, toggle proxy/original, and relink reliably. | **Missing.** | Prioritise difficult codecs and long-GOP HEVC/AV1. Keep the original as the source of truth and show proxy status per asset. |
| P1 | Render presets | Save output presets for YouTube, Shorts, alpha captions, audio-only, and custom frame rates. | **Partial.** Export controls and codec choices exist; user-saveable render preset library was not found. | Make presets explicit data objects. Distinguish delivery presets from codec defaults. |
| P1 | Export queue | Queue multiple projects/ranges, show progress per job, and allow cancel/retry. | **Missing.** A second export is rejected while one is active. | Add persistent jobs and one worker at a time initially. Support region batches after named regions exist. |
| P2 | Project notes and edit markers | Add searchable notes to markers and regions, including TODO/approved/rejected states. | **Missing.** Marker labels exist but no review workflow. | Useful when a VOD has many candidate highlights or an edit spans multiple sessions. |

---

## 5. Recommended implementation roadmap

The roadmap is deliberately reordered from Kiara's version. The application needs preview and audio parity before it should advertise sophisticated audio and retime features.

### Phase 0: editorial correctness and render parity

1. Unify timeline evaluation for live preview, thumbnails, scrubbing, and export.
2. Render all active video and overlay layers in the live preview.
3. Implement a real audio clip graph and mix all audio timeline clips in preview and export.
4. Add tests that compare preview and export at selected timestamps.
5. Add atomic save and rolling recovery snapshots.

**Exit condition:** the same timeline produces the same composition and mix in preview and export for overlapping media, transforms, fades, and audio.

### Phase A: VEGAS-style tactile editing

1. Multi-select and marquee selection.
2. Auto Ripple and Post-edit Ripple with explicit scope and visible state.
3. Ctrl-drag constant time stretch, with a rate HUD and source-time preview.
4. Automatic crossfades on same-track overlap, with fade curves, Cut-to-Overlap conversion, and VEGAS-style drag-to-apply transitions onto overlaps, straight cuts, and event fade-in/fade-out corners (see Section 9L).
5. Top-edge gain and opacity envelopes.
6. Top-and-tail trim commands.
7. Grouping, link/unlink, and attached clips.
8. Copy and selective paste attributes.
9. Frame quantization for video edit points.

**Exit condition:** common cuts, trims, fades, overlaps, and caption/SFX sync can be performed without opening the Inspector for every change.

### Phase B: speed ramping and the audio studio

1. Inline retime bar and Blade Speed.
2. Speed transition handles and editable speed presets.
3. Freeze frame and reverse with explicit source-boundary handling.
4. Multi-track audio mix, event gain, volume/pan automation.
5. Parametric EQ, voice cleanup, compressor, gate, limiter, and channel configuration.
6. Bus routing, manual and sidechain ducking, stem export.

**Exit condition:** the user can retime a clip, keep dialogue pitch natural when desired, clean a mic, balance multiple tracks, and export a mix or stems.

### Phase C: VOD triage

1. Source/Trimmer monitor with a separate source playhead.
2. Favorite/reject ranges and source notes.
3. Range selection and hover skimming, including audio skimming.
4. Silence detection with adjustable settings and cut preview.
5. Named regions and batch region export.
6. Transcript search and transcript-to-source navigation.

**Exit condition:** a multi-hour VOD can be reviewed, logged, assembled, and exported as multiple highlights without repeatedly scrubbing one giant project timeline.

### Phase D: compositing and creative polish

1. FX chains with bypass, reordering, and presets.
2. Ken Burns start/end boxes and on-screen transform controls.
3. Expanded VEGAS-style Transitions library (hover-animated thumbnails, Wipe/Clock/Barn Door/Iris/Push/Slide/Zoom/Flash/Whip/Glitch, per-transition properties & keyframes, and Transition Progress Envelope).
4. Four-wheel colour correction, curves, and LUT support.
5. Masks and four-corner perspective transforms.
6. Nested/compound timelines and parent/child tracks.
7. Auditions, replace media, proxy workflow, and full timeline index.

**Exit condition:** complex repeated edits remain organized and reusable, with a good balance of creator effects and standard NLE tools.

---

## 6. Windows-first shortcut strategy

Clippa is a Windows desktop application. Its default keymap should use Windows keys and VEGAS Pro's Windows defaults as the primary reference. Final Cut Pro should contribute interaction patterns such as connected clips, role lanes, retiming UI, Auditions, and transcript search. Its macOS key combinations should not be copied into Clippa's keymap.

The practical rule is: **VEGAS-compatible keys for core timeline work; buttons, context menus, and the command palette for new concepts until their Windows bindings are deliberately chosen.** Avoid assigning a shortcut merely because another editor uses that key. Several convenient-looking keys already have established VEGAS meanings.

### Keep these existing Clippa bindings

| Windows shortcut | Current Clippa action | Recommendation |
|---|---|---|
| `Space` | Play / pause | Keep. Offer an optional VEGAS-style Play/Stop preference later. |
| `J` / `K` / `L` | J seeks back 2 seconds; K pauses; L starts playback and cycles playback rate | Keep the keys, but improve them into genuine shuttle controls if desired. |
| `S` | Split at playhead | Keep. It matches VEGAS. |
| `F8` | Toggle magnetic snapping | Keep. |
| `I` / `O` / `Q` | Set loop in / out / toggle loop | Keep. These are familiar VEGAS transport controls. |
| `M` | Add marker | Keep. |
| `Z` | Toggle snap zoom | Keep, though this is a Clippa-specific use. |
| `Ctrl+K` | Command palette | Keep. |
| `Ctrl+S` | Save | Keep. |
| `Ctrl+Z` / `Ctrl+Y` | Undo / redo | Keep. |
| `Ctrl+D` | Duplicate caption | Keep. |
| `Ctrl+Enter` | Chain caption | Keep. |

### Adopt these VEGAS-compatible Windows gestures and shortcuts

| Windows shortcut / gesture | Action | Recommendation for Clippa |
|---|---|---|
| `Ctrl` + drag clip edge | Time-stretch / compress the event | Implement as a direct edge gesture with live rate readout. Preserve VEGAS's event-duration behaviour. |
| `Alt` + drag inside event | Slip source media within fixed event bounds | Add after the preview can show the source frame during the operation. |
| `Alt` + drag event edge | Slip-trim source media while changing the edge | Distinguish it visibly from an ordinary trim. |
| `Ctrl+Alt` + drag event body | Slide an event while trimming adjacent events | Add with a three-event transactional edit. |
| `Ctrl+Alt` + drag shared edge | Adjacent trim / roll the cut | Add with dual-frame preview and source-headroom checks. |
| `Shift` + drag event edge | Temporarily ignore event grouping for a J/L cut | Preserve as a modifier when groups are implemented. |
| `Ctrl+Shift` + drag on an event | Create a time/range selection | Prefer this over taking `R` for a range tool. |
| `R` | Insert a named region | Keep the VEGAS meaning. Create a region from a selected time range. |
| `Alt+[` / `Alt+]` | Trim selected event start/end to the playhead | Adopt. These are VEGAS Windows shortcuts as well as useful top-and-tail actions. |
| `Ctrl+L` | Toggle Auto Ripple | Adopt, with the current ripple scope shown clearly in the toolbar. |
| `F` / `Ctrl+F` / `Ctrl+Shift+F` | Post-edit Ripple: affected tracks / affected plus bus tracks-markers-regions / all tracks-markers-regions | Adopt the three scopes. Make the scope visible before executing. |
| `Ctrl+Shift+X` | Toggle Automatic Crossfades | Adopt. Only create a crossfade when the toggle is active. |
| `Alt+7` | Open / focus Transitions browser | Adopt VEGAS's native Transitions dock shortcut (`Transitions` tab in Library). |
| `Shift` + drag transition onto overlap / cut / fade | Apply transition immediately without opening properties | Adopt VEGAS's silent drop-apply modifier for rapid editing. |
| `Ctrl+Alt` + drag overlap / transition | Slide transition across the cut point | Adopt alongside Roll/Slide edits so transition timing can be balanced without shifting downstream clips. |
| `NumPad /` | Convert cut at cursor to default overlap crossfade | Adopt VEGAS Cut-to-Overlap conversion (respecting configured alignment and available media handles). |
| `Alt+F8` | Toggle Quantize to Frames | Adopt. Keep frame quantization separate from snapping. |
| `G` / `U` / `Ctrl+Shift+U` | Group / Ungroup / Ignore Grouping | Adopt when group semantics are complete. |
| `Ctrl+U` | Clear group without deleting events | Useful addition when grouping ships. |
| `V` / `P` | Show or hide volume / pan envelopes | Use the familiar VEGAS mapping. Do not assign `V` to Disable Event. |
| `Ctrl+Shift+E` | Show / hide envelopes | Adopt when envelopes are implemented. |
| `Ctrl+Shift+W` | Show / hide timeline waveforms | Adopt if waveform visibility becomes a user preference. |
| `Up` / `Down` | Horizontal timeline zoom | Adopt. |
| `Ctrl+Up` / `Ctrl+Down` | Larger horizontal zoom steps or zoom to selection | Adopt. |
| `Shift+Up` / `Shift+Down` | Vertical waveform zoom | Adopt for audio lanes. |
| `Alt+Up` | Zoom to frame-level timeline detail | Adopt if the timeline can represent that scale usefully. |
| `Ctrl+Left` / `Ctrl+Right` | Previous / next marker | Adopt. |
| `Ctrl+Alt+Left` / `Ctrl+Alt+Right` | Previous / next event edit point | Adopt for precise navigation. |
| `Alt+Left` / `Alt+Right` | Previous / next frame | Adopt; currently Clippa uses these only as plain arrow navigation equivalents. |
| `Alt+S` | Smart Split | Worth adding as a separate operation from a plain split. |
| `Ctrl+T` | Trim selected events to the selected time range | Useful once range selection exists. |
| `T` / `Shift+T` | Next / previous take | Adopt if event takes or alternate media versions are implemented. |
| `Ctrl+Alt+S` | Save Version / incremental project snapshot | Adopt as a manual version checkpoint. |

### Key assignments to avoid

- Do **not** assign `R` to Range Selection. VEGAS uses `R` for Regions. Use `Ctrl+Shift+Drag` for time selection and `R` to turn that selection into a named region.
- Do **not** assign `Shift+B` to Blade Speed if VEGAS compatibility matters. VEGAS uses it for Dynamic RAM Preview. Put speed splitting in the retime bar and offer a Clippa-specific shortcut only if the user customizes it.
- Do **not** assign `Ctrl+Shift+V` to selective paste attributes. VEGAS uses it for Paste Insert. Put selective paste in the context menu and command palette, then let users bind it if they prefer.
- Do **not** assign `V` to Disable Event. In VEGAS, `V` shows or hides the volume envelope. Use the event switch context menu for Disable/Mute, with a user-configurable key if needed.
- Do **not** force a shortcut on every FCP-inspired tool. Audio skimming, speed-segment splitting, Auditions, and clip connections can begin as visible controls. Add bindings after they are tested in Clippa's Windows layout.

### Keyboard settings that are worth building

Provide `VEGAS Familiar`, `Clippa Default`, and `Custom` profiles. Profiles should be stored in the user's preferences, not in a project file. The editor should show shortcut conflicts, allow multiple bindings where safe, and provide a searchable command palette with the current binding displayed beside each action. The command palette is a discovery layer, not a substitute for direct clip gestures.

## 7. Features I would build first for Clippa's target editing style

If engineering capacity is limited, this is the high-value subset I would prioritise:

1. **Correct preview/render parity.** This is the base requirement for a dependable editor.
2. **Real multi-track audio playback and export.** Without this, audio tracks, EQ, ducking, and SFX placement cannot become dependable editing tools.
3. **Multi-select plus Auto Ripple and Post-edit Ripple.** These make long-form VOD cutting substantially faster.
4. **Ctrl-drag time stretch and automatic overlap crossfades.** These deliver the tactile VEGAS feel from the user's original examples.
5. **Range selection, source monitor, and silence detection with preview.** These are directly suited to long VOD highlight extraction.
6. **Parametric EQ and voice cleanup.** These cover the common audio problems creators encounter without requiring an external DAW.
7. **Speed ramps, connected clips, buses/stems, and FX chains.** These turn the tool into a broader editor after the foundation is solid.

Track Motion, caption styling, speech snap, Whisper transcription, and large-file streaming should remain core Clippa differentiators. They already make sense for the product's likely creator workflow.

---

## 8. Research references

The feature descriptions below were checked against official product documentation. Final Cut Pro is used as a source of interaction patterns. Its macOS keymap is not part of Clippa's Windows shortcut design.

### VEGAS Pro 23 Help

- [Event envelopes](https://help.magix-hub.com/video/vegas/23/en/content/topics/7-edit/event_envelopes.htm): event-level audio fade/level and video fade/opacity/velocity envelopes; top-edge gain and opacity gestures; event gain display; fine adjustments; fade-curve menu.
- [Automatic crossfades](https://help.magix-hub.com/video/vegas/23/en/content/topics/7-edit/autocrossfades.htm): same-track overlap creates audio or video crossfade; right-click overlap for Fast, Slow, Linear, Smooth, Sharp; convert video crossfade to a transition.
- [Post-edit ripple](https://help.magix-hub.com/video/vegas/23/en/content/topics/7-edit/post_edit_ripple.htm): three ripple scopes and the F / Ctrl+F / Ctrl+Shift+F shortcuts; Ctrl+L enables Auto Ripple.
- [Grouping events](https://help.magix-hub.com/video/vegas/23/en/content/topics/7-edit/group.htm): G to group, temporary ignore-grouping mode, and group membership behaviour.
- [Modern Equalizer](https://help.magix-hub.com/video/vegas/23/en/content/topics/9-audio/modernequalizer.htm): up to eight parametric bands, filter graph, frequency/gain/Q, channel routing, A/B, bypass, and preset management.
- [Using automation](https://help.magix-hub.com/video/vegas/en/content/topics/automationoverview.htm): audio/video level, panning, and effect-parameter automation; envelopes and keyframes; distinction between trim and automation.
- [Selective paste event attributes](https://help.magix-hub.com/video/vegas/23/en/content/topics/7-edit/copying_event_attributes.htm): selective copying of playback rate, event effects, pan/crop, velocity envelopes, and transitions.
- [Creating slow-motion video](https://help.magix-hub.com/video/vegas/en/content/topics/faq/faq_slowmo.htm): Ctrl-drag event edge time-stretch and velocity envelope workflow.
- [Keyboard shortcuts](https://help.magix-hub.com/video/vegas/23/en/content/topics/13-appendix/shortcutkeys.htm): default shortcut mappings, including ripple, snapping, grouping, envelope commands, and Quantize to Frames.

### Apple Final Cut Pro User Guide

- [Create variable speed effects](https://support.apple.com/guide/final-cut-pro/create-variable-speed-effects-ver95783cbbc/12.4/mac/26.6): speed segments and Blade Speed editing.
- [Add speed transitions](https://support.apple.com/guide/final-cut-pro/ver41a2cd3ae/mac): shaded speed transition bars and duration adjustment in the retime editor.
- [Connect clips](https://support.apple.com/guide/final-cut-pro/ver7a77ef9e/mac): connected clips remain attached and synced as the primary storyline changes.
- [Select ranges](https://support.apple.com/guide/final-cut-pro/ver28cca92/mac): range selection across one or more timeline clips, in/out points, and drag handles.
- [Skim media](https://support.apple.com/en-in/guide/final-cut-pro/vere9ba3609/mac): skimmer, general skimming, audio skimming, and clip skimming.
- [Enhance audio](https://support.apple.com/en-bh/guide/final-cut-pro/verc1fab873/mac): EQ presets and controls, Voice Isolation, Loudness, Background Noise Removal, and 50/60 Hz Hum Removal.
- [Configure audio channels](https://support.apple.com/guide/final-cut-pro/configure-audio-channels-verc1fab5f6/12.4/mac/26.6): mono/stereo/multichannel channel configuration and individual audio components.
- [View and reassign roles](https://support.apple.com/guide/final-cut-pro/view-and-reassign-roles-verb71cbb80/12.4/mac/26.6): roles and subroles, audio lanes, and stem export.
- [Create auditions](https://support.apple.com/en-au/guide/final-cut-pro/verbbd353d6/mac): alternate picks can be stored together and reviewed without replacing the original event.
- [Review clips in auditions](https://support.apple.com/en-euro/guide/final-cut-pro/verbbd34df0/mac): preview picks and move between alternate clips.
- [Use Color Wheels](https://support.apple.com/en-qa/guide/final-cut-pro/verd5e1fdffd/mac): Global, Shadows, Midtones, and Highlights wheels.
- [Use Color Curves](https://support.apple.com/en-qa/guide/final-cut-pro/verf87ca7b62/12.4/mac/26.6): luma and RGB curve adjustment with draggable control points.
- [Extend or shorten clips](https://support.apple.com/en-in/guide/final-cut-pro/ver9847ec25/mac): Top-and-tail trim actions for trimming a selected clip to the playhead.

---

## Appendix: key source files reviewed

- [`README.md`](https://github.com/amal-sajeev/Clippa/blob/master/clippa-v2/README.md)
- [`DESIGN.md`](https://github.com/amal-sajeev/Clippa/blob/master/clippa-v2/DESIGN.md)
- [`model.blood`](https://github.com/amal-sajeev/Clippa/blob/master/clippa-v2/model.blood)
- [`editorial.blood`](https://github.com/amal-sajeev/Clippa/blob/master/clippa-v2/editorial.blood)
- [`compositor.blood`](https://github.com/amal-sajeev/Clippa/blob/master/clippa-v2/compositor.blood)
- [`server.blood`](https://github.com/amal-sajeev/Clippa/blob/master/clippa-v2/server.blood)
- [`history.blood`](https://github.com/amal-sajeev/Clippa/blob/master/clippa-v2/history.blood)
- [`main.blood`](https://github.com/amal-sajeev/Clippa/blob/master/clippa-v2/main.blood)
- [`timeline.js`](https://github.com/amal-sajeev/Clippa/blob/master/clippa-v2/web/js/timeline.js)
- [`app.js`](https://github.com/amal-sajeev/Clippa/blob/master/clippa-v2/web/js/app.js)
- [`preview.js`](https://github.com/amal-sajeev/Clippa/blob/master/clippa-v2/web/js/preview.js)
- [`inspector.js`](https://github.com/amal-sajeev/Clippa/blob/master/clippa-v2/web/js/inspector.js)
- [`motion.js`](https://github.com/amal-sajeev/Clippa/blob/master/clippa-v2/web/js/motion.js)
- [`native/clippa_native.cpp`](https://github.com/amal-sajeev/Clippa/blob/master/clippa-v2/native/clippa_native.cpp)
- [`native/clippa_native.h`](https://github.com/amal-sajeev/Clippa/blob/master/clippa-v2/native/clippa_native.h)

---

## 9. Additional research findings: features Kiara missed or underdeveloped

This section expands the original compendium using the current VEGAS Pro 23 documentation and current Final Cut Pro documentation available on 29 December 2026. These are mostly workflow features and editing controls rather than another long list of visual effects.

### A. Source Trimmer, source ranges, and reusable subclips

**Priority: P0.** This is one of the most valuable missing systems for a VOD-oriented editor.

VEGAS has a dedicated Trimmer window. It previews a source independently, lets the editor mark an in/out range, insert the selected portion at the timeline cursor, select audio-only or video-only, and save the range as a reusable subclip. A subclip can retain source markers and regions and can be created in reverse. The Trimmer can also display different channels of multichannel audio.

Clippa has a Media Bin and an efficient large-file byte-range streamer, but it does not yet have a full source-monitor workflow with its own playhead and in/out selection. The existing project playhead should not be overloaded for this.

Recommended Clippa implementation:

- Add a Source Monitor with its own transport, source timecode, zoom, waveform, and source-relative in/out points.
- Let users create named subclips such as `Pekora laugh`, `Boss fight`, `Funny scream`, and `Reaction 04` without placing them on the timeline.
- Provide Append, Insert, Overwrite, and Connect actions for the selected source range. Show each action's ripple effect before the user commits it.
- Support audio-only and video-only source insertion, plus source channel selection.
- Store markers, regions, favourites, rejects, and subclips against the source asset so they remain useful across multiple projects.
- Preserve the source-to-timeline mapping when a source is retimed or slipped.

The current `MediaAsset` already has source metadata and `sync_offset_ms`; source-relative ranges are a natural extension. A separate `SourceRange` model is preferable to storing these as timeline clips.

### B. Better event headers and event switches

**Priority: P0/P1.** VEGAS event headers expose useful operations directly on the clip. The event body shows filmstrip thumbnails or an audio waveform, the header exposes crop and FX actions, and the upper-center event handle controls audio gain or video opacity. Audio gain and video opacity can be fine-adjusted while dragging. With multiple events selected, the envelope can adjust the selection together.

VEGAS also provides per-event switches:

- **Mute:** bypass one event without muting its whole track. Muted events are visibly darkened.
- **Lock:** prevent accidental movement or trimming of an individual event.
- **Loop:** extend the right edge beyond the source duration and repeat the media instead of producing silence.
- **Trim Events to Include All Frames:** automatically adjust an event's length when its velocity changes, so all source frames can be shown.
- **Invert Phase:** reverse audio polarity for phase-cancellation fixes when mixing sources.

Clippa currently has track-level mute/solo/lock/visibility but no full event-switch set. Add a compact event header with a three-dot menu and direct gain/opacity handle. Keep event mute distinct from track mute, and keep event lock distinct from track lock.

### C. Velocity envelopes and transition-progress envelopes

**Priority: P1.** Kiara's speed-ramp proposal focuses on discrete speed segments. VEGAS also has a continuous event velocity envelope. It supports positive rates, zero-speed holds, and negative rates for reverse. The event's timeline duration can remain fixed while the velocity envelope determines how much of the source media is consumed. The editor must define what happens when reverse playback reaches the first source frame.

VEGAS also has a transition-progress envelope. It lets an editor pause a transition at a partial state, reverse its progress, or repeat sections. This is useful for stylized reveals, glitch transitions, and animated wipes.

Recommended design:

- Keep the speed-segment retime bar as the approachable default.
- Provide an optional curve view for advanced users, with velocity on the vertical axis and clip time on the horizontal axis.
- Make `0%` a hold-frame state and negative percentages reverse playback. Show source boundaries clearly.
- Use one shared time-map evaluator for playback, scrubbing, thumbnails, waveform alignment where applicable, and export.
- Add transition-progress keyframes only after the standard transition model and preview/export parity are reliable.

### D. Scene and edit detection with region creation

**Priority: P1.** VEGAS Pro 23 Scene Detection can identify edits, fades, and crossfades in a rendered video. It can split the event, create individual subclips in the media bin, or create named regions for batch rendering. This is distinct from silence detection.

Clippa should offer an analysis panel with:

- Detect hard cuts and scene boundaries from image changes.
- Optionally detect fades and dissolves.
- Preview the proposed cut points on a filmstrip before applying them.
- Create subclips or timeline regions from detected sections.
- Allow sensitivity adjustment and manual removal/addition of detections.
- Batch-export selected regions with sequential filenames.

For VODs, scene detection can help find game-screen changes, camera transitions, and scene changes in already edited recordings. It should be paired with speech and transcript analysis; hard cuts alone do not identify the funniest moments.

### E. Transcript search, visual search, and beat detection

**Priority: P0/P1/P2.** Final Cut Pro's recent feature set adds three especially relevant discovery workflows:

1. **Transcript Search:** search exact spoken words or natural-language descriptions to locate a moment in source media. Clippa already has Whisper transcription, so a searchable transcript index is a high-value extension. Store word-level timestamps and source-relative timecodes. Search should jump to the source monitor and allow the result to become an in/out range.
2. **Visual Search:** locate moments by objects or actions in footage. For Clippa, keep this as an optional, local indexing feature. Start with sampled thumbnails and searchable visual tags; do not make full-video vision inference mandatory during import.
3. **Beat Detection:** analyse music to find tempo, bars, and beat positions. Display a beat grid or markers and optionally snap selected edits to beats. This is useful for montage edits, meme timing, and short-form clips.

Transcript Search is the strongest immediate addition because Clippa already depends on Whisper. Beat detection is a meaningful second-stage feature. Visual Search has higher compute cost and should remain optional.

### F. Proper multicamera and multi-POV editing

**Priority: P1.** VEGAS multicamera workflows synchronize source angles, display a tiled view, let the user switch active takes while playback continues, and turn camera changes into edits. The user can later expand the multicamera track back into component tracks.

Clippa already has `MediaAsset.sync_offset_ms` and `switch_multicam_pov`, but the inspected function switches the asset on the active video event at the playhead. It does not provide a synchronized multi-angle container, tiled viewer, continuous angle switching, or reusable multicamera event. Treat it as a useful POV-switch macro, not a complete multicamera editor.

Recommended implementation:

- Create a multicamera source group with one sync origin and per-angle offsets.
- Synchronize by audio waveform, embedded timecode, or media timestamps.
- Show a live tiled angle viewer with the active angle clearly highlighted.
- Allow hot-switching during playback and convert each switch into an editable cut.
- Allow the user to choose cut or overlap/crossfade when changing angles.
- Expand the multicamera sequence back into separate tracks while preserving source sync.

This has strong value for multi-POV recordings, co-op streams, podcasts, and gameplay captures with separate camera feeds.

### G. Role lanes, focus, and role-aware export

**Priority: P1.** Final Cut's Roles system is more than track labels. Roles and subroles classify content such as Dialogue, Music, Effects, Game Audio, Commentary, and Captions. The timeline can display roles in separate lanes, reorder the lanes, focus the view on one role, or disable a role for preview and export.

Clippa's `Track.role` exists, but it currently acts as metadata for the track. It does not yet provide a complete role-lane and export workflow. Build the following:

- Assign a role and subrole to every audio/video/caption track.
- Colour events by role and add a Focus Role mode that collapses unrelated lanes.
- Show/Hide Audio Lanes to organize all music, voice, game audio, and SFX in a structured view.
- Enable/disable roles for auditioning and final export.
- Export role-based WAV stems and a multitrack master.

Keep **roles** and **buses** distinct: roles describe what the content is; buses describe where the audio signal is routed and processed.

### H. Version snapshots and crash recovery

**Priority: P0.** VEGAS has an Incremental Save command. Final Cut has project snapshots. Clippa currently autosaves every 60 seconds only if the project already has a saved path, and writes directly over that project path. A newly created unsaved project does not receive an autosave recovery file.

Recommended implementation:

- Auto-save to a versioned recovery journal or rotating `.autosave` snapshots, not directly over the user's only project file.
- Create a recoverable snapshot before destructive operations such as media relink, bulk ripple, project migration, and major render-setting changes.
- Add a manual `Save Version` action that increments a project version file or snapshot entry.
- On startup, detect an unclean previous session and offer recovery with timestamp and preview of the last saved state.
- Keep normal Undo/Redo for edit operations; snapshots are for session recovery and deliberate editorial checkpoints.

### I. Trim feedback, preview quality, and workspace layout

**Priority: P1.** VEGAS offers split-screen preview during slip, slip-trim, slide, and crossfade movement so the editor can inspect the exact edit point. It also has keyboard controls for timeline zoom, waveform height, track height, and dock layouts.

Clippa can add:

- A two-frame trim monitor showing the outgoing and incoming frames around a cut.
- A live source-frame preview during slip and speed changes.
- A visible edit-point indicator and next/previous edit-point navigation.
- Independent vertical audio-waveform zoom and track-height controls.
- Saveable workspaces such as `VOD Logging`, `Captioning`, `Audio Mix`, and `Colour/FX`.
- A compact Timeline Index searchable by clip, marker, region, transcript, source filename, and label.

These controls improve precision and reduce mouse travel without requiring a large feature framework.

### J. Audio component analysis and channel-level processing

**Priority: P1.** Final Cut's audio enhancements can operate on individual audio components, not just an entire clip. Its analysis tools distinguish EQ, Voice Isolation, Loudness, Background Noise Removal, and 50/60 Hz Hum Removal. This is a useful distinction for dual-mono recordings and multichannel game captures.

Clippa should inspect the source stream layout on import and show available components. Allow the editor to solo, mute, map, swap, or duplicate a channel, then apply EQ/noise cleanup to the chosen component. Keep voice isolation optional and report processing cost/artifact risks. The current master high-pass and hard-coded export compressor are much narrower controls.

### K. More reusable effects and keyframe operations

**Priority: P1/P2.** Recent Final Cut updates place more emphasis on precise keyframe easing and natural motion blur for retimed footage. Combined with VEGAS's event FX and automation chains, this suggests several improvements:

- Copy/paste selected keyframes and entire motion curves between clips.
- Copy/paste only chosen attributes with a preview of the categories to be changed.
- Animate FX parameters with envelopes and keyframes, not only clip transforms.
- Add effect bypass and A/B comparison at clip, track, and bus level.
- Add natural motion blur to retimed footage with shutter-angle control, only after the speed-map evaluator is stable.
- Add proper video scopes (waveform, vectorscope, RGB parade) before advanced grading controls.

### L. VEGAS-style transition authoring and management

**Priority: P0 (core overlap + drag-to-apply) / P1 (full library & progress envelope).** One of VEGAS Pro's fastest, most intuitive workflows is that **transitions are not special separate track items you have to carefully place and splice** — they live directly on clip overlaps and event fade corners. Clippa should replicate this exact authoring model:

1. **Four ways to add a transition (all matching VEGAS Pro 23):**
   - **Overlap to Auto-Crossfade (`Ctrl+Shift+X`):** Drag one event horizontally over another on the same track. Clippa immediately renders an `X`-shaped crossfade zone (video dissolve + equal-power audio crossfade).
   - **Drag a Transition onto an existing overlap:** Open the **Transitions** browser (`Alt+7`, docked as a tab in the left Library with hover-animated preview tiles) and drop any preset onto the overlap to replace the dissolve with that transition. Hold **`Shift`** while dropping to apply with defaults without popping open the properties panel.
   - **Drag a Transition onto a straight hard cut (Cut-to-Overlap Conversion):** Dropping a transition onto a touching edit point automatically converts the cut into an overlap using a configurable preference (`Options → Editing → Cut-to-Overlap Conversion`: default duration, and alignment `Centered on cut`, `Before cut`, or `After cut`). Clippa must check source media handles first and clamp or warn honestly if a clip has zero remaining handle frames (never silently invent frames or corrupt source timing). Also support `NumPad /` to convert a cut to a default crossfade.
   - **Drag a Transition onto a single event's Fade-In or Fade-Out corner:** Converts an isolated clip's entry or exit fade into a stylized transition (e.g., an overlay, PiP, or caption sliding, iris-opening, or flashing in/out without requiring a second clip on that track).

2. **Direct on-timeline transition controls:**
   - **Transition Properties badge icon** directly on the overlap block: clicking it opens the transition's parameter inspector (direction, soft edge/feather, border width & color, flash/glow color, blur amount, saveable presets, and parameter keyframes).
   - **Edge drag to resize duration:** Drag the left or right boundary of the overlap zone to lengthen or shorten the transition dynamically.
   - **Slide transition (`Ctrl+Alt+Drag` on overlap):** Shift the overlap window across the cut without changing total sequence duration.
   - **Right-click overlap context menu:** `Fade Type` (`Linear`, `Fast`, `Slow`, `Smooth`, `Sharp`), `Transition…` (quick swap), `Convert to Crossfade`, `Convert to Cut`, `Copy / Paste Transition`, and `Insert/Remove Transition Progress Envelope`.

3. **Starter VEGAS-familiar transition set (all 1:1 between live preview and Direct2D/FFmpeg export):**
   - **Dissolves & Fades:** Cross Dissolve, Additive Dissolve, Film Dissolve, Dip to Black, Dip to White, Flash (customizable color & peak).
   - **Motion & Blur:** Push, Slide (In/Out), Whip Pan (Directional Blur Swipe), Zoom Blur (In/Out).
   - **Geometric & Stylized:** Linear Wipe (angle + feather), Clock Wipe, Barn Door, Iris (Circle/Rect), Split, Glitch / Channel Shift, Page Peel.

4. **Transition Progress Envelope:**
   - Right-click any transition → `Insert/Remove Envelope → Transition Progress` to reveal a `0%–100%` green curve directly across the overlap block. Double-click to place keyframes so you can ease, stall mid-wipe, bounce, or reverse a transition over time.

5. **Data model & parity requirement:**
   - Model transitions explicitly as typed descriptors — paired same-track overlap descriptors (`track_id`, `out_clip_id`, `in_clip_id`, `transition_kind`, `params`, `video_curve`, `audio_curve`, `progress_keyframes`) and single-clip fade transitions (`fade_in_transition`, `fade_out_transition`) — evaluated strictly inside the **Phase 0 shared frame evaluator** so every overlap and fade transition renders identically in live WebView2 preview and final export.

### New implementation priorities

| Priority | Feature | Why it moves up |
|---|---|---|
| P0 | VEGAS-style transitions (auto-overlap crossfade, drag onto overlap/cut/fade corner, Cut-to-Overlap) | Core VEGAS muscle memory requested directly; eliminates manual dissolve/transition splicing. |
| P0 | Source Monitor / Trimmer and source-relative ranges | Enables non-linear selection from long VODs without working on one giant timeline. |
| P0 | Transcript search from the existing Whisper pipeline | Uses an existing capability to locate spoken moments quickly. |
| P0 | Versioned autosave and recovery | Current autosave overwrites the existing project and does not protect unsaved new projects. |
| P0 | Event switches and direct event gain/opacity | Core tactile editing controls from VEGAS. |
| P1 | Scene detection and region creation | Converts source analysis into editable subclips and batch-export targets. |
| P1 | True multicamera/multi-POV groups | Extends the current POV-switch macro into a complete workflow. |
| P1 | Role lanes, focus, and stem export | Makes the track role model useful in day-to-day editing and delivery. |
| P1 | Continuous velocity envelope and transition-progress envelope | Adds advanced retiming and transition shaping after time-map parity. |
| P1 | Audio component/channel workflow | Important for mixed mono/stereo and multichannel stream sources. |
| P1 | Beat grid and beat snapping | Useful for music-synced edits and short-form creator clips. |
| P2 | Local Visual Search | Powerful discovery, but higher compute and indexing cost. |

---

## 10. Research references added in this expansion

### VEGAS Pro 23 official documentation

- [Keyboard shortcuts](https://help.magix-hub.com/video/vegas/23/en/content/topics/13-appendix/shortcutkeys.htm): Windows defaults for event trimming, source slip, slide, velocity stretch, event envelopes, take selection, timeline navigation, waveform zoom, ripple scopes, regions, and incremental save.
- [Adjusting an event's length](https://help.magix-hub.com/video/vegas/23/en/content/topics/7-edit/adjusting_eventslength.htm): trim to cursor, edge trim, slip-trim, adjacent trim, slide, and stretch/compress gestures.
- [Event envelopes](https://help.magix-hub.com/video/vegas/23/en/content/topics/7-edit/event_envelopes.htm): event gain, opacity, fades, fine adjustment, multi-event envelope adjustments, and velocity envelopes including reverse and freeze.
- [Automatic crossfades](https://help.magix-hub.com/video/vegas/23/en/content/topics/7-edit/autocrossfades.htm): automatic same-track overlap crossfades and fade-curve changes.
- [Adding transitions](https://help.magix-hub.com/video/vegas/23/en/content/topics/7-edit/adding_transitions.htm): dragging transitions from the Transitions window (`Alt+7`) onto overlaps, straight cuts (Cut-to-Overlap conversion), and event fade-in/fade-out corners; `Shift+Drag` silent apply; Transition Properties & Transition Progress envelopes.
- [Using the Trimmer](https://help.magix-hub.com/video/vegas/23/en/content/topics/2-window/window_trimmer.htm): source selection, subclips, reversed subclips, source markers/regions, audio/video-only selection, and source channel display.
- [Applying switches to events](https://help.magix-hub.com/video/vegas/23/en/content/topics/7-edit/switches.htm): event mute, lock, loop, trim-to-all-frames, and invert-phase switches.
- [Scene/Edit Detection](https://help.magix-hub.com/video/vegas/23/en/content/topics/7-edit/scenedetection.htm): AI scene detection, split/subclip generation, region creation, and batch render of regions.
- [Audio bus tracks](https://help.magix-hub.com/video/vegas/23/en/content/topics/7-edit/bus_tracks-audio.htm): bus automation and bus FX processing.
- [Modern Equalizer](https://help.magix-hub.com/video/vegas/23/en/content/topics/9-audio/modernequalizer.htm): up to eight bands, filter graph, frequency/gain/Q, channel routing, presets, bypass, and metering.
- [Editing multicamera video](https://help.magix-hub.com/video/vegas/23/en/content/topics/7-edit/editing_multicamera_video.htm): tiled camera preview and switching angles during playback.
- [Creating multicamera events](https://help.magix-hub.com/video/vegas/23/en/content/topics/7-edit/creating_multicamera_events.htm): synchronized tracks into a multicamera event.
- [Synchronizing video in multicamera projects](https://help.magix-hub.com/video/vegas/23/en/content/topics/7-edit/synchronizing_video_multicam_projects.htm): timecode, timestamps, and audio-based synchronization.

### Final Cut Pro official documentation

- [Final Cut Pro release notes](https://support.apple.com/en-au/102825): current 13.0.1 release notes dated 14 December 2026, plus the 13.0 and 12.0 features used in this report: transcript search, visual search, beat detection, audio lanes/roles, paste attributes, disconnected clips, keyframe easing, and natural motion blur for retimed footage.
- [Organize the timeline with audio lanes](https://support.apple.com/en-jo/guide/final-cut-pro/verb71cb913/mac): role-based audio lanes and reordered roles.
- [Turn roles on or off](https://support.apple.com/mr-in/guide/final-cut-pro/ver5d6f2052d/12.4/mac/26.6): role-based auditioning and export inclusion.
- [Enhance audio](https://support.apple.com/en-ie/guide/final-cut-pro/verc1fab873/mac): EQ, Voice Isolation, Loudness, Background Noise Removal, Hum Removal, and component-level processing.
- [Reorder audio roles](https://support.apple.com/en-in/guide/final-cut-pro/veref2bcd518/mac): reorganizing role lanes to focus on the type of edit being performed.

