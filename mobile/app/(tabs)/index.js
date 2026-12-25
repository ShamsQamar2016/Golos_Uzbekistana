// Ovozlar katalogi: qidiruv va filtrlar
import { useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useApp } from '../../src/app-context';
import { get, money } from '../../src/api';
import { Avatar, Badge, Button, Card, Chip, ErrorBox, Field, Hero, Loading, T, useLoad } from '../../src/ui';

// Qidiruv uchun tayyor variantlar (3+ so'z — AI ularni filtrlarga aylantiradi)
const SUGGEST = ['ad', 'book', 'cartoon', 'formal', 'warm', 'young', 'senior', 'ru', 'kids', 'radio'];

export default function Voices() {
  const { t, c, lang, features } = useApp();
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [gender, setGender] = useState('');
  const [dialect, setDialect] = useState('');
  const [search, setSearch] = useState('');
  const qs = new URLSearchParams({ q: search, category, gender, dialect }).toString();
  const { data, error, loading, reload } = useLoad(() => get('/voices?' + qs), [qs, lang]);

  const header = (
    <View style={{ gap: 10, marginBottom: 6 }}>
      <Hero eyebrow={'🎧 ' + t('home.eyebrow')} title={t('home.title_a')} accent={t('home.title_b')} sub={t('home.sub')} />
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <Field placeholder={t('voices.search_ph')} value={q} onChangeText={(x) => { setQ(x); if (!x.trim()) setSearch(''); }} onSubmitEditing={() => setSearch(q.trim())} returnKeyType="search" />
        </View>
        {search ? (
          <Pressable onPress={() => { setQ(''); setSearch(''); }} hitSlop={8} accessibilityLabel="✕"
            style={{ width: 44, height: 48, borderRadius: 12, borderWidth: 1, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: c.text, fontSize: 18 }}>✕</Text>
          </Pressable>
        ) : null}
        <Button title="🔍" onPress={() => setSearch(q.trim())} style={{ paddingHorizontal: 16 }} />
      </View>
      <T muted small>💡 {t('voices.search_try')}</T>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 8 }} keyboardShouldPersistTaps="handled">
        {SUGGEST.map((k) => {
          const label = t('voices.sg_' + k);
          const text = label.replace(/^[^\p{L}]+/u, ''); // qidiruvga belgisiz (emoji'siz) matn
          return <Chip key={k} title={label} active={search === text} onPress={() => { setQ(text); setSearch(text); }} />;
        })}
      </ScrollView>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Chip title={t('voices.all')} active={!category} onPress={() => setCategory('')} />
        {features.famous === false ? null : <Chip title={t('voices.famous')} active={category === 'famous'} onPress={() => setCategory('famous')} />}
        {features.retro === false ? null : <Chip title={t('voices.retro')} active={category === 'retro'} onPress={() => setCategory('retro')} />}
        <Chip title={t('voices.male')} active={gender === 'male'} onPress={() => setGender(gender === 'male' ? '' : 'male')} />
        <Chip title={t('voices.female')} active={gender === 'female'} onPress={() => setGender(gender === 'female' ? '' : 'female')} />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 8 }}>
        {['adabiy', 'toshkent', 'fargona', 'andijon', 'namangan', 'samarqand', 'buxoro', 'xorazm', 'qashqadaryo', 'surxondaryo', 'qoraqalpoq'].map((x) => <Chip key={x} title={'🗣 ' + t('dl.' + x)} active={dialect === x} onPress={() => setDialect(dialect === x ? '' : x)} />)}
      </ScrollView>
      <ErrorBox error={error} onRetry={() => reload()} />
    </View>
  );

  return (
    <FlatList
      style={{ backgroundColor: c.bg }}
      contentContainerStyle={{ padding: 16, gap: 10 }}
      data={data ? data.voices : []}
      keyExtractor={(v) => String(v.id)}
      ListHeaderComponent={header}
      ListEmptyComponent={loading ? <Loading /> : <T muted style={{ textAlign: 'center', padding: 20 }}>{t('voices.empty')}</T>}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => reload()} tintColor={c.primary} />}
      renderItem={({ item: v }) => (
        <Card onPress={() => router.push(`/voice/${v.id}`)} highlight={v.category === 'famous'}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Avatar title={v.title} female={v.gender === 'female'} />
            <View style={{ flex: 1, gap: 2 }}>
              <T style={{ fontWeight: '700' }} numberOfLines={1}>{v.category === 'famous' ? '★ ' : ''}{v.title}</T>
              <T muted small>{money(v.price_per_hour_cents)} {t('voices.per_hour')}</T>
            </View>
            <T style={{ color: c.primary, fontWeight: '700' }}>›</T>
          </View>
          {v.description ? <T muted small numberOfLines={2}>{v.description}</T> : null}
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            {v.is_minor ? <Badge title={t('voices.child')} tone="gold" /> : null}
            {v.ai_on ? <Badge title={t('voices.ai')} tone="accent" /> : null}
            <Badge title={v.gender === 'female' ? t('voices.female') : t('voices.male')} />
          </View>
        </Card>
      )}
    />
  );
}
