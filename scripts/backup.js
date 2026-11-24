// Zaxira nusxa yaratish: npm run backup  (yoki backup.bat)
const { db } = require('../src/db');
const backup = require('../src/backup');

const b = backup.create(db, 'manual');
const mb = (b.size_bytes / 1024 / 1024).toFixed(1);
console.log(`Zaxira nusxa tayyor: ${b.dir}`);
console.log(`Foydalanuvchilar: ${b.users}, ovozlar: ${b.voices}, buyurtmalar: ${b.orders}, hajmi: ${mb} MB`);
