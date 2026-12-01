/**
 * Maxfiy hujjatlar (pasport, tug'ilganlik guvohnomasi, notarial hujjatlar) diskda shifrlangan holda saqlanadi.
 *
 *  - Shifr: AES-256-GCM. Fayl formati: "GUENC1" + iv(12) + tag(16) + shifrlangan ma'lumot.
 *  - Kalit: DOCS_KEY muhit o'zgaruvchisi (64 ta hex belgi). Bo'lmasa — DATA_DIR/docs.key fayli avtomatik yaratiladi
 *    (zaxira nusxalarga tushmaydi, shuning uchun zaxiradagi hujjatlar kalitsiz o'qilmaydi).
 *  - Faqat admin ko'ra oladi; har bir ko'rish doc_views jadvaliga yoziladi.
 *  - Rad etilgan arizalarning hujjatlari DOCS_RETENTION_DAYS (standart 30) kundan keyin o'chiriladi.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('./config');
const { all, run } = require('./db');

const MAGIC = Buffer.from('GUENC1');
const KEY_FILE = path.join(config.DATA_DIR, 'docs.key');
const RETENTION_DAYS = Number(process.env.DOCS_RETENTION_DAYS) || 30;
const DOC_COLS = ['doc_path', 'doc2_path', 'doc3_path', 'doc4_path'];

function envKey() {
  const k = String(process.env.DOCS_KEY || '').trim();
  return /^[0-9a-f]{64}$/i.test(k) ? Buffer.from(k, 'hex') : null;
}
function fileKey(create) {
  try { return Buffer.from(fs.readFileSync(KEY_FILE, 'utf8').trim(), 'hex'); } catch { /* hali yo'q */ }
  if (!create) return null;
  const k = crypto.randomBytes(32);
  fs.mkdirSync(path.dirname(KEY_FILE), { recursive: true });
  fs.writeFileSync(KEY_FILE, k.toString('hex'), { mode: 0o600 });
  return k;
}
/** Shifrlash kaliti: avval DOCS_KEY, bo'lmasa fayldagi kalit */
const encKey = () => envKey() || fileKey(true);
/** Ochish uchun sinab ko'riladigan kalitlar (kalit keyinroq almashtirilgan bo'lsa ham eski fayllar ochiladi) */
const decKeys = () => [envKey(), fileKey(false)].filter(Boolean);

const isEncrypted = (buf) => buf.length > 34 && buf.subarray(0, MAGIC.length).equals(MAGIC);

function encryptBuffer(buf) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
  const data = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([MAGIC, iv, c.getAuthTag(), data]);
}

function decryptBuffer(buf) {
  if (!isEncrypted(buf)) return buf; // eski, shifrlanmagan fayl
  const iv = buf.subarray(6, 18);
  const tag = buf.subarray(18, 34);
  const data = buf.subarray(34);
  for (const key of decKeys()) {
    try {
      const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
      d.setAuthTag(tag);
      return Buffer.concat([d.update(data), d.final()]);
    } catch { /* boshqa kalitni sinaymiz */ }
  }
  throw new Error('DOC_KEY_MISMATCH');
}

/** Faylni joyida shifrlaydi (allaqachon shifrlangan bo'lsa tegmaydi) */
function encryptFile(abs) {
  if (!abs || !fs.existsSync(abs)) return false;
  const buf = fs.readFileSync(abs);
  if (isEncrypted(buf)) return false;
  const tmp = abs + '.tmp';
  fs.writeFileSync(tmp, encryptBuffer(buf), { mode: 0o600 });
  fs.renameSync(tmp, abs);
  return true;
}

function readFile(abs) { return decryptBuffer(fs.readFileSync(abs)); }

const TYPES = { '.pdf': 'application/pdf', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const typeOf = (p) => TYPES[path.extname(p).toLowerCase()] || 'application/octet-stream';

/** Hujjatlar papkasidagi hamma shifrlanmagan fayllarni shifrlaydi (ishga tushganda bir marta) */
function encryptExisting() {
  const dir = path.join(config.UPLOAD_DIR, 'docs');
  if (!fs.existsSync(dir)) return 0;
  let n = 0;
  for (const f of fs.readdirSync(dir)) {
    const abs = path.join(dir, f);
    try { if (fs.statSync(abs).isFile() && !f.endsWith('.tmp') && encryptFile(abs)) n++; } catch (e) { console.error('Hujjat shifrlanmadi:', f, e.message); }
  }
  if (n) console.log(`Maxfiy hujjatlar: ${n} ta fayl shifrlandi`);
  return n;
}

function logView(adminId, voiceId, n, ip) {
  run('INSERT INTO doc_views (admin_id, voice_id, doc_n, ip) VALUES (?, ?, ?, ?)', adminId, voiceId, String(n), String(ip || '').slice(0, 64));
}

/** Rad etilgan (yoki o'chirilgan hisobdagi) arizalarning hujjatlarini muddat o'tgach o'chiradi */
function purgeOld() {
  const absPath = require('./uploads').absPath;
  const rows = all(
    `SELECT v.id, ${DOC_COLS.join(', ')} FROM voices v JOIN users u ON u.id = v.owner_id
     WHERE (${DOC_COLS.map((c) => c + ' IS NOT NULL').join(' OR ')})
       AND ((v.status = 'rejected' AND COALESCE(v.rejected_at, v.created_at) < datetime('now', ?)) OR u.is_blocked = 1 AND u.email LIKE 'deleted-%')`,
    `-${RETENTION_DAYS} days`,
  );
  for (const v of rows) {
    for (const c of DOC_COLS) if (v[c]) fs.rm(absPath(v[c]), { force: true }, () => {});
    run(`UPDATE voices SET ${DOC_COLS.map((c) => c + ' = NULL').join(', ')} WHERE id = ?`, v.id);
  }
  if (rows.length) console.log(`Maxfiy hujjatlar: ${rows.length} ta arizaning hujjatlari muddati o'tgani uchun o'chirildi`);
  return rows.length;
}

module.exports = { encryptFile, readFile, typeOf, encryptExisting, logView, purgeOld, isEncrypted, RETENTION_DAYS };
