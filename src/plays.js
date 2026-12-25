/** Tinglashlar soni: bir manzildan (IP) bitta ovoz yarim soatda bir marta sanaladi — mashhurlik sun'iy oshmasin. */
const { run } = require('./db');

const WINDOW_MS = 30 * 60 * 1000;
const seen = new Map(); // "voice:ip" -> vaqt

function count(voiceId, ip) {
  const id = Number(voiceId);
  if (!Number.isInteger(id)) return false;
  const key = id + ':' + ip;
  const now = Date.now();
  if (now - (seen.get(key) || 0) < WINDOW_MS) return false;
  if (seen.size > 20000) seen.clear();
  seen.set(key, now);
  return run("UPDATE voices SET plays = plays + 1 WHERE id = ? AND status = 'approved'", id).changes > 0;
}

module.exports = { count };
