/** Admin: sayt bezak rasmlari (AI bilan yaratish va tanlash) */
const path = require('node:path');
const express = require('express');
const { requireAdmin, verifyCsrf } = require('../auth');
const img = require('../site-images');

const router = express.Router();

// Ochiq: tanlangan rasmlarni berish
router.get('/site-img/:name', (req, res, next) => {
  const name = path.basename(req.params.name);
  if (!/^[a-z]+_\d+_[0-9a-f]+\.(webp|jpg)$/.test(name)) return next();
  res.set('Cache-Control', 'public, max-age=604800');
  res.sendFile(path.join(img.DIR, name), (err) => { if (err) next(); });
});

router.get('/admin/images', requireAdmin, (req, res) => {
  const slots = Object.keys(img.SLOTS).map((s) => ({
    key: s, prompt: img.SLOTS[s].prompt, chosen: img.chosen(s), candidates: img.candidates(s),
  }));
  res.render('admin/images', { title: res.locals.t('img.title'), slots, hasKey: Boolean(require('../config').FAL_KEY) });
});

router.post('/admin/images/:slot/generate', requireAdmin, verifyCsrf, async (req, res) => {
  const slot = req.params.slot;
  if (!img.SLOTS[slot]) return res.redirect('/admin/images');
  try {
    await img.generate(slot, String(req.body.prompt || '').trim() || null);
    res.flash('img.generated');
  } catch (err) {
    console.error('Sayt rasmi:', err.message);
    res.flash(err.code === 'NO_KEY' ? 'img.err_key' : 'img.err_failed', 'err');
  }
  res.redirect('/admin/images#' + slot);
});

// O'z rasmini yuklash (masalan, asoschining surati)
const imgUpload = require('multer')({
  storage: require('multer').memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => cb(null, /^image\/(jpeg|png|webp)$/.test(file.mimetype)),
});
router.post('/admin/images/:slot/upload', requireAdmin, (req, res, next) => {
  imgUpload.single('image')(req, res, async (err) => {
    const slot = req.params.slot;
    if (!img.SLOTS[slot]) return res.redirect('/admin/images');
    if (err || !req.file) { res.flash('img.err_upload', 'err'); return res.redirect('/admin/images#' + slot); }
    req.body = req.body || {};
    verifyCsrf(req, res, async () => {
      try {
        await img.upload(slot, req.file.buffer);
        res.flash('img.uploaded');
      } catch (e) {
        console.error('Rasm yuklash:', e.message);
        res.flash('img.err_upload', 'err');
      }
      res.redirect('/admin/images#' + slot);
    });
  });
});

router.post('/admin/images/:slot/pick', requireAdmin, verifyCsrf, (req, res) => {
  img.pick(req.params.slot, String(req.body.name || ''));
  res.flash('flash.saved');
  res.redirect('/admin/images#' + req.params.slot);
});
router.post('/admin/images/:slot/clear', requireAdmin, verifyCsrf, (req, res) => {
  if (img.SLOTS[req.params.slot]) img.clear(req.params.slot);
  res.redirect('/admin/images#' + req.params.slot);
});
router.post('/admin/images/:slot/delete', requireAdmin, verifyCsrf, (req, res) => {
  img.remove(req.params.slot, String(req.body.name || ''));
  res.redirect('/admin/images#' + req.params.slot);
});

module.exports = router;
