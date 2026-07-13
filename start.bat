@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is required. Install the LTS version from https://nodejs.org
  pause
  exit /b 1
)
if not exist node_modules call npm run setup
if not exist client\dist call npm --prefix client run build
node server\index.js
pause
