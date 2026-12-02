// Video dublyaji: yangi video yuklash va mening dublyajlarim ro'yxati
import { useCallback, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useApp } from '../../src/app-context';
import { API_URL, get, money, upload } from '../../src/api';
import { Button, Card, Check, Chip, ErrorBox, Field, H, Loading, NeedLogin, Notice, Screen, T, useLoad } from '../../src/ui';

const SRC = [['en', '🇬🇧 English'], ['ru', '🇷🇺 Русский'], ['uz', "🇺🇿 O'zbekcha"]];
const DST = { uz: "🇺🇿 O'zbekcha", 'uz-cyrl': '🇺🇿 Ўзбекча', ru: '🇷🇺 Русский' };

export default function DubHome() {
  const { t, c, user } = useApp();
  const data = useLoad(() => (user ? get('/dubs') : Promise.resolve(null)), [user && user.id]);
  const [file, setFile] = useState(null);
  const [src, setSrc] = useState('en');
  const [dst, setDst] = useState('uz');
  const [lip, setLip] = useState(false);
  const [rights, setRights] = useState(false);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useFocusEffect(useCallback(() => { if (user) data.reload(true); }, [user && user.id])); // eslint-disable-line react-hooks/exhaustive-deps

  if (!user) return <Screen><NeedLogin /></Screen>;
  if (data.loading && !data.data) return <Screen><Loading /></Screen>;
  if (data.error) return <Screen><ErrorBox error={data.error} onRetry={() => data.reload()} /></Screen>;
  const cfg = data.data.config;
  const dsts = cfg.pairs[src] || [];

  const pick = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], quality: 1 });
    if (r.canceled || !r.assets || !r.assets[0]) return;
    const a = r.assets[0];
    setFile({ uri: a.uri, name: a.fileName || 'video.mp4', mimeType: a.mimeType || 'video/mp4', durationMs: a.duration || null, size: a.fileSize || null });
  };
  const send = async () => {
    setBusy(true); setError(null);
    try {
      const r = await upload('/dubs', 'video', file, { src, dst, lipsync: lip ? '1' : '0', rights: rights ? '1' : '0', title });
      setFile(null); setTitle(''); setRights(false);
      router.push(`/dub/${r.dub.id}`);
    } catch (e) { setError(e); }
    setBusy(false);
  };
  const minutes = file && file.durationMs ? file.durationMs / 60000 : null;
  const est = minutes ? Math.max(1, Math.round(minutes * (lip ? cfg.lipsync_price_per_min : cfg.price_per_min))) : null;

  return (
    <Screen onRefresh={() => data.reload()}>
      <H>🎬 {t('dub.title')}</H>
      <T muted>{t('dub.lead')}</T>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Card style={{ flex: 1 }}><T style={{ fontWeight: '700' }}>🎙 {t('dub.plain')}</T><H size={18}>{money(cfg.price_per_min)}<T muted small> / {t('video.min')}</T></H></Card>
        <Card style={{ flex: 1 }}><T style={{ fontWeight: '700' }}>👄 {t('dub.lip')}</T><H size={18}>{money(cfg.lipsync_price_per_min)}<T muted small> / {t('video.min')}</T></H></Card>
      </View>

      <Card>
        <H size={16}>⬆ {t('dub.upload')}</H>
        <Button kind="ghost" title={file ? '🎞 ' + file.name : '📁 ' + t('dub.pick')} onPress={pick} />
        <T muted small>{t('dub.limits', { mb: cfg.max_mb, min: cfg.max_min })}</T>
        {minutes && minutes > cfg.max_min ? <Notice tone="gold">⚠️ {t('dub.too_long', { min: cfg.max_min })}</Notice> : null}
        <T small muted>{t('dub.src')}</T>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {SRC.map(([k, l]) => <Chip key={k} title={l} active={src === k} onPress={() => { setSrc(k); if (!(cfg.pairs[k] || []).includes(dst)) setDst(cfg.pairs[k][0]); }} />)}
        </View>
        <T small muted>{t('dub.dst')}</T>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {dsts.map((k) => <Chip key={k} title={DST[k]} active={dst === k} onPress={() => setDst(k)} />)}
        </View>
        <Field label={t('dub.name')} value={title} onChangeText={setTitle} maxLength={120} />
        <Check label={'👄 ' + t('dub.lip_check', { price: money(cfg.lipsync_price_per_min) })} value={lip} onChange={setLip} />
        <Check label={t('dub.rights')} value={rights} onChange={setRights} />
        <Pressable onPress={() => Linking.openURL(API_URL + '/rules')}><T small style={{ color: c.primary }}>{t('vn.rules')}</T></Pressable>
        {est ? <T style={{ fontWeight: '700' }}>≈ {money(est)}</T> : null}
        <ErrorBox error={error} />
        <Button kind="accent" title={'✨ ' + t('dub.cta')} busy={busy} disabled={!file || !rights} onPress={send} />
        <T muted small>{t('dub.free')}</T>
      </Card>

      {data.data.items.length ? <H size={16}>{t('dub.mine')}</H> : null}
      {data.data.items.map((p) => (
        <Card key={p.id} onPress={() => router.push(`/dub/${p.id}`)}>
          <T style={{ fontWeight: '700' }}>{p.title}</T>
          <T muted small>{p.src_lang} → {p.dst_lang} · {Math.round(p.duration_s)} {t('sec')}{p.lipsync ? ' · 👄' : ''} · {t('dub.st.' + p.status)}</T>
        </Card>
      ))}
    </Screen>
  );
}
