/**
 * O'zbek shevalari:
 *  1) diktor qaysi shevalarda gapira olishini belgilaydi (katalogda filtr, tirik buyurtmada tanlov);
 *  2) AI ovozda: adabiy matn tanlangan shevaga o'giriladi (Claude), mijoz ko'rib tuzatadi, so'ng
 *     o'sha shevada gapiradigan diktorning klon ovozi o'qiydi — talaffuz diktorning o'ziniki bo'ladi.
 */
const crypto = require('node:crypto');
const { get, run } = require('./db');
const config = require('./config');

const DIALECTS = ['adabiy', 'toshkent', 'fargona', 'andijon', 'namangan', 'samarqand', 'buxoro', 'xorazm', 'qashqadaryo', 'surxondaryo', 'qoraqalpoq'];

/** "xorazm,andijon" -> ['xorazm','andijon'] (faqat ma'lumlari, tartib saqlanadi) */
function parse(value) {
  const set = new Set(String(value || '').split(',').map((s) => s.trim()));
  return DIALECTS.filter((d) => set.has(d));
}
const serialize = (list) => parse((Array.isArray(list) ? list : [list]).join(',')).join(',') || null;

/** Shevalarning qisqa tavsifi — AI uchun (inglizcha) */
const NOTES = {
  adabiy: 'Standard literary Uzbek (adabiy til): rewrite any dialect words and endings into correct standard literary Uzbek as used on TV and radio; keep it natural, not bookish.',
  toshkent: 'Tashkent dialect: Russian-influenced everyday speech, "-yapti" → "-vot(ti)"/"-yapti" mixed, frequent "-da" particles, "boryapman" → "boryapman/boravotman", "nima" → "nima gap", words like "brat", "zo\'r", "nimaga".',
  fargona: 'Fergana dialect (Fergana valley): "-yapti" → "-votti", softer vowels, "nima qilyapsan" → "nima qilvotsan", "kelyapti" → "kelvotti", "qayoqqa" for "qayerga".',
  andijon: 'Andijan dialect (Fergana valley, Kipchak influence): "-yapti" → "-votti/-vatti", "boryapman" → "borvottim/barvottiman", "nima" → "nima", "qayerga" → "qayoqqa", "ha" → "xo\'p", lively intonation.',
  namangan: 'Namangan dialect: "-yapti" → "-votti", "nima qilyapsiz" → "nima qilvossiz", "kelyapman" → "kevotman", "qayerda" → "qayatta", contracted forms.',
  samarqand: 'Samarkand dialect (Tajik influence): "-yapti" → "-yap(ti)"/"-utti", Tajik loanwords ("bacha", "xola", "jo\'ra"), "nima" → "nima", "qayerga" → "qayaqqa".',
  buxoro: 'Bukhara dialect (strong Tajik influence): "-yapti" → "-yap", Tajik words ("bacha", "aka-jon", "ha-a"), "qayerga" → "qayoqqa", softer "q".',
  xorazm: 'Khorezm dialect (Oghuz group, close to Turkmen): "bor-" → "bar-", "kel-" → "gel-", "yo\'q" → "yox", "bilan" → "nan/minan", "-moqda/-yapti" → "-yatir/-ya(p)", "men boraman" → "man baraman", "qayerga" → "qayga", "nima" → "na/nima", "-ning" → "-ni".',
  qashqadaryo: 'Kashkadarya dialect (Kipchak): "-yapti" → "-votti/-op tiri", "j" often for "y" ("jol" for "yo\'l", "jaxshi" for "yaxshi"), "boryapman" → "borotman".',
  surxondaryo: 'Surkhandarya dialect (Kipchak): "y" → "j" at word start ("jaxshi", "jo\'q"), "-yapti" → "-vati/-op otir", "kelyapman" → "keb atirman", "qayerga" → "qayoqqa".',
  qoraqalpoq: 'Uzbek as spoken in Karakalpakstan (Kipchak, Karakalpak/Kazakh influence): "y" → "j" at word start ("jaxshi", "jol"), "-yapti" → "-jatir", "men" → "men", "qayerga" → "qayaqqa".',
};

let client = null;
function anthropic() {
  if (!client) {
    const sdk = require('@anthropic-ai/sdk');
    client = new (sdk.default || sdk)({ maxRetries: 2, timeout: 120 * 1000 });
  }
  return client;
}

const SYSTEM = `You rewrite standard (literary) Uzbek text into a regional Uzbek dialect so a voice actor from that region can read it naturally.
Rules:
- Keep the meaning, names, numbers and brands exactly. Do not add new ideas, jokes or comments.
- Change only what a native speaker of that dialect would really say: verb endings, pronouns, common words, particles. Keep it readable — moderate, natural dialect, not a caricature.
- Never mock or stereotype the region or its people.
- Keep the same script as the input (Latin stays Latin, Cyrillic stays Cyrillic). Keep line breaks.
- Return only the rewritten text, nothing else.`;

class DialectError extends Error {
  constructor(code, status = 400) { super(code); this.code = code; this.status = status; }
}

const cache = new Map();
/**
 * Matnni shevaga o'giradi. userId — kunlik chegara uchun (DIALECT_PER_DAY).
 * Kalit bo'lmasa (demo) — matn o'zgarmaydi.
 */
async function convert({ text, dialect, userId, limit }) {
  const d = DIALECTS.includes(dialect) ? dialect : null;
  const src = String(text || '').trim().slice(0, config.AI_MAX_CHARS);
  if (!d) throw new DialectError('BAD_DIALECT');
  if (!src) throw new DialectError('TEXT_REQUIRED');
  const key = d + ':' + crypto.createHash('sha256').update(src).digest('hex');
  if (cache.has(key)) return cache.get(key);
  const day = new Date().toISOString().slice(0, 10);
  const used = Number((get('SELECT value FROM settings WHERE key = ?', `dialect_${day}_${userId}`) || {}).value || 0);
  if (used >= (limit || config.DIALECT_PER_DAY)) throw new DialectError('DAY_LIMIT', 429);
  run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', `dialect_${day}_${userId}`, String(used + 1));
  if (!process.env.ANTHROPIC_API_KEY) return src; // demo
  let msg;
  try {
    msg = await anthropic().messages.create({
      model: process.env.DIALECT_MODEL || config.VIDEO_SCRIPT_MODELS.standard,
      max_tokens: 9000,
      system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: `Dialect: ${NOTES[d]}\n\nText:\n${src}` }],
    });
  } catch (err) {
    console.error('Sheva AI:', err.message);
    throw new DialectError('AI_FAILED', 502);
  }
  if (msg.stop_reason === 'refusal' || msg.stop_reason === 'max_tokens') throw new DialectError('AI_FAILED', 502);
  const out = (msg.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('').trim().slice(0, config.AI_MAX_CHARS * 2) || src;
  if (cache.size > 500) cache.clear();
  cache.set(key, out);
  return out;
}

/** Erkin matndan sheva (qidiruv uchun): «xorazmcha diktor» -> 'xorazm' */
function detect(text) {
  const s = String(text || '').toLowerCase();
  const map = [
    ['adabiy', /adabiy|адабий|литератур/],
    ['xorazm', /xorazm|хоразм|хорезм/], ['andijon', /andijon|андижон|андижан/], ['namangan', /namangan|наманган/],
    ['fargona', /farg.?ona|фарғона|фаргона|фергана/], ['samarqand', /samarqand|самарқанд|самарканд/], ['buxoro', /buxoro|бухоро|бухара/],
    ['toshkent', /toshkent|тошкент|ташкент/], ['qashqadaryo', /qashqadaryo|қашқадарё|кашкадар/], ['surxondaryo', /surxondaryo|сурхондарё|сурхандар/],
    ['qoraqalpoq', /qoraqalpoq|қорақалпоқ|каракалпак/],
  ];
  const hit = map.find(([, re]) => re.test(s));
  return hit ? hit[0] : null;
}

module.exports = { DIALECTS, parse, serialize, convert, detect, DialectError };
