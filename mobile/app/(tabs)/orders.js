// Buyurtmalar: men bergan va menga kelgan (ota-ona uchun bola ovozi buyurtmalari ham)
import { useCallback, useState } from 'react';
import { Alert, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { useApp } from '../../src/app-context';
import { get, money, post, upload } from '../../src/api';
import { AudioButton, Badge, Button, Card, Chip, ErrorBox, Field, Loading, NeedLogin, Notice, Screen, T, useLoad } from '../../src/ui';

const TONE = { pending: 'gold', delivered: 'primary', disputed: 'red', completed: 'green', cancelled: 'muted', refunded: 'muted' };
const date = (s) => (s ? String(s).slice(0, 16).replace('T', ' ') : '');

function OrderCard({ o, onChanged }) {
  const { t, refreshUser } = useApp();
  const [mode, setMode] = useState('');
  const [note, setNote] = useState('');
  const [stars, setStars] = useState(0);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState(null);
  const run = async (name, fn) => {
    setBusy(name); setError(null);
    try { await fn(); setMode(''); setNote(''); onChanged(); refreshUser(); } catch (e) { setError(e); }
    setBusy('');
  };
  const confirm = (q, name, fn) => Alert.alert(q, '', [{ text: t('cancel'), style: 'cancel' }, { text: t('ok'), onPress: () => run(name, fn) }]);
  const deliver = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true });
    if (r.canceled || !r.assets || !r.assets[0]) return;
    const a = r.assets[0];
    run('deliver', () => upload(`/orders/${o.id}/deliver`, 'result', { uri: a.uri, name: a.name, mimeType: a.mimeType || 'audio/mpeg' }));
  };

  return (
    <Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
        <T style={{ fontWeight: '700', flex: 1 }}>#{o.id} · {o.voice_title}</T>
        <Badge title={t('orders.status.' + o.status)} tone={TONE[o.status]} />
      </View>
      <T muted small>
        {o.video_id ? t('orders.video') : o.package && o.package !== 'hourly' ? t('pkg.' + o.package) : t('orders.hours', { n: o.hours })} · {money(o.price_cents)}
        {o.role === 'owner' && o.owner_share_cents ? ' · ' + t('orders.share', { sum: money(o.owner_share_cents) }) : ''}
      </T>
      {o.role === 'owner' && o.is_minor && o.status === 'pending' ? <Notice tone="gold">{t('orders.minor_note')}</Notice> : null}
      <T small><T small style={{ fontWeight: '600' }}>{t('orders.purpose')}: </T>{o.purpose}</T>
      {o.script ? <T small numberOfLines={mode === 'full' ? undefined : 6} onPress={() => setMode(mode === 'full' ? '' : 'full')}><T small style={{ fontWeight: '600' }}>{t('orders.text')}: </T>{o.script}</T> : null}
      {o.status === 'pending' && o.due_at ? <T muted small>{t('orders.due', { d: date(o.due_at) })}</T> : null}
      {o.revision_note && o.status === 'pending' ? <Notice tone="gold">✏️ {o.revision_note}</Notice> : null}
      {o.result_url ? <AudioButton small path={o.result_url} playTitle={t('orders.listen')} stopTitle={t('voice.stop')} /> : null}
      {o.video_id ? <Button small kind="ghost" title={'🎥 ' + t('tab.video')} onPress={() => router.push(`/video/${o.video_id}`)} /> : null}

      <ErrorBox error={error} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {o.can.accept ? <Button small title={t('orders.accept')} busy={busy === 'accept'} onPress={() => confirm(t('orders.accept_q'), 'accept', () => post(`/orders/${o.id}/accept`))} /> : null}
        {o.can.revision ? <Button small kind="ghost" title={t('orders.revision')} onPress={() => setMode('revision')} /> : null}
        {o.can.dispute ? <Button small kind="ghost" title={t('orders.dispute')} onPress={() => setMode('dispute')} /> : null}
        {o.can.deliver ? <Button small title={t('orders.deliver')} busy={busy === 'deliver'} onPress={deliver} /> : null}
        {o.can.review ? <Button small title={'⭐ ' + t('orders.review')} onPress={() => setMode('review')} /> : null}
        {o.can.cancel ? <Button small kind="danger" title={o.role === 'owner' && o.is_minor ? t('orders.cancel_minor') : t('orders.cancel')} busy={busy === 'cancel'} onPress={() => confirm(t('orders.cancel_q'), 'cancel', () => post(`/orders/${o.id}/cancel`))} /> : null}
      </View>
      {mode === 'review' ? (
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {[1, 2, 3, 4, 5].map((n) => <Chip key={n} title={'★'.repeat(n)} active={stars === n} onPress={() => setStars(n)} />)}
          </View>
          <Field multiline placeholder={t('orders.review_ph')} value={note} onChangeText={setNote} />
          <Button small title={t('send')} busy={busy === 'review'} disabled={!stars}
            onPress={() => run('review', () => post(`/orders/${o.id}/review`, { rating: stars, text: note }))} />
        </View>
      ) : null}
      {mode === 'revision' || mode === 'dispute' ? (
        <View style={{ gap: 8 }}>
          <Field multiline placeholder={mode === 'revision' ? t('orders.note_ph') : t('orders.reason_ph')} value={note} onChangeText={setNote} />
          <Button small title={t('send')} busy={busy === mode} disabled={!note.trim()}
            onPress={() => run(mode, () => post(`/orders/${o.id}/${mode}`, mode === 'revision' ? { note } : { reason: note }))} />
        </View>
      ) : null}
    </Card>
  );
}

export default function Orders() {
  const { t, user } = useApp();
  const [tab, setTab] = useState('mine');
  const { data, error, loading, reload } = useLoad(() => (user ? get('/orders') : Promise.resolve(null)), [user && user.id]);
  useFocusEffect(useCallback(() => { if (user) reload(true); }, [user && user.id])); // eslint-disable-line react-hooks/exhaustive-deps
  if (!user) return <Screen><NeedLogin /></Screen>;
  const items = data ? data[tab] : [];
  return (
    <Screen onRefresh={() => reload()}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Chip title={`${t('orders.mine')}${data ? ` (${data.mine.length})` : ''}`} active={tab === 'mine'} onPress={() => setTab('mine')} />
        <Chip title={`${t('orders.incoming')}${data ? ` (${data.incoming.length})` : ''}`} active={tab === 'incoming'} onPress={() => setTab('incoming')} />
      </View>
      <ErrorBox error={error} onRetry={() => reload()} />
      {loading && !data ? <Loading /> : null}
      {data && !items.length ? <T muted style={{ textAlign: 'center', padding: 20 }}>{t('orders.empty')}</T> : null}
      {items.map((o) => <OrderCard key={o.id} o={o} onChanged={() => reload(true)} />)}
    </Screen>
  );
}
