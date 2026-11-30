/**
 * Bitta ovozga bir nechta demo: "Reklama", "Hikoya", "Rasmiy" va h.k. (asosiy namunadan tashqari, 5 tagacha).
 * Mijoz ovozni turli uslubda eshitib, tezroq tanlaydi.
 */
const fs = require('node:fs');
const { get, all, run } = require('./db');
const { absPath } = require('./uploads');

const MAX = 5;
const KINDS = ['ad', 'story', 'official', 'kids', 'ivr', 'other'];
const MIN_SEC = 5;
const MAX_SEC = 180;

class DemoError extends Error {
  constructor(code) { super(code); this.code = code; }
}

const list = (voiceId) => all('SELECT * FROM voice_demos WHERE voice_id = ? ORDER BY id', voiceId);
const count = (voiceId) => get('SELECT COUNT(*) AS n FROM voice_demos WHERE voice_id = ?', voiceId).n;

async function add({ voiceId, relPath, kind, title }) {
  if (count(voiceId) >= MAX) throw new DemoError('LIMIT');
  const k = KINDS.includes(kind) ? kind : 'other';
  const { decodedDuration } = require('./video/ffmpeg');
  const sec = await decodedDuration(absPath(relPath));
  if (sec > 0 && sec < MIN_SEC) throw new DemoError('TOO_SHORT');
  if (sec > MAX_SEC) throw new DemoError('TOO_LONG');
  run('INSERT INTO voice_demos (voice_id, kind, title, path, seconds) VALUES (?, ?, ?, ?, ?)',
    voiceId, k, String(title || '').trim().slice(0, 40) || null, relPath, Math.round(sec) || null);
}

function remove(demoId, ownerId, isAdmin) {
  const d = get('SELECT d.*, v.owner_id FROM voice_demos d JOIN voices v ON v.id = d.voice_id WHERE d.id = ?', Number(demoId));
  if (!d || (d.owner_id !== ownerId && !isAdmin)) return null;
  run('DELETE FROM voice_demos WHERE id = ?', d.id);
  fs.rm(absPath(d.path), { force: true }, () => {});
  return d.voice_id;
}

module.exports = { list, add, remove, KINDS, MAX, MAX_SEC, DemoError };
