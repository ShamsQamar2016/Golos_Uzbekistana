/**
 * Tashqi zaxira: har kuni bazaning siqilgan (gzip) nusxasi administratorning Telegram chatiga yuboriladi.
 * Shunda Render diski butunlay buzilsa ham ma'lumotlar (foydalanuvchilar, balanslar, buyurtmalar) yo'qolmaydi.
 *
 *  - Faqat BACKUP_PASSWORD berilganda ishlaydi: fayl parol bilan shifrlanadi (AES-256-GCM, scrypt). Ochish:
 *      node scripts/decrypt-backup.js golos_....db.gz.enc
 *  - Hujjatlar va audio fayllar yuborilmaydi (katta va maxfiy) — ular Render diskidagi zaxirada qoladi.
 *  - Telegram bot fayl chegarasi 50 MB; undan katta bo'lsa adminga ogohlantirish yuboriladi.
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const config = require('./config');
const { get, run } = require('./db');

const MAX_BYTES = 48 * 1024 * 1024;
const EVERY_MS = 24 * 3600 * 1000;
const MAGIC = Buffer.from('GUBAK1');

function encrypt(buf, password) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(password, salt, 32);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), data]);
}

function decrypt(buf, password) {
  if (!buf.subarray(0, 6).equals(MAGIC)) throw new Error('Bu shifrlangan zaxira fayli emas');
  const salt = buf.subarray(6, 22); const iv = buf.subarray(22, 34); const tag = buf.subarray(34, 50);
  const d = crypto.createDecipheriv('aes-256-gcm', crypto.scryptSync(password, salt, 32), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(buf.subarray(50)), d.final()]);
}

async function sendDocument(chatId, buffer, filename, caption) {
  const fd = new FormData();
  fd.append('chat_id', String(chatId));
  fd.append('caption', caption);
  fd.append('document', new Blob([buffer], { type: 'application/octet-stream' }), filename);
  const res = await fetch(`${config.TELEGRAM_API_BASE}/bot${config.TELEGRAM_BOT_TOKEN}/sendDocument`, {
    method: 'POST', body: fd, signal: AbortSignal.timeout(120000),
  });
  const json = await res.json().catch(() => ({}));
  if (!json.ok) throw new Error('Telegram sendDocument: ' + (json.description || res.status));
  return json.result;
}

/** Oxirgi zaxira nusxadagi bazani Telegram'ga yuboradi (kuniga bir martadan ko'p emas) */
async function run_(backupDir, { force } = {}) {
  const tg = require('./telegram');
  if (!tg.isEnabled() || !tg.adminChat()) return { skipped: 'telegram' };
  const last = get("SELECT value FROM settings WHERE key = 'offsite_backup_at'");
  if (!force && last && Date.now() - Number(last.value) < EVERY_MS - 3600 * 1000) return { skipped: 'recent' };
  const dbFile = path.join(backupDir, 'golos.db');
  if (!fs.existsSync(dbFile)) return { skipped: 'no-db' };
  let buf = zlib.gzipSync(fs.readFileSync(dbFile), { level: 9 });
  const name = path.basename(backupDir);
  let file = `golos_${name}.db.gz`;
  const pw = process.env.BACKUP_PASSWORD;
  // Shifrsiz baza (foydalanuvchilar, balanslar) Telegram'ga yuborilmaydi
  if (!pw) {
    const warned = get("SELECT value FROM settings WHERE key = 'offsite_nopw_warned'");
    if (!warned || Date.now() - Number(warned.value) > 7 * EVERY_MS) {
      tg.notifyAdmin("⚠️ Tashqi zaxira o'chiq: Render → Environment'da BACKUP_PASSWORD qo'ying (uzun parol, yo'qotmang). Shundan keyin har kuni shifrlangan zaxira shu chatga keladi.");
      run("INSERT INTO settings (key, value) VALUES ('offsite_nopw_warned', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", String(Date.now()));
    }
    return { skipped: 'no-password' };
  }
  buf = encrypt(buf, pw); file += '.enc';
  if (buf.length > MAX_BYTES) {
    tg.notifyAdmin(`⚠️ Tashqi zaxira yuborilmadi: baza ${(buf.length / 1048576).toFixed(1)} MB — Telegram chegarasidan katta. Boshqa saqlagich (R2/S3) ulash vaqti keldi.`);
    return { skipped: 'too-big' };
  }
  await sendDocument(tg.adminChat(), buf, file,
    `💾 Kunlik zaxira: ${name} (${(buf.length / 1024).toFixed(0)} KB)\n🔒 Parol bilan shifrlangan\nTiklash: README → «Zaxiradan tiklash»`);
  run("INSERT INTO settings (key, value) VALUES ('offsite_backup_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", String(Date.now()));
  return { sent: file, bytes: buf.length };
}

module.exports = { run: run_, encrypt, decrypt };
