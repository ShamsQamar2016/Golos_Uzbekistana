// Ilova holati: til, foydalanuvchi (kirish), ranglar (kunduzgi / tungi rejim).
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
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
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const saved = await SecureStore.getItemAsync(LANG_KEY);
        if (saved && STRINGS[saved]) setLangState(saved);
      } catch { /* saqlangan til yo'q */ }
      if (await api.loadToken()) {
        try { setUser((await api.get('/me')).user); } catch { setUser(null); }
      }
      setReady(true);
    })();
  }, []);

  useEffect(() => { api.setLang(lang); }, [lang]);

  const setLang = useCallback(async (l) => {
    setLangState(l);
    api.setLang(l);
    try { await SecureStore.setItemAsync(LANG_KEY, l); } catch { /* muhim emas */ }
  }, []);

  const t = useCallback((key, vars) => {
    const s = (STRINGS[lang] && STRINGS[lang][key]) || STRINGS.uz[key] || key;
    return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s;
  }, [lang]);

  const login = useCallback(async (email, password) => {
    const r = await api.post('/auth/login', { email, password });
    await api.setToken(r.token);
    setUser(r.user);
  }, []);
  const register = useCallback(async (data) => {
    const r = await api.post('/auth/register', data);
    await api.setToken(r.token);
    setUser(r.user);
  }, []);
  const logout = useCallback(async () => {
    try { await api.post('/auth/logout'); } catch { /* baribir chiqamiz */ }
    await api.setToken(null);
    setUser(null);
  }, []);
  const refreshUser = useCallback(async () => {
    if (!api.hasToken()) return setUser(null);
    try { setUser((await api.get('/me')).user); } catch (e) { if (e.status === 401) setUser(null); }
  }, []);

  const value = useMemo(() => ({
    t, lang, setLang, user, ready, login, register, logout, refreshUser,
    c: DARK, dark: true,
  }), [t, lang, setLang, user, ready, login, register, logout, refreshUser]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useApp = () => useContext(Ctx);
