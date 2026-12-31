import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { color, ui } from '../design';
import { uploaderName, type Member } from '../households/dashboard';
import { categories, money, type Category, type Expense } from './ledger';
import type { Entry } from './ExpenseForm';

export const categoryIcons = {
  Groceries: 'basket', Dining: 'restaurant', Transportation: 'car', Housing: 'home', Utilities: 'flash',
  Shopping: 'bag', Health: 'medkit', Entertainment: 'film', Other: 'ellipsis-horizontal',
} as const;

export function LedgerRows({ rows, members, user, open }: {
  rows: Expense[]; members: Member[]; user: string; open: (entry: Entry) => void;
}) {
  const [category, setCategory] = useState<Category | 'All'>('All');
  const [limit, setLimit] = useState(10);
  const filtered = rows.filter(row => category === 'All' || row.category === category);
  return (
    <>
      <View style={ui.row}>
        <Text style={[ui.heading, ui.fill]}>Expenses</Text>
        <Pressable accessibilityRole="button" onPress={() => open({})} style={s.add}>
          <Ionicons name="add" size={20} color={color.pine} />
          <Text style={ui.link}>Add manually</Text>
        </Pressable>
      </View>
      {!!rows.length && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.filters}>
          {(['All', ...categories] as const).map(item => (
            <Pressable key={item} accessibilityRole="button" accessibilityState={{ selected: item === category }}
              onPress={() => { setLimit(10); setCategory(item); }}
              style={[s.filter, item === category && s.active]}>
              <Text style={ui.link}>{item}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      {!!rows.length && !filtered.length && <Text style={ui.body}>No matching expenses this month.</Text>}
      {filtered.slice(0, limit).map(row => (
        <ExpenseRow key={row.id} row={row} user={user} members={members} open={open} />
      ))}
      {filtered.length > limit && (
        <Pressable accessibilityRole="button" style={s.add} onPress={() => setLimit(limit + 10)}>
          <Text style={ui.link}>Show more</Text>
        </Pressable>
      )}
    </>
  );
}

export function ExpenseRow({ row, members, user, open }: {
  row: Expense; members: Member[]; user: string; open: (entry: Entry) => void;
}) {
  return (
    <Pressable accessibilityRole="button" onPress={() => open({ expense: row })}
      style={({ pressed }) => [s.item, pressed && ui.pressed]}>
      <View style={s.icon}><Ionicons name={categoryIcons[row.category]} size={22} color={color.pine} /></View>
      <View style={ui.fill}>
        <Text style={ui.label} numberOfLines={1}>{row.merchant}</Text>
        <Text style={ui.body} numberOfLines={1}>
          {new Date(row.purchased_on + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
          {' · '}{uploaderName(row.creator_id, user, members)}
        </Text>
      </View>
      <Text style={s.amount} numberOfLines={1} adjustsFontSizeToFit>{money(row.amount_minor)}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  add: { ...ui.row, minHeight: 48, gap: 4, justifyContent: 'center' },
  filters: { gap: 8, paddingVertical: 10 },
  filter: { minHeight: 44, paddingHorizontal: 15, justifyContent: 'center', backgroundColor: color.soft, borderRadius: 16 },
  active: { backgroundColor: color.lime },
  item: { ...ui.row, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: color.line, paddingVertical: 14 },
  icon: { backgroundColor: color.soft, width: 43, height: 43, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  amount: { ...ui.label, maxWidth: '44%' },
});
