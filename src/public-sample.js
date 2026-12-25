/**
 * Katalogda eshitiladigan namuna.
 *
 * Oddiy ovozlarda rozilik gapi va namuna BITTA yozuvda: egasi avval «Men, ism familiya, ushbu ovoz menga tegishli…»
 * deb o'qiydi. To'liq yozuv — rozilik dalili, uni faqat admin eshitadi (consent_path). Ochiq namuna uchun boshidagi
 * rozilik gapi kesib tashlanadi va alohida faylga yoziladi (voices.public_path).
 *
 * Kesish joyi: 1) nutqni matnga aylantirish bo'lsa — rozilik matnidagi oxirgi so'zdan keyin;
 *              2) bo'lmasa — rozilik matni uzunligiga eng yaqin pauza. Ism gapning eng boshida, shuning uchun
 *                 pauza bo'yicha kesilganda ham eshitilmaydi.
 * Fayl hali tayyor bo'lmasa yoki tayyorlab bo'lmasa — asl yozuv hech qachon berilmaydi.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { get, all, run } = require('./db');
const { absPath, DIRS } = require('./uploads');

const HEAD_S = 60;      // rozilik gapi shu vaqt ichida qidiriladi
const MIN_LEFT_S = 5;   // kesilgandan keyin kamida shuncha qolsin

/** Rozilik gapi namuna yozuvining ichidami (bitta fayl)? */
const combined = (v) => Boolean(v && v.consent_path && v.consent_path === v.sample_path);

/* ---------- So'zlarni solishtirish ---------- */
const CYR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p',
  р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 's', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: 'o', қ: 'q', ғ: 'g', ҳ: 'h' };
const norm = (w) => String(w || '').toLowerCase().replace(/[\u0400-\u04ff]/g, (c) => (c in CYR ? CYR[c] : '')).replace(/[^a-z0-9]/g, '');
const tokens = (text) => String(text || '').split(/\s+/).map(norm).filter(Boolean);
function similar(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const n = Math.max(a.length, b.length);
  if (n < 4) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return 1 - prev[b.length] / n >= 0.6;
}

/**
 * Aniqlangan so'zlardan rozilik gapi tugagan vaqt (soniya). null — aniqlab bo'lmadi.
 * words: [{ text, start, end }]
 */
function consentEnd(words, consentText) {
  const want = tokens(consentText);
  const said = words.map((w) => ({ ...w, n: norm(w.text) })).filter((w) => w.n);
  if (!want.length || !said.length) return null;
  const window = said.slice(0, Math.ceil(want.length * 1.7));
  const found = want.filter((t) => t.length > 3 && window.some((w) => similar(w.n, t))).length;
  if (found < want.filter((t) => t.length > 3).length * 0.35) return null; // rozilik gapiga o'xshamadi
  // Oxirgi so'zlardan (roziman / Uzbekistana …) eng oxirgi eshitilgani
  const from = Math.floor(want.length * 0.5);
  let end = null;
  for (const t of want.slice(-3).filter((x) => x.length > 3)) {
    for (let i = from; i < window.length; i++) if (similar(window[i].n, t) && (end === null || window[i].end > end)) end = window[i].end;
  }
  return end === null ? window[Math.min(want.length, window.length) - 1].end : end;
}

/** Pauzalar bo'yicha: rozilik matni uzunligiga eng yaqin pauza oxiri */
function pauseCut(silences, consentText, total) {
  const expect = Math.max(4, String(consentText || '').length / 13);
  const near = silences.filter((s) => s.start >= expect * 0.6 && s.start <= expect * 1.8)
    .sort((a, b) => Math.abs(a.start - expect) - Math.abs(b.start - expect))[0];
  let cut = near ? near.end - 0.1 : expect;
  if (total - cut < MIN_LEFT_S) cut = Math.max(Math.min(cut, expect * 0.6), total - MIN_LEFT_S);
  return cut;
}

/* ---------- Tayyorlash ---------- */
async function build(v) {
  const ff = require('./video/ffmpeg');
  const src = absPath(v.sample_path);
  if (!fs.existsSync(src)) return null;
  const total = await ff.decodedDuration(src);
  if (!total) return null;
  let cut = null; let how = 'pause';
  const stt = require('./dub/stt');
  if (stt.hasStt()) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-'));
    try {
      await ff.run(['-i', src, '-t', String(HEAD_S), '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', 'head.mp3'], tmp);
      cut = consentEnd(await stt.words(path.join(tmp, 'head.mp3')), v.consent_text);
      if (cut !== null) how = 'words';
    } catch (e) { console.error(`Ochiq namuna #${v.id}: nutq aniqlanmadi —`, e.message); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  }
  if (cut === null || total - cut < 2) { how = 'pause'; cut = pauseCut(await ff.silences(src), v.consent_text, total); }
  const name = crypto.randomBytes(16).toString('hex') + '.mp3';
  await ff.run(['-i', src, '-ss', cut.toFixed(2), '-vn', '-af', 'afade=t=in:d=0.08', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '128k', name], DIRS.audio);
  const rel = path.join('audio', name);
  const now = get('SELECT sample_path FROM voices WHERE id = ?', v.id);
  if (!now || now.sample_path !== v.sample_path) { fs.rmSync(absPath(rel), { force: true }); return null; }
  run('UPDATE voices SET public_path = ? WHERE id = ?', rel, v.id);
  console.log(`Ochiq namuna #${v.id}: boshidan ${cut.toFixed(1)} s kesildi (${how})`);
  return rel;
}

const inflight = new Map();
/** Hammaga eshittiriladigan faylning nisbiy yo'li; null — hozircha yo'q */
async function pathFor(v) {
  if (!combined(v)) return v.sample_path;
  if (v.public_path && fs.existsSync(absPath(v.public_path))) return v.public_path;
  if (!inflight.has(v.id)) inflight.set(v.id, build(v).catch((e) => { console.error(`Ochiq namuna #${v.id}:`, e.message); return null; }).finally(() => inflight.delete(v.id)));
  return inflight.get(v.id);
}

/** Server ishga tushganda: hali tayyorlanmagan namunalar (birma-bir) */
async function backfill() {
  for (const v of all("SELECT * FROM voices WHERE consent_path = sample_path AND public_path IS NULL AND status IN ('approved', 'pending', 'hidden')")) await pathFor(v);
}

module.exports = { combined, pathFor, backfill, consentEnd, pauseCut };
