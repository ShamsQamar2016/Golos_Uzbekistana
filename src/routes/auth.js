const express = require('express');
const { get, run } = require('../db');
const auth = require('../auth');

const router = express.Router();

function safeNext(n) {
  return typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') ? n : '/dashboard';
}

router.get('/login', (req, res) => {
  if (req.user) return res.redirect('/dashboard');
  res.render('login', { title: res.locals.t('auth.login_title'), error: null, form: {}, next: safeNext(req.query.next) });
});

router.post('/login', auth.verifyCsrf, (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const next = safeNext(req.body.next);
  const user = get('SELECT * FROM users WHERE email = ?', email);
  if (!user || user.is_blocked || !auth.checkPassword(password, user.password_hash)) {
    return res.status(400).render('login', {
      title: res.locals.t('auth.login_title'), error: res.locals.t('auth.err_invalid'), form: { email }, next,
    });
  }
  auth.createSession(res, user.id);
  res.redirect(next);
});

router.get('/register', (req, res) => {
  if (req.user) return res.redirect('/dashboard');
  res.render('register', { title: res.locals.t('auth.register_title'), error: null, form: {} });
});

router.post('/register', auth.verifyCsrf, (req, res) => {
  const t = res.locals.t;
  const form = {
    name: String(req.body.name || '').trim().slice(0, 100),
    email: String(req.body.email || '').trim().toLowerCase().slice(0, 200),
    phone: String(req.body.phone || '').trim().slice(0, 30),
  };
  const password = String(req.body.password || '');
  let error = null;
  if (!form.name || !form.email || !password) error = 'auth.err_required';
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) error = 'auth.err_email';
  else if (password.length < 8) error = 'auth.err_password_short';
  else if (password !== String(req.body.password2 || '')) error = 'auth.err_password_match';
  else if (!req.body.agree) error = 'auth.err_agree';
  else if (get('SELECT id FROM users WHERE email = ?', form.email)) error = 'auth.err_exists';
  if (error) {
    return res.status(400).render('register', { title: t('auth.register_title'), error: t(error), form });
  }
  const r = run(
    'INSERT INTO users (name, email, phone, password_hash) VALUES (?, ?, ?, ?)',
    form.name, form.email, form.phone || null, auth.hashPassword(password),
  );
  if (req.cookies.gu_ref) { require('../referral').attach(Number(r.lastInsertRowid), req.cookies.gu_ref); res.clearCookie('gu_ref'); }
  auth.createSession(res, Number(r.lastInsertRowid));
  res.flash('flash.registered');
  res.redirect('/dashboard');
});

/* ---------- Parolni tiklash ---------- */

router.get('/forgot', (req, res) => {
  res.render('forgot', { title: res.locals.t('auth.forgot_title'), sent: false, email: '' });
});

router.post('/forgot', auth.verifyCsrf, async (req, res) => {
  const email = String(req.body.email || '').trim().slice(0, 200);
  await require('../password-reset').request(email, req, res.locals.t);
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
  auth.createSession(res, user.id);
  res.flash('auth.reset_done');
  res.redirect('/dashboard');
});

router.post('/logout', auth.verifyCsrf, (req, res) => {
  auth.destroySession(req, res);
  res.redirect('/');
});

module.exports = router;
