const express = require('express');
const { get, all, run, tx, changeBalance } = require('../db');
const { requireAdmin, verifyCsrf } = require('../auth');
const { absPath } = require('../uploads');
const orders = require('../orders');

const router = express.Router();
router.use(requireAdmin);

function dollarsToCents(v) {
  const n = Number(String(v || '').replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
}

router.get('/', (req, res) => {
  res.render('admin/index', {
    appAdminUrl: require('../app-file').adminUrl(), appFile: require('../app-file').current(),
    title: res.locals.t('admin.title'),
    cc: {
      on: require('../callcenter').enabled(),
      keyed: Boolean(process.env.OPENAI_API_KEY),
      ...get("SELECT (SELECT COUNT(*) FROM call_tests WHERE created_at >= date('now')) AS tests, (SELECT COUNT(*) FROM call_agents) AS agents"),
    },
    stats: {
      users: get('SELECT COUNT(*) AS n FROM users').n,
      voices: get("SELECT COUNT(*) AS n FROM voices WHERE status = 'approved'").n,
      pending: get("SELECT COUNT(*) AS n FROM voices WHERE status = 'pending'").n,
      orders: get('SELECT COUNT(*) AS n FROM orders').n,
      revenue: get("SELECT COALESCE(SUM(platform_cents), 0) AS n FROM orders WHERE status = 'completed'").n
        + get("SELECT COALESCE(SUM(platform_cents), 0) AS n FROM tts_jobs WHERE status = 'done'").n,
      ttsJobs: get("SELECT COUNT(*) AS n FROM tts_jobs WHERE status = 'done'").n,
      ttsFailed: get("SELECT COUNT(*) AS n FROM tts_jobs WHERE status = 'failed'").n,
      // Oxirgi AI ovoz xatolari — sababini ko'rish uchun (masalan, ElevenLabs krediti tugagan yoki klon o'rni to'lgan)
      ttsErrors: all(`SELECT j.id, j.created_at, j.source, j.error, v.title FROM tts_jobs j JOIN voices v ON v.id = j.voice_id
                      WHERE j.status = 'failed' ORDER BY j.id DESC LIMIT 8`),
      ttsReview: get("SELECT COUNT(*) AS n FROM tts_jobs WHERE status = 'review'").n,
      leads: get("SELECT COUNT(*) AS n FROM heir_leads WHERE status = 'new'").n,
      legendEnabled: require('../config').LEGEND_ENABLED,
      lastBackup: (require('../backup').list()[0] || null),
      support: get("SELECT COUNT(*) AS n FROM support_requests WHERE status = 'new'").n,
      feedback: get("SELECT COUNT(*) AS n FROM feedback WHERE status = 'new'").n,
      chat: require('../assistant').todayStats(),
      chatOn: require('../assistant').enabled(),
      chatModel: require('../config').CHAT_MODEL,
      tgOn: Boolean(require('../config').TELEGRAM_BOT_TOKEN),
      tgAdmin: Boolean(require('../telegram').adminChat()),
      provider: require('../config').TTS_PROVIDER + (require('../tts/providers').fallbackProvider() ? ' + zaxira: ' + require('../tts/providers').fallbackProvider().name : ''),
      payouts: get("SELECT COUNT(*) AS n FROM payouts WHERE status = 'pending'").n,
      disputes: get("SELECT COUNT(*) AS n FROM orders WHERE status = 'disputed'").n,
      mailOn: require('../mail').enabled(),
      tfaOn: require('../admin-2fa').enabled(),
      offsitePw: Boolean(process.env.BACKUP_PASSWORD),
      offsiteAt: (get("SELECT value FROM settings WHERE key = 'offsite_backup_at'") || {}).value || null,
      aiPending: get("SELECT COUNT(*) AS n FROM voices WHERE ai_consent = 1 AND ai_approved = 0 AND is_minor = 0 AND status IN ('approved', 'hidden')").n,
      videos: get("SELECT COUNT(*) AS n FROM video_projects WHERE status = 'done'").n,
      videosActive: get("SELECT COUNT(*) AS n FROM video_projects WHERE status IN ('queued', 'rendering')").n,
    },
  });
});

/* ---------- Moderatsiya ---------- */

const VOICE_STATUSES = ['pending', 'ai', 'approved', 'rejected', 'hidden'];

router.get('/voices', (req, res) => {
  const status = VOICE_STATUSES.includes(req.query.status) ? req.query.status : 'pending';
  res.render('admin/voices', {
    title: res.locals.t('admin.moderation'),
    status,
    statuses: VOICE_STATUSES,
    voices: all(
      `SELECT v.*, u.name AS owner_name, u.email AS owner_email FROM voices v
       JOIN users u ON u.id = v.owner_id WHERE ${status === 'ai'
    ? "v.ai_consent = 1 AND v.ai_approved = 0 AND v.is_minor = 0 AND v.status IN ('approved', 'hidden')"
    : 'v.status = ?'} ORDER BY v.created_at ASC LIMIT 100`,
      ...(status === 'ai' ? [] : [status]),
    ).map((v) => ({
      ...v,
      docViews: get(`SELECT COUNT(*) AS n, MAX(d.created_at) AS last, (SELECT name FROM users WHERE id = (SELECT admin_id FROM doc_views WHERE voice_id = ? ORDER BY id DESC LIMIT 1)) AS who
        FROM doc_views d WHERE d.voice_id = ?`, v.id, v.id),
    })
    ),
  });
});

router.post('/voices/:id/approve', verifyCsrf, (req, res) => {
  const price = dollarsToCents(req.body.price);
  const aiPrice = req.body.ai_price === undefined ? null : dollarsToCents(req.body.ai_price);
  const cur = get('SELECT is_minor, requested_category FROM voices WHERE id = ?', Number(req.params.id)) || {};
  // Tur: afsonaviy — faqat merosxo'r arizasi; bola ovozi — faqat oddiy; qolganlari admin tanlaydi
  let famous;
  if (cur.requested_category === 'legend') famous = 'legend';
  else if (cur.is_minor) famous = 'regular';
  else famous = ['regular', 'famous', 'retro'].includes(req.body.category) ? req.body.category : (req.body.famous ? 'famous' : 'regular');
  if (Number.isFinite(price) && price > 0 && (aiPrice === null || (Number.isFinite(aiPrice) && aiPrice > 0))) {
    run(
      `UPDATE voices SET status = 'approved', category = ?, price_cents = ?, ai_price_cents = COALESCE(?, ai_price_cents),
       reject_reason = NULL WHERE id = ?`,
      famous, price, aiPrice, Number(req.params.id),
    );
    // AI klonlash: admin rozilik yozuvini eshitib, alohida belgilaydi
    if (req.body.ai_ok === '1') aiDecision(Number(req.params.id), true);
    // Afsonaviy ovoz: hujjatlar bilan admin tasdiqlagan — AI shu bilan ochiladi (har bir audio baribir alohida tekshiriladi)
    if (famous === 'legend') run('UPDATE voices SET ai_approved = 1 WHERE id = ? AND ai_consent = 1', Number(req.params.id));
    const v = get('SELECT id, title, owner_id FROM voices WHERE id = ?', Number(req.params.id));
    if (v) require('../telegram-tts').notifyUser(v.owner_id, 'n_voice_approved', { id: v.id, voice: v.title });
    res.flash('flash.saved');
  } else {
    res.flash('auth.err_required', 'err');
  }
  res.redirect('/admin/voices');
});

/** AI klonlashga ruxsat (true) yoki rad (false). Egasiga xabar boradi. */
function aiDecision(id, ok) {
  const v = get('SELECT id, title, owner_id, ai_consent, ai_approved, is_minor FROM voices WHERE id = ?', id);
  if (!v || !v.ai_consent || v.is_minor) return false;
  if (ok && v.ai_approved !== 1) {
    run('UPDATE voices SET ai_approved = 1 WHERE id = ?', v.id);
    require('../telegram-tts').notifyUser(v.owner_id, 'n_ai_approved', { id: v.id, voice: v.title });
  } else if (!ok) {
    run('UPDATE voices SET ai_approved = -1 WHERE id = ?', v.id);
    require('../tts/providers').removeClones(v).catch(() => {}); // AI nusxasi xizmatda ham qolmasin
    require('../telegram-tts').notifyUser(v.owner_id, 'n_ai_rejected', { id: v.id, voice: v.title });
  }
  return true;
}
// Android ilova havolasi (Expo yoki Google Play). Bo'sh — saytda tugma ko'rinmaydi
router.post('/app-url', verifyCsrf, (req, res) => {
  const url = String(req.body.url || '').trim().slice(0, 500);
  if (url && !/^https:\/\/[^\s"'<>]+$/i.test(url)) { res.flash('app.err_url', 'err'); return res.redirect('/admin'); }
  run("INSERT INTO settings (key, value) VALUES ('android_app_url', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", url);
  res.flash('flash.saved');
  res.redirect('/admin');
});

// AI qo'ng'iroq markazi sinovlarini yoqish/o'chirish (xarajat nazorati)
router.post('/callcenter', verifyCsrf, (req, res) => {
  run("INSERT INTO settings (key, value) VALUES ('callcenter_off', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", req.body.on === '1' ? '0' : '1');
  res.flash('flash.saved');
  res.redirect('/admin');
});

// Admin 2FA (Telegram kodi) ni yoqish/o'chirish
router.post('/2fa', verifyCsrf, (req, res) => {
  const tg = require('../telegram');
  const on = req.body.on === '1';
  if (on && !(tg.isEnabled() && tg.adminChat())) { res.flash('2fa.err_need_tg', 'err'); return res.redirect('/admin'); }
  require('../admin-2fa').setEnabled(on);
  res.flash('flash.saved');
  res.redirect('/admin');
});

router.post('/voices/:id/ai', verifyCsrf, (req, res) => {
  aiDecision(Number(req.params.id), req.body.ok === '1');
  res.flash('flash.saved');
  res.redirect('/admin/voices?status=' + (VOICE_STATUSES.includes(req.body.back) ? req.body.back : 'ai'));
});

router.post('/voices/:id/reject', verifyCsrf, (req, res) => {
  run(
    "UPDATE voices SET status = 'rejected', reject_reason = ?, rejected_at = datetime('now') WHERE id = ?",
    String(req.body.reason || '').trim().slice(0, 500) || null, Number(req.params.id),
  );
  const rv = get('SELECT id, title, owner_id, reject_reason FROM voices WHERE id = ?', Number(req.params.id));
  if (rv) require('../telegram-tts').notifyUser(rv.owner_id, 'n_voice_rejected', { voice: rv.title, reason: rv.reject_reason ? '\n«' + rv.reject_reason + '»' : '' });
  res.flash('flash.saved');
  res.redirect('/admin/voices');
});

// Rozilik yozuvi va hujjatlar faqat adminga ochiq
router.get('/voices/:id/consent', (req, res, next) => {
  const v = get('SELECT consent_path FROM voices WHERE id = ?', Number(req.params.id));
  if (!v) return next();
  res.sendFile(absPath(v.consent_path));
});

router.get('/voices/:id/doc', (req, res, next) => {
  const v = get('SELECT doc_path, doc2_path, doc3_path, doc4_path FROM voices WHERE id = ?', Number(req.params.id));
  const n = String(req.query.n || '1');
  const p = v && ({ 1: v.doc_path, 2: v.doc2_path, 3: v.doc3_path, 4: v.doc4_path })[n];
  if (!p) return next();
  const sd = require('../secure-docs');
  let buf;
  try { buf = sd.readFile(absPath(p)); } catch (e) { console.error('Hujjat ochilmadi:', e.message); return next(); }
  sd.logView(req.user.id, Number(req.params.id), n, req.ip);
  res.set({ 'Content-Type': sd.typeOf(p), 'Content-Disposition': 'inline', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.send(buf);
});

/* ---------- Afsonaviy ovozlar: AI natijalarini tekshirish ---------- */

router.get('/ai-review', (req, res) => {
  res.render('admin/ai-review', {
    title: res.locals.t('legend.review_title'),
    jobs: all(
      `SELECT j.*, v.title AS voice_title, v.legend_name, u.name AS buyer_name FROM tts_jobs j
       JOIN voices v ON v.id = j.voice_id JOIN users u ON u.id = j.user_id
       WHERE j.status = 'review' ORDER BY j.id`,
    ),
  });
});

/* ---------- Telegram'ni ulash (Chat ID ni qo'lda yozmasdan) ---------- */

router.post('/telegram/link', verifyCsrf, (req, res) => {
  const tg = require('../telegram');
  if (!tg.isEnabled()) { res.flash('tg.err_no_token', 'err'); return res.redirect('/admin'); }
  res.render('admin/tg-link', { title: res.locals.t('tg.link_title'), code: tg.createLinkCode(), bot: tg.botUsername() });
});

router.post('/telegram/unlink', verifyCsrf, (req, res) => {
  require('../telegram').unlink();
  res.flash('flash.saved');
  res.redirect('/admin');
});

/* ---------- Zaxira nusxalar ---------- */

router.get('/backups', (req, res) => {
  res.render('admin/backups', {
    title: res.locals.t('backup.title'),
    backups: require('../backup').list(),
    dir: require('../config').BACKUP_DIR,
    keep: require('../config').BACKUP_KEEP,
  });
});

router.post('/backups', verifyCsrf, (req, res) => {
  try {
    require('../backup').create(require('../db').db, 'manual');
    res.flash('backup.created');
  } catch (err) {
    console.error('backup', err);
    res.flash('backup.failed', 'err');
  }
  res.redirect('/admin/backups');
});

/* ---------- AI ovoz sinovi: ikki modelni solishtirish ---------- */

const COMPARE_MODELS = ['eleven_multilingual_v2', 'eleven_v3'];
function aiVoicesList() {
  return all("SELECT id, title FROM voices WHERE status = 'approved' AND ai_consent = 1 AND ai_enabled = 1 AND ai_approved = 1 AND is_minor = 0 AND category != 'legend' ORDER BY title");
}
router.get('/tts-test', (req, res) => {
  res.render('admin/tts-test', { title: res.locals.t('admin.tts_test'), voices: aiVoicesList(), results: null, form: {}, error: null, models: COMPARE_MODELS, active: require('../tts/providers').elevenModel() });
});
router.post('/tts-test', verifyCsrf, async (req, res) => {
  const config = require('../config');
  const providers = require('../tts/providers');
  const voice = require('../tts/service').aiVoice(req.body.voice_id);
  const text = String(req.body.text || '').trim().slice(0, 500);
  const form = { voice_id: Number(req.body.voice_id), text };
  const render = (results, error) => res.render('admin/tts-test', { title: res.locals.t('admin.tts_test'), voices: aiVoicesList(), results, form, error, models: COMPARE_MODELS, active: providers.elevenModel() });
  if (!voice || !text) return render(null, res.locals.t('auth.err_required'));
  if (config.TTS_PROVIDER !== 'elevenlabs') return render(null, 'TTS_PROVIDER=elevenlabs emas');
  const results = [];
  const active = providers.elevenModel();
  for (const model of COMPARE_MODELS) {
    try {
      const pv = providers.PROVIDERS.elevenlabs;
      const out = await pv.synthesize(voice, await providers.voiceIdFor(voice), require('../tts/normalize-uz').normalize(text), { model, mood: 'lively' });
      results.push({ model, src: `data:${out.mime};base64,${out.buffer.toString('base64')}`, current: model === active, choosable: true });
    } catch (err) {
      results.push({ model, error: String(err.message).slice(0, 300), choosable: true });
    }
  }
  // Zaxira xizmat (NeuronAI) ham — solishtirish uchun
  const fb = providers.fallbackProvider();
  if (fb) {
    try {
      const n = await providers.speakWithFallback(voice, require('../tts/normalize-uz').normalize(text), { mood: 'lively' });
      results.push({ model: fb.name + ' (zaxira)', src: `data:${n.mime};base64,${n.buffer.toString('base64')}` });
    } catch (err) {
      results.push({ model: fb.name + ' (zaxira)', error: String(err.message).slice(0, 300) });
    }
  }
  const sample = `/audio/${voice.id}`;
  render({ results, sample, similarity: config.ELEVENLABS_SIMILARITY, stability: config.ELEVENLABS_STABILITY }, null);
});

// Admin ElevenLabs modelini tanlaydi (Render'ga kirmasdan). Bo'sh — Render'dagi ELEVENLABS_MODEL
router.post('/tts-model', verifyCsrf, (req, res) => {
  const m = String(req.body.model || '');
  const providers = require('../tts/providers');
  if (providers.ELEVEN_MODELS.includes(m)) run("INSERT INTO settings (key, value) VALUES ('eleven_model', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", m);
  else run("DELETE FROM settings WHERE key = 'eleven_model'");
  require('../telegram').notifyAdmin(`🎧 ElevenLabs modeli o'zgartirildi: ${providers.elevenModel()} (${req.user.name})`);
  res.flash('flash.saved');
  res.redirect('/admin/tts-test');
});

/* ---------- Videolar ---------- */

router.get('/videos', (req, res) => {
  const video = require('../video/service');
  res.render('admin/videos', {
    title: res.locals.t('video.admin_title'),
    items: all(`SELECT p.*, u.name AS user_name, u.email AS user_email FROM video_projects p
                JOIN users u ON u.id = p.user_id ORDER BY p.id DESC LIMIT 300`),
    samples: video.samples(),
    vipRequests: all(`SELECT r.*, u.name, u.email, u.video_vip_max_s, u.video_vip_price FROM video_vip_requests r JOIN users u ON u.id = r.user_id
                      ORDER BY r.status = 'new' DESC, r.id DESC LIMIT 50`),
    vipPrice: require('../config').VIDEO_VIP_PRICE_PER_MIN,
    moods: video.MOODS,
    music: Object.fromEntries(video.MOODS.map((m) => [m, video.musicFiles(m).map((f) => require('node:path').basename(f))])),
  });
});

// Namuna video: "Video" sahifasida shu sifat uchun ko'rsatiladi
router.post('/videos/:id/sample', verifyCsrf, (req, res) => {
  const p = get("SELECT id, tier FROM video_projects WHERE id = ? AND status = 'done'", Number(req.params.id));
  if (p) require('../video/service').setSample(p.tier, p.id);
  res.flash('flash.saved');
  res.redirect('/admin/videos');
});

// Fon musiqasi: kayfiyat bo'yicha papkalarga yuklanadi (litsenziyasi toza musiqa!)
const musicUpload = require('multer')({
  storage: require('multer').diskStorage({
    destination(req, file, cb) {
      const video = require('../video/service');
      const mood = video.MOODS.includes(req.params.mood) ? req.params.mood : 'happy';
      const dir = require('node:path').join(video.MUSIC_DIR, mood);
      require('node:fs').mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename(req, file, cb) {
      const path = require('node:path');
      const ext = path.extname(file.originalname).toLowerCase();
      const base = path.basename(file.originalname, ext).replace(/[^\w.-]+/g, '_').slice(0, 60) || 'track';
      cb(null, `${base}_${Date.now().toString(36)}${ext}`);
    },
  }),
  limits: { fileSize: 20 * 1024 * 1024, files: 10 },
  fileFilter(req, file, cb) {
    const ok = require('../video/service').MUSIC_EXT.includes(require('node:path').extname(file.originalname).toLowerCase());
    cb(null, ok);
  },
});
router.post('/music/:mood', (req, res, next) => musicUpload.array('files', 10)(req, res, (err) => (err ? next(err) : next())), verifyCsrf, (req, res) => {
  res.flash(req.files && req.files.length ? 'flash.saved' : 'video.err_music', req.files && req.files.length ? 'ok' : 'err');
  res.redirect('/admin/videos#music');
});
router.post('/music/:mood/delete', verifyCsrf, (req, res) => {
  const video = require('../video/service');
  const path = require('node:path');
  if (video.MOODS.includes(req.params.mood)) {
    const name = path.basename(String(req.body.name || ''));
    if (name) require('node:fs').rmSync(path.join(video.MUSIC_DIR, req.params.mood, name), { force: true });
  }
  res.redirect('/admin/videos#music');
});

/* ---------- AI yordamchi orqali kelgan murojaatlar ---------- */

router.get('/support', (req, res) => {
  res.render('admin/support', {
    title: res.locals.t('chat.admin_title'),
    items: all("SELECT * FROM support_requests ORDER BY status = 'new' DESC, id DESC LIMIT 300"),
  });
});

router.post('/support/:id', verifyCsrf, (req, res) => {
  run("UPDATE support_requests SET status = ?, admin_note = ? WHERE id = ?",
    req.body.status === 'done' ? 'done' : 'new', String(req.body.admin_note || '').trim().slice(0, 1000) || null, Number(req.params.id));
  res.flash('flash.saved');
  res.redirect('/admin/support');
});

/* ---------- Merosxo'rlar arizalari ---------- */

const LEAD_STATUSES = ['new', 'contacted', 'agreed', 'rejected'];

router.get('/leads', (req, res) => {
  res.render('admin/leads', {
    title: res.locals.t('lead.admin_title'),
    statuses: LEAD_STATUSES,
    leads: all("SELECT * FROM heir_leads ORDER BY status = 'new' DESC, id DESC LIMIT 300"),
  });
});

router.post('/leads/:id', verifyCsrf, (req, res) => {
  if (LEAD_STATUSES.includes(req.body.status)) {
    run('UPDATE heir_leads SET status = ?, admin_note = ? WHERE id = ?',
      req.body.status, String(req.body.admin_note || '').trim().slice(0, 1000) || null, Number(req.params.id));
    res.flash('flash.saved');
  }
  res.redirect('/admin/leads');
});

/* ---------- Foydalanuvchilar ---------- */

router.get('/users', (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  const like = '%' + q + '%';
  res.render('admin/users', {
    title: res.locals.t('admin.users'),
    maxVoices: require('../config').MAX_VOICES_PER_USER,
    vipPrice: require('../config').VIDEO_VIP_PRICE_PER_MIN,
    q,
    users: all(
      `SELECT id, name, email, phone, role, balance_cents, is_blocked, created_at, voice_limit, video_vip_max_s, video_vip_price,
       (SELECT COUNT(*) FROM voices v WHERE v.owner_id = users.id AND v.status != 'rejected') AS voice_count FROM users
       WHERE name LIKE ? OR email LIKE ? OR COALESCE(phone, '') LIKE ? ORDER BY id DESC LIMIT 100`,
      like, like, like,
    ),
  });
});

router.post('/users/:id/topup', verifyCsrf, (req, res) => {
  const cents = dollarsToCents(req.body.amount);
  const user = get('SELECT id FROM users WHERE id = ?', Number(req.params.id));
  if (user && Number.isFinite(cents) && cents !== 0) {
    try {
      tx(() => changeBalance(user.id, cents, 'topup', `admin #${req.user.id}`));
      res.flash('flash.saved');
    } catch (err) {
      if (err.code !== 'INSUFFICIENT_FUNDS') throw err;
      res.flash('flash.insufficient', 'err');
    }
  } else {
    res.flash('auth.err_required', 'err');
  }
  res.redirect('/admin/users');
});

// Parolni tiklash havolasi (mijoz parolni unutganda; admin havolani unga o'zi yuboradi)
router.post('/users/:id/reset-link', verifyCsrf, (req, res, next) => {
  const u = get('SELECT id, name, email FROM users WHERE id = ?', Number(req.params.id));
  if (!u) return next();
  const pr = require('../password-reset');
  res.render('admin/reset-link', { title: res.locals.t('admin.reset_link'), u, link: pr.createLink(u.id, pr.baseUrl(req)) });
});

// VIP video: eng uzun video (daqiqa, 0 — o'chiq) va daqiqa narxi (bo'sh — standart)
router.post('/users/:id/video-vip', verifyCsrf, (req, res) => {
  const u = get('SELECT id, video_vip_max_s FROM users WHERE id = ?', Number(req.params.id));
  if (u) {
    const min = Number(req.body.minutes);
    const maxS = [2, 3, 5, 10].includes(min) ? min * 60 : 0;
    const price = dollarsToCents(req.body.price);
    run('UPDATE users SET video_vip_max_s = ?, video_vip_price = ? WHERE id = ?', maxS, Number.isFinite(price) && price > 0 ? price : null, u.id);
    if (maxS) {
      run("UPDATE video_vip_requests SET status = 'done' WHERE user_id = ? AND status = 'new'", u.id);
      if (maxS !== u.video_vip_max_s) require('../telegram-tts').notifyUser(u.id, 'n_video_vip', { min });
    }
    res.flash('flash.saved');
  }
  res.redirect(req.body.back === 'videos' ? '/admin/videos#vip' : '/admin/users' + (req.body.q ? '?q=' + encodeURIComponent(req.body.q) : ''));
});

// Foydalanuvchining ovozlar chegarasi (bo'sh yoki 0 — standart)
router.post('/users/:id/voice-limit', verifyCsrf, (req, res) => {
  const n = Math.round(Number(req.body.limit));
  run('UPDATE users SET voice_limit = ? WHERE id = ?', n > 0 && n <= 50 ? n : null, Number(req.params.id));
  res.flash('flash.saved');
  res.redirect('/admin/users' + (req.body.q ? '?q=' + encodeURIComponent(req.body.q) : ''));
});

router.post('/users/:id/block', verifyCsrf, (req, res) => {
  const id = Number(req.params.id);
  if (id !== req.user.id) {
    run('UPDATE users SET is_blocked = 1 - is_blocked WHERE id = ?', id);
    run('DELETE FROM sessions WHERE user_id = ?', id);
    res.flash('flash.saved');
  }
  res.redirect('/admin/users');
});

/* ---------- Buyurtmalar ---------- */

router.get('/orders', (req, res) => {
  res.render('admin/orders', {
    title: res.locals.t('admin.orders'),
    sharePct: require('../config').OWNER_SHARE_PERCENT,
    orders: all(
      `SELECT o.*, v.title AS voice_title, b.name AS buyer_name, w.name AS owner_name FROM orders o
       JOIN voices v ON v.id = o.voice_id JOIN users b ON b.id = o.buyer_id JOIN users w ON w.id = o.owner_id
       ORDER BY o.status = 'disputed' DESC, o.id DESC LIMIT 200`,
    ),
  });
});

// Nizoni hal qilish: mode = release (ijrochiga) | refund (to'liq mijozga) | partial (foiz)
router.post('/orders/:id/resolve', verifyCsrf, (req, res) => {
  const o = orders.load(req.params.id);
  const mode = req.body.mode;
  let pct = mode === 'refund' ? 100 : mode === 'release' ? 0 : Number(req.body.percent);
  if (!o || o.status !== 'disputed' || !Number.isFinite(pct) || pct < 0 || pct > 100) {
    res.flash('auth.err_required', 'err');
    return res.redirect('/admin/orders');
  }
  orders.resolveDispute(o, pct, String(req.body.note || '').trim().slice(0, 1000));
  res.flash('flash.resolved');
  res.redirect('/admin/orders');
});

/* ---------- Pul yechib olish so'rovlari ---------- */

/* ---------- Eski qoldiqlar: o'chirilgan hisoblar fayllari va ortiqcha AI nusxalar ---------- */
router.get('/tozalash', async (req, res) => {
  let clones = null;
  try { clones = (await require('../tts/providers').orphanClones()).length; } catch (e) { console.error('Klonlar ro\'yxati:', e.message); }
  res.render('admin/cleanup', { title: res.locals.t('clean.title'), left: require('../account-delete').leftovers(), clones });
});
router.post('/tozalash/files', verifyCsrf, (req, res) => {
  require('../account-delete').removeLeftovers();
  res.flash('clean.done');
  res.redirect('/admin/tozalash');
});
router.post('/tozalash/clones', verifyCsrf, async (req, res) => {
  try { await require('../tts/providers').removeOrphans(); res.flash('clean.done'); } catch (e) { console.error('Klonlar:', e.message); res.flash('clean.clones_err', 'err'); }
  res.redirect('/admin/tozalash');
});

router.get('/payouts', (req, res) => {
  res.render('admin/payouts', {
    title: res.locals.t('admin.payouts'),
    payouts: all(
      `SELECT p.*, u.name AS user_name, u.email AS user_email FROM payouts p
       JOIN users u ON u.id = p.user_id ORDER BY p.status = 'pending' DESC, p.id DESC LIMIT 200`,
    ),
  });
});

router.post('/payouts/:id/paid', verifyCsrf, (req, res) => {
  run("UPDATE payouts SET status = 'paid', processed_at = datetime('now') WHERE id = ? AND status = 'pending'", Number(req.params.id));
  { const p = get('SELECT user_id FROM payouts WHERE id = ?', Number(req.params.id)); if (p) require('../account-delete').payoutDetails(p.user_id); }
  res.flash('flash.saved');
  res.redirect('/admin/payouts');
});

router.post('/payouts/:id/reject', verifyCsrf, (req, res) => {
  const p = get("SELECT * FROM payouts WHERE id = ? AND status = 'pending'", Number(req.params.id));
  if (p) {
    tx(() => {
      run("UPDATE payouts SET status = 'rejected', processed_at = datetime('now') WHERE id = ?", p.id);
      changeBalance(p.user_id, p.amount_cents, 'payout_refund', `#${p.id}`);
    });
    res.flash('flash.saved');
  }
  res.redirect('/admin/payouts');
});

module.exports = router;
