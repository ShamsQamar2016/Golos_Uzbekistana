/** AI qo'ng'iroq markazi sahifalari: biznes ma'lumoti -> saytda AI operator bilan sinov -> arizalar */
const express = require('express');
const { all } = require('../db');
const { requireUser, verifyCsrf } = require('../auth');
const config = require('../config');
const cc = require('../callcenter');

const router = express.Router();
const BASE = '/qongiroq-markazi';

const FLASH = { NAME_REQUIRED: 'cc.err_name', TOO_MANY: 'cc.err_many' };
const JSON_ERR = {
  DISABLED: 'cc.err_disabled', DAY_LIMIT: 'cc.err_day', GLOBAL_LIMIT: 'cc.err_global',
  NOT_CONFIGURED: 'cc.err_config', AI_FAILED: 'cc.err_ai', BAD_TEST: 'error.not_found', TOO_MANY: 'cc.err_many',
  VOICE_NOT_AVAILABLE: 'cc.err_voice', INSUFFICIENT_FUNDS: 'cc.err_funds', TIME_UP: 'cc.err_time', TOO_LONG: 'cc.err_long',
  VOICE_FAILED: 'cc.err_voice_failed', TEXT_REQUIRED: 'error.server',
};

function view(res, name, extra) {
  res.render(name, {
    title: res.locals.t('cc.title'),
    goals: cc.GOALS, voices: cc.VOICES, siteVoices: cc.siteVoices(), styles: cc.STYLES, dialects: cc.TALK_DIALECTS, defaults: cc.defaultFields(res.locals.locale),
    perDay: config.CALL_TESTS_PER_DAY, seconds: config.CALL_TEST_SECONDS, enabled: cc.enabled(),
    ...extra,
  });
}

/** Kalit qo'yilmagan bo'lsa — ishlamaydigan «bepul sinov» o'rniga «tayyorlanmoqda» */
const soon = (key) => (req, res, next) => {
  if (require('../features').features().calls || (req.user && req.user.role === 'admin')) return next();
  res.render('error', { title: res.locals.t(key), message: res.locals.t('soon.text'), noindex: true });
};

router.get(BASE, soon('cc.title'), (req, res) => {
  view(res, 'callcenter-home', {
    agents: req.user ? all(`SELECT a.id, a.name, a.goal, a.language, a.created_at,
      (SELECT COUNT(*) FROM call_leads l WHERE l.agent_id = a.id) AS leads
      FROM call_agents a WHERE a.user_id = ? ORDER BY a.id DESC`, req.user.id) : [],
  });
});

router.post(BASE + '/new', requireUser, verifyCsrf, (req, res) => {
  try {
    const id = cc.create(req.user.id, req.body, res.locals.locale);
    res.redirect(`${BASE}/${id}#test`);
  } catch (err) {
    if (!(err instanceof cc.CallError)) throw err;
    res.flash(FLASH[err.code] || 'error.server', 'err');
    res.redirect(BASE + '#new');
  }
});

function loadAgent(req, res, next) {
  if (!/^\d+$/.test(req.params.id)) return next('route');
  const a = cc.load(req.params.id, req.user.id);
  if (!a) return next('route');
  req.agent = a;
  next();
}

router.get(BASE + '/:id', requireUser, loadAgent, (req, res) => {
  view(res, 'callcenter-agent', {
    agent: req.agent, leads: cc.leads(req.agent.id), left: cc.testsLeft(req.user.id),
    title: req.agent.name + ' — ' + res.locals.t('cc.title'),
  });
});

router.post(BASE + '/:id', requireUser, loadAgent, verifyCsrf, (req, res) => {
  try {
    cc.update(req.agent, req.body, res.locals.locale);
    res.flash('flash.saved');
  } catch (err) {
    if (!(err instanceof cc.CallError)) throw err;
    res.flash(FLASH[err.code] || 'error.server', 'err');
  }
  res.redirect(`${BASE}/${req.agent.id}#settings`);
});

router.post(BASE + '/:id/delete', requireUser, loadAgent, verifyCsrf, (req, res) => {
  require('../db').run('DELETE FROM call_agents WHERE id = ?', req.agent.id);
  res.flash('flash.saved');
  res.redirect(BASE);
});

function jsonFail(res, err) {
  if (!(err instanceof cc.CallError)) throw err;
  res.status(err.status || 400).json({ error: err.code, message: res.locals.t(JSON_ERR[err.code] || 'error.server', { n: config.CALL_TESTS_PER_DAY }) });
}

// Sinov suhbati uchun qisqa muddatli kalit (60 soniya ichida ulanish kerak)
router.post(BASE + '/:id/session', requireUser, loadAgent, verifyCsrf, async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json(await cc.startTest(req.agent, req.user.id));
  } catch (err) { jsonFail(res, err); }
});

// AI save_lead chaqirganda
router.post(BASE + '/:id/lead', requireUser, loadAgent, verifyCsrf, (req, res) => {
  let args = {};
  try { args = JSON.parse(String(req.body.args || '{}')); } catch { args = {}; }
  try {
    const id = cc.saveLead(req.agent, req.user.id, { testId: req.body.test_id, leadId: req.body.lead_id, args });
    res.json({ ok: true, lead_id: id, lead: cc.leads(req.agent.id, 50).find((l) => l.id === id) });
  } catch (err) { jsonFail(res, err); }
});

/* ---------- Jonli suhbat: sayt diktori ovozi ---------- */

// AI yozgan gap -> diktor ovozi (vaqt va hajm serverda tekshiriladi)
router.post('/suhbat/:sid/speak', requireUser, verifyCsrf, async (req, res) => {
  try {
    const out = await cc.speak(req.params.sid, req.user.id, req.body.text);
    res.set({ 'Content-Type': out.mime || 'audio/mpeg', 'Cache-Control': 'no-store' });
    res.send(out.buffer);
  } catch (err) { jsonFail(res, err); }
});

// AI o'rtoq: keyingi daqiqa uchun to'lov
router.post('/suhbat/:sid/minute', requireUser, verifyCsrf, (req, res) => {
  try {
    const s = cc.chargeMinute(req.params.sid, req.user.id);
    const bal = require('../db').get('SELECT balance_cents FROM users WHERE id = ?', req.user.id).balance_cents;
    res.json({ ok: true, paid_until: s.paid_until, minutes: s.minutes, balance: res.locals.money(bal) });
  } catch (err) { jsonFail(res, err); }
});

/* ---------- AI o'rtoq ---------- */

router.get('/ai-ortoq', soon('fr.title'), (req, res) => {
  res.render('friend', {
    title: res.locals.t('fr.title'),
    siteVoices: cc.siteVoices(), enabled: cc.enabled(),
    price: config.TALK_PRICE_PER_MIN, maxMin: config.TALK_MAX_MIN,
    freeLeft: req.user ? cc.freeMinuteLeft(req.user.id) : true,
  });
});

router.post('/ai-ortoq/session', requireUser, verifyCsrf, async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json(await cc.startFriend(req.user.id, { voiceId: req.body.voice_id, name: req.body.name }));
  } catch (err) { jsonFail(res, err); }
});

module.exports = router;
