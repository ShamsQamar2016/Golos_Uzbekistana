/**
 * «Qilingan ishlar» (/ishlar): o'zimiz qilgan videolar va ularning ovozlari.
 *  - Ro'yxat shu yerda (WORKS), matnlari src/i18n da (works.<id>.t, works.<id>.d), muqovalari public/img/ishlar da.
 *  - Video va ovoz fayllari katta, shuning uchun main'da emas, GitHub'ning «ishlar-fayllar» shoxida turadi.
 *    Server ularni bir marta yuklab oladi, sha256 bilan tekshiradi va DATA_DIR/ishlar da saqlaydi (zaxira nusxalarga kirmaydi).
 *  - Fayli hali kelmagan ish saytda ko'rinmaydi; bittasi ham bo'lmasa — bo'lim menyuda ham yo'q.
 *  - Yangi ish: faylni «ishlar-fayllar» shoxiga qo'yish, works-files.json (commit, hajm, sha256) va WORKS ga yozish.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('./config');

const DIR = path.join(config.DATA_DIR, 'ishlar');
const MEDIA = '/ishlar/media';
const MANIFEST = require('./works-files.json');
const LANGS = ['uz', 'ru']; // video va ovoz tili
const MAX_BYTES = 30 * 1024 * 1024;

const WORKS = [
  { id: 'etiketka', group: 'ads', tags: ['design', 'aivoice'] },
  { id: 'server', group: 'ads', tags: ['d3', 'aipic', 'aivoice'] },
  { id: 'agent', group: 'ads', tags: ['screen', 'aivoice'] },
  { id: 'toshbaqa', group: 'fx', tags: ['aivideo', 'aivoice'] },
  { id: 'damba', group: 'fx', tags: ['d3', 'aivideo', 'aivoice'] },
  { id: 'tilla', group: 'fx', tags: ['d3', 'music'] },
];
const GROUPS = ['ads', 'fx'];

const filesOf = (m) => Object.values(m.works).flatMap((w) => [w.video, w.voice]).filter(Boolean);
const have = (f) => { try { return fs.statSync(path.join(DIR, f.file)).size === f.size; } catch { return false; } };

/** Fayllari joyida bo'lgan ishlar: { id, group, tags, uz: {poster, video, sec, voice, voiceSec, peaks}, ru: {...} } */
let cache = null;
function list(manifest = MANIFEST) {
  if (cache && cache.manifest === manifest && Date.now() - cache.at < 60 * 1000) return cache.items;
  const items = WORKS.filter((w) => LANGS.every((l) => {
    const f = manifest.works[`${w.id}-${l}`];
    return f && [f.video, f.voice].filter(Boolean).every(have);
  })).map((w) => ({
    ...w,
    ...Object.fromEntries(LANGS.map((l) => {
      const { video, voice } = manifest.works[`${w.id}-${l}`];
      return [l, {
        poster: `/static/img/ishlar/${w.id}-${l}.webp`,
        video: `${MEDIA}/${video.file}`, sec: video.sec,
        ...(voice ? { voice: `${MEDIA}/${voice.file}`, voiceSec: voice.sec, peaks: voice.peaks } : {}),
      }];
    })),
  }));
  cache = { at: Date.now(), manifest, items };
  return items;
}
const reset = () => { cache = null; require('./features').reset(); };

let busy = null;
/** Yetishmayotgan fayllarni yuklab oladi. Qaytaradi: nechta yangi fayl olindi */
function sync(manifest = MANIFEST, fetchFn = fetch) {
  busy = busy || doSync(manifest, fetchFn).finally(() => { busy = null; });
  return busy;
}
async function doSync(manifest, fetchFn) {
  const files = filesOf(manifest);
  const need = files.filter((f) => !have(f));
  if (need.length) {
    if (!/^https:\/\/raw\.githubusercontent\.com\/ShamsQamar2016\/Golos_Uzbekistana\/[0-9a-f]{40}\/$/.test(manifest.base)) throw new Error('works-files.json: base xato');
    fs.mkdirSync(DIR, { recursive: true });
    const disk = fs.statfsSync(DIR);
    if (disk.bavail * disk.bsize < 1024 ** 3) throw new Error('diskda joy kam');
  }
  for (const f of need) {
    if (!/^[a-z0-9-]+\.(mp4|mp3)$/.test(f.file) || f.size > MAX_BYTES) throw new Error(`works-files.json: ${f.file} xato`);
    const res = await fetchFn(manifest.base + f.file, { signal: AbortSignal.timeout(5 * 60 * 1000) });
    if (!res.ok) throw new Error(`${f.file} yuklanmadi (${res.status})`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length !== f.size || crypto.createHash('sha256').update(buf).digest('hex') !== f.sha256) throw new Error(`${f.file} tekshiruvdan o'tmadi`);
    const tmp = path.join(DIR, 'yuklanmoqda.tmp');
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, path.join(DIR, f.file));
  }
  // Ro'yxatdan chiqqan eski fayllar
  if (fs.existsSync(DIR)) for (const f of fs.readdirSync(DIR)) if (!files.some((x) => x.file === f)) fs.rmSync(path.join(DIR, f), { force: true });
  reset();
  return need.length;
}

/** Server ishga tushganda: fonda oladi, bo'lmasa har 15 daqiqada qayta urinadi; 3-xatoda adminga xabar */
function start() {
  let fails = 0;
  const go = () => sync().then((n) => { if (n) console.log(`Qilingan ishlar: ${n} ta fayl olindi`); }, (e) => {
    fails += 1;
    console.error('Qilingan ishlar:', e.message);
    if (fails === 3) require('./telegram').notifyAdmin(`⚠️ «Qilingan ishlar» videolari serverga yuklanmadi: ${e.message.slice(0, 150)}`);
    setTimeout(go, 15 * 60 * 1000).unref();
  });
  setTimeout(go, 3000).unref();
}

/** Fayl nomida uning sha256 boshi bor: mazmuni o'zgarsa nomi ham o'zgaradi, brauzer uzoq eslab qolsa bo'ladi */
const media = require('express').static(DIR, { maxAge: '30d', immutable: true, index: false, redirect: false });

const clock = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

module.exports = { WORKS, GROUPS, LANGS, MEDIA, DIR, MANIFEST, list, sync, start, reset, media, clock };
