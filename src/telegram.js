/**
 * Telegram bot: adminga xabarnomalar + foydalanuvchilar bilan yozishma ko'prigi.
 *
 *  - Sayt voqealari (yangi ariza, nizo, pul yechish...) adminga yuboriladi: notifyAdmin()
 *  - Kimdir botga yozsa, xabar adminga yetkaziladi; admin Telegramda "Reply" qilsa,
 *    javob o'sha odamga qaytadi.
 *  - /myid — chat ID ni ko'rsatadi (admin o'z ID sini .env ga yozishi uchun).
 *
 * Sozlamalar (.env): TELEGRAM_BOT_TOKEN, TELEGRAM_ADMIN_CHAT_ID, TELEGRAM_BOT_USERNAME
 * Token bo'lmasa — modul jim turadi, sayt odatdagidek ishlaydi.
 */
const { get, run } = require('./db');
const config = require('./config');

const enabled = () => Boolean(config.TELEGRAM_BOT_TOKEN);
const crypto = require('node:crypto');

// Admin chat: avval admin panel orqali ulangani (bazada), bo'lmasa .env dagisi
function adminChat() {
  const row = get("SELECT value FROM settings WHERE key = 'tg_admin_chat_id'");
  return (row && row.value) || config.TELEGRAM_ADMIN_CHAT_ID;
}

// Bir martalik ulash kodi: admin panel yaratadi, admin uni botga yuboradi (10 daqiqa amal qiladi)
let linkCode = null;
function createLinkCode() {
  linkCode = { code: crypto.randomBytes(4).toString('hex'), expires: Date.now() + 10 * 60 * 1000 };
  return linkCode.code;
}
function unlink() {
  run("DELETE FROM settings WHERE key = 'tg_admin_chat_id'");
}

async function api(method, body) {
  const res = await fetch(`${config.TELEGRAM_API_BASE}/bot${config.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
    signal: AbortSignal.timeout(method === 'getUpdates' ? 40000 : 15000),
  });
  const json = await res.json().catch(() => ({}));
  if (!json.ok) {
    const err = new Error(`Telegram ${method}: ${json.description || res.status}`);
    err.status = json.error_code || res.status;
    // Telegram "shuncha soniya kuting" desa — aynan shuncha kutamiz
    err.retryAfter = json.parameters && json.parameters.retry_after;
    throw err;
  }
  return json.result;
}

function send(chatId, text, extra) {
  return api('sendMessage', { chat_id: chatId, text: String(text).slice(0, 4000), disable_web_page_preview: true, ...extra });
}

/** Audio faylni yuborish (multipart) */
async function sendAudio(chatId, buffer, filename, extra = {}) {
  const fd = new FormData();
  fd.append('chat_id', String(chatId));
  for (const [k, v] of Object.entries(extra)) if (v !== undefined) fd.append(k, String(v));
  fd.append('audio', new Blob([buffer], { type: 'audio/mpeg' }), filename);
  const res = await fetch(`${config.TELEGRAM_API_BASE}/bot${config.TELEGRAM_BOT_TOKEN}/sendAudio`, {
    method: 'POST', body: fd, signal: AbortSignal.timeout(60000),
  });
  const json = await res.json().catch(() => ({}));
  if (!json.ok) throw new Error('Telegram sendAudio: ' + (json.description || res.status));
  return json.result;
}

/** Video faylni yuborish (multipart). Bot orqali 50 MB gacha */
async function sendVideo(chatId, buffer, filename, extra = {}) {
  const fd = new FormData();
  fd.append('chat_id', String(chatId));
  for (const [k, v] of Object.entries(extra)) if (v !== undefined) fd.append(k, String(v));
  fd.append('video', new Blob([buffer], { type: 'video/mp4' }), filename);
  const res = await fetch(`${config.TELEGRAM_API_BASE}/bot${config.TELEGRAM_BOT_TOKEN}/sendVideo`, {
    method: 'POST', body: fd, signal: AbortSignal.timeout(180000),
  });
  const json = await res.json().catch(() => ({}));
  if (!json.ok) throw new Error('Telegram sendVideo: ' + (json.description || res.status));
  return json.result;
}

/** Adminga xabar. Hech qachon xato tashlamaydi — sayt ishi to'xtamasligi kerak. */
function notifyAdmin(text) {
  if (!enabled() || !adminChat()) return;
  send(adminChat(), text).catch((err) => console.error('Telegram notify:', err.message));
}

const WELCOME = [
  "Assalomu alaykum! Bu «Golos Uzbekistana» bilan aloqa boti.",
  "Savolingiz yoki murojaatingizni shu yerga yozing — administrator javob beradi.",
  '',
  'Здравствуйте! Это бот связи с «Golos Uzbekistana».',
  'Напишите ваш вопрос или обращение — администратор ответит.',
  '',
  "🎙 Matnni ovozlashtirish: saytda Kabinet → «🤖 Telegram» → «Ulash».",
  '🎙 Озвучка текста: на сайте Кабинет → «🤖 Telegram» → «Подключить».',
].join('\n');

const WELCOME_LEGEND = [
  "Assalomu alaykum! Afsonaviy ovozlar bo'yicha murojaat.",
  "Iltimos, yozing: marhumning ismi, siz unga kim bo'lasiz va telefon raqamingiz. Administrator siz bilan bog'lanadi.",
  '',
  'Здравствуйте! Обращение по легендарным голосам.',
  'Пожалуйста, напишите: имя покойного, кем вы ему приходитесь, и ваш телефон. Администратор свяжется с вами.',
].join('\n');

const ADMIN_HELP = [
  "✅ Siz administrator sifatida ulangansiz.",
  '',
  "• Saytdagi voqealar (yangi ovoz, merosxo'r arizasi, nizo, pul yechish) shu yerga keladi.",
  "• Kimdir botga yozsa, xabari shu yerga keladi. Javob berish uchun o'sha xabarga «Reply» (Ответить) qiling.",
  "• Foydalanuvchi sifatida sinash uchun boshqa Telegram akkauntdan yozing.",
].join('\n');

const RECEIVED = "✓ Xabaringiz yetkazildi, tez orada javob beramiz.\n✓ Сообщение доставлено, скоро ответим.";
const lastAck = new Map(); // foydalanuvchiga "yetkazildi" ni tez-tez yubormaslik uchun

function who(from) {
  const name = [from.first_name, from.last_name].filter(Boolean).join(' ') || '—';
  return `${name}${from.username ? ' (@' + from.username + ')' : ''} · id ${from.id}`;
}

const tgTools = { api, send, sendAudio, forward: (m) => forward(m) };

async function handleUpdate(u) {
  if (u.callback_query) return require('./telegram-tts').handleCallback(u.callback_query, tgTools);
  const msg = u.message;
  if (!msg || !msg.chat || msg.chat.type !== 'private') return;
  const chatId = String(msg.chat.id);
  const text = msg.text || '';

  if (text === '/myid') return send(chatId, `Chat ID: ${chatId}`);

  // Admin panel orqali ulash: "/start link_<kod>" (havola orqali) yoki "/link <kod>"
  const m = text.match(/^\/(?:start\s+link_|link\s+)([0-9a-f]{8})$/i);
  if (m) {
    const ok = linkCode && linkCode.code === m[1].toLowerCase() && Date.now() < linkCode.expires;
    if (!ok) return send(chatId, "⚠️ Kod noto'g'ri yoki muddati o'tgan. Admin panelda yangi kod oling.");
    linkCode = null;
    run("INSERT INTO settings (key, value) VALUES ('tg_admin_chat_id', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", chatId);
    return send(chatId, ADMIN_HELP);
  }

  // Admin javobi: forward qilingan xabarga "Reply"
  if (adminChat() && chatId === String(adminChat())) {
    const replyTo = msg.reply_to_message && msg.reply_to_message.message_id;
    if (!replyTo) {
      // Admin o'zining sayt hisobini ham shu Telegram'ga ulashi mumkin («/start acc_…» havolasi) va keyin
      // bot orqali ovozlashtiradi — bunday xabarlarni oddiy foydalanuvchi kabi ko'ramiz
      if (await require('./telegram-tts').handleMessage(msg, tgTools)) return;
      // Admin o'zi botni ochsa — qanday ishlashini tushuntiramiz (foydalanuvchiga hech narsa ketmaydi)
      if (text.startsWith('/start') || text === '/help') return send(chatId, ADMIN_HELP);
      return send(chatId, "ℹ️ Javob berish uchun foydalanuvchi xabariga «Reply» (Ответить) qiling. Oddiy xabar hech kimga yuborilmaydi.");
    }
    const thread = get('SELECT user_chat_id FROM tg_threads WHERE admin_message_id = ?', replyTo);
    if (!thread) return send(chatId, "⚠️ Bu xabar kimga tegishli ekanini topa olmadim. Foydalanuvchi xabariga «Reply» qiling.");
    await api('copyMessage', { chat_id: thread.user_chat_id, from_chat_id: chatId, message_id: msg.message_id });
    return send(chatId, '✓ Javob yuborildi', { reply_to_message_id: msg.message_id });
  }

  // Ovozlashtirish (hisobini ulagan foydalanuvchilar)
  if (await require('./telegram-tts').handleMessage(msg, tgTools)) return;

  if (text.startsWith('/start')) {
    return send(chatId, text.includes('legend') ? WELCOME_LEGEND : WELCOME);
  }
  return forward(msg);
}

/** Foydalanuvchi xabarini adminga yetkazadi (admin «Reply» qilsa, javob qaytadi) */
async function forward(msg) {
  const chatId = String(msg.chat.id);
  if (!adminChat()) return send(chatId, RECEIVED);
  const head = await send(adminChat(), `✉️ Botga murojaat\n${who(msg.from || {})}\n↩️ Javob berish uchun shu yoki keyingi xabarga «Reply» qiling.`);
  const copy = await api('copyMessage', { chat_id: adminChat(), from_chat_id: chatId, message_id: msg.message_id });
  run('INSERT INTO tg_threads (admin_message_id, user_chat_id) VALUES (?, ?)', head.message_id, chatId);
  run('INSERT INTO tg_threads (admin_message_id, user_chat_id) VALUES (?, ?)', copy.message_id, chatId);
  const now = Date.now();
  if (!lastAck.has(chatId) || now - lastAck.get(chatId) > 10 * 60 * 1000) {
    lastAck.set(chatId, now);
    await send(chatId, RECEIVED);
  }
}

let polling = false;
async function poll() {
  let offset = 0;
  let delay = 1000;
  let netFails = 0; // ketma-ket tarmoq xatolari (internet yo'q / kompyuter uyqu rejimida)
  while (polling) {
    try {
      const updates = await api('getUpdates', { offset, timeout: 25, allowed_updates: ['message', 'callback_query'] });
      if (netFails) {
        console.log(`Telegram: aloqa tiklandi (${netFails} marta ulanib bo'lmagan edi)`);
        netFails = 0;
      }
      for (const u of updates) {
        offset = u.update_id + 1;
        await handleUpdate(u).catch((err) => console.error('Telegram update:', err.message));
      }
      delay = 1000;
    } catch (err) {
      let wait = delay;
      if (err.retryAfter) {
        wait = (err.retryAfter + 1) * 1000;
        console.error(`Telegram: juda ko'p so'rov — ${err.retryAfter + 1} soniya kutamiz`);
      } else if (err.status === 409) {
        // Shu bot boshqa joyda ham ishlayapti (boshqa dastur yoki ikkinchi start.bat oynasi) yoki webhook o'rnatilgan
        wait = 30000;
        console.error("Telegram: bu bot boshqa joyda ham ishlatilyapti (409 Conflict). Ikkinchi start.bat oynasini yoping "
          + "yoki bu botni boshqa dasturdan uzing. Kerak bo'lsa sayt uchun alohida bot yarating. " + err.message);
      } else if (err.status === 401 || err.status === 404) {
        wait = 5 * 60000;
        console.error("Telegram: token noto'g'ri (401). .env dagi TELEGRAM_BOT_TOKEN ni tekshiring.");
      } else if (!err.status) {
        // Tarmoq xatosi: faqat birinchi marta (va har 20-sida) yozamiz — oynani to'ldirmaslik uchun
        netFails++;
        if (netFails === 1 || netFails % 20 === 0) {
          const code = (err.cause && (err.cause.code || err.cause.name)) || err.name;
          console.error(`Telegram: serverga ulanib bo'lmadi (${code}). Internetni tekshiring — `
            + "aloqa tiklanishi bilan bot o'zi qayta ulanadi.");
        }
      } else {
        console.error('Telegram polling:', err.message);
      }
      await new Promise((r) => setTimeout(r, wait));
      delay = err.retryAfter ? 1000 : Math.min(delay * 2, 60000);
    }
  }
}

function start() {
  if (!enabled() || polling) return;
  polling = true;
  poll();
  console.log('Telegram bot ishga tushdi' + (adminChat() ? '' : " (TELEGRAM_ADMIN_CHAT_ID yo'q: botga /myid yozing)"));
}

/** Istalgan chatga xabar (xato tashlamaydi) */
function sendTo(chatId, text) {
  if (!enabled()) return;
  send(chatId, text).catch((err) => console.error('Telegram sendTo:', err.message));
}

module.exports = {
  sendCode: (chatId, text) => send(chatId, text),
  start, notifyAdmin, sendTo, sendVideo, createLinkCode, unlink, adminChat,
  isEnabled: enabled,
  botUsername: () => config.TELEGRAM_BOT_USERNAME,
};
