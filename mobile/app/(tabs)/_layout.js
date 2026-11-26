import { Text } from 'react-native';
import { Tabs } from 'expo-router/js-tabs';
import { useApp } from '../../src/app-context';

const icon = (emoji) => function TabIcon({ focused }) {
  return <Text style={{ fontSize: 20, opacity: focused ? 1 : 0.6 }}>{emoji}</Text>;
};

export default function TabsLayout() {
  const { c, t } = useApp();
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: c.card },
        headerTintColor: c.text,
        tabBarStyle: { backgroundColor: c.card, borderTopColor: c.line },
        tabBarActiveTintColor: c.primary,
        tabBarInactiveTintColor: c.muted,
        sceneStyle: { backgroundColor: c.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('tab.voices'), headerTitle: t('app'), tabBarIcon: icon('🎙️') }} />
      <Tabs.Screen name="video" options={{ title: t('tab.video'), tabBarIcon: icon('🎥') }} />
      <Tabs.Screen name="orders" options={{ title: t('tab.orders'), tabBarIcon: icon('📦') }} />
      <Tabs.Screen name="chat" options={{ title: t('tab.chat'), headerTitle: t('chat.title'), tabBarIcon: icon('💬') }} />
      <Tabs.Screen name="account" options={{ title: t('tab.account'), tabBarIcon: icon('👤') }} />
    </Tabs>
  );
}
