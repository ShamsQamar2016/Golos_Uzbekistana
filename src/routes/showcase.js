/** Namunalar sahifasi va videolarni berish. */
const express = require('express');
const showcase = require('../showcase');
const { absPath } = require('../uploads');

const router = express.Router();

router.get('/namunalar', (req, res) => {
  const kind = showcase.KINDS.includes(req.query.kind) ? req.query.kind : '';
  res.render('showcase', {
    title: res.locals.t('show.title'),
    kind,
    items: showcase.listPublished({ kind }),
  });
});

// Video fayl: faqat e'lon qilingan namunalar (admin hammasini ko'radi). Range so'rovlarini sendFile o'zi qo'llaydi.
router.get('/showcase/v/:id', (req, res, next) => {
  const v = showcase.variant(req.params.id);
  if (!v || !v.video_path) return next();
  if (!v.is_published && !(req.user && req.user.role === 'admin')) return next();
  res.set('Cache-Control', 'public, max-age=86400');
  res.sendFile(absPath(v.video_path));
});

module.exports = router;
