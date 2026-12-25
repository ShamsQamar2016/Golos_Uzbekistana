/** Кўчгандан кейин контейнер ичида: ташқи калитлар ишлайдими. Фақат ўқийди: хабар, хат, тўлов юборилмайди, пул сарфланмайди. */
import { createRequire } from 'node:module';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite');
const E = process.env; const ME = 'http://127.0.0.1:3000';
const db = new DatabaseSync(path.join(E.DATA_DIR, 'golos.db'), { readOnly: true });
const j = async (u, o = {}) => { try { const r = await fetch(u, { ...o, signal: AbortSignal.timeout(15000) }); return { s: r.status, b: await r.json().catch(() => ({})) }; } catch (e) { return { s: 0, b: {}, e: e.message }; } };
const say = (ok, t) => console.log(`${ok ? 'OK  ' : 'XATO'} ${t}`);

const tg = `https://api.telegram.org/bot${E.TELEGRAM_BOT_TOKEN}`;
let r = await j(`${tg}/getMe`); say(r.b.ok, `bot: @${r.b.result?.username}`);
r = await j(`${tg}/getWebhookInfo`); say(r.b.ok && !r.b.result.url, `bot navbati: ${r.b.result?.pending_update_count} ta kutayotgan xabar`);
r = await j('https://api.resend.com/domains', { headers: { Authorization: `Bearer ${E.RESEND_API_KEY}` } });
say(r.s === 200 || r.b.name === 'restricted_api_key', `pochta: ${r.s} ${r.s === 200 ? r.b.data.map((d) => `${d.name}=${d.status}`).join(' ') : r.b.name}`);
r = await j('https://api.elevenlabs.io/v1/user/subscription', { headers: { 'xi-api-key': E.ELEVENLABS_API_KEY } });
say(r.s === 200 || r.b.detail?.status === 'missing_permissions', `ElevenLabs: ${r.s} ${r.s === 200 ? `${r.b.character_count}/${r.b.character_limit} belgi, ovoz joyi ${r.b.voice_slots_used}/${r.b.voice_limit}` : r.b.detail?.status}`);
r = await j('https://api.anthropic.com/v1/models?limit=1', { headers: { 'x-api-key': E.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' } });
say(r.s === 200, `Claude AI: ${r.s}`);
const pay = (k) => j(`${ME}/pay/payme`, { method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Basic ' + Buffer.from('Paycom:' + k).toString('base64') }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'CheckTransaction', params: { id: 'yoq' } }) });
const ch = (() => { try { return JSON.parse(db.prepare("SELECT value FROM settings WHERE key = 'payme_key_changed'").get().value).key; } catch { return ''; } })();
const a = (await pay('xato')).b.error?.code, b = (await pay(ch || E.PAYME_KEY)).b.error?.code;
say(a === -32504 && b === -31003, `Payme eshigi: begona kalit ${a}, o'z kaliti ${b}; sinov rejimi: ${/^(1|true)$/i.test(E.PAYME_TEST || '') ? 'ha' : `yo'q (${E.PAYME_TEST ? 'boshqa qiymat' : "bo'sh"})`}`);
const n = (q) => db.prepare(q).get().n;
say(true, `hozir bazada: odam ${n('SELECT COUNT(*) n FROM users')}, balans ${n('SELECT SUM(balance_cents) n FROM users')}, harakat ${n('SELECT COUNT(*) n FROM transactions')}, ovoz ${n('SELECT COUNT(*) n FROM voices')}`);
