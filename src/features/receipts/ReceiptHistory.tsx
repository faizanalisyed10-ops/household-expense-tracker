import Ionicons from '@expo/vector-icons/Ionicons';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn, ReduceMotion } from 'react-native-reanimated';
import { Artwork, color, ui } from '../design';
import type { Member } from '../households/dashboard';
import { filters, type Filter } from './receiptList';
import { ReceiptPreview } from './ReceiptPreview';
import { ReceiptRows } from './ReceiptRows';
import { deleteReceipt, downloadReceipt, history, type Receipt } from './receiptStorage';

type Props = {
  db: SupabaseClient;
  household: string;
  user: string;
  members: Member[];
  selected?: Receipt;
  onSelect: (row?: Receipt) => void;
  onScan: () => void;
  review: (id: string, uri: string) => void;
};

export function ReceiptHistory({ db, household, user, members, selected, onSelect, onScan, review }: Props) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('All');
  const [items, setItems] = useState<Receipt[]>([]);
  const [photo, setPhoto] = useState<string>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const mounted = useRef(false);
  const refresh = () => setReload(previous => previous + 1);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    let current = true;
    async function load() {
      setBusy(true);
      setError('');
      setPhoto(undefined);
      setItems([]);
      try {
        if (selected) {
          const uri = await downloadReceipt(db, selected);
          if (current) setPhoto(uri);
        } else {
          const rows = await history(db, household);
          if (current) setItems(rows);
        }
      } catch {
        if (current) setError('Couldn’t load receipts. Check your connection and try again.');
      } finally {
        if (current) setBusy(false);
      }
    }
    const frame = requestAnimationFrame(() => void load());
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') refresh();
    });
    return () => {
      current = false;
      cancelAnimationFrame(frame);
      subscription.remove();
    };
  }, [db, household, selected, reload]);

  function remove(row: Receipt) {
    Alert.alert('Delete receipt?', 'This permanently removes the uploaded photo. Any confirmed expense stays in the ledger.', [
      { text: 'Keep', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        setBusy(true);
        try {
          await deleteReceipt(db, row);
          if (mounted.current) onSelect();
        } catch {
          setError('Could not confirm deletion. Check your receipts before retrying.');
          setBusy(false);
        }
      } },
    ]);
  }

  return (
    <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      refreshControl={!selected ? <RefreshControl refreshing={busy} onRefresh={refresh} /> : undefined}>
      {selected ? (
        <Pressable style={s.back} accessibilityRole="button" onPress={() => onSelect()}>
          <Ionicons name="arrow-back" size={22} color={color.pine} />
          <Text style={s.link}>All receipts</Text>
        </Pressable>
      ) : (
        <Animated.View entering={FadeIn.duration(220).reduceMotion(ReduceMotion.System)} style={s.toolbar}>
          <View style={ui.row}>
            <Text accessibilityRole="header" style={[ui.title, ui.fill]}>Receipts</Text>
            <Artwork name="folder" size={81} />
          </View>
          <View style={s.search}>
            <Ionicons name="search" color={color.muted} size={20} />
            <TextInput style={s.input} value={query} onChangeText={setQuery} autoCorrect={false}
              placeholder="Search by name or date" placeholderTextColor={color.muted}
              returnKeyType="search" accessibilityLabel="Search by member name or date" />
            {query.length > 0 && <Pressable accessibilityRole="button" accessibilityLabel="Clear search"
              style={s.clear} onPress={() => setQuery('')}>
              <Ionicons name="close-circle" color={color.muted} size={20} />
            </Pressable>}
          </View>
          <View style={ui.row}>
            {filters.map(item => (
              <Pressable key={item} accessibilityRole="button" accessibilityState={{ selected: item === filter }}
                onPress={() => setFilter(item)} style={[s.filter, item === filter && s.selected]}>
                <Text style={[ui.link, item === filter && s.active]}>{item}</Text>
              </Pressable>
            ))}
          </View>
        </Animated.View>
      )}
      {!!error && <Pressable accessibilityRole="button" onPress={refresh} style={s.retry}>
        <Text accessibilityLiveRegion="polite" style={s.error}>{error}</Text>
        <Text style={s.link}>Try again</Text>
      </Pressable>}
      {selected ? <>
        <Text style={s.date}>{new Date(selected.created_at).toLocaleString()}</Text>
        {busy && <ActivityIndicator color="#087359" />}
        {photo && <View style={s.frame}>
          <ReceiptPreview uri={photo} onError={() => setError('This image could not be displayed.')} />
        </View>}
        {photo && !busy && <Text style={ui.body}>Review sends unread receipts to Google Gemini. Only use photos without personal or sensitive details.</Text>}
        {photo && !busy && <Pressable accessibilityRole="button" style={ui.action} onPress={() => review(selected.id, photo)}>
          <Ionicons name="receipt-outline" size={22} color={color.ink} />
          <Text style={ui.label}>Review expense</Text>
        </Pressable>}
        {!busy && <Pressable accessibilityRole="button" style={s.remove} onPress={() => remove(selected)}>
          <Ionicons name="trash-outline" size={19} color="#923B24" />
          <Text style={s.error}>Delete receipt</Text>
        </Pressable>}
      </> : !busy && !error && (items.length
        ? <ReceiptRows rows={items} user={user} members={members} onOpen={onSelect} filter={filter} query={query} />
        : <View style={s.empty}>
            <Artwork name="receipt" size={82} />
            <Text style={s.date}>No receipts yet</Text>
            <Pressable accessibilityRole="button" onPress={onScan} style={ui.action}>
              <Text style={s.link}>Scan your first receipt</Text>
            </Pressable>
          </View>)}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  toolbar: { gap: 12 },
  search: { ...ui.row, paddingLeft: 13, borderRadius: 15, backgroundColor: color.soft },
  input: { flex: 1, color: color.ink, minHeight: 50, fontSize: 16 },
  clear: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  filter: { flex: 1, minHeight: 48, borderRadius: 13, backgroundColor: color.soft,
    alignItems: 'center', justifyContent: 'center' },
  selected: { backgroundColor: color.pine },
  active: { color: 'white' },
  content: { padding: 22, paddingTop: 0, gap: 16, width: '100%', maxWidth: 560, alignSelf: 'center' },
  frame: { height: 380, borderRadius: 22, backgroundColor: color.forest, overflow: 'hidden' },
  empty: { padding: 28, alignItems: 'center', gap: 12, backgroundColor: 'white', borderRadius: 22 },
  date: ui.label,
  back: { flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 8 },
  link: ui.link,
  remove: { minHeight: 48, gap: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  error: { color: '#923B24', fontSize: 16 },
  retry: { gap: 10, paddingVertical: 10 },
});
