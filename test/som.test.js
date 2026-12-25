const { makeUser, startApp, makeVoice } = require('./_setup'); // USD_UZS_RATE = 12500
const test = require('node:test');
const assert = require('node:assert');
const som = require('../src/som');

test('narx so\'mda, yaxlitlash va qaytarish', () => {
  assert.equal(som.money(500, 'uz').replace(/\u00a0/g, ' '), "62 500 so'm");
  assert.equal(som.money(500, 'ru').replace(/\u00a0/g, ' '), '62 500 сум');
  assert.equal(som.money(5, 'uz-cyrl').replace(/\u00a0/g, ' '), '630 сўм');
  for (let c = 1; c < 5000; c++) if (som.value(c) >= 1000) assert.equal(som.toCents(som.value(c)), c, 'sent ' + c);
});

test('mijoz sahifalarida dollar yo\'q', async () => {
  makeVoice(makeUser('som@test.uz'), { ai: true });
  const app = await startApp();
  try {
    for (const lang of ['uz', 'uz-cyrl', 'ru']) for (const p of ['/', '/voices', '/voices/1', '/reklama', '/video', '/dub', '/sinov', '/ovoz/reklama', '/rules']) {
      const html = (await (await fetch(`${app.url}${p}?lang=${lang}`)).text()).replace(/<script[\s\S]*?<\/script>/g, '');
      const m = /.{0,60}\$\s?\d.{0,30}/.exec(html);
      assert.equal(m && m[0], null, lang + ' ' + p);
    }
  } finally { app.close(); }
});
