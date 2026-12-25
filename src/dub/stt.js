/**
 * Dublyaj uchun: nutqni matnga aylantirish (ElevenLabs Scribe, kim gapirayotganini ajratadi)
 * va matnni tarjima qilish (Claude). Kalit bo'lmasa — demo javoblar (butun jarayonni kalitsiz sinash uchun).
 */
const fs = require('node:fs');
const config = require('../config');

const ELEVEN = (process.env.ELEVENLABS_API_BASE || 'https://api.elevenlabs.io') + '/v1';
const STT_LANG = { en: 'eng', ru: 'rus', uz: 'uzb' };

class DubAiError extends Error {
  constructor(code, detail) { super(detail || code); this.code = code; }
}

const hasStt = () => Boolean(config.ELEVENLABS_API_KEY) && config.TTS_PROVIDER !== 'demo';
const hasClaude = () => Boolean(process.env.ANTHROPIC_API_KEY);

/**
 * So'zlarni gaplarga yig'ish: gapiruvchi almashsa, 0.7 s dan uzun pauza bo'lsa yoki gap tugab
 * bo'lak 3 s dan oshsa, yoki 12 s dan uzun bo'lsa — yangi bo'lak.
 */
function groupWords(words) {
  const out = [];
  let cur = null;
  for (const w of words) {
    if (w.type && w.type !== 'word') continue;
    const text = String(w.text || '').trim();
    if (!text) continue;
    const spk = w.speaker_id || 'speaker_0';
    const gap = cur ? w.start - cur.end : 0;
    const len = cur ? w.end - cur.start : 0;
    const sentenceEnd = cur && /[.!?…]$/.test(cur.text);
    if (!cur || spk !== cur.speaker || gap > 0.7 || len > 12 || (sentenceEnd && len > 3)) {
      if (cur) out.push(cur);
      cur = { start: w.start, end: w.end, speaker: spk, text };
    } else {
      cur.end = w.end;
      cur.text += ' ' + text;
    }
  }
  if (cur) out.push(cur);
  // Bir-birining ustiga chiqqan bo'laklar: boshlanishi oldingisidan keyin bo'lsin
  for (let i = 1; i < out.length; i++) {
    if (out[i].start < out[i - 1].start + 0.3) out[i].start = out[i - 1].start + 0.3;
    if (out[i].end < out[i].start + 0.3) out[i].end = out[i].start + 0.3;
  }
  return out.map((s) => ({ start: round(s.start), end: round(s.end), speaker: s.speaker, text: s.text.replace(/\s+([,.!?;:])/g, '$1') }));
}
const round = (n) => Math.round(Number(n) * 100) / 100;

/** Audio boshidagi so'zlar vaqti bilan (til avtomatik): [{ text, start, end }] */
async function words(absAudio) {
  const fd = new FormData();
  fd.append('model_id', process.env.DUB_STT_MODEL || 'scribe_v1');
  fd.append('tag_audio_events', 'false');
  fd.append('timestamps_granularity', 'word');
  fd.append('file', new Blob([fs.readFileSync(absAudio)], { type: 'audio/mpeg' }), 'audio.mp3');
  const res = await fetch(`${ELEVEN}/speech-to-text`, {
    method: 'POST', headers: { 'xi-api-key': config.ELEVENLABS_API_KEY }, body: fd, signal: AbortSignal.timeout(120 * 1000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new DubAiError('STT_FAILED', `ElevenLabs STT HTTP ${res.status}: ${JSON.stringify(json).slice(0, 300)}`);
  return (Array.isArray(json.words) ? json.words : []).filter((w) => !w.type || w.type === 'word')
    .map((w) => ({ text: String(w.text || ''), start: Number(w.start), end: Number(w.end) }));
}

/** Audio fayldan matn: [{ start, end, speaker, text }] */
async function transcribe(absAudio, srcLang, durationS) {
  if (!hasStt()) return demoSegments(durationS, srcLang);
  const fd = new FormData();
  fd.append('model_id', process.env.DUB_STT_MODEL || 'scribe_v1');
  fd.append('diarize', 'true');
  fd.append('tag_audio_events', 'false');
  fd.append('timestamps_granularity', 'word');
  if (STT_LANG[srcLang]) fd.append('language_code', STT_LANG[srcLang]);
  fd.append('file', new Blob([fs.readFileSync(absAudio)], { type: 'audio/mpeg' }), 'audio.mp3');
  const res = await fetch(`${ELEVEN}/speech-to-text`, {
    method: 'POST', headers: { 'xi-api-key': config.ELEVENLABS_API_KEY }, body: fd, signal: AbortSignal.timeout(15 * 60 * 1000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new DubAiError('STT_FAILED', `ElevenLabs STT HTTP ${res.status}: ${JSON.stringify(json).slice(0, 300)}`);
  const segs = groupWords(Array.isArray(json.words) ? json.words : []);
  if (!segs.length) throw new DubAiError('NO_SPEECH', 'no speech found');
  return segs;
}

function demoSegments(durationS, srcLang) {
  const sample = { en: 'Hello and welcome to our channel.', ru: 'Здравствуйте и добро пожаловать.', uz: 'Assalomu alaykum, kanalimizga xush kelibsiz.' }[srcLang] || 'Hello.';
  const out = [];
  for (let t = 0.5, i = 0; t + 2 < durationS && i < 40; t += 4, i++) {
    out.push({ start: round(t), end: round(Math.min(t + 3, durationS)), speaker: i % 2 ? 'speaker_1' : 'speaker_0', text: sample });
  }
  return out.length ? out : [{ start: 0, end: round(Math.max(0.5, durationS)), speaker: 'speaker_0', text: sample }];
}

/* ---------------- Tarjima ---------------- */
const LANG_NAME = { en: 'English', ru: 'Russian', uz: 'Uzbek (Latin script)', 'uz-cyrl': 'Uzbek (Cyrillic script)' };
// So'zlashuv tezligi: 1 soniyada taxminan nechta harf aytiladi (tarjima uzunligi shu bo'yicha)
const CHARS_PER_SEC = { uz: 14, 'uz-cyrl': 14, ru: 15, en: 15 };

const SYSTEM = `You translate dialogue for voice-over dubbing of a video.
You get numbered lines with the speaker and how many seconds each line may take. Return the translation of every line.
Rules:
- Translate the meaning naturally, as people really speak, not word for word. Keep the tone (friendly, formal, funny).
- Each translated line MUST fit its time: stay within the given character budget. If needed, shorten — drop filler words, simplify — but keep the meaning.
- Write numbers, units and abbreviations as they should be spoken in the target language.
- Keep names of people and brands; transliterate names into the target script when it is Cyrillic.
- Uzbek Latin uses o', g', sh, ch and the apostrophe ' ; Uzbek Cyrillic uses ў, қ, ғ, ҳ. Never mix scripts within a reply.
- No comments, no stage directions, no quotes around lines. Return only the JSON.`;

const SCHEMA = {
  type: 'object',
  properties: { items: { type: 'array', items: { type: 'object', properties: { i: { type: 'integer' }, text: { type: 'string' } }, required: ['i', 'text'], additionalProperties: false } } },
  required: ['items'],
  additionalProperties: false,
};

let client = null;
function anthropic() {
  if (!client) {
    const sdk = require('@anthropic-ai/sdk');
    const Anthropic = sdk.default || sdk;
    client = new Anthropic({ maxRetries: 2, timeout: 600 * 1000 });
  }
  return client;
}

/** Bo'laklarni tarjima qiladi: segments[i].translation to'ldiriladi. 60 tadan bo'lib yuboriladi. */
async function translate(segments, srcLang, dstLang) {
  const cps = CHARS_PER_SEC[dstLang] || 14;
  const budget = (s, i) => {
    const next = segments[i + 1];
    const slot = (next ? next.start : s.end + 1.5) - s.start;
    return Math.max(8, Math.round(Math.max(s.end - s.start, Math.min(slot, s.end - s.start + 1.2)) * cps));
  };
  if (!hasClaude()) {
    const tag = { uz: '[uz] ', 'uz-cyrl': '[ўз] ', ru: '[ru] ' }[dstLang] || '';
    return segments.map((s) => ({ ...s, translation: (tag + s.text).slice(0, Math.max(budget(s, 0), 20)) }));
  }
  const out = segments.map((s) => ({ ...s, translation: '' }));
  for (let from = 0; from < segments.length; from += 60) {
    const part = segments.slice(from, from + 60);
    const lines = part.map((s, k) => {
      const i = from + k;
      return `${i}. [${s.speaker}] (${(s.end - s.start).toFixed(1)} s, max ${budget(s, i)} chars) ${s.text}`;
    }).join('\n');
    const prev = from > 0 ? `Previous lines for context:\n${segments.slice(Math.max(0, from - 5), from).map((s) => s.text).join('\n')}\n\n` : '';
    let msg;
    try {
      msg = await anthropic().messages.create({
        model: process.env.DUB_TRANSLATE_MODEL || config.VIDEO_SCRIPT_MODELS.standard,
        max_tokens: 8000,
        system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: `${prev}Translate from ${LANG_NAME[srcLang] || srcLang} into ${LANG_NAME[dstLang] || dstLang}.\n\n${lines}` }],
        output_config: { format: { type: 'json_schema', schema: SCHEMA } },
      });
    } catch (err) {
      throw new DubAiError('TRANSLATE_FAILED', err.message);
    }
    if (msg.stop_reason === 'refusal') throw new DubAiError('REFUSED', 'translation refused');
    let data;
    try { data = JSON.parse((msg.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('')); } catch { throw new DubAiError('TRANSLATE_FAILED', 'bad JSON'); }
    for (const it of data.items || []) {
      if (out[it.i] && it.i >= from && it.i < from + part.length) out[it.i].translation = String(it.text || '').trim().slice(0, 600);
    }
  }
  // Tarjimasi chiqmay qolgan qatorlar — asl matn (mijoz ko'rib, tuzatadi)
  for (const s of out) if (!s.translation) s.translation = s.text;
  return out;
}

module.exports = { transcribe, words, translate, groupWords, hasStt, hasClaude, DubAiError, CHARS_PER_SEC };
