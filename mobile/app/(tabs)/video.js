// Video yaratish: g'oya + tayyor namunalar + davomiylik + sifat. Pastda — mening videolarim.
import { useCallback, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { useApp } from '../../src/app-context';
import { API_URL, get, money, post, upload } from '../../src/api';
import { Badge, ProBadge, Button, Card, Check, Chip, ErrorBox, Field, H, Notice, Screen, T, useLoad } from '../../src/ui';

const TIERS = ['economy', 'standard', 'pro'];
const TPL = [['kids', '9:16', 30], ['ad', '9:16', 15], ['greet', '9:16', 30], ['story', '16:9', 60]];
const ASPECTS = ['9:16', '16:9', '1:1'];
const TONE = { done: 'green', failed: 'red', script_ready: 'primary', queued: 'gold', rendering: 'gold', waiting_voice: 'gold' };

export default function Video() {
  const { t, c, user, lang } = useApp();
  const cfg = useLoad(() => get('/config'), [user && user.id]); // VIP davomiyliklari foydalanuvchiga bog'liq
  const list = useLoad(() => (user ? get('/videos') : Promise.resolve({ videos: [] })), [user && user.id]);
  const [own, setOwn] = useState(false);
  const [idea, setIdea] = useState('');
  const [script, setScript] = useState('');
  const [aspect, setAspect] = useState('9:16');
  const [duration, setDuration] = useState(30);
  const [tier, setTier] = useState('standard');
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [fileMsg, setFileMsg] = useState('');
  const [fileBusy, setFileBusy] = useState(false);

  // Ssenariyni fayldan olish: TXT, DOCX, PDF, PPTX
  const attach = async () => {
    const r = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, type: [
      'text/plain', 'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    ] });
    if (r.canceled || !r.assets || !r.assets[0]) return;
    const a = r.assets[0];
    setFileBusy(true); setFileMsg(''); setError(null);
    try {
      const out = await upload('/video/extract', 'file', { uri: a.uri, name: a.name, mimeType: a.mimeType });
      setScript(out.text);
      setFileMsg(t('video.attach_done', { n: out.scenes }));
    } catch (e) { setError(e); }
    setFileBusy(false);
  };

  useFocusEffect(useCallback(() => { if (user) list.reload(true); }, [user && user.id])); // eslint-disable-line react-hooks/exhaustive-deps

  const prices = cfg.data ? cfg.data.video.prices : null;
  const vcfg = cfg.data ? cfg.data.video : {};
  const vipDur = vcfg.vip_durations || [];
  const priceFor = (k) => {
    if (!prices) return '';
    if (duration > 60) return k === 'pro' ? money(Math.round(((vcfg.vip_price_per_min || 1500) * duration) / 60)) : '—';
    return money(prices[k][duration]);
  };
  const etaFor = (k) => (vcfg.eta_per_sec && !(duration > 60 && k !== 'pro')
    ? Math.max(1, Math.round(((vcfg.eta_per_sec[k] || 10) * duration * (duration > 60 ? 0.8 : 1)) / 60)) : null);
  const create = async () => {
    setBusy(true); setError(null);
    try {
      const r = await post('/videos', { mode: own ? 'own' : 'ai', idea, script, aspect, duration, tier, language: lang, voice: 'auto', agree });
      setIdea(''); setScript('');
      router.push(`/video/${r.video.id}`);
    } catch (e) {
      if (e.data && e.data.project_id) router.push(`/video/${e.data.project_id}`);
      else setError(e);
    }
    setBusy(false);
  };

  return (
    <Screen onRefresh={() => { cfg.reload(); list.reload(); }}>
      <H>🎥 {t('video.title')}</H>
      <T muted>{t('video.lead')}</T>
      <Card onPress={() => router.push('/dub')} style={{ borderColor: c.primary }}>
        <T style={{ fontWeight: '700' }}>🎬 {t('dub.promo')}</T>
        <T muted small>{t('dub.promo_s')}</T>
      </Card>
      {cfg.data && (cfg.data.video.demo.script || cfg.data.video.demo.media) ? <Notice tone="gold">🧪 Demo</Notice> : null}

      <Card>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <Chip title={'✨ ' + t('video.idea')} active={!own} onPress={() => setOwn(false)} />
          <Chip title={'📝 ' + t('video.own_script')} active={own} onPress={() => setOwn(true)} />
        </View>
        {own ? (
          <>
            <Field multiline placeholder={t('video.script_ph')} value={script} onChangeText={setScript} style={{ minHeight: 140 }} />
            <Button small kind="ghost" title={'📎 ' + t('video.attach')} busy={fileBusy} onPress={attach} />
            <T muted small>TXT · DOCX · PDF · PPTX</T>
            {fileMsg ? <T small style={{ color: c.green }}>{fileMsg}</T> : null}
          </>
        ) : (
          <>
            <Field multiline placeholder={t('video.idea_ph')} value={idea} onChangeText={setIdea} />
            <T muted small>{t('video.tpl')}:</T>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {TPL.map(([k, a, d]) => (
                <Chip key={k} title={t('video.tpl.' + k)} onPress={() => { setIdea(t(`video.tpl.${k}.idea`)); setAspect(a); setDuration(d); }} />
              ))}
            </View>
          </>
        )}
      </Card>

      <T style={{ fontWeight: '600' }}>{t('video.duration')}</T>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        {[15, 30, 60].map((d) => <Chip key={d} title={`${d} ${t('sec')}`} active={duration === d} onPress={() => setDuration(d)} />)}
        {vipDur.map((d) => <Chip key={d} title={`⭐ ${d / 60} ${t('video.min')}`} active={duration === d} onPress={() => { setDuration(d); setTier('pro'); }} />)}
      </View>
      {duration > 60 ? <T small style={{ color: c.gold }}>⭐ {t('video.vip_note')}</T> : null}
      {!vipDur.length ? (
        <Pressable onPress={() => Linking.openURL(API_URL + '/video#vip')}>
          <T small style={{ color: c.primary }}>🎬 {t('video.vip_link')}</T>
        </Pressable>
      ) : null}
      <T style={{ fontWeight: '600' }}>{t('video.format')}</T>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {ASPECTS.map((a) => <Chip key={a} title={a} active={aspect === a} onPress={() => setAspect(a)} />)}
      </View>

      <T style={{ fontWeight: '600' }}>{t('video.quality')}</T>
      {TIERS.map((k) => (
        <Card key={k} highlight={tier === k} onPress={() => (duration > 60 && k !== 'pro' ? null : setTier(k))}
          style={[tier === k ? { backgroundColor: c.primarySoft } : null, duration > 60 && k !== 'pro' ? { opacity: 0.4 } : null]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <T style={{ fontWeight: '700' }}>{{ economy: '🖼️', standard: '🎞️', pro: '🎬' }[k]} {k === 'pro' ? <ProBadge size={15} /> : t('video.tier.' + k)}</T>
            <T style={{ fontWeight: '700' }}>{priceFor(k)}</T>
          </View>
          <T muted small>{t('video.tier_d.' + k)}</T>
          {etaFor(k) ? <T muted small>⏱ {t('video.eta_about', { m: etaFor(k) })}</T> : null}
        </Card>
      ))}

      {user ? (
        <>
          <Check label={t('video.agree')} value={agree} onChange={setAgree} />
          <ErrorBox error={error} />
          <Button kind="accent" title={busy ? t('video.busy') : t('video.preview_btn')} onPress={create} busy={busy} disabled={!agree || (own ? !script.trim() : idea.trim().length < 10)} />
          <T muted small style={{ textAlign: 'center' }}>{t('video.pay_later')}</T>

          <H size={18} style={{ marginTop: 10 }}>{t('video.mine')}</H>
          {list.data && !list.data.videos.length ? <T muted>{t('video.none')}</T> : null}
          {(list.data ? list.data.videos : []).map((p) => (
            <Card key={p.id} onPress={() => router.push(`/video/${p.id}`)}>
              <T style={{ fontWeight: '600' }} numberOfLines={2}>{p.title}</T>
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <Badge title={t('video.status.' + p.status)} tone={TONE[p.status]} />
                <T muted small>{t('video.tier.' + p.tier)} · {p.duration_s} {t('sec')} · {p.aspect}</T>
              </View>
            </Card>
          ))}
        </>
      ) : (
        <Button title={t('auth.login')} onPress={() => router.push('/login')} />
      )}
    </Screen>
  );
}
