@echo off
title Golos Uzbekistana - admin tayinlash
cd /d "%~dp0"
echo Avval saytda ro'yxatdan o'ting, keyin shu yerga o'sha email'ni yozing.
echo.
set /p EMAIL=Email: 
if "%EMAIL%"=="" (
  echo Email kiritilmadi.
  pause
  exit /b 1
)
call npm run make-admin -- "%EMAIL%"
echo.
echo Brauzerda sahifani yangilang (F5).
pause
