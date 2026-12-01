// Kirish, urinishlar chegarasi, parolni o'zgartirish, admin 2FA talabi (mobil API orqali)
const { makeUser, startApp } = require('./_setup');
const test = require('node:test');
const assert = require('node:assert');

let app;
test.before(async () => { app = await startApp(); });
test.after(() => app.close());

const post = (path, body, token) => fetch(app.url + '/api/m/v1' + path, {
  method: 'POST',
  headers: { 'content-type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
  body: JSON.stringify(body),
});

test('to\'g\'ri parol bilan kirish, noto\'g\'ri bilan — 401', async () => {
  makeUser('a@t.uz');
  assert.strictEqual((await post('/auth/login', { email: 'a@t.uz', password: 'Shoshilinch1' })).status, 200);
  assert.strictEqual((await post('/auth/login', { email: 'a@t.uz', password: 'xato' })).status, 401);
});

test('ko\'p noto\'g\'ri urinishdan keyin 429, to\'g\'ri parol ham vaqtincha o\'tmaydi', async () => {
  makeUser('b@t.uz');
  let s;
  for (let i = 0; i < 9; i++) s = (await post('/auth/login', { email: 'b@t.uz', password: 'xato' + i })).status;
  assert.strictEqual(s, 429);
  assert.strictEqual((await post('/auth/login', { email: 'b@t.uz', password: 'Shoshilinch1' })).status, 429);
});

test('parolni o\'zgartirish: joriy parol tekshiriladi, boshqa seanslar yopiladi', async () => {
  makeUser('c@t.uz');
  const t1 = (await (await post('/auth/login', { email: 'c@t.uz', password: 'Shoshilinch1' })).json()).token;
  const t2 = (await (await post('/auth/login', { email: 'c@t.uz', password: 'Shoshilinch1' })).json()).token;
  assert.strictEqual((await post('/me/password', { current: 'xato', password: 'YangiParol1' }, t1)).status, 400);
  assert.strictEqual((await post('/me/password', { current: 'Shoshilinch1', password: 'YangiParol1' }, t1)).status, 200);
  const me = (t) => fetch(app.url + '/api/m/v1/me', { headers: { Authorization: 'Bearer ' + t } }).then((r) => r.status);
  assert.strictEqual(await me(t1), 200, 'joriy seans qoladi');
  assert.strictEqual(await me(t2), 401, 'boshqa qurilma chiqariladi');
  assert.strictEqual((await post('/auth/login', { email: 'c@t.uz', password: 'YangiParol1' })).status, 200);
});

test('ro\'yxatdan o\'tish: bitta IP dan soatiga 5 tadan ko\'p emas', async () => {
  let last;
  for (let i = 0; i < 6; i++) last = (await post('/auth/register', { name: 'R' + i, email: `r${i}@t.uz`, password: 'Shoshilinch1', agree: true })).status;
  assert.strictEqual(last, 429);
});

test('production\'da Host sarlavhasiga ishonilmaydi', () => {
  const config = require('../src/config');
  const prev = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  const url = config.siteUrl({ protocol: 'http', get: () => 'evil.example' });
  process.env.NODE_ENV = prev;
  assert.strictEqual(url, 'https://sonomedia.uz');
});
