const express = require('express');
const { get, run } = require('../db');
const auth = require('../auth');

const router = express.Router();

/** Kirgandan keyin faqat shu saytning o'z sahifasiga qaytariladi (teskari chiziq ham taqiqlangan: brauzer uni oddiy chiziq deb o'qiydi) */
function safeNext(n) {
  if (typeof n !== 'string' || n.length > 500 || !/^\/(?![/\\])[^\\\s\u0000-\u001f\u007f]*$/.test(n)) return '/dashboard';
  try { return new URL(n, 'http://sayt.local').origin === 'http://sayt.local' ? n : '/dashboard'; } catch { return '/dashboard'; }
}

router.get('/login', (req, res) => {
  if (req.user) return res.redirect('/dashboard');
  res.render('login', { title: res.locals.t('auth.login_title'), error: null, form: {}, next: safeNext(req.query.next) });
});

router.post('/login', auth.verifyCsrf, async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase().slice(0, 200);
  const password = String(req.body.password || '').slice(0, 200);
  const next = safeNext(req.body.next);
  const { user, error } = await auth.verifyLogin(email, password, req.ip);
  if (error) {
    return res.status(error === 'auth.err_too_many' ? 429 : 400).render('login', {
      title: res.locals.t('auth.login_title'), error: res.locals.t(error), form: { email }, next,
    });
  }
  return finishLogin(req, res, user, next);
});

/**
 * Parol to'g'ri bo'lgach: admin uchun 2FA yoqilgan bo'lsa — Telegram'ga kod yuborib, kod sahifasiga;
 * aks holda darhol seans ochiladi.
 */
async function finishLogin(req, res, user, next, flashKey) {
  const tfa = require('../admin-2fa');
  if (tfa.required(user)) {
    try {
      const tok = await tfa.start(user, req.ip);
      const opts = { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 10 * 60 * 1000 };
      res.cookie(tfa.COOKIE, tok, opts);
      res.cookie('gu_2fa_next', next, opts);
      return res.redirect('/login/2fa');
    } catch (e) {
      console.error('2FA kodi yuborilmadi:', e.message);
      return res.status(503).render('login', { title: res.locals.t('auth.login_title'), error: res.locals.t('2fa.err_send'), form: { email: user.email }, next });
    }
  }
  auth.createSession(res, user.id);
  if (flashKey) res.flash(flashKey);
  return res.redirect(next);
}

router.get('/login/2fa', (req, res) => {
  if (!req.cookies[require('../admin-2fa').COOKIE]) return res.redirect('/login');
  res.render('login-2fa', { title: res.locals.t('2fa.title'), error: null });
});

router.post('/login/2fa', auth.verifyCsrf, (req, res) => {
  const tfa = require('../admin-2fa');
  const r = tfa.verify(req.cookies[tfa.COOKIE], req.body.code);
  if (r.error) {
    if (r.error === '2fa.err_expired') { res.clearCookie(tfa.COOKIE); res.flash(r.error, 'err'); return res.redirect('/login'); }
    return res.status(400).render('login-2fa', { title: res.locals.t('2fa.title'), error: res.locals.t(r.error) });
  }
  const next = safeNext(req.cookies.gu_2fa_next);
  res.clearCookie(tfa.COOKIE); res.clearCookie('gu_2fa_next');
  auth.createSession(res, r.userId);
  res.redirect(next);
});

router.get('/register', (req, res) => {
  if (req.user) return res.redirect('/dashboard');
  res.render('register', { title: res.locals.t('auth.register_title'), error: null, form: {}, next: safeNext(req.query.next) });
});

router.post('/register', auth.verifyCsrf, async (req, res) => {
  const t = res.locals.t;
  const form = {
    name: String(req.body.name || '').trim().slice(0, 100),
    email: String(req.body.email || '').trim().toLowerCase().slice(0, 200),
    phone: String(req.body.phone || '').trim().slice(0, 30),
  };
  const password = String(req.body.password || '');
  const next = safeNext(req.body.next);
  let error = null;
  if (!form.name || !form.email || !password) error = 'auth.err_required';
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) error = 'auth.err_email';
  else if (password.length < 8) error = 'auth.err_password_short';
  else if (password !== String(req.body.password2 || '')) error = 'auth.err_password_match';
  else if (!req.body.agree) error = 'auth.err_agree';
  else if (get('SELECT id FROM users WHERE email = ?', form.email)) error = 'auth.err_exists';
  else if (require('../rate-limit').tooMany('register_ip', req.ip)) error = 'auth.err_too_many';
  if (error) {
    return res.status(error === 'auth.err_too_many' ? 429 : 400).render('register', { title: t('auth.register_title'), error: t(error), form, next });
  }
  const hash = await auth.hashPasswordAsync(password);
  if (get('SELECT id FROM users WHERE email = ?', form.email)) {
    return res.status(400).render('register', { title: t('auth.register_title'), error: t('auth.err_exists'), form, next });
  }
  require('../rate-limit').hit('register_ip', req.ip);
  const r = run(
    'INSERT INTO users (name, email, phone, password_hash) VALUES (?, ?, ?, ?)',
    form.name, form.email, form.phone || null, hash,
  );
  if (req.cookies.gu_ref) { require('../referral').attach(Number(r.lastInsertRowid), req.cookies.gu_ref); res.clearCookie('gu_ref'); }
  auth.createSession(res, Number(r.lastInsertRowid));
  res.flash('flash.registered');
  const ev = require('../email-verify');
  await ev.start(Number(r.lastInsertRowid), t);
  if (ev.pending(get('SELECT * FROM users WHERE id = ?', Number(r.lastInsertRowid)))) return res.redirect('/verify?next=' + encodeURIComponent(next));
  res.redirect(next);
});

/* ---------- Pochtani tasdiqlash ---------- */
const verifyPage = (req, res, next, error, status = 200) => res.status(status).render('verify', {
  title: res.locals.t('verify.title'), next, error: error ? res.locals.t(error) : null, noindex: true, canSkip: !require('../email-verify').blocks(req.user),
});
router.get('/verify', (req, res) => {
  if (!req.user) return res.redirect('/login?next=/verify');
  if (!require('../email-verify').pending(req.user)) return res.redirect(safeNext(req.query.next));
  verifyPage(req, res, safeNext(req.query.next));
});
router.post('/verify', auth.verifyCsrf, (req, res) => {
  if (!req.user) return res.redirect('/login');
  const next = safeNext(req.body.next);
  const err = require('../email-verify').pending(req.user) ? require('../email-verify').check(req.user.id, req.body.code) : null;
  if (err) return verifyPage(req, res, next, err, 400);
  res.flash('verify.done');
  res.redirect(next);
});
router.post('/verify/resend', auth.verifyCsrf, async (req, res) => {
  if (!req.user) return res.redirect('/login');
  const next = safeNext(req.body.next);
  const ev = require('../email-verify');
  if (!ev.pending(req.user)) return res.redirect(next);
  const err = await ev.changeEmail(req.user, req.body.email || req.user.email, res.locals.t);
  if (err) { req.user = res.locals.user = get('SELECT * FROM users WHERE id = ?', req.user.id); return verifyPage(req, res, next, err, 400); }
  res.flash('verify.sent');
  res.redirect('/verify?next=' + encodeURIComponent(next));
});

/* ---------- Parolni tiklash ---------- */

router.get('/forgot', (req, res) => {
  res.render('forgot', { title: res.locals.t('auth.forgot_title'), sent: false, email: '' });
});

router.post('/forgot', auth.verifyCsrf, async (req, res) => {
  const email = String(req.body.email || '').trim().slice(0, 200);
  const rl = require('../rate-limit');
  if (!rl.tooMany('forgot_ip', req.ip)) {
    rl.hit('forgot_ip', req.ip);
    await require('../password-reset').request(email, req, res.locals.t);
  }
  // Hisob bor-yo'qligidan qat'i nazar bir xil javob
  res.render('forgot', { title: res.locals.t('auth.forgot_title'), sent: true, email });
});

router.get('/reset/:token', (req, res) => {
  const user = require('../password-reset').check(req.params.token);
  res.render('reset', { title: res.locals.t('auth.reset_title'), resetUser: user, token: req.params.token, error: null });
});

router.post('/reset/:token', auth.verifyCsrf, (req, res) => {
  const pr = require('../password-reset');
  const t = res.locals.t;
  const user = pr.check(req.params.token);
  const password = String(req.body.password || '');
  let error = null;
  if (!user) error = null;
  else if (password.length < 8) error = 'auth.err_password_short';
  else if (password !== String(req.body.password2 || '')) error = 'auth.err_password_match';
  if (!user || error) {
    return res.status(400).render('reset', { title: t('auth.reset_title'), resetUser: user, token: req.params.token, error: error ? t(error) : null });
  }
  pr.reset(req.params.token, password);
  require('../email-verify').markVerified(user.id); // havola pochtasiga kelgan — manzil o'ziniki
  return finishLogin(req, res, get('SELECT * FROM users WHERE id = ?', user.id), '/dashboard', 'auth.reset_done');
});

router.post('/logout', auth.verifyCsrf, (req, res) => {
  auth.destroySession(req, res);
  res.redirect('/');
});

module.exports = router;
