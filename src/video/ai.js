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
    client = new Anthropic({ maxRetries: 2, timeout: 120 * 1000 });
  }
  return client;
}

const LANG_NAME = { uz: 'Uzbek (Latin script)', 'uz-cyrl': 'Uzbek (Cyrillic script)', ru: 'Russian' };

const SCRIPT_SYSTEM = `You write short video scripts for "Golos Uzbekistana", a voice-over marketplace in Uzbekistan.
The customer describes an idea; you return a script split into scenes. Each scene becomes one picture (or a short animated clip made from that picture) with a voice-over line.

Rules for the script:
- "narration": what the narrator says in that scene, in the requested language and script. Natural, warm, spoken style; no stage directions, no emoji, no speaker names. Keep each line short enough to say in the scene's time (about 2.5 words per second).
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
        properties: { narration: { type: 'string' }, visual: { type: 'string' } },
        required: ['narration', 'visual'],
        additionalProperties: false,
      },
    },
  },
  required: ['allowed', 'reason', 'title', 'character', 'mood', 'narrator', 'scenes'],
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
    mood: /bola|multf|детск|мульт|бола|мулт/i.test(base) ? 'kids' : 'happy',
    narrator: { gender: 'female', age: 'adult' },
    scenes: Array.from({ length: scenes }, (_, i) => ({ narration: line(i), visual: `Colorful illustration, scene ${i + 1}: ${base}` })),
  };
}

async function writeScript({ idea, scenes, seconds, language, aspect, tier }) {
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
      max_tokens: 4000,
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
  data.scenes = data.scenes
    .map((s) => ({ narration: String(s.narration || '').trim().slice(0, 600), visual: String(s.visual || '').trim().slice(0, 600) }))
    .filter((s) => s.narration || s.visual)
    .slice(0, config.VIDEO_MAX_IMAGES);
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
async function animate({ tier, imageBuffer, imageMime, prompt, aspect, seconds, onWait }) {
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

module.exports = { writeScript, makeImage, animate, hasClaude, hasFal, VideoAiError, SCRIPT_SCHEMA };
