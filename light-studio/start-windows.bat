@echo off
setlocal
cd /d "%~dp0"
where bun >nul 2>nul || (echo Bun is required: https://bun.sh & pause & exit /b 1)
if not exist node_modules\ffmpeg-static\ffmpeg.exe (
  bun install
  if errorlevel 1 (pause & exit /b 1)
)
bun server.ts --open
if errorlevel 1 pause

