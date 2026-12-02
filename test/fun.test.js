// Kulgili ohang va ovoz effektlari: effekt audioni o'zgartiradi, egasi ruxsat bermasa — ishlatilmaydi
const { makeUser, makeVoice } = require('./_setup');
const test = require('node:test');
const assert = require('node:assert');

const { run, get } = require('../src/db');
const providers = require('../src/tts/providers');
const tts = require('../src/tts/service');

test('effektlar mavjud va audioni o\'zgartiradi (multfilm — qisqaroq, bahaybat — uzunroq)', async () => {
  const ff = require('../src/video/ffmpeg');
  const os = require('node:os'); const fs = require('node:fs'); const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fxt-'));
  await ff.run(['-f', 'lavfi', '-i', 'sine=frequency=220:duration=2', '-c:a', 'libmp3lame', 'in.mp3'], dir);
  const src = { buffer: fs.readFileSync(path.join(dir, 'in.mp3')), ext: '.mp3' };
  const dur = async (buf, name) => { fs.writeFileSync(path.join(dir, name), buf); return ff.duration(name, dir); };
  const base = await dur(src.buffer, 'a.mp3');
  const cartoon = await dur((await providers.applyEffect(src, 'cartoon')).buffer, 'c.mp3');
  const giant = await dur((await providers.applyEffect(src, 'giant')).buffer, 'g.mp3');
  assert.ok(cartoon < base - 0.2, `multfilm tezroq: ${cartoon} < ${base}`);
  assert.ok(giant > base + 0.2, `bahaybat sekinroq: ${giant} > ${base}`);
  for (const e of ['robot', 'radio']) assert.ok((await providers.applyEffect(src, e)).buffer.length > 1000, e);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('egasi ruxsat bermasa — kulgili ohang va effekt ishlatilmaydi, natijada yozilmaydi', async () => {
  const buyer = makeUser('fun-b@t.uz', { balance: 10000 });
  const owner = makeUser('fun-o@t.uz');
  const v = makeVoice(owner, { ai: true });
  const ok = await tts.generate({ userId: buyer, voiceId: v, text: 'Salom', source: 'web', mood: 'comic', effect: 'robot' });
  assert.strictEqual(ok.mood, 'comic');
  assert.strictEqual(ok.effect, 'robot');
  run('UPDATE voices SET ai_fun = 0 WHERE id = ?', v);
  const no = await tts.generate({ userId: buyer, voiceId: v, text: 'Salom', source: 'web', mood: 'comic', effect: 'robot' });
  assert.strictEqual(no.effect, null);
  assert.strictEqual(providers.funAllowed(get('SELECT * FROM voices WHERE id = ?', v)), false);
  // Noma'lum effekt — e'tiborsiz
  run('UPDATE voices SET ai_fun = 1 WHERE id = ?', v);
  const bad = await tts.generate({ userId: buyer, voiceId: v, text: 'Salom', source: 'web', effect: 'xyz' });
  assert.strictEqual(bad.effect, null);
});
