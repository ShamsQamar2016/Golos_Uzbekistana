// Testlar uchun umumiy tayyorgarlik: har bir test fayli alohida vaqtinchalik baza va papkalarda ishlaydi.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'golos-test-'));
Object.assign(process.env, {
  NODE_ENV: 'test',
  DATA_DIR: path.join(dir, 'data'),
  UPLOAD_DIR: path.join(dir, 'uploads'),
  BACKUP_DIR: path.join(dir, 'backups'),
  AUTO_BACKUP: 'false',
  TTS_PROVIDER: 'demo',
  TELEGRAM_BOT_TOKEN: '',
  RESEND_API_KEY: '',
  ANTHROPIC_API_KEY: '',
  USD_UZS_RATE: '12500',
  PAYME_MERCHANT_ID: 'test-merchant',
  PAYME_KEY: 'test-payme-key',
  PUBLIC_URL: '',
});
process.on('exit', () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* mayli */ } });

/** Foydalanuvchi yaratish (bazaga to'g'ridan-to'g'ri) */
function makeUser(email, { balance = 0, role = 'user', password = 'Shoshilinch1' } = {}) {
  const { run } = require('../src/db');
  const auth = require('../src/auth');
  const r = run('INSERT INTO users (name, email, password_hash, role, balance_cents) VALUES (?, ?, ?, ?, ?)',
    email.split('@')[0], email, auth.hashPassword(password), role, balance);
  return Number(r.lastInsertRowid);
}

/** Ovoz yaratish (tasdiqlangan) */
function makeVoice(ownerId, { price = 500, ai = false } = {}) {
  const { run } = require('../src/db');
  const r = run(`INSERT INTO voices (owner_id, title, description, gender, age_group, language, category, price_cents,
    sample_path, consent_path, consent_text, status, ai_consent, ai_enabled, ai_approved)
    VALUES (?, 'Test ovoz', '', 'male', 'adult', 'uz', 'regular', ?, 'audio/x.mp3', 'audio/x.mp3', 'ok', 'approved', ?, ?, ?)`,
  ownerId, price, ai ? 1 : 0, ai ? 1 : 0, ai ? 1 : 0);
  return Number(r.lastInsertRowid);
}

const balance = (id) => require('../src/db').get('SELECT balance_cents AS b FROM users WHERE id = ?', id).b;

/** Ilovani tasodifiy portda ishga tushiradi */
function startApp() {
  const app = require('../src/server');
  return new Promise((resolve) => {
    const srv = app.listen(0, () => resolve({ url: `http://127.0.0.1:${srv.address().port}`, close: () => srv.close() }));
  });
}

module.exports = { dir, makeUser, makeVoice, balance, startApp };
