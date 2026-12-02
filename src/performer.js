/**
 * Diktorning saytda ko'rinadigan nomi.
 *  - O'zi yozgan «sahna nomi» (taxallus yoki to'liq ism) bo'lsa — o'sha;
 *  - bo'lmasa — ro'yxatdan o'tishdagi ismning faqat birinchi so'zi (familiya ko'rsatilmaydi);
 *  - bola ovozi — hech qanday ism ko'rsatilmaydi; afsonaviy ovoz — marhum diktorning ismi.
 */
// Familiya va otasining ismi qo'shimchalari (lotin va kirill): Karimov/Karimova, Aliyev/Aliyeva, Rahimzoda,
// Kovalevskiy/-skaya; Karimovich/Karimovna, Karim o'g'li / qizi
const SURNAME = /(ov|ova|yev|yeva|ev|eva|skiy|skaya|sky|zoda|zade|ов|ова|ев|ева|ёв|ёва|ский|ская|зода|заде)$/i;
const PATRONYMIC = /(ovich|ovna|evich|evna|yevich|yevna|ович|овна|евич|евна|o['‘’ʻ`]?g['‘’ʻ`]?li|qizi|ўғли|угли|қизи|кизи)$/i;
const looksLikeSurname = (w) => w.length > 4 && SURNAME.test(w);

/**
 * Ism-familiyadan faqat ismni ajratadi. Odamlar «Ism Familiya» ham, «Familiya Ism» ham yozadi —
 * shuning uchun familiya va otasining ismiga o'xshamaydigan birinchi so'z olinadi.
 */
function firstName(full) {
  const words = String(full || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  const name = words.find((w) => !looksLikeSurname(w) && !PATRONYMIC.test(w) && !/^(o['‘’ʻ`]?g['‘’ʻ`]?li|qizi|ўғли|қизи)$/i.test(w));
  // Faqat familiya yozilgan bo'lsa (masalan, «Салахов») — hech narsa ko'rsatmaymiz, kartochkada ovoz nomi chiqadi
  return name || '';
}

/** row: owner_name, owner_display (yoki display_name), is_minor, category, legend_name */
function label(row) {
  if (!row) return '';
  if (row.is_minor) return '';
  if (row.category === 'legend') return row.legend_name || '';
  const d = String(row.owner_display || row.display_name || '').trim();
  return d || firstName(row.owner_name || row.name);
}

/** Sahna nomini tekshirish: 2–40 belgi, harflar, raqamlar, bo'sh joy va . - ' ` belgilari */
function clean(input) {
  const s = String(input || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!s) return { value: null };
  if (s.length < 2 || !/^[\p{L}\p{N} .'`ʻʼ‘’-]+$/u.test(s)) return { error: 'perf.err_name' };
  return { value: s };
}

/* ---------- Ism o'zgarishlari: adminga kuniga bitta xulosa ---------- */
function db() { return require('./db'); }
function ensureTable() {
  db().db.exec(`CREATE TABLE IF NOT EXISTS name_changes (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, prev TEXT, next TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
}
function logChange(userId, prev, next) {
  ensureTable();
  db().run('INSERT INTO name_changes (user_id, prev, next) VALUES (?, ?, ?)', userId, prev || null, next || null);
}

/**
 * Kunlik xulosa: Toshkent vaqti bilan soat 20:00 dan keyin, kuniga bir marta, yangi o'zgarishlar bo'lsa.
 * force — vaqtni kutmasdan yuborish (sinov uchun).
 */
function sendDigest({ force } = {}) {
  ensureTable();
  const { get, all, run } = db();
  const tashkent = new Date(Date.now() + 5 * 3600 * 1000);
  const today = tashkent.toISOString().slice(0, 10);
  const last = get("SELECT value FROM settings WHERE key = 'name_digest_day'");
  if (!force && (tashkent.getUTCHours() < 20 || (last && last.value === today))) return 0;
  const lastId = Number((get("SELECT value FROM settings WHERE key = 'name_digest_id'") || {}).value || 0);
  const rows = all(`SELECT c.*, u.name, u.email FROM name_changes c JOIN users u ON u.id = c.user_id WHERE c.id > ? ORDER BY c.id`, lastId);
  const save = (k, v) => run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, String(v));
  save('name_digest_day', today);
  if (!rows.length) return 0;
  // Bir odam kun davomida bir necha marta o'zgartirgan bo'lsa — birinchi va oxirgi holat
  const byUser = new Map();
  for (const r of rows) {
    const x = byUser.get(r.user_id);
    if (x) x.next = r.next; else byUser.set(r.user_id, { ...r });
  }
  const site = require('./config').PUBLIC_URL || '';
  const list = [...byUser.values()];
  const lines = list.slice(0, 30).map((r) => `• «${r.prev || '—'}» → «${r.next || '(faqat ism)'}» — ${r.name} · ${site}/diktor/${r.user_id}`);
  if (list.length > 30) lines.push(`… va yana ${list.length - 30} ta`);
  require('./telegram').notifyAdmin(`🪪 Bugun ${list.length} kishi saytdagi ismini o'zgartirdi. Begona yoki taniqli odam ismi bo'lsa — tuzating:\n${lines.join('\n')}`);
  save('name_digest_id', rows[rows.length - 1].id);
  return list.length;
}

/**
 * «Diktor», «radio boshlovchi», «sharhlovchi» kabi kasb nomlari — faqat Taniqli (hujjat bilan tasdiqlangan) ovozlar uchun.
 * Oddiy ovoz nomida va oddiy foydalanuvchining sahna nomida ishlatib bo'lmaydi.
 */
const RESERVED = /(diktor|диктор|boshlovchi|бошловчи|ведущ|sharhlovchi|шарҳловчи|шарховчи|комментатор|kommentator|announcer)/i;
const reservedWord = (text) => RESERVED.test(String(text || ''));
/** Foydalanuvchida tasdiqlangan Taniqli ovoz bormi (unga kasb nomi ruxsat) */
function isVerifiedPro(userId) {
  const { get } = require('./db');
  return Boolean(get("SELECT 1 AS x FROM voices WHERE owner_id = ? AND category = 'famous' AND status IN ('approved', 'hidden')", Number(userId) || 0));
}

module.exports = { label, firstName, clean, logChange, sendDigest, reservedWord, isVerifiedPro };
