// Ko'chish paytida eski serverda: baza va bot ochilmasdan, hamma so'rov yangi serverga uzatiladi
if (process.env.BRIDGE_TO && require.main === module) { require('./bridge').start(); return; }

const path = require('node:path');
const express = require('express');
const cookieParser = require('cookie-parser');
const config = require('./config');
const i18n = require('./i18n');
const { loadUser } = require('./auth');

const app = express();
// Har safar server ishga tushganda yangi raqam: brauzer eski CSS/JS ni keshdan olmasligi uchun
const ASSET_VERSION = Date.now().toString(36);
app.set('view engine', 'ejs');
app.set('views', path.join(config.ROOT, 'views'));
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(require('./bridge').acceptRelayed);

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'microphone=(self), camera=()',
    // Yumshoq CSP: saytni boshqa sahifaga joylashtirish, plaginlar, <base> almashtirish va formalarni begona
    // manzilga yuborish taqiqlanadi. Skriptlar uchun qat'iy CSP keyinroq (hozir ichki skriptlar bor).
    'Content-Security-Policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; "
      + "form-action 'self' https://checkout.paycom.uz https://checkout.test.paycom.uz https://my.click.uz"
      + (process.env.NODE_ENV === 'production' ? '; upgrade-insecure-requests' : ''),
  });
  next();
});
// Render (va boshqa xostinglar) sayt tirikligini shu manzil orqali tekshiradi
app.get('/healthz', (req, res) => res.type('text').send('ok'));
// Matnli javoblarni siqish (HTML, CSS, JS, JSON) — sekin internetda sayt tezroq ochiladi
app.use(require('compression')());
app.use('/static', express.static(path.join(config.ROOT, 'public'), { maxAge: '1d' }));
// Ochiq API (bot va agentlar uchun) — cookie va CSRF ishlatmaydi, API kalit bilan ishlaydi
app.use('/api/v1', require('./routes/api'));
// Mobil ilova API (token bilan, cookie va CSRF ishlatmaydi)
app.use('/api/m/v1', require('./routes/mobile'));

// To'lov tizimlari (Payme, Click) chaqiradigan manzillar — o'z formati va imzosi bilan
app.use('/pay', require('./routes/pay').callbacks);

// Dublyaj tarjimasi ko'p qatorli bo'lishi mumkin — o'sha sahifaga kattaroq chegara
const formSmall = express.urlencoded({ extended: false, limit: '200kb' });
const formBig = express.urlencoded({ extended: false, limit: '3mb', parameterLimit: 5000 });
app.use((req, res, next) => (/^\/dub\/\d+$/.test(req.path) ? formBig : formSmall)(req, res, next));
// Ilovaning o'rnatish fayli
app.get(require('./app-file').PUBLIC_PATH, require('./app-file').download);
// «Qilingan ishlar» videolari va ovozlari
app.use(require('./works').MEDIA, require('./works').media);
app.use(cookieParser());
app.use(i18n.middleware);
app.use(loadUser);

// Bir martalik xabarlar (flash)
app.use((req, res, next) => {
  res.locals.flash = null;
  const f = req.cookies.gu_flash;
  if (f) {
    const [type, key] = String(f).split(':');
    res.locals.flash = { type, text: res.locals.t(key) };
    res.clearCookie('gu_flash');
  }
  res.flash = (key, type = 'ok') => res.cookie('gu_flash', `${type}:${key}`, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' });
  res.locals.path = req.path;
  res.locals.feat = require('./features').features();
  res.locals.v = ASSET_VERSION;
  res.locals.legendEnabled = config.LEGEND_ENABLED;
  res.locals.tgBot = config.TELEGRAM_BOT_USERNAME;
  res.locals.qLang = ['uz', 'uz-cyrl', 'ru'].includes(req.query.lang) ? req.query.lang : null; // SEO: tilga xos manzil
  res.locals.metrikaId = config.YANDEX_METRIKA_ID;
  // Android ilova: admin panelidagi havola, u bo'sh bo'lsa — saytda turgan fayl; ikkisi ham bo'lmasa tugma ko'rinmaydi
  try { res.locals.appUrl = require('./app-file').buttonUrl(); } catch { res.locals.appUrl = ''; }
  res.locals.siteVerify = { google: config.GOOGLE_SITE_VERIFICATION, yandex: config.YANDEX_VERIFICATION };
  res.locals.gaId = config.GA_MEASUREMENT_ID;
  res.locals.siteImg = require('./site-images').all();
  // «Pro» so'zi — alohida rangli belgi (VIP tugmasi rangida). Matn avval xavfsiz qilinadi (escape)
  res.locals.pro = (text) => String(text == null ? '' : text)
    .replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
    .replace(/«?\bPro\b»?/g, '<span class="pro-badge">Pro</span>');
  // Taklif havolasi: ?ref=KOD — 30 kun eslab qolinadi (ro'yxatdan o'tganda ishlatiladi)
  if (req.query.ref && !req.user && /^[0-9a-f]{8}$/.test(String(req.query.ref))) {
    res.cookie('gu_ref', String(req.query.ref), { maxAge: 30 * 864e5, httpOnly: true, sameSite: 'lax' });
  }
  // Foydalanuvchining tili — xabarnomalarni shu tilda yuborish uchun
  if (req.user && req.user.locale !== res.locals.locale) {
    require('./db').run('UPDATE users SET locale = ? WHERE id = ?', res.locals.locale, req.user.id);
  } // admin tanlagan bezak rasmlari
  res.locals.tryChars = config.FREE_TRY_CHARS;
  res.locals.publicUrl = config.PUBLIC_URL;
  res.locals.useCases = require('./usecases');
  res.locals.tryPerDay = config.FREE_TRY_PER_IP_DAY;
  res.locals.previewChars = config.PREVIEW_CHARS;
  next();
});

app.use(require('./routes/public'));
app.use(require('./routes/auth'));
app.use(require('./routes/account'));
app.use(require('./routes/tts'));
app.use(require('./routes/showcase'));
app.use(require('./routes/video'));
app.use(require('./routes/dub'));
app.use(require('./routes/callcenter'));
app.use(require('./routes/ad'));
app.use(require('./routes/reviews'));
app.use(require('./routes/feedback'));
app.use(require('./routes/pay').router);
app.use(require('./routes/admin-images'));
app.use('/admin', require('./routes/admin-showcase'));
app.use('/admin', require('./routes/admin'));

app.use((req, res) => {
  res.status(404).render('error', { title: res.locals.t('error.title'), message: res.locals.t('error.not_found'), noindex: true });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  // Sahifa skripti (fetch) yuborgan so'rov — HTML emas, JSON qaytaramiz
  if (req.get('x-csrf-token') !== undefined) {
    return res.status(500).json({ error: res.locals.t ? res.locals.t('error.server') : 'Server error' });
  }
  res.status(500).render('error', { title: res.locals.t ? res.locals.t('error.title') : 'Error', message: res.locals.t ? res.locals.t('error.server') : 'Server error' });
});

if (require.main === module) {
  // Mijoz muddatida javob bermagan ishlarni avtomatik qabul qilish (har 10 daqiqada)
  const orders = require('./orders');
  orders.autoAccept();
  orders.remindDeadlines();
  setInterval(() => { orders.autoAccept(); orders.remindDeadlines(); }, 10 * 60 * 1000).unref();
  // Ism o'zgarishlari xulosasi: har soatda tekshiriladi, kuniga bir marta (20:00 dan keyin) yuboriladi
  setInterval(() => { try { require('./performer').sendDigest(); } catch (e) { console.error('Ism xulosasi:', e.message); } }, 3600 * 1000).unref();
  // Eskirgan seanslar va havolalarni tozalash: ishga tushganda va har 6 soatda
  require('./auth').cleanup();
  setInterval(() => require('./auth').cleanup(), 6 * 3600 * 1000).unref();
  // ADMIN_EMAIL: faqat birinchi sozlash uchun — saytda hali BIRORTA admin bo'lmasa, shu email egasi admin bo'ladi.
  // Admin bor bo'lsa hech narsa qilmaydi (email tasdiqlanmagani uchun avtomatik tayinlash xavfli).
  // Keyingi adminlar: node scripts/make-admin.js <email>
  if (process.env.ADMIN_EMAIL) {
    const { get, run } = require('./db');
    if (!get("SELECT 1 AS x FROM users WHERE role = 'admin' LIMIT 1")) {
      const r = run("UPDATE users SET role = 'admin' WHERE lower(email) = lower(?) AND is_blocked = 0", process.env.ADMIN_EMAIL.trim());
      if (r.changes) console.log('ADMIN_EMAIL: birinchi admin tayinlandi');
    }
  }
  if (process.env.NODE_ENV === 'production' && !config.PUBLIC_URL) {
    console.warn('⚠️ PUBLIC_URL qo\'yilmagan — havolalarda https://sonomedia.uz ishlatiladi. Render → Environment → PUBLIC_URL=https://sonomedia.uz');
  }
  require('./telegram').start();
  // Yarim qolgan AI ovozlar: pul qaytadi; videolar davom etadi
  require('./tts/service').resume();
  require('./app-file').start();
  require('./works').start();
  require('./public-sample').backfill().catch((e) => console.error('Ochiq namunalar:', e.message));
  require('./video/service').resume();
  require('./dub/service').resume();
  // Avtomatik zaxira: ishga tushganda (oxirgisidan 24 soat o'tgan bo'lsa) va keyin har soatda tekshiriladi
  const backup = require('./backup');
  const { db } = require('./db');
  // Tashqi zaxira: kuniga bir marta bazani admin Telegram chatiga yuboradi (Render diski buzilsa ham ma'lumot qoladi)
  const offsite = () => {
    const last = backup.list()[0];
    if (last) require('./offsite-backup').run(last.dir)
      .catch((e) => { console.error('Tashqi zaxira:', e.message); require('./telegram').notifyAdmin('⚠️ Tashqi zaxira yuborilmadi: ' + e.message); });
  };
  backup.autoBackup(db);
  setTimeout(offsite, 60 * 1000).unref();
  setInterval(() => { backup.autoBackup(db); offsite(); }, 3600 * 1000).unref();
  // Maxfiy hujjatlar: eski shifrlanmagan fayllarni shifrlash, muddati o'tganlarini o'chirish (kuniga bir marta)
  try { const sd = require('./secure-docs'); sd.encryptExisting(); sd.purgeOld(); } catch (e) { console.error('Maxfiy hujjatlar:', e.message); }
  setInterval(() => { try { require('./secure-docs').purgeOld(); } catch (e) { console.error('Maxfiy hujjatlar:', e.message); } }, 24 * 3600 * 1000).unref();
  app.listen(config.PORT, () => {
    console.log(`Golos Uzbekistana ishga tushdi: http://localhost:${config.PORT}`);
  });
}

module.exports = app;
