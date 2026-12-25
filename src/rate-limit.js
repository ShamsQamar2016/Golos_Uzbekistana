/**
 * Kirish, ro'yxatdan o'tish va parol tiklash uchun urinishlar chegarasi (parol tanlash va spam akkauntlarga qarshi).
 * Hisob bazada saqlanadi — server qayta ishga tushsa ham yo'qolmaydi.
 *
 *   hit(kind, key)            — urinishni yozadi
 *   tooMany(kind, key)        — chegaradan oshganmi
 *   clear(kind, key)          — muvaffaqiyatli kirishdan keyin (email bo'yicha hisob tozalanadi)
 */
const crypto = require('node:crypto');
const { db, get, run } = require('./db');

db.exec(`CREATE TABLE IF NOT EXISTS auth_attempts (
  kind TEXT NOT NULL,
  key_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_auth_attempts ON auth_attempts(kind, key_hash, created_at);`);

// kind: [nechta urinish, necha daqiqada]
const RULES = {
  login_ip: [20, 15],       // bitta IP dan 15 daqiqada 20 ta muvaffaqiyatsiz kirish
  login_pair: [8, 15],      // bitta IP dan bitta email ga 15 daqiqada 8 ta noto'g'ri parol (egasi boshqa joydan kiraveradi)
  login_email: [80, 15],    // bitta email ga hamma joydan jami (ko'p manzildan parol tanlashga qarshi)
  register_ip: [5, 60],     // bitta IP dan soatiga 5 ta yangi akkaunt
  forgot_ip: [10, 60],      // bitta IP dan soatiga 10 ta parol tiklash so'rovi
  password_user: [10, 15],  // kabinetda joriy parolni 15 daqiqada 10 marta noto'g'ri kiritish
};

const keyHash = (key) => crypto.createHash('sha256').update('rl:' + String(key || '').toLowerCase()).digest('hex').slice(0, 32);

function tooMany(kind, key) {
  const [max, min] = RULES[kind];
  return get(
    'SELECT COUNT(*) AS n FROM auth_attempts WHERE kind = ? AND key_hash = ? AND created_at > datetime(\'now\', ?)',
    kind, keyHash(key), `-${min} minutes`,
  ).n >= max;
}

function hit(kind, key) {
  run('INSERT INTO auth_attempts (kind, key_hash) VALUES (?, ?)', kind, keyHash(key));
}

function clear(kind, key) {
  run('DELETE FROM auth_attempts WHERE kind = ? AND key_hash = ?', kind, keyHash(key));
}

/** Eski yozuvlarni tozalash (auth.cleanup dan chaqiriladi) */
function prune() {
  run("DELETE FROM auth_attempts WHERE created_at < datetime('now', '-1 day')");
}

module.exports = { tooMany, hit, clear, prune, RULES };
