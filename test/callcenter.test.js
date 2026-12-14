// AI qo'ng'iroq markazi: operator yaratish, ko'rsatma, sinov kaliti (OpenAI soxta), chegaralar, arizalar
const { makeUser, startApp } = require('./_setup');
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

test('sahifalar: mehmonga ochiq, boshqaning operatori yopiq', async () => {
  const app = await startApp();
  try {
    const r = await fetch(app.url + '/qongiroq-markazi');
    assert.strictEqual(r.status, 200);
    assert.ok((await r.text()).includes('/login?next=/qongiroq-markazi'));
    const r2 = await fetch(app.url + '/qongiroq-markazi/1', { redirect: 'manual' });
    assert.strictEqual(r2.status, 302); // kirish talab qilinadi
  } finally { app.close(); }
});
