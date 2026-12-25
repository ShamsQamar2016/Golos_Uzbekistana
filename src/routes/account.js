const express = require('express');
const { get, all, run, tx, changeBalance } = require('../db');
const { requireUser, verifyCsrf } = require('../auth');
const up = require('../uploads');
const config = require('../config');
const orders = require('../orders');

const router = express.Router();

const GENDERS = ['male', 'female'];
const AGES = ['young', 'adult', 'senior'];
const MINOR_AGES = ['child', 'teen'];
const LANGS = ['uz', 'ru', 'uz_ru'];
const PROFESSIONS = ['announcer', 'radio', 'commentator', 'dubbing', 'other'];

function today() {
  return new Date().toISOString().slice(0, 10);
}

/* ---------- Profil surati (avatar) ---------- */
const avatar = require('../avatar');
const avatarUpload = require('multer')({
  storage: require('multer').memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => cb(null, /^image\/(jpeg|png|webp)$/.test(file.mimetype)),
});
router.post('/me/avatar', requireUser, (req, res) => {
  avatarUpload.single('photo')(req, res, (err) => {
    req.body = req.body || {};
    verifyCsrf(req, res, async () => {
      const back = '/dashboard';
      if (req.body.remove === '1') { avatar.clear(req.user); return res.redirect(back); }
      if (req.body.preset) {
        if (!avatar.setPreset(req.user, req.body.preset)) res.flash('photo.err', 'err');
        else res.flash('avatar.ok');
        return res.redirect(back);
      }
      if (err || !req.file || !require('../file-sniff').bufferIs(req.file.buffer, 'image')) { res.flash('photo.err', 'err'); return res.redirect(back); }
      try { await avatar.setPhoto(req.user, req.file.buffer); res.flash('avatar.ok'); } catch (e) {
        console.error('Avatar:', e.message);
        res.flash('photo.err', 'err');
      }
      res.redirect(back);
    });
  });
});
router.get('/user-photo/:name', (req, res, next) => {
  const name = require('node:path').basename(req.params.name);
  if (!avatar.FILE_RE.test(name)) return next();
  res.set('Cache-Control', 'public, max-age=2592000, immutable');
  res.sendFile(require('node:path').join(avatar.DIR, name), (e) => { if (e) next(); });
});

/* ---------- Saytda ko'rinadigan ism (sahna nomi) ---------- */
function setDisplayName(user, input) {
  const perf = require('../performer');
  const r = perf.clean(input);
  if (r.error) return r.error;
  if (r.value && perf.reservedWord(r.value) && !perf.isVerifiedPro(user.id)) return 'new.err_reserved';
  const prev = get('SELECT display_name FROM users WHERE id = ?', user.id).display_name || null;
  if (prev === r.value) return null;
  run('UPDATE users SET display_name = ? WHERE id = ?', r.value, user.id);
  // Begona (masalan, taniqli) ism ishlatilmasligi uchun admin o'zgarishlarni kuniga bir marta xulosa sifatida ko'radi
  require('../performer').logChange(user.id, prev, r.value);
  return null;
}
router.post('/me/display-name', requireUser, verifyCsrf, (req, res) => {
  const err = setDisplayName(req.user, req.body.display_name);
  res.flash(err || 'perf.saved', err ? 'err' : 'ok');
  res.redirect('/dashboard');
});

/* ---------- Parolni o'zgartirish ---------- */
router.post('/me/password', requireUser, verifyCsrf, async (req, res) => {
  const auth = require('../auth');
  const err = await auth.changePassword(req.user, req.body.current, req.body.password, req.body.password2, req.cookies[auth.COOKIE]);
  if (err) res.flash(err, 'err'); else res.flash('pw.ok');
  res.redirect('/dashboard#security');
});

/* ---------- Kabinet ---------- */

router.get('/dashboard', requireUser, (req, res) => {
  orders.autoAccept();
  const uid = req.user.id;
  res.render('dashboard', {
    title: res.locals.t('dash.title'),
    voices: all('SELECT * FROM voices WHERE owner_id = ? ORDER BY created_at DESC', uid),
    videoRates: Object.fromEntries(all('SELECT * FROM voices WHERE owner_id = ?', uid).map((v) => [v.id, require('../video/service').liveRate({ ...v, video_rate_cents: null })])),
    incoming: all(
      `SELECT o.*, v.title AS voice_title, v.is_minor, u.name AS buyer_name FROM orders o
       JOIN voices v ON v.id = o.voice_id JOIN users u ON u.id = o.buyer_id
       WHERE o.owner_id = ? ORDER BY o.status IN ('pending', 'disputed') DESC, o.created_at DESC LIMIT 50`,
      uid,
    ),
    orders: all(
      `SELECT o.*, v.title AS voice_title FROM orders o JOIN voices v ON v.id = o.voice_id
       WHERE o.buyer_id = ? ORDER BY o.status = 'delivered' DESC, o.created_at DESC LIMIT 50`,
      uid,
    ),
    ttsJobs: all(
      `SELECT j.*, v.title AS voice_title FROM tts_jobs j JOIN voices v ON v.id = j.voice_id
       WHERE j.user_id = ? ORDER BY j.id DESC LIMIT 20`,
      uid,
    ),
    reviewJobs: all(
      `SELECT j.*, v.title AS voice_title, v.legend_name FROM tts_jobs j JOIN voices v ON v.id = j.voice_id
       WHERE j.owner_id = ? AND j.status = 'review' ORDER BY j.id`,
      uid,
    ),
    aiEarnings: get(
      "SELECT COUNT(*) AS n, COALESCE(SUM(owner_share_cents), 0) AS cents FROM tts_jobs WHERE owner_id = ? AND status = 'done'",
      uid,
    ),
    maxRevisions: config.MAX_REVISIONS,
    isOverdue: orders.isOverdue,
    history: all('SELECT * FROM transactions WHERE user_id = ? ORDER BY id DESC LIMIT 30', uid),
    payouts: all('SELECT * FROM payouts WHERE user_id = ? ORDER BY id DESC LIMIT 20', uid),
    tgAccount: require('../telegram-tts').accountOf(uid),
    reviewsByOrder: require('../reviews').byOrders(all('SELECT id FROM orders WHERE (buyer_id = ? OR owner_id = ?) AND status = \'completed\' ORDER BY id DESC LIMIT 200', uid, uid).map((o) => o.id)),
    tgOn: require('../telegram').isEnabled(),
    refLink: (config.PUBLIC_URL || '') + '/?ref=' + require('../referral').codeOf(uid),
    refStats: require('../referral').stats(uid),
    refBonus: config.REF_BONUS_CENTS,
    pay: { on: require('../payments').anyEnabled(req.user), payme: require('../payments').payme.openFor(req.user), click: require('../payments').click.enabled(), rate: require('../payments').rate(), min: require('../payments').MIN_UZS },
    refMin: config.REF_MIN_ORDER_CENTS,
    minPayout: config.MIN_PAYOUT_CENTS,
  });
});

// Hisobni o'chirish (ochiq sahifa — Google Play uchun manzil; kirgan foydalanuvchi uchun forma)
const delAcc = require('../account-delete');
router.get('/hisobni-ochirish', (req, res) => {
  res.render('account-delete', {
    title: res.locals.t('del.title'), state: req.user ? delAcc.check(req.user.id) : null, done: req.query.done === '1',
  });
});
router.post('/hisobni-ochirish', requireUser, verifyCsrf, async (req, res) => {
  const u = get('SELECT password_hash FROM users WHERE id = ?', req.user.id);
  if (!require('../auth').checkPassword(String(req.body.password || ''), u.password_hash)) {
    res.flash('del.err_password', 'err');
    return res.redirect('/hisobni-ochirish');
  }
  try {
    await delAcc.deleteAccount(req.user.id, { forfeitBalance: req.body.forfeit === '1' });
  } catch (err) {
    if (!(err instanceof delAcc.DeleteError)) throw err;
    res.flash({ ACTIVE_ORDERS: 'del.err_orders', BALANCE: 'del.err_balance', ADMIN: 'del.err_admin' }[err.code], 'err');
    return res.redirect('/hisobni-ochirish');
  }
  res.clearCookie('gu_session');
  res.redirect('/hisobni-ochirish?done=1');
});

// Email xabarnomalarini yoqish / o'chirish (kabinetdan)
router.post('/notify/email', requireUser, verifyCsrf, (req, res) => {
  run('UPDATE users SET email_notify = ? WHERE id = ?', req.body.on === '1' ? 1 : 0, req.user.id);
  res.flash('flash.saved');
  res.redirect('/dashboard#notify');
});
// Xatdagi "o'chirish" havolasi (kirishsiz, imzo bilan)
router.get('/notify/off', (req, res, next) => {
  const id = Number(req.query.u);
  const ok = id && String(req.query.t || '') === require('../telegram-tts').unsubToken(id);
  if (!ok) return next();
  run('UPDATE users SET email_notify = 0 WHERE id = ?', id);
  res.render('error', { title: res.locals.t('notify.off_title'), message: res.locals.t('notify.off_text') });
});

// Telegram botni hisobga ulash: bir martalik havola (15 daqiqa)
router.post('/telegram/link', requireUser, verifyCsrf, (req, res) => {
  const code = require('../telegram-tts').createCode(req.user.id);
  res.redirect(`https://t.me/${config.TELEGRAM_BOT_USERNAME}?start=acc_${code}`);
});
router.post('/telegram/unlink', requireUser, verifyCsrf, (req, res) => {
  require('../telegram-tts').unlinkUser(req.user.id);
  res.flash('tg.unlinked');
  res.redirect('/dashboard#telegram');
});

/* ---------- Ovoz qo'shish ---------- */

/** Ovozlar chegarasi: ishlatilgan (rad etilganlar hisoblanmaydi) va ruxsat etilgan soni */
function voiceQuota(userId) {
  const u = get('SELECT voice_limit FROM users WHERE id = ?', userId) || {};
  const limit = u.voice_limit > 0 ? u.voice_limit : config.MAX_VOICES_PER_USER;
  const mine = all("SELECT id, title, status FROM voices WHERE owner_id = ? AND status != 'rejected' ORDER BY id", userId);
  return { used: mine.length, limit, left: Math.max(0, limit - mine.length), mine };
}

function renderNew(req, res, form, error, status = 200) {
  const t = res.locals.t;
  const vars = { name: req.user.name, date: today() };
  res.status(status).render('voice-new', {
    title: t('new.title'),
    quota: voiceQuota(req.user.id),
    form,
    error: error ? t(error, { n: config.MIN_SAMPLE_SEC, c: config.MIN_CONSENT_SEC, max: voiceQuota(req.user.id).limit }) : null,
    minSample: config.MIN_SAMPLE_SEC,
    consentText: t('consent.text', vars),
    consentTextAi: t('consent.text_ai', vars),
    consentTextMinor: t('consent.text_minor', vars),
    // {person} brauzerda marhumning ismi bilan almashtiriladi
    consentTextLegend: t('consent.text_legend', { ...vars, person: '{person}' }),
  });
}

router.get('/voices/new', requireUser, (req, res) => {
  renderNew(req, res, { kind: 'regular', ai: true, who: 'self' });
});

const KINDS = ['regular', 'famous', 'retro'];
const WHO = ['self', 'child', 'legend'];

/**
 * Yangi ovoz yaratish (sayt va mobil ilova uchun umumiy qoida).
 * req: user, body, files (up.handle dan), ip, get('user-agent'). t: tarjimon.
 * Qaytaradi: { error, form } yoki { voiceId, published }.
 */
async function createVoice(req, t, source = '') {
    const b = req.body;
    const str = (v, n) => String(v || '').trim().slice(0, n);
    const form = {
      title: str(b.title, 120),
      description: str(b.description, 2000),
      gender: b.gender, age_group: b.age_group, language: b.language, dialects: [].concat(b.dialects || []),
      kind: KINDS.includes(b.kind) ? b.kind : 'regular',
      profession: b.profession,
      portfolio_url: str(b.portfolio_url, 300),
      ai: b.ai === '1',
      who: b.kind === 'legend' && b.who !== 'child' ? 'legend' : WHO.includes(b.who) ? b.who : 'self',
      child_age_ok: b.child_age_ok === '1',
      legend_name: str(b.legend_name, 120),
      legend_years: str(b.legend_years, 30),
      heir_relation: str(b.heir_relation, 120),
      archive_rights: b.archive_rights === 'licensed' ? 'licensed' : b.archive_rights === 'family' ? 'family' : '',
      legend_ok: b.legend_ok === '1',
      display_name: b.display_name === undefined ? undefined : str(b.display_name, 40),
    };
    const minor = form.who === 'child';
    const legend = form.who === 'legend';
    // Bola ovozi: AI va maxsus turlar yo'q. Afsonaviy ovoz: faqat AI (jonli yozib bo'lmaydi)
    if (minor) { form.ai = false; form.kind = 'regular'; }
    if (legend) { form.ai = true; form.kind = 'regular'; }
    const f = (n) => up.fileOf(req, n);
    const consent = f('consent'); const sample = f('sample'); const doc = f('doc');
    const pdoc = f('pdoc'); const bdoc = f('bdoc');
    const ddoc = f('ddoc'); const idoc = f('idoc'); const ndoc = f('ndoc'); const rdoc = f('rdoc');

    let error = req.uploadError || null;
    if (!error && voiceQuota(req.user.id).left <= 0) error = 'new.err_limit';
    // Saytda ko'rinadigan ism (kattalar ovozida): tekshiruv; saqlash — ovoz qabul qilingach
    if (!error && form.display_name !== undefined && !minor && !legend && require('../performer').clean(form.display_name).error) error = 'perf.err_name';
    if (!error && req.badFileType) error = 'new.err_audio_type';
    if (!error && !form.title) error = 'new.err_title';
    // «Diktor», «radio boshlovchi» va h.k. — faqat Taniqli (hujjat bilan) ovozlar uchun
    if (!error && form.kind !== 'famous' && !legend && !require('../performer').isVerifiedPro(req.user.id)
      && (require('../performer').reservedWord(form.title) || require('../performer').reservedWord(form.display_name))) error = 'new.err_reserved';
    if (!error && (!GENDERS.includes(form.gender) || !(minor ? MINOR_AGES : AGES).includes(form.age_group) || !LANGS.includes(form.language))) {
      error = 'new.err_fields';
    }
    if (!error && minor && !form.child_age_ok) error = 'new.err_child_age';
    if (!error && minor && (!pdoc || !bdoc)) error = 'new.err_child_docs';
    if (!error && legend && !config.LEGEND_ENABLED) error = 'new.err_legend_off';
    if (!error && legend && (!form.legend_name || !form.heir_relation || !PROFESSIONS.includes(form.profession))) error = 'new.err_legend_fields';
    if (!error && legend && (!ddoc || !idoc || !ndoc)) error = 'new.err_legend_docs';
    if (!error && legend && (!form.archive_rights || (form.archive_rights === 'licensed' && !rdoc))) error = 'new.err_legend_rights';
    if (!error && legend && !form.legend_ok) error = 'new.err_legend_ok';
    // Oddiy ovoz: rozilik gapi namuna yozuvining boshida o'qiladi (bitta yozuv). Bola va afsonaviy — alohida
    const combined = !minor && !legend;
    if (!error && !combined && !consent) error = 'new.err_consent';
    if (!error && !sample) error = 'new.err_sample';
    if (!error && form.kind === 'famous' && (!doc || !PROFESSIONS.includes(form.profession))) error = 'new.err_doc';
    if (!error && [doc, pdoc, bdoc, ddoc, idoc, ndoc, rdoc].some((x) => x && x.size > up.MAX_DOC_BYTES)) error = 'new.err_too_big';
    if (form.portfolio_url && !/^https?:\/\//i.test(form.portfolio_url)) form.portfolio_url = '';
    // Juda qisqa yozuvlar (masalan, 3 soniyalik "a-a-a") AI uchun ham, mijoz uchun ham yaroqsiz
    if (!error) {
      const { decodedDuration } = require('../video/ffmpeg');
      const [cs, ss] = await Promise.all([combined ? 0 : decodedDuration(consent.path), decodedDuration(sample.path)]);
      // 0 — o'lchab bo'lmadi (ffmpeg yo'q va h.k.): bu holda to'xtatmaymiz
      if (cs > 0 && cs < config.MIN_CONSENT_SEC) error = 'new.err_consent_short';
      else if (ss > 0 && ss < config.MIN_SAMPLE_SEC) error = 'new.err_sample_short';
    }

    if (error) {
      up.removeFiles(req);
      return { error, form };
    }

    const famous = form.kind === 'famous';
    const requested = legend ? 'legend' : form.kind;
    const rel = (x) => (x ? up.relPath(x) : null);
    // Hujjatlar: doc_path, doc2_path, doc3_path, doc4_path — turiga qarab
    const docs = legend ? [rel(ddoc), rel(idoc), rel(ndoc), form.archive_rights === 'licensed' ? rel(rdoc) : null]
      : minor ? [rel(pdoc), rel(bdoc), null, null]
        : famous ? [rel(doc), null, null, null] : [null, null, null, null];
    const consentKey = legend ? 'consent.text_legend' : minor ? 'consent.text_minor' : form.ai ? 'consent.text_ai' : 'consent.text';
    const aiPrice = legend || famous ? config.AI_PRICE_CENTS_PER_1K * 3 : config.AI_PRICE_CENTS_PER_1K;
    const ins = run(
      `INSERT INTO voices (owner_id, title, description, gender, age_group, language, category,
        requested_famous, requested_category, profession, portfolio_url, doc_path, doc2_path, doc3_path, doc4_path,
        price_cents, sample_path, consent_path, consent_text, ai_consent, ai_enabled, ai_price_cents, is_minor,
        legend_name, legend_years, heir_relation, archive_rights)
       VALUES (?, ?, ?, ?, ?, ?, 'regular', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      req.user.id, form.title, form.description, form.gender, form.age_group, form.language,
      famous ? 1 : 0, requested, famous || legend ? form.profession : null, form.portfolio_url || null,
      ...docs,
      famous ? config.FAMOUS_DEFAULT_PRICE_CENTS : config.REGULAR_PRICE_CENTS,
      up.relPath(sample), up.relPath(combined ? sample : consent),
      t(consentKey, { name: req.user.name, date: today(), person: form.legend_name }),
      form.ai ? 1 : 0, form.ai ? 1 : 0, aiPrice, minor ? 1 : 0,
      legend ? form.legend_name : null, legend ? form.legend_years || null : null,
      legend ? form.heir_relation : null, legend ? form.archive_rights : null,
    );
    // Rozilik dalillari: matn versiyasi (kalit + matnning SHA-256 i), IP xeshi, brauzer, audio faylning SHA-256 izi
    try {
      const crypto = require('node:crypto');
      const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
      const consentFile = combined ? sample : consent;
      run('UPDATE voices SET consent_version = ?, consent_ip_hash = ?, consent_ua = ?, consent_sha256 = ? WHERE id = ?',
        consentKey + ':' + sha(t(consentKey, { name: '{name}', date: '{date}', person: '{person}' })).slice(0, 12),
        sha('golos-consent:' + String(req.ip || '')).slice(0, 32),
        String(req.get('user-agent') || '').slice(0, 300),
        consentFile ? sha(require('node:fs').readFileSync(consentFile.path)) : null,
        Number(ins.lastInsertRowid));
    } catch (e) { console.error('Rozilik dalillari saqlanmadi:', e.message); }
    if (form.display_name !== undefined && !minor && !legend) {
      const want = require('../performer').clean(form.display_name).value;
      const auto = require('../performer').label({ owner_name: req.user.name });
      // Avtomatik ism bilan bir xil bo'lsa — alohida saqlamaymiz (keyin hisob ismi o'zgarsa ham to'g'ri ko'rinadi)
      if ((want || null) !== (req.user.display_name || null) && !(want === auto && !req.user.display_name)) setDisplayName(req.user, want);
    }
    // Keraksiz yuklangan hujjatlarni saqlamaymiz
    const fs = require('node:fs');
    const kept = new Set(docs.filter(Boolean));
    if (combined && consent) fs.rm(consent.path, { force: true }, () => {});
    for (const x of [doc, pdoc, bdoc, ddoc, idoc, ndoc, rdoc]) if (x && !kept.has(rel(x))) fs.rm(x.path, { force: true }, () => {});
    // Saqlanadigan hujjatlar diskda shifrlanadi (faqat admin, kalit bilan ochiladi)
    for (const x of [doc, pdoc, bdoc, ddoc, idoc, ndoc, rdoc]) {
      if (x && kept.has(rel(x))) { try { require('../secure-docs').encryptFile(x.path); } catch (e) { console.error('Hujjat shifrlanmadi:', e.message); } }
    }
    const tag = legend ? " (🏛️ afsonaviy, merosxo'r)" : minor ? ' (👶 bola)' : famous ? ' (★ taniqli)' : form.kind === 'retro' ? ' (📻 retro)' : '';
    const voiceId = Number(ins.lastInsertRowid);
    // Diktor gapira oladigan shevalar (ixtiyoriy)
    if (req.body.dialects && !minor && !legend) run('UPDATE voices SET dialects = ? WHERE id = ?', require('../dialect').serialize([].concat(req.body.dialects)), voiceId);
    // Katalog uchun namuna (rozilik gapisiz) — fonda tayyorlanadi
    if (combined) setImmediate(() => { require('../public-sample').pathFor(get('SELECT * FROM voices WHERE id = ?', voiceId)); });
    // Oddiy ovoz: darhol katalogga (admin keyin ko'rib, kerak bo'lsa yashiradi yoki rad etadi)
    if (config.AUTO_APPROVE_REGULAR && requested === 'regular' && !minor && !legend) {
      run("UPDATE voices SET status = 'approved', auto_approved = 1 WHERE id = ?", voiceId);
      require('../telegram').notifyAdmin(`✅ Yangi ovoz avtomatik e'lon qilindi${source}: «${form.title}» — ${req.user.name}\n`
        + (form.ai ? `✨ AI klonlash tasdiq kutmoqda — rozilik yozuvini eshiting: ${config.PUBLIC_URL || ''}/admin/voices?status=ai\n` : '')
        + `Eshitib ko'ring, muammo bo'lsa rad eting: ${config.PUBLIC_URL || ''}/admin/voices?status=approved\n${config.PUBLIC_URL || ''}/voices/${voiceId}`);
      return { voiceId, published: true };
    }
    require('../telegram').notifyAdmin(`🎙️ Yangi ovoz moderatsiyaga${source}: «${form.title}» — ${req.user.name}${tag}\n${config.PUBLIC_URL || ''}/admin/voices`);
    return { voiceId, published: false };
}

router.post(
  '/voices/new',
  requireUser,
  up.handle([
    { name: 'consent', maxCount: 1 }, { name: 'sample', maxCount: 1 }, { name: 'doc', maxCount: 1 },
    { name: 'pdoc', maxCount: 1 }, { name: 'bdoc', maxCount: 1 },
    { name: 'ddoc', maxCount: 1 }, { name: 'idoc', maxCount: 1 }, { name: 'ndoc', maxCount: 1 }, { name: 'rdoc', maxCount: 1 },
  ]),
  verifyCsrf,
  async (req, res, next) => {
    try {
      const r = await createVoice(req, res.locals.t);
      const ajax = req.get('x-csrf-token') !== undefined; // sahifa skripti: xato bo'lsa forma va yozuv joyida qoladi
      if (r.error && ajax) return res.status(400).json({ error: res.locals.t(r.error, { n: config.MIN_SAMPLE_SEC, c: config.MIN_CONSENT_SEC, max: voiceQuota(req.user.id).limit }) });
      if (r.error) return renderNew(req, res, r.form, r.error, 400);
      res.flash(r.published ? 'flash.voice_published' : 'flash.voice_submitted');
      const to = r.published ? '/voices/' + r.voiceId : '/dashboard';
      return ajax ? res.json({ redirect: to }) : res.redirect(to);
    } catch (err) { up.removeFiles(req); next(err); }
  },
);

// Egasi ovozini katalogdan yashiradi yoki qayta faollashtiradi
router.post('/voices/:id/visibility', requireUser, verifyCsrf, (req, res) => {
  const v = get('SELECT * FROM voices WHERE id = ? AND owner_id = ?', Number(req.params.id), req.user.id);
  if (v && (v.status === 'approved' || v.status === 'hidden')) {
    run('UPDATE voices SET status = ? WHERE id = ?', v.status === 'approved' ? 'hidden' : 'approved', v.id);
    res.flash('flash.saved');
  }
  res.redirect('/dashboard');
});

// Egasi AI ni yoqadi/o'chiradi. AI haqiqatda faqat admin tasdiqlagach ishlaydi (ai_approved = 1).
// Rozilik berilmagan ovozda yoqilsa — yozma rozilik (tugma + tasdiq) saqlanadi va adminga so'rov ketadi.
router.post('/voices/:id/ai', requireUser, verifyCsrf, (req, res) => {
  const v = get('SELECT * FROM voices WHERE id = ? AND owner_id = ?', Number(req.params.id), req.user.id);
  if (!v || v.is_minor || v.category === 'legend' || v.status === 'rejected') return res.redirect('/dashboard');
  if (!v.ai_consent) {
    if (req.body.consent !== '1') { res.flash('dash.ai_need_consent', 'err'); return res.redirect('/dashboard#my-voices'); }
    const crypto = require('node:crypto');
    run(`UPDATE voices SET ai_consent = 1, ai_enabled = 1, ai_approved = 0, consent_version = ?, consent_ip_hash = ?, consent_ua = ? WHERE id = ?`,
      'click:consent.text_ai', crypto.createHash('sha256').update('golos-consent:' + String(req.ip || '')).digest('hex').slice(0, 32),
      String(req.get('user-agent') || '').slice(0, 300), v.id);
    require('../telegram').notifyAdmin(`✨ AI ga rozilik berildi (kabinetdan): «${v.title}» — ${req.user.name}\nRozilik yozuvini eshitib tasdiqlang: ${config.PUBLIC_URL || ''}/admin/voices?status=ai`);
    res.flash('dash.ai_requested');
    return res.redirect('/dashboard#my-voices');
  }
  run('UPDATE voices SET ai_enabled = 1 - ai_enabled WHERE id = ?', v.id);
  // Egasi AI'ni o'chirdi — nusxasi xizmatdan ham o'chadi (qayta yoqsa, kerak bo'lganda yangidan yaratiladi)
  if (v.ai_enabled) require('../tts/providers').removeClones(v).catch(() => {});
  if (!v.ai_enabled && v.ai_approved === 0) {
    require('../telegram').notifyAdmin(`✨ AI tasdiq kutmoqda: «${v.title}» — ${req.user.name}\n${config.PUBLIC_URL || ''}/admin/voices?status=ai`);
  }
  res.flash('flash.saved');
  res.redirect('/dashboard#my-voices');
});

/** Buyurtmada sheva tanlangan bo'lsa — maqsad matniga qo'shiladi (diktor ko'radi) */
function dialectPurpose(purpose, dialect, t) {
  const d = require('../dialect').DIALECTS.includes(dialect) ? dialect : null;
  return d ? `🗣 ${t('dialect.' + d)} — ${String(purpose || '')}`.slice(0, 300) : purpose;
}

// Diktor gapira oladigan shevalar
router.post('/voices/:id/dialects', requireUser, verifyCsrf, (req, res) => {
  const v = get('SELECT id FROM voices WHERE id = ? AND owner_id = ?', Number(req.params.id), req.user.id);
  if (v) run('UPDATE voices SET dialects = ? WHERE id = ?', require('../dialect').serialize([].concat(req.body.dialects || [])), v.id);
  res.flash('flash.saved');
  res.redirect('/dashboard#my-voices');
});

// AI ovoz uchun: matnni shu diktor gapiradigan shevaga o'girish (mijoz ko'rib tuzatadi)
router.post('/voices/:id/dialect', requireUser, verifyCsrf, async (req, res) => {
  const dl = require('../dialect');
  const v = get("SELECT id, dialects FROM voices WHERE id = ? AND status = 'approved'", Number(req.params.id));
  const t = res.locals.t;
  if (!v || !dl.parse(v.dialects).includes(req.body.dialect)) return res.status(400).json({ error: t('dialect.err_bad') });
  try {
    res.json({ text: await dl.convert({ text: req.body.text, dialect: req.body.dialect, userId: req.user.id }) });
  } catch (err) {
    if (!(err instanceof dl.DialectError)) throw err;
    res.status(err.status).json({ error: t({ DAY_LIMIT: 'dialect.err_limit', TEXT_REQUIRED: 'tts.err_text', AI_FAILED: 'dialect.err_ai' }[err.code] || 'dialect.err_bad') });
  }
});

// Egasi ruxsati: kulgili ohang va ovoz effektlari (multfilm, robot...). Standart — yoqilgan
router.post('/voices/:id/fun', requireUser, verifyCsrf, (req, res) => {
  const v = get('SELECT id FROM voices WHERE id = ? AND owner_id = ?', Number(req.params.id), req.user.id);
  if (v) run('UPDATE voices SET ai_fun = 1 - ai_fun WHERE id = ?', v.id);
  res.flash('flash.saved');
  res.redirect('/dashboard#my-voices');
});

// Egasi video uchun tirik yozuv narxini belgilaydi (100 so'z uchun). Bo'sh — standart narx.
router.post('/voices/:id/video-rate', requireUser, verifyCsrf, (req, res) => {
  const v = get('SELECT id FROM voices WHERE id = ? AND owner_id = ?', Number(req.params.id), req.user.id);
  if (v) {
    const raw = String(req.body.rate || '').trim().replace(',', '.');
    const uzs = String(req.body.rate_uzs || '').trim();
    const cents = uzs ? require('../som').toCents(uzs) : raw ? Math.round(Number(raw) * 100) : null;
    if (cents === null || (Number.isFinite(cents) && cents >= 50 && cents <= 5000)) {
      run('UPDATE voices SET video_rate_cents = ? WHERE id = ?', cents, v.id);
      res.flash('flash.saved');
    } else {
      res.flash('video.err_rate', 'err');
    }
  }
  res.redirect('/dashboard');
});

/* ---------- Buyurtmalar ---------- */

router.post('/voices/:id/order', requireUser, verifyCsrf, (req, res, next) => {
  const back = '/voices/' + Number(req.params.id);
  let orderId;
  try {
    orderId = orders.create({
      buyerId: req.user.id, voiceId: req.params.id, hours: req.body.hours, pkg: req.body.package, license: req.body.license,
      purpose: dialectPurpose(req.body.purpose, req.body.dialect, res.locals.t), script: req.body.script, minorOk: req.body.minor_ok === '1',
    });
  } catch (err) {
    if (!(err instanceof orders.OrderError)) throw err;
    if (err.code === 'NOT_FOUND') return next();
    if (err.code === 'OWN_VOICE') return res.redirect(back);
    res.flash({ BAD_INPUT: 'auth.err_required', MINOR_CONFIRM: 'voice.err_minor_confirm', INSUFFICIENT_FUNDS: 'flash.insufficient' }[err.code] || 'flash.order_error', 'err');
    return res.redirect(back);
  }
  res.redirect('/orders/' + orderId + '/done');
});

// Buyurtmadan keyingi sahifa: nima bo'ldi va keyingi qadamlar
router.get('/orders/:id/done', requireUser, (req, res, next) => {
  const o = get(
    `SELECT o.*, v.title AS voice_title, v.gender, v.photo_path, v.is_minor, v.category, v.id AS vid
     FROM orders o JOIN voices v ON v.id = o.voice_id WHERE o.id = ? AND o.buyer_id = ?`,
    Number(req.params.id), req.user.id,
  );
  if (!o) return next();
  const tg = get('SELECT 1 AS x FROM tg_accounts WHERE user_id = ?', req.user.id);
  res.render('order-done', { title: '✓', o, tgLinked: !!tg });
});

function orderError(res, err) {
  if (!(err instanceof orders.OrderError)) throw err;
  res.flash(err.code === 'NO_REVISIONS' ? 'order.no_revisions' : 'flash.order_error', 'err');
  return res.redirect('/dashboard');
}

// Ijrochi natijani topshiradi -> mijoz tekshiradi (pul hali ushlab turiladi)
router.post(
  '/orders/:id/deliver',
  requireUser,
  up.handle([{ name: 'result', maxCount: 1 }]),
  verifyCsrf,
  (req, res) => {
    const file = up.fileOf(req, 'result');
    const o = orders.load(req.params.id);
    if (!o || o.owner_id !== req.user.id || o.status !== 'pending' || !file) {
      up.removeFiles(req);
      res.flash(req.uploadError || 'flash.deliver_file', 'err');
      return res.redirect('/dashboard');
    }
    try {
      orders.deliver(o, up.relPath(file), String(req.body.note || '').trim().slice(0, 1000));
    } catch (err) {
      up.removeFiles(req);
      return orderError(res, err);
    }
    res.flash('flash.order_delivered');
    res.redirect('/dashboard');
  },
);

// Mijoz qabul qiladi -> pul ijrochiga o'tadi, yuklab olish ochiladi
router.post('/orders/:id/accept', requireUser, verifyCsrf, (req, res) => {
  const o = orders.load(req.params.id);
  if (!o || o.buyer_id !== req.user.id) return res.redirect('/dashboard');
  try { orders.complete(o); } catch (err) { return orderError(res, err); }
  res.flash('flash.order_accepted');
  res.redirect('/dashboard');
});

// Mijoz tuzatish so'raydi (bepul, MAX_REVISIONS martagacha)
router.post('/orders/:id/revision', requireUser, verifyCsrf, (req, res) => {
  const o = orders.load(req.params.id);
  const note = String(req.body.note || '').trim().slice(0, 1000);
  if (!o || o.buyer_id !== req.user.id || !note) {
    res.flash('auth.err_required', 'err');
    return res.redirect('/dashboard');
  }
  try { orders.requestRevision(o, note); } catch (err) { return orderError(res, err); }
  res.flash('flash.revision_requested');
  res.redirect('/dashboard');
});

// Mijoz nizo ochadi -> admin hal qiladi
router.post('/orders/:id/dispute', requireUser, verifyCsrf, (req, res) => {
  const o = orders.load(req.params.id);
  const reason = String(req.body.reason || '').trim().slice(0, 2000);
  if (!o || o.buyer_id !== req.user.id || !reason) {
    res.flash('auth.err_required', 'err');
    return res.redirect('/dashboard');
  }
  try { orders.openDispute(o, reason); } catch (err) { return orderError(res, err); }
  require('../telegram').notifyAdmin(`⚖️ Nizo ochildi: buyurtma #${o.id}\nSabab: ${reason}\n${config.PUBLIC_URL || ''}/admin/orders`);
  res.flash('flash.dispute_opened');
  res.redirect('/dashboard');
});

// Bekor qilish: ijrochi istalgan vaqtda rad eta oladi; mijoz faqat muddat o'tgan bo'lsa
router.post('/orders/:id/cancel', requireUser, verifyCsrf, (req, res) => {
  const o = orders.load(req.params.id);
  const allowed = o && o.status === 'pending'
    && (o.owner_id === req.user.id || (o.buyer_id === req.user.id && orders.isOverdue(o)));
  if (!allowed) {
    res.flash('flash.order_error', 'err');
    return res.redirect('/dashboard');
  }
  try { orders.cancel(o, String(req.body.note || '').trim().slice(0, 1000)); } catch (err) { return orderError(res, err); }
  res.flash('flash.order_cancelled');
  res.redirect('/dashboard');
});

/**
 * Natija fayli:
 *  - ijrochi va admin: har doim
 *  - mijoz: qabul qilguncha faqat brauzerda tinglash (?listen=1), yuklab olish faqat 'completed' bo'lganda
 */
router.get('/orders/:id/result', requireUser, async (req, res, next) => {
  const o = orders.load(req.params.id);
  if (!o || !o.result_path) return next();
  const isStaff = o.owner_id === req.user.id || req.user.role === 'admin';
  const isBuyer = o.buyer_id === req.user.id;
  if (!isStaff && !isBuyer) return next();
  const file = up.absPath(o.result_path);
  const name = `golos-order-${o.id}${require('node:path').extname(o.result_path)}`;
  if (isStaff || o.status === 'completed') {
    if (req.query.listen) return res.sendFile(file);
    if (req.query.format === 'phone') {
      try {
        const out = await require('../tts/formats').ensure(file, 'phone');
        if (!out) return next();
        return res.download(out, `golos-order-${o.id}-telefon.wav`);
      } catch (err) { return next(err); }
    }
    return res.download(file, name);
  }
  if (isBuyer && ['delivered', 'disputed'].includes(o.status) && req.query.listen) {
    res.set({ 'Cache-Control': 'no-store', 'Content-Disposition': 'inline' });
    return res.sendFile(file);
  }
  return next();
});

/* ---------- Pul yechib olish ---------- */

router.post('/payouts', requireUser, verifyCsrf, (req, res) => {
  const som = require('../som');
  // So'mda kiritiladi, balansdan kurs bo'yicha yechiladi. Yaxlitlash tufayli 1 sent farq bo'lsa — butun balans olinadi
  let cents = req.body.amount_uzs ? som.toCents(req.body.amount_uzs) : Math.round(Number(String(req.body.amount || '').replace(',', '.')) * 100);
  if (cents > req.user.balance_cents && cents - req.user.balance_cents <= 1) cents = req.user.balance_cents;
  const uzs = som.rate() ? som.value(cents) : null;
  const method = String(req.body.method || '').trim().slice(0, 200);
  if (!Number.isFinite(cents) || cents < config.MIN_PAYOUT_CENTS || !method) {
    res.flash('flash.payout_invalid', 'err');
    return res.redirect('/dashboard');
  }
  try {
    tx(() => {
      const r = run('INSERT INTO payouts (user_id, amount_cents, amount_uzs, method) VALUES (?, ?, ?, ?)', req.user.id, cents, uzs, method);
      changeBalance(req.user.id, -cents, 'payout', `#${r.lastInsertRowid}`);
    });
  } catch (err) {
    if (err.code === 'INSUFFICIENT_FUNDS') {
      res.flash('flash.payout_invalid', 'err');
      return res.redirect('/dashboard');
    }
    throw err;
  }
  const sum = (cents / 100).toFixed(2);
  require('../telegram').notifyAdmin(`💳 Pul yechish so'rovi: ${req.user.name} — ${uzs ? som.group(uzs) + " so'm (" + sum + ' USD)' : sum + ' USD'}\n${config.PUBLIC_URL || ''}/admin/payouts`);
  res.flash('flash.payout_requested');
  res.redirect('/dashboard');
});

module.exports = router;
module.exports.setDisplayName = setDisplayName;
module.exports.createVoice = createVoice;
module.exports.voiceQuota = (id) => voiceQuota(id);
