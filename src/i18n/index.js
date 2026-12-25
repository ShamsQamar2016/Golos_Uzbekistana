const config = require('../config');

const LOCALES = {
  uz: { label: "O'zbekcha", short: 'UZ', htmlLang: 'uz-Latn', dict: require('./uz') },
  'uz-cyrl': { label: 'Ўзбекча', short: 'ЎЗ', htmlLang: 'uz-Cyrl', dict: require('./uz-cyrl') },
  ru: { label: 'Русский', short: 'RU', htmlLang: 'ru', dict: require('./ru') },
};
const DEFAULT = 'uz';

function fill(str, vars) {
  return str.replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? String(vars[k]) : m));
}

function money(cents) {
  return '$' + (cents / 100).toFixed(2).replace(/\.00$/, '');
}

/** SQLite UTC vaqtini Toshkent vaqtida ko'rsatadi: 2026-11-24 15:30 */
function dt(sqlUtc) {
  if (!sqlUtc) return '';
  const d = new Date(String(sqlUtc).replace(' ', 'T') + 'Z');
  if (Number.isNaN(d.getTime())) return String(sqlUtc);
  return new Date(d.getTime() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
}

function translator(locale) {
  const dict = LOCALES[locale].dict;
  const fallback = LOCALES[DEFAULT].dict;
  const defaults = {
    share: config.OWNER_SHARE_PERCENT,
    price: money(config.REGULAR_PRICE_CENTS),
    ai: money(config.AI_PRICE_CENTS_PER_1K),
    min: money(config.MIN_PAYOUT_CENTS),
    review: config.REVIEW_DAYS,
    rev: config.MAX_REVISIONS,
  };
  const music = () => { try { return require('../features').features().music; } catch { return true; } };
  return function t(key, vars) {
    // Fon musiqasi hali yuklanmagan bo'lsa — musiqa va'da qilinmagan variant («kalit.nm»)
    const nm = key + '.nm';
    if (nm in dict && !music()) key = nm;
    const v = key in dict ? dict[key] : fallback[key];
    if (v === undefined) return key;
    const all = { ...defaults, ...vars };
    return Array.isArray(v) ? v.map((s) => fill(s, all)) : fill(v, all);
  };
}

/** Birinchi kirish: brauzer tili (rus tilida ishlatadiganlarga ruscha). Til tanlansa — cookie ustun. */
function firstVisit(header) {
  for (const part of String(header || '').toLowerCase().split(',')) {
    const l = part.split(';')[0].trim();
    if (l.startsWith('uz')) return l.includes('cyrl') ? 'uz-cyrl' : 'uz';
    if (l.startsWith('ru')) return 'ru';
    if (l && !l.startsWith('en')) break;
  }
  return DEFAULT;
}

/** ?lang=ru kabi parametr kelsa cookie'ga saqlaydi, so'ng t() ni shablonlarga beradi. */
function middleware(req, res, next) {
  let locale = req.cookies.lang;
  if (req.query.lang && LOCALES[req.query.lang]) {
    locale = req.query.lang;
    res.cookie('lang', locale, { maxAge: 365 * 864e5, sameSite: 'lax' });
  }
  if (!LOCALES[locale]) locale = firstVisit(req.get('accept-language'));
  req.locale = locale;
  res.locals.locale = locale;
  res.locals.vt = (title) => require('../voice-title').title(title, locale); // ovoz nomi sahifa tilida
  res.locals.htmlLang = LOCALES[locale].htmlLang;
  res.locals.locales = Object.entries(LOCALES).map(([code, l]) => ({ code, label: l.label, short: l.short }));
  res.locals.t = translator(locale);
  res.locals.money = money;
  res.locals.dt = dt;
  // Buyurtma paketlari: narx va nomi
  res.locals.pkgPrice = (base, pkg) => require('../orders').packagePrice(base, pkg, 1);
  res.locals.orderWhat = (o) => (config.ORDER_PACKAGES[o.package]
    ? res.locals.t('pkg.' + o.package) : res.locals.t('pkg.what_hourly', { h: o.hours }))
    + (o.license === 'broadcast' ? ' · 📺 ' + res.locals.t('lic.broadcast_short') : '');
  res.locals.licMult = config.LICENSE_BROADCAST_MULT;
  // Narx so'mda (taxminiy, Markaziy bank kursi bo'yicha): "≈ 87 000 so'm". Kurs noma'lum bo'lsa — bo'sh.
  res.locals.uzsRate = (() => { try { return require('../payments').rate() || 0; } catch { return 0; } })();
  res.locals.somWord = { ru: 'сум', 'uz-cyrl': 'сўм' }[res.locals.locale] || "so'm";
  res.locals.som = (cents) => {
    const r = res.locals.uzsRate;
    if (!r || !cents) return '';
    const v = (cents / 100) * r;
    const n = v >= 10000 ? Math.round(v / 1000) * 1000 : Math.round(v / 100) * 100;
    return '≈ ' + n.toLocaleString('ru-RU').replace(/\u00a0|,/g, ' ') + ' ' + res.locals.somWord;
  };
  res.locals.performer = (v) => require('../performer').label(v);
  res.locals.userAvatar = (u) => require('../avatar').url(u);
  res.locals.voicePhoto = (v) => (v && v.photo_path && !v.is_minor && v.category !== 'legend' ? '/voice-photo/' + v.photo_path : null);
  next();
}

module.exports = { dt, middleware, money, LOCALES, translatorFor: translator };
