// Sayt API bilan ishlash: token, til va xatolar shu yerda.
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';

export const API_URL = String((Constants.expoConfig && Constants.expoConfig.extra && Constants.expoConfig.extra.apiUrl) || 'https://sonomedia.uz').replace(/\/$/, '');
const BASE = API_URL + '/api/m/v1';
const TOKEN_KEY = 'gu_token';

let token = null;
let lang = 'uz';

export async function loadToken() {
  try { token = await SecureStore.getItemAsync(TOKEN_KEY); } catch { token = null; }
  return token;
}
export async function setToken(t) {
  token = t || null;
  try {
    if (t) await SecureStore.setItemAsync(TOKEN_KEY, t);
    else await SecureStore.deleteItemAsync(TOKEN_KEY);
  } catch { /* qurilma xotirasi ishlamasa — sessiya faqat shu ochilishda yashaydi */ }
}
export function setLang(l) { lang = l; }
export function hasToken() { return Boolean(token); }

export class ApiError extends Error {
  constructor(status, code, message, data) {
    super(message || code);
    this.status = status;
    this.code = code;
    this.data = data || {};
  }
}

export function authHeaders() {
  const h = { 'Accept-Language': lang };
  if (token) h.Authorization = 'Bearer ' + token;
  return h;
}

/** To'liq manzil (audio/video/rasm uchun): /api/m/v1/... yoki /voices/... */
export function fullUrl(path) {
  if (!path) return null;
  if (/^https?:/.test(path)) return path;
  return path.startsWith('/api/') ? API_URL + path : BASE + path;
}

/** Audio/video manbasi: URL + token sarlavhasi */
export function mediaSource(path) {
  return { uri: fullUrl(path), headers: authHeaders() };
}

export async function api(method, path, body) {
  const headers = authHeaders();
  let payload;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  let res;
  try {
    res = await fetch(BASE + path, { method, headers, body: payload });
  } catch {
    throw new ApiError(0, 'NETWORK', lang === 'ru' ? 'Нет связи с сервером. Проверьте интернет.' : lang === 'uz-cyrl' ? 'Сервер билан алоқа йўқ. Интернетни текширинг.' : "Server bilan aloqa yo'q. Internetni tekshiring.");
  }
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  if (!res.ok) {
    if (res.status === 401 && token) await setToken(null);
    let msg = data && data.message;
    if (!msg && res.status >= 500) {
      // Server qayta ishga tushayotgan yoki vaqtincha ishlamayotgan bo'lsa (masalan, yangilanish paytida)
      msg = lang === 'ru' ? 'Сервер временно недоступен. Попробуйте через минуту.'
        : lang === 'uz-cyrl' ? 'Сервер вақтинча ишламаяпти. Бир дақиқадан кейин уриниб кўринг.'
          : "Server vaqtincha ishlamayapti. Bir daqiqadan keyin urinib ko'ring.";
    }
    throw new ApiError(res.status, (data && data.error) || 'HTTP_' + res.status, msg || 'Error ' + res.status, data);
  }
  return data;
}

export const get = (p) => api('GET', p);
export const post = (p, b) => api('POST', p, b === undefined ? {} : b);
export const patch = (p, b) => api('PATCH', p, b);

/** Faylni yuklash: file = { uri, name, mimeType } (rasm yoki hujjat tanlagichdan) */
export function upload(path, field, file, extra) {
  const fd = new FormData();
  fd.append(field, { uri: file.uri, name: file.name || 'file', type: file.mimeType || 'application/octet-stream' });
  for (const [k, v] of Object.entries(extra || {})) fd.append(k, String(v));
  return api('POST', path, fd);
}

/** Narxlar so'mda (Markaziy bank kursi, /config dan). Kurs hali kelmagan bo'lsa — dollarda. Sayt bilan bir xil yaxlitlash (src/som.js) */
let uzsRate = 0;
export function setRate(r) { uzsRate = Number(r) > 1000 ? Number(r) : 0; }
export const hasRate = () => uzsRate > 0;
const WORD = { ru: 'сум', 'uz-cyrl': 'сўм', uz: "so'm" };
export const money = (cents) => {
  const n = Number(cents || 0);
  const sign = n < 0 ? '−' : '';
  if (!uzsRate) return sign + '$' + (Math.abs(n) / 100).toFixed(2).replace(/\.00$/, '');
  const v = (Math.abs(n) / 100) * uzsRate;
  const step = v >= 1000 ? 100 : 10;
  return sign + String(Math.round(v / step) * step).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0') + '\u00a0' + (WORD[lang] || WORD.uz);
};

/** Server vaqti (UTC) -> Toshkent vaqti: 2026-12-26 15:30 */
export const dt = (s, len = 16) => {
  if (!s) return '';
  const d = new Date(String(s).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(s)) ? '' : 'Z'));
  if (Number.isNaN(d.getTime())) return String(s).slice(0, len);
  return new Date(d.getTime() + 5 * 3600 * 1000).toISOString().slice(0, len).replace('T', ' ');
};
