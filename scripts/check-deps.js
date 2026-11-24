// package.json dagi barcha kutubxonalar o'rnatilganini tekshiradi: yo'q bo'lsa 1 bilan chiqadi (start.bat npm install qiladi)
const deps = Object.keys(require('../package.json').dependencies || {});
const missing = deps.filter((d) => { try { require.resolve(d, { paths: [process.cwd()] }); return false; } catch { return true; } });
if (missing.length) { console.log("Yangi kutubxonalar o'rnatilmoqda: " + missing.join(', ')); process.exit(1); }
