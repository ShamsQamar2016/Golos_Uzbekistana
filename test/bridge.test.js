// Ko'chish: eski server to'xtab, yangisi yoqilguncha Payme to'lovi yo'qolmasligi va ikki marta tushmasligi
const { makeUser, balance, startApp } = require('./_setup');
process.env.TELEGRAM_BOT_TOKEN = ''; // bot ishga tushmaydi
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const bridge = require('../src/bridge');

const listen = (srv) => new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(srv.address().port)));
const AUTH = 'Basic ' + Buffer.from('Paycom:test-payme-key').toString('base64');
const rpc = (url, method, params) => fetch(url + '/pay/payme', {
  method: 'POST', headers: { 'content-type': 'application/json', Authorization: AUTH }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
});
let app;
test.before(async () => { app = await startApp(); });
test.after(() => app.close());

test('Create eskisida, Perform ko\'chish paytida: 503, keyin ko\'prik orqali bir marta tushadi', async () => {
  const pay = require('../src/payments');
  const uid = makeUser('kochish@t.uz');
  const id = pay.createTopup(uid, 'payme', 100000);
  const amount = 100000 * 100;
  assert.ok((await (await rpc(app.url, 'CreateTransaction', { id: 'k-1', time: Date.now(), amount, account: { order_id: String(id) } })).json()).result);

  const dead = http.createServer(); const deadPort = await listen(dead); await new Promise((r) => dead.close(r));
  const b1 = bridge.create(`http://127.0.0.1:${deadPort}`, 's'); const u1 = `http://127.0.0.1:${await listen(b1)}`;
  const down = await rpc(u1, 'PerformTransaction', { id: 'k-1' });
  assert.strictEqual(down.status, 503);
  assert.strictEqual(balance(uid), 0);
  const hz = await fetch(u1 + '/healthz');
  assert.strictEqual(hz.status, 200); assert.strictEqual(hz.headers.get('x-bridge'), '1');
  const html = await fetch(u1 + '/', { headers: { accept: 'text/html' } });
  assert.strictEqual(html.status, 503); assert.match(await html.text(), /yangi serverga/);
  b1.close();

  const b2 = bridge.create(app.url, 's'); const u2 = `http://127.0.0.1:${await listen(b2)}`;
  for (let i = 0; i < 2; i++) assert.strictEqual((await (await rpc(u2, 'PerformTransaction', { id: 'k-1' })).json()).result.state, 2);
  assert.strictEqual(balance(uid), 800);
  b2.close();
});

test('Ko\'prik: fayl va cookie o\'zgarmay o\'tadi, begona x-relay va bo\'sh 502 to\'g\'ri ishlaydi', async () => {
  let seen; const chunks = [];
  const up = http.createServer((req, res) => {
    if (req.url === '/caddy') { res.writeHead(502, { 'content-length': '0' }).end(); return; }
    seen = req.headers; req.on('data', (c) => chunks.push(c));
    req.on('end', () => res.writeHead(302, { location: '/x', 'set-cookie': ['a=1', 'b=2'] }).end());
  });
  const b = bridge.create(`http://127.0.0.1:${await listen(up)}`, 'sir'); const u = `http://127.0.0.1:${await listen(b)}`;
  const body = Buffer.alloc(5 * 1048576, 7);
  const r = await fetch(u + '/yukla?x=1', { method: 'POST', body, redirect: 'manual', headers: { 'x-relay-key': 'soxta', 'x-relay-ip': '9.9.9.9', 'x-forwarded-for': '1.1.1.1, 5.6.7.8', cookie: 'gu=1' } });
  assert.strictEqual(r.status, 302); assert.deepStrictEqual(r.headers.getSetCookie(), ['a=1', 'b=2']);
  assert.ok(Buffer.concat(chunks).equals(body));
  assert.strictEqual(seen['x-relay-ip'], '5.6.7.8'); assert.strictEqual(seen['x-relay-key'], bridge.relayKey('sir')); assert.strictEqual(seen.cookie, 'gu=1');
  assert.strictEqual((await fetch(u + '/caddy')).status, 503);
  b.close(); up.close();
});

test('Yangi server IP\'ga faqat to\'g\'ri kalit bilan ishonadi', () => {
  process.env.TELEGRAM_BOT_TOKEN = 'token';
  const run = (h) => { const req = { headers: { 'x-forwarded-for': '10.0.0.1', ...h } }; bridge.acceptRelayed(req, null, () => {}); return req.headers['x-forwarded-for']; };
  assert.strictEqual(run({ 'x-relay-key': bridge.relayKey('token'), 'x-relay-ip': '5.6.7.8' }), '5.6.7.8');
  assert.strictEqual(run({ 'x-relay-key': bridge.relayKey('boshqa'), 'x-relay-ip': '5.6.7.8' }), '10.0.0.1');
  assert.strictEqual(run({ 'x-relay-ip': '5.6.7.8' }), '10.0.0.1');
  process.env.TELEGRAM_BOT_TOKEN = '';
});
