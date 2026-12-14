// API: "dialect" parametri va telefon formati (8 kHz WAV)
const { makeUser, makeVoice, startApp } = require('./_setup');
const test = require('node:test');
const assert = require('node:assert');

const { run } = require('../src/db');

let app;
test.before(async () => { app = await startApp(); });
test.after(() => app.close());

test('API: sheva bo\'yicha ovoz tanlash, tekshiruv va 8 kHz WAV', async () => {
  const owner = makeUser('ad-o@t.uz');
  const a = makeVoice(owner, { ai: true });
  const b = makeVoice(owner, { ai: true });
  run("UPDATE voices SET dialects = 'toshkent' WHERE id = ?", a);
  run('UPDATE voices SET dialects = NULL WHERE id = ?', b);
  const u = makeUser('ad-u@t.uz', { balance: 10000 });
  const key = require('../src/apikeys').create(u, 'test');
  const H = { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
  const tts = (body) => fetch(app.url + '/api/v1/tts', { method: 'POST', headers: H, body: JSON.stringify(body) });

  // Noto'g'ri sheva
  let r = await tts({ voice_id: 'auto', text: 'Salom', dialect: 'paris' });
  assert.strictEqual(r.status, 400);

  // Shevasi belgilanmagan ovoz
  r = await tts({ voice_id: b, text: 'Salom', dialect: 'toshkent' });
  assert.strictEqual(r.status, 400);
  assert.strictEqual((await r.json()).error.code, 'DIALECT_NOT_SUPPORTED');

  // auto + dialect: faqat Toshkent shevasidagi ovoz
  for (let i = 0; i < 3; i++) {
    r = await tts({ voice_id: 'auto', text: 'Buyurtmangiz tayyor', dialect: 'toshkent' });
    assert.strictEqual(r.status, 201);
    const j = await r.json();
    assert.strictEqual(j.voice_id, a);
    assert.strictEqual(j.dialect, 'toshkent');
    assert.strictEqual(j.text_used, 'Buyurtmangiz tayyor'); // demo: matn o'zgarmaydi
    assert.ok(j.audio_url_phone.endsWith('?format=phone'));
  }

  // «adabiy» — har qanday ovoz uchun
  r = await tts({ voice_id: b, text: 'Salom', dialect: 'adabiy' });
  assert.strictEqual(r.status, 201);
  const jb = await r.json();

  // Ovozlar ro'yxati: sheva filtri
  const list = await (await fetch(app.url + '/api/v1/voices?dialect=toshkent', { headers: H })).json();
  assert.ok(list.voices.some((v) => v.id === a) && !list.voices.some((v) => v.id === b));
  assert.ok(list.voices.find((v) => v.id === a).dialects.includes('toshkent'));

  // Telefon formati: 8000 Hz, mono, 16-bit WAV
  const audio = await fetch(`${app.url}/api/v1/tts/${jb.id}/audio?format=phone`, { headers: H });
  assert.strictEqual(audio.status, 200);
  const buf = Buffer.from(await audio.arrayBuffer());
  assert.strictEqual(buf.toString('ascii', 0, 4), 'RIFF');
  assert.strictEqual(buf.readUInt16LE(22), 1); // mono
  assert.strictEqual(buf.readUInt32LE(24), 8000);
  assert.strictEqual(buf.readUInt16LE(34), 16);

  r = await fetch(`${app.url}/api/v1/tts/${jb.id}/audio?format=ogg`, { headers: H });
  assert.strictEqual(r.status, 400);
});
