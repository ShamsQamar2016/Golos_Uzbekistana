/**
 * Baho va sharhlar: mijoz yakunlangan jonli buyurtmadan keyin 1–5 yulduz va izoh qoldiradi.
 * Ovoz egasi javob yozishi mumkin; admin nomaqbul sharhni yashiradi.
 * O'rtacha baho voices.rating_sum / rating_count da saqlanadi (katalogda tez ko'rsatish uchun).
 */
const { get, all, run, tx } = require('./db');

class ReviewError extends Error {
  constructor(code) { super(code); this.code = code; }
}

function recompute(voiceId) {
  const r = get('SELECT COUNT(*) AS n, COALESCE(SUM(rating), 0) AS s FROM reviews WHERE voice_id = ? AND hidden = 0', voiceId);
  run('UPDATE voices SET rating_count = ?, rating_sum = ? WHERE id = ?', r.n, r.s, voiceId);
}

/** Buyurtmachi baho qoldira oladimi */
function canReview(order, userId) {
  return order && order.buyer_id === userId && order.status === 'completed' && !get('SELECT id FROM reviews WHERE order_id = ?', order.id);
}

function add({ order, userId, rating, text }) {
  const r = Math.round(Number(rating));
  if (!(r >= 1 && r <= 5)) throw new ReviewError('BAD_RATING');
  if (!canReview(order, userId)) throw new ReviewError('NOT_ALLOWED');
  const body = String(text || '').trim().slice(0, 1000);
  tx(() => {
    run('INSERT INTO reviews (order_id, voice_id, buyer_id, rating, text) VALUES (?, ?, ?, ?, ?)', order.id, order.voice_id, userId, r, body || null);
    recompute(order.voice_id);
  });
  const v = get('SELECT title FROM voices WHERE id = ?', order.voice_id);
  require('./telegram-tts').notifyUser(order.owner_id, 'n_review_new', {
    id: order.id, voice: v ? v.title : '', stars: '⭐'.repeat(r), text: body ? '\n«' + body.slice(0, 300) + '»' : '',
  });
}

/** Ovoz egasining javobi (bir marta, keyin tahrirlash mumkin) */
function reply({ reviewId, ownerId, text }) {
  const rv = get('SELECT r.id FROM reviews r JOIN voices v ON v.id = r.voice_id WHERE r.id = ? AND v.owner_id = ?', Number(reviewId), ownerId);
  if (!rv) throw new ReviewError('NOT_ALLOWED');
  run("UPDATE reviews SET reply = ?, replied_at = datetime('now') WHERE id = ?", String(text || '').trim().slice(0, 1000) || null, rv.id);
}

function setHidden(reviewId, hidden) {
  const rv = get('SELECT voice_id FROM reviews WHERE id = ?', Number(reviewId));
  if (!rv) return;
  run('UPDATE reviews SET hidden = ? WHERE id = ?', hidden ? 1 : 0, Number(reviewId));
  recompute(rv.voice_id);
}

/** Ovoz sahifasi uchun: mijozning ismi qisqartirib ko'rsatiladi ("Alisher K.") */
function forVoice(voiceId, limit = 20) {
  return all(
    `SELECT r.*, u.name AS buyer_name FROM reviews r JOIN users u ON u.id = r.buyer_id
     WHERE r.voice_id = ? AND r.hidden = 0 ORDER BY r.id DESC LIMIT ?`, voiceId, limit,
  ).map((r) => ({ ...r, buyer_name: shortName(r.buyer_name) }));
}
function shortName(name) {
  const p = String(name || '').trim().split(/\s+/);
  return p.length > 1 ? `${p[0]} ${p[1].charAt(0)}.` : p[0] || '—';
}

/** Buyurtmalar ro'yxati uchun: order_id -> sharh */
function byOrders(orderIds) {
  if (!orderIds.length) return {};
  const rows = all(`SELECT * FROM reviews WHERE order_id IN (${orderIds.map(() => '?').join(',')})`, ...orderIds);
  return Object.fromEntries(rows.map((r) => [r.order_id, r]));
}

module.exports = { add, reply, setHidden, forVoice, byOrders, canReview, recompute, shortName, ReviewError };
