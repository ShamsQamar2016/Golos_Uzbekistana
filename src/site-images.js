/**
 * Sayt bezak rasmlari: admin fal.ai (FLUX) orqali variantlar yaratadi va bittasini tanlaydi.
 * Rasmlar uploads/site/ da; tanlangani settings jadvalida (site_img_<joy>).
 * Rasmdagi odamlar AI chizgan — ular faqat bezak, hech qachon "bizning diktor" sifatida ko'rsatilmaydi.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { get, run } = require('./db');
const config = require('./config');

const DIR = path.join(config.UPLOAD_DIR, 'site');
fs.mkdirSync(DIR, { recursive: true });

const NO_TEXT = ' No text, no letters, no logos, no watermark. Photorealistic, high quality.';
const SLOTS = {
  hero: {
    size: 'landscape_4_3',
    prompt: 'Professional photo of a young Uzbek woman and an Uzbek man, voice actors, in a modern recording studio, large-diaphragm condenser microphones with pop filters, studio headphones, warm amber light with soft teal accents, acoustic foam panels, a subtle Uzbek ikat textile on the wall, cinematic, shallow depth of field, friendly confident expressions.',
  },
  try: {
    size: 'landscape_4_3',
    prompt: 'Smiling young Uzbek man wearing studio headphones listening to a voice sample on a laptop in a bright modern cafe, warm natural light, teal and orange accents, cozy and friendly atmosphere, shallow depth of field.',
  },
  ai: {
    size: 'landscape_16_9',
    prompt: 'Abstract glowing sound wave in cyan and violet flowing across a dark navy background, faint geometric Uzbek girih ornament pattern in the background, futuristic AI voice synthesis concept, elegant, high detail.',
  },
  live: {
    size: 'landscape_16_9',
    prompt: 'Uzbek male voice actor in his thirties reading a script into a studio microphone in a cozy home studio, headphones, warm lamp light, dark acoustic panels, documentary photo style.',
  },
  add: {
    size: 'landscape_16_9',
    prompt: 'Young Uzbek woman recording her voice with a smartphone and headphones at a cozy home desk, soft daylight from a window, friendly relaxed atmosphere.',
  },
  video: {
    size: 'landscape_16_9',
    prompt: 'Studio microphone with a glowing sound wave that turns into floating video frames and film strips, dark blue background with teal and warm orange light, creative video production concept.',
  },
  ad: {
    size: 'landscape_16_9',
    prompt: 'Professional radio microphone in the foreground, behind it a softly blurred colorful Tashkent bazaar at golden hour, warm vibrant colors, advertising concept.',
  },
  legend: {
    size: 'landscape_16_9',
    prompt: 'Nostalgic still life: an old 1970s radio receiver, a vintage ribbon microphone and vinyl records on a wooden table, warm sepia light, dust floating in a light beam, no people.',
  },
};

const settingKey = (slot) => 'site_img_' + slot;

/** Tanlangan rasm manzili yoki null */
function url(slot) {
  const row = get('SELECT value FROM settings WHERE key = ?', settingKey(slot));
  return row && row.value && fs.existsSync(path.join(DIR, row.value)) ? '/site-img/' + row.value : null;
}
function all() {
  const out = {};
  for (const s of Object.keys(SLOTS)) out[s] = url(s);
  return out;
}

/** Shu joy uchun yaratilgan variantlar (eng yangisi birinchi) */
function candidates(slot) {
  try {
    return fs.readdirSync(DIR).filter((f) => f.startsWith(slot + '_'))
      .map((f) => ({ name: f, t: fs.statSync(path.join(DIR, f)).mtimeMs })).sort((a, b) => b.t - a.t).map((x) => x.name);
  } catch { return []; }
}
function chosen(slot) {
  const row = get('SELECT value FROM settings WHERE key = ?', settingKey(slot));
  return row ? row.value : null;
}

/** Siqish: kengligi 1600 px gacha, WebP (bo'lmasa JPG) */
async function compress(srcAbs, base) {
  const ff = require('./video/ffmpeg');
  const webp = path.join(DIR, base + '.webp');
  try {
    await ff.heavy(() => ff.run(['-i', srcAbs, '-vf', "scale='min(1600,iw)':-2", '-c:v', 'libwebp', '-quality', '80', webp]));
    return path.basename(webp);
  } catch {
    const jpg = path.join(DIR, base + '.jpg');
    await ff.heavy(() => ff.run(['-i', srcAbs, '-vf', "scale='min(1600,iw)':-2", '-q:v', '4', jpg]));
    return path.basename(jpg);
  }
}

/** fal.ai orqali 2 ta variant yaratadi. prompt — admin o'zgartirgan bo'lishi mumkin */
async function generate(slot, prompt) {
  const s = SLOTS[slot];
  if (!s) throw new Error('unknown slot');
  if (!config.FAL_KEY) { const e = new Error('FAL_KEY yo\'q'); e.code = 'NO_KEY'; throw e; }
  const res = await fetch(`${process.env.FAL_RUN_BASE || 'https://fal.run'}/${config.VIDEO_IMAGE_MODELS.standard}`, {
    method: 'POST',
    headers: { Authorization: `Key ${config.FAL_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: String(prompt || s.prompt).slice(0, 1500) + NO_TEXT, image_size: s.size, num_images: 2, enable_safety_checker: true }),
    signal: AbortSignal.timeout(180000),
  });
  if (!res.ok) throw new Error('fal.ai ' + res.status + ': ' + (await res.text()).slice(0, 300));
  const json = await res.json();
  const out = [];
  for (const img of json.images || []) {
    const buf = Buffer.from(await (await fetch(img.url, { signal: AbortSignal.timeout(60000) })).arrayBuffer());
    const base = `${slot}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const tmp = path.join(DIR, base + '.src');
    fs.writeFileSync(tmp, buf);
    try { out.push(await compress(tmp, base)); } finally { fs.rm(tmp, { force: true }, () => {}); }
  }
  return out;
}

/** Admin o'z rasmini yuklaydi (JPG/PNG/WEBP): siqiladi va shu joyga darhol qo'yiladi */
async function upload(slot, buffer) {
  if (!SLOTS[slot]) throw new Error('unknown slot');
  const base = `${slot}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const tmp = path.join(DIR, base + '.src');
  fs.writeFileSync(tmp, buffer);
  let name;
  try { name = await compress(tmp, base); } finally { fs.rm(tmp, { force: true }, () => {}); }
  pick(slot, name);
  return name;
}

function pick(slot, name) {
  if (!SLOTS[slot] || !candidates(slot).includes(name)) return false;
  run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', settingKey(slot), name);
  return true;
}
function clear(slot) { run('DELETE FROM settings WHERE key = ?', settingKey(slot)); }
function remove(slot, name) {
  if (!candidates(slot).includes(name)) return;
  if (chosen(slot) === name) clear(slot);
  fs.rm(path.join(DIR, name), { force: true }, () => {});
}

module.exports = { SLOTS, DIR, url, all, candidates, chosen, generate, upload, pick, clear, remove };
