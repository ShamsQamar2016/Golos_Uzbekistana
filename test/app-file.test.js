const { makeUser, startApp } = require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const zlib = require('node:zlib');
const { run } = require('../src/db');
const af = require('../src/app-file');

let app;
test.before(async () => { app = await startApp(); });
test.after(() => app.close());

/** Kichik soxta APK: ichida faqat AndroidManifest.xml */
function apk(pkg, version, pad = 5000) {
  const body = Buffer.concat([Buffer.from(`manifest ${pkg} `, 'utf16le'), Buffer.from(version, 'utf16le')]);
  const data = zlib.deflateRawSync(body); const name = Buffer.from('AndroidManifest.xml');
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt16LE(name.length, 26);
  const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(8, 10); cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(body.length, 24); cen.writeUInt16LE(name.length, 28); cen.writeUInt32LE(pad, 42);
  const start = pad + 30 + name.length + data.length;
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + name.length, 12); end.writeUInt32LE(start, 16);
  return Buffer.concat([Buffer.alloc(pad, 7), local, name, data, cen, name, end]);
}
const rel = (version, id) => ({ version, package: 'uz.sonomedia.golos', url: `https://expo.dev/artifacts/eas/${id}.apk` });
const give = (buf, len = buf.length) => async () => new Response(buf, { headers: { 'content-length': String(len) } });
const home = async () => (await fetch(app.url + '/')).text();

test('ilova fayli: yuklanadi, tekshiriladi, tugma unga olib boradi, yangi versiya eskisining o\'rniga tushadi', async () => {
  assert.equal((await fetch(app.url + af.PUBLIC_PATH)).status, 404);
  assert.ok(!(await home()).includes('app-link'));

  const one = apk('uz.sonomedia.golos', '1.0.3');
  assert.equal(await af.sync(rel('1.0.3', 'bir'), give(one)), true);
  assert.equal(await af.sync(rel('1.0.3', 'bir'), () => { throw new Error('qayta yuklanmasin'); }), false);
  const r = await fetch(app.url + af.PUBLIC_PATH);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'application/vnd.android.package-archive');
  assert.match(r.headers.get('content-disposition'), /attachment; filename="golos-uzbekistana-1\.0\.3\.apk"/);
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), one);
  const part = await fetch(app.url + af.PUBLIC_PATH, { headers: { Range: 'bytes=10-19' } }); // uzilgan yuklash davom etadi
  assert.equal(part.status, 206); assert.equal((await part.arrayBuffer()).byteLength, 10);
  assert.ok((await home()).includes(`href="${af.PUBLIC_PATH}"`));

  // Buzuq, begona, noto'g'ri versiyali yoki chala fayl avvalgisini almashtirmaydi
  await assert.rejects(af.sync(rel('1.0.4', 'ikki'), give(Buffer.from('<html>xato</html>'))));
  await assert.rejects(af.sync(rel('1.0.4', 'ikki'), give(apk('boshqa.ilova', '1.0.4'))), /boshqa ilova/);
  await assert.rejects(af.sync(rel('1.0.4', 'ikki'), give(one)), /1\.0\.4 emas/);
  await assert.rejects(af.sync(rel('1.0.4', 'ikki'), give(apk('uz.sonomedia.golos', '1.0.4'), 999999)), /chala/);
  await assert.rejects(af.sync({ ...rel('1.0.4', 'x'), url: 'https://boshqa.uz/a.apk' }, give(one)), /app-release/);
  assert.equal(af.current().version, '1.0.3');

  assert.equal(await af.sync(rel('1.0.4', 'ikki'), give(apk('uz.sonomedia.golos', '1.0.4'))), true);
  assert.equal(fs.readdirSync(af.DIR).length, 1);
  assert.match((await fetch(app.url + af.PUBLIC_PATH, { method: 'HEAD' })).headers.get('content-disposition'), /1\.0\.4/);

  // Admin Google Play havolasini qo'ysa — tugma o'shanga olib boradi
  run("INSERT INTO settings (key, value) VALUES ('android_app_url', 'https://play.google.com/x')");
  assert.ok((await home()).includes('href="https://play.google.com/x"'));
  run("DELETE FROM settings WHERE key = 'android_app_url'");
});

test('admin sahifasida saytdagi fayl versiyasi ko\'rinadi', async () => {
  makeUser('boss@test.uz', { role: 'admin' });
  const p = await fetch(app.url + '/login'); const jar = p.headers.getSetCookie().map((c) => c.split(';')[0]);
  const csrf = /name="_csrf" value="([^"]+)"/.exec(await p.text())[1];
  const r = await fetch(app.url + '/login', { method: 'POST', redirect: 'manual', headers: { cookie: jar.join('; '), 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: csrf, email: 'boss@test.uz', password: 'Shoshilinch1' }) });
  const html = await (await fetch(app.url + '/admin', { headers: { cookie: [...jar, ...r.headers.getSetCookie().map((c) => c.split(';')[0])].join('; ') } })).text();
  assert.match(html, /1\.0\.4 versiya/);
  assert.match(html, /name="url" value=""/);
});
