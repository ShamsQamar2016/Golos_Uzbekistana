/** Qilingan ishlar sahifasi va namuna videolarini berish. */
const express = require('express');
const showcase = require('../showcase');
const works = require('../works');
const { absPath } = require('../uploads');

const router = express.Router();

// Qilingan ishlar: src/works.js dagi ro'yxat, ostida — admin qo'shgan namunalar (bo'lsa)
router.get('/ishlar', (req, res) => {
  const list = works.list();
  const items = showcase.listPublished();
  res.render('works', {
    title: res.locals.t('works.title'),
    description: res.locals.t('works.lead'),
    noindex: !list.length && !items.length,
    groups: works.GROUPS.map((g) => ({ id: g, items: list.filter((w) => w.group === g) })).filter((g) => g.items.length),
    hero: ['server', 'toshbaqa', 'tilla'].map((id) => list.find((w) => w.id === id)).filter(Boolean),
    voiceLang: req.locale === 'ru' ? 'ru' : 'uz',
    clock: works.clock,
    items,
  });
});
// Eski manzil
router.get('/namunalar', (req, res) => res.redirect(301, '/ishlar'));

// Video fayl: faqat e'lon qilingan namunalar (admin hammasini ko'radi). Range so'rovlarini sendFile o'zi qo'llaydi.
router.get('/showcase/v/:id', (req, res, next) => {
  const v = showcase.variant(req.params.id);
  if (!v || !v.video_path) return next();
  if (!v.is_published && !(req.user && req.user.role === 'admin')) return next();
  res.set('Cache-Control', 'public, max-age=86400');
  res.sendFile(absPath(v.video_path));
});

module.exports = router;
