@echo off
title MTC Salalah - Local LAN Server (Port 3000)
cd /d "%~dp0\.."

set "PATH=C:\Program Files\nodejs;C:\Program Files (x86)\nodejs;%LOCALAPPDATA%\Programs\nodejs;%PATH%"

echo ================================================================
echo   MTC SALALAH - LOCAL LAN SERVER (OFFLINE + AUTO DELTA SYNC)
echo ================================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed on this PC.
  echo Please install Node.js LTS from: https://nodejs.org
  echo Then double-click this file again.
  echo.
  pause
  exit /b 1
)

for /f "tokens=*" %%v in ('node -v') do echo [OK] Node.js %%v

if not exist "dist\index.html" (
  echo.
  echo [1/2] Building app files for first-time offline use...
  if not exist "node_modules" (
    call npm.cmd install --legacy-peer-deps --no-audit --no-fund
    if errorlevel 1 (
      echo [ERROR] npm install failed. Check internet connection and try again.
      pause
      exit /b 1
    )
  )
  call npm.cmd run build
  if errorlevel 1 (
    echo [ERROR] npm run build failed.
    pause
    exit /b 1
  )
)

echo.
echo [2/2] Starting Local LAN Server on Port 3000...
echo Keep this window open. Open http://localhost:3000 in your browser.
echo.

node local-server\server.mjs
echo.
echo [INFO] Server stopped.
pause
