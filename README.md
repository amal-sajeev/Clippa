# ClippaClippa

A desktop subtitle styling and rendering tool. Load a video, create or import subtitles, style them with fine-grained control over fonts, colors, strokes, shadows, animations, and effects, then render the final result with FFmpeg — all from a native desktop window.

Built with Python, pywebview, FastAPI, and vanilla JavaScript.

---

## Features

### Subtitle Editing
- Create, duplicate, split, merge, and delete subtitle blocks
- Edit timing and text inline in the subtitle list
- Import subtitles from **SRT**, **ASS**, **SSA**, and **VTT** files
- Export to **SRT** or **ASS**
- Overlap detection within the same track
- Ctrl+Enter workflow: commit text and instantly create the next subtitle block

### Rich Styling
- **Font**: family (searchable picker with system fonts), size, bold, italic, letter spacing
- **Color & Opacity**: primary text color with adjustable opacity
- **Strokes**: multiple outlines with independent width, color, and join style
- **Shadows**: multiple drop shadows with offset, blur, and color controls
- **Background Box**: colored backdrop with padding, border radius, and border styling
- **Position**: horizontal alignment (left/center/right), vertical placement (top/middle/bottom/custom), margin controls, and free drag-to-position on the video preview

### Speakers & Tracks
- **Speakers**: named speaker profiles, each with their own style — assign to subtitles by dropdown or number keys (1-9)
- **Tracks**: multiple subtitle tracks displayed as horizontal lanes in the timeline — each track has its own style, can be toggled visible/hidden, and subtitles on different tracks can overlap freely
- **Style resolution chain**: Speaker style > Track style > Default style

### Animations & Effects
- **Entry transitions**: fade in, slide (left/right/top/bottom), scale up/down, blur in, typewriter, bounce, drop, rotate in
- **Exit transitions**: fade out, slide, scale, blur out, rotate out
- **Effects**: gaussian blur, outer glow, neon glow, chromatic aberration, pixelate
- Configurable duration for entry and exit animations
- Real-time canvas preview of all animations and effects

### Timeline
- Zoomable, scrollable multi-lane timeline with one lane per track
- Drag subtitle blocks to reposition in time or move between tracks
- Drag block edges to resize duration
- Click track labels to switch active track
- Right-click context menu for speaker assignment
- Color-coded blocks by speaker or track

### Rendering
- Render subtitles burned into video via FFmpeg
- Subtitles-only mode with solid color or transparent background (ProRes 4444)
- Codec support: H.264, H.265, NVENC (H.264/HEVC), VP9, SVT-AV1, ProRes
- Resolution presets: source, 720p, 1080p, 1440p, 4K
- Quality (CRF), preset, and FPS controls
- Audio: copy/AAC/Opus/MP3 with bitrate selection
- Output containers: MP4, MKV, WebM, MOV
- Real-time progress via WebSocket

### Other
- **Undo/Redo** with up to 200 history steps
- **Style presets**: save and load named style configurations
- **Project files** (`.clippa`): save and restore full project state including video path, subtitles, speakers, tracks, and styles
- **Autosave** every 60 seconds when a project file is set
- **5 color themes**: Midnight Ember, Charcoal, Monokai, Nord, High Contrast

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Space` | Play / Pause |
| `Arrow Left` | Seek back 5 seconds |
| `Shift + Arrow Left` | Seek back 1 second |
| `Arrow Right` | Seek forward 5 seconds |
| `Shift + Arrow Right` | Seek forward 1 second |
| `,` | Previous frame |
| `.` | Next frame |
| `Enter` | Add new subtitle at current time |
| `Delete` | Delete selected subtitle |
| `Ctrl + Z` | Undo |
| `Ctrl + Y` | Redo |
| `Ctrl + S` | Save project |
| `Ctrl + D` | Duplicate selected subtitle |
| `Ctrl + B` | Split subtitle at playhead |
| `Ctrl + M` | Merge with next subtitle |
| `Ctrl + T` | Cycle active track |
| `Ctrl + Enter` | (In text box) Create next subtitle and focus it |
| `1` - `9` | Assign speaker 1-9 to selected subtitle |

---

## Requirements

- **Python 3.10+**
- **FFmpeg** and **FFprobe** on your system PATH

### Python Dependencies

```
fastapi
uvicorn[standard]
pywebview
pysubs2
pydantic
aiofiles
python-multipart
```

---

## Installation

```bash
git clone https://github.com/yourusername/clippaclippa.git
cd clippaclippa
pip install -r requirements.txt
```

Make sure `ffmpeg` and `ffprobe` are installed and available on your PATH:
- **Windows**: download from [ffmpeg.org](https://ffmpeg.org/download.html) and add the `bin` folder to your PATH
- **macOS**: `brew install ffmpeg`
- **Linux**: `sudo apt install ffmpeg` or equivalent

---

## Usage

```bash
python app.py
```

A native window will open with the full editor. From there:

1. **Open Video** to load a video file
2. **Import Subs** to load existing subtitles, or click **Add** / press `Enter` to create new ones
3. Style subtitles using the right-hand panel — changes apply to the speaker or track of the selected subtitle
4. Use the **timeline** to visually arrange, resize, and reorder subtitle blocks
5. **Render** to export the final video with subtitles burned in

---

## Project Structure

```
clippaclippa/
├── app.py                          # Entry point — pywebview + uvicorn
├── requirements.txt
├── backend/
│   ├── server.py                   # FastAPI app, static files, route mounting
│   ├── models/
│   │   ├── animation.py            # Animation preset model
│   │   ├── project.py              # Speaker, Track, ProjectData models
│   │   ├── style.py                # SubtitleStyle and related models
│   │   └── subtitle.py             # SubtitleEntry model
│   ├── routes/
│   │   ├── video.py                # Video load/stream endpoints
│   │   ├── subtitles.py            # Import/export endpoints
│   │   ├── fonts.py                # System font listing
│   │   ├── project.py              # Project save/load
│   │   └── render.py               # WebSocket render endpoint
│   └── services/
│       ├── ass_generator.py        # ASS subtitle file generation
│       ├── effects_pipeline.py     # Two-pass FFmpeg for effects
│       ├── ffmpeg.py               # FFmpeg/FFprobe wrapper
│       ├── font_manager.py         # System font discovery
│       └── subtitle_parser.py      # pysubs2 import/export
└── frontend/
    ├── index.html                  # Application shell
    ├── css/
    │   └── main.css                # Styles and theme definitions
    └── js/
        ├── app.js                  # Initialization and menu actions
        ├── state.js                # Reactive state management
        ├── video-player.js         # Video playback controls
        ├── subtitle-list.js        # Subtitle list UI and operations
        ├── subtitle-renderer.js    # Canvas subtitle preview overlay
        ├── timeline.js             # Multi-lane timeline canvas
        ├── style-editor.js         # Style panel controls
        ├── hotkeys.js              # Keyboard shortcuts
        ├── animation-engine.js     # Transition state computation
        ├── effects-preview.js      # Canvas effect approximations
        ├── render-dialog.js        # Render modal and WebSocket progress
        └── api.js                  # HTTP/WebSocket client helpers
```

---

## License

This project is provided as-is for personal use.
