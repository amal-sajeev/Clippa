# ClippaClippa v2 Design System

Mode: **Operate** (Windows-first desktop non-linear video, audio & kinetic caption studio).
Stack: **HTML/CSS/JS inside native Edge WebView2** over the Blood + C++20 Direct2D/FFmpeg backend.
Aesthetic direction: **Pure neutral achromatic AMOLED studio dark** (zero green/teal cast around color-sensitive video footage) paired with **Light · Paper & Mint**.

## Themes

All surface/text, clip-role, envelope, overlap, and button pairs exceed WCAG 2.1 AA (`>= 4.5:1`), verified with zero contrast failures and zero AMOLED green-cast neutral tokens. Windows DWM titlebar synchronizes via `/api/window/theme`.

| Token | `Light · Paper` | `AMOLED · Neutral` | Role |
|---|---|---|---|
| `--bg-root` | `#EEF2F0` | `#000000` | Outer studio canvas (true `#000000` AMOLED) |
| `--bg-panel` | `#FFFFFF` | `#0B0B0D` | Docks, preview panel, Track Motion, timeline |
| `--bg-elevated` | `#F5F8F6` | `#141417` | Toolbars, tab strips, inline editor, menus |
| `--bg-control` | `#ECF1EE` | `#1C1C21` | Secondary buttons & switches |
| `--bg-well` | `#E4EAE7` | `#060608` | Timeline lanes, waveform, EQ & Track Motion canvas |
| `--bg-selected` | `#DFF1E9` | `#182334` | Selected caption, track, or active row |
| `--border` | `#CFD9D4` | `#27272F` | Quiet `1px` structural hairline |
| `--border-focus` | `#176350` | `#5BA4FF` | Selected event, focus ring, snap guide |
| `--brand` | `#176350` | `#4D9BFF` | Primary actions (`Play`, `Render`, active states) |
| `--accent` | `#C83526` | `#C9352B` | Playhead, markers, VU clip, Mute, Delete, errors |
| `--text` | `#111614` | `#F5F5F7` | Primary labels & active copy |
| `--text-sec` | `#2B3834` | `#D0D2DA` | Secondary controls & labels |
| `--text-dim` | `#495853` | `#A1A5B2` | Timecodes, metadata & ruler labels |
| `--clip-audio-bg` | `#1B5E52` | `#1E3642` | Audio & expanded J/L cut clips |
| `--env-vol` / `--env-pan` / `--env-vel` | `#1D4ED8` / `#B45309` / `#047857` | `#60A5FA` / `#FBBF24` / `#34D399` | Volume, Pan, Velocity & Transition Progress envelopes |
| `--skimmer` | `#B45309` | `#FBBF24` | Hover skimming cursor (distinct from red playhead) |

## Typography

- UI controls & labels: **`Segoe UI`, system-ui** (`12px` strict minimum floor everywhere; `13px–13.5px` body/controls).
- Brand & dialog headings: **`Inter Tight`** variable `.woff2` (`web/fonts/inter-tight-*.woff2`).
- Timecodes, ruler, keycap hints & numeric parameter boxes: **`JetBrains Mono`** variable `.woff2` (`web/fonts/jetbrains-mono-*.woff2`) with `font-variant-numeric: tabular-nums`.

## Core Studio Systems

- **Phase 0 Unified Multi-Layer Stage & Multi-Track Audio (`preview.js`, `evaluator.js`, `audio_engine.js`):** Pooled multi-`<video>`/`<img>` Canvas2D compositor driven 1:1 from `evaluateProjectFrame` with live 17-transition blending, stackable FX chains, 4-way color wheels, monotone curves, `.cube` 3D LUTs, feathered shape/Bézier masks, 4-corner perspective pin, draggable Ken Burns Start/End boxes, Split-Screen Before/After divider, Dual-Frame Trim Monitor, live Luma/RGB Video Scopes, and real Web Audio multi-track playback + 60ms audio scrubbing.
- **VEGAS-First Direct Timeline (`timeline.js`, `transitions.js`):** Multi-select & marquee box drag, `Ctrl+Drag` Time Stretch with live rate HUD, Top-Edge Gain/Opacity drag bar, curved Corner Fade handles, compact Event Header switches, same-track Auto-Crossfade (`Ctrl+Shift+X`) with `X`-curve graphic & clickable Transition Properties badge, drag-to-apply Transitions (`Alt+7`) onto overlaps, straight cuts (handle-checked Cut-to-Overlap / `NumPad /`), and fade corners (`Shift+Drag` silent apply), `Ctrl+Alt+Drag` transition slide, Transition Progress Envelope, Inline Retime Bar + Blade Speed + ramp handles, Volume (`V`) / Pan (`P`) / Velocity envelopes, `Ctrl+Shift+Drag` 4-keyframe Range Ducking, Auto-Ripple (`Ctrl+L`) & 3-scope Post-Edit Ripple (`F`/`Ctrl+F`/`Ctrl+Shift+F`), Grouping (`G`/`U`/`Ctrl+Shift+U`), Connected Clip stems, Expand Audio J/L cuts, Slip/Slide/Roll, Quantize to Frames (`Alt+F8`), Hover Skimming, Named Regions (`R`), Beat Grid, Role Focus, Parent-Child tracks, Compound Clip breadcrumbs, and Vertical Waveform Zoom (`Shift+Up/Down`).
- **VOD Triage, Workspaces & Windows Keymaps (`vod_tools.js`, `keymaps.js`):** Toggleable Source/Trimmer Monitor, Multicam Tiled View, Searchable Timeline Index, Transcript Search, Silence/Scene/Beat Detection modals, Named Regions & Batch Export Queue + Saveable Render Presets, Selective Paste Event Attributes, Auditions, Replace Media, Proxy workflow, Crash Recovery & Version Snapshots (`Ctrl+Alt+S`), 5 Workspace Layouts (`Default`, `VOD Logging`, `Captioning`, `Audio Mix`, `Color/FX`), and `localStorage`-persisted Windows keymaps (`VEGAS Familiar` / `Clippa Default` / `Custom`).
- **Visual Color Swatches & Track Motion (`inspector.js`, `motion.js`):** 5-column visual `Aa` swatch grid, reusable Parameter Rows, 8-band Parametric EQ graph + Voice Cleanup + Dynamics + Buses/Stems, wide Sony Vegas Track Motion drawer with Copy/Paste Curves, Saved Recipes, and Motion Blur Shutter Angle.
- **Craft Floor & Zero-Surprise Chrome:** Zero nested cards, flat hairline list dividers, consistent inline SVG icons, rich viewport-clamped `[data-tip]` tooltips on every control, restrained dialog shadows, and `impeccable detect` passing with `0 anti-patterns, 0 advisories`.
- **Sony Vegas Floating Tool Windows & Configure-Before-Execute Philosophy:**
  - **Configure Before Execute:** Every configurable or heavy studio process (**Transcribe**, **Render / Export**, **Silence Detection**, **Scene Detection**, **Beat Detection**, **Proxy Generation**, **Selective Paste Attributes**) opens a clear Options Window where the user chooses engine, model, range, and settings *before* starting the process — never firing silently with hidden defaults.
  - **Detachable Native OS Windows (`clippa_webview.cpp`, `popout.js`):** Accessory tool windows (**Track Motion**, **Transcribe Options**, **Inspector**, **Library**, **Video Scopes**, **Source Trimmer**, **Multicam Viewer**) pop out into real owned native Win32 Edge WebView2 windows that float above the timeline, drag freely across monitors, mirror AMOLED/Light titlebars, forward transport shortcuts, and dock back cleanly with one click.
