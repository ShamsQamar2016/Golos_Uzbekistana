/**
 * Video dublyaji: mijoz videosini (inglizcha / ruscha / o'zbekcha) boshqa tilga ovozlashtirish.
 *
 * Bosqichlar:
 *   1) yuklash -> nutqni matnga (kim gapirayotgani bilan) -> AI tarjima (bepul, pul yechilmaydi)
 *   2) mijoz tarjimani va har gapiruvchining ovozini ko'rib chiqadi, «Tasdiqlash» — pul yechiladi
 *   3) har gap tanlangan ovozda o'qiladi, o'z vaqtiga joylanadi; asl ovoz fonda pasaytiriladi (zakadr uslubi),
 *      musiqa va shovqin saqlanadi; xohlasa — lab sinxroni (yuzlar yangi nutqqa moslanadi)
 *
 * Narx daqiqasiga: oddiy — DUB_PRICE_PER_MIN, lab sinxroni bilan — DUB_LIPSYNC_PRICE_PER_MIN.
 * Ovoz egalariga ulush — har ovoz o'qigan matn bo'yicha (AI ovoz narxidan OWNER_SHARE_PERCENT).
 */
const fs = require('node:fs');
const path = require('node:path');
const { get, all, run, tx, changeBalance } = require('../db');
const config = require('../config');
const tts = require('../tts/service');
const providers = require('../tts/providers');
const ff = require('../video/ffmpeg');
const stt = require('./stt');

const DUB_DIR = path.join(config.UPLOAD_DIR, 'dub');
fs.mkdirSync(DUB_DIR, { recursive: true });

// Qaysi tildan qaysi tilga
const PAIRS = { en: ['uz', 'uz-cyrl', 'ru'], ru: ['uz', 'uz-cyrl'], uz: ['ru'] };
const SRC_LANGS = Object.keys(PAIRS);

class DubError extends Error {
  constructor(code, status = 400, detail) { super(detail || code); this.code = code; this.status = status; }
}

const dirOf = (id) => path.join(DUB_DIR, String(Number(id)));
const segmentsOf = (p) => { try { const s = JSON.parse(p.segments || '[]'); return Array.isArray(s) ? s : []; } catch { return []; } };
const speakersOf = (p) => { try { const s = JSON.parse(p.speakers || '[]'); return Array.isArray(s) ? s : []; } catch { return []; } };

/** Eng uzun video (soniya): oddiy — 10 daqiqa, VIP — 30 daqiqa */
/** multer fayl nomini latin1 deb o'qiydi — kirill va boshqa harflar buzilmasin */
function fileTitle(file) {
  const raw = String((file && file.originalname) || '');
  if (!/[\u0080-\u00ff]/.test(raw) || /[^\u0000-\u00ff]/.test(raw)) return raw;
  const s = Buffer.from(raw, 'latin1').toString('utf8');
  return s.includes('\ufffd') ? raw : s;
}

function maxSeconds(userId) {
  const u = get('SELECT video_vip_max_s FROM users WHERE id = ?', Number(userId) || 0);
  return u && u.video_vip_max_s > 0 ? config.DUB_MAX_MIN_VIP * 60 : config.DUB_MAX_MIN * 60;
}

/** Ovozlashtirish uchun yaroqli ovozlar (video bilan bir xil: AI ruxsati bor, bola va afsonaviy emas) */
const voices = () => require('../video/service').narratorVoices();
function voiceOk(id) {
  if (!id) return null;
  const v = tts.aiVoice(id);
  return v && v.category !== 'legend' ? v : null;
}

/** Narx: daqiqasiga, eng kami DUB_MIN_CENTS */
function priceFor(durationS, lipsync) {
  const rate = lipsync ? config.DUB_LIPSYNC_PRICE_PER_MIN : config.DUB_PRICE_PER_MIN;
  return Math.max(config.DUB_MIN_CENTS, Math.round((rate * Number(durationS)) / 60));
}

/** Narx va ovoz egalari ulushi (har ovoz qancha matn o'qiydi) */
function quote(p) {
  const segs = segmentsOf(p);
  const spk = speakersOf(p);
  const usage = new Map();
  for (const s of segs) {
    const sp = spk.find((x) => x.id === s.speaker);
    const v = voiceOk(sp && sp.voice_id);
    const n = String(s.translation || '').length;
    if (!v || !n) continue;
    const u = usage.get(v.id) || { voice: v, chars: 0 };
    u.chars += n; usage.set(v.id, u);
  }
  const split = [...usage.values()].map((u) => ({ voice_id: u.voice.id, title: u.voice.title, chars: u.chars, cents: tts.priceFor(u.voice, u.chars) }));
  const total = priceFor(p.duration_s, p.lipsync);
  return { total, split, minutes: Math.round((p.duration_s / 60) * 10) / 10, plain: priceFor(p.duration_s, false), withLip: priceFor(p.duration_s, true) };
}

/* ---------------- 1) Yuklash va tayyorlash ---------------- */

/**
 * Yuklangan videodan loyiha. file — multer fayli (diskda). Pul yechilmaydi.
 * Qaytaradi: loyiha id
 */
async function create({ userId, file, title, src, dst, lipsync }) {
  const srcLang = SRC_LANGS.includes(src) ? src : 'en';
  const dstLang = PAIRS[srcLang].includes(dst) ? dst : PAIRS[srcLang][0];
  const today = get("SELECT COUNT(*) AS n FROM dub_projects WHERE user_id = ? AND created_at > datetime('now', '-1 day')", userId).n;
  if (today >= config.DUB_PER_DAY) throw new DubError('DAY_LIMIT', 429);
  const durationS = await ff.duration(path.basename(file.path), path.dirname(file.path));
  if (!durationS || durationS < 1) throw new DubError('BAD_VIDEO');
  if (durationS > maxSeconds(userId) + 1) throw new DubError('TOO_LONG', 400, String(Math.round(maxSeconds(userId) / 60)));
  // Suiiste'moldan himoya: balansda kamida narxning yarmi bo'lsin (tarjima bepul qilinadi)
  const bal = get('SELECT balance_cents FROM users WHERE id = ?', userId).balance_cents;
  if (bal < Math.ceil(priceFor(durationS, false) * 0.5)) throw new DubError('INSUFFICIENT_FUNDS', 402);
  const r = run(
    `INSERT INTO dub_projects (user_id, title, src_lang, dst_lang, duration_s, lipsync, status, rights_at)
     VALUES (?, ?, ?, ?, ?, ?, 'transcribing', datetime('now'))`,
    userId, String(title || fileTitle(file) || 'Video').replace(/\.[a-z0-9]+$/i, '').slice(0, 120), srcLang, dstLang,
    Math.round(durationS * 100) / 100, lipsync ? 1 : 0,
  );
  const id = Number(r.lastInsertRowid);
  fs.mkdirSync(dirOf(id), { recursive: true });
  fs.renameSync(file.path, path.join(dirOf(id), 'source' + (path.extname(file.originalname || '').toLowerCase() || '.mp4')));
  setImmediate(() => prepare(id).catch((err) => console.error(`Dub #${id} prepare:`, err.message)));
  return id;
}

const sourceOf = (id) => {
  const f = fs.readdirSync(dirOf(id)).find((x) => x.startsWith('source.'));
  return f || null;
};

/** Nutqni matnga + tarjima. Xato bo'lsa — loyiha «xato» (pul yechilmagan). */
async function prepare(id) {
  const p = get('SELECT * FROM dub_projects WHERE id = ?', id);
  if (!p || p.status !== 'transcribing') return;
  const cwd = dirOf(id);
  try {
    progress(id, 'dub.p_listen');
    await ff.run(['-i', sourceOf(id), '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', 'speech_src.mp3'], cwd);
    const segs = await stt.transcribe(path.join(cwd, 'speech_src.mp3'), p.src_lang, p.duration_s);
    progress(id, 'dub.p_translate');
    let out = await stt.translate(segs, p.src_lang, p.dst_lang);
    if (p.dst_lang === 'uz-cyrl') {
      const { fixScript } = require('../assistant');
      out = out.map((s) => ({ ...s, translation: fixScript(s.translation) }));
    }
    // Gapiruvchilar: har biriga boshqa ovoz (mijoz o'zgartira oladi)
    const ids = [...new Set(out.map((s) => s.speaker))];
    const list = voices().sort((a, b) => a.ai_price_cents - b.ai_price_cents);
    const speakers = ids.map((sid, k) => ({ id: sid, name: String(k + 1), voice_id: list.length ? list[k % list.length].id : null }));
    run("UPDATE dub_projects SET segments = ?, speakers = ?, status = 'review', progress = NULL WHERE id = ? AND status = 'transcribing'",
      JSON.stringify(out), JSON.stringify(speakers), id);
    fs.rm(path.join(cwd, 'speech_src.mp3'), { force: true }, () => {});
  } catch (err) {
    console.error(`Dub #${id} prepare failed:`, err.message);
    run("UPDATE dub_projects SET status = 'failed', error = ?, finished_at = datetime('now') WHERE id = ?", String(err.code || 'PREPARE') + ': ' + String(err.message).slice(0, 400), id);
  }
}

/* ---------------- 2) Ko'rib chiqish ---------------- */

/** Mijoz tarjimani, ovozlarni, lab sinxronini o'zgartirdi */
function saveReview(p, { translations, speakers, lipsync, title }) {
  if (p.status !== 'review') throw new DubError('BAD_STATE');
  const fields = {};
  if (translations) {
    const segs = segmentsOf(p).map((s, i) => (translations[i] !== undefined ? { ...s, translation: String(translations[i]).trim().slice(0, 600) } : s));
    fields.segments = JSON.stringify(segs);
  }
  if (speakers) {
    fields.speakers = JSON.stringify(speakersOf(p).map((s, i) => {
      const o = speakers[i] || {};
      const name = o.name !== undefined ? String(o.name).replace(/\s+/g, ' ').trim().slice(0, 40) || s.name : s.name;
      const vid = o.voice_id === undefined ? s.voice_id : voiceOk(o.voice_id) ? Number(o.voice_id) : null;
      const effect = o.effect === undefined ? s.effect || null : providers.EFFECTS[o.effect] ? o.effect : null;
      return { ...s, name, voice_id: vid, effect };
    }));
  }
  if (lipsync !== undefined) fields.lipsync = lipsync ? 1 : 0;
  if (title !== undefined && String(title).trim()) fields.title = String(title).trim().slice(0, 120);
  if (!Object.keys(fields).length) return;
  run(`UPDATE dub_projects SET ${Object.keys(fields).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...Object.values(fields), p.id);
}

/** «Tasdiqlash»: pul yechiladi, navbatga */
function startRender(id, userId) {
  tx(() => {
    const p = get('SELECT * FROM dub_projects WHERE id = ? AND user_id = ?', Number(id), userId);
    if (!p || p.status !== 'review') throw new DubError('BAD_STATE');
    if (!segmentsOf(p).some((s) => s.translation)) throw new DubError('NO_SPEECH');
    const q = quote(p);
    try {
      changeBalance(userId, -q.total, 'dub', `Dublyaj #${p.id} — ${q.minutes} daq${p.lipsync ? ', lab sinxroni' : ''}`);
    } catch (err) {
      if (err.code === 'INSUFFICIENT_FUNDS') throw new DubError('INSUFFICIENT_FUNDS', 402);
      throw err;
    }
    run(`UPDATE dub_projects SET status = 'queued', paid_cents = ?, voice_split = ?, progress = NULL, error = NULL, cancel_requested = 0 WHERE id = ?`,
      q.total, JSON.stringify(q.split.map((x) => ({ voice_id: x.voice_id, cents: x.cents }))), p.id);
  });
  kick();
}

/* ---------------- 3) Tayyorlash ---------------- */

function progress(id, key, vars = {}) {
  run('UPDATE dub_projects SET progress = ? WHERE id = ?', JSON.stringify({ key, ...vars }), id);
}

function failAndRefund(id, error, cents) {
  return tx(() => {
    const r = run("UPDATE dub_projects SET status = 'failed', error = ?, finished_at = datetime('now') WHERE id = ? AND status NOT IN ('failed', 'done')", String(error).slice(0, 500), id);
    if (r.changes !== 1) return false;
    const p = get('SELECT user_id FROM dub_projects WHERE id = ?', id);
    if (cents > 0) changeBalance(p.user_id, cents, 'dub_refund', `Dublyaj #${id}`);
    return true;
  });
}

class StopError extends Error {}
const stopAsked = (id) => Boolean((get('SELECT cancel_requested AS c FROM dub_projects WHERE id = ?', id) || {}).c);

/** «To'xtatish»: navbatda — pul to'liq qaytadi; tayyorlanayotgan — bajarilmagan qism puli qaytadi */
function requestStop(p) {
  if (p.status === 'transcribing' || p.status === 'review') {
    run("UPDATE dub_projects SET status = 'failed', error = 'stopped: user (before payment)', finished_at = datetime('now') WHERE id = ?", p.id);
    return 'stopped';
  }
  if (p.status === 'queued') return failAndRefund(p.id, 'stopped: user (queued)', p.paid_cents) ? 'stopped' : false;
  if (p.status === 'rendering') { run('UPDATE dub_projects SET cancel_requested = 1 WHERE id = ?', p.id); return 'stopping'; }
  return false;
}

const MAX_ACTIVE = Number(process.env.DUB_MAX_ACTIVE) || 2;
const active = new Set();
function kick() {
  while (active.size < MAX_ACTIVE) {
    const ids = [...active];
    const next = get(`SELECT id FROM dub_projects WHERE status = 'queued'${ids.length ? ` AND id NOT IN (${ids.map(() => '?').join(',')})` : ''} ORDER BY id LIMIT 1`, ...ids);
    if (!next) return;
    active.add(next.id);
    render(next.id).catch((err) => console.error(`Dub #${next.id}:`, err.message)).finally(() => { active.delete(next.id); setImmediate(kick); });
  }
}

async function parallel(items, limit, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const k = i++; await fn(items[k], k); }
  }));
}

/** Faylda audio yo'lak bormi */
function hasAudio(file, cwd) {
  return new Promise((resolve) => {
    const p = require('node:child_process').spawn(ff.bin(), ['-hide_banner', '-i', file], { cwd, windowsHide: true });
    let out = '';
    p.stderr.on('data', (d) => { out += d; });
    p.on('error', () => resolve(false));
    p.on('close', () => resolve(/Stream #\d+:\d+.*Audio:/.test(out)));
  });
}

async function render(id) {
  run("UPDATE dub_projects SET status = 'rendering', started_at = COALESCE(started_at, datetime('now')) WHERE id = ?", id);
  const p = get('SELECT * FROM dub_projects WHERE id = ?', id);
  const cwd = dirOf(id);
  const src = sourceOf(id);
  const segs = segmentsOf(p).filter((s) => String(s.translation || '').trim()).sort((a, b) => a.start - b.start);
  const spk = speakersOf(p);
  const total = p.duration_s;
  const units = { total: segs.length + (p.lipsync ? 3 : 0), done: 0 };
  const guard = () => { if (stopAsked(id)) throw new StopError('stopped'); };
  try {
    if (!src) throw new Error('source file missing');
    // a) Har gap — o'z ovozida, o'z vaqtiga sig'diriladi (sig'masa — 1.35 martagacha tezlashtiriladi)
    const voiceFor = (s) => { const x = spk.find((y) => y.id === s.speaker); return voiceOk(x && x.voice_id) || voiceOk((spk.find((y) => y.voice_id) || {}).voice_id); };
    const used = new Map();
    for (const s of segs) { const v = voiceFor(s); if (v) used.set(v.id, v); }
    for (const v of used.values()) await providers.voiceIdFor(v).catch((e) => console.error("Klon oldindan tayyorlanmadi (zaxira ishlaydi):", e.message));
    let done = 0;
    await parallel(segs, 3, async (s, i) => {
      const slot = Math.max(0.4, (segs[i + 1] ? segs[i + 1].start : total) - s.start);
      s.slot = slot;
      s.file = `seg_${i}.wav`;
      const v = voiceFor(s);
      if (!v) { await ff.silence(s.file, slot, cwd); return; }
      guard();
      const sp = spk.find((y) => y.id === s.speaker);
      const out = await providers.speak(v, s.translation, { effect: sp && sp.effect ? sp.effect : null });
      const raw = `raw_${i}${out.ext}`;
      fs.writeFileSync(path.join(cwd, raw), out.buffer);
      const d = await ff.duration(raw, cwd);
      const tempo = d > slot ? Math.min(1.35, d / slot) : 1;
      const af = [tempo > 1.01 ? `atempo=${tempo.toFixed(3)}` : null, `apad=whole_dur=${slot.toFixed(3)}`].filter(Boolean).join(',');
      await ff.run(['-i', raw, '-af', af, '-t', slot.toFixed(3), '-ar', '44100', '-ac', '2', '-c:a', 'pcm_s16le', s.file], cwd);
      fs.rm(path.join(cwd, raw), { force: true }, () => {});
      units.done++;
      progress(id, 'dub.p_voice', { n: ++done, of: segs.length });
    });

    // b) Yangi nutq yo'lagi: boshidagi sukunat + har gap o'z o'rnida
    guard();
    progress(id, 'dub.p_mix');
    const first = segs.length ? segs[0].start : total;
    if (first > 0.05) await ff.silence('lead.wav', first, cwd);
    const list = [first > 0.05 ? 'lead.wav' : null, ...segs.map((s) => s.file)].filter(Boolean);
    fs.writeFileSync(path.join(cwd, 'speech.txt'), list.map((f) => `file '${f}'`).join('\n'));
    await ff.run(['-f', 'concat', '-safe', '0', '-i', 'speech.txt', '-c:a', 'pcm_s16le', 'speech.wav'], cwd);

    // c) Lab sinxroni (ixtiyoriy): video bo'laklarga bo'linib, har biri yangi nutqqa moslanadi
    let videoIn = src;
    let lipFailed = false;
    if (p.lipsync) {
      try {
        guard();
        videoIn = await lipsyncVideo(id, src, 'speech.wav', total, cwd, guard);
        units.done += 3;
      } catch (err) {
        if (err instanceof StopError) throw err;
        console.error(`Dub #${id} lipsync:`, err.message);
        lipFailed = true;
        videoIn = src;
      }
    }

    // d) Aralashtirish: asl ovoz nutq paytida pasayadi (musiqa va shovqin qoladi), ustiga yangi nutq
    guard();
    progress(id, 'dub.p_final');
    const audio = await hasAudio(src, cwd);
    const duck = config.DUB_DUCK_RATIO;
    const filter = audio
      ? `[1:a]aresample=44100,aformat=channel_layouts=stereo,asplit=2[sp][sc];[0:a]aresample=44100,aformat=channel_layouts=stereo,volume=${config.DUB_ORIGINAL_VOLUME}[bg];`
        + `[bg][sc]sidechaincompress=threshold=0.01:ratio=${duck}:attack=15:release=400[duck];[duck][sp]amix=inputs=2:normalize=0:duration=first[a]`
      : '[1:a]aresample=44100,aformat=channel_layouts=stereo[a]';
    await ff.heavy(() => ff.run(['-i', src, '-i', 'speech.wav', ...(videoIn !== src ? ['-i', videoIn] : []),
      '-filter_complex', filter, '-map', videoIn !== src ? '2:v:0' : '0:v:0', '-map', '[a]',
      '-c:v', videoIn !== src ? 'libx264' : 'copy', ...(videoIn !== src ? ['-preset', 'veryfast', '-threads', '1'] : []),
      '-c:a', 'aac', '-b:a', '160k', '-t', total.toFixed(2), '-movflags', '+faststart', 'result.mp4'], cwd));

    // Oraliq fayllar
    for (const f of fs.readdirSync(cwd)) {
      if (/^(seg_\d+|raw_\d+\S*|lead)\.wav$|^speech\.(txt|wav)$|^lip_|^chunk_|^lipsynced\.mp4$|^lip\.txt$/.test(f)) fs.rmSync(path.join(cwd, f), { force: true });
    }
    tx(() => {
      run("UPDATE dub_projects SET status = 'done', progress = NULL, finished_at = datetime('now'), error = ? WHERE id = ?", lipFailed ? 'lipsync failed (refunded)' : null, id);
      let split = [];
      try { split = JSON.parse(p.voice_split || '[]'); } catch { split = []; }
      for (const x of split) {
        const v = get('SELECT owner_id FROM voices WHERE id = ?', Number(x.voice_id));
        const share = Math.floor((Number(x.cents) * config.OWNER_SHARE_PERCENT) / 100);
        if (v && share > 0) changeBalance(v.owner_id, share, 'tts_earning', `Dublyaj #${id}`);
      }
      if (lipFailed) {
        const diff = Math.max(0, p.paid_cents - priceFor(p.duration_s, false));
        if (diff > 0) changeBalance(p.user_id, diff, 'dub_refund', `Dublyaj #${id} — lab sinxroni`);
      }
    });
    require('../telegram').notifyAdmin(`🎬 Dublyaj #${id} tayyor (${p.src_lang}→${p.dst_lang}, ${Math.round(p.duration_s)} s): ${p.title}`);
    require('../telegram-tts').notifyUser(p.user_id, 'n_dub_done', { id, title: p.title });
  } catch (err) {
    if (err instanceof StopError || stopAsked(id)) {
      const left = units.total ? Math.max(0, 1 - units.done / units.total) : 1;
      const refund = Math.floor(p.paid_cents * left);
      failAndRefund(id, `stopped: user (${units.done}/${units.total})`, refund);
      run('UPDATE dub_projects SET progress = ? WHERE id = ?', JSON.stringify({ key: 'dub.p_stopped', refund_cents: refund }), id);
      require('../telegram').notifyAdmin(`⏹ Dublyaj #${id} to'xtatildi, qaytarildi: $${(refund / 100).toFixed(2)}`);
      return;
    }
    console.error(`Dub #${id} render failed:`, err.message);
    failAndRefund(id, err.message, p.paid_cents);
    require('../telegram').notifyAdmin(`⚠️ Dublyaj #${id} xato bilan tugadi, pul qaytarildi: ${String(err.message).slice(0, 300)}`);
  }
}

/** Lab sinxroni: video 60 soniyalik bo'laklarga bo'linadi, har biri fal.ai da yangi nutqqa moslanadi, keyin qayta ulanadi. */
async function lipsyncVideo(id, src, speech, total, cwd, guard) {
  const ai = require('../video/ai');
  if (!ai.hasFal()) throw new Error('fal.ai key missing');
  const CH = 60;
  const parts = [];
  for (let t = 0, k = 0; t < total - 0.05; t += CH, k++) {
    guard();
    progress(id, 'dub.p_lipsync', { n: k + 1, of: Math.ceil(total / CH) });
    const len = Math.min(CH, total - t);
    const v = `chunk_${k}.mp4`; const a = `chunk_${k}.wav`; const o = `lip_${k}.mp4`;
    await ff.heavy(() => ff.run(['-ss', t.toFixed(2), '-i', src, '-t', len.toFixed(2), '-an', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-preset', 'veryfast', '-threads', '1', v], cwd));
    await ff.run(['-ss', t.toFixed(2), '-i', speech, '-t', len.toFixed(2), '-c:a', 'pcm_s16le', a], cwd);
    const buf = await ai.lipsync({ videoBuffer: fs.readFileSync(path.join(cwd, v)), audioBuffer: fs.readFileSync(path.join(cwd, a)), audioMime: 'audio/wav' });
    fs.writeFileSync(path.join(cwd, o), buf);
    parts.push(o);
  }
  fs.writeFileSync(path.join(cwd, 'lip.txt'), parts.map((f) => `file '${f}'`).join('\n'));
  await ff.heavy(() => ff.run(['-f', 'concat', '-safe', '0', '-i', 'lip.txt', '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-threads', '1', 'lipsynced.mp4'], cwd));
  return 'lipsynced.mp4';
}

/** Sayt qayta ishga tushganda: yarim qolgan ishlar davom etadi */
function resume() {
  for (const p of all("SELECT id FROM dub_projects WHERE status = 'transcribing'")) setImmediate(() => prepare(p.id).catch(() => {}));
  run("UPDATE dub_projects SET status = 'queued' WHERE status = 'rendering'");
  kick();
}

function forUser(id, user) {
  const p = get('SELECT * FROM dub_projects WHERE id = ?', Number(id));
  if (!p || (p.user_id !== user.id && user.role !== 'admin')) return null;
  return p;
}

/** Taxminiy tayyorlanish (soniya): oddiy — video uzunligining ~2 barobari, lab sinxroni — ~10 barobari */
const etaSeconds = (p) => Math.round(Number(p.duration_s) * (p.lipsync ? 10 : 2) + 60);

module.exports = {
  fileTitle,
  PAIRS, SRC_LANGS, DubError, dirOf, segmentsOf, speakersOf, maxSeconds, voices, priceFor, quote,
  create, prepare, saveReview, startRender, requestStop, kick, resume, forUser, etaSeconds, render,
};
