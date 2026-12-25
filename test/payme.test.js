// Payme Merchant API: avtorizatsiya, summa tekshiruvi, balansga bir marta tushishi
const { makeUser, balance, startApp } = require('./_setup');
const test = require('node:test');
const assert = require('node:assert');

let app;
test.before(async () => { app = await startApp(); });
test.after(() => app.close());

const AUTH = 'Basic ' + Buffer.from('Paycom:test-payme-key').toString('base64');
let rpcId = 1;
const rpc = async (method, params, auth = AUTH) => (await fetch(app.url + '/pay/payme', {
  method: 'POST', headers: { 'content-type': 'application/json', Authorization: auth },
  body: JSON.stringify({ jsonrpc: '2.0', id: rpcId++, method, params }),
})).json();

test('kalitsiz so\'rov rad etiladi (-32504)', async () => {
  const r = await rpc('CheckPerformTransaction', { amount: 100, account: { order_id: '1' } }, 'Basic ' + Buffer.from('Paycom:xato').toString('base64'));
  assert.strictEqual(r.error.code, -32504);
});

test('to\'lov: summa mos kelmasa -31001; to\'g\'ri bo\'lsa balansga BIR marta tushadi', async () => {
  const pay = require('../src/payments');
  const uid = makeUser('pay@t.uz');
  const topupId = pay.createTopup(uid, 'payme', 100000);
  const amount = 100000 * 100;
  assert.strictEqual((await rpc('CheckPerformTransaction', { amount: amount + 100, account: { order_id: String(topupId) } })).error.code, -31001);
  assert.strictEqual((await rpc('CheckPerformTransaction', { amount, account: { order_id: String(topupId) } })).result.allow, true);
  const created = await rpc('CreateTransaction', { id: 'tx-1', time: Date.now(), amount, account: { order_id: String(topupId) } });
  assert.ok(created.result, JSON.stringify(created));
  const b0 = balance(uid);
  const p1 = await rpc('PerformTransaction', { id: 'tx-1' });
  assert.strictEqual(p1.result.state, 2);
  const credited = balance(uid) - b0;
  assert.ok(credited > 0, 'balans to\'ldi');
  const p2 = await rpc('PerformTransaction', { id: 'tx-1' });
  assert.strictEqual(p2.result.state, 2);
  assert.strictEqual(balance(uid) - b0, credited, 'takroriy PerformTransaction pulni ikki marta qo\'shmaydi');
  assert.strictEqual(credited, Math.floor((100000 / 12500) * 100), 'kurs bo\'yicha to\'g\'ri summa ($8)');
});

test('ChangePassword: yangi kalit qabul qilinadi, eskisi rad etiladi', async () => {
  assert.strictEqual((await rpc('ChangePassword', { password: 'yangi-kalit-12345' }, 'Basic ' + Buffer.from('Paycom:xato').toString('base64'))).error.code, -32504);
  assert.deepStrictEqual((await rpc('ChangePassword', { password: 'yangi-kalit-12345' })).result, { success: true });
  const NEW = 'Basic ' + Buffer.from('Paycom:yangi-kalit-12345').toString('base64');
  assert.strictEqual((await rpc('CheckTransaction', { id: 'yoq' }, NEW)).error.code, -31003);
  assert.strictEqual((await rpc('CheckTransaction', { id: 'yoq' })).error.code, -32504, 'eski kalit endi ishlamaydi');
  require('../src/db').run("DELETE FROM settings WHERE key = 'payme_key_changed'");
});

test('test rejimi (PAYME_TEST=1): to\'ldirish faqat admin uchun, oddiy foydalanuvchiga pul tushmaydi', async () => {
  const pay = require('../src/payments');
  const { get } = require('../src/db');
  const uid = makeUser('oddiy@t.uz');
  const boss = makeUser('boss@t.uz', { role: 'admin' });
  // Test rejimi yoqilishidan oldin ochilgan ikki so'rov: biri yangi, biri Payme'da boshlangan
  const eski = pay.createTopup(uid, 'payme', 100000);
  const boshlangan = pay.createTopup(uid, 'payme', 100000);
  const amount = 100000 * 100;
  assert.ok((await rpc('CreateTransaction', { id: 'tx-old', time: Date.now(), amount, account: { order_id: String(boshlangan) } })).result);
  process.env.PAYME_TEST = '1';
  try {
    assert.throws(() => pay.createTopup(uid, 'payme', 100000), (e) => e.code === 'PROVIDER_OFF');
    assert.strictEqual(pay.anyEnabled(), false);
    assert.strictEqual(pay.anyEnabled(get('SELECT * FROM users WHERE id = ?', uid)), false);
    assert.strictEqual((await rpc('CheckPerformTransaction', { amount, account: { order_id: String(eski) } })).error.code, -31050);
    assert.strictEqual((await rpc('CreateTransaction', { id: 'tx-new', time: Date.now(), amount, account: { order_id: String(eski) } })).error.code, -31050);
    assert.strictEqual((await rpc('PerformTransaction', { id: 'tx-old' })).error.code, -31008);
    assert.strictEqual(balance(uid), 0);
    // Admin hisobi bilan Payme tekshiruvi to'liq ishlayveradi
    const id = pay.createTopup(boss, 'payme', 100000);
    assert.strictEqual((await rpc('CheckPerformTransaction', { amount, account: { order_id: String(id) } })).result.allow, true);
    assert.ok((await rpc('CreateTransaction', { id: 'tx-boss', time: Date.now(), amount, account: { order_id: String(id) } })).result);
    assert.strictEqual((await rpc('PerformTransaction', { id: 'tx-boss' })).result.state, 2);
    assert.strictEqual((await rpc('CancelTransaction', { id: 'tx-boss', reason: 5 })).result.state, -2);
  } finally { delete process.env.PAYME_TEST; }
});
