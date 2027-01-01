# Golos Uzbekistana

O'zbekiston aholisi uchun ovozlar bozori. Har kim o'z ovozini yozib joylaydi, boshqalar undan
haq evaziga foydalanadi, pulning **70%** ovoz egasiga tushadi. Alohida **«Taniqli ovozlar»** bo'limi bor:
diktorlar, radio boshlovchilari, sharhlovchilar va dublyaj aktyorlari uchun.

Sayt tillari: o'zbekcha (lotin), ўзбекча (кирилл), русский.

## Imkoniyatlar

- Ro'yxatdan o'tish / kirish
- Brauzerning o'zida mikrofon orqali ovoz yozish (yoki tayyor fayl yuklash)
- **Rozilik yozuvi**: har bir ovoz egasi «bu ovoz meniki» degan matnni o'qib yozadi
- Moderatsiya: admin rozilik yozuvi va namunani tinglab, tasdiqlaydi yoki rad etadi
- «Taniqli ovozlar» uchun ariza: kasb, portfolio, pasport/shartnoma surati (faqat adminga ko'rinadi)
- Katalog: jinsi, yoshi, tili bo'yicha filtr va qidiruv
- Buyurtma: xaridor matn yozadi, ovoz egasi tayyor audiofaylni yuklaydi (escrow tartibi)
  - Pul saytda ushlab turiladi; ijrochi 3 kun ichida topshiradi
  - Mijoz 3 kun ichida: qabul qiladi, tuzatish so'raydi (2 martagacha bepul) yoki nizo ochadi; javob bermasa — avtomatik qabul
  - Qabul qilingunga qadar natijani faqat sayt ichida tinglash mumkin, yuklab olish qabul qilingandan keyin
  - Nizolarni admin hal qiladi: ijrochiga, to'liq qaytarish yoki qisman (%) qaytarish
  - Ijrochi rad etsa yoki muddat o'tsa, pul to'liq qaytariladi
- Balans, tarix, pul yechib olish so'rovi (karta / Click / Payme raqami)
- **Onlayn to'ldirish: Payme va Click** (kassa kalitlari Render'da qo'yilgach yoqiladi); mijoz so'mda to'laydi,
  balans dollarda — Markaziy bank kursi bo'yicha. Narxlar yonida «≈ … so'm» ko'rsatiladi
- **Audio reklama** (`/reklama`): AI matn yozadi → ovoz → fon musiqasi → tayyor MP3
- **Taklif qilish** (referal), **sharhlar va baholar**, **profil rasmi** (o'z surati yoki 8 ta tayyor rasm)
- Xabarnomalar: Telegram bot yoki email
- Admin panel: statistika, moderatsiya, foydalanuvchilar (balans to'ldirish, bloklash), buyurtmalar, to'lovlar

- **AI ovozlashtirish:** mijoz matn yozadi, sun'iy intellekt uni tanlangan ovozda bir necha soniyada o'qiydi
  - Faqat egasi «AI orqali nusxalashga roziman» degan rozilik matnini o'qigan ovozlar uchun
  - **AI faqat admin rozilik yozuvini eshitib tasdiqlagandan keyin yoqiladi** (Admin → «✨ AI tasdiq kutmoqda»);
    rozilik dalillari saqlanadi: matn versiyasi, IP xeshi, brauzer, audio faylning SHA-256 izi
  - Egasi AI ni kabinetida istalgan vaqtda o'chirib qo'yishi mumkin
  - Narx har 1000 belgi uchun; AI xato bersa pul avtomatik qaytadi
- **Bolalar ovozi (7–17 yosh):** faqat ota-ona akkaunti orqali, ota-ona pasporti va tug'ilganlik guvohnomasi bilan;
  AI orqali nusxalanmaydi, bolaning va ota-onaning ismi ko'rsatilmaydi, buyurtmalarni ota-ona ko'rib qabul/rad etadi,
  buyurtmachi matn taqiqlangan mavzularga kirmasligini tasdiqlaydi
- **Retro (📻):** ikki qism
  - *Retro uslubi* — bugungi diktorlar eski dublyaj/radio ohangida o'qiydi (oddiy jonli buyurtma va AI)
  - *Afsonaviy ovozlar* (🏛️) — marhum diktor va dublyaj ustalarining ovozi, faqat qonuniy merosxo'r arizasi bilan:
    o'lim haqida guvohnoma, meros huquqi guvohnomasi, notarial ruxsatnoma va arxiv yozuvlariga huquq majburiy;
    faqat AI orqali va faqat saytda (API da yo'q); mijoz maqsadni yozadi; har bir audioni merosxo'r yoki admin
    tasdiqlagach mijozga beriladi, rad etilsa pul qaytadi; daromadning 70% merosxo'rga
- **Namunalar (🎬):** bitta video — bir nechta ovoz varianti (jonli diktor / AI / bola ovozi);
  tugma bilan ovoz almashadi, video shu joyidan davom etadi; har bir variant ovoz sahifasiga bog'langan.
  Videolarni faqat admin qo'shadi (MP4/WebM yoki YouTube), huquq manbasini yozish majburiy
- **API kalitlar:** mijoz o'z Telegram boti, sayti yoki AI agentini ulaydi (hujjat: `/api-docs`)

**Xavfsizlik:** parollar bcrypt, CSRF himoyasi, maxfiy hujjatlar shifrlangan (AES-256-GCM) va faqat adminga
ko'rinadi (har ochish jurnalga yoziladi), yuklangan fayllar imzosi bo'yicha tekshiriladi, CSP va boshqa xavfsizlik
sarlavhalari, eskirgan seanslar avtomatik tozalanadi, kunlik shifrlangan tashqi zaxira.

## Kompyuterda ishga tushirish (Windows)

1. **Node.js** o'rnating: https://nodejs.org saytidan **LTS** versiyasini yuklab oling (22.13 yoki yangiroq).
   O'rnatishda hamma narsani standart holicha qoldiring.
2. **Loyihani yuklab oling:** GitHub'da yashil **Code** tugmasi → **Download ZIP**, keyin ZIP'ni ochib,
   papkani masalan `C:\golos` ga qo'ying.
3. Shu papkani oching, manzil qatoriga `cmd` deb yozib Enter bosing — qora oyna (buyruqlar oynasi) ochiladi.
4. Quyidagilarni ketma-ket yozing:

```bash
npm install
npm start
```

5. Brauzerda oching: **http://localhost:3000**
6. Saytda ro'yxatdan o'ting, so'ng yangi buyruqlar oynasida o'zingizni admin qiling:

```bash
npm run make-admin -- sizning@email.uz
```

To'xtatish uchun qora oynada `Ctrl + C` bosing. Mikrofon `localhost` da ishlaydi.

**Keyingi safar osonroq:** papkadagi **`start.bat`** faylini ikki marta bosing — sayt ishga tushadi va brauzer
o'zi ochiladi (birinchi marta `npm install` ni ham o'zi bajaradi). Ish stolida yorliq qilish uchun:
`start.bat` ustida o'ng tugma → *Отправить* → *Рабочий стол (создать ярлык)*.

**`admin.bat`** — email so'raydi va shu foydalanuvchini admin qiladi.

## AI ovoz xizmatini ulash

Standart holatda sayt **demo** rejimda ishlaydi: haqiqiy ovoz o'rniga signal chaladi — butun zanjirni
(balans, API, to'lovlar) kalitsiz sinash uchun. Haqiqiy ovoz uchun:

1. `.env.example` faylini nusxalab, nomini `.env` qiling.
2. Ichida `TTS_PROVIDER` ni tanlang va kalitni yozing:
   - `TTS_PROVIDER=elevenlabs` va `ELEVENLABS_API_KEY=...` — ElevenLabs Instant Voice Cloning
   - `TTS_PROVIDER=fal` va `FAL_KEY=...` — fal.ai (standart model `fal-ai/f5-tts`)
3. Serverni qayta ishga tushiring (`Ctrl + C`, keyin `npm start`).

O'zbek tilini qaysi model yaxshi o'qishini sinab ko'ring (`ELEVENLABS_MODEL`, `FAL_TTS_MODEL`).
`.env` GitHub'ga yuklanmaydi — kalitlaringiz maxfiy qoladi.

## Telegram bot (`@golos_uz_admin_bot`)

Bot ikki ish qiladi:
1. **Adminga xabarnomalar:** yangi ovoz moderatsiyaga tushdi, merosxo'r arizasi keldi, nizo ochildi,
   pul yechish so'rovi, afsonaviy ovoz natijasi tekshiruv kutmoqda.
2. **Yozishma ko'prigi:** kimdir botga yozsa, xabar adminga keladi; admin Telegramda o'sha xabarga
   **Reply** qilsa, javob o'sha odamga yetadi. Saytdagi "Telegram orqali yozish" tugmalari shu botga olib boradi.

Sozlash: `.env` ga `TELEGRAM_BOT_TOKEN` (BotFather'dan) yozing → `start.bat` → admin panel →
**«Telegram'ni ulash»** → botda START. Chat ID ni qo'lda yozish shart emas
(xohlasangiz `TELEGRAM_ADMIN_CHAT_ID` ga ham yozish mumkin).
Admin panel bosh sahifasida bot holati ko'rinadi.

## Afsonaviy ovozlar kaliti

`LEGEND_ENABLED=false` (standart): afsonaviy bo'lim yopiq — "Retro" sahifasida faqat "Tez orada",
hujjatsiz qisqa ariza (admin → "Arizalar") va Telegram tugmasi. Yurist shartnomasi tayyor bo'lgach
`LEGEND_ENABLED=true` qilinadi va to'liq ariza (hujjatlar bilan) ochiladi.

## ElevenLabs: klon o'rinlari

ElevenLabs har tarifda cheklangan miqdordagi klon ovoz saqlaydi (masalan, Starter — 10 ta). Sayt buni o'zi boshqaradi:
o'rinlar to'lsa, **sayt yaratgan** klonlardan eng uzoq ishlatilmaganini o'chiradi va kerak bo'lganda qayta yaratadi
(bir necha soniya ko'proq vaqt oladi). Sayt bazasida yo'q klonlarga (boshqa dasturlaringizniki) tegmaydi.
Sayt uchun alohida ElevenLabs hisobi tavsiya etiladi.

## AI yordamchi (Claude)

Har bir sahifaning pastki o'ng burchagida **💬 Yordamchi**: sayt haqidagi savollarga 3 tilda javob beradi,
katalogdan mos ovoz topadi (`search_voices`), kerak bo'lsa savolni administratorga Telegram orqali yuboradi
(`contact_admin` → admin panel → **Murojaatlar**). Hech qanday pul yoki buyurtma amalini bajarmaydi.

- `.env`: `ANTHROPIC_API_KEY` (console.anthropic.com), `CHAT_MODEL=claude-haiku-5-5`, `CHAT_EFFORT=low`
- Cheklovlar: IP bo'yicha kuniga `CHAT_PER_IP_DAY` (30), sayt bo'yicha `CHAT_DAILY_TOTAL` (500)
- Sayt bilimlari tizim matnida va keshlanadi; xabar matnlari saqlanmaydi, faqat token hisobi
- Kalit bo'lmasa — demo rejim (Telegram'ga yo'naltiradi). Model `.env` da almashtiriladi (masalan, `claude-sonnet-5-5`)

## Video yaratish (`/video`)

Mijoz hech qanday kalit yoki boshqa sayt bilan ishlamaydi: g'oyani yozadi (yoki tayyor g'oyani bosadi),
sifat paketini tanlaydi, **ssenariyni bepul ko'radi** va «Tasdiqlash» bosadi. Barcha AI xizmatlar saytning
o'z kalitlari bilan ishlaydi, mijoz balansidan yagona paket narxi yechiladi.

| Paket | Ssenariy | Rasm | Harakat | 15 / 30 / 60 s (standart) |
|---|---|---|---|---|
| Arzon | Claude Haiku 5.5 | FLUX schnell | jonli slayd (ffmpeg, bepul) | $0.75 / $1.00 / $1.75 |
| O'rta | Claude Sonnet 5.5 | FLUX dev | Kling 2.1 standard | $1.75 / $3.00 / $5.50 |
| Professional | Claude Opus 5.5 | FLUX 1.1 pro | Kling 2.6 pro (ovozsiz) | $2.50 / $4.50 / $8.50 |

- Narx ichida: ssenariy, rasmlar, harakat, diktor ovozi (AI o'zi mos ovozni tanlaydi), fon musiqasi, subtitr.
  Narxlar taxminiy AI xarajati + ~35–50% (qayta urinishlar, to'lov komissiyasi uchun).
  `.env`: `VIDEO_ECONOMY_PRICES=75,100,175` va h.k. (sentda, 15/30/60 soniya).
- O'z ssenariysi / o'z rasmi / ovozsiz — chegirma; taniqli (qimmat) ovoz — farqi qo'shiladi.
- Ssenariy ko'rish bepul (kuniga `VIDEO_DRAFTS_PER_DAY` ta, «Boshqa variant» 3 marta), pul faqat tasdiqlanganda.
  Video chiqmasa — pul to'liq qaytadi.
- Modellarni `.env` orqali almashtirish mumkin: `VIDEO_SCRIPT_MODEL_*`, `VIDEO_IMAGE_MODEL_*`, `VIDEO_STANDARD_MODEL`, `VIDEO_PRO_MODEL`.
- **Fon musiqasi:** `/admin/videos` da kayfiyat bo'yicha yuklanadi (faqat litsenziyasi toza: Pixabay Music,
  YouTube Audio Library). Musiqa bo'lmasa video musiqasiz chiqadi.
- **Namuna videolar:** `/admin/videos` da tayyor videoni «Namuna qilish» — u `/video` sahifasida shu paket kartasida ko'rinadi.
- **Tirik diktor** (bolalar ovozi faqat shu usulda): mijoz ovozni «🎙 Tirik diktor» guruhidan tanlaydi, ssenariy
  ovoz egasiga (bola ovozida — ota-onasiga) oddiy buyurtma bo'lib boradi. Narx 100 so'z uchun: oddiy $2, bola $3
  (kamida $1.50 / $2), taniqli — soatlik narxning 1/4; egasi kabinetda o'z narxini belgilashi mumkin.
  Mijoz yozuvni qabul qilgach video avtomatik yig'iladi; buyurtma bekor bo'lsa — video puli ham qaytadi.
- Kalitlar: `ANTHROPIC_API_KEY`, `FAL_KEY`. Kalitsiz — sinov rejimi (butun jarayon ishlaydi).

## Parolni tiklash

- Kirish sahifasida **«Parolni unutdingizmi?»** → email → 1 soat amal qiladigan bir martalik havola.
- **Production'da `RESEND_API_KEY` va `MAIL_FROM` majburiy** — havola to'g'ridan-to'g'ri mijozning emailiga boradi.
  Email xizmati ishlamay qolsa (zaxira yo'l), so'rov **faqat adminga Telegram orqali** keladi — admin havolani mijozga o'zi yuboradi.
- Admin → Foydalanuvchilar → 🔑 — istalgan foydalanuvchi uchun havola yaratish.
- Shoshilinch (masalan, admin o'z parolini unutsa): Render → Shell →
  `npm run reset-password -- email@example.com YangiParol123`

## Zaxira nusxalar

Sayt ishlab turganda har 24 soatda `backups/` papkasiga avtomatik nusxa olinadi (baza + barcha fayllar),
oxirgi 14 tasi saqlanadi. Qo'lda: `backup.bat` yoki admin panel → **Zaxira**.
Tiklash: saytni to'xtating → `restore.bat` → nusxa nomi (yoki `latest`) → `HA`. Hozirgi holat
o'chirilmaydi, `backups/before-restore_...` ga ko'chiriladi.
**`backups` papkasini vaqti-vaqti bilan fleshka yoki bulutga ham ko'chiring.**

**Tashqi zaxira (Zaxiradan tiklash):** Telegram bot va admin chat ulangan bo'lsa, kuniga bir marta bazaning siqilgan
nusxasi admin chatiga yuboriladi (`golos_<sana>.db.gz`). Render'da `BACKUP_PASSWORD` qo'yilsa, fayl parol bilan
shifrlanadi (`.enc`). Tiklash: faylni yuklab oling →
`BACKUP_PASSWORD=parol node scripts/decrypt-backup.js golos_....db.gz.enc` → chiqqan `golos.db` ni `data/` ga qo'ying.
Audio, video va rasmlar alohida shifrlangan qismlarda boradi (`scripts/files-backup.js`, faqat o'zgarganda). Pasport va
shartnomalar hamda `docs.key` yuborilmaydi.

**Server:** sayt 2026-12-25 dan Avgo VPS'da (`/opt/sonomedia`, `deploy/`). `main` yangilansa, server 3 daqiqada testdan
o'tkazib o'zi qo'yadi (`deploy/update.sh`). Qaytish yo'li: `deploy/kochirish.sh orqaga`.

**Maxfiy hujjatlar** (pasport, guvohnoma, notarial) diskda shifrlangan. Kalit: `DOCS_KEY` (64 hex belgi) yoki
avtomatik yaratiladigan `data/docs.key`. **Kalitni yo'qotsangiz, hujjatlarni ochib bo'lmaydi** — `DOCS_KEY` ni
Render'ga qo'yib, nusxasini xavfsiz joyda saqlang.

## Bepul sinov va Google sahifalari

- Bosh sahifada ro'yxatdan o'tmasdan AI ovozni sinash: 200 belgigacha, har bir IP uchun kuniga 3 marta,
  butun sayt bo'yicha kuniga 100 marta (`FREE_TRY_*` sozlamalari). Audio saqlanmaydi.
- Foydalanish sohalari sahifalari: `/ovoz/reklama`, `/ovoz/audiokitob`, `/ovoz/multfilm`, `/ovoz/video`,
  `/ovoz/avtojavob` — Google uchun sarlavha va tavsif, mos ovozlar, bepul sinov, savol-javoblar.
- `sitemap.xml` va `robots.txt` avtomatik. Domen ulangach `.env` da `PUBLIC_URL=https://sonomedia.uz` qiling
  va saytni Google Search Console'ga qo'shing.

## API (bot va agentlar uchun)

Kabinet → **API kalitlar** → kalit yarating. Keyin:

```bash
curl -X POST http://localhost:3000/api/v1/tts \
  -H "Authorization: Bearer gu_..." -H "Content-Type: application/json" \
  -d '{"voice_id": 1, "text": "Assalomu alaykum!"}'
```

Ovoz ID si har bir AI ovoz sahifasida va kartochkasida ko'rsatilgan (nusxalash tugmasi bilan).
ID ni bilmasangiz — `"voice_id": "auto"` va ixtiyoriy `gender`, `language`, `age_group`, `category`:
sayt mos AI ovozlardan birini o'zi tanlaydi, javobda `voice_id` qaytaradi.

To'liq hujjat saytning `/api-docs` sahifasida.

Admin tayinlash: avval saytda ro'yxatdan o'ting, keyin:

```bash
npm run make-admin -- sizning@email.uz
```

## Avtomatik testlar

`npm test` — 19 ta test (har biri vaqtinchalik bazada, haqiqiy ma'lumotlarga tegmaydi): buyurtma va escrow
(ulush, bekor qilish, nizo formulasi, ikki marta to'lanmasligi), kirish chegarasi va parolni o'zgartirish, Payme
(avtorizatsiya, summa, balansga bir marta tushishi), fayl imzosi, hujjat va zaxira shifri, video pulini qaytarish, diktor nomi (familiya va bola ismi ko'rinmasligi).
Kodga o'zgarish kiritgandan keyin va saytga yuborishdan oldin ishga tushiring.

## Render'ga joylash (internetga chiqarish)

1. render.com da GitHub orqali ro'yxatdan o'ting va to'lov kartasini qo'shing (Starter tarif ~$7/oy + 5 GB disk ~$1.25/oy).
2. **New → Blueprint** → shu repozitoriyni tanlang. Render `render.yaml` ni o'qib, hammasini o'zi sozlaydi.
3. So'ralgan maxfiy qiymatlarni kiriting: `ADMIN_EMAIL` (o'z emailingiz), `PUBLIC_URL` (masalan `https://sonomedia.uz`
   yoki hozircha Render bergan `https://...onrender.com`), `ANTHROPIC_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ADMIN_CHAT_ID`, `FAL_KEY`.
4. Sayt ochilgach, `ADMIN_EMAIL` dagi email bilan ro'yxatdan o'ting — bir daqiqada admin bo'lasiz.
5. **Muhim:** Telegram bot bir vaqtda faqat bitta joyda ishlay oladi. Render'da ishga tushgach, kompyuterdagi
   `.env` dan `TELEGRAM_BOT_TOKEN` ni olib tashlang (yoki sinov uchun alohida bot yarating).
6. Domen: Render → Settings → Custom Domains → `sonomedia.uz` va `www.sonomedia.uz` qo'shing, Render ko'rsatgan
   DNS yozuvlarini TurON paneli (DNS) ga kiriting. HTTPS sertifikatni Render o'zi beradi.

## Qilingan ishlar (`/ishlar`)

O'zimiz qilgan videolar va ularning ovozlari. Ro'yxat — `src/works.js`, fayllar ro'yxati (hajmi, sha256) — `src/works-files.json`,
muqovalar — `public/img/ishlar`. Video va ovozlar `ishlar-fayllar` shoxida: server ularni bir marta `DATA_DIR/ishlar` ga yuklab oladi.
Shoxni o'chirmang: server qayta o'rnatilsa, fayllar o'sha yerdan olinadi.

## Mobil ilova API (`/api/m/v1`)

Mobil ilova (Expo SDK 58, `mobile/` papkasi) shu API orqali ishlaydi.

**Telefonda sinash:** telefonga **Expo Go** ni o'rnating, kompyuterda `mobile.bat` ni ishga tushiring va chiqqan
QR-kodni skanerlang (telefon va kompyuter bitta Wi-Fi'da bo'lsin; bo'lmasa — `mobile-tunnel.bat`).
Ilova `mobile/app.json` dagi `extra.apiUrl` manziliga (`https://sonomedia.uz`) ulanadi.

**Yangilash (EAS Update).** Ilova o'zi yangilanadi: `update.bat` (Windows) o'zgarishlarni `preview` kanaliga yuboradi,
o'rnatilgan ilovalar keyingi ochilishda yuklab oladi va «Yangilash» taklif qiladi. `runtimeVersion` = ilova versiyasi
(`app.json` → `version`): yangi **native** paket (kamera, galereya, mikrofon va h.k.) qo'shilsa — `version` ni oshiring
va `apk.bat` bilan yangi APK yig'ing; faqat JS/ekran o'zgarishlari uchun `update.bat` yetadi.

Ilovada: ovozlar katalogi va namunalar, AI ovoz, jonli buyurtmalar (mijoz va ijrochi/ota-ona tomoni),
matndan video (bepul ssenariy, tahrirlash, o'z rasmlari, tirik diktor), kabinet, AI yordamchi, 3 til, kunduzgi/tungi rejim.
Ovoz joylash va afsonaviy ovozlar — faqat saytda (ilova saytni ochadi).
 Kirish: `POST /auth/login` yoki
`/auth/register` → `token`; keyingi so'rovlarda `Authorization: Bearer <token>`. Til: `Accept-Language: uz | uz-cyrl | ru`.

| Bo'lim | So'rovlar |
|---|---|
| Kirish | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /me`, `GET /config` |
| Ovozlar | `GET /voices?category=&gender=&age=&language=&q=`, `GET /voices/:id`, `GET /voices/:id/sample` |
| AI ovoz | `POST /voices/:id/tts {text}`, `GET /tts`, `GET /tts/:id/audio` |
| Buyurtmalar | `POST /voices/:id/order`, `GET /orders`, `POST /orders/:id/accept|revision|dispute|cancel`, `POST /orders/:id/deliver` (fayl), `GET /orders/:id/result` |
| Video | `GET /video/voices`, `GET/POST /videos`, `GET/PATCH /videos/:id`, `POST /videos/:id/regen`, `POST /videos/:id/scenes/:n/image`, `POST /videos/:id/confirm`, `GET /videos/:id/file` |
| Kabinet | `GET /dashboard`, `POST /payouts` |
| Yordamchi | `POST /assistant {message, history}` |

Xato javobi: `{ "error": "KOD", "message": "tushunarli matn" }`.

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
| `TTS_PROVIDER` | `demo` | AI xizmati: `demo`, `elevenlabs`, `fal` |
| `AI_PRICE_CENTS_PER_1K` | `100` | AI narxi har 1000 belgi uchun ($1). Taniqli ovozlarda 3 barobar, admin o'zgartiradi |
| `AI_MAX_CHARS` | `5000` | Bitta so'rovdagi maksimal belgilar |
| `API_RATE_PER_MIN` | `30` | Har bir API kalit uchun daqiqasiga so'rovlar |
| `PUBLIC_URL` | | Sayt manzili (API javobidagi havolalar uchun), masalan `https://sonomedia.uz` |
| `DELIVERY_DAYS` | `3` | Ijrochi topshirish muddati (kun) |
| `REVIEW_DAYS` | `3` | Mijoz tekshirish muddati, keyin avtomatik qabul |
| `MAX_REVISIONS` | `2` | Bepul tuzatishlar soni |
| `LEGEND_ENABLED` | `false` | Afsonaviy ovozlar bo'limi (true — ochiq) |
| `TELEGRAM_BOT_TOKEN` | | Telegram bot tokeni (BotFather) |
| `TELEGRAM_ADMIN_CHAT_ID` | | Admin chat ID (botga /myid yozib bilinadi) |
| `TELEGRAM_BOT_USERNAME` | `golos_uz_admin_bot` | Saytdagi Telegram tugmalari uchun |
| `NODE_ENV` | | `production` bo'lsa cookie'lar faqat HTTPS orqali |
| `ADMIN_EMAIL` | | Faqat birinchi sozlash: saytda hali admin bo'lmasa, shu email egasi admin bo'ladi. Keyingilar — `admin.bat` / `scripts/make-admin.js` |
| `RESEND_API_KEY`, `MAIL_FROM` | | Email xizmati (parol tiklash, xabarnomalar) |
| `PAYME_MERCHANT_ID`, `PAYME_KEY`, `PAYME_TEST`, `PAYME_IKPU`, `PAYME_PACKAGE_CODE`, `PAYME_VAT` | | Payme kassasi |
| `CLICK_SERVICE_ID`, `CLICK_MERCHANT_ID`, `CLICK_SECRET_KEY` | | Click kassasi |
| `USD_UZS_RATE` | | Qat'iy kurs (bo'lmasa — Markaziy bank kursi, har 6 soatda) |
| `BACKUP_PASSWORD` | | Kunlik Telegram zaxirasini shifrlash paroli. **Bo'lmasa tashqi zaxira yuborilmaydi** |
| `DOCS_KEY` | | Maxfiy hujjatlar kaliti (64 hex). Bo'lmasa `data/docs.key` avtomatik yaratiladi |
| `DOCS_RETENTION_DAYS` | `30` | Rad etilgan arizalar hujjatlari necha kundan keyin o'chiriladi |
| `GOOGLE_SITE_VERIFICATION`, `YANDEX_VERIFICATION` | | Search Console / Webmaster «HTML-teg» tasdiqlash kodi |
| `YANDEX_METRIKA_ID`, `GA_MEASUREMENT_ID` | | Statistika |
| `MAX_VOICES_PER_USER` | `3` | Bitta hisobga nechta ovoz (rad etilganlar hisoblanmaydi). Admin → Foydalanuvchilar'da alohida oshiriladi |
| `AUTO_APPROVE_REGULAR` | `true` | Oddiy ovozlar darhol katalogga chiqadi (AI baribir admin tasdig'ini kutadi) |

`data/` va `uploads/` papkalarini muntazam zaxiralang: ular foydalanuvchilar, pullar va ovozlarni saqlaydi.

## Tuzilishi

```
src/server.js        — Express ilovasi
src/db.js            — SQLite sxemasi, balans tranzaksiyalari
src/auth.js          — sessiyalar, CSRF himoyasi
src/routes/          — sahifalar: public, auth, account (kabinet), tts (AI), api, admin
src/tts/             — AI xizmatlari (demo, ElevenLabs, fal.ai) va to'lov mantiqi
src/apikeys.js       — API kalitlar
src/i18n/            — tarjimalar: uz.js, uz-cyrl.js, ru.js
views/               — EJS shablonlari
public/              — CSS va JavaScript (ovoz yozish, pleyer)
```
