const express = require('express');
const { get, all, run } = require('../db');
const { verifyCsrf } = require('../auth');
const { absPath } = require('../uploads');
const config = require('../config');

const router = express.Router();

const GENDERS = ['male', 'female'];
const AGES = ['young', 'adult', 'senior', 'child', 'teen'];
const LANGS = ['uz', 'ru', 'uz_ru'];

const VOICE_COLS = `v.id, v.title, v.description, v.gender, v.age_group, v.language, v.category,
  v.profession, v.price_cents, v.plays, v.created_at, u.name AS owner_name, u.display_name AS owner_display, v.owner_id,
  (v.ai_consent = 1 AND v.ai_enabled = 1 AND v.ai_approved = 1 AND v.is_minor = 0) AS ai_on, v.ai_price_cents, v.is_minor,
  v.legend_name, v.legend_years, v.rating_sum, v.rating_count,
  (SELECT COUNT(*) FROM voice_demos d WHERE d.voice_id = v.id) AS demo_count, v.photo_path, v.dialects`;

const SORTS = {
  // Standart: taniqlilar, keyin baholanganlar va ko'p tinglanganlar
  popular: "v.category = 'famous' DESC, v.rating_count > 0 DESC, v.plays DESC, v.created_at DESC",
  rating: 'CASE WHEN v.rating_count > 0 THEN v.rating_sum * 1.0 / v.rating_count ELSE 0 END DESC, v.rating_count DESC',
  new: 'v.created_at DESC',
  price: 'v.price_cents ASC, v.plays DESC',
};
function listVoices({ category, gender, age, language, q, ai, sort, dialect, limit = 60 }) {
  const where = ["v.status = 'approved'", 'u.is_blocked = 0'];
  // Afsonaviy bo'lim o'chiq bo'lsa, bunday ovozlar hech qayerda ko'rinmaydi
  if (!config.LEGEND_ENABLED) where.push("v.category != 'legend'");
  const params = [];
  if (category) { where.push('v.category = ?'); params.push(category); }
  if (GENDERS.includes(gender)) { where.push('v.gender = ?'); params.push(gender); }
  if (AGES.includes(age)) { where.push('v.age_group = ?'); params.push(age); }
  if (LANGS.includes(language)) {
    where.push("(v.language = ? OR v.language = 'uz_ru')");
    params.push(language);
  }
  if (ai) where.push('v.ai_consent = 1 AND v.ai_enabled = 1 AND v.ai_approved = 1 AND v.is_minor = 0');
  if (require('../dialect').DIALECTS.includes(dialect)) { where.push("(',' || COALESCE(v.dialects, '') || ',') LIKE ?"); params.push('%,' + dialect + ',%'); }
  if (q) {
    // Bola ovozlarida ota-onaning ismi bo'yicha qidirib bo'lmaydi
    // Bola va afsonaviy ovozlarda egasining (ota-ona / merosxo'r) ismi bo'yicha qidirib bo'lmaydi
    // Diktor bo'yicha: sahna nomi yoki ismi (familiya bo'yicha qidirilmaydi — u saytda ko'rsatilmaydi)
    where.push("(norm(v.title) LIKE ? OR norm(v.description) LIKE ? OR norm(v.legend_name) LIKE ? OR (v.is_minor = 0 AND v.category != 'legend' AND (norm(u.display_name) LIKE ? OR norm(u.name) LIKE ?)))");
    const n = require('../norm').norm(String(q).slice(0, 80));
    if (!n) return [];
    const like = '%' + n + '%';
    params.push(like, like, like, like, n + '%');
  }
  params.push(limit);
  return all(
    `SELECT ${VOICE_COLS} FROM voices v JOIN users u ON u.id = v.owner_id
     WHERE ${where.join(' AND ')} ORDER BY ${SORTS[sort] || "v.category = 'famous' DESC, v.created_at DESC"} LIMIT ?`,
    ...params,
  );
}

/** Bepul sinov uchun ovozlar: AI ruxsati bor, bola va afsonaviy emas, eng ko'p tinglanganlari. */
/** locale — sahifa tili: ruscha sahifada avval ruscha gapiradigan ovozlar */
function tryVoices({ gender, limit = 6, locale } = {}) {
  const where = ["v.status = 'approved'", 'u.is_blocked = 0', 'v.ai_consent = 1', 'v.ai_enabled = 1', 'v.ai_approved = 1', "v.category != 'legend'", 'v.is_minor = 0'];
  const params = [];
  if (GENDERS.includes(gender)) { where.push('v.gender = ?'); params.push(gender); }
  params.push(limit);
  return all(
    `SELECT v.id, v.title, v.gender, v.language, v.category FROM voices v JOIN users u ON u.id = v.owner_id
     WHERE ${where.join(' AND ')} ORDER BY ${locale === 'ru' ? "v.language IN ('ru', 'uz_ru') DESC," : "v.language != 'ru' DESC,"} v.plays DESC, v.id LIMIT ?`,
    ...params,
  );
}

router.post('/try', verifyCsrf, async (req, res) => {
  const tts = require('../tts/service');
  const t = res.locals.t;
  try {
    const out = await tts.freeTry({ voiceId: req.body.voice_id, text: req.body.text, ip: req.ip });
    res.set({ 'Content-Type': out.mime, 'Cache-Control': 'no-store', 'X-Tries-Left': String(out.left) });
    res.send(out.buffer);
  } catch (err) {
    if (!(err instanceof tts.TtsError)) throw err;
    const msg = {
      TRY_LIMIT: t('try.err_limit'), TRY_DAILY_LIMIT: t('try.err_daily'), TEXT_TOO_LONG: t('try.err_long'),
      TEXT_REQUIRED: t('tts.err_text'), VOICE_NOT_AVAILABLE: t('tts.err_voice'), PROVIDER_FAILED: t('tts.err_provider'),
    }[err.code] || t('error.server');
    res.status(err.status || 400).json({ error: msg });
  }
});

router.get('/', (req, res) => {
  res.render('home', {
    title: res.locals.t('site.tagline'),
    famous: listVoices({ category: 'famous', limit: 6 }),
    latest: [],
    voices: listVoices({ sort: 'popular', limit: 10 }),
    works: require('../works').list(),
    clock: require('../works').clock,
    tryList: tryVoices({ locale: req.locale }),
  });
});

// Bepul sinov: alohida sahifa (bosh sahifadagi «Bepul sinab ko'ring» tugmasi shu yerga olib keladi)
router.get('/sinov', (req, res) => {
  res.render('try', { title: res.locals.t('tryp.page_title'), tryList: tryVoices({ limit: 8, locale: req.locale }) });
});
router.get('/try', (req, res) => res.redirect(301, '/sinov'));

function catalog(category) {
  return async (req, res) => {
    const filters = {
      gender: req.query.gender || '',
      age: req.query.age || '',
      language: req.query.language || '',
      q: (req.query.q || '').trim(),
      ai: req.query.ai === '1',
      sort: SORTS[req.query.sort] ? req.query.sort : 'popular',
      dialect: require('../dialect').DIALECTS.includes(req.query.dialect) ? req.query.dialect : '',
    };
    const famous = category === 'famous';
    // AI qidiruv: "30–40 yoshli jiddiy erkak ovoz" -> filtrlar + kalit so'zlar
    let voices = null;
    let aiSearch = null;
    if (filters.q) {
      const r = await require('../voice-search').smartSearch((f) => listVoices({ ...f, category }), filters, req.ip);
      if (r) { voices = r.voices; aiSearch = r.ai; }
    }
    res.render('voices', {
      title: res.locals.t(famous ? 'voices.famous_title' : 'voices.title'),
      famous,
      filters,
      aiSearch,
      voices: voices || listVoices({ ...filters, category }),
      action: famous ? '/famous' : '/voices',
      noindex: famous && !require('../features').features().famous,
    });
  };
}
router.get('/voices', catalog(null));

// Afsonaviy ovozlar: o'tib ketgan diktorlar va dublyaj ustalari (merosxo'rlar ruxsati bilan) — alohida bo'lim
router.get('/afsonaviy', (req, res) => {
  res.render('legends', {
    title: res.locals.t('legends.title'),
    description: res.locals.t('legends.intro'),
    legends: config.LEGEND_ENABLED ? listVoices({ category: 'legend' }) : [],
  });
});

// Retro bo'limi: bugungi diktorlar retro uslubida o'qiydi
router.get('/retro', (req, res) => {
  res.render('retro', {
    title: res.locals.t('retro.title'),
    legends: config.LEGEND_ENABLED ? listVoices({ category: 'legend' }) : [],
    styles: listVoices({ category: 'retro' }),
    noindex: !require('../features').features().retro,
  });
});
router.get('/famous', catalog('famous'));

function loadVisibleVoice(req) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return null;
  const v = get(
    `SELECT v.*, u.name AS owner_name, u.display_name AS owner_display, u.avatar AS owner_avatar, u.is_blocked AS owner_blocked
     FROM voices v JOIN users u ON u.id = v.owner_id WHERE v.id = ?`,
    id,
  );
  if (!v) return null;
  const isOwner = req.user && req.user.id === v.owner_id;
  const isAdmin = req.user && req.user.role === 'admin';
  if (v.category === 'legend' && !config.LEGEND_ENABLED && !isAdmin) return null;
  const isPublic = v.status === 'approved' && !v.owner_blocked;
  if (!isPublic && !isOwner && !isAdmin) return null;
  return { v, isOwner, isAdmin, isPublic };
}

router.get('/voices/:id', (req, res, next) => {
  const r = loadVisibleVoice(req);
  if (!r) return next();
  res.render('voice', {
    title: res.locals.vt(r.v.title),
    // Har bir ovoz sahifasining o'z tavsifi (qidiruv tizimlarida bir-biridan ajralsin)
    description: res.locals.t('voice.meta', {
      title: res.locals.vt(r.v.title), who: r.v.is_minor || r.v.category === 'legend' ? '' : ' — ' + require('../performer').label(r.v),
      gender: res.locals.t('gender.' + r.v.gender).toLowerCase(), lang: res.locals.t('lang.' + r.v.language).toLowerCase(), age: res.locals.t('age.' + r.v.age_group).toLowerCase(),
    }),
    voice: r.v,
    isOwner: r.isOwner,
    canOrder: r.isPublic && !r.isOwner && r.v.category !== 'legend',
    maxHours: config.MAX_ORDER_HOURS,
    aiOn: r.isPublic && r.v.ai_consent === 1 && r.v.ai_enabled === 1 && r.v.ai_approved === 1 && !r.v.is_minor,
    isLegend: r.v.category === 'legend',
    demos: require('../demos').list(r.v.id),
    demoKinds: require('../demos').KINDS,
    demoMax: require('../demos').MAX,
    reviews: require('../reviews').forVoice(r.v.id),
    aiMaxChars: config.AI_MAX_CHARS,
    aiMinCents: config.AI_MIN_CHARGE_CENTS,
  });
});

// Diktor sahifasi: uning barcha ochiq ovozlari, umumiy baho va bajargan buyurtmalari (bola va afsonaviy ovozlar kirmaydi)
router.get('/diktor/:id', (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return next();
  const u = get('SELECT id, name, display_name, avatar, created_at FROM users WHERE id = ? AND is_blocked = 0', id);
  if (!u) return next();
  const voices = all(
    `SELECT ${VOICE_COLS} FROM voices v JOIN users u ON u.id = v.owner_id
     WHERE v.owner_id = ? AND v.status = 'approved' AND v.is_minor = 0 AND v.category != 'legend'
     ORDER BY v.category = 'famous' DESC, v.plays DESC`, id,
  );
  if (!voices.length) return next();
  const name = require('../performer').label({ owner_name: u.name, owner_display: u.display_name }) || `${res.locals.t('perf.eyebrow')} #${id}`;
  const rating = voices.reduce((a, v) => ({ sum: a.sum + (v.rating_sum || 0), n: a.n + (v.rating_count || 0) }), { sum: 0, n: 0 });
  const done = get("SELECT COUNT(*) AS n FROM orders WHERE owner_id = ? AND status = 'completed'", id).n;
  res.render('performer', {
    title: name, description: res.locals.t('perf.meta', { name, n: voices.length }),
    perf: { id, name, avatar: require('../avatar').url(u), since: u.created_at, verified: voices.some((v) => v.category === 'famous') },
    voices, rating, done,
  });
});

router.get('/audio/:id', async (req, res, next) => {
  const r = loadVisibleVoice(req);
  if (!r) return next();
  // Rozilik gapi (ism-familiya) kesilgan namuna; to'liq yozuvni faqat admin eshitadi
  const file = await require('../public-sample').pathFor(r.v);
  if (!file) return next();
  res.set('Cache-Control', 'private, max-age=3600');
  res.sendFile(absPath(file));
});

router.post('/voices/:id/play', verifyCsrf, (req, res) => {
  require('../plays').count(req.params.id, req.ip);
  res.status(204).end();
});

// Merosxo'rning qisqa arizasi (hujjatsiz): adminga Telegram orqali xabar boradi
const leadHits = new Map();
router.post('/retro/contact', verifyCsrf, (req, res) => {
  const str = (v, n) => String(v || '').trim().slice(0, n);
  const lead = {
    name: str(req.body.name, 100), contact: str(req.body.contact, 100),
    deceased: str(req.body.deceased_name, 120), relation: str(req.body.relation, 100), note: str(req.body.note, 1000),
  };
  // Spam: yashirin maydon to'ldirilgan bo'lsa — qabul qilgandek ko'rsatamiz, lekin saqlamaymiz
  if (req.body.website) { res.flash('lead.sent'); return res.redirect('/afsonaviy#legend'); }
  const ip = req.ip || 'x';
  const now = Date.now();
  const hits = (leadHits.get(ip) || []).filter((t) => now - t < 3600 * 1000);
  if (hits.length >= 5) { res.flash('lead.err_limit', 'err'); return res.redirect('/afsonaviy#legend'); }
  if (!lead.name || !lead.contact || !lead.deceased || !lead.relation) {
    res.flash('auth.err_required', 'err');
    return res.redirect('/afsonaviy#legend');
  }
  hits.push(now); leadHits.set(ip, hits);
  const r = run(
    'INSERT INTO heir_leads (name, contact, deceased_name, relation, note, user_id) VALUES (?, ?, ?, ?, ?, ?)',
    lead.name, lead.contact, lead.deceased, lead.relation, lead.note || null, req.user ? req.user.id : null,
  );
  const lines = [
    `🏛️ Yangi merosxo'r arizasi #${r.lastInsertRowid}`,
    `${lead.name} — ${lead.relation}`,
    `Marhum: ${lead.deceased}`,
    `Aloqa: ${lead.contact}`,
  ];
  if (lead.note) lines.push(`Izoh: ${lead.note}`);
  lines.push(`${config.PUBLIC_URL || ''}/admin/leads`);
  require('../telegram').notifyAdmin(lines.join('\n'));
  res.flash('lead.sent');
  res.redirect('/afsonaviy#legend');
});

/* ---------- AI yordamchi ---------- */
router.post('/assistant', verifyCsrf, async (req, res) => {
  const assistant = require('../assistant');
  const t = res.locals.t;
  let history = [];
  try { history = JSON.parse(req.body.history || '[]'); } catch { history = []; }
  try {
    const out = await assistant.chat({
      history,
      message: req.body.message,
      ctx: { user: req.user, ip: req.ip, page: String(req.body.page || '/').slice(0, 200), locale: req.locale },
    });
    if (out.demo) return res.json({ reply: t('chat.demo', { bot: config.TELEGRAM_BOT_USERNAME }), demo: true });
    res.json({ reply: out.reply || t('chat.no_answer'), admin: Boolean(out.adminContacted) });
  } catch (err) {
    if (!(err instanceof assistant.ChatError)) throw err;
    const msg = { LIMIT: t('chat.err_limit'), DAILY_LIMIT: t('chat.err_daily'), TOO_LONG: t('chat.err_long'),
      EMPTY: t('tts.err_text'), AI_FAILED: t('chat.err_ai') }[err.code] || t('error.server');
    res.status(err.status).json({ error: msg });
  }
});

/* ---------- Foydalanish sohalari (SEO) ---------- */
const USE_CASES = require('../usecases');

router.get('/ovoz/:slug', (req, res, next) => {
  const uc = USE_CASES.find((u) => u.slug === req.params.slug);
  if (!uc) return next();
  const t = res.locals.t;
  // Mos yoshdagi ovozlar, eng ko'p tinglanganlari
  const seen = new Set();
  const voices = uc.ages.flatMap((age) => listVoices({ age, limit: 12 }))
    .filter((v) => (seen.has(v.id) ? false : seen.add(v.id)))
    .sort((a, b) => b.plays - a.plays)
    .slice(0, 6);
  res.render('usecase', {
    title: t(`uc.${uc.slug}.title`),
    description: t(`uc.${uc.slug}.desc`),
    uc,
    useCases: USE_CASES,
    voices,
    tryList: tryVoices({ locale: req.locale }),
    tryText: t(`uc.${uc.slug}.sample`),
  });
});

function baseUrl(req) {
  return config.siteUrl(req);
}

router.get('/favicon.ico', (req, res) => {
  res.set('Cache-Control', 'public, max-age=604800');
  res.type('png').sendFile(require('node:path').join(__dirname, '..', '..', 'public', 'img', 'icon-192.png'));
});
router.get('/robots.txt', (req, res) => {
  res.type('text/plain').send([
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin', 'Disallow: /dashboard', 'Disallow: /api/', 'Disallow: /tts/', 'Disallow: /orders/',
    'Disallow: /api-keys', 'Disallow: /login', 'Disallow: /register', 'Disallow: /voices/new',
    `Sitemap: ${baseUrl(req)}/sitemap.xml`,
  ].join('\n') + '\n');
});

router.get('/sitemap.xml', (req, res) => {
  const base = baseUrl(req);
  const feat = require('../features').features();
  const pages = ['/', '/sinov', '/voices', '/famous', '/retro', '/afsonaviy', '/afsonaviy/shartnoma', '/video', '/dub', '/qongiroq-markazi', '/ai-ortoq', '/reklama', '/ishlar', '/api-docs', '/rules', '/maxfiylik', '/oferta', '/aloqa']
    .filter((p) => ({ '/famous': feat.famous, '/retro': feat.retro, '/ishlar': feat.works || feat.showcase, '/qongiroq-markazi': feat.calls, '/ai-ortoq': feat.calls })[p] !== false)
    .concat(USE_CASES.map((u) => '/ovoz/' + u.slug))
    .concat(listVoices({ limit: 1000 }).map((v) => '/voices/' + v.id))
    .concat([...new Set(listVoices({ limit: 1000 }).filter((v) => !v.is_minor && v.category !== 'legend').map((v) => v.owner_id))].map((id) => '/diktor/' + id));
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  res.type('application/xml').send(
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'
    // Har sahifa uch tilda: ?lang=uz | uz-cyrl | ru (Google har birini alohida ko'radi)
    + pages.flatMap((p) => {
      const alt = [['uz', 'uz'], ['uz-Cyrl', 'uz-cyrl'], ['ru', 'ru']]
        .map(([h, q]) => `<xhtml:link rel="alternate" hreflang="${h}" href="${esc(base + p)}?lang=${q}"/>`).join('')
        + `<xhtml:link rel="alternate" hreflang="x-default" href="${esc(base + p)}"/>`;
      return [p, p + '?lang=uz-cyrl', p + '?lang=ru'].map((u) => `  <url><loc>${esc(base + u)}</loc>${alt}</url>`);
    }).join('\n')
    + '\n</urlset>\n',
  );
});

// Merosxo'r bilan shartnoma namunasi (chop etish mumkin)
router.get('/afsonaviy/shartnoma', (req, res) => {
  const all = require('../legal/legend-contract');
  const c = all[res.locals.locale] || all.uz;
  res.render('legend-contract', { title: c.title, c, share: config.OWNER_SHARE_PERCENT });
});

// Ommaviy oferta va aloqa (rekvizitlar)
function legalVars(c) {
  const fill = (s) => String(s).replaceAll('{delivery}', config.DELIVERY_DAYS).replaceAll('{review}', config.REVIEW_DAYS)
    .replaceAll('{rev}', config.MAX_REVISIONS).replaceAll('{share}', config.OWNER_SHARE_PERCENT)
    .replaceAll('{min}', '$' + (config.MIN_PAYOUT_CENTS / 100).toFixed(0));
  return { ...c, sections: c.sections.map(([h, items]) => [h, items.map(fill)]) };
}
router.get('/oferta', (req, res) => {
  const all = require('../legal/oferta');
  const c = legalVars(all[res.locals.locale] || all.uz);
  res.render('oferta', { title: c.title, description: c.sub, c });
});
router.get('/aloqa', (req, res) => {
  const all = require('../legal/oferta');
  const c = all[res.locals.locale] || all.uz;
  res.render('contacts', { title: res.locals.t('contacts.title'), c });
});

// Maxfiylik siyosati
router.get('/maxfiylik', (req, res) => {
  const all = require('../legal/privacy');
  const c = all[res.locals.locale] || all.uz;
  res.render('privacy', { title: c.title, description: c.intro, c });
});

router.get('/rules', (req, res) => {
  res.render('rules', { title: res.locals.t('rules.title') });
});

router.tryVoices = tryVoices;
router.listVoices = listVoices;
module.exports = router;
module.exports.listVoices = listVoices;
module.exports.loadVisibleVoice = loadVisibleVoice;
