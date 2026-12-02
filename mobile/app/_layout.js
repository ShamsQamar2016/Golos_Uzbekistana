import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AppProvider, useApp } from '../src/app-context';
import { Loading } from '../src/ui';

function Root() {
  const { c, t, ready, dark } = useApp();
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
