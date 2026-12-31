import Ionicons from '@expo/vector-icons/Ionicons';
import * as SecureStore from 'expo-secure-store';
import { Artwork, color, ui } from '../design';
import { ExpenseForm, type Entry } from '../expenses/ExpenseForm';
import { HomeDashboard } from './HomeDashboard';
import { HouseholdHeader, TabBar } from './Navigation';
import { activeHousehold, type DashboardMonths, type Household, type Member, type Tab } from './dashboard';
import type { Receipt } from '../receipts/receiptStorage';
import { BackHeader } from '../BackHeader';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, BackHandler, KeyboardAvoidingView, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { ReceiptCaptureScreen } from '../receipts/ReceiptCaptureScreen';
import { ReceiptHistory } from '../receipts/ReceiptHistory';

type Props = { db: SupabaseClient; user: string; account: React.ReactNode; recover: boolean };

function Button({ label, onPress, secondary = false, disabled = false }: {
  label: string; onPress: () => void; secondary?: boolean; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={({ pressed }) => [s.button, secondary && s.secondary, (pressed || disabled) && s.dim]}>
    <Text style={[s.label, secondary && s.green]}>{label}</Text>
  </Pressable>;
}

export function HouseholdScreen({ db, user, account, recover }: Props) {
  const [homes, setHomes] = useState<Household[]>([]);
  const [selected, setSelected] = useState<string>();
  const [members, setMembers] = useState<Member[]>([]);
  const [expiry, setExpiry] = useState<string>();
  const [invite, setInvite] = useState('');
  const [tab, setTab] = useState<Tab>('home');
  const [panel, setPanel] = useState<'list' | 'create' | 'join'>();
  const [entryForm, setEntryForm] = useState<Entry>();
  const [ledgerRevision, setLedgerRevision] = useState(0);
  const [months, setMonths] = useState<DashboardMonths>({});
  const [receipt, setReceipt] = useState<Receipt>();
  const [hasDraft, setHasDraft] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState(false);
  const preference = 'household.' + user;
  const [entry, setEntry] = useState('');
  const [nickname, setNickname] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(true);
  const [offline, setOffline] = useState(false);
  const revision = useRef(0);
  const [firstScan, setFirstScan] = useState(recover);
  const home = homes.find(item => item.id === selected);
  const owner = home?.owner_id === user;

  const refresh = useCallback(async (id?: string, newCode = '') => {
    const ticket = ++revision.current;
    setBusy(true);
    setMessage('');
    try {
      const { data, error } = await db.from('households').select('id,name,currency,owner_id').order('name');
      if (error) throw error;
      const list: Household[] = data;
      const preferred = id ?? await SecureStore.getItemAsync(preference).catch(() => null);
      const active = activeHousehold(list, preferred);
      let roster: Member[] = [];
      let expires: string | undefined;
      if (active) {
        const result = await db.from('household_members').select('user_id,nickname')
          .eq('household_id', active.id).order('nickname');
        if (result.error || !result.data.some(member => member.user_id === user)) throw new Error();
        roster = result.data;
        if (active.owner_id === user) {
          const status = await db.from('household_invitations').select('expires_at')
            .eq('household_id', active.id).maybeSingle();
          if (status.error) throw status.error;
          expires = status.data?.expires_at;
        }
      }
      if (revision.current !== ticket) return;
      setOffline(false);
      setHomes(list);
      setSelected(active?.id);
      setMembers(roster);
      setExpiry(expires);
      setInvite(expires ? newCode : '');
      if (active) {
        void SecureStore.setItemAsync(preference, active.id).catch(() => {});
      } else {
        if (preferred) void SecureStore.deleteItemAsync(preference).catch(() => {});
        setMonths({});
        setEntryForm(undefined);
        setTab('home');
        setReceipt(undefined);
        setHasDraft(false);
        setUploading(false);
        setPanel(undefined);
      }
      if (id && !active) {
        setMessage('This household is no longer available.');
      }
    } catch {
      if (revision.current !== ticket) return;
      setOffline(true);
      setMonths({});
      setEntryForm(undefined);
      setSelected(undefined);
      setHomes([]);
      setMembers([]);
      setInvite('');
      setMessage('We couldn’t load your households. Check your connection and try again.');
      setTab('home');
      setReceipt(undefined);
      setHasDraft(false);
      setUploading(false);
      setPanel(undefined);
    } finally {
      if (ticket === revision.current) setBusy(false);
    }
  }, [db, user, preference]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => void refresh());
    return () => {
      cancelAnimationFrame(frame);
      revision.current += 1;
    };
  }, [refresh]);

  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active' && !busy && !panel && !preview) void refresh(selected);
    });
    return () => listener.remove();
  }, [busy, panel, preview, selected, refresh]);

  function openPanel(next?: typeof panel) {
    setPanel(next);
    setEntry('');
    setNickname('');
    setMessage('');
    setInvite('');
  }

  function go(next: Tab, row?: Receipt) {
    if (uploading || (busy && next !== 'home') || (next === tab && row === receipt)) return;
    setInvite('');
    setMessage('');
    setReceipt(row);
    setTab(next);
    if (next === 'members' && selected) void refresh(selected);
  }

  useEffect(() => {
    if (preview) {
      const listener = BackHandler.addEventListener('hardwareBackPress', () => {
        setPreview(false);
        return true;
      });
      return () => listener.remove();
    }
    if (!home || tab === 'home' || panel) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!uploading && (!busy || tab === 'scan')) {
        if (receipt) setReceipt(undefined);
        else {
          setMessage('');
          setInvite('');
          setTab('home');
        }
      }
      return true;
    });
    return () => listener.remove();
  }, [tab, home, receipt, uploading, busy, panel, preview]);

  function switchHousehold(id?: string) {
    openPanel();
    setTab('home');
    setReceipt(undefined);
    setHasDraft(false);
    setMonths({});
    setFirstScan(false);
    setEntryForm(undefined);
    setSelected(undefined);
    setMembers([]);
    setExpiry(undefined);
    void refresh(id);
  }

  async function change(action: 'issue_invite' | 'revoke_invite' | 'join_household' |
    'create_household' | 'remove_household_member', params: Record<string, string>) {
    if (busy) return;
    const ticket = ++revision.current;
    setBusy(true);
    setMessage('');
    try {
      const { data, error } = await db.rpc(action, params);
      if (revision.current !== ticket) return;
      if (error) throw error;
      const leaving = params.target === user;
      if (leaving || action === 'create_household' || action === 'join_household') {
        if (leaving) await SecureStore.deleteItemAsync(preference).catch(() => {});
        switchHousehold(leaving ? undefined : data);
      } else {
        await refresh(selected, action === 'issue_invite' ? data : '');
      }
    } catch {
      if (ticket !== revision.current) return;
      if (selected && !panel) await refresh(selected);
      setMessage(action === 'join_household'
        ? 'Could not join. Check your connection, membership and invitation code.'
        : 'Could not confirm this change. Refresh your households before retrying.');
      setBusy(false);
    }
  }

  function remove(member: Member) {
    if (!home) return;
    const self = member.user_id === user;
    Alert.alert(self ? 'Leave ' + home.name + '?' : 'Remove ' + member.nickname + '?',
      'This ends access to the household. A new invitation is needed to rejoin.', [
        { text: 'Cancel', style: 'cancel' },
        { text: self ? 'Leave' : 'Remove', style: 'destructive',
          onPress: () => change('remove_household_member', { h: home.id, target: member.user_id }) },
      ]);
  }

  const creating = panel === 'create';
  const editing = creating || panel === 'join';
  const valid = !!nickname.trim() && (creating ? !!entry.trim() : /^[a-f0-9]{32}$/i.test(entry.trim()));
  const closePanel = () => { if (!busy) openPanel(editing && home ? 'list' : undefined); };
  const feedback = message ? <Text accessibilityLiveRegion="polite" style={s.error}>{message}</Text> : null;

  function householdPicker() {
    return (
      <KeyboardAvoidingView behavior="padding" style={s.page}>
        <SafeAreaView style={s.page}>
          {(home || editing) && <BackHeader title={editing ? 'Households' : 'Account'} onBack={closePanel} />}
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}
            refreshControl={!editing ? <RefreshControl refreshing={busy} onRefresh={() => refresh(selected)} /> : undefined}>
            {feedback}
            {editing ? <>
              <Text style={s.title}>{creating ? 'New household' : 'Join a household'}</Text>
              <Text style={s.text}>{creating ? 'Household name' : 'Invitation code'}</Text>
              <TextInput style={s.input} placeholder={creating ? 'e.g. Our home' : 'Paste your code here'} placeholderTextColor="#61756D" value={entry} onChangeText={setEntry} autoCorrect={false}
                accessibilityLabel={creating ? 'Household name' : 'Invitation code'}
                autoCapitalize={creating ? 'words' : 'none'} maxLength={creating ? 60 : 64} />
              <Text style={s.text}>What should we call you?</Text>
              <TextInput style={s.input} placeholder="Your name" placeholderTextColor="#61756D" value={nickname} onChangeText={setNickname} maxLength={32}
                accessibilityLabel="Your name" autoCapitalize="words" />
              <Button disabled={!valid || busy} label={creating ? 'Create household' : 'Join household'}
                onPress={() => change(creating ? 'create_household' : 'join_household', {
                  [creating ? 'home_name' : 'code']: entry.trim(), display_name: nickname.trim(),
                })} />
              {creating && <Text style={s.small}>Spending will be shown in Canadian dollars.</Text>}
            </> : <>
              {!homes.length && !offline && <View style={s.welcome}><Artwork name="house" size={128} /></View>}
              <Text style={s.title}>{homes.length ? 'Your households' : 'Welcome'}</Text>
              {!homes.length && !offline &&
                <Text style={s.text}>Create a household or join one to start saving receipts.</Text>}
              {!!homes.length && <View style={s.group}>
                {homes.map(item => (
                  <Pressable key={item.id} accessibilityRole="button" disabled={busy}
                    style={({ pressed }) => [s.item, pressed && s.dim]}
                    onPress={() => item.id === selected ? openPanel() : switchHousehold(item.id)}>
                    <Artwork name="house" size={44} />
                    <View style={s.details}>
                      <Text style={s.heading}>{item.name}</Text>
                      <Text style={s.small}>{item.owner_id === user ? 'Owner' : 'Member'}</Text>
                    </View>
                    <Ionicons name={item.id === selected ? 'checkmark-circle' : 'chevron-forward'} size={22} color="#087359" />
                  </Pressable>
                ))}
              </View>}
              {offline ? <Button label="Try again" disabled={busy} onPress={() => refresh()} /> :
                <>
                  <Button label="Create household" disabled={busy} onPress={() => openPanel('create')} />
                  <Button secondary label="Join with code" disabled={busy} onPress={() => openPanel('join')} />
                </>}
              <Pressable accessibilityRole="button" style={s.choice} disabled={busy}
                onPress={() => { openPanel(); setPreview(true); }}>
                <Text style={s.action}>Scan without uploading</Text>
              </Pressable>
              <View style={s.footer}>{account}</View>
            </>}
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    );
  }

  const localPreview = preview && (
    <ReceiptCaptureScreen recover={false} title="Preview only" onBack={() => setPreview(false)} />
  );
  if (!home && localPreview) return localPreview;
  if (!home && busy && !editing) return <ActivityIndicator style={s.page} color="#087359" />;
  if (!home) return householdPicker();

  const me = members.find(item => item.user_id === user);
  const showReceipts = (row?: Receipt) => go('history', row);
  const scan = () => go('scan');
  const scanning = tab === 'scan';
  const review = (id: string, uri: string) => setEntryForm({ receipt: { id, uri } });
  function closeExpense(changed: boolean, date?: string) {
    setEntryForm(undefined);
    if (!changed) return;
    if (date) setMonths(previous => ({ ...previous, home: date }));
    setLedgerRevision(previous => previous + 1);
    setReceipt(undefined);
    setTab('home');
  }

  return (
    <SafeAreaView key={home.id} edges={scanning ? [] : ['top', 'left', 'right']} style={s.page}>
      {!scanning && <HouseholdHeader name={home.name} nickname={me?.nickname ?? home.name}
        disabled={busy || uploading} onPress={() => openPanel('list')} />}
      <View style={s.page}>
        {(tab === 'scan' || hasDraft) && (
          <View style={tab === 'scan' ? s.page : s.hidden}>
            <ReceiptCaptureScreen recover={firstScan} onUploading={setUploading} onDraftChange={setHasDraft}
              visible={scanning} onBack={() => go('home')}
              destination={{ db, id: home.id, name: home.name, openHistory: () => showReceipts(), review }} />
          </View>
        )}
        {tab === 'history' && (
          <ReceiptHistory key={receipt?.id ?? 'list'} db={db} household={home.id} user={user} selected={receipt} members={members}
            onSelect={setReceipt} onScan={scan} review={review} />
        )}
        {!scanning && tab !== 'history' && (
          <ScrollView key={tab} contentContainerStyle={s.content}
            refreshControl={<RefreshControl refreshing={busy} onRefresh={() => refresh(home.id)} />}>
            {feedback}
            <Animated.View entering={FadeInDown.duration(190)} style={s.stack}>
              {tab !== 'members' ? (
                <HomeDashboard key={ledgerRevision} insights={tab === 'insights'} db={db} user={user} household={home.id} members={members}
                  selectedDate={tab === 'insights' ? months.insights : months.home}
                  chooseMonth={date => setMonths(previous => ({ ...previous, [tab === 'insights' ? 'insights' : 'home']: date }))}
                  openExpense={setEntryForm}
                  showMembers={() => go('members')} showReceipts={showReceipts} scan={scan} />
              ) : <>
                <Text accessibilityRole="header" style={s.title}>Members</Text>
                <View style={s.group}>
                  {members.map((member, index) => {
                    const me = member.user_id === user;
                    const duplicate = members.some(other => other !== member && other.nickname === member.nickname);
                    return <View key={member.user_id} style={s.item}>
                      <View style={[s.avatar, { backgroundColor: [color.lilac, '#D5EDC5', '#FFE0AD'][index % 3] }]}><Text style={s.initial}>{Array.from(member.nickname)[0]?.toUpperCase()}</Text></View>
                      <View style={s.details}>
                        <Text style={s.heading}>{member.nickname}{me && ' (you)'}</Text>
                        <Text style={s.small}>{member.user_id === home.owner_id ? 'Owner' : 'Member'}
                          {duplicate && ' · ' + member.user_id.slice(0, 6)}</Text>
                      </View>
                      {member.user_id !== home.owner_id && (owner || me) &&
                        <Pressable accessibilityRole="button" accessibilityLabel={me ? 'Leave household' : 'Remove ' + member.nickname}
                          disabled={busy} style={s.remove} onPress={() => remove(member)}>
                          <Text style={s.error}>{me ? 'Leave' : 'Remove'}</Text>
                        </Pressable>}
                    </View>;
                  })}
                </View>
                {owner && <>
                  <Text style={s.section}>Invite someone</Text>
                  <Text style={s.text}>Each code works once and expires after 24 hours.</Text>
                  {!!invite && <View>
                    <Text style={s.text}>Long press to copy before leaving this screen.</Text>
                    <Text selectable style={s.code}>{invite}</Text>
                  </View>}
                  {!!expiry && <Text style={s.small}>Expires {new Date(expiry).toLocaleString()}</Text>}
                  <Button disabled={busy} label={expiry ? 'Replace current code' : 'Get invite code'} onPress={() => change('issue_invite', { h: home.id })} />
                  {!!expiry && <Button disabled={busy} secondary label="Cancel invite" onPress={() => change('revoke_invite', { h: home.id })} />}
                </>}
              </>}
            </Animated.View>
          </ScrollView>
        )}
      </View>
      {!scanning && <TabBar current={tab} onChange={go} disabled={busy || uploading} />}
      {entryForm && <ExpenseForm entry={entryForm} home={home} user={user} members={members} db={db} close={closeExpense} />}
      <Modal visible={!!panel || preview} animationType="slide" onRequestClose={preview ? () => setPreview(false) : closePanel}>
        {localPreview || (panel && householdPicker())}
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  hidden: { display: 'none' },
  welcome: { alignItems: 'center', marginTop: 26 },
  section: { ...ui.heading, marginTop: 15 },
  group: { marginBottom: 4 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 15, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#DFE8E2' },
  details: { flex: 1 },
  small: { fontSize: 14, color: '#50665D', marginTop: 3 },
  avatar: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: '#DDF4E6' },
  initial: ui.label,
  choice: { minHeight: 50, justifyContent: 'center' },
  action: { color: '#08644F', fontWeight: '700', fontSize: 15, textAlign: 'center' },
  remove: { minHeight: 48, justifyContent: 'center' },
  footer: { marginTop: 14, paddingTop: 8, borderTopWidth: 1, borderColor: '#DFE8E2' },
  page: { flex: 1, backgroundColor: color.paper },
  content: { padding: 22, paddingTop: 12, gap: 14, width: '100%', maxWidth: 560, alignSelf: 'center' },
  stack: { gap: 14 },
  title: ui.title,
  heading: ui.label,
  text: ui.body,
  error: { fontSize: 16, color: '#9E3227' },
  input: { borderWidth: 1, borderColor: '#81948B', backgroundColor: 'white', color: '#123F37', padding: 14, borderRadius: 14, fontSize: 17 },
  code: { fontFamily: 'monospace', color: '#123F37', backgroundColor: '#DDF4E6', padding: 14, fontSize: 16 },
  button: ui.action,
  label: ui.label,
  secondary: { backgroundColor: color.soft },
  green: { color: '#08644F' },
  dim: { opacity: 0.55 },
});
