/**
 * AI bilan ovoz qidirish: mijoz oddiy so'z bilan yozadi ("30–40 yoshli jiddiy erkak ovoz, bank reklamasi uchun"),
 * AI buni filtrlarga (jins, yosh, til) va kalit so'zlarga aylantiradi. Natija keshlanadi.
 * ANTHROPIC_API_KEY bo'lmasa yoki so'rov qisqa bo'lsa — oddiy matnli qidiruv ishlaydi.
 */
const crypto = require('node:crypto');
const config = require('./config');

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
    const hay = `${v.title} ${v.description || ''} ${v.profession || ''}`.toLowerCase();
    return keywords.reduce((s, k) => s + (hay.includes(k.slice(0, Math.max(4, k.length - 2))) ? 1 : 0), 0);
  };
  return voices.map((v, i) => ({ v, s: score(v), i })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.v);
}

module.exports = { interpret, rank, looksLikeDescription };
