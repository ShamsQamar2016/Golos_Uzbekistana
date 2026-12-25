/**
 * Yangi hisobda pochtani tasdiqlash: ro'yxatdan o'tganda 6 xonali kod yuboriladi.
 *  - Avvalgi hisoblar tasdiqlangan hisoblanadi (db.js dagi bir martalik belgilash).
 *  - Xat yuborilmasa (xizmat ulanmagan yoki ishlamayapti) — hech kim to'xtatib qo'yilmaydi.
 *  - Tasdiqlanmaguncha saytni ko'rish mumkin, lekin ovoz qo'shish, buyurtma, to'lov kabi amallar kutadi.
 */
const crypto = require('node:crypto');
const { db, get, run } = require('./db');
const mail = require('./mail');

db.exec(`CREATE TABLE IF NOT EXISTS email_codes (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  sent_at TEXT NOT NULL DEFAULT (datetime('now')),
  sent_count INTEGER NOT NULL DEFAULT 1
)`);
const sha = (id, code) => crypto.createHash('sha256').update(`ev:${id}:${code}`).digest('hex');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Tasdiq kutilyaptimi: pochta tasdiqlanmagan va kod haqiqatan yuborilgan */
const pending = (u) => Boolean(u && !u.email_verified_at && mail.enabled() && get('SELECT 1 AS x FROM email_codes WHERE user_id = ?', u.id));

/**
 * Xat haqiqatan yetib boryaptimi: kamida bitta kod to'g'ri kiritilgan va undan keyin ketma-ket 5 kishi kodsiz qolib ketmagan.
 * Isbot bo'lmasa kod so'raladi, lekin hech kim to'xtatilmaydi (mijozlar xat xizmati aybi bilan yo'qolmasin).
 */
const PROOF = 'email_verify_proof'; const STUCK = 5;
function trusted() {
  const p = get('SELECT value FROM settings WHERE key = ?', PROOF);
  return Boolean(p) && get('SELECT COUNT(*) AS n FROM email_codes WHERE sent_at > ?', p.value).n < STUCK;
}
function prove() { run("INSERT INTO settings (key, value) VALUES (?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value", PROOF); }
/** Amalni to'xtatish kerakmi */
const blocks = (u) => pending(u) && trusted();

/** Kod yuboradi. Qaytaradi: null yoki xato kaliti. Birinchi xat ketmasa — hisob tasdiqlangan deb belgilanadi. */
async function start(userId, t) {
  const u = get('SELECT id, name, email, email_verified_at FROM users WHERE id = ?', userId);
  if (!u || u.email_verified_at) return null;
  const old = get("SELECT *, (sent_at > datetime('now', '-60 seconds')) AS fresh, (sent_at > datetime('now', '-1 day')) AS today FROM email_codes WHERE user_id = ?", u.id);
  if (old && old.fresh) return 'verify.err_wait';
  if (old && old.today && old.sent_count >= 6) return 'verify.err_limit';
  const before = trusted();
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  try {
    const body = t('mail.verify_body', { name: u.name, code });
    if (!await mail.send({ to: u.email, subject: t('mail.verify_subject', { code }), text: body, html: `<p>${esc(body).replace(/\n/g, '<br>')}</p>` })) throw new Error('email xizmati ulanmagan');
  } catch (e) {
    console.error('Tasdiqlash xati:', e.message);
    if (!old) require('./telegram').notifyAdmin(`⚠️ Yangi mijozga tasdiqlash xati ketmadi: ${e.message.slice(0, 150)}\nMijoz to'xtatilmadi, kodsiz o'tkazildi.`);
    if (old) return 'verify.err_send';
    markVerified(u.id); // xizmat aybi bilan yangi mijoz to'xtab qolmasin
    return null;
  }
  run(`INSERT INTO email_codes (user_id, code_hash) VALUES (?, ?)
    ON CONFLICT(user_id) DO UPDATE SET code_hash = excluded.code_hash, attempts = 0, sent_at = datetime('now'), sent_count = ${old && old.today ? 'sent_count + 1' : '1'}`, u.id, sha(u.id, code));
  if (before && !trusted()) require('./telegram').notifyAdmin(`⚠️ Ketma-ket ${STUCK} yangi mijoz pochtasidagi kodni kiritmadi — xatlar yetib bormayotgan bo'lishi mumkin. Vaqtincha yangi mijozlar kodsiz ham ishlay oladi; bitta kod to'g'ri kiritilsa, tartib o'zi tiklanadi.`);
  return null;
}

/** Kodni tekshiradi (30 daqiqa, 6 urinish). null — to'g'ri */
function check(userId, code) {
  const row = get("SELECT * FROM email_codes WHERE user_id = ? AND sent_at > datetime('now', '-30 minutes')", userId);
  if (!row || row.attempts >= 6) return 'verify.err_expired';
  const got = Buffer.from(sha(userId, String(code || '').replace(/\D/g, ''))); const want = Buffer.from(row.code_hash);
  if (!crypto.timingSafeEqual(got, want)) { run('UPDATE email_codes SET attempts = attempts + 1 WHERE user_id = ?', userId); return 'verify.err_code'; }
  markVerified(userId);
  prove();
  return null;
}
function markVerified(userId) {
  run("UPDATE users SET email_verified_at = datetime('now') WHERE id = ? AND email_verified_at IS NULL", userId);
  run('DELETE FROM email_codes WHERE user_id = ?', userId);
}

/** Pochtani xato yozgan bo'lsa — tasdiqlashdan oldin tuzatadi va kodni qayta yuboradi */
async function changeEmail(user, email, t) {
  email = String(email || '').trim().toLowerCase().slice(0, 200);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'auth.err_email';
  if (email !== user.email) {
    if (!pending(user)) return 'auth.err_email';
    if (get('SELECT id FROM users WHERE email = ? AND id != ?', email, user.id)) return 'auth.err_exists';
    run('UPDATE users SET email = ? WHERE id = ? AND email_verified_at IS NULL', email, user.id);
  }
  return start(user.id, t);
}

module.exports = { pending, blocks, trusted, start, check, changeEmail, markVerified };
