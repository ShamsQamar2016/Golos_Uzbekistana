@echo off
title Golos Uzbekistana - zaxiradan tiklash
cd /d "%~dp0"
echo DIQQAT: avval saytni to'xtating (start.bat oynasini yoping)!
echo Hozirgi ma'lumotlar o'chirilmaydi, "backups\before-restore_..." papkasiga ko'chiriladi.
echo.
echo Mavjud zaxira nusxalar:
dir /b /ad /o-n backups 2>nul | findstr /r "^[0-9]"
echo.
set /p NAME=Qaysi nusxadan tiklaymiz (nomini yozing yoki: latest): 
if "%NAME%"=="" exit /b 1
set /p OK=Rostdan ham tiklaymizmi? Tasdiqlash uchun HA deb yozing: 
if /i not "%OK%"=="HA" (
  echo Bekor qilindi.
  pause
  exit /b 1
)
node --env-file-if-exists=.env --disable-warning=ExperimentalWarning scripts/restore.js "%NAME%" --yes
pause
