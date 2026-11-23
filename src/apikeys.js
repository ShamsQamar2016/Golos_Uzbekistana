const crypto = require('node:crypto');
const { get, run } = require('./db');
const config = require('./config');

function hash(key) {
  return crypto.createHash('sha256').update(key).digest('hex');
}

/** Yangi kalit yaratadi. Kalitning o'zi faqat shu yerda bir marta qaytariladi. */
function create(userId, name) {
  const key = 'gu_' + crypto.randomBytes(24).toString('base64url');
  run(
    'INSERT INTO api_keys (user_id, name, prefix, key_hash) VALUES (?, ?, ?, ?)',
    userId, name, key.slice(0, 10), hash(key),
  );
  return key;
}

// Oddiy cheklov: har bir kalit uchun daqiqasiga N ta so'rov
const hits = new Map();
function rateLimited(keyId) {
  const now = Date.now();
  const list = (hits.get(keyId) || []).filter((t) => now - t < 60000);
  list.push(now);
  hits.set(keyId, list);
  return list.length > config.API_RATE_PER_MIN;
}

function apiError(res, status, code, message) {
  return res.status(status).json({ error: { code, message } });
}

/** Authorization: Bearer gu_... sarlavhasini tekshiradi va req.apiUser ni o'rnatadi. */
function requireApiKey(req, res, next) {
  const m = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') || '');
  const key = m ? m[1] : req.get('x-api-key');
  if (!key) return apiError(res, 401, 'UNAUTHORIZED', 'Missing API key. Send header: Authorization: Bearer <key>');
  const row = get(
    `SELECT k.id AS key_id, u.id, u.name, u.email, u.balance_cents, u.is_blocked FROM api_keys k
     JOIN users u ON u.id = k.user_id WHERE k.key_hash = ? AND k.revoked = 0`,
    hash(key),
  );
  if (!row || row.is_blocked) return apiError(res, 401, 'UNAUTHORIZED', 'Invalid or revoked API key');
  if (rateLimited(row.key_id)) return apiError(res, 429, 'RATE_LIMITED', `Max ${config.API_RATE_PER_MIN} requests per minute`);
  run("UPDATE api_keys SET last_used_at = datetime('now') WHERE id = ?", row.key_id);
  req.apiKeyId = row.key_id;
  req.apiUser = row;
  next();
}

module.exports = { create, requireApiKey, apiError };
