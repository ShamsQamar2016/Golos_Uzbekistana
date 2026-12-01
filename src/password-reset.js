/**
 * Parolni tiklash: bir martalik havola (1 soat amal qiladi).
 * Email xizmati ulangan bo'lsa — havola mijozning pochtasiga boradi.
 * Ulanmagan bo'lsa — so'rov adminga Telegram orqali keladi, admin havolani mijozga o'zi yuboradi.
 */
const crypto = require('node:crypto');
const { get, run, tx } = require('./db');
const auth = require('./auth');
const config = require('./config');
const mail = require('./mail');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

function baseUrl(req) {
  return config.siteUrl(req);
}

/** Yangi havola yaratadi (oldingi ishlatilmagan havolalar bekor bo'ladi). */
function createLink(userId, base) {
  const token = crypto.randomBytes(24).toString('base64url');
  tx(() => {
    run("UPDATE password_resets SET used_at = datetime('now') WHERE user_id = ? AND used_at IS NULL", userId);
    run("INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, datetime('now', '+1 hour'))", userId, hash(token));
  });
  return `${base}/reset/${token}`;
}

/**
 * Mijoz so'rovi. Email mavjud bo'lmasa ham bir xil javob qaytadi (kimning hisobi borligini oshkor qilmaslik uchun).
 * Bir hisob uchun soatiga ko'pi bilan 3 ta so'rov.
 */
async function request(email, req, t) {
  const user = get('SELECT id, name, email, is_blocked FROM users WHERE email = ?', String(email || '').trim().toLowerCase());
  if (!user || user.is_blocked) return;
  const recent = get("SELECT COUNT(*) AS n FROM password_resets WHERE user_id = ? AND created_at > datetime('now', '-1 hour')", user.id).n;
  if (recent >= 3) return;
  const link = createLink(user.id, baseUrl(req));
  let sent = false;
  try {
    sent = await mail.send({
      to: user.email,
      subject: t('mail.reset_subject'),
      text: t('mail.reset_body', { name: user.name, link }),
      // Ism va matn HTML sifatida ekranlanadi (ismga yozilgan teg xatga havola bo'lib tushmasin)
      html: `<p>${esc(t('mail.reset_body', { name: user.name, link: '@@LINK@@' })).replace(/\n/g, '<br>')
        .replace('@@LINK@@', `<a href="${esc(link)}">${esc(link)}</a>`)}</p>`,
    });
  } catch (err) {
    console.error('Parol tiklash emaili:', err.message);
  }
  if (!sent) {
    require('./telegram').notifyAdmin(`🔑 Parolni tiklash so'rovi: ${user.name} (${user.email})\n`
      + `Email xizmati ulanmagan — havolani mijozga o'zingiz yuboring (1 soat amal qiladi):\n${link}`);
  }
}

/** Havola haqiqiymi: foydalanuvchi yoki null */
function check(token) {
  return get(
    `SELECT r.id AS reset_id, u.id, u.name, u.email FROM password_resets r JOIN users u ON u.id = r.user_id
     WHERE r.token_hash = ? AND r.used_at IS NULL AND r.expires_at > datetime('now') AND u.is_blocked = 0`,
    hash(token),
  ) || null;
}

/** Yangi parolni o'rnatadi, havolani yopadi va barcha eski sessiyalarni o'chiradi. */
function reset(token, password) {
  const r = check(token);
  if (!r) return null;
  tx(() => {
    run('UPDATE users SET password_hash = ? WHERE id = ?', auth.hashPassword(password), r.id);
    run("UPDATE password_resets SET used_at = datetime('now') WHERE user_id = ? AND used_at IS NULL", r.id);
    run('DELETE FROM sessions WHERE user_id = ?', r.id);
  });
  return r;
}

module.exports = { request, check, reset, createLink, baseUrl };
