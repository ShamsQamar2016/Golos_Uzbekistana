/**
 * AI audio reklama: g'oya -> reklama matni (AI) -> ovoz tanlash -> ovozlashtirish -> fon musiqasi -> MP3.
 * Matn yozish bepul (kunlik cheklov bilan); pul faqat ovozlashtirish uchun (AI narxi, belgilar soni bo'yicha).
 */
const fs = require('node:fs');
const path = require('node:path');
const { all, get, run } = require('./db');
const config = require('./config');

const DURATIONS = [15, 30, 60];
const LANGS = ['uz', 'uz-cyrl', 'ru'];
const LANG_NAME = { uz: 'Uzbek (Latin script)', 'uz-cyrl': 'Uzbek (Cyrillic script)', ru: 'Russian' };
const MOODS = ['happy', 'calm', 'epic', 'corporate', 'kids'];
const PER_DAY = Number(process.env.AD_SCRIPT_PER_DAY) || 20;

class AdError extends Error {
  constructor(code, detail) { super(detail || code); this.code = code; }
}

const SYSTEM = `You write radio-style audio advertisements for "Golos Uzbekistana", a voice-over marketplace in Uzbekistan.
The customer describes their business or offer; you return the text that a single narrator will read, plus a music mood and the best narrator.

Rules:
- "text": the narrator's words only, in the requested language and script. Natural spoken style, short sentences, a clear hook at the start and a call to action at the end (address, phone, website or "hoziroq keling" — only details the customer gave; never invent phone numbers, addresses, prices or discounts).
- Length: about 2.3 words per second of the requested duration. No stage directions, no emoji, no speaker names, no hashtags.
- Write numbers the way the customer wrote them (digits are fine; the site converts them to words).
- "title": 2–5 words in the requested language.
- "mood": background music mood — one of happy, calm, epic, corporate, kids.
- "narrator": best voice — gender (male/female) and age (young/adult/senior).

Refuse (set "allowed" to false, explain briefly in "reason" in the requested language, empty "text") for:
- alcohol, tobacco, vapes, drugs, gambling, betting, pyramid schemes, loans with misleading promises;
- political campaigning, hate, extremism, violence;
- adult content; medical or financial claims presented as guaranteed facts;
- imitating or naming real celebrities or other real people as endorsers.
Otherwise "allowed" is true and "reason" is an empty string.`;

const SCHEMA = {
  type: 'object',
  properties: {
    allowed: { type: 'boolean' },
    reason: { type: 'string' },
    title: { type: 'string' },
    text: { type: 'string' },
    mood: { type: 'string', enum: MOODS },
    narrator: {
      type: 'object',
      properties: { gender: { type: 'string', enum: ['male', 'female'] }, age: { type: 'string', enum: ['young', 'adult', 'senior'] } },
      required: ['gender', 'age'],
      additionalProperties: false,
    },
  },
  required: ['allowed', 'reason', 'title', 'text', 'mood', 'narrator'],
  additionalProperties: false,
};

function demo({ brief, language }) {
  const b = String(brief).replace(/\s+/g, ' ').trim().slice(0, 300);
  const text = {
    uz: `Diqqat, diqqat! ${b} Hoziroq keling — sizni kutamiz!`,
    'uz-cyrl': `Диққат, диққат! ${b} Ҳозироқ келинг — сизни кутамиз!`,
    ru: `Внимание! ${b} Приходите прямо сейчас — мы вас ждём!`,
  }[language];
  return { allowed: true, reason: '', title: b.slice(0, 40), text, mood: 'happy', narrator: { gender: 'male', age: 'adult' } };
}

/** Kunlik bepul matn yozish chegarasi (foydalanuvchi bo'yicha) */
function checkLimit(userId) {
  const key = 'ad:' + userId;
  const n = get("SELECT COUNT(*) AS n FROM free_tries WHERE ip_hash = ? AND kind = 'ad_script' AND created_at > datetime('now', '-1 day')", key).n;
  if (n >= PER_DAY) throw new AdError('LIMIT');
  return () => run("INSERT INTO free_tries (ip_hash, voice_id, chars, kind) VALUES (?, 0, 0, 'ad_script')", key);
}

async function writeAd({ userId, brief, seconds, language }) {
  const b = String(brief || '').trim();
  if (b.length < 5) throw new AdError('BRIEF_REQUIRED');
  const sec = DURATIONS.includes(Number(seconds)) ? Number(seconds) : 30;
  const lang = LANGS.includes(language) ? language : 'uz';
  const count = checkLimit(userId);
  let data;
  if (!process.env.ANTHROPIC_API_KEY) {
    data = demo({ brief: b, language: lang });
  } else {
    let msg;
    try {
      const sdk = require('@anthropic-ai/sdk');
      const Anthropic = sdk.default || sdk;
      msg = await new Anthropic({ maxRetries: 2, timeout: 60 * 1000 }).messages.create({
        model: config.VIDEO_SCRIPT_MODELS.economy,
        max_tokens: 1500,
        system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: `About the business / offer:\n"""\n${b.slice(0, 2000)}\n"""\n\nLanguage and script: ${LANG_NAME[lang]}.\nDuration: ${sec} seconds (about ${Math.round(sec * 2.3)} words).` }],
        output_config: { format: { type: 'json_schema', schema: SCHEMA } },
      });
    } catch (err) {
      console.error('Audio reklama matni:', err.message);
      throw new AdError('AI_FAILED');
    }
    if (msg.stop_reason === 'refusal') return { allowed: false, reason: '', text: '' };
    try {
      data = JSON.parse((msg.content || []).filter((x) => x.type === 'text').map((x) => x.text).join(''));
    } catch { throw new AdError('AI_FAILED'); }
  }
  count();
  data.text = String(data.text || '').trim().slice(0, 3000);
  data.voices = data.allowed ? suggestVoices({ ...data.narrator, language: lang }) : [];
  data.musicMoods = musicMoods();
  return data;
}

/** AI ga ruxsat berilgan ovozlar: avval mos (jinsi, tili, yoshi), keyin qolganlari */
function aiVoices() {
  return all(
    `SELECT v.id, v.title, v.gender, v.age_group, v.language, v.category, v.ai_price_cents, v.plays, v.photo_path, v.is_minor FROM voices v JOIN users u ON u.id = v.owner_id
     WHERE v.status = 'approved' AND v.ai_consent = 1 AND v.ai_enabled = 1 AND v.ai_approved = 1 AND v.is_minor = 0 AND v.category != 'legend' AND u.is_blocked = 0
     ORDER BY v.category = 'famous' DESC, v.plays DESC, v.id DESC LIMIT 200`,
  );
}
function suggestVoices({ gender, age, language } = {}) {
  const lang = language === 'ru' ? 'ru' : 'uz';
  const score = (v) => (v.gender === gender ? 4 : 0) + (v.language === lang || v.language === 'uz_ru' ? 2 : 0) + (v.age_group === age ? 1 : 0);
  return aiVoices().map((v) => ({ ...v, score: score(v) })).sort((a, b) => b.score - a.score).slice(0, 3)
    .map(({ score, ...v }) => v);
}

/** Musiqa bor kayfiyatlar (uploads/music/<kayfiyat>) */
function musicMoods() {
  const { musicFiles } = require('./video/service');
  return MOODS.filter((m) => musicFiles(m).length);
}

/**
 * Ovoz + fon musiqasi -> MP3 (ovoz oldidan 0.5 s musiqa, oxirida 1.5 s so'nish).
 * Qaytaradi: nisbiy yo'l (uploads ichida) yoki null.
 */
async function mixMusic(voiceRel, mood) {
  const { musicFiles } = require('./video/service');
  const files = musicFiles(mood).length ? musicFiles(mood) : musicFiles(null);
  if (!files.length) return null;
  const music = files[Math.floor(Math.random() * files.length)];
  const ff = require('./video/ffmpeg');
  const voiceAbs = path.join(config.UPLOAD_DIR, voiceRel);
  const len = await ff.decodedDuration(voiceAbs);
  const total = (len || 30) + 2;
  const outRel = voiceRel.replace(/\.[a-z0-9]+$/i, '') + '_ad.mp3';
  const outAbs = path.join(config.UPLOAD_DIR, outRel);
  await ff.heavy(() => ff.run([
    '-i', voiceAbs, '-stream_loop', '-1', '-i', music,
    '-filter_complex',
    `[0:a]aresample=44100,adelay=500|500,apad=pad_dur=1.5[v];[1:a]aresample=44100,volume=0.16,afade=t=in:d=0.8,afade=t=out:st=${(total - 1.8).toFixed(2)}:d=1.8[m];[v][m]amix=inputs=2:duration=first:normalize=0[a]`,
    '-map', '[a]', '-t', total.toFixed(2), '-c:a', 'libmp3lame', '-b:a', '192k', outAbs,
  ]));
  return fs.existsSync(outAbs) ? outRel : null;
}

/** Reklamani tayyorlash: ovozlashtirish (pul yechiladi) + musiqa */
async function make({ userId, voiceId, text, music, speed, mood }) {
  const tts = require('./tts/service');
  const v = tts.aiVoice(voiceId);
  if (!v || v.category === 'legend') throw new tts.TtsError('VOICE_NOT_AVAILABLE', 404);
  const job = await tts.generate({ userId, voiceId, text, source: 'web', speed, mood, purpose: null });
  if (music && music !== 'none' && MOODS.includes(music)) {
    try {
      const mix = await mixMusic(job.result_path, music);
      if (mix) run('UPDATE tts_jobs SET mix_path = ?, music = ? WHERE id = ?', mix, music, job.id);
    } catch (err) {
      console.error(`Audio reklama #${job.id}: musiqa qo'shilmadi:`, err.message);
    }
  }
  return job.id;
}

module.exports = { writeAd, make, suggestVoices, aiVoices, musicMoods, DURATIONS, LANGS, MOODS, AdError };
