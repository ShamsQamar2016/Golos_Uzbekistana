/** Admin: namunalarni boshqarish. */
const fs = require('node:fs');
const express = require('express');
const { get, all, run } = require('../db');
const { requireAdmin, verifyCsrf } = require('../auth');
const up = require('../uploads');
const showcase = require('../showcase');

const router = express.Router();
router.use(requireAdmin);

function back(res, key, type = 'ok') {
  res.flash(key, type);
  res.redirect('/admin/showcase');
}

router.get('/showcase', (req, res) => {
  res.render('admin/showcase', {
    title: res.locals.t('show.admin_title'),
    items: showcase.listAll(),
    maxVideo: require('../config').MAX_VIDEO_MB,
    voices: all(
      `SELECT v.id, v.title, v.is_minor, v.ai_consent, u.name AS owner_name FROM voices v JOIN users u ON u.id = v.owner_id
       WHERE v.status = 'approved' ORDER BY v.title`,
    ),
  });
});

router.post('/showcase', verifyCsrf, (req, res) => {
  const title = String(req.body.title || '').trim().slice(0, 150);
  const rights = String(req.body.rights_note || '').trim().slice(0, 1000);
  if (!title || !rights || req.body.rights_ok !== '1') return back(res, 'show.err_rights', 'err');
  run(
    'INSERT INTO showcases (title, description, rights_note, sort_order, created_by) VALUES (?, ?, ?, ?, ?)',
    title, String(req.body.description || '').trim().slice(0, 1000), rights,
    Math.floor(Number(req.body.sort_order) || 0), req.user.id,
  );
  back(res, 'flash.saved');
});

router.post('/showcase/:id/publish', verifyCsrf, (req, res) => {
  run('UPDATE showcases SET is_published = 1 - is_published WHERE id = ?', Number(req.params.id));
  back(res, 'flash.saved');
});

function removeVariantFiles(rows) {
  for (const r of rows) if (r.video_path) fs.rm(up.absPath(r.video_path), { force: true }, () => {});
}

router.post('/showcase/:id/delete', verifyCsrf, (req, res) => {
  const id = Number(req.params.id);
  removeVariantFiles(all('SELECT video_path FROM showcase_variants WHERE showcase_id = ?', id));
  run('DELETE FROM showcase_variants WHERE showcase_id = ?', id);
  run('DELETE FROM showcases WHERE id = ?', id);
  back(res, 'flash.saved');
});

router.post('/showcase/:id/variants', up.handleVideo('video'), verifyCsrf, (req, res) => {
  const s = get('SELECT id FROM showcases WHERE id = ?', Number(req.params.id));
  const label = String(req.body.label || '').trim().slice(0, 80);
  const kind = showcase.KINDS.includes(req.body.kind) ? req.body.kind : null;
  const yt = req.body.youtube ? showcase.youtubeId(req.body.youtube) : null;
  const file = req.file;
  let error = req.uploadError || (req.badFileType ? 'show.err_video_type' : null);
  if (!error && (!s || !label || !kind)) error = 'auth.err_required';
  if (!error && !file && !yt) error = req.body.youtube ? 'show.err_youtube' : 'show.err_video';
  if (!error && file && yt) error = 'show.err_one_source';
  let voiceId = Number(req.body.voice_id) || null;
  if (!error && voiceId) {
    const v = get("SELECT id, is_minor FROM voices WHERE id = ? AND status = 'approved'", voiceId);
    if (!v) voiceId = null;
    // Bola ovozi AI namunasida ishlatilmaydi
    else if (v.is_minor && kind === 'ai') error = 'show.err_child_ai';
  }
  if (error) {
    up.removeFiles(req);
    return back(res, error, 'err');
  }
  run(
    `INSERT INTO showcase_variants (showcase_id, label, kind, video_path, youtube_id, voice_id, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    s.id, label, kind, file ? up.relPath(file) : null, yt, voiceId, Math.floor(Number(req.body.sort_order) || 0),
  );
  back(res, 'flash.saved');
});

router.post('/showcase/variants/:vid/delete', verifyCsrf, (req, res) => {
  const v = get('SELECT * FROM showcase_variants WHERE id = ?', Number(req.params.vid));
  if (v) {
    removeVariantFiles([v]);
    run('DELETE FROM showcase_variants WHERE id = ?', v.id);
  }
  back(res, 'flash.saved');
});

module.exports = router;
