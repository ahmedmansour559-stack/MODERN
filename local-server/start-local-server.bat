@echo off
chcp 65001 >nul
title MTC Salalah - Local LAN Server (Offline + Delta Sync)
cd /d "%~dp0\.."

echo ================================================================
echo   مركز التقنية الحديثة - صلالة  ^|  السيرفر المحلي + المزامنة الذكية
echo ================================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [خطأ] لم يتم العثور على Node.js على هذا الجهاز!
  echo حمّل النسخة الرسمية المستقرة ^(Node.js 22 LTS^) من:
  echo   https://nodejs.org
  echo ثم أعد تشغيل هذا الملف مرة أخرى.
  echo.
  pause
  exit /b 1
)

for /f "tokens=*" %%v in ('node -v') do set NODE_VER=%%v
echo [OK] Node.js detected: %NODE_VER%

if not exist "dist\index.html" (
  echo.
  echo [1/2] جارٍ تجهيز وبناء ملفات التطبيق لأول مرة ^(يحتاج إنترنت مرة واحدة فقط^)...
  if not exist "node_modules" (
    call npm install
    if errorlevel 1 (
      echo [خطأ] فشل تثبيت الحزم — تأكد من الاتصال بالإنترنت ثم أعد المحاولة.
      pause
      exit /b 1
    )
  )
  call npm run build
  if errorlevel 1 (
    echo [خطأ] فشل بناء الواجهة.
    pause
    exit /b 1
  )
)

echo.
echo [2/2] تشغيل السيرفر المحلي على الشبكة الداخلية ^(Port 3000^)...
echo ملاحظة: إذا ظهرت نافذة Windows Firewall اضغط "Allow Access / السماح بالوصول"
echo لتتمكن هواتف وأجهزة المحل من الدخول على نفس شبكة الواي فاي.
echo.

node local-server\server.mjs
pause
