// Buyurtma va escrow: pul to'g'ri ushlanadi, taqsimlanadi va ikki marta o'tmaydi
const { makeUser, makeVoice, balance } = require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const orders = require('../src/orders');
const config = require('../src/config');

const buyer = makeUser('buyer@t.uz', { balance: 10000 });
const owner = makeUser('owner@t.uz');
const voice = makeVoice(owner, { price: 1000 });

function newOrder() {
  const id = orders.create({ buyerId: buyer, voiceId: voice, hours: 1, pkg: 'hourly', purpose: 'Test', script: 'Matn' });
  return orders.load(id);
}

test('buyurtma: pul mijozdan yechiladi va qabul qilingach egasiga ulush o\'tadi', () => {
  const b0 = balance(buyer); const o0 = balance(owner);
  const o = newOrder();
  assert.strictEqual(balance(buyer), b0 - o.price_cents, 'mijoz balansidan narx yechildi');
  assert.strictEqual(o.owner_share_cents, Math.floor((o.price_cents * config.OWNER_SHARE_PERCENT) / 100));
  orders.deliver(o, 'results/x.mp3', null);
  orders.complete(orders.load(o.id));
  assert.strictEqual(balance(owner), o0 + o.owner_share_cents, 'egasiga ulush tushdi');
  // Ikkinchi marta qabul qilish — xato, pul ikki marta o'tmaydi
  assert.throws(() => orders.complete(orders.load(o.id)));
  assert.strictEqual(balance(owner), o0 + o.owner_share_cents);
});

test('bekor qilish: pul to\'liq qaytadi, ikkinchi marta qaytmaydi', () => {
  const b0 = balance(buyer);
  const o = newOrder();
  orders.cancel(o, 'test');
  assert.strictEqual(balance(buyer), b0);
  assert.throws(() => orders.cancel(orders.load(o.id), 'yana'));
  assert.strictEqual(balance(buyer), b0);
});

test('nizo: qisman qaytarish formulasi (qolgan summaning 70%i egasiga)', () => {
  const b0 = balance(buyer); const o0 = balance(owner);
  const o = newOrder();
  orders.deliver(o, 'results/x.mp3', null);
  orders.openDispute(orders.load(o.id), 'yoqmadi');
  orders.resolveDispute(orders.load(o.id), 40, 'qaror');
  const refund = Math.round(o.price_cents * 0.4);
  const ownerShare = Math.floor(((o.price_cents - refund) * config.OWNER_SHARE_PERCENT) / 100);
  assert.strictEqual(balance(buyer), b0 - o.price_cents + refund, 'mijozga 40% qaytdi');
  assert.strictEqual(balance(owner), o0 + ownerShare, 'egasiga qolganining 70%i');
  const f = orders.load(o.id);
  assert.strictEqual(f.refund_cents + f.owner_share_cents + f.platform_cents, o.price_cents, 'hamma pul hisobda');
  assert.throws(() => orders.resolveDispute(orders.load(o.id), 100, 'yana'), 'nizo ikki marta hal qilinmaydi');
});

test('balans yetmasa buyurtma berilmaydi', () => {
  const poor = makeUser('poor@t.uz', { balance: 100 });
  assert.throws(() => orders.create({ buyerId: poor, voiceId: voice, hours: 1, pkg: 'hourly', purpose: 'x', script: 'x' }), /INSUFFICIENT|funds/i);
  assert.strictEqual(balance(poor), 100);
});

test('o\'z ovoziga buyurtma berib bo\'lmaydi', () => {
  makeUser('x@t.uz');
  assert.throws(() => orders.create({ buyerId: owner, voiceId: voice, hours: 1, pkg: 'hourly', purpose: 'x', script: 'x' }));
});
