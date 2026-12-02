/** Video dublyaji sahifalari: yuklash -> tarjimani ko'rib chiqish -> tayyorlash -> natija */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');
const { all } = require('../db');
const { requireUser, verifyCsrf } = require('../auth');
const config = require('../config');
const dub = require('../dub/service');

const router = express.Router();

const FLASH = {
  DAY_LIMIT: 'dub.err_day', BAD_VIDEO: 'dub.err_video', TOO_LONG: 'dub.err_long', INSUFFICIENT_FUNDS: 'dub.err_funds',
  BAD_STATE: 'video.err_state', NO_SPEECH: 'dub.err_no_speech',
};

const TMP = path.join(config.UPLOAD_DIR, 'dub', 'tmp');
fs.mkdirSync(TMP, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, TMP),
    filename: (req, file, cb) => cb(null, crypto.randomBytes(8).toString('hex') + (path.extname(file.originalname || '').toLowerCase().replace(/[^.a-z0-9]/g, '') || '.mp4')),
  }),
  limits: { fileSize: config.DUB_MAX_MB * 1024 * 1024, files: 1, fields: 20 },
  fileFilter(req, file, cb) {
    if (file.fieldname !== 'video' || !/^video\//.test(file.mimetype || '')) { req.badFile = true; return cb(null, false); }
    cb(null, true);
  },
});
function handleUpload(req, res, next) {
  upload.single('video')(req, res, (err) => {
    if (err && err.code === 'LIMIT_FILE_SIZE') req.tooBig = true;
    else if (err) return next(err);
    req.body = req.body || {};
    next();
  });
}
const drop = (req) => { if (req.file) fs.rm(req.file.path, { force: true }, () => {}); };

router.get('/dub', (req, res) => {
  res.render('dub-home', {
    title: res.locals.t('dub.title'),
    pairs: dub.PAIRS,
    price: config.DUB_PRICE_PER_MIN, priceLip: config.DUB_LIPSYNC_PRICE_PER_MIN,
    maxMin: req.user ? Math.round(dub.maxSeconds(req.user.id) / 60) : config.DUB_MAX_MIN,
    maxMinVip: config.DUB_MAX_MIN_VIP, maxMb: config.DUB_MAX_MB,
    projects: req.user ? all('SELECT id, title, status, src_lang, dst_lang, duration_s, lipsync, created_at FROM dub_projects WHERE user_id = ? ORDER BY id DESC LIMIT 50', req.user.id) : [],
  });
});

router.post('/dub/new', requireUser, handleUpload, verifyCsrf, async (req, res, next) => {
  const b = req.body;
  const fail = (key) => { drop(req); res.flash(key, 'err'); return res.redirect('/dub#upload'); };
  if (req.tooBig) return fail('dub.err_big');
  if (req.badFile || !req.file) return fail('dub.err_video');
  if (b.rights !== '1') return fail('dub.err_rights');
  if (!require('../file-sniff').fileIs(req.file.path, 'video')) return fail('dub.err_video');
  try {
    const id = await dub.create({ userId: req.user.id, file: req.file, title: b.title, src: b.src, dst: b.dst, lipsync: b.lipsync === '1' });
    res.redirect('/dub/' + id);
  } catch (err) {
    drop(req);
    if (!(err instanceof dub.DubError)) return next(err);
    res.flash(FLASH[err.code] || 'error.server', 'err');
    res.redirect('/dub#upload');
  }
});

function load(req, res, next) {
  const p = dub.forUser(req.params.id, req.user);
  if (!p) return next('route');
  req.project = p;
  next();
}

router.get('/dub/:id', requireUser, load, (req, res) => {
  const p = req.project;
  let progress = null;
  try { progress = p.progress ? JSON.parse(p.progress) : null; } catch { progress = null; }
  res.render('dub-project', {
    title: p.title, p, progress,
    segments: dub.segmentsOf(p), speakers: dub.speakersOf(p), q: dub.quote(p),
    voices: dub.voices(), eta: dub.etaSeconds(p),
  });
});

// Ko'rib chiqish: tarjima, ovozlar, lab sinxroni; «Tasdiqlash» — pul yechiladi
router.post('/dub/:id', requireUser, load, verifyCsrf, (req, res, next) => {
  const p = req.project;
  if (p.user_id !== req.user.id) return next('route');
  const b = req.body;
  const translations = {};
  for (const k of Object.keys(b)) { const m = k.match(/^tr_(\d+)$/); if (m) translations[Number(m[1])] = b[k]; }
  const speakers = dub.speakersOf(p).map((s, i) => ({ name: b['spk_name_' + i], voice_id: b['spk_voice_' + i], effect: b['spk_fx_' + i] }));
  try {
    dub.saveReview(p, { translations, speakers, lipsync: b.lipsync === '1', title: b.title });
    if (b.action === 'render') {
      dub.startRender(p.id, req.user.id);
      return res.redirect('/dub/' + p.id);
    }
    res.flash('video.saved');
    res.redirect('/dub/' + p.id + '#review');
  } catch (err) {
    if (!(err instanceof dub.DubError)) return next(err);
    res.flash(FLASH[err.code] || 'error.server', 'err');
    res.redirect('/dub/' + p.id);
  }
});

router.post('/dub/:id/stop', requireUser, load, verifyCsrf, (req, res, next) => {
  const p = req.project;
  if (p.user_id !== req.user.id) return next('route');
  const r = dub.requestStop(p);
  res.flash(r === 'stopped' ? 'dub.stopped' : r === 'stopping' ? 'video.stopping' : 'video.err_state', r ? 'ok' : 'err');
  res.redirect('/dub/' + p.id);
});

// Bitta gapiruvchining birinchi gapini tanlangan ovozda eshitish
router.post('/dub/:id/preview', requireUser, load, verifyCsrf, (req, res) => {
  const p = req.project;
  const sp = dub.speakersOf(p)[Number(req.query.spk) || 0];
  const seg = dub.segmentsOf(p).find((s) => sp && s.speaker === sp.id && s.translation) || dub.segmentsOf(p)[0] || {};
  return require('./tts').previewJson(req, res, String(req.body.voice_id || ''), seg.translation || '');
});

router.get('/dub/:id/file', requireUser, load, (req, res, next) => {
  const p = req.project;
  const file = path.join(dub.dirOf(p.id), 'result.mp4');
  if (p.status !== 'done' || !fs.existsSync(file)) return next();
  if (req.query.download) return res.download(file, `golos-dublyaj-${p.id}.mp4`);
  res.sendFile(file);
});

module.exports = router;
module.exports.handleUpload = handleUpload;
module.exports.drop = drop;
module.exports.FLASH = FLASH;
