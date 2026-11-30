/**
 * Email yuborish (Resend xizmati orqali). Kalit: RESEND_API_KEY, jo'natuvchi: MAIL_FROM.
 * Kalit bo'lmasa — hech narsa yuborilmaydi (false qaytadi), chaqiruvchi boshqa yo'l tanlaydi.
 */
const config = require('./config');

const enabled = () => Boolean(process.env.RESEND_API_KEY);

async function send({ to, subject, html, text }) {
  if (!enabled()) return false;
  const res = await fetch((process.env.RESEND_API_BASE || 'https://api.resend.com') + '/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.MAIL_FROM || `Golos Uzbekistana <noreply@${(config.PUBLIC_URL || 'https://sonomedia.uz').replace(/^https?:\/\//, '')}>`,
      to: [to], subject, html, text,
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Resend ${res.status}: ${body.slice(0, 200)}`);
  }
  return true;
}

module.exports = { send, enabled };
