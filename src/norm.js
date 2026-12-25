/** Qidiruv va solishtirish uchun matn: kichik harf, kirill -> lotin, tutuq belgilarsiz («Илиқ» = «Iliq» = «ILIQ»). */
const CYR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p',
  р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 's', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: 'o', қ: 'q', ғ: 'g', ҳ: 'h' };
const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[\u0400-\u04ff]/g, (c) => (c in CYR ? CYR[c] : ' '))
  .replace(/['`ʻʼ‘’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** Bitta so'z (bo'shliqsiz) */
const word = (s) => norm(s).replace(/ /g, '');

module.exports = { norm, word };
