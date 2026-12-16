@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
set "COYDE_NODE=%~dp0runtime\node.exe"
if not exist "%COYDE_NODE%" set "COYDE_NODE=node.exe"
"%COYDE_NODE%" -e "if(Number(process.versions.node.split('.')[0])<22)process.exit(1);require('node:sqlite')" >nul 2>nul
if errorlevel 1 (
  echo CoYde needs the Windows portable package or Node.js 22.16+ with built-in SQLite.
  echo https://github.com/moonlight54321/CoYde/releases
  pause
  exit /b 1
)
"%COYDE_NODE%" bin\serve.mjs --agents --open
if errorlevel 1 pause
endlocal
