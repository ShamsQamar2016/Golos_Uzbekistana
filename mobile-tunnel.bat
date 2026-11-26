@echo off
chcp 65001 >nul
title Golos Uzbekistana - mobil ilova (tunnel)
cd /d "%~dp0mobile"
if not exist node_modules call npm install --no-audit --no-fund
echo.
echo  Tunnel rejimi: telefon boshqa tarmoqda bo'lsa ham ulanadi (biroz sekinroq).
echo  Birinchi marta qo'shimcha paket o'rnatishni so'rasa - "Y" ni bosing.
echo.
call npx expo start --tunnel
pause
