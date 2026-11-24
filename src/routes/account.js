const express = require('express');
const { get, all, run, tx, changeBalance } = require('../db');
const { requireUser, verifyCsrf } = require('../auth');
const up = require('../uploads');
const config = require('../config');
const orders = require('../orders');

const router = express.Router();

const GENDERS = ['male', 'female'];
const AGES = ['young', 'adult', 'senior'];
const MINOR_AGES = ['child', 'teen'];
const LANGS = ['uz', 'ru', 'uz_ru'];
const PROFESSIONS = ['announcer', 'radio', 'commentator', 'dubbing', 'other'];

function today() {
  return new Date().toISOString().slice(0, 10);
}

/* ---------- Kabinet ---------- */

router.get('/dashboard', requireUser, (req, res) => {
  orders.autoAccept();
  const uid = req.user.id;
  res.render('dashboard', {
    title: res.locals.t('dash.title'),
    voices: all('SELECT * FROM voices WHERE owner_id = ? ORDER BY created_at DESC', uid),
    incoming: all(
      `SELECT o.*, v.title AS voice_title, v.is_minor, u.name AS buyer_name FROM orders o
       JOIN voices v ON v.id = o.voice_id JOIN users u ON u.id = o.buyer_id
       WHERE o.owner_id = ? ORDER BY o.status IN ('pending', 'disputed') DESC, o.created_at DESC LIMIT 50`,
      uid,
    ),
    orders: all(
      `SELECT o.*, v.title AS voice_title FROM orders o JOIN voices v ON v.id = o.voice_id
       WHERE o.buyer_id = ? ORDER BY o.status = 'delivered' DESC, o.created_at DESC LIMIT 50`,
      uid,
    ),
    ttsJobs: all(
      `SELECT j.*, v.title AS voice_title FROM tts_jobs j JOIN voices v ON v.id = j.voice_id
       WHERE j.user_id = ? ORDER BY j.id DESC LIMIT 20`,
      uid,
    ),
    aiEarnings: get(
      "SELECT COUNT(*) AS n, COALESCE(SUM(owner_share_cents), 0) AS cents FROM tts_jobs WHERE owner_id = ? AND status = 'done'",
      uid,
    ),
    maxRevisions: config.MAX_REVISIONS,
    isOverdue: orders.isOverdue,
    history: all('SELECT * FROM transactions WHERE user_id = ? ORDER BY id DESC LIMIT 30', uid),
    payouts: all('SELECT * FROM payouts WHERE user_id = ? ORDER BY id DESC LIMIT 20', uid),
  });
});

/* ---------- Ovoz qo'shish ---------- */

function renderNew(req, res, form, error, status = 200) {
  res.status(status).render('voice-new', {
    title: res.locals.t('new.title'),
    form,
    error: error ? res.locals.t(error) : null,
    consentText: res.locals.t('consent.text', { name: req.user.name, date: today() }),
    consentTextAi: res.locals.t('consent.text_ai', { name: req.user.name, date: today() }),
    consentTextMinor: res.locals.t('consent.text_minor', { name: req.user.name, date: today() }),
  });
}

router.get('/voices/new', requireUser, (req, res) => {
  renderNew(req, res, { kind: 'regular', ai: true, who: 'self' });
});

router.post(
  '/voices/new',
  requireUser,
  up.handle([
    { name: 'consent', maxCount: 1 }, { name: 'sample', maxCount: 1 }, { name: 'doc', maxCount: 1 },
    { name: 'pdoc', maxCount: 1 }, { name: 'bdoc', maxCount: 1 },
  ]),
  verifyCsrf,
  (req, res) => {
    const b = req.body;
    const form = {
      title: String(b.title || '').trim().slice(0, 120),
      description: String(b.description || '').trim().slice(0, 2000),
      gender: b.gender, age_group: b.age_group, language: b.language,
      kind: b.kind === 'famous' ? 'famous' : 'regular',
      profession: b.profession,
      portfolio_url: String(b.portfolio_url || '').trim().slice(0, 300),
      ai: b.ai === '1',
      who: b.who === 'child' ? 'child' : 'self',
      child_age_ok: b.child_age_ok === '1',
    };
    const minor = form.who === 'child';
    // Bola ovozi: AI va taniqli bo'lim yo'q
    if (minor) { form.ai = false; form.kind = 'regular'; }
    const consent = up.fileOf(req, 'consent');
    const sample = up.fileOf(req, 'sample');
    const doc = up.fileOf(req, 'doc');
    const pdoc = up.fileOf(req, 'pdoc');
    const bdoc = up.fileOf(req, 'bdoc');

    let error = req.uploadError || null;
    if (!error && req.badFileType) error = 'new.err_audio_type';
    if (!error && !form.title) error = 'new.err_title';
    if (!error && (!GENDERS.includes(form.gender) || !(minor ? MINOR_AGES : AGES).includes(form.age_group) || !LANGS.includes(form.language))) {
      error = 'new.err_fields';
    }
    if (!error && minor && !form.child_age_ok) error = 'new.err_child_age';
    if (!error && minor && (!pdoc || !bdoc)) error = 'new.err_child_docs';
    if (!error && !consent) error = 'new.err_consent';
    if (!error && !sample) error = 'new.err_sample';
    if (!error && form.kind === 'famous' && (!doc || !PROFESSIONS.includes(form.profession))) error = 'new.err_doc';
    if (!error && [doc, pdoc, bdoc].some((f) => f && f.size > up.MAX_DOC_BYTES)) error = 'new.err_too_big';
    if (form.portfolio_url && !/^https?:\/\//i.test(form.portfolio_url)) form.portfolio_url = '';

    if (error) {
      up.removeFiles(req);
      return renderNew(req, res, form, error, 400);
    }

    const famous = form.kind === 'famous';
    run(
      `INSERT INTO voices (owner_id, title, description, gender, age_group, language, category,
        requested_famous, profession, portfolio_url, doc_path, price_cents, sample_path, consent_path, consent_text,
        ai_consent, ai_enabled, ai_price_cents, is_minor, doc2_path)
       VALUES (?, ?, ?, ?, ?, ?, 'regular', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      req.user.id, form.title, form.description, form.gender, form.age_group, form.language,
      famous ? 1 : 0, famous ? form.profession : null, form.portfolio_url || null,
      minor ? up.relPath(pdoc) : (doc && famous ? up.relPath(doc) : null),
      famous ? config.FAMOUS_DEFAULT_PRICE_CENTS : config.REGULAR_PRICE_CENTS,
      up.relPath(sample), up.relPath(consent),
      res.locals.t(minor ? 'consent.text_minor' : form.ai ? 'consent.text_ai' : 'consent.text', { name: req.user.name, date: today() }),
      form.ai ? 1 : 0, form.ai ? 1 : 0,
      famous ? config.AI_PRICE_CENTS_PER_1K * 3 : config.AI_PRICE_CENTS_PER_1K,
      minor ? 1 : 0, minor ? up.relPath(bdoc) : null,
    );
    // Keraksiz yuklangan hujjatlarni saqlamaymiz
    const fs = require('node:fs');
    if (doc && !(famous && !minor)) fs.rm(doc.path, { force: true }, () => {});
    if (!minor) for (const f of [pdoc, bdoc]) if (f) fs.rm(f.path, { force: true }, () => {});
    res.flash('flash.voice_submitted');
    res.redirect('/dashboard');
  },
);

// Egasi ovozini katalogdan yashiradi yoki qayta faollashtiradi
router.post('/voices/:id/visibility', requireUser, verifyCsrf, (req, res) => {
  const v = get('SELECT * FROM voices WHERE id = ? AND owner_id = ?', Number(req.params.id), req.user.id);
  if (v && (v.status === 'approved' || v.status === 'hidden')) {
    run('UPDATE voices SET status = ? WHERE id = ?', v.status === 'approved' ? 'hidden' : 'approved', v.id);
    res.flash('flash.saved');
  }
  res.redirect('/dashboard');
});

// Egasi AI orqali foydalanishni yoqadi/o'chiradi (faqat AI rozilik yozuvi bo'lsa yoqiladi)
router.post('/voices/:id/ai', requireUser, verifyCsrf, (req, res) => {
  const v = get('SELECT * FROM voices WHERE id = ? AND owner_id = ?', Number(req.params.id), req.user.id);
  if (v && v.ai_consent && !v.is_minor) {
    run('UPDATE voices SET ai_enabled = 1 - ai_enabled WHERE id = ?', v.id);
    res.flash('flash.saved');
  }
  res.redirect('/dashboard');
});

/* ---------- Buyurtmalar ---------- */

router.post('/voices/:id/order', requireUser, verifyCsrf, (req, res, next) => {
  const v = get(
    `SELECT v.* FROM voices v JOIN users u ON u.id = v.owner_id
     WHERE v.id = ? AND v.status = 'approved' AND u.is_blocked = 0`,
    Number(req.params.id),
  );
  if (!v) return next();
  if (v.owner_id === req.user.id) return res.redirect('/voices/' + v.id);

  const hours = Math.floor(Number(req.body.hours));
  const purpose = String(req.body.purpose || '').trim().slice(0, 300);
  const script = String(req.body.script || '').trim().slice(0, 20000);
  if (!Number.isInteger(hours) || hours < 1 || hours > config.MAX_ORDER_HOURS || !purpose) {
    res.flash('auth.err_required', 'err');
    return res.redirect('/voices/' + v.id);
  }
  // Bola ovozi: buyurtmachi matn taqiqlangan mavzularga kirmasligini tasdiqlaydi, matn majburiy
  if (v.is_minor && (req.body.minor_ok !== '1' || !script)) {
    res.flash('voice.err_minor_confirm', 'err');
    return res.redirect('/voices/' + v.id);
  }
  const price = v.price_cents * hours;
  const ownerShare = Math.floor((price * config.OWNER_SHARE_PERCENT) / 100);
  try {
    tx(() => {
      const r = run(
        `INSERT INTO orders (voice_id, buyer_id, owner_id, hours, price_cents, owner_share_cents, platform_cents, purpose, script, due_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?))`,
        v.id, req.user.id, v.owner_id, hours, price, ownerShare, price - ownerShare, purpose, script, `+${config.DELIVERY_DAYS} days`,
      );
      changeBalance(req.user.id, -price, 'order', `#${r.lastInsertRowid} — ${v.title}`);
    });
  } catch (err) {
    if (err.code === 'INSUFFICIENT_FUNDS') {
      res.flash('flash.insufficient', 'err');
      return res.redirect('/voices/' + v.id);
    }
    throw err;
  }
  res.flash('flash.order_created');
  res.redirect('/dashboard');
});

function orderError(res, err) {
  if (!(err instanceof orders.OrderError)) throw err;
  res.flash(err.code === 'NO_REVISIONS' ? 'order.no_revisions' : 'flash.order_error', 'err');
  return res.redirect('/dashboard');
}

// Ijrochi natijani topshiradi -> mijoz tekshiradi (pul hali ushlab turiladi)
router.post(
  '/orders/:id/deliver',
  requireUser,
  up.handle([{ name: 'result', maxCount: 1 }]),
  verifyCsrf,
  (req, res) => {
    const file = up.fileOf(req, 'result');
    const o = orders.load(req.params.id);
    if (!o || o.owner_id !== req.user.id || o.status !== 'pending' || !file) {
      up.removeFiles(req);
      res.flash(req.uploadError || 'flash.deliver_file', 'err');
      return res.redirect('/dashboard');
    }
    try {
      orders.deliver(o, up.relPath(file), String(req.body.note || '').trim().slice(0, 1000));
    } catch (err) {
      up.removeFiles(req);
      return orderError(res, err);
    }
    res.flash('flash.order_delivered');
    res.redirect('/dashboard');
  },
);

// Mijoz qabul qiladi -> pul ijrochiga o'tadi, yuklab olish ochiladi
router.post('/orders/:id/accept', requireUser, verifyCsrf, (req, res) => {
  const o = orders.load(req.params.id);
  if (!o || o.buyer_id !== req.user.id) return res.redirect('/dashboard');
  try { orders.complete(o); } catch (err) { return orderError(res, err); }
  res.flash('flash.order_accepted');
  res.redirect('/dashboard');
});

// Mijoz tuzatish so'raydi (bepul, MAX_REVISIONS martagacha)
router.post('/orders/:id/revision', requireUser, verifyCsrf, (req, res) => {
  const o = orders.load(req.params.id);
  const note = String(req.body.note || '').trim().slice(0, 1000);
  if (!o || o.buyer_id !== req.user.id || !note) {
    res.flash('auth.err_required', 'err');
    return res.redirect('/dashboard');
  }
  try { orders.requestRevision(o, note); } catch (err) { return orderError(res, err); }
  res.flash('flash.revision_requested');
  res.redirect('/dashboard');
});

// Mijoz nizo ochadi -> admin hal qiladi
router.post('/orders/:id/dispute', requireUser, verifyCsrf, (req, res) => {
  const o = orders.load(req.params.id);
  const reason = String(req.body.reason || '').trim().slice(0, 2000);
  if (!o || o.buyer_id !== req.user.id || !reason) {
    res.flash('auth.err_required', 'err');
    return res.redirect('/dashboard');
  }
  try { orders.openDispute(o, reason); } catch (err) { return orderError(res, err); }
  res.flash('flash.dispute_opened');
  res.redirect('/dashboard');
});

// Bekor qilish: ijrochi istalgan vaqtda rad eta oladi; mijoz faqat muddat o'tgan bo'lsa
router.post('/orders/:id/cancel', requireUser, verifyCsrf, (req, res) => {
  const o = orders.load(req.params.id);
  const allowed = o && o.status === 'pending'
    && (o.owner_id === req.user.id || (o.buyer_id === req.user.id && orders.isOverdue(o)));
  if (!allowed) {
    res.flash('flash.order_error', 'err');
    return res.redirect('/dashboard');
  }
  try { orders.cancel(o, String(req.body.note || '').trim().slice(0, 1000)); } catch (err) { return orderError(res, err); }
  res.flash('flash.order_cancelled');
  res.redirect('/dashboard');
});

/**
 * Natija fayli:
 *  - ijrochi va admin: har doim
 *  - mijoz: qabul qilguncha faqat brauzerda tinglash (?listen=1), yuklab olish faqat 'completed' bo'lganda
 */
router.get('/orders/:id/result', requireUser, (req, res, next) => {
  const o = orders.load(req.params.id);
  if (!o || !o.result_path) return next();
  const isStaff = o.owner_id === req.user.id || req.user.role === 'admin';
  const isBuyer = o.buyer_id === req.user.id;
  if (!isStaff && !isBuyer) return next();
  const file = up.absPath(o.result_path);
  const name = `golos-order-${o.id}${require('node:path').extname(o.result_path)}`;
  if (isStaff || o.status === 'completed') {
    if (req.query.listen) return res.sendFile(file);
    return res.download(file, name);
  }
  if (isBuyer && ['delivered', 'disputed'].includes(o.status) && req.query.listen) {
    res.set({ 'Cache-Control': 'no-store', 'Content-Disposition': 'inline' });
    return res.sendFile(file);
  }
  return next();
});

/* ---------- Pul yechib olish ---------- */

router.post('/payouts', requireUser, verifyCsrf, (req, res) => {
  const cents = Math.round(Number(String(req.body.amount || '').replace(',', '.')) * 100);
  const method = String(req.body.method || '').trim().slice(0, 200);
  if (!Number.isFinite(cents) || cents < config.MIN_PAYOUT_CENTS || !method) {
    res.flash('flash.payout_invalid', 'err');
    return res.redirect('/dashboard');
  }
  try {
    tx(() => {
      const r = run('INSERT INTO payouts (user_id, amount_cents, method) VALUES (?, ?, ?)', req.user.id, cents, method);
      changeBalance(req.user.id, -cents, 'payout', `#${r.lastInsertRowid}`);
    });
  } catch (err) {
    if (err.code === 'INSUFFICIENT_FUNDS') {
      res.flash('flash.payout_invalid', 'err');
      return res.redirect('/dashboard');
    }
    throw err;
  }
  res.flash('flash.payout_requested');
  res.redirect('/dashboard');
});

module.exports = router;
