import { useState } from 'react';
import { Image, Modal, Pressable, Text, View } from 'react-native';
import { Tabs } from 'expo-router/js-tabs';
import { useApp } from '../../src/app-context';

const icon = (emoji) => function TabIcon({ focused }) {
  return <Text style={{ fontSize: 20, opacity: focused ? 1 : 0.6 }}>{emoji}</Text>;
};

const LANGS = [['uz', 'UZ', "O'zbekcha"], ['uz-cyrl', 'ЎЗ', 'Ўзбекча'], ['ru', 'RU', 'Русский']];

/** Har bir ekran tepasidagi til tugmasi: bosilsa 3 ta tildan biri tanlanadi */
function LangButton() {
  const { c, lang, setLang } = useApp();
  const [open, setOpen] = useState(false);
  const cur = LANGS.find((l) => l[0] === lang) || LANGS[0];
  return (
    <>
      <Pressable onPress={() => setOpen(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Til / Язык"
        style={{ marginRight: 12, flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: c.line, borderRadius: 10, paddingVertical: 5, paddingHorizontal: 9 }}>
        <Text style={{ fontSize: 15 }}>🌐</Text>
        <Text style={{ color: c.text, fontWeight: '700', fontSize: 13 }}>{cur[1]}</Text>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable onPress={() => setOpen(false)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'flex-end', paddingTop: 90, paddingRight: 12 }}>
          <View style={{ backgroundColor: c.card, borderColor: c.line, borderWidth: 1, borderRadius: 14, paddingVertical: 6, minWidth: 180 }}>
            {LANGS.map(([code, , label]) => (
              <Pressable key={code} onPress={() => { setLang(code); setOpen(false); }}
                style={({ pressed }) => ({ paddingVertical: 12, paddingHorizontal: 16, backgroundColor: pressed ? c.primarySoft : 'transparent' })}>
                <Text style={{ color: code === lang ? c.primary : c.text, fontWeight: code === lang ? '700' : '500', fontSize: 16 }}>
                  {code === lang ? '✓ ' : '   '}{label}
                </Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

/** Bosh sahifa sarlavhasi: logotip + «Golos Uzbekistana» (saytdagidek, ikkinchi so'z rangli) */
function BrandTitle() {
  const { c } = useApp();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Image source={require('../../assets/logo-96.png')} style={{ width: 34, height: 34, borderRadius: 9 }} accessibilityIgnoresInvertColors />
      <Text style={{ color: c.text, fontSize: 19, fontWeight: '800' }}>
        Golos <Text style={{ color: c.primary }}>Uzbekistana</Text>
      </Text>
    </View>
  );
}

export default function TabsLayout() {
  const { c, t } = useApp();
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: c.card },
        headerTintColor: c.text,
        headerRight: () => <LangButton />,
        tabBarStyle: { backgroundColor: c.card, borderTopColor: c.line },
        tabBarActiveTintColor: c.primary,
        tabBarInactiveTintColor: c.muted,
        sceneStyle: { backgroundColor: c.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('tab.voices'), headerTitle: () => <BrandTitle />, tabBarIcon: icon('🎙️') }} />
      <Tabs.Screen name="add" options={{ title: t('tab.add'), headerTitle: t('vn.screen'), tabBarIcon: icon('➕') }} />
      <Tabs.Screen name="video" options={{ title: t('tab.video'), tabBarIcon: icon('🎥') }} />
      <Tabs.Screen name="orders" options={{ title: t('tab.orders'), headerTitle: t('tab.orders_title'), tabBarIcon: icon('📦') }} />
      <Tabs.Screen name="chat" options={{ title: t('tab.chat'), headerTitle: t('chat.title'), tabBarIcon: icon('💬') }} />
      <Tabs.Screen name="account" options={{ title: t('tab.account'), tabBarIcon: icon('👤') }} />
    </Tabs>
  );
}
