/**
 * Ovoz nomini sahifa tilida ko'rsatish. Bazadagi nom o'zgarmaydi.
 *  - Tayyor nomlar (new.title_options) va keng tarqalgan nomlar — tarjimasi bilan.
 *  - Boshqa o'zbekcha nomlar — lotin/kirill sahifaga qarab o'giriladi; ruscha nomlar o'zicha qoladi.
 */
const { norm } = require('./norm');
const { toCyrillic, toLatin } = require('./translit');

const COMMON = [ // [lotin, kirill, rus]
  ['Reklama uchun', 'Реклама учун', 'Для рекламы'],
  ['Reklama uchun ovoz', 'Реклама учун овоз', 'Голос для рекламы'],
  ['Reklama ovozi', 'Реклама овози', 'Рекламный голос'],
  ['Reklama ayol ovozi rus', 'Реклама аёл овози рус', 'Женский рекламный голос, русский'],
  ['Erkak ovozi', 'Эркак овози', 'Мужской голос'],
  ['Ayol ovozi', 'Аёл овози', 'Женский голос'],
  ['Qiz bola ovozi', 'Қиз бола овози', 'Голос девочки'],
  ["O'g'il bola ovozi", 'Ўғил бола овози', 'Голос мальчика'],
  ['Bola ovozi', 'Бола овози', 'Детский голос'],
  ['Audiokitob uchun', 'Аудиокитоб учун', 'Для аудиокниг'],
  ['Video uchun', 'Видео учун', 'Для видео'],
  ['Dublyaj uchun', 'Дубляж учун', 'Для дубляжа'],
  ['Mening ovozim', 'Менинг овозим', 'Мой голос'],
  ['Radio boshlovchi ovozi', 'Радио бошловчи овози', 'Голос радиоведущего'],
  ['Yoqimli ovoz', 'Ёқимли овоз', 'Приятный голос'],
  ['Yumshoq ovoz', 'Юмшоқ овоз', 'Мягкий голос'],
  ['Jarangdor ovoz', 'Жарангдор овоз', 'Звонкий голос'],
];
let map = null;
function known() {
  if (map) return map;
  map = new Map();
  const [uz, cy, ru] = ['uz', 'uz-cyrl', 'ru'].map((l) => require('./i18n/' + l)['new.title_options']);
  for (const row of [...COMMON, ...uz.map((x, i) => [x, cy[i], ru[i]])]) for (const x of row) map.set(norm(x), { uz: row[0], 'uz-cyrl': row[1], ru: row[2] });
  return map;
}
const RUSSIAN = /[ыщ]|(^|\s)(голос|для|мой|и|на)(\s|$)/i;

function title(text, locale) {
  const s = String(text == null ? '' : text);
  const k = known().get(norm(s));
  if (k) return k[locale] || s;
  if (RUSSIAN.test(s)) return s;
  if (locale === 'uz') return /[\u0400-\u04ff]/.test(s) ? toLatin(s) : s;
  if (locale === 'uz-cyrl') return /[a-z]/i.test(s) && !/[\u0400-\u04ff]/.test(s) ? toCyrillic(s) : s;
  return s;
}
module.exports = { title };
