const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { get, all, run, tx, changeBalance } = require('../db');
const config = require('../config');
const providers = require('./providers');

const TTS_DIR = path.join(config.UPLOAD_DIR, 'tts');
fs.mkdirSync(TTS_DIR, { recursive: true });

class TtsError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

function priceFor(voice, chars) {
  return Math.max(config.AI_MIN_CHARGE_CENTS, Math.ceil((chars * voice.ai_price_cents) / 1000));
}

/** Ovoz AI orqali ishlatilishi mumkinmi (tasdiqlangan, egasi rozi, egasi bloklanmagan). */
function aiVoice(voiceId) {
  return get(
    `SELECT v.* FROM voices v JOIN users u ON u.id = v.owner_id
     WHERE v.id = ? AND v.status = 'approved' AND v.ai_consent = 1 AND v.ai_enabled = 1 AND v.ai_approved = 1 AND v.is_minor = 0 AND u.is_blocked = 0`,
    Number(voiceId),
  );
}

/** Tezlik / ohang: faqat ma'lum qiymatlar. Ohang ko'rsatilmasa — «jonli» (ovoz egasining tabiiy ovoziga eng yaqin) */
function voiceOpts(speed, mood, effect) {
  return {
    speed: ['slow', 'fast'].includes(speed) ? speed : 'normal',
    mood: ['calm', 'normal', 'lively', 'comic'].includes(mood) ? mood : 'lively',
    effect: providers.EFFECTS[effect] ? effect : null,
  };
}

function normalizeText(text) {
  return String(text || '').replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').trim();
}

/**
 * Matnni ovozga aylantiradi:
 *  1) pulni oldindan ushlab qoladi (yetmasa — xato)
 *  2) AI xizmatini chaqiradi
 *  3) muvaffaqiyatli bo'lsa egasiga ulush o'tadi, xato bo'lsa pul to'liq qaytadi
 */
const same = new Map(); // bir xil so'rov (tugma ikki marta bosilgan) — bitta ish, bitta to'lov
function generate(args) {
  if (args.source === 'api') return generateNow(args); // dasturlar ataylab bir xil matn yuborishi mumkin
  const fun = (get('SELECT ai_fun FROM voices WHERE id = ?', args.voiceId) || {}).ai_fun;
  const key = [args.userId, args.voiceId, fun, args.speed || '', args.mood || '', args.effect || '', args.purpose || '', normalizeText(args.text)].join('\u0001');
  if (same.has(key)) return same.get(key);
  const job = generateNow(args);
  same.set(key, job);
  const drop = () => { if (same.get(key) === job) same.delete(key); };
  job.then(() => setTimeout(drop, 5000).unref(), drop);
  return job;
}

/** Server o'chib qolganda yarim yo'lda qolgan ishlar: pul to'liq qaytadi (server ishga tushganda chaqiriladi) */
function resume() {
  let n = 0;
  for (const j of all("SELECT id, user_id, price_cents FROM tts_jobs WHERE status = 'processing'")) {
    tx(() => {
      if (!run("UPDATE tts_jobs SET status = 'failed', error = 'server restarted' WHERE id = ? AND status = 'processing'", j.id).changes) return;
      if (j.price_cents > 0) changeBalance(j.user_id, j.price_cents, 'tts_refund', `AI #${j.id}`);
      n++;
    });
  }
  if (n) console.log(`AI ovoz: ${n} ta uzilgan ishning puli qaytarildi`);
  return n;
}

async function generateNow({ userId, voiceId, text, source, apiKeyId = null, purpose = null, speed, mood, effect }) {
  const vo = voiceOpts(speed, mood, effect);
  const voice = aiVoice(voiceId);
  if (!voice) throw new TtsError('VOICE_NOT_AVAILABLE', 404);
  // Afsonaviy ovozlar: faqat saytda, maqsad ko'rsatilgan holda, har bir natija tekshiruvdan o'tadi
  const legend = voice.category === 'legend';
  if (legend && (source !== 'web' || !config.LEGEND_ENABLED)) throw new TtsError('VOICE_NOT_AVAILABLE', 404);
  if (legend && !String(purpose || '').trim()) throw new TtsError('PURPOSE_REQUIRED');
  const clean = normalizeText(text);
  if (!clean) throw new TtsError('TEXT_REQUIRED');
  if (clean.length > config.AI_MAX_CHARS) throw new TtsError('TEXT_TOO_LONG');

  // Egasi o'z ovozini ishlatsa ham to'laydi, lekin 70% ulush o'ziga qaytadi (amalda faqat 30% to'laydi)
  const price = priceFor(voice, clean.length);
  const ownerShare = Math.floor((price * config.OWNER_SHARE_PERCENT) / 100);
  const provider = providers.current();

  const jobId = tx(() => {
    const r = run(
      `INSERT INTO tts_jobs (user_id, voice_id, owner_id, api_key_id, source, text, chars, price_cents,
        owner_share_cents, platform_cents, provider, purpose, speed, mood, effect)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      userId, voice.id, voice.owner_id, apiKeyId, source, clean, clean.length, price,
      ownerShare, price - ownerShare, provider.name, purpose ? String(purpose).trim().slice(0, 300) : null, vo.speed, vo.mood,
      providers.funAllowed(voice) && !legend ? vo.effect : null,
    );
    const id = Number(r.lastInsertRowid);
    if (price > 0) {
      try {
        changeBalance(userId, -price, 'tts', `AI #${id} — ${voice.title}`);
      } catch (err) {
        if (err.code === 'INSUFFICIENT_FUNDS') throw new TtsError('INSUFFICIENT_FUNDS', 402);
        throw err;
      }
    }
    return id;
  });

  try {
    const out = await providers.speak(voice, clean, legend ? { ...vo, mood: vo.mood === 'comic' ? 'lively' : vo.mood, effect: null } : vo);
    const file = crypto.randomBytes(16).toString('hex') + out.ext;
    fs.writeFileSync(path.join(TTS_DIR, file), out.buffer);
    tx(() => {
      if (legend) {
        // Pul ushlab turiladi: merosxo'r yoki admin tasdiqlagach egasiga o'tadi
        run("UPDATE tts_jobs SET status = 'review', result_path = ? WHERE id = ?", path.join('tts', file), jobId);
        require('../telegram').notifyAdmin(`🏛️ Afsonaviy ovoz: AI #${jobId} tekshiruv kutmoqda\n${config.PUBLIC_URL || ''}/admin/ai-review`);
        require('../telegram-tts').notifyUser(voice.owner_id, 'n_legend_review', { voice: voice.title });
      } else {
        run("UPDATE tts_jobs SET status = 'done', result_path = ? WHERE id = ?", path.join('tts', file), jobId);
        if (out.provider) run('UPDATE tts_jobs SET provider = ? WHERE id = ?', out.provider, jobId); // zaxira xizmat ishlagan
        if (ownerShare > 0) changeBalance(voice.owner_id, ownerShare, 'tts_earning', `AI #${jobId}`);
      }
    });
  } catch (err) {
    console.error(`TTS job #${jobId} failed:`, err.message);
    tx(() => {
      run("UPDATE tts_jobs SET status = 'failed', error = ? WHERE id = ?", String(err.message).slice(0, 500), jobId);
      if (price > 0) changeBalance(userId, price, 'tts_refund', `AI #${jobId}`);
    });
    throw new TtsError('PROVIDER_FAILED', 502);
  }
  return get('SELECT * FROM tts_jobs WHERE id = ?', jobId);
}

/** Afsonaviy ovoz natijasini tasdiqlash: mijozga ochiladi, merosxo'rga ulush o'tadi. */
function approveReview(jobId, note) {
  tx(() => {
    const j = get("SELECT * FROM tts_jobs WHERE id = ? AND status = 'review'", Number(jobId));
    if (!j) throw new TtsError('BAD_STATE');
    run("UPDATE tts_jobs SET status = 'done', review_note = ?, reviewed_at = datetime('now') WHERE id = ?", note || null, j.id);
    if (j.owner_share_cents > 0) changeBalance(j.owner_id, j.owner_share_cents, 'tts_earning', `AI #${j.id}`);
  });
}

/** Rad etish: mijozga pul to'liq qaytadi, audio o'chiriladi. */
function rejectReview(jobId, note) {
  let file = null;
  tx(() => {
    const j = get("SELECT * FROM tts_jobs WHERE id = ? AND status = 'review'", Number(jobId));
    if (!j) throw new TtsError('BAD_STATE');
    file = j.result_path;
    run("UPDATE tts_jobs SET status = 'rejected', result_path = NULL, review_note = ?, reviewed_at = datetime('now') WHERE id = ?", note || null, j.id);
    if (j.price_cents > 0) changeBalance(j.user_id, j.price_cents, 'tts_refund', `AI #${j.id}`);
  });
  if (file) fs.rm(path.join(config.UPLOAD_DIR, file), { force: true }, () => {});
}

/**
 * Bepul sinov: ro'yxatdan o'tmasdan qisqa matnni ovozlashtirish.
 * Pul yechilmaydi va egasiga ulush tushmaydi (bu — reklama); natija saqlanmaydi.
 */
async function freeTry({ voiceId, text, ip }) {
  const voice = aiVoice(voiceId);
  if (!voice || voice.category === 'legend') throw new TtsError('VOICE_NOT_AVAILABLE', 404);
  const clean = normalizeText(text);
  if (!clean) throw new TtsError('TEXT_REQUIRED');
  if (clean.length > config.FREE_TRY_CHARS) throw new TtsError('TEXT_TOO_LONG');
  const ipHash = crypto.createHash('sha256').update('gu-try:' + String(ip || '')).digest('hex').slice(0, 32);
  const mine = get("SELECT COUNT(*) AS n FROM free_tries WHERE ip_hash = ? AND kind != 'preview' AND created_at > datetime('now', '-1 day')", ipHash).n;
  if (mine >= config.FREE_TRY_PER_IP_DAY) throw new TtsError('TRY_LIMIT', 429);
  const total = get("SELECT COUNT(*) AS n FROM free_tries WHERE kind != 'preview' AND created_at > datetime('now', '-1 day')").n;
  if (total >= config.FREE_TRY_DAILY_TOTAL) throw new TtsError('TRY_DAILY_LIMIT', 429);
  const row = run('INSERT INTO free_tries (ip_hash, voice_id, chars) VALUES (?, ?, ?)', ipHash, voice.id, clean.length);
  try {
    const out = await providers.speak(voice, clean);
    return { ...out, left: Math.max(0, config.FREE_TRY_PER_IP_DAY - mine - 1) };
  } catch (err) {
    console.error('Free try failed:', err.message);
    // Xato bo'lsa — urinish hisobga olinmaydi
    run('DELETE FROM free_tries WHERE id = ?', Number(row.lastInsertRowid));
    throw new TtsError('PROVIDER_FAILED', 502);
  }
}

/** Matnning boshi: to'liq gaplar, PREVIEW_CHARS gacha (gap bo'linmasin). */
function previewText(text) {
  const clean = normalizeText(text);
  const max = config.PREVIEW_CHARS;
  if (clean.length <= max) return clean;
  const sentences = clean.match(/[^.!?…]+[.!?…]+["»”]?\s*/g) || [];
  let out = '';
  for (const s of sentences) { if ((out + s).length > max) break; out += s; }
  return (out.trim() || clean.slice(0, max).replace(/\s+\S*$/, '')).trim();
}

// Tayyor sinov audiolari: bir martalik havola orqali 10 daqiqa eshitiladi, diskka yozilmaydi
const previews = new Map();
function keepPreview(out) {
  const now = Date.now();
  for (const [k, v] of previews) if (v.exp < now) previews.delete(k);
  const token = crypto.randomBytes(16).toString('hex');
  previews.set(token, { ...out, exp: now + 10 * 60 * 1000 });
  return token;
}
function getPreview(token) {
  const p = previews.get(String(token));
  return p && p.exp > Date.now() ? p : null;
}

/**
 * "Sinab eshitish": matnning boshini bepul o'qiydi (kuniga cheklangan). Natija saqlanmaydi.
 * Qaytaradi: { token, text } — audio getPreview(token) orqali olinadi.
 */
async function preview({ voiceId, text, ip, speed, mood, effect }) {
  const voice = aiVoice(voiceId);
  if (!voice || voice.category === 'legend') throw new TtsError('VOICE_NOT_AVAILABLE', 404);
  const part = previewText(text);
  if (!part) throw new TtsError('TEXT_REQUIRED');
  const ipHash = crypto.createHash('sha256').update('gu-try:' + String(ip || '')).digest('hex').slice(0, 32);
  const mine = get("SELECT COUNT(*) AS n FROM free_tries WHERE ip_hash = ? AND kind = 'preview' AND created_at > datetime('now', '-1 day')", ipHash).n;
  if (mine >= config.PREVIEW_PER_DAY) throw new TtsError('PREVIEW_LIMIT', 429);
  const total = get("SELECT COUNT(*) AS n FROM free_tries WHERE kind = 'preview' AND created_at > datetime('now', '-1 day')").n;
  if (total >= config.PREVIEW_DAILY_TOTAL) throw new TtsError('TRY_DAILY_LIMIT', 429);
  const r = run("INSERT INTO free_tries (ip_hash, voice_id, chars, kind) VALUES (?, ?, ?, 'preview')", ipHash, voice.id, part.length);
  try {
    const out = await providers.speak(voice, part, voiceOpts(speed, mood, effect));
    return { token: keepPreview(out), text: part, left: Math.max(0, config.PREVIEW_PER_DAY - mine - 1) };
  } catch (err) {
    console.error('Preview failed:', err.message);
    run('DELETE FROM free_tries WHERE id = ?', Number(r.lastInsertRowid));
    throw new TtsError('PROVIDER_FAILED', 502);
  }
}

module.exports = { resume, voiceOpts, preview, getPreview, previewText, freeTry, generate, priceFor, aiVoice, approveReview, rejectReview, TtsError };
