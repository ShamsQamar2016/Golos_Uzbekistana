/**
 * Ko'chish uchun «ko'prik» rejimi. BRIDGE_TO berilsa (faqat eski serverda), bu dastur bazani ochmaydi, botni va
 * navbatlarni ishga tushirmaydi: hamma so'rovni (to'lov tizimlari chaqiruvi va API ham) yangi serverga uzatadi.
 * Yangi server hali tayyor bo'lmasa — 503 «texnik ish» qaytadi: Payme bunday so'rovni o'zi qayta yuboradi.
 *
 * Mijozning haqiqiy IP manzili (urinishlar chekloviga kerak) x-relay-ip'da boradi. Yangi server unga faqat x-relay-key
 * to'g'ri bo'lsa ishonadi: kalit ikkala serverda bir xil bo'lgan TELEGRAM_BOT_TOKEN'dan hisoblanadi.
 */
const crypto = require('node:crypto');
const http = require('node:http');
const https = require('node:https');

const HOP = new Set(['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'host']);
const relayKey = (secret) => crypto.createHmac('sha256', secret).update('sonomedia-bridge-v1').digest('hex');

const PAGE = `<!doctype html><html lang="uz"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Texnik ish</title><body style="font-family:system-ui,sans-serif;max-width:34rem;margin:18vh auto;padding:0 1.25rem;line-height:1.5">
<h1 style="font-size:1.5rem">Sayt yangi serverga o'tyapti</h1><p>Bir necha daqiqadan keyin qayta oching. Balansingiz va buyurtmalaringiz saqlangan.</p>
<p lang="ru">Сайт переезжает на новый сервер. Откройте его снова через несколько минут. Баланс и заказы сохранены.</p></body></html>`;

function pause(req, res) {
  if (res.headersSent) { res.destroy(); return; }
  const html = /text\/html/.test(req.headers.accept || '');
  res.writeHead(503, { 'content-type': html ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8', 'retry-after': '60', 'cache-control': 'no-store' });
  res.end(html ? PAGE : '{"error":"maintenance"}');
}

function create(target, secret, timeoutMs = 300000) {
  const base = new URL(target);
  const lib = base.protocol === 'https:' ? https : http;
  const agent = new lib.Agent({ keepAlive: true });
  const key = secret ? relayKey(secret) : '';
  return http.createServer((req, res) => {
    if (req.url === '/healthz') { res.writeHead(200, { 'content-type': 'text/plain', 'x-bridge': '1' }).end('ok'); return; }
    const headers = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (!HOP.has(k) && !k.startsWith('x-relay-') && !k.startsWith('x-forwarded-')) headers[k] = v;
    }
    // Hozirgi saytdagi «trust proxy 1» bilan bir xil: eng oxirgi manzil
    const ip = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress || '';
    Object.assign(headers, { host: base.host, 'x-relay-ip': ip, 'x-relay-key': key || 'yoq' });
    const up = lib.request({ protocol: base.protocol, hostname: base.hostname, port: base.port || undefined, method: req.method, path: req.url, agent, headers }, (r) => {
      // Caddy ilovaga ulanolmasa, bo'sh 502 qaytaradi
      if (r.statusCode >= 502 && r.statusCode <= 504 && r.headers['content-length'] === '0') { r.resume(); pause(req, res); return; }
      const out = {};
      for (const [k, v] of Object.entries(r.headers)) if (!HOP.has(k)) out[k] = v;
      res.writeHead(r.statusCode, out);
      r.pipe(res);
      r.on('error', () => res.destroy());
    });
    up.setTimeout(timeoutMs, () => up.destroy(new Error('timeout')));
    up.on('error', (e) => { console.error('Ko\'prik:', req.method, req.url.split('?')[0], e.code || e.message); pause(req, res); });
    res.on('close', () => { if (!res.writableFinished) up.destroy(); });
    req.pipe(up);
  });
}

/** Yangi serverda: ko'prikdan kelgan so'rovda mijozning haqiqiy IP'sini tiklaydi */
function acceptRelayed(req, res, next) {
  const got = req.headers['x-relay-key'];
  const ip = req.headers['x-relay-ip'];
  if (got && ip && process.env.TELEGRAM_BOT_TOKEN) {
    const want = relayKey(process.env.TELEGRAM_BOT_TOKEN);
    if (got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want)) && /^[0-9a-fA-F:.]{3,45}$/.test(ip)) {
      req.headers['x-forwarded-for'] = ip;
    }
  }
  next();
}

function start() {
  const port = Number(process.env.PORT) || 3000;
  create(process.env.BRIDGE_TO, process.env.TELEGRAM_BOT_TOKEN).listen(port, () => console.log(`Ko'prik rejimi: so'rovlar ${new URL(process.env.BRIDGE_TO).host} ga uzatilyapti`));
}

module.exports = { create, acceptRelayed, relayKey, start };
if (require.main === module) start();
