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

const VIP_DURATIONS = config.VIDEO_VIP_DURATIONS;
/** Sahnalar soni: 15/30/60 s — jadval bo'yicha, uzun (VIP) — har 5 soniyaga bitta */
const scenesFor = (d) => SCENES_FOR[d] || Math.max(1, Math.round(Number(d) / 5));
/** Loyihada bo'lishi mumkin bo'lgan eng ko'p sahna */
const maxScenes = (p) => Math.max(config.VIDEO_MAX_IMAGES, scenesFor(p && p.duration_s));

/** Foydalanuvchining VIP sozlamasi: { maxS, pricePerMin } */
function vipOf(userId) {
  const u = userId ? get('SELECT video_vip_max_s, video_vip_price FROM users WHERE id = ?', Number(userId)) : null;
  return { maxS: (u && u.video_vip_max_s) || 0, pricePerMin: (u && u.video_vip_price) || config.VIDEO_VIP_PRICE_PER_MIN };
}
/** Shu foydalanuvchiga ochiq VIP davomiyliklar */
function vipDurations(userId) {
  const v = vipOf(userId);
  return VIP_DURATIONS.filter((d) => d <= v.maxS);
}

/** Paket narxi (sentda). Uzun (VIP) video — faqat Pro, daqiqa narxi bo'yicha. */
function packagePrice(tier, duration, userId) {
  if (Number(duration) > 60) return Math.round((vipOf(userId).pricePerMin * Number(duration)) / 60);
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
     WHERE v.status = 'approved' AND v.ai_consent = 1 AND v.ai_enabled = 1 AND v.ai_approved = 1 AND v.is_minor = 0
       AND v.category != 'legend' AND u.is_blocked = 0 ORDER BY v.category = 'famous' DESC, v.title`,
  );
}
function narrator(voiceId) {
  if (!voiceId) return null;
  const v = tts.aiVoice(voiceId);
  return v && v.category !== 'legend' ? v : null;
}
/** AI tavsiyasi bo'yicha ovoz tanlash: jinsi va yoshi mos keladigan, eng arzon oddiy ovozni oldin. */
function autoVoice(want, taken = new Set()) {
  const all = narratorVoices().sort((a, b) => a.ai_price_cents - b.ai_price_cents);
  if (!all.length) return null;
  // Imkon bo'lsa — har personajga boshqa ovoz
  const list = all.filter((v) => !taken.has(v.id)).length ? all.filter((v) => !taken.has(v.id)) : all;
  const g = want && want.gender;
  const a = want && (want.age === 'child' ? 'young' : want.age); // bola ovozlari AI uchun yopiq — eng yosh ovoz
  return (list.find((v) => v.gender === g && v.age_group === a) || list.find((v) => v.gender === g) || list[0]).id;
}

/* ---------- Personajlar (har biriga alohida ovoz) ---------- */

function rolesOf(p) {
  try { const r = JSON.parse(p.roles || '[]'); return Array.isArray(r) ? r : []; } catch { return []; }
}
/** AI bergan personajlarga ovoz biriktirish (diktordan va bir-biridan farqli) */
function castVoices(roles, narratorId) {
  const taken = new Set(narratorId ? [narratorId] : []);
  return roles.map((r) => { const id = autoVoice(r, taken); if (id) taken.add(id); return { ...r, voice_id: id }; });
}
/** Sahnani kim o'qiydi: personaj (o'z ovozi tanlangan bo'lsa) yoki diktor */
function sceneVoiceId(p, s, roles = rolesOf(p)) {
  const r = s.speaker ? roles.find((x) => x.name === s.speaker) : null;
  return r && r.voice_id ? r.voice_id : p.voice_id;
}
/** Lab sinxroni qo'llanadigan sahnalar: Pro, yoqilgan, AI ovoz (tirik diktor emas), personaj gapiradi */
function lipScenes(p, scenes = scenesOf(p), roles = rolesOf(p)) {
  if (p.tier !== 'pro' || !p.lipsync || p.live_voice_id) return [];
  return scenes.map((s, i) => (s.speaker && roles.some((r) => r.name === s.speaker) && s.narration ? i : -1)).filter((i) => i >= 0);
}

/* ---------- Tirik diktor ---------- */

/** Tirik yozuv uchun ovozlar: tasdiqlangan (bolalar ovozi ham), afsonaviy emas, o'zining ovozi emas. */
function liveVoices(userId) {
  return all(
    `SELECT v.id, v.title, v.gender, v.age_group, v.is_minor, v.category, v.price_cents, v.video_rate_cents FROM voices v
     JOIN users u ON u.id = v.owner_id
     WHERE v.status = 'approved' AND v.category != 'legend' AND u.is_blocked = 0 AND v.owner_id != ?
     ORDER BY v.is_minor DESC, v.category = 'famous' DESC, v.title`,
    Number(userId) || 0,
  ).map((v) => ({ ...v, rate: liveRate(v) }));
}
function liveVoice(voiceId, userId) {
  const v = get(
    `SELECT v.* FROM voices v JOIN users u ON u.id = v.owner_id
     WHERE v.id = ? AND v.status = 'approved' AND v.category != 'legend' AND u.is_blocked = 0 AND v.owner_id != ?`,
    Number(voiceId), Number(userId) || 0,
  );
  return v || null;
}
/** 100 so'z narxi: egasi belgilagani, bo'lmasa standart (bola — biroz qimmat, taniqli — soatlik narxning 1/4). */
function liveRate(v) {
  if (v.video_rate_cents) return v.video_rate_cents;
  if (v.is_minor) return config.VIDEO_LIVE_RATE_CHILD;
  if (v.category === 'famous') return Math.max(config.VIDEO_LIVE_RATE, Math.round(v.price_cents / 4));
  return config.VIDEO_LIVE_RATE;
}
const wordsOf = (scenes) => scenes.reduce((n, s) => n + String(s.narration || '').split(/\s+/).filter(Boolean).length, 0);
function livePrice(v, words) {
  const min = v.is_minor ? config.VIDEO_LIVE_MIN_CHILD : config.VIDEO_LIVE_MIN;
  return Math.max(min, Math.ceil((words * liveRate(v)) / 100));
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
  const roles = rolesOf(p);
  const ownImages = scenes.filter((s) => s.image).length;
  const chars = scenes.reduce((n, s) => n + String(s.narration || '').length, 0);
  const live = p.live_voice_id ? liveVoice(p.live_voice_id, p.user_id) : null;
  const voice = live ? null : narrator(p.voice_id);
  const base = packagePrice(p.tier, p.duration_s, p.user_id);
  // Har ovoz o'qiydigan belgilar soni (diktor va personajlar)
  const usage = new Map();
  let silentChars = 0;
  if (!live) {
    for (const s of scenes) {
      const n = String(s.narration || '').length;
      if (!n) continue;
      const v = narrator(sceneVoiceId(p, s, roles));
      if (!v) { silentChars += n; continue; }
      const u = usage.get(v.id) || { voice: v, chars: 0 };
      u.chars += n; usage.set(v.id, u);
    }
  }
  const split = [...usage.values()].map((u) => ({ voice_id: u.voice.id, title: u.voice.title, chars: u.chars, cents: tts.priceFor(u.voice, u.chars) }));
  const voiceCents = split.reduce((n, x) => n + x.cents, 0);
  const voiceExtra = split.reduce((n, x) => n + Math.max(0, x.cents - stdVoicePrice(x.chars)), 0);
  const discount = (p.own_script ? config.VIDEO_OWN_SCRIPT_DISCOUNT[p.tier] : 0)
    + ownImages * config.VIDEO_OWN_IMAGE_DISCOUNT[p.tier]
    + (live ? stdVoicePrice(chars) : stdVoicePrice(silentChars));
  const words = wordsOf(scenes);
  const liveCents = live && words ? livePrice(live, words) : 0;
  const lip = lipScenes(p, scenes, roles);
  const lipCents = lip.length * config.VIDEO_LIPSYNC_CENTS;
  const pkg = Math.max(Math.ceil(base * 0.5), base - discount) + voiceExtra + lipCents;
  return {
    base, discount: base + voiceExtra + lipCents - pkg, voiceExtra, voice, voiceCents, chars, ownImages,
    live, liveCents, words, pkg, total: pkg + liveCents, split, lipScenes: lip.length, lipCents, roles,
  };
}

function parseOwnScript(text, max = config.VIDEO_MAX_IMAGES) {
  return String(text || '').replace(/\r\n/g, '\n').split(/\n\s*\n/)
    .map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean)
    .slice(0, max)
    .map((narration) => ({ narration: narration.slice(0, 600), visual: '' }));
}

function pick(list, value, def) {
  return list.includes(value) ? value : def;
}

/** Ssenariy yozish (yangi loyiha yoki "Boshqa variant"). Rad etilsa — VideoError('REFUSED'). */
async function aiScript(p, idea) {
  const data = await ai.writeScript({
    idea, scenes: scenesFor(p.duration_s), seconds: p.duration_s, language: p.language, aspect: p.aspect, tier: p.tier,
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
    duration_s: pick(DURATIONS.concat(vipDurations(userId)), Number(duration), 30),
    language: pick(LANGS, language, 'uz'),
  };
  if (p.duration_s > 60) p.tier = 'pro'; // uzun video faqat Pro sifatda
  const own = mode === 'own';
  const ideaText = String(idea || '').trim().slice(0, 2000);
  let scenes = [];
  if (own) {
    scenes = parseOwnScript(script, maxScenes(p));
    if (!scenes.length) throw new VideoError('SCRIPT_REQUIRED');
  } else if (ideaText.length < 10) {
    throw new VideoError('IDEA_REQUIRED');
  }
  // Bepul qoralama: kuniga cheklangan va balansda kamida paket narxining yarmi bo'lishi kerak (suiiste'moldan himoya)
  const today = get("SELECT COUNT(*) AS n FROM video_projects WHERE user_id = ? AND created_at > datetime('now', '-1 day')", userId).n;
  if (today >= config.VIDEO_DRAFTS_PER_DAY) throw new VideoError('DRAFT_LIMIT', 429);
  const bal = get('SELECT balance_cents FROM users WHERE id = ?', userId).balance_cents;
  if (bal < Math.ceil(packagePrice(p.tier, p.duration_s, userId) * 0.5)) throw new VideoError('INSUFFICIENT_FUNDS', 402);

  const liveM = String(voiceId || '').match(/^live:(\d+)$/);
  const live = liveM ? liveVoice(liveM[1], userId) : null;
  const auto = !live && (voiceId === 'auto' || voiceId === undefined);
  const voice = auto || live ? null : narrator(voiceId) ? Number(voiceId) : null;
  const name = String(title || '').trim().slice(0, 120) || (own ? scenes[0].narration : ideaText).slice(0, 60);
  const r = run(
    `INSERT INTO video_projects (user_id, title, idea, own_script, scenes, tier, aspect, duration_s, language, voice_id, subtitles, music, status, live_voice_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    userId, name, ideaText || null, own ? 1 : 0, JSON.stringify(scenes), p.tier, p.aspect, p.duration_s, p.language,
    own && auto ? autoVoice(null) : voice, subtitles ? 1 : 0, music ? 1 : 0, own ? 'script_ready' : 'draft', live ? live.id : null,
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
  const narratorId = auto ? autoVoice(data.narrator) : voice;
  run("UPDATE video_projects SET scenes = ?, title = ?, character = ?, mood = ?, voice_id = ?, roles = ?, lipsync = ?, status = 'script_ready' WHERE id = ?",
    JSON.stringify(data.scenes), String(title || '').trim() ? name : (data.title || name).slice(0, 120),
    data.character || null, pick(MOODS, data.mood, 'happy'), narratorId,
    JSON.stringify(castVoices(data.roles || [], narratorId)), p.tier === 'pro' && (data.roles || []).length ? 1 : 0, id);
  return id;
}

/** "Boshqa variant": AI ssenariyni qaytadan yozadi (bepul, cheklangan marta). */
async function regenerate(project) {
  if (project.status !== 'script_ready' || project.own_script || !project.idea) throw new VideoError('BAD_STATE');
  if (project.regen_count >= config.VIDEO_MAX_REGEN) throw new VideoError('REGEN_LIMIT', 429);
  run('UPDATE video_projects SET regen_count = regen_count + 1 WHERE id = ?', project.id);
  const data = await aiScript(project, project.idea);
  if (!data.allowed) throw new VideoError('REFUSED', 400, data.reason);
  run('UPDATE video_projects SET scenes = ?, character = ?, mood = ?, roles = ? WHERE id = ?',
    JSON.stringify(data.scenes), data.character || null, pick(MOODS, data.mood, project.mood || 'happy'),
    JSON.stringify(castVoices(data.roles || [], project.voice_id)), project.id);
}

function markFailed(id, error) {
  run("UPDATE video_projects SET status = 'failed', error = ?, finished_at = datetime('now') WHERE id = ?", String(error).slice(0, 500), id);
}

/**
 * Videoni «xato» deb belgilab, pulni qaytaradi. Idempotent: video allaqachon yakunlangan (done/failed) bo'lsa
 * yoki shu video uchun qaytarish avval yozilgan bo'lsa — hech narsa qilmaydi (pul ikki marta qaytmaydi).
 * Qaytaradi: true — hozir qaytarildi.
 */
function failAndRefund(id, error, cents) {
  return tx(() => {
    const r = run(
      "UPDATE video_projects SET status = 'failed', error = ?, finished_at = datetime('now') WHERE id = ? AND status NOT IN ('failed', 'done')",
      String(error).slice(0, 500), id,
    );
    if (r.changes !== 1) return false;
    const p = get('SELECT user_id FROM video_projects WHERE id = ?', id);
    const already = get("SELECT 1 AS x FROM transactions WHERE user_id = ? AND type = 'video_refund' AND note = ?", p.user_id, `Video #${id}`);
    if (cents > 0 && !already) changeBalance(p.user_id, cents, 'video_refund', `Video #${id}`);
    return true;
  });
}

/** Foydalanuvchi sahnalarni tahrirladi (matn, rasm tavsifi, o'z rasmi) yoki sozlamalarni o'zgartirdi. */
function saveScenes(project, edited, opts = {}) {
  if (project.status !== 'script_ready') throw new VideoError('BAD_STATE');
  const old = scenesOf(project);
  let scenes = old;
  if (edited) {
    scenes = edited.slice(0, maxScenes(project)).map((s, i) => {
      const prev = old[s.index !== undefined ? s.index : i] || {};
      const image = s.image !== undefined ? s.image : s.removeImage ? null : prev.image || null;
      const speaker = s.speaker !== undefined ? String(s.speaker || '') : prev.speaker || '';
      return { narration: String(s.narration || '').trim().slice(0, 600), visual: String(s.visual || '').trim().slice(0, 600), image, speaker };
    }).filter((s) => s.narration || s.visual || s.image);
    if (!scenes.length) throw new VideoError('SCRIPT_REQUIRED');
    // O'chirilgan sahnalarning rasmlarini tozalaymiz
    const keep = new Set(scenes.map((s) => s.image).filter(Boolean));
    for (const s of old) if (s.image && !keep.has(s.image)) fs.rm(path.join(dirOf(project.id), s.image), { force: true }, () => {});
  }
  const fields = {};
  let roles = rolesOf(project);
  if (Array.isArray(opts.roles)) {
    // Personaj ovozlari (index bo'yicha); nom o'zgartirilsa — sahnalardagi nom ham yangilanadi
    roles = roles.map((r, i) => {
      const o = opts.roles[i] || {};
      const name = o.name !== undefined ? String(o.name).replace(/\s+/g, ' ').trim().slice(0, 40) || r.name : r.name;
      const vid = o.voice_id === undefined ? r.voice_id : narrator(o.voice_id) ? Number(o.voice_id) : null;
      const effect = o.effect === undefined ? r.effect || null : providers.EFFECTS[o.effect] ? o.effect : null;
      if (name !== r.name) scenes = scenes.map((s) => (s.speaker === r.name ? { ...s, speaker: name } : s));
      return { ...r, name, voice_id: vid, effect };
    });
    fields.roles = JSON.stringify(roles);
  }
  const names = new Set(roles.map((r) => r.name));
  scenes = scenes.map((s) => ({ ...s, speaker: names.has(s.speaker) ? s.speaker : '' }));
  fields.scenes = JSON.stringify(scenes);
  if (opts.lipsync !== undefined) fields.lipsync = opts.lipsync ? 1 : 0;
  if (opts.tier) fields.tier = project.duration_s > 60 ? 'pro' : pick(TIERS, opts.tier, project.tier);
  if (opts.voiceId !== undefined) {
    // "live:12" — tirik diktor, raqam — AI ovoz, bo'sh — ovozsiz
    const m = String(opts.voiceId).match(/^live:(\d+)$/);
    const live = m && liveVoice(m[1], project.user_id);
    fields.live_voice_id = live ? live.id : null;
    fields.voice_id = !live && narrator(opts.voiceId) ? Number(opts.voiceId) : null;
  }
  if (opts.subtitles !== undefined) fields.subtitles = opts.subtitles ? 1 : 0;
  if (opts.music !== undefined) fields.music = opts.music ? 1 : 0;
  const sets = Object.keys(fields).map((k) => `${k} = ?`).join(', ');
  run(`UPDATE video_projects SET ${sets} WHERE id = ?`, ...Object.values(fields), project.id);
}

/**
 * "Tasdiqlash": paket narxini yechadi.
 * AI ovoz — darhol navbatga. Tirik diktor — ovoz egasiga buyurtma (escrow), mijoz ovozni qabul qilgach video yig'iladi.
 */
function startRender(projectId, userId) {
  let liveOrder = null;
  tx(() => {
    const p = get('SELECT * FROM video_projects WHERE id = ? AND user_id = ?', Number(projectId), userId);
    if (!p || p.status !== 'script_ready') throw new VideoError('BAD_STATE');
    const scenes = scenesOf(p);
    if (!scenes.length) throw new VideoError('SCRIPT_REQUIRED');
    const q = quote(p);
    if (p.live_voice_id && !q.live) throw new VideoError('BAD_STATE');
    try {
      changeBalance(userId, -q.pkg, 'video', `Video #${p.id} — ${p.tier}, ${p.duration_s}s`);
      if (q.live) {
        const share = Math.floor((q.liveCents * config.OWNER_SHARE_PERCENT) / 100);
        const script = scenes.map((s, i) => `${i + 1}) ${s.narration}`).join('\n\n');
        const r = run(
          `INSERT INTO orders (voice_id, buyer_id, owner_id, hours, price_cents, owner_share_cents, platform_cents, purpose, script, due_at, video_id)
           VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?, datetime('now', ?), ?)`,
          q.live.id, userId, q.live.owner_id, q.liveCents, share, q.liveCents - share,
          `Video #${p.id}: ${p.title} (${p.duration_s}s, ${q.words} so'z)`.slice(0, 300), script, `+${config.DELIVERY_DAYS} days`, p.id,
        );
        liveOrder = Number(r.lastInsertRowid);
        changeBalance(userId, -q.liveCents, 'order', `#${liveOrder} — ${q.live.title} (video #${p.id})`);
      }
    } catch (err) {
      if (err.code === 'INSUFFICIENT_FUNDS') throw new VideoError('INSUFFICIENT_FUNDS', 402);
      throw err;
    }
    run(`UPDATE video_projects SET status = ?, progress = NULL, error = NULL, render_cents = ?, voice_cents = ?, voice_split = ?, order_id = ? WHERE id = ?`,
      liveOrder ? 'waiting_voice' : 'queued', q.pkg, q.voiceCents,
      JSON.stringify(q.split.map((x) => ({ voice_id: x.voice_id, cents: x.cents }))), liveOrder, p.id);
  });
  if (liveOrder) {
    require('../telegram').notifyAdmin(`🎙 Video #${projectId} uchun tirik diktor buyurtmasi #${liveOrder}\n${config.PUBLIC_URL || ''}/admin/orders`);
  } else {
    kick();
  }
}

/**
 * Buyurtma yopilganda (orders.js chaqiradi): ovoz qabul qilingan bo'lsa — video yig'iladi,
 * bekor qilingan / pul qaytarilgan bo'lsa — video paketi puli ham qaytadi.
 */
function onOrderClosed(orderId) {
  const o = get('SELECT * FROM orders WHERE id = ?', Number(orderId));
  if (!o || !o.video_id) return;
  const p = get("SELECT * FROM video_projects WHERE id = ? AND status = 'waiting_voice'", o.video_id);
  if (!p) return;
  if (o.status === 'completed' && o.result_path) {
    run("UPDATE video_projects SET status = 'queued' WHERE id = ?", p.id);
    setImmediate(kick);
  } else if (o.status === 'cancelled' || o.status === 'refunded') {
    failAndRefund(p.id, 'live voice order #' + o.id + ' ' + o.status, p.render_cents);
  }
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

/* ---------------- Navbat ----------------
 * Bir vaqtda bir nechta video tayyorlanadi: AI xizmatlarini (rasm, ovoz, klip) kutish hammasi uchun parallel.
 * Xotira ko'p yeydigan ffmpeg qadamlari esa ffmpeg.js dagi "slot"lar bilan cheklangan (512 MB serverda — bittadan).
 */
const MAX_ACTIVE = Number(process.env.VIDEO_MAX_ACTIVE) || 6;
const AI_PARALLEL = 3; // bitta video ichida bir vaqtda nechta AI so'rov (rasm / ovoz / klip)
const active = new Set();

function kick() {
  while (active.size < MAX_ACTIVE) {
    const ids = [...active];
    const next = get(
      `SELECT id FROM video_projects WHERE status = 'queued'${ids.length ? ` AND id NOT IN (${ids.map(() => '?').join(',')})` : ''} ORDER BY id LIMIT 1`,
      ...ids,
    );
    if (!next) return;
    active.add(next.id);
    render(next.id)
      .catch((err) => console.error(`Video #${next.id}:`, err.message))
      .finally(() => { active.delete(next.id); setImmediate(kick); });
  }
}

/** Ro'yxatni cheklangan parallellikda qayta ishlaydi (tartib saqlanadi). */
async function parallel(items, limit, fn) {
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const k = i++; await fn(items[k], k); }
  });
  await Promise.all(workers);
}

/** Taxminiy kutish: shu darajadagi oxirgi videolar qancha vaqt olgani bo'yicha. */
const DEFAULT_SECONDS = { economy: 90, standard: 600, pro: 900 };
function estimateSeconds(tier, duration = 30) {
  // Oxirgi videolar: videoning har bir soniyasi necha soniyada tayyorlangan
  const r = get(
    `SELECT AVG((julianday(finished_at) - julianday(started_at)) * 86400 / duration_s) AS s FROM (
       SELECT finished_at, started_at, duration_s FROM video_projects
       WHERE tier = ? AND status = 'done' AND started_at IS NOT NULL ORDER BY id DESC LIMIT 20)`,
    tier,
  );
  const perSec = (r && r.s) || (DEFAULT_SECONDS[tier] || 300) / 30;
  // Uzun video: AI so'rovlar parallel ketadi, soniyasi biroz tezroq chiqadi
  const k = duration > 60 ? 0.8 : 1;
  return Math.round(perSec * duration * k);
}
/** Mijozga ko'rsatish uchun: navbatda oldida nechta video bor va taxminan qancha qoldi (soniya). */
function waitInfo(p) {
  if (!['queued', 'rendering'].includes(p.status)) return null;
  const total = estimateSeconds(p.tier, p.duration_s);
  if (p.status === 'rendering' && p.started_at) {
    const elapsed = (Date.now() - new Date(p.started_at.replace(' ', 'T') + 'Z').getTime()) / 1000;
    return { ahead: 0, eta_s: Math.max(20, Math.round(total - elapsed)) };
  }
  const ahead = get("SELECT COUNT(*) AS n FROM video_projects WHERE status = 'queued' AND id < ?", p.id).n;
  const busy = get("SELECT COUNT(*) AS n FROM video_projects WHERE status = 'rendering'").n;
  // Bo'sh o'rin bo'lsa — darhol boshlanadi; aks holda oldidagilar tugashini kutadi
  const rounds = busy + ahead >= MAX_ACTIVE ? Math.ceil((ahead + 1) / MAX_ACTIVE) : 0;
  return { ahead, eta_s: total * (rounds + 1) };
}

/** Sayt qayta ishga tushganda: yarim qolgan videolar qaytadan navbatga. */
function resume() {
  // Yig'ish paytida server o'chib qolgan videolar. 2 marta urinilgan bo'lsa — qayta urinmaymiz (aks holda
  // xotira yetmay qolgan video serverni qayta-qayta o'chirib turadi), pulni qaytaramiz.
  for (const p of all("SELECT id, render_cents FROM video_projects WHERE status = 'rendering' AND render_attempts >= 2")) {
    failAndRefund(p.id, 'server restarted during rendering (2 attempts)', p.render_cents);
    require('../telegram').notifyAdmin(`⚠️ Video #${p.id} 2 marta yig'ilmay qoldi (server o'chdi), pul qaytarildi.`);
  }
  run("UPDATE video_projects SET status = 'queued' WHERE status = 'rendering'");
  kick();
}

class StopError extends Error {}
/** Mijoz «To'xtatish» bosganmi */
const stopAsked = (id) => Boolean((get('SELECT cancel_requested AS c FROM video_projects WHERE id = ?', id) || {}).c);

/**
 * «To'xtatish»: navbatdagi video — pul to'liq qaytadi; tayyorlanayotgan — keyingi AI so'rovdan oldin to'xtaydi,
 * bajarilmagan qism puli qaytadi. Qaytaradi: 'stopped' | 'stopping' | false
 */
function requestStop(project) {
  if (project.status === 'queued') {
    return failAndRefund(project.id, 'stopped: user (queued)', project.render_cents) ? 'stopped' : false;
  }
  if (project.status === 'rendering') {
    run('UPDATE video_projects SET cancel_requested = 1 WHERE id = ?', project.id);
    return 'stopping';
  }
  return false;
}

function progress(id, key, vars) {
  run('UPDATE video_projects SET progress = ? WHERE id = ?', JSON.stringify({ key, ...vars }), id);
}

const DEMO_COLORS = ['0x3b6fd8', '0x2f9e6b', '0xd8863b', '0x8e4fd1', '0xd14f6b', '0x2b8fa8', '0x9e8a2f', '0x555c99'];
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

async function render(id) {
  run("UPDATE video_projects SET status = 'rendering', render_attempts = render_attempts + 1, started_at = COALESCE(started_at, datetime('now')) WHERE id = ?", id);
  const p = get('SELECT * FROM video_projects WHERE id = ?', id);
  const cwd = dirOf(id);
  fs.mkdirSync(path.join(cwd, 'fonts'), { recursive: true });
  for (const f of ['DejaVuSans.ttf', 'DejaVuSans-Bold.ttf']) {
    fs.copyFileSync(path.join(config.ROOT, 'assets', 'fonts', f), path.join(cwd, 'fonts', f));
  }
  const scenes = scenesOf(p);
  const wh = ff.size(p.tier, p.aspect);
  const voice = narrator(p.voice_id);
  const roles = rolesOf(p);
  const voiceOf = (s) => narrator(sceneVoiceId(p, s, roles));
  const lipSet = new Set(ai.hasFal() ? lipScenes(p, scenes, roles) : []);
  const target = p.duration_s / scenes.length;
  // To'xtatish: har AI so'rovdan oldin tekshiriladi. Bajarilgan ishlar hisobi — qaytariladigan pul uchun
  const useAi = p.tier !== 'economy' && ai.hasFal();
  const units = { total: scenes.filter((s) => !s.image).length + (useAi ? scenes.length : 0) + lipSet.size, done: 0 };
  const guard = () => { if (stopAsked(id)) throw new StopError('stopped by user'); };
  const shouldStop = () => stopAsked(id);
  const useAiVideo = p.tier !== 'economy' && ai.hasFal();

  try {
    // 1) Rasmlar (bir nechtasi bir vaqtda)
    let done = 0;
    await parallel(scenes, AI_PARALLEL, async (s, i) => {
      if (s.image) { s.file = s.image; return; }
      const existing = fs.readdirSync(cwd).find((f) => f.startsWith(`ai_${i}.`));
      if (existing) { s.file = existing; return; } // qayta ishga tushganda tayyor rasm qayta chizilmaydi
      if (ai.hasFal()) {
        guard();
        const prompt = [p.character, s.visual || s.narration].filter(Boolean).join('. ');
        const img = await ai.makeImage({ prompt, aspect: p.aspect, tier: p.tier });
        units.done++;
        s.file = `ai_${i}${img.ext}`;
        fs.writeFileSync(path.join(cwd, s.file), img.buffer);
      } else {
        s.file = `ai_${i}.png`;
        await ff.colorImage(s.file, wh, DEMO_COLORS[i % DEMO_COLORS.length], cwd);
      }
      progress(id, 'video.p_image', { n: ++done, of: scenes.length });
    });

    // 2) Ovoz: har sahna alohida, uzunligi o'lchanadi
    // Klonlarni oldindan tayyorlab qo'yamiz (parallel so'rovlar bir xil klonni ishlatsin)
    const used = new Map();
    for (const s of scenes) { const v = voiceOf(s); if (v) used.set(v.id, v); }
    for (const v of used.values()) await providers.voiceIdFor(v).catch((e) => console.error("Klon oldindan tayyorlanmadi (zaxira ishlaydi):", e.message));
    const order = p.order_id ? get('SELECT * FROM orders WHERE id = ?', p.order_id) : null;
    if (order && order.result_path) {
      // Tirik diktor: bitta audio fayl. Sahnalar uzunligi matn uzunligiga qarab taqsimlanadi.
      progress(id, 'video.p_voice', { n: 1, of: 1 });
      const src = require('../uploads').absPath(order.result_path);
      const liveFile = 'live' + path.extname(src).toLowerCase();
      fs.copyFileSync(src, path.join(cwd, liveFile));
      const total = (await ff.duration(liveFile, cwd)) || p.duration_s;
      const lens = scenes.map((s) => Math.max(1, String(s.narration || '').length));
      const sum = lens.reduce((a, b) => a + b, 0);
      scenes.forEach((s, i) => { s.seconds = Math.max(2, (total * lens[i]) / sum); });
      scenes[scenes.length - 1].seconds += 0.6;
      const all = scenes.reduce((n, s) => n + s.seconds, 0);
      await ff.normAudio(liveFile, 'a_all.wav', all, cwd);
      scenes.forEach((s, i) => { s.audio = i === 0 ? 'a_all.wav' : null; });
    }
    done = 0;
    if (!(order && order.result_path)) await parallel(scenes, AI_PARALLEL, async (s, i) => {
      let speech = 0;
      const sv = voiceOf(s);
      if (sv && s.narration) {
        guard();
        const role = s.speaker ? roles.find((r) => r.name === s.speaker) : null;
        const out = await providers.speak(sv, s.narration, { effect: role && role.effect ? role.effect : null });
        progress(id, 'video.p_voice', { n: ++done, of: scenes.length });
        s.rawAudio = `voice_${i}${out.ext}`;
        fs.writeFileSync(path.join(cwd, s.rawAudio), out.buffer);
        speech = await ff.duration(s.rawAudio, cwd);
      }
      // Sahna uzunligi: tanlangan davomiylik bo'yicha, lekin ovoz sig'maydigan bo'lsa — cho'ziladi
      s.seconds = Math.min(30, Math.max(target, speech + 0.5, 2));
      s.audio = `a_${i}.wav`;
      if (s.rawAudio) await ff.normAudio(s.rawAudio, s.audio, s.seconds, cwd);
      else await ff.silence(s.audio, s.seconds, cwd);
    });

    // 3) Har sahna videosi: AI klip so'rovlari parallel; ffmpeg qismi slot bo'shashini kutadi
    done = 0;
    // To'langan, lekin bajarib bo'lmaydigan lab sinxroni (masalan, AI video xizmati o'chiq) — puli qaytadi
    let lipFailed = lipScenes(p, scenes, roles).length - (useAiVideo ? lipSet.size : 0);
    await parallel(scenes, AI_PARALLEL, async (s, i) => {
      s.part = `v_${i}.mp4`;
      if (useAiVideo) {
        const clip = `clip_${i}.mp4`;
        if (!fs.existsSync(path.join(cwd, clip))) {
          guard();
          const buf = await ai.animate({
            shouldStop,
            tier: p.tier,
            imageBuffer: fs.readFileSync(path.join(cwd, s.file)),
            imageMime: MIME[path.extname(s.file).toLowerCase()] || 'image/jpeg',
            prompt: s.visual || s.narration,
            aspect: p.aspect,
            seconds: s.seconds,
          });
          fs.writeFileSync(path.join(cwd, clip), buf);
        }
        units.done++;
        await ff.fitClip(clip, s.part, s.seconds, wh, cwd);
        if (lipSet.has(i) && s.rawAudio) {
          // Lab sinxroni: personaj lablari shu sahna nutqiga moslanadi. Chiqmasa — oddiy klip qoladi, puli qaytadi
          const lip = `lip_${i}.mp4`;
          try {
            if (!fs.existsSync(path.join(cwd, lip))) {
              guard();
              progress(id, 'video.p_lipsync', { n: i + 1, of: scenes.length });
              const buf = await ai.lipsync({ videoBuffer: fs.readFileSync(path.join(cwd, s.part)), audioBuffer: fs.readFileSync(path.join(cwd, s.audio)), audioMime: 'audio/wav' });
              fs.writeFileSync(path.join(cwd, lip), buf);
            }
            units.done++;
            await ff.fitClip(lip, s.part, s.seconds, wh, cwd);
          } catch (err) {
            if (err instanceof StopError) throw err;
            console.error(`Video #${id} lipsync scene ${i}:`, err.message);
            lipFailed++;
          }
        } else if (lipSet.has(i)) {
          lipFailed++; // ovoz chiqmadi — lab sinxroni ham yo'q
        }
        progress(id, 'video.p_clip', { n: ++done, of: scenes.length });
      } else {
        await ff.kenBurns(s.file, s.part, s.seconds, wh, i, cwd);
        progress(id, 'video.p_slide', { n: ++done, of: scenes.length });
      }
    });

    // 4) Yig'ish
    guard();
    progress(id, 'video.p_final', {});
    let assFile = null;
    if (p.subtitles && scenes.some((s) => s.narration)) {
      assFile = 'subs.ass';
      ff.writeAss(path.join(cwd, assFile), scenes, wh);
    }
    const music = p.music ? pickMusic(p.mood) : null;
    const total = scenes.reduce((n, s) => n + s.seconds, 0);
    await ff.assemble({ cwd, videoParts: scenes.map((s) => s.part), audioParts: scenes.map((s) => s.audio).filter(Boolean), assFile, music, total, out: 'result.mp4' });

    // Oraliq fayllarni tozalash (rasmlar va AI klipler qoladi — qayta tayyorlash kerak bo'lsa)
    for (const f of fs.readdirSync(cwd)) {
      if (/^(v_|a_|voice_)\d+\.|^live\.|^(a_all\.wav|video_only\.mp4|audio_all\.wav|v\.txt|a\.txt|subs\.ass)$/.test(f)) fs.rmSync(path.join(cwd, f), { force: true });
    }
    fs.rmSync(path.join(cwd, 'fonts'), { recursive: true, force: true });

    tx(() => {
      run("UPDATE video_projects SET status = 'done', progress = NULL, result_path = ?, finished_at = datetime('now') WHERE id = ?",
        path.join('video', String(id), 'result.mp4'), id);
      // Ovoz egalariga ulush: har ovoz o'qigan qismi bo'yicha (eski videolar — bitta diktor)
      let split = null;
      try { split = JSON.parse(p.voice_split || 'null'); } catch { split = null; }
      if (!Array.isArray(split)) split = voice && p.voice_cents > 0 ? [{ voice_id: voice.id, cents: p.voice_cents }] : [];
      for (const x of split) {
        const v = get('SELECT owner_id FROM voices WHERE id = ?', Number(x.voice_id));
        const share = Math.floor((Number(x.cents) * config.OWNER_SHARE_PERCENT) / 100);
        if (v && share > 0) changeBalance(v.owner_id, share, 'tts_earning', `Video #${id}`);
      }
      if (lipFailed > 0) changeBalance(p.user_id, lipFailed * config.VIDEO_LIPSYNC_CENTS, 'video_refund', `Video #${id} — lab sinxroni (${lipFailed})`);
    });
    require('../telegram').notifyAdmin(`🎥 Video #${id} tayyor (${p.tier}, ${p.duration_s}s): ${p.title}\n${config.PUBLIC_URL || ''}/admin/videos`);
  } catch (err) {
    if (err instanceof StopError || stopAsked(id)) {
      // Bajarilgan AI ishlar (rasm, klip) puli ushlab qolinadi, qolgani qaytadi
      const left = units.total ? Math.max(0, 1 - units.done / units.total) : 1;
      const refund = Math.floor(p.render_cents * left);
      failAndRefund(id, `stopped: user (${units.done}/${units.total})`, refund);
      run('UPDATE video_projects SET progress = ? WHERE id = ?', JSON.stringify({ key: 'video.p_stopped', refund_cents: refund }), id);
      require('../telegram').notifyAdmin(`⏹ Video #${id} mijoz tomonidan to'xtatildi (${units.done}/${units.total}), qaytarildi: $${(refund / 100).toFixed(2)}`);
      return;
    }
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

/**
 * Tayyor videoni foydalanuvchining Telegram'iga (hisobi botga ulangan bo'lsa) yuborish.
 * Natija: 'sent' | 'TG_OFF' | 'TG_NOT_LINKED' | 'NOT_READY' | 'TOO_BIG' | 'TOO_OFTEN' | 'FAILED'
 */
const tgSentAt = new Map();
async function sendToTelegram(project, userId) {
  const tg = require('../telegram');
  if (!tg.isEnabled()) return 'TG_OFF';
  const acc = get('SELECT chat_id FROM tg_accounts WHERE user_id = ?', userId);
  if (!acc) return 'TG_NOT_LINKED';
  const file = path.join(dirOf(project.id), 'result.mp4');
  if (project.status !== 'done' || !fs.existsSync(file)) return 'NOT_READY';
  if (fs.statSync(file).size > 49 * 1024 * 1024) return 'TOO_BIG';
  const key = userId + ':' + project.id;
  if (Date.now() - (tgSentAt.get(key) || 0) < 60 * 1000) return 'TOO_OFTEN';
  tgSentAt.set(key, Date.now());
  try {
    await tg.sendVideo(acc.chat_id, fs.readFileSync(file), `golos-video-${project.id}.mp4`, {
      caption: `🎥 ${String(project.title || '').slice(0, 200)}\n${config.PUBLIC_URL || 'https://sonomedia.uz'}`,
      supports_streaming: 'true',
    });
    return 'sent';
  } catch (err) {
    tgSentAt.delete(key);
    console.error('Video → Telegram:', err.message);
    return 'FAILED';
  }
}

module.exports = {
  sendToTelegram, rolesOf, sceneVoiceId, lipScenes, requestStop, vipOf, vipDurations, VIP_DURATIONS, scenesFor, maxScenes,
  TIERS, ASPECTS, DURATIONS, LANGS, MOODS, SCENES_FOR, VIDEO_DIR, MUSIC_DIR, MUSIC_EXT, VideoError,
  create, regenerate, saveScenes, startRender, onOrderClosed, liveVoices, liveVoice, liveRate, livePrice, quote, scenesOf, narratorVoices, packagePrice, priceTable,
  resume, kick, forUser, waitInfo, estimateSeconds, dirOf, isImageName, musicFiles, samples, setSample,
};
