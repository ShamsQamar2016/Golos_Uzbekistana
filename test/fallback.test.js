// Zaxira ovoz xizmati: ElevenLabs ishlamasa — NeuronAI'da o'sha diktorning klon ovozi bilan
const { makeUser, makeVoice, dir } = require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const calls = [];
let neuronDown = false;
// Soxta ElevenLabs (kredit tugagan) va soxta NeuronAI
const server = http.createServer((req, res) => {
  let body = Buffer.alloc(0);
  req.on('data', (c) => { body = Buffer.concat([body, c]); });
  req.on('end', () => {
    calls.push(req.method + ' ' + req.url);
    if (req.url.startsWith('/el/')) { res.writeHead(401, { 'content-type': 'application/json' }); return res.end('{"detail":{"status":"quota_exceeded"}}'); }
    if (neuronDown) { res.writeHead(503); return res.end('{}'); }
    if (req.url === '/nai/v1/stt/transcribe') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ data: { text: 'Salom', segments: [{ start: 0.4, end: 6, text: 'Men Aziz.' }, { start: 6.2, end: 12.5, text: 'Bu mening ovozim.' }, { start: 12.7, end: 19, text: 'Ortiqcha.' }] } }));
    }
    if (req.url === '/nai/v1/tts/voices' && req.method === 'POST') {
      assert.ok(body.includes('Men Aziz. Bu mening ovozim.'), 'ref_text — 15 soniyagacha gaplar');
      assert.ok(!body.includes('Ortiqcha'), '15 soniyadan keyingisi kirmaydi');
      res.writeHead(201, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ data: { id: 'nai-voice-1' } }));
    }
    if (req.url === '/nai/v1/tts/synthesize') {
      const j = JSON.parse(body.toString());
      assert.strictEqual(j.voice_id, 'nai-voice-1');
      res.writeHead(200, { 'content-type': 'audio/mpeg' });
      return res.end(Buffer.from('ID3fake-mp3'));
    }
    res.writeHead(404); res.end('{}');
  });
});

let base;
test.before(async () => {
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
  Object.assign(process.env, {
    TTS_PROVIDER: 'elevenlabs', ELEVENLABS_API_KEY: 'x', ELEVENLABS_API_BASE: base + '/el',
    NEURONAI_API_KEY: 'y', NEURONAI_API_BASE: base + '/nai',
  });
  // Ovoz namunasi (20 soniya)
  fs.mkdirSync(path.join(process.env.UPLOAD_DIR, 'audio'), { recursive: true });
  await require('../src/video/ffmpeg').run(['-f', 'lavfi', '-i', 'sine=frequency=200:duration=20', '-c:a', 'libmp3lame', path.join(process.env.UPLOAD_DIR, 'audio', 'x.mp3')], dir);
});
test.after(() => server.close());

test('ElevenLabs krediti tugasa — NeuronAI klon ovozi bilan tayyorlanadi, pul yechiladi, egasiga ulush', async () => {
  const tts = require('../src/tts/service');
  const { get } = require('../src/db');
  const buyer = makeUser('fb-b@t.uz', { balance: 10000 });
  const owner = makeUser('fb-o@t.uz');
  const v = makeVoice(owner, { ai: true });
  const job = await tts.generate({ userId: buyer, voiceId: v, text: 'Assalomu alaykum!', source: 'web' });
  assert.strictEqual(job.status, 'done');
  assert.strictEqual(job.provider, 'neuronai');
  assert.strictEqual(get('SELECT neuron_voice_id AS n FROM voices WHERE id = ?', v).n, 'nai-voice-1');
  assert.ok(calls.some((c) => c.startsWith('POST /el/')), 'avval ElevenLabs sinab ko\'rildi');
  // Ikkinchi marta — klon qayta yaratilmaydi
  const before = calls.filter((c) => c === 'POST /nai/v1/tts/voices').length;
  await tts.generate({ userId: buyer, voiceId: v, text: 'Yana bir marta.', source: 'web' });
  assert.strictEqual(calls.filter((c) => c === 'POST /nai/v1/tts/voices').length, before);
});

test('ikkala xizmat ham ishlamasa — xato, pul qaytadi', async () => {
  const tts = require('../src/tts/service');
  const { balance } = require('./_setup');
  neuronDown = true;
  const buyer = makeUser('fb-b2@t.uz', { balance: 10000 });
  const v = makeVoice(makeUser('fb-o2@t.uz'), { ai: true });
  await assert.rejects(() => tts.generate({ userId: buyer, voiceId: v, text: 'Salom', source: 'web' }), /PROVIDER_FAILED/);
  assert.strictEqual(balance(buyer), 10000);
  neuronDown = false;
});
