const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function num01(env, def) {
  const n = Number(env);
  return env !== undefined && env !== '' && Number.isFinite(n) && n >= 0 && n <= 1 ? n : def;
}

function centsList(env, def) {
  const parts = String(env || '').split(',').map((x) => Number(x.trim()));
  return parts.length === 3 && parts.every((n) => Number.isFinite(n) && n >= 0) ? parts : def;
}

module.exports = {
  ROOT,
  PORT: Number(process.env.PORT) || 3000,
  DATA_DIR: process.env.DATA_DIR || path.join(ROOT, 'data'),
  UPLOAD_DIR: process.env.UPLOAD_DIR || path.join(ROOT, 'uploads'),
  // Narxlar sentda (1 dollar = 100 sent)
  REGULAR_PRICE_CENTS: Number(process.env.REGULAR_PRICE_CENTS) || 500, // soatiga 5 $
  FAMOUS_DEFAULT_PRICE_CENTS: Number(process.env.FAMOUS_DEFAULT_PRICE_CENTS) || 2000,
  // Ovoz egasiga tushadigan ulush (foizda), qolgani sayt komissiyasi
  OWNER_SHARE_PERCENT: Number(process.env.OWNER_SHARE_PERCENT) || 70,
  MIN_PAYOUT_CENTS: Number(process.env.MIN_PAYOUT_CENTS) || 1000,
  MAX_ORDER_HOURS: 100,
  // Natija bo'yicha paketlar: narx = ovozning bazaviy narxi (1 soat) × koeffitsient. Uzun ishlar — soatbay
  // Keng litsenziya (TV, radio, ko'cha reklamasi): narx shu koeffitsientga ko'paytiriladi
  LICENSE_BROADCAST_MULT: Number(process.env.LICENSE_BROADCAST_MULT) || 1.5,
  ORDER_PACKAGES: {
    spot30: { mult: Number(process.env.PKG_SPOT30_MULT) || 1, maxSec: 30 },
    min1: { mult: Number(process.env.PKG_MIN1_MULT) || 1.5, maxSec: 60 },
    min3: { mult: Number(process.env.PKG_MIN3_MULT) || 2.5, maxSec: 180 },
  },
  DELIVERY_DAYS: Number(process.env.DELIVERY_DAYS) || 3, // ijrochi shu muddatda topshirishi kerak
  REVIEW_DAYS: Number(process.env.REVIEW_DAYS) || 3,     // mijoz shu muddatda tekshiradi, keyin avtomatik qabul
  MAX_REVISIONS: Number(process.env.MAX_REVISIONS) || 2, // bepul tuzatishlar soni

  // ---- AI ovozlashtirish ----
  // TTS_PROVIDER: demo (kalitsiz sinov), elevenlabs yoki fal
  // Production'da ElevenLabs kaliti bo'lsa, «demo» (yoki bo'sh) qiymat haqiqiy xizmatga almashtiriladi:
  // Render Blueprint sinxronlashi TTS_PROVIDER ni render.yaml dagi «demo» ga qaytarib qo'ygan holat takrorlanmasin.
  TTS_PROVIDER: (() => {
    const v = String(process.env.TTS_PROVIDER || '').toLowerCase();
    if ((!v || v === 'demo') && process.env.NODE_ENV === 'production' && process.env.ELEVENLABS_API_KEY) return 'elevenlabs';
    return v || 'demo';
  })(),
  ELEVENLABS_API_KEY: process.env.ELEVENLABS_API_KEY || '',
  // NeuronAI (O'zbekiston): ElevenLabs ishlamay qolsa — o'sha diktorning klon ovozi bilan zaxira (TTS_FALLBACK=neuronai)
  NEURONAI_API_KEY: process.env.NEURONAI_API_KEY || '',
  NEURONAI_API_BASE: (process.env.NEURONAI_API_BASE || 'https://my.neuronai.uz/api').replace(/\/$/, ''),
  NEURONAI_QUALITY: ['fast', 'standard', 'high'].includes(process.env.NEURONAI_QUALITY) ? process.env.NEURONAI_QUALITY : 'high',
  // Zaxira: kalit bor bo'lsa — avtomatik yoqiladi; TTS_FALLBACK=off — o'chirish
  TTS_FALLBACK: process.env.TTS_FALLBACK === 'off' ? '' : (process.env.TTS_FALLBACK || (process.env.NEURONAI_API_KEY ? 'neuronai' : '')),
  ELEVENLABS_MODEL: process.env.ELEVENLABS_MODEL || 'eleven_multilingual_v2',
  // Ovoz egasiga o'xshashlik (0–1): qancha yuqori bo'lsa, shuncha yaqin; juda yuqorisi namunadagi shovqinni ham takrorlaydi
  ELEVENLABS_SIMILARITY: num01(process.env.ELEVENLABS_SIMILARITY, 0.9),
  // Barqarorlik (0–1): yuqori — bir xil, tekis o'qish; past — jonliroq, lekin ovozdan uzoqlashishi mumkin
  ELEVENLABS_STABILITY: num01(process.env.ELEVENLABS_STABILITY, 0.5),
  FAL_KEY: process.env.FAL_KEY || '',
  FAL_TTS_MODEL: process.env.FAL_TTS_MODEL || 'fal-ai/f5-tts',
  // AI narxi: har 1000 belgi uchun, sentda (100 = $1, taxminan 1 daqiqa nutq)
  AI_PRICE_CENTS_PER_1K: Number(process.env.AI_PRICE_CENTS_PER_1K) || 100,
  AI_MIN_CHARGE_CENTS: Number(process.env.AI_MIN_CHARGE_CENTS) || 5,
  AI_MAX_CHARS: Number(process.env.AI_MAX_CHARS) || 5000,
  // Bosh sahifada ro'yxatdan o'tmasdan bepul sinash (AI xizmati pulli — cheklov bilan)
  FREE_TRY_CHARS: Number(process.env.FREE_TRY_CHARS) || 200,
  FREE_TRY_PER_IP_DAY: Number(process.env.FREE_TRY_PER_IP_DAY) || 3,
  FREE_TRY_DAILY_TOTAL: Number(process.env.FREE_TRY_DAILY_TOTAL) || 100,
  // Ovoz/video sahifasida "Sinab eshitish": matnning boshi, bepul (cheklov bilan)
  PREVIEW_CHARS: Number(process.env.PREVIEW_CHARS) || 150,
  PREVIEW_PER_DAY: Number(process.env.PREVIEW_PER_DAY) || 10,
  PREVIEW_DAILY_TOTAL: Number(process.env.PREVIEW_DAILY_TOTAL) || 300,
  // ---- Video yaratish ----
  // Paket narxlari sentda: "15 soniya,30 soniya,60 soniya". Ichida: AI ssenariy, rasmlar, video, ovoz, musiqa.
  // Narx = haqiqiy AI xarajati + taxminan 35–50% (qayta urinishlar, to'lov komissiyasi, kurs farqi uchun)
  VIDEO_PRICES: {
    economy: centsList(process.env.VIDEO_ECONOMY_PRICES, [75, 100, 175]),
    standard: centsList(process.env.VIDEO_STANDARD_PRICES, [175, 300, 550]),
    pro: centsList(process.env.VIDEO_PRO_PRICES, [250, 450, 850]),
  },
  // O'z ssenariysi / o'z rasmi bo'lsa chegirma (har daraja uchun, sentda)
  VIDEO_OWN_SCRIPT_DISCOUNT: { economy: 5, standard: 10, pro: 20 },
  VIDEO_OWN_IMAGE_DISCOUNT: { economy: 2, standard: 5, pro: 8 },
  VIDEO_DRAFTS_PER_DAY: Number(process.env.VIDEO_DRAFTS_PER_DAY) || 10, // bepul ssenariy qoralamalari (suiiste'moldan himoya)
  VIDEO_MAX_REGEN: 3,
  // Tirik diktor (video uchun qisqa yozuv): narx 100 so'z uchun, sentda. Taniqli ovoz: soatlik narxning 1/4 qismi
  VIDEO_LIVE_RATE: Number(process.env.VIDEO_LIVE_RATE) || 200,
  VIDEO_LIVE_RATE_CHILD: Number(process.env.VIDEO_LIVE_RATE_CHILD) || 300,
  VIDEO_LIVE_MIN: Number(process.env.VIDEO_LIVE_MIN) || 150,
  VIDEO_LIVE_MIN_CHILD: Number(process.env.VIDEO_LIVE_MIN_CHILD) || 200, // "Boshqa variant" necha marta
  // Har daraja uchun modellar (.env orqali almashtirsa bo'ladi)
  VIDEO_SCRIPT_MODELS: {
    economy: process.env.VIDEO_SCRIPT_MODEL_ECONOMY || 'claude-haiku-5-5',
    standard: process.env.VIDEO_SCRIPT_MODEL_STANDARD || 'claude-sonnet-5-5',
    pro: process.env.VIDEO_SCRIPT_MODEL_PRO || 'claude-opus-5-5',
  },
  VIDEO_IMAGE_MODELS: {
    economy: process.env.VIDEO_IMAGE_MODEL_ECONOMY || 'fal-ai/flux/schnell',
    standard: process.env.VIDEO_IMAGE_MODEL_STANDARD || 'fal-ai/flux/dev',
    pro: process.env.VIDEO_IMAGE_MODEL_PRO || 'fal-ai/flux-pro/v1.1',
  },
  VIDEO_STANDARD_MODEL: process.env.VIDEO_STANDARD_MODEL || 'fal-ai/kling-video/v2.1/standard/image-to-video',
  VIDEO_PRO_MODEL: process.env.VIDEO_PRO_MODEL || 'fal-ai/kling-video/v2.6/pro/image-to-video',
  VIDEO_MAX_IMAGES: 12,
  VIDEO_MAX_ROLES: 4,
  // VIP: uzun video (faqat Pro). Admin mijozga ruxsat beradi; narx daqiqasiga (sentda)
  VIDEO_VIP_DURATIONS: [120, 180, 300, 600],
  // Dublyaj: daqiqa narxi (sentda), eng uzun video (daqiqa), kuniga nechta yangi loyiha
  // AI qo'ng'iroq markazi (1-bosqich: saytda brauzer orqali sinov). OpenAI Realtime
  CALL_MODEL: process.env.CALL_REALTIME_MODEL || 'gpt-realtime',
  CALL_TRANSCRIBE_MODEL: process.env.CALL_TRANSCRIBE_MODEL || 'gpt-4o-mini-transcribe',
  CALL_TEST_SECONDS: Number(process.env.CALL_TEST_SECONDS) || 180,   // bitta sinov suhbati (soniya)
  CALL_TESTS_PER_DAY: Number(process.env.CALL_TESTS_PER_DAY) || 5,   // bir foydalanuvchi kuniga
  CALL_TESTS_GLOBAL_PER_DAY: Number(process.env.CALL_TESTS_GLOBAL_PER_DAY) || 200,
  CALL_MAX_AGENTS: 10,
  // AI o'rtoq / sayt diktori ovozida jonli suhbat
  TALK_PRICE_PER_MIN: Number(process.env.TALK_PRICE_PER_MIN) || 20,     // sent (daqiqasiga $0.20)
  TALK_OWNER_PERCENT: Number(process.env.TALK_OWNER_PERCENT) || 30,     // ovoz egasiga ulush
  TALK_MAX_MIN: Number(process.env.TALK_MAX_MIN) || 30,                 // bitta suhbat eng uzog'i
  TALK_SPEAK_MAX_CHARS: 400,                                            // bitta javob bo'lagi
  TALK_CHARS_PER_MIN: Number(process.env.TALK_CHARS_PER_MIN) || 1200,  // daqiqasiga ovozlashtiriladigan eng ko'p belgi
  DIALECT_API_PER_DAY: Number(process.env.DIALECT_API_PER_DAY) || 1000, // API (qo'ng'iroq markazlari) uchun kunlik sheva chegarasi
  DIALECT_PER_DAY: Number(process.env.DIALECT_PER_DAY) || 40, // bir foydalanuvchi kuniga necha marta shevaga o'girishi mumkin
  DUB_PRICE_PER_MIN: Number(process.env.DUB_PRICE_PER_MIN) || 400,
  DUB_LIPSYNC_PRICE_PER_MIN: Number(process.env.DUB_LIPSYNC_PRICE_PER_MIN) || 1000,
  DUB_MIN_CENTS: Number(process.env.DUB_MIN_CENTS) || 100,
  DUB_MAX_MIN: Number(process.env.DUB_MAX_MIN) || 10,
  DUB_MAX_MIN_VIP: Number(process.env.DUB_MAX_MIN_VIP) || 30,
  DUB_MAX_MB: Number(process.env.DUB_MAX_MB) || 300,
  DUB_PER_DAY: Number(process.env.DUB_PER_DAY) || 5,
  DUB_DUCK_RATIO: Math.min(20, Number(process.env.DUB_DUCK_RATIO) || 12), // asl ovoz nutq paytida qanchalik pasayadi
  DUB_ORIGINAL_VOLUME: Number(process.env.DUB_ORIGINAL_VOLUME) || 0.9,
  VIDEO_VIP_PRICE_PER_MIN: Number(process.env.VIDEO_VIP_PRICE_PER_MIN) || 1500, // bitta videoda ovoz beriladigan personajlar soni (diktordan tashqari)
  // Lab sinxroni (faqat Pro): personaj gapiradigan har bir sahna uchun qo'shimcha narx (sentda)
  VIDEO_LIPSYNC_MODEL: process.env.VIDEO_LIPSYNC_MODEL || 'fal-ai/sync-lipsync/v2',
  VIDEO_LIPSYNC_CENTS: Number(process.env.VIDEO_LIPSYNC_CENTS) || 40,
  FFMPEG_PATH: process.env.FFMPEG_PATH || '',

  // AI yordamchi (Claude). Kalit: ANTHROPIC_API_KEY. Kalit bo'lmasa — demo rejim
  CHAT_MODEL: process.env.CHAT_MODEL || 'claude-haiku-5-5',
  CHAT_EFFORT: ['low', 'medium', 'high'].includes(process.env.CHAT_EFFORT) ? process.env.CHAT_EFFORT : 'low',
  CHAT_PER_IP_DAY: Number(process.env.CHAT_PER_IP_DAY) || 30,
  CHAT_DAILY_TOTAL: Number(process.env.CHAT_DAILY_TOTAL) || 500,
  API_RATE_PER_MIN: Number(process.env.API_RATE_PER_MIN) || 30,
  // Afsonaviy ovozlar bo'limi: yurist shartnomasi tayyor bo'lmaguncha o'chiq (faqat "bog'lanish" formasi)
  LEGEND_ENABLED: process.env.LEGEND_ENABLED === 'true',
  // Taklif dasturi: taklif qilingan odamning birinchi yakunlangan buyurtmasi (kamida REF_MIN_ORDER) uchun bonus
  REF_BONUS_CENTS: process.env.REF_BONUS_CENTS !== undefined ? Number(process.env.REF_BONUS_CENTS) : 100,
  REF_MIN_ORDER_CENTS: Number(process.env.REF_MIN_ORDER_CENTS) || 500,
  // Tashriflar statistikasi (ixtiyoriy): Yandex Metrika hisoblagich raqami va/yoki Google Analytics (G-XXXX)
  // Google Search Console / Yandex Webmaster: "HTML-teg" usulidagi tasdiqlash kodi (content="..." ichidagi qism)
  GOOGLE_SITE_VERIFICATION: (process.env.GOOGLE_SITE_VERIFICATION || '').replace(/[^\w-]/g, ''),
  YANDEX_VERIFICATION: (process.env.YANDEX_VERIFICATION || '').replace(/[^\w-]/g, ''),
  YANDEX_METRIKA_ID: (process.env.YANDEX_METRIKA_ID || '').replace(/\D/g, ''),
  GA_MEASUREMENT_ID: /^G-[A-Z0-9]+$/.test(process.env.GA_MEASUREMENT_ID || '') ? process.env.GA_MEASUREMENT_ID : '',
  // Oddiy (kattalar, o'z ovozi) ovozlar moderatorsiz darhol katalogga chiqadi; taniqli, retro, bola va afsonaviy — tekshiruvdan keyin
  // Bitta hisobga nechta ovoz (rad etilganlari hisoblanmaydi). Admin alohida foydalanuvchiga oshira oladi
  MAX_VOICES_PER_USER: Number(process.env.MAX_VOICES_PER_USER) || 3,
  AUTO_APPROVE_REGULAR: process.env.AUTO_APPROVE_REGULAR !== 'false',
  // Telegram bot: adminga xabarnomalar va yozishma
  TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN || '',
  TELEGRAM_ADMIN_CHAT_ID: process.env.TELEGRAM_ADMIN_CHAT_ID || '',
  TELEGRAM_BOT_USERNAME: (process.env.TELEGRAM_BOT_USERNAME || 'golos_uz_admin_bot').replace(/^@/, ''),
  TELEGRAM_API_BASE: process.env.TELEGRAM_API_BASE || 'https://api.telegram.org',
  // Zaxira nusxalar
  BACKUP_DIR: process.env.BACKUP_DIR || path.join(ROOT, 'backups'),
  BACKUP_KEEP: Number(process.env.BACKUP_KEEP) || 14,              // nechta oxirgi nusxa saqlanadi
  AUTO_BACKUP: process.env.AUTO_BACKUP !== 'false',                 // sayt ishlayotganda avtomatik
  BACKUP_EVERY_HOURS: Number(process.env.BACKUP_EVERY_HOURS) || 24,
  PUBLIC_URL: (process.env.PUBLIC_URL || '').replace(/\/$/, ''),
  SESSION_DAYS: 30,
  MAX_AUDIO_MB: 20,
  // Ovoz namunasi va rozilik yozuvining eng kam uzunligi (soniya)
  MIN_SAMPLE_SEC: Number(process.env.MIN_SAMPLE_SEC) || 20,
  MIN_CONSENT_SEC: Number(process.env.MIN_CONSENT_SEC) || 4,
  MAX_DOC_MB: 10,
  MAX_VIDEO_MB: Number(process.env.MAX_VIDEO_MB) || 100,
  SECURE_COOKIES: process.env.NODE_ENV === 'production',
};

/**
 * Saytning to'liq manzili (havolalar, parol tiklash, to'lovdan qaytish, sitemap uchun).
 * Production'da so'rovdagi «Host» sarlavhasiga ishonilmaydi: PUBLIC_URL yoki https://sonomedia.uz.
 */
module.exports.siteUrl = (req) => {
  const c = module.exports;
  if (c.PUBLIC_URL) return c.PUBLIC_URL;
  if (process.env.NODE_ENV === 'production') return 'https://sonomedia.uz';
  return `${req.protocol}://${req.get('host')}`;
};
