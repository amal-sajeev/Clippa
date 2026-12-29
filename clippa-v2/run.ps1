# Build (if needed) and launch ClippaClippa v2
param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$AppArgs
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if (-not (Test-Path ".\clippa-v2.exe")) {
    & .\build.ps1
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

& .\clippa-v2.exe @AppArgs
exit $LASTEXITCODE
