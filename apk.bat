@echo off
chcp 65001 >nul
title Golos Uzbekistana - APK yig'ish
cd /d "%~dp0mobile"
rem Kompyuterda Git bo'lmasa ham yig'ilsin (fayllar .easignore bo'yicha yuboriladi)
set EAS_NO_VCS=1
echo.
echo  Golos Uzbekistana - Android ilovasini (APK) yig'ish
echo  ---------------------------------------------------
echo  Ilova Expo bulutida yig'iladi. Sizdan faqat Expo hisobi kerak (expo.dev, bepul).
echo.
rem Har safar: yangi qo'shilgan paketlar ham o'rnatilsin (o'rnatilganlari qayta yuklanmaydi)
(
  echo  Kerakli paketlar tekshirilmoqda / o'rnatilmoqda, 1-5 daqiqa kuting...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo  XATO: paketlar o'rnatilmadi. Internetni tekshirib, qaytadan ishga tushiring.
    pause
    exit /b 1
  )
)
if not exist node_modules\expo-media-library (
  echo.
  echo  XATO: paketlar to'liq o'rnatilmadi ^(internet uzilib qoldi^).
  echo  Internetni tekshiring ^(VPN yoqilgan bo'lsa - o'chirib ko'ring^) va apk.bat ni qaytadan ishga tushiring.
  pause
  exit /b 1
)
echo.
echo  [1/3] Expo hisobiga kirish
call npx --yes eas-cli@latest whoami >nul 2>nul
if not errorlevel 1 goto loggedin
echo  Expo'ga Google orqali kirgan bo'lsangiz, parol o'rniga TOKEN kerak:
echo    expo.dev - o'ng yuqorida avatar - Account settings - Access tokens - Create token
echo  Tokenni nusxalab, shu yerga qo'ying (sichqonchaning o'ng tugmasi) va Enter bosing.
echo  Email va parol bilan kirmoqchi bo'lsangiz - shunchaki Enter bosing.
set "EXPO_TOKEN="
set /p "EXPO_TOKEN=Token: "
if defined EXPO_TOKEN goto checktoken
call npx --yes eas-cli@latest login
if errorlevel 1 goto loginfail
goto loggedin
:checktoken
call npx --yes eas-cli@latest whoami
if errorlevel 1 goto loginfail
goto loggedin
:loginfail
echo  XATO: Expo hisobiga kirib bo'lmadi (token yoki parol noto'g'ri, yoki internet yo'q).
pause
exit /b 1
:loggedin
echo.
echo  [2/3] Loyihani Expo'ga ulash (expo.dev dagi "Golos Uzbekistana" loyihasi)
call npx --yes eas-cli@latest init --id f1d7572e-8baf-44d4-84a6-4ec826e82459 --force
echo.
echo  [3/3] APK yig'ish. "Generate a new Android Keystore?" deb so'rasa - Y bosing.
echo  Navbat va yig'ish 15-40 daqiqa davom etishi mumkin. Oynani yopmang.
echo.
call npx --yes eas-cli@latest build --platform android --profile preview
echo.
echo  Tayyor bo'lsa, yuqorida havola va QR-kod chiqadi. Telefonda oching va APK ni o'rnating.
pause
