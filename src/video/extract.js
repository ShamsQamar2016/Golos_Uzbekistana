/**
 * Mijoz yuklagan fayldan ssenariy matnini ajratib olish: TXT, DOCX, PDF, PPTX.
 * Natija — sahnalar ro'yxati (har biri bitta xatboshi). PPTX da har bir slayd = bitta sahna.
 * Fayl diskka yozilmaydi, faqat xotirada o'qiladi.
 */
const path = require('node:path');
const config = require('../config');

const MAX_CHARS = 8000;
const EXT = ['.txt', '.docx', '.pdf', '.pptx'];

class ExtractError extends Error {
  constructor(code) { super(code); this.code = code; }
}

const clean = (s) => String(s || '').replace(/\r\n?/g, '\n').replace(/[ \t ]+/g, ' ').trim();

/** Matnni xatboshilarga bo'ladi (bo'sh qator bo'yicha; bo'lmasa — qatorlar bo'yicha). */
function paragraphs(text) {
  const t = clean(text);
  let parts = t.split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);
  if (parts.length < 2) parts = t.split('\n').map((p) => p.trim()).filter(Boolean);
  return parts;
}

/** Sahnalar soni chegaradan oshsa — qo'shni xatboshilar birlashtiriladi (matn yo'qolmasin). */
function fitScenes(parts, max) {
  if (parts.length <= max) return parts;
  const out = [];
  const per = parts.length / max;
  for (let i = 0; i < max; i++) out.push(parts.slice(Math.round(i * per), Math.round((i + 1) * per)).join(' '));
  return out;
}

async function pptxSlides(buffer) {
  const JSZip = require('jszip');
  const zip = await JSZip.loadAsync(buffer);
  const names = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/(\d+)\.xml$/)[1]) - Number(b.match(/(\d+)\.xml$/)[1]));
  const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const slides = [];
  for (const n of names) {
    const xml = await zip.file(n).async('string');
    const textOf = (frag) => (frag.match(/<a:p>[\s\S]*?<\/a:p>/g) || [])
      .map((p) => (p.match(/<a:t>([\s\S]*?)<\/a:t>/g) || []).map((x) => decode(x.replace(/<\/?a:t>/g, ''))).join('').trim())
      .filter(Boolean).join(' ');
    // Shakllar: sarlavha alohida; sana, raqam, pastki yozuv tashlanadi. Diktor matni — asosiy matn (bo'lmasa sarlavha)
    let title = ''; const body = [];
    for (const sp of xml.match(/<p:sp>[\s\S]*?<\/p:sp>/g) || []) {
      const ph = (sp.match(/<p:ph[^>]*type="(\w+)"/) || [])[1];
      if (['dt', 'sldNum', 'ftr'].includes(ph)) continue;
      const txt = textOf(sp);
      if (!txt) continue;
      if (ph === 'title' || ph === 'ctrTitle') title = title || txt; else body.push(txt);
    }
    const paras = body.length ? body : title ? [title] : [];
    if (paras.length) slides.push(paras.join(' '));
  }
  return slides;
}

/**
 * @param {Buffer} buffer
 * @param {string} name — asl fayl nomi (kengaytmasi bo'yicha tur aniqlanadi)
 * @returns {{ scenes: string[], text: string, truncated: boolean }}
 */
async function extractScript(buffer, name) {
  const ext = path.extname(String(name || '')).toLowerCase();
  if (!EXT.includes(ext)) throw new ExtractError('BAD_TYPE');
  let parts = [];
  try {
    if (ext === '.txt') {
      parts = paragraphs(buffer.toString('utf8').replace(/^﻿/, ''));
    } else if (ext === '.docx') {
      const r = await require('mammoth').extractRawText({ buffer });
      parts = paragraphs(r.value);
    } else if (ext === '.pdf') {
      const { extractText, getDocumentProxy } = await import('unpdf');
      const pdf = await getDocumentProxy(new Uint8Array(buffer));
      const { text } = await extractText(pdf, { mergePages: false });
      parts = (Array.isArray(text) ? text : [text]).flatMap((page) => paragraphs(page));
    } else if (ext === '.pptx') {
      parts = await pptxSlides(buffer);
    }
  } catch (err) {
    console.error('Fayldan matn olib bo\'lmadi:', err.message);
    throw new ExtractError('BAD_FILE');
  }
  // Skanerlangan PDF yoki rasmdan iborat taqdimot: matn yo'q
  if (!parts.join('').trim()) throw new ExtractError('NO_TEXT');
  let scenes = fitScenes(parts, config.VIDEO_MAX_IMAGES);
  let text = scenes.join('\n\n');
  let truncated = false;
  if (text.length > MAX_CHARS) {
    truncated = true;
    text = text.slice(0, MAX_CHARS).replace(/\s+\S*$/, '');
    scenes = text.split('\n\n');
  }
  return { scenes, text, truncated };
}

module.exports = { extractScript, ExtractError, EXT };
