# Builds a self-contained, double-click Windows portable release of ClippaClippa v2
param(
    [switch]$SkipTests,
    [string]$Version = "2.0.0"
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if (-not $SkipTests) {
    Write-Host "[Package] Running full Blood test suite & linter..." -ForegroundColor Cyan
    & .\test.ps1
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

$distRoot = Join-Path $PSScriptRoot "dist"
$pkgDir   = Join-Path $distRoot "ClippaClippa-v2"
$zipPath  = Join-Path $distRoot "ClippaClippa-v2-win64.zip"

if (Test-Path $pkgDir) { Remove-Item $pkgDir -Recurse -Force }
New-Item -ItemType Directory -Path $pkgDir -Force | Out-Null

# 1. Build release executable in clippa-v2/ AND copy into portable folder as ClippaClippa.exe
Write-Host "[Package] Building release Windows GUI executable..." -ForegroundColor Cyan
& .\build.ps1 -Out "clippa-v2.exe"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Copy-Item (Join-Path $PSScriptRoot "clippa-v2.exe") (Join-Path $pkgDir "ClippaClippa.exe") -Force
Copy-Item (Join-Path $PSScriptRoot "native\webview2\WebView2Loader.dll") (Join-Path $pkgDir "WebView2Loader.dll") -Force

# 2. Bundle web UI assets (HTML, CSS, JS, fonts) & local transcription worker
$destWeb = Join-Path $pkgDir "web"
Copy-Item (Join-Path $PSScriptRoot "web") $destWeb -Recurse -Force
$destNative = Join-Path $pkgDir "native"
New-Item -ItemType Directory -Path $destNative -Force | Out-Null
Copy-Item (Join-Path $PSScriptRoot "native\clippa_transcribe.py") (Join-Path $destNative "clippa_transcribe.py") -Force

# 3. Write concise end-user quick-start README
$readme = @"
ClippaClippa v$Version — Native Windows Video & Kinetic Caption Studio
======================================================================

HOW TO RUN (No Python, no scripts, no installer required!)
----------------------------------------------------------
1. Double-click `ClippaClippa.exe` to launch the Studio window.
   (You can also drag-and-drop any video or `.clippa` project file directly onto `ClippaClippa.exe`.)
2. Keep `ClippaClippa.exe`, `WebView2Loader.dll`, and the `web\` folder together in the same directory.

REQUIREMENTS
------------
- Windows 10/11 (64-bit) with Microsoft Edge WebView2 Runtime (pre-installed on Windows 11 & updated Windows 10).
- FFmpeg (`ffmpeg.exe` & `ffprobe.exe`) on your system PATH (or placed beside `ClippaClippa.exe`) for media probing, waveform extraction, proxies, and MP4/WebM export.
  Install via PowerShell: `winget install Gyan.FFmpeg`
- Optional: `insanely-fast-whisper` (`pipx install insanely-fast-whisper`) only if you use the built-in Whisper AI auto-transcription button.

VEGAS / FCP QUICK HOTKEYS
-------------------------
- Space / J-K-L       : Play/Pause & Shuttle
- S                   : Split clip at playhead (or split both sides of a time selection!)
- Ruler Drag / I & O  : Set time/loop selection region
- Q                   : Toggle Loop Playback
- Ctrl + Drag Edge    : Time-stretch / speed ramp clip
- F8                  : Toggle magnetic snapping
- Ctrl + Z / Ctrl + Y : Undo / Redo (200 steps + automatic crash recovery in %LOCALAPPDATA%\ClippaClippa\Recovery)
- Ctrl + S            : Save project
"@
Set-Content -Path (Join-Path $pkgDir "README.txt") -Value $readme -Encoding UTF8

# 4. Create portable zip archive
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
Compress-Archive -Path $pkgDir -DestinationPath $zipPath -CompressionLevel Optimal

$exeSize = [math]::Round((Get-Item (Join-Path $pkgDir "ClippaClippa.exe")).Length / 1MB, 2)
$zipSize = [math]::Round((Get-Item $zipPath).Length / 1MB, 2)
Write-Host ""
Write-Host "[Package] Portable folder ready: $pkgDir" -ForegroundColor Green
Write-Host "[Package] Executable: ClippaClippa.exe ($exeSize MB)" -ForegroundColor Green
Write-Host "[Package] Release zip: $zipPath ($zipSize MB)" -ForegroundColor Green
