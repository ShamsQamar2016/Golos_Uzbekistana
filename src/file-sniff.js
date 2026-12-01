/**
 * Fayl turini brauzer aytgan MIME'ga emas, faylning birinchi baytlariga (imzosiga) qarab tekshirish.
 * Masalan, "image/png" deb yuborilgan HTML yoki skript fayl rad etiladi.
 */
const fs = require('node:fs');

const at = (b, i, hex) => b.length >= i + hex.length / 2 && b.subarray(i, i + hex.length / 2).toString('hex') === hex;
const str = (b, i, s) => b.length >= i + s.length && b.subarray(i, i + s.length).toString('latin1') === s;

const SIG = {
  pdf: (b) => str(b, 0, '%PDF-'),
  jpeg: (b) => at(b, 0, 'ffd8ff'),
  png: (b) => at(b, 0, '89504e470d0a1a0a'),
  webp: (b) => str(b, 0, 'RIFF') && str(b, 8, 'WEBP'),
  gif: (b) => str(b, 0, 'GIF8'),
  // MP3: ID3 teg yoki MPEG kadr sinxroni (11 bit = 1); AAC ADTS ham shu yerga tushadi
  mp3: (b) => str(b, 0, 'ID3') || (b.length > 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0),
  wav: (b) => str(b, 0, 'RIFF') && str(b, 8, 'WAVE'),
  ogg: (b) => str(b, 0, 'OggS'),
  flac: (b) => str(b, 0, 'fLaC'),
  mp4: (b) => str(b, 4, 'ftyp'),                     // mp4, m4a, mov, 3gp
  webm: (b) => at(b, 0, '1a45dfa3'),                 // webm / mkv
  // Office (docx, pptx — zip) va oddiy matn
  zip: (b) => at(b, 0, '504b0304'),
  text: (b) => !b.subarray(0, 512).includes(0),
};

const KINDS = {
  image: ['jpeg', 'png', 'webp'],
  doc: ['pdf', 'jpeg', 'png', 'webp'],
  audio: ['mp3', 'wav', 'ogg', 'flac', 'mp4', 'webm'],
  video: ['mp4', 'webm'],
  office: ['pdf', 'zip', 'text'],
};

/** Bufer ko'rsatilgan turdagi faylmi (image | doc | audio | video | office) */
function bufferIs(buf, kind) {
  const b = Buffer.isBuffer(buf) ? buf.subarray(0, 4096) : Buffer.alloc(0);
  return (KINDS[kind] || []).some((k) => SIG[k](b));
}

/** Diskdagi fayl ko'rsatilgan turdami (faqat boshidagi 4 KB o'qiladi) */
function fileIs(file, kind) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const b = Buffer.alloc(4096);
    const n = fs.readSync(fd, b, 0, 4096, 0);
    return bufferIs(b.subarray(0, n), kind);
  } catch { return false; } finally { if (fd !== undefined) fs.closeSync(fd); }
}

module.exports = { bufferIs, fileIs };
