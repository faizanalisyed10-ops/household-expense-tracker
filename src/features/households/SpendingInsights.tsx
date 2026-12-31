import Ionicons from '@expo/vector-icons/Ionicons';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, ReduceMotion } from 'react-native-reanimated';
import { color, face, ui } from '../design';
import type { Entry } from '../expenses/ExpenseForm';
import { categoryIcons, ExpenseRow } from '../expenses/LedgerRows';
import { money, readPreviousMonths, type Category, type readMonth } from '../expenses/ledger';
import type { Member } from './dashboard';
import { compareMonths, spendingGroups, type SpendingGroup } from './spending';

type Ledger = NonNullable<Awaited<ReturnType<typeof readMonth>>>;
type History = Awaited<ReturnType<typeof readPreviousMonths>>;
type Details = { user: string; members: Member[]; open: (entry: Entry) => void };
type Props = Details & {
  db: SupabaseClient; household: string; month: Date; ledger: Ledger; chooseMonth: (month: Date) => void;
};
const reveal = FadeIn.duration(210).reduceMotion(ReduceMotion.System);
const accents = ['#22765D', '#866DB6', '#DE8A44', '#4279AD', '#B15365', '#678A32', '#13818A', '#956E58', '#687380'];
const monthLabel = (date: Date) => date.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
const purchases = (count: number) => count + (count === 1 ? ' expense' : ' expenses');

export function SpendingInsights({ db, household, month, ledger, members, user, open, chooseMonth }: Props) {
  const [result, setResult] = useState<{ ledger: Ledger; history: History | null }>();
  const history = result?.ledger === ledger ? result.history : undefined;
  const [retry, setRetry] = useState(0);
  const stamp = month.getTime();
  const groups = useMemo(() => spendingGroups(ledger.rows, members, user), [ledger.rows, members, user]);

  // The selected ledger also changes on a pull-to-refresh. Late results from a
  // previously selected month or household must never replace the new chart.
  useEffect(() => {
    let current = true;
    void readPreviousMonths(db, household, new Date(stamp)).then(
      months => { if (current) setResult({ledger, history: months}); },
      () => { if (current) setResult({ledger, history: null}); },
    );
    return () => { current = false; };
  }, [db, household, stamp, ledger, retry]);

  const now = new Date();
  const ongoing = now.getFullYear() === month.getFullYear() && now.getMonth() === month.getMonth();
  const details = { members, user, open };
  return <View style={s.page}>
    <View style={s.hero}>
      <View style={ui.row}>
        <Text style={[s.eyebrow, ui.fill]}>{ongoing ? 'Spent so far' : 'Household spending'}</Text>
        <Text style={s.badge}>{purchases(ledger.rows.length)}</Text>
      </View>
      <View style={s.amountRow}>
        <Text adjustsFontSizeToFit numberOfLines={1} style={s.amount}>{money(ledger.total)}</Text>
        <Text style={s.eyebrow}>CAD</Text>
      </View>
      {history === undefined ? <ActivityIndicator color={color.lime} style={s.loading} /> :
        history === null ? (
          <Pressable accessibilityRole="button" style={s.retry} onPress={() => { setResult(undefined); setRetry(value => value + 1); }}>
            <Ionicons name="refresh" color={color.lime} size={20} />
            <Text style={[s.eyebrow, ui.fill]}>Couldn’t compare months. Tap to retry.</Text>
          </Pressable>
        ) : <Trend history={history} month={month} total={ledger.total} chooseMonth={chooseMonth} />}
    </View>
    {ledger.total > 0 && <>
      <Ranking title="Recorded by" kind="people" groups={groups.people} total={ledger.total} {...details} />
      <Ranking title="Categories" kind="categories" groups={groups.categories} total={ledger.total} {...details} />
      <Ranking title="Top merchants" kind="merchants" groups={groups.merchants} total={ledger.total} {...details} />
    </>}
  </View>;
}

function Trend({ history, month, total, chooseMonth }: {
  history: History; month: Date; total: number; chooseMonth: (date: Date) => void;
}) {
  const bars = [...history, { date: month, total }];
  const peak = Math.max(1, ...bars.map(bar => bar.total));
  const [selected, setSelected] = useState(history.length);
  const focus = bars[selected];
  const current = selected === history.length;
  const previous = current ? history[history.length - 1] : focus;
  const { difference, percent } = compareMonths(total, previous.total);
  const comparison = percent === null ? 'No spending in ' + monthLabel(previous.date)
    : !difference ? 'Same as ' + monthLabel(previous.date)
    : money(Math.abs(difference)) + (difference > 0 ? ' more' : ' less') +
      ' (' + (percent || '<0.1') + '%) than ' + monthLabel(previous.date);
  return <Animated.View entering={reveal}>
    <View style={s.comparison}>
      <Ionicons name={difference && previous.total ? difference > 0 ? 'trending-up' : 'trending-down' : 'remove'}
        size={18} color={color.lime} />
      <Text style={[s.comparisonText, ui.fill]} accessibilityLiveRegion="polite">{comparison}</Text>
    </View>
    <View style={s.plot}>
      {bars.map((bar,i) => {
        const active = i === selected;
        return <Pressable key={bar.date.getTime()} accessibilityRole="button"
          accessibilityState={{selected:active}} accessibilityLabel={monthLabel(bar.date) + ', ' + money(bar.total)}
          onPress={() => setSelected(i)} style={s.column}>
          <View style={s.well}>
            <View style={[s.bar, {height: bar.total ? Math.max(5, bar.total / peak * 93) : 2,
              backgroundColor: active ? color.lime : '#71AD91'}]} />
          </View>
          <Text style={[s.month, active && s.activeMonth]} numberOfLines={1} adjustsFontSizeToFit>
            {bar.date.toLocaleDateString(undefined,{month:'short'})}
          </Text>
        </Pressable>;
      })}
    </View>
    <Pressable disabled={current} accessibilityRole={current ? 'text' : 'button'}
      onPress={() => chooseMonth(focus.date)} style={s.detail}>
      <Text style={[s.eyebrow, ui.fill]} accessibilityLiveRegion="polite">
        {current ? 'Tap a month to compare' : monthLabel(focus.date) + ' · ' + money(focus.total)}
      </Text>
      {!current && <View style={s.open}>
        <Text style={s.openText}>View</Text>
        <Ionicons name="arrow-forward" size={16} color={color.lime} />
      </View>}
    </Pressable>
  </Animated.View>;
}

type Kind = 'people' | 'categories' | 'merchants';

function Ranking({ title, kind, groups, total, user, members, open }: Details & {
  title: string; kind: Kind; groups: SpendingGroup[]; total: number;
}) {
  const [expanded, setExpanded] = useState<string>();
  const [all, setAll] = useState(false);
  const [limit, setLimit] = useState(5);
  const categories = kind === 'categories';
  const people = kind === 'people';
  return <View style={s.section}>
    <Text accessibilityRole="header" style={ui.heading}>{title}</Text>
    {people && <Text style={ui.body}>Tap a member to see the expenses they entered.</Text>}
    <View style={s.card}>
      {categories && <View style={s.ribbon} accessible={false}>
        {groups.map((group,i) => <View key={group.key} style={{flex:group.total, backgroundColor:accents[i % accents.length]}} />)}
      </View>}
      {groups.slice(0, all ? undefined : 5).map((group,i) => {
        const active = expanded === group.key;
        const share = group.total / total * 100;
        const percent = share && share < 0.1 ? '<0.1%' : Number(share.toFixed(1)) + '%';
        const tint = accents[i % accents.length];
        return <View key={group.key} style={i ? s.divider : undefined}>
          <Pressable accessibilityRole="button" disabled={!group.rows.length}
            accessibilityState={{ expanded:active, disabled:!group.rows.length }}
            accessibilityLabel={[group.label, money(group.total), percent, purchases(group.rows.length)].join(', ')}
            onPress={() => { setExpanded(active ? undefined : group.key); setLimit(5); }}
            style={({pressed}) => [s.row, pressed && ui.pressed]}>
            <View style={[s.icon, {backgroundColor: categories || people ? tint + '1A' : color.soft}]}>
              {categories ? <Ionicons name={categoryIcons[group.key as Category]} color={tint} size={19} />
                : <Text style={ui.link}>{people ? Array.from(group.label)[0]?.toUpperCase() : i + 1}</Text>}
            </View>
            <View style={ui.fill}>
              <View style={s.line}>
                <Text style={[s.label, ui.fill]} numberOfLines={active ? undefined : 1}>{group.label}</Text>
                <Text style={s.price} numberOfLines={1} adjustsFontSizeToFit>{money(group.total)}</Text>
              </View>
              <View style={s.line}>
                <Text style={s.meta}>{purchases(group.rows.length)}</Text>
                <Text style={s.meta}>{percent}</Text>
              </View>
              {people && <View style={s.track}>
                <View style={[s.progress, {width:`${share}%`, backgroundColor:tint}]} />
              </View>}
            </View>
            <Ionicons name={active ? 'chevron-up' : 'chevron-down'} color={group.rows.length ? color.muted : 'transparent'} size={16} />
          </Pressable>
          {active && <Animated.View entering={reveal} style={s.purchases}>
            {group.rows.slice(0,limit).map(row =>
              <ExpenseRow key={row.id} row={row} members={members} user={user} open={open} />)}
            {limit < group.rows.length && <Pressable accessibilityRole="button" onPress={() => setLimit(limit + 10)} style={s.more}>
              <Text style={ui.link}>More purchases</Text>
            </Pressable>}
          </Animated.View>}
        </View>;
      })}
      {groups.length > 5 && <Pressable accessibilityRole="button" style={[s.divider,s.more]}
        onPress={() => { setAll(!all); setExpanded(undefined); }}>
        <Text style={ui.link}>{all ? 'Show less' : 'Show all ' + groups.length}</Text>
      </Pressable>}
    </View>
  </View>;
}

const s = StyleSheet.create({
  page: { gap: 24 },
  hero: { backgroundColor: color.forest, paddingHorizontal: 19, paddingTop: 20, paddingBottom: 4, borderRadius: 26 },
  eyebrow: { fontFamily: face.medium, color: '#D7ECE2', fontSize: 14 },
  badge: { ...ui.link, fontSize: 12, color: '#E0F5EC', backgroundColor: '#27594D', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 5 },
  amountRow: { ...ui.row, alignItems: 'baseline', marginTop: 4, gap: 7 },
  amount: { fontFamily: face.heavy, fontSize: 43, letterSpacing: -1.7, color: 'white', flexShrink: 1 },
  loading: { height: 168 },
  retry: { ...ui.row, minHeight: 66 },
  comparison: { ...ui.row, marginTop: 5, gap: 6 },
  comparisonText: { fontFamily: face.medium, color: color.lime, fontSize: 13 },
  plot: { flexDirection: 'row', marginTop: 19, marginBottom: 12 },
  column: { alignItems: 'center', flex: 1, gap: 7 },
  well: { width: '62%', maxWidth: 38, height: 98, borderRadius: 9, backgroundColor: '#204F43', justifyContent: 'flex-end' },
  bar: { borderRadius: 9 },
  month: { fontFamily: face.medium, color: '#C4D9D1', fontSize: 12 },
  activeMonth: { color: color.lime, fontFamily: face.heavy },
  detail: { ...ui.row, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#508074', minHeight: 48, paddingVertical: 8 },
  open: { ...ui.row, gap: 4 },
  openText: { ...ui.link, color: color.lime },
  section: { gap: 8 },
  card: { borderRadius: 21, paddingHorizontal: 15, backgroundColor: 'white', marginTop: 4 },
  row: { ...ui.row, paddingVertical: 16, gap: 8 },
  line: { ...ui.row, justifyContent: 'space-between', gap: 4 },
  icon: { width: 36, height: 36, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  label: { ...ui.label, fontSize: 15 },
  price: { ...ui.label, fontSize: 15, maxWidth: '54%' },
  meta: { ...ui.body, fontSize: 13, lineHeight: 19, marginTop: 2 },
  track: { height: 6, marginTop: 8, borderRadius: 4, backgroundColor: color.soft, overflow: 'hidden' },
  progress: { height: 6, borderRadius: 4 },
  ribbon: { flexDirection:'row', height: 13, borderRadius: 8, overflow: 'hidden', marginTop: 18, gap: 2 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: color.line },
  purchases: { paddingBottom: 8 },
  more: { alignItems: 'center', justifyContent: 'center', minHeight: 48 },
});
