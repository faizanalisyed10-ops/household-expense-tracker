import Ionicons from '@expo/vector-icons/Ionicons';
import type { SupabaseClient } from '@supabase/supabase-js';
import { uuid } from 'expo';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Keyboard, KeyboardAvoidingView, Modal, Pressable, ScrollView, StatusBar,
  StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { color, ui, uploadFeedback } from '../design';
import { uploaderName, type Household, type Member } from '../households/dashboard';
import { ReceiptPreview } from '../receipts/ReceiptPreview';
import { fillUntouched, readReceipt, type Extraction } from './extraction';
import { calculate, parsePrice, readSelection, selectAll, type Selection } from './items';
import { ItemReview } from './ItemReview';
import { reviewPurchase, suggestCategory, type Review } from './review';
import { categories, decimal, deleteExpense, linkedExpense, localDate, money, saveExpense,
  validate, type Draft, type Expense } from './ledger';

export type Entry = { expense?: Expense; receipt?: { id: string; uri: string } };
type Props = {
  db: SupabaseClient;
  home: Household;
  members: Member[];
  user: string;
  entry: Entry;
  close: (changed: boolean, date?: string) => void;
};

function initial(row?: Expense): Draft {
  return { merchant: row?.merchant ?? '', amount: row ? decimal(row.amount_minor) : '',
    date: row?.purchased_on ?? localDate(new Date()), notes: row?.notes ?? '', category: row?.category ?? '' };
}

function confirmRepeat(warning?: string) {
  return new Promise<boolean>(resolve => {
    Alert.alert(warning ? 'Already saved?' : 'Duplicate check unavailable',
      warning ? warning + ' Save this as a separate expense?' : 'Check your household expenses before adding this purchase again.', [
        { text:'Go back', style:'cancel', onPress:() => resolve(false) },
        { text:warning ? 'Save separately' : 'Save anyway', onPress:() => resolve(true) },
      ], { cancelable:true, onDismiss:() => resolve(false) });
  });
}

export function ExpenseForm({ db, home, members, user, entry, close }: Props) {
  const [request] = useState(() => uuid.v4());
  const [existing, setExisting] = useState(entry.expense);
  const [draft, setDraft] = useState(() => entry.receipt ? { ...initial(), date: '' } : initial(entry.expense));
  const touched = useRef(new Set<keyof Draft>());
  const [extraction, setExtraction] = useState<Extraction>({ state: 'reading' });
  const [attempt, setAttempt] = useState(0);
  const receiptId = entry.receipt?.id ?? entry.expense?.receipt_id ?? undefined;
  const [checking, setChecking] = useState(!!receiptId);
  const [basket, setBasket] = useState<Selection>();
  const [revision, setRevision] = useState<string>();
  const [useItems, setUseItems] = useState(false);
  const itemsTouched = useRef(false);
  const summary = basket && useItems ? calculate(basket) : undefined;
  const [checkFailed, setCheckFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [imageError, setImageError] = useState(false);
  const [saved, setSaved] = useState<Expense>();
  const [history, setHistory] = useState<{shop:string; result:Review}>();
  const shop = draft.merchant.trim();
  const reading = extraction.state === 'ready' ? extraction.draft : undefined;
  const suggestion = !existing && !draft.category && shop ? suggestCategory(
    history?.shop === shop ? history.result : undefined,
    reading?.merchant === shop ? reading.suggestedCategory : undefined) : undefined;
  const categoryChoice = draft.category || suggestion?.category || '';
  const pending = useRef(false);
  const canChange = !existing || existing.creator_id === user || home.owner_id === user;
  const editable = canChange && !busy;
  const back = () => { if (!pending.current) close(!!saved, saved?.purchased_on); };

  // A session or household change can close the form while the alert is open.
  useEffect(() => () => { pending.current = false; }, [home.id, user]);

  useEffect(() => {
    if (!shop || existing || saved || draft.category || checking) return;
    let active = true;
    const timer = setTimeout(() => {
      void reviewPurchase(db,home.id,receiptId,shop).then(result => {
        if (active && !pending.current) setHistory({shop,result});
      }).catch(() => { /* Keep the receipt suggestion and manual categories available. */ });
    },350);
    return () => { active = false; clearTimeout(timer); };
  },[db,home.id,receiptId,shop,existing,saved,draft.category,checking]);

  useEffect(() => {
    if (!receiptId) return;
    let current = true;
    linkedExpense(db, home.id, receiptId).then(async row => {
      if (!current) return;
      if (entry.expense && row?.id !== entry.expense.id) throw Error('Expense changed');
      if (!row) return;
      const stored = await readSelection(db, receiptId);
      if (!current) return;
      setExisting(row);
      setDraft(initial(row));
      if (stored) {
        setBasket(stored.selection);
        setRevision(stored.revision);
        setUseItems(true);
      }
    }).catch(() => {
      if (current) setCheckFailed(true);
    }).finally(() => { if (current) setChecking(false); });
    return () => { current = false; };
  }, [db, home.id, receiptId, entry.expense]);

  useEffect(() => {
    if (!entry.receipt || checking || checkFailed || existing || saved) return;
    let current = true;
    void readReceipt(db, entry.receipt.id, attempt > 0).then(result => {
      if (!current) return;
      setExtraction(result);
      if (result.state === 'ready' && !pending.current) {
        const edited = new Set(touched.current);
        setDraft(previous => fillUntouched(previous, result.draft, edited));
        const { items, total, tax, discount, currency } = result.draft;
        if (!itemsTouched.current && currency === 'CAD' && items?.length) {
          setBasket(selectAll(items, total ?? 0, tax ?? 0, discount ?? 0));
          setUseItems(!edited.has('amount'));
        }
      }
    });
    return () => { current = false; };
  }, [attempt, checking, checkFailed, db, entry.receipt, existing, saved]);

  async function submit(remove = false) {
    if (pending.current || !canChange || checking) return;
    if (!remove && summary?.issue) {
      setMessage(summary.issue);
      return;
    }
    const values = validate({ ...draft, category:categoryChoice, amount:summary ? decimal(summary.shared) : draft.amount });
    if (!remove && typeof values === 'string') {
      setMessage(values);
      return;
    }
    Keyboard.dismiss();
    pending.current = true;
    setBusy(true);
    setMessage('');
    try {
      if (remove && existing) {
        await deleteExpense(db, home.id, existing.id);
        close(true, existing.purchased_on);
      } else if (typeof values !== 'string') {
        if (!existing) {
          const total = useItems && basket ? basket.total : values.amount_minor;
          const review = await reviewPurchase(db,home.id,receiptId,values.merchant,values.purchased_on,total)
            .catch(() => null);
          if (!pending.current) return;
          if ((!review || review.warning) && !await confirmRepeat(review?.warning)) return;
          if (!pending.current) return;
        }
        const result = await saveExpense(db, home.id, values, request, receiptId, existing,
          useItems ? basket : undefined, revision);
        if (result) setSaved(result);
        else close(true, values.purchased_on);
        uploadFeedback();
      }
    } catch (error) {
      if (error instanceof Error && error.message === 'stale') {
        setMessage('This expense changed. Reopen it to see the latest items.');
        return;
      }
      if (error instanceof Error && error.message === 'setup') {
        setMessage('Item saving needs the new server update. You can still enter a household total manually.');
        return;
      }
      setMessage(remove ? 'Couldn’t verify deletion. Check the ledger before retrying.' :
        'Couldn’t verify the save. Retry here or check your household expenses before starting over.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function editField(key: Exclude<keyof Draft, 'category'>, value: string) {
    touched.current.add(key);
    setDraft(previous => ({ ...previous, [key]: value }));
    setMessage('');
  }

  function field(key: Exclude<keyof Draft, 'category'>, label: string, placeholder: string, max: number) {
    return (
      <View>
        <Text style={s.caption}>{label}</Text>
        <TextInput accessibilityLabel={label} value={draft[key]} onChangeText={value => editField(key, value)}
          editable={editable} style={s.input} placeholder={placeholder} placeholderTextColor={color.muted}
          keyboardType={key === 'amount' ? 'decimal-pad' : 'default'} autoCorrect={false}
          maxLength={max} multiline={key === 'notes'} />
      </View>
    );
  }

  return (
    <Modal animationType="slide" onRequestClose={back}>
      <SafeAreaProvider>
        <StatusBar barStyle="dark-content" />
        <SafeAreaView style={s.page}>
          <View style={s.header}>
            <Pressable accessibilityRole="button" accessibilityLabel="Close expense" onPress={back} disabled={busy} style={s.close}>
              <Ionicons name="close" size={26} color={color.ink} />
            </Pressable>
            <Text style={[ui.label, ui.fill]} numberOfLines={1}>{home.name}</Text>
            {!saved && summary && !summary.issue && (
              <View style={s.share} accessibilityLiveRegion="polite">
                <Text style={ui.link}>{money(summary.shared)} shared</Text>
              </View>
            )}
          </View>
          <KeyboardAvoidingView behavior="padding" style={ui.fill}>
            <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
              {checking ? <ActivityIndicator color={color.pine} /> : checkFailed ? (
                <Text style={s.error}>Couldn’t check this receipt. Check your connection and that expense tracking is set up, then reopen it.</Text>
              ) : saved ? <>
                <Ionicons name="checkmark-circle" size={58} color={color.pine} />
                <Text style={ui.heading}>In your household expenses</Text>
                <Text style={ui.title}>{money(saved.amount_minor)} CAD</Text>
                <Text style={ui.label}>{saved.merchant}</Text>
                <Text style={ui.body}>{saved.category} · {saved.purchased_on}</Text>
                {!!saved.notes && <Text style={ui.body}>{saved.notes}</Text>}
                <Pressable style={ui.action} accessibilityRole="button" onPress={back}><Text style={ui.label}>Done</Text></Pressable>
              </> : <>
                <Text accessibilityRole="header" style={ui.title}>
                  {existing ? canChange ? 'Edit expense' : 'Expense details' : entry.receipt ? 'Review expense' : 'New expense'}
                </Text>
                {!!existing && <Text style={ui.body}>Added by {uploaderName(existing.creator_id, user, members)}</Text>}
                {entry.receipt && !imageError && <View style={s.preview}>
                  <ReceiptPreview uri={entry.receipt.uri} onError={() => setImageError(true)} />
                </View>}
                {imageError && <Text style={ui.body}>Image unavailable. You can still enter the details.</Text>}
                {entry.receipt && !existing && <ReadingCard result={extraction} disabled={busy} hasItems={!!basket} retry={() => {
                  setExtraction({ state: 'reading' });
                  setAttempt(count => count + 1);
                }} />}
                {field('merchant', 'Merchant or description', 'e.g. Corner market', 120)}
                {!!receiptId && (basket || (editable && !!entry.receipt)) && (
                  <ItemReview basket={basket} active={useItems} locked={!!revision} editable={editable}
                    printedItemCount={extraction.state === 'ready' ? extraction.draft.printedItemCount : undefined}
                    defaultTotal={parsePrice(draft.amount) ?? 0}
                    defaultTax={extraction.state === 'ready' ? extraction.draft.tax ?? 0 : 0}
                    defaultDiscount={extraction.state === 'ready' ? extraction.draft.discount ?? 0 : 0}
                    change={(next, active) => {
                      itemsTouched.current = true;
                      setBasket(next);
                      setUseItems(active);
                      setMessage('');
                      if (!active && summary) {
                        touched.current.add('amount');
                        setDraft(previous => ({ ...previous, amount: summary.issue ? '' : decimal(summary.shared) }));
                      }
                    }} />
                )}
                {!summary && field('amount', 'Household total in CAD', '0.00', 16)}
                {field('date', 'Purchase date · YYYY-MM-DD', 'YYYY-MM-DD', 10)}
                <View>
                  <Text style={s.caption}>Category</Text>
                  {suggestion && <Text accessibilityLiveRegion="polite" style={s.suggestion}>
                    {suggestion.source} · {suggestion.category}
                  </Text>}
                  <View style={s.options}>
                    {categories.map(category => (
                      <Pressable key={category} disabled={!editable} accessibilityRole="radio"
                        accessibilityState={{ checked: category === categoryChoice }}
                        onPress={() => { setDraft(previous => ({ ...previous, category })); setMessage(''); }}
                        style={[s.option, categoryChoice === category && s.active]}>
                        <Text style={ui.link}>{category}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
                {field('notes', 'Notes · optional', 'Visible to this household', 500)}
                {!!message && <Text style={s.error} accessibilityLiveRegion="polite">{message}</Text>}
                {canChange && <>
                  <Text style={ui.body}>{home.name} will see the expense and shared total.{receiptId ? ' Only the uploader and owner can see the photo and item list.' : ''}</Text>
                  <Pressable accessibilityRole="button" disabled={busy} onPress={() => submit()}
                    style={({ pressed }) => [ui.action, (busy || pressed) && ui.pressed]}>
                    {busy ? <ActivityIndicator color={color.pine} /> : <Ionicons name="checkmark" size={22} color={color.ink} />}
                    <Text style={[ui.label, { flexShrink: 1 }]}>{existing ? 'Save changes' : 'Confirm expense'}{summary && !summary.issue ? ' · ' + money(summary.shared) : ''}</Text>
                  </Pressable>
                  {existing && <Pressable accessibilityRole="button" disabled={busy} style={s.remove}
                    onPress={() => Alert.alert('Delete expense?', 'This removes the expense from spending totals. Any receipt photo stays saved.', [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Delete', style: 'destructive', onPress: () => submit(true) },
                    ])}><Text style={s.error}>Delete expense</Text></Pressable>}
                </>}
              </>}
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}

const readingMessages = {
  reading: 'Reading your receipt… You can start typing now.',
  processing: 'Still reading this receipt. Check again in a moment or enter the details below.',
  failed: 'We couldn’t read this receipt. Enter the details below or try again.',
  limited: 'Reading is paused. Try again in an hour or enter the details below.',
  unavailable: 'Automatic reading is unavailable. You can still enter the details below.',
  confirmed: 'Already confirmed. Reopen this receipt to see the saved expense.',
};

function ReadingCard({ result, disabled, hasItems, retry }: {
  result: Extraction; disabled: boolean; hasItems: boolean; retry: () => void;
}) {
  const data = result.state === 'ready' ? result.draft : null;
  const amounts = [
    data?.subtotal != null && 'Subtotal ' + money(data.subtotal),
    data?.tax != null && 'Tax ' + money(data.tax),
    data?.total != null && 'Total ' + money(data.total),
  ].filter(Boolean).join('  ·  ');
  return (
    <View style={s.reading} accessibilityLiveRegion="polite">
      <View style={ui.row}>
        {result.state === 'reading' ? <ActivityIndicator color={color.pine} /> :
          <Ionicons name="sparkles-outline" size={20} color={color.pine} />}
        <Text style={[ui.label, ui.fill]}>{data ? 'Gemini draft' : 'Receipt details'}</Text>
      </View>
      {result.state === 'ready' ? <>
        <Text style={ui.body}>Check the details and category before confirming.</Text>
        {data?.rechecked === 'corrected' && <Text style={ui.link}>Rechecked the items against the photo. Please verify the changes.</Text>}
        {data?.rechecked === 'review' && <Text style={s.error}>A second reading couldn’t resolve the difference. Check the original below.</Text>}
        {!data?.date && <Text style={s.error}>Check the purchase date on the receipt.</Text>}
        {!data?.merchant && <Text style={s.error}>Enter the merchant or description.</Text>}
        {!!amounts && <Text style={ui.link}>{amounts} CAD</Text>}
        {data?.incompleteItems && <Text style={s.error}>Some lines were unreadable. Check the quantities and add any missing items.</Text>}
        {data?.currency !== 'CAD' && <Text style={s.error}>
          {data?.currency ? 'Detected ' + data.currency + '.' : 'Currency unclear.'} Enter the CAD total yourself.
        </Text>}
        {!hasItems && data?.currency === 'CAD' && !data.items?.length && <>
          <Text style={ui.body}>No items found. Read the photo again or add items by hand.</Text>
          <Pressable accessibilityRole="button" disabled={disabled} onPress={retry} style={s.retry}>
            <Text style={ui.link}>Read items with Gemini</Text>
          </Pressable>
        </>}
        {data?.mismatch && <Text style={s.error}>Subtotal plus tax differs from the total. Check for tips or discounts.</Text>}
        {data?.currency === 'CAD' && !data.total && <Text style={s.error}>Check the full receipt total.</Text>}
      </> : <Text style={ui.body}>{result.state === 'failed'
        ? result.message ?? readingMessages.failed : readingMessages[result.state]}</Text>}
      {['processing','failed','unavailable'].includes(result.state) &&
        <Pressable accessibilityRole="button" disabled={disabled} onPress={retry} style={s.retry}>
          <Text style={ui.link}>{result.state === 'processing' ? 'Check again' : 'Try again with Gemini'}</Text>
        </Pressable>}
    </View>
  );
}

const s = StyleSheet.create({
  suggestion: { ...ui.link, marginBottom:10 },
  reading: { backgroundColor: color.soft, borderRadius: 18, padding: 16, gap: 8 },
  retry: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  page: { flex: 1, backgroundColor: color.paper },
  share: { backgroundColor: color.lime, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 7 },
  header: { ...ui.row, paddingHorizontal: 12, marginVertical: 4 },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 22, paddingBottom: 40, gap: 17, width: '100%', maxWidth: 560, alignSelf: 'center' },
  caption: { ...ui.label, fontSize: 15, marginBottom: 7 },
  input: { color: color.ink, backgroundColor: 'white', borderColor: color.line, borderWidth: 1, borderRadius: 14,
    fontSize: 17, padding: 14, minHeight: 52 },
  preview: { height: 214, backgroundColor: color.forest, borderRadius: 22, overflow: 'hidden' },
  options: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  option: { backgroundColor: color.soft, paddingHorizontal: 13, borderRadius: 16, minHeight: 46, justifyContent: 'center' },
  active: { backgroundColor: color.lime },
  error: { ...ui.body, color: '#923B24' },
  remove: { minHeight: 48, justifyContent: 'center', alignItems: 'center' },
});
