@echo off
title MTC Salalah - Enable Auto-Start on Windows Boot
set "SCRIPT_DIR=%~dp0"
set "STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "VBS_FILE=%STARTUP_DIR%\MTC-Local-Server.vbs"

> "%VBS_FILE%" echo Set WshShell = CreateObject("WScript.Shell")
>> "%VBS_FILE%" echo WshShell.Run """%SCRIPT_DIR%start-local-server.bat""", 7, False

echo.
echo [OK] Auto-start enabled! The local server will launch automatically when Windows starts.
echo Startup file: %VBS_FILE%
echo.
pause
