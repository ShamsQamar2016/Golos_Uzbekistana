// Foydalanish: npm run make-admin -- email@example.com
// Avval saytda shu email bilan ro'yxatdan o'ting, keyin bu buyruqni serverda ishga tushiring.
const { get, run } = require('../src/db');

const email = String(process.argv[2] || '').trim().toLowerCase();
if (!email) {
  console.error('Foydalanish: npm run make-admin -- email@example.com');
  process.exit(1);
}
const user = get('SELECT id, name FROM users WHERE email = ?', email);
if (!user) {
  console.error(`"${email}" topilmadi. Avval saytda ro'yxatdan o'ting.`);
  process.exit(1);
}
run("UPDATE users SET role = 'admin' WHERE id = ?", user.id);
console.log(`${user.name} (${email}) endi admin.`);
