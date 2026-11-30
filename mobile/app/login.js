import { useState } from 'react';
import { Linking } from 'react-native';
import { router } from 'expo-router';
import { API_URL } from '../src/api';
import { useApp } from '../src/app-context';
import { Button, ErrorBox, Field, PasswordField, Screen } from '../src/ui';

export default function Login() {
  const { t, login } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const submit = async () => {
    setBusy(true); setError(null);
    try { await login(email.trim(), password); router.back(); } catch (e) { setError(e); }
    setBusy(false);
  };
  return (
    <Screen>
      <Field label={t('auth.email')} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
      <PasswordField label={t('auth.password')} value={password} onChangeText={setPassword} autoComplete="password" />
      <ErrorBox error={error} />
      <Button kind="accent" title={t('auth.login')} onPress={submit} busy={busy} disabled={!email || !password} />
      <Button kind="ghost" small title={t('auth.forgot')} onPress={() => Linking.openURL(API_URL + '/forgot')} />
      <Button kind="ghost" title={t('auth.no_account')} onPress={() => router.replace('/register')} />
    </Screen>
  );
}
