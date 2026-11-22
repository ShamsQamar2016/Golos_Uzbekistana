# Golos Uzbekistana

O'zbekiston aholisi uchun ovozlar bozori. Har kim o'z ovozini yozib joylaydi, boshqalar undan
haq evaziga foydalanadi, pulning **70%** ovoz egasiga tushadi. Alohida **«Taniqli ovozlar»** bo'limi bor:
diktorlar, radio boshlovchilari, sharhlovchilar va dublyaj aktyorlari uchun.

Sayt tillari: o'zbekcha (lotin), ўзбекча (кирилл), русский.

## Imkoniyatlar (1-versiya)

- Ro'yxatdan o'tish / kirish
- Brauzerning o'zida mikrofon orqali ovoz yozish (yoki tayyor fayl yuklash)
- **Rozilik yozuvi**: har bir ovoz egasi «bu ovoz meniki» degan matnni o'qib yozadi
- Moderatsiya: admin rozilik yozuvi va namunani tinglab, tasdiqlaydi yoki rad etadi
- «Taniqli ovozlar» uchun ariza: kasb, portfolio, pasport/shartnoma surati (faqat adminga ko'rinadi)
- Katalog: jinsi, yoshi, tili bo'yicha filtr va qidiruv
- Buyurtma: xaridor matn yozadi, ovoz egasi tayyor audiofaylni yuklaydi
  - Pul buyurtma berilganda ushlab qolinadi, natija topshirilganda egasiga 70% o'tadi
  - Ovoz egasi rad etsa yoki xaridor bekor qilsa, pul to'liq qaytariladi
- Balans, tarix, pul yechib olish so'rovi (karta / Click / Payme raqami)
- Admin panel: statistika, moderatsiya, foydalanuvchilar (balans to'ldirish, bloklash), buyurtmalar, to'lovlar

**Hozircha yo'q (keyingi bosqich):** onlayn to'lov (Click/Payme, balansni hozir admin to'ldiradi) va
sun'iy intellekt orqali ovozni klonlash.

## Ishga tushirish

Node.js 22.13 yoki undan yangi versiya kerak (ma'lumotlar bazasi Node'ning o'zidagi SQLite).

```bash
npm install
npm start
# http://localhost:3000
```

Admin tayinlash: avval saytda ro'yxatdan o'ting, keyin:

```bash
npm run make-admin -- sizning@email.uz
```

## Sozlamalar (muhit o'zgaruvchilari)

| O'zgaruvchi | Standart | Ma'nosi |
|---|---|---|
| `PORT` | `3000` | Server porti |
| `DATA_DIR` | `./data` | Ma'lumotlar bazasi papkasi |
| `UPLOAD_DIR` | `./uploads` | Audio va hujjatlar papkasi |
| `REGULAR_PRICE_CENTS` | `500` | Oddiy ovoz narxi, sentda (500 = soatiga $5) |
| `FAMOUS_DEFAULT_PRICE_CENTS` | `2000` | Taniqli ovoz uchun boshlang'ich narx |
| `OWNER_SHARE_PERCENT` | `70` | Ovoz egasining ulushi (%) |
| `MIN_PAYOUT_CENTS` | `1000` | Minimal yechib olish summasi |
| `NODE_ENV` | | `production` bo'lsa cookie'lar faqat HTTPS orqali |

`data/` va `uploads/` papkalarini muntazam zaxiralang: ular foydalanuvchilar, pullar va ovozlarni saqlaydi.

## Tuzilishi

```
src/server.js        — Express ilovasi
src/db.js            — SQLite sxemasi, balans tranzaksiyalari
src/auth.js          — sessiyalar, CSRF himoyasi
src/routes/          — sahifalar: public, auth, account (kabinet), admin
src/i18n/            — tarjimalar: uz.js, uz-cyrl.js, ru.js
views/               — EJS shablonlari
public/              — CSS va JavaScript (ovoz yozish, pleyer)
```
