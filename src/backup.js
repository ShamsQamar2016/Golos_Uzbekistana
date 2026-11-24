/**
 * Zaxira nusxa (backup): ma'lumotlar bazasi + yuklangan fayllar (audio, hujjatlar, videolar).
 *
 *   backups/2026-11-24_15-30-00/
 *     golos.db        — bazaning to'liq nusxasi (sayt ishlab turganda ham xavfsiz: VACUUM INTO)
 *     uploads/        — barcha yuklangan fayllar
 *     info.json       — qachon, nechta foydalanuvchi/ovoz, hajmi
 *
 * Eng oxirgi BACKUP_KEEP ta nusxa saqlanadi, eskilari o'chiriladi.
 */
const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');

const NAME_RE = /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/;

function stamp(d = new Date()) {
  // Toshkent vaqti (UTC+5) bilan nom: 2026-11-24_15-30-00
  const t = new Date(d.getTime() + 5 * 3600 * 1000).toISOString();
  return t.slice(0, 19).replace('T', '_').replace(/:/g, '-');
}

function dirSize(dir) {
  let total = 0;
  if (!fs.existsSync(dir)) return 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    total += e.isDirectory() ? dirSize(p) : fs.statSync(p).size;
  }
  return total;
}

function list() {
  if (!fs.existsSync(config.BACKUP_DIR)) return [];
  return fs.readdirSync(config.BACKUP_DIR)
    .filter((n) => NAME_RE.test(n))
    .sort()
    .reverse()
    .map((name) => {
      const dir = path.join(config.BACKUP_DIR, name);
      let info = {};
      try { info = JSON.parse(fs.readFileSync(path.join(dir, 'info.json'), 'utf8')); } catch { /* eski yoki chala nusxa */ }
      return { name, dir, ...info };
    });
}

/** Eski nusxalarni o'chiradi: faqat backups ichidagi, nomi sana ko'rinishidagi papkalar. */
function prune() {
  const keep = Math.max(1, config.BACKUP_KEEP);
  const all = list();
  for (const b of all.slice(keep)) {
    const target = path.resolve(config.BACKUP_DIR, b.name);
    if (path.dirname(target) === path.resolve(config.BACKUP_DIR) && NAME_RE.test(path.basename(target))) {
      fs.rmSync(target, { recursive: true, force: true });
    }
  }
}

/** Yangi zaxira nusxa yaratadi. db — node:sqlite DatabaseSync obyekti. */
function create(db, reason = 'manual') {
  fs.mkdirSync(config.BACKUP_DIR, { recursive: true });
  const name = stamp();
  const dir = path.join(config.BACKUP_DIR, name);
  fs.mkdirSync(dir);
  const dbFile = path.join(dir, 'golos.db');
  // VACUUM INTO — sayt ishlab turganda ham bazaning izchil (buzilmagan) nusxasini oladi
  db.exec(`VACUUM INTO '${dbFile.replace(/'/g, "''")}'`);
  if (fs.existsSync(config.UPLOAD_DIR)) {
    // Videolarning oraliq fayllari (AI rasm/klip) zaxiraga kirmaydi — faqat tayyor video va mijoz rasmlari
    const videoDir = path.join(config.UPLOAD_DIR, 'video') + path.sep;
    fs.cpSync(config.UPLOAD_DIR, path.join(dir, 'uploads'), {
      recursive: true,
      filter: (src) => !src.startsWith(videoDir) || fs.statSync(src).isDirectory() || /(^|[\\/])(result\.mp4|own_[^\\/]+)$/.test(src),
    });
  }
  const count = (sql) => { try { return db.prepare(sql).get().n; } catch { return null; } };
  const info = {
    created_at: new Date().toISOString(),
    reason,
    users: count('SELECT COUNT(*) AS n FROM users'),
    voices: count('SELECT COUNT(*) AS n FROM voices'),
    orders: count('SELECT COUNT(*) AS n FROM orders'),
    size_bytes: 0,
  };
  info.size_bytes = dirSize(dir);
  fs.writeFileSync(path.join(dir, 'info.json'), JSON.stringify(info, null, 2));
  prune();
  return { name, dir, ...info };
}

/** Oxirgi nusxadan BACKUP_EVERY_HOURS soat o'tgan bo'lsa — yangisini yaratadi. */
function autoBackup(db) {
  if (!config.AUTO_BACKUP) return null;
  const last = list()[0];
  const lastTime = last && last.created_at ? new Date(last.created_at).getTime() : 0;
  if (Date.now() - lastTime < config.BACKUP_EVERY_HOURS * 3600 * 1000) return null;
  try {
    const b = create(db, 'auto');
    console.log(`Zaxira nusxa yaratildi: ${b.dir}`);
    return b;
  } catch (err) {
    console.error('Zaxira nusxa xatosi:', err.message);
    require('./telegram').notifyAdmin(`⚠️ Avtomatik zaxira nusxa yaratilmadi: ${err.message}`);
    return null;
  }
}

module.exports = { create, list, autoBackup, prune, NAME_RE };
