/**
 * Foydalanuvchi avatari: o'z surati (uploads/avatars) yoki tayyor rasm (public/img/avatars/N.svg).
 * users.avatar: 'u<id>_<hex>.webp' yoki 'preset:<1..8>'.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('./config');
const { run } = require('./db');

const DIR = path.join(config.UPLOAD_DIR, 'avatars');
fs.mkdirSync(DIR, { recursive: true });
const PRESETS = 8;
const FILE_RE = /^u\d+_[0-9a-f]{10}\.webp$/;

function url(u, opts) {
  const a = u && u.avatar;
  if (!a) return null;
  const m = /^preset:(\d+)$/.exec(a);
  if (m) return Number(m[1]) >= 1 && Number(m[1]) <= PRESETS ? `/static/img/avatars/${m[1]}.${opts && opts.png ? 'png' : 'svg'}` : null;
  return FILE_RE.test(a) ? '/user-photo/' + a : null;
}

function removeFile(u) {
  if (u.avatar && FILE_RE.test(u.avatar)) fs.rm(path.join(DIR, u.avatar), { force: true }, () => {});
}

function setPreset(u, n) {
  n = Number(n);
  if (!(n >= 1 && n <= PRESETS)) return false;
  removeFile(u);
  run('UPDATE users SET avatar = ? WHERE id = ?', 'preset:' + n, u.id);
  return true;
}

function clear(u) {
  removeFile(u);
  run('UPDATE users SET avatar = NULL WHERE id = ?', u.id);
}

/** Yuklangan rasm -> kvadrat 256x256 WebP */
async function setPhoto(u, buffer) {
  const name = `u${u.id}_${crypto.randomBytes(5).toString('hex')}.webp`;
  const tmp = path.join(DIR, name + '.src');
  fs.writeFileSync(tmp, buffer);
  try {
    const ff = require('./video/ffmpeg');
    await ff.heavy(() => ff.run(['-i', tmp, '-vf', "crop='min(iw,ih)':'min(iw,ih)',scale=256:256", '-frames:v', '1', '-c:v', 'libwebp', '-quality', '82', path.join(DIR, name)]));
    if (!fs.existsSync(path.join(DIR, name))) throw new Error('no output');
    removeFile(u);
    run('UPDATE users SET avatar = ? WHERE id = ?', name, u.id);
  } finally { fs.rm(tmp, { force: true }, () => {}); }
}

module.exports = { url, setPreset, setPhoto, clear, DIR, FILE_RE, PRESETS };
