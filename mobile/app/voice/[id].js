// Ovoz sahifasi: namuna, AI ovozlashtirish, jonli buyurtma
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useApp } from '../../src/app-context';
import { get, money, post } from '../../src/api';
import { AudioButton, Badge, Button, Card, Check, Chip, ErrorBox, Field, H, Loading, Notice, PreviewButton, ReportButton, Screen, T, useLoad } from '../../src/ui';

export default function Voice() {
  const { id } = useLocalSearchParams();
  const { t, user, refreshUser, lang } = useApp();
  const { data, error, loading, reload } = useLoad(() => Promise.all([get(`/voices/${id}`), get('/config')]), [id, lang]);
  const [text, setText] = useState(null); // null — hali tegilmagan: namuna matn ko'rsatiladi
  const txt = text === null ? t('ttsx.t_greet') : text;
  const [speed, setSpeed] = useState('normal');
  const [mood, setMood] = useState('lively');
  const [effect, setEffect] = useState('');
  const [dl, setDl] = useState({ pick: '', busy: false, msg: null });
  const [tts, setTts] = useState({ busy: false, error: null, job: null });
  const [ord, setOrd] = useState({ lic: 'standard', pkg: 'spot30', hours: '1', purpose: '', script: '', minor: false, busy: false, error: null, ok: false, dialect: '' });

  if (loading && !data) return <Loading />;
  if (!data) return <Screen><ErrorBox error={error} onRetry={() => reload()} /></Screen>;
  const [{ voice: v, can_order: canOrder, ai_available: aiOn, is_owner: isOwner, demos = [], reviews = [] }, cfg] = data;
  const hours = Math.max(1, Math.min(Number(ord.hours) || 1, cfg.max_order_hours));
  // Natija bo'yicha paketlar (server /config dan); soatbay — uzun matnlar uchun
  const pkgs = cfg.packages || [];
  const pkgPrice = (key) => {
    const p = pkgs.find((x) => x.key === key);
    const base = p ? Math.round(v.price_per_hour_cents * p.mult) : v.price_per_hour_cents * hours;
    return ord.lic === 'broadcast' ? Math.round(base * (cfg.license_broadcast_mult || 1.5)) : base;
  };

  const runTts = async () => {
    setTts({ busy: true, error: null, job: null });
    try { const r = await post(`/voices/${v.id}/tts`, { text: txt, speed, mood, effect }); setTts({ busy: false, error: null, job: r.job }); refreshUser(); } catch (e) { setTts({ busy: false, error: e, job: null }); }
  };
  const order = async () => {
    setOrd((o) => ({ ...o, busy: true, error: null }));
    try {
      await post(`/voices/${v.id}/order`, { package: ord.pkg, license: ord.lic, hours, purpose: ord.purpose, script: ord.script, minor_ok: ord.minor, dialect: ord.dialect });
      setOrd((o) => ({ ...o, busy: false, ok: true }));
      refreshUser();
    } catch (e) { setOrd((o) => ({ ...o, busy: false, error: e })); }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: v.title }} />
      <Card>
        <H>{v.category === 'famous' ? '★ ' : ''}{v.title}</H>
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
          {v.is_minor ? <Badge title={t('voices.child')} tone="gold" /> : null}
          {v.ai_on ? <Badge title={t('voices.ai')} tone="primary" /> : null}
        </View>
        {v.description ? <T>{v.description}</T> : null}
        <T muted small>{v.is_minor ? t('voice.minor_owner') : v.owner_name ? `${t('voice.owner')}: ${v.owner_name}` : ''}</T>
        {v.rating ? <T>⭐ {v.rating} <T muted small>({v.rating_count})</T></T> : null}
        <AudioButton path={v.sample_url} voiceId={v.id} playTitle={t('voice.listen')} stopTitle={t('voice.stop')} />
        {demos.map((d) => (
          <AudioButton key={d.id} small path={d.url} playTitle={'▶ ' + t('demo.' + d.kind) + (d.title ? ' — ' + d.title : '')} stopTitle={t('voice.stop')} />
        ))}
      </Card>
      {reviews.length ? (
        <Card>
          <H size={17}>⭐ {t('voice.reviews')}</H>
          {reviews.map((r, i) => (
            <View key={i} style={{ gap: 2 }}>
              <T small>{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)} · {r.buyer_name}</T>
              {r.text ? <T small>{r.text}</T> : null}
              {r.reply ? <T muted small>🎙 {r.reply}</T> : null}
            </View>
          ))}
        </Card>
      ) : null}

      {isOwner ? <Notice>{t('voice.own')}</Notice> : null}

      {aiOn ? (
        <Card>
          <H size={17}>✨ {t('voice.tts_title')}</H>
          <T muted small>{t('voice.tts_hint', { price: money(v.ai_price_per_1000_cents) })}</T>
          {!user ? <Button kind="ghost" title={t('auth.login')} onPress={() => router.push('/login')} /> : (
            <>
              <Field multiline placeholder={t('voice.tts_ph')} value={txt} onChangeText={setText} maxLength={cfg.ai_max_chars} />
              <T muted small>{t('ttsx.title')}</T>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }} keyboardShouldPersistTaps="handled">
                {['greet', 'ad', 'wish', 'book', 'news', 'ivr'].map((k) => <Chip key={k} title={t('ttsx.l_' + k)} active={txt === t('ttsx.t_' + k)} onPress={() => setText(t('ttsx.t_' + k))} />)}
              </ScrollView>
              <T muted small>{txt.length} / {cfg.ai_max_chars} {t('chars')}</T>
              <T small>{t('voice.speed')}</T>
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                {['slow', 'normal', 'fast'].map((o) => <Chip key={o} title={t('voice.speed_' + o)} active={speed === o} onPress={() => setSpeed(o)} />)}
              </View>
              <T small>{t('voice.mood')}</T>
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                {['calm', 'normal', 'lively'].concat(v.ai_fun ? ['comic'] : []).map((o) => <Chip key={o} title={t('voice.mood_' + o)} active={mood === o} onPress={() => setMood(o)} />)}
              </View>
              {v.dialects && v.dialects.length ? (
                <>
                  <T small>🗣 {t('dl.speak_in')}</T>
                  <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                    <Chip title={t('dl.literary')} active={!dl.pick} onPress={() => setDl({ ...dl, pick: '' })} />
                    {v.dialects.map((x) => <Chip key={x} title={t('dl.' + x)} active={dl.pick === x} onPress={() => setDl({ ...dl, pick: x })} />)}
                  </View>
                  {dl.pick ? <Button small kind="ghost" title={'🔄 ' + t('dl.convert')} busy={dl.busy} disabled={!txt.trim()} onPress={async () => {
                    setDl({ ...dl, busy: true, msg: null });
                    try { const r = await post(`/voices/${v.id}/dialect`, { text: txt, dialect: dl.pick }); setText(r.text); setDl({ ...dl, busy: false, msg: t('dl.done') }); } catch (e) { setDl({ ...dl, busy: false, msg: String(e.message) }); }
                  }} /> : null}
                  {dl.msg ? <T muted small>{dl.msg}</T> : null}
                </>
              ) : null}
              {v.ai_fun ? (
                <>
                  <T small>{t('fx.title')}</T>
                  <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                    {['', 'cartoon', 'giant', 'robot', 'radio'].map((o) => <Chip key={o || 'none'} title={t('fx.' + (o || 'none'))} active={effect === o} onPress={() => setEffect(o)} />)}
                  </View>
                </>
              ) : null}
              <PreviewButton path={`/voices/${v.id}/preview`} body={() => ({ text: txt, speed, mood, effect })} disabled={!txt.trim()} />
              <ErrorBox error={tts.error} />
              <Button kind="accent" title={tts.busy ? t('voice.tts_busy') : t('voice.tts_btn')} onPress={runTts} busy={tts.busy} disabled={!txt.trim()} />
              {tts.job ? (
                <Notice tone="green">{t('voice.tts_result')} · {money(tts.job.price_cents)}</Notice>
              ) : null}
              {tts.job ? <AudioButton path={tts.job.audio_url} playTitle={t('orders.listen')} stopTitle={t('voice.stop')} /> : null}
            </>
          )}
        </Card>
      ) : null}

      {canOrder ? (
        <Card>
          <H size={17}>🎙 {t('voice.order_title')}</H>
          <T muted small>{t('voice.order_hint', { days: cfg.delivery_days })}</T>
          {!user ? <Button kind="ghost" title={t('auth.login')} onPress={() => router.push('/login')} /> : ord.ok ? (
            <Notice tone="green">{t('voice.ordered')}</Notice>
          ) : (
            <>
              <T small>{t('pkg.title')}</T>
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                {[...pkgs.map((x) => x.key), 'hourly'].map((k) => (
                  <Chip key={k} title={`${t('pkg.' + k)} · ${money(k === 'hourly' ? v.price_per_hour_cents : pkgPrice(k))}`} active={ord.pkg === k} onPress={() => setOrd((o) => ({ ...o, pkg: k }))} />
                ))}
              </View>
              <T small>{t('lic.title')}</T>
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                <Chip title={t('lic.standard')} active={ord.lic === 'standard'} onPress={() => setOrd((o) => ({ ...o, lic: 'standard' }))} />
                <Chip title={`📺 ${t('lic.broadcast')} +${Math.round(((cfg.license_broadcast_mult || 1.5) - 1) * 100)}%`} active={ord.lic === 'broadcast'} onPress={() => setOrd((o) => ({ ...o, lic: 'broadcast' }))} />
              </View>
              {ord.pkg === 'hourly' ? <Field label={t('voice.hours')} value={ord.hours} onChangeText={(x) => setOrd((o) => ({ ...o, hours: x.replace(/\D/g, '') }))} keyboardType="number-pad" /> : null}
              <Field label={t('voice.purpose')} value={ord.purpose} onChangeText={(x) => setOrd((o) => ({ ...o, purpose: x }))} />
              {v.dialects && v.dialects.length ? (
                <>
                  <T small>🗣 {t('dl.order')}</T>
                  <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                    <Chip title={t('dl.any')} active={!ord.dialect} onPress={() => setOrd((o) => ({ ...o, dialect: '' }))} />
                    {v.dialects.map((x) => <Chip key={x} title={t('dl.' + x)} active={ord.dialect === x} onPress={() => setOrd((o) => ({ ...o, dialect: x }))} />)}
                  </View>
                </>
              ) : null}
              <Field label={t('voice.script')} multiline value={ord.script} onChangeText={(x) => setOrd((o) => ({ ...o, script: x }))} />
              {v.is_minor ? <Check label={t('voice.minor_ok')} value={ord.minor} onChange={(x) => setOrd((o) => ({ ...o, minor: x }))} /> : null}
              <ErrorBox error={ord.error} />
              <Button
                kind="accent"
                title={t('voice.order_btn', { price: money(pkgPrice(ord.pkg)) })}
                onPress={order}
                busy={ord.busy}
                disabled={!ord.purpose.trim() || (v.is_minor && (!ord.minor || !ord.script.trim()))}
              />
            </>
          )}
        </Card>
      ) : null}
      {isOwner ? null : <ReportButton target={'voice:' + v.id} />}
    </Screen>
  );
}
