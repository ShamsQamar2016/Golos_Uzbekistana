// Video: har personajga alohida ovoz, narx va ovoz egalariga ulush taqsimoti, Pro lab sinxroni narxi
const { makeUser, makeVoice, balance } = require('./_setup');
const test = require('node:test');
const assert = require('node:assert');

const { run, get } = require('../src/db');
const config = require('../src/config');
const video = require('../src/video/service');
const ai = require('../src/video/ai');

function project(userId, fields) {
  const r = run(
    `INSERT INTO video_projects (user_id, title, scenes, tier, aspect, duration_s, language, voice_id, roles, lipsync, status, subtitles, music)
     VALUES (?, 'Dialog', ?, ?, '9:16', 15, 'uz', ?, ?, ?, 'script_ready', 0, 0)`,
    userId, JSON.stringify(fields.scenes), fields.tier || 'economy', fields.voice_id, JSON.stringify(fields.roles || []), fields.lipsync ? 1 : 0,
  );
  return get('SELECT * FROM video_projects WHERE id = ?', Number(r.lastInsertRowid));
}

test('AI personajlar ro\'yxati tozalanadi', () => {
  const r = ai.cleanRoles([{ name: ' Bobo ', gender: 'male', age: 'senior' }, { name: 'Bobo', gender: 'male', age: 'senior' }, { name: '', gender: 'x' }, { name: 'Nabira', gender: 'female', age: 'child' }]);
  assert.deepStrictEqual(r.map((x) => x.name), ['Bobo', 'Nabira']);
  assert.strictEqual(r[1].age, 'child');
});

test('har sahna o\'z ovozida: narx ovozlar bo\'yicha, lab sinxroni faqat Pro', () => {
  const buyer = makeUser('vr-buyer@t.uz', { balance: 100000 });
  const o1 = makeUser('vr-o1@t.uz'); const o2 = makeUser('vr-o2@t.uz');
  const narratorV = makeVoice(o1, { ai: true });
  const childV = makeVoice(o2, { ai: true });
  const scenes = [
    { narration: 'Bir bor ekan, bir yo\'q ekan.', visual: 'village', speaker: '' },
    { narration: 'Bobo, ertak aytib bering!', visual: 'girl', speaker: 'Nabira' },
    { narration: 'Yaxshi, eshit.', visual: 'old man', speaker: 'Bobo' },
  ];
  const roles = [{ name: 'Nabira', gender: 'female', age: 'child', voice_id: childV }, { name: 'Bobo', gender: 'male', age: 'senior', voice_id: null }];
  const p = project(buyer, { scenes, roles, voice_id: narratorV });
  const q = video.quote(p);
  // Bobo ovozi tanlanmagan — diktor ovozida; Nabira — o'z ovozida
  assert.deepStrictEqual(q.split.map((x) => x.voice_id).sort(), [narratorV, childV].sort());
  assert.strictEqual(q.split.find((x) => x.voice_id === childV).chars, scenes[1].narration.length);
  assert.strictEqual(q.lipScenes, 0, 'economy — lab sinxroni yo\'q');

  // Pro + lab sinxroni: personaj gapiradigan 2 sahna
  const pro = project(buyer, { scenes, roles, voice_id: narratorV, tier: 'pro', lipsync: true });
  const qp = video.quote(pro);
  assert.strictEqual(qp.lipScenes, 2);
  assert.strictEqual(qp.lipCents, 2 * config.VIDEO_LIPSYNC_CENTS);
  assert.strictEqual(qp.pkg, video.quote({ ...pro, lipsync: 0 }).pkg + qp.lipCents);
});

test('personaj nomi o\'zgarsa sahnalarda ham o\'zgaradi; ovoz almashtiriladi', () => {
  const buyer = makeUser('vr-b2@t.uz', { balance: 100000 });
  const o = makeUser('vr-o3@t.uz');
  const v1 = makeVoice(o, { ai: true }); const v2 = makeVoice(o, { ai: true });
  const p = project(buyer, {
    scenes: [{ narration: 'Salom', visual: '', speaker: 'Ali' }, { narration: 'Xayr', visual: '', speaker: '' }],
    roles: [{ name: 'Ali', gender: 'male', age: 'young', voice_id: v1 }], voice_id: v1,
  });
  video.saveScenes(p, null, { roles: [{ name: 'Alijon', voice_id: String(v2) }], lipsync: true });
  const fresh = get('SELECT * FROM video_projects WHERE id = ?', p.id);
  assert.deepStrictEqual(video.rolesOf(fresh).map((r) => [r.name, r.voice_id]), [['Alijon', v2]]);
  assert.strictEqual(video.scenesOf(fresh)[0].speaker, 'Alijon');
  assert.strictEqual(fresh.lipsync, 1);
  // Noma'lum personaj sahnasi diktorga o'tadi
  video.saveScenes(fresh, [{ narration: 'Salom', visual: '', speaker: 'Begona' }]);
  assert.strictEqual(video.scenesOf(get('SELECT * FROM video_projects WHERE id = ?', p.id))[0].speaker, '');
});

test('tayyor bo\'lgach har ovoz egasi o\'z ulushini oladi', { timeout: 120000 }, async () => {
  const buyer = makeUser('vr-b3@t.uz', { balance: 100000 });
  const o1 = makeUser('vr-o4@t.uz'); const o2 = makeUser('vr-o5@t.uz');
  const v1 = makeVoice(o1, { ai: true }); const v2 = makeVoice(o2, { ai: true });
  const p = project(buyer, {
    scenes: [{ narration: 'Bir bor ekan.', visual: '', speaker: '' }, { narration: 'Salom, do\'stlar!', visual: '', speaker: 'Ali' }],
    roles: [{ name: 'Ali', gender: 'male', age: 'young', voice_id: v2 }], voice_id: v1,
  });
  const q = video.quote(p);
  video.startRender(p.id, buyer);
  const deadline = Date.now() + 110000;
  let st;
  while (Date.now() < deadline) {
    st = get('SELECT status, error FROM video_projects WHERE id = ?', p.id);
    if (['done', 'failed'].includes(st.status)) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  assert.strictEqual(st.status, 'done', st.error);
  const share = (v) => Math.floor((q.split.find((x) => x.voice_id === v).cents * config.OWNER_SHARE_PERCENT) / 100);
  assert.strictEqual(balance(o1), share(v1));
  assert.strictEqual(balance(o2), share(v2));
});
