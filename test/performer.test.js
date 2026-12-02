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

test('familiya oldin yozilgan bo\'lsa ham faqat ism olinadi', () => {
  assert.strictEqual(perf.firstName('Салахов Мухиддин'), 'Мухиддин');
  assert.strictEqual(perf.firstName('Salahova Iroda'), 'Iroda');
  assert.strictEqual(perf.firstName('Салахов Мухиддин Хуснитдинович'), 'Мухиддин');
  assert.strictEqual(perf.firstName('Karimov Aziz Karim o\'g\'li'), 'Aziz');
  assert.strictEqual(perf.firstName('Aliyeva Madina'), 'Madina');
  assert.strictEqual(perf.firstName('Zarina Rahimzoda'), 'Zarina');
  assert.strictEqual(perf.firstName('Muhiddin'), 'Muhiddin');
  assert.strictEqual(perf.firstName('Салахов'), '', 'faqat familiya bo\'lsa ko\'rsatilmaydi');
});

test('ism o\'zgarishlari kuniga bitta xulosaga yig\'iladi', () => {
  const { makeUser } = require('./_setup');
  const a = makeUser('dn1@t.uz'); const b = makeUser('dn2@t.uz');
  perf.logChange(a, null, 'Diktor A'); perf.logChange(a, 'Diktor A', 'Diktor AA'); perf.logChange(b, null, 'B');
  assert.strictEqual(perf.sendDigest({ force: true }), 2, 'bir odamning bir necha o\'zgarishi bitta qator');
  assert.strictEqual(perf.sendDigest({ force: true }), 0, 'yangi o\'zgarish bo\'lmasa xabar yo\'q');
  assert.strictEqual(perf.sendDigest(), 0, 'kuniga bir martadan ko\'p emas');
});

test('«diktor», «radio boshlovchi» — faqat Taniqli ovozlar uchun', () => {
  assert.ok(perf.reservedWord('Ishonchli diktor ovozi'));
  assert.ok(perf.reservedWord('Радио бошловчи овози'));
  assert.ok(perf.reservedWord('Голос радиоведущего'));
  assert.ok(perf.reservedWord('Уверенный дикторский голос'));
  assert.ok(!perf.reservedWord('Taqdimot uchun ishonchli ovoz'));
  assert.ok(!perf.reservedWord('Jarangdor reklama ovozi'));
});
