/** O'zbek lotin -> kirill (xabarnomalar uchun). Havolalar va lotin brend nomlari o'zgarmaydi. */
const PAIRS = [["O'", 'Ў'], ["o'", 'ў'], ["G'", 'Ғ'], ["g'", 'ғ'], ['Sh', 'Ш'], ['SH', 'Ш'], ['sh', 'ш'], ['Ch', 'Ч'], ['CH', 'Ч'], ['ch', 'ч'],
  ['Yo', 'Ё'], ['yo', 'ё'], ['Yu', 'Ю'], ['yu', 'ю'], ['Ya', 'Я'], ['ya', 'я'], ['Ye', 'Е'], ['ye', 'е'],
  ['A', 'А'], ['a', 'а'], ['B', 'Б'], ['b', 'б'], ['D', 'Д'], ['d', 'д'], ['E', 'Э'], ['e', 'е'], ['F', 'Ф'], ['f', 'ф'], ['G', 'Г'], ['g', 'г'],
  ['H', 'Ҳ'], ['h', 'ҳ'], ['I', 'И'], ['i', 'и'], ['J', 'Ж'], ['j', 'ж'], ['K', 'К'], ['k', 'к'], ['L', 'Л'], ['l', 'л'], ['M', 'М'], ['m', 'м'],
  ['N', 'Н'], ['n', 'н'], ['O', 'О'], ['o', 'о'], ['P', 'П'], ['p', 'п'], ['Q', 'Қ'], ['q', 'қ'], ['R', 'Р'], ['r', 'р'], ['S', 'С'], ['s', 'с'],
  ['T', 'Т'], ['t', 'т'], ['U', 'У'], ['u', 'у'], ['V', 'В'], ['v', 'в'], ['X', 'Х'], ['x', 'х'], ['Y', 'Й'], ['y', 'й'], ['Z', 'З'], ['z', 'з'], ["'", 'ъ']];
const KEEP = /(https?:\/\/\S+|\{[a-z_]+\}|Golos Uzbekistana|Telegram|AI|ID|MP3|WAV|\$[\d.,]+|«[^»]*»)/;

function toCyrillic(text) {
  return String(text).split(KEEP).map((part, i) => {
    if (i % 2 === 1) return part; // saqlanadigan bo'lak
    let r = part.replace(/(^|[^A-Za-z'])e/g, '$1э').replace(/(^|[^A-Za-z'])E/g, '$1Э');
    for (const [a, b] of PAIRS) r = r.split(a).join(b);
    return r;
  }).join('');
}

module.exports = { toCyrillic };
