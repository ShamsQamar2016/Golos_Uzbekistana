/**
 * Taklif (referal) dasturi: foydalanuvchi o'z havolasini ulashadi (sonomedia.uz/?ref=KOD).
 * Taklif qilingan odam ro'yxatdan o'tib, birinchi pullik buyurtmasi (mijoz yoki diktor sifatida) yakunlanganda,
 * taklif qilgan odamga bir martalik bonus tushadi. Bonus sayt ulushidan to'lanadi.
 */
const crypto = require('node:crypto');
const { get, run, tx, changeBalance } = require('./db');
const config = require('./config');

const BONUS = () => config.REF_BONUS_CENTS;
const MIN_ORDER = () => config.REF_MIN_ORDER_CENTS;

/** Foydalanuvchining taklif kodi (kerak bo'lganda yaratiladi) */
function codeOf(userId) {
  const u = get('SELECT ref_code FROM users WHERE id = ?', userId);
  if (u && u.ref_code) return u.ref_code;
  for (let i = 0; i < 5; i++) {
    const code = crypto.randomBytes(4).toString('hex');
    try { run('UPDATE users SET ref_code = ? WHERE id = ? AND ref_code IS NULL', code, userId); } catch { continue; }
    const again = get('SELECT ref_code FROM users WHERE id = ?', userId);
    if (again && again.ref_code) return again.ref_code;
  }
  return null;
}

const ownerOfCode = (code) => (/^[0-9a-f]{8}$/.test(String(code || '')) ? get('SELECT id FROM users WHERE ref_code = ? AND is_blocked = 0', code) : null);

/** Ro'yxatdan o'tishda: kim taklif qilganini yozib qo'yish */
function attach(newUserId, code) {
  const inviter = ownerOfCode(code);
  if (!inviter || inviter.id === newUserId) return;
  run('UPDATE users SET referred_by = ? WHERE id = ? AND referred_by IS NULL', inviter.id, newUserId);
}

/** Buyurtma yakunlanganda: mijoz yoki ijrochi taklif orqali kelgan bo'lsa — taklif qilganga bonus (bir marta) */
function onOrderCompleted(order) {
  if (!BONUS() || order.price_cents < MIN_ORDER()) return;
  for (const uid of [order.buyer_id, order.owner_id]) {
    const u = get('SELECT id, name, referred_by, ref_rewarded FROM users WHERE id = ?', uid);
    if (!u || !u.referred_by || u.ref_rewarded) continue;
    let paid = false;
    tx(() => {
      const r = run('UPDATE users SET ref_rewarded = 1 WHERE id = ? AND ref_rewarded = 0', u.id);
      if (r.changes !== 1) return;
      changeBalance(u.referred_by, BONUS(), 'ref_bonus', `#${order.id}`);
      paid = true;
    });
    if (paid) {
      require('./telegram-tts').notifyUser(u.referred_by, 'n_ref_bonus', { name: u.name.split(/\s+/)[0], bonus_cents: BONUS() });
    }
  }
}

function stats(userId) {
  return {
    invited: get('SELECT COUNT(*) AS n FROM users WHERE referred_by = ?', userId).n,
    rewarded: get('SELECT COUNT(*) AS n FROM users WHERE referred_by = ? AND ref_rewarded = 1', userId).n,
    earned: get("SELECT COALESCE(SUM(amount_cents), 0) AS s FROM transactions WHERE user_id = ? AND type = 'ref_bonus'", userId).s,
  };
}

module.exports = { codeOf, attach, onOrderCompleted, stats, ownerOfCode };
