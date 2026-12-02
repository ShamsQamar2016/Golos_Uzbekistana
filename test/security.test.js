// Fayl imzosi, hujjat shifri, zaxira shifri, video pul qaytarish idempotentligi
const { dir, makeUser, balance } = require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

test('fayl imzosi: soxta rasm/audio rad etiladi, haqiqiysi o\'tadi', () => {
  const { bufferIs } = require('../src/file-sniff');
  const html = Buffer.from('<html><script>alert(1)</script></html>');
  assert.strictEqual(bufferIs(html, 'image'), false);
  assert.strictEqual(bufferIs(html, 'audio'), false);
  assert.strictEqual(bufferIs(Buffer.from('89504e470d0a1a0a0000', 'hex'), 'image'), true);
  assert.strictEqual(bufferIs(Buffer.from('ID3\x04\x00\x00'), 'audio'), true);
  assert.strictEqual(bufferIs(Buffer.from('%PDF-1.7'), 'doc'), true);
});

test('maxfiy hujjat: diskda shifrlangan, admin uchun asl holida ochiladi', () => {
  const sd = require('../src/secure-docs');
  const f = path.join(dir, 'passport.jpg');
  const orig = Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.from('maxfiy ma\'lumot')]);
  fs.writeFileSync(f, orig);
  assert.strictEqual(sd.encryptFile(f), true);
  assert.ok(!fs.readFileSync(f).includes(Buffer.from('maxfiy')), 'diskda ochiq matn yo\'q');
  assert.deepStrictEqual(sd.readFile(f), orig);
  assert.strictEqual(sd.encryptFile(f), false, 'ikki marta shifrlanmaydi');
});

test('tashqi zaxira: parol bilan ochiladi, noto\'g\'ri parol bilan ochilmaydi', () => {
  const off = require('../src/offsite-backup');
  const enc = off.encrypt(Buffer.from('baza'), 'parol-123');
  assert.strictEqual(off.decrypt(enc, 'parol-123').toString(), 'baza');
  assert.throws(() => off.decrypt(enc, 'xato'));
});

test('video xatosida pul bir marta qaytadi', () => {
  const { run, get } = require('../src/db');
  const uid = makeUser('vid@t.uz', { balance: 0 });
  const id = Number(run(`INSERT INTO video_projects (user_id, title, tier, aspect, duration_s, language, status, render_attempts, render_cents)
    VALUES (?, 't', 'economy', '9:16', 30, 'uz', 'rendering', 2, 300)`, uid).lastInsertRowid);
  const video = require('../src/video/service');
  video.resume();
  assert.strictEqual(balance(uid), 300);
  run("UPDATE video_projects SET status = 'rendering' WHERE id = ?", id);
  video.resume();
  assert.strictEqual(balance(uid), 300, 'ikkinchi marta qaytmadi');
  assert.strictEqual(get('SELECT status FROM video_projects WHERE id = ?', id).status, 'failed');
});

test('AI yordamchi: kirillcha javobdagi lotin o\'zbekcha so\'zlar kirillga o\'giriladi', () => {
  const { fixScript } = require('../src/assistant');
  assert.strictEqual(
    fixScript('Сизга тушган summaning 70% и ўзингизга. Вақтини admin belgilaydi. /dashboard, Click/Payme, https://sonomedia.uz/voices'),
    'Сизга тушган сумманинг 70% и ўзингизга. Вақтини админ белгилайди. /dashboard, Click/Payme, https://sonomedia.uz/voices',
  );
  assert.strictEqual(fixScript('Аниқ буюртма бўйича савол бўлса, уни админга юborишим мумкин. Сайт ғоялари учун /taklif саҳифаси.'),
    'Аниқ буюртма бўйича савол бўлса, уни админга юборишим мумкин. Сайт ғоялари учун /taklif саҳифаси.');
  assert.strictEqual(fixScript("Balans /dashboard da ko'rinadi."), "Balans /dashboard da ko'rinadi.");
  assert.strictEqual(fixScript('Оплата через Payme на странице /dashboard.'), 'Оплата через Payme на странице /dashboard.');
});
