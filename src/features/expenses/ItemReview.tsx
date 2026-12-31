import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { color, ui } from '../design';
import { calculate, lineWarnings, maxItems, parsePrice, portion, selectAll, type Selection } from './items';
import { decimal, money } from './ledger';

type Props = {
  basket?: Selection;
  printedItemCount?: number;
  defaultTotal: number;
  defaultTax: number;
  defaultDiscount: number;
  active: boolean;
  locked: boolean;
  editable: boolean;
  change: (basket: Selection, active: boolean) => void;
};

type Editor = 'totals' | number;

export function ItemReview({ basket, printedItemCount, defaultTotal, defaultTax, defaultDiscount, active, locked, editable, change }: Props) {
  const [editing, setEditing] = useState<Editor>();
  const [expanded, setExpanded] = useState(true);
  const current = basket ?? selectAll([], defaultTotal, defaultTax, defaultDiscount);
  const { items } = current;
  const summary = calculate(current, printedItemCount);
  const warnings = lineWarnings(current, printedItemCount);
  function setIncluded(index: number, included: number) {
    change({ ...current, items: items.map((line,i) => i === index ? { ...line, included } : line) }, true);
  }

  return <>
    {!active ? (
      <Pressable disabled={!editable} style={s.switch} accessibilityRole="button" onPress={() => {
        if (basket) change(basket,true);
        else setEditing(0);
      }}>
        <Ionicons name="list-outline" color={color.pine} size={21} />
        <Text style={ui.link}>{basket ? 'Choose items to share' : 'Add items by hand'}</Text>
      </Pressable>
    ) : <View style={s.card}>
      <Pressable style={s.header} accessibilityRole="button" accessibilityState={{ expanded }}
        onPress={() => setExpanded(value => !value)}>
        <View style={ui.fill}>
          <Text style={s.heading}>Household items</Text>
          <Text style={s.count}>{summary.sharedCount} of {summary.count} included</Text>
        </View>
        <Text style={s.heading}>{summary.issue ? 'Check' : money(summary.shared)}</Text>
        <Ionicons size={20} name={expanded ? 'chevron-up' : 'chevron-down'} color="white" />
      </Pressable>
      {summary.countMismatch && <View style={s.warning}>
        <Ionicons name="alert-circle-outline" color="#923B24" size={21} />
        <Text accessibilityLiveRegion="polite" style={[s.error, ui.fill]}>
          Receipt count {printedItemCount} · Listed {summary.count}{'\n'}
          Check for missed or repeated items. Tap the pencil to correct a quantity.
        </Text>
      </View>}
      {current.total > 0 && summary.full !== current.total && <View style={s.warning}>
        <Text accessibilityLiveRegion="polite" style={[s.error, ui.fill]}>
          Items after tax and discounts are {money(Math.abs(summary.full-current.total))} {summary.full > current.total ? 'over' : 'under'} the receipt total.
        </Text>
      </View>}
      {expanded && <View style={s.inside}>
        {editable && <Text style={ui.body}>Uncheck personal items. Use − or + to share part of a quantity.</Text>}
        {items.map((line, i) => {
          const checked = line.included > 0;
          const partial = checked && line.included < line.quantity;
          return <View key={i} style={s.line}>
            <View style={ui.row}>
              <Pressable accessibilityRole="checkbox" disabled={!editable} style={[ui.row, ui.fill, s.hit]}
                accessibilityState={{ checked: !checked ? false : line.included === line.quantity ? true : 'mixed' }}
                accessibilityLabel={line.name + ', ' + line.included + ' of ' + line.quantity + ' included'}
                onPress={() => setIncluded(i, checked ? 0 : line.quantity)}>
                <Ionicons size={25} color={checked ? color.pine : color.muted}
                  name={!checked ? 'square-outline' : line.included === line.quantity ? 'checkbox' : 'remove-circle'} />
                <View style={ui.fill}>
                  <Text style={[s.name, !checked && s.off]}>{line.name}</Text>
                  {!!warnings[i] && <Text style={s.error}>{warnings[i]}</Text>}
                  <Text style={s.small}>{line.amount % line.quantity === 0
                    ? line.quantity + ' × ' + money(line.amount / line.quantity) : line.quantity + ' units'}{line.tax === 0 ? ' · Tax exempt' : ''}</Text>
                </View>
                <View style={s.prices}>
                  <Text style={[ui.link, !checked && s.off]}>
                    {money(partial ? portion(line.amount, line.included, line.quantity) : line.amount)}
                  </Text>
                  {partial && <Text style={s.small}>of {money(line.amount)}</Text>}
                </View>
              </Pressable>
              {editable && <Pressable style={s.icon} accessibilityRole="button" accessibilityLabel={'Edit ' + line.name}
                onPress={() => setEditing(i)}><Ionicons name="pencil-outline" color={color.pine} size={18} /></Pressable>}
            </View>
            {line.quantity > 1 && <View style={s.stepper}>
              {editable && <Pressable accessibilityRole="button" accessibilityLabel={'Include one less ' + line.name}
                disabled={!checked} style={s.icon} onPress={() => setIncluded(i,line.included - 1)}>
                <Ionicons name="remove" size={20} color={checked ? color.pine : color.line} />
              </Pressable>}
              <Text style={s.name}>{line.included} of {line.quantity} shared</Text>
              {editable && <Pressable accessibilityRole="button" accessibilityLabel={'Include one more ' + line.name}
                disabled={line.included === line.quantity} style={s.icon} onPress={() => setIncluded(i,line.included + 1)}>
                <Ionicons name="add" size={20} color={line.included === line.quantity ? color.line : color.pine} />
              </Pressable>}
            </View>}
          </View>;
        })}
        {editable && items.length < maxItems && <Pressable style={s.hit} accessibilityRole="button"
          onPress={() => setEditing(items.length)}><Text style={ui.link}>+ Add missed item</Text></Pressable>}
        <View style={s.breakdown}>
          <Row label="Full receipt" value={current.total} />
          <Row label="All items before tax" value={summary.gross} />
          {summary.sharedCount !== summary.count &&
            <Row label="Excluded items" value={summary.gross - summary.included} subtract />}
          {!!current.discount && <Row label="Shared discount" value={summary.sharedDiscount} subtract />}
          <Row label="Shared tax" value={summary.sharedTax} />
          {!summary.issue && <Row label="Household total" value={summary.shared} strong />}
        </View>
        {!!summary.issue && <Text style={s.error}>{summary.issue}{summary.full >= 0 && summary.full !== current.total
          ? ' Calculated total ' + money(summary.full) + '.' : ''}</Text>}
        {current.tax > 0 && items.some(item => item.tax === null) &&
          <Text style={s.small}>Unassigned tax is split by item value. Edit exempt items and set their tax to zero.</Text>}
        {editable && <Pressable style={s.hit} accessibilityRole="button" onPress={() => setEditing('totals')}>
          <Text style={ui.link}>Edit total, tax & discount</Text>
        </Pressable>}
        {editable && !locked && <Pressable style={s.hit} accessibilityRole="button" onPress={() => change(current,false)}>
          <Text style={ui.body}>Enter a total without saving items</Text>
        </Pressable>}
      </View>}
    </View>}
    {editing !== undefined && <EditSheet basket={current} index={editing} close={() => setEditing(undefined)}
      save={next => { change(next,true); setEditing(undefined); }} />}
  </>;
}

function Row({ label, value, subtract, strong }: { label: string; value: number; subtract?: boolean; strong?: boolean }) {
  return <View style={ui.row}>
    <Text style={[strong ? ui.label : ui.body, ui.fill]}>{label}</Text>
    <Text style={strong ? ui.label : ui.link}>{subtract && value > 0 ? '−' : ''}{money(Math.max(0,value))}</Text>
  </View>;
}

function EditSheet({ basket, index, close, save }: {
  basket: Selection; index: Editor; close: () => void; save: (next: Selection) => void;
}) {
  const line = index === 'totals' ? undefined : basket.items[index];
  const [name, setName] = useState(line?.name ?? '');
  const [quantity, setQuantity] = useState(String(line?.quantity ?? 1));
  const [amount, setAmount] = useState(index === 'totals' ? decimal(basket.total) : line ? decimal(line.amount) : '');
  const [discount, setDiscount] = useState(decimal(basket.discount));
  const [tax, setTax] = useState(index === 'totals' ? decimal(basket.tax) : line?.tax != null ? decimal(line.tax) : '');
  const [error, setError] = useState('');
  function done() {
    const cents = parsePrice(amount);
    const taxValue = parsePrice(tax);
    const reduction = parsePrice(discount);
    if (cents === null || (tax.trim() && taxValue === null)) return setError('Check the amounts. Use up to two decimal places.');
    if (index === 'totals') {
      if (cents === 0 || taxValue === null || reduction === null) return setError('Enter the total, tax and discount. Use 0 if none.');
      return save({ ...basket, total: cents, tax: taxValue, discount: reduction });
    }
    if (!name.trim() || !/^[1-9][0-9]{0,2}$/.test(quantity)) return setError('Enter a name and a quantity from 1 to 999.');
    const units = Number(quantity);
    const items = [...basket.items];
    const included = !line || line.included === line.quantity ? units : Math.min(units,line.included);
    items[index] = { name: name.trim(), quantity: units, amount: cents, tax: taxValue, included };
    save({ ...basket, items });
  }
  function input(label: string, value: string, set: (text: string) => void, kind: 'default' | 'number-pad' | 'decimal-pad' = 'decimal-pad') {
    return <View style={s.field}>
      <Text style={ui.link}>{label}</Text>
      <TextInput accessibilityLabel={label} value={value} onChangeText={set} keyboardType={kind}
        maxLength={kind === 'default' ? 120 : 16} style={s.input} selectTextOnFocus />
    </View>;
  }
  return <Modal animationType="slide" transparent onRequestClose={close}>
    <SafeAreaProvider>
      <KeyboardAvoidingView style={s.overlay} behavior="padding">
        <SafeAreaView edges={['bottom']} style={s.sheet}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.form}>
            <View style={ui.row}>
              <Text style={[ui.heading, ui.fill]}>{index === 'totals' ? 'Full receipt' : line ? 'Edit item' : 'Add item'}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Cancel edit" onPress={close} style={s.icon}>
                <Ionicons name="close" size={24} color={color.ink} />
              </Pressable>
            </View>
            {index === 'totals' ? <>
              {input('Full receipt total (CAD)',amount,setAmount)}
              {input('Total tax added',tax,setTax)}
              {input('Receipt-wide discount',discount,setDiscount)}
              <Text style={ui.body}>Include item coupons in each line price. Enter only additional discounts here.</Text>
            </> : <>
              {input('Item name',name,setName,'default')}
              {input('Quantity purchased',quantity,setQuantity,'number-pad')}
              {input('Price for the whole line after discounts (CAD)',amount,setAmount)}
              {input('Tax for the whole line · optional',tax,setTax)}
              <Text style={ui.body}>Leave tax blank to split it by value. Enter 0 for an exempt item.</Text>
            </>}
            {!!error && <Text style={s.error}>{error}</Text>}
            <Pressable accessibilityRole="button" style={ui.action} onPress={done}><Text style={ui.label}>Done</Text></Pressable>
            {line && index !== 'totals' && <Pressable accessibilityRole="button" style={s.hit}
              onPress={() => save({ ...basket, items: basket.items.filter((_,i) => i !== index) })}>
              <Text style={s.error}>Remove incorrect line</Text>
            </Pressable>}
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </SafeAreaProvider>
  </Modal>;
}

const s = StyleSheet.create({
  card: { backgroundColor: 'white', borderRadius: 20, overflow: 'hidden' },
  header: { ...ui.row, backgroundColor: color.pine, padding: 16, minHeight: 78 },
  heading: { ...ui.label, color: 'white' },
  count: { ...ui.body, color: color.lime, marginTop: 3 },
  warning: { ...ui.row, alignItems: 'flex-start', backgroundColor: '#FFF3E6', padding: 14 },
  inside: { padding: 14, gap: 8 },
  line: { paddingVertical: 5, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: color.line },
  hit: { minHeight: 46, justifyContent: 'center' },
  icon: { height: 44, width: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: color.soft, borderRadius: 22 },
  stepper: { ...ui.row, alignSelf: 'flex-start', marginVertical: 6, backgroundColor: color.soft, borderRadius: 24 },
  name: { ...ui.link, color: color.ink },
  prices: { alignItems: 'flex-end' },
  small: { ...ui.body, fontSize: 13, lineHeight: 19 },
  off: { color: color.muted, textDecorationLine: 'line-through' },
  breakdown: { backgroundColor: color.paper, padding: 13, gap: 6, borderRadius: 15 },
  switch: { ...ui.row, justifyContent: 'center', minHeight: 48, backgroundColor: color.soft, borderRadius: 15 },
  overlay: { flex: 1, backgroundColor: '#0007', justifyContent: 'flex-end', paddingTop: 38 },
  sheet: { maxHeight: '100%', borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: color.paper },
  form: { paddingHorizontal: 22, paddingVertical: 18, gap: 15 },
  field: { gap: 6 },
  input: { fontSize: 17, color: color.ink, borderRadius: 12, padding: 13, backgroundColor: 'white', minHeight: 50 },
  error: { ...ui.body, color: '#923B24' },
});
