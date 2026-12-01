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

function createSession(res, userId) {
  const t = token();
  const expires = new Date(Date.now() + config.SESSION_DAYS * 864e5);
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
  if (a) console.log(`Tozalash: ${a} ta eskirgan seans o'chirildi`);
}

module.exports = {
  cleanup,
  hashPassword, checkPassword, createSession, destroySession,
  loadUser, verifyCsrf, requireUser, requireAdmin,
};
