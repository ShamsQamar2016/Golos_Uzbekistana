// Ilova holati: til, foydalanuvchi (kirish), ranglar (kunduzgi / tungi rejim).
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { getLocales } from 'expo-localization';
import STRINGS from './strings';
import * as api from './api';

const LIGHT = {
  bg: '#F4F6F8', card: '#FFFFFF', text: '#14202B', muted: '#5F6B76', line: '#E2E7EC',
  primary: '#0E7C86', primarySoft: '#E3F3F4', onPrimary: '#FFFFFF',
  green: '#1E8E4E', greenSoft: '#E6F5EC', red: '#C0392B', redSoft: '#FBEAEA', gold: '#B7791F', goldSoft: '#FDF3E1',
  input: '#FFFFFF',
};
const DARK = {
  bg: '#0F1720', card: '#18232E', text: '#E6EDF3', muted: '#9AA7B2', line: '#2A3744',
  primary: '#3FB8C2', primarySoft: '#16343A', onPrimary: '#06232A',
  green: '#4CC57F', greenSoft: '#143524', red: '#EF6F61', redSoft: '#3A1D1A', gold: '#E2B254', goldSoft: '#3A2E14',
  input: '#111B24',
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
  const scheme = useColorScheme();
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
    c: scheme === 'dark' ? DARK : LIGHT, dark: scheme === 'dark',
  }), [t, lang, setLang, user, ready, login, register, logout, refreshUser, scheme]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useApp = () => useContext(Ctx);
