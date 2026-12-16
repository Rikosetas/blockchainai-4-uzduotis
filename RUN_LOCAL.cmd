@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 LTS with npm from https://nodejs.org/en/download
  pause
  exit /b 1
)
if not exist "node_modules\hardhat\dist\src\cli.js" (
  echo Open a terminal in this folder and run: npm install
  pause
  exit /b 1
)
node scripts/local.mjs
if errorlevel 1 pause
