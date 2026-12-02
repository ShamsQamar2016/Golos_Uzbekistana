// Video dublyaji: so'zlarni gaplarga yig'ish, narx, yuklash -> tarjima (demo) -> ovozlash -> tayyor video
const { makeUser, makeVoice, balance, dir } = require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const { run, get } = require('../src/db');
const config = require('../src/config');
const dub = require('../src/dub/service');
const stt = require('../src/dub/stt');
const ff = require('../src/video/ffmpeg');

test('so\'zlar gaplarga yig\'iladi: gapiruvchi almashsa va pauzada yangi gap', () => {
  const w = (text, start, end, sp) => ({ text, start, end, type: 'word', speaker_id: sp });
  const segs = stt.groupWords([
    w('Hello', 0, 0.4, 'a'), { text: ' ', type: 'spacing' }, w('there.', 0.5, 0.9, 'a'),
    w('Hi!', 1.0, 1.3, 'b'),
    w('How', 3.0, 3.2, 'b'), w('are', 3.25, 3.4, 'b'), w('you?', 3.45, 3.8, 'b'),
  ]);
  assert.deepStrictEqual(segs.map((s) => [s.speaker, s.text]), [['a', 'Hello there.'], ['b', 'Hi!'], ['b', 'How are you?']]);
});

test('narx daqiqasiga, eng kami bor; lab sinxroni qimmatroq', () => {
  assert.strictEqual(dub.priceFor(120, false), config.DUB_PRICE_PER_MIN * 2);
  assert.strictEqual(dub.priceFor(120, true), config.DUB_LIPSYNC_PRICE_PER_MIN * 2);
  assert.strictEqual(dub.priceFor(5, false), config.DUB_MIN_CENTS);
});

test('to\'liq jarayon: yuklash -> tarjima -> tasdiqlash -> tayyor video, ovoz egasiga ulush', { timeout: 120000 }, async () => {
  const u = makeUser('dub1@t.uz', { balance: 10000 });
  const o = makeUser('dub1o@t.uz');
  makeVoice(o, { ai: true });
  // 9 soniyalik sinov videosi (tasvir + ovoz)
  const tmp = path.join(dir, 'in.mp4');
  await ff.run(['-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=15', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100',
    '-t', '9', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', 'in.mp4'], dir);
  const id = await dub.create({ userId: u, file: { path: tmp, originalname: 'Reklama.mp4' }, src: 'en', dst: 'uz', lipsync: false });
  let p;
  for (let i = 0; i < 100; i++) {
    p = get('SELECT * FROM dub_projects WHERE id = ?', id);
    if (p.status !== 'transcribing') break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.strictEqual(p.status, 'review', p.error);
  assert.strictEqual(p.title, 'Reklama');
  const segs = dub.segmentsOf(p);
  assert.ok(segs.length >= 1 && segs[0].translation);
  assert.ok(dub.speakersOf(p).every((s) => s.voice_id), 'har gapiruvchiga ovoz biriktirilgan');

  // Mijoz tarjimani tuzatadi
  dub.saveReview(p, { translations: { 0: 'Assalomu alaykum!' } });
  p = get('SELECT * FROM dub_projects WHERE id = ?', id);
  assert.strictEqual(dub.segmentsOf(p)[0].translation, 'Assalomu alaykum!');

  const price = dub.quote(p).total;
  dub.startRender(id, u);
  assert.strictEqual(balance(u), 10000 - price);
  for (let i = 0; i < 600; i++) {
    p = get('SELECT * FROM dub_projects WHERE id = ?', id);
    if (['done', 'failed'].includes(p.status)) break;
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.strictEqual(p.status, 'done', p.error);
  const out = path.join(dub.dirOf(id), 'result.mp4');
  assert.ok(fs.existsSync(out));
  const d = await ff.duration('result.mp4', dub.dirOf(id));
  assert.ok(Math.abs(d - 9) < 0.6, 'uzunligi saqlangan: ' + d);
  assert.ok(balance(o) > 0, 'ovoz egasiga ulush tushdi');
});

test('to\'lovdan oldin bekor qilish — pul yechilmaydi; navbatdagi — to\'liq qaytadi', () => {
  const u = makeUser('dub2@t.uz', { balance: 5000 });
  const ins = (status, paid) => Number(run(`INSERT INTO dub_projects (user_id, title, src_lang, dst_lang, duration_s, status, paid_cents)
    VALUES (?, 'x', 'en', 'uz', 60, ?, ?)`, u, status, paid).lastInsertRowid);
  const a = ins('review', 0);
  assert.strictEqual(dub.requestStop(get('SELECT * FROM dub_projects WHERE id = ?', a)), 'stopped');
  assert.strictEqual(balance(u), 5000);
  const b = ins('queued', 400);
  run('UPDATE users SET balance_cents = balance_cents - 400 WHERE id = ?', u);
  assert.strictEqual(dub.requestStop(get('SELECT * FROM dub_projects WHERE id = ?', b)), 'stopped');
  assert.strictEqual(balance(u), 5000);
});
