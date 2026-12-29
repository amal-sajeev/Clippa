# Sony Vegas Pro & Final Cut Pro — Intuitive NLE Features & Controls Compendium for ClippaClippa v2

> **Goal:** Make **ClippaClippa v2** feel so fast, tactile, and intuitive that a Sony Vegas Pro editor can cut, retime, animate, mix audio, and grade high-effort clips (including multi-hour 4K/1080p60 VODs) without ever needing to open or learn another NLE — combining **Vegas Pro's direct-on-timeline physicality** with **Final Cut Pro's zero-friction speed accelerators**, all backed by ClippaClippa's crash-free Blood + C++20 + WebView2 engine.

**Status Legend (vs. ClippaClippa v2 Today):**
- `✅ Built` — Already implemented in ClippaClippa v2
- `🟡 Partial` — Foundation exists; needs UI controls, gestures, or export parity
- `🆕 Planned` — New capability to add (prioritized `P0` High Impact → `P2` Nice-to-Have)

---

## 1. Direct Timeline Manipulation & Tactile Clip Handles

Vegas Pro's greatest superpower is that **almost every frequent edit happens directly on the clip with a mouse gesture** instead of hunting through menus or switching tools. Pairing those handles with Final Cut Pro's one-key top-and-tail trims eliminates 80% of repetitive mouse travel.

| # | Feature / Control | Origin | Gesture / Shortcut | Why It Feels Magical | Status | Clippa v2 Architecture Fit |
|---|---|---|---|---|---|---|
| 1.1 | **Corner Fade-In / Fade-Out + Fade Curve Shapes** | Vegas + FCP | Drag top-left / top-right corner inward; **right-click fade** to pick `Linear`, `Fast`, `Slow`, `Smooth (S-Curve)`, `Sharp` | Instant audio de-popping and cinematic video dissolves without opening a single panel. | `🟡 Partial` | Corner drag exists in `timeline.js`; add per-fade `fade_in_curve` / `fade_out_curve` in `model.blood`, right-click curve picker, and live `ms` tooltip during drag. |
| 1.2 | **Automatic Cross-Dissolve / Crossfade on Overlap** | Vegas | Drag one clip horizontally over another on the same track; toggle **Auto-Crossfade (`Ctrl+Shift+X`)** | Overlapping two clips immediately draws an X-shaped crossfade zone (video dissolve + equal-power audio crossfade). Dragging any transition preset onto the overlap swaps the dissolve for a Whip/Zoom/Wipe! | `🆕 P0` | Detect same-track clip overlaps in `timeline.js` & `compositor.blood`; blend both layers over the overlap span (`fade_curve` + transition shader) and crossfade audio in FFmpeg `acrossfade`. |
| 1.3 | **`Ctrl + Drag` Event Edge = Time Stretch / Speed Change** | Vegas | Hold **`Ctrl`** + drag left/right edge of any video or audio clip (cursor switches to wavy stretch icon) | Dragging inward speeds up (`2.0×`); dragging outward slows down (`0.5×`) with live speed badge (`1.45×`) right on the clip. Zero modal dialogs. | `🆕 P0` | `TimelineClip.speed_rate` & `preserve_pitch` already exist in `model.blood`! Wire `Ctrl+Trim` in `timeline.js` to adjust `speed_rate` (`0.1×–8.0×`), show wavy edge cursor + live rate badge, sync `video.playbackRate` in preview and `atempo`/`setpts` on export. |
| 1.4 | **Top-Edge Event Gain (Audio) & Opacity (Video) Handle** | Vegas | Hover top edge of any clip until hand/line cursor appears; drag vertically up/down | Instantly lower a loud SFX clip by `-6 dB` or dim an overlay image to `60%` opacity directly on the timeline without keyframes or Inspector clicks. | `🆕 P0` | `clip.gain_db` and `clip.opacity` already exist in `model.blood`! Add a 5px top-edge drag bar on `.tl-event` with live dB / `%` HUD readout. |
| 1.5 | **One-Key Trim Start / Trim End to Playhead ("Top & Tail")** | FCP | **`Alt + [`** (trim clip start to playhead) / **`Alt + ]`** (trim clip end to playhead) | Cuts out dead air before or after a line in a single keypress instead of `S` → click → `Del` → close gap. | `🆕 P0` | Pure editorial action in `editorial.blood` + `app.js` (~30 lines); optionally auto-ripples when Auto-Ripple is active. |
| 1.6 | **Slip, Slide & Roll Edits (Mouse Modifiers)** | Vegas + FCP | **Slip** (`Alt + Drag` middle): shift source media inside fixed bounds.<br>**Slide** (`Ctrl+Alt+Drag` middle): move clip while trimming neighbors.<br>**Roll** (`Ctrl+Alt+Drag` shared edge): move cut point between two touching clips. | Fine-tune exact reaction timing or comedic beats without breaking surrounding sync or leaving accidental 1-frame gaps. | `🆕 P1` | Modify `source_in_ms` (Slip) or adjacent `end_ms`/`start_ms` pairs (Roll/Slide) in `timeline.js` with live split-frame preview HUD. |
| 1.7 | **Range Selection Tool (`R`)** | FCP | Hold or tap **`R`**, drag across any slice of a clip or timeline (`A` returns to Select) | Select just the 1.2s cough or music swell inside a clip and press `Del` to remove it, drag volume down for an instant 4-keyframe dip, or export just that range — no manual splitting required. | `🆕 P0` | Add `toolMode: "select" | "range"` in `timeline.js`; render highlighted range overlay across the targeted clip/track with context actions (`Delete`, `Ripple Delete`, `Duck Volume`, `Loop Range`). |
| 1.8 | **Disable / Mute Individual Event (`V`)** | FCP + Vegas | Select any clip, caption, or FX → press **`V`** (dims event to 35% opacity on timeline) | Non-destructively A/B test a meme, subtitle line, color grade, or sound effect without deleting it. | `🆕 P0` | Add `disabled: bool = false` on `TimelineClip` & `SubtitleEntry` in `model.blood`; skip in `preview.js` & `compositor.blood`. |
| 1.9 | **Event Switches: Reverse, Loop-on-Extend, Freeze Frame, Disable Resample** | Vegas + FCP | Right-click clip → `Switches` (or **`Shift + H`** for Hold/Freeze Frame) | Instant comedic rewind (`Reverse`), seamless BGM/ambient extension (`Loop`), sharp 60fps gameplay without Vegas's notorious ghosting (`Disable Resample` as default!), and dramatic freeze-frame punchlines (`Shift+H`). | `🆕 P1` | Add `reversed: bool`, `loop_extend: bool`, `freeze_frame_ms: Option<i64>` in `model.blood`; FFmpeg `reverse`/`areverse` on export & canvas frame-hold in preview. |
| 1.10 | **Cross-Track Drag, Split (`S`), Magnetic Snap (`F8`), Corner Fades** | Vegas | `S`, `F8`, direct drag | Core Vegas muscle memory already working smoothly. | `✅ Built` | Already implemented in `timeline.js` & `editorial.blood`. |

---

## 2. Speed Ramping & Retiming (Final Cut Pro + Vegas Pro Hybrid)

Final Cut Pro's **Retime Editor** is widely considered the fastest, cleanest speed-ramping UX in any NLE; Vegas Pro's **Velocity Envelope** adds effortless negative-speed reverse ramps. Combining both gives ClippaClippa best-in-class time control.

| # | Feature / Control | Origin | Gesture / Shortcut | Why It Feels Magical | Status | Clippa v2 Architecture Fit |
|---|---|---|---|---|---|---|
| 2.1 | **Inline Retime Bar (`Ctrl + R`) + Blade Speed (`Shift + B`)** | FCP | Press **`Ctrl + R`** on a clip to reveal its color-coded speed bar (`100%` neutral, `<100%` amber slow-mo, `>100%` blue fast-mo, `Hold` red). Press **`Shift + B`** at the playhead to split into independent speed zones without cutting the clip! | Speed up boring walking footage to `400%`, blade at the punchline, drop to `40%` slow-mo, blade again, return to `100%` — all inside one unified clip. | `🆕 P0` | Add `speed_segments: Vec<SpeedSegment>` (`start_src_ms`, `rate`, `ramp_ms`) on `TimelineClip`. Render a compact 18px header ribbon directly atop the clip when Retime Bar is open. |
| 2.2 | **Draggable Speed Transition Ramps (Ease Between Speeds)** | FCP | Drag the shaded ramp divider between two speed segments wider/narrower | Smoothly accelerates or decelerates between `100% → 400% → 25%` instead of jarring instant speed snaps. | `🆕 P0` | Integrate piecewise cubic speed curve in `eval_clip_source_time(clip, local_ms)` (shared 1:1 between `preview.js` and `compositor.blood`). |
| 2.3 | **Vegas Velocity Envelope Mode** | Vegas | Right-click clip → `Envelopes → Velocity` (green curve from `-100%` reverse through `0%` freeze to `1000%` fast) | Lets you draw continuous smooth velocity curves including smooth slow-down → freeze → reverse rewind transitions. | `🆕 P1` | Shares the exact same `speed_segments` / `velocity_points` time-remap evaluator as 2.1 so both UIs stay 100% compatible! |
| 2.4 | **One-Click Retime Presets & Instant Replay** | FCP | Retime bar dropdown: `25%`, `50%`, `150%`, `200%`, `400%`, `Hold Frame (Shift+H)`, `Reverse`, `Ramp to 0%`, `Instant Replay (Play → Rewind → 50%)` | One click builds comedic instant replays or slow-mo drops that normally take 2 minutes of slicing. | `🆕 P1` | Generator helpers that stamp editable `speed_segments` / clips into `project.clips`. |
| 2.5 | **Preserve Pitch vs. Tape-Machine Pitch Shift Toggle** | Vegas + FCP | Toggle per clip (`Preserve Pitch` on by default for normal speedups; off for comedic squeaky/deep slow-mo!) | Keep dialogue natural at `1.25×` OR intentionally pitch down into a dramatic slow-mo demon voice at `0.5×`. | `🆕 P0` | `video.preservesPitch` in WebView2 preview + FFmpeg `atempo` (preserve) vs `asetrate` (tape pitch) on export. |
| 2.6 | **Slow-Motion Frame Quality (Optical Flow on Export)** | FCP | Clip dropdown: `Normal` / `Frame Blend` / `Optical Flow` | Prevents choppy 30fps slow-motion by synthesizing smooth intermediate frames via FFmpeg `minterpolate` during final export (zero preview lag!). | `🆕 P2` | Export-time FFmpeg filter flag per slowed clip; preview stays instant at 60fps. |

---

## 3. Smart Ripple, Sync Locks, Grouping & Fast VOD Triage

Editing a **4-hour 64 GB VTuber VOD** down to a tight 5-minute clip lives or dies by how effortlessly you cut dead air **without breaking caption/meme/audio sync**.

| # | Feature / Control | Origin | Gesture / Shortcut | Why It Feels Magical | Status | Clippa v2 Architecture Fit |
|---|---|---|---|---|---|---|
| 3.1 | **Auto-Ripple (`Ctrl + L`) + Vegas Post-Edit Ripple (`F`)** | Vegas | **`Ctrl + L`** toggles live Auto-Ripple (3 scopes: `Affected Track`, `Affected + Markers`, `All Tracks`). Or leave it OFF and press **`F`** (`Ctrl+F` / `Ctrl+Shift+F`) *after* deleting/trimming to snap gaps closed on demand! | Vegas's `F` Post-Edit Ripple is legendary: you never accidentally shift the whole project, yet closing a gap after a cut takes one keypress. | `🆕 P0` | Track last deleted/trimmed gap span `{ trackId, startMs, deltaMs }` in `app.js` / `editorial.blood`; `F` shifts downstream events cleanly with full Undo. |
| 3.2 | **Connected Clips / Sync Anchors (`Q` Connect)** | FCP | Drop or connect a caption, meme overlay, or SFX onto a video clip (visual vertical stem links it to its parent clip; hold **`~` / `Alt`** to override) | When you ripple-delete or move a video segment, every caption, meme, and sound effect attached to it travels together in perfect sync! | `🆕 P0` | Optional `anchor_clip_id` + `anchor_offset_ms` on `SubtitleEntry` & `TimelineClip` (toggleable in timeline toolbar: `Sync Attached Clips`). |
| 3.3 | **Grouping (`G`), Ungrouping (`U`) & Ignore Event Grouping (`Ctrl+Shift+U`)** | Vegas | **`G`** links selected clips/captions/audio; **`U`** unlinks; **`Ctrl+Shift+U`** temporarily ignores all groups while toggled | Lets you shift just the audio or just the video of a linked A/V clip for J-cuts/L-cuts without destroying the group! | `🆕 P0` | Add `group_id: Option<str>` on `TimelineClip` & `SubtitleEntry` + toolbar toggle `Ignore Groups`. |
| 3.4 | **Expand Audio (`Ctrl+Shift+S`) for Instant J-Cuts & L-Cuts** | FCP | Double-click audio bar or press **`Ctrl+Shift+S`** to expand a video clip's linked audio underneath so you can trim its start/end independently | Classic conversational pacing: start hearing the next reaction 0.4s before the camera cuts (J-cut) or trail off laughter over the next scene (L-cut). | `🆕 P1` | Split-edge trim on paired A/V clips using independent `audio_in_offset_ms` / `audio_out_offset_ms` or linked audio clip. |
| 3.5 | **Auto Silence Removal / Smart Jump-Cut** | Pro NLE / Vegas Scripts | Timeline action: `Remove Silence…` (Threshold `-38 dB`, Min Pause `450 ms`, Padding `90 ms`, Preview Cuts → Apply + Ripple) | Automatically strips hours of quiet pauses and loading screens from raw VOD footage in seconds using Clippa's fast streaming waveform peaks! | `🆕 P0` | Leverage `clippa_native_extract_waveform_window` / FFmpeg `silencedetect` in `clippa_native.cpp` to return cut intervals, preview red cut bands on timeline, and apply in one undoable commit. |
| 3.6 | **VOD Logging in Media Bin (`I`/`O` + `F` Favorite + `W`/`E`/`Q` Insert)** | FCP | Preview a 4-hour VOD in a compact Source/Trimmer monitor, mark highlights with **`I`**/**`O`** + **`F` (Favorite)**, then press **`E` (Append)**, **`W` (Insert)**, or **`Q` (Connect Above)** to drop selects straight onto the timeline! | Eliminates scrubbing back and forth across a 4-hour main timeline while hunting for funny moments. | `🆕 P0` | Store `favorite_ranges: Vec<{ start_ms, end_ms, label }>` on `MediaAsset` in `model.blood`; reuse the existing 64-bit HTTP Range `<video>` streamer for zero-lag source scrubbing! |
| 3.7 | **Hover Skimming (`Shift + S` toggle)** | FCP | Toggle Skimming on; hovering mouse across the timeline or Media Bin previews frames live without moving the parked playhead | Instant visual scanning across long timelines and meme bins. | `🆕 P1` | Optional secondary skim cursor line + throttled preview seek (restores parked playhead when mouse leaves). |
| 3.8 | **Quantize to Frames Toggle** | Vegas | Toolbar option `Quantize to Frames` (on by default for video cuts) | Prevents accidental half-frame cuts that cause 1-frame black flashes or audio click drift. | `🆕 P1` | Snap `ms` values to `Math.round(ms * fps / 1000) * (1000 / fps)` on split/move/trim when enabled. |
| 3.9 | **Regions (`R` on Selection) + Numbered Markers (`M` / `1–9`) + Batch Region Export** | Vegas | **`M`** drops a named marker (click/rename/delete); **`R`** wraps Loop In/Out into a named **Region** (`Clip 1`, `Clip 2`, `Shorts Cut`); Render dialog offers **Batch Render All Regions** | Pull 5 different highlight clips from a single 4-hour VOD and batch-export all 5 files automatically while you watch Gundam! | `🟡 Partial` | Markers (`M`) exist; add `regions: Vec<TimelineRegion>` in `model.blood`, interactive marker/region headers on ruler, and batch queue in export loop. |
| 3.10 | **Audio Scrubbing While Dragging Playhead** | Vegas + FCP | Subtle 60ms audio grain snippet played as you drag the playhead across waveforms (toggleable) | Essential for finding the exact millisecond a laugh, scream, or beat starts. | `🆕 P0` | Web Audio tiny windowed playback grain or `video.currentTime` micro-scrub toggle in `preview.js`. |
| 3.11 | **Timeline Navigation: `Space` vs `Enter`, `Up`/`Down` Zoom, `Shift+Z` Fit** | Vegas + FCP | Preference: `Space` = Play/Pause OR Vegas-classic Play/Stop (return to start) with `Enter` = Play/Pause; **`Up`/`Down`** zoom centered on playhead; **`Shift+Z`** fit timeline | Matches Vegas veterans' fingers immediately without relearning basic navigation. | `🟡 Partial` | `Space`, `J`/`K`/`L`, `,`/`.`, `Home`/`End` work; add `Up`/`Down` zoom, `Shift+Z` fit, and `Space` Play/Stop vs Play/Pause preference toggle. |

---

## 4. Audio Editing, Equalizer (EQ), Cleanup & Creative Sound FX

Both Vegas Pro (born as an audio DAW!) and Final Cut Pro treat audio as a first-class citizen. Because ClippaClippa v2 already runs **Web Audio API** in live preview AND **FFmpeg `libavfilter`** on export, we can deliver **real-time, zero-latency studio audio effects with 1:1 export parity**!

| # | Feature / Control | Origin | UX Control / Shortcut | Why It Feels Magical | Status | Clippa v2 Architecture Fit |
|---|---|---|---|---|---|---|
| 4.1 | **Visual Parametric & Graphic Equalizer (EQ) + Creator Presets** | Vegas Track EQ + FCP Channel EQ | Interactive draggable 5-band Parametric EQ graph (`HPF`, `Low Shelf`, `Mid 1`, `Mid 2`, `High Shelf`, `LPF`) + 1-click presets: **Vocal Clarity**, **De-Mud**, **Telephone / Walkie-Talkie**, **Old Radio**, **Muffled / Outside Room**, **Underwater**, **Bass Boost**, **Tinny Laptop** | Fix muddy mics OR drop an instant comedic "muffled behind a wall" / "walkie-talkie" / "bass-boosted" gag in 1 click — heard live in preview! | `🆕 P0` | Chain Web Audio `BiquadFilterNode`s in `preview.js` (zero latency!) and compile the exact same band list to FFmpeg `highpass`/`lowpass`/`equalizer`/`bass`/`treble` filters on export. |
| 4.2 | **On-Timeline Volume (`V`) & Stereo Pan (`P`) Envelopes** | Vegas | Press **`V`** on a track/clip to reveal the blue Volume curve (`-∞` to `+12 dB`); press **`P`** for the red Stereo Pan curve (`L 100%` ↔ `R 100%`); double-click to add nodes | Smoothly duck music under jokes or pan a swoosh/meme sound from left ear to right ear directly on the timeline. | `🆕 P0` | Store `volume_points` & `pan_points` in `model.blood`; automate Web Audio `GainNode` & `StereoPannerNode` in `preview.js` and FFmpeg `volume`/`stereotools` expression on export. |
| 4.3 | **Range-to-4-Keyframe Instant Audio Ducking** | FCP | Select a range on a music track with **`R`**, drag the volume line down → automatically creates 4 smooth ducking keyframes (fade down → hold → fade back up)! | Replaces placing 4 separate keyframes by hand every time someone speaks over BGM. | `🆕 P0` | Built directly on top of 1.7 (Range Tool) + 4.2 (Volume Envelope) — ~25 lines of JS! |
| 4.4 | **Live Audio Cleanup: AI Voice Isolation, Noise Gate, Compressor, De-Esser** | FCP + Vegas | Inspector `Audio` tab + Track FX: **Voice Isolation** (1 slider 0–100% background/fan removal), **Noise Gate** (Threshold/Attack/Release), **Full Compressor** (Threshold, Ratio, Attack, Release, Makeup + live Gain Reduction meter), **De-Esser**, **50/60 Hz Hum Cut** | Cleans noisy stream mics, keyboard clacks, and scream volume spikes right inside Clippa without exporting to Audacity. | `🟡 Partial` | We already have HPF, Peak Limiter toggle, and `-14 LUFS` normalize! Upgrade to live Web Audio `DynamicsCompressorNode` + gate/EQ + FFmpeg `afftdn`/`agate`/`acompressor`/`deesser` on export. |
| 4.5 | **Quick Semitone Pitch Shift (`+` / `-`) + Formant / Voice Effects** | Vegas | Select audio clip → press **`+`** / **`-`** (shift ±1 semitone; `Ctrl + ±` by cents) or pick voice presets (**Chipmunk**, **Demon / Deep**, **Helium**, **Robot**) | Instant comedic vocal pitch gags without leaving the timeline. | `🆕 P0` | Store `pitch_semitones: f64` on `TimelineClip`; apply live playback/AudioWorklet pitch preview + FFmpeg `rubberband`/`asetrate+atempo` on export. |
| 4.6 | **Creative Sound FX: Reverb / Echo / Cavern & Safe Meme Distortion** | Vegas + FCP | Stackable Audio FX: **Reverb** (`Room`, `Hall`, `Flashback Cavern`), **Echo / Delay** (Time, Feedback, Wet/Dry), **Overdrive / Distortion / Bitcrusher** (always followed by `-1 dBTP` safety limiter so meme distortion sounds loud and crunchy without blowing viewers' eardrums!) | Gives instant access to dramatic flashback echoes and punchy comedic SFX right inside the clip Inspector. | `🆕 P1` | Web Audio `ConvolverNode` (procedural impulse response), `DelayNode`, `WaveShaperNode` in `preview.js` + FFmpeg `aecho`/`acrusher`/`alimiter` on export. |
| 4.7 | **One-Click Normalize Peak / Match Loudness + Quick ±1 dB Nudge** | Vegas + FCP | Right-click audio clip → `Normalize (-1 dB Peak)` or `Match -14 LUFS`; **`Ctrl+=`** / **`Ctrl+-`** nudges selected clip gain by ±1 dB | Levels quiet whispered reactions or loud meme SFX in one keypress. | `🆕 P1` | Scan clip peak via `clippa_native` waveform/FFmpeg `volumedetect` and set `clip.gain_db`. |
| 4.8 | **Channel Configuration (Stereo / Dual Mono / Fix 1-Ear Mic)** | FCP + Vegas | Audio Inspector dropdown: `Stereo`, `Mono (L+R)`, `Left Only → Both Ears`, `Right Only → Both Ears`, `Swap L/R` | One-click rescue when a guest's microphone only recorded into the left channel! | `🆕 P1` | Web Audio `ChannelMergerNode` in preview + FFmpeg `pan=stereo|c0=c0|c1=c0` on export. |
| 4.9 | **Audio Roles & Submix Buses + Sidechain Auto-Ducking + Stem Export** | Vegas Buses + FCP Roles | Assign tracks to roles (`Dialogue`, `Music`, `SFX`), route to Bus faders, enable sidechain ducking (`Music ducks -12 dB when Dialogue speaks`), and export optional separate WAV stems | Mix entire categories (all SFX, all BGM, all Voices) with one slider instead of editing 40 clips. | `🟡 Partial` | `track.role`, `gain_db`, `auto_duck`, `duck_amount_db` already exist in `model.blood`; wire real sidechain ducking in FFmpeg `sidechaincompress` and live Web Audio gain ducking! |

---

## 5. Compositing, Video Effects, Color Grading & Transitions

Great editing tools let you stack effects cleanly, reuse them in one click, and visually manipulate framing right on the preview stage.

| # | Feature / Control | Origin | UX Control / Shortcut | Why It Feels Magical | Status | Clippa v2 Architecture Fit |
|---|---|---|---|---|---|---|
| 5.1 | **Copy & Selective Paste Event Attributes (`Ctrl+C` → `Ctrl+Shift+V`)** | Vegas + FCP | Copy any clip/caption → select 10 target clips → **`Ctrl+Shift+V`** opens a clean checklist (`Track Motion`, `Text Style`, `Pan/Crop`, `Color Grade`, `Video FX`, `Audio EQ/Gain`, `Speed`) | Apply a carefully tuned zoom, color grade, or microphone EQ across 20 clips in 2 seconds without overwriting unrelated settings! | `🆕 P0` | Pure frontend + `commitProject` modal dialog copying only checked fields onto selected items. |
| 5.2 | **Stackable Event FX & Track FX Chain + Save Chain Preset** | Vegas + FCP | Inspector `FX` tab shows an ordered list of active FX cards (drag to reorder, checkbox to bypass, `Pre / Post Crop` toggle, **`Save FX Preset`** button) | Build your favorite "Dramatic Flashback" (Desaturate + Vignette + Radial Blur + Reverb) once, save it, and drop it onto any clip forever. | `🆕 P0` | Add `fx_chain: Vec<FxNode>` on `TimelineClip` & `Track` + `user_fx_presets` on `ProjectData`. |
| 5.3 | **Split-Screen Before / After FX Preview** | Vegas | Stage toolbar toggle **`Split FX`** (draggable vertical divider across the preview monitor: Left = Original, Right = Graded/FX) | Instantly verify color grading, glow, blur, or chroma key quality without toggling 5 checkboxes. | `🆕 P1` | Dual-pass clip/mask render on preview stage (`clip-path: inset(...)`) in `preview.js`. |
| 5.4 | **Ken Burns On-Screen Start (Green) & End (Red) Framing Boxes (`Shift+C`)** | FCP | Toggle `Ken Burns` on any clip/image → drag a green Start rectangle and red End rectangle directly on the stage + `Swap Start/End` + Ease selector | Creates silky smooth documentary/comedic slow push-ins or dramatic pan-outs in 3 seconds with zero manual keyframing! | `🆕 P0` | Maps cleanly into `TimelineClip` start/end crop+transform (or auto-stamps 2 Track Motion keyframes!). |
| 5.5 | **4-Corner Pin / Perspective Distort (`Shift+D`)** | FCP | Drag the 4 corners of an overlay image or caption independently on the stage | Stick a meme image or translated sign cleanly onto an angled in-game sign, billboard, or TV screen! | `🆕 P1` | Projective homography quad in WebGL/Canvas preview + Direct2D `D2D1_MATRIX_4X4_F` / FFmpeg `perspective` on export. |
| 5.6 | **Bézier / Shape Masking (Positive/Negative + Feather + Apply-to-FX)** | Vegas Pan/Crop Mask | Draw Rectangle, Ellipse, or Pen/Bézier mask right on the preview stage; toggle `Invert` & `Apply to FX Only` | Blur/pixelate a chat leak or face, create circular spotlight cutouts, or reveal text cleanly behind an object. | `🆕 P1` | `mask: Option<MaskShape>` in `model.blood`; Canvas `ctx.clip()` in preview + Direct2D `ID2D1PathGeometry` layer mask in `clippa_native.cpp`. |
| 5.7 | **Parent-Child Compositing Tracks** | Vegas | Click `Make Child` on a track header to nest it under the track above; parent Track Motion / Opacity / FX drives all child tracks together | Animate a multi-layer title card (background plate + Japanese caption + English caption + reaction PNG) as one unified physical object! | `🆕 P1` | Add `parent_track_id: Option<str>` on `Track`; compose parent `Track.motion` recursively in `preview.js` & `compositor.blood`. |
| 5.8 | **Compound Clips (`Alt+G`) / Nested Timelines** | FCP + Vegas | Select multiple clips/captions/SFX across tracks → **`Alt+G`** collapses them into a single clean clip; double-click to step inside and edit anytime | Keeps messy multi-track intros, meme edits, or animated callouts tidy and lets you apply one Track Motion shake or transition to the whole sequence! | `🆕 P1` | Add `compounds: Vec<CompoundClip>` in `model.blood` + breadcrumb bar above timeline (`Main Timeline › Meme Intro`). |
| 5.9 | **Drag-and-Drop Transition Library** | Vegas + FCP | Library tab `Transitions`: Cross Dissolve, Dip to Black, Dip to White, Whip Pan (L/R/U/D), Zoom Blur, Flash, Slide/Push, Wipe, Glitch — drop onto any cut or overlap | Fast, modern YouTube/VTuber pacing transitions without keyframing motion blur by hand. | `🆕 P1` | Evaluate transition shader over overlap or cut window in `preview.js` + `compositor.blood`. |
| 5.10 | **Expanded Video FX & Color Grading Suite** | Vegas + FCP | **Color:** 3-Way Color Wheels (Shadows/Midtones/Highlights), Temperature/Tint, `.cube` LUT loader + Strength.<br>**Creative FX:** Camera Shake (S_Shake-style X/Y/Tilt/Speed/Mirror-Edge), Gaussian/Radial/Motion Blur, Chromatic Aberration, Glow/Bloom, Fisheye/Pinch-Punch/Swirl, VHS/CRT/Glitch, Censor Pixelate, Mirror/Flip, Chroma Key + Spill Suppress. | Covers 99% of modern YouTube, gaming, and VTuber visual gags natively without paid third-party plugins. | `🟡 Partial` | Basic sat/con/bri/invert/vignette/chroma/pixelate/shake exist in `compositor.blood`; expose full UI controls + add LUT/Wheels/Blur/Distort/VHS filters. |
| 5.11 | **Sony Vegas Track Motion (2D Canvas, 8 Curves, 2D Shadow & Glow, Recipes)** | Vegas | Track header icon / Inspector `Motion` / Wide Drawer | Already built with 1:1 Direct2D export parity! Next polish: add **Copy/Paste entire Motion track** & **Motion Blur shutter angle** for fast whip slides. | `✅ Built` | Implemented in `motion.js`, `compositor.blood`, `clippa_native.cpp`. |

---

## 6. Workflow Polish, Organization & Crash-Proof Ergonomics

Little quality-of-life touches from Vegas Pro and Final Cut Pro that compound into hours saved every week:

| # | Feature / Control | Origin | How It Helps | Status |
|---|---|---|---|---|
| 6.1 | **Replace Clip Keeping Timing, FX & Track Motion (`Alt+R`)** | FCP | Swap a low-res placeholder meme or updated PNG/recording without re-doing any keyframes, crops, or fades! | `🆕 P1` |
| 6.2 | **Auditions (`Alt+Y` Stack / Cycle Takes)** | FCP | Stack 2–3 alternate sound effects or caption punchlines in one timeline slot and press Left/Right to preview which lands funniest. | `🆕 P2` |
| 6.3 | **Inline Clip Animation Drawer (`Ctrl+V` on Timeline)** | FCP | Expand a compact keyframe strip directly below a selected clip on the main timeline to slide Track Motion / Opacity / Volume keyframes right next to audio waveform peaks! | `🆕 P1` |
| 6.4 | **Auto-Save + Crash-Proof Snapshot History + Zero-Lag Proxy Option** | FCP + Vegas | Clippa already auto-saves every 60s and streams 64 GB H.264 natively; adding optional background **Proxy generation** (`720p ProRes/H.264 All-I`) makes even heavy HEVC/AV1/4K120 footage scrub like butter. | `🟡 Partial` |
| 6.5 | **Export Queue & Custom Render Presets** | Vegas + FCP | Save favorite render presets (`YouTube 1080p60 NVENC`, `Shorts 9:16 Vertical`, `Transparent Captions ProRes`, `Audio-Only WAV`) + queue multiple Regions overnight. | `🟡 Partial` |
| 6.6 | **Timeline Index & Searchable Event List** | FCP | Searchable drawer listing every Caption, Marker, Region, FX Clip, and Audio Clip in the project — click any row to jump instantly! | `🟡 Partial` |
| 6.7 | **Smart Multi-Select & Batch Edit** | Vegas + FCP | `Ctrl+Click` / `Shift+Click` / **Marquee Box-Drag** on empty timeline space to select multiple clips/captions at once and move, delete, nudge, re-style, or paste attributes together! | `🆕 P0` |

---

## 7. Harmonized Shortcut & Gesture Map (Vegas Core + FCP Accelerators, Zero Conflicts)

Designed so **Vegas Pro muscle memory always wins primary single-key slots**, while **Final Cut Pro's fastest accelerators** slot cleanly into unused keys and modifiers:

| Action | Shortcut / Gesture | Origin |
|---|---|---|
| **Play / Pause** *(or Vegas Play/Stop toggleable)* | `Space` (`Enter` = Play/Pause) | Vegas + FCP |
| **Shuttle Reverse / Pause / Forward** | `J` / `K` / `L` | Vegas + FCP |
| **Step Frame Back / Forward** | `,` / `.` or `←` / `→` (`Shift` = ±1s) | Vegas + FCP |
| **Jump Start / End** | `Home` / `End` | Vegas + FCP |
| **Split Event at Playhead** | `S` | Vegas |
| **Trim Start / End to Playhead ("Top & Tail")** | `Alt + [` / `Alt + ]` | FCP |
| **Time Stretch / Speed Clip on Timeline** | `Ctrl + Drag` event edge | Vegas |
| **Quick Fade In / Fade Out** | Drag event top-left / top-right corner | Vegas + FCP |
| **Auto Cross-Dissolve / Crossfade** | Drag clip overlapping another clip | Vegas |
| **Adjust Clip Gain (Audio) / Opacity (Video)** | Drag top horizontal edge of clip | Vegas |
| **Slip / Slide / Roll Edit** | `Alt+Drag` / `Ctrl+Alt+Drag` middle or shared edge | Vegas |
| **Toggle Select (`A`) / Range Selection (`R`)** | `A` / `R` | FCP |
| **Toggle Retime Bar / Blade Speed / Hold Frame** | `Ctrl+R` / `Shift+B` / `Shift+H` | FCP |
| **Toggle Auto-Ripple / Post-Edit Ripple** | `Ctrl+L` / `F` (`Ctrl+F`, `Ctrl+Shift+F`) | Vegas |
| **Disable / Mute Single Clip** | `V` (when clip selected) | FCP |
| **Volume Envelope / Pan Envelope** | `Shift+V` / `Shift+P` *(keeps `V` free for Disable Clip!)* | Vegas |
| **Pitch Shift Audio ±1 Semitone** | `+` / `-` (`Ctrl+±` = cents) | Vegas |
| **Nudge Audio Gain ±1 dB** | `Ctrl + =` / `Ctrl + -` | FCP |
| **Group / Ungroup / Ignore Event Grouping** | `G` / `U` / `Ctrl+Shift+U` | Vegas |
| **Compound Clip (Nest Selection)** | `Alt + G` | FCP |
| **Copy / Selective Paste Event Attributes** | `Ctrl+C` → `Ctrl+Shift+V` | Vegas + FCP |
| **Magnetic Snap Toggle** | `F8` | Vegas |
| **Add Marker / Create Region** | `M` / `Shift+R` | Vegas |
| **Set Loop In / Out / Toggle Loop** | `I` / `O` / `Q` | Vegas |
| **Zoom In / Out / Fit Timeline** | `↑` / `↓` (or `Ctrl+Wheel`) / `Shift+Z` | Vegas + FCP |
| **Ken Burns / Distort On-Screen** | `Shift+C` / `Shift+D` | FCP |
| **Toggle Hover Skimming** | `Shift+S` | FCP |
| **3-Point Source Insert / Append / Connect** | `W` / `E` / `Shift+Q` | FCP |
| **Command Palette** | `Ctrl+K` | Studio |

---

## 8. Recommended Implementation Roadmap for ClippaClippa v2

Ordered by **highest editing speed-up per unit of engineering complexity**:

### Phase A — Tactile Vegas Timeline & Core Cutting Speed (*Biggest Everyday Win*)
1. **Multi-Select & Marquee Box Selection** on timeline (`Ctrl+Click`, `Shift+Click`, drag box)
2. **`Ctrl + Drag` Time Stretch** (with live speed readout + Preserve Pitch toggle)
3. **Automatic Cross-Dissolve / Crossfade on Overlap** + right-click **Fade Curve Shapes** (`Linear`, `Fast`, `Slow`, `Smooth`, `Sharp`)
4. **Top-Edge Audio Gain & Video Opacity Handles** directly on timeline clips
5. **`Alt+[` / `Alt+]` Trim to Playhead**, **`V` Disable Single Clip**, **`F` Post-Edit Ripple** + **`Ctrl+L` Auto-Ripple** (3 scopes)
6. **Grouping (`G` / `U` / `Ctrl+Shift+U`)** + **Connected/Attached Sync Locks**
7. **Copy / Selective Paste Event Attributes (`Ctrl+Shift+V`)**
8. **Navigation Polish:** `Up`/`Down` zoom, `Shift+Z` fit, `Space` Play/Stop vs Play/Pause preference, and **Audio Scrubbing**

### Phase B — FCP Speed Ramping & Live Audio EQ / Sound Design Studio
1. **Inline Retime Bar (`Ctrl+R`) + Blade Speed (`Shift+B`) + Draggable Speed Ramp Transitions + `Shift+H` Hold Frame** (plus Vegas Velocity Envelope view)
2. **Range Selection Tool (`R`)** + **Instant 4-Keyframe Audio Volume Ducking**
3. **Live Visual 5-Band Parametric EQ** (Web Audio `BiquadFilterNode` + 1:1 FFmpeg export) with 8 one-click Creator Presets (`Vocal Presence`, `Telephone`, `Radio`, `Muffled`, `Underwater`, `Bass Boost`, etc.)
4. **On-Timeline Volume (`Shift+V`) & Stereo Pan (`Shift+P`) Envelopes** + **`+`/`-` Pitch Shift** + **Normalize** + **Dual-Mono Channel Fix**
5. **Voice Isolation (Denoise)**, **Full Track Compressor + Noise Gate**, **Reverb/Echo**, and **Limiter-Protected Meme Distortion**

### Phase C — 4-Hour VOD Triage & Smart Automation
1. **Auto Silence Removal / Smart Jump-Cut** (threshold + min pause + padding + live preview cuts)
2. **Source / VOD Logging Monitor** (`I`/`O` + `F` Favorite Ranges + `W`/`E`/`Q` Insert/Append/Connect)
3. **Named Regions + Batch Region Export Queue** (export multiple clips from one VOD in one run)
4. **Expand Audio (`Ctrl+Shift+S`) for J-Cuts & L-Cuts** + **Hover Skimming (`Shift+S`)** + **Quantize to Frames**

### Phase D — Advanced Compositing, Visual FX & Nesting
1. **Stackable Event/Track FX Chain** (reorderable, bypassable, Pre/Post crop, Save FX Preset) + **Split-Screen Before/After Preview**
2. **Drag-and-Drop Transition Library** (Whip Pan, Zoom Blur, Dip Black/White, Flash, Glitch, Wipe)
3. **Ken Burns On-Screen Start/End Boxes (`Shift+C`)** + **4-Corner Perspective Pin (`Shift+D`)**
4. **Bézier & Shape Masking** (Positive/Negative + Feather + Apply-to-FX)
5. **Parent-Child Compositing Tracks** + **Compound Clips (`Alt+G`)** + **Replace Clip Keeping FX (`Alt+R`)**
6. **Color Grading Upgrade:** 3-Way Color Wheels, Color Curves, `.cube` LUT loader + expanded creative FX (`S_Shake`, Radial/Motion Blur, VHS/CRT, Fisheye/Pinch-Punch)
