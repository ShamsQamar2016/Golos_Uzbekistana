# Golos Uzbekistana — ish rejasi

Kelishilgan, lekin hali qilinmagan ishlar. Bajarilganda `[x]` qo'yiladi.

## 1. Sinov (hozir, uydagi kompyuterda)
- [ ] Ovoz yozib ko'rish (mikrofon yoki telefonda yozib, `.ogg`/`.m4a` faylni yuklash)
- [ ] Moderatsiya → tasdiqlash → balans to'ldirish → AI ovozlashtirishni demo rejimda sinash
- [ ] ElevenLabs kalitini `.env` ga yozib, o'zbekcha sifatni sinash
      (`eleven_multilingual_v2` va `eleven_v3` modellarini solishtirish)
- [ ] Buyurtma jarayoni: topshirish → tuzatish → qabul / nizo

- [ ] Telegram botni ulash: BotFather tokeni → `.env` → botga /myid → TELEGRAM_ADMIN_CHAT_ID

## 2. Domen va internetga chiqarish
- [ ] `sonovox.uz` domenini sotib olish (TCLOUD / Turon Media, 30 000 so'm/yil)
      — DNS yozuvlarini (A, CNAME) o'zimiz qo'sha olishimizni so'raganmiz, javob kutilmoqda
- [ ] Render.com uchun sozlash fayli (doimiy disk bilan: baza va audio fayllar uchun)
- [ ] Domenni Render'ga ulash, HTTPS, `PUBLIC_URL=https://sonovox.uz`
- [ ] Ma'lumotlar zaxirasi (backup) tartibi
- [ ] Sayt nomi "Golos Uzbekistana" bo'lib qoladi, domen — sonovox.uz

## 3. To'lovlar
- [ ] Click va Payme orqali balansni onlayn to'ldirish (hozir admin qo'lda to'ldiradi)
- [ ] Ovoz egalariga pulni avtomatik o'tkazish (hozir admin qo'lda "to'landi" deb belgilaydi)

## 4. AI ovoz
- [ ] **Aisha AI** ni uchinchi provayder sifatida o'rganish (o'zbekcha klonlash; mahalliy server)
- [ ] O'zbekcha uchun eng yaxshi provayder/modelni tanlash

## 5. Mijozlar oqimi (ElevenLabs tajribasidan)
- [ ] Google uchun maxsus sahifalar: "Reklama uchun o'zbekcha ovoz", "Audiokitob ovozi",
      "Multfilm dublyaji uchun bolalar ovozi" va h.k. — har birida mos ovozlar va "Sinab ko'ring"
- [ ] Bosh sahifada ro'yxatdan o'tmasdan bepul sinash (100–200 belgi chegarasi bilan)
- [ ] Keyinchalik: reklama sayti va ishchi dastur (`/app`) ni ajratish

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
