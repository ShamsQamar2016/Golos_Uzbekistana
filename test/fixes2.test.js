const { makeUser, makeVoice, startApp } = require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { get, run } = require('../src/db');

let app; let mailbox = []; let mail; let mailOk = true;
test.before(async () => {
  mail = http.createServer((req, res) => { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => { mailbox.push(JSON.parse(b)); res.statusCode = mailOk ? 200 : 500; res.end('{}'); }); });
  await new Promise((r) => mail.listen(0, r));
  process.env.RESEND_API_BASE = `http://127.0.0.1:${mail.address().port}`;
  process.env.RESEND_API_KEY = 'test';
  app = await startApp();
});
test.after(() => { app.close(); mail.close(); });
const clearRate = () => { require('../src/rate-limit'); run('DELETE FROM auth_attempts'); };

/** Oddiy brauzer: cookie va CSRF */
function browser() {
  const jar = {};
  const cookie = () => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  const keep = (r) => { for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); } return r; };
  const me = {
    get: async (p, headers = {}) => keep(await fetch(app.url + p, { redirect: 'manual', headers: { cookie: cookie(), ...headers } })),
    post: async (p, form, page = '/login', headers = {}) => {
      const html = await (await me.get(page)).text();
      const csrf = (/name="_csrf" value="([^"]+)"/.exec(html) || [])[1] || '';
      return keep(await fetch(app.url + p, { method: 'POST', redirect: 'manual', headers: { cookie: cookie(), 'Content-Type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams({ _csrf: csrf, ...form }) }));
    },
  };
  return me;
}
const reg = (email, next) => ({ name: 'Vali Aliyev', email, password: 'Shoshilinch1', password2: 'Shoshilinch1', agree: '1', next: next || '' });
const codeOf = (m) => /(\d{6})/.exec(m.text)[1];

test('yangi hisob: kod bilan tasdiqlanadi va tanlagan ovoziga qaytadi', async () => {
  clearRate(); mailbox = [];
  const b = browser();
  assert.ok((await (await b.get('/login?next=/voices/1%23order')).text()).includes('/register?next=%2Fvoices%2F1%23order'));
  const r = await b.post('/register', reg('yangi@test.uz', '/voices/1#order'), '/register');
  assert.equal(r.headers.get('location'), '/verify?next=%2Fvoices%2F1%23order');
  assert.equal(mailbox.length, 1);
  assert.equal(mailbox[0].to[0], 'yangi@test.uz');
  // Tasdiqlanmaguncha amal bajarilmaydi, sahifalar ochiq
  assert.equal((await b.get('/dashboard')).status, 200);
  assert.ok((await b.get('/voices/new')).headers.get('location').startsWith('/verify'));
  assert.ok((await b.post('/api-keys', {}, '/verify')).status !== 200);
  assert.equal((await b.post('/verify', { code: '000000', next: '/x' }, '/verify')).status, codeOf(mailbox[0]) === '000000' ? 302 : 400);
  const ok = await b.post('/verify', { code: codeOf(mailbox[0]), next: '/voices/1#order' }, '/verify');
  assert.equal(ok.headers.get('location'), '/voices/1#order');
  assert.equal((await b.get('/voices/new')).status, 200);
});

test('pochtani xato yozgan bo\'lsa tuzatadi, birovning manzilini ololmaydi', async () => {
  clearRate(); mailbox = [];
  makeUser('band@test.uz');
  const b = browser();
  await b.post('/register', reg('xatto@test.uz'), '/register');
  run("UPDATE email_codes SET sent_at = datetime('now', '-2 minutes')");
  assert.equal((await b.post('/verify/resend', { email: 'band@test.uz' }, '/verify')).status, 400);
  assert.equal((await b.post('/verify/resend', { email: 'togri@test.uz' }, '/verify')).status, 302);
  assert.equal(mailbox.at(-1).to[0], 'togri@test.uz');
  assert.ok(get("SELECT 1 AS x FROM users WHERE email = 'togri@test.uz'"));
});

test('xat xizmati ishlamasa yangi mijoz to\'xtab qolmaydi; avvalgi hisoblar tegilmaydi', async () => {
  clearRate(); mailOk = false;
  const b = browser();
  const r = await b.post('/register', reg('xizmat@test.uz'), '/register');
  mailOk = true;
  assert.equal(r.headers.get('location'), '/dashboard');
  assert.equal((await b.get('/voices/new')).status, 200);
  const old = browser(); makeUser('eski@test.uz');
  await old.post('/login', { email: 'eski@test.uz', password: 'Shoshilinch1' });
  assert.equal((await old.get('/voices/new')).status, 200);
});

test('begona noto\'g\'ri urinsa ham egasi boshqa joydan kiraveradi', async () => {
  clearRate();
  makeUser('egasi@test.uz');
  const { verifyLogin } = require('../src/auth');
  for (let i = 0; i < 9; i++) await verifyLogin('egasi@test.uz', 'xato' + i, '10.0.0.1');
  assert.equal((await verifyLogin('egasi@test.uz', 'Shoshilinch1', '10.0.0.1')).error, 'auth.err_too_many');
  assert.ok((await verifyLogin('egasi@test.uz', 'Shoshilinch1', '10.0.0.2')).user);
});

test('qidiruv harf katta-kichikligi va yozuvga qaramaydi', async () => {
  const o = makeUser('qidiruv@test.uz'); const v = makeVoice(o); const w = makeVoice(o);
  run("UPDATE voices SET title = 'Тёплый голос' WHERE id = ?", v);
  run("UPDATE voices SET title = 'Iliq ayol ovozi' WHERE id = ?", w);
  const { listVoices } = require('../src/routes/public');
  const ids = (q) => listVoices({ q }).map((x) => x.id);
  for (const q of ['тёплый', 'ТЁПЛЫЙ', 'Тёплый']) assert.deepEqual(ids(q), [v], q);
  for (const q of ['илиқ', 'ILIQ', 'Илиқ аёл']) assert.deepEqual(ids(q), [w], q);
  assert.deepEqual(ids('%'), []);
});

test('ovoz nomi sahifa tilida, bepul sinov alohida sanaladi, dublyaj nomi buzilmaydi', async () => {
  const vt = require('../src/voice-title').title;
  assert.equal(vt('Реклама учун', 'ru'), 'Для рекламы');
  assert.equal(vt('Iliq ayol ovozi', 'uz-cyrl'), 'Илиқ аёл овози');
  assert.equal(vt('Умида', 'uz'), 'Umida');
  assert.equal(vt('Мужской голос для IVR', 'uz'), 'Мужской голос для IVR');
  const tts = require('../src/tts/service'); const v = makeVoice(makeUser('sinov@test.uz'), { ai: true });
  for (let i = 0; i < 3; i++) await tts.preview({ voiceId: v, text: 'Salom, bu sinov ' + i, ip: '10.1.1.1' });
  assert.ok((await tts.freeTry({ voiceId: v, text: 'Salom', ip: '10.1.1.1' })).buffer.length > 0);
  const { fileTitle } = require('../src/dub/service');
  assert.equal(fileTitle({ originalname: Buffer.from('Менинг видеом.mp4').toString('latin1') }), 'Менинг видеом.mp4');
  assert.equal(fileTitle({ originalname: 'video.mp4' }), 'video.mp4');
});

test('birinchi kirishda brauzer tili', async () => {
  const lang = async (h) => /<html lang="([^"]+)"/.exec(await (await fetch(app.url + '/', { headers: { 'accept-language': h } })).text())[1];
  assert.equal(await lang('ru-RU,ru;q=0.9,en;q=0.8'), 'ru');
  assert.equal(await lang('uz-Cyrl-UZ,uz;q=0.9'), 'uz-Cyrl');
  assert.equal(await lang('en-US,en;q=0.9'), 'uz-Latn');
});

test('ovoz qo\'shishda xato: skriptga JSON qaytadi (yozuv sahifada qoladi)', async () => {
  const b = browser(); makeUser('yozuv@test.uz');
  await b.post('/login', { email: 'yozuv@test.uz', password: 'Shoshilinch1' });
  const r = await b.post('/voices/new', { title: '' }, '/voices/new', { 'x-csrf-token': 'x' });
  assert.equal(r.status, 400);
  assert.ok((await r.json()).error);
});
