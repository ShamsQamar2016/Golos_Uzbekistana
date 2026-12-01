/**
 * Admin uchun ikki bosqichli kirish (2FA): parol to'g'ri bo'lgach, 6 xonali kod admin Telegram chatiga yuboriladi.
 * Admin panel → bosh sahifa orqali yoqiladi (Telegram admin chati ulangan bo'lishi shart).
 * Kod 10 daqiqa amal qiladi, bir martalik, 5 ta noto'g'ri urinishdan keyin bekor bo'ladi.
 */
const crypto = require('node:crypto');
const { db, get, run } = require('./db');

db.exec(`CREATE TABLE IF NOT EXISTS admin_2fa (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL
)`);

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const COOKIE = 'gu_2fa';

function enabled() {
  const tg = require('./telegram');
  const row = get("SELECT value FROM settings WHERE key = 'admin_2fa'");
  return Boolean(row && row.value === '1' && tg.isEnabled() && tg.adminChat());
}

function setEnabled(on) {
  run("INSERT INTO settings (key, value) VALUES ('admin_2fa', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", on ? '1' : '0');
}

const required = (user) => Boolean(user && user.role === 'admin' && enabled());

/** Kod yaratib Telegram'ga yuboradi. Qaytaradi: brauzer cookie'siga yoziladigan bir martalik token */
async function start(user, ip) {
  run("DELETE FROM admin_2fa WHERE expires_at < datetime('now') OR user_id = ?", user.id);
  const token = crypto.randomBytes(32).toString('hex');
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  run("INSERT INTO admin_2fa (token_hash, user_id, code_hash, expires_at) VALUES (?, ?, ?, datetime('now', '+10 minutes'))",
    sha(token), user.id, sha(token + ':' + code));
  const tg = require('./telegram');
  await tg.sendCode(tg.adminChat(), `🔐 Admin kirish kodi: ${code}\n${user.email} · 10 daqiqa amal qiladi.\n`
    + `Agar hozir siz kirmayotgan bo'lsangiz — parolni darhol almashtiring (IP: ${String(ip || '').slice(0, 45)}).`);
  return token;
}

/** Kodni tekshiradi. Qaytaradi: { userId } yoki { error: '2fa.err_code' | '2fa.err_expired' } */
function verify(token, code) {
  const row = token ? get("SELECT * FROM admin_2fa WHERE token_hash = ? AND expires_at > datetime('now')", sha(token)) : null;
  if (!row || row.attempts >= 5) return { error: '2fa.err_expired' };
  const want = Buffer.from(row.code_hash);
  const got = Buffer.from(sha(token + ':' + String(code || '').replace(/\D/g, '')));
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) {
    run('UPDATE admin_2fa SET attempts = attempts + 1 WHERE token_hash = ?', row.token_hash);
    return { error: row.attempts + 1 >= 5 ? '2fa.err_expired' : '2fa.err_code' };
  }
  run('DELETE FROM admin_2fa WHERE token_hash = ?', row.token_hash);
  return { userId: row.user_id };
}

module.exports = { enabled, setEnabled, required, start, verify, COOKIE };
