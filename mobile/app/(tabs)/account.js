// Kabinet: balans, tarix, pul yechish, ovozlarim, til, chiqish
import { useCallback, useState } from 'react';
import { Linking, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useApp } from '../../src/app-context';
import { API_URL, get, money, post } from '../../src/api';
import { Badge, Button, Card, Chip, ErrorBox, Field, H, NeedLogin, Notice, Screen, T, useLoad } from '../../src/ui';

const LANGS = [['uz', "O'zbekcha"], ['uz-cyrl', 'Ўзбекча'], ['ru', 'Русский']];

export default function Account() {
  const { t, c, user, lang, setLang, logout, refreshUser } = useApp();
  const dash = useLoad(() => (user ? get('/dashboard') : Promise.resolve(null)), [user && user.id]);
  const cfg = useLoad(() => get('/config'), []);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('');
  const [pay, setPay] = useState({ busy: false, error: null, ok: false });
  useFocusEffect(useCallback(() => { if (user) { dash.reload(true); refreshUser(); } }, [user && user.id])); // eslint-disable-line react-hooks/exhaustive-deps

  const langPicker = (
    <Card>
      <T style={{ fontWeight: '600' }}>{t('acc.lang')}</T>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        {LANGS.map(([k, label]) => <Chip key={k} title={label} active={lang === k} onPress={() => setLang(k)} />)}
      </View>
    </Card>
  );
  if (!user) return <Screen><NeedLogin />{langPicker}<Button kind="ghost" title={t('acc.site')} onPress={() => Linking.openURL(API_URL)} /></Screen>;

  const requestPayout = async () => {
    setPay({ busy: true, error: null, ok: false });
    try { await post('/payouts', { amount_usd: amount, method }); setPay({ busy: false, error: null, ok: true }); setAmount(''); dash.reload(true); refreshUser(); } catch (e) { setPay({ busy: false, error: e, ok: false }); }
  };
  const d = dash.data;

  return (
    <Screen onRefresh={() => { dash.reload(); refreshUser(); }}>
      <Card>
        <T muted>{user.name} · {user.email}</T>
        <T muted small>{t('acc.balance')}</T>
        <H size={32} style={{ color: c.green }}>{money(user.balance_cents)}</H>
        <T muted small>{t('acc.topup', { bot: cfg.data ? cfg.data.telegram_bot : '' })}</T>
        {cfg.data ? <Button small kind="ghost" title="✈️ Telegram" onPress={() => Linking.openURL('https://t.me/' + cfg.data.telegram_bot)} /> : null}
      </Card>

      <Card>
        <H size={16}>{t('acc.payout')}</H>
        <Field label={t('acc.payout_amount')} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
        <Field label={t('acc.payout_method')} value={method} onChangeText={setMethod} />
        {cfg.data ? <T muted small>{t('acc.payout_min', { sum: money(cfg.data.min_payout_cents) })}</T> : null}
        <ErrorBox error={pay.error} />
        {pay.ok ? <Notice tone="green">{t('acc.payout_sent')}</Notice> : null}
        <Button title={t('send')} busy={pay.busy} disabled={!amount || !method.trim()} onPress={requestPayout} />
      </Card>

      <Card>
        <H size={16}>{t('acc.my_voices')}</H>
        {d && d.my_voices.map((v) => (
          <View key={v.id} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <T style={{ flex: 1 }}>{v.is_minor ? '👶 ' : ''}{v.title}</T>
            <Badge title={t('acc.voice_status.' + v.status)} tone={v.status === 'approved' ? 'green' : v.status === 'rejected' ? 'red' : 'gold'} />
          </View>
        ))}
        <Button small kind="ghost" title={t('acc.add_voice')} onPress={() => Linking.openURL(API_URL + '/voices/new')} />
      </Card>

      <Card>
        <H size={16}>{t('acc.history')}</H>
        <ErrorBox error={dash.error} onRetry={() => dash.reload()} />
        {d && d.history.slice(0, 20).map((h) => (
          <View key={h.id} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <T small muted style={{ flex: 1 }} numberOfLines={1}>{String(h.created_at).slice(0, 10)} · {h.note || h.type}</T>
            <T small style={{ color: h.amount_cents >= 0 ? c.green : c.text, fontWeight: '600' }}>{h.amount_cents >= 0 ? '+' : ''}{money(h.amount_cents)}</T>
          </View>
        ))}
      </Card>

      {langPicker}
      <Button kind="ghost" title={t('acc.site')} onPress={() => Linking.openURL(API_URL)} />
      <Button kind="danger" title={t('auth.logout')} onPress={logout} />
    </Screen>
  );
}
