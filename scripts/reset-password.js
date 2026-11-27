// Shoshilinch: parolni to'g'ridan-to'g'ri o'zgartirish (masalan, admin o'z parolini unutganda).
// Foydalanish (serverda yoki Render -> Shell): npm run reset-password -- email@example.com YangiParol123
const { get, run } = require('../src/db');
const { hashPassword } = require('../src/auth');

const email = String(process.argv[2] || '').trim().toLowerCase();
const password = String(process.argv[3] || '');
if (!email || password.length < 8) {
  console.error("Foydalanish: npm run reset-password -- email@example.com YangiParol123  (parol kamida 8 belgi)");
  process.exit(1);
}
const user = get('SELECT id, name FROM users WHERE email = ?', email);
if (!user) {
  console.error(`"${email}" topilmadi.`);
  process.exit(1);
}
run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(password), user.id);
run('DELETE FROM sessions WHERE user_id = ?', user.id);
console.log(`${user.name} (${email}) paroli o'zgartirildi. Endi yangi parol bilan kiring.`);
