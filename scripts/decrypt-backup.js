// Telegram'ga yuborilgan shifrlangan zaxirani ochish:
//   BACKUP_PASSWORD=parol node scripts/decrypt-backup.js golos_2026-12-01_03-00-00.db.gz.enc
// Natija: golos.db (yonida). Keyin uni data/ papkasiga qo'yib, saytni qayta ishga tushirasiz.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const file = process.argv[2];
const pw = process.env.BACKUP_PASSWORD;
if (!file) { console.error('Foydalanish: BACKUP_PASSWORD=parol node scripts/decrypt-backup.js <fayl>'); process.exit(1); }
let buf = fs.readFileSync(file);
if (file.endsWith('.enc')) {
  if (!pw) { console.error('BACKUP_PASSWORD kerak'); process.exit(1); }
  const crypto = require('node:crypto');
  if (!buf.subarray(0, 6).equals(Buffer.from('GUBAK1'))) { console.error('Bu shifrlangan zaxira fayli emas'); process.exit(1); }
  const d = crypto.createDecipheriv('aes-256-gcm', crypto.scryptSync(pw, buf.subarray(6, 22), 32), buf.subarray(22, 34));
  d.setAuthTag(buf.subarray(34, 50));
  try { buf = Buffer.concat([d.update(buf.subarray(50)), d.final()]); } catch { console.error('Parol noto\'g\'ri yoki fayl buzilgan'); process.exit(1); }
}
const out = path.join(path.dirname(file), 'golos.db');
fs.writeFileSync(out, zlib.gunzipSync(buf));
console.log('Tayyor:', out);
