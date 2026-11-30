/**
 * Buyurtmalar: pul saytda ushlab turiladi (escrow).
 *
 *   pending   — ijrochi ishlayapti (yoki tuzatish so'ralgan)
 *   delivered — natija topshirildi, mijoz REVIEW_DAYS kun ichida tekshiradi
 *   disputed  — mijoz nizo ochdi, admin hal qiladi
 *   completed — qabul qilindi (qo'lda yoki avtomatik), ijrochiga ulush o'tdi
 *   cancelled — topshirilmasdan bekor qilindi, pul to'liq qaytdi
 *   refunded  — nizo bo'yicha pul to'liq qaytarildi
 */
const { get, all, run, tx, changeBalance } = require('./db');
const config = require('./config');

class OrderError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

// Video uchun tirik diktor buyurtmasi yopilganda videoni davom ettirish yoki pulni qaytarish
function videoHook(order) {
  if (!order.video_id) return;
  try { require('./video/service').onOrderClosed(order.id); } catch (err) { console.error('video hook', order.id, err.message); }
}

/** Telegram xabarnoma (ovoz nomi bilan) */
function notify(userId, key, order, extra = {}) {
  const v = get('SELECT title FROM voices WHERE id = ?', order.voice_id);
  require('./telegram-tts').notifyUser(userId, key, {
    id: order.id, voice: v ? v.title : '', hours: order.hours, pkg: order.package || 'hourly', license: order.license, purpose: order.purpose || '—',
    share_cents: order.owner_share_cents, price_cents: order.price_cents, days: config.REVIEW_DAYS, ...extra,
  });
}

function load(id) {
  return get('SELECT * FROM orders WHERE id = ?', Number(id));
}

/** Holatni faqat kutilgan holatdan o'zgartiradi (ikki marta bosilsa ham pul ikki marta o'tmaydi). */
function transition(id, from, setSql, ...params) {
  const r = run(`UPDATE orders SET ${setSql} WHERE id = ? AND status = ?`, ...params, id, from);
  if (r.changes !== 1) throw new OrderError('BAD_STATE');
}

function deliver(order, resultPath, note) {
  tx(() => {
    transition(order.id, 'pending',
      `status = 'delivered', result_path = ?, owner_note = ?, delivered_at = datetime('now'),
       review_until = datetime('now', ?)`,
      resultPath, note || null, `+${config.REVIEW_DAYS} days`);
  });
  notify(order.buyer_id, 'n_order_delivered', order);
}

/** Mijoz qabul qiladi yoki muddat o'tadi -> ijrochiga ulush. */
function complete(order, from = 'delivered', note = null) {
  tx(() => {
    transition(order.id, from, "status = 'completed', closed_at = datetime('now'), resolution_note = COALESCE(?, resolution_note)", note);
    changeBalance(order.owner_id, order.owner_share_cents, 'earning', `#${order.id}`);
  });
  notify(order.owner_id, 'n_order_completed', order);
  try { require('./referral').onOrderCompleted(order); } catch (err) { console.error('Referal bonus:', err.message); }
  // Avtomatik qabul bo'lsa — mijozdan baho so'raymiz (o'zi qabul qilganda formani sahifada ko'radi)
  if (note === 'auto') notify(order.buyer_id, 'n_review_ask', order);
  videoHook(order);
}

function requestRevision(order, note) {
  if (order.revisions_used >= config.MAX_REVISIONS) throw new OrderError('NO_REVISIONS');
  tx(() => {
    transition(order.id, 'delivered',
      `status = 'pending', revisions_used = revisions_used + 1, revision_note = ?, due_at = datetime('now', ?)`,
      note, `+${config.DELIVERY_DAYS} days`);
  });
  notify(order.owner_id, 'n_order_revision', order, { note, due: load(order.id).due_at });
}

function openDispute(order, reason) {
  tx(() => transition(order.id, 'delivered', "status = 'disputed', dispute_reason = ?", reason));
  notify(order.owner_id, 'n_order_dispute', order);
}

/** Topshirilmagan buyurtmani bekor qilish -> pul mijozga to'liq qaytadi. */
function cancel(order, note) {
  tx(() => {
    transition(order.id, 'pending', "status = 'cancelled', owner_note = COALESCE(?, owner_note), closed_at = datetime('now')", note || null);
    changeBalance(order.buyer_id, order.price_cents, 'refund', `#${order.id}`);
  });
  notify(order.buyer_id, 'n_order_cancelled', order);
  videoHook(order);
}

/**
 * Admin nizoni hal qiladi. refundPercent: 0 — hammasi ijrochiga, 100 — hammasi mijozga.
 * Qolgan summadan ijrochiga odatdagi ulush (OWNER_SHARE_PERCENT), qolgani saytga.
 */
function resolveDispute(order, refundPercent, note) {
  const pct = Math.min(100, Math.max(0, Math.round(refundPercent)));
  const refund = Math.round((order.price_cents * pct) / 100);
  const rest = order.price_cents - refund;
  const ownerShare = Math.floor((rest * config.OWNER_SHARE_PERCENT) / 100);
  tx(() => {
    transition(order.id, 'disputed',
      `status = ?, refund_cents = ?, owner_share_cents = ?, platform_cents = ?, resolution_note = ?, closed_at = datetime('now')`,
      pct === 100 ? 'refunded' : 'completed', refund, ownerShare, rest - ownerShare, note || null);
    if (refund > 0) changeBalance(order.buyer_id, refund, 'refund', `#${order.id}`);
    if (ownerShare > 0) changeBalance(order.owner_id, ownerShare, 'earning', `#${order.id}`);
  });
  const resolved = { note: note ? '\n«' + note + '»' : '' };
  notify(order.buyer_id, 'n_order_resolved', order, resolved);
  notify(order.owner_id, 'n_order_resolved', order, resolved);
  videoHook(order);
}

/**
 * Yangi jonli buyurtma (sayt va mobil ilova uchun umumiy). Pul darhol ushlab qolinadi (escrow).
 * Xatolar: NOT_FOUND, OWN_VOICE, BAD_INPUT, MINOR_CONFIRM, INSUFFICIENT_FUNDS
 */
/** Paket narxi (sent). hourly — soatlar soni bo'yicha */
function packagePrice(basePriceCents, pkg, hours, license) {
  const p = config.ORDER_PACKAGES[pkg];
  const base = p ? Math.round(basePriceCents * p.mult) : basePriceCents * hours;
  return license === 'broadcast' ? Math.round(base * config.LICENSE_BROADCAST_MULT) : base;
}

function create({ buyerId, voiceId, hours, purpose, script, minorOk, pkg, license }) {
  const lic = license === 'broadcast' ? 'broadcast' : 'standard';
  const v = get(
    `SELECT v.* FROM voices v JOIN users u ON u.id = v.owner_id
     WHERE v.id = ? AND v.status = 'approved' AND u.is_blocked = 0`,
    Number(voiceId),
  );
  if (!v) throw new OrderError('NOT_FOUND');
  if (v.owner_id === buyerId || v.category === 'legend') throw new OrderError('OWN_VOICE');
  const packaged = Boolean(config.ORDER_PACKAGES[pkg]);
  const h = packaged ? 1 : Math.floor(Number(hours));
  const p = String(purpose || '').trim().slice(0, 300);
  const sc = String(script || '').trim().slice(0, 20000);
  if (!Number.isInteger(h) || h < 1 || h > config.MAX_ORDER_HOURS || !p) throw new OrderError('BAD_INPUT');
  // Bola ovozi: buyurtmachi matn taqiqlangan mavzularga kirmasligini tasdiqlaydi, matn majburiy
  if (v.is_minor && (!minorOk || !sc)) throw new OrderError('MINOR_CONFIRM');
  const price = packagePrice(v.price_cents, pkg, h, lic);
  const ownerShare = Math.floor((price * config.OWNER_SHARE_PERCENT) / 100);
  try {
    const id = tx(() => {
      const r = run(
        `INSERT INTO orders (voice_id, buyer_id, owner_id, hours, price_cents, owner_share_cents, platform_cents, purpose, script, due_at, package, license)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?), ?, ?)`,
        v.id, buyerId, v.owner_id, h, price, ownerShare, price - ownerShare, p, sc, `+${config.DELIVERY_DAYS} days`, packaged ? pkg : 'hourly', lic,
      );
      changeBalance(buyerId, -price, 'order', `#${r.lastInsertRowid} — ${v.title}`);
      return Number(r.lastInsertRowid);
    });
    const o = load(id);
    notify(o.owner_id, 'n_order_new', o, { due: o.due_at });
    return id;
  } catch (err) {
    if (err.code === 'INSUFFICIENT_FUNDS') throw new OrderError('INSUFFICIENT_FUNDS');
    throw err;
  }
}

/** Muddati o'tgan topshirilgan ishlarni avtomatik qabul qiladi. */
function autoAccept() {
  const due = all("SELECT * FROM orders WHERE status = 'delivered' AND review_until <= datetime('now')");
  for (const o of due) {
    try {
      complete(o, 'delivered', 'auto');
    } catch (err) {
      if (err.code !== 'BAD_STATE') console.error('autoAccept', o.id, err.message);
    }
  }
  return due.length;
}

/** Muddat eslatmalari: 24 soat qolganda ijrochiga; muddat o'tganda ikkala tomonga (bir martadan) */
function remindDeadlines() {
  const soon = all(
    `SELECT * FROM orders WHERE status = 'pending' AND reminded_at IS NULL
     AND due_at > datetime('now') AND due_at <= datetime('now', '+24 hours')`,
  );
  for (const o of soon) {
    run("UPDATE orders SET reminded_at = datetime('now') WHERE id = ?", o.id);
    notify(o.owner_id, 'n_order_due_soon', o, { due: o.due_at });
  }
  const late = all("SELECT * FROM orders WHERE status = 'pending' AND overdue_notified = 0 AND due_at <= datetime('now')");
  for (const o of late) {
    run('UPDATE orders SET overdue_notified = 1 WHERE id = ?', o.id);
    notify(o.owner_id, 'n_order_overdue_owner', o);
    notify(o.buyer_id, 'n_order_overdue_buyer', o);
  }
  return soon.length + late.length;
}

function isOverdue(order) {
  return order.status === 'pending' && order.due_at && new Date(order.due_at.replace(' ', 'T') + 'Z') < new Date();
}

module.exports = { packagePrice, remindDeadlines, create, load, deliver, complete, requestRevision, openDispute, cancel, resolveDispute, autoAccept, isOverdue, OrderError };
