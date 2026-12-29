# ClippaClippa v2 Design System

Mode: **Operate** (desktop non-linear video & kinetic caption studio).
Stack: **HTML/CSS/JS inside native Edge WebView2** over the Blood + C++20 Direct2D/FFmpeg backend.
Aesthetic direction: **Pure neutral achromatic AMOLED studio dark** (zero green/teal cast around color-sensitive video footage) paired with **Light · Paper & Mint**.

## Themes

All surface/text, clip-role, and button pairs exceed WCAG 2.1 AA (`>= 4.5:1`), verified with zero contrast failures and zero AMOLED green-cast neutral tokens. Windows DWM titlebar synchronizes via `/api/window/theme`.

| Token | `Light · Paper` | `AMOLED · Neutral` | Role |
|---|---|---|---|
| `--bg-root` | `#EEF2F0` | `#000000` | Outer studio canvas (true `#000000` AMOLED) |
| `--bg-panel` | `#FFFFFF` | `#0B0B0D` | Docks, preview panel, Track Motion, timeline |
| `--bg-elevated` | `#F5F8F6` | `#141417` | Toolbars, tab strips, inline editor, menus |
| `--bg-control` | `#ECF1EE` | `#1C1C21` | Secondary buttons & switches |
| `--bg-well` | `#E4EAE7` | `#060608` | Timeline lanes, waveform & Track Motion canvas |
| `--bg-selected` | `#DFF1E9` | `#182334` | Selected caption, track, or active row |
| `--border` | `#CFD9D4` | `#27272F` | Quiet `1px` structural hairline |
| `--border-focus` | `#176350` | `#5BA4FF` | Selected event, focus ring, snap guide |
| `--brand` | `#176350` | `#4D9BFF` | Primary actions (`Play`, `Render`, active states) |
| `--accent` | `#C83526` | `#C9352B` | Playhead, markers, VU clip, Mute, Delete, errors |
| `--text` | `#111614` | `#F5F5F7` | Primary labels & active copy |
| `--text-sec` | `#2B3834` | `#D0D2DA` | Secondary controls & labels |
| `--text-dim` | `#495853` | `#A1A5B2` | Timecodes, metadata & ruler labels |

## Typography

- UI controls & labels: **`Segoe UI`, system-ui** (`12px` minimum floor everywhere; `13px–13.5px` body/controls).
- Brand & dialog headings: **`Inter Tight`** variable `.woff2` (`web/fonts/inter-tight-*.woff2`).
- Timecodes, ruler & numeric parameter boxes: **`JetBrains Mono`** variable `.woff2` (`web/fonts/jetbrains-mono-*.woff2`) with `font-variant-numeric: tabular-nums`.

## Key Studio Systems

- **Visual Color Swatch Presets:** 5-column grid of tactile `Aa` preview squares showing real fill, stacked multi-stroke outlines, shadow, and backdrop box — no cryptic text titles. Includes `+ Save Swatch`, `Apply Track`, and `Apply All`.
- **Generalized NLE Controls & Tooltips:** Reusable Parameter Rows (filled slider + editable numeric input + unit + reset button + double-click reset), collapsible `<details>` accordions, 3×3 Screen Anchor grid, Target Context Banner, and viewport-clamped floating tooltips (`[data-tip]`) across the entire UI.
- **Sony Vegas Track Motion Studio (`motion.js` + `compositor.blood`):** Both docked Inspector `Motion` tab and expandable wide Track Motion Studio Drawer with interactive 2D bounding-box canvas (8-handle scale, rotation knob, draggable anchor crosshair, XY/X/Y lock, aspect lock, snap grid), diamond keyframe timeline, 8 interpolation curves (`linear`, `fast`, `slow`, `smooth`, `sharp`, `hold`, `overshoot`, `bounce`), 2D Shadow & 2D Glow, and 8 one-click Nekomikuri kinetic recipes — mirrored 1:1 between live Canvas preview and Blood/Direct2D export.
- **Role-Aware Timeline:** Quiet track headers (Track Motion icon lights up when animated; Eye on visual tracks; Mute on audio tracks; Solo in amber; Lock), ruler playhead cap, `Ctrl+Wheel` / ruler-wheel zoom (plain wheel scrolls tracks), cross-track drag, separated corner fade dots, and right-click context menu.
- **Zero-Surprise State:** Transient notifications never mount below the timeline; Undo History (clickable checkpoints) and Activity Log live strictly inside the Inspector's `Log` tab.
