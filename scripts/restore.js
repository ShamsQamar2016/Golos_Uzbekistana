// Zaxira nusxadan tiklash: node scripts/restore.js <nusxa-nomi | latest> --yes
// MUHIM: tiklashdan oldin saytni to'xtating (start.bat oynasini yoping).
// Hozirgi ma'lumotlar o'chirilmaydi — backups/before-restore_... papkasiga ko'chiriladi.
const fs = require('node:fs');
const path = require('node:path');
const config = require('../src/config');

const NAME_RE = /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/;
const arg = process.argv[2];
if (!arg || !process.argv.includes('--yes')) {
  console.error('Foydalanish: node scripts/restore.js <nusxa-nomi | latest> --yes');
  process.exit(1);
}
const names = fs.existsSync(config.BACKUP_DIR) ? fs.readdirSync(config.BACKUP_DIR).filter((n) => NAME_RE.test(n)).sort() : [];
const name = arg === 'latest' ? names[names.length - 1] : arg;
if (!name || !NAME_RE.test(name) || !names.includes(name)) {
  console.error(`Zaxira nusxa topilmadi: ${arg}`);
  console.error('Mavjud nusxalar:\n  ' + (names.reverse().join('\n  ') || "(yo'q)"));
  process.exit(1);
}
const src = path.join(config.BACKUP_DIR, name);
if (!fs.existsSync(path.join(src, 'golos.db'))) {
  console.error(`Bu nusxada golos.db yo'q: ${src}`);
  process.exit(1);
}

// 1) Hozirgi holatni xavfsiz joyga ko'chirish (o'chirmaymiz)
const t = new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '-');
const safety = path.join(config.BACKUP_DIR, `before-restore_${t}`);
fs.mkdirSync(safety, { recursive: true });
for (const f of ['golos.db', 'golos.db-wal', 'golos.db-shm']) {
  const p = path.join(config.DATA_DIR, f);
  if (fs.existsSync(p)) fs.renameSync(p, path.join(safety, f));
}
if (fs.existsSync(config.UPLOAD_DIR)) fs.renameSync(config.UPLOAD_DIR, path.join(safety, 'uploads'));

// 2) Nusxani joyiga qo'yish
fs.mkdirSync(config.DATA_DIR, { recursive: true });
fs.copyFileSync(path.join(src, 'golos.db'), path.join(config.DATA_DIR, 'golos.db'));
if (fs.existsSync(path.join(src, 'uploads'))) fs.cpSync(path.join(src, 'uploads'), config.UPLOAD_DIR, { recursive: true });
else fs.mkdirSync(config.UPLOAD_DIR, { recursive: true });

console.log(`Tiklandi: ${name}`);
console.log(`Oldingi holat saqlab qo'yildi: ${safety}`);
console.log('Endi start.bat ni ishga tushiring.');
