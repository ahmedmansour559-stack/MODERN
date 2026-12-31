@echo off
title MTC Salalah - Allow Shop Phones Through Windows Firewall (Port 3000)
echo ================================================================
echo   Opening TCP Port 3000 on Private Wi-Fi ONLY for Shop Phones
echo ================================================================
echo.

netsh advfirewall firewall delete rule name="MTC Local Server Port 3000" >nul 2>nul
netsh advfirewall firewall add rule name="MTC Local Server Port 3000" dir=in action=allow protocol=TCP localport=3000 profile=private

if errorlevel 1 (
  echo.
  echo [!] Please RIGHT-CLICK this file and choose "Run as administrator"!
  echo.
  pause
  exit /b 1
)

echo.
echo [OK] Port 3000 is now open for your shop Wi-Fi (Private network only)!
echo Phones on "MTC new-5G" Wi-Fi can now open:
echo   http://mtcc.local:3000
echo   http://192.168.100.118:3000
echo.
pause
