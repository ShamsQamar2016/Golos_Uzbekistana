/**
 * Narxlar so'mda ko'rsatiladi. Hisob-kitob ichkarida avvalgidek AQSH sentida yuradi (balans, buyurtma, ulush),
 * so'mga Markaziy bank kursi bo'yicha o'giriladi. Kurs noma'lum bo'lsa — vaqtincha dollarda ko'rinadi.
 */
const WORD = { ru: 'сум', 'uz-cyrl': 'сўм', uz: "so'm" };
const rate = () => { try { return require('./payments').rate() || 0; } catch { return 0; } };
const usd = (cents) => '$' + (cents / 100).toFixed(2).replace(/\.00$/, '');
const group = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0'); // raqam va so'z satr oxirida ajralmasin
/** 100 so'mgacha yaxlitlanadi; juda kichik summalar — 10 so'mgacha */
function value(cents, r = rate()) {
  const v = (cents / 100) * r;
  const step = Math.abs(v) >= 1000 ? 100 : 10;
  return Math.round(v / step) * step;
}
function money(cents, locale = 'uz') {
  const r = rate();
  return r ? group(value(cents, r)) + '\u00a0' + (WORD[locale] || WORD.uz) : usd(cents);
}
/** So'mda kiritilgan summa -> sent (eng yaqin) */
const toCents = (uzs, r = rate()) => (r ? Math.round((Number(String(uzs).replace(/[\s\u00a0]/g, '').replace(',', '.')) / r) * 100) : NaN);

module.exports = { WORD, rate, usd, group, value, money, toCents };
