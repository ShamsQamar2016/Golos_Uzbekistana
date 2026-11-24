const express = require('express');
const { get, all, run } = require('../db');
const { verifyCsrf } = require('../auth');
const { absPath } = require('../uploads');
const config = require('../config');

const router = express.Router();

const GENDERS = ['male', 'female'];
const AGES = ['young', 'adult', 'senior', 'child', 'teen'];
const LANGS = ['uz', 'ru', 'uz_ru'];

const VOICE_COLS = `v.id, v.title, v.description, v.gender, v.age_group, v.language, v.category,
  v.profession, v.price_cents, v.plays, v.created_at, u.name AS owner_name,
  (v.ai_consent = 1 AND v.ai_enabled = 1 AND v.is_minor = 0) AS ai_on, v.ai_price_cents, v.is_minor,
  v.legend_name, v.legend_years`;

function listVoices({ category, gender, age, language, q, limit = 60 }) {
  const where = ["v.status = 'approved'", 'u.is_blocked = 0'];
  const params = [];
  if (category) { where.push('v.category = ?'); params.push(category); }
  if (GENDERS.includes(gender)) { where.push('v.gender = ?'); params.push(gender); }
  if (AGES.includes(age)) { where.push('v.age_group = ?'); params.push(age); }
  if (LANGS.includes(language)) {
    where.push("(v.language = ? OR v.language = 'uz_ru')");
    params.push(language);
  }
  if (q) {
    // Bola ovozlarida ota-onaning ismi bo'yicha qidirib bo'lmaydi
    // Bola va afsonaviy ovozlarda egasining (ota-ona / merosxo'r) ismi bo'yicha qidirib bo'lmaydi
    where.push("(v.title LIKE ? OR v.description LIKE ? OR v.legend_name LIKE ? OR (v.is_minor = 0 AND v.category != 'legend' AND u.name LIKE ?))");
    const like = '%' + String(q).slice(0, 80) + '%';
    params.push(like, like, like, like);
  }
  params.push(limit);
  return all(
    `SELECT ${VOICE_COLS} FROM voices v JOIN users u ON u.id = v.owner_id
     WHERE ${where.join(' AND ')} ORDER BY v.category = 'famous' DESC, v.created_at DESC LIMIT ?`,
    ...params,
  );
}

router.get('/', (req, res) => {
  res.render('home', {
    title: res.locals.t('site.tagline'),
    famous: listVoices({ category: 'famous', limit: 6 }),
    latest: listVoices({ category: 'regular', limit: 6 }),
    showcases: require('../showcase').listPublished({ limit: 3 }),
  });
});

function catalog(category) {
  return (req, res) => {
    const filters = {
      gender: req.query.gender || '',
      age: req.query.age || '',
      language: req.query.language || '',
      q: (req.query.q || '').trim(),
    };
    const famous = category === 'famous';
    res.render('voices', {
      title: res.locals.t(famous ? 'voices.famous_title' : 'voices.title'),
      famous,
      filters,
      voices: listVoices({ ...filters, category }),
      action: famous ? '/famous' : '/voices',
    });
  };
}
router.get('/voices', catalog(null));

// Retro bo'limi: afsonaviy ovozlar (merosxo'rlar ruxsati bilan) va retro uslubidagi tirik ovozlar
router.get('/retro', (req, res) => {
  res.render('retro', {
    title: res.locals.t('retro.title'),
    legends: listVoices({ category: 'legend' }),
    styles: listVoices({ category: 'retro' }),
  });
});
router.get('/famous', catalog('famous'));

function loadVisibleVoice(req) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return null;
  const v = get(
    `SELECT v.*, u.name AS owner_name, u.is_blocked AS owner_blocked
     FROM voices v JOIN users u ON u.id = v.owner_id WHERE v.id = ?`,
    id,
  );
  if (!v) return null;
  const isOwner = req.user && req.user.id === v.owner_id;
  const isAdmin = req.user && req.user.role === 'admin';
  const isPublic = v.status === 'approved' && !v.owner_blocked;
  if (!isPublic && !isOwner && !isAdmin) return null;
  return { v, isOwner, isAdmin, isPublic };
}

router.get('/voices/:id', (req, res, next) => {
  const r = loadVisibleVoice(req);
  if (!r) return next();
  res.render('voice', {
    title: r.v.title,
    voice: r.v,
    isOwner: r.isOwner,
    canOrder: r.isPublic && !r.isOwner && r.v.category !== 'legend',
    maxHours: config.MAX_ORDER_HOURS,
    aiOn: r.isPublic && r.v.ai_consent === 1 && r.v.ai_enabled === 1 && !r.v.is_minor,
    isLegend: r.v.category === 'legend',
    aiMaxChars: config.AI_MAX_CHARS,
    aiMinCents: config.AI_MIN_CHARGE_CENTS,
  });
});

router.get('/audio/:id', (req, res, next) => {
  const r = loadVisibleVoice(req);
  if (!r) return next();
  res.set('Cache-Control', 'private, max-age=3600');
  res.sendFile(absPath(r.v.sample_path));
});

router.post('/voices/:id/play', verifyCsrf, (req, res) => {
  run("UPDATE voices SET plays = plays + 1 WHERE id = ? AND status = 'approved'", Number(req.params.id));
  res.status(204).end();
});

router.get('/rules', (req, res) => {
  res.render('rules', { title: res.locals.t('rules.title') });
});

module.exports = router;
