/**
 * Video yaratish: loyiha -> ssenariy -> rasmlar -> ovoz -> video.
 *
 * Sifat darajalari:
 *   economy  — rasmlardan jonli slayd (sekin kattalashish), saytning o'zida yig'iladi
 *   standard — har bir sahna AI video klip (fal.ai Kling standard), 720p
 *   pro      — AI video klip (Kling pro), 1080p
 *
 * Pul: o'z ssenariysi va o'z rasmlari bepul. AI ssenariy — loyiha yaratilganda yechiladi.
 * Rasm (AI), ovoz va video — "Videoni yaratish" bosilganda yechiladi; xato bo'lsa to'liq qaytadi.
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
fs.mkdirSync(VIDEO_DIR, { recursive: true });

const TIERS = ['economy', 'standard', 'pro'];
const ASPECTS = ['9:16', '16:9', '1:1'];
const DURATIONS = [15, 30, 60];
const LANGS = ['uz', 'uz-cyrl', 'ru'];
const SCENES_FOR = { 15: 3, 30: 5, 60: 8 };
const IMAGE_EXT = ['.jpg', '.jpeg', '.png', '.webp'];

class VideoError extends Error {
  constructor(code, status = 400, detail) {
    super(detail || code);
    this.code = code;
    this.status = status;
  }
}

const perSec = (tier) => ({
  economy: config.VIDEO_ECONOMY_CENTS_PER_SEC,
  standard: config.VIDEO_STANDARD_CENTS_PER_SEC,
  pro: config.VIDEO_PRO_CENTS_PER_SEC,
}[tier]);

/** Ovozlashtirish uchun yaroqli ovozlar: AI ruxsati bor, bola va afsonaviy ovozlar emas. */
function narratorVoices() {
  return all(
    `SELECT v.id, v.title, v.gender, v.ai_price_cents FROM voices v JOIN users u ON u.id = v.owner_id
     WHERE v.status = 'approved' AND v.ai_consent = 1 AND v.ai_enabled = 1 AND v.is_minor = 0
       AND v.category != 'legend' AND u.is_blocked = 0 ORDER BY v.category = 'famous' DESC, v.title`,
  );
}
function narrator(voiceId) {
  if (!voiceId) return null;
  const v = tts.aiVoice(voiceId);
  return v && v.category !== 'legend' ? v : null;
}

function dirOf(id) {
  return path.join(VIDEO_DIR, String(Number(id)));
}

function scenesOf(p) {
  try { return JSON.parse(p.scenes || '[]'); } catch { return []; }
}

/** Narx tafsiloti (sentda). Ssenariy puli loyiha yaratilganda yechilgan bo'ladi. */
function quote(p) {
  const scenes = scenesOf(p);
  const aiImages = scenes.filter((s) => !s.image).length;
  const chars = scenes.reduce((n, s) => n + String(s.narration || '').length, 0);
  const voice = narrator(p.voice_id);
  const voiceCents = voice && chars ? tts.priceFor(voice, chars) : 0;
  const imageCents = aiImages * config.VIDEO_IMAGE_PRICE_CENTS;
  const renderCents = perSec(p.tier) * p.duration_s;
  return {
    aiImages, chars, voice, voiceCents, imageCents, renderCents,
    script: p.script_cents,
    toPay: voiceCents + imageCents + renderCents,
    total: p.script_cents + voiceCents + imageCents + renderCents,
  };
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

/**
 * Yangi loyiha. mode: 'ai' (g'oyadan AI ssenariy, pulli) yoki 'own' (o'z ssenariysi, bepul).
 * Qaytaradi: loyiha id.
 */
async function create({ userId, mode, idea, script, title, tier, aspect, duration, language, voiceId, subtitles }) {
  const p = {
    tier: pick(TIERS, tier, 'economy'),
    aspect: pick(ASPECTS, aspect, '9:16'),
    duration_s: pick(DURATIONS, Number(duration), 30),
    language: pick(LANGS, language, 'uz'),
    voice_id: narrator(voiceId) ? Number(voiceId) : null,
    subtitles: subtitles ? 1 : 0,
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
  const scriptCents = own ? 0 : config.VIDEO_SCRIPT_PRICE_CENTS;
  const name = String(title || '').trim().slice(0, 120) || (own ? scenes[0].narration : ideaText).slice(0, 60);

  const id = tx(() => {
    const r = run(
      `INSERT INTO video_projects (user_id, title, idea, own_script, scenes, tier, aspect, duration_s, language, voice_id, subtitles, status, script_cents)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      userId, name, ideaText || null, own ? 1 : 0, JSON.stringify(scenes), p.tier, p.aspect, p.duration_s, p.language,
      p.voice_id, p.subtitles, own ? 'script_ready' : 'draft', scriptCents,
    );
    const newId = Number(r.lastInsertRowid);
    if (scriptCents > 0) {
      try {
        changeBalance(userId, -scriptCents, 'video', `Video #${newId} — AI ssenariy`);
      } catch (err) {
        if (err.code === 'INSUFFICIENT_FUNDS') throw new VideoError('INSUFFICIENT_FUNDS', 402);
        throw err;
      }
    }
    return newId;
  });
  fs.mkdirSync(dirOf(id), { recursive: true });
  if (own) return id;

  // AI ssenariy: hozir yoziladi (bir necha soniya). Xato yoki rad etilsa — pul qaytadi.
  let data;
  try {
    data = await ai.writeScript({ idea: ideaText, scenes: SCENES_FOR[p.duration_s], seconds: p.duration_s, language: p.language, aspect: p.aspect });
  } catch (err) {
    console.error(`Video #${id} script failed:`, err.message);
    failAndRefund(id, 'script: ' + err.message, scriptCents);
    throw new VideoError('AI_FAILED', 502);
  }
  if (!data.allowed) {
    failAndRefund(id, 'refused: ' + data.reason, scriptCents);
    const e = new VideoError('REFUSED', 400, data.reason);
    e.projectId = id; // sabab loyiha sahifasida ko'rsatiladi
    throw e;
  }
  run("UPDATE video_projects SET scenes = ?, title = ?, status = 'script_ready' WHERE id = ?",
    JSON.stringify(data.scenes), String(title || '').trim() ? name : (data.title || name).slice(0, 120), id);
  return id;
}

function failAndRefund(id, error, cents) {
  tx(() => {
    run("UPDATE video_projects SET status = 'failed', error = ?, finished_at = datetime('now') WHERE id = ?", String(error).slice(0, 500), id);
    const p = get('SELECT user_id FROM video_projects WHERE id = ?', id);
    if (cents > 0) changeBalance(p.user_id, cents, 'video_refund', `Video #${id}`);
  });
}

/** Foydalanuvchi sahnalarni tahrirladi (matn, rasm tavsifi, o'z rasmi). */
function saveScenes(project, edited, opts = {}) {
  if (project.status !== 'script_ready') throw new VideoError('BAD_STATE');
  const old = scenesOf(project);
  const scenes = edited.slice(0, config.VIDEO_MAX_IMAGES).map((s, i) => {
    const prev = old[s.index !== undefined ? s.index : i] || {};
    const image = s.image !== undefined ? s.image : s.removeImage ? null : prev.image || null;
    return { narration: String(s.narration || '').trim().slice(0, 600), visual: String(s.visual || '').trim().slice(0, 600), image };
  }).filter((s) => s.narration || s.visual || s.image);
  if (!scenes.length) throw new VideoError('SCRIPT_REQUIRED');
  // O'chirilgan sahnalarning rasmlarini tozalaymiz
  const keep = new Set(scenes.map((s) => s.image).filter(Boolean));
  for (const s of old) if (s.image && !keep.has(s.image)) fs.rm(path.join(dirOf(project.id), s.image), { force: true }, () => {});
  const fields = { scenes: JSON.stringify(scenes) };
  if (opts.tier) fields.tier = pick(TIERS, opts.tier, project.tier);
  if (opts.voiceId !== undefined) fields.voice_id = narrator(opts.voiceId) ? Number(opts.voiceId) : null;
  if (opts.subtitles !== undefined) fields.subtitles = opts.subtitles ? 1 : 0;
  const sets = Object.keys(fields).map((k) => `${k} = ?`).join(', ');
  run(`UPDATE video_projects SET ${sets} WHERE id = ?`, ...Object.values(fields), project.id);
}

/** "Videoni yaratish": pulni ushlab, navbatga qo'yadi. */
function startRender(projectId, userId) {
  tx(() => {
    const p = get('SELECT * FROM video_projects WHERE id = ? AND user_id = ?', Number(projectId), userId);
    if (!p || p.status !== 'script_ready') throw new VideoError('BAD_STATE');
    const q = quote(p);
    if (!scenesOf(p).length) throw new VideoError('SCRIPT_REQUIRED');
    const charge = q.imageCents + q.renderCents + q.voiceCents;
    if (charge > 0) {
      try {
        changeBalance(userId, -charge, 'video', `Video #${p.id} — ${p.tier}`);
      } catch (err) {
        if (err.code === 'INSUFFICIENT_FUNDS') throw new VideoError('INSUFFICIENT_FUNDS', 402);
        throw err;
      }
    }
    run("UPDATE video_projects SET status = 'queued', progress = NULL, error = NULL, render_cents = ?, voice_cents = ? WHERE id = ?",
      q.imageCents + q.renderCents, q.voiceCents, p.id);
  });
  kick();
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
        const img = await ai.makeImage({ prompt: s.visual || s.narration, aspect: p.aspect });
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
    await ff.assemble({ cwd, videoParts: scenes.map((s) => s.part), audioParts: scenes.map((s) => s.audio), assFile, out: 'result.mp4' });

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
    failAndRefund(id, err.message, p.render_cents + p.voice_cents);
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
  TIERS, ASPECTS, DURATIONS, LANGS, SCENES_FOR, VIDEO_DIR, VideoError,
  create, saveScenes, startRender, quote, scenesOf, narratorVoices, perSec, resume, kick, forUser, dirOf, isImageName,
};
