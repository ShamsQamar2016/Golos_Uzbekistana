/** "Taklif va fikrlar": foydalanuvchilar g'oya, xato, shikoyat yoki maqtov yuboradi; admin ko'rib, holat va javob qo'yadi */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');
const { get, all, run } = require('../db');
const { requireAdmin, verifyCsrf } = require('../auth');
const config = require('../config');

const router = express.Router();
const DIR = path.join(config.UPLOAD_DIR, 'feedback');
fs.mkdirSync(DIR, { recursive: true });
const KINDS = ['idea', 'bug', 'complaint', 'praise'];
const STATUSES = ['new', 'review', 'done', 'rejected'];
const PER_DAY = 10;
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

const upload = multer({
  storage: multer.diskStorage({
    destination: DIR,
    filename: (req, file, cb) => cb(null, crypto.randomBytes(12).toString('hex') + EXT[file.mimetype]),
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 20 },
  fileFilter: (req, file, cb) => cb(null, Boolean(EXT[file.mimetype])),
});
const ipHash = (ip) => crypto.createHash('sha256').update('fb:' + String(ip)).digest('hex').slice(0, 24);

/** Fikr yoki shikoyatni saqlaydi va adminga xabar beradi (sayt va ilova uchun bitta qoida). Qaytaradi: { id } yoki { error } */
function submit({ user, ip, kind, text, contact, page, image }) {
  text = String(text || '').trim().slice(0, 3000);
  if (text.length < 5) return { error: 'fb.err_text' };
  const h = ipHash(ip);
  if (get("SELECT COUNT(*) AS n FROM feedback WHERE ip_hash = ? AND created_at > datetime('now', '-1 day')", h).n >= PER_DAY) return { error: 'fb.err_limit' };
  kind = KINDS.includes(kind) ? kind : 'idea';
  contact = String(contact || '').trim().slice(0, 120) || (user ? user.email : '');
  const r = run('INSERT INTO feedback (user_id, kind, text, contact, page, image_path, ip_hash) VALUES (?, ?, ?, ?, ?, ?, ?)',
    user ? user.id : null, kind, text, contact || null, String(page || '').slice(0, 200) || null, image || null, h);
  const icon = { idea: '💡', bug: '🐞', complaint: '😟', praise: '👍' }[kind];
  require('../telegram').notifyAdmin(`${icon} Yangi taklif #${r.lastInsertRowid} (${kind})${user ? ' — ' + user.name : ''}\n${text.slice(0, 600)}${contact ? '\n📇 ' + contact : ''}\n${config.PUBLIC_URL || ''}/admin/feedback`);
  return { id: Number(r.lastInsertRowid) };
}

router.get('/taklif', (req, res) => {
  res.render('feedback', {
    title: res.locals.t('fb.title'), description: res.locals.t('fb.sub'),
    kinds: KINDS, kind: KINDS.includes(req.query.kind) ? req.query.kind : 'idea', from: String(req.query.from || req.get('referer') || '').slice(0, 200),
    mine: req.user ? all('SELECT * FROM feedback WHERE user_id = ? ORDER BY id DESC LIMIT 20', req.user.id) : [],
  });
});

router.post('/taklif', (req, res, next) => {
  upload.single('image')(req, res, (err) => {
    if (req.file) require('../uploads').sniffFiles(req, () => 'image');
    if (err && err.code !== 'LIMIT_FILE_SIZE') return next(err);
    req.body = req.body || {};
    verifyCsrf(req, res, () => {
      const drop = () => { if (req.file) fs.rm(req.file.path, { force: true }, () => {}); };
      const b = req.body;
      // Spam tuzog'i: odam ko'rmaydigan maydon to'ldirilgan bo'lsa — jim o'tkazib yuboramiz
      if (b.website) { drop(); res.flash('fb.thanks'); return res.redirect('/taklif'); }
      const r = submit({ user: req.user, ip: req.ip, kind: b.kind, text: b.text, contact: b.contact, page: b.from, image: req.file && path.basename(req.file.path) });
      if (r.error) { drop(); res.flash(r.error, 'err'); return res.redirect('/taklif'); }
      res.flash('fb.thanks');
      res.redirect('/taklif');
    });
  });
});

/* ---------- Admin ---------- */
router.get('/admin/feedback', requireAdmin, (req, res) => {
  const where = []; const params = [];
  if (STATUSES.includes(req.query.status)) { where.push('f.status = ?'); params.push(req.query.status); }
  if (KINDS.includes(req.query.kind)) { where.push('f.kind = ?'); params.push(req.query.kind); }
  res.render('admin/feedback', {
    title: res.locals.t('fb.admin_title'), kinds: KINDS, statuses: STATUSES, q: req.query,
    rows: all(`SELECT f.*, u.name FROM feedback f LEFT JOIN users u ON u.id = f.user_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY f.status = 'new' DESC, f.id DESC LIMIT 300`, ...params),
  });
});
router.post('/admin/feedback/:id', requireAdmin, verifyCsrf, (req, res) => {
  const f = get('SELECT * FROM feedback WHERE id = ?', Number(req.params.id));
  if (!f) return res.redirect('/admin/feedback');
  const status = STATUSES.includes(req.body.status) ? req.body.status : f.status;
  const reply = String(req.body.reply || '').trim().slice(0, 2000) || null;
  run("UPDATE feedback SET status = ?, admin_reply = ?, updated_at = datetime('now') WHERE id = ?", status, reply, f.id);
  // Muallifga xabar: holat "bajarildi" bo'lsa yoki yangi javob yozilsa
  if (f.user_id && ((status === 'done' && f.status !== 'done') || (reply && reply !== f.admin_reply))) {
    require('../telegram-tts').notifyUser(f.user_id, status === 'done' ? 'n_fb_done' : 'n_fb_reply', {
      id: f.id, reply: reply ? '\n«' + reply.slice(0, 500) + '»' : '',
    });
  }
  res.flash('flash.saved');
  res.redirect('/admin/feedback#f' + f.id);
});
router.get('/admin/feedback/img/:name', requireAdmin, (req, res, next) => {
  const name = path.basename(req.params.name);
  if (!/^[0-9a-f]{24}\.(jpg|png|webp)$/.test(name)) return next();
  res.sendFile(path.join(DIR, name), (err) => { if (err) next(); });
});

module.exports = router;
module.exports.submit = submit;
