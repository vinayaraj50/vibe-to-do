@echo off
setlocal

set "KIT_ROOT=%~dp0.."
for %%I in ("%KIT_ROOT%") do set "KIT_ROOT=%%~fI"
set "VIBE_URL=http://127.0.0.1:3001/"

curl -s -f http://127.0.0.1:3001/tasks >nul 2>nul
if errorlevel 1 (
  start "" /min cmd /c "cd /d ""%KIT_ROOT%"" && node scripts\vibe-task-ops.js serve"
  timeout /t 1 /nobreak >nul
)

start "" "%VIBE_URL%"
echo Vibe-To-Do launch complete.
endlocal
