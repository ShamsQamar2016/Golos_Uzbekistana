/**
 * Telegram bot orqali ovozlashtirish: "matn yubor -> audio ol".
 *
 *  - Foydalanuvchi saytda (Kabinet -> Telegram) hisobini botga ulaydi: t.me/<bot>?start=acc_<kod>
 *  - /ovoz 12 — ovoz tanlash (yoki ovoz sahifasidagi "Telegramda ishlatish" havolasi: ?start=v_12)
 *  - Matn yuborsa: narx ko'rsatiladi, «🔊 Ovozlashtirish» bosilsa — balansdan yechiladi va audio keladi
 *  - /sozlama — tezlik va ohang; /balans — balans
 *  - Ulanmagan foydalanuvchilar uchun bot avvalgidek admin bilan aloqa vazifasini bajaradi.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { get, run } = require('./db');
const config = require('./config');

const usd = (c, lang) => require('./som').money(c, lang).replace(/\u00a0/g, ' '); // narx so'mda
const site = () => config.PUBLIC_URL || 'https://sonomedia.uz';

const TXT = {
  uz: {
    linked: "✅ Hisobingiz ulandi: {name}.\n\n",
    help: "🎙 Ovozlashtirish boti\n\n1) Ovoz tanlang: /ovoz 12 (ID raqamini saytdagi ovoz sahifasida ko'rasiz: {site}/voices)\n2) Matn yuboring — narxini ko'rsataman, «🔊 Ovozlashtirish» tugmasini bossangiz, audio keladi.\n\n⚙️ /sozlama — tezlik va ohang\n💰 /balans — balans\n✉️ Admin bilan bog'lanish: xabaringiz ostidagi «Adminga yuborish» tugmasi",
    bad_code: "⚠️ Ulash havolasi eskirgan yoki noto'g'ri. Saytda Kabinet → Telegram bo'limidan yangisini oling.",
    need_link: "🔗 Ovozlashtirish uchun avval hisobingizni ulang: saytda Kabinet → «🤖 Telegram» → «Ulash».\n{site}/dashboard#telegram",
    no_voice: "Avval ovoz tanlang: /ovoz 12\nOvozlar: {site}/voices",
    voice_set: "✅ Ovoz tanlandi: «{title}» (ID {id}) · {price} / 1000 belgi\nEndi matn yuboring.",
    voice_now: "Hozirgi ovoz: «{title}» (ID {id}).\nAlmashtirish: /ovoz 12",
    voice_bad: "⚠️ Bu ID dagi ovoz topilmadi yoki AI orqali ishlatib bo'lmaydi.",
    quote: "🎙 «{title}» · {chars} belgi · {price}\n⚙️ {speed}, {mood}\n💰 Balans: {balance}",
    btn_tts: "🔊 Ovozlashtirish — {price}",
    btn_admin: "✉️ Adminga yuborish",
    busy: "⏳ Tayyorlanmoqda…",
    done: "🎙 «{title}» · {price}\n💰 Qoldi: {balance}",
    expired: "⌛ Bu so'rov eskirgan — matnni qayta yuboring.",
    funds: "⚠️ Balansda mablag' yetarli emas ({balance}). To'ldirish: {site}/dashboard",
    too_long: "⚠️ Matn juda uzun: ko'pi bilan {max} belgi.",
    failed: "⚠️ Ovozlashtirishda xatolik bo'ldi. Pul yechilmadi, birozdan keyin qayta urinib ko'ring.",
    sent_admin: "✓ Xabaringiz administratorga yuborildi.",
    balance: "💰 Balans: {balance}\nTo'ldirish: {site}/dashboard",
    settings: "⚙️ Tezlik va ohangni tanlang:",
    pkg: { spot30: '📢 30 soniyagacha', min1: '🎬 1 daqiqagacha', min3: '🎞 3 daqiqagacha', hourly: '{hours} soat' },
    speed: { slow: '🐢 Sekinroq', normal: 'Oddiy tezlik', fast: '🐇 Tezroq' },
    mood: { calm: '😌 Vazmin', normal: 'Oddiy ohang', lively: '😃 Jonli' },
    n_order_new: "🎙 Yangi buyurtma #{id}: «{voice}»\n⏱ {what} · sizga {share}\n🎯 Maqsad: {purpose}\n📅 Topshirish muddati: {due}\n\nMatn va tafsilotlar: {site}/dashboard",
    n_order_delivered: "✅ Buyurtma #{id} tayyor: «{voice}»\nTinglab ko'ring va qabul qiling yoki tuzatish so'rang. {days} kun ichida javob bo'lmasa, avtomatik qabul qilinadi.\n{site}/dashboard",
    n_order_completed: "💰 Buyurtma #{id} qabul qilindi — balansingizga {share} qo'shildi.",
    n_order_revision: "✏️ Buyurtma #{id} bo'yicha tuzatish so'raldi:\n«{note}»\n📅 Yangi muddat: {due}\n{site}/dashboard",
    n_order_cancelled: "↩️ Buyurtma #{id} bekor qilindi — {price} balansingizga qaytarildi.",
    n_order_dispute: "⚖️ Buyurtma #{id} bo'yicha mijoz nizo ochdi. Administrator ko'rib chiqadi.\n{site}/dashboard",
    n_order_resolved: "⚖️ Buyurtma #{id} bo'yicha nizo hal qilindi.{note}\n{site}/dashboard",
    n_voice_approved: "🎉 «{voice}» ovozingiz tasdiqlandi va katalogga chiqdi!\n{site}/voices/{id}",
    n_ai_approved: "✨ «{voice}» ovozingiz AI orqali ishlatishga tasdiqlandi. Endi mijozlar matnni sizning ovozingizda o'qita oladi, har biridan ulush sizga.\n{site}/voices/{id}",
    n_ai_rejected: "⚠️ «{voice}» ovozingiz AI orqali ishlatishga tasdiqlanmadi: rozilik yozuvi ovoz egasi siz ekaningizni aniq ko'rsatmadi. Ovoz jonli buyurtmalar uchun katalogda qoladi. Savol bo'lsa: {site}/aloqa",
    n_voice_rejected: "⚠️ «{voice}» ovozingiz rad etildi.{reason}\nTuzatib, qayta yuborishingiz mumkin: {site}/voices/new",
    n_order_due_soon: "⏰ Eslatma: buyurtma #{id} («{voice}») topshirish muddati yaqin — {due}.\nOvozni yozib, kabinetdan yuklang: {site}/dashboard",
    n_order_overdue_owner: "⚠️ Buyurtma #{id} («{voice}») muddati o'tdi. Iloji boricha tezroq topshiring — aks holda mijoz buyurtmani bekor qilib, pulini qaytarib olishi mumkin.\n{site}/dashboard",
    n_order_overdue_buyer: "⚠️ Buyurtma #{id} («{voice}») muddatida topshirilmadi. Biroz kutishingiz yoki kabinetda bekor qilib, pulni to'liq qaytarib olishingiz mumkin.\n{site}/dashboard",
    n_fb_done: "💡 Taklifingiz #{id} amalga oshirildi — rahmat! Saytni birga yaxshilayapmiz.{reply}",
    n_fb_reply: "💬 Taklifingiz #{id} bo'yicha javob:{reply}\n{site}/taklif",
    n_dub_done: "🎬 Dublyaj #{id} tayyor: «{title}». Ko'rish va yuklab olish: {site}/dub/{id}",
    n_video_vip: "🎬 Sizga VIP video ochildi: endi «Pro» sifatda {min} daqiqagacha video yaratishingiz mumkin.\n{site}/video#create",
    n_topup: "💳 To'lov qabul qilindi: {amount} so'm — balansingizga {sum} qo'shildi. Rahmat!",
    n_ref_bonus: "🎁 Taklif bonusi! Siz taklif qilgan {name} birinchi buyurtmasini yakunladi — balansingizga {bonus} qo'shildi. Rahmat!",
    n_review_ask: "⭐ Buyurtma #{id} («{voice}») yakunlandi. Ishni 1–5 yulduz bilan baholang — bu boshqa mijozlarga tanlashda yordam beradi:\n{site}/dashboard#orders",
    n_review_new: "⭐ Yangi baho: «{voice}» (buyurtma #{id}) — {stars}{text}\nJavob yozishingiz mumkin: {site}/dashboard",
    n_legend_review: "🏛️ «{voice}» ovozida yangi audio tayyorlandi va sizning tekshiruvingizni kutmoqda.\n{site}/dashboard",
  },
  ru: {
    linked: "✅ Аккаунт подключён: {name}.\n\n",
    help: "🎙 Бот озвучки\n\n1) Выберите голос: /ovoz 12 (ID — на странице голоса на сайте: {site}/voices)\n2) Отправьте текст — я покажу цену; нажмите «🔊 Озвучить», и придёт аудио.\n\n⚙️ /sozlama — скорость и интонация\n💰 /balans — баланс\n✉️ Связь с администратором: кнопка «Отправить админу» под сообщением",
    bad_code: "⚠️ Ссылка подключения устарела или неверна. Получите новую на сайте: Кабинет → Telegram.",
    need_link: "🔗 Чтобы озвучивать, сначала подключите аккаунт: на сайте Кабинет → «🤖 Telegram» → «Подключить».\n{site}/dashboard#telegram",
    no_voice: "Сначала выберите голос: /ovoz 12\nГолоса: {site}/voices",
    voice_set: "✅ Голос выбран: «{title}» (ID {id}) · {price} / 1000 символов\nТеперь отправьте текст.",
    voice_now: "Текущий голос: «{title}» (ID {id}).\nСменить: /ovoz 12",
    voice_bad: "⚠️ Голос с таким ID не найден или недоступен для AI.",
    quote: "🎙 «{title}» · {chars} симв. · {price}\n⚙️ {speed}, {mood}\n💰 Баланс: {balance}",
    btn_tts: "🔊 Озвучить — {price}",
    btn_admin: "✉️ Отправить админу",
    busy: "⏳ Готовлю…",
    done: "🎙 «{title}» · {price}\n💰 Осталось: {balance}",
    expired: "⌛ Запрос устарел — отправьте текст ещё раз.",
    funds: "⚠️ Недостаточно средств ({balance}). Пополнить: {site}/dashboard",
    too_long: "⚠️ Текст слишком длинный: максимум {max} символов.",
    failed: "⚠️ Ошибка озвучки. Деньги не списаны, попробуйте позже.",
    sent_admin: "✓ Сообщение отправлено администратору.",
    balance: "💰 Баланс: {balance}\nПополнить: {site}/dashboard",
    settings: "⚙️ Выберите скорость и интонацию:",
    pkg: { spot30: '📢 до 30 секунд', min1: '🎬 до 1 минуты', min3: '🎞 до 3 минут', hourly: '{hours} ч' },
    speed: { slow: '🐢 Медленнее', normal: 'Обычная скорость', fast: '🐇 Быстрее' },
    mood: { calm: '😌 Спокойная', normal: 'Обычная интонация', lively: '😃 Живая' },
    n_order_new: "🎙 Новый заказ #{id}: «{voice}»\n⏱ {what} · вам {share}\n🎯 Цель: {purpose}\n📅 Срок сдачи: {due}\n\nТекст и детали: {site}/dashboard",
    n_order_delivered: "✅ Заказ #{id} готов: «{voice}»\nПрослушайте и примите или попросите правку. Если не ответить за {days} дн., заказ примется автоматически.\n{site}/dashboard",
    n_order_completed: "💰 Заказ #{id} принят — на баланс зачислено {share}.",
    n_order_revision: "✏️ По заказу #{id} запрошена правка:\n«{note}»\n📅 Новый срок: {due}\n{site}/dashboard",
    n_order_cancelled: "↩️ Заказ #{id} отменён — {price} возвращено на баланс.",
    n_order_dispute: "⚖️ Клиент открыл спор по заказу #{id}. Администратор рассмотрит.\n{site}/dashboard",
    n_order_resolved: "⚖️ Спор по заказу #{id} решён.{note}\n{site}/dashboard",
    n_voice_approved: "🎉 Ваш голос «{voice}» одобрен и добавлен в каталог!\n{site}/voices/{id}",
    n_ai_approved: "✨ Ваш голос «{voice}» одобрен для AI-озвучки. Теперь клиенты могут озвучивать тексты вашим голосом, с каждой озвучки — ваша доля.\n{site}/voices/{id}",
    n_ai_rejected: "⚠️ Ваш голос «{voice}» не одобрен для AI: запись согласия не подтверждает, что голос принадлежит вам. Голос остаётся в каталоге для живых заказов. Вопросы: {site}/aloqa",
    n_voice_rejected: "⚠️ Ваш голос «{voice}» отклонён.{reason}\nМожно исправить и отправить снова: {site}/voices/new",
    n_order_due_soon: "⏰ Напоминание: срок сдачи заказа #{id} («{voice}») скоро — {due}.\nЗапишите и загрузите в кабинете: {site}/dashboard",
    n_order_overdue_owner: "⚠️ Срок заказа #{id} («{voice}») истёк. Сдайте как можно скорее — иначе клиент может отменить заказ и вернуть деньги.\n{site}/dashboard",
    n_order_overdue_buyer: "⚠️ Заказ #{id} («{voice}») не сдан в срок. Можно подождать или отменить его в кабинете и получить деньги назад полностью.\n{site}/dashboard",
    n_fb_done: "💡 Ваше предложение #{id} реализовано — спасибо! Улучшаем сайт вместе.{reply}",
    n_fb_reply: "💬 Ответ по вашему предложению #{id}:{reply}\n{site}/taklif",
    n_dub_done: "🎬 Дубляж #{id} готов: «{title}». Смотреть и скачать: {site}/dub/{id}",
    n_video_vip: "🎬 Вам открыт VIP-видео: теперь можно создавать видео до {min} минут в качестве «Pro».\n{site}/video#create",
    n_topup: "💳 Платёж принят: {amount} сум — на баланс зачислено {sum}. Спасибо!",
    n_ref_bonus: "🎁 Бонус за приглашение! {name}, которого вы пригласили, завершил первый заказ — на баланс зачислено {bonus}. Спасибо!",
    n_review_ask: "⭐ Заказ #{id} («{voice}») завершён. Оцените работу от 1 до 5 звёзд — это поможет другим клиентам:\n{site}/dashboard#orders",
    n_review_new: "⭐ Новая оценка: «{voice}» (заказ #{id}) — {stars}{text}\nМожно ответить: {site}/dashboard",
    n_legend_review: "🏛️ Для голоса «{voice}» подготовлено новое аудио, оно ждёт вашей проверки.\n{site}/dashboard",
  },
};
const langOf = (from) => (/^(ru|be|kk|uk)/.test((from && from.language_code) || '') ? 'ru' : 'uz');
function tr(lang, key, vars = {}) {
  return String(TXT[lang][key]).replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : site()));
}

/* ---------- Ulash (saytdan) ---------- */
function createCode(userId) {
  const code = crypto.randomBytes(8).toString('hex');
  run("DELETE FROM tg_link_codes WHERE user_id = ? OR expires_at < datetime('now')", userId);
  run("INSERT INTO tg_link_codes (code, user_id, expires_at) VALUES (?, ?, datetime('now', '+15 minutes'))", code, userId);
  return code;
}
const accountOf = (userId) => get('SELECT * FROM tg_accounts WHERE user_id = ?', userId);
function unlinkUser(userId) { run('DELETE FROM tg_accounts WHERE user_id = ?', userId); }
function linked(chatId) {
  return get(
    `SELECT a.*, u.name, u.balance_cents FROM tg_accounts a JOIN users u ON u.id = a.user_id
     WHERE a.chat_id = ? AND u.is_blocked = 0`, String(chatId),
  );
}

/* ---------- Kutilayotgan matnlar (tugma bosilguncha, 1 soat) ---------- */
const pending = new Map();
function keep(chatId, data) {
  const now = Date.now();
  for (const [k, v] of pending) if (now - v.at > 3600e3) pending.delete(k);
  const key = crypto.randomBytes(5).toString('hex');
  pending.set(key, { ...data, chatId: String(chatId), at: now });
  return key;
}

function ttsVoice(id) {
  const v = require('./tts/service').aiVoice(id);
  return v && v.category !== 'legend' ? v : null;
}

function settingsKeyboard(lang, acc) {
  const row = (kind, opts) => opts.map((o) => ({
    text: (acc[kind] || (kind === 'mood' ? 'lively' : 'normal')) === o ? '✓ ' + TXT[lang][kind][o] : TXT[lang][kind][o],
    callback_data: `${kind}:${o}`,
  }));
  return { inline_keyboard: [row('speed', ['slow', 'normal', 'fast']), row('mood', ['calm', 'normal', 'lively'])] };
}

/**
 * Xabarni ko'rib chiqadi. true — ishlov berildi; false — oddiy murojaat (adminga yuboriladi).
 * tg: { api, send, sendAudio, forward }
 */
async function handleMessage(msg, tg) {
  const chatId = String(msg.chat.id);
  const text = (msg.text || '').trim();
  const lang = langOf(msg.from);

  // Hisobni ulash: /start acc_<kod>
  const link = text.match(/^\/start\s+acc_([0-9a-f]{16})$/i);
  if (link) {
    const row = get("SELECT * FROM tg_link_codes WHERE code = ? AND expires_at > datetime('now')", link[1].toLowerCase());
    if (!row) { await tg.send(chatId, tr(lang, 'bad_code')); return true; }
    run('DELETE FROM tg_link_codes WHERE code = ?', row.code);
    run('DELETE FROM tg_accounts WHERE user_id = ? OR chat_id = ?', row.user_id, chatId);
    run('INSERT INTO tg_accounts (chat_id, user_id, lang) VALUES (?, ?, ?)', chatId, row.user_id, lang);
    const u = get('SELECT name FROM users WHERE id = ?', row.user_id);
    await tg.send(chatId, tr(lang, 'linked', { name: u.name }) + tr(lang, 'help'));
    return true;
  }

  const acc = linked(chatId);
  // Ovoz sahifasidan: /start v_12
  const pick = text.match(/^\/start\s+v_(\d+)$/i) || text.match(/^\/ovoz(?:@\w+)?\s+(\d+)$/i);
  if (pick) {
    if (!acc) { await tg.send(chatId, tr(lang, 'need_link')); return true; }
    const v = ttsVoice(pick[1]);
    if (!v) { await tg.send(chatId, tr(lang, 'voice_bad')); return true; }
    run('UPDATE tg_accounts SET voice_id = ? WHERE chat_id = ?', v.id, chatId);
    await tg.send(chatId, tr(lang, 'voice_set', { title: v.title, id: v.id, price: usd(v.ai_price_cents, lang) }));
    return true;
  }
  if (!acc) return false; // ulanmagan: avvalgidek admin bilan aloqa

  if (/^\/(start|help|yordam)\b/i.test(text)) { await tg.send(chatId, tr(lang, 'help')); return true; }
  if (/^\/balans\b/i.test(text)) { await tg.send(chatId, tr(lang, 'balance', { balance: usd(acc.balance_cents, lang) })); return true; }
  if (/^\/sozlama\b/i.test(text)) { await tg.send(chatId, tr(lang, 'settings'), { reply_markup: settingsKeyboard(lang, acc) }); return true; }
  if (/^\/ovoz\b/i.test(text)) {
    const v = acc.voice_id && ttsVoice(acc.voice_id);
    await tg.send(chatId, v ? tr(lang, 'voice_now', { title: v.title, id: v.id }) : tr(lang, 'no_voice'));
    return true;
  }
  if (text.startsWith('/')) { await tg.send(chatId, tr(lang, 'help')); return true; }
  // Matn emas (rasm, ovozli xabar...) — adminga
  if (!text) return false;

  const voice = acc.voice_id && ttsVoice(acc.voice_id);
  const key = keep(chatId, { text, messageId: msg.message_id, from: msg.from, voiceId: voice ? voice.id : null });
  const adminBtn = { text: tr(lang, 'btn_admin'), callback_data: 'adm:' + key };
  if (!voice) {
    await tg.send(chatId, tr(lang, 'no_voice'), { reply_markup: { inline_keyboard: [[adminBtn]] } });
    return true;
  }
  const clean = text.replace(/[ \t]+/g, ' ');
  if (clean.length > config.AI_MAX_CHARS) { await tg.send(chatId, tr(lang, 'too_long', { max: config.AI_MAX_CHARS })); return true; }
  const price = require('./tts/service').priceFor(voice, clean.length);
  await tg.send(chatId, tr(lang, 'quote', {
    title: voice.title, chars: clean.length, price: usd(price, lang), balance: usd(acc.balance_cents, lang),
    speed: TXT[lang].speed[acc.speed || 'normal'], mood: TXT[lang].mood[acc.mood || 'lively'],
  }), {
    reply_to_message_id: msg.message_id,
    reply_markup: { inline_keyboard: [[{ text: tr(lang, 'btn_tts', { price: usd(price, lang) }), callback_data: 'tts:' + key }], [adminBtn]] },
  });
  return true;
}

async function handleCallback(cq, tg) {
  const chatId = String(cq.message && cq.message.chat ? cq.message.chat.id : cq.from.id);
  const lang = langOf(cq.from);
  const [kind, val] = String(cq.data || '').split(':');
  await tg.api('answerCallbackQuery', { callback_query_id: cq.id }).catch(() => {});
  const acc = linked(chatId);
  if (!acc) return tg.send(chatId, tr(lang, 'need_link'));

  if (kind === 'speed' || kind === 'mood') {
    const ok = kind === 'speed' ? ['slow', 'normal', 'fast'] : ['calm', 'normal', 'lively'];
    if (!ok.includes(val)) return;
    run(`UPDATE tg_accounts SET ${kind} = ? WHERE chat_id = ?`, val, chatId);
    return tg.api('editMessageReplyMarkup', {
      chat_id: chatId, message_id: cq.message.message_id, reply_markup: settingsKeyboard(lang, { ...acc, [kind]: val }),
    }).catch(() => {});
  }

  const p = pending.get(val);
  if (!p || p.chatId !== chatId) return tg.send(chatId, tr(lang, 'expired'));
  pending.delete(val); // ikki marta bosilmasin

  if (kind === 'adm') {
    await tg.forward({ chat: { id: chatId }, message_id: p.messageId, from: p.from });
    return tg.send(chatId, tr(lang, 'sent_admin'));
  }
  if (kind !== 'tts') return;
  await tg.api('editMessageReplyMarkup', { chat_id: chatId, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
  const wait = await tg.send(chatId, tr(lang, 'busy'));
  const tts = require('./tts/service');
  try {
    const job = await tts.generate({
      userId: acc.user_id, voiceId: p.voiceId, text: p.text, source: 'telegram', speed: acc.speed, mood: acc.mood,
    });
    const voice = get('SELECT title FROM voices WHERE id = ?', job.voice_id);
    const balance = get('SELECT balance_cents FROM users WHERE id = ?', acc.user_id).balance_cents;
    const file = path.join(config.UPLOAD_DIR, job.result_path);
    await tg.sendAudio(chatId, fs.readFileSync(file), `golos-${job.id}${path.extname(file)}`, {
      caption: tr(lang, 'done', { title: voice.title, price: usd(job.price_cents, lang), balance: usd(balance, lang) }),
      title: voice.title, performer: 'Golos Uzbekistana', reply_to_message_id: p.messageId,
    });
  } catch (err) {
    if (!(err instanceof tts.TtsError)) { console.error('Telegram TTS:', err.message); return tg.send(chatId, tr(lang, 'failed')); }
    const bal = get('SELECT balance_cents FROM users WHERE id = ?', acc.user_id).balance_cents;
    const key = { INSUFFICIENT_FUNDS: 'funds', TEXT_TOO_LONG: 'too_long', VOICE_NOT_AVAILABLE: 'voice_bad' }[err.code] || 'failed';
    await tg.send(chatId, tr(lang, key, { balance: usd(bal, lang), max: config.AI_MAX_CHARS }));
  } finally {
    if (wait && wait.message_id) tg.api('deleteMessage', { chat_id: chatId, message_id: wait.message_id }).catch(() => {});
  }
}

/**
 * Foydalanuvchiga Telegram xabarnoma (hisobini botga ulagan bo'lsa). Hech qachon xato tashlamaydi.
 * key — TXT dagi n_* kaliti; vars — {id}, {voice}, ... (pul qiymatlarini sentda: *_cents)
 */
function notifyUser(userId, key, vars = {}) {
  try {
    const tg = require('./telegram');
    if (!userId) return;
    const u = get('SELECT id, email, name, locale, email_notify, is_blocked FROM users WHERE id = ?', userId);
    if (!u || u.is_blocked) return;
    const acc = tg.isEnabled() && get('SELECT chat_id, lang FROM tg_accounts WHERE user_id = ?', userId);
    // Telegram ulanmagan bo'lsa — email orqali (foydalanuvchi o'chirmagan bo'lsa)
    if (!acc) return emailUser(u, key, vars);
    // Saytda tanlangan til va yozuv (kirill) hisobga olinadi; tanlanmagan bo'lsa — Telegram tili
    const lang = (u.locale || acc.lang) === 'ru' ? 'ru' : 'uz';
    const text = tr(lang, key, fillVars(lang, vars));
    tg.sendTo(acc.chat_id, u.locale === 'uz-cyrl' ? require('./translit').toCyrillic(text) : text);
  } catch (err) {
    console.error('Telegram notifyUser:', err.message);
  }
}

function fillVars(lang, vars) {
  const v = { ...vars };
  for (const k of Object.keys(v)) if (k.endsWith('_cents')) v[k.slice(0, -6)] = usd(Number(v[k]) || 0, lang);
  if (v.due) v.due = require('./i18n').dt(v.due);
  if (v.pkg) v.what = String(TXT[lang].pkg[v.pkg] || TXT[lang].pkg.hourly).replace('{hours}', v.hours)
    + (v.license === 'broadcast' ? (lang === 'ru' ? ' · 📺 ТВ/радио' : ' · 📺 TV/radio') : '');
  return v;
}

/** Xabarnomalarni o'chirish havolasi uchun imzo (bazadagi maxfiy kalit bilan) */
function notifySecret() {
  let row = get("SELECT value FROM settings WHERE key = 'notify_secret'");
  if (!row) {
    run("INSERT OR IGNORE INTO settings (key, value) VALUES ('notify_secret', ?)", crypto.randomBytes(24).toString('hex'));
    row = get("SELECT value FROM settings WHERE key = 'notify_secret'");
  }
  return row.value;
}
const unsubToken = (userId) => crypto.createHmac('sha256', notifySecret()).update('unsub:' + userId).digest('hex').slice(0, 24);

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const UNSUB = { uz: "Bunday xatlarni olishni xohlamasangiz — o'chirib qo'ying", 'uz-cyrl': 'Бундай хатларни олишни хоҳламасангиз — ўчириб қўйинг', ru: 'Отписаться от таких писем' };
const TG_HINT = {
  uz: "💡 Xabarlarni Telegram'da darhol olish uchun: Kabinet → «🤖 Telegram» → «Ulash».",
  'uz-cyrl': "💡 Хабарларни Telegram'да дарҳол олиш учун: Кабинет → «🤖 Telegram» → «Улаш».",
  ru: '💡 Чтобы получать уведомления сразу в Telegram: Кабинет → «🤖 Telegram» → «Подключить».',
};

function emailUser(u, key, vars) {
  const mail = require('./mail');
  if (!mail.enabled() || !u.email || !u.email_notify) return;
  const loc = ['ru', 'uz-cyrl'].includes(u.locale) ? u.locale : 'uz';
  const lang = loc === 'ru' ? 'ru' : 'uz';
  let text = tr(lang, key, fillVars(lang, vars));
  if (loc === 'uz-cyrl') text = require('./translit').toCyrillic(text);
  const lines = text.split('\n');
  const subject = lines[0].replace(/^[^\p{L}\d]+/u, '').slice(0, 120) || 'Golos Uzbekistana';
  const unsub = `${site()}/notify/off?u=${u.id}&t=${unsubToken(u.id)}`;
  const linkify = (s) => esc(s).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#0b7a8f">$1</a>');
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.55;color:#1d2a33;max-width:560px">
<p style="margin:0 0 14px;font-weight:bold;color:#0b7a8f">Golos Uzbekistana</p>
${lines.map((l) => `<p style="margin:0 0 8px">${linkify(l)}</p>`).join('')}
<p style="margin:18px 0 6px;color:#5b6b75;font-size:13px">${esc(TG_HINT[loc])}</p>
<p style="margin:0;color:#8a98a2;font-size:12px"><a href="${unsub}" style="color:#8a98a2">${esc(UNSUB[loc])}</a></p></div>`;
  mail.send({ to: u.email, subject, html, text: text + '\n\n' + TG_HINT[loc] + '\n' + UNSUB[loc] + ': ' + unsub })
    .catch((err) => console.error('Email xabarnoma:', err.message));
}

module.exports = { handleMessage, handleCallback, createCode, accountOf, unlinkUser, notifyUser, unsubToken };
