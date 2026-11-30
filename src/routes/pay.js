/** Onlayn to'lov: Payme va Click xabarlari (callback) hamda foydalanuvchi sahifalari */
const express = require('express');
const { get, all } = require('../db');
const { requireUser, requireAdmin, verifyCsrf } = require('../auth');
const pay = require('../payments');
const config = require('../config');

/* ---------- To'lov tizimlari chaqiradigan manzillar (cookie/CSRF yo'q, o'z tekshiruvi bor) ---------- */
const callbacks = express.Router();

// Payme Merchant API: https://sonomedia.uz/pay/payme
callbacks.post('/payme', express.json({ limit: '100kb' }), (req, res) => {
  const b = req.body || {};
  const id = b.id === undefined ? null : b.id;
  const reply = (body) => res.json({ jsonrpc: '2.0', id, ...body });
  if (!pay.payme.enabled() || !pay.paymeAuthOk(req.get('authorization'))) return reply({ error: pay.PE.AUTH });
  if (!b.method) return reply({ error: pay.PE.PARSE });
  try {
    reply(pay.paymeHandle(b.method, b.params || {}));
  } catch (err) {
    console.error('Payme:', err.message);
    reply({ error: { code: -32400, message: 'System error' } });
  }
});
// Payme JSON emas narsa yuborsa
callbacks.use('/payme', (err, req, res, next) => { // eslint-disable-line no-unused-vars
  res.json({ jsonrpc: '2.0', id: null, error: pay.PE.PARSE });
});

// Click SHOP API: https://sonomedia.uz/pay/click/prepare va /pay/click/complete
const form = express.urlencoded({ extended: false, limit: '50kb' });
callbacks.post('/click/prepare', form, (req, res) => {
  if (!pay.click.enabled()) return res.status(404).end();
  res.json(pay.clickHandle(req.body || {}, 'prepare'));
});
callbacks.post('/click/complete', form, (req, res) => {
  if (!pay.click.enabled()) return res.status(404).end();
  res.json(pay.clickHandle(req.body || {}, 'complete'));
});

/* ---------- Foydalanuvchi: balansni to'ldirish ---------- */
const router = express.Router();
const ERR = { PROVIDER_OFF: 'topup.err_off', BAD_AMOUNT: 'topup.err_amount', NO_RATE: 'topup.err_rate' };

router.post('/topup', requireUser, verifyCsrf, (req, res) => {
  const amount = Number(String(req.body.amount || '').replace(/[^\d]/g, ''));
  try {
    const id = pay.createTopup(req.user.id, req.body.provider, amount);
    const t = get('SELECT * FROM topups WHERE id = ?', id);
    const base = config.PUBLIC_URL || `${req.protocol}://${req.get('host')}`;
    res.redirect(pay.checkoutUrl(t, `${base}/topup/${id}`, res.locals.locale));
  } catch (err) {
    if (!(err instanceof pay.PayError)) throw err;
    res.flash(ERR[err.code] || 'error.server', 'err');
    res.redirect('/dashboard#topup');
  }
});

// To'lovdan qaytgach: holat
router.get('/topup/:id', requireUser, (req, res, next) => {
  const t = get('SELECT * FROM topups WHERE id = ? AND user_id = ?', Number(req.params.id), req.user.id);
  if (!t) return next();
  res.render('topup', { title: res.locals.t('topup.title'), tp: t });
});

router.get('/admin/topups', requireAdmin, (req, res) => {
  res.render('admin/topups', {
    title: res.locals.t('topup.admin_title'),
    rows: all('SELECT t.*, u.name, u.email FROM topups t JOIN users u ON u.id = t.user_id ORDER BY t.id DESC LIMIT 300'),
    rate: pay.rate(), payme: pay.payme.enabled(), click: pay.click.enabled(),
  });
});

module.exports = { callbacks, router };

// Ishga tushganda kursni darhol olamiz (forma birinchi ochilishdayoq ko'rinsin)
if (pay.anyEnabled() && !process.env.USD_UZS_RATE) pay.refreshRate();
