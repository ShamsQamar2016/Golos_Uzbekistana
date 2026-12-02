/** Video yaratish sahifalari: g'oya/ssenariy -> sahnalarni tahrirlash -> tayyorlash -> natija. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');
const { all } = require('../db');
const { requireUser, verifyCsrf } = require('../auth');
const config = require('../config');
const video = require('../video/service');
const ai = require('../video/ai');

const router = express.Router();

const FLASH_BY_CODE = {
  IDEA_REQUIRED: 'video.err_idea',
  SCRIPT_REQUIRED: 'video.err_script',
  INSUFFICIENT_FUNDS: 'video.err_funds',
  AI_FAILED: 'video.err_ai',
  REFUSED: 'video.err_refused',
  BAD_STATE: 'video.err_state',
  BAD_IMAGE: 'video.err_image',
  DRAFT_LIMIT: 'video.err_drafts',
  REGEN_LIMIT: 'video.err_regen',
};

// Bitta sahifa: g'oya + tayyor namunalar + sifat paketlari + "Video yaratish"
router.get('/video', (req, res) => {
  const tpl = req.query.tpl;
  res.render('video-home', {
    title: res.locals.t('video.title'),
    prices: video.priceTable(),
    durations: video.DURATIONS,
    vipDurations: req.user ? video.vipDurations(req.user.id) : [],
    vip: req.user ? video.vipOf(req.user.id) : null,
    vipAll: video.VIP_DURATIONS,
    vipPrice: config.VIDEO_VIP_PRICE_PER_MIN,
    eta: Object.fromEntries(video.TIERS.map((t) => [t, video.estimateSeconds(t, 60) / 60])), // soniya / video soniyasi
    scenesFor: video.SCENES_FOR,
    voices: video.narratorVoices(),
    liveVoices: video.liveVoices(req.user && req.user.id),
    samples: video.samples(),
    form: { mode: req.query.mode === 'own' ? 'own' : 'ai', tier: video.TIERS.includes(req.query.tier) ? req.query.tier : 'standard', tpl },
    demo: { claude: !ai.hasClaude(), fal: !ai.hasFal() },
    projects: req.user ? all('SELECT * FROM video_projects WHERE user_id = ? ORDER BY id DESC LIMIT 50', req.user.id) : [],
  });
});
// Fayldan ssenariy matni (TXT, DOCX, PDF, PPTX) — sahifa skripti chaqiradi, JSON qaytaradi
const docUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });
const EXTRACT_ERR = { BAD_TYPE: 'video.file_bad_type', BAD_FILE: 'video.file_bad', NO_TEXT: 'video.file_no_text' };
router.post('/video/extract', (req, res, next) => {
  docUpload.single('file')(req, res, async (err) => {
    const t = res.locals.t;
    if (err) return res.status(400).json({ error: t(err.code === 'LIMIT_FILE_SIZE' ? 'video.file_too_big' : 'video.file_bad') });
    if (!req.user) return res.status(401).json({ error: t('login_needed_short') });
    // CSRF: sahifa skripti tokenni sarlavhada yuboradi
    const sent = Buffer.from(String(req.get('x-csrf-token') || ''));
    const want = Buffer.from(String(req.csrf || ''));
    if (!sent.length || sent.length !== want.length || !crypto.timingSafeEqual(sent, want)) return res.status(403).json({ error: t('error.csrf') });
    if (!req.file) return res.status(400).json({ error: t('video.file_bad') });
    try {
      const { extractScript } = require('../video/extract');
      const r = await extractScript(req.file.buffer, req.file.originalname);
      res.json({ text: r.text, scenes: r.scenes.length, truncated: r.truncated });
    } catch (e) {
      if (!e.code || !EXTRACT_ERR[e.code]) return next(e);
      res.status(400).json({ error: t(EXTRACT_ERR[e.code]) });
    }
  });
});

router.get('/video/new', (req, res) => {
  const q = new URLSearchParams(req.query).toString();
  res.redirect('/video' + (q ? '?' + q : '') + '#create');
});

// Har sifat uchun namuna video (hamma ko'ra oladi)
router.get('/video/sample/:tier', (req, res, next) => {
  const p = video.samples()[req.params.tier];
  if (!p) return next();
  res.set('Cache-Control', 'public, max-age=3600');
  res.sendFile(path.join(video.dirOf(p.id), 'result.mp4'));
});

router.post('/video/new', requireUser, verifyCsrf, async (req, res, next) => {
  const b = req.body;
  const back = '/video?mode=' + (b.mode === 'own' ? 'own' : 'ai') + '#create';
  if (b.agree !== '1') {
    res.flash('video.err_agree', 'err');
    return res.redirect(back);
  }
  try {
    const id = await video.create({
      userId: req.user.id, mode: b.mode, idea: b.idea, script: b.script, title: b.title, tier: b.tier,
      aspect: b.aspect, duration: b.duration, language: b.language, voiceId: b.voice_id,
      subtitles: b.subtitles === '1', music: b.music === '1',
    });
    res.redirect('/video/' + id);
  } catch (err) {
    if (!(err instanceof video.VideoError)) return next(err);
    if (err.projectId) return res.redirect('/video/' + err.projectId);
    res.flash(FLASH_BY_CODE[err.code] || 'error.server', 'err');
    res.redirect(back);
  }
});

function loadProject(req, res, next) {
  const p = video.forUser(req.params.id, req.user);
  if (!p) return next('route');
  req.project = p;
  next();
}

router.get('/video/:id', requireUser, loadProject, (req, res) => {
  const p = req.project;
  res.render('video-project', {
    title: p.title,
    p,
    scenes: video.scenesOf(p),
    roles: video.rolesOf(p),
    q: video.quote(p),
    voices: video.narratorVoices(),
    liveVoices: video.liveVoices(p.user_id),
    order: p.order_id ? require('../db').get('SELECT id, status, due_at, review_until FROM orders WHERE id = ?', p.order_id) : null,
    prices: video.priceTable(),
    progress: p.progress ? JSON.parse(p.progress) : null,
    wait: video.waitInfo(p),
    maxScenes: video.maxScenes(p),
    demo: { fal: !ai.hasFal() },
    lipsyncCents: config.VIDEO_LIPSYNC_CENTS,
    regenLeft: Math.max(0, config.VIDEO_MAX_REGEN - p.regen_count),
  });
});

// «To'xtatish»: navbatda — pul to'liq qaytadi; tayyorlanayotgan — bajarilmagan qism puli qaytadi
router.post('/video/:id/stop', requireUser, loadProject, verifyCsrf, (req, res, next) => {
  const p = req.project;
  if (p.user_id !== req.user.id) return next('route');
  const r = video.requestStop(p);
  res.flash(r === 'stopped' ? 'video.stopped_full' : r === 'stopping' ? 'video.stopping' : 'video.err_state', r ? 'ok' : 'err');
  res.redirect('/video/' + p.id);
});

// VIP (uzun video) so'rovi: adminga Telegram + admin «Video» sahifasida ro'yxat
router.post('/video/vip-request', requireUser, verifyCsrf, (req, res) => {
  const b = req.body;
  const minutes = [2, 3, 5, 10].includes(Number(b.minutes)) ? Number(b.minutes) : 3;
  const idea = String(b.idea || '').trim().slice(0, 1000);
  const contact = String(b.contact || '').trim().slice(0, 100);
  const db = require('../db');
  const recent = db.get("SELECT COUNT(*) AS n FROM video_vip_requests WHERE user_id = ? AND created_at > datetime('now', '-1 day')", req.user.id).n;
  if (recent >= 3) { res.flash('video.vip_err_often', 'err'); return res.redirect('/video#vip'); }
  db.run('INSERT INTO video_vip_requests (user_id, minutes, idea, contact) VALUES (?, ?, ?, ?)', req.user.id, minutes, idea || null, contact || null);
  require('../telegram').notifyAdmin([
    `🎬 VIP video so'rovi: ${minutes} daqiqa`,
    `👤 ${req.user.name} (#${req.user.id}, ${req.user.email})`,
    contact ? `📞 ${contact}` : null,
    idea ? `💡 ${idea}` : null,
    `${config.PUBLIC_URL || ''}/admin/videos#vip`,
  ].filter(Boolean).join('\n'));
  res.flash('video.vip_sent');
  res.redirect('/video#vip');
});

// "Boshqa variant": ssenariyni qaytadan yozish (bepul)
router.post('/video/:id/regen', requireUser, loadProject, verifyCsrf, async (req, res, next) => {
  const p = req.project;
  if (p.user_id !== req.user.id) return next('route');
  try {
    await video.regenerate(p);
  } catch (err) {
    if (!(err instanceof video.VideoError)) return next(err);
    res.flash(FLASH_BY_CODE[err.code] || 'error.server', 'err');
  }
  res.redirect('/video/' + p.id);
});

// Sahnalar uchun o'z rasmlari (JPG/PNG/WEBP, 10 MB gacha)
const IMG_EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const imgUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, video.dirOf(req.project.id)),
    filename: (req, file, cb) => cb(null, 'own_' + crypto.randomBytes(6).toString('hex') + IMG_EXT[file.mimetype]),
  }),
  limits: { fileSize: 10 * 1024 * 1024, files: 240, fields: 1000 },
  fileFilter(req, file, cb) {
    if (!/^(img_\d+|imgs)$/.test(file.fieldname) || !IMG_EXT[file.mimetype]) { req.badImage = true; return cb(null, false); }
    cb(null, true);
  },
});
function handleImages(req, res, next) {
  fs.mkdirSync(video.dirOf(req.project.id), { recursive: true });
  imgUpload.any()(req, res, (err) => {
    if (req.files && req.files.length) { require('../uploads').sniffFiles(req, () => 'image'); if (req.badFileType) req.badImage = true; }
    if (err && err.code === 'LIMIT_FILE_SIZE') req.badImage = true;
    else if (err) return next(err);
    req.body = req.body || {};
    next();
  });
}
function dropUploads(req) {
  for (const f of req.files || []) fs.rm(f.path, { force: true }, () => {});
}

router.post('/video/:id', requireUser, loadProject, handleImages, verifyCsrf, (req, res, next) => {
  const p = req.project;
  if (p.user_id !== req.user.id) { dropUploads(req); return next('route'); }
  const b = req.body;
  // O'z rasmi yuklansa: "bu mening suratim yoki suratdagi odamning roziligi bor" belgisi majburiy
  if ((req.files || []).length && b.photo_consent !== '1') {
    dropUploads(req);
    res.flash('video.err_photo_consent', 'err');
    return res.redirect('/video/' + p.id + '#scenes');
  }
  if ((req.files || []).length) require('../db').run("UPDATE video_projects SET photo_consent_at = datetime('now') WHERE id = ?", p.id);
  const files = Object.fromEntries((req.files || []).filter((f) => f.fieldname !== 'imgs').map((f) => [f.fieldname, path.basename(f.path)]));
  // Bir yo'la yuklangan rasmlar: tartib bilan sahnalarga (alohida rasm tanlanmagan sahnalardan boshlab)
  const bulk = (req.files || []).filter((f) => f.fieldname === 'imgs').map((f) => path.basename(f.path));
  if (bulk.length) {
    const total = Math.min(Number(b.count) || 0, video.maxScenes(p));
    for (let i = 0; i < total && bulk.length; i++) {
      if (b['del_' + i] === '1' || files['img_' + i]) continue;
      const hasText = String(b['narration_' + i] || '').trim() || String(b['visual_' + i] || '').trim();
      if (hasText) files['img_' + i] = bulk.shift();
    }
    for (const left of bulk) fs.rm(path.join(video.dirOf(p.id), left), { force: true }, () => {}); // sahnadan ko'p rasm
  }
  const n = Math.min(Number(b.count) || 0, video.maxScenes(p));
  const edited = [];
  for (let i = 0; i < n; i++) {
    if (b['del_' + i] === '1') continue;
    if (b['narration_' + i] === undefined && b['visual_' + i] === undefined && !files['img_' + i]) continue;
    edited.push({
      index: i, narration: b['narration_' + i], visual: b['visual_' + i],
      image: files['img_' + i], removeImage: b['noimg_' + i] === '1',
      speaker: b['speaker_' + i],
    });
  }
  try {
    const roles = video.rolesOf(p).map((r, k) => ({ name: b['role_name_' + k], voice_id: b['role_voice_' + k], effect: b['role_fx_' + k] }));
    video.saveScenes(p, n ? edited : null, {
      tier: b.tier, voiceId: b.voice_id, subtitles: b.subtitles === '1', music: b.music === '1',
      roles: roles.length ? roles : undefined, lipsync: b.has_lipsync === '1' ? b.lipsync === '1' : undefined,
    });
    if (req.badImage) {
      res.flash('video.err_image', 'err');
      return res.redirect('/video/' + p.id);
    }
    if (b.action === 'render') {
      video.startRender(p.id, req.user.id);
      return res.redirect('/video/' + p.id);
    }
    res.flash('video.saved');
    res.redirect('/video/' + p.id + '#scenes');
  } catch (err) {
    dropUploads(req);
    if (!(err instanceof video.VideoError)) return next(err);
    res.flash(FLASH_BY_CODE[err.code] || 'error.server', 'err');
    res.redirect('/video/' + p.id);
  }
});

// "Shu ovozda eshitish": 1-sahna matni tanlangan ovozda (tirik diktor bo'lsa — uning namunasi)
router.post('/video/:id/preview-voice', requireUser, loadProject, verifyCsrf, (req, res) => {
  const p = req.project;
  const v = String(req.body.voice_id || '');
  const live = v.match(/^live:(\d+)$/);
  if (live) return res.json({ url: '/audio/' + Number(live[1]), sample: true });
  // ?role=N — shu personajning birinchi gapi; aks holda birinchi sahna
  const role = req.query.role !== undefined ? video.rolesOf(p)[Number(req.query.role)] : null;
  const scenes = video.scenesOf(p);
  const first = (role && (scenes.find((s) => s.speaker === role.name && s.narration) || {}).narration)
    || scenes.map((s) => s.narration).find(Boolean) || '';
  return require('./tts').previewJson(req, res, v, first);
});

// Sahna rasmi (ko'rib chiqish uchun) va tayyor video
router.get('/video/:id/img/:name', requireUser, loadProject, (req, res, next) => {
  const name = path.basename(req.params.name);
  if (!video.isImageName(name)) return next();
  const file = path.join(video.dirOf(req.project.id), name);
  if (!fs.existsSync(file)) return next();
  res.sendFile(file);
});

router.get('/video/:id/file', requireUser, loadProject, (req, res, next) => {
  const p = req.project;
  if (p.status !== 'done') return next();
  const file = path.join(video.dirOf(p.id), 'result.mp4');
  if (!fs.existsSync(file)) return next();
  if (req.query.download) return res.download(file, `golos-video-${p.id}.mp4`);
  res.sendFile(file);
});

// Tayyor videoni o'zining Telegram'iga yuborish (keyin istalgan odamga forward qilish mumkin)
router.post('/video/:id/telegram', requireUser, verifyCsrf, loadProject, async (req, res) => {
  const r = await video.sendToTelegram(req.project, req.user.id);
  if (r === 'TG_NOT_LINKED') res.flash('video.tg_not_linked', 'err');
  else res.flash(r === 'sent' ? 'video.tg_sent' : 'video.tg_' + r.toLowerCase(), r === 'sent' ? 'ok' : 'err');
  res.redirect('/video/' + req.project.id);
});

module.exports = router;
