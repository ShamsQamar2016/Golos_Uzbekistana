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

module.exports = { label, firstName, clean };
