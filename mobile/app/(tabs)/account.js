// Kabinet: balans, tarix, pul yechish, ovozlarim, til, chiqish
import { useCallback, useState } from 'react';
import { Alert, Image, Linking, Pressable, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { router, useFocusEffect } from 'expo-router';
import { useApp } from '../../src/app-context';
import { API_URL, dt, get, hasRate, money, post, upload } from '../../src/api';
import { Avatar, Badge, Button, Card, Check, Chip, ErrorBox, Field, H, LegalLinks, NeedLogin, Notice, PasswordField, Screen, T, useLoad } from '../../src/ui';

const LANGS = [['uz', "O'zbekcha"], ['uz-cyrl', 'Ўзбекча'], ['ru', 'Русский']];

export default function Account() {
  const { t, c, user, lang, setLang, logout, refreshUser } = useApp();
  const dash = useLoad(() => (user ? get('/dashboard') : Promise.resolve(null)), [user && user.id, lang]);
  const cfg = useLoad(() => get('/config'), []);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('');
  const [pay, setPay] = useState({ busy: false, error: null, ok: false });
  // Hisobni o'chirish (Google Play talabi)
  const [del, setDel] = useState({ open: false, password: '', forfeit: false, busy: false, error: null });
  const [av, setAv] = useState({ open: false, busy: false, error: null });
  // Saytda ko'rinadigan ism
  const [dn, setDn] = useState({ value: null, busy: false, error: null, ok: false });
  const saveDn = async () => {
    setDn((x) => ({ ...x, busy: true, error: null, ok: false }));
    try { await post('/me/display-name', { display_name: dn.value }); await refreshUser(); setDn({ value: null, busy: false, error: null, ok: true }); } catch (e) { setDn((x) => ({ ...x, busy: false, error: e })); }
  };
  // Parolni o'zgartirish
  const [pw, setPw] = useState({ open: false, current: '', next: '', busy: false, error: null, ok: false });
  const changePw = async () => {
    setPw((x) => ({ ...x, busy: true, error: null, ok: false }));
    try { await post('/me/password', { current: pw.current, password: pw.next }); setPw({ open: false, current: '', next: '', busy: false, error: null, ok: true }); } catch (e) { setPw((x) => ({ ...x, busy: false, error: e })); }
  };
  useFocusEffect(useCallback(() => { if (user) { dash.reload(true); refreshUser(); } }, [user && user.id])); // eslint-disable-line react-hooks/exhaustive-deps

  const langPicker = (
    <Card>
      <T style={{ fontWeight: '600' }}>{t('acc.lang')}</T>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        {LANGS.map(([k, label]) => <Chip key={k} title={label} active={lang === k} onPress={() => setLang(k)} />)}
      </View>
    </Card>
  );
  if (!user) return <Screen><NeedLogin />{langPicker}<Button kind="ghost" title={t('acc.site')} onPress={() => Linking.openURL(API_URL)} /><LegalLinks /></Screen>;

  const requestPayout = async () => {
    setPay({ busy: true, error: null, ok: false });
    try { await post('/payouts', hasRate() ? { amount_uzs: amount.replace(/[^\d]/g, ''), method } : { amount_usd: amount, method }); setPay({ busy: false, error: null, ok: true }); setAmount(''); dash.reload(true); refreshUser(); } catch (e) { setPay({ busy: false, error: e, ok: false }); }
  };
  const d = dash.data;

  // Profil rasmi: o'z surati yoki tayyor rasmlar
  const changeAvatar = async (fn) => {
    setAv((x) => ({ ...x, busy: true, error: null }));
    try { await fn(); await refreshUser(); setAv({ open: false, busy: false, error: null }); } catch (e) { setAv((x) => ({ ...x, busy: false, error: e })); }
  };
  const pickPhoto = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.85 });
    if (r.canceled || !r.assets || !r.assets[0]) return;
    const a = r.assets[0];
    changeAvatar(() => upload('/me/avatar', 'photo', { uri: a.uri, name: a.fileName || 'avatar.jpg', mimeType: a.mimeType || 'image/jpeg' }));
  };

  return (
    <Screen onRefresh={() => { dash.reload(); refreshUser(); }}>
      {user.email_pending ? <Card highlight><T>✉️ {t('verify.need')}</T><Button small kind="accent" title={t('verify.btn_open')} onPress={() => router.push('/verify')} /></Card> : null}
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Pressable onPress={() => setAv((x) => ({ ...x, open: !x.open }))} accessibilityRole="button" accessibilityLabel={t('avatar.change')}>
            <Avatar size={64} title={user.name} uri={user.avatar_url ? API_URL + user.avatar_url : null} />
            <View style={{ position: 'absolute', right: -2, bottom: -2, width: 24, height: 24, borderRadius: 12, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: c.card }}>
              <T style={{ color: '#fff', fontSize: 12 }}>✎</T>
            </View>
          </Pressable>
          <View style={{ flex: 1 }}>
            <H size={18}>{user.name}</H>
            <T muted small>{user.email}</T>
            {user.public_name ? <T small style={{ color: c.primary }}>🪪 {user.public_name}</T> : null}
          </View>
        </View>
        {av.open ? (
          <View style={{ gap: 6 }}>
            <Field label={'🪪 ' + t('perf.title')} value={dn.value === null ? (user.display_name || '') : dn.value} onChangeText={(x) => setDn((s) => ({ ...s, value: x, ok: false }))} placeholder={t('perf.ph')} maxLength={40} />
            <T muted small>{t('perf.hint')}</T>
            <ErrorBox error={dn.error} />
            {dn.ok ? <Notice tone="green">{t('perf.saved')}</Notice> : null}
            <Button small title={t('save')} busy={dn.busy} disabled={dn.value === null} onPress={saveDn} />
          </View>
        ) : null}
        {av.open ? (
          <View style={{ gap: 10, paddingTop: 6 }}>
            <Button kind="accent" small title={'📷 ' + t('avatar.upload')} busy={av.busy} onPress={pickPhoto} />
            <T muted small>{t('avatar.or_pick')}</T>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                <Pressable key={n} disabled={av.busy} onPress={() => changeAvatar(() => post('/me/avatar', { preset: n }))}
                  style={{ borderRadius: 30, borderWidth: 2, borderColor: user.avatar === 'preset:' + n ? c.accent : 'transparent' }}>
                  <Image source={{ uri: API_URL + '/static/img/avatars/' + n + '.png' }} style={{ width: 52, height: 52, borderRadius: 26 }} />
                </Pressable>
              ))}
            </View>
            {user.avatar ? <Button kind="ghost" small title={'✕ ' + t('avatar.remove')} disabled={av.busy} onPress={() => changeAvatar(() => post('/me/avatar', { remove: true }))} /> : null}
            <ErrorBox error={av.error} />
          </View>
        ) : null}
        <T muted small>{t('acc.balance')}</T>
        <H size={32} style={{ color: c.accent }}>{money(user.balance_cents)}</H>
      </Card>

      <Card>
        <H size={16}>{t('acc.payout')}</H>
        <Field label={t('acc.payout_amount')} value={amount} onChangeText={setAmount} keyboardType={hasRate() ? 'number-pad' : 'decimal-pad'} />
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
        <Button small kind="accent" title={t('acc.add_voice')} onPress={() => router.push('/add')} />
      </Card>

      <Card>
        <H size={16}>{t('acc.history')}</H>
        <ErrorBox error={dash.error} onRetry={() => dash.reload()} />
        {d && d.history.slice(0, 20).map((h) => (
          <View key={h.id} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <T small muted style={{ flex: 1 }} numberOfLines={1}>{dt(h.created_at)} · {h.note || h.type}</T>
            <T small style={{ color: h.amount_cents >= 0 ? c.green : c.text, fontWeight: '600' }}>{h.amount_cents >= 0 ? '+' : ''}{money(h.amount_cents)}</T>
          </View>
        ))}
      </Card>

      <Card>
        <Pressable onPress={() => setPw((x) => ({ ...x, open: !x.open, ok: false }))}><H size={16}>🔒 {t('pw.title')}</H></Pressable>
        {pw.ok ? <Notice tone="green">{t('pw.ok')}</Notice> : null}
        {pw.open ? (
          <>
            <PasswordField label={t('pw.current')} value={pw.current} onChangeText={(x) => setPw((s) => ({ ...s, current: x }))} />
            <PasswordField label={t('pw.new')} value={pw.next} onChangeText={(x) => setPw((s) => ({ ...s, next: x }))} />
            <T muted small>{t('pw.hint')}</T>
            <ErrorBox error={pw.error} />
            <Button title={t('pw.btn')} busy={pw.busy} disabled={!pw.current || pw.next.length < 8} onPress={changePw} />
          </>
        ) : null}
      </Card>
      {langPicker}
      <Button kind="ghost" title={t('acc.site')} onPress={() => Linking.openURL(API_URL)} />
      <Button kind="danger" title={t('auth.logout')} onPress={logout} />

      <Card>
        {!del.open ? (
          <Button small kind="ghost" title={'🗑 ' + t('del.title')} onPress={() => setDel((x) => ({ ...x, open: true }))} />
        ) : (
          <>
            <H size={16}>🗑 {t('del.title')}</H>
            <T muted small>{t('del.text')}</T>
            {user.balance_cents > 0 ? <Check label={t('del.forfeit', { sum: money(user.balance_cents) })} value={del.forfeit} onChange={(v) => setDel((x) => ({ ...x, forfeit: v }))} /> : null}
            <PasswordField label={t('del.password')} value={del.password} onChangeText={(v) => setDel((x) => ({ ...x, password: v }))} />
            <ErrorBox error={del.error} />
            <Button kind="danger" title={t('del.btn')} busy={del.busy} disabled={!del.password || (user.balance_cents > 0 && !del.forfeit)}
              onPress={() => Alert.alert(t('del.confirm_q'), '', [{ text: t('cancel'), style: 'cancel' }, { text: t('ok'), style: 'destructive', onPress: async () => {
                setDel((x) => ({ ...x, busy: true, error: null }));
                try { await post('/me/delete', { password: del.password, forfeit: del.forfeit }); logout(); } catch (e) { setDel((x) => ({ ...x, busy: false, error: e })); }
              } }])} />
            <Button small kind="ghost" title={t('cancel')} onPress={() => setDel({ open: false, password: '', forfeit: false, busy: false, error: null })} />
          </>
        )}
      </Card>
      <LegalLinks />
      <T muted small style={{ textAlign: 'center' }}>
        v{(Constants.expoConfig && Constants.expoConfig.version) || ''}{Updates.updateId ? ' · ' + String(Updates.updateId).slice(0, 8) : ''}
      </T>
    </Screen>
  );
}
