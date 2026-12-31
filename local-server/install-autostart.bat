@echo off
chcp 65001 >nul
title تثبيت التشغيل التلقائي للسيرفر المحلي مع ويندوز

set "SCRIPT_DIR=%~dp0"
set "STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "VBS_FILE=%STARTUP_DIR%\MTC-Local-Server.vbs"

echo Set WshShell = CreateObject("WScript.Shell") > "%VBS_FILE%"
echo WshShell.Run """%SCRIPT_DIR%start-local-server.bat""", 7, False >> "%VBS_FILE%"

echo.
echo [تم بنجاح] سيتم تشغيل السيرفر المحلي تلقائياً في الخلفية عند تشغيل الكمبيوتر!
echo مكان ملف التشغيل التلقائي:
echo   %VBS_FILE%
echo.
pause
