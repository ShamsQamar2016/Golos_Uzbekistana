// Video loyihasi: ssenariyni ko'rish, tahrirlash, ovoz tanlash, tasdiqlash, kutish, tayyor video
import { useEffect, useState } from 'react';
import { Alert, Image, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useApp } from '../../src/app-context';
import { fullUrl, get, mediaSource, money, patch, post, upload, authHeaders } from '../../src/api';
import { VideoShareBar } from '../../src/video-share';
import { Button, Card, Check, Chip, ErrorBox, Field, H, Loading, Notice, PreviewButton, ReportButton, Screen, T, useLoad, useSoleSound } from '../../src/ui';

function Player({ path, aspect }) {
  const player = useVideoPlayer(mediaSource(path));
  useSoleSound(player);
  const ratio = { '9:16': 9 / 16, '16:9': 16 / 9, '1:1': 1 }[aspect] || 16 / 9;
  return <VideoView player={player} nativeControls style={{ width: '100%', aspectRatio: ratio, maxHeight: 520, backgroundColor: '#000', borderRadius: 12 }} contentFit="contain" />;
}

export default function VideoProject() {
  const { id } = useLocalSearchParams();
  const { t, c, user, refreshUser, features, lang } = useApp();
  const { data, error, loading, reload, setData } = useLoad(() => get(`/videos/${id}`), [id]);
  const voices = useLoad(() => get('/video/voices'), [lang]);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState(null);
  const [edit, setEdit] = useState(false);
  const [scenes, setScenes] = useState([]);

  const p = data && data.video;
  // Tayyorlanayotganda har 5 soniyada yangilab turamiz
  useEffect(() => {
    if (!p || !['queued', 'rendering', 'waiting_voice', 'draft'].includes(p.status)) return undefined;
    const timer = setInterval(() => reload(true), 5000);
    return () => clearInterval(timer);
  }, [p && p.status]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (p) setScenes(p.scenes.map((s) => ({ narration: s.narration, visual: s.visual, speaker: s.speaker || '' }))); }, [p && p.id, edit]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!user) return <Screen><Notice>{t('login_needed')}</Notice></Screen>;
  if (loading && !data) return <Loading />;
  if (!p) return <Screen><ErrorBox error={error} onRetry={() => reload()} /></Screen>;

  const act = async (name, fn) => {
    setBusy(name); setErr(null);
    try { const r = await fn(); if (r && r.video) setData({ ...data, video: r.video }); refreshUser(); } catch (e) { setErr(e); }
    setBusy('');
  };
  const setVoice = (v) => act('voice', () => patch(`/videos/${p.id}`, { voice: v }));
  const setRoleVoice = (k, v) => act('role', () => patch(`/videos/${p.id}`, { roles: p.roles.map((r, j) => ({ voice_id: j === k ? v : r.voice_id || '' })) }));
  const setRoleFx = (k, fx) => act('rolefx', () => patch(`/videos/${p.id}`, { roles: p.roles.map((r, j) => ({ effect: j === k ? fx : r.effect || '' })) }));
  const pickImage = async (n) => {
    const ok = await new Promise((resolve) => Alert.alert('📷', t('video.photo_consent'), [
      { text: t('cancel'), style: 'cancel', onPress: () => resolve(false) },
      { text: t('ok'), onPress: () => resolve(true) },
    ]));
    if (!ok) return;
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85 });
    if (res.canceled || !res.assets || !res.assets[0]) return;
    const a = res.assets[0];
    act('img' + n, () => upload(`/videos/${p.id}/scenes/${n}/image`, 'image', { uri: a.uri, name: a.fileName || `scene${n}.jpg`, mimeType: a.mimeType || 'image/jpeg' }, { consent: 1 }));
  };
  const currentVoice = p.live_voice_id ? 'live:' + p.live_voice_id : p.voice_id ? String(p.voice_id) : '';

  return (
    <Screen>
      <Stack.Screen options={{ title: p.title }} />
      <H size={18}>{p.title}</H>
      <T muted small>{t('video.tier.' + p.tier)} · {p.duration_s > 60 ? `⭐ ${p.duration_s / 60} ${t('video.min')}` : `${p.duration_s} ${t('sec')}`} · {p.aspect} · {t('video.status.' + p.status)}</T>

      {p.status === 'done' && p.video_url ? (
        <Card>
          <Player path={p.video_url} aspect={p.aspect} />
          <VideoShareBar project={p} />
          <T muted small>{t('video.total')}: {money(p.paid_cents)}</T>
        </Card>
      ) : null}

      {['queued', 'rendering', 'draft'].includes(p.status) ? (
        <Card style={{ alignItems: 'center' }}>
          <Loading />
          <T>{t('video.wait')}</T>
          {p.wait && p.wait.ahead > 0 ? <T style={{ fontWeight: '600' }}>{t('video.queue_ahead', { n: p.wait.ahead })}</T> : null}
          {p.progress ? <T muted small>{p.progress.n ? `${p.progress.n} / ${p.progress.of}` : ''}</T> : null}
          {p.wait ? <T style={{ fontWeight: '700', color: c.primary }}>⏱ {p.wait.eta_s < 90 ? t('video.eta_soon') : t('video.eta', { m: Math.ceil(p.wait.eta_s / 60) })}</T> : null}
          <T muted small style={{ textAlign: 'center' }}>{t('video.wait_hint')}</T>
          {p.stopping ? <T small>⏹ {t('video.stopping')}</T> : ['queued', 'rendering'].includes(p.status) ? (
            <Button small kind="ghost" title={'⏹ ' + t('video.stop')} busy={busy === 'stop'} onPress={() => Alert.alert('⏹', p.status === 'queued' ? t('video.stop_confirm_queued') : t('video.stop_confirm'), [
              { text: t('cancel'), style: 'cancel' },
              { text: t('video.stop'), style: 'destructive', onPress: () => act('stop', () => post(`/videos/${p.id}/stop`)) },
            ])} />
          ) : null}
        </Card>
      ) : null}

      {p.status === 'waiting_voice' ? (
        <Card>
          <Notice tone="gold">{t('video.wait_voice')}</Notice>
          <Button title={t('tab.orders')} onPress={() => router.push('/orders')} />
        </Card>
      ) : null}

      {p.status === 'failed' ? (
        <Card>
          <Notice tone="gold">{p.error === 'REFUSED' ? t('video.refused') : p.error === 'STOPPED' ? t('video.stopped_text', { sum: money(p.refund_cents || 0) }) : t('video.failed')}</Notice>
          {p.refuse_reason ? <T muted small>{p.refuse_reason}</T> : null}
          <Button title={t('retry')} onPress={() => router.back()} />
        </Card>
      ) : null}

      <Card>
        <H size={16}>📜 {t('video.script')}</H>
        {p.scenes.map((s, i) => (
          <View key={i} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
            {s.image_url ? <Image source={{ uri: fullUrl(s.image_url), headers: authHeaders() }} style={{ width: 54, height: 54, borderRadius: 6 }} /> : <T muted>{i + 1}.</T>}
            <T style={{ flex: 1 }}>{s.speaker ? <T style={{ fontWeight: '700' }}>🗣 {s.speaker}: </T> : null}{s.narration}</T>
          </View>
        ))}
        {p.status === 'script_ready' && !p.own_script && p.regen_left > 0 ? (
          <Button small kind="ghost" title={t('video.regen', { n: p.regen_left })} busy={busy === 'regen'} onPress={() => act('regen', () => post(`/videos/${p.id}/regen`))} />
        ) : null}
      </Card>

      {p.status === 'script_ready' ? (
        <>
          <Card>
            <H size={16}>🎙 {t('video.voice')}</H>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Chip title={t('video.no_voice')} active={currentVoice === ''} onPress={() => setVoice('')} />
              {(voices.data ? voices.data.ai : []).map((v) => (
                <Chip key={'a' + v.id} title={'✨ ' + v.title} active={currentVoice === String(v.id)} onPress={() => setVoice(v.id)} />
              ))}
            </View>
            {voices.data && voices.data.live.length ? (
              <>
                <T style={{ fontWeight: '600' }}>{t('video.live')}</T>
                <T muted small>{t('video.live_hint')}</T>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {voices.data.live.map((v) => (
                    <Chip key={'l' + v.id} title={`${v.is_minor ? '👶 ' : ''}${v.title} · ${money(v.rate_per_100_words_cents)}/100`} active={currentVoice === 'live:' + v.id} onPress={() => setVoice('live:' + v.id)} />
                  ))}
                </View>
              </>
            ) : null}
            {currentVoice ? <PreviewButton small path={`/videos/${p.id}/preview-voice`} body={() => ({ voice: currentVoice })} title={t('video.preview_voice')} /> : null}
            <Check label={t('video.subtitles')} value={p.subtitles} onChange={(x) => act('sub', () => patch(`/videos/${p.id}`, { subtitles: x }))} />
            {features.music === false ? null : <Check label={t('video.music')} value={p.music} onChange={(x) => act('mus', () => patch(`/videos/${p.id}`, { music: x }))} />}
          </Card>

          {p.roles && p.roles.length ? (
            <Card>
              <H size={16}>🎭 {t('video.cast_title')}</H>
              <T muted small>{t('video.cast_hint')}</T>
              {p.roles.map((r, k) => (
                <View key={k} style={{ gap: 6, borderTopWidth: 1, borderTopColor: c.line, paddingTop: 8 }}>
                  <T style={{ fontWeight: '700' }}>🗣 {r.name}</T>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    <Chip title={t('video.cast_narrator')} active={!r.voice_id} onPress={() => setRoleVoice(k, '')} />
                    {(voices.data ? voices.data.ai : []).map((v) => (
                      <Chip key={v.id} title={'✨ ' + v.title} active={r.voice_id === v.id} onPress={() => setRoleVoice(k, v.id)} />
                    ))}
                  </View>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {['', 'cartoon', 'giant', 'robot', 'radio'].map((o) => <Chip key={o || 'none'} title={t('fx.' + (o || 'none'))} active={(r.effect || '') === o} onPress={() => setRoleFx(k, o)} />)}
                  </View>
                  {r.voice_id ? <PreviewButton small path={`/videos/${p.id}/preview-voice`} body={() => ({ voice: String(r.voice_id) })} title={'▶ ' + r.name} /> : null}
                </View>
              ))}
              <Check label={'👄 ' + t('video.lipsync', { sum: money(p.lipsync_cents) }) + (p.tier !== 'pro' ? ' · ' + t('video.pro_only') : '')}
                value={p.tier === 'pro' && p.lipsync} onChange={(x) => (p.tier === 'pro' ? act('lip', () => patch(`/videos/${p.id}`, { lipsync: x })) : Alert.alert('👄', t('video.lipsync_pro')))} />
              <T muted small>{t('video.lipsync_hint')}</T>
            </Card>
          ) : null}

          <Card>
            <Button kind="ghost" small title={t('video.edit')} onPress={() => setEdit(!edit)} />
            {edit ? (
              <>
                {scenes.map((s, i) => (
                  <View key={i} style={{ gap: 6, borderTopWidth: 1, borderTopColor: c.line, paddingTop: 10 }}>
                    <T style={{ fontWeight: '600' }}>{t('video.scene', { n: i + 1 })}</T>
                    {p.roles && p.roles.length ? (
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                        <Chip title={'🎙 ' + t('video.speaker_narrator')} active={!s.speaker} onPress={() => setScenes(scenes.map((y, j) => (j === i ? { ...y, speaker: '' } : y)))} />
                        {p.roles.map((r) => <Chip key={r.name} title={'🗣 ' + r.name} active={s.speaker === r.name} onPress={() => setScenes(scenes.map((y, j) => (j === i ? { ...y, speaker: r.name } : y)))} />)}
                      </View>
                    ) : null}
                    <Field label={t('video.narration')} multiline value={s.narration} onChangeText={(x) => setScenes(scenes.map((y, j) => (j === i ? { ...y, narration: x } : y)))} />
                    <Field label={t('video.visual')} multiline value={s.visual} onChangeText={(x) => setScenes(scenes.map((y, j) => (j === i ? { ...y, visual: x } : y)))} />
                    <Button small kind="ghost" title={t('video.pick_image')} busy={busy === 'img' + i} onPress={() => pickImage(i)} />
                  </View>
                ))}
                <Button title={t('save')} busy={busy === 'save'} onPress={() => act('save', () => patch(`/videos/${p.id}`, { scenes }))} />
              </>
            ) : null}
          </Card>

          <Card highlight>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <T style={{ fontWeight: '700' }}>{t('video.total')}</T>
              <H>{money(p.quote.total_cents)}</H>
            </View>
            {p.quote.discount_cents > 0 ? <T small style={{ color: c.green }}>{t('video.discount', { sum: money(p.quote.discount_cents) })}</T> : null}
            {p.quote.lipsync_cents > 0 ? <T muted small>👄 {t('video.lipsync_part', { n: p.quote.lipsync_scenes, sum: money(p.quote.lipsync_cents) })}</T> : null}
            {p.quote.live_cents > 0 ? <T muted small>{t('video.live_part', { sum: money(p.quote.live_cents) })}</T> : null}
            <T muted small>{t('acc.balance')}: {money(user.balance_cents)}</T>
            <ErrorBox error={err} />
            <Button kind="accent" title={t('video.confirm', { sum: money(p.quote.total_cents) })} busy={busy === 'confirm'} onPress={() => act('confirm', () => post(`/videos/${p.id}/confirm`))} />
          </Card>
        </>
      ) : <ErrorBox error={err} />}
      <ReportButton target={'video:' + p.id} />
    </Screen>
  );
}
