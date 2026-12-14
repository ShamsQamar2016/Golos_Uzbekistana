/**
 * Audio formatlari: MP3 asl fayldan WAV va telefon (8 kHz) variantlari.
 * Birinchi so'rovda ffmpeg bilan yaratiladi va asl faylning yonida saqlanadi.
 */
const fs = require('node:fs');

const FORMATS = {
  wav: { suffix: '.wav', args: ['-ar', '44100', '-ac', '1', '-c:a', 'pcm_s16le'] },
  // Qo'ng'iroq markazlari (Asterisk, IVR): 8 kHz, 16-bit, mono
  phone: { suffix: '.phone.wav', args: ['-ar', '8000', '-ac', '1', '-c:a', 'pcm_s16le'] },
};

/** Asl fayl yo'lidan kerakli format faylining yo'lini qaytaradi (kerak bo'lsa yaratadi). */
async function ensure(src, format) {
  const f = FORMATS[format];
  if (!f) return src;
  const out = src.replace(/\.[a-z0-9]+$/i, '') + f.suffix;
  if (out === src) return src;
  if (!fs.existsSync(src)) return null; // asl fayl yo'q
  if (!fs.existsSync(out)) {
    const ff = require('../video/ffmpeg');
    const tmp = out + '.part.wav';
    await ff.heavy(() => ff.run(['-i', src, ...f.args, tmp]));
    fs.renameSync(tmp, out);
  }
  return out;
}

module.exports = { FORMATS, ensure };
