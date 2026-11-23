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
};

router.post('/voices/:id/tts', requireUser, verifyCsrf, async (req, res, next) => {
  try {
    const job = await tts.generate({ userId: req.user.id, voiceId: req.params.id, text: req.body.text, source: 'web' });
    res.redirect('/tts/' + job.id);
  } catch (err) {
    if (!(err instanceof tts.TtsError)) return next(err);
    res.flash(FLASH_BY_CODE[err.code] || 'error.server', 'err');
    res.redirect('/voices/' + Number(req.params.id) + '#ai');
  }
});

function ownJob(req) {
  const j = get(
    `SELECT j.*, v.title AS voice_title FROM tts_jobs j JOIN voices v ON v.id = j.voice_id WHERE j.id = ?`,
    Number(req.params.id),
  );
  if (!j) return null;
  if (j.user_id !== req.user.id && req.user.role !== 'admin') return null;
  return j;
}

router.get('/tts/:id', requireUser, (req, res, next) => {
  const job = ownJob(req);
  if (!job) return next();
  res.render('tts-result', { title: res.locals.t('tts.result_title'), job });
});

router.get('/tts/:id/audio', requireUser, (req, res, next) => {
  const job = ownJob(req);
  if (!job || job.status !== 'done') return next();
  if (req.query.download) {
    return res.download(absPath(job.result_path), `sonovox-ai-${job.id}${require('node:path').extname(job.result_path)}`);
  }
  res.sendFile(absPath(job.result_path));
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
    base: config.PUBLIC_URL || `${req.protocol}://${req.get('host')}`,
    maxChars: config.AI_MAX_CHARS,
    rate: config.API_RATE_PER_MIN,
  });
});

module.exports = router;
