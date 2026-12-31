@echo off
title MTC Salalah - Desktop App Launcher
set "PATH=C:\Program Files\nodejs;C:\Program Files (x86)\nodejs;%LOCALAPPDATA%\Programs\nodejs;%PATH%"
cd /d "D:\MODERN-main"

:: Start local server silently in background if port 3000 is not yet listening
powershell -NoProfile -WindowStyle Hidden -Command "try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 http://localhost:3000/api/local/health; exit 0 } catch { exit 1 }"
if errorlevel 1 (
  start /min "" cmd /c "node D:\MODERN-main\local-server\server.mjs"
  timeout /t 2 /nobreak >nul
)

:: Open maximized in Standalone Desktop App window (exact same comfortable scale as Online)
if exist "C:\Program Files\Google\Chrome\Application\chrome.exe" (
  start "" "C:\Program Files\Google\Chrome\Application\chrome.exe" --app=http://localhost:3000 --start-maximized
  exit /b 0
)
if exist "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe" (
  start "" "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe" --app=http://localhost:3000 --start-maximized
  exit /b 0
)
if exist "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" (
  start "" "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --app=http://localhost:3000 --start-maximized
  exit /b 0
)
if exist "C:\Program Files\Microsoft\Edge\Application\msedge.exe" (
  start "" "C:\Program Files\Microsoft\Edge\Application\msedge.exe" --app=http://localhost:3000 --start-maximized
  exit /b 0
)
start "" http://localhost:3000
