@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
    echo [Spell Forge Studio] Node.js was not found in PATH.
    echo Please install Node.js 18 or newer from https://nodejs.org/ and try again.
    pause
    exit /b 1
)

echo [Spell Forge Studio] Starting server at http://127.0.0.1:4173
echo [Spell Forge Studio] Press Ctrl+C in this window to stop the server.

start "" cmd /c "timeout /t 1 /nobreak >nul & start http://127.0.0.1:4173"
node studio/server.mjs
if errorlevel 1 (
    echo [Spell Forge Studio] Server exited with an error.
    pause
)
endlocal
