const { startApp } = require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const works = require('../src/works');

let app;
test.before(async () => { app = await startApp(); });
test.after(() => app.close());
const page = async (p, h) => { const r = await fetch(app.url + p, { redirect: 'manual', headers: h }); return { r, html: await r.text() }; };

test('works-files.json: har ishning ikki tildagi videosi, muqovasi va matnlari bor', () => {
  const m = works.MANIFEST;
  assert.match(m.base, /^https:\/\/raw\.githubusercontent\.com\/ShamsQamar2016\/Golos_Uzbekistana\/[0-9a-f]{40}\/$/);
  for (const w of works.WORKS) for (const l of works.LANGS) {
    const f = m.works[`${w.id}-${l}`];
    for (const x of [f.video, f.voice].filter(Boolean)) assert.ok(x.file.includes(x.sha256.slice(0, 8)) && x.size > 0 && x.sec > 0, x.file);
    assert.equal(Boolean(f.voice), w.tags.includes('aivoice'));
    assert.ok(fs.existsSync(path.join(__dirname, `../public/img/ishlar/${w.id}-${l}.webp`)));
  }
  for (const loc of ['uz', 'uz-cyrl', 'ru']) {
    const d = require(`../src/i18n/${loc}`);
    for (const w of works.WORKS) for (const k of [`${w.id}.t`, `${w.id}.d`, ...w.tags.map((x) => 'tag_' + x)]) assert.ok(d['works.' + k], `${loc} ${k}`);
  }
});

test('fayllar kelmaguncha bo\'lim ko\'rinmaydi, kelgach chiqadi; buzuq fayl qabul qilinmaydi', async () => {
  let home = (await page('/')).html;
  assert.ok(!home.includes('href="/ishlar"'));
  assert.ok((await page('/ishlar')).html.includes('noindex'));
  assert.equal((await page('/namunalar')).r.headers.get('location'), '/ishlar');

  // Haqiqiy ro'yxat, lekin kichik soxta fayllar bilan
  const body = {};
  const fake = (x, i) => { const b = Buffer.from(`fayl ${i} `.repeat(50)); body[x.file] = b; return { ...x, size: b.length, sha256: crypto.createHash('sha256').update(b).digest('hex') }; };
  const real = works.MANIFEST.works; let i = 0; const saved = structuredClone(real);
  for (const w of Object.values(real)) { w.video = fake(w.video, i++); if (w.voice) w.voice = fake(w.voice, i++); }
  const give = async (url) => new Response(body[url.split('/').pop()]);

  await assert.rejects(works.sync(undefined, async () => new Response('xato')), /tekshiruvdan/);
  await assert.rejects(works.sync(undefined, async () => new Response('', { status: 404 })), /404/);
  assert.equal(works.list().length, 0);
  await assert.rejects(works.sync({ ...works.MANIFEST, base: 'https://boshqa.uz/' }, give), /base/);

  fs.writeFileSync(path.join(works.DIR, 'eski-uz-0.mp4'), 'eski');
  assert.equal(await works.sync(undefined, give), i);
  assert.equal(await works.sync(undefined, () => { throw new Error('qayta yuklanmasin'); }), 0);
  assert.ok(!fs.existsSync(path.join(works.DIR, 'eski-uz-0.mp4')));
  assert.equal(works.list().length, works.WORKS.length);

  home = (await page('/')).html;
  assert.ok(home.includes('href="/ishlar"') && home.includes('/ishlar#server'));
  assert.ok((await page('/sitemap.xml')).html.includes('/ishlar?lang=ru'));
  for (const [loc, word] of [['uz', 'Qilingan ishlar'], ['uz-cyrl', 'Қилинган ишлар'], ['ru', 'Наши работы']]) {
    const { r, html } = await page('/ishlar?lang=' + loc);
    assert.equal(r.status, 200);
    assert.ok(html.includes(word) && !html.includes('works.') && !/content="noindex"/.test(html), loc);
    assert.ok(html.includes(`data-vl="${loc === 'ru' ? 'ru' : 'uz'}"`));
    assert.ok(!/<video[^>]+src=/.test(html), 'bosilmaguncha video yuklanmaydi');
  }
  const f = works.list()[0].uz;
  const part = await fetch(app.url + f.video, { headers: { Range: 'bytes=0-9' } });
  assert.equal(part.status, 206);
  assert.match(part.headers.get('cache-control'), /immutable/);
  assert.equal((await fetch(app.url + f.voice)).headers.get('content-type'), 'audio/mpeg');
  assert.equal((await fetch(app.url + works.MEDIA + '/yoq.mp4')).status, 404);
  Object.assign(real, saved); works.reset();
});
