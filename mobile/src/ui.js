// Umumiy UI bo'laklari: ekran, karta, tugma, maydon, audio tugma va h.k.
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Keyboard, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, RefreshControl } from 'react-native';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { router } from 'expo-router';
import { useApp } from './app-context';
import { API_URL, mediaSource, post } from './api';

/**
 * Klaviatura ochilganda ekran pastini klaviatura tepasigacha ko'taradi (yozilayotgan matn doim ko'rinsin).
 * Android 15+ da ilova butun ekranni egallaydi (edge-to-edge) va tizim o'zi siqmaydi — shuning uchun
 * klaviatura tepasi bilan shu blok pastining farqi o'lchanadi va shuncha pastki bo'shliq beriladi.
 */
export function KeyboardSafe({ children, style }) {
  const ref = useRef(null);
  const [pad, setPad] = useState(0);
  useEffect(() => {
    const showEv = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEv = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEv, (e) => {
      const top = e.endCoordinates.screenY;
      if (!ref.current || !ref.current.measureInWindow) { setPad(e.endCoordinates.height); return; }
      ref.current.measureInWindow((x, y, w, h) => setPad(Math.max(0, Math.round(y + h - top))));
    });
    const hide = Keyboard.addListener(hideEv, () => setPad(0));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return <View ref={ref} style={[{ flex: 1, paddingBottom: pad }, style]}>{children}</View>;
}

export function Screen({ children, refreshing, onRefresh, scroll = true, style }) {
  const { c } = useApp();
  if (!scroll) return <KeyboardSafe style={[{ backgroundColor: c.bg }, style]}>{children}</KeyboardSafe>;
  return (
    <KeyboardSafe style={{ backgroundColor: c.bg }}>
      <ScrollView
        style={{ flex: 1, backgroundColor: c.bg }}
        contentContainerStyle={[{ padding: 16, paddingBottom: 40, gap: 12 }, style]}
        keyboardShouldPersistTaps="handled"
        refreshControl={onRefresh ? <RefreshControl refreshing={Boolean(refreshing)} onRefresh={onRefresh} tintColor={c.primary} /> : undefined}
      >
        {children}
      </ScrollView>
    </KeyboardSafe>
  );
}

export function Card({ children, style, onPress, highlight }) {
  const { c } = useApp();
  const st = [s.card, { backgroundColor: c.card, borderColor: highlight ? c.primary : c.line }, style];
  if (onPress) return <Pressable onPress={onPress} style={({ pressed }) => [st, pressed && { opacity: 0.85 }]}>{children}</Pressable>;
  return <View style={st}>{children}</View>;
}

export function H({ children, size = 20, style }) {
  const { c } = useApp();
  return <Text style={[{ color: c.text, fontSize: size, fontWeight: '700' }, style]}>{children}</Text>;
}

export function T({ children, muted, small, style, ...rest }) {
  const { c } = useApp();
  return <Text style={[{ color: muted ? c.muted : c.text, fontSize: small ? 13 : 15, lineHeight: small ? 18 : 21 }, style]} {...rest}>{children}</Text>;
}

export function Button({ title, onPress, kind = 'primary', busy, disabled, style, small }) {
  const { c } = useApp();
  const ghost = kind === 'ghost';
  const danger = kind === 'danger';
  const accent = kind === 'accent';
  const bg = ghost ? 'transparent' : danger ? c.red : accent ? c.accent : c.btn;
  const fg = ghost ? c.primary : danger ? '#fff' : accent ? c.onAccent : c.onPrimary;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [s.btn, small && s.btnSmall, { backgroundColor: bg, borderColor: ghost ? c.line : bg, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 }, style]}
    >
      {busy ? <ActivityIndicator color={fg} /> : <Text style={{ color: fg, fontWeight: '600', fontSize: small ? 14 : 16, textAlign: 'center' }}>{title}</Text>}
    </Pressable>
  );
}

export function Field({ label, style, multiline, ...props }) {
  const { c } = useApp();
  return (
    <View style={{ gap: 6 }}>
      {label ? <Text style={{ color: c.text, fontWeight: '600' }}>{label}</Text> : null}
      <TextInput
        placeholderTextColor={c.muted}
        multiline={multiline}
        style={[s.input, { color: c.text, backgroundColor: c.input, borderColor: c.line }, multiline && { minHeight: 96, textAlignVertical: 'top' }, style]}
        {...props}
      />
    </View>
  );
}

/** Parol maydoni: 👁 tugmasi bilan ko'rsatish / yashirish */
export function PasswordField({ label, ...props }) {
  const { c } = useApp();
  const [show, setShow] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      {label ? <Text style={{ color: c.text, fontWeight: '600' }}>{label}</Text> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <TextInput
          placeholderTextColor={c.muted}
          secureTextEntry={!show}
          autoCapitalize="none"
          autoCorrect={false}
          style={[s.input, { flex: 1, paddingRight: 48, color: c.text, backgroundColor: c.input, borderColor: c.line }]}
          {...props}
        />
        <Pressable onPress={() => setShow(!show)} hitSlop={10} style={{ position: 'absolute', right: 10, padding: 6 }} accessibilityRole="button">
          <Text style={{ fontSize: 20, opacity: show ? 1 : 0.6 }}>{show ? '🙈' : '👁'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function Chip({ title, active, onPress }) {
  const { c } = useApp();
  return (
    <Pressable onPress={onPress} style={[s.chip, { borderColor: active ? c.primary : c.line, backgroundColor: active ? c.primarySoft : c.card }]}>
      <Text style={{ color: active ? c.primary : c.text, fontSize: 14 }}>{title}</Text>
    </Pressable>
  );
}

export function Check({ label, value, onChange }) {
  const { c } = useApp();
  return (
    <Pressable onPress={() => onChange(!value)} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
      <View style={[s.box, { borderColor: value ? c.primary : c.muted, backgroundColor: value ? c.primary : 'transparent' }]}>
        {value ? <Text style={{ color: c.onPrimary, fontSize: 14, fontWeight: '700' }}>✓</Text> : null}
      </View>
      <Text style={{ color: c.text, flex: 1, lineHeight: 20 }}>{label}</Text>
    </Pressable>
  );
}

export function Badge({ title, tone = 'muted' }) {
  const { c } = useApp();
  const map = { green: [c.greenSoft, c.green], red: [c.redSoft, c.red], gold: [c.goldSoft, c.gold], primary: [c.primarySoft, c.primary], accent: [c.accentSoft, c.accent], muted: ['#1B2834', c.muted] };
  const [bg, fg] = map[tone] || map.muted;
  return <View style={[s.badge, { backgroundColor: bg }]}><Text style={{ color: fg, fontSize: 12, fontWeight: '600' }}>{title}</Text></View>;
}

export function Loading() {
  const { c, t } = useApp();
  return <View style={{ padding: 40, alignItems: 'center', gap: 10 }}><ActivityIndicator color={c.primary} size="large" /><T muted>{t('loading')}</T></View>;
}

export function ErrorBox({ error, onRetry }) {
  const { c, t } = useApp();
  if (!error) return null;
  return (
    <View style={[s.err, { backgroundColor: c.redSoft }]}>
      <Text style={{ color: c.red }}>{String(error.message || error)}</Text>
      {onRetry ? <Button small kind="ghost" title={t('retry')} onPress={onRetry} /> : null}
    </View>
  );
}

export function Notice({ children, tone = 'primary' }) {
  const { c } = useApp();
  const map = { primary: [c.primarySoft, c.text], green: [c.greenSoft, c.green], gold: [c.goldSoft, c.text] };
  const [bg, fg] = map[tone];
  return <View style={[s.err, { backgroundColor: bg }]}><Text style={{ color: fg, lineHeight: 20 }}>{children}</Text></View>;
}

/** Katalog tepasidagi katta blok (sayt bosh sahifasidagi kabi) */
export function Hero({ eyebrow, title, accent, sub, children }) {
  const { c } = useApp();
  return (
    <View style={{ backgroundColor: c.hero, borderColor: c.heroLine, borderWidth: 1, borderRadius: 24, padding: 20, gap: 10, overflow: 'hidden' }}>
      <View style={{ position: 'absolute', width: 320, height: 320, borderRadius: 160, right: -150, top: -170, backgroundColor: '#13A3B8', opacity: 0.22 }} />
      <View style={{ position: 'absolute', width: 200, height: 200, borderRadius: 100, right: -80, top: -100, backgroundColor: '#13A3B8', opacity: 0.18 }} />
      <View style={{ position: 'absolute', width: 220, height: 220, borderRadius: 110, left: -110, bottom: -120, backgroundColor: c.accent, opacity: 0.14 }} />
      {eyebrow ? <Text style={{ color: '#fff', fontSize: 12, fontWeight: '600', alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 99, paddingVertical: 4, paddingHorizontal: 10, overflow: 'hidden' }}>{eyebrow}</Text> : null}
      <Text style={{ color: '#fff', fontSize: 28, fontWeight: '800', lineHeight: 32, letterSpacing: -0.5 }}>{title} <Text style={{ color: '#FFB27A' }}>{accent}</Text></Text>
      {sub ? <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: 14, lineHeight: 20 }}>{sub}</Text> : null}
      {children}
    </View>
  );
}

/** Ovoz avatari: bosh harf, jinsga qarab rang */
export function Avatar({ title, female, size = 44, uri }) {
  if (uri) return <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: '#1B2834' }} />;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: female ? '#C2477D' : '#0D8EA3' }}>
      <Text style={{ color: '#fff', fontWeight: '800', fontSize: size * 0.4 }}>{(title || '?').trim().charAt(0).toUpperCase()}</Text>
    </View>
  );
}

/** Kirish talab qilinadigan joylar uchun */
export function NeedLogin() {
  const { t } = useApp();
  return (
    <Card style={{ alignItems: 'center', gap: 12 }}>
      <T style={{ textAlign: 'center' }}>{t('login_needed')}</T>
      <Button kind="accent" title={t('auth.login')} onPress={() => router.push('/login')} />
      <Button kind="ghost" title={t('auth.register')} onPress={() => router.push('/register')} />
    </Card>
  );
}

/** Bir vaqtda faqat bitta tovush: yangisi boshlansa, avvalgisi to'xtaydi (audio, video, yozuvni eshitish) */
let nowPlaying = null;
export function claimSound(player) {
  if (nowPlaying && nowPlaying !== player) { try { nowPlaying.pause(); } catch { /* ekran yopilgan — pleyer yo'q */ } }
  nowPlaying = player;
}
export function playOnly(player) { claimSound(player); player.play(); }
/** Video pleyer o'z tugmasi bilan boshlansa ham boshqa tovush to'xtaydi */
export function useSoleSound(player) {
  useEffect(() => {
    const sub = player.addListener('playingChange', (e) => { if (e.isPlaying) claimSound(player); });
    return () => sub.remove();
  }, [player]);
}

/** Audio tinglash tugmasi (token sarlavhasi bilan). voiceId — ovoz namunasi: tinglash bosilganda sanaladi, ochilganda emas */
export function AudioButton({ path, playTitle, stopTitle, small, voiceId }) {
  const src = mediaSource(path);
  const player = useAudioPlayer(voiceId ? { ...src, headers: { ...src.headers, 'x-play': '0' } } : src);
  const status = useAudioPlayerStatus(player);
  const counted = useRef(false);
  const play = () => {
    playOnly(player);
    if (voiceId && !counted.current) { counted.current = true; post(`/voices/${voiceId}/play`).catch(() => {}); }
  };
  useEffect(() => { if (status.didJustFinish) player.seekTo(0); }, [status.didJustFinish, player]);
  return (
    <Button
      small={small}
      kind="ghost"
      title={status.playing ? stopTitle : playTitle}
      onPress={() => (status.playing ? player.pause() : play())}
    />
  );
}

/** "Sinab eshitish": serverdan qisqa audio so'raydi va darhol ijro etadi */
export function PreviewButton({ path, body, title, small, disabled }) {
  const { t, c } = useApp();
  const player = useAudioPlayer(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const run = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await post(path, body());
      player.replace(mediaSource(r.url));
      playOnly(player);
      if (r.text) setMsg({ ok: true, text: '▶ «' + r.text + '»' });
    } catch (e) { setMsg({ ok: false, text: String(e.message) }); }
    setBusy(false);
  };
  return (
    <View style={{ gap: 4 }}>
      <Button small={small} kind="ghost" title={title || t('voice.preview')} busy={busy} disabled={disabled} onPress={run} />
      {msg ? <Text style={{ color: msg.ok ? c.muted : c.red, fontSize: 13, fontStyle: msg.ok ? 'italic' : 'normal' }}>{msg.text}</Text> : null}
    </View>
  );
}

/** So'rov holati uchun kichik yordamchi: data, error, loading, reload */
export function useLoad(fn, deps) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const seq = useRef(0); // tez almashtirilganda kech kelgan eski javob yangisini bosib ketmasin
  const load = async (quiet) => {
    const my = ++seq.current;
    if (!quiet) setState((st) => ({ ...st, loading: true }));
    try {
      const data = await fn();
      if (my === seq.current) setState({ data, error: null, loading: false });
    } catch (e) { if (my === seq.current) setState((st) => ({ ...st, error: e, loading: false })); }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, deps);
  return { ...state, reload: load, setData: (d) => setState((st) => ({ ...st, data: d })) };
}

/** Shikoyat: yomon AI natija yoki foydalanuvchi kontenti. target — nima haqida ('voice:5', 'video:3', 'chat') */
export function ReportButton({ target }) {
  const { t, user } = useApp();
  const [r, setR] = useState({ open: false, why: '', text: '', contact: '', busy: false, error: null, ok: false });
  const set = (k) => (v) => setR((x) => ({ ...x, [k]: v }));
  if (r.ok) return <Notice tone="green">{t('rep.thanks')}</Notice>;
  if (!r.open) return <Button small kind="ghost" title={'⚑ ' + t('rep.btn')} onPress={() => set('open')(true)} />;
  const send = async () => {
    setR((x) => ({ ...x, busy: true, error: null }));
    try { await post('/report', { target, text: [r.why && t('rep.' + r.why), r.text.trim()].filter(Boolean).join(': '), contact: r.contact }); setR((x) => ({ ...x, busy: false, ok: true })); } catch (e) { setR((x) => ({ ...x, busy: false, error: e })); }
  };
  return (
    <Card>
      <H size={16}>⚑ {t('rep.title')}</H>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {['offensive', 'fraud', 'stolen', 'other'].map((k) => <Chip key={k} title={t('rep.' + k)} active={r.why === k} onPress={() => set('why')(k)} />)}
      </View>
      <Field multiline placeholder={t('rep.ph')} value={r.text} onChangeText={set('text')} maxLength={2000} />
      {!user ? <Field placeholder={t('rep.contact')} value={r.contact} onChangeText={set('contact')} maxLength={100} /> : null}
      <ErrorBox error={r.error} />
      <Button small title={t('send')} busy={r.busy} disabled={!r.why || (r.why === 'other' && r.text.trim().length < 5)} onPress={send} />
      <Button small kind="ghost" title={t('cancel')} onPress={() => set('open')(false)} />
    </Card>
  );
}

/** Qoidalar, oferta va maxfiylik sahifalari */
export function LegalLinks() {
  const { t, c } = useApp();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 14 }}>
      {[['legal.privacy', '/maxfiylik'], ['legal.oferta', '/oferta'], ['legal.rules', '/rules']].map(([k, p]) => (
        <Text key={k} accessibilityRole="link" onPress={() => Linking.openURL(API_URL + p)} style={{ color: c.primary, fontSize: 14, textDecorationLine: 'underline', paddingVertical: 6 }}>{t(k)}</Text>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 18, padding: 16, gap: 8 },
  btn: { borderWidth: 1, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  btnSmall: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  chip: { borderWidth: 1, borderRadius: 99, paddingVertical: 6, paddingHorizontal: 12 },
  box: { width: 22, height: 22, borderWidth: 2, borderRadius: 6, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  badge: { borderRadius: 99, paddingVertical: 2, paddingHorizontal: 8, alignSelf: 'flex-start' },
  err: { borderRadius: 10, padding: 12, gap: 8 },
});

/** «Pro» — VIP tugmasi rangidagi belgi */
export function ProBadge({ size = 14 }) {
  return (
    <Text style={{ backgroundColor: '#ff7a1a', color: '#fff', fontWeight: '800', fontSize: size, paddingHorizontal: 8, borderRadius: 99, overflow: 'hidden' }}> Pro </Text>
  );
}
