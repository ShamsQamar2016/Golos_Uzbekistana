@echo off
chcp 65001 >nul
title Golos Uzbekistana - APK yig'ish
cd /d "%~dp0mobile"
echo.
echo  Golos Uzbekistana - Android ilovasini (APK) yig'ish
echo  ---------------------------------------------------
echo  Ilova Expo bulutida yig'iladi. Sizdan faqat Expo hisobi kerak (expo.dev, bepul).
echo.
if not exist node_modules (
  echo  Kerakli paketlar o'rnatilmoqda, 2-5 daqiqa kuting...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo  XATO: paketlar o'rnatilmadi. Internetni tekshirib, qaytadan ishga tushiring.
    pause
    exit /b 1
  )
)
echo.
echo  [1/3] Expo hisobiga kirish
call npx --yes eas-cli@latest whoami >nul 2>nul
if errorlevel 1 (
  echo  Expo hisobingiz email/login va parolini kiriting:
  call npx --yes eas-cli@latest login
  if errorlevel 1 (
    echo  XATO: Expo hisobiga kirib bo'lmadi.
    pause
    exit /b 1
  )
)
echo.
echo  [2/3] Loyihani Expo'ga ulash (birinchi marta "Y" deb javob bering)
call npx --yes eas-cli@latest init
echo.
echo  [3/3] APK yig'ish. "Generate a new Android Keystore?" deb so'rasa - Y bosing.
echo  Navbat va yig'ish 15-40 daqiqa davom etishi mumkin. Oynani yopmang.
echo.
call npx --yes eas-cli@latest build --platform android --profile preview
echo.
echo  Tayyor bo'lsa, yuqorida havola va QR-kod chiqadi. Telefonda oching va APK ni o'rnating.
pause
