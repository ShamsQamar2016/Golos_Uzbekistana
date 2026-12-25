/** ffmpeg yordamchilari: davomiylikni o'lchash, jonli slayd, klipni cho'zish/qisqartirish, birlashtirish. */
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const config = require('../config');

/**
 * Bir vaqtda nechta "og'ir" ffmpeg jarayoni (slayd, klip, yig'ish) ishlashi mumkin.
 * Har biri ~250 MB xotira oladi; server xotirasi konteyner chegarasidan (cgroup) o'qiladi.
 * 512 MB -> 1 ta, 1 GB -> 2 ta, 2 GB -> 4 ta (ko'pi bilan 4). VIDEO_RENDER_SLOTS bilan qo'lda belgilash mumkin.
 */
function memoryLimitMb() {
  const files = ['/sys/fs/cgroup/memory.max', '/sys/fs/cgroup/memory/memory.limit_in_bytes'];
  for (const f of files) {
    try {
      const v = fs.readFileSync(f, 'utf8').trim();
      const n = Number(v);
      if (v !== 'max' && Number.isFinite(n) && n > 0 && n < 1e15) return Math.round(n / 1048576);
    } catch { /* bu fayl yo'q — keyingisini ko'ramiz */ }
  }
  return Math.round(require('node:os').totalmem() / 1048576);
}
const SLOTS = Number(process.env.VIDEO_RENDER_SLOTS) || Math.max(1, Math.min(4, Math.floor((memoryLimitMb() - 200) / 300)));

let busySlots = 0;
const waiting = [];
/** Og'ir ishni slot bo'shaguncha kutib bajaradi (xotira tugab qolmasligi uchun). */
async function heavy(fn) {
  if (busySlots >= SLOTS) await new Promise((r) => waiting.push(r));
  busySlots++;
  try { return await fn(); } finally {
    busySlots--;
    const next = waiting.shift();
    if (next) next();
  }
}

function bin() {
  if (config.FFMPEG_PATH) return config.FFMPEG_PATH;
  try { return require('ffmpeg-static') || 'ffmpeg'; } catch { return 'ffmpeg'; }
}

/** ffmpeg ni ishga tushiradi; cwd — ish papkasi (fayl yo'llari nisbiy bo'lsin, Windows'dagi "C:" muammosidan qochish uchun). */
// Xotirani tejash: ffmpeg oqimlar sonini serverdagi protsessorlar soniga qarab o'zi tanlaydi va Render'da
// (512 MB) xotira tugab qoladi. Shuning uchun oqimlar soni va oldindan o'qish cheklangan.
const ENC = ['-c:v', 'libx264', '-preset', 'veryfast', '-threads', '1', '-x264-params', 'rc-lookahead=5:ref=1'];

function run(args, cwd) {
  return new Promise((resolve, reject) => {
    const p = spawn(bin(), ['-hide_banner', '-loglevel', 'error', '-y', '-filter_threads', '1', '-threads', '1', ...args], { cwd, windowsHide: true });
    let err = '';
    p.stderr.on('data', (d) => { err += d; if (err.length > 20000) err = err.slice(-20000); });
    p.on('error', (e) => reject(new Error('ffmpeg ishga tushmadi: ' + e.message)));
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error('ffmpeg xatosi: ' + err.slice(-800)))));
  });
}

/** Media fayl davomiyligi (soniya): ffmpeg -i chiqishidagi "Duration:" dan. */
function duration(file, cwd) {
  return new Promise((resolve) => {
    const p = spawn(bin(), ['-hide_banner', '-i', file], { cwd, windowsHide: true });
    let out = '';
    p.stderr.on('data', (d) => { out += d; });
    p.on('error', () => resolve(0));
    p.on('close', () => {
      const m = out.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
      resolve(m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0);
    });
  });
}

/** Audio haqiqiy uzunligi: faylni oxirigacha o'qib o'lchaydi (webm'da sarlavhada uzunlik bo'lmasligi mumkin). */
function decodedDuration(absFile) {
  return new Promise((resolve) => {
    const p = spawn(bin(), ['-hide_banner', '-nostdin', '-i', absFile, '-vn', '-f', 'null', '-'], { windowsHide: true });
    let out = '';
    p.stderr.on('data', (d) => { out += d; if (out.length > 50000) out = out.slice(-20000); });
    p.on('error', () => resolve(0));
    p.on('close', () => {
      const all = [...out.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)];
      const m = all[all.length - 1];
      resolve(m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0);
    });
  });
}

/** Yozuvdagi pauzalar: [{ start, end }] (soniya) */
function silences(absFile) {
  return new Promise((resolve) => {
    const p = spawn(bin(), ['-hide_banner', '-nostdin', '-i', absFile, '-vn', '-af', 'silencedetect=noise=-32dB:d=0.3', '-f', 'null', '-'], { windowsHide: true });
    let out = '';
    p.stderr.on('data', (d) => { out += d; if (out.length > 200000) out = out.slice(-100000); });
    p.on('error', () => resolve([]));
    p.on('close', () => {
      const res = [];
      for (const m of out.matchAll(/silence_start: (-?[\d.]+)[\s\S]*?silence_end: ([\d.]+)/g)) res.push({ start: Math.max(0, Number(m[1])), end: Number(m[2]) });
      resolve(res);
    });
  });
}

const SIZES = {
  economy: { '9:16': [720, 1280], '16:9': [1280, 720], '1:1': [1080, 1080] },
  standard: { '9:16': [720, 1280], '16:9': [1280, 720], '1:1': [1080, 1080] },
  pro: { '9:16': [1080, 1920], '16:9': [1920, 1080], '1:1': [1080, 1080] },
};
function size(tier, aspect) {
  return (SIZES[tier] || SIZES.economy)[aspect] || [1280, 720];
}

const FPS = 25;

/** Rasmdan "jonli slayd": sekin kattalashish (Ken Burns), sahna davomiyligicha. */
function kenBurns(...args) { return heavy(() => kenBurnsRaw(...args)); }
function kenBurnsRaw(image, out, seconds, [w, h], index, cwd) {
  const frames = Math.max(1, Math.round(seconds * FPS));
  // Juft/toq sahnalarda kattalashish markazi biroz farq qiladi — bir xil ko'rinmasligi uchun
  const x = index % 2 ? 'iw/2-(iw/zoom/2)+20' : 'iw/2-(iw/zoom/2)';
  const vf = [
    `scale=${Math.round(w * 1.25 / 2) * 2}:${Math.round(h * 1.25 / 2) * 2}:force_original_aspect_ratio=increase`,
    `crop=${Math.round(w * 1.25 / 2) * 2}:${Math.round(h * 1.25 / 2) * 2}`,
    `zoompan=z='min(zoom+0.0009,1.15)':x='${x}':y='ih/2-(ih/zoom/2)':d=${frames}:s=${w}x${h}:fps=${FPS}`,
    'format=yuv420p',
  ].join(',');
  return run(['-loop', '1', '-i', image, '-vf', vf, '-frames:v', String(frames), '-an', ...ENC, out], cwd);
}

/** AI klipni sahna davomiyligiga moslash: o'lcham, kadr tezligi; qisqa bo'lsa oxirgi kadr ushlab turiladi. */
function fitClip(...args) { return heavy(() => fitClipRaw(...args)); }
function fitClipRaw(clip, out, seconds, [w, h], cwd) {
  const vf = [
    `scale=${w}:${h}:force_original_aspect_ratio=increase`, `crop=${w}:${h}`, `fps=${FPS}`,
    `tpad=stop_mode=clone:stop_duration=${Math.ceil(seconds) + 1}`, 'format=yuv420p',
  ].join(',');
  return run(['-i', clip, '-vf', vf, '-t', seconds.toFixed(2), '-an', ...ENC, out], cwd);
}

/** Bir xil rangli rasm (demo rejim uchun sahna foni). */
function colorImage(out, [w, h], color, cwd) {
  return run(['-f', 'lavfi', '-i', `color=c=${color}:s=${w}x${h}`, '-frames:v', '1', out], cwd);
}

/** Sukunat (ovozsiz sahna uchun). */
function silence(out, seconds, cwd) {
  return run(['-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', seconds.toFixed(2), '-c:a', 'pcm_s16le', out], cwd);
}

/** Audio faylni bir xil formatga (WAV 44.1k stereo) va aniq uzunlikka keltirish. */
function normAudio(input, out, seconds, cwd) {
  return run(['-i', input, '-af', `apad=whole_dur=${seconds.toFixed(2)}`, '-t', seconds.toFixed(2), '-ar', '44100', '-ac', '2', '-c:a', 'pcm_s16le', out], cwd);
}

/** ASS subtitr fayli: har sahna matni o'z vaqtida pastda ko'rinadi. */
function writeAss(file, scenes, [w, h]) {
  const fmt = (t) => {
    const hh = Math.floor(t / 3600); const mm = Math.floor((t % 3600) / 60); const ss = (t % 60).toFixed(2).padStart(5, '0');
    return `${hh}:${String(mm).padStart(2, '0')}:${ss}`;
  };
  const fontSize = Math.round(Math.min(w, h) * 0.045);
  const esc = (s) => String(s).replace(/[{}]/g, '').replace(/\r?\n/g, ' ').trim();
  let t = 0;
  const events = scenes.map((s) => {
    const line = `Dialogue: 0,${fmt(t + 0.1)},${fmt(t + s.seconds - 0.1)},Default,,0,0,0,,${esc(s.narration)}`;
    t += s.seconds;
    return line;
  });
  const ass = `[Script Info]
ScriptType: v4.00+
PlayResX: ${w}
PlayResY: ${h}
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,DejaVu Sans,${fontSize},&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,3,2,0,2,${Math.round(w * 0.06)},${Math.round(w * 0.06)},${Math.round(h * 0.07)},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events.join('\n')}
`;
  fs.writeFileSync(file, ass, 'utf8');
}

/**
 * Sahnalarni yagona videoga yig'ish: video bo'laklar + ovoz bo'laklar + (ixtiyoriy) subtitr.
 * Barcha fayl nomlari cwd ga nisbatan; shrift cwd/fonts ichida.
 */
function assemble(opts) { return heavy(() => assembleRaw(opts)); }
async function assembleRaw({ cwd, videoParts, audioParts, assFile, music, total, out }) {
  fs.writeFileSync(path.join(cwd, 'v.txt'), videoParts.map((f) => `file '${f}'`).join('\n'));
  fs.writeFileSync(path.join(cwd, 'a.txt'), audioParts.map((f) => `file '${f}'`).join('\n'));
  await run(['-f', 'concat', '-safe', '0', '-i', 'v.txt', '-c', 'copy', 'video_only.mp4'], cwd);
  await run(['-f', 'concat', '-safe', '0', '-i', 'a.txt', '-c', 'copy', 'audio_all.wav'], cwd);
  const args = ['-i', 'video_only.mp4', '-i', 'audio_all.wav'];
  const graph = [];
  graph.push(assFile ? `[0:v]subtitles=${assFile}:fontsdir=fonts[v]` : '[0:v]null[v]');
  if (music) {
    // Fon musiqasi: takrorlanadi, past ovozda, oxirida sekin so'nadi
    args.push('-stream_loop', '-1', '-i', music);
    const fadeAt = Math.max(0, total - 2).toFixed(2);
    graph.push(`[2:a]aresample=44100,volume=0.13,afade=t=in:d=1,afade=t=out:st=${fadeAt}:d=2[m]`);
    graph.push('[1:a][m]amix=inputs=2:duration=first:normalize=0[a]');
  } else {
    graph.push('[1:a]anull[a]');
  }
  args.push('-filter_complex', graph.join(';'), '-map', '[v]', '-map', '[a]',
    ...ENC, '-crf', '21', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-t', total.toFixed(2), out);
  await run(args, cwd);
}

module.exports = { heavy, decodedDuration, silences, SLOTS, memoryLimitMb, run, duration, size, kenBurns, fitClip, colorImage, silence, normAudio, writeAss, assemble, bin };
