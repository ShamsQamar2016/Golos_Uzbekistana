/**
 * O'zbekcha matnni ovozga tayyorlash: raqam, sana, vaqt, foiz, pul, telefon, qisqartmalarni so'zga aylantiradi.
 * AI ovoz xizmatlari o'zbekcha raqamlarni ko'pincha xato o'qiydi ("15.03.2025", "3 ta", "$50").
 * Lotin va kirill yozuvi qo'llab-quvvatlanadi. Ruscha matnga tegilmaydi (u yerda AI o'zi yaxshi o'qiydi).
 * Narx asl matn bo'yicha hisoblanadi — bu faqat ovozga yuboriladigan nusxa.
 */

const ONES = ['nol', 'bir', 'ikki', 'uch', "to'rt", 'besh', 'olti', 'yetti', 'sakkiz', "to'qqiz"];
const TENS = ['', "o'n", 'yigirma', "o'ttiz", 'qirq', 'ellik', 'oltmish', 'yetmish', 'sakson', "to'qson"];
const BIG = [[1e12, 'trillion'], [1e9, 'milliard'], [1e6, 'million'], [1e3, 'ming']];
const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];

function below1000(n) {
  const out = [];
  const h = Math.floor(n / 100), t = Math.floor((n % 100) / 10), o = n % 10;
  if (h) out.push(ONES[h] + ' yuz'); // 120 -> "bir yuz yigirma"
  if (t) out.push(TENS[t]);
  if (o) out.push(ONES[o]);
  return out.join(' ');
}

/** 2025 -> "ikki ming yigirma besh" */
function cardinal(n) {
  n = Math.floor(Number(n));
  if (!Number.isFinite(n)) return '';
  if (n === 0) return 'nol';
  if (n < 0) return 'minus ' + cardinal(-n);
  const out = [];
  for (const [v, w] of BIG) {
    if (n >= v) {
      const k = Math.floor(n / v);
      out.push(k === 1 && v === 1e3 ? w : cardinal(k) + ' ' + w);
      n %= v;
    }
  }
  if (n) out.push(below1000(n));
  return out.join(' ');
}

/** 5 -> "beshinchi", 20 -> "yigirmanchi" */
function ordinal(n) {
  const w = cardinal(n);
  return /[aeiou]$/.test(w) ? w + 'nchi' : w + 'inchi';
}

/** "3,5" -> "uch butun o'ndan besh" */
function decimal(intPart, frac) {
  const den = { 1: "o'ndan", 2: 'yuzdan', 3: 'mingdan' }[frac.length];
  if (!den) return cardinal(intPart) + ' butun ' + frac.split('').map((d) => ONES[d]).join(' ');
  return `${cardinal(intPart)} butun ${den} ${cardinal(Number(frac))}`;
}

/** Raqamlar guruhi ("05", "123"): boshidagi nollar alohida o'qiladi */
function digitsGroup(g) {
  const lead = g.match(/^0+/);
  const rest = g.replace(/^0+/, '');
  return [...(lead ? lead[0].split('').map(() => 'nol') : []), rest ? cardinal(Number(rest)) : ''].filter(Boolean).join(' ');
}

const ROMAN = { I: 1, V: 5, X: 10, L: 50, C: 100 };
function roman(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const v = ROMAN[s[i]], next = ROMAN[s[i + 1]] || 0;
    n += v < next ? -v : v;
  }
  return n;
}

// Qisqartmalar so'z sifatida: o'qiladiganlari (Aqsh) — so'z, unlisizlari — to'liq nomi bilan
const ABBR = {
  "O'zR": "O'zbekiston Respublikasi",
  "O'ZR": "O'zbekiston Respublikasi",
  BMT: "Birlashgan Millatlar Tashkiloti",
  AQSH: 'Aqsh',
  MDH: "Mustaqil Davlatlar Hamdo'stligi",
  IIV: "Ichki ishlar vazirligi",
  FVV: "Favqulodda vaziyatlar vazirligi",
  DTM: "Davlat test markazi",
  OTM: "oliy ta'lim muassasasi",
  YHXB: "Yo'l harakati xavfsizligi boshqarmasi",
  MChJ: "mas'uliyati cheklangan jamiyat",
  MCHJ: "mas'uliyati cheklangan jamiyat",
  QQS: "qo'shilgan qiymat solig'i",
  "va h.k.": "va hokazo",
  'h.k.': 'hokazo',
  'm-n': 'masalan',
  'mln': 'million',
  'mlrd': 'milliard',
};
const UNITS = {
  km: 'kilometr', kg: 'kilogramm', sm: 'santimetr', mm: 'millimetr', ga: 'gektar', 'km/soat': 'kilometr soatiga',
  'so\'m': "so'm", som: "so'm", dollar: 'dollar', '°C': 'daraja', '°': 'daraja',
};

const NUM = String.raw`\d{1,3}(?:[  ]\d{3})+|\d+`; // "50 000" yoki "2025"
const num = (s) => Number(String(s).replace(/[  ]/g, ''));

function normalizeLatin(text) {
  let s = ' ' + text + ' ';
  // Qisqartmalar (so'z chegarasida)
  for (const [k, v] of Object.entries(ABBR)) {
    const esc = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    s = s.replace(new RegExp(`(^|[^\\p{L}'])${esc}(?=$|[^\\p{L}'])`, 'gu'), `$1${v}`);
  }
  // Telefon: +998 90 123 45 67 -> guruh-guruh
  s = s.replace(/\+?998[\s-]?\(?(\d{2})\)?[\s-]?(\d{3})[\s-]?(\d{2})[\s-]?(\d{2})(?!\d)/g,
    (m, a, b, c, d) => `${m.startsWith('+') ? 'plyus ' : ''}to'qqiz yuz to'qson sakkiz, ${[a, b, c, d].map(digitsGroup).join(', ')}`);
  s = s.replace(/(?<![\d.,])\(?(\d{2})\)?[\s-](\d{3})[\s-](\d{2})[\s-](\d{2})(?![\d])/g,
    (m, a, b, c, d) => [a, b, c, d].map(digitsGroup).join(', '));
  // Sana: 15.03.2025 / 15/03/2025 -> "o'n beshinchi mart, ikki ming yigirma beshinchi yil"
  s = s.replace(/(?<![\d.])(\d{1,2})[./](\d{1,2})[./](\d{4})(?![\d.]*\d)(\s*-?\s*yil\w*)?/g, (m, d, mo, y, yil) => {
    if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31) return m;
    return `${ordinal(+d)} ${MONTHS[+mo - 1]}, ${ordinal(+y)} yil${yil ? yil.replace(/^\s*-?\s*yil/, '') : ''}`;
  });
  // Vaqt: 14:30 -> "o'n to'rt o'ttiz", 09:05 -> "to'qqiz nol besh"
  s = s.replace(/(?<![\d:])(\d{1,2}):(\d{2})(?![\d:])/g, (m, h, mi) => {
    if (+h > 24 || +mi > 59) return m;
    // 14:30 -> "o'n to'rtu o'ttiz", 12:15 -> "o'n ikkiyu o'n besh"
    const hw = cardinal(+h);
    return +mi ? `${hw}${/[aeiou]$/.test(hw) ? 'yu' : 'u'} ${cardinal(+mi)}` : hw;
  });
  // Rim raqamlari + asr: "XX asr" -> "yigirmanchi asr"
  s = s.replace(/\b([IVXLC]{1,6})(\s*-?\s*)(asr|asrda|asrning|asrga|asrdan)\b/g, (m, r, sp, w) => `${ordinal(roman(r))} ${w}`);
  // Tartib son: "5-sinf", "2025-yil", "3-chi" -> "beshinchi sinf"
  s = s.replace(new RegExp(`(?<![\\d.,])(${NUM})\\s?-\\s?(?:(?:inchi|nchi|chi)\\b\\s*)?(?=\\p{L})`, 'gu'), (m, n) => ordinal(num(n)) + ' ');
  // Pul: $50 / 50$ / 50 $ -> "ellik dollar"; €; ₽
  const cur = { $: 'dollar', '€': 'yevro', '₽': 'rubl' };
  s = s.replace(new RegExp(`([$€₽])\\s?(${NUM})(?:[.,](\\d{1,2}))?`, 'g'), (m, c, n, f) => `${cardinal(num(n))} ${cur[c]}${f && +f ? ' ' + cardinal(+f) + ' sent' : ''}`);
  s = s.replace(new RegExp(`(${NUM})(?:[.,](\\d{1,2}))?\\s?([$€₽])`, 'g'), (m, n, f, c) => `${cardinal(num(n))} ${cur[c]}${f && +f ? ' ' + cardinal(+f) + ' sent' : ''}`);
  // Foiz: 15% / 2,5 %
  s = s.replace(new RegExp(`(${NUM})(?:[.,](\\d+))?\\s?%`, 'g'), (m, n, f) => `${f ? decimal(num(n), f) : cardinal(num(n))} foiz`);
  // O'nli kasr: 3,5 / 2.75
  s = s.replace(/(?<![\d.,])(\d+)[.,](\d{1,3})(?![\d.,]*\d)/g, (m, n, f) => decimal(+n, f));
  // O'lchov birliklari son ortidan: 5 km, 10kg
  s = s.replace(new RegExp(`(${NUM})\\s?(km/soat|km|kg|sm|mm|ga|°C|°)(?![\\p{L}])`, 'gu'), (m, n, u) => `${cardinal(num(n))} ${UNITS[u]}`);
  // Qolgan butun sonlar
  s = s.replace(new RegExp(`(?<![\\d])(${NUM})(?![\\d])`, 'g'), (m) => {
    const digits = m.replace(/[  ]/g, '');
    // Juda uzun raqamlar (karta, ID): bittalab
    if (digits.length > 15) return digits.split('').map((d) => ONES[d]).join(' ');
    if (/^0\d/.test(digits)) return digitsGroup(digits);
    return cardinal(Number(digits));
  });
  // Belgilar
  s = s.replace(/\s&\s/g, ' va ').replace(/№\s?/g, 'raqam ');
  return s.replace(/[ \t]{2,}/g, ' ').trim();
}

/* ---- Kirill <-> lotin (o'zbekcha) ---- */
const C2L = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n',
  о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 'ts', ч: 'ch', ш: 'sh', ъ: "'", ь: '', э: 'e', ю: 'yu',
  я: 'ya', ў: "o'", қ: 'q', ғ: "g'", ҳ: 'h', ы: 'i', щ: 'sh',
};
const L2C = [["o'", 'ў'], ["g'", 'ғ'], ['sh', 'ш'], ['ch', 'ч'], ['yo', 'ё'], ['yu', 'ю'], ['ya', 'я'], ['ye', 'е'],
  ['a', 'а'], ['b', 'б'], ['d', 'д'], ['e', 'е'], ['f', 'ф'], ['g', 'г'], ['h', 'ҳ'], ['i', 'и'], ['j', 'ж'], ['k', 'к'],
  ['l', 'л'], ['m', 'м'], ['n', 'н'], ['o', 'о'], ['p', 'п'], ['q', 'қ'], ['r', 'р'], ['s', 'с'], ['t', 'т'], ['u', 'у'],
  ['v', 'в'], ['x', 'х'], ['y', 'й'], ['z', 'з'], ["'", 'ъ']];

/** Yaratilgan lotin so'zlarni kirillga o'giradi (faqat biz qo'shgan kichik harfli so'zlar uchun) */
function toCyr(word) {
  let r = word.replace(/(^|[\s-])e/g, '$1э');
  for (const [a, b] of L2C) r = r.split(a).join(b);
  return r;
}

/**
 * Kirill matn: raqamli bo'laklarni lotinda normallashtirib, natijani kirillga qaytaradi.
 * Kirill qisqartmalar alohida (ЎзР, АҚШ, БМТ, МДҲ).
 */
// Qisqartmalar so'z sifatida: o'qiladiganlari (Ақш) — so'z, unlisizlari — to'liq nomi bilan
const CYR_ABBR = {
  'ЎзР': 'Ўзбекистон Республикаси', 'АҚШ': 'Ақш', 'БМТ': 'Бирлашган Миллатлар Ташкилоти', 'МДҲ': 'Мустақил Давлатлар Ҳамдўстлиги',
  'ИИВ': 'Ички ишлар вазирлиги', 'ФВВ': 'Фавқулодда вазиятлар вазирлиги', 'ДТМ': 'Давлат тест маркази', 'ОТМ': 'олий таълим муассасаси',
  'ЙҲХБ': 'Йўл ҳаракати хавфсизлиги бошқармаси', 'МЧЖ': 'масъулияти чекланган жамият', 'ҚҚС': 'қўшилган қиймат солиғи',
};
function normalizeCyr(text) {
  let s = text;
  for (const [k, v] of Object.entries(CYR_ABBR)) s = s.replace(new RegExp(`(^|[^\\p{L}])${k}(?=$|[^\\p{L}])`, 'gu'), `$1${v}`);
  // Kirill so'zlarni vaqtincha belgiga almashtirib, raqamli qismni lotin qoidalari bilan o'qiymiz
  // Belgi raqamsiz bo'lishi kerak (aks holda raqam sifatida o'qiladi): indeks kirill harflar bilan yoziladi
  const words = [];
  const code = (i) => String(i).split('').map((d) => 'АБВГДЕЁЗИК'[d]).join('');
  const masked = s.replace(/[\p{Script=Cyrillic}]+/gu, (w) => {
    words.push(w);
    return 'Ж' + code(words.length - 1) + 'Ж';
  });
  return normalizeLatin(masked)
    .replace(/[a-z'][a-z' -]*[a-z']|[a-z]/g, (m) => toCyr(m))
    .replace(/Ж([АБВГДЕЁЗИК]+)Ж/g, (m, c) => words[Number(c.split('').map((ch) => 'АБВГДЕЁЗИК'.indexOf(ch)).join(''))]);
}

function detect(text) {
  const cyr = (text.match(/\p{Script=Cyrillic}/gu) || []).length;
  const lat = (text.match(/[A-Za-z]/g) || []).length;
  if (cyr > lat) {
    if (/[ўқғҳЎҚҒҲ]/.test(text)) return 'uz-cyrl';
    // Ruscha belgilar: ы, щ, ь yoki ko'p uchraydigan qisqa so'zlar (и, в, на, не, что, до...)
    if (/[ыщьЫЩ]/.test(text) || /(^|[\s,.(])(и|в|на|не|что|это|до|по|для|от|с|к|за|из|как|мы|вы|он|она|они|у|о|а|при|или|но)(?=[\s,.!?)]|$)/i.test(text)
      || /\p{L}(ого|его|ому|ему|ться|ется|ает|ует|ей|ых|ах|ям|ями)(?=[\s,.!?)]|$)/iu.test(text)) return 'ru';
    return 'uz-cyrl';
  }
  return 'uz';
}

/** Asosiy funksiya: matnni ovozga tayyorlaydi */
function normalize(text) {
  const t = String(text || '');
  if (!/[\d%$€₽№&]|[A-ZА-ЯЎҚҒҲ]{2,}|h\.k\./.test(t)) return t;
  const lang = detect(t);
  if (lang === 'ru') return t;
  try {
    return lang === 'uz-cyrl' ? normalizeCyr(t) : normalizeLatin(t);
  } catch (err) {
    console.error('Normalizator xatosi:', err.message);
    return t;
  }
}

module.exports = { normalize, cardinal, ordinal, detect };
