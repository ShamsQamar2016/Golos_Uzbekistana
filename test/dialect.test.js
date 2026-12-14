// Shevalar: diktor shevasi, katalog filtri, qidiruvdan aniqlash, shevaga o'girish (demo), kunlik chegara
const { makeUser, makeVoice } = require('./_setup');
const test = require('node:test');
const assert = require('node:assert');

const { run } = require('../src/db');
const dl = require('../src/dialect');

test('shevalar ro\'yxati tozalanadi va saqlanadi', () => {
  assert.deepStrictEqual(dl.parse('xorazm, nomalum ,andijon,adabiy'), ['adabiy', 'andijon', 'xorazm']);
  assert.strictEqual(dl.serialize(['xorazm', 'xorazm', 'bad']), 'xorazm');
  assert.strictEqual(dl.serialize([]), null);
  assert.strictEqual(dl.detect('Xorazmcha gapiradigan diktor'), 'xorazm');
  assert.strictEqual(dl.detect('Андижонча овоз керак'), 'andijon');
  assert.strictEqual(dl.detect('reklama ovozi'), null);
});

test('katalog: sheva bo\'yicha filtr va tasvirdan qidiruv', async () => {
  const { listVoices } = require('../src/routes/public');
  const o = makeUser('dl-o@t.uz');
  const a = makeVoice(o); const b = makeVoice(o);
  run("UPDATE voices SET dialects = 'xorazm,toshkent' WHERE id = ?", a);
  run("UPDATE voices SET dialects = 'andijon' WHERE id = ?", b);
  const x = listVoices({ dialect: 'xorazm' }).map((v) => v.id);
  assert.ok(x.includes(a) && !x.includes(b));
  assert.ok(!listVoices({ dialect: 'toshkent' }).some((v) => v.id === b));
  const r = await require('../src/voice-search').smartSearch((f) => listVoices(f), { q: 'xorazmcha gapiradigan erkak ovozi' }, '1.1.1.1');
  assert.strictEqual(r.ai.dialect, 'xorazm');
  assert.strictEqual(r.voices[0].id, a);
});

test('shevaga o\'girish: demo rejimda matn qaytadi, noto\'g\'ri sheva va kunlik chegara', async () => {
  const u = makeUser('dl-u@t.uz');
  assert.strictEqual(await dl.convert({ text: 'Men boryapman', dialect: 'xorazm', userId: u }), 'Men boryapman');
  await assert.rejects(() => dl.convert({ text: 'x', dialect: 'paris', userId: u }), /BAD_DIALECT/);
  const day = new Date().toISOString().slice(0, 10);
  run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', `dialect_${day}_${u}`, '999');
  await assert.rejects(() => dl.convert({ text: 'Yangi matn', dialect: 'andijon', userId: u }), /DAY_LIMIT/);
});
