@echo off
chcp 65001 >nul
title Golos Uzbekistana - mobil ilova
cd /d "%~dp0mobile"
echo.
echo  Golos Uzbekistana - mobil ilova (Expo)
echo  ---------------------------------------
echo  1) Telefoningizga "Expo Go" ilovasini o'rnating (Play Market / App Store).
echo  2) Telefon va kompyuter bitta Wi-Fi tarmog'ida bo'lsin.
echo  3) Pastda chiqadigan QR-kodni Expo Go (Android) yoki Kamera (iPhone) bilan skanerlang.
echo.
if not exist node_modules (
  echo  Birinchi ishga tushirish: kerakli paketlar o'rnatilmoqda, 2-5 daqiqa kuting...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo.
    echo  XATO: paketlar o'rnatilmadi. Internetni tekshirib, qaytadan ishga tushiring.
    pause
    exit /b 1
  )
)
echo  Agar telefon ulana olmasa, bu oynani yoping va mobile-tunnel.bat ni ishga tushiring.
echo.
call npx expo start
pause
