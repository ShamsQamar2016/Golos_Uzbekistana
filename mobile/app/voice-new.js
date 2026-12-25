// Ilovadan ovoz qo'shish: mikrofon orqali yozish (yoki fayl tanlash), ma'lumotlar va AI roziligi.
// Faqat kattalarning o'z ovozi. Bola, taniqli va afsonaviy ovozlar hujjat talab qiladi — saytda.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Linking, Pressable, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import {
  RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync,
  useAudioPlayer, useAudioPlayerStatus, useAudioRecorder, useAudioRecorderState,
} from 'expo-audio';
import { useApp } from '../src/app-context';
import { API_URL, get, upload } from '../src/api';
import { Button, Card, Check, Chip, ErrorBox, Field, H, Loading, NeedLogin, Notice, Screen, T, claimSound, playOnly, useLoad } from '../src/ui';

const fmt = (ms) => { const s = Math.floor((ms || 0) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export default function VoiceNew() {
  const { t, c, user, lang } = useApp();
  const info = useLoad(() => (user ? get('/voice-form') : Promise.resolve(null)), [user && user.id, lang]); // o'qiladigan matn tanlangan tilda
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const rec = useAudioRecorderState(recorder, 300);
  const [file, setFile] = useState(null); // { uri, name, mimeType, durationMs }
  const player = useAudioPlayer(null);
  const pst = useAudioPlayerStatus(player);
  const [f, setF] = useState({ title: '', gender: '', age_group: '', language: '', description: '', ai: true, display_name: null, agree: false, dialects: [] });
  const [send, setSend] = useState({ busy: false, error: null });
  const startedAt = useRef(0);

  useEffect(() => { if (file) player.replace({ uri: file.uri }); }, [file]); // eslint-disable-line react-hooks/exhaustive-deps
  // Boshqa bo'limga o'tilsa: yozish to'xtaydi, eshitish pauza qilinadi (ekran «Qo'shish» bo'limida ochiq qoladi)
  useFocusEffect(useCallback(() => () => {
    try { if (recorder.isRecording) recorder.stop(); } catch { /* yozilmayapti */ }
    try { player.pause(); } catch { /* o'ynamayapti */ }
  }, [recorder, player]));

  if (!user) return <Screen><NeedLogin /></Screen>;
  if (info.loading && !info.data) return <Screen><Loading /></Screen>;
  if (info.error) return <Screen><ErrorBox error={info.error} onRetry={() => info.reload()} /></Screen>;
  const d = info.data;
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const minMs = d.min_sample_sec * 1000;

  if (d.quota.left <= 0) {
    return (
      <Screen>
        <Card>
          <H size={18}>🎙 {t('vn.limit_title', { max: d.quota.limit })}</H>
          <T>{t('vn.limit_text', { max: d.quota.limit })}</T>
          <Button kind="ghost" title={t('vn.my_voices')} onPress={() => router.push('/account')} />
        </Card>
      </Screen>
    );
  }

  const startRec = async () => {
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) { Alert.alert('🎙', t('vn.mic_denied')); return; }
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    claimSound(player); // yozayotganda boshqa tovush chalinmasin
    setFile(null);
    await recorder.prepareToRecordAsync();
    recorder.record();
    startedAt.current = Date.now();
  };
  const stopRec = async () => {
    const ms = Date.now() - startedAt.current;
    await recorder.stop();
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    if (recorder.uri) setFile({ uri: recorder.uri, name: 'sample.m4a', mimeType: 'audio/mp4', durationMs: ms });
  };
  const pickFile = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true });
    if (r.canceled || !r.assets || !r.assets[0]) return;
    const a = r.assets[0];
    setFile({ uri: a.uri, name: a.name || 'sample.mp3', mimeType: a.mimeType || 'audio/mpeg', durationMs: null });
  };
  const tooShort = file && file.durationMs !== null && file.durationMs < minMs;
  const ready = file && !tooShort && f.title.trim() && f.gender && f.age_group && f.language && f.agree;

  const submit = async () => {
    setSend({ busy: true, error: null });
    try {
      const extra = {
        title: f.title.trim(), gender: f.gender, age_group: f.age_group, language: f.language,
        description: f.description.trim(), ai: f.ai ? '1' : '0',
        display_name: f.display_name === null ? d.display_name : f.display_name,
        dialects: f.dialects.join(','),
      };
      const r = await upload('/voices', 'sample', file, extra);
      setSend({ busy: false, error: null });
      setFile(null); setF((x) => ({ ...x, title: '', description: '', agree: false }));
      info.reload();
      Alert.alert('✅', r.published ? t('vn.published') : t('vn.submitted'));
      router.push(`/voice/${r.voice_id}`); // tab ichida replace qilinsa, orqaga tugmasi ilovadan chiqarib yuboradi
    } catch (e) { setSend({ busy: false, error: e }); }
  };

  const recording = rec.isRecording;
  return (
    <Screen>
      <Notice>ℹ️ {t('vn.intro')}</Notice>

      <Card>
        <H size={16}>1. {t('vn.step_info')}</H>
        <Field label={'🪪 ' + t('perf.title')} value={f.display_name === null ? d.display_name : f.display_name} onChangeText={set('display_name')} maxLength={40} />
        <Field label={t('vn.title')} value={f.title} onChangeText={set('title')} maxLength={120} placeholder={d.title_options[0]} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {d.title_options.slice(0, 6).map((o) => <Chip key={o} title={o} active={f.title === o} onPress={() => set('title')(o)} />)}
        </View>
        <T small muted>{t('vn.gender')}</T>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {d.genders.map((g) => <Chip key={g} title={t('voices.' + g)} active={f.gender === g} onPress={() => set('gender')(g)} />)}
        </View>
        <T small muted>{t('vn.age')}</T>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {d.ages.map((a) => <Chip key={a} title={t('vn.age_' + a)} active={f.age_group === a} onPress={() => set('age_group')(a)} />)}
        </View>
        <T small muted>{t('vn.lang')}</T>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {d.languages.map((l) => <Chip key={l} title={t('vn.lang_' + l)} active={f.language === l} onPress={() => set('language')(l)} />)}
        </View>
        <T small muted>🗣 {t('dl.set')}</T>
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
          {(d.dialects || []).map((x) => <Chip key={x} title={t('dl.' + x)} active={f.dialects.includes(x)}
            onPress={() => set('dialects')(f.dialects.includes(x) ? f.dialects.filter((y) => y !== x) : [...f.dialects, x])} />)}
        </View>
        <Field label={t('vn.description')} value={f.description} onChangeText={set('description')} multiline maxLength={2000} />
        <Check label={'✨ ' + d.ai_label} value={f.ai} onChange={set('ai')} />
        <T small muted>{d.ai_hint}</T>
      </Card>

      <Card>
        <H size={16}>2. {t('vn.step_record')}</H>
        <T small muted>🎙️ {d.combined_hint}</T>
        <View style={{ backgroundColor: c.primarySoft, borderRadius: 12, padding: 12, gap: 8 }}>
          <T style={{ fontWeight: '700' }}>{f.ai ? d.consent_text_ai : d.consent_text}</T>
          <T>{d.sample_text}</T>
        </View>
        <T small style={{ color: c.gold, fontWeight: '600' }}>⏱ {t('vn.min', { n: d.min_sample_sec })}</T>
        <View style={{ alignItems: 'center', gap: 8, paddingVertical: 6 }}>
          <Pressable onPress={recording ? stopRec : startRec} accessibilityRole="button"
            style={{ width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center', backgroundColor: recording ? c.red : c.accent }}>
            <Text style={{ fontSize: 34, color: '#fff' }}>{recording ? '■' : '🎙'}</Text>
          </Pressable>
          <T style={{ fontWeight: '700', fontSize: 18 }}>{recording ? '🔴 ' + fmt(rec.durationMillis) : file && file.durationMs !== null ? fmt(file.durationMs) : ''}</T>
          <T small muted>{recording ? t('vn.tap_stop') : t('vn.tap_start')}</T>
        </View>
        {file ? (
          <View style={{ gap: 6 }}>
            <Button small kind="ghost" title={pst.playing ? '⏸ ' + t('vn.pause') : '▶ ' + t('vn.listen')} onPress={() => (pst.playing ? player.pause() : (pst.didJustFinish && player.seekTo(0), playOnly(player)))} />
            {tooShort ? <Notice tone="gold">⚠️ {t('vn.too_short', { n: d.min_sample_sec })}</Notice> : <T small style={{ color: c.green }}>✓ {t('vn.recorded')}</T>}
          </View>
        ) : null}
        <Button small kind="ghost" title={'📁 ' + t('vn.pick_file')} onPress={pickFile} disabled={recording} />
        <T small muted>💡 {d.sample_tip}</T>
      </Card>

      <Card>
        <Check label={t('vn.agree')} value={f.agree} onChange={set('agree')} />
        <Button kind="ghost" small title={t('vn.rules')} onPress={() => Linking.openURL(API_URL + '/rules')} />
        <ErrorBox error={send.error} />
        <Button kind="accent" title={t('vn.submit')} busy={send.busy} disabled={!ready || recording} onPress={submit} />
        <T small muted>{t('vn.other_kinds')}</T>
        <Button small kind="ghost" title={t('vn.on_site')} onPress={() => Linking.openURL(API_URL + '/voices/new')} />
      </Card>
    </Screen>
  );
}
