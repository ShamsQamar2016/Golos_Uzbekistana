const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { get, run } = require('./db');
const config = require('./config');

const COOKIE = 'gu_session';

function token() {
  return crypto.randomBytes(32).toString('hex');
}

function hashPassword(password) {
  return bcrypt.hashSync(password, 10);
}

function checkPassword(password, hash) {
  return bcrypt.compareSync(password, hash);
}

/** Asinxron variantlar: hisoblash bo'laklarga bo'linadi, server boshqa so'rovlarga javob berishda davom etadi */
const hashPasswordAsync = (password) => bcrypt.hash(password, 10);
const checkPasswordAsync = (password, hash) => bcrypt.compare(password, hash);
// Mavjud bo'lmagan email uchun ham parol tekshirgandek vaqt sarflaymiz (javob vaqtidan email borligini bilib bo'lmasin)
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 10);

/**
 * Kirish: urinishlar chegarasi + asinxron parol tekshiruvi (web va mobil uchun bitta qoida).
 * Qaytaradi: { user } yoki { error: 'auth.err_invalid' | 'auth.err_too_many' }
 */
async function verifyLogin(email, password, ip) {
  const rl = require('./rate-limit');
  const pair = ip + '|' + email;
  if (rl.tooMany('login_ip', ip) || rl.tooMany('login_pair', pair) || rl.tooMany('login_email', email)) return { error: 'auth.err_too_many' };
  const user = email ? get('SELECT * FROM users WHERE email = ?', email) : null;
  const ok = await checkPasswordAsync(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || user.is_blocked || !ok) {
    rl.hit('login_ip', ip);
    rl.hit('login_pair', pair);
    rl.hit('login_email', email);
    return { error: 'auth.err_invalid' };
  }
  rl.clear('login_pair', pair);
  rl.clear('login_email', email);
  return { user };
}

function createSession(res, userId) {
  const t = token();
  // Admin seansi qisqa (1 kun), oddiy foydalanuvchi — SESSION_DAYS
  const isAdmin = (get('SELECT role FROM users WHERE id = ?', userId) || {}).role === 'admin';
  const expires = new Date(Date.now() + (isAdmin ? 1 : config.SESSION_DAYS) * 864e5);
  run(
    'INSERT INTO sessions (token, user_id, csrf, expires_at) VALUES (?, ?, ?, ?)',
    t, userId, token(), expires.toISOString(),
  );
  res.cookie(COOKIE, t, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.SECURE_COOKIES,
    expires,
  });
}

function destroySession(req, res) {
  const t = req.cookies[COOKIE];
  if (t) run('DELETE FROM sessions WHERE token = ?', t);
  res.clearCookie(COOKIE);
}

/**
 * Har bir so'rovda: sessiyani o'qiydi, req.user ni o'rnatadi,
 * va CSRF tokenini shablonlarga beradi. Mehmonlar uchun ham CSRF cookie bo'ladi.
 */
function loadUser(req, res, next) {
  req.user = null;
  const t = req.cookies[COOKIE];
  if (t) {
    const s = get(
      `SELECT s.csrf, s.expires_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token = ?`,
      t,
    );
    if (s && new Date(s.expires_at) > new Date() && !s.is_blocked) {
      req.csrf = s.csrf;
      delete s.csrf;
      delete s.expires_at;
      delete s.password_hash;
      req.user = s;
    } else {
      run('DELETE FROM sessions WHERE token = ?', t);
      res.clearCookie(COOKIE);
    }
  }
  if (!req.csrf) {
    req.csrf = req.cookies.gu_csrf;
    if (!req.csrf) {
      req.csrf = token();
      res.cookie('gu_csrf', req.csrf, { httpOnly: true, sameSite: 'lax', secure: config.SECURE_COOKIES });
    }
  }
  res.locals.user = req.user;
  res.locals.csrf = req.csrf;
  next();
}

/** POST so'rovlarda CSRF tokenini tekshiradi. multer'dan keyin chaqiriladi. */
function verifyCsrf(req, res, next) {
  const sent = (req.body && req.body._csrf) || req.get('x-csrf-token');
  const a = Buffer.from(String(sent || ''));
  const b = Buffer.from(String(req.csrf || ''));
  if (a.length === 0 || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    if (req.get('x-csrf-token') !== undefined) return res.status(403).json({ error: res.locals.t('error.csrf') });
    return res.status(403).render('error', { title: res.locals.t('error.title'), message: res.locals.t('error.csrf') });
  }
  next();
}

function requireUser(req, res, next) {
  if (!req.user) return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
  // Yangi hisob pochtasini tasdiqlamagan: sahifalarni ko'radi, lekin amal bajarish uchun avval kod kerak
  const write = !['GET', 'HEAD'].includes(req.method) || req.path === '/voices/new';
  if (write && !/^\/me\/(delete|lang)/.test(req.path) && !/^\/hisob/.test(req.path) && require('./email-verify').pending(req.user)) {
    if (req.get('x-csrf-token') !== undefined) return res.status(403).json({ error: res.locals.t('verify.need') });
    res.flash('verify.need', 'err');
    return res.redirect('/verify?next=' + encodeURIComponent(['GET', 'HEAD'].includes(req.method) ? req.originalUrl : '/dashboard'));
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user) return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
  if (req.user.role !== 'admin') {
    return res.status(403).render('error', { title: res.locals.t('error.title'), message: res.locals.t('error.forbidden') });
  }
  next();
}

/** Eskirgan ma'lumotlarni tozalash: muddati o'tgan seanslar, ishlatilgan/eskirgan parol tiklash havolalari, eski bepul sinov yozuvlari */
function cleanup() {
  const a = run('DELETE FROM sessions WHERE expires_at < ?', new Date().toISOString()).changes;
  run("DELETE FROM password_resets WHERE expires_at < datetime('now', '-7 days')");
  try { run("DELETE FROM free_tries WHERE created_at < datetime('now', '-30 days')"); } catch { /* jadval bo'lmasa */ }
  try { require('./rate-limit').prune(); } catch { /* jadval hali yo'q */ }
  if (a) console.log(`Tozalash: ${a} ta eskirgan seans o'chirildi`);
}

/**
 * Parolni o'zgartirish (kabinet va ilova uchun bitta qoida). keepToken — joriy seans saqlanadi, boshqalari o'chiriladi.
 * Qaytaradi: null (muvaffaqiyat) yoki xato kaliti.
 */
async function changePassword(user, current, next, next2, keepToken) {
  const rl = require('./rate-limit');
  if (rl.tooMany('password_user', user.id)) return 'auth.err_too_many';
  const u = get('SELECT password_hash FROM users WHERE id = ?', user.id);
  if (!u || !(await checkPasswordAsync(String(current || ''), u.password_hash))) { rl.hit('password_user', user.id); return 'pw.err_current'; }
  next = String(next || '');
  if (next.length < 8) return 'auth.err_password_short';
  if (next.length > 200) return 'auth.err_required';
  if (next2 !== undefined && next !== String(next2)) return 'auth.err_password_match';
  run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPasswordAsync(next), user.id);
  run('DELETE FROM sessions WHERE user_id = ? AND token != ?', user.id, String(keepToken || ''));
  rl.clear('password_user', user.id);
  return null;
}

module.exports = {
  cleanup, changePassword, COOKIE, verifyLogin, hashPasswordAsync, checkPasswordAsync,
  hashPassword, checkPassword, createSession, destroySession,
  loadUser, verifyCsrf, requireUser, requireAdmin,
};
