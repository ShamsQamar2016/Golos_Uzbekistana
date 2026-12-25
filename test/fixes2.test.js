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
  // Xat yetib borishi hali isbotlanmagan: hech kim to'xtatilmaydi, kod keyinroq ham kiritiladi
  assert.equal((await b.get('/voices/new')).status, 200);
  assert.ok((await (await b.get('/verify?next=/voices/new')).text()).includes('Keyinroq tasdiqlayman'));
  run("INSERT INTO settings (key, value) VALUES ('email_verify_proof', datetime('now', '-1 hour'))");
  assert.ok(!(await (await b.get('/verify')).text()).includes('Keyinroq tasdiqlayman'));
  // Isbotlangan: tasdiqlanmaguncha amal bajarilmaydi, sahifalar ochiq
  assert.equal((await b.get('/dashboard')).status, 200);
  assert.ok((await b.get('/voices/new')).headers.get('location').startsWith('/verify'));
  assert.ok((await b.post('/api-keys', {}, '/verify')).status !== 200);
  assert.equal((await b.post('/verify', { code: '000000', next: '/x' }, '/verify')).status, codeOf(mailbox[0]) === '000000' ? 302 : 400);
  const ok = await b.post('/verify', { code: codeOf(mailbox[0]), next: '/voices/1#order' }, '/verify');
  assert.equal(ok.headers.get('location'), '/voices/1#order');
  assert.equal((await b.get('/voices/new')).status, 200);
});

test('ketma-ket 5 kishi kodsiz qolsa yo\'l ochiladi, bitta to\'g\'ri kod tartibni tiklaydi', async () => {
  const ev = require('../src/email-verify'); mailbox = [];
  run("UPDATE settings SET value = datetime('now', '-1 hour') WHERE key = 'email_verify_proof'");
  const ids = [];
  for (let i = 0; i < 5; i++) { const id = makeUser(`kodsiz${i}@test.uz`); run('UPDATE users SET email_verified_at = NULL WHERE id = ?', id); ids.push(id); assert.equal(ev.trusted(), true); await ev.start(id, (k, v) => (v && v.code) || k); }
  assert.equal(ev.trusted(), false);
  const u = get('SELECT * FROM users WHERE id = ?', ids[0]);
  assert.equal(ev.pending(u), true); assert.equal(ev.blocks(u), false);
  assert.equal(ev.check(ids[4], codeOf(mailbox.at(-1))), null);
  assert.equal(ev.trusted(), true); assert.equal(ev.blocks(u), true);
  for (const id of ids) ev.markVerified(id);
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

test('ilova: shikoyat saqlanadi, namuna ochilganda emas tinglanganda sanaladi, pul yechish so\'mda', async () => {
  const fs = require('node:fs'); const path = require('node:path'); const config = require('../src/config');
  const o = makeUser('ilova@test.uz', { balance: 1501 }); const v = makeVoice(o);
  fs.mkdirSync(path.join(config.UPLOAD_DIR, 'audio'), { recursive: true }); fs.writeFileSync(path.join(config.UPLOAD_DIR, 'audio', 'nm.mp3'), 'x');
  run("UPDATE voices SET sample_path = 'audio/nm.mp3', consent_path = 'audio/boshqa.mp3' WHERE id = ?", v);
  const api = (m, p, b, h = {}) => fetch(app.url + '/api/m/v1' + p, { method: m, headers: { 'Content-Type': 'application/json', ...h }, body: b && JSON.stringify(b) });
  const rep = await api('POST', '/report', { target: 'voice:' + v, text: "Birovning ovozi: ruxsatsiz qo'yilgan" });
  assert.equal(rep.status, 201);
  const f = get('SELECT kind, page FROM feedback ORDER BY id DESC LIMIT 1');
  assert.deepEqual({ ...f }, { kind: 'complaint', page: 'ilova: voice:' + v });
  assert.equal((await api('POST', '/report', { text: '' })).status, 400);
  const plays = () => get('SELECT plays FROM voices WHERE id = ?', v).plays;
  assert.equal((await api('GET', `/voices/${v}/sample`, undefined, { 'x-play': '0' })).status, 200);
  assert.equal(plays(), 0);
  await api('POST', `/voices/${v}/play`); await api('POST', `/voices/${v}/play`);
  assert.equal(plays(), 1);
  const { token } = await (await api('POST', '/auth/login', { email: 'ilova@test.uz', password: 'Shoshilinch1' })).json();
  const pay = await api('POST', '/payouts', { amount_uzs: '187600', method: 'Click' }, { Authorization: 'Bearer ' + token });
  assert.equal(pay.status, 201);
  assert.equal(get('SELECT balance_cents AS b FROM users WHERE id = ?', o).b, 0);
  const cfg = await (await api('GET', '/config')).json();
  assert.equal(cfg.uzs_rate, 12500);
  assert.equal(cfg.features.calls, false);
});
