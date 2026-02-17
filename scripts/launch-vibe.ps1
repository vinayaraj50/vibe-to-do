$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$CmdLauncher = Join-Path $ScriptDir "launch-vibe.cmd"

if (-not (Test-Path $CmdLauncher)) {
    Write-Error "Missing launcher: $CmdLauncher"
    exit 1
}

Write-Host "Starting Vibe-To-Do..." -ForegroundColor Cyan
& cmd.exe /c "`"$CmdLauncher`""
exit $LASTEXITCODE
