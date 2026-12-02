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
