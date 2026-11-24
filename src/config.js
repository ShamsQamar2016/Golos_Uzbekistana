const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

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
  DELIVERY_DAYS: Number(process.env.DELIVERY_DAYS) || 3, // ijrochi shu muddatda topshirishi kerak
  REVIEW_DAYS: Number(process.env.REVIEW_DAYS) || 3,     // mijoz shu muddatda tekshiradi, keyin avtomatik qabul
  MAX_REVISIONS: Number(process.env.MAX_REVISIONS) || 2, // bepul tuzatishlar soni

  // ---- AI ovozlashtirish ----
  // TTS_PROVIDER: demo (kalitsiz sinov), elevenlabs yoki fal
  TTS_PROVIDER: (process.env.TTS_PROVIDER || 'demo').toLowerCase(),
  ELEVENLABS_API_KEY: process.env.ELEVENLABS_API_KEY || '',
  ELEVENLABS_MODEL: process.env.ELEVENLABS_MODEL || 'eleven_multilingual_v2',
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
  // ---- Video yaratish ----
  // Narxlar sentda. Sifat darajalari: economy (jonli slayd, saytning o'zida), standard va pro (AI video)
  VIDEO_SCRIPT_PRICE_CENTS: Number(process.env.VIDEO_SCRIPT_PRICE_CENTS) || 50,     // AI ssenariy
  VIDEO_IMAGE_PRICE_CENTS: Number(process.env.VIDEO_IMAGE_PRICE_CENTS) || 10,       // AI rasm (har biri)
  VIDEO_ECONOMY_CENTS_PER_SEC: Number(process.env.VIDEO_ECONOMY_CENTS_PER_SEC) || 5,
  VIDEO_STANDARD_CENTS_PER_SEC: Number(process.env.VIDEO_STANDARD_CENTS_PER_SEC) || 25,
  VIDEO_PRO_CENTS_PER_SEC: Number(process.env.VIDEO_PRO_CENTS_PER_SEC) || 60,
  // Modellar (fal.ai). Kalit: FAL_KEY. Bo'lmasa — demo (rasm va video sohta, lekin butun jarayon ishlaydi)
  VIDEO_SCRIPT_MODEL: process.env.VIDEO_SCRIPT_MODEL || 'claude-opus-5-5',
  VIDEO_IMAGE_MODEL: process.env.VIDEO_IMAGE_MODEL || 'fal-ai/flux/schnell',
  VIDEO_STANDARD_MODEL: process.env.VIDEO_STANDARD_MODEL || 'fal-ai/kling-video/v1.6/standard/image-to-video',
  VIDEO_PRO_MODEL: process.env.VIDEO_PRO_MODEL || 'fal-ai/kling-video/v1.6/pro/image-to-video',
  VIDEO_MAX_IMAGES: 12,
  FFMPEG_PATH: process.env.FFMPEG_PATH || '',

  // AI yordamchi (Claude). Kalit: ANTHROPIC_API_KEY. Kalit bo'lmasa — demo rejim
  CHAT_MODEL: process.env.CHAT_MODEL || 'claude-haiku-5-5',
  CHAT_EFFORT: ['low', 'medium', 'high'].includes(process.env.CHAT_EFFORT) ? process.env.CHAT_EFFORT : 'low',
  CHAT_PER_IP_DAY: Number(process.env.CHAT_PER_IP_DAY) || 30,
  CHAT_DAILY_TOTAL: Number(process.env.CHAT_DAILY_TOTAL) || 500,
  API_RATE_PER_MIN: Number(process.env.API_RATE_PER_MIN) || 30,
  // Afsonaviy ovozlar bo'limi: yurist shartnomasi tayyor bo'lmaguncha o'chiq (faqat "bog'lanish" formasi)
  LEGEND_ENABLED: process.env.LEGEND_ENABLED === 'true',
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
  MAX_DOC_MB: 10,
  MAX_VIDEO_MB: Number(process.env.MAX_VIDEO_MB) || 100,
  SECURE_COOKIES: process.env.NODE_ENV === 'production',
};
