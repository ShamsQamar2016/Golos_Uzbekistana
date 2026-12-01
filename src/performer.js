/**
 * Diktorning saytda ko'rinadigan nomi.
 *  - O'zi yozgan «sahna nomi» (taxallus yoki to'liq ism) bo'lsa — o'sha;
 *  - bo'lmasa — ro'yxatdan o'tishdagi ismning faqat birinchi so'zi (familiya ko'rsatilmaydi);
 *  - bola ovozi — hech qanday ism ko'rsatilmaydi; afsonaviy ovoz — marhum diktorning ismi.
 */
function firstName(full) {
  return String(full || '').trim().split(/\s+/)[0] || '';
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

module.exports = { label, firstName, clean };
