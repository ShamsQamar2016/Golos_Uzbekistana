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

const router = express.Router();
router.use(express.json({ limit: '100kb' }));
router.use(requireApiKey);

function usd(cents) {
  return Math.round(cents) / 100;
}

function baseUrl(req) {
  return config.PUBLIC_URL || `${req.protocol}://${req.get('host')}`;
}

function jobJson(req, j) {
  return {
    id: j.id,
    status: j.status,
    voice_id: j.voice_id,
    characters: j.chars,
    cost_usd: usd(j.price_cents),
    audio_url: j.status === 'done' ? `${baseUrl(req)}/api/v1/tts/${j.id}/audio` : null,
    created_at: j.created_at,
  };
}

router.get('/me', (req, res) => {
  res.json({ id: req.apiUser.id, name: req.apiUser.name, balance_usd: usd(req.apiUser.balance_cents) });
});

router.get('/voices', (req, res) => {
  const where = ["v.status = 'approved'", 'v.ai_consent = 1', 'v.ai_enabled = 1', 'v.is_minor = 0', 'u.is_blocked = 0'];
  const params = [];
  if (['regular', 'famous'].includes(req.query.category)) { where.push('v.category = ?'); params.push(req.query.category); }
  if (['male', 'female'].includes(req.query.gender)) { where.push('v.gender = ?'); params.push(req.query.gender); }
  if (['uz', 'ru'].includes(req.query.language)) { where.push("(v.language = ? OR v.language = 'uz_ru')"); params.push(req.query.language); }
  const rows = all(
    `SELECT v.id, v.title, v.description, v.gender, v.age_group, v.language, v.category, v.profession,
       v.ai_price_cents, u.name AS owner_name
     FROM voices v JOIN users u ON u.id = v.owner_id WHERE ${where.join(' AND ')} ORDER BY v.id LIMIT 500`,
    ...params,
  );
  res.json({
    voices: rows.map((v) => ({
      id: v.id,
      name: v.title,
      description: v.description,
      owner: v.owner_name,
      gender: v.gender,
      age_group: v.age_group,
      language: v.language,
      category: v.category,
      profession: v.profession,
      price_per_1000_chars_usd: usd(v.ai_price_cents),
      sample_url: `${baseUrl(req)}/audio/${v.id}`,
    })),
  });
});

router.post('/tts', async (req, res) => {
  const body = req.body || {};
  if (!body.voice_id || typeof body.text !== 'string') {
    return apiError(res, 400, 'BAD_REQUEST', 'JSON body must contain "voice_id" (number) and "text" (string)');
  }
  try {
    const job = await tts.generate({
      userId: req.apiUser.id, voiceId: body.voice_id, text: body.text, source: 'api', apiKeyId: req.apiKeyId,
    });
    const balance = get('SELECT balance_cents FROM users WHERE id = ?', req.apiUser.id).balance_cents;
    res.status(201).json({ ...jobJson(req, job), balance_usd: usd(balance) });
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

router.get('/tts/:id/audio', (req, res) => {
  const j = get("SELECT * FROM tts_jobs WHERE id = ? AND user_id = ? AND status = 'done'", Number(req.params.id), req.apiUser.id);
  if (!j) return apiError(res, 404, 'NOT_FOUND', 'Audio not found');
  res.sendFile(absPath(j.result_path));
});

router.use((req, res) => apiError(res, 404, 'NOT_FOUND', 'Unknown API endpoint'));

// eslint-disable-next-line no-unused-vars
router.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return apiError(res, 400, 'BAD_JSON', 'Request body is not valid JSON');
  console.error(err);
  apiError(res, 500, 'SERVER_ERROR', 'Internal server error');
});

module.exports = router;
