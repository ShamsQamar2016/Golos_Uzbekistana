/** Saytning o'zida: matn yozib, AI orqali ovoz olish; API kalitlarni boshqarish. */
const express = require('express');
const { get, all, run } = require('../db');
const { requireUser, verifyCsrf } = require('../auth');
const tts = require('../tts/service');
const apikeys = require('../apikeys');
const { absPath } = require('../uploads');
const config = require('../config');

const router = express.Router();

const FLASH_BY_CODE = {
  VOICE_NOT_AVAILABLE: 'tts.err_voice',
  TEXT_REQUIRED: 'tts.err_text',
  TEXT_TOO_LONG: 'tts.err_long',
  INSUFFICIENT_FUNDS: 'flash.insufficient',
  PROVIDER_FAILED: 'tts.err_provider',
  PURPOSE_REQUIRED: 'tts.err_purpose',
};

router.post('/voices/:id/tts', requireUser, verifyCsrf, async (req, res, next) => {
  const v = get('SELECT category FROM voices WHERE id = ?', Number(req.params.id));
  // Afsonaviy ovoz: maqsad va cheklovlarga rozilik majburiy
  if (v && v.category === 'legend' && req.body.legend_ok !== '1') {
    res.flash('tts.err_purpose', 'err');
    return res.redirect('/voices/' + Number(req.params.id) + '#ai');
  }
  try {
    const job = await tts.generate({
      userId: req.user.id, voiceId: req.params.id, text: req.body.text, source: 'web', purpose: req.body.purpose,
      speed: req.body.speed, mood: req.body.mood, effect: req.body.effect,
    });
    res.redirect('/tts/' + job.id);
  } catch (err) {
    if (!(err instanceof tts.TtsError)) return next(err);
    res.flash(FLASH_BY_CODE[err.code] || 'error.server', 'err');
    res.redirect('/voices/' + Number(req.params.id) + '#ai');
  }
});

/* ---------- Sinab eshitish (bepul, matnning boshi) ---------- */
const PREVIEW_ERR = {
  VOICE_NOT_AVAILABLE: 'tts.err_voice', TEXT_REQUIRED: 'tts.err_text', PREVIEW_LIMIT: 'tts.err_preview_limit',
  TRY_DAILY_LIMIT: 'try.err_daily', PROVIDER_FAILED: 'tts.err_provider',
};
async function previewJson(req, res, voiceId, text) {
  try {
    const b = req.body || {};
    const r = await tts.preview({ voiceId, text, ip: req.ip, speed: b.speed, mood: b.mood, effect: b.effect });
    res.json({ url: '/preview/' + r.token, text: r.text, left: r.left });
  } catch (err) {
    if (!(err instanceof tts.TtsError)) throw err;
    res.status(err.status || 400).json({ error: res.locals.t(PREVIEW_ERR[err.code] || 'error.server') });
  }
}
router.post('/voices/:id/preview', verifyCsrf, (req, res) => previewJson(req, res, req.params.id, req.body.text));
router.get('/preview/:token', (req, res, next) => {
  const p = tts.getPreview(req.params.token);
  if (!p) return next();
  res.set({ 'Content-Type': p.mime, 'Cache-Control': 'no-store', 'Content-Disposition': 'inline' });
  res.send(p.buffer);
});
function ownJob(req) {
  const j = get(
    `SELECT j.*, v.title AS voice_title, v.category AS voice_category, v.legend_name FROM tts_jobs j
     JOIN voices v ON v.id = j.voice_id WHERE j.id = ?`,
    Number(req.params.id),
  );
  if (!j) return null;
  const isBuyer = j.user_id === req.user.id;
  const isAdmin = req.user.role === 'admin';
  // Merosxo'r faqat afsonaviy ovoz ishlarini ko'radi (tekshirish uchun)
  const isHeir = j.owner_id === req.user.id && j.voice_category === 'legend';
  if (!isBuyer && !isAdmin && !isHeir) return null;
  j.canReview = isAdmin || isHeir;
  return j;
}

router.get('/tts/:id', requireUser, (req, res, next) => {
  const job = ownJob(req);
  if (!job) return next();
  res.render('tts-result', { title: res.locals.t('tts.result_title'), job });
});

router.get('/tts/:id/audio', requireUser, async (req, res, next) => {
  const job = ownJob(req);
  if (!job || !job.result_path) return next();
  // Tekshiruvdagi audio faqat merosxo'r va adminga ochiq
  if (job.status !== 'done' && !(job.status === 'review' && job.canReview)) return next();
  const file = req.query.mix && job.mix_path ? job.mix_path : job.result_path;
  if (req.query.format === 'phone') {
    // Qo'ng'iroq markazlari uchun: 8 kHz, 16-bit, mono WAV
    try {
      const out = await require('../tts/formats').ensure(absPath(file), 'phone');
      if (!out) return next();
      return res.download(out, `golos-telefon-${job.id}.wav`);
    } catch (err) {
      console.error('Phone WAV:', err.message);
      return next(err);
    }
  }
  if (req.query.download) {
    return res.download(absPath(file), `golos-${job.mix_path && req.query.mix ? 'reklama' : 'ai'}-${job.id}${require('node:path').extname(file)}`);
  }
  res.sendFile(absPath(file));
});

// Afsonaviy ovoz natijasini tasdiqlash yoki rad etish (merosxo'r yoki admin)
router.post('/tts/:id/review', requireUser, verifyCsrf, (req, res, next) => {
  const job = ownJob(req);
  if (!job || !job.canReview) return next();
  const note = String(req.body.note || '').trim().slice(0, 500);
  const backTo = req.user.role === 'admin' && req.body.back === 'admin' ? '/admin/ai-review' : '/dashboard';
  try {
    if (req.body.action === 'approve') tts.approveReview(job.id, note);
    else if (req.body.action === 'reject') tts.rejectReview(job.id, note);
    else return next();
  } catch (err) {
    if (!(err instanceof tts.TtsError)) throw err;
    res.flash('flash.order_error', 'err');
    return res.redirect(backTo);
  }
  res.flash('flash.saved');
  res.redirect(backTo);
});

/* ---------- API kalitlar ---------- */

router.get('/api-keys', requireUser, (req, res) => {
  res.render('api-keys', {
    title: res.locals.t('keys.title'),
    keys: all('SELECT * FROM api_keys WHERE user_id = ? ORDER BY id DESC', req.user.id),
    newKey: null,
  });
});

router.post('/api-keys', requireUser, verifyCsrf, (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 60) || 'API';
  const active = get('SELECT COUNT(*) AS n FROM api_keys WHERE user_id = ? AND revoked = 0', req.user.id).n;
  if (active >= 10) {
    res.flash('keys.err_limit', 'err');
    return res.redirect('/api-keys');
  }
  const key = apikeys.create(req.user.id, name);
  res.render('api-keys', {
    title: res.locals.t('keys.title'),
    keys: all('SELECT * FROM api_keys WHERE user_id = ? ORDER BY id DESC', req.user.id),
    newKey: key,
  });
});

router.post('/api-keys/:id/revoke', requireUser, verifyCsrf, (req, res) => {
  run('UPDATE api_keys SET revoked = 1 WHERE id = ? AND user_id = ?', Number(req.params.id), req.user.id);
  res.flash('flash.saved');
  res.redirect('/api-keys');
});

router.get('/api-docs', (req, res) => {
  res.render('api-docs', {
    title: res.locals.t('docs.title'),
    base: config.siteUrl(req),
    maxChars: config.AI_MAX_CHARS,
    rate: config.API_RATE_PER_MIN,
    dialects: require('../dialect').DIALECTS,
    dialectLimit: config.DIALECT_API_PER_DAY,
  });
});

// API tavsifi (OpenAPI 3.0): Postman / Insomnia / Swagger'ga import qilish uchun
router.get('/api-docs/openapi.json', (req, res) => {
  res.set('Content-Disposition', 'attachment; filename="golos-uzbekistana-openapi.json"');
  res.json(require('../api-spec').openapi(config.siteUrl(req)));
});

module.exports = router;
module.exports.previewJson = previewJson;
