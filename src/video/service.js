/**
 * Video yaratish: g'oya -> ssenariy (bepul ko'rib chiqish) -> tasdiqlash (paket narxi) -> tayyor video.
 *
 * Sifat paketlari (narx ichida hammasi: AI ssenariy, rasmlar, harakat, ovoz, musiqa):
 *   economy  — Claude Haiku ssenariy, FLUX schnell rasmlar, jonli slayd (saytning o'zida)
 *   standard — Claude Sonnet ssenariy, FLUX dev rasmlar, Kling standard AI harakat (720p)
 *   pro      — Claude Opus ssenariy, FLUX pro rasmlar, Kling pro AI harakat (1080p)
 *
 * Mijoz hech qanday kalit olmaydi: barcha AI xizmatlar saytning kalitlari bilan ishlaydi.
 * Pul faqat "Tasdiqlash" bosilganda yechiladi; video chiqmasa — to'liq qaytadi.
 */
const fs = require('node:fs');
const path = require('node:path');
const { get, all, run, tx, changeBalance } = require('../db');
const config = require('../config');
const tts = require('../tts/service');
const providers = require('../tts/providers');
const ai = require('./ai');
const ff = require('./ffmpeg');

const VIDEO_DIR = path.join(config.UPLOAD_DIR, 'video');
const MUSIC_DIR = path.join(config.UPLOAD_DIR, 'music');
fs.mkdirSync(VIDEO_DIR, { recursive: true });

const TIERS = ['economy', 'standard', 'pro'];
const ASPECTS = ['9:16', '16:9', '1:1'];
const DURATIONS = [15, 30, 60];
const LANGS = ['uz', 'uz-cyrl', 'ru'];
const MOODS = ['kids', 'happy', 'calm', 'epic', 'corporate'];
// AI klip 5 soniyalik bo'lgani uchun sahna ham ~5 soniya
const SCENES_FOR = { 15: 3, 30: 6, 60: 12 };
const IMAGE_EXT = ['.jpg', '.jpeg', '.png', '.webp'];
const MUSIC_EXT = ['.mp3', '.m4a', '.ogg', '.wav'];

class VideoError extends Error {
  constructor(code, status = 400, detail) {
    super(detail || code);
    this.code = code;
    this.status = status;
  }
}

/** Paket narxi (sentda). */
function packagePrice(tier, duration) {
  const list = config.VIDEO_PRICES[tier] || config.VIDEO_PRICES.economy;
  return list[Math.max(0, DURATIONS.indexOf(Number(duration)))];
}
function priceTable() {
  return Object.fromEntries(TIERS.map((t) => [t, Object.fromEntries(DURATIONS.map((d) => [d, packagePrice(t, d)]))]));
}

/** Ovozlashtirish uchun yaroqli ovozlar: AI ruxsati bor, bola va afsonaviy ovozlar emas. */
function narratorVoices() {
  return all(
    `SELECT v.id, v.title, v.gender, v.age_group, v.ai_price_cents FROM voices v JOIN users u ON u.id = v.owner_id
     WHERE v.status = 'approved' AND v.ai_consent = 1 AND v.ai_enabled = 1 AND v.is_minor = 0
       AND v.category != 'legend' AND u.is_blocked = 0 ORDER BY v.category = 'famous' DESC, v.title`,
  );
}
function narrator(voiceId) {
  if (!voiceId) return null;
  const v = tts.aiVoice(voiceId);
  return v && v.category !== 'legend' ? v : null;
}
/** AI tavsiyasi bo'yicha ovoz tanlash: jinsi va yoshi mos keladigan, eng arzon oddiy ovozni oldin. */
function autoVoice(want) {
  const list = narratorVoices().sort((a, b) => a.ai_price_cents - b.ai_price_cents);
  if (!list.length) return null;
  const g = want && want.gender; const a = want && want.age;
  return (list.find((v) => v.gender === g && v.age_group === a) || list.find((v) => v.gender === g) || list[0]).id;
}

function dirOf(id) {
  return path.join(VIDEO_DIR, String(Number(id)));
}

function scenesOf(p) {
  try { return JSON.parse(p.scenes || '[]'); } catch { return []; }
}

const stdVoicePrice = (chars) => (chars ? Math.max(config.AI_MIN_CHARGE_CENTS, Math.ceil((chars * config.AI_PRICE_CENTS_PER_1K) / 1000)) : 0);

/**
 * Yakuniy narx. Paketga oddiy ovoz kiradi; qimmatroq (taniqli) ovoz tanlansa — farqi qo'shiladi.
 * O'z ssenariysi, o'z rasmi yoki ovozsiz video — chegirma.
 */
function quote(p) {
  const scenes = scenesOf(p);
  const ownImages = scenes.filter((s) => s.image).length;
  const chars = scenes.reduce((n, s) => n + String(s.narration || '').length, 0);
  const voice = narrator(p.voice_id);
  const base = packagePrice(p.tier, p.duration_s);
  const voiceCents = voice && chars ? tts.priceFor(voice, chars) : 0;
  const voiceExtra = voice ? Math.max(0, voiceCents - stdVoicePrice(chars)) : 0;
  const discount = (p.own_script ? config.VIDEO_OWN_SCRIPT_DISCOUNT[p.tier] : 0)
    + ownImages * config.VIDEO_OWN_IMAGE_DISCOUNT[p.tier]
    + (voice ? 0 : stdVoicePrice(chars));
  const total = Math.max(Math.ceil(base * 0.5), base - discount) + voiceExtra;
  return { base, discount: base + voiceExtra - total, voiceExtra, voice, voiceCents, chars, ownImages, total };
}

function parseOwnScript(text) {
  return String(text || '').replace(/\r\n/g, '\n').split(/\n\s*\n/)
    .map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean)
    .slice(0, config.VIDEO_MAX_IMAGES)
    .map((narration) => ({ narration: narration.slice(0, 600), visual: '' }));
}

function pick(list, value, def) {
  return list.includes(value) ? value : def;
}

/** Ssenariy yozish (yangi loyiha yoki "Boshqa variant"). Rad etilsa — VideoError('REFUSED'). */
async function aiScript(p, idea) {
  const data = await ai.writeScript({
    idea, scenes: SCENES_FOR[p.duration_s], seconds: p.duration_s, language: p.language, aspect: p.aspect, tier: p.tier,
  }).catch((err) => { throw new VideoError('AI_FAILED', 502, err.message); });
  return data;
}

/**
 * Yangi loyiha. Pul yechilmaydi: mijoz avval ssenariyni ko'radi, so'ng tasdiqlaydi.
 * voiceId: 'auto' (AI tanlaydi), '' (ovozsiz) yoki ovoz id.
 */
async function create({ userId, mode, idea, script, title, tier, aspect, duration, language, voiceId, subtitles, music }) {
  const p = {
    tier: pick(TIERS, tier, 'economy'),
    aspect: pick(ASPECTS, aspect, '9:16'),
    duration_s: pick(DURATIONS, Number(duration), 30),
    language: pick(LANGS, language, 'uz'),
  };
  const own = mode === 'own';
  const ideaText = String(idea || '').trim().slice(0, 2000);
  let scenes = [];
  if (own) {
    scenes = parseOwnScript(script);
    if (!scenes.length) throw new VideoError('SCRIPT_REQUIRED');
  } else if (ideaText.length < 10) {
    throw new VideoError('IDEA_REQUIRED');
  }
  // Bepul qoralama: kuniga cheklangan va balansda kamida paket narxining yarmi bo'lishi kerak (suiiste'moldan himoya)
  const today = get("SELECT COUNT(*) AS n FROM video_projects WHERE user_id = ? AND created_at > datetime('now', '-1 day')", userId).n;
  if (today >= config.VIDEO_DRAFTS_PER_DAY) throw new VideoError('DRAFT_LIMIT', 429);
  const bal = get('SELECT balance_cents FROM users WHERE id = ?', userId).balance_cents;
  if (bal < Math.ceil(packagePrice(p.tier, p.duration_s) * 0.5)) throw new VideoError('INSUFFICIENT_FUNDS', 402);

  const auto = voiceId === 'auto' || voiceId === undefined;
  const voice = auto ? null : narrator(voiceId) ? Number(voiceId) : null;
  const name = String(title || '').trim().slice(0, 120) || (own ? scenes[0].narration : ideaText).slice(0, 60);
  const r = run(
    `INSERT INTO video_projects (user_id, title, idea, own_script, scenes, tier, aspect, duration_s, language, voice_id, subtitles, music, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    userId, name, ideaText || null, own ? 1 : 0, JSON.stringify(scenes), p.tier, p.aspect, p.duration_s, p.language,
    own && auto ? autoVoice(null) : voice, subtitles ? 1 : 0, music ? 1 : 0, own ? 'script_ready' : 'draft',
  );
  const id = Number(r.lastInsertRowid);
  fs.mkdirSync(dirOf(id), { recursive: true });
  if (own) return id;

  let data;
  try {
    data = await aiScript(p, ideaText);
  } catch (err) {
    console.error(`Video #${id} script failed:`, err.message);
    markFailed(id, 'script: ' + err.message);
    throw new VideoError('AI_FAILED', 502);
  }
  if (!data.allowed) {
    markFailed(id, 'refused: ' + data.reason);
    const e = new VideoError('REFUSED', 400, data.reason);
    e.projectId = id; // sabab loyiha sahifasida ko'rsatiladi
    throw e;
  }
  run("UPDATE video_projects SET scenes = ?, title = ?, character = ?, mood = ?, voice_id = ?, status = 'script_ready' WHERE id = ?",
    JSON.stringify(data.scenes), String(title || '').trim() ? name : (data.title || name).slice(0, 120),
    data.character || null, pick(MOODS, data.mood, 'happy'), auto ? autoVoice(data.narrator) : voice, id);
  return id;
}

/** "Boshqa variant": AI ssenariyni qaytadan yozadi (bepul, cheklangan marta). */
async function regenerate(project) {
  if (project.status !== 'script_ready' || project.own_script || !project.idea) throw new VideoError('BAD_STATE');
  if (project.regen_count >= config.VIDEO_MAX_REGEN) throw new VideoError('REGEN_LIMIT', 429);
  run('UPDATE video_projects SET regen_count = regen_count + 1 WHERE id = ?', project.id);
  const data = await aiScript(project, project.idea);
  if (!data.allowed) throw new VideoError('REFUSED', 400, data.reason);
  run('UPDATE video_projects SET scenes = ?, character = ?, mood = ? WHERE id = ?',
    JSON.stringify(data.scenes), data.character || null, pick(MOODS, data.mood, project.mood || 'happy'), project.id);
}

function markFailed(id, error) {
  run("UPDATE video_projects SET status = 'failed', error = ?, finished_at = datetime('now') WHERE id = ?", String(error).slice(0, 500), id);
}

function failAndRefund(id, error, cents) {
  tx(() => {
    markFailed(id, error);
    const p = get('SELECT user_id FROM video_projects WHERE id = ?', id);
    if (cents > 0) changeBalance(p.user_id, cents, 'video_refund', `Video #${id}`);
  });
}

/** Foydalanuvchi sahnalarni tahrirladi (matn, rasm tavsifi, o'z rasmi) yoki sozlamalarni o'zgartirdi. */
function saveScenes(project, edited, opts = {}) {
  if (project.status !== 'script_ready') throw new VideoError('BAD_STATE');
  const old = scenesOf(project);
  let scenes = old;
  if (edited) {
    scenes = edited.slice(0, config.VIDEO_MAX_IMAGES).map((s, i) => {
      const prev = old[s.index !== undefined ? s.index : i] || {};
      const image = s.image !== undefined ? s.image : s.removeImage ? null : prev.image || null;
      return { narration: String(s.narration || '').trim().slice(0, 600), visual: String(s.visual || '').trim().slice(0, 600), image };
    }).filter((s) => s.narration || s.visual || s.image);
    if (!scenes.length) throw new VideoError('SCRIPT_REQUIRED');
    // O'chirilgan sahnalarning rasmlarini tozalaymiz
    const keep = new Set(scenes.map((s) => s.image).filter(Boolean));
    for (const s of old) if (s.image && !keep.has(s.image)) fs.rm(path.join(dirOf(project.id), s.image), { force: true }, () => {});
  }
  const fields = { scenes: JSON.stringify(scenes) };
  if (opts.tier) fields.tier = pick(TIERS, opts.tier, project.tier);
  if (opts.voiceId !== undefined) fields.voice_id = narrator(opts.voiceId) ? Number(opts.voiceId) : null;
  if (opts.subtitles !== undefined) fields.subtitles = opts.subtitles ? 1 : 0;
  if (opts.music !== undefined) fields.music = opts.music ? 1 : 0;
  const sets = Object.keys(fields).map((k) => `${k} = ?`).join(', ');
  run(`UPDATE video_projects SET ${sets} WHERE id = ?`, ...Object.values(fields), project.id);
}

/** "Tasdiqlash": paket narxini yechib, navbatga qo'yadi. */
function startRender(projectId, userId) {
  tx(() => {
    const p = get('SELECT * FROM video_projects WHERE id = ? AND user_id = ?', Number(projectId), userId);
    if (!p || p.status !== 'script_ready') throw new VideoError('BAD_STATE');
    if (!scenesOf(p).length) throw new VideoError('SCRIPT_REQUIRED');
    const q = quote(p);
    try {
      changeBalance(userId, -q.total, 'video', `Video #${p.id} — ${p.tier}, ${p.duration_s}s`);
    } catch (err) {
      if (err.code === 'INSUFFICIENT_FUNDS') throw new VideoError('INSUFFICIENT_FUNDS', 402);
      throw err;
    }
    // render_cents — mijoz to'lagani (xato bo'lsa shu qaytadi); voice_cents — ovoz egasi ulushini hisoblash uchun
    run("UPDATE video_projects SET status = 'queued', progress = NULL, error = NULL, render_cents = ?, voice_cents = ? WHERE id = ?",
      q.total, q.voiceCents, p.id);
  });
  kick();
}

/** Fon musiqasi: uploads/music/<kayfiyat>/ dan tasodifiy fayl (bo'lmasa — istalgan papkadan). */
function musicFiles(mood) {
  const list = (dir) => {
    try { return fs.readdirSync(dir).filter((f) => MUSIC_EXT.includes(path.extname(f).toLowerCase())).map((f) => path.join(dir, f)); } catch { return []; }
  };
  if (mood) return list(path.join(MUSIC_DIR, mood));
  return MOODS.flatMap((m) => list(path.join(MUSIC_DIR, m)));
}
function pickMusic(mood) {
  const files = musicFiles(mood).length ? musicFiles(mood) : musicFiles(null);
  return files.length ? files[Math.floor(Math.random() * files.length)] : null;
}

/** Har sifat uchun namuna video (admin tanlaydi). */
function samples() {
  const out = {};
  for (const t of TIERS) {
    const row = get('SELECT value FROM settings WHERE key = ?', 'video_sample_' + t);
    const p = row && get("SELECT id, aspect FROM video_projects WHERE id = ? AND status = 'done'", Number(row.value));
    if (p) out[t] = p;
  }
  return out;
}
function setSample(tier, projectId) {
  if (!TIERS.includes(tier)) return;
  run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', 'video_sample_' + tier, String(Number(projectId)));
}

/* ---------------- Navbat (bir vaqtda bitta video) ---------------- */

let busy = false;
function kick() {
  if (busy) return;
  const next = get("SELECT id FROM video_projects WHERE status = 'queued' ORDER BY id LIMIT 1");
  if (!next) return;
  busy = true;
  render(next.id)
    .catch((err) => console.error(`Video #${next.id}:`, err.message))
    .finally(() => { busy = false; setImmediate(kick); });
}

/** Sayt qayta ishga tushganda: yarim qolgan videolar qaytadan navbatga. */
function resume() {
  run("UPDATE video_projects SET status = 'queued' WHERE status = 'rendering'");
  kick();
}

function progress(id, key, vars) {
  run('UPDATE video_projects SET progress = ? WHERE id = ?', JSON.stringify({ key, ...vars }), id);
}

const DEMO_COLORS = ['0x3b6fd8', '0x2f9e6b', '0xd8863b', '0x8e4fd1', '0xd14f6b', '0x2b8fa8', '0x9e8a2f', '0x555c99'];
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

async function render(id) {
  run("UPDATE video_projects SET status = 'rendering' WHERE id = ?", id);
  const p = get('SELECT * FROM video_projects WHERE id = ?', id);
  const cwd = dirOf(id);
  fs.mkdirSync(path.join(cwd, 'fonts'), { recursive: true });
  for (const f of ['DejaVuSans.ttf', 'DejaVuSans-Bold.ttf']) {
    fs.copyFileSync(path.join(config.ROOT, 'assets', 'fonts', f), path.join(cwd, 'fonts', f));
  }
  const scenes = scenesOf(p);
  const wh = ff.size(p.tier, p.aspect);
  const voice = narrator(p.voice_id);
  const target = p.duration_s / scenes.length;
  const useAiVideo = p.tier !== 'economy' && ai.hasFal();

  try {
    // 1) Rasmlar
    for (let i = 0; i < scenes.length; i++) {
      progress(id, 'video.p_image', { n: i + 1, of: scenes.length });
      const s = scenes[i];
      if (s.image) { s.file = s.image; continue; }
      const existing = fs.readdirSync(cwd).find((f) => f.startsWith(`ai_${i}.`));
      if (existing) { s.file = existing; continue; } // qayta ishga tushganda tayyor rasm qayta chizilmaydi
      if (ai.hasFal()) {
        const prompt = [p.character, s.visual || s.narration].filter(Boolean).join('. ');
        const img = await ai.makeImage({ prompt, aspect: p.aspect, tier: p.tier });
        s.file = `ai_${i}${img.ext}`;
        fs.writeFileSync(path.join(cwd, s.file), img.buffer);
      } else {
        s.file = `ai_${i}.png`;
        await ff.colorImage(s.file, wh, DEMO_COLORS[i % DEMO_COLORS.length], cwd);
      }
    }

    // 2) Ovoz: har sahna alohida, uzunligi o'lchanadi
    const provider = providers.current();
    let providerVoiceId = null;
    if (voice) {
      providerVoiceId = voice.provider === provider.name ? voice.provider_voice_id : null;
      if (!providerVoiceId) {
        providerVoiceId = await provider.ensureVoice({ ...voice, provider_voice_id: null });
        run('UPDATE voices SET provider = ?, provider_voice_id = ? WHERE id = ?', provider.name, providerVoiceId, voice.id);
      }
    }
    for (let i = 0; i < scenes.length; i++) {
      const s = scenes[i];
      let speech = 0;
      if (voice && s.narration) {
        progress(id, 'video.p_voice', { n: i + 1, of: scenes.length });
        const out = await provider.synthesize(voice, providerVoiceId, s.narration);
        s.rawAudio = `voice_${i}${out.ext}`;
        fs.writeFileSync(path.join(cwd, s.rawAudio), out.buffer);
        speech = await ff.duration(s.rawAudio, cwd);
      }
      // Sahna uzunligi: tanlangan davomiylik bo'yicha, lekin ovoz sig'maydigan bo'lsa — cho'ziladi
      s.seconds = Math.min(30, Math.max(target, speech + 0.5, 2));
      s.audio = `a_${i}.wav`;
      if (s.rawAudio) await ff.normAudio(s.rawAudio, s.audio, s.seconds, cwd);
      else await ff.silence(s.audio, s.seconds, cwd);
    }

    // 3) Har sahna videosi
    for (let i = 0; i < scenes.length; i++) {
      const s = scenes[i];
      s.part = `v_${i}.mp4`;
      if (useAiVideo) {
        const clip = `clip_${i}.mp4`;
        if (!fs.existsSync(path.join(cwd, clip))) {
          progress(id, 'video.p_clip', { n: i + 1, of: scenes.length });
          const buf = await ai.animate({
            tier: p.tier,
            imageBuffer: fs.readFileSync(path.join(cwd, s.file)),
            imageMime: MIME[path.extname(s.file).toLowerCase()] || 'image/jpeg',
            prompt: s.visual || s.narration,
            aspect: p.aspect,
            seconds: s.seconds,
          });
          fs.writeFileSync(path.join(cwd, clip), buf);
        }
        await ff.fitClip(clip, s.part, s.seconds, wh, cwd);
      } else {
        progress(id, 'video.p_slide', { n: i + 1, of: scenes.length });
        await ff.kenBurns(s.file, s.part, s.seconds, wh, i, cwd);
      }
    }

    // 4) Yig'ish
    progress(id, 'video.p_final', {});
    let assFile = null;
    if (p.subtitles && scenes.some((s) => s.narration)) {
      assFile = 'subs.ass';
      ff.writeAss(path.join(cwd, assFile), scenes, wh);
    }
    const music = p.music ? pickMusic(p.mood) : null;
    const total = scenes.reduce((n, s) => n + s.seconds, 0);
    await ff.assemble({ cwd, videoParts: scenes.map((s) => s.part), audioParts: scenes.map((s) => s.audio), assFile, music, total, out: 'result.mp4' });

    // Oraliq fayllarni tozalash (rasmlar va AI klipler qoladi — qayta tayyorlash kerak bo'lsa)
    for (const f of fs.readdirSync(cwd)) {
      if (/^(v_|a_|voice_)\d+\.|^(video_only\.mp4|audio_all\.wav|v\.txt|a\.txt|subs\.ass)$/.test(f)) fs.rmSync(path.join(cwd, f), { force: true });
    }
    fs.rmSync(path.join(cwd, 'fonts'), { recursive: true, force: true });

    tx(() => {
      run("UPDATE video_projects SET status = 'done', progress = NULL, result_path = ?, finished_at = datetime('now') WHERE id = ?",
        path.join('video', String(id), 'result.mp4'), id);
      if (voice && p.voice_cents > 0) {
        const share = Math.floor((p.voice_cents * config.OWNER_SHARE_PERCENT) / 100);
        if (share > 0) changeBalance(voice.owner_id, share, 'tts_earning', `Video #${id}`);
      }
    });
    require('../telegram').notifyAdmin(`🎥 Video #${id} tayyor (${p.tier}, ${p.duration_s}s): ${p.title}\n${config.PUBLIC_URL || ''}/admin/videos`);
  } catch (err) {
    console.error(`Video #${id} render failed:`, err.message);
    failAndRefund(id, err.message, p.render_cents);
    require('../telegram').notifyAdmin(`⚠️ Video #${id} xato bilan tugadi, pul qaytarildi: ${String(err.message).slice(0, 300)}`);
  }
}

function forUser(id, user) {
  const p = get('SELECT * FROM video_projects WHERE id = ?', Number(id));
  if (!p) return null;
  if (p.user_id !== user.id && user.role !== 'admin') return null;
  return p;
}

function isImageName(name) {
  return IMAGE_EXT.includes(path.extname(String(name)).toLowerCase());
}

module.exports = {
  TIERS, ASPECTS, DURATIONS, LANGS, MOODS, SCENES_FOR, VIDEO_DIR, MUSIC_DIR, MUSIC_EXT, VideoError,
  create, regenerate, saveScenes, startRender, quote, scenesOf, narratorVoices, packagePrice, priceTable,
  resume, kick, forUser, dirOf, isImageName, musicFiles, samples, setSample,
};
