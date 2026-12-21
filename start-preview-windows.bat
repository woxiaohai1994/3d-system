@echo off
chcp 65001 >nul
cd /d "%~dp0"
node editor-integration\scripts\release-local.mjs preview
if errorlevel 1 pause
