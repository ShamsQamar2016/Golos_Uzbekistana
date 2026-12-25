/**
 * Синов нусхаси ичида (контейнерда) бажарилади:
 *   1) шифрланган ҳужжатлар docs.key билан очиладими (мазмуни чиқарилмайди);
 *   2) очиқ саҳифалар ва овоз намуналари жавоб берадими;
 *   3) жонли sonomedia.uz билан бир хил рўйхат кўринадими (фақат очиқ саҳифаларни ўқийди).
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite');
const ME = process.env.SINOV_URL || 'http://127.0.0.1:3000';
const LIVE = process.env.LIVE_URL ?? 'https://sonomedia.uz';
const db = new DatabaseSync(path.join(process.env.DATA_DIR, 'golos.db'), { readOnly: true });
let bad = 0;
const say = (ok, t) => { if (!ok) bad++; console.log(`${ok ? 'OK  ' : 'XATO'} ${t}`); };

const sd = require('../src/secure-docs');
const up = process.env.UPLOAD_DIR;
let docs = 0, docsBad = 0;
const dir = path.join(up, 'docs');
for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
  docs++;
  try { if (!sd.readFile(path.join(dir, f)).length) docsBad++; } catch { docsBad++; }
}
say(!docsBad, `maxfiy hujjatlar: ${docs} ta, ochilmadi ${docsBad} ta`);

const page = async (base, p) => {
  try {
    const r = await fetch(base + p, { redirect: 'manual', signal: AbortSignal.timeout(20000) });
    return { s: r.status, t: r.headers.get('content-type') || '', b: Buffer.from(await r.arrayBuffer()) };
  } catch (e) { return { s: 0, t: '', b: Buffer.alloc(0), e: e.message }; }
};
const ids = db.prepare("SELECT id FROM voices WHERE status = 'approved' ORDER BY id").all().map((r) => r.id);
const pages = ['/', '/?lang=ru', '/?lang=uz-cyrl', '/voices', '/famous', '/retro', '/afsonaviy', '/sinov', '/namunalar', '/video', '/dub', '/reklama',
  '/ovoz/reklama', '/ovoz/audiokitob', '/api-docs', '/login', '/register', '/oferta', '/maxfiylik', '/rules', '/aloqa', '/sitemap.xml', '/robots.txt',
  ...ids.map((i) => `/voices/${i}`)];
const voices = (b) => [...new Set([...b.toString().matchAll(/\/voices\/(\d+)/g)].map((m) => m[1]))].sort().join(',');
let same = 0; const diff = [];
for (const p of pages) {
  const [a, b] = await Promise.all([page(ME, p), LIVE ? page(LIVE, p) : null]);
  if (a.s === 0 || a.s >= 500) say(false, `${p} -> ${a.s} ${a.e || ''}`);
  if (!LIVE) continue;
  if (a.s === b.s && voices(a.b) === voices(b.b)) same++; else diff.push(`${p} (${a.s}/${b.s})`);
}
if (LIVE) console.log(`Jonli sayt bilan: ${same} ta sahifa bir xil${diff.length ? ', farqi: ' + diff.join(' ') : ''}`);
let snd = 0, sndBad = 0;
for (const i of ids) { const a = await page(ME, `/audio/${i}`); snd++; if (a.s !== 200 || !/^audio|^video|octet/.test(a.t) || a.b.length < 1000) sndBad++; }
say(!sndBad, `ovoz namunalari: ${snd} ta, ochilmadi ${sndBad} ta`);

const cl = {}; for (const k of ['TELEGRAM_BOT_TOKEN', 'RESEND_API_KEY', 'PAYME_KEY', 'ELEVENLABS_API_KEY', 'FAL_KEY', 'ANTHROPIC_API_KEY']) cl[k] = Boolean(process.env[k]);
say(!Object.values(cl).some(Boolean), 'sinov nusxasida tashqi kalit yo\'q (bot, pochta, to\'lov, AI)');
console.log(bad ? `XATOLAR: ${bad}` : 'HAMMASI JOYIDA');
process.exit(bad ? 1 : 0);
