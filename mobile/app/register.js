import { useState } from 'react';
import { Linking } from 'react-native';
import { router } from 'expo-router';
import { useApp } from '../src/app-context';
import { API_URL } from '../src/api';
import { Button, Check, ErrorBox, Field, PasswordField, Screen, T } from '../src/ui';

export default function Register() {
  const { t, register } = useApp();
  const [f, setF] = useState({ name: '', email: '', phone: '', password: '', password2: '', agree: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const mismatch = f.password2.length > 0 && f.password !== f.password2;
  const submit = async () => {
    if (f.password.length < 8) return setError(new Error(t('auth.password_hint')));
    if (f.password !== f.password2) return setError(new Error(t('auth.err_match')));
    setBusy(true); setError(null);
    try { await register({ ...f, email: f.email.trim() }); router.back(); } catch (e) { setError(e); }
    setBusy(false);
  };
  return (
    <Screen>
      <Field label={t('auth.name')} value={f.name} onChangeText={set('name')} autoComplete="name" />
      <Field label={t('auth.email')} value={f.email} onChangeText={set('email')} autoCapitalize="none" keyboardType="email-address" />
      <Field label={t('auth.phone')} value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" />
      <PasswordField label={t('auth.password')} placeholder={t('auth.password_hint')} value={f.password} onChangeText={set('password')} />
      <PasswordField label={t('auth.password2')} value={f.password2} onChangeText={set('password2')} />
      {mismatch ? <T small style={{ color: '#E5534B' }}>{t('auth.err_match')}</T> : null}
      <Check label={t('auth.agree')} value={f.agree} onChange={set('agree')} />
      <Button kind="ghost" small title={t('auth.rules')} onPress={() => Linking.openURL(API_URL + '/rules')} />
      <ErrorBox error={error} />
      <Button kind="accent" title={t('auth.register')} onPress={submit} busy={busy} disabled={!f.name || !f.email || !f.password || !f.password2 || mismatch || !f.agree} />
      <Button kind="ghost" title={t('auth.have_account')} onPress={() => router.replace('/login')} />
    </Screen>
  );
}
