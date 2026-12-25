// AI yordamchi bilan suhbat
import { useRef, useState } from 'react';
import { FlatList, View } from 'react-native';
import { useApp } from '../../src/app-context';
import { post } from '../../src/api';
import { Button, Field, KeyboardSafe, ReportButton, T } from '../../src/ui';

export default function Chat() {
  const { t, c } = useApp();
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const listRef = useRef(null);

  const send = async () => {
    const message = text.trim();
    if (!message || busy) return;
    const history = msgs.filter((m) => !m.error).map((m) => ({ role: m.role, text: m.text }));
    setMsgs((m) => [...m, { role: 'user', text: message }]);
    setText(''); setBusy(true);
    try {
      const r = await post('/assistant', { message, history });
      setMsgs((m) => [...m, { role: 'assistant', text: r.reply }, ...(r.admin ? [{ role: 'assistant', text: t('chat.admin'), note: true }] : [])]);
    } catch (e) {
      setMsgs((m) => [...m, { role: 'assistant', text: String(e.message), error: true }]);
    }
    setBusy(false);
    setTimeout(() => listRef.current && listRef.current.scrollToEnd({ animated: true }), 100);
  };

  return (
    <KeyboardSafe style={{ backgroundColor: c.bg }}>
      <FlatList
        ref={listRef}
        data={[{ role: 'assistant', text: t('chat.hello') }, ...msgs]}
        keyExtractor={(m, i) => String(i)}
        contentContainerStyle={{ padding: 16, gap: 10 }}
        renderItem={({ item: m }) => (
          <View style={{
            alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '85%', padding: 12, borderRadius: 14,
            backgroundColor: m.role === 'user' ? c.btn : m.error ? c.redSoft : c.card, borderWidth: m.role === 'user' ? 0 : 1, borderColor: c.line,
          }}>
            <T style={{ color: m.role === 'user' ? c.onPrimary : m.error ? c.red : c.text, fontStyle: m.note ? 'italic' : 'normal' }}>{m.text}</T>
          </View>
        )}
        ListFooterComponent={busy ? <T muted>…</T> : msgs.some((m) => m.role === 'assistant' && !m.error) ? <ReportButton target="chat" /> : null}
      />
      <View style={{ flexDirection: 'row', gap: 8, padding: 10, borderTopWidth: 1, borderTopColor: c.line, backgroundColor: c.card }}>
        <View style={{ flex: 1 }}><Field placeholder={t('chat.ph')} value={text} onChangeText={setText} onSubmitEditing={send} returnKeyType="send" maxLength={1000} onFocus={() => setTimeout(() => listRef.current && listRef.current.scrollToEnd({ animated: true }), 300)} /></View>
        <Button title="➤" onPress={send} busy={busy} disabled={!text.trim()} style={{ paddingHorizontal: 18 }} />
      </View>
    </KeyboardSafe>
  );
}
