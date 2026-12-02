@echo off
rem Windows launcher: double-click to host online. All the work is in scripts\start-online.mjs.
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 22.12 or newer from https://nodejs.org/ then try again.
) else (
  node scripts\start-online.mjs --open
)
pause
