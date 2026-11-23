const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const multer = require('multer');
const config = require('./config');

const DIRS = {
  audio: path.join(config.UPLOAD_DIR, 'audio'),     // namunalar va rozilik yozuvlari
  docs: path.join(config.UPLOAD_DIR, 'docs'),       // pasport/shartnoma (faqat admin)
  results: path.join(config.UPLOAD_DIR, 'results'), // buyurtma natijalari
};
for (const d of Object.values(DIRS)) fs.mkdirSync(d, { recursive: true });

const AUDIO_EXT = {
  'audio/webm': '.webm', 'video/webm': '.webm', 'audio/ogg': '.ogg', 'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3', 'audio/wav': '.wav', 'audio/x-wav': '.wav', 'audio/wave': '.wav',
  'audio/mp4': '.m4a', 'audio/x-m4a': '.m4a', 'video/mp4': '.m4a', 'audio/aac': '.aac',
  'audio/flac': '.flac', 'audio/x-flac': '.flac',
};
// doc: taniqli ovoz hujjati; pdoc: ota/ona pasporti; bdoc: bolaning tug'ilganlik guvohnomasi
const DOC_FIELDS = ['doc', 'pdoc', 'bdoc'];
const DOC_EXT = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png' };

function baseMime(m) {
  return String(m || '').split(';')[0].trim().toLowerCase();
}

function isAudio(file) {
  return baseMime(file.mimetype) in AUDIO_EXT;
}
function isDoc(file) {
  return baseMime(file.mimetype) in DOC_EXT;
}

const storage = multer.diskStorage({
  destination(req, file, cb) {
    if (DOC_FIELDS.includes(file.fieldname)) return cb(null, DIRS.docs);
    if (file.fieldname === 'result') return cb(null, DIRS.results);
    cb(null, DIRS.audio);
  },
  filename(req, file, cb) {
    const m = baseMime(file.mimetype);
    const ext = AUDIO_EXT[m] || DOC_EXT[m] || '.bin';
    cb(null, crypto.randomBytes(16).toString('hex') + ext);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: config.MAX_AUDIO_MB * 1024 * 1024, files: 6, fields: 30 },
  fileFilter(req, file, cb) {
    const ok = DOC_FIELDS.includes(file.fieldname) ? isDoc(file) : isAudio(file);
    if (!ok) {
      req.badFileType = true;
      return cb(null, false);
    }
    cb(null, true);
  },
});

/** multer xatolarini (masalan, fayl juda katta) so'rovga yozib qo'yadi, sahifani buzmaydi. */
function handle(fields) {
  const mw = upload.fields(fields);
  return (req, res, next) => {
    mw(req, res, (err) => {
      if (err) {
        if (err.code === 'LIMIT_FILE_SIZE') req.uploadError = 'new.err_too_big';
        else return next(err);
      }
      req.body = req.body || {};
      next();
    });
  };
}

function removeFiles(req) {
  if (!req.files) return;
  for (const list of Object.values(req.files)) {
    for (const f of list) fs.rm(f.path, { force: true }, () => {});
  }
}

function fileOf(req, field) {
  return req.files && req.files[field] && req.files[field][0];
}

function relPath(file) {
  return path.relative(config.UPLOAD_DIR, file.path);
}

function absPath(rel) {
  const p = path.resolve(config.UPLOAD_DIR, rel);
  if (!p.startsWith(path.resolve(config.UPLOAD_DIR) + path.sep)) throw new Error('bad path');
  return p;
}

module.exports = { handle, removeFiles, fileOf, relPath, absPath, MAX_DOC_BYTES: config.MAX_DOC_MB * 1024 * 1024 };
