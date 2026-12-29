# ClippaClippa v2 Design System

Mode: **Operate** (desktop non-linear video & caption studio).
Stack: **HTML/CSS/JS inside native Edge WebView2** over the Blood + C++20 backend.
Aesthetic inspiration: tactile Japanese-industrial Paper & Mint (`#EEF2F0`, `#FFFFFF`, `#B5EAD7`) and true `#000000` AMOLED Void from `demo-html-in-canvas-bot-dashboard`.

## Themes

Both modes maintain >= 4.5:1 contrast for primary, secondary, and muted body/label text, and synchronize the Windows DWM titlebar via `/api/window/theme`.

| Token | `Light · Paper` | `AMOLED · Void` | Role |
|---|---|---|---|
| `--bg-root` | `#EEF2F0` | `#000000` | Outer studio canvas (true `#000000` AMOLED) |
| `--bg-panel` | `#FFFFFF` | `#080C0B` | Docks, preview panel, timeline plate |
| `--bg-elevated` | `#F5F8F6` | `#0E1412` | Toolbars, tab strips, inline editor |
| `--bg-control` | `#ECF1EE` | `#131B18` | Secondary buttons & switches |
| `--bg-well` | `#E4EAE7` | `#040706` | Timeline lanes & waveform backdrop |
| `--border` | `#D2DBD6` | `#1A2622` | Quiet `1px` structural hairline |
| `--border-focus` | `#1B6B57` | `#7CD9B8` | Selected event, focus ring, snap accent |
| `--mint-deep` | `#176350` | `#B5EAD7` | Primary action fill & active toggle |
| `--accent` | `#DC3E2E` | `#F25543` | Playhead, markers, Render CTA, errors |
| `--text` | `#111816` | `#EDF4F1` | Primary labels & active copy |
| `--text-sec` | `#3D4B47` | `#A1B5AF` | Secondary controls & labels |
| `--text-dim` | `#5D6E68` | `#738881` | Timecodes & metadata |

## Typography (Self-Hosted)

- UI sans: **`Inter Tight`** variable `.woff2` (`web/fonts/inter-tight-*.woff2`)
- Tabular timecodes & numeric readouts: **`JetBrains Mono`** variable `.woff2` (`web/fonts/jetbrains-mono-*.woff2`) with `font-variant-numeric: tabular-nums`
- Clean Title Case panel headers; zero section numbers, eyebrow kickers, or nested card boxes.

## Layout & Motion

- Three-column collapsible workspace (`Library` · `Video Preview Stage` · `Inspector`) over a resizable Sony Vegas multi-track timeline (`--tl-h: 306px`, all 7 default tracks visible without scrolling).
- Live GPU `<video>` stage with crisp `devicePixelRatio` multi-stroke Canvas caption overlay, safe guides, snap center crosshairs, and direct drag/corner-scale gizmo.
- Spring easing (`cubic-bezier(0.22, 1, 0.36, 1)`, `140–220ms`) for dock collapse, hover/press feedback, switches, and `<dialog>` sheets.
- Transient notifications never mount below the timeline; Undo History and Session Activity Log live strictly inside the Inspector's **`Log`** tab.
