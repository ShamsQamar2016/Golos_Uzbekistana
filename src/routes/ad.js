/** AI audio reklama sahifasi: /reklama */
const express = require('express');
const { requireUser, verifyCsrf } = require('../auth');
const ad = require('../audio-ad');
const tts = require('../tts/service');
const config = require('../config');

const router = express.Router();

router.get('/reklama', (req, res) => {
  res.render('ad', {
    title: res.locals.t('ad.title'),
    description: res.locals.t('ad.intro'),
    voices: ad.aiVoices(),
    musicMoods: ad.musicMoods(),
    durations: ad.DURATIONS,
    aiMinCents: config.AI_MIN_CHARGE_CENTS,
  });
});

// 1-qadam: reklama matni (JSON; sahifa skripti chaqiradi)
router.post('/reklama/script', requireUser, verifyCsrf, async (req, res) => {
  const t = res.locals.t;
  const b = req.body || {};
  try {
    const r = await ad.writeAd({ userId: req.user.id, brief: b.brief, seconds: b.seconds, language: b.language });
    if (!r.allowed) return res.status(400).json({ error: r.reason || t('video.err_refused') });
    res.json({ text: r.text, title: r.title, mood: r.mood, voices: r.voices.map((v) => v.id), music: r.musicMoods });
  } catch (err) {
    if (!(err instanceof ad.AdError)) throw err;
    const key = { BRIEF_REQUIRED: 'ad.err_brief', LIMIT: 'ad.err_limit', AI_FAILED: 'video.err_ai' }[err.code] || 'error.server';
    res.status(400).json({ error: t(key) });
  }
});

// 2-qadam: tayyorlash (pul yechiladi)
const ERR = { VOICE_NOT_AVAILABLE: 'tts.err_voice', TEXT_REQUIRED: 'tts.err_text', TEXT_TOO_LONG: 'tts.err_long', INSUFFICIENT_FUNDS: 'flash.insufficient', PROVIDER_FAILED: 'tts.err_provider' };
router.post('/reklama', requireUser, verifyCsrf, async (req, res) => {
  const b = req.body;
  try {
    const id = await ad.make({ userId: req.user.id, voiceId: b.voice_id, text: b.text, music: b.music, speed: b.speed, mood: b.mood });
    res.redirect('/tts/' + id);
  } catch (err) {
    if (!(err instanceof tts.TtsError)) throw err;
    res.flash(ERR[err.code] || 'error.server', 'err');
    res.redirect('/reklama');
  }
});

module.exports = router;
