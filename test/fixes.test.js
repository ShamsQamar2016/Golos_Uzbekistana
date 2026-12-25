const { makeUser, makeVoice, balance, startApp } = require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { get, run } = require('../src/db');
const config = require('../src/config');
const tts = require('../src/tts/service');
const sample = require('../src/public-sample');
const del = require('../src/account-delete');

let app;
test.before(async () => { app = await startApp(); });
test.after(() => app.close());
const put = (rel) => { const f = path.join(config.UPLOAD_DIR, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'x'); return f; };

async function loginNext(next, email) {
  const g = await fetch(app.url + '/login?next=' + encodeURIComponent(next));
  const html = await g.text();
  const cookie = g.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const csrf = (/name="_csrf" value="([^"]+)"/.exec(html) || [])[1];
  const r = await fetch(app.url + '/login', { method: 'POST', redirect: 'manual', headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: csrf || '', email, password: 'Shoshilinch1', next }) });
  return r.headers.get('location');
}
test('kirgandan keyin faqat shu sayt sahifasiga qaytariladi', async () => {
  makeUser('next@test.uz');
  assert.equal(await loginNext('/voices/1#order', 'next@test.uz'), '/voices/1#order');
  for (const bad of ['//example.com', '/\\example.com', '/\t/example.com', 'https://example.com']) assert.equal(await loginNext(bad, 'next@test.uz'), '/dashboard', bad);
});

test('uzilib qolgan AI ovoz ishining puli bir marta qaytadi', () => {
  const o = makeUser('o1@test.uz'); const u = makeUser('u1@test.uz', { balance: 100 }); const v = makeVoice(o, { ai: true });
  run(`INSERT INTO tts_jobs (user_id, voice_id, owner_id, source, text, chars, price_cents, owner_share_cents, platform_cents, provider, status)
    VALUES (?, ?, ?, 'web', 'salom', 5, 40, 20, 20, 'demo', 'processing')`, u, v, o);
  tts.resume(); tts.resume();
  assert.equal(balance(u), 140);
});

test('tugma ikki marta bosilsa — bitta ish, bitta to\'lov', async () => {
  const o = makeUser('o2@test.uz'); const u = makeUser('u2@test.uz', { balance: 1000 }); const v = makeVoice(o, { ai: true });
  const ask = { userId: u, voiceId: v, text: 'Assalomu alaykum, bu sinov matni.', source: 'web' };
  const [a, b] = await Promise.all([tts.generate(ask), tts.generate({ ...ask })]);
  assert.equal(a.id, b.id);
  assert.equal(get('SELECT COUNT(*) AS n FROM tts_jobs WHERE user_id = ?', u).n, 1);
  await tts.generate({ ...ask, text: 'Bu boshqa matn.' });
  assert.equal(get('SELECT COUNT(*) AS n FROM tts_jobs WHERE user_id = ?', u).n, 2);
});

test('rozilik gapining oxiri topiladi, boshqa gapda topilmaydi', () => {
  const consent = "Men, Aliyev Vali, ushbu ovoz menga tegishli ekanini tasdiqlayman va uni saytga joylashtirishga roziman";
  const said = "Мен Алиев Вали ушбу овоз менга тегишли эканини тасдиқлайман ва уни сайтга жойлаштиришга розиман Бугун ҳаво жуда яхши бўлди".split(' ');
  const words = said.map((text, i) => ({ text, start: i, end: i + 0.8 }));
  const end = sample.consentEnd(words, consent);
  assert.ok(end > said.indexOf('розиман') && end < said.indexOf('Бугун') + 0.01, String(end));
  assert.equal(sample.consentEnd('Bugun havo juda yaxshi, quyosh charaqlab turibdi'.split(' ').map((text, i) => ({ text, start: i, end: i + 1 })), consent), null);
});

test('ochiq namuna tayyor bo\'lmasa, to\'liq yozuv berilmaydi', async () => {
  const v = makeVoice(makeUser('o3@test.uz'));
  put('audio/x.mp3');
  const r = await fetch(`${app.url}/audio/${v}`);
  assert.notEqual(r.status, 200);
});

test('ochiq namuna: boshidagi rozilik gapi pauzada kesiladi', async () => {
  const ff = require('../src/video/ffmpeg');
  const v = makeVoice(makeUser('o4@test.uz'));
  const text = 'Men, Aliyev Vali, ushbu ovoz menga tegishli ekanini tasdiqlayman va uni saytga joylashtirishga hamda buyurtma berishlariga roziman. Bugun.';
  await ff.run(['-f', 'lavfi', '-i', 'sine=frequency=220:duration=10', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono:d=1', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=9',
    '-filter_complex', '[0][1][2]concat=n=3:v=0:a=1', '-c:a', 'libmp3lame', 'bir.mp3'], path.join(config.UPLOAD_DIR, 'audio'));
  run("UPDATE voices SET sample_path = 'audio/bir.mp3', consent_path = 'audio/bir.mp3', consent_text = ? WHERE id = ?", text, v);
  const r = await fetch(`${app.url}/audio/${v}`);
  assert.equal(r.status, 200);
  const len = await ff.duration(path.join(config.UPLOAD_DIR, get('SELECT public_path AS p FROM voices WHERE id = ?', v).p));
  assert.ok(len > 8.5 && len < 9.7, String(len));
});

test('hisob o\'chirilsa fayllari va shaxsiy matnlari ham o\'chadi', async () => {
  const u = makeUser('ketdi@test.uz'); const buyer = makeUser('qoldi@test.uz'); const v = makeVoice(u, { ai: true });
  const files = ['audio/s1.mp3', 'photos/p1.webp', 'audio/pub1.mp3', 'tts/j1.mp3', 'tts/j1.wav'].map(put);
  run("UPDATE voices SET sample_path = 'audio/s1.mp3', consent_path = 'audio/s1.mp3', photo_path = 'p1.webp', public_path = 'audio/pub1.mp3' WHERE id = ?", v);
  run(`INSERT INTO tts_jobs (user_id, voice_id, owner_id, source, text, chars, price_cents, owner_share_cents, platform_cents, provider, status, result_path)
    VALUES (?, ?, ?, 'web', 'maxfiy', 6, 0, 0, 0, 'demo', 'done', 'tts/j1.mp3')`, u, v, u);
  const p = run("INSERT INTO video_projects (user_id, title, idea, tier, aspect, duration_s, language) VALUES (?, 'Mening videom', 'g''oya', 'economy', '16:9', 30, 'uz')", u).lastInsertRowid;
  const dir = path.join(config.UPLOAD_DIR, 'video', String(p)); files.push(put(`video/${p}/a.mp4`));
  assert.equal(require('../src/video/service').dirOf(p), dir);
  run("INSERT INTO payouts (user_id, amount_cents, method, status) VALUES (?, 100, 'karta', 'paid')", u);
  run("INSERT INTO payouts (user_id, amount_cents, method, status) VALUES (?, 100, 'karta', 'paid')", buyer);
  const keep = put('orders/r1.mp3');
  run(`INSERT INTO orders (voice_id, buyer_id, owner_id, hours, price_cents, owner_share_cents, platform_cents, purpose, script, status, result_path)
    VALUES (?, ?, ?, 24, 500, 350, 150, 'x', 'y', 'accepted', 'orders/r1.mp3')`, v, buyer, u);
  await del.deleteAccount(u);
  for (const f of files) assert.equal(fs.existsSync(f), false, f);
  assert.equal(fs.existsSync(keep), true, 'mijozga topshirilgan ish qoladi');
  assert.equal(get('SELECT text FROM tts_jobs WHERE user_id = ?', u).text, '');
  assert.equal(get('SELECT method FROM payouts WHERE user_id = ?', u).method, '—');
  assert.equal(get('SELECT method FROM payouts WHERE user_id = ?', buyer).method, 'karta');
  assert.deepEqual(del.leftovers(), { users: 0, files: 0 });
});

test('kaliti yo\'q xizmatlar va bo\'sh bo\'limlar ko\'rsatilmaydi', async () => {
  require('../src/features').reset();
  const home = await (await fetch(app.url + '/')).text();
  for (const h of ['/famous', '/retro', '/namunalar', '/qongiroq-markazi', '/ai-ortoq']) assert.ok(!home.includes(`href="${h}"`), h);
  const cc = await (await fetch(app.url + '/qongiroq-markazi')).text();
  assert.ok(cc.includes('noindex') && !cc.includes('/qongiroq-markazi/sinov'));
});
