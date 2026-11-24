@echo off
title Golos Uzbekistana
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js topilmadi. https://nodejs.org saytidan LTS versiyasini o'rnating.
  pause
  exit /b 1
)

rem Kutubxonalar yo'q bo'lsa yoki yangilari qo'shilgan bo'lsa - o'rnatamiz
node scripts/check-deps.js
if errorlevel 1 (
  echo Kerakli fayllar o'rnatilmoqda, 1-2 daqiqa kuting...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo Xatolik: npm install bajarilmadi. Internetni tekshiring.
    pause
    exit /b 1
  )
)

rem 3 soniyadan keyin brauzerda saytni ochadi
start "" /min cmd /c "timeout /t 3 /nobreak >nul & start http://localhost:3000"

echo.
echo  Sayt ishga tushmoqda: http://localhost:3000
echo  Bu oynani YOPMANG - sayt shu oyna ochiq turganda ishlaydi.
echo  To'xtatish uchun: Ctrl + C
echo.
call npm start
pause
