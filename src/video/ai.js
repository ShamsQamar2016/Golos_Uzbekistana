/**
 * Video uchun AI xizmatlari:
 *   writeScript() — Claude ssenariy yozadi (sahnalar: diktor matni + rasm tavsifi)
 *   makeImage()   — fal.ai (FLUX) sahna rasmini chizadi
 *   animate()     — fal.ai (Kling) rasmdan 5/10 soniyalik jonli video yasaydi
 * Kalit bo'lmasa — demo javoblar (butun jarayonni kalitsiz sinash uchun).
 */
const config = require('../config');

class VideoAiError extends Error {
  constructor(code, detail) {
    super(detail || code);
    this.code = code;
  }
}

const hasClaude = () => Boolean(process.env.ANTHROPIC_API_KEY);
const hasFal = () => Boolean(config.FAL_KEY);

let client = null;
function anthropic() {
  if (!client) {
    let sdk;
    try { sdk = require('@anthropic-ai/sdk'); } catch { throw new VideoAiError('AI_FAILED', '@anthropic-ai/sdk is not installed (run npm install)'); }
    const Anthropic = sdk.default || sdk;
    client = new Anthropic({ maxRetries: 2, timeout: 600 * 1000 });
  }
  return client;
}

const LANG_NAME = { uz: 'Uzbek (Latin script)', 'uz-cyrl': 'Uzbek (Cyrillic script)', ru: 'Russian' };

const SCRIPT_SYSTEM = `You write short video scripts for "Golos Uzbekistana", a voice-over marketplace in Uzbekistan.
The customer describes an idea; you return a script split into scenes. Each scene becomes one picture (or a short animated clip made from that picture) with a voice-over line.

Rules for the script:
- "narration": the words spoken in that scene, in the requested language and script. Natural, warm, spoken style; no stage directions, no emoji, no speaker names inside the text. Keep each line short enough to say in the scene's time (about 2.5 words per second).
- "speaker": who says that scene's words — an empty string for the off-screen narrator, or exactly one name from "roles". Only one speaker per scene. When a character speaks, the "visual" must show that character's face clearly, facing the camera, mouth visible (so the lips can be animated).
- "roles": the characters who speak in the video (at most 4), each with a short name in the requested language, gender (male/female) and age (child/young/adult/senior). Use characters' own voices when the idea is a dialogue, a sketch, a cartoon or an ad with talking characters; otherwise return an empty list and let the narrator tell everything. A mix (narrator plus characters) is fine.
- "visual": an English description of the picture for an image generator: subject, setting, style, colors, camera angle. One or two sentences. Keep the same characters and style across scenes (repeat their look in every scene). Never ask for written text, letters or logos in the picture.
- "title": a short title in the requested language.
- "character": if the video has recurring characters, one English sentence fixing their look (species/age, clothes, colors) so every picture matches; otherwise an empty string. Also use it inside each "visual".
- "mood": background music mood — one of kids, happy, calm, epic, corporate.
- "narrator": the best narrator voice for this video — gender (male/female) and age (young/adult/senior).
- For children's content: gentle, positive, educational, simple words, bright friendly cartoon style, nothing scary or violent.

Content you must refuse (set "allowed" to false, explain briefly in "reason" in the requested language, and return an empty scenes list):
- depicting or imitating real, identifiable people (celebrities, politicians, private persons) — deepfakes;
- political campaigning or propaganda, hate, extremism, violence or weapons glorification;
- sexual or adult content, anything sexualizing minors;
- fraud, scams, fake news, medical or financial claims presented as fact, gambling;
- ads for alcohol, tobacco, drugs.
Otherwise set "allowed" to true and "reason" to an empty string.`;

const SCRIPT_SCHEMA = {
  type: 'object',
  properties: {
    allowed: { type: 'boolean' },
    reason: { type: 'string' },
    title: { type: 'string' },
    character: { type: 'string' },
    roles: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          gender: { type: 'string', enum: ['male', 'female'] },
          age: { type: 'string', enum: ['child', 'young', 'adult', 'senior'] },
        },
        required: ['name', 'gender', 'age'],
        additionalProperties: false,
      },
    },
    mood: { type: 'string', enum: ['kids', 'happy', 'calm', 'epic', 'corporate'] },
    narrator: {
      type: 'object',
      properties: { gender: { type: 'string', enum: ['male', 'female'] }, age: { type: 'string', enum: ['young', 'adult', 'senior'] } },
      required: ['gender', 'age'],
      additionalProperties: false,
    },
    scenes: {
      type: 'array',
      items: {
        type: 'object',
        properties: { narration: { type: 'string' }, visual: { type: 'string' }, speaker: { type: 'string' } },
        required: ['narration', 'visual', 'speaker'],
        additionalProperties: false,
      },
    },
  },
  required: ['allowed', 'reason', 'title', 'character', 'roles', 'mood', 'narrator', 'scenes'],
  additionalProperties: false,
};

/** Demo ssenariy (kalitsiz): g'oya matnidan oddiy sahnalar. */
function demoScript({ idea, scenes, language }) {
  const base = String(idea).replace(/\s+/g, ' ').trim().slice(0, 120);
  const line = {
    uz: (i) => `${i + 1}-sahna. ${base}`,
    'uz-cyrl': (i) => `${i + 1}-саҳна. ${base}`,
    ru: (i) => `Сцена ${i + 1}. ${base}`,
  }[language] || ((i) => `${i + 1}. ${base}`);
  return {
    allowed: true,
    reason: '',
    title: base.slice(0, 60) || 'Video',
    character: '',
    roles: [],
    mood: /bola|multf|детск|мульт|бола|мулт/i.test(base) ? 'kids' : 'happy',
    narrator: { gender: 'female', age: 'adult' },
    scenes: Array.from({ length: scenes }, (_, i) => ({ narration: line(i), visual: `Colorful illustration, scene ${i + 1}: ${base}` })),
  };
}

/** Personajlar ro'yxatini tozalash: nomi bor, takrorlanmaydi, ko'pi bilan VIDEO_MAX_ROLES ta */
function cleanRoles(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).map((r) => ({
    name: String((r && r.name) || '').replace(/\s+/g, ' ').trim().slice(0, 40),
    gender: r && r.gender === 'female' ? 'female' : 'male',
    age: ['child', 'young', 'adult', 'senior'].includes(r && r.age) ? r.age : 'adult',
  })).filter((r) => r.name && !seen.has(r.name) && seen.add(r.name)).slice(0, config.VIDEO_MAX_ROLES);
}

async function writeScript({ idea, scenes, seconds, language, aspect, tier }) {
  const maxScenes = Math.max(config.VIDEO_MAX_IMAGES, scenes);
  if (!hasClaude()) return demoScript({ idea, scenes, language });
  const words = Math.max(4, Math.floor((seconds / scenes) * 2.3));
  const user = `Idea from the customer:\n"""\n${String(idea).slice(0, 2000)}\n"""\n\n`
    + `Language and script of narration: ${LANG_NAME[language] || LANG_NAME.uz}.\n`
    + `Total video length: ${seconds} seconds. Exactly ${scenes} scenes, about ${words} words of narration per scene.\n`
    + `Frame: ${aspect === '9:16' ? 'vertical 9:16' : aspect === '1:1' ? 'square 1:1' : 'horizontal 16:9'}.`;
  let msg;
  try {
    msg = await anthropic().messages.create({
      model: config.VIDEO_SCRIPT_MODELS[tier] || config.VIDEO_SCRIPT_MODELS.economy,
      max_tokens: Math.min(20000, 1500 + scenes * 160), // uzun (VIP) video — ko'p sahna
      system: [{ type: 'text', text: SCRIPT_SYSTEM, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: user }],
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCRIPT_SCHEMA } },
    });
  } catch (err) {
    if (err instanceof VideoAiError) throw err;
    throw new VideoAiError('AI_FAILED', err.message);
  }
  if (msg.stop_reason === 'refusal') return { allowed: false, reason: '', title: '', scenes: [] };
  const text = (msg.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  let data;
  try { data = JSON.parse(text); } catch { throw new VideoAiError('AI_FAILED', 'bad JSON from model'); }
  if (!data || typeof data.allowed !== 'boolean' || !Array.isArray(data.scenes)) throw new VideoAiError('AI_FAILED', 'bad script shape');
  data.roles = cleanRoles(data.roles);
  const names = new Set(data.roles.map((r) => r.name));
  data.scenes = data.scenes
    .map((s) => ({
      narration: String(s.narration || '').trim().slice(0, 600),
      visual: String(s.visual || '').trim().slice(0, 600),
      speaker: names.has(String(s.speaker || '').trim()) ? String(s.speaker).trim() : '',
    }))
    .filter((s) => s.narration || s.visual)
    .slice(0, maxScenes);
  data.character = String(data.character || '').slice(0, 400);
  if (data.allowed && !data.scenes.length) throw new VideoAiError('AI_FAILED', 'empty script');
  return data;
}

/* ---------------- fal.ai ---------------- */

async function falError(res) {
  const body = await res.text().catch(() => '');
  return new VideoAiError('FAL_FAILED', `fal.ai HTTP ${res.status}: ${body.slice(0, 300)}`);
}

async function download(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw await falError(res);
  return Buffer.from(await res.arrayBuffer());
}

const IMAGE_SIZE = { '9:16': 'portrait_16_9', '16:9': 'landscape_16_9', '1:1': 'square_hd' };
// Rasm generatoriga doim qo'shiladigan xavfsizlik va sifat talablari
const IMAGE_SUFFIX = '. High quality, detailed. No text, no letters, no logos, no watermarks. Fictional characters only.';

/** Sahna rasmi: { buffer, ext } */
async function makeImage({ prompt, aspect, tier }) {
  const model = config.VIDEO_IMAGE_MODELS[tier] || config.VIDEO_IMAGE_MODELS.economy;
  const res = await fetch(`https://fal.run/${model}`, {
    method: 'POST',
    headers: { Authorization: `Key ${config.FAL_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: String(prompt).slice(0, 1500) + IMAGE_SUFFIX, image_size: IMAGE_SIZE[aspect] || 'landscape_16_9', num_images: 1, enable_safety_checker: true }),
    signal: AbortSignal.timeout(180000),
  });
  if (!res.ok) throw await falError(res);
  const json = await res.json();
  const img = json.images && json.images[0];
  if (!img || !img.url) throw new VideoAiError('FAL_FAILED', 'fal.ai: image url missing');
  if (json.has_nsfw_concepts && json.has_nsfw_concepts[0]) throw new VideoAiError('UNSAFE', 'image flagged by safety checker');
  const buffer = await download(img.url);
  const type = String(img.content_type || '');
  return { buffer, ext: type.includes('png') ? '.png' : '.jpg' };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Rasmdan video klip (fal queue API). Qaytaradi: mp4 buffer. */
async function animate({ tier, imageBuffer, imageMime, prompt, aspect, seconds, onWait, shouldStop }) {
  const model = tier === 'pro' ? config.VIDEO_PRO_MODEL : config.VIDEO_STANDARD_MODEL;
  const headers = { Authorization: `Key ${config.FAL_KEY}`, 'Content-Type': 'application/json' };
  const res = await fetch(`https://queue.fal.run/${model}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      prompt: (String(prompt).slice(0, 1200) || 'gentle natural motion') + '. Smooth, natural motion.',
      // Kling versiyalari rasmni turli nom bilan qabul qiladi — ikkalasini yuboramiz
      image_url: `data:${imageMime};base64,${imageBuffer.toString('base64')}`,
      start_image_url: `data:${imageMime};base64,${imageBuffer.toString('base64')}`,
      negative_prompt: 'blur, distort, low quality, text, watermark',
      generate_audio: false, // ovoz o'zimizniki — Kling ovozi uchun ortiqcha pul to'lamaymiz
      duration: seconds > 7 ? '10' : '5', // 5–7 soniyalik sahna uchun 5 soniyalik klip yetadi (oxirgi kadr ushlanadi)
      aspect_ratio: aspect,
    }),
    signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) throw await falError(res);
  const job = await res.json();
  const statusUrl = job.status_url || `https://queue.fal.run/${model}/requests/${job.request_id}/status`;
  const resultUrl = job.response_url || `https://queue.fal.run/${model}/requests/${job.request_id}`;
  const deadline = Date.now() + 15 * 60 * 1000;
  for (;;) {
    if (Date.now() > deadline) throw new VideoAiError('FAL_FAILED', 'fal.ai: video timeout');
    if (shouldStop && shouldStop()) {
      // Mijoz to'xtatdi: navbatdagi so'rovni fal.ai da ham bekor qilamiz (boshlanmagan bo'lsa — pul olinmaydi)
      fetch(`https://queue.fal.run/${model}/requests/${job.request_id}/cancel`, { method: 'PUT', headers, signal: AbortSignal.timeout(15000) }).catch(() => {});
      throw new VideoAiError('STOPPED', 'stopped by user');
    }
    await sleep(5000);
    const s = await fetch(statusUrl, { headers, signal: AbortSignal.timeout(30000) }).catch(() => null);
    if (!s) continue; // vaqtinchalik tarmoq uzilishi — qayta so'raymiz
    if (!s.ok && s.status !== 202) throw await falError(s);
    const st = await s.json().catch(() => ({}));
    if (onWait) onWait(st.status);
    if (st.status === 'COMPLETED') break;
    if (st.status === 'FAILED' || st.error) throw new VideoAiError('FAL_FAILED', 'fal.ai: ' + (st.error || 'failed'));
  }
  const r = await fetch(resultUrl, { headers, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw await falError(r);
  const out = await r.json();
  const url = (out.video && out.video.url) || (out.data && out.data.video && out.data.video.url);
  if (!url) throw new VideoAiError('FAL_FAILED', 'fal.ai: video url missing');
  return download(url);
}

/**
 * Faylni fal.ai ga yuklash (katta videoni base64 bilan yubormaslik uchun). Bo'lmasa — data URI.
 */
async function falUrl(buffer, mime, name) {
  try {
    const init = await fetch('https://rest.alpha.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3', {
      method: 'POST',
      headers: { Authorization: `Key ${config.FAL_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content_type: mime, file_name: name }),
      signal: AbortSignal.timeout(30000),
    });
    if (!init.ok) throw new Error('initiate ' + init.status);
    const { upload_url: put, file_url: url } = await init.json();
    const up = await fetch(put, { method: 'PUT', headers: { 'Content-Type': mime }, body: buffer, signal: AbortSignal.timeout(120000) });
    if (!up.ok || !url) throw new Error('upload ' + up.status);
    return url;
  } catch (err) {
    console.error('fal storage:', err.message, '— data URI bilan yuboriladi');
    return `data:${mime};base64,${buffer.toString('base64')}`;
  }
}

/** fal queue: so'rov yuborib, natija tayyor bo'lguncha kutadi. Qaytaradi: natija JSON */
async function falQueue(model, body, onWait) {
  const headers = { Authorization: `Key ${config.FAL_KEY}`, 'Content-Type': 'application/json' };
  const res = await fetch(`https://queue.fal.run/${model}`, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw await falError(res);
  const job = await res.json();
  const statusUrl = job.status_url || `https://queue.fal.run/${model}/requests/${job.request_id}/status`;
  const resultUrl = job.response_url || `https://queue.fal.run/${model}/requests/${job.request_id}`;
  const deadline = Date.now() + 15 * 60 * 1000;
  for (;;) {
    if (Date.now() > deadline) throw new VideoAiError('FAL_FAILED', 'fal.ai: timeout');
    await sleep(5000);
    const s = await fetch(statusUrl, { headers, signal: AbortSignal.timeout(30000) }).catch(() => null);
    if (!s) continue;
    if (!s.ok && s.status !== 202) throw await falError(s);
    const st = await s.json().catch(() => ({}));
    if (onWait) onWait(st.status);
    if (st.status === 'COMPLETED') break;
    if (st.status === 'FAILED' || st.error) throw new VideoAiError('FAL_FAILED', 'fal.ai: ' + (st.error || 'failed'));
  }
  const r = await fetch(resultUrl, { headers, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw await falError(r);
  return r.json();
}

/**
 * Lab sinxroni (Pro): ovozsiz sahna klipi + shu sahnaning nutqi -> personaj lablari nutqqa mos harakatlanadigan klip.
 * Qaytaradi: mp4 buffer.
 */
async function lipsync({ videoBuffer, audioBuffer, audioMime }) {
  const [videoUrl, audioUrl] = await Promise.all([
    falUrl(videoBuffer, 'video/mp4', 'scene.mp4'),
    falUrl(audioBuffer, audioMime || 'audio/wav', 'speech.wav'),
  ]);
  const out = await falQueue(config.VIDEO_LIPSYNC_MODEL, { video_url: videoUrl, audio_url: audioUrl, sync_mode: 'cut_off' });
  const url = (out.video && out.video.url) || (out.data && out.data.video && out.data.video.url);
  if (!url) throw new VideoAiError('FAL_FAILED', 'fal.ai lipsync: video url missing');
  return download(url);
}

module.exports = { writeScript, makeImage, animate, lipsync, cleanRoles, hasClaude, hasFal, VideoAiError, SCRIPT_SCHEMA };
