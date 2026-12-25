// Yangi hisobda pochtani tasdiqlash: xatdagi 6 xonali kod
import { useState } from 'react';
import { router } from 'expo-router';
import { useApp } from '../src/app-context';
import { post } from '../src/api';
import { Button, ErrorBox, Field, Notice, Screen, T } from '../src/ui';

export default function Verify() {
  const { t, user, setUser } = useApp();
  const [code, setCode] = useState('');
  const [email, setEmail] = useState(user ? user.email : '');
  const [st, setSt] = useState({ busy: '', error: null, sent: false });
  const run = async (name, fn) => {
    setSt({ busy: name, error: null, sent: false });
    try { await fn(); setSt({ busy: '', error: null, sent: name === 'resend' }); } catch (e) { setSt({ busy: '', error: e, sent: false }); }
  };
  if (!user) return <Screen><T>{t('login_needed')}</T></Screen>;
  return (
    <Screen>
      <T>{t('verify.sub', { email: user.email })}</T>
      <Field label={t('verify.code')} value={code} onChangeText={(x) => setCode(x.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" autoComplete="one-time-code" maxLength={6} />
      <ErrorBox error={st.error} />
      {st.sent ? <Notice tone="green">{t('verify.sent')}</Notice> : null}
      <Button kind="accent" title={t('verify.btn')} busy={st.busy === 'check'} disabled={code.length < 6}
        onPress={() => run('check', async () => { const r = await post('/auth/verify', { code }); setUser(r.user); router.back(); })} />
      {user.email_required ? null : <Button kind="ghost" title={t('verify.later')} onPress={() => router.back()} />}
      <T muted small>{t('verify.spam')}</T>
      <Field label={t('auth.email')} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" />
      <Button kind="ghost" title={t('verify.resend')} busy={st.busy === 'resend'} disabled={!email.trim()}
        onPress={() => run('resend', async () => { const r = await post('/auth/verify/resend', { email: email.trim() }); setUser(r.user); })} />
    </Screen>
  );
}
