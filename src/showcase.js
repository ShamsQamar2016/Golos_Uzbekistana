/** Namunalar: videolar va ularning ovoz variantlari. */
const { get, all } = require('./db');

const KINDS = ['human', 'ai', 'child'];

/** YouTube havolasidan video ID ni ajratadi (watch?v=, youtu.be/, shorts/, embed/). */
function youtubeId(url) {
  let u;
  try { u = new URL(String(url || '').trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else {
      const m = u.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/);
      if (m) id = m[1];
    }
  }
  return /^[A-Za-z0-9_-]{11}$/.test(id || '') ? id : null;
}

/** Variantlarni ovoz ma'lumoti bilan oladi. Ovoz faqat ochiq bo'lsa havola beriladi. */
function variantsOf(showcaseId) {
  return all(
    `SELECT sv.*, v.title AS voice_title, v.is_minor AS voice_minor,
       (v.status = 'approved' AND u.is_blocked = 0) AS voice_public
     FROM showcase_variants sv
     LEFT JOIN voices v ON v.id = sv.voice_id
     LEFT JOIN users u ON u.id = v.owner_id
     WHERE sv.showcase_id = ? ORDER BY sv.sort_order, sv.id`,
    showcaseId,
  );
}

/** Saytda ko'rsatiladigan namunalar (kamida bitta varianti borlari). */
function listPublished({ kind, limit = 50 } = {}) {
  const params = [];
  let kindSql = '';
  if (KINDS.includes(kind)) {
    kindSql = 'AND EXISTS (SELECT 1 FROM showcase_variants k WHERE k.showcase_id = s.id AND k.kind = ?)';
    params.push(kind);
  }
  params.push(limit);
  const rows = all(
    `SELECT s.* FROM showcases s
     WHERE s.is_published = 1 AND EXISTS (SELECT 1 FROM showcase_variants x WHERE x.showcase_id = s.id) ${kindSql}
     ORDER BY s.sort_order, s.id DESC LIMIT ?`,
    ...params,
  );
  return rows.map((s) => ({ ...s, variants: variantsOf(s.id) }));
}

function listAll() {
  return all('SELECT * FROM showcases ORDER BY sort_order, id DESC').map((s) => ({ ...s, variants: variantsOf(s.id) }));
}

function variant(id) {
  return get(
    `SELECT sv.*, s.is_published FROM showcase_variants sv JOIN showcases s ON s.id = sv.showcase_id WHERE sv.id = ?`,
    Number(id),
  );
}

module.exports = { KINDS, youtubeId, listPublished, listAll, variant, variantsOf };
