/**
 * Balansni onlayn to'ldirish: Payme (Merchant API, JSON-RPC) va Click (SHOP API: Prepare/Complete).
 *
 * Mijoz so'mda to'laydi, balans dollarda yuritiladi: kurs — Markaziy bank (cbu.uz) kursi, har 6 soatda yangilanadi.
 * USD_UZS_RATE berilsa — o'sha qat'iy kurs ishlatiladi. To'lov tasdiqlangandagina balansga pul tushadi.
 *
 * Sozlamalar (Render → Environment):
 *   Payme: PAYME_MERCHANT_ID, PAYME_KEY (kassa kaliti), PAYME_TEST=1 — test muhit (checkout.test.paycom.uz)
 *   Click: CLICK_SERVICE_ID, CLICK_MERCHANT_ID, CLICK_SECRET_KEY
 *   Fiskal chek (Payme): PAYME_IKPU (MXIK kodi), PAYME_PACKAGE_CODE, PAYME_VAT (QQS foizi, standart 12)
 */
const crypto = require('node:crypto');
const { get, run, tx, changeBalance } = require('./db');
const config = require('./config');

const MIN_UZS = Number(process.env.TOPUP_MIN_UZS) || 10000;
const MAX_UZS = Number(process.env.TOPUP_MAX_UZS) || 10000000;
const PAYME_TIMEOUT_MS = 12 * 3600 * 1000; // Payme talabi: 12 soatda yakunlanmagan tranzaksiya bekor qilinadi

const payme = {
  enabled: () => Boolean(process.env.PAYME_MERCHANT_ID && process.env.PAYME_KEY),
  // Test muhit (PAYME_TEST=1): test kartalari haqiqiy pul emas, shuning uchun to'ldirish faqat admin hisobi uchun ochiq
  testMode: () => process.env.PAYME_TEST === '1',
  openFor: (user) => payme.enabled() && (!payme.testMode() || Boolean(user && user.role === 'admin')),
  checkoutBase: () => (payme.testMode() ? 'https://checkout.test.paycom.uz' : 'https://checkout.paycom.uz'),
};
const click = {
  enabled: () => Boolean(process.env.CLICK_SERVICE_ID && process.env.CLICK_MERCHANT_ID && process.env.CLICK_SECRET_KEY),
};
/** Shu foydalanuvchi (berilmasa — oddiy mijoz) onlayn to'ldira oladimi */
const anyEnabled = (user) => payme.openFor(user) || click.enabled();

/* ---------- Valyuta kursi ---------- */
let rateCache = { value: 0, at: 0 };
async function refreshRate() {
  try {
    const res = await fetch('https://cbu.uz/uz/arkhiv-kursov-valyut/json/USD/', { signal: AbortSignal.timeout(10000) });
    const json = await res.json();
    const r = Number(String((json[0] || {}).Rate || '').replace(',', '.'));
    if (r > 1000) {
      rateCache = { value: r, at: Date.now(), tried: Date.now() };
      run("INSERT INTO settings (key, value) VALUES ('usd_uzs_rate', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", String(r));
    }
  } catch (err) {
    console.error('Valyuta kursi (cbu.uz):', err.message);
  }
}
/** 1 USD necha so'm. 0 — kurs noma'lum (to'lov vaqtincha o'chiq) */
function rate() {
  const fixed = Number(process.env.USD_UZS_RATE);
  if (fixed > 0) return fixed;
  // Har sahifada chaqiriladi: kursni 6 soatda bir yangilaymiz, xato bo'lsa 10 daqiqadan keyin qayta urinamiz
  if (Date.now() - rateCache.at > 6 * 3600 * 1000 && Date.now() - (rateCache.tried || 0) > 10 * 60 * 1000) {
    rateCache.tried = Date.now();
    refreshRate();
  }
  if (rateCache.value) return rateCache.value;
  const saved = get("SELECT value FROM settings WHERE key = 'usd_uzs_rate'");
  return saved ? Number(saved.value) : 0;
}
const uzsToCents = (uzs, r) => Math.floor((uzs / r) * 100);

/* ---------- To'ldirish so'rovi ---------- */
class PayError extends Error {
  constructor(code) { super(code); this.code = code; }
}

const userById = (id) => get('SELECT id, role FROM users WHERE id = ?', Number(id) || 0);

function createTopup(userId, provider, amountUzs) {
  const amount = Math.round(Number(amountUzs));
  if (!['payme', 'click'].includes(provider) || !(provider === 'payme' ? payme.openFor(userById(userId)) : click.enabled())) throw new PayError('PROVIDER_OFF');
  if (!(amount >= MIN_UZS && amount <= MAX_UZS)) throw new PayError('BAD_AMOUNT');
  const r = rate();
  if (!r) throw new PayError('NO_RATE');
  const res = run(
    "INSERT INTO topups (user_id, provider, amount_uzs, usd_cents, rate, state) VALUES (?, ?, ?, ?, ?, 'new')",
    userId, provider, amount, uzsToCents(amount, r), r,
  );
  return Number(res.lastInsertRowid);
}

function checkoutUrl(topup, returnUrl, lang) {
  if (topup.provider === 'payme') {
    const params = `m=${process.env.PAYME_MERCHANT_ID};ac.order_id=${topup.id};a=${topup.amount_uzs * 100};c=${returnUrl};l=${lang === 'ru' ? 'ru' : 'uz'}`;
    return `${payme.checkoutBase()}/${Buffer.from(params).toString('base64')}`;
  }
  const q = new URLSearchParams({
    service_id: process.env.CLICK_SERVICE_ID, merchant_id: process.env.CLICK_MERCHANT_ID,
    amount: topup.amount_uzs.toFixed(2), transaction_param: String(topup.id), return_url: returnUrl,
  });
  return 'https://my.click.uz/services/pay?' + q.toString();
}

/** Balansga yozish (bir marta). Ichki tx ichida chaqiriladi */
function credit(t) {
  changeBalance(t.user_id, t.usd_cents, 'topup', `${t.provider === 'payme' ? 'Payme' : 'Click'} #${t.id} · ${t.amount_uzs} so'm`);
}
function notifyPaid(t) {
  require('./telegram-tts').notifyUser(t.user_id, 'n_topup', { amount: t.amount_uzs.toLocaleString('ru-RU'), sum_cents: t.usd_cents });
}

/* =====================================================================
 * Payme Merchant API (JSON-RPC 2.0). Payme serverimizga POST qiladi.
 * ===================================================================== */
const PE = {
  AUTH: { code: -32504, message: 'Insufficient privileges' },
  METHOD: { code: -32601, message: 'Method not found' },
  PARSE: { code: -32700, message: 'Parse error' },
  AMOUNT: { code: -31001, message: { uz: "Noto'g'ri summa", ru: 'Неверная сумма', en: 'Incorrect amount' } },
  ORDER: { code: -31050, message: { uz: "To'lov topilmadi", ru: 'Заказ не найден', en: 'Order not found' }, data: 'order_id' },
  BUSY: { code: -31051, message: { uz: "Bu to'lov boshqa tranzaksiyada", ru: 'Заказ занят другой транзакцией', en: 'Order is busy' }, data: 'order_id' },
  TRANS: { code: -31003, message: { uz: 'Tranzaksiya topilmadi', ru: 'Транзакция не найдена', en: 'Transaction not found' } },
  CANT: { code: -31008, message: { uz: 'Amalni bajarib bo\'lmaydi', ru: 'Невозможно выполнить операцию', en: 'Unable to perform' } },
  NOCANCEL: { code: -31007, message: { uz: 'Bekor qilib bo\'lmaydi', ru: 'Невозможно отменить', en: 'Unable to cancel' } },
};

/* Payme kabinetida kalit almashtirilsa, Payme ChangePassword orqali yangisini yuboradi.
 * Yangi kalit bazada saqlanadi va shundan keyin FAQAT u qabul qilinadi (Payme talabi: eski kalit -32504).
 * Render'da PAYME_KEY o'zgartirilsa (masalan, test kalitidan asosiy kalitga), bazadagi yozuv e'tiborsiz qoladi. */
const sha = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
function storedKey() {
  const row = get("SELECT value FROM settings WHERE key = 'payme_key_changed'");
  if (!row) return '';
  try {
    const v = JSON.parse(row.value);
    return v.env === sha(process.env.PAYME_KEY || '') ? String(v.key || '') : '';
  } catch { return ''; }
}
// Bir martalik: песочница ChangePassword sinovi yozgan tasodifiy kalitni tozalash (kabinetdagi test_key yana ishlasin)
try {
  if (!get("SELECT 1 FROM settings WHERE key = 'mig_payme_key_reset2'")) {
    run("DELETE FROM settings WHERE key = 'payme_key_changed'");
    run("INSERT OR IGNORE INTO settings (key, value) VALUES ('mig_payme_key_reset2', '1')");
  }
} catch (err) { console.error('Payme kalit migratsiyasi:', err.message); }
const sameKey = (want, got) => {
  const a = Buffer.from(String(want || '')); const b = Buffer.from(String(got || ''));
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
};
function paymeAuthOk(header) {
  const m = String(header || '').match(/^Basic\s+(.+)$/i);
  if (!m) return false;
  const raw = Buffer.from(m[1], 'base64').toString();
  const i = raw.indexOf(':');
  const login = i < 0 ? raw : raw.slice(0, i);
  const key = i < 0 ? '' : raw.slice(i + 1);
  const current = storedKey() || process.env.PAYME_KEY;
  return login === 'Paycom' && sameKey(current, key);
}

const byPaymeId = (id) => get("SELECT * FROM topups WHERE provider = 'payme' AND ext_id = ?", String(id));
const transInfo = (t) => ({
  create_time: t.create_time || 0, perform_time: t.perform_time || 0, cancel_time: t.cancel_time || 0,
  transaction: String(t.id), state: t.pstate, reason: t.reason === null || t.reason === undefined ? null : t.reason,
});

function paymeReceiptDetail(t) {
  if (!process.env.PAYME_IKPU) return undefined;
  return {
    receipt_type: 0,
    items: [{
      title: 'Golos Uzbekistana: balansni to\'ldirish',
      price: t.amount_uzs * 100, count: 1,
      code: process.env.PAYME_IKPU, package_code: process.env.PAYME_PACKAGE_CODE || '',
      vat_percent: process.env.PAYME_VAT !== undefined ? Number(process.env.PAYME_VAT) : 12, // QQS to'lovchisi: 12%
    }],
  };
}

function findOrder(account, amount) {
  const t = get("SELECT * FROM topups WHERE id = ? AND provider = 'payme'", Number((account || {}).order_id));
  if (!t || !payme.openFor(userById(t.user_id))) return { err: PE.ORDER };
  if (Number(amount) !== t.amount_uzs * 100) return { err: PE.AMOUNT };
  return { t };
}

/** Bitta JSON-RPC so'rovni bajaradi -> { result } yoki { error } */
function paymeHandle(method, p = {}) {
  const now = Date.now();
  switch (method) {
    case 'CheckPerformTransaction': {
      const { t, err } = findOrder(p.account, p.amount);
      if (err) return { error: err };
      if (t.state !== 'new') return { error: PE.BUSY };
      return { result: { allow: true, detail: paymeReceiptDetail(t) } };
    }
    case 'CreateTransaction': {
      const existing = byPaymeId(p.id);
      if (existing) {
        if (existing.pstate !== 1) return { error: PE.CANT };
        if (now - existing.create_time > PAYME_TIMEOUT_MS) {
          run("UPDATE topups SET pstate = -1, state = 'cancelled', reason = 4, cancel_time = ? WHERE id = ?", now, existing.id);
          return { error: PE.CANT };
        }
        return { result: { create_time: existing.create_time, transaction: String(existing.id), state: 1 } };
      }
      const { t, err } = findOrder(p.account, p.amount);
      if (err) return { error: err };
      if (t.state !== 'new') return { error: PE.BUSY };
      run("UPDATE topups SET ext_id = ?, pstate = 1, state = 'pending', create_time = ? WHERE id = ?", String(p.id), Number(p.time) || now, t.id);
      return { result: { create_time: Number(p.time) || now, transaction: String(t.id), state: 1 } };
    }
    case 'PerformTransaction': {
      const t = byPaymeId(p.id);
      if (!t) return { error: PE.TRANS };
      if (t.pstate === 2) return { result: { transaction: String(t.id), perform_time: t.perform_time, state: 2 } };
      if (t.pstate !== 1 || !payme.openFor(userById(t.user_id))) return { error: PE.CANT };
      if (now - t.create_time > PAYME_TIMEOUT_MS) {
        run("UPDATE topups SET pstate = -1, state = 'cancelled', reason = 4, cancel_time = ? WHERE id = ?", now, t.id);
        return { error: PE.CANT };
      }
      let paid = false;
      tx(() => {
        const r = run("UPDATE topups SET pstate = 2, state = 'paid', perform_time = ?, paid_at = datetime('now') WHERE id = ? AND pstate = 1", now, t.id);
        if (r.changes === 1) { credit(t); paid = true; }
      });
      if (paid) notifyPaid(t);
      const fresh = get('SELECT * FROM topups WHERE id = ?', t.id);
      return { result: { transaction: String(t.id), perform_time: fresh.perform_time, state: 2 } };
    }
    case 'CancelTransaction': {
      const t = byPaymeId(p.id);
      if (!t) return { error: PE.TRANS };
      if (t.pstate === -1 || t.pstate === -2) return { result: { transaction: String(t.id), cancel_time: t.cancel_time, state: t.pstate } };
      if (t.pstate === 1) {
        run("UPDATE topups SET pstate = -1, state = 'cancelled', reason = ?, cancel_time = ? WHERE id = ?", Number(p.reason) || null, now, t.id);
        return { result: { transaction: String(t.id), cancel_time: now, state: -1 } };
      }
      // To'langanidan keyin bekor qilish: pul hali sarflanmagan bo'lsa — balansdan qaytarib olinadi
      let ok = false;
      try {
        tx(() => {
          changeBalance(t.user_id, -t.usd_cents, 'topup_refund', `Payme #${t.id}`);
          run("UPDATE topups SET pstate = -2, state = 'refunded', reason = ?, cancel_time = ? WHERE id = ?", Number(p.reason) || null, now, t.id);
          ok = true;
        });
      } catch { ok = false; }
      if (!ok) return { error: PE.NOCANCEL };
      return { result: { transaction: String(t.id), cancel_time: now, state: -2 } };
    }
    case 'CheckTransaction': {
      const t = byPaymeId(p.id);
      if (!t) return { error: PE.TRANS };
      return { result: transInfo(t) };
    }
    case 'GetStatement': {
      const { all } = require('./db');
      const rows = all("SELECT * FROM topups WHERE provider = 'payme' AND ext_id IS NOT NULL AND create_time BETWEEN ? AND ? ORDER BY create_time",
        Number(p.from) || 0, Number(p.to) || now);
      return {
        result: {
          transactions: rows.map((t) => ({
            id: t.ext_id, time: t.create_time, amount: t.amount_uzs * 100, account: { order_id: String(t.id) },
            ...transInfo(t),
          })),
        },
      };
    }
    case 'ChangePassword': {
      const pw = String(p.password || '');
      if (pw.length < 8 || pw.length > 200) return { error: { code: -32400, message: 'Invalid password' } };
      run("INSERT INTO settings (key, value) VALUES ('payme_key_changed', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        JSON.stringify({ env: sha(process.env.PAYME_KEY || ''), key: pw }));
      return { result: { success: true } };
    }
    case 'SetFiscalData':
      return { result: { success: true } };
    default:
      return { error: PE.METHOD };
  }
}

/* =====================================================================
 * Click SHOP API: Prepare (action=0) va Complete (action=1).
 * ===================================================================== */
function clickSignOk(b, withPrepareId) {
  const parts = [b.click_trans_id, b.service_id, process.env.CLICK_SECRET_KEY, b.merchant_trans_id];
  if (withPrepareId) parts.push(b.merchant_prepare_id);
  parts.push(b.amount, b.action, b.sign_time);
  const want = crypto.createHash('md5').update(parts.map((x) => String(x === undefined ? '' : x)).join('')).digest('hex');
  return want === String(b.sign_string || '').toLowerCase();
}
const CE = {
  OK: [0, 'Success'], SIGN: [-1, 'SIGN CHECK FAILED!'], AMOUNT: [-2, 'Incorrect parameter amount'], ACTION: [-3, 'Action not found'],
  PAID: [-4, 'Already paid'], ORDER: [-5, 'User does not exist'], TRANS: [-6, 'Transaction does not exist'],
  UPDATE: [-7, 'Failed to update user'], REQ: [-8, 'Error in request from click'], CANCELLED: [-9, 'Transaction cancelled'],
};

function clickHandle(b, step) {
  const base = { click_trans_id: b.click_trans_id, merchant_trans_id: b.merchant_trans_id };
  const out = (e, extra = {}) => ({ ...base, ...extra, error: e[0], error_note: e[1] });
  if (!b.click_trans_id || !b.merchant_trans_id || !b.sign_string) return out(CE.REQ);
  if (String(b.service_id) !== String(process.env.CLICK_SERVICE_ID)) return out(CE.REQ);
  if (!clickSignOk(b, step === 'complete')) return out(CE.SIGN);
  if (String(b.action) !== (step === 'prepare' ? '0' : '1')) return out(CE.ACTION);
  const t = get("SELECT * FROM topups WHERE id = ? AND provider = 'click'", Number(b.merchant_trans_id));
  if (!t) return out(CE.ORDER);
  if (Math.abs(Number(b.amount) - t.amount_uzs) > 0.01) return out(CE.AMOUNT);

  if (step === 'prepare') {
    if (t.state === 'paid') return out(CE.PAID);
    if (t.state === 'cancelled') return out(CE.CANCELLED);
    if (t.ext_id && t.ext_id !== String(b.click_trans_id)) return out(CE.PAID);
    run("UPDATE topups SET ext_id = ?, state = 'pending' WHERE id = ?", String(b.click_trans_id), t.id);
    return out(CE.OK, { merchant_prepare_id: t.id });
  }
  // complete
  if (String(b.merchant_prepare_id) !== String(t.id) || t.ext_id !== String(b.click_trans_id)) return out(CE.TRANS);
  if (t.state === 'paid') return out(CE.PAID, { merchant_confirm_id: t.id });
  if (t.state === 'cancelled') return out(CE.CANCELLED);
  if (Number(b.error) < 0) {
    run("UPDATE topups SET state = 'cancelled', reason = ? WHERE id = ?", Number(b.error), t.id);
    return out(CE.CANCELLED);
  }
  let paid = false;
  try {
    tx(() => {
      const r = run("UPDATE topups SET state = 'paid', paid_at = datetime('now') WHERE id = ? AND state = 'pending'", t.id);
      if (r.changes === 1) { credit(t); paid = true; }
    });
  } catch (err) {
    console.error('Click complete:', err.message);
    return out(CE.UPDATE);
  }
  if (paid) notifyPaid(t);
  return out(CE.OK, { merchant_confirm_id: t.id });
}

module.exports = {
  payme, click, anyEnabled, rate, refreshRate, createTopup, checkoutUrl, paymeAuthOk, paymeHandle, clickHandle,
  PE, PayError, MIN_UZS, MAX_UZS, uzsToCents,
};
