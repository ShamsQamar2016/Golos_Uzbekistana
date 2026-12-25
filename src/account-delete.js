/**
 * Hisobni o'chirish (Google Play talabi: ilova ichida va veb sahifada).
 *  - Faol buyurtmalar (bajarilmoqda / topshirilgan / nizo) bo'lsa — avval ular yakunlanishi kerak.
 *  - Balansda pul bo'lsa — foydalanuvchi undan voz kechishini tasdiqlaydi (yoki avval yechib oladi).
 *  - Shaxsiy ma'lumotlar o'chiriladi (ism, email, telefon, Telegram, sessiyalar), ovozlar yashiriladi,
 *    ovoz yozuvlari, suratlar, hujjatlar, AI audio, video va dublyaj fayllari diskdan o'chiriladi, AI klon o'chiriladi.
 *  - Buyurtma va to'lovlar tarixi buxgalteriya uchun anonim holda qoladi (Maxfiylik siyosatiga muvofiq).
 */
const fs = require('node:fs');
const crypto = require('node:crypto');
const { get, all, run, tx } = require('./db');
const path = require('node:path');
const config = require('./config');
const { absPath } = require('./uploads');

class DeleteError extends Error {
  constructor(code) { super(code); this.code = code; }
}

function check(userId) {
  const active = get(
    "SELECT COUNT(*) AS n FROM orders WHERE (buyer_id = ? OR owner_id = ?) AND status IN ('pending', 'delivered', 'disputed')",
    userId, userId,
  ).n
    // Tayyorlanayotgan video va dublyaj ham tugashi (yoki to'xtatilishi) kerak: ularga pul to'langan
    + get("SELECT COUNT(*) AS n FROM video_projects WHERE user_id = ? AND status IN ('queued', 'rendering', 'waiting_voice')", userId).n
    + get("SELECT COUNT(*) AS n FROM dub_projects WHERE user_id = ? AND status IN ('queued', 'rendering')", userId).n
    + get("SELECT COUNT(*) AS n FROM tts_jobs WHERE user_id = ? AND status IN ('processing', 'review')", userId).n;
  const u = get('SELECT balance_cents, role FROM users WHERE id = ?', userId);
  return { activeOrders: active, balance: u ? u.balance_cents : 0, isAdmin: u && u.role === 'admin' };
}

const under = (dir, name) => (name && path.basename(name) === name ? path.join(config.UPLOAD_DIR, dir, name) : null);

/**
 * Hisobga tegishli fayl va papkalar (to'liq yo'llar). Topshirilgan ishlar mijozda qoladi (oferta, 7-band),
 * shuning uchun buyurtma natijasi faqat BUYURTMACHI hisobini o'chirsa o'chadi.
 */
function filesOf(userId) {
  const out = [];
  const rel = (p) => { if (p) out.push(absPath(p)); };
  for (const v of all('SELECT * FROM voices WHERE owner_id = ?', userId)) {
    for (const p of [v.sample_path, v.public_path, v.consent_path, v.doc_path, v.doc2_path, v.doc3_path, v.doc4_path]) rel(p);
    out.push(under('photos', v.photo_path));
    for (const d of all('SELECT path FROM voice_demos WHERE voice_id = ?', v.id)) rel(d.path);
  }
  for (const o of all('SELECT result_path FROM orders WHERE buyer_id = ?', userId)) rel(o.result_path);
  for (const j of all('SELECT result_path, mix_path FROM tts_jobs WHERE user_id = ?', userId)) {
    for (const p of [j.result_path, j.mix_path]) {
      if (!p) continue;
      rel(p);
      // Shu ishdan yasalgan boshqa formatlar (telefon WAV, WAV): <nom>.*
      const abs = absPath(p); const stem = path.basename(abs).replace(/\.[^.]+$/, '');
      try { for (const f of fs.readdirSync(path.dirname(abs))) if (f.startsWith(stem)) out.push(path.join(path.dirname(abs), f)); } catch { /* papka yo'q */ }
    }
  }
  for (const p of all('SELECT id FROM video_projects WHERE user_id = ?', userId)) out.push(require('./video/service').dirOf(p.id));
  for (const p of all('SELECT id FROM dub_projects WHERE user_id = ?', userId)) out.push(require('./dub/service').dirOf(p.id));
  for (const f of all('SELECT image_path FROM feedback WHERE user_id = ?', userId)) out.push(under('feedback', f.image_path));
  return [...new Set(out.filter(Boolean))];
}
const existing = (files) => files.filter((f) => fs.existsSync(f));
function removeFiles(files) {
  let n = 0;
  for (const f of existing(files)) {
    try { fs.rmSync(f, { recursive: true, force: true }); n++; } catch (e) { console.error('Fayl o\'chirilmadi:', e.message); }
  }
  return n;
}

/** Bazadagi shaxsiy matnlar. To'lovlar tarixi (summa, sana, ID) buxgalteriya uchun qoladi. */
function scrub(userId) {
  for (const v of all('SELECT id FROM voices WHERE owner_id = ?', userId)) {
    run(`UPDATE voices SET status = 'hidden', ai_enabled = 0, ai_consent = 0, description = '',
      photo_path = NULL, public_path = NULL, portfolio_url = NULL, consent_text = '', consent_ip_hash = NULL, consent_ua = NULL WHERE id = ?`, v.id);
    run('DELETE FROM voice_demos WHERE voice_id = ?', v.id);
  }
  run("UPDATE orders SET result_path = NULL, script = '', purpose = '' WHERE buyer_id = ?", userId);
  run("UPDATE tts_jobs SET result_path = NULL, mix_path = NULL, text = '', purpose = NULL WHERE user_id = ?", userId);
  run("UPDATE video_projects SET title = '—', idea = NULL, scenes = NULL, character = NULL, roles = NULL, result_path = NULL WHERE user_id = ?", userId);
  run("UPDATE dub_projects SET title = '—', segments = NULL, speakers = NULL WHERE user_id = ?", userId);
  run('DELETE FROM feedback WHERE user_id = ?', userId);
  run('DELETE FROM support_requests WHERE user_id = ?', userId);
  run('DELETE FROM video_vip_requests WHERE user_id = ?', userId);
  run('DELETE FROM call_agents WHERE user_id = ?', userId);
  run("UPDATE reviews SET text = NULL WHERE buyer_id = ?", userId);
  payoutDetails(userId);
}
/** O'chirilgan hisobning karta/hisob ma'lumoti: to'lov yakunlangach kerak emas (kutilayotgani admin to'laguncha qoladi) */
function payoutDetails(userId) {
  run("UPDATE payouts SET method = '—' WHERE status != 'pending' AND user_id = ? AND user_id IN (SELECT id FROM users WHERE email LIKE 'deleted-%@deleted.local')", userId);
}

async function deleteAccount(userId, { forfeitBalance } = {}) {
  const c = check(userId);
  if (c.isAdmin) throw new DeleteError('ADMIN');
  if (c.activeOrders) throw new DeleteError('ACTIVE_ORDERS');
  if (c.balance > 0 && !forfeitBalance) throw new DeleteError('BALANCE');

  const files = filesOf(userId);
  // AI klonlarni xizmatdan o'chiramiz (xato bo'lsa ham davom etamiz; qolgani admin panelida ko'rinadi)
  for (const v of all('SELECT * FROM voices WHERE owner_id = ?', userId)) await require('./tts/providers').removeClones(v);

  tx(() => {
    { const a = require('./avatar'); const uu = get('SELECT id, avatar FROM users WHERE id = ?', userId); if (uu) a.clear(uu); }
    run('DELETE FROM sessions WHERE user_id = ?', userId);
    run('DELETE FROM tg_accounts WHERE user_id = ?', userId);
    run('DELETE FROM api_keys WHERE user_id = ?', userId);
    run('DELETE FROM email_codes WHERE user_id = ?', userId);
    run(
      `UPDATE users SET name = ?, email = ?, phone = NULL, password_hash = ?, is_blocked = 1, balance_cents = 0,
       email_notify = 0, ref_code = NULL, display_name = NULL WHERE id = ?`,
      "O'chirilgan foydalanuvchi", `deleted-${userId}-${crypto.randomBytes(4).toString('hex')}@deleted.local`,
      'deleted:' + crypto.randomBytes(16).toString('hex'), userId,
    );
    scrub(userId);
  });
  removeFiles(files);
  return true;
}

/* ---------- Avval o'chirilgan hisoblardan qolganlar (admin panelidagi tugma) ---------- */
const deletedUsers = () => all("SELECT id FROM users WHERE email LIKE 'deleted-%@deleted.local'").map((u) => u.id);
/** Hech narsani o'chirmaydi: nechta hisob va nechta fayl qolgani */
function leftovers() {
  let users = 0; let files = 0;
  for (const id of deletedUsers()) { const n = existing(filesOf(id)).length; if (n) { users++; files += n; } }
  return { users, files };
}
function removeLeftovers() {
  let n = 0;
  for (const id of deletedUsers()) { const files = filesOf(id); tx(() => scrub(id)); n += removeFiles(files); }
  return n;
}

module.exports = { check, deleteAccount, DeleteError, leftovers, removeLeftovers, payoutDetails };
