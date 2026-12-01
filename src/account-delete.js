/**
 * Hisobni o'chirish (Google Play talabi: ilova ichida va veb sahifada).
 *  - Faol buyurtmalar (bajarilmoqda / topshirilgan / nizo) bo'lsa — avval ular yakunlanishi kerak.
 *  - Balansda pul bo'lsa — foydalanuvchi undan voz kechishini tasdiqlaydi (yoki avval yechib oladi).
 *  - Shaxsiy ma'lumotlar o'chiriladi (ism, email, telefon, Telegram, sessiyalar), ovozlar yashiriladi,
 *    ovoz yozuvlari va hujjatlar diskdan o'chiriladi, AI klon o'chiriladi.
 *  - Buyurtma va to'lovlar tarixi buxgalteriya uchun anonim holda qoladi (Maxfiylik siyosatiga muvofiq).
 */
const fs = require('node:fs');
const crypto = require('node:crypto');
const { get, all, run, tx } = require('./db');
const { absPath } = require('./uploads');

class DeleteError extends Error {
  constructor(code) { super(code); this.code = code; }
}

function check(userId) {
  const active = get(
    "SELECT COUNT(*) AS n FROM orders WHERE (buyer_id = ? OR owner_id = ?) AND status IN ('pending', 'delivered', 'disputed')",
    userId, userId,
  ).n;
  const u = get('SELECT balance_cents, role FROM users WHERE id = ?', userId);
  return { activeOrders: active, balance: u ? u.balance_cents : 0, isAdmin: u && u.role === 'admin' };
}

async function deleteAccount(userId, { forfeitBalance } = {}) {
  const c = check(userId);
  if (c.isAdmin) throw new DeleteError('ADMIN');
  if (c.activeOrders) throw new DeleteError('ACTIVE_ORDERS');
  if (c.balance > 0 && !forfeitBalance) throw new DeleteError('BALANCE');

  const voices = all('SELECT * FROM voices WHERE owner_id = ?', userId);
  const files = [];
  for (const v of voices) {
    files.push(v.sample_path, v.consent_path, v.doc_path, v.doc2_path, v.doc3_path, v.doc4_path);
    for (const d of all('SELECT path FROM voice_demos WHERE voice_id = ?', v.id)) files.push(d.path);
  }
  // AI klonlarni xizmatdan o'chiramiz (xato bo'lsa ham davom etamiz)
  for (const v of voices.filter((x) => x.provider_voice_id)) {
    try { await require('./tts/providers').current().removeVoice(v.provider_voice_id); } catch (err) { console.error('Klon o\'chirilmadi:', err.message); }
  }

  tx(() => {
    for (const v of voices) {
      run("UPDATE voices SET status = 'hidden', ai_enabled = 0, ai_consent = 0, provider_voice_id = NULL, description = '' WHERE id = ?", v.id);
      run('DELETE FROM voice_demos WHERE voice_id = ?', v.id);
    }
    { const a = require('./avatar'); const uu = get('SELECT id, avatar FROM users WHERE id = ?', userId); if (uu) a.clear(uu); }
    run('DELETE FROM sessions WHERE user_id = ?', userId);
    run('DELETE FROM tg_accounts WHERE user_id = ?', userId);
    run('DELETE FROM api_keys WHERE user_id = ?', userId);
    run(
      `UPDATE users SET name = ?, email = ?, phone = NULL, password_hash = ?, is_blocked = 1, balance_cents = 0,
       email_notify = 0, ref_code = NULL WHERE id = ?`,
      "O'chirilgan foydalanuvchi", `deleted-${userId}-${crypto.randomBytes(4).toString('hex')}@deleted.local`,
      'deleted:' + crypto.randomBytes(16).toString('hex'), userId,
    );
  });
  for (const f of files.filter(Boolean)) {
    try { fs.rmSync(absPath(f), { force: true }); } catch { /* fayl yo'q bo'lsa ham mayli */ }
  }
  return true;
}

module.exports = { check, deleteAccount, DeleteError };
