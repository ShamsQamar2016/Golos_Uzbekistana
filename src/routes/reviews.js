/** Baho/sharhlar va qo'shimcha demolar */
const express = require('express');
const { get, all } = require('../db');
const { requireUser, requireAdmin, verifyCsrf } = require('../auth');
const up = require('../uploads');
const reviews = require('../reviews');
const demos = require('../demos');

const router = express.Router();

// Mijoz baho qoldiradi
router.post('/orders/:id/review', requireUser, verifyCsrf, (req, res) => {
  const o = get('SELECT * FROM orders WHERE id = ?', Number(req.params.id));
  try {
    reviews.add({ order: o, userId: req.user.id, rating: req.body.rating, text: req.body.text });
    res.flash('review.thanks');
  } catch (err) {
    if (!(err instanceof reviews.ReviewError)) throw err;
    res.flash(err.code === 'BAD_RATING' ? 'review.err_rating' : 'flash.order_error', 'err');
  }
  res.redirect('/dashboard#orders');
});

// Ovoz egasining javobi
router.post('/reviews/:id/reply', requireUser, verifyCsrf, (req, res) => {
  try {
    reviews.reply({ reviewId: req.params.id, ownerId: req.user.id, text: req.body.text });
    res.flash('flash.saved');
  } catch (err) {
    if (!(err instanceof reviews.ReviewError)) throw err;
    res.flash('flash.order_error', 'err');
  }
  res.redirect(req.body.back === 'voice' ? '/voices/' + Number(req.body.voice_id) + '#reviews' : '/dashboard');
});

// Admin: sharhlarni ko'rish va yashirish
router.get('/admin/reviews', requireAdmin, (req, res) => {
  res.render('admin/reviews', {
    title: res.locals.t('review.admin_title'),
    rows: all(
      `SELECT r.*, v.title AS voice_title, u.name AS buyer_name FROM reviews r
       JOIN voices v ON v.id = r.voice_id JOIN users u ON u.id = r.buyer_id ORDER BY r.id DESC LIMIT 200`,
    ),
  });
});
router.post('/admin/reviews/:id/hide', requireAdmin, verifyCsrf, (req, res) => {
  reviews.setHidden(req.params.id, req.body.hidden === '1');
  res.redirect('/admin/reviews');
});

/* ---------- Demolar ---------- */
function ownVoice(req) {
  const v = get('SELECT * FROM voices WHERE id = ?', Number(req.params.id));
  if (!v) return null;
  if (v.owner_id !== req.user.id && req.user.role !== 'admin') return null;
  return v;
}

router.post('/voices/:id/demos', requireUser, up.handle([{ name: 'demo', maxCount: 1 }]), verifyCsrf, async (req, res, next) => {
  const v = ownVoice(req);
  const file = up.fileOf(req, 'demo');
  if (!v) { up.removeFiles(req); return next(); }
  const back = '/voices/' + v.id + '#demos';
  if (req.uploadError || req.badFileType || !file) {
    up.removeFiles(req);
    res.flash(req.uploadError || 'new.err_audio_type', 'err');
    return res.redirect(back);
  }
  try {
    await demos.add({ voiceId: v.id, relPath: up.relPath(file), kind: req.body.kind, title: req.body.title });
    res.flash('demo.added');
  } catch (err) {
    up.removeFiles(req);
    if (!(err instanceof demos.DemoError)) throw err;
    res.flash({ LIMIT: 'demo.err_limit', TOO_SHORT: 'demo.err_short', TOO_LONG: 'demo.err_long' }[err.code], 'err');
  }
  res.redirect(back);
});

router.post('/demos/:id/delete', requireUser, verifyCsrf, (req, res) => {
  const voiceId = demos.remove(req.params.id, req.user.id, req.user.role === 'admin');
  res.redirect(voiceId ? '/voices/' + voiceId + '#demos' : '/dashboard');
});

// Demo audiosi: ovoz ko'rinadigan bo'lsa hamma eshita oladi
router.get('/demo/:id', (req, res, next) => {
  const d = get('SELECT * FROM voice_demos WHERE id = ?', Number(req.params.id));
  if (!d) return next();
  req.params.id = d.voice_id;
  const r = require('./public').loadVisibleVoice(req);
  if (!r) return next();
  res.set('Cache-Control', 'private, max-age=3600');
  res.sendFile(up.absPath(d.path));
});

module.exports = router;
