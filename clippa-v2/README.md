# ClippaClippa v2

**Blood + C++20 Backend · Native Edge WebView2 HTML/CSS/JS Studio**

A ground-up rewrite of ClippaClippa for smooth, general-purpose Sony Vegas–style multi-track video and styled-caption editing. Runs as a single native **1.25 MB** Windows executable backed by **Blood**, a **C++20** Direct2D/DirectWrite/FFmpeg engine, and a native **Edge WebView2** desktop UI.

## Architecture

| Layer | Implementation | Responsibility |
|---|---|---|
| **Desktop Host** | `native/clippa_webview.cpp` (official `WebView2.h` + `WebView2Loader.dll`) | Native Win32 window, DPI-aware resizing, DWM Light/AMOLED titlebar |
| **HTTP Media Streamer** | `native/clippa_http.cpp` (WinSock2 multi-threaded HTTP/1.1) | **64-bit `Range: bytes=...` (`206 Partial Content`)** streaming for 60 GB+ VODs, static SPA serving, asset allowlist, `/api/*` bridge |
| **Blood Backend** | `model.blood`, `presets.blood`, `history.blood`, `formats.blood`, `editorial.blood`, `compositor.blood`, `server.blood`, `main.blood` | Type-safe project schema, 200-step Undo/Redo, SRT/VTT/ASS/Whisper I/O, `.clippa` v1/v2 migration, REST JSON API |
| **C++20 Engine** | `native/clippa_native.cpp` | Direct2D/DirectWrite multi-stroke compositor, fast-path row blit, **windowed streaming waveform extractor** (~240 ms on 4-hour MP4s), FFmpeg raw-RGBA WYSIWYG exporter, Whisper runner, Win32 Open/Save dialogs |
| **Studio Frontend** | `web/` (`index.html`, `app.css`, `js/{api,preview,timeline,inspector,app}.js`) | Self-hosted `Inter Tight` + `JetBrains Mono`, Light (Paper & Mint) and true `#000000` AMOLED Void themes, GPU `<video>` playback, live multi-stroke caption Canvas & transform gizmo, Sony Vegas multi-track timeline |

## Performance Fix for Large VODs (e.g. 64 GB, 4-Hour 1080p60)

- **Playback:** Streams directly to Chromium's hardware-accelerated `<video>` element via 64-bit byte-range HTTP (`206 Partial Content`) — measured **60 fps (`179` frames / `2.961s`, `0` dropped frames)** and **27 ms deep seek at 32 GB** on a 63.95 GB 4-hour DaVinci Resolve H.264 export.
- **Waveforms:** Windowed `ffmpeg -ss <start> -t <dur>` streaming straight into peak bins (never buffers whole-file PCM in RAM) — **~238 ms** for a 30-second viewport on a 4-hour file.
- **Export:** Persistent sequential FFmpeg reader with `set_decode_fps`, generous 2500 ms forward tolerance, unrotated row-blit fast path, and Loop Region export (`range_only`).

## Quick Start (Windows)

```powershell
# Run tests, typecheck, and lint
.\test.ps1

# Build clippa-v2.exe (auto-copies WebView2Loader.dll beside exe)
.\build.ps1

# Launch native WebView2 desktop studio
.\run.ps1

# Optional flags
.\clippa-v2.exe --demo --open "C:\path\to\video.mp4"
.\clippa-v2.exe --server-only --port 18420 --open "C:\path\to\video.mp4"
```

## Sony Vegas Keyboard Shortcuts

| Key | Action |
|---|---|
| `Space` | Play / Pause |
| `J` / `K` / `L` | Back 2s / Pause / Play & cycle speed |
| `S` | Split selected or active-track event at playhead |
| `F8` | Toggle magnetic snapping |
| `I` / `O` / `Q` | Set Loop In / Set Loop Out / Toggle Loop playback |
| `M` | Add timeline marker |
| `Z` | Toggle 2.25× Pan/Crop snap zoom |
| `1`–`9` | Assign speaker profile to selected caption |
| `Ctrl+Enter` | Chain next caption |
| `Ctrl+D` | Duplicate selected caption |
| `Ctrl+Z` / `Ctrl+Y` | Undo / Redo |
| `Ctrl+S` | Save `.clippa` project |
| `Ctrl+K` | Open Command Palette |
| `Delete` | Delete selected caption or clip |
