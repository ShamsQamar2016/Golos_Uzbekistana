/**
 * AI ovoz xizmatlari. Har bir provayder ikkita ishni qiladi:
 *   ensureVoice(voice)  -> namunadan ovoz nusxasini yaratadi (kerak bo'lsa), provider_voice_id qaytaradi
 *   synthesize(voice, providerVoiceId, text) -> { buffer, mime, ext }
 *
 * Qaysi biri ishlashini .env dagi TTS_PROVIDER belgilaydi.
 */
const fs = require('node:fs');
const path = require('node:path');
const config = require('../config');

// Tezlik va kayfiyat (buyurtmachi tanlaydi)
const SPEEDS = { slow: 0.85, normal: 1, fast: 1.15 };
const MOODS = {
  calm: { stability: 0.7, style: 0 },
  lively: { stability: 0.3, style: 0.35 },
  comic: { stability: 0.18, style: 0.9 }, // kulgili: ohang erkin, ifoda kuchli (o'ynoqi, hazilomuz)
};

/**
 * Ovoz effektlari (tayyor audioga ffmpeg bilan qo'shiladi):
 *   cartoon — ingichka va tezroq (multfilm qahramoni), giant — yo'g'on va sekin, robot — metall, radio — eski raciya/telefon
 */
const EFFECTS = {
  cartoon: 'aresample=44100,asetrate=44100*1.38,aresample=44100,atempo=0.86',
  giant: 'aresample=44100,asetrate=44100*0.74,aresample=44100,atempo=1.12',
  robot: "aresample=44100,afftfilt=real='hypot(re,im)*sin(0)':imag='hypot(re,im)*cos(0)':win_size=512:overlap=0.75,aecho=0.8:0.6:12:0.3,volume=1.6",
  radio: 'aresample=44100,highpass=f=450,lowpass=f=2800,acrusher=bits=9:mix=0.35,acompressor=threshold=0.08:ratio=6,volume=1.4',
};
async function applyEffect(out, effect) {
  const af = EFFECTS[effect];
  if (!af) return out;
  const os = require('node:os');
  const crypto = require('node:crypto');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fx-'));
  try {
    fs.writeFileSync(path.join(dir, 'in' + (out.ext || '.mp3')), out.buffer);
    await require('../video/ffmpeg').run(['-i', 'in' + (out.ext || '.mp3'), '-af', af, '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '128k', 'out.mp3'], dir);
    return { buffer: fs.readFileSync(path.join(dir, 'out.mp3')), mime: 'audio/mpeg', ext: '.mp3', effect, id: crypto.randomBytes(2).toString('hex') };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
/** Egasi kulgili/effektli variantlarga ruxsat bermagan bo'lsa — oddiy «jonli» ohang, effektsiz */
function funAllowed(voice) {
  return !(voice && voice.ai_fun === 0);
}
const { absPath } = require('../uploads');

const MIME_BY_EXT = {
  '.webm': 'audio/webm', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac',
};

function sampleFile(voice) {
  const p = absPath(voice.sample_path);
  const ext = path.extname(p).toLowerCase();
  return { path: p, ext, mime: MIME_BY_EXT[ext] || 'application/octet-stream', buffer: fs.readFileSync(p) };
}

class ProviderError extends Error {
  constructor(message, status) {
    super(message);
    this.code = 'PROVIDER_ERROR';
    this.status = status;
  }
}

async function readError(res) {
  const body = await res.text().catch(() => '');
  const err = new ProviderError(`HTTP ${res.status}: ${body.slice(0, 300)}`, res.status);
  // ElevenLabs: klon o'rinlari to'lgan yoki ovoz o'chirilgan
  if (/voice_limit_reached/.test(body)) err.voiceLimit = true;
  if (res.status === 404 || /voice_not_found/.test(body)) err.voiceMissing = true;
  return err;
}

/** ElevenLabs modeli: admin panelda tanlangani (sozlama), bo'lmasa — Render'dagi ELEVENLABS_MODEL */
const ELEVEN_MODELS = ['eleven_multilingual_v2', 'eleven_v3', 'eleven_flash_v2_5', 'eleven_turbo_v2_5'];
function elevenModel() {
  try {
    const row = require('../db').get("SELECT value FROM settings WHERE key = 'eleven_model'");
    if (row && ELEVEN_MODELS.includes(row.value)) return row.value;
  } catch { /* baza hali tayyor emas */ }
  return config.ELEVENLABS_MODEL;
}

/* ---------------- Demo: kalitsiz, mahalliy sinov uchun ---------------- */
// Haqiqiy ovoz yaratmaydi: matndagi har bir so'z uchun qisqa signal chaladi.
// Sayt, balans, API va to'lovlar zanjirini tekshirish uchun.
const demo = {
  name: 'demo',
  async ensureVoice(voice) {
    return 'demo-' + voice.id;
  },
  async synthesize(voice, providerVoiceId, text) {
    const rate = 16000;
    const words = text.split(/\s+/).filter(Boolean).slice(0, 600);
    const base = voice.gender === 'female' ? 330 : 196;
    const samples = [];
    words.forEach((w, i) => {
      const freq = base * (1 + ((w.length + i) % 5) * 0.06);
      const len = Math.floor(rate * Math.min(0.12 + w.length * 0.03, 0.45));
      for (let n = 0; n < len; n++) {
        const env = Math.sin((Math.PI * n) / len);
        samples.push(Math.round(Math.sin((2 * Math.PI * freq * n) / rate) * env * 9000));
      }
      const gap = /[.!?]$/.test(w) ? 0.35 : 0.08;
      for (let n = 0; n < rate * gap; n++) samples.push(0);
    });
    const data = Buffer.alloc(samples.length * 2);
    samples.forEach((s, i) => data.writeInt16LE(s, i * 2));
    const h = Buffer.alloc(44);
    h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8);
    h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
    h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
    h.write('data', 36); h.writeUInt32LE(data.length, 40);
    return { buffer: Buffer.concat([h, data]), mime: 'audio/wav', ext: '.wav' };
  },
};

/* ---------------- ElevenLabs: Instant Voice Cloning ---------------- */
const ELEVEN = (process.env.ELEVENLABS_API_BASE || 'https://api.elevenlabs.io') + '/v1';
const elevenlabs = {
  name: 'elevenlabs',
  async ensureVoice(voice) {
    if (voice.provider === 'elevenlabs' && voice.provider_voice_id) return voice.provider_voice_id;
    if (!config.ELEVENLABS_API_KEY) throw new ProviderError('ELEVENLABS_API_KEY is not set');
    const s = sampleFile(voice);
    const form = new FormData();
    form.append('name', `golos-${voice.id}`);
    form.append('description', `Golos Uzbekistana voice #${voice.id} (owner consent on file)`);
    form.append('files', new Blob([s.buffer], { type: s.mime }), 'sample' + s.ext);
    const res = await fetch(`${ELEVEN}/voices/add`, {
      method: 'POST',
      headers: { 'xi-api-key': config.ELEVENLABS_API_KEY },
      body: form,
    });
    if (!res.ok) throw await readError(res);
    const json = await res.json();
    if (!json.voice_id) throw new ProviderError('ElevenLabs: voice_id missing');
    return json.voice_id;
  },
  async removeVoice(providerVoiceId) {
    const res = await fetch(`${ELEVEN}/voices/${encodeURIComponent(providerVoiceId)}`, {
      method: 'DELETE',
      headers: { 'xi-api-key': config.ELEVENLABS_API_KEY },
    });
    if (!res.ok && res.status !== 404) throw await readError(res);
  },
  async synthesize(voice, providerVoiceId, text, opts = {}) {
    const model = opts.model || elevenModel();
    let stability = MOODS[opts.mood] ? MOODS[opts.mood].stability : config.ELEVENLABS_STABILITY;
    // v3 modeli barqarorlikni faqat 0 / 0.5 / 1 qiymatlarida qabul qiladi
    if (/^eleven_v3/.test(model)) stability = stability < 0.25 ? 0 : stability < 0.75 ? 0.5 : 1;
    const res = await fetch(`${ELEVEN}/text-to-speech/${encodeURIComponent(providerVoiceId)}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'xi-api-key': config.ELEVENLABS_API_KEY, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
      body: JSON.stringify({
        text,
        model_id: model,
        // O'xshashlikni oshirish: ovoz egasiga imkon qadar yaqin
        voice_settings: {
          // Kayfiyat: vazmin — barqarorroq, jonli — ohang erkinroq va ifodaliroq
          stability,
          similarity_boost: config.ELEVENLABS_SIMILARITY,
          style: MOODS[opts.mood] ? MOODS[opts.mood].style : 0,
          use_speaker_boost: true,
          ...(SPEEDS[opts.speed] && SPEEDS[opts.speed] !== 1 ? { speed: SPEEDS[opts.speed] } : {}),
        },
      }),
    });
    if (!res.ok) throw await readError(res);
    return { buffer: Buffer.from(await res.arrayBuffer()), mime: 'audio/mpeg', ext: '.mp3' };
  },
};

/* ---------------- fal.ai: namunadan har safar klonlaydigan modellar (F5-TTS) ---------------- */
const fal = {
  name: 'fal',
  async ensureVoice(voice) {
    // F5-TTS oldindan ovoz yaratmaydi: namuna har bir so'rov bilan yuboriladi.
    return 'fal-ref-' + voice.id;
  },
  async synthesize(voice, providerVoiceId, text) {
    if (!config.FAL_KEY) throw new ProviderError('FAL_KEY is not set');
    const s = sampleFile(voice);
    const refUrl = `data:${s.mime};base64,${s.buffer.toString('base64')}`;
    const res = await fetch(`https://fal.run/${config.FAL_TTS_MODEL}`, {
      method: 'POST',
      headers: { Authorization: `Key ${config.FAL_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ gen_text: text, ref_audio_url: refUrl, model_type: 'F5-TTS', remove_silence: true }),
    });
    if (!res.ok) throw await readError(res);
    const json = await res.json();
    const url = (json.audio_url && json.audio_url.url) || (json.audio && json.audio.url);
    if (!url) throw new ProviderError('fal.ai: audio url missing in response');
    const audio = await fetch(url);
    if (!audio.ok) throw await readError(audio);
    const mime = (audio.headers.get('content-type') || 'audio/wav').split(';')[0];
    const ext = mime.includes('mpeg') ? '.mp3' : mime.includes('ogg') ? '.ogg' : '.wav';
    return { buffer: Buffer.from(await audio.arrayBuffer()), mime, ext };
  },
};

/* ---------------- NeuronAI (my.neuronai.uz): o'zbek tiliga ixtisoslashgan, klon ovoz ----------------
 * Klon: 10–15 soniyalik toza yozuv + aynan nima deyilgani (ref_text). Namunamizning boshidagi bo'lak
 * NeuronAI'ning o'z nutqni tanish xizmati bilan matnga aylantiriladi va gap chegarasida kesiladi.
 */
async function neuronError(res) {
  const body = await res.text().catch(() => '');
  const err = new ProviderError(`NeuronAI HTTP ${res.status}: ${body.slice(0, 300)}`, res.status);
  if (res.status === 404 || /not_found/.test(body)) err.voiceMissing = true;
  return err;
}
const neuronHeaders = () => ({ Authorization: `Bearer ${config.NEURONAI_API_KEY}` });
/** Matn tili: ruscha (kirill, o'zbekcha harflarsiz) bo'lsa — ru, aks holda ovoz tili */
function neuronLang(voice, text) {
  const t = String(text || '');
  const cyr = /[\u0400-\u04FF]/.test(t) && !/[ўқғҳЎҚҒҲ]/.test(t);
  if (voice.language === 'ru') return 'ru';
  if (voice.language === 'uz_ru' && cyr && /[ыэщъ]/i.test(t)) return 'ru';
  return 'uz';
}
const neuronai = {
  name: 'neuronai',
  async ensureVoice(voice) {
    if (!config.NEURONAI_API_KEY) throw new ProviderError('NEURONAI_API_KEY is not set');
    const os = require('node:os');
    const ff = require('../video/ffmpeg');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nai-'));
    try {
      const s = sampleFile(voice);
      fs.writeFileSync(path.join(dir, 'in' + s.ext), s.buffer);
      // 1) Boshidagi 25 soniya — matnga
      await ff.run(['-i', 'in' + s.ext, '-t', '25', '-ac', '1', '-ar', '24000', 'head.wav'], dir);
      const fd = new FormData();
      fd.append('file', new Blob([fs.readFileSync(path.join(dir, 'head.wav'))], { type: 'audio/wav' }), 'head.wav');
      fd.append('language', voice.language === 'ru' ? 'ru' : voice.language === 'uz_ru' ? 'auto' : 'uz');
      const sr = await fetch(`${config.NEURONAI_API_BASE}/v1/stt/transcribe`, { method: 'POST', headers: neuronHeaders(), body: fd, signal: AbortSignal.timeout(120000) });
      if (!sr.ok) throw await neuronError(sr);
      const segs = (((await sr.json()).data || {}).segments || []).filter((x) => String(x.text || '').trim());
      if (!segs.length) throw new ProviderError('NeuronAI: namunada nutq topilmadi');
      // 2) 10–15 soniyalik bo'lak: gaplar chegarasida
      const start = Math.max(0, segs[0].start - 0.15);
      let end = segs[0].end; let text = segs[0].text.trim();
      for (const x of segs.slice(1)) {
        if (x.end - start > 15) break;
        end = x.end; text += ' ' + x.text.trim();
      }
      if (end - start < 5) { end = Math.min(start + 12, segs[segs.length - 1].end); text = segs.filter((x) => x.start < end).map((x) => x.text.trim()).join(' '); }
      await ff.run(['-ss', start.toFixed(2), '-i', 'head.wav', '-t', (end - start + 0.2).toFixed(2), '-c:a', 'pcm_s16le', 'ref.wav'], dir);
      // 3) Klon yaratish
      const cf = new FormData();
      cf.append('name', `golos-${voice.id}`);
      cf.append('language', voice.language === 'ru' ? 'ru' : 'uz');
      cf.append('ref_audio', new Blob([fs.readFileSync(path.join(dir, 'ref.wav'))], { type: 'audio/wav' }), 'ref.wav');
      cf.append('ref_text', text.slice(0, 1000));
      cf.append('category', 'narration');
      const cr = await fetch(`${config.NEURONAI_API_BASE}/v1/tts/voices`, { method: 'POST', headers: neuronHeaders(), body: cf, signal: AbortSignal.timeout(120000) });
      if (!cr.ok) throw await neuronError(cr);
      const id = ((await cr.json()).data || {}).id;
      if (!id) throw new ProviderError('NeuronAI: voice id missing');
      return id;
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  },
  async removeVoice(id) {
    const res = await fetch(`${config.NEURONAI_API_BASE}/v1/tts/voices/${encodeURIComponent(id)}`, { method: 'DELETE', headers: neuronHeaders() });
    if (!res.ok && res.status !== 404) throw await neuronError(res);
  },
  async synthesize(voice, providerVoiceId, text, opts = {}) {
    if (!config.NEURONAI_API_KEY) throw new ProviderError('NEURONAI_API_KEY is not set');
    const res = await fetch(`${config.NEURONAI_API_BASE}/v1/tts/synthesize`, {
      method: 'POST',
      headers: { ...neuronHeaders(), 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
      body: JSON.stringify({
        voice_id: providerVoiceId, text, language: neuronLang(voice, text), quality: config.NEURONAI_QUALITY,
        speed: SPEEDS[opts.speed] || 1, format: 'mp3',
      }),
      signal: AbortSignal.timeout(180000),
    });
    if (!res.ok) throw await neuronError(res);
    return { buffer: Buffer.from(await res.arrayBuffer()), mime: 'audio/mpeg', ext: '.mp3' };
  },
};

const PROVIDERS = { demo, elevenlabs, fal, neuronai };

function current() {
  return PROVIDERS[config.TTS_PROVIDER] || demo;
}

/**
 * Ovozning provayderdagi nusxasi (klon) id si. Kerak bo'lsa yaratadi.
 * ElevenLabs'da klon o'rinlari cheklangan (tarifga qarab). O'rinlar to'lsa — sayt yaratgan klonlardan
 * eng uzoq vaqt ishlatilmaganini o'chirib, o'rnini bo'shatadi. O'chirilgan ovoz keyingi safar
 * kerak bo'lganda o'zi qayta yaratiladi (bir necha soniya ko'proq vaqt oladi).
 * Sayt bazasida yo'q klonlarga (boshqa dasturlaringizniki) hech qachon tegmaydi.
 */
const creating = new Map(); // voice.id -> Promise: bir vaqtda kelgan ikki so'rov ikkita nusxa yaratmasin
function voiceIdFor(voice) {
  if (creating.has(voice.id)) return creating.get(voice.id);
  const p = voiceIdNow(voice).finally(() => creating.delete(voice.id));
  creating.set(voice.id, p);
  return p;
}
async function voiceIdNow(voice) {
  const { get, run } = require('../db');
  const provider = current();
  const fresh = get('SELECT provider, provider_voice_id FROM voices WHERE id = ?', voice.id) || {};
  let id = fresh.provider === provider.name ? fresh.provider_voice_id : null;
  if (!id) {
    for (let attempt = 0; ; attempt++) {
      try {
        id = await provider.ensureVoice({ ...voice, provider: fresh.provider, provider_voice_id: null });
        break;
      } catch (err) {
        if (!err.voiceLimit || !provider.removeVoice || attempt >= 3) {
          if (err.voiceLimit) err.message = 'Klon o\'rinlari to\'lgan va bo\'shatib bo\'lmadi (sayt yaratgan klon yo\'q). ' + err.message;
          throw err;
        }
        const old = get(
          `SELECT id, provider_voice_id FROM voices WHERE provider = ? AND provider_voice_id IS NOT NULL AND id != ?
           ORDER BY COALESCE(ai_used_at, '1970') LIMIT 1`, provider.name, voice.id,
        );
        if (!old) throw err;
        console.log(`AI ovoz: klon o'rinlari to'lgan — eng kam ishlatilgan ovoz #${old.id} klonini bo'shatyapmiz`);
        await provider.removeVoice(old.provider_voice_id);
        run('UPDATE voices SET provider_voice_id = NULL WHERE id = ?', old.id);
      }
    }
    run('UPDATE voices SET provider = ?, provider_voice_id = ? WHERE id = ?', provider.name, id, voice.id);
  }
  run("UPDATE voices SET ai_used_at = datetime('now') WHERE id = ?", voice.id);
  return id;
}

/** Ovozning AI nusxasini xizmatdan o'chiradi va bazadan uzadi. Xizmat javob bermasa — id bazada qoladi, false qaytadi. */
async function removeClones(voice) {
  const { get, run } = require('../db');
  const v = get('SELECT * FROM voices WHERE id = ?', voice.id);
  if (!v) return true;
  let ok = true;
  for (const [prov, col] of [[PROVIDERS[v.provider] || current(), 'provider_voice_id'], [neuronai, 'neuron_voice_id']]) {
    if (!v[col]) continue;
    try {
      if (prov.removeVoice) await prov.removeVoice(v[col]);
      run(`UPDATE voices SET ${col} = NULL WHERE id = ? AND ${col} = ?`, v.id, v[col]);
    } catch (e) { ok = false; console.error(`Klon #${v.id} o'chirilmadi (${prov.name}):`, e.message); }
  }
  return ok;
}

/** Endi kerak bo'lmagan nusxalar: AI o'chirilgan, rad etilgan yoki hisobi o'chirilgan ovozlar + xizmatdagi ortiqcha «golos-N» */
async function orphanClones() {
  const { get, all } = require('../db');
  const active = (v) => v && v.ai_consent === 1 && v.ai_enabled === 1 && v.ai_approved === 1 && !v.is_minor;
  const out = [];
  for (const v of all('SELECT * FROM voices WHERE provider_voice_id IS NOT NULL OR neuron_voice_id IS NOT NULL')) {
    if (active(v)) continue;
    if (v.provider_voice_id) out.push({ provider: v.provider || current().name, id: v.provider_voice_id, voice: v.id });
    if (v.neuron_voice_id) out.push({ provider: 'neuronai', id: v.neuron_voice_id, voice: v.id });
  }
  if (config.ELEVENLABS_API_KEY) {
    const res = await fetch(`${ELEVEN}/voices`, { headers: { 'xi-api-key': config.ELEVENLABS_API_KEY }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw await readError(res);
    for (const x of (await res.json()).voices || []) {
      const m = /^golos-(\d+)$/.exec(x.name || '');
      if (!m || out.some((o) => o.id === x.voice_id)) continue; // boshqa dasturlaringiz ovozlariga tegilmaydi
      const v = get('SELECT * FROM voices WHERE id = ?', Number(m[1]));
      if (active(v) && v.provider_voice_id === x.voice_id) continue;
      out.push({ provider: 'elevenlabs', id: x.voice_id, voice: Number(m[1]) });
    }
  }
  return out;
}
async function removeOrphans() {
  const { run } = require('../db');
  let n = 0;
  for (const o of await orphanClones()) {
    const prov = PROVIDERS[o.provider];
    try {
      if (prov && prov.removeVoice) await prov.removeVoice(o.id);
      run('UPDATE voices SET provider_voice_id = NULL WHERE provider_voice_id = ?', o.id);
      run('UPDATE voices SET neuron_voice_id = NULL WHERE neuron_voice_id = ?', o.id);
      n++;
    } catch (e) { console.error(`Ortiqcha klon o'chirilmadi (${o.provider}):`, e.message); }
  }
  return n;
}

/** Matnni ovozga aylantiradi. Klon tashqarida o'chirilgan bo'lsa — qayta yaratib, bir marta qayta urinadi. */
async function speak(voice, text, opts = {}) {
  const { run } = require('../db');
  // Ohang ko'rsatilmagan joylar (bepul sinov, video diktori): «jonli» — ovoz egasiga eng o'xshash
  if (!opts.mood) opts = { ...opts, mood: 'lively' };
  if (!funAllowed(voice)) opts = { ...opts, mood: opts.mood === 'comic' ? 'lively' : opts.mood, effect: null };
  // O'zbekcha raqam, sana, qisqartmalarni so'zga aylantiramiz (narx asl matn bo'yicha hisoblangan)
  text = require('./normalize-uz').normalize(text);
  const provider = current();
  let out;
  try {
    const id = await voiceIdFor(voice); // klon yaratish ham xato berishi mumkin (kredit, o'rin) — zaxiraga o'tadi
    try {
      out = await provider.synthesize(voice, id, text, opts);
    } catch (err) {
      if (!err.voiceMissing || provider.name === 'demo') throw err;
      run('UPDATE voices SET provider_voice_id = NULL WHERE id = ?', voice.id);
      out = await provider.synthesize(voice, await voiceIdFor(voice), text, opts);
    }
  } catch (err) {
    // Asosiy xizmat ishlamadi (kredit tugagan, xizmat o'chiq...) — zaxira xizmatda o'sha diktorning o'z klon ovozi bilan
    const fb = fallbackProvider();
    if (!fb) throw err;
    console.error(`AI ovoz: ${provider.name} ishlamadi (${String(err.message).slice(0, 160)}) — ${fb.name} zaxirasiga o'tildi`);
    try {
      out = await speakWith(fb, voice, text, opts);
    } catch (err2) {
      err.message += ` | zaxira ${fb.name}: ${String(err2.message).slice(0, 200)}`;
      throw err;
    }
  }
  return opts.effect ? applyEffect(out, opts.effect) : out;
}

/** Zaxira ovoz xizmati (asosiydan boshqa bo'lsa va sozlangan bo'lsa) */
function fallbackProvider() {
  const fb = PROVIDERS[config.TTS_FALLBACK];
  return fb && fb.name !== current().name && fb.name !== 'demo' ? fb : null;
}
/** Zaxira xizmatda: klon id alohida ustunda (voices.neuron_voice_id) saqlanadi */
async function speakWith(fb, voice, text, opts) {
  const { get, run } = require('../db');
  const col = fb.name === 'neuronai' ? 'neuron_voice_id' : null;
  let id = col ? (get(`SELECT ${col} AS v FROM voices WHERE id = ?`, voice.id) || {}).v : null;
  if (!id) {
    id = await fb.ensureVoice(voice);
    if (col) run(`UPDATE voices SET ${col} = ? WHERE id = ?`, id, voice.id);
  }
  try {
    const out = await fb.synthesize(voice, id, text, opts);
    return { ...out, provider: fb.name };
  } catch (err) {
    if (!err.voiceMissing || !col) throw err;
    run(`UPDATE voices SET ${col} = NULL WHERE id = ?`, voice.id);
    id = await fb.ensureVoice(voice);
    run(`UPDATE voices SET ${col} = ? WHERE id = ?`, id, voice.id);
    return { ...(await fb.synthesize(voice, id, text, opts)), provider: fb.name };
  }
}

/** Admin solishtiruvi uchun: to'g'ridan-to'g'ri zaxira xizmatda */
function speakWithFallback(voice, text, opts) {
  const fb = fallbackProvider();
  if (!fb) throw new ProviderError('zaxira xizmat sozlanmagan');
  return speakWith(fb, voice, text, opts);
}

module.exports = { speakWithFallback, elevenModel, ELEVEN_MODELS, PROVIDERS, fallbackProvider, current, speak, voiceIdFor, removeClones, orphanClones, removeOrphans, ProviderError, SPEEDS, MOODS, EFFECTS, applyEffect, funAllowed };
