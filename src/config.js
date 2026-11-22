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
  SESSION_DAYS: 30,
  MAX_AUDIO_MB: 20,
  MAX_DOC_MB: 10,
  SECURE_COOKIES: process.env.NODE_ENV === 'production',
};
