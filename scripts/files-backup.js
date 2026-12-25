/**
 * Yuklangan fayllarning (ovozlar, videolar, rasmlar) tashqi nusxasi: BACKUP_PASSWORD bilan shifrlanib, admin Telegram chatiga boradi.
 * Pasport va shartnomalar (uploads/docs) hamda docs.key YUBORILMAYDI. Fayllar o'zgarmagan bo'lsa, qayta yuborilmaydi.
 *   node scripts/files-backup.js            (cron: har kuni, sayt konteyneri ichida)
 *   BACKUP_PASSWORD=parol node scripts/files-backup.js --ochish PAPKA   (yuklab olingan .enc qismlardan tiklash)
 */
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const crypto = require('node:crypto'); const { execFileSync } = require('node:child_process');
const pw = process.env.BACKUP_PASSWORD;
const PART = 40 * 1024 * 1024;

async function send() {
  const config = require('../src/config'); const { encrypt } = require('../src/offsite-backup'); const { get, run } = require('../src/db');
  const row = get("SELECT value FROM settings WHERE key = 'tg_admin_chat_id'");
  const chat = (row && row.value) || config.TELEGRAM_ADMIN_CHAT_ID;
  if (!pw || !chat || !config.TELEGRAM_BOT_TOKEN) throw new Error('BACKUP_PASSWORD yoki Telegram sozlanmagan');
  const list = fs.readdirSync(config.UPLOAD_DIR, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
    .map((e) => path.relative(config.UPLOAD_DIR, path.join(e.parentPath, e.name))).filter((f) => !/^docs(\/|$)/.test(f) && !/(^|\/)tmp\//.test(f)).sort();
  const mark = crypto.createHash('sha256').update(list.map((f) => { const s = fs.statSync(path.join(config.UPLOAD_DIR, f)); return `${f} ${s.size} ${Math.round(s.mtimeMs)}`; }).join('\n')).digest('hex');
  const old = get("SELECT value FROM settings WHERE key = 'files_backup_mark'");
  if (old && old.value === mark) { console.log("O'zgarmagan, yuborilmadi"); return; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fayl-'));
  try {
    fs.writeFileSync(path.join(dir, 'list'), list.join('\0'));
    execFileSync('tar', ['-cf', path.join(dir, 't.tar'), '-C', config.UPLOAD_DIR, '--null', '-T', path.join(dir, 'list')]);
    const fd = fs.openSync(path.join(dir, 't.tar'), 'r'); const size = fs.fstatSync(fd).size; const n = Math.ceil(size / PART);
    const day = new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
    for (let i = 0; i < n; i++) {
      const buf = Buffer.alloc(Math.min(PART, size - i * PART)); fs.readSync(fd, buf, 0, buf.length, i * PART);
      const form = new FormData();
      form.append('chat_id', String(chat)); form.append('disable_notification', 'true');
      form.append('caption', `💾 Fayllar nusxasi ${day}, ${i + 1}/${n}-qism, ${list.length} ta fayl\n🔒 Parol bilan shifrlangan`);
      form.append('document', new Blob([encrypt(buf, pw)]), `sonomedia-fayllar-${day}-${String(i + 1).padStart(2, '0')}.enc`);
      const r = await (await fetch(`${config.TELEGRAM_API_BASE}/bot${config.TELEGRAM_BOT_TOKEN}/sendDocument`, { method: 'POST', body: form, signal: AbortSignal.timeout(300000) })).json();
      if (!r.ok) throw new Error('Telegram: ' + r.description);
    }
    run("INSERT INTO settings (key, value) VALUES ('files_backup_mark', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", mark);
    console.log(`Yuborildi: ${list.length} ta fayl, ${(size / 1048576).toFixed(1)} MB, ${n} qism`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

function restore(dir) {
  const { decrypt } = require('../src/offsite-backup');
  const out = path.join(dir, 'uploads'); fs.mkdirSync(out, { recursive: true });
  const tar = path.join(dir, 'fayllar.tar'); fs.writeFileSync(tar, '');
  for (const f of fs.readdirSync(dir).filter((x) => /^sonomedia-fayllar-.*\.enc$/.test(x)).sort()) fs.appendFileSync(tar, decrypt(fs.readFileSync(path.join(dir, f)), pw));
  execFileSync('tar', ['-xf', tar, '-C', out]); fs.rmSync(tar);
  console.log('Tayyor:', out);
}

const i = process.argv.indexOf('--ochish');
if (i > 0) restore(process.argv[i + 1]);
else send().then(() => process.exit(0), (e) => { console.error('Fayllar nusxasi:', e.message); process.exit(1); });
