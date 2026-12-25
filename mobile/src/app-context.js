// Ilova holati: til, foydalanuvchi (kirish), ranglar (kunduzgi / tungi rejim).
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { getLocales } from 'expo-localization';
import STRINGS from './strings';
import * as api from './api';

// Studiya (qorong'i) mavzusi — sayt bilan bir xil ranglar
const DARK = {
  bg: '#0A0F14', card: '#141D27', text: '#EEF4F7', muted: '#8EA2B2', line: '#223040',
  primary: '#2BB8CC', primarySoft: '#10303A', onPrimary: '#FFFFFF', btn: '#0D8EA3',
  accent: '#FF7A1A', accentSoft: '#3A2414', onAccent: '#FFFFFF', hero: '#06343F', heroLine: '#145866',
  green: '#3CC17A', greenSoft: '#12301F', red: '#EF6B6B', redSoft: '#3A1717', gold: '#E0B14A', goldSoft: '#33290F',
  input: '#101821',
};

const Ctx = createContext(null);
const LANG_KEY = 'gu_lang';
const USER_KEY = 'gu_user'; // oxirgi ko'rilgan hisob: internet yo'q paytda ham «kirilgan» holat saqlanadi
const RATE_KEY = 'gu_rate';
const keep = (k, v) => (v ? SecureStore.setItemAsync(k, JSON.stringify(v)) : SecureStore.deleteItemAsync(k)).catch(() => {});
const kept = async (k) => { try { return JSON.parse(await SecureStore.getItemAsync(k)); } catch { return null; } };

function deviceLang() {
  try {
    const l = getLocales()[0] || {};
    if (l.languageCode === 'ru') return 'ru';
    if (l.languageCode === 'uz' && /Cyrl/i.test(l.languageTag || '')) return 'uz-cyrl';
  } catch { /* qurilma tilini aniqlab bo'lmadi */ }
  return 'uz';
}

export function AppProvider({ children }) {
  const [lang, setLangState] = useState(deviceLang());
  const [user, setUserState] = useState(null);
  const [ready, setReady] = useState(false);
  const [config, setConfig] = useState(null);
  const setUser = useCallback((u) => { setUserState(u); keep(USER_KEY, u ? { id: u.id, name: u.name, email: u.email, role: u.role, balance_cents: u.balance_cents, display_name: u.display_name, public_name: u.public_name, avatar: u.avatar, avatar_url: u.avatar_url, email_pending: u.email_pending } : null); }, []);
  const loadConfig = useCallback(async () => {
    try { const r = await api.get('/config'); api.setRate(r.uzs_rate); keep(RATE_KEY, r.uzs_rate); setConfig(r); } catch { /* internet yo'q — avvalgi kurs ishlatiladi */ }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const saved = await SecureStore.getItemAsync(LANG_KEY);
        if (saved && STRINGS[saved]) setLangState(saved);
      } catch { /* saqlangan til yo'q */ }
      api.setRate(await kept(RATE_KEY));
      if (await api.loadToken()) {
        // Avval saqlangan hisob ko'rsatiladi; faqat server «kirish eskirgan» desa chiqariladi (internet yo'qligi sabab emas)
        const last = await kept(USER_KEY);
        if (last) setUserState(last);
        const check = api.get('/me').then((r) => setUser(r.user)).catch((e) => { if (e.status === 401) setUser(null); });
        if (!last) await check;
      }
      setReady(true);
      loadConfig();
    })();
    // Ilovaga qaytilganda (masalan, internet paydo bo'lgach) hisob va kurs yangilanadi
    const sub = AppState.addEventListener('change', (st) => {
      if (st !== 'active') return;
      if (api.hasToken()) api.get('/me').then((r) => setUser(r.user)).catch((e) => { if (e.status === 401) setUser(null); });
      loadConfig();
    });
    return () => sub.remove();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { api.setLang(lang); }, [lang]);

  const setLang = useCallback(async (l) => {
    setLangState(l);
    api.setLang(l);
    try { await SecureStore.setItemAsync(LANG_KEY, l); } catch { /* muhim emas */ }
  }, []);

  const noMusic = Boolean(config && config.features && config.features.music === false);
  const t = useCallback((key, vars) => {
    // Fon musiqasi hali yuklanmagan bo'lsa — musiqasiz variant («kalit.nm»)
    if (noMusic && STRINGS.uz[key + '.nm']) key += '.nm';
    const s = (STRINGS[lang] && STRINGS[lang][key]) || STRINGS.uz[key] || key;
    return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s;
  }, [lang, noMusic]);

  const login = useCallback(async (email, password) => {
    const r = await api.post('/auth/login', { email, password });
    await api.setToken(r.token);
    setUser(r.user);
    return r.user;
  }, [setUser]);
  const register = useCallback(async (data) => {
    const r = await api.post('/auth/register', data);
    await api.setToken(r.token);
    setUser(r.user);
    return r.user;
  }, [setUser]);
  const logout = useCallback(async () => {
    try { await api.post('/auth/logout'); } catch { /* baribir chiqamiz */ }
    await api.setToken(null);
    setUser(null);
  }, [setUser]);
  const refreshUser = useCallback(async () => {
    if (!api.hasToken()) return setUser(null);
    try { setUser((await api.get('/me')).user); } catch (e) { if (e.status === 401) setUser(null); }
  }, [setUser]);

  const value = useMemo(() => ({
    t, lang, setLang, user, setUser, ready, login, register, logout, refreshUser, config,
    features: (config && config.features) || {},
    c: DARK, dark: true,
  }), [t, lang, setLang, user, setUser, ready, login, register, logout, refreshUser, config]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useApp = () => useContext(Ctx);
