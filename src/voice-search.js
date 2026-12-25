/**
 * AI bilan ovoz qidirish: mijoz oddiy so'z bilan yozadi ("30–40 yoshli jiddiy erkak ovoz, bank reklamasi uchun"),
 * AI buni filtrlarga (jins, yosh, til) va kalit so'zlarga aylantiradi. Natija keshlanadi.
 * ANTHROPIC_API_KEY bo'lmasa yoki so'rov qisqa bo'lsa — oddiy matnli qidiruv ishlaydi.
 */
const crypto = require('node:crypto');
const config = require('./config');
const { norm } = require('./norm');

const cache = new Map();
const hits = new Map(); // IP bo'yicha kunlik cheklov
const PER_DAY = Number(process.env.AI_SEARCH_PER_DAY) || 40;

const SCHEMA = {
  type: 'object',
  properties: {
    gender: { type: 'string', enum: ['male', 'female', 'any'] },
    age: { type: 'string', enum: ['child', 'teen', 'young', 'adult', 'senior', 'any'] },
    language: { type: 'string', enum: ['uz', 'ru', 'any'] },
    ai_only: { type: 'boolean' },
    keywords: { type: 'array', items: { type: 'string' } },
  },
  required: ['gender', 'age', 'language', 'ai_only', 'keywords'],
  additionalProperties: false,
};
const SYSTEM = `You convert a customer's free-text request for a voice-over voice (in Uzbek Latin/Cyrillic or Russian) into catalog filters.
Ages: child (under 13), teen (13–17), young (18–30), adult (30–50), senior (50+). If the customer gives a range (e.g. "30–40"), pick the closest group; "any" if not stated.
language: the language the voice should speak, only if stated ("o'zbekcha", "русский"); else "any".
ai_only: true only if they explicitly want an AI / instant / automatic voice.
keywords: 0–6 short words in Uzbek Latin describing tone, style or use (e.g. "jiddiy", "iliq", "quvnoq", "reklama", "audiokitob", "bolalar", "rasmiy", "radio"), lowercase, no gender/age words.`;

function looksLikeDescription(q) {
  return String(q || '').trim().split(/\s+/).length >= 3;
}

async function interpret(q, ip) {
  const text = String(q || '').trim().slice(0, 300);
  if (!process.env.ANTHROPIC_API_KEY || !looksLikeDescription(text)) return null;
  const key = text.toLowerCase();
  if (cache.has(key)) return cache.get(key);
  const day = new Date().toISOString().slice(0, 10);
  const ipKey = day + ':' + crypto.createHash('sha256').update(String(ip)).digest('hex').slice(0, 16);
  if ((hits.get(ipKey) || 0) >= PER_DAY) return null;
  hits.set(ipKey, (hits.get(ipKey) || 0) + 1);
  if (hits.size > 5000) hits.clear();
  try {
    const sdk = require('@anthropic-ai/sdk');
    const Anthropic = sdk.default || sdk;
    const msg = await new Anthropic({ maxRetries: 1, timeout: 15000 }).messages.create({
      model: config.CHAT_MODEL,
      max_tokens: 300,
      system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: text }],
      output_config: { format: { type: 'json_schema', schema: SCHEMA } },
    });
    const data = JSON.parse((msg.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(''));
    data.keywords = (data.keywords || []).map((k) => String(k).toLowerCase().trim()).filter((k) => k.length > 2).slice(0, 6);
    if (cache.size > 500) cache.clear();
    cache.set(key, data);
    return data;
  } catch (err) {
    console.error('AI qidiruv:', err.message);
    return null;
  }
}

/** Kalit so'zlar bo'yicha saralash: nomi va tavsifida ko'p mos kelgani yuqorida */
function rank(voices, keywords) {
  if (!keywords || !keywords.length) return voices;
  const score = (v) => {
    const hay = norm(`${v.title} ${v.description || ''} ${v.profession || ''}`);
    return keywords.map(norm).filter(Boolean).reduce((s, k) => s + (hay.includes(k.slice(0, Math.max(4, k.length - 2))) ? 1 : 0), 0);
  };
  return voices.map((v, i) => ({ v, s: score(v), i })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.v);
}

// AI bo'lmaganda: so'zlardan oddiy filtr va kalit so'zlar
const STOP = new Set(['uchun', 'va', 'ovoz', 'ovozi', 'ovozli', 'kerak', 'учун', 'ва', 'овоз', 'овози', 'голос', 'голоса', 'для', 'и', 'нужен', 'gapiradigan', 'гапирадиган']);
function simpleParse(q) {
  const words = String(q || '').toLowerCase().replace(/[^\p{L}\p{N}'ʻ\s-]/gu, ' ').split(/\s+/).filter(Boolean);
  const has = (re) => words.some((w) => re.test(w));
  return {
    gender: has(/^(erkak|yigit|ota|bobo|эркак|йигит|мужск|мужчин|парень)/) ? 'male' : has(/^(ayol|qiz|ona|buvi|аёл|қиз|женск|женщин|девушк)/) ? 'female' : 'any',
    age: has(/^(yosh|ёш|молод)/) ? 'young' : has(/^(katta|salobatli|катта|салобатли|взросл|солидн)/) ? 'senior' : has(/^(bola|бола|детск|ребен)/) ? 'any' : 'any',
    language: has(/^(rus|рус)/) ? 'ru' : 'any',
    ai_only: false,
    keywords: words.filter((w) => !STOP.has(w) && w.length >= 3).slice(0, 6),
  };
}

/**
 * Katalog qidiruvi: «reklama uchun jarangdor erkak ovozi» kabi tasvir -> filtrlar + kalit so'zlar bo'yicha tartib.
 * AI bo'lsa — AI talqini, bo'lmasa — oddiy so'z tahlili. Hech narsa topilmasa — filtrlar bosqichma-bosqich yumshatiladi,
 * oxiri barcha ovozlar kalit so'zlar bo'yicha tartiblanadi (mijoz bo'sh sahifa ko'rmasin).
 * list(filters) — listVoices. Qaytaradi: { voices, ai } yoki null (oddiy qidiruv yetarli bo'lsa).
 */
async function smartSearch(list, filters, ip) {
  const q = String(filters.q || '').trim();
  if (!q) return null;
  const direct = list(filters);
  if (!looksLikeDescription(q)) return { voices: direct, ai: null }; // 1–2 so'z (ism, nom) — oddiy qidiruv
  const ai = (await interpret(q, ip)) || simpleParse(q);
  const f = {
    dialect: filters.dialect || require('./dialect').detect(q) || '',
    gender: filters.gender || (ai.gender !== 'any' ? ai.gender : ''),
    age: filters.age || (ai.age !== 'any' ? ai.age : ''),
    language: filters.language || (ai.language !== 'any' ? ai.language : ''),
    ai: filters.ai || ai.ai_only,
  };
  const base = { ...filters, ...f, q: '' };
  let found = list(base);
  if (!found.length && f.age) found = list({ ...base, age: '' });
  if (!found.length && f.language) found = list({ ...base, age: '', language: '' });
  if (!found.length) found = list({ ...base, age: '', language: '', gender: '' });
  if (!found.length && f.dialect) found = list({ ...base, age: '', language: '', gender: '', dialect: '' });
  return { voices: rank(direct.concat(found.filter((v) => !direct.some((d) => d.id === v.id))), ai.keywords), ai: { ...f, keywords: ai.keywords } };
}

module.exports = { interpret, rank, looksLikeDescription, simpleParse, smartSearch };
