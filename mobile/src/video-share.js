// Tayyor video: galereyaga saqlash, telefon menyusi orqali ulashish va o'zining Telegram'iga yuborish
import { useState } from 'react';
import { Alert, Platform, View } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as MediaLibrary from 'expo-media-library/legacy';
import { useApp } from './app-context';
import { authHeaders, fullUrl, post } from './api';
import { Button, T } from './ui';

/** Videoni telefon xotirasiga (vaqtinchalik papkaga) yuklab oladi; bir marta yuklangani qayta ishlatiladi */
async function localCopy(path, name) {
  const dest = new File(Paths.cache, name);
  if (dest.exists && dest.size > 0) return dest.uri;
  const f = await File.downloadFileAsync(fullUrl(path), dest, { headers: authHeaders(), idempotent: true });
  return f.uri;
}

export function VideoShareBar({ project, telegram = true, prefix = 'golos-video' }) {
  const { t } = useApp();
  const [busy, setBusy] = useState('');
  const native = Platform.OS !== 'web';
  const name = `${prefix}-${project.id}.mp4`;

  const run = (key, fn) => async () => {
    if (busy) return;
    setBusy(key);
    try { await fn(); } catch (e) { Alert.alert('⚠️', (e && e.message) || t('vs.error')); } finally { setBusy(''); }
  };

  const save = run('save', async () => {
    const perm = await MediaLibrary.requestPermissionsAsync(true, ['video']);
    if (!perm.granted) { Alert.alert('📁', t('vs.no_perm')); return; }
    await MediaLibrary.saveToLibraryAsync(await localCopy(project.video_url, name));
    Alert.alert('✅', t('vs.saved'));
  });

  const share = run('share', async () => {
    if (!(await Sharing.isAvailableAsync())) { Alert.alert('📤', t('vs.no_share')); return; }
    await Sharing.shareAsync(await localCopy(project.video_url, name), { mimeType: 'video/mp4', dialogTitle: project.title, UTI: 'public.mpeg-4' });
  });

  const sendTg = run('tg', async () => {
    const r = await post(`/videos/${project.id}/telegram`);
    Alert.alert('✈️', r.message || t('vs.tg_sent'));
  });

  return (
    <View style={{ gap: 8 }}>
      {native ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}><Button small kind="accent" title={'💾 ' + t('vs.save')} busy={busy === 'save'} onPress={save} /></View>
          <View style={{ flex: 1 }}><Button small title={'📤 ' + t('vs.share')} busy={busy === 'share'} onPress={share} /></View>
        </View>
      ) : null}
      {telegram ? <Button small kind="ghost" title={'✈️ ' + t('vs.telegram')} busy={busy === 'tg'} onPress={sendTg} /> : null}
      <T muted small>{t(telegram ? 'vs.hint' : 'vs.hint_short')}</T>
    </View>
  );
}
