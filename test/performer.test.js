// Diktor nomi: familiya ko'rinmaydi, bola ovozida ism yo'q, sahna nomi tekshiriladi
require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const perf = require('../src/performer');

test('sahna nomi bo\'lmasa faqat ism, bo\'lsa — sahna nomi', () => {
  assert.strictEqual(perf.label({ owner_name: 'Alisher Karimov' }), 'Alisher');
  assert.strictEqual(perf.label({ owner_name: 'Alisher Karimov', owner_display: 'Diktor Alisher' }), 'Diktor Alisher');
});

test('bola ovozida ism ko\'rsatilmaydi, afsonaviyda — marhum diktor ismi', () => {
  assert.strictEqual(perf.label({ owner_name: 'Ota Ona', is_minor: 1 }), '');
  assert.strictEqual(perf.label({ owner_name: 'Merosxo\'r', category: 'legend', legend_name: 'Usta Diktor' }), 'Usta Diktor');
});

test('sahna nomi tekshiruvi', () => {
  assert.deepStrictEqual(perf.clean('  Aziz   Karimov '), { value: 'Aziz Karimov' });
  assert.deepStrictEqual(perf.clean(''), { value: null });
  assert.ok(perf.clean('<b>x</b>').error);
  assert.ok(perf.clean('A').error);
  assert.deepStrictEqual(perf.clean("O'tkir Sa'dullayev"), { value: "O'tkir Sa'dullayev" });
});
