@echo off
title Golos Uzbekistana - zaxira nusxa
cd /d "%~dp0"
echo Zaxira nusxa yaratilmoqda...
call npm run backup
echo.
echo Nusxalar "backups" papkasida. Ularni vaqti-vaqti bilan fleshka yoki bulutga ham ko'chirib qo'ying.
pause
