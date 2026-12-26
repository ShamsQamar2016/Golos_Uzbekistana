/**
 * Android ilovaning o'rnatish fayli saytning o'zida turadi: /ilova/golos-uzbekistana.apk
 *  - Qaysi versiya kerakligi src/app-release.json da. Server uni bir marta yuklab oladi, tekshiradi va DATA_DIR/ilova da saqlaydi.
 *  - Yangi versiya: app-release.json dagi version va url almashtiriladi — sayt yangi faylni o'zi oladi, eskisini o'chiradi, manzil o'zgarmaydi.
 *  - Yangi fayl yuklanmasa yoki tekshiruvdan o'tmasa — avvalgisi o'z joyida qoladi.
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const config = require('./config');
const { get, run } = require('./db');

const DIR = path.join(config.DATA_DIR, 'ilova');
const PUBLIC_PATH = '/ilova/golos-uzbekistana.apk';
const MAX_BYTES = 300 * 1024 * 1024;
const RELEASE = require('./app-release.json');

/** Hozir tarqatilayotgan fayl: { version, url, file, size, sha256 } yoki null */
let cached;
function current() {
  if (cached !== undefined) return cached;
  cached = null;
  try {
    const c = JSON.parse((get("SELECT value FROM settings WHERE key = 'app_file'") || {}).value || 'null');
    if (c && fs.statSync(path.join(DIR, c.file)).size === c.size) cached = c;
  } catch { /* fayl yo'q — tugma ko'rinmaydi */ }
  return cached;
}

/** APK (zip) ichidan bitta kichik faylni o'qiydi; fayl to'liq xotiraga olinmaydi */
function zipEntry(file, name) {
  const fd = fs.openSync(file, 'r');
  try {
    const read = (pos, len) => { const b = Buffer.alloc(len); if (fs.readSync(fd, b, 0, len, pos) !== len) throw new Error('fayl chala'); return b; };
    const size = fs.fstatSync(fd).size;
    const tail = read(Math.max(0, size - 65557), Math.min(size, 65557));
    const e = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
    if (e < 0) throw new Error('APK oxiri topilmadi');
    const dir = read(tail.readUInt32LE(e + 16), tail.readUInt32LE(e + 12));
    for (let p = 0; p + 46 <= dir.length && dir.readUInt32LE(p) === 0x02014b50;) {
      const n = dir.readUInt16LE(p + 28);
      if (dir.toString('utf8', p + 46, p + 46 + n) === name) {
        const at = dir.readUInt32LE(p + 42); const head = read(at, 30);
        const body = read(at + 30 + head.readUInt16LE(26) + head.readUInt16LE(28), dir.readUInt32LE(p + 20));
        return dir.readUInt16LE(p + 10) === 8 ? zlib.inflateRawSync(body) : body;
      }
      p += 46 + n + dir.readUInt16LE(p + 30) + dir.readUInt16LE(p + 32);
    }
    throw new Error(`${name} topilmadi`);
  } finally { fs.closeSync(fd); }
}
/** Haqiqatan bizning ilovamiz va kutilgan versiyami */
function verify(file, rel) {
  const m = zipEntry(file, 'AndroidManifest.xml');
  const has = (s) => m.includes(Buffer.from(s, 'utf16le')) || m.includes(Buffer.from(s, 'utf8'));
  if (!has(rel.package)) throw new Error('bu boshqa ilova');
  if (!has(rel.version)) throw new Error(`versiya ${rel.version} emas`);
}

let busy = null;
/** Kerakli versiya hali olinmagan bo'lsa — yuklab oladi. true — yangi fayl qo'yildi */
function sync(rel = RELEASE, fetchFn = fetch) {
  busy = busy || doSync(rel, fetchFn).finally(() => { busy = null; });
  return busy;
}
async function doSync(rel, fetchFn) {
  const now = current();
  if (now && now.url === rel.url && now.version === rel.version) return false;
  if (!/^\d+(\.\d+)*$/.test(rel.version) || !/^https:\/\/expo\.dev\/artifacts\/eas\/[\w-]+\.apk$/.test(rel.url)) throw new Error('app-release.json xato');
  fs.mkdirSync(DIR, { recursive: true });
  const disk = fs.statfsSync(DIR);
  if (disk.bavail * disk.bsize < 1024 ** 3) throw new Error('diskda joy kam');
  const tmp = path.join(DIR, 'yuklanmoqda.tmp');
  try {
    const res = await fetchFn(rel.url, { signal: AbortSignal.timeout(20 * 60 * 1000) });
    if (!res.ok || !res.body) throw new Error(`yuklab bo'lmadi (${res.status})`);
    const want = Number(res.headers.get('content-length')) || 0;
    const sha = crypto.createHash('sha256'); let size = 0;
    await pipeline(Readable.fromWeb(res.body), async function* count(src) {
      for await (const b of src) { size += b.length; if (size > MAX_BYTES) throw new Error('fayl juda katta'); sha.update(b); yield b; }
    }, fs.createWriteStream(tmp));
    if (want && !res.headers.get('content-encoding') && want !== size) throw new Error('fayl chala keldi');
    verify(tmp, rel);
    const sha256 = sha.digest('hex');
    const file = `golos-uzbekistana-${rel.version}-${sha256.slice(0, 8)}.apk`;
    fs.renameSync(tmp, path.join(DIR, file));
    const next = { version: rel.version, url: rel.url, file, size, sha256 };
    run("INSERT INTO settings (key, value) VALUES ('app_file', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify(next));
    cached = next;
    for (const f of fs.readdirSync(DIR)) if (f !== file) fs.rmSync(path.join(DIR, f), { force: true });
    console.log(`Ilova fayli saytga qo'yildi: ${rel.version}, ${size} bayt, sha256 ${sha256}`);
    return true;
  } finally { fs.rmSync(tmp, { force: true }); }
}

/** Server ishga tushganda: fonda oladi, bo'lmasa har 15 daqiqada qayta urinadi; 3-xatoda adminga xabar */
function start() {
  let fails = 0;
  const go = () => sync().catch((e) => {
    fails += 1;
    console.error('Ilova fayli:', e.message);
    if (fails === 3) require('./telegram').notifyAdmin(`⚠️ Ilovaning ${RELEASE.version} fayli saytga yuklanmadi: ${e.message.slice(0, 150)}`);
    setTimeout(go, 15 * 60 * 1000).unref();
  });
  setTimeout(go, 5000).unref();
}

/** Saytdagi tugma manzili: admin qo'ygan havola (masalan, Google Play) ustun, bo'lmasa — saytdagi fayl */
const adminUrl = () => (get("SELECT value FROM settings WHERE key = 'android_app_url'") || {}).value || '';
const buttonUrl = () => adminUrl() || (current() ? PUBLIC_PATH : '');

function download(req, res, next) {
  const c = current();
  if (!c) return next();
  res.set({
    'Content-Type': 'application/vnd.android.package-archive',
    'Content-Disposition': `attachment; filename="golos-uzbekistana-${c.version}.apk"`,
    'Cache-Control': 'no-cache',
    'X-Robots-Tag': 'noindex',
  });
  res.sendFile(c.file, { root: DIR, cacheControl: false }, (e) => { if (e && !res.headersSent) next(e); });
}

module.exports = { start, sync, current, adminUrl, buttonUrl, download, PUBLIC_PATH, DIR };
