/**
 * Ochiq API: mijozlarning botlari va agentlari uchun.
 * Hujjat: /api-docs sahifasida.
 */
const express = require('express');
const { get, all } = require('../db');
const { requireApiKey, apiError } = require('../apikeys');
const tts = require('../tts/service');
const { absPath } = require('../uploads');
const config = require('../config');
const dialects = require('../dialect');
const formats = require('../tts/formats');

const router = express.Router();
router.use(express.json({ limit: '100kb' }));
router.use(requireApiKey);

function usd(cents) {
  return Math.round(cents) / 100;
}

function baseUrl(req) {
  return config.siteUrl(req);
}

function jobJson(req, j) {
  return {
    id: j.id,
    status: j.status,
    voice_id: j.voice_id,
    characters: j.chars,
    cost_usd: usd(j.price_cents),
    speed: j.speed || 'normal',
    mood: j.mood || 'lively',
    effect: j.effect || null,
    audio_url: j.status === 'done' ? `${baseUrl(req)}/api/v1/tts/${j.id}/audio` : null,
    audio_url_wav: j.status === 'done' ? `${baseUrl(req)}/api/v1/tts/${j.id}/audio?format=wav` : null,
    audio_url_phone: j.status === 'done' ? `${baseUrl(req)}/api/v1/tts/${j.id}/audio?format=phone` : null,
    created_at: j.created_at,
  };
}

router.get('/me', (req, res) => {
  res.json({ id: req.apiUser.id, name: req.apiUser.name, balance_usd: usd(req.apiUser.balance_cents) });
});

router.get('/voices', (req, res) => {
  const where = ["v.status = 'approved'", 'v.ai_consent = 1', 'v.ai_enabled = 1', 'v.ai_approved = 1', 'v.is_minor = 0', "v.category != 'legend'", 'u.is_blocked = 0'];
  const params = [];
  if (['regular', 'famous', 'retro'].includes(req.query.category)) { where.push('v.category = ?'); params.push(req.query.category); }
  if (['male', 'female'].includes(req.query.gender)) { where.push('v.gender = ?'); params.push(req.query.gender); }
  if (['uz', 'ru'].includes(req.query.language)) { where.push("(v.language = ? OR v.language = 'uz_ru')"); params.push(req.query.language); }
  if (dialects.DIALECTS.includes(req.query.dialect) && req.query.dialect !== 'adabiy') {
    where.push("(',' || COALESCE(v.dialects, '') || ',') LIKE ?"); params.push(`%,${req.query.dialect},%`);
  }
  const rows = all(
    `SELECT v.id, v.title, v.description, v.gender, v.age_group, v.language, v.category, v.profession,
       v.ai_price_cents, v.is_minor, v.legend_name, v.dialects, u.name AS owner_name, u.display_name AS owner_display
     FROM voices v JOIN users u ON u.id = v.owner_id WHERE ${where.join(' AND ')} ORDER BY v.id LIMIT 500`,
    ...params,
  );
  res.json({
    voices: rows.map((v) => ({
      id: v.id,
      name: v.title,
      description: v.description,
      owner: require('../performer').label(v) || null,
      gender: v.gender,
      age_group: v.age_group,
      language: v.language,
      category: v.category,
      profession: v.profession,
      dialects: ['adabiy', ...dialects.parse(v.dialects).filter((d) => d !== 'adabiy')],
      price_per_1000_chars_usd: usd(v.ai_price_cents),
      sample_url: `${baseUrl(req)}/audio/${v.id}`,
    })),
  });
});

/**
 * "auto": AI ga ruxsat berilgan, filtrlarga mos ovozlardan birini tasodifiy tanlaydi.
 * Tasodifiy — daromad ovoz egalari orasida teng taqsimlanishi uchun.
 * Bot bir xil ovozni saqlamoqchi bo'lsa, javobdagi voice_id ni keyingi so'rovlarda ishlatadi.
 */
function pickAutoVoice(body) {
  const where = ["v.status = 'approved'", 'v.ai_consent = 1', 'v.ai_enabled = 1', 'v.ai_approved = 1', 'v.is_minor = 0', "v.category != 'legend'", 'u.is_blocked = 0'];
  const params = [];
  if (['male', 'female'].includes(body.gender)) { where.push('v.gender = ?'); params.push(body.gender); }
  if (['uz', 'ru'].includes(body.language)) { where.push("(v.language = ? OR v.language = 'uz_ru')"); params.push(body.language); }
  if (['young', 'adult', 'senior'].includes(body.age_group)) { where.push('v.age_group = ?'); params.push(body.age_group); }
  if (['regular', 'famous', 'retro'].includes(body.category)) { where.push('v.category = ?'); params.push(body.category); }
  if (body.dialect && body.dialect !== 'adabiy') { where.push("(',' || COALESCE(v.dialects, '') || ',') LIKE ?"); params.push(`%,${body.dialect},%`); }
  const row = get(
    `SELECT v.id FROM voices v JOIN users u ON u.id = v.owner_id WHERE ${where.join(' AND ')} ORDER BY RANDOM() LIMIT 1`,
    ...params,
  );
  return row ? row.id : null;
}

router.post('/tts', async (req, res) => {
  const body = req.body || {};
  const auto = body.voice_id === 'auto' || body.voice_id === undefined || body.voice_id === null;
  const numericId = Number(body.voice_id);
  if (typeof body.text !== 'string' || (!auto && !(Number.isInteger(numericId) && numericId > 0))) {
    return apiError(res, 400, 'BAD_REQUEST',
      'JSON body must contain "text" (string) and "voice_id" (number, or "auto" with optional gender/language/age_group/category)');
  }
  if (body.speed !== undefined && !['slow', 'normal', 'fast'].includes(body.speed)) {
    return apiError(res, 400, 'BAD_REQUEST', '"speed" must be one of: slow, normal, fast');
  }
  if (body.mood !== undefined && !['calm', 'normal', 'lively', 'comic'].includes(body.mood)) {
    return apiError(res, 400, 'BAD_REQUEST', '"mood" must be one of: calm, normal, lively, comic');
  }
  if (body.effect !== undefined && body.effect !== null && !['cartoon', 'giant', 'robot', 'radio'].includes(body.effect)) {
    return apiError(res, 400, 'BAD_REQUEST', '"effect" must be one of: cartoon, giant, robot, radio');
  }
  const dialect = body.dialect === undefined || body.dialect === null || body.dialect === '' ? null : String(body.dialect);
  if (dialect && !dialects.DIALECTS.includes(dialect)) {
    return apiError(res, 400, 'BAD_REQUEST', `"dialect" must be one of: ${dialects.DIALECTS.join(', ')}`);
  }
  const voiceId = auto ? pickAutoVoice(body) : numericId;
  if (!voiceId) return apiError(res, 404, 'NO_MATCHING_VOICE', 'No AI-enabled voice matches the given filters');
  // Sheva: ovoz egasi shu shevada gapira olishini belgilagan bo'lishi kerak («adabiy» — hamma uchun)
  if (dialect && dialect !== 'adabiy' && !auto) {
    const v = get('SELECT dialects FROM voices WHERE id = ?', voiceId);
    if (v && !dialects.parse(v.dialects).includes(dialect)) {
      return apiError(res, 400, 'DIALECT_NOT_SUPPORTED', `This voice is not marked for the "${dialect}" dialect. Use voice_id "auto" with "dialect", or GET /voices?dialect=${dialect}`);
    }
  }
  let text = body.text;
  if (dialect && text.trim()) {
    try {
      text = await dialects.convert({ text, dialect, userId: req.apiUser.id, limit: config.DIALECT_API_PER_DAY });
    } catch (err) {
      if (!(err instanceof dialects.DialectError)) throw err;
      const m = { DAY_LIMIT: `Daily dialect limit reached (${config.DIALECT_API_PER_DAY}/day)`, AI_FAILED: 'Dialect conversion failed, try again later' };
      return apiError(res, err.status || 400, 'DIALECT_' + err.code, m[err.code] || err.code);
    }
  }
  try {
    const job = await tts.generate({
      userId: req.apiUser.id, voiceId, text, source: 'api', apiKeyId: req.apiKeyId,
      speed: body.speed, mood: body.mood, effect: body.effect || undefined,
    });
    const balance = get('SELECT balance_cents FROM users WHERE id = ?', req.apiUser.id).balance_cents;
    const voice = get('SELECT title FROM voices WHERE id = ?', job.voice_id);
    const extra = dialect ? { dialect, text_used: text } : {};
    res.status(201).json({ ...jobJson(req, job), voice_name: voice.title, auto_selected: auto, ...extra, balance_usd: usd(balance) });
  } catch (err) {
    if (!(err instanceof tts.TtsError)) throw err;
    const messages = {
      VOICE_NOT_AVAILABLE: 'Voice not found or AI use is not allowed for it',
      TEXT_REQUIRED: 'Text is empty',
      TEXT_TOO_LONG: `Text is longer than ${config.AI_MAX_CHARS} characters`,
      INSUFFICIENT_FUNDS: 'Not enough balance',
      PROVIDER_FAILED: 'Voice generation failed, your balance was not charged. Try again later.',
    };
    apiError(res, err.status, err.code, messages[err.code] || err.code);
  }
});

router.get('/tts/:id', (req, res) => {
  const j = get('SELECT * FROM tts_jobs WHERE id = ? AND user_id = ?', Number(req.params.id), req.apiUser.id);
  if (!j) return apiError(res, 404, 'NOT_FOUND', 'Job not found');
  res.json(jobJson(req, j));
});

router.get('/tts/:id/audio', async (req, res) => {
  const j = get("SELECT * FROM tts_jobs WHERE id = ? AND user_id = ? AND status = 'done'", Number(req.params.id), req.apiUser.id);
  if (!j) return apiError(res, 404, 'NOT_FOUND', 'Audio not found');
  const format = String(req.query.format || 'mp3').toLowerCase();
  if (!['mp3', 'wav', 'phone'].includes(format)) return apiError(res, 400, 'BAD_REQUEST', '"format" must be mp3, wav or phone');
  const src = absPath(j.result_path);
  if (format === 'mp3') return res.sendFile(src);
  // wav: 44.1 kHz, 16-bit, mono; phone: 8 kHz, 16-bit, mono (IVR / Asterisk)
  try {
    const out = await formats.ensure(src, format);
    if (!out) return apiError(res, 404, 'NOT_FOUND', 'Audio not found');
    res.sendFile(out);
  } catch (err) {
    console.error('Audio conversion failed:', err.message);
    apiError(res, 500, 'CONVERT_FAILED', 'Could not convert audio, try format=mp3');
  }
});

router.use((req, res) => apiError(res, 404, 'NOT_FOUND', 'Unknown API endpoint'));

// eslint-disable-next-line no-unused-vars
router.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return apiError(res, 400, 'BAD_JSON', 'Request body is not valid JSON');
  console.error(err);
  apiError(res, 500, 'SERVER_ERROR', 'Internal server error');
});

module.exports = router;
