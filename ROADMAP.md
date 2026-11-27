# Golos Uzbekistana — ish rejasi

Kelishilgan, lekin hali qilinmagan ishlar. Bajarilganda `[x]` qo'yiladi.

## 1. Sinov (hozir, uydagi kompyuterda)
- [ ] Ovoz yozib ko'rish (mikrofon yoki telefonda yozib, `.ogg`/`.m4a` faylni yuklash)
- [x] Moderatsiya → tasdiqlash → balans to'ldirish → AI ovozlashtirishni demo rejimda sinash
- [x] ElevenLabs kalitini `.env` ga yozib, o'zbekcha sifatni sinash
      (`eleven_multilingual_v2` va `eleven_v3` modellarini solishtirish)
- [ ] Buyurtma jarayoni: topshirish → tuzatish → qabul / nizo

- [x] Telegram botni ulash: BotFather tokeni → `.env` → admin panel → «Telegram'ni ulash» (ishlayapti)

## 2. Domen va internetga chiqarish
- [x] Domen olindi: **sonomedia.uz** (TurON, 2027-11-26 gacha)
      — DNS ni to'liq boshqarish mumkin (javob keldi); verifikatsiya (ID karta) kutilmoqda, balans to'ldirilgan
- [x] Render.com uchun sozlash fayli (doimiy disk bilan: baza va audio fayllar uchun)
- [x] Domen Render'ga ulandi, HTTPS, `PUBLIC_URL=https://sonomedia.uz`; email (Resend) ulandi
- [x] Ma'lumotlar zaxirasi (backup) tartibi — avtomatik, backup.bat / restore.bat
- [x] Sayt nomi "Golos Uzbekistana", domen — sonomedia.uz

## 3. To'lovlar
- [ ] Click/Payme'dan keyin: ovozlarni **oylik obuna** va **eksklyuziv ijara** (bitta brendga, muddatli)
- [ ] Click va Payme orqali balansni onlayn to'ldirish (hozir admin qo'lda to'ldiradi)
- [ ] Ovoz egalariga pulni avtomatik o'tkazish (hozir admin qo'lda "to'landi" deb belgilaydi)

## 4. AI ovoz
- [ ] **Aisha AI** ni uchinchi provayder sifatida o'rganish (o'zbekcha klonlash; mahalliy server)
- [ ] O'zbekcha uchun eng yaxshi provayder/modelni tanlash

## 5. Mijozlar oqimi (ElevenLabs tajribasidan)
- [x] Google uchun maxsus sahifalar: /ovoz/reklama, audiokitob, multfilm, video, avtojavob + sitemap.xml
- [ ] Google Search Console'ga sonomedia.uz va sitemap.xml ni qo'shish
- [x] Bosh sahifada ro'yxatdan o'tmasdan bepul sinash (200 belgi, kuniga 3 marta)
- [ ] Keyinchalik: reklama sayti va ishchi dastur (`/app`) ni ajratish

## 5b. AI yordamchi
- [x] Saytda AI yordamchi (Claude Haiku 5.5): savol-javob, ovoz topish, administratorga yuborish
- [x] console.anthropic.com da API kalit olish (Anthropic API O'zbekistonda ishlashini tekshirish) va `.env` ga yozish
- [ ] O'zbekcha javoblar sifatini sinash; yetmasa CHAT_MODEL ni claude-sonnet-5-5 ga almashtirish

## 5b. Video yaratish
- [x] 3 sifat darajasi (arzon / o'rta / professional), AI ssenariy, AI rasm, ovoz, subtitr
- [ ] FAL_KEY bilan haqiqiy rasm va Kling video sifatini sinash; narxlarni fal.ai xarajatiga moslash
- [x] Paket narxlari, bepul ssenariy ko'rish, tayyor g'oyalar, avtomatik ovoz, fon musiqasi, namuna videolar
- [ ] Admin panelda har kayfiyat uchun 3–5 ta litsenziyasi toza musiqa yuklash
- [ ] Har paketdan bitta video yaratib, «Namuna qilish»
- [ ] fal.ai hisobidagi haqiqiy xarajatni 10 ta videodan keyin ko'rib, narxlarni moslash

## 5c. Mobil ilova (Expo / React Native)
- [x] Mobil API (`/api/m/v1`): kirish, ovozlar, AI ovoz, buyurtmalar, video, kabinet, yordamchi
- [x] Expo ilova: kirish, katalog, ovoz sahifasi va pleer, AI ovoz
- [x] Video yaratish ekranlari, buyurtmalar, kabinet, chat, 3 til, tungi rejim
- [ ] Telefonda (Expo Go) sinash: audio/video pleer, rasm va fayl yuklash
- [ ] Ilova belgisi (icon) va ochilish ekrani (splash) — logotip bilan
- [ ] Google Play uchun build (EAS): `npx eas-cli build -p android`
- [ ] Push-xabarnomalar ("Video tayyor", "Yangi buyurtma")
- [ ] Google Play ($25) va App Store ($99/yil) — to'lov qoidalarini aniqlash

## 6. Huquqiy masalalar (rasmiy ishga tushirishdan oldin)
- [ ] Yurist bilan: foydalanish shartlari, ovoz litsenziyasi, nizolar tartibi
- [ ] Shaxsiy ma'lumotlar qonuni: ma'lumotlarni O'zbekistondagi serverda saqlash talabi
      (TCLOUD VDS/VPS yoki boshqa mahalliy xosting)
- [ ] Bolalar ovozi bo'limini yuristga ko'rsatish
- [ ] Taniqli ovozlar bilan shartnoma namunasi
- [ ] **Afsonaviy ovozlar:** merosxo'rlar bilan litsenziya shartnomasi namunasi (yurist bilan);
      birinchi afsonaviy ovozni faqat shu shartnoma imzolangandan keyin e'lon qilish
      (shundan keyin `.env` da `LEGEND_ENABLED=true`)
- [ ] Arxiv yozuvlari egalari (O'zbekfilm, MTRK va boshqalar) bilan hamkorlik imkoniyatini o'rganish

## 7. Kichik ishlar
- [ ] GitHub repozitoriyasi nomini o'zgartirish (ixtiyoriy)
