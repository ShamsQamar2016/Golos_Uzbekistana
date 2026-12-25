// AI qo'ng'iroq markazi: operator yaratish, ko'rsatma, sinov kaliti (OpenAI soxta), chegaralar, arizalar
const { makeUser, makeVoice, balance, startApp } = require('./_setup');
const test = require('node:test');
const assert = require('node:assert');

const { run } = require('../src/db');
const config = require('../src/config');
const cc = require('../src/callcenter');

const fakeOpenAI = (calls) => async (url, opts) => {
  calls.push({ url, body: JSON.parse(opts.body), auth: opts.headers.Authorization });
  return { ok: true, status: 200, json: async () => ({ value: 'ek_test_123', expires_at: 0 }) };
};

test('operator: tozalash, ko\'rsatma va funksiyalar', () => {
  const u = makeUser('cc-a@t.uz');
  assert.throws(() => cc.create(u, { name: '  ' }), /NAME_REQUIRED/);
  const id = cc.create(u, { name: 'Sog\'lom bola', goal: 'booking', fields: '1. Bola ismi\n- Yoshi\n\nQulay vaqt', business: 'Ish vaqti: 9–18', voice: 'hacker', language: 'xx' });
  const a = cc.load(id, u);
  assert.strictEqual(a.voice, 'marin');
  assert.strictEqual(a.language, 'uz');
  assert.deepStrictEqual(cc.parseFields(a.fields), ['Bola ismi', 'Yoshi', 'Qulay vaqt']);
  assert.strictEqual(cc.load(id, makeUser('cc-b@t.uz')), null); // boshqa foydalanuvchiga ko'rinmaydi
  const ins = cc.instructions(a);
  assert.ok(ins.includes('Ish vaqti: 9–18') && ins.includes('2. Yoshi') && ins.includes('save_lead'));
  const tl = cc.tools(a);
  assert.deepStrictEqual(Object.keys(tl[0].parameters.properties), ['f1', 'f2', 'f3', 'notes']);
  // Maydonlar bo'sh bo'lsa — maqsadning standart maydonlari
  const b = cc.load(cc.create(u, { name: 'Kafe', goal: 'order' }), u);
  assert.strictEqual(b.fields, cc.DEFAULT_FIELDS.order.join('\n'));
});

test('sinov: kalit, kunlik chegara, o\'chirish va arizalar', async () => {
  const u = makeUser('cc-c@t.uz');
  const a = cc.load(cc.create(u, { name: 'Salon', fields: 'Ism\nTelefon' }), u);
  delete process.env.OPENAI_API_KEY;
  await assert.rejects(() => cc.startTest(a, u, { fetchImpl: fakeOpenAI([]) }), /NOT_CONFIGURED/);

  process.env.OPENAI_API_KEY = 'sk-test';
  const calls = [];
  const s = await cc.startTest(a, u, { fetchImpl: fakeOpenAI(calls) });
  assert.strictEqual(s.key, 'ek_test_123');
  assert.strictEqual(calls[0].url, 'https://api.openai.com/v1/realtime/client_secrets');
  assert.strictEqual(calls[0].auth, 'Bearer sk-test');
  assert.strictEqual(calls[0].body.session.audio.output.voice, 'marin');
  assert.ok(calls[0].body.session.instructions.includes('Salon'));
  assert.ok(!JSON.stringify(s).includes('sk-test')); // asosiy kalit brauzerga chiqmaydi

  // Ariza: saqlash va o'zgartirish
  const l1 = cc.saveLead(a, u, { testId: s.test_id, args: { f1: 'Dilnoza', f2: '+998 90 123 45 67', notes: 'kechqurun' } });
  const l2 = cc.saveLead(a, u, { testId: s.test_id, leadId: l1, args: { f1: 'Dilnoza', f2: '+998 90 765 43 21' } });
  assert.strictEqual(l1, l2);
  const ls = cc.leads(a.id);
  assert.strictEqual(ls.length, 1);
  assert.deepStrictEqual(ls[0].data, [{ label: 'Ism', value: 'Dilnoza' }, { label: 'Telefon', value: '+998 90 765 43 21' }]);
  // Boshqa foydalanuvchi sinovi bilan saqlab bo'lmaydi
  assert.throws(() => cc.saveLead(a, makeUser('cc-d@t.uz'), { testId: s.test_id, args: {} }), /BAD_TEST/);

  // Kunlik chegara
  for (let i = 1; i < config.CALL_TESTS_PER_DAY; i++) await cc.startTest(a, u, { fetchImpl: fakeOpenAI([]) });
  await assert.rejects(() => cc.startTest(a, u, { fetchImpl: fakeOpenAI([]) }), /DAY_LIMIT/);
  assert.strictEqual(cc.testsLeft(u), 0);

  // Admin o'chirsa
  run("INSERT INTO settings (key, value) VALUES ('callcenter_off', '1') ON CONFLICT(key) DO UPDATE SET value = excluded.value");
  await assert.rejects(() => cc.startTest(a, makeUser('cc-e@t.uz'), { fetchImpl: fakeOpenAI([]) }), /DISABLED/);
  run("DELETE FROM settings WHERE key = 'callcenter_off'");

  // OpenAI xatosi
  const bad = async () => ({ ok: false, status: 401, json: async () => ({ error: { message: 'bad key' } }) });
  await assert.rejects(() => cc.startTest(a, makeUser('cc-f@t.uz'), { fetchImpl: bad }), /AI_FAILED/);
  delete process.env.OPENAI_API_KEY;
});

test('uslub, sheva, sayt ovozi: ko\'rsatma va matn rejimi', async () => {
  const u = makeUser('cc-s@t.uz');
  const owner = makeUser('cc-so@t.uz');
  const v = makeVoice(owner, { ai: true });
  run("UPDATE voices SET dialects = 'toshkent' WHERE id = ?", v);
  assert.strictEqual(cc.siteVoices()[0].id, v);
  const a = cc.load(cc.create(u, { name: 'Salon', voice: 'site:' + v, style: 'adaptive', dialect: 'toshkent', free_talk: '1' }), u);
  assert.strictEqual(a.site_voice_id, v);
  const ins = cc.instructions(a);
  assert.ok(ins.includes('qivossiz') && ins.includes('hazil') && ins.includes('LOTIN') && ins.includes('erkin'));
  const formal = cc.instructions({ ...a, style: 'formal', dialect: 'adabiy', free_talk: 0, site_voice_id: null });
  assert.ok(formal.includes('Hazil qilmang') && !formal.includes('qivossiz') && !formal.includes('LOTIN'));
  // Noma'lum sayt ovozi — OpenAI ovoziga qaytadi
  assert.strictEqual(cc.load(cc.create(u, { name: 'X', voice: 'site:99999' }), u).site_voice_id, null);

  process.env.OPENAI_API_KEY = 'sk-test';
  const calls = [];
  const s = await cc.startTest(a, u, { fetchImpl: fakeOpenAI(calls) });
  assert.strictEqual(s.mode, 'text');
  assert.deepStrictEqual(calls[0].body.session.output_modalities, ['text']);
  assert.strictEqual(calls[0].body.session.audio.output, undefined);
  // Diktor ovozida o'qish (demo)
  const out = await cc.speak(s.test_id, u, 'Assalomu alaykum, nima gap?');
  assert.ok(out.buffer.length > 100);
  await assert.rejects(() => cc.speak(s.test_id, makeUser('cc-sx@t.uz'), 'salom'), /BAD_TEST/);
  // Vaqt tugasa — o'qimaydi
  run("UPDATE talk_sessions SET paid_until = '2000-01-01T00:00:00.000Z' WHERE id = ?", s.test_id);
  await assert.rejects(() => cc.speak(s.test_id, u, 'salom'), /TIME_UP/);
  delete process.env.OPENAI_API_KEY;
});

test('AI o\'rtoq: bepul daqiqa, daqiqabay to\'lov, egasiga ulush, pul yetmasa', async () => {
  const owner = makeUser('fr-o@t.uz');
  const v = makeVoice(owner, { ai: true });
  const u = makeUser('fr-u@t.uz', { balance: 50 });
  process.env.OPENAI_API_KEY = 'sk-test';
  const calls = [];
  const s1 = await cc.startFriend(u, { voiceId: v, name: 'Jasur<script>' }, { fetchImpl: fakeOpenAI(calls) });
  assert.strictEqual(s1.paid, false); // kunning birinchi daqiqasi bepul
  assert.strictEqual(s1.name, 'Jasurscript');
  assert.ok(calls[0].body.session.instructions.includes('Jasurscript') && calls[0].body.session.instructions.includes('qivossiz'));
  assert.strictEqual(balance(u), 50);
  // Keyingi daqiqa — balansdan, egasiga ulush
  cc.chargeMinute(s1.test_id, u);
  assert.strictEqual(balance(u), 50 - config.TALK_PRICE_PER_MIN);
  assert.strictEqual(balance(owner), Math.floor(config.TALK_PRICE_PER_MIN * config.TALK_OWNER_PERCENT / 100));
  // Ikkinchi suhbat — bepul daqiqa yo'q, birinchi daqiqa darhol yechiladi
  const s2 = await cc.startFriend(u, { voiceId: v }, { fetchImpl: fakeOpenAI([]) });
  assert.strictEqual(s2.paid, true);
  assert.strictEqual(balance(u), 50 - 2 * config.TALK_PRICE_PER_MIN);
  // Pul yetmasa
  run('UPDATE users SET balance_cents = 5 WHERE id = ?', u);
  assert.throws(() => cc.chargeMinute(s2.test_id, u), /INSUFFICIENT_FUNDS/);
  await assert.rejects(() => cc.startFriend(u, { voiceId: v }, { fetchImpl: fakeOpenAI([]) }), /INSUFFICIENT_FUNDS/);
  assert.strictEqual(balance(u), 5);
  // OpenAI xato bersa — pul qaytadi
  run('UPDATE users SET balance_cents = 100 WHERE id = ?', u);
  const bad = async () => ({ ok: false, status: 500, json: async () => ({}) });
  await assert.rejects(() => cc.startFriend(u, { voiceId: v }, { fetchImpl: bad }), /AI_FAILED/);
  assert.strictEqual(balance(u), 100);
  // Ovozlashtirish hajmi: to'langan daqiqalarga qarab
  const s = cc.sessionFor(s2.test_id, u);
  run('UPDATE talk_sessions SET chars = ? WHERE id = ?', s.minutes * config.TALK_CHARS_PER_MIN, s.id);
  await assert.rejects(() => cc.speak(s.id, u, 'Yana bir gap'), /TOO_LONG/);
  await assert.rejects(() => cc.startFriend(u, { voiceId: 99999 }, { fetchImpl: fakeOpenAI([]) }), /VOICE_NOT_AVAILABLE/);
  delete process.env.OPENAI_API_KEY;
});

test('sahifalar: mehmonga ochiq, boshqaning operatori yopiq', async () => {
  const app = await startApp();
  const feats = require('../src/features');
  try {
    // Kalit yo'q — «tayyorlanmoqda» sahifasi, bepul sinov va'da qilinmaydi
    feats.reset();
    assert.ok(!(await (await fetch(app.url + '/qongiroq-markazi')).text()).includes('/login?next=/qongiroq-markazi'));
    process.env.OPENAI_API_KEY = 'test'; feats.reset();
    const r = await fetch(app.url + '/qongiroq-markazi');
    assert.strictEqual(r.status, 200);
    assert.ok((await r.text()).includes('/login?next=/qongiroq-markazi'));
    const r2 = await fetch(app.url + '/qongiroq-markazi/1', { redirect: 'manual' });
    assert.strictEqual(r2.status, 302); // kirish talab qilinadi
    const r3 = await fetch(app.url + '/ai-ortoq');
    assert.strictEqual(r3.status, 200);
    const r4 = await fetch(app.url + '/suhbat/1/speak', { method: 'POST', redirect: 'manual' });
    assert.strictEqual(r4.status, 302);
  } finally { delete process.env.OPENAI_API_KEY; feats.reset(); app.close(); }
});
