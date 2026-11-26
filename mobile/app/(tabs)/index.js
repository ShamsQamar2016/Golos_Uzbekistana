// Ovozlar katalogi: qidiruv va filtrlar
import { useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { router } from 'expo-router';
import { useApp } from '../../src/app-context';
import { get, money } from '../../src/api';
import { Badge, Card, Chip, ErrorBox, Field, Loading, T, useLoad } from '../../src/ui';

export default function Voices() {
  const { t, c } = useApp();
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [gender, setGender] = useState('');
  const [search, setSearch] = useState('');
  const qs = new URLSearchParams({ q: search, category, gender }).toString();
  const { data, error, loading, reload } = useLoad(() => get('/voices?' + qs), [qs]);

  const header = (
    <View style={{ gap: 10, marginBottom: 6 }}>
      <Field placeholder={t('voices.search')} value={q} onChangeText={setQ} onSubmitEditing={() => setSearch(q.trim())} returnKeyType="search" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Chip title={t('voices.all')} active={!category} onPress={() => setCategory('')} />
        <Chip title={t('voices.famous')} active={category === 'famous'} onPress={() => setCategory('famous')} />
        <Chip title={t('voices.retro')} active={category === 'retro'} onPress={() => setCategory('retro')} />
        <Chip title={t('voices.male')} active={gender === 'male'} onPress={() => setGender(gender === 'male' ? '' : 'male')} />
        <Chip title={t('voices.female')} active={gender === 'female'} onPress={() => setGender(gender === 'female' ? '' : 'female')} />
      </View>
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
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <T style={{ fontWeight: '700', flex: 1 }}>{v.category === 'famous' ? '★ ' : ''}{v.title}</T>
            <T muted small>{money(v.price_per_hour_cents)} {t('voices.per_hour')}</T>
          </View>
          {v.description ? <T muted small numberOfLines={2}>{v.description}</T> : null}
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            {v.is_minor ? <Badge title={t('voices.child')} tone="gold" /> : null}
            {v.ai_on ? <Badge title={t('voices.ai')} tone="primary" /> : null}
            <Badge title={v.gender === 'female' ? t('voices.female') : t('voices.male')} />
          </View>
        </Card>
      )}
    />
  );
}
