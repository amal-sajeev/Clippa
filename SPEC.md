# ClippaClippa v2 — Complete Rewrite Specification

> **Status:** Complete (Phase 1 Baseline Parity + Phase 2 Reference Video Editing Analysis & Pro VTuber Clipping Spec)  
> **Audited Legacy Codebase:** `c:\Users\Enterprise\Documents\Tools\clippaclippa` (Python + pywebview + FastAPI + Vanilla JS/Canvas)  
> **Reference Quality Benchmark:** [Pekora takes out her childhood trauma on Subaru with Haachama (who Pekora betrays)](https://www.youtube.com/watch?v=AWo0QBsMPVk) by **Nekomikuri 寝込み栗** (`14:47`, 5 source VODs across 3 VTuber POVs)

---

## Table of Contents
1. [Executive Summary & Legacy Architecture](#1-executive-summary--legacy-architecture)
2. [Existing Feature Inventory (Baseline Parity)](#2-existing-feature-inventory-baseline-parity)
3. [Audit of Legacy Bugs, Preview/Render Gaps & UX Pain Points](#3-audit-of-legacy-bugs-previewrender-gaps--ux-pain-points)
4. [Reference Video Editing Breakdown (`AWo0QBsMPVk`)](#4-reference-video-editing-breakdown-awo0qbsmpvk)
5. [Expanded Feature Specification — Pro VTuber Clipping NLE & Subtitle Studio](#5-expanded-feature-specification--pro-vtuber-clipping-nle--subtitle-studio)
6. [UI/UX Redesign — Fast, Joyful VTuber Clipping Workflow](#6-uiux-redesign--fast-joyful-vtuber-clipping-workflow)
7. [Unified Rendering & Engine Architecture Blueprint](#7-unified-rendering--engine-architecture-blueprint)
8. [Core Data Model & Project Schema (`.clippa` v2)](#8-core-data-model--project-schema-clippa-v2)
9. [Feature Priority & Implementation Milestones](#9-feature-priority--implementation-milestones)

---

## 1. Executive Summary & Legacy Architecture

The existing ClippaClippa v1 is a **single-video subtitle styling, timing, transcription, and burn-in tool**, not a full clip editor. While it established strong concepts (multi-stroke outlines, speaker profiles, multi-lane subtitle tracks, Whisper auto-transcription, FFmpeg export), it cannot trim/cut multi-POV VODs, composite meme/avatar/PiP overlays, animate camera zooms, mix BGM/SFX, or guarantee 1:1 WYSIWYG parity between preview and export.

### Legacy Tech Stack (Audited)
- **Windowing / Server:** `pywebview` (`1400×900`, min `1100×700`) hosting a local `uvicorn` + `FastAPI` server (`127.0.0.1:44011`). Native open/save file dialogs bridged via `window.pywebview.api`.
- **Backend (`backend/`):** Python 3.10+, FastAPI, Pydantic, `pysubs2`, `ffmpeg`/`ffprobe` subprocesses, optional `insanely-fast-whisper` (`openai/whisper-large-v3`), Windows-only font registry scanning (`winreg`).
- **Frontend (`frontend/`):** Vanilla ES modules, HTML5 `<video>` over HTTP byte-range streaming (`/api/video/stream`), `<canvas>` subtitle preview overlay, `<canvas>` multi-lane timeline, 5 CSS themes.

---

## 2. Existing Feature Inventory (Baseline Parity)

Every feature in ClippaClippa v1 MUST be preserved (and repaired where broken) in the rewrite:

### 2.1 Video Loading & Playback
- Open video files (`.mp4`, `.mkv`, `.webm`, `.mov`, `.avi`, `.ts`, `.flv`) via native dialog.
- Metadata probing via `ffprobe`: duration (`duration_ms`), file size, container format, video (`width`, `height`, `codec`, `fps`, `pixel_format`), audio (`codec`, `sample_rate`, `channels`).
- Playback transport: Play/Pause (`Space`), frame step backward/forward (`,` / `.`), seek ±5s (`Left`/`Right`) and ±1s (`Shift+Left`/`Shift+Right`), scrub bar, millisecond timecode readout (`MM:SS.mmm`), playback speed (`0.25x`, `0.5x`, `0.75x`, `1x`, `1.5x`, `2x`), volume slider (`0–100%`).

### 2.2 Subtitle Data Model & Editing
- Fields: `id`, `start_ms`, `end_ms`, `text`, `speaker_id`, `track_id`, `style_override`.
- Operations: Add at playhead (`Enter`), quick-chain next subtitle (`Ctrl+Enter` inside text editor), duplicate (`Ctrl+D`), split at playhead or midpoint (`Ctrl+B`), merge with next subtitle on same track (`Ctrl+M`), delete (`Delete`), inline start/end timecode editing, same-track overlap detection, live active-line highlighting.

### 2.3 Subtitle Import & Export
- Import `.srt`, `.ass`, `.ssa`, `.vtt`.
- Export `.srt` and `.ass`. *(v2 fix: `.ass` export MUST emit full ClippaClippa styles, speakers, tracks, positioning, and valid ASS override tags instead of stripped plaintext.)*

### 2.4 Speakers, Tracks & Style Inheritance
- **Tracks:** Unlimited horizontal lanes with independent default style and visibility toggle (hidden tracks excluded from preview & render); cycle active track (`Ctrl+T`).
- **Speakers:** Named profiles with independent style; assign via dropdown, right-click menu, or number keys `1`–`9`; "Match to Track Style" reset.
- **Resolution Chain:** `Subtitle Override` > `Speaker Style` > `Track Style` > `Default Style`.
- **Bulk Style Actions:** Apply Style to All / Speaker / Track / Block-to-Track.

### 2.5 Subtitle Styling (`SubtitleStyle`)
- Searchable system font family picker with live font preview (`AaBbCc`), size (`8–200` scaled relative to 1080p), bold, italic, color + opacity, letter spacing (`-10` to `50`).
- **Multi-Stroke Outlines (`strokes[]`):** Unlimited ordered strokes (`width`, `color`, `opacity`, `join`: `round` | `bevel` | `miter`).
- **Multi-Shadow (`shadows[]`):** Multiple drop shadows (`offset_x`, `offset_y`, `blur`, `color`, `opacity`).
- **Background Box (`background_box`):** Toggle, color, opacity, horizontal/vertical padding, border radius, border color, border width.
- **Position (`position`):** Horizontal alignment (`left`, `center`, `right`), vertical placement (`top`, `middle`, `bottom`, `custom`), margins (`margin_left`, `margin_right`, `margin_vertical`), direct drag-to-position on video preview.

### 2.6 Animations & Visual Effects
- **Entry Transitions (`50–3000 ms`):** `none`, `fade_in`, `slide_left`, `slide_right`, `slide_bottom`, `slide_top`, `scale_up`, `scale_down`, `blur_in`, `typewriter`, `bounce`, `drop`, `rotate_in`.
- **Exit Transitions (`50–3000 ms`):** `none`, `fade_out`, `slide_left`, `slide_right`, `slide_bottom`, `slide_top`, `scale_up`, `scale_down`, `blur_out`, `rotate_out`.
- **Easings:** `linear`, `easeOutCubic`, `easeInCubic`, `easeOutBack`, `elasticOut`, `bounceOut`.
- **Effects:** `gaussian_blur`, `outer_glow` (+ color), `neon_glow` (+ color), `chromatic_aberration`, `pixelate`, `glitch_intensity`.

### 2.7 Multi-Lane Timeline
- Dynamic time ruler (`100 ms`–`5 min`), horizontal wheel scroll, cursor-anchored zoom (`Ctrl+wheel`, `0.1x–20x`), speaker/track color-coded blocks, horizontal drag-to-move, vertical drag-to-reassign track, edge drag-to-resize (min 100 ms), right-click context menu.

### 2.8 Auto-Transcription
- Background pipeline extracting 16 kHz mono PCM WAV and running `insanely-fast-whisper` (`openai/whisper-large-v3`) with language auto-detect or 17+ languages, `transcribe` or `translate` (to English), GPU/CPU device selection, batch size selection, importing directly onto the active track.

### 2.9 Rendering & Export
- Live progress feedback (`%` and current timestamp).
- **Modes:** `normal` (burned onto video) and `subtitles_only` (solid color chroma-key or transparent `ProRes 4444` / `yuva444p10le`).
- **Codecs:** `libx264`, `libx265`, `h264_nvenc`, `hevc_nvenc`, `libvpx-vp9`, `libsvtav1`, `prores_ks`.
- **Controls:** Resolution (`source`, `720p`, `1080p`, `1440p`, `4K`), CRF/CQ (`0–51`), encoder preset, FPS (`source`, `24`, `30`, `60`), audio codec (`copy`, `aac`, `libopus`, `libmp3lame`, `none`), audio bitrate (`128k–320k`), containers (`.mp4`, `.mkv`, `.webm`, `.mov`).

### 2.10 Persistence, Presets, Undo/Redo & Themes
- `.clippa` JSON project files with version migration + 60-second autosave.
- Built-in style presets (`Anime Fansub`, `Bold Impact`, `Minimal Clean`, `YouTube White`) + user presets.
- Undo/Redo (`Ctrl+Z` / `Ctrl+Y`, 200+ steps).
- 5 UI themes (`Midnight Ember`, `Charcoal`, `Monokai`, `Nord`, `High Contrast`).

---

## 3. Audit of Legacy Bugs, Preview/Render Gaps & UX Pain Points

These verified defects in v1 directly explain why it felt unpleasant to use and define non-negotiable architectural fixes for v2:

| Category | Verified Legacy Defect | Mandatory Rewrite Requirement |
|---|---|---|
| **Preview ≠ Render** | `ass_generator.py` degrades `slide_*`, `bounce`, `drop`, `typewriter` to `\fad(...)`, omits `background_box`, renders only `shadows[0]` without blur/XY, and ignores stroke `join`. | Single unified GPU/raster compositor used identically for viewport preview and final export. |
| **Broken Effects Pipeline** | `effects_pipeline.py` checks only `default_style.effects` globally, drops glow colors, omits `glitch_intensity`, and drops FPS/scale/audio options on Pass 2. | Per-clip / per-subtitle / per-track shader & effect graph integrated directly into the compositor. |
| **Broken Typewriter & Multi-Shadow** | `animation-engine.js` computes `clipProgress`, but `subtitle-renderer.js` never applies it; only `shadows[0]` renders. | Full glyph/word reveal rendering and unbounded shadow/stroke stack rendering. |
| **Unusable Text Input** | Subtitle list uses single-line `<input type="text">` — users cannot type multiline subtitles (`\n`). | Multiline inline editor (`Shift+Enter` newline, `Ctrl+Enter` chain next block) + rich span formatting. |
| **No Audio Waveforms** | Timeline displays blocks over blank lanes with no audio waveform or speech cues. | Real-time multi-resolution audio waveforms & speech-activity visualization on timeline. |
| **Cramped / Modal UX** | Non-resizable panes, browser `alert()`/`prompt()` popups, built-in `presets/styles/*.json` ignored in favor of `localStorage`, no multi-select (`selectedSubIds` unused), partial undo stack. | Resizable/dockable NLE layout, inline/popover editing, command palette, full multi-select, 100% transactional undo/redo, real preset library. |
| **Wasted CPU/GPU** | Unbounded 60fps `requestAnimationFrame` loops redraw canvas & timeline even when idle. | Dirty-flag / event-driven rendering when paused; frame-accurate playback scheduler when playing. |
| **Platform Lock-in** | Font discovery relies solely on Windows registry (`winreg`). | Cross-platform font discovery + project-bundled custom fonts (`.ttf`/`.otf`/`.woff2`). |

---

## 4. Reference Video Editing Breakdown (`AWo0QBsMPVk`)

Detailed frame-by-frame and audio audit of Nekomikuri's *"Pekora takes out her childhood trauma on Subaru with Haachama (who Pekora betrays)"* (`14:47`, 1280×720 @ 30fps, stereo AAC; Part 1 measured audio: `-19.63 LUFS` integrated, `13.60 LU` dynamic range, `+0.36 dBTP` peak):

### 4.1 Multi-POV Narrative Editing & Pacing
- **5 Separate Source VODs across 3 VTubers** (3 Pekora VODs, 1 Haato/Haachama VOD, 1 Subaru VOD) woven into one chronological story.
- **Tight Micro-Cutting & Cross-POV Ping-Pong** (e.g., `06:01–14:30`): Rapid cuts between Subaru's reactions, Pekora spying through a spyglass laughing, and Haachama's perspective—often switching POVs every 2–6 seconds while keeping in-game events seamlessly synchronized.
- **Time-Lapse / Fast-Forward Montages** (`01:05–01:13`, `03:30–03:52`, `13:43–13:46`): 4x–8x speed-ups over long building or book-typing sections. At `13:43–13:46` (`*Pekora then works to forge the book*`), audio is sped up **without pitch correction** (comedic chipmunk fast-forward); at `01:05` and `03:30`, gameplay audio is ducked/muted under upbeat/sneaky BGM.
- **Chapter / Time-Skip Cards & Cold Open:**
  - `00:00–00:01`: Hard punch-in hook onto Pekora's face (`APRIL FOOLS!`) before cutting to setup.
  - `03:26`: Top-screen time-skip caption (`A day after...`) over live gameplay.
  - `14:30`: Dramatic dim/fade + serif title card (`Court case coming (hopefully) soon...`).

### 4.2 High-Craft VTuber Subtitle Typography & Multi-Layer Layout
Direct pixel inspection of 8 extracted high-res frames revealed the exact typography anatomy:
- **Signature Double-Stroke + Soft Drop Shadow per Speaker:**
  - **Pekora** (`00:46`, `09:58`): Bold geometric/rounded display sans-serif, `#FFFFFF` fill + **vivid royal blue/indigo inner stroke (`~4–5px`)** + **crisp black outer stroke (`~3–4px`)** + soft black outer drop shadow.
  - **Haachama** (`02:02`, `05:08`): Same display family, `#FFFFFF` fill + **warm gold/mustard inner stroke** + **black outer stroke** + soft shadow.
  - **Subaru** (`06:36`, `09:58`): Same display family, `#FFFFFF` fill + **warm dark espresso/amber-brown inner stroke** + **black outer stroke** + soft shadow.
  - **In-World Books/Signs** (`06:16`, `10:05`, `13:32`): Warm gold/yellow fill or speaker-matched stroke; horizontal width compression (`ScaleX ~75–85%`, e.g., `Cat-loving group / President: Subaru` at `06:36`) so translations fit neatly over Minecraft signs.
  - **Cinematic / Title Text** (`14:30`): Contrasting serif font (`Court case coming (hopefully) soon...`) with thin crisp black stroke + soft shadow.
- **Speaker Roleplay / Imitation Color-Switching:**
  - When Pekora imitates Haachama (`04:18`), the subtitle switches to Haachama's color profile.
  - When Subaru imitates Pekora (`04:48–04:55`), it switches to Pekora's blue stroke + tilted wobble.
- **Simultaneous Multi-Track Text Roles (up to 3–4 concurrent text layers):**
  1. **Spoken Dialogue** (bottom-center or bottom-left shifted clear of the bottom-right Live2D avatar).
  2. **In-Game / Discord Chat Translation** (e.g., `01:22`, `04:36`, `05:58`, `12:51`): Anchored directly over the Japanese Discord screenshot or Minecraft chat box, styled in the **message author's speaker color** even on another streamer's POV!
  3. **In-World Sign / Book / Inventory Translation** (`06:14` `*grabs invisibility potion*` floating next to the chest slot; `06:36` over sign; `10:05` centered over book).
  4. **Editor Commentary / TL Context Notes** (`04:52` `*turns into a duck who smokes 5 packs a day*` top-right; `08:30` `*absolute fail*` tilted above avatar; `09:58` `(Pekora wrote fake signs...)` centered at top of screen; `10:05` `(Pekora wrote this)` smaller translucent/grayish note stacked under book text).
- **Kinetic & Emotive Text Emphasis (Screaming / Panic / Comedy):**
  - Screams (`06:38` `SO LOUD!`, `09:18` `OI, YOU BASTARD!`, `09:42` `HWAAAAAAH!`, `10:57` `BASTARD!`, `11:05` `GUILTY, GUILTY, GUILTY!`, `11:57` `WHAT-`, `14:00` `PEKORA!!!`): **ALL CAPS**, **1.3x–2.0x scale boost**, **static or animated tilt (`±5°–12°`)**, **high-frequency shake/jitter**, and **directional/motion blur** (plus warm outer glow on `HWAAAAAAH!`).
  - Panic/wobble lines (`05:20–05:26` `Scary, scary, scary, scary!`, `04:48` duck voice): **tilted text + continuous wobble/jitter**.

### 4.3 Camera Motion & Live2D Reaction Punch-Ins
- **Instant Live2D Face Punch-In Cuts** (`00:00`, `01:18`, `01:58`, `02:25`, `05:38`, `06:38`, `07:42`, `08:32`, `09:08`, `10:27`, `12:07`): Hard jump-cut crop/zoom (`2.0x–3.0x` scale anchored to the streamer's Live2D corner) to spotlight shocked, laughing, or screaming expressions, then hard-cut back to 1.0x gameplay.
- **Slow Dramatic Ken Burns Zooms** (`00:58–01:03`, `04:00–04:08`, `07:28–07:31`, `09:22–09:25`): Smooth keyframed zoom-in onto a scheming or deadpan face while tension builds.
- **3-Beat Comedic Impact Zoom** (`09:10–09:13`): Three rapid stepped zoom-ins synced to Vine Boom SFX revealing the trap pit.

### 4.4 Multi-Layer Compositing, Meme Skits, PiP & Virtual Avatars
- **Full Multi-Layer Meme Skit Sequence (`00:34–01:03`):**
  - Base gameplay video **desaturated to grayscale** (`saturation: 0`) for flashback feel.
  - Up to **5 simultaneous animated PNG/image layers** stacked over the video: cropped face screenshots, Minecraft carrot blocks PNG, green watering can cutout (animated rotation/tilt), **stock water splash image composited with `Multiply` blend mode + reduced opacity + rotation** (`00:46`), laser beam PNG, skull emoji, red highlight oval, popping cartoon eyes, speech bubble with Trollface, and tracked VTuber face cutouts pasted onto a Joker movie meme (`01:00`).
- **Persistent Picture-in-Picture (PiP)** (`01:05–01:55` top-right reference build window; `05:04–05:13` bottom-right burning-tower playback window).
- **Virtual Collab Avatar Overlay (`01:52–03:10`):** Haachama is on Discord voice only (absent from Pekora's raw VOD). The editor composites a **transparent PNG/Live2D Haachama portrait in the bottom-left** mirroring Pekora's bottom-right Live2D, animating/fading it cleanly with scene transitions.
- **Sticker / Emoji Pops (`02:53`):** `😳` emoji popping up next to Pekora's head.

### 4.5 Visual Effects, Color Grading & Transitions
- **Color & Mood Filters:** Grayscale flashback (`00:38`), high-contrast B&W / cursed invert horror face (`00:56`), red horror color tint (`00:58–01:03`), dim/darken overlay (`14:30`).
- **Stylized Frame Overlays:** Rough torn/brush black vignette border (`03:11–03:24`) signifying "recorded prank video".
- **Transitions:** Hard cuts (primary), smooth cross-dissolves (`03:38`, `09:06`), dip-to-black (`01:04`, `03:52`), **TV static / glitch noise transition** (`03:24`), zoom/motion-blur whip impact (`05:14`), master fade-out across all layers simultaneously (`03:16`).

### 4.6 Audio Design, Music & Mixing
- **Multi-Source Dialogue Balancing:** Blending 3 VTubers with wildly different raw stream levels and huge scream spikes (`13.6 LU` range) without harsh clipping or jarring cut pops.
- **Custom BGM Layering & Ducking:** Swapping BGM to match emotional beats (cheerful building montage, sneaky trap narration, eerie horror drone on Joker speech & death-screen stare, upbeat outro music) while keeping Japanese voiceover intelligible.
- **Punctuation SFX:** Vine booms (`00:42`, `09:10–09:13`), comedic impacts, static bursts (`03:24`), silence drops for comedic deadpan (`09:22`).

### 4.7 Branded Outro & YouTube End-Screen Layout (`14:32–14:47`)
- Looping/animated background clip + animated sliding/bouncing mascot sticker + custom outro BGM + **YouTube End-Screen slot labels** (`Source`, `My TLs`) aligned to YouTube's official end-screen card safe zones.

---

## 5. Expanded Feature Specification — Pro VTuber Clipping NLE & Subtitle Studio

To let Senpai **easily and quickly** produce clips at or above `AWo0QBsMPVk` quality—without fighting a clumsy UI—the rewrite MUST expand ClippaClippa from a subtitle-only burner into a **purpose-built VTuber Clipping NLE + Kinetic Subtitle Studio**.

### 5.1 Media Bin, Multi-POV Ingestion & Asset Library
- **Multi-Source Project Bin:** Import unlimited video VODs, image/PNG cutouts, transparent WebM/GIF stickers, audio/BGM tracks, and SFX clips into organized folders/tags (`VODs`, `Avatars`, `Memes`, `SFX`, `BGM`, `Overlays`).
- **Source Trimmer / Subclipper:** Preview any raw VOD in a Source Monitor, mark `In` (`I`) and `Out` (`O`) points, and insert/append directly to the timeline without dragging a 4-hour VOD onto the main canvas.
- **Multi-POV Auto-Sync & Multicam Switcher:**
  - Sync 2–8 VTuber POV VODs automatically via **audio cross-correlation** (matching shared game/Discord audio) or manual **sync marker / in-game clock offset** (e.g., Subaru's stream clock `21:35:04` vs Pekora's POV).
  - **Multicam / POV Angle Switching Mode:** View synced POVs in a grid or switch active camera angle with hotkeys (`Shift+1`–`Shift+8`) while playing back—automatically inserting clean video+audio cuts across POVs!
  - Option to switch **video-only** (keep Speaker A's audio while showing Speaker B's POV) or **video + audio** together.
- **Background Proxy Generator:** Optional one-click lightweight edit proxies (e.g., 720p intra-frame/low-GOP H.264/ProRes Proxy) so scrubbing 5+ long 1080p60 VODs simultaneously stays instant (<16 ms seek) while final export always reads original full-res media.
- **Persistent Global Asset Library:** Cross-project library for frequently used VTuber Speaker Kits, transparent avatar PNGs, SFX soundboards, BGM loops, meme overlays, and intro/outro templates.

### 5.2 Multi-Track Non-Linear Timeline
- **Unlimited Typed Tracks (Reorderable, Lockable, Mute/Solo, Hide, Collapsible Height):**
  - **Video / Overlay Tracks (`V1..Vn`):** Video clips, cropped PiPs, PNG/WebM/GIF cutouts, solid/gradient generators, frame/vignette overlays, compound clips.
  - **Adjustment / FX Tracks (`FX1..FXn`):** Apply color grading, grayscale flashback, red horror tint, vignette, blur, or dip-to-black across all tracks beneath.
  - **Subtitle / Typography Tracks (`S1..Sn`):** Dialogue, Secondary/Overlap Dialogue, Chat/Sign/Book Translations, Editor Notes/Actions.
  - **Audio Tracks (`A1..An`):** Source Dialogue tracks (linked or unlinked from video), BGM, SFX, Voiceover.
- **Real-Time Audio Waveforms:** GPU-rendered multi-resolution audio peak waveforms cached on disk; toggleable logarithmic/dB scale; optional silence/speech highlight bands for rapid subtitle timing.
- **Precision Editing Tools:**
  - Select/Move (`V`), Razor/Blade (`C` / `Ctrl+B`), Ripple Edit/Delete (`Shift+Delete`), Slip/Slide, Trim handles, Box/Marquee multi-select (`Shift+Click`, `Ctrl+Click`, drag-select), Link/Unlink Video+Audio (`Ctrl+L`), Group & Compound Clips (`Ctrl+G`).
  - **Magnetic Snapping (`S` toggle):** Snap to playhead, clip edges, subtitle edges, markers, and detected audio onset peaks.
  - **Timeline Markers (`M`):** Color-coded named markers with notes (e.g., `"Jump scare"`, `"POV switch"`, `"Vine boom"`, `"Chapter card"`).
  - **Speed & Time Remapping:**
    - Constant speed (`0.1x–32x`), **Speed Ramps** (keyframed velocity curves with smooth ease), Reverse, and **Freeze Frame** (`Shift+F`, insert hold frame for comedic deadpan!).
    - Explicit **"Preserve Pitch" toggle** per clip: `ON` for natural slight speed-ups, `OFF` for comedic chipmunk fast-forward montages (`13:43`).

### 5.3 Next-Generation Subtitle & Kinetic Typography Engine (100% WYSIWYG)
- **Rich Multiline & Inline Span Editing:**
  - True multiline editor (`Shift+Enter` for newline, `Enter` or `Ctrl+Enter` to commit & chain).
  - **Per-word / per-character inline overrides** within a single subtitle block (e.g., highlight one word in red/gold, italicize one phrase, scale up one word, or apply shake only to `PEKORA!!!`).
  - Full Unicode, Emoji (color emoji rendering), CJK + Latin mixed typography with per-script fallback font and optional **Ruby / Furigana** annotations.
- **Complete Typography & Layer Stack (Exact Nekomikuri Fidelity):**
  - Font family (system + project-bundled `.ttf`/`.otf`), weight (`100–900`, not just bold boolean), italic, underline, strikethrough, **case transform** (`None`, `UPPERCASE`, `lowercase`, `Title Case`).
  - Fill: Solid color, **linear/radial gradient fill**, opacity.
  - Geometry: Font size, **`ScaleX` / `ScaleY` (%)** (for condensed sign/book translations like `06:36`), line height, letter spacing, **rotation (`-360°..+360°`)**, **shear/skew (`X`/`Y`)**, max wrap width with smart balanced line-wrapping (prevents ugly orphan single-word second lines!).
  - **Unlimited Ordered Strokes:** Each stroke has `width`, `color`, `opacity`, `join` (`round` | `bevel` | `miter`), `blur` (soft halo stroke!), and `offset`—making classic VTuber **Triple-Layer styling** (White Fill → Colored Inner Stroke → Black Outer Stroke → Soft Shadow) effortless and crisp at any resolution.
  - **Unlimited Drop Shadows & Glows:** Independent `offset_x`, `offset_y`, `blur`, `spread`, `color`, `opacity`, plus true colored `outer_glow` and `neon_glow`.
  - **Background Box:** Color, opacity, rounded corners, independent `pad_top/bottom/left/right`, border width/color, optional backdrop blur (frosted glass for Discord/chat covers!).
- **Speaker Profiles & Track Roles (Built for VTuber Clips):**
  - **Speaker Kit Profiles:** Store Name, Hotkey (`1–9`), Timeline Badge Color, Avatar Icon, Full Typography Style (multi-stroke/colors/font), Default Screen Anchor, and Optional Default Scream Override Style.
  - **One-Key Imitation / Quote Swap:** Assign a secondary speaker's style to a line without losing track organization (`Alt+1..9`).
  - **Smart Avatar Safe-Zone Avoidance:** Define per-project or per-POV avatar keep-out rectangles (e.g., bottom-right Live2D corner). Dialogue tracks can auto-shift or constrain max width so subtitles NEVER collide with the VTuber's face!
  - **Smart Collision / Stacking:** When two subtitles overlap on the same or paired dialogue tracks, automatically stack the second line cleanly above the first (with configurable gap) unless custom-positioned.
  - **Track Role Presets:**
    - *Spoken Dialogue* (bottom-center / avatar-safe)
    - *Chat / Sign / Book TL* (click-anywhere canvas placement, corner scale/rotate handles, optional pinned-to-frame motion keyframes!)
    - *Editor Note / Action* (`*action*` / `(TL note)` top-center or subtly stacked)
    - *Title / Chapter Card* (center-screen serif/display)
- **Continuous Procedural Motion & Emotive Macros (Beyond Entry/Exit):**
  - **Entry & Exit Animations** (all 100% matching in preview & export): Fade, Slide (L/R/T/B), Elastic Pop / Scale, Bounce, Drop, Blur In/Out, Rotate In/Out, Wipe, **Typewriter** (character-by-character or word-by-word with optional typing SFX!), **Karaoke / Word-Highlight** (using Whisper word timestamps!).
  - **Continuous Loop / Emphasis Modifiers:**
    - **Shake / Jitter** (`amplitude_x`, `amplitude_y`, `rotation_jitter`, `frequency_hz`, random seed)
    - **Wobble / Drunk Tilt** (slow sinusoidal rotation + sway)
    - **Pulse / Heartbeat**, **Float / Bob**, **Wave** (per-character vertical wave), **Rainbow / Hue Cycle**
    - **Directional / Motion Blur** (static angle or auto-coupled to shake/slide velocity!)
  - **1-Click "Scream Mode" Macro (`Ctrl+Shift+S`):** Instantly transforms selected subtitle(s) into scream emphasis (ALL CAPS + 1.5x scale + slight random tilt + Shake + subtle Motion Blur — fully customizable as a reusable Emphasis Preset!).
- **High-Speed Subtitling & AI Transcription Workflow:**
  - **Live Spotting Mode:** Hold a hotkey while listening to paint subtitle start/end live on the timeline; tap `I`/`O` to clamp selected subtitle to playhead; auto-snap edges to waveform speech onset/offset.
  - **Upgraded Local AI Transcription Engine:**
    - Pluggable backends (`faster-whisper` / `whisper.cpp` / `insanely-fast-whisper`) with **Silero VAD** (eliminates silence hallucinations & bad timestamps), **word-level timestamps** (enables instant splitting, karaoke timing, and exact scream alignment!), model picker (`large-v3-turbo`, `large-v3`, `medium`, Kotoba-Whisper for Japanese VTubers!), and **auto-split by max character count / duration**.
    - **Subtitle Translation Helper Workflow:** Import/transcribe Japanese on Track `JP (Reference)` (optionally hidden in render) and type English on Track `EN (Main)` side-by-side in a dual-column translation table, with optional LLM/API draft assist hook.

### 5.4 Camera Transform, Keyframing, PiP & Virtual Avatars
- **Universal 2D Transform & Compositing on Every Visual Clip/Overlay:**
  - `position_x`, `position_y`, `scale_x`, `scale_y` (uniform lock toggle), `rotation`, `anchor_x`, `anchor_y`, `opacity`.
  - **Crop & Mask:** Left/Right/Top/Bottom edge crop, rounded corner radius, edge feathering, circular/ellipse/rectangle masks (for face cutouts & PiPs!).
  - **Blend Modes:** `Normal`, `Multiply` (essential for white-background stock memes like `00:46`!), `Screen`, `Overlay`, `Add`, `Darken`, `Lighten`, `Difference`.
  - **Chroma Key / Luma Key:** One-click green-screen / white-background / black-background removal (with spill suppression & tolerance) so editors can drop meme clips/overlays straight onto the timeline!
- **Full Keyframe Animation Engine:**
  - Keyframe ANY numeric/color property (transform, crop, opacity, effect intensity, subtitle position/scale/rotation, audio volume).
  - **Curve / Graph Editor:** `Hold` (instant jump cut), `Linear`, `Ease In`, `Ease Out`, `Ease In-Out`, `Cubic Bezier` handles, `Elastic/Bounce` presets.
  - **Pinned-to-Screen / Basic Motion Tracking (Stretch/Pro):** Optional 2-point planar/point tracker to pin a meme face PNG (e.g., Joker skit at `01:00`) or floating caption onto a moving target in the video!
- **VTuber-Specific Camera Macros (Making `AWo0QBsMPVk`-style Edits Effortless):**
  - **Live2D "Avatar Focus Zone" per Source VOD:** Mark a streamer's Live2D bounding box once on their VOD source. Then:
    - **1-Click Reaction Punch-In (`Z`):** Splits clip at playhead/range and applies an instant jump-cut close-up framed perfectly on their Live2D face!
    - **1-Click Dramatic Ken Burns Zoom:** Applies a smooth keyframed zoom-in from full screen to their Live2D face (like `04:00–04:08` and `09:22–09:25`)!
    - **1-Click 3-Beat Impact Zoom Macro:** Splits a clip into 3 stepped zoom levels (`1.3x → 1.7x → 2.2x`) synced to 3 beat markers / Vine Boom SFX (like `09:10–09:13`)!
  - **1-Click Picture-in-Picture (PiP) Presets:** Snap any clip to Top-Right / Top-Left / Bottom-Right / Bottom-Left corner with optional crop, border stroke, rounded corners, and drop shadow (`01:14`, `05:06`).
  - **Split-Screen / Dual-POV Templates:** Instant 2-way or 3-way layout presets with optional divider lines and speaker name badges.
  - **Reactive Virtual Avatar System (Discord Collab Overlay — `01:52–03:10`):**
    - Assign a static PNG (or idle/talking PNG pair, or transparent WebM) to a Speaker/Audio Track.
    - Configure **Audio-Reactive Behavior:** Auto-pop/bounce (`scale`/`translateY`) when that speaker's audio or subtitle track is active, and optional subtle dim/desaturate when silent!

### 5.5 Visual Effects, Color Grading & Transitions
- **Clip & Adjustment Layer FX Stack (GPU Shaders, Keyframeable):**
  - **Color & Mood:** Saturation / Grayscale (flashbacks `00:38`), Brightness, Contrast, Exposure, Temperature/Tint, **Colorize / Duotone Tint** (red horror tint `00:58`), Invert, Posterize, Edge-Detect / Cursed High-Contrast (`00:56`), Hue Shift.
  - **Blur & Distortion:** Gaussian Blur, **Directional Motion Blur**, **Radial Zoom Blur** (scream impact!), Chromatic Aberration, Glitch/RGB Split/Scanlines, Pixelate/Mosaic (with mask support for censoring!), **Camera Shake / Earthquake** (per-clip procedural shake!).
  - **Framing & Overlays:** Procedural Vignette (soft or rough/animated), PNG/Video **Frame Border Overlays** (e.g., torn recorded-video brush frame `03:11`), Drop Shadow (on PiP/PNG cutouts).
- **Clip & Scene Transitions (Drag-and-Drop Between Clips or Clip Edges):**
  - Cross-Dissolve (`09:06`), Dip to Black (`01:04`, `03:52`), Dip to White (flash), Slide/Push, Whip-Pan / Zoom-Blur (`05:14`), **TV Static / Glitch Noise Transition** (`03:24`, with optional linked static SFX!), Iris/Wipe.

### 5.6 Multi-Track Audio Mixing, Ducking, SFX & Loudness
- **Per-Track Mixer Strip:** Volume fader (`-∞` to `+24 dB`), Pan (`L/R`), Mute, Solo, Live Peak + LUFS Meter, Pan/Volume Keyframe Automation line directly on timeline clips.
- **Seamless Cut Hygiene:** Configurable **Auto-Micro-Crossfade** (`5–20 ms`) on dialogue cuts to guarantee zero clicks/pops during rapid POV ping-pong.
- **VTuber Scream Protection & Broadcast Loudness Chain (Per-Track & Master Bus):**
  - **High-Pass Filter** (80–120 Hz rumble removal)
  - **Dynamics Compressor** (ratio, threshold, attack, release — keeps quiet mumbling audible and tames scream spikes)
  - **Brickwall True-Peak Limiter** (`-1.0 dBTP` ceiling — eliminates the `+0.36 dBTP` clipping measured in the reference video!)
  - **Auto-Ducking (Sidechain):** BGM track automatically ducks by configurable dB (e.g., `-10` to `-16 dB`) with smooth attack/release whenever Dialogue tracks exceed threshold.
  - **Export Loudness Normalization:** Optional EBU R128 two-pass normalization targeting YouTube's `-14.0 LUFS` / `-1.0 dBTP` standard.
- **Comedic Audio FX (Per-Clip / Keyframeable):**
  - Pitch Shift (semitones) & Pitch-Unlocked Speed Ramps (chipmunk fast-forward)
  - Low-Pass / Muffled ("underwater / outside the room / flashback"), Telephone / Radio Bandpass, Reverb / Hall Echo (dramatic monologue), Bleep / Censor Tone Generator (`1000 Hz` sine over muted range).
- **Quick SFX Soundboard & BGM Browser:** Dockable panel with instant hover/click audio preview, tags/favorites, and **1-click / hotkey drop at playhead** onto the SFX track.

### 5.7 Templates, Channel Kits & Export Extras
- **Outro / End-Screen Builder:** Save reusable multi-layer outro templates (looping BG, animated mascot overlay, outro BGM, styled labels) with toggleable **YouTube End-Screen Safe-Area Guides** (`16:9` card & subscribe circle positions).
- **Portable Channel / VTuber Kits (`.clippakit`):** Bundle Speaker Profiles + Fonts + Avatar PNGs + SFX favorites + Intro/Outro templates for instant reuse across every clip.
- **Aspect Ratio & Shorts Repurposing:** Project canvas presets (`16:9` 1080p/1440p/4K, `9:16` Shorts/TikTok, `1:1`), plus toggleable safe-zone guides (YouTube player controls, Shorts UI overlay, End Screen cards).
- **Thumbnail Frame Grabber:** Export any timeline frame (with or without subtitles/overlays) as lossless PNG.
- **Batch / Queue Export & Presets:** Named render presets (`YouTube 1080p60 High`, `YouTube 1440p60`, `Draft Preview Fast`, `Transparent Subtitles ProRes 4444`, `ASS/SRT Only`), hardware encoder auto-detection (NVENC/AMF/QSV/VideoToolbox), render-range selection (Full Timeline vs In–Out Work Area), and Cancel Render support.

---

## 6. UI/UX Redesign — Fast, Joyful VTuber Clipping Workflow

Fixing why the v1 UI felt terrible to use is just as important as adding NLE features:

### 6.1 Ergonomic Workspace & Mode Switching
- **Resizable, Dockable Split-Pane Layout** (layout state persisted across sessions):
  - **Top-Left:** Tabbed **Media Bin / Asset Soundboard / Subtitle Script Table / Speaker & Style Kits**.
  - **Top-Center:** **Program Viewer** (zoomable `25%–400%` + Fit, pannable, interactive on-canvas bounding boxes with drag/scale/rotate/crop handles, smart snap alignment guides, safe-zone toggles, optional Side-by-Side Source/Multicam Monitor).
  - **Top-Right:** Context-Sensitive **Inspector** (clean collapsible cards showing ONLY controls relevant to the selected item: Subtitle Style & Kinetic FX, Clip Transform & Keyframes, Visual FX Stack, Audio Dynamics, or Project Settings).
  - **Bottom (Full Width):** **Multi-Track Timeline** with waveforms, track headers, keyframe lane expansion, audio meters, and minimap scrollbar.
- **Dedicated Workspace Presets (1-Click / `F1–F4`):**
  - `F1` **Cut & Sync** (Large Source + Multicam + Timeline)
  - `F2` **Subtitle & Translate** (Expanded Script Table + Waveform-Zoomed Timeline + Compact Style/Speaker Bar + Program Viewer)
  - `F3` **Composite & FX** (Expanded Viewer + Keyframe Graph + FX/Asset Library)
  - `F4` **Audio & Export** (Expanded Mixer + Loudness Meters + Timeline)

### 6.2 Zero-Friction Interaction Rules
- **Zero `alert()` / `prompt()` Popups:** Every rename is inline double-click; confirmations are crisp custom dialogs or undoable actions with non-blocking toast notifications (`"Track deleted — Undo"`).
- **Command Palette (`Ctrl+K`):** Fuzzy-search every action, effect, transition, speaker, SFX, and shortcut.
- **Unified Transactional Undo/Redo (`Ctrl+Z` / `Ctrl+Shift+Z` / `Ctrl+Y`):** Every single mutation—typing, dragging, styling, keyframing, cutting, audio gain, speaker editing—pushes an atomic undo command (with drag/slider coalescing so dragging a slider creates 1 undo step, not 200), plus a visible History Panel.
- **Keyboard-First Editing (Customizable Keymap + Premiere/Resolve/Aegisub Presets):**
  - `J / K / L` shuttle playback (reverse / pause / forward, tap repeatedly for `2x / 4x`)
  - `Space` play/pause, `,` / `.` frame step, `I` / `O` mark in/out
  - `C` / `Ctrl+B` razor cut, `V` select, `S` toggle snap, `M` add marker
  - `Enter` add subtitle at playhead, `Ctrl+Enter` commit & chain next subtitle, `Shift+Enter` newline
  - `1–9` assign speaker (or `Alt+1–9` while focused in text input!)
  - `Ctrl+Shift+S` Scream Mode macro, `Z` Avatar Punch-In macro
  - `Ctrl+Space` play around playhead (2s pre-roll), `Tab` / `Shift+Tab` jump next/previous subtitle block

---

## 7. Unified Rendering & Engine Architecture Blueprint

*(Language-agnostic specification ready for whichever implementation language Senpai selects for the rewrite.)*

### 7.1 Single Source of Truth Compositor (Eliminating Preview ≠ Export Forever)
- **Unified Scene Graph & Frame Evaluator:** Both the live desktop viewport and the final video exporter evaluate the EXACT same scene graph function `render_frame(project, time_ns, target_surface)`:
  1. Decode active video frames at `time_ns` (hardware-decoded via FFmpeg `libavcodec`/NVDEC/D3D11VA/VAAPI/VideoToolbox, using proxies during preview and original files during export).
  2. Apply per-clip crop, transform matrix, color grading shaders, blur/glow/shake/glitch shaders, and blend modes onto GPU textures.
  3. Evaluate active adjustment layers & transitions.
  4. Rasterize active subtitles using a **single high-precision vector text & layout engine** (HarfBuzz shaping + FreeType/Skia/DirectWrite/CoreText + proper multi-stroke miter/round dilation + real Gaussian shadows/glows + per-word/per-char kinetic transforms + color emoji) onto GPU textures, composited in track Z-order.
  5. **Preview path:** Present GPU texture directly to the viewport swapchain (`60/120fps` zero-copy).
  6. **Export path:** Read rendered frames (or pass GPU surfaces directly to hardware encoder / pipe raw RGBA/NV12 frames to FFmpeg/libav) + mix multi-track 32-bit float audio graph (with real-time DSP: HPF, compressor, sidechain ducking, pitch/speed, limiter, crossfades) into the muxer.
- **Subtitle-Only & ASS Export Parity:**
  - Transparent export (`ProRes 4444` / `VP9 Alpha` / `PNG Sequence`) simply omits base video layers while keeping the exact GPU subtitle compositor (preserving every glow, blur, shake, background box, and font 1:1!).
  - `.ass` export translates supported styles/multi-strokes/positions/tags cleanly with clear warnings for GPU-only shader effects (like chromatic aberration or directional motion blur).

### 7.2 Performance & Reliability Requirements
- **Zero Idle Churn:** Render only on state change, pointer interaction, or active playback ticks.
- **Frame Cache & Predictive Prefetch:** LRU decoded frame cache + background pre-decoding ahead of the playhead for stutter-free playback across multi-POV cuts.
- **Asynchronous Disk-Backed Waveform & Thumbnail Caches:** Instant timeline zoom/scroll even on 6-hour VTuber VODs.
- **Crash-Safe Autosave & Journal:** Atomic write-to-temp-and-rename autosave every 30s + dirty recovery prompt on startup.

---

## 8. Core Data Model & Project Schema (`.clippa` v2)

```yaml
Project:
  version: "2.0"
  metadata: { title, created_at, updated_at }
  canvas: { width: 1920, height: 1080, fps: 60, sample_rate: 48000, background: "#000000" }
  media_assets:
    - id, name, type (video | audio | image | sticker | font), path, proxy_path
      metadata: { duration_ns, width, height, fps, channels, sample_rate }
      sync_offset_ns: 0                  # Multi-POV alignment offset
      avatar_focus_rect: { x, y, w, h }  # Saved Live2D punch-in bounding box
      safe_zones: [{ x, y, w, h }]       # Live2D keep-out regions for subtitles
  speakers:
    - id, name, hotkey (1..9), badge_color, avatar_asset_id
      style: SubtitleStyle
      scream_override: Partial<SubtitleStyle>
  tracks:
    - id, name, kind (video | overlay | adjustment | subtitle | audio)
      role (dialogue | chat_tl | sign_tl | editor_note | bgm | sfx | main_video | pip | avatar)
      visible, muted, solo, locked, height_px
      default_style: SubtitleStyle?
      audio_bus: { gain_db, pan, hpf_hz, compressor, limiter, duck_from_track_ids[] }
  clips:
    - id, track_id, kind (video | image | audio | subtitle | adjustment | compound)
      timeline_start_ns, duration_ns
      source_asset_id?, source_in_ns?, speed_curve?, preserve_pitch: bool
      linked_clip_id?, group_id?
      transform: { x, y, scale_x, scale_y, rotation, anchor_x, anchor_y, opacity }
      crop: { left, right, top, bottom, radius, feather }
      blend_mode: normal | multiply | screen | overlay | add | darken | lighten
      effects: [EffectNode]              # Ordered shader/audio DSP stack
      keyframes: { property_path: [Keyframe(time_ns, value, easing)] }
      transition_in?: TransitionNode
      transition_out?: TransitionNode
      # For subtitle clips:
      subtitle?: {
        text, spans: [InlineSpanOverride], speaker_id?, style_override?
        procedural_motion: [Shake | Wobble | Wave | Pulse | Float]
        reveal_mode: none | typewriter_char | typewriter_word | karaoke_word
        word_timestamps?: [{ word, start_ns, end_ns }]
      }
      # For reactive avatar clips:
      avatar_reactive?: { source_audio_track_id, bounce_scale, bounce_y, dim_when_silent }
  markers:
    - id, time_ns, label, color, note
```

*(Full backwards-compatible importer MUST read v1.0 / v1.1 `.clippa` files cleanly, mapping legacy tracks, speakers, subtitles, styles, and video path directly into v2.)*

---

## 9. Feature Priority & Implementation Milestones

| Phase | Milestone | Deliverable Capability |
|---|---|---|
| **M1 — Foundation & Core Engine** | Unified GPU compositor, FFmpeg decode/encode, audio playback/waveform engine, resizable workspace shell, transactional undo/redo, `.clippa` v1/v2 loader | Smooth scrubbing & 1:1 WYSIWYG playback/export of trimmed multi-clip timelines with waveforms |
| **M2 — Pro VTuber Subtitle Studio** | Full typography stack (unlimited strokes/shadows/glows/bg box/scaleX/rotation/spans), Speaker Kits, Avatar Safe-Zones, Scream Mode & procedural Shake/Wobble/Motion Blur, waveform-snapped spotting, Whisper+VAD word-timestamp transcription | Effortless creation of Nekomikuri-tier kinetic multi-speaker subtitles with zero preview/export mismatch |
| **M3 — Multi-POV, Camera & Compositing** | Multi-POV audio sync + multicam switcher, keyframe graph editor, 1-click Live2D Avatar Punch-In / Ken Burns / 3-Beat Zoom macros, PiP presets, blend modes (`Multiply`, etc.), chroma/luma key, reactive virtual collab avatar | Full multi-POV storytelling, reaction punch-ins, and meme skit compositing (`00:34–01:03`, `01:52–03:10`) |
| **M4 — Visual FX, Audio Mixing & Polish** | Adjustment layers, color/horror filters, torn vignette & TV static transitions, speed ramps (with chipmunk toggle), auto-ducking BGM, scream compressor/limiter + `-14 LUFS` export, SFX soundboard, Outro templates & Channel Kits | Complete end-to-end production of `AWo0QBsMPVk`-grade VTuber clips inside one fast native app |
