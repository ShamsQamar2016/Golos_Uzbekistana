/**
 * Tayyor bo'lmagan yoki bo'sh bo'limlar menyuda, sayt xaritasida va matnlarda ko'rsatilmaydi.
 * O'zi qaytadi: kalit qo'yilsa, musiqa yuklansa yoki bo'limda birinchi ovoz/namuna paydo bo'lsa.
 */
const { get } = require('./db');

let cache = null;
function compute() {
  const n = (sql, ...p) => { try { return get(sql, ...p).n > 0; } catch { return false; } };
  const cat = (c) => n("SELECT COUNT(*) AS n FROM voices v JOIN users u ON u.id = v.owner_id WHERE v.status = 'approved' AND u.is_blocked = 0 AND v.category = ?", c);
  return {
    calls: Boolean(process.env.OPENAI_API_KEY) && require('./callcenter').enabled(),
    famous: cat('famous'),
    retro: cat('retro'),
    works: (() => { try { return require('./works').list().length > 0; } catch { return false; } })(),
    showcase: n('SELECT COUNT(*) AS n FROM showcases s WHERE s.is_published = 1 AND EXISTS (SELECT 1 FROM showcase_variants x WHERE x.showcase_id = s.id)'),
    music: (() => { try { return require('./video/service').musicFiles(null).length > 0; } catch { return false; } })(),
  };
}
/** Bir daqiqaga eslab qolinadi (har sahifada bazani so'ramaslik uchun) */
function features() {
  if (!cache || Date.now() - cache.at > 60 * 1000) cache = { at: Date.now(), v: compute() };
  return cache.v;
}
const reset = () => { cache = null; };

module.exports = { features, reset };
