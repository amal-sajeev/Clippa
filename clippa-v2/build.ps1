# Zero-configuration Windows build script for ClippaClippa v2 (Blood + Direct2D + Edge WebView2)
param(
    [switch]$Dev,
    [switch]$Console,
    [string]$Out = "clippa-v2.exe"
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

# 1. Locate Blood
$blood = "$env:LOCALAPPDATA\Programs\Blood\bin\blood.exe"
if (-not (Test-Path $blood)) {
    $cmd = Get-Command blood -ErrorAction SilentlyContinue
    if ($cmd) { $blood = $cmd.Source } else { throw "Blood compiler not found. Run install.ps1 first." }
}

# 2. Locate LLVM (clang.exe + lld-link.exe)
$llvmBin = "C:\Program Files\LLVM\bin"
if (Test-Path $llvmBin) {
    $env:PATH = "$llvmBin;$(Split-Path $blood);$env:PATH"
} else {
    $env:PATH = "$(Split-Path $blood);$env:PATH"
}

# 3. Auto-discover MSVC + Windows 10/11 SDK headers & libs (supports VS 2022 & VS 18 / 2026)
$vsRoots = @(
    "${env:ProgramFiles(x86)}\Microsoft Visual Studio",
    "$env:ProgramFiles\Microsoft Visual Studio"
)
$msvcDir = $null
foreach ($root in $vsRoots) {
    if (Test-Path $root) {
        $found = Get-ChildItem $root -Recurse -Filter "vcruntime.h" -ErrorAction SilentlyContinue |
            Sort-Object FullName -Descending | Select-Object -First 1
        if ($found) {
            $msvcDir = Split-Path (Split-Path $found.FullName -Parent) -Parent
            break
        }
    }
}
if (-not $msvcDir) { throw "MSVC Build Tools (vcruntime.h) not found." }

$sdkRoot = "${env:ProgramFiles(x86)}\Windows Kits\10"
$sdkVer = Get-ChildItem "$sdkRoot\Include" -Directory |
    Where-Object { Test-Path "$($_.FullName)\ucrt\math.h" } |
    Sort-Object Name -Descending | Select-Object -First 1 -ExpandProperty Name
if (-not $sdkVer) { throw "Windows 10/11 SDK not found under $sdkRoot." }

$env:INCLUDE = "$msvcDir\include;$sdkRoot\Include\$sdkVer\ucrt;$sdkRoot\Include\$sdkVer\um;$sdkRoot\Include\$sdkVer\shared;$sdkRoot\Include\$sdkVer\winrt"
$env:LIB     = "$msvcDir\lib\x64;$sdkRoot\Lib\$sdkVer\ucrt\x64;$sdkRoot\Lib\$sdkVer\um\x64"

Write-Host "[ClippaClippa v2] Checking Blood code..." -ForegroundColor Cyan
& $blood check
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[ClippaClippa v2] Building native Windows WebView2 + Direct2D executable -> $Out ..." -ForegroundColor Cyan
if ($Dev) {
    & $blood build clippa.main --dev -o $Out
} else {
    & $blood build clippa.main -o $Out
}
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$fullOut = (Resolve-Path $Out).Path

# 4. Embed multi-resolution Windows app icon
if (Test-Path ".\embed_icon.ps1") {
    & .\embed_icon.ps1 -ExePath $fullOut
}

# 5. Convert PE subsystem to WINDOWS GUI (zero console window on double-click!) unless -Console requested
if (-not $Console) {
    $editbin = Join-Path $msvcDir "bin\Hostx64\x64\editbin.exe"
    if (Test-Path $editbin) {
        & $editbin /NOLOGO /SUBSYSTEM:WINDOWS $fullOut
        if ($LASTEXITCODE -ne 0) { throw "editbin /SUBSYSTEM:WINDOWS failed." }
        Write-Host "[ClippaClippa v2] Configured Windows GUI subsystem (zero console window on launch)" -ForegroundColor Cyan
    } else {
        Write-Warning "editbin.exe not found under $msvcDir; executable will use default subsystem."
    }
}

# 6. Copy WebView2Loader.dll beside the executable
if (Test-Path "native\webview2\WebView2Loader.dll") {
    $outDir = Split-Path $fullOut -Parent
    Copy-Item "native\webview2\WebView2Loader.dll" (Join-Path $outDir "WebView2Loader.dll") -Force
}

$item = Get-Item $fullOut
$mb = [math]::Round($item.Length / 1MB, 2)
Write-Host "[ClippaClippa v2] Built $($item.Name) ($mb MB) successfully!" -ForegroundColor Green
