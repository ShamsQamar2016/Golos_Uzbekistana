// VIP (uzun) video: faqat ruxsat berilganda, faqat Pro, daqiqa narxi; «To'xtatish» va pul qaytishi
const { makeUser, balance } = require('./_setup');
const test = require('node:test');
const assert = require('node:assert');

const { run, get } = require('../src/db');
const config = require('../src/config');
const video = require('../src/video/service');

test('VIP yo\'q — uzun davomiylik 30 soniyaga tushadi; ochilsa — Pro va daqiqa narxi', async () => {
  const u = makeUser('vip1@t.uz', { balance: 100000 });
  const a = await video.create({ userId: u, mode: 'own', script: 'Birinchi sahna.\n\nIkkinchi sahna.', tier: 'economy', duration: 180, language: 'uz' });
  assert.strictEqual(get('SELECT duration_s FROM video_projects WHERE id = ?', a).duration_s, 30);

  run('UPDATE users SET video_vip_max_s = 180 WHERE id = ?', u);
  assert.deepStrictEqual(video.vipDurations(u), [120, 180]);
  const b = await video.create({ userId: u, mode: 'own', script: 'Bir.\n\nIkki.', tier: 'economy', duration: 180, language: 'uz' });
  const p = get('SELECT * FROM video_projects WHERE id = ?', b);
  assert.strictEqual(p.duration_s, 180);
  assert.strictEqual(p.tier, 'pro', 'uzun video faqat Pro');
  assert.strictEqual(video.quote(p).base, config.VIDEO_VIP_PRICE_PER_MIN * 3);
  // 300 soniya ruxsat etilmagan
  const c = await video.create({ userId: u, mode: 'own', script: 'Bir.', tier: 'pro', duration: 300, language: 'uz' });
  assert.strictEqual(get('SELECT duration_s FROM video_projects WHERE id = ?', c).duration_s, 30);
  // Admin alohida narx qo'ysa
  run('UPDATE users SET video_vip_price = 1000 WHERE id = ?', u);
  assert.strictEqual(video.quote(p).base, 3000);
  // Sifatni o'zgartirib bo'lmaydi
  video.saveScenes(p, null, { tier: 'economy' });
  assert.strictEqual(get('SELECT tier FROM video_projects WHERE id = ?', b).tier, 'pro');
  assert.strictEqual(video.maxScenes(p), 36);
});

test('«To\'xtatish»: navbatdagi video — pul to\'liq qaytadi', () => {
  const u = makeUser('vip2@t.uz', { balance: 10000 });
  const r = run(`INSERT INTO video_projects (user_id, title, scenes, tier, aspect, duration_s, language, status, render_cents)
    VALUES (?, 'x', '[]', 'economy', '9:16', 15, 'uz', 'queued', 75)`, u);
  run('UPDATE users SET balance_cents = balance_cents - 75 WHERE id = ?', u);
  const p = get('SELECT * FROM video_projects WHERE id = ?', Number(r.lastInsertRowid));
  assert.strictEqual(video.requestStop(p), 'stopped');
  assert.strictEqual(balance(u), 10000);
  assert.strictEqual(video.requestStop(get('SELECT * FROM video_projects WHERE id = ?', p.id)), false, 'ikkinchi marta — hech narsa');
  assert.strictEqual(balance(u), 10000);
});

test('«To\'xtatish»: tayyorlanayotgan video keyingi qadamda to\'xtaydi, pul qaytadi', { timeout: 60000 }, async () => {
  const u = makeUser('vip3@t.uz', { balance: 10000 });
  const o = makeUser('vip3o@t.uz');
  const v = Number(run(`INSERT INTO voices (owner_id, title, description, gender, age_group, language, category, price_cents,
    sample_path, consent_path, consent_text, status, ai_consent, ai_enabled, ai_approved)
    VALUES (?, 'V', '', 'male', 'adult', 'uz', 'regular', 500, 'audio/x.mp3', 'audio/x.mp3', 'ok', 'approved', 1, 1, 1)`, o).lastInsertRowid);
  const id = Number(run(`INSERT INTO video_projects (user_id, title, scenes, tier, aspect, duration_s, language, voice_id, status, subtitles, music)
    VALUES (?, 'x', ?, 'economy', '9:16', 15, 'uz', ?, 'script_ready', 0, 0)`, u,
  JSON.stringify([{ narration: 'Bir', visual: '' }, { narration: 'Ikki', visual: '' }, { narration: 'Uch', visual: '' }]), v).lastInsertRowid);
  video.startRender(id, u);
  const paid = get('SELECT render_cents FROM video_projects WHERE id = ?', id).render_cents;
  assert.ok(paid > 0);
  assert.strictEqual(video.requestStop(get('SELECT * FROM video_projects WHERE id = ?', id)), 'stopping');
  let st;
  for (let i = 0; i < 100; i++) {
    st = get('SELECT status, error FROM video_projects WHERE id = ?', id);
    if (st.status !== 'rendering' && st.status !== 'queued') break;
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.strictEqual(st.status, 'failed');
  assert.match(st.error, /^stopped/);
  assert.strictEqual(balance(u), 10000, 'hech qanday AI ish bajarilmagan — pul to\'liq qaytdi');
  assert.strictEqual(balance(o), 0, 'ovoz egasiga ulush yo\'q');
});
