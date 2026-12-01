/** Baho/sharhlar va qo'shimcha demolar */
const express = require('express');
const { get, all, run } = require('../db');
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

// Ovoz egasining surati: kvadrat qilib qirqiladi, WebP 480x480
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const PHOTO_DIR = path.join(require('../config').UPLOAD_DIR, 'photos');
fs.mkdirSync(PHOTO_DIR, { recursive: true });
const photoUpload = require('multer')({
  storage: require('multer').memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => cb(null, /^image\/(jpeg|png|webp)$/.test(file.mimetype)),
});
router.post('/voices/:id/photo', requireUser, (req, res, next) => {
  photoUpload.single('photo')(req, res, (err) => {
    req.body = req.body || {};
    verifyCsrf(req, res, async () => {
      const v = ownVoice(req);
      if (!v) return next();
      const back = '/voices/' + v.id;
      if (req.body.remove === '1') {
        if (v.photo_path) fs.rm(path.join(PHOTO_DIR, v.photo_path), { force: true }, () => {});
        run('UPDATE voices SET photo_path = NULL WHERE id = ?', v.id);
        return res.redirect(back);
      }
      if (err || !req.file || !require('../file-sniff').bufferIs(req.file.buffer, 'image')) { res.flash('photo.err', 'err'); return res.redirect(back); }
      const name = `${v.id}_${crypto.randomBytes(5).toString('hex')}.webp`;
      const tmp = path.join(PHOTO_DIR, name + '.src');
      fs.writeFileSync(tmp, req.file.buffer);
      try {
        const ff = require('../video/ffmpeg');
        await ff.heavy(() => ff.run(['-i', tmp, '-vf', "crop='min(iw,ih)':'min(iw,ih)',scale=480:480", '-c:v', 'libwebp', '-quality', '82', path.join(PHOTO_DIR, name)]));
        if (v.photo_path) fs.rm(path.join(PHOTO_DIR, v.photo_path), { force: true }, () => {});
        run('UPDATE voices SET photo_path = ? WHERE id = ?', name, v.id);
        res.flash('photo.ok');
      } catch (e) {
        console.error('Surat:', e.message);
        res.flash('photo.err', 'err');
      } finally { fs.rm(tmp, { force: true }, () => {}); }
      res.redirect(back);
    });
  });
});
router.get('/voice-photo/:name', (req, res, next) => {
  const name = path.basename(req.params.name);
  if (!/^\d+_[0-9a-f]{10}\.webp$/.test(name)) return next();
  res.set('Cache-Control', 'public, max-age=2592000, immutable');
  res.sendFile(path.join(PHOTO_DIR, name), (e) => { if (e) next(); });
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
