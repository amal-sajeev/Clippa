# Run ClippaClippa v2 test suite, typecheck, and lint gate
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

$blood = "$env:LOCALAPPDATA\Programs\Blood\bin\blood.exe"
$llvmBin = "C:\Program Files\LLVM\bin"
$env:PATH = "$llvmBin;$(Split-Path $blood);$env:PATH"

$vsRoots = @("${env:ProgramFiles(x86)}\Microsoft Visual Studio", "$env:ProgramFiles\Microsoft Visual Studio")
$msvcDir = $null
foreach ($root in $vsRoots) {
    if (Test-Path $root) {
        $found = Get-ChildItem $root -Recurse -Filter "vcruntime.h" -ErrorAction SilentlyContinue |
            Sort-Object FullName -Descending | Select-Object -First 1
        if ($found) { $msvcDir = Split-Path (Split-Path $found.FullName -Parent) -Parent; break }
    }
}
$sdkRoot = "${env:ProgramFiles(x86)}\Windows Kits\10"
$sdkVer = Get-ChildItem "$sdkRoot\Include" -Directory |
    Where-Object { Test-Path "$($_.FullName)\ucrt\math.h" } |
    Sort-Object Name -Descending | Select-Object -First 1 -ExpandProperty Name

$env:INCLUDE = "$msvcDir\include;$sdkRoot\Include\$sdkVer\ucrt;$sdkRoot\Include\$sdkVer\um;$sdkRoot\Include\$sdkVer\shared;$sdkRoot\Include\$sdkVer\winrt"
$env:LIB     = "$msvcDir\lib\x64;$sdkRoot\Lib\$sdkVer\ucrt\x64;$sdkRoot\Lib\$sdkVer\um\x64"

Write-Host "=== 1. blood test ===" -ForegroundColor Cyan
& $blood test --format=tty
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "=== 2. blood check ===" -ForegroundColor Cyan
& $blood check
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "=== 3. blood lint ===" -ForegroundColor Cyan
& $blood lint
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "All tests, checks, and lints passed!" -ForegroundColor Green
