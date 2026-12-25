// Bitta dublyaj: tarjimani ko'rib chiqish, ovozlar, tasdiqlash, kutish, tayyor video
import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useApp } from '../../src/app-context';
import { get, mediaSource, money, patch, post } from '../../src/api';
import { VideoShareBar } from '../../src/video-share';
import { Button, Card, Check, Chip, ErrorBox, Field, H, Loading, Notice, PreviewButton, ReportButton, Screen, T, useLoad, useSoleSound } from '../../src/ui';

function Player({ path }) {
  const player = useVideoPlayer(mediaSource(path));
  useSoleSound(player);
  return <VideoView player={player} nativeControls style={{ width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000', borderRadius: 12 }} contentFit="contain" />;
}
const ts = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export default function DubProject() {
  const { id } = useLocalSearchParams();
  const { t, c, user, refreshUser } = useApp();
  const { data, error, loading, reload, setData } = useLoad(() => get(`/dubs/${id}`), [id]);
  const voices = useLoad(() => get('/video/voices'), []);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState(null);
  const [tr, setTr] = useState({});
  const [showAll, setShowAll] = useState(false);
  const p = data && data.dub;

  useEffect(() => {
    if (!p || !['transcribing', 'queued', 'rendering'].includes(p.status)) return undefined;
    const timer = setInterval(() => reload(true), 6000);
    return () => clearInterval(timer);
  }, [p && p.status]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading && !data) return <Loading />;
  if (!p) return <Screen><ErrorBox error={error} onRetry={() => reload()} /></Screen>;

  const act = async (name, fn) => {
    setBusy(name); setErr(null);
    try { const r = await fn(); if (r && r.dub) setData({ dub: r.dub }); refreshUser(); } catch (e) { setErr(e); }
    setBusy('');
  };
  const saveTr = () => act('save', async () => { const r = await patch(`/dubs/${p.id}`, { translations: tr }); setTr({}); return r; });
  const setVoice = (k, v) => act('voice', () => patch(`/dubs/${p.id}`, { speakers: p.speakers.map((s, j) => ({ voice_id: j === k ? v : s.voice_id })) }));
  const setFx = (k, fx) => act('fx', () => patch(`/dubs/${p.id}`, { speakers: p.speakers.map((s, j) => ({ effect: j === k ? fx : s.effect || '' })) }));
  const segs = showAll ? p.segments : p.segments.slice(0, 30);
  const dirty = Object.keys(tr).length > 0;

  return (
    <Screen>
      <Stack.Screen options={{ title: p.title }} />
      <H size={18}>{p.title}</H>
      <T muted small>{p.src_lang} → {p.dst_lang} · {ts(p.duration_s)}{p.lipsync ? ' · 👄' : ''} · {t('dub.st.' + p.status)}</T>

      {p.status === 'done' && p.video_url ? (
        <Card>
          <Player path={p.video_url} />
          <VideoShareBar project={p} telegram={false} prefix="golos-dublyaj" />
          {p.lip_failed ? <Notice tone="gold">👄 {t('dub.lip_failed')}</Notice> : null}
          <T muted small>{t('video.total')}: {money(p.paid_cents)}</T>
        </Card>
      ) : null}

      {['transcribing', 'queued', 'rendering'].includes(p.status) ? (
        <Card style={{ alignItems: 'center' }}>
          <Loading />
          <T>{p.status === 'transcribing' ? t('dub.wait_prepare') : t('dub.wait_render')}</T>
          {p.progress && p.progress.n ? <T muted small>{p.progress.n} / {p.progress.of}</T> : null}
          {p.status !== 'transcribing' ? <T style={{ fontWeight: '700', color: c.primary }}>⏱ {t('video.eta', { m: Math.max(1, Math.ceil(p.eta_s / 60)) })}</T> : null}
          <T muted small style={{ textAlign: 'center' }}>{t('dub.wait_hint')}</T>
          {p.stopping ? <T small>⏹ {t('video.stopping')}</T> : (
            <Button small kind="ghost" title={'⏹ ' + t('video.stop')} busy={busy === 'stop'} onPress={() => Alert.alert('⏹', p.status === 'rendering' ? t('video.stop_confirm') : t('dub.stop_free'), [
              { text: t('cancel'), style: 'cancel' },
              { text: t('video.stop'), style: 'destructive', onPress: () => act('stop', () => post(`/dubs/${p.id}/stop`)) },
            ])} />
          )}
        </Card>
      ) : null}

      {p.status === 'failed' ? (
        <Card>
          <Notice tone="gold">{p.error === 'STOPPED' ? (p.paid_cents ? t('video.stopped_text', { sum: money(p.refund_cents || 0) }) : t('dub.stopped')) : p.error === 'NO_SPEECH' ? t('dub.no_speech') : p.paid_cents ? t('dub.failed_paid') : t('dub.failed_free')}</Notice>
        </Card>
      ) : null}

      {p.status === 'review' ? (
        <>
          <Card highlight>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <T style={{ fontWeight: '700' }}>{t('video.total')} · {p.quote.minutes} {t('video.min')}</T>
              <H>{money(p.quote.total_cents)}</H>
            </View>
            <T muted small>{t('acc.balance')}: {money(user.balance_cents)} · ⏱ {t('video.eta', { m: Math.max(1, Math.ceil(p.eta_s / 60)) })}</T>
            <Check label={'👄 ' + t('dub.lip_total', { sum: money(p.quote.lipsync_cents), plain: money(p.quote.plain_cents) })} value={p.lipsync}
              onChange={(x) => act('lip', () => patch(`/dubs/${p.id}`, { lipsync: x }))} />
            <ErrorBox error={err} />
            <Button kind="accent" title={'✅ ' + t('dub.confirm', { sum: money(p.quote.total_cents) })} busy={busy === 'confirm'} disabled={dirty}
              onPress={() => act('confirm', () => post(`/dubs/${p.id}/confirm`))} />
            {dirty ? <T small style={{ color: c.gold }}>{t('dub.save_first')}</T> : null}
          </Card>

          <Card>
            <H size={16}>🎭 {t('dub.speakers')}</H>
            {p.speakers.map((s, k) => (
              <View key={s.id} style={{ gap: 6, borderTopWidth: 1, borderTopColor: c.line, paddingTop: 8 }}>
                <T style={{ fontWeight: '700' }}>🗣 {s.name}</T>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {(voices.data ? voices.data.ai : []).map((v) => <Chip key={v.id} title={'✨ ' + v.title} active={s.voice_id === v.id} onPress={() => setVoice(k, v.id)} />)}
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {['', 'cartoon', 'giant', 'robot', 'radio'].map((o) => <Chip key={o || 'none'} title={t('fx.' + (o || 'none'))} active={(s.effect || '') === o} onPress={() => setFx(k, o)} />)}
                </View>
                {s.voice_id ? <PreviewButton small path={`/dubs/${p.id}/preview-voice`} body={() => ({ voice: String(s.voice_id), speaker: s.id })} title={'▶ ' + t('dub.listen')} /> : null}
              </View>
            ))}
          </Card>

          <Card>
            <H size={16}>📝 {t('dub.translation')} ({p.segments.length})</H>
            <T muted small>{t('dub.translation_hint')}</T>
            {segs.map((s, i) => {
              const sp = p.speakers.find((x) => x.id === s.speaker);
              return (
                <View key={i} style={{ gap: 4, borderTopWidth: 1, borderTopColor: c.line, paddingTop: 8 }}>
                  <T muted small>⏱ {ts(s.start)} · 🗣 {sp ? sp.name : s.speaker} · {(s.end - s.start).toFixed(1)} s</T>
                  <T small style={{ fontStyle: 'italic', opacity: 0.8 }}>{s.text}</T>
                  <Field multiline value={tr[i] !== undefined ? tr[i] : s.translation} onChangeText={(x) => setTr({ ...tr, [i]: x })} maxLength={600} />
                </View>
              );
            })}
            {!showAll && p.segments.length > 30 ? <Button small kind="ghost" title={t('dub.show_all', { n: p.segments.length })} onPress={() => setShowAll(true)} /> : null}
            <Button title={t('save')} busy={busy === 'save'} disabled={!dirty} onPress={saveTr} />
          </Card>
        </>
      ) : null}
      <ReportButton target={'dub:' + p.id} />
    </Screen>
  );
}
