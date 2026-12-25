import { useEffect, useRef } from 'react';
import { Alert, AppState } from 'react-native';
import * as Updates from 'expo-updates';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AppProvider, useApp } from '../src/app-context';
import { Loading } from '../src/ui';

/**
 * Ilovaning o'zi yangilanishi (EAS Update): ochilganda va har 30 daqiqada (ilovaga qaytilganda) yangi versiya
 * bormi — tekshiradi, bo'lsa orqa fonda yuklab oladi va «Yangilash» taklif qiladi. APK qayta o'rnatish shart emas.
 */
function useAutoUpdate(t) {
  const last = useRef(0);
  const asked = useRef(false);
  useEffect(() => {
    if (__DEV__ || !Updates.isEnabled) return undefined;
    const check = async () => {
      if (asked.current || Date.now() - last.current < 30 * 60 * 1000) return;
      last.current = Date.now();
      try {
        const r = await Updates.checkForUpdateAsync();
        if (!r.isAvailable) return;
        await Updates.fetchUpdateAsync();
        asked.current = true;
        Alert.alert('🎉 ' + t('upd.title'), t('upd.text'), [
          { text: t('upd.later'), style: 'cancel' },
          { text: t('upd.now'), onPress: () => Updates.reloadAsync().catch(() => {}) },
        ]);
      } catch { /* internet yo'q — keyingi safar */ }
    };
    check();
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') check(); });
    return () => sub.remove();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

function Root() {
  const { c, t, ready, dark } = useApp();
  useAutoUpdate(t);
  if (!ready) return <Loading />;
  return (
    <>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: c.card },
          headerTintColor: c.text,
          contentStyle: { backgroundColor: c.bg },
          headerBackTitle: '',
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="login" options={{ title: t('auth.login'), presentation: 'modal' }} />
        <Stack.Screen name="register" options={{ title: t('auth.register'), presentation: 'modal' }} />
        <Stack.Screen name="verify" options={{ title: t('verify.title'), presentation: 'modal' }} />
        <Stack.Screen name="voice/[id]" options={{ title: '' }} />
        <Stack.Screen name="video/[id]" options={{ title: t('video.script') }} />
        <Stack.Screen name="voice-new" options={{ title: t('vn.screen') }} />
        <Stack.Screen name="dub/index" options={{ title: t('dub.title') }} />
        <Stack.Screen name="dub/[id]" options={{ title: t('dub.title') }} />
      </Stack>
    </>
  );
}

export default function Layout() {
  return (
    <AppProvider>
      <Root />
    </AppProvider>
  );
}
