/**
 * Mobil ilova uchun JSON API: /api/m/v1/...
 *
 * Kirish: POST /auth/login yoki /auth/register -> { token }.
 * Keyingi so'rovlarda sarlavha: Authorization: Bearer <token>
 * Cookie ishlatilmaydi, shuning uchun CSRF tekshiruvi kerak emas.
 * Til: "Accept-Language" (uz | uz-cyrl | ru) — xato matnlari shu tilda qaytadi.
 * Xato javobi: { error: "KOD", message: "tushunarli matn" }
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');
const { get, all, run, tx, changeBalance } = require('../db');
const auth = require('../auth');
const config = require('../config');
const orders = require('../orders');
const tts = require('../tts/service');
const video = require('../video/service');
const ai = require('../video/ai');
const up = require('../uploads');
const i18n = require('../i18n');
const { listVoices, loadVisibleVoice } = require('./public');

const emailVerify = require('../email-verify');
const router = express.Router();
// Dublyaj tarjimasi ko'p qatorli bo'lishi mumkin — o'sha so'rovga kattaroq chegara
const jsonSmall = express.json({ limit: '200kb' });
const jsonBig = express.json({ limit: '3mb' });
router.use((req, res, next) => (/^\/dubs\/\d+$/.test(req.path) ? jsonBig : jsonSmall)(req, res, next));

const usd = (cents) => Math.round(cents) / 100;

/* ---------- Til va xatolar ---------- */

const LOCALES = ['uz', 'uz-cyrl', 'ru'];
router.use((req, res, next) => {
  const want = String(req.get('accept-language') || '').toLowerCase().split(',')[0].trim();
  req.locale = LOCALES.includes(want) ? want : want.startsWith('ru') ? 'ru' : 'uz';
  req.t = i18n.translatorFor ? i18n.translatorFor(req.locale) : res.locals.t;
  next();
});

function fail(res, status, code, msgKey, vars) {
  const t = res.req.t || ((k) => k);
  return res.status(status).json({ error: code, message: msgKey ? t(msgKey, vars) : code });
}

/* ---------- Sessiya (token) ---------- */

function newSession(userId) {
  const t = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + config.SESSION_DAYS * 864e5);
  run('INSERT INTO sessions (token, user_id, csrf, expires_at) VALUES (?, ?, ?, ?)',
    t, userId, crypto.randomBytes(16).toString('hex'), expires.toISOString());
  return t;
}

function tokenOf(req) {
  const h = String(req.get('authorization') || '');
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
}

// Har bir so'rovda foydalanuvchini aniqlaymiz (bo'lmasa — mehmon)
router.use((req, res, next) => {
  req.user = null;
  const t = tokenOf(req);
  if (t) {
    const s = get(
      `SELECT s.expires_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`, t,
    );
    if (s && new Date(s.expires_at) > new Date() && !s.is_blocked) {
      delete s.expires_at;
      delete s.password_hash;
      req.user = s;
    }
  }
  next();
});

function needUser(req, res, next) {
  if (!req.user) return fail(res, 401, 'AUTH_REQUIRED', 'm.err_auth');
  if (req.method !== 'GET' && !/^\/(me\/delete|auth\/)/.test(req.path) && emailVerify.blocks(req.user)) return fail(res, 403, 'EMAIL_UNVERIFIED', 'verify.need');
  next();
}

function userJson(u) {
  return {
    id: u.id, name: u.name, email: u.email, phone: u.phone || null,
    email_pending: emailVerify.pending(u),
    email_required: emailVerify.blocks(u),
    role: u.role, balance_cents: u.balance_cents, balance_usd: usd(u.balance_cents),
    display_name: u.display_name || null, public_name: require('../performer').label({ owner_name: u.name, owner_display: u.display_name }),
    avatar: u.avatar || null, avatar_url: require('../avatar').url(u, { png: true }),
  };
}

/* ---------- Kirish / ro'yxatdan o'tish ---------- */

router.post('/auth/register', async (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim().slice(0, 100);
  const email = String(b.email || '').trim().toLowerCase().slice(0, 200);
  const phone = String(b.phone || '').trim().slice(0, 30);
  const password = String(b.password || '');
  let err = null;
  if (!name || !email || !password) err = 'auth.err_required';
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) err = 'auth.err_email';
  else if (password.length < 8) err = 'auth.err_password_short';
  else if (b.password2 !== undefined && password !== String(b.password2)) err = 'auth.err_password_match';
  else if (!b.agree) err = 'auth.err_agree';
  else if (get('SELECT id FROM users WHERE email = ?', email)) err = 'auth.err_exists';
  else if (require('../rate-limit').tooMany('register_ip', req.ip)) return fail(res, 429, 'TOO_MANY', 'auth.err_too_many');
  if (err) return fail(res, 400, 'BAD_INPUT', err);
  const hash = await auth.hashPasswordAsync(password);
  if (get('SELECT id FROM users WHERE email = ?', email)) return fail(res, 400, 'BAD_INPUT', 'auth.err_exists');
  require('../rate-limit').hit('register_ip', req.ip);
  const r = run('INSERT INTO users (name, email, phone, password_hash) VALUES (?, ?, ?, ?)',
    name, email, phone || null, hash);
  if (b.ref) require('../referral').attach(Number(r.lastInsertRowid), String(b.ref).trim().toLowerCase());
  await emailVerify.start(Number(r.lastInsertRowid), req.t);
  const user = get('SELECT * FROM users WHERE id = ?', Number(r.lastInsertRowid));
  res.status(201).json({ token: newSession(user.id), user: userJson(user) });
});

// Pochtani tasdiqlash: { code }; qayta yuborish: { email } (manzil xato yozilgan bo'lsa tuzatib)
router.post('/auth/verify', needUser, (req, res) => {
  const err = emailVerify.pending(req.user) ? emailVerify.check(req.user.id, (req.body || {}).code) : null;
  if (err) return fail(res, 400, 'BAD_CODE', err);
  res.json({ user: userJson(get('SELECT * FROM users WHERE id = ?', req.user.id)) });
});
router.post('/auth/verify/resend', needUser, async (req, res) => {
  if (emailVerify.pending(req.user)) {
    const err = await emailVerify.changeEmail(req.user, (req.body || {}).email || req.user.email, req.t);
    if (err) return fail(res, 400, 'BAD_INPUT', err);
  }
  res.json({ user: userJson(get('SELECT * FROM users WHERE id = ?', req.user.id)) });
});

router.post('/auth/login', async (req, res) => {
  const email = String((req.body || {}).email || '').trim().toLowerCase().slice(0, 200);
  const password = String((req.body || {}).password || '').slice(0, 200);
  const { user, error } = await auth.verifyLogin(email, password, req.ip);
  if (error === 'auth.err_too_many') return fail(res, 429, 'TOO_MANY', error);
  if (error) return fail(res, 401, 'INVALID_LOGIN', 'auth.err_invalid');
  if (require('../admin-2fa').required(user)) return fail(res, 403, 'ADMIN_2FA', '2fa.err_app');
  res.json({ token: newSession(user.id), user: userJson(user) });
});

router.post('/auth/logout', (req, res) => {
  const t = tokenOf(req);
  if (t) run('DELETE FROM sessions WHERE token = ?', t);
  res.json({ ok: true });
});

const vt = require('../voice-title').title; // ovoz nomi ilova tilida
router.get('/me', needUser, (req, res) => res.json({ user: userJson(req.user) }));

/* ---------- Ilovadan ovoz qo'shish (faqat kattalarning o'z ovozi; bola, taniqli, afsonaviy — saytda, hujjat bilan) ---------- */
router.get('/voice-form', needUser, (req, res) => {
  const acc = require('./account');
  const date = new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
  const q = acc.voiceQuota(req.user.id);
  res.json({
    quota: { used: q.used, limit: q.limit, left: q.left },
    consent_text: req.t('consent.text', { name: req.user.name, date }),
    consent_text_ai: req.t('consent.text_ai', { name: req.user.name, date }),
    min_sample_sec: config.MIN_SAMPLE_SEC,
    sample_text: req.t('new.sample_text'),
    sample_tip: req.t('new.sample_tip'),
    combined_hint: req.t('new.combined_hint'),
    ai_label: req.t('new.ai_label'), ai_hint: req.t('new.ai_hint'),
    title_options: req.t('new.title_options'),
    display_name: req.user.display_name || require('../performer').label({ owner_name: req.user.name }),
    genders: ['male', 'female'], ages: ['young', 'adult', 'senior'], languages: ['uz', 'ru', 'uz_ru'], dialects: require('../dialect').DIALECTS,
  });
});

// multipart: sample (audio — boshida rozilik matni o'qilgan), title, gender, age_group, language, description, ai (1/0), display_name
router.post('/voices', needUser, up.handle([{ name: 'sample', maxCount: 1 }]), async (req, res, next) => {
  try {
    const b = req.body || {};
    req.body = { ...b, who: 'self', kind: b.kind === 'retro' ? 'retro' : 'regular' };
    const r = await require('./account').createVoice(req, req.t, ' (ilovadan)');
    if (r.error) {
      return fail(res, 400, 'BAD_INPUT', r.error, { n: config.MIN_SAMPLE_SEC, c: config.MIN_CONSENT_SEC, max: require('./account').voiceQuota(req.user.id).limit });
    }
    res.status(201).json({ voice_id: r.voiceId, published: r.published });
  } catch (err) { up.removeFiles(req); next(err); }
});

// Saytda ko'rinadigan ism: { display_name } (bo'sh — faqat ism)
router.post('/me/display-name', needUser, (req, res) => {
  const err = require('./account').setDisplayName(req.user, (req.body || {}).display_name);
  if (err) return fail(res, 400, 'BAD_INPUT', err);
  res.json({ user: userJson(get('SELECT * FROM users WHERE id = ?', req.user.id)) });
});

// Parolni o'zgartirish: { current, password } — boshqa qurilmalardagi seanslar yopiladi, shu seans qoladi
router.post('/me/password', needUser, async (req, res) => {
  const b = req.body || {};
  const err = await auth.changePassword(req.user, b.current, b.password, b.password2, tokenOf(req));
  if (err) return fail(res, err === 'auth.err_too_many' ? 429 : 400, 'BAD_INPUT', err);
  res.json({ ok: true });
});

// Profil rasmi: multipart "photo" (o'z surati) yoki JSON { preset: 1..8 } / { remove: true }
const avatarUpload = multer({
  storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => cb(null, /^image\/(jpeg|png|webp)$/.test(file.mimetype)),
});
router.post('/me/avatar', needUser, (req, res) => {
  avatarUpload.single('photo')(req, res, async (err) => {
    const av = require('../avatar');
    const body = req.body || {};
    try {
      if (body.remove === true || body.remove === '1' || body.remove === 'true') av.clear(req.user);
      else if (body.preset !== undefined && !req.file) {
        if (!av.setPreset(req.user, body.preset)) return fail(res, 400, 'BAD_INPUT', 'photo.err');
      } else if (!err && req.file && require('../file-sniff').bufferIs(req.file.buffer, 'image')) await av.setPhoto(req.user, req.file.buffer);
      else return fail(res, 400, 'BAD_IMAGE', 'photo.err');
    } catch (e) {
      console.error('Avatar (mobil):', e.message);
      return fail(res, 400, 'BAD_IMAGE', 'photo.err');
    }
    res.json({ user: userJson(get('SELECT * FROM users WHERE id = ?', req.user.id)) });
  });
});

/* ---------- Umumiy sozlamalar (ilova birinchi ochilganda) ---------- */

router.get('/config', (req, res) => {
  res.json({
    site: config.siteUrl(req),
    telegram_bot: config.TELEGRAM_BOT_USERNAME,
    owner_share_percent: config.OWNER_SHARE_PERCENT,
    delivery_days: config.DELIVERY_DAYS,
    review_days: config.REVIEW_DAYS,
    max_revisions: config.MAX_REVISIONS,
    max_order_hours: config.MAX_ORDER_HOURS,
    license_broadcast_mult: config.LICENSE_BROADCAST_MULT,
    packages: Object.entries(config.ORDER_PACKAGES).map(([key, p]) => ({ key, mult: p.mult, max_sec: p.maxSec })),
    ai_max_chars: config.AI_MAX_CHARS,
    ai_min_charge_cents: config.AI_MIN_CHARGE_CENTS,
    min_payout_cents: config.MIN_PAYOUT_CENTS,
    legend_enabled: config.LEGEND_ENABLED,
    uzs_rate: require('../som').rate(), // narxlar so'mda ko'rsatiladi (1 USD necha so'm)
    features: require('../features').features(), // bo'sh yoki tayyor bo'lmagan bo'limlar ilovada ham ko'rinmaydi
    online_topup: require('../payments').anyEnabled(req.user), // balansni onlayn to'ldirish shu odamga ochiqmi (Payme test rejimida — faqat admin)
    video: {
      prices: video.priceTable(),
      durations: video.DURATIONS,
      tiers: video.TIERS,
      aspects: video.ASPECTS,
      languages: video.LANGS,
      max_regen: config.VIDEO_MAX_REGEN,
      demo: { script: !ai.hasClaude(), media: !ai.hasFal() },
      // VIP (uzun video): shu foydalanuvchiga ochiq davomiyliklar va daqiqa narxi
      vip_durations: req.user ? video.vipDurations(req.user.id) : [],
      vip_price_per_min: req.user ? video.vipOf(req.user.id).pricePerMin : config.VIDEO_VIP_PRICE_PER_MIN,
      eta_per_sec: Object.fromEntries(video.TIERS.map((t) => [t, video.estimateSeconds(t, 60) / 60])),
    },
  });
});

/* ---------- Ovozlar ---------- */

function voiceJson(req, v) {
  return {
    id: v.id,
    title: vt(v.title, req.locale),
    description: v.description,
    gender: v.gender,
    age_group: v.age_group,
    language: v.language,
    category: v.category,
    profession: v.profession,
    // Bola va afsonaviy ovozlarda egasining ismi ko'rsatilmaydi
    owner_name: v.is_minor || v.category === 'legend' ? null : (require('../performer').label(v) || null),
    owner_id: v.is_minor || v.category === 'legend' ? null : v.owner_id,
    legend_name: v.legend_name || null,
    legend_years: v.legend_years || null,
    is_minor: Boolean(v.is_minor),
    price_per_hour_cents: v.price_cents,
    ai_on: Boolean(v.ai_on),
    ai_fun: v.ai_fun !== 0 && v.category !== 'legend', // kulgili ohang va effektlar ruxsati
    dialects: require('../dialect').parse(v.dialects),
    ai_price_per_1000_cents: v.ai_price_cents,
    video_rate_per_100_words_cents: video.liveRate(v),
    plays: v.plays,
    sample_url: `/api/m/v1/voices/${v.id}/sample`,
    rating: v.rating_count ? Math.round((v.rating_sum / v.rating_count) * 10) / 10 : null,
    rating_count: v.rating_count || 0,
  };
}

router.get('/voices', async (req, res) => {
  const q = req.query;
  const category = ['regular', 'famous', 'retro', 'legend'].includes(q.category) ? q.category : null;
  const filters = { gender: q.gender || '', age: q.age || '', language: q.language || '', q: String(q.q || '').trim(), dialect: require('../dialect').DIALECTS.includes(q.dialect) ? q.dialect : '' };
  const limit = Math.min(Number(q.limit) || 60, 200);
  // «Reklama uchun jarangdor ovoz» kabi tasvir — AI/so'z tahlili bilan (bo'sh natija qaytmaydi)
  const smart = filters.q ? await require('../voice-search').smartSearch((f) => listVoices({ ...f, category, limit }), filters, req.ip) : null;
  const rows = smart ? smart.voices : listVoices({ ...filters, category, limit });
  res.json({ voices: rows.slice(0, limit).map((v) => voiceJson(req, v)), smart: Boolean(smart && smart.ai) });
});

// AI ovoz: matnni diktor shevasiga o'girish { text, dialect } -> { text }
router.post('/voices/:id/dialect', needUser, async (req, res) => {
  const dl = require('../dialect');
  const b = req.body || {};
  const v = get("SELECT id, dialects FROM voices WHERE id = ? AND status = 'approved'", Number(req.params.id));
  if (!v || !dl.parse(v.dialects).includes(b.dialect)) return fail(res, 400, 'BAD_DIALECT', 'dialect.err_bad');
  try {
    res.json({ text: await dl.convert({ text: b.text, dialect: b.dialect, userId: req.user.id }) });
  } catch (err) {
    if (!(err instanceof dl.DialectError)) throw err;
    fail(res, err.status, err.code, { DAY_LIMIT: 'dialect.err_limit', TEXT_REQUIRED: 'tts.err_text', AI_FAILED: 'dialect.err_ai' }[err.code] || 'dialect.err_bad');
  }
});

router.get('/voices/:id', (req, res) => {
  const r = loadVisibleVoice(req);
  if (!r) return fail(res, 404, 'NOT_FOUND', 'error.not_found');
  const v = { ...r.v, ai_on: r.v.ai_consent === 1 && r.v.ai_enabled === 1 && r.v.ai_approved === 1 && !r.v.is_minor };
  res.json({
    voice: voiceJson(req, v),
    demos: require('../demos').list(v.id).map((d) => ({ id: d.id, kind: d.kind, title: d.title, seconds: d.seconds, url: `/api/m/v1/demos/${d.id}` })),
    reviews: require('../reviews').forVoice(v.id, 10).map((x) => ({ rating: x.rating, text: x.text, reply: x.reply, buyer_name: x.buyer_name, created_at: x.created_at })),
    is_owner: r.isOwner,
    can_order: r.isPublic && !r.isOwner && r.v.category !== 'legend',
    ai_available: r.isPublic && v.ai_on && r.v.category !== 'legend',
  });
});

// Qo'shimcha demo audiosi (ovoz ko'rinadigan bo'lsa)
router.get('/demos/:id', (req, res) => {
  const d = get('SELECT * FROM voice_demos WHERE id = ?', Number(req.params.id));
  if (!d) return fail(res, 404, 'NOT_FOUND', 'error.not_found');
  req.params.id = d.voice_id;
  if (!loadVisibleVoice(req)) return fail(res, 404, 'NOT_FOUND', 'error.not_found');
  res.set('Cache-Control', 'private, max-age=3600');
  res.sendFile(up.absPath(d.path));
});

router.get('/voices/:id/sample', async (req, res) => {
  const r = loadVisibleVoice(req);
  if (!r) return fail(res, 404, 'NOT_FOUND', 'error.not_found');
  const file = await require('../public-sample').pathFor(r.v);
  if (!file) return fail(res, 404, 'NOT_FOUND', 'error.not_found');
  // Eski ilovalar tinglashni alohida aytmaydi: shu so'rovning o'zi (bir odam uchun yarim soatda bir marta) sanaladi
  if (req.get('x-play') !== '0') require('../plays').count(r.v.id, req.ip);
  res.set('Cache-Control', 'private, max-age=3600');
  res.sendFile(up.absPath(file));
});

// Ilova: namuna rostdan ham ijro etila boshlaganda
router.post('/voices/:id/play', (req, res) => {
  const r = loadVisibleVoice(req);
  if (r) require('../plays').count(r.v.id, req.ip);
  res.json({ ok: true });
});

/* ---------- AI ovozlashtirish ---------- */

const TTS_ERR = {
  VOICE_NOT_AVAILABLE: 'tts.err_voice', TEXT_REQUIRED: 'tts.err_text', TEXT_TOO_LONG: 'tts.err_long',
  INSUFFICIENT_FUNDS: 'flash.insufficient', PROVIDER_FAILED: 'tts.err_provider', PURPOSE_REQUIRED: 'tts.err_purpose',
};

function ttsJson(j, locale) {
  return {
    id: j.id, status: j.status, voice_id: j.voice_id, voice_title: vt(j.voice_title, locale), text: j.text,
    chars: j.chars, price_cents: j.price_cents, created_at: j.created_at,
    audio_url: j.status === 'done' ? `/api/m/v1/tts/${j.id}/audio` : null,
  };
}

router.post('/voices/:id/tts', needUser, async (req, res, next) => {
  const v = get('SELECT category FROM voices WHERE id = ?', Number(req.params.id));
  // Afsonaviy ovozlar faqat saytda (maqsad va tekshiruv bilan)
  if (!v || v.category === 'legend') return fail(res, 404, 'VOICE_NOT_AVAILABLE', 'tts.err_voice');
  try {
    const b = req.body || {};
    const job = await tts.generate({ userId: req.user.id, voiceId: req.params.id, text: b.text, source: 'web', speed: b.speed, mood: b.mood, effect: b.effect });
    const row = get('SELECT j.*, v.title AS voice_title FROM tts_jobs j JOIN voices v ON v.id = j.voice_id WHERE j.id = ?', job.id);
    res.status(201).json({ job: ttsJson(row, req.locale) });
  } catch (err) {
    if (!(err instanceof tts.TtsError)) return next(err);
    fail(res, err.status, err.code, TTS_ERR[err.code] || 'error.server');
  }
});

router.get('/tts', needUser, (req, res) => {
  const rows = all(
    `SELECT j.*, v.title AS voice_title FROM tts_jobs j JOIN voices v ON v.id = j.voice_id
     WHERE j.user_id = ? ORDER BY j.id DESC LIMIT 50`, req.user.id,
  );
  res.json({ jobs: rows.map((j) => ttsJson(j, req.locale)) });
});

router.get('/tts/:id/audio', needUser, (req, res) => {
  const j = get('SELECT * FROM tts_jobs WHERE id = ?', Number(req.params.id));
  if (!j || j.user_id !== req.user.id || j.status !== 'done' || !j.result_path) return fail(res, 404, 'NOT_FOUND', 'error.not_found');
  res.sendFile(up.absPath(j.result_path));
});

// Sinab eshitish (bepul, matnning boshi). Javob: { url } — audio shu manzildan olinadi
async function mPreview(req, res, voiceId, text) {
  const map = { VOICE_NOT_AVAILABLE: 'tts.err_voice', TEXT_REQUIRED: 'tts.err_text', PREVIEW_LIMIT: 'tts.err_preview_limit', TRY_DAILY_LIMIT: 'try.err_daily', PROVIDER_FAILED: 'tts.err_provider' };
  try {
    const r = await tts.preview({ voiceId, text, ip: req.ip, speed: (req.body || {}).speed, mood: (req.body || {}).mood, effect: (req.body || {}).effect });
    res.json({ url: '/api/m/v1/preview/' + r.token, text: r.text, left: r.left });
  } catch (err) {
    if (!(err instanceof tts.TtsError)) throw err;
    fail(res, err.status || 400, err.code, map[err.code] || 'error.server');
  }
}
router.post('/voices/:id/preview', (req, res) => mPreview(req, res, req.params.id, (req.body || {}).text));
router.get('/preview/:token', (req, res) => {
  const p = tts.getPreview(req.params.token);
  if (!p) return fail(res, 404, 'NOT_FOUND', 'error.not_found');
  res.set({ 'Content-Type': p.mime, 'Cache-Control': 'no-store' });
  res.send(p.buffer);
});

/* ---------- Jonli buyurtmalar (escrow) ---------- */

const ORDER_ERR = {
  NOT_FOUND: 'error.not_found', OWN_VOICE: 'flash.order_error', BAD_INPUT: 'auth.err_required',
  MINOR_CONFIRM: 'voice.err_minor_confirm', INSUFFICIENT_FUNDS: 'flash.insufficient',
  BAD_STATE: 'flash.order_error', NO_REVISIONS: 'order.no_revisions',
};
function orderFail(res, err) {
  if (!(err instanceof orders.OrderError)) throw err;
  return fail(res, err.code === 'NOT_FOUND' ? 404 : err.code === 'INSUFFICIENT_FUNDS' ? 402 : 400, err.code, ORDER_ERR[err.code] || 'flash.order_error');
}

function orderJson(o, me, locale) {
  const isBuyer = o.buyer_id === me.id;
  return {
    id: o.id, role: isBuyer ? 'buyer' : 'owner', status: o.status,
    voice_id: o.voice_id, voice_title: vt(o.voice_title, locale), is_minor: Boolean(o.is_minor),
    buyer_name: isBuyer ? undefined : o.buyer_name,
    hours: o.hours, package: o.package || 'hourly', license: o.license || 'standard', video_id: o.video_id || null,
    price_cents: o.price_cents, owner_share_cents: isBuyer ? undefined : o.owner_share_cents,
    purpose: o.purpose, script: o.script, owner_note: o.owner_note, revision_note: o.revision_note,
    revisions_used: o.revisions_used, max_revisions: config.MAX_REVISIONS,
    dispute_reason: o.dispute_reason, resolution_note: o.resolution_note, refund_cents: o.refund_cents,
    due_at: o.due_at, delivered_at: o.delivered_at, review_until: o.review_until, created_at: o.created_at,
    overdue: orders.isOverdue(o),
    // Mijoz qabul qilguncha faqat tinglaydi; yuklab olish — qabul qilingandan keyin
    result_url: o.result_path && (!isBuyer || ['delivered', 'disputed', 'completed'].includes(o.status))
      ? `/api/m/v1/orders/${o.id}/result` : null,
    can: {
      accept: isBuyer && o.status === 'delivered',
      revision: isBuyer && o.status === 'delivered' && o.revisions_used < config.MAX_REVISIONS,
      dispute: isBuyer && o.status === 'delivered',
      cancel: o.status === 'pending' && (!isBuyer || orders.isOverdue(o)),
      deliver: !isBuyer && o.status === 'pending',
      review: isBuyer && require('../reviews').canReview(o, me.id),
    },
  };
}

router.post('/voices/:id/order', needUser, (req, res) => {
  const b = req.body || {};
  try {
    const id = orders.create({
      buyerId: req.user.id, voiceId: req.params.id, hours: b.hours, pkg: b.package, license: b.license, script: b.script, minorOk: Boolean(b.minor_ok),
      purpose: require('../dialect').DIALECTS.includes(b.dialect) ? `🗣 ${req.t('dialect.' + b.dialect)} — ${String(b.purpose || '')}`.slice(0, 300) : b.purpose,
    });
    res.status(201).json({ order_id: id });
  } catch (err) {
    orderFail(res, err);
  }
});

router.get('/orders', needUser, (req, res) => {
  orders.autoAccept();
  const uid = req.user.id;
  const mine = all(
    `SELECT o.*, v.title AS voice_title, v.is_minor FROM orders o JOIN voices v ON v.id = o.voice_id
     WHERE o.buyer_id = ? ORDER BY o.status = 'delivered' DESC, o.id DESC LIMIT 100`, uid,
  );
  const incoming = all(
    `SELECT o.*, v.title AS voice_title, v.is_minor, u.name AS buyer_name FROM orders o
     JOIN voices v ON v.id = o.voice_id JOIN users u ON u.id = o.buyer_id
     WHERE o.owner_id = ? ORDER BY o.status IN ('pending', 'disputed') DESC, o.id DESC LIMIT 100`, uid,
  );
  res.json({ mine: mine.map((o) => orderJson(o, req.user, req.locale)), incoming: incoming.map((o) => orderJson(o, req.user, req.locale)) });
});

function ownOrder(req, res, role) {
  const o = orders.load(req.params.id);
  const ok = o && (role === 'buyer' ? o.buyer_id === req.user.id : role === 'owner' ? o.owner_id === req.user.id
    : o.buyer_id === req.user.id || o.owner_id === req.user.id);
  if (!ok) { fail(res, 404, 'NOT_FOUND', 'error.not_found'); return null; }
  return o;
}

router.post('/orders/:id/accept', needUser, (req, res) => {
  const o = ownOrder(req, res, 'buyer'); if (!o) return;
  try { orders.complete(o); } catch (err) { return orderFail(res, err); }
  res.json({ ok: true });
});

// Hisobni o'chirish (Google Play talabi). Javob: { ok } yoki xato kodi
router.post('/me/delete', needUser, async (req, res) => {
  const b = req.body || {};
  const u = get('SELECT password_hash FROM users WHERE id = ?', req.user.id);
  if (!auth.checkPassword(String(b.password || ''), u.password_hash)) return fail(res, 400, 'BAD_PASSWORD', 'del.err_password');
  const delAcc = require('../account-delete');
  try {
    await delAcc.deleteAccount(req.user.id, { forfeitBalance: Boolean(b.forfeit) });
  } catch (err) {
    if (!(err instanceof delAcc.DeleteError)) throw err;
    return fail(res, 400, err.code, { ACTIVE_ORDERS: 'del.err_orders', BALANCE: 'del.err_balance', ADMIN: 'del.err_admin' }[err.code]);
  }
  res.json({ ok: true });
});

router.post('/orders/:id/review', needUser, (req, res) => {
  const o = ownOrder(req, res, 'buyer'); if (!o) return;
  const reviews = require('../reviews');
  try { reviews.add({ order: o, userId: req.user.id, rating: (req.body || {}).rating, text: (req.body || {}).text }); } catch (err) {
    if (!(err instanceof reviews.ReviewError)) throw err;
    return fail(res, 400, err.code, err.code === 'BAD_RATING' ? 'review.err_rating' : 'flash.order_error');
  }
  res.json({ ok: true });
});

router.post('/orders/:id/revision', needUser, (req, res) => {
  const o = ownOrder(req, res, 'buyer'); if (!o) return;
  const note = String((req.body || {}).note || '').trim().slice(0, 1000);
  if (!note) return fail(res, 400, 'BAD_INPUT', 'auth.err_required');
  try { orders.requestRevision(o, note); } catch (err) { return orderFail(res, err); }
  res.json({ ok: true });
});

router.post('/orders/:id/dispute', needUser, (req, res) => {
  const o = ownOrder(req, res, 'buyer'); if (!o) return;
  const reason = String((req.body || {}).reason || '').trim().slice(0, 2000);
  if (!reason) return fail(res, 400, 'BAD_INPUT', 'auth.err_required');
  try { orders.openDispute(o, reason); } catch (err) { return orderFail(res, err); }
  require('../telegram').notifyAdmin(`⚖️ Nizo ochildi (ilova): buyurtma #${o.id}\nSabab: ${reason}\n${config.PUBLIC_URL || ''}/admin/orders`);
  res.json({ ok: true });
});

router.post('/orders/:id/cancel', needUser, (req, res) => {
  const o = ownOrder(req, res, 'any'); if (!o) return;
  const allowed = o.status === 'pending' && (o.owner_id === req.user.id || orders.isOverdue(o));
  if (!allowed) return fail(res, 400, 'BAD_STATE', 'flash.order_error');
  try { orders.cancel(o, String((req.body || {}).note || '').trim().slice(0, 1000)); } catch (err) { return orderFail(res, err); }
  res.json({ ok: true });
});

// Ijrochi (yoki ota-ona) natijani yuklaydi: multipart, maydon nomi "result"
router.post('/orders/:id/deliver', needUser, up.handle([{ name: 'result', maxCount: 1 }]), (req, res) => {
  const file = up.fileOf(req, 'result');
  const o = orders.load(req.params.id);
  if (!o || o.owner_id !== req.user.id || o.status !== 'pending' || !file) {
    up.removeFiles(req);
    return fail(res, 400, 'BAD_INPUT', req.uploadError || 'flash.deliver_file');
  }
  try {
    orders.deliver(o, up.relPath(file), String((req.body || {}).note || '').trim().slice(0, 1000));
  } catch (err) {
    up.removeFiles(req);
    return orderFail(res, err);
  }
  res.json({ ok: true });
});

router.get('/orders/:id/result', needUser, (req, res) => {
  const o = ownOrder(req, res, 'any'); if (!o) return;
  if (!o.result_path) return fail(res, 404, 'NOT_FOUND', 'error.not_found');
  const isBuyer = o.buyer_id === req.user.id;
  if (isBuyer && !['delivered', 'disputed', 'completed'].includes(o.status)) return fail(res, 404, 'NOT_FOUND', 'error.not_found');
  res.set('Cache-Control', 'no-store');
  res.sendFile(up.absPath(o.result_path));
});

/* ---------- Video yaratish ---------- */

const VIDEO_ERR = {
  IDEA_REQUIRED: 'video.err_idea', SCRIPT_REQUIRED: 'video.err_script', INSUFFICIENT_FUNDS: 'video.err_funds',
  AI_FAILED: 'video.err_ai', REFUSED: 'video.err_refused', BAD_STATE: 'video.err_state',
  DRAFT_LIMIT: 'video.err_drafts', REGEN_LIMIT: 'video.err_regen', BAD_IMAGE: 'video.err_image',
};
function videoFail(res, err) {
  if (!(err instanceof video.VideoError)) throw err;
  return res.status(err.status || 400).json({
    error: err.code, message: res.req.t(VIDEO_ERR[err.code] || 'error.server'),
    reason: err.code === 'REFUSED' ? err.message : undefined, project_id: err.projectId,
  });
}

function projectJson(p, withDetails, locale) {
  const base = {
    id: p.id, title: p.title, status: p.status, tier: p.tier, aspect: p.aspect, duration_s: p.duration_s,
    language: p.language, own_script: Boolean(p.own_script), created_at: p.created_at, finished_at: p.finished_at,
    paid_cents: (p.script_cents || 0) + (p.render_cents || 0),
    video_url: p.status === 'done' ? `/api/m/v1/videos/${p.id}/file` : null,
  };
  if (!withDetails) return base;
  const q = video.quote(p);
  let progress = null;
  try { progress = p.progress ? JSON.parse(p.progress) : null; } catch { progress = null; }
  return {
    ...base,
    idea: p.idea, mood: p.mood, subtitles: Boolean(p.subtitles), music: Boolean(p.music),
    voice_id: p.live_voice_id ? null : p.voice_id, live_voice_id: p.live_voice_id || null,
    order_id: p.order_id || null, regen_left: Math.max(0, config.VIDEO_MAX_REGEN - p.regen_count),
    error: p.status === 'failed' ? (String(p.error || '').startsWith('refused') ? 'REFUSED' : String(p.error || '').startsWith('stopped') ? 'STOPPED' : 'FAILED') : null,
    stopping: Boolean(p.cancel_requested) && p.status === 'rendering',
    refund_cents: String(p.error || '').startsWith('stopped') ? (progress && progress.refund_cents !== undefined ? progress.refund_cents : p.render_cents) : null,
    refuse_reason: String(p.error || '').startsWith('refused: ') ? p.error.slice(9) : null,
    progress,
    wait: video.waitInfo(p),
    roles: video.rolesOf(p).map((r) => ({ name: r.name, gender: r.gender, age: r.age, voice_id: r.voice_id || null, effect: r.effect || null })),
    lipsync: Boolean(p.lipsync),
    lipsync_cents: config.VIDEO_LIPSYNC_CENTS,
    scenes: video.scenesOf(p).map((s) => ({
      narration: s.narration, visual: s.visual, speaker: s.speaker || '',
      image_url: s.image ? `/api/m/v1/videos/${p.id}/img/${s.image}` : null,
    })),
    quote: {
      base_cents: q.base, discount_cents: q.discount, voice_extra_cents: q.voiceExtra,
      live_cents: q.liveCents, words: q.words, package_cents: q.pkg, total_cents: q.total,
      voice_title: q.live ? vt(q.live.title, locale) : q.voice ? vt(q.voice.title, locale) : null,
      lipsync_scenes: q.lipScenes, lipsync_cents: q.lipCents,
    },
  };
}

function ownProject(req, res) {
  const p = get('SELECT * FROM video_projects WHERE id = ? AND user_id = ?', Number(req.params.id), req.user.id);
  if (!p) { fail(res, 404, 'NOT_FOUND', 'error.not_found'); return null; }
  return p;
}

// "Shu ovozda eshitish": 1-sahna matni tanlangan ovozda; tirik diktor — namunasi
router.post('/videos/:id/preview-voice', needUser, (req, res) => {
  const p = ownProject(req, res); if (!p) return;
  const v = String((req.body || {}).voice || '');
  const live = v.match(/^live:(\d+)$/);
  if (live) return res.json({ url: '/api/m/v1/voices/' + Number(live[1]) + '/sample', sample: true });
  return mPreview(req, res, v, video.scenesOf(p).map((s) => s.narration).find(Boolean) || '');
});

// Fayldan ssenariy matni (TXT, DOCX, PDF, PPTX): multipart, maydon "file"
const docUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });
router.post('/video/extract', needUser, (req, res, next) => {
  docUpload.single('file')(req, res, async (err) => {
    if (err) return fail(res, 400, 'BAD_FILE', err.code === 'LIMIT_FILE_SIZE' ? 'video.file_too_big' : 'video.file_bad');
    if (!req.file) return fail(res, 400, 'BAD_FILE', 'video.file_bad');
    try {
      const r = await require('../video/extract').extractScript(req.file.buffer, req.file.originalname);
      res.json({ text: r.text, scenes: r.scenes.length, truncated: r.truncated });
    } catch (e) {
      const map = { BAD_TYPE: 'video.file_bad_type', BAD_FILE: 'video.file_bad', NO_TEXT: 'video.file_no_text' };
      if (!map[e.code]) return next(e);
      fail(res, 400, e.code, map[e.code]);
    }
  });
});

// Video uchun ovozlar ro'yxati: AI ovozlar va tirik diktorlar (bolalar ovozi ham)
router.get('/video/voices', needUser, (req, res) => {
  res.json({
    ai: video.narratorVoices().map((v) => ({ id: v.id, title: vt(v.title, req.locale), gender: v.gender, age_group: v.age_group })),
    live: video.liveVoices(req.user.id).map((v) => ({
      id: v.id, title: vt(v.title, req.locale), gender: v.gender, is_minor: Boolean(v.is_minor), rate_per_100_words_cents: v.rate,
    })),
  });
});

router.get('/videos', needUser, (req, res) => {
  const rows = all('SELECT * FROM video_projects WHERE user_id = ? ORDER BY id DESC LIMIT 100', req.user.id);
  res.json({ videos: rows.map((p) => projectJson(p, false)) });
});

// Yangi loyiha: { mode: 'ai'|'own', idea, script, title, tier, aspect, duration, language, voice: 'auto'|''|id|'live:id', subtitles, music, agree }
router.post('/videos', needUser, async (req, res) => {
  const b = req.body || {};
  if (!b.agree) return fail(res, 400, 'AGREE_REQUIRED', 'video.err_agree');
  try {
    const id = await video.create({
      userId: req.user.id, mode: b.mode, idea: b.idea, script: b.script, title: b.title, tier: b.tier,
      aspect: b.aspect, duration: b.duration, language: b.language || req.locale,
      voiceId: b.voice === undefined || b.voice === null ? 'auto' : String(b.voice),
      subtitles: b.subtitles !== false, music: b.music !== false,
    });
    res.status(201).json({ video: projectJson(get('SELECT * FROM video_projects WHERE id = ?', id), true, req.locale) });
  } catch (err) {
    videoFail(res, err);
  }
});

router.get('/videos/:id', needUser, (req, res) => {
  const p = ownProject(req, res); if (!p) return;
  const order = p.order_id ? get('SELECT id, status, due_at, review_until FROM orders WHERE id = ?', p.order_id) : null;
  res.json({ video: projectJson(p, true, req.locale), order });
});

router.post('/videos/:id/regen', needUser, async (req, res) => {
  const p = ownProject(req, res); if (!p) return;
  try { await video.regenerate(p); } catch (err) { return videoFail(res, err); }
  res.json({ video: projectJson(get('SELECT * FROM video_projects WHERE id = ?', p.id), true, req.locale) });
});

// Tahrirlash: { scenes?: [{narration, visual, remove_image?}], tier?, voice?, subtitles?, music? }
router.patch('/videos/:id', needUser, (req, res) => {
  const p = ownProject(req, res); if (!p) return;
  const b = req.body || {};
  const edited = Array.isArray(b.scenes)
    ? b.scenes.slice(0, video.maxScenes(p)).map((s, i) => ({
      index: i, narration: s && s.narration, visual: s && s.visual, removeImage: Boolean(s && s.remove_image),
      speaker: s && s.speaker !== undefined ? String(s.speaker || '') : undefined,
    }))
    : null;
  try {
    video.saveScenes(p, edited, {
      tier: b.tier,
      voiceId: b.voice === undefined ? undefined : String(b.voice === null ? '' : b.voice),
      subtitles: b.subtitles === undefined ? undefined : Boolean(b.subtitles),
      music: b.music === undefined ? undefined : Boolean(b.music),
      roles: Array.isArray(b.roles) ? b.roles.map((r) => ({ name: r && r.name, voice_id: r && r.voice_id !== undefined ? String(r.voice_id || '') : undefined, effect: r && r.effect !== undefined ? String(r.effect || '') : undefined })) : undefined,
      lipsync: b.lipsync === undefined ? undefined : Boolean(b.lipsync),
    });
  } catch (err) {
    return videoFail(res, err);
  }
  res.json({ video: projectJson(get('SELECT * FROM video_projects WHERE id = ?', p.id), true, req.locale) });
});

// Sahnaga o'z rasmini yuklash (bepul, chegirma beradi): multipart, maydon "image"
const IMG_EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const imgUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => { const d = video.dirOf(req.project.id); fs.mkdirSync(d, { recursive: true }); cb(null, d); },
    filename: (req, file, cb) => cb(null, 'own_' + crypto.randomBytes(6).toString('hex') + IMG_EXT[file.mimetype]),
  }),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => cb(null, Boolean(IMG_EXT[file.mimetype])),
});
router.post('/videos/:id/scenes/:n/image', needUser, (req, res, next) => {
  const p = ownProject(req, res); if (!p) return;
  req.project = p;
  imgUpload.single('image')(req, res, (err) => {
    if (req.file) up.sniffFiles(req, () => 'image'); // imzosi rasm bo'lmasa — req.file olib tashlanadi, pastda BAD_IMAGE
    if (err && err.code !== 'LIMIT_FILE_SIZE') return next(err);
    const n = Number(req.params.n);
    const scenes = video.scenesOf(p);
    if (req.file && String((req.body || {}).consent) !== '1') {
      fs.rm(req.file.path, { force: true }, () => {});
      return fail(res, 400, 'PHOTO_CONSENT', 'video.err_photo_consent');
    }
    if (err || !req.file || !Number.isInteger(n) || n < 0 || n >= scenes.length) {
      if (req.file) fs.rm(req.file.path, { force: true }, () => {});
      return fail(res, 400, 'BAD_IMAGE', 'video.err_image');
    }
    run("UPDATE video_projects SET photo_consent_at = datetime('now') WHERE id = ?", p.id);
    const edited = scenes.map((s, i) => ({ index: i, narration: s.narration, visual: s.visual, image: i === n ? path.basename(req.file.path) : undefined }));
    try { video.saveScenes(p, edited); } catch (e) { fs.rm(req.file.path, { force: true }, () => {}); return videoFail(res, e); }
    res.json({ video: projectJson(get('SELECT * FROM video_projects WHERE id = ?', p.id), true, req.locale) });
  });
});

// Tasdiqlash: pul yechiladi va video tayyorlanadi (tirik diktor bo'lsa — avval buyurtma)
router.post('/videos/:id/confirm', needUser, (req, res) => {
  const p = ownProject(req, res); if (!p) return;
  try { video.startRender(p.id, req.user.id); } catch (err) { return videoFail(res, err); }
  res.json({ video: projectJson(get('SELECT * FROM video_projects WHERE id = ?', p.id), true, req.locale) });
});

router.get('/videos/:id/file', needUser, (req, res) => {
  const p = ownProject(req, res); if (!p) return;
  const file = path.join(video.dirOf(p.id), 'result.mp4');
  if (p.status !== 'done' || !fs.existsSync(file)) return fail(res, 404, 'NOT_FOUND', 'error.not_found');
  res.sendFile(file);
});

// «To'xtatish»: navbatda — pul to'liq qaytadi; tayyorlanayotgan — bajarilmagan qism puli qaytadi
router.post('/videos/:id/stop', needUser, (req, res) => {
  const p = ownProject(req, res); if (!p) return;
  const r = video.requestStop(p);
  if (!r) return fail(res, 409, 'BAD_STATE', 'video.err_state');
  res.json({ result: r, message: req.t(r === 'stopped' ? 'video.stopped_full' : 'video.stopping'), video: projectJson(get('SELECT * FROM video_projects WHERE id = ?', p.id), true, req.locale) });
});

// Tayyor videoni foydalanuvchining Telegram'iga yuborish
router.post('/videos/:id/telegram', needUser, async (req, res) => {
  const p = ownProject(req, res); if (!p) return;
  const r = await video.sendToTelegram(p, req.user.id);
  if (r === 'sent') return res.json({ ok: true, message: req.t('video.tg_sent') });
  fail(res, r === 'NOT_READY' ? 404 : r === 'TOO_OFTEN' ? 429 : 400, r, r === 'TG_NOT_LINKED' ? 'video.tg_not_linked' : 'video.tg_' + r.toLowerCase());
});

router.get('/videos/:id/img/:name', needUser, (req, res) => {
  const p = ownProject(req, res); if (!p) return;
  const name = path.basename(req.params.name);
  const file = path.join(video.dirOf(p.id), name);
  if (!video.isImageName(name) || !fs.existsSync(file)) return fail(res, 404, 'NOT_FOUND', 'error.not_found');
  res.sendFile(file);
});

/* ---------- Video dublyaji ---------- */
const dub = require('../dub/service');
const dubRoutes = require('./dub');

function dubJson(p, details) {
  const base = {
    id: p.id, title: p.title, status: p.status, src_lang: p.src_lang, dst_lang: p.dst_lang, duration_s: p.duration_s,
    lipsync: Boolean(p.lipsync), paid_cents: p.paid_cents, created_at: p.created_at, finished_at: p.finished_at,
    video_url: p.status === 'done' ? `/api/m/v1/dubs/${p.id}/file` : null,
  };
  if (!details) return base;
  let progress = null;
  try { progress = p.progress ? JSON.parse(p.progress) : null; } catch { progress = null; }
  const q = dub.quote(p);
  const err = String(p.error || '');
  return {
    ...base, progress, eta_s: dub.etaSeconds(p), stopping: Boolean(p.cancel_requested) && p.status === 'rendering',
    error: p.status === 'failed' ? (err.startsWith('stopped') ? 'STOPPED' : err.startsWith('NO_SPEECH') ? 'NO_SPEECH' : 'FAILED') : null,
    lip_failed: err === 'lipsync failed (refunded)',
    refund_cents: err.startsWith('stopped') ? (progress && progress.refund_cents !== undefined ? progress.refund_cents : p.paid_cents) : null,
    speakers: dub.speakersOf(p),
    segments: dub.segmentsOf(p).map((s) => ({ start: s.start, end: s.end, speaker: s.speaker, text: s.text, translation: s.translation })),
    quote: { total_cents: q.total, plain_cents: q.plain, lipsync_cents: q.withLip, minutes: q.minutes },
  };
}
function ownDub(req, res) {
  const p = get('SELECT * FROM dub_projects WHERE id = ? AND user_id = ?', Number(req.params.id), req.user.id);
  if (!p) { fail(res, 404, 'NOT_FOUND', 'error.not_found'); return null; }
  return p;
}
const dubFail = (res, err) => {
  if (!(err instanceof dub.DubError)) throw err;
  return fail(res, err.status || 400, err.code, dubRoutes.FLASH[err.code] || 'error.server');
};

// Ro'yxat va sozlamalar (narx, tillar, chegaralar)
router.get('/dubs', needUser, (req, res) => {
  res.json({
    config: {
      pairs: dub.PAIRS, price_per_min: config.DUB_PRICE_PER_MIN, lipsync_price_per_min: config.DUB_LIPSYNC_PRICE_PER_MIN,
      max_min: Math.round(dub.maxSeconds(req.user.id) / 60), max_mb: config.DUB_MAX_MB,
    },
    items: all('SELECT * FROM dub_projects WHERE user_id = ? ORDER BY id DESC LIMIT 50', req.user.id).map((p) => dubJson(p, false)),
  });
});

// Yangi: multipart, maydon "video"; src, dst, lipsync ('1'), rights ('1'), title
router.post('/dubs', needUser, dubRoutes.handleUpload, async (req, res) => {
  const b = req.body || {};
  const bad = (code, key) => { dubRoutes.drop(req); return fail(res, 400, code, key); };
  if (req.tooBig) return bad('TOO_BIG', 'dub.err_big');
  if (req.badFile || !req.file) return bad('BAD_VIDEO', 'dub.err_video');
  if (b.rights !== '1') return bad('RIGHTS', 'dub.err_rights');
  if (!require('../file-sniff').fileIs(req.file.path, 'video')) return bad('BAD_VIDEO', 'dub.err_video');
  try {
    const id = await dub.create({ userId: req.user.id, file: req.file, title: b.title, src: b.src, dst: b.dst, lipsync: b.lipsync === '1' });
    res.status(201).json({ dub: dubJson(get('SELECT * FROM dub_projects WHERE id = ?', id), true) });
  } catch (err) {
    dubRoutes.drop(req);
    return dubFail(res, err);
  }
});

router.get('/dubs/:id', needUser, (req, res) => {
  const p = ownDub(req, res); if (!p) return;
  res.json({ dub: dubJson(p, true) });
});

// Ko'rib chiqish: { translations: {index: text}, speakers: [{name, voice_id}], lipsync, title }
router.patch('/dubs/:id', needUser, (req, res) => {
  const p = ownDub(req, res); if (!p) return;
  const b = req.body || {};
  try {
    dub.saveReview(p, {
      translations: b.translations && typeof b.translations === 'object' ? b.translations : undefined,
      speakers: Array.isArray(b.speakers) ? b.speakers : undefined,
      lipsync: b.lipsync === undefined ? undefined : Boolean(b.lipsync),
      title: b.title,
    });
  } catch (err) { return dubFail(res, err); }
  res.json({ dub: dubJson(get('SELECT * FROM dub_projects WHERE id = ?', p.id), true) });
});

router.post('/dubs/:id/confirm', needUser, (req, res) => {
  const p = ownDub(req, res); if (!p) return;
  try { dub.startRender(p.id, req.user.id); } catch (err) { return dubFail(res, err); }
  res.json({ dub: dubJson(get('SELECT * FROM dub_projects WHERE id = ?', p.id), true) });
});

router.post('/dubs/:id/stop', needUser, (req, res) => {
  const p = ownDub(req, res); if (!p) return;
  const r = dub.requestStop(p);
  if (!r) return fail(res, 409, 'BAD_STATE', 'video.err_state');
  res.json({ result: r, dub: dubJson(get('SELECT * FROM dub_projects WHERE id = ?', p.id), true) });
});

// Gapiruvchining birinchi gapini tanlangan ovozda eshitish: { voice, speaker }
router.post('/dubs/:id/preview-voice', needUser, (req, res) => {
  const p = ownDub(req, res); if (!p) return;
  const b = req.body || {};
  const seg = dub.segmentsOf(p).find((s) => s.speaker === b.speaker && s.translation) || dub.segmentsOf(p)[0] || {};
  return mPreview(req, res, String(b.voice || ''), seg.translation || '');
});

router.get('/dubs/:id/file', needUser, (req, res) => {
  const p = ownDub(req, res); if (!p) return;
  const file = path.join(dub.dirOf(p.id), 'result.mp4');
  if (p.status !== 'done' || !fs.existsSync(file)) return fail(res, 404, 'NOT_FOUND', 'error.not_found');
  res.sendFile(file);
});

/* ---------- Kabinet: balans, tarix, pul yechish ---------- */

router.get('/dashboard', needUser, (req, res) => {
  const uid = req.user.id;
  res.json({
    user: userJson(req.user),
    my_voices: all('SELECT id, title, status, category, is_minor, plays, price_cents, ai_enabled, ai_consent, video_rate_cents FROM voices WHERE owner_id = ? ORDER BY id DESC', uid)
      .map((v) => ({ ...v, is_minor: Boolean(v.is_minor), ai_enabled: Boolean(v.ai_enabled), ai_consent: Boolean(v.ai_consent) })),
    history: all('SELECT id, type, amount_cents, note, created_at FROM transactions WHERE user_id = ? ORDER BY id DESC LIMIT 50', uid),
    payouts: all('SELECT id, amount_cents, method, status, created_at FROM payouts WHERE user_id = ? ORDER BY id DESC LIMIT 20', uid),
  });
});

router.post('/payouts', needUser, (req, res) => {
  const b = req.body || {};
  const som = require('../som');
  let cents = b.amount_uzs ? som.toCents(b.amount_uzs) : Math.round(Number(String(b.amount_usd || '').replace(',', '.')) * 100);
  if (cents > req.user.balance_cents && cents - req.user.balance_cents <= 1) cents = req.user.balance_cents;
  const uzs = som.rate() ? som.value(cents) : null;
  const method = String(b.method || '').trim().slice(0, 200);
  if (!Number.isFinite(cents) || cents < config.MIN_PAYOUT_CENTS || !method) return fail(res, 400, 'BAD_INPUT', 'flash.payout_invalid');
  try {
    tx(() => {
      const r = run('INSERT INTO payouts (user_id, amount_cents, amount_uzs, method) VALUES (?, ?, ?, ?)', req.user.id, cents, uzs, method);
      changeBalance(req.user.id, -cents, 'payout', `#${r.lastInsertRowid}`);
    });
  } catch (err) {
    if (err.code === 'INSUFFICIENT_FUNDS') return fail(res, 402, 'INSUFFICIENT_FUNDS', 'flash.payout_invalid');
    throw err;
  }
  require('../telegram').notifyAdmin(`💳 Pul yechish so'rovi (ilova): ${req.user.name} — ${uzs ? som.group(uzs) + " so'm (" + (cents / 100).toFixed(2) + ' USD)' : (cents / 100).toFixed(2) + ' USD'}\n${config.PUBLIC_URL || ''}/admin/payouts`);
  res.status(201).json({ ok: true });
});

/* ---------- Shikoyat (Google Play talabi: AI va foydalanuvchi kontenti ustidan ilova ichida) ---------- */
router.post('/report', (req, res) => {
  const b = req.body || {};
  const r = require('./feedback').submit({
    user: req.user, ip: req.ip, kind: 'complaint', text: b.text, contact: b.contact, page: 'ilova: ' + String(b.target || '').replace(/[^\w:/ -]/g, '').slice(0, 80),
  });
  if (r.error) return fail(res, r.error === 'fb.err_limit' ? 429 : 400, 'BAD_INPUT', r.error);
  res.status(201).json({ ok: true });
});

/* ---------- AI yordamchi ---------- */

router.post('/assistant', async (req, res, next) => {
  const assistant = require('../assistant');
  const b = req.body || {};
  try {
    const out = await assistant.chat({
      history: Array.isArray(b.history) ? b.history.slice(-20) : [],
      message: b.message,
      ctx: { user: req.user, ip: req.ip, page: 'mobile-app', locale: req.locale },
    });
    if (out.demo) return res.json({ reply: req.t('chat.demo', { bot: config.TELEGRAM_BOT_USERNAME }), demo: true });
    res.json({ reply: out.reply || req.t('chat.no_answer'), admin: Boolean(out.adminContacted) });
  } catch (err) {
    if (!(err instanceof assistant.ChatError)) return next(err);
    const key = { LIMIT: 'chat.err_limit', DAILY_LIMIT: 'chat.err_daily', TOO_LONG: 'chat.err_long', EMPTY: 'tts.err_text', AI_FAILED: 'chat.err_ai' }[err.code];
    fail(res, err.status, err.code, key || 'error.server');
  }
});

/* ---------- Xatolar ---------- */

router.use((req, res) => fail(res, 404, 'NOT_FOUND', 'error.not_found'));
// eslint-disable-next-line no-unused-vars
router.use((err, req, res, next) => {
  console.error('mobile api:', err);
  if (err.type === 'entity.parse.failed') return fail(res, 400, 'BAD_JSON', 'error.server');
  fail(res, 500, 'SERVER_ERROR', 'error.server');
});

module.exports = router;
