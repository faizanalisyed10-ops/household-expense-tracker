import Ionicons from '@expo/vector-icons/Ionicons';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, ReduceMotion } from 'react-native-reanimated';
import { Artwork, color, face, ui } from '../design';
import { latestPurchaseDate, localDate, money, readMonth } from '../expenses/ledger';
import { LedgerRows } from '../expenses/LedgerRows';
import type { Entry } from '../expenses/ExpenseForm';
import { ReceiptRows } from '../receipts/ReceiptRows';
import type { Receipt } from '../receipts/receiptStorage';
import { dashboardMonth, monthSummary, uploaderName, type Member } from './dashboard';
import { SpendingInsights } from './SpendingInsights';

type Props = {
  db: SupabaseClient;
  household: string;
  user: string;
  members: Member[];
  insights: boolean;
  selectedDate?: string;
  chooseMonth: (date: string) => void;
  openExpense: (entry: Entry) => void;
  scan: () => void;
  showReceipts: (receipt?: Receipt) => void;
  showMembers: () => void;
};

const reveal = FadeIn.duration(230).reduceMotion(ReduceMotion.System);

export function HomeDashboard(props: Props) {
  const [uploads, setUploads] = useState(false);
  return <>
    {props.insights && <>
      <Text accessibilityRole="header" style={ui.title}>Insights</Text>
      <View style={s.switch} accessibilityRole="tablist">
        {['Spending', 'Uploads'].map((label, i) => {
          const active = uploads === (i === 1);
          return <Pressable key={label} accessibilityRole="tab" accessibilityState={{ selected: active }}
            onPress={() => setUploads(i === 1)} style={[s.option, active && s.selected]}>
            <Ionicons name={i ? 'receipt-outline' : 'stats-chart'} size={17} color={active ? color.pine : color.muted} />
            <Text style={[ui.link, !active && s.inactive]}>{label}</Text>
          </Pressable>;
        })}
      </View>
    </>}
    <MonthlyDashboard key={uploads ? 'uploads' : 'spending'} {...props} uploads={uploads} />
  </>;
}

function MonthlyDashboard({ db, household, user, members, scan, showReceipts, showMembers, insights, selectedDate, chooseMonth, openExpense, uploads }: Props & { uploads: boolean }) {
  const [latest, setLatest] = useState<string>();
  const [retry, setRetry] = useState(0);
  const [ledger, setLedger] = useState<Awaited<ReturnType<typeof readMonth>>>();
  const [summary, setSummary] = useState<Awaited<ReturnType<typeof monthSummary>> | null>();
  const now = new Date();
  const month = dashboardMonth(selectedDate, now);
  const offset = (month.getFullYear() - now.getFullYear()) * 12 + month.getMonth() - now.getMonth();
  const stamp = month.getTime();
  const label = month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  // A foreground or pull-to-refresh also supplies a fresh roster.
  useEffect(() => {
    let current = true;
    async function load() {
      try {
        const expenses = uploads ? null : await readMonth(db, household, new Date(stamp));
        if (!current) return;
        if (expenses) {
          setLatest(undefined);
          setLedger(expenses);
          if (!expenses.rows.length) {
            // A failed shortcut lookup should never hide a successful monthly result.
            const date = await latestPurchaseDate(db, household).catch(() => undefined);
            if (current) setLatest(date);
          }
        } else {
          const activity = await monthSummary(db, household, new Date(stamp));
          if (current) {
            setLedger(null);
            setSummary(activity);
          }
        }
      } catch {
        if (current) {
          setLedger(undefined);
          setSummary(null);
        }
      }
    }
    void load();
    return () => { current = false; };
  }, [db, household, members, stamp, retry, uploads]);

  function showMonth(date: Date) {
    if (date.getTime() === stamp) return;
    setLedger(undefined);
    setSummary(undefined);
    chooseMonth(localDate(date));
  }

  function move(delta: number) {
    showMonth(new Date(month.getFullYear(), month.getMonth() + delta, 1));
  }

  return (
    <>
      <View style={ui.row}>
        <Text style={[ui.label, ui.fill]}>{label}</Text>
        {([-1, 1] as const).map(delta => (
          <Pressable key={delta} accessibilityRole="button" accessibilityLabel={delta < 0 ? 'Previous month' : 'Next month'}
            disabled={offset >= 0 && delta === 1} onPress={() => move(delta)}
            style={({ pressed }) => [s.arrow, pressed && ui.pressed]}>
            <Ionicons name={delta < 0 ? 'chevron-back' : 'chevron-forward'} size={18}
              color={offset >= 0 && delta === 1 ? '#A5A7A4' : color.ink} />
          </Pressable>
        ))}
      </View>

      {offset < 0 && (
        <Pressable accessibilityRole="button" style={s.link} onPress={() => move(-offset)}>
          <Text style={ui.link}>Back to this month</Text>
        </Pressable>
      )}
      {ledger ? (
        <Animated.View key={stamp} entering={reveal}>
          {insights ? (
            <SpendingInsights db={db} household={household} month={month} ledger={ledger}
              members={members} user={user} open={openExpense} chooseMonth={showMonth} />
          ) : <>
            <Text style={ui.label}>Household spending</Text>
            <View style={[s.number, { marginTop: 0 }]}>
              <Text numberOfLines={1} adjustsFontSizeToFit style={[s.count, { flexShrink: 1 }]}>{money(ledger.total)}</Text>
              <Text style={s.unit}>CAD</Text>
            </View>
            {!!ledger.rows.length && <DailyChart days={ledger.days.slice(0, offset ? undefined : Math.max(now.getDate(), Number(ledger.rows[0].purchased_on.slice(-2))))}
              month={month} cumulative spending />}
          </>}
          {!ledger.rows.length && (
            <View style={s.empty}>
              <Artwork name="receipt" size={94} />
              <Text style={ui.heading}>No expenses this month</Text>
              <Text style={s.caption}>Spending uses the purchase date. Confirm a receipt or add an expense from Home.</Text>
              {latest && dashboardMonth(latest).getTime() !== stamp && (
                <Pressable accessibilityRole="button" style={s.link} onPress={() => showMonth(dashboardMonth(latest))}>
                  <Text style={ui.link}>Latest expense · {dashboardMonth(latest).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</Text>
                </Pressable>
              )}
              <Pressable accessibilityRole="button" onPress={scan} style={[ui.action, s.cta]}>
                <Ionicons name="scan" size={22} color={color.ink} />
                <Text style={ui.label}>Scan a receipt</Text>
              </Pressable>
              <Pressable accessibilityRole="button" style={s.link} onPress={() => showReceipts()}>
                <Text style={ui.link}>Saved receipts</Text>
              </Pressable>
            </View>
          )}
          {!insights && <LedgerRows rows={ledger.rows} user={user} members={members} open={openExpense} />}
        </Animated.View>
      ) : summary === undefined ? <ActivityIndicator style={s.loader} color={color.pine} accessibilityLabel="Loading activity" />
        : summary === null ? (
          <Pressable accessibilityRole="button" style={s.empty} onPress={() => { setSummary(undefined); setRetry(retry + 1); }}>
            <Text style={ui.body}>{uploads ? 'Couldn’t load receipt activity for this month.' : 'Couldn’t load this month’s spending.'}</Text>
            <Text style={ui.link}>Tap to retry</Text>
          </Pressable>
        ) : !summary.count ? (
          <Animated.View entering={reveal} style={s.empty}>
            <Artwork name="folder" size={138} />
            <Text style={ui.heading}>No receipts this month</Text>
            <Text style={s.caption}>{offset ? 'Try another month or view your full history.' : 'Scan a receipt to start tracking uploads here.'}</Text>
            <Pressable accessibilityRole="button" onPress={scan}
              style={({ pressed }) => [ui.action, s.cta, pressed && ui.pressed]}>
              <Ionicons name="scan" size={22} color={color.ink} />
              <Text style={ui.label}>Scan a receipt</Text>
            </Pressable>
            <Pressable accessibilityRole="button" style={s.link} onPress={() => showReceipts()}>
              <Text style={ui.link}>All receipts</Text>
            </Pressable>
          </Animated.View>
        ) : (
          <Animated.View key={stamp} entering={reveal}>
            <View style={s.number}>
              <Text style={s.count}>{summary.count}</Text>
              <Text style={s.unit}>{summary.count === 1 ? 'receipt saved' : 'receipts saved'}</Text>
            </View>
            <DailyChart days={summary.days.slice(0, offset ? undefined : now.getDate())} month={month} cumulative={!insights} />
            {insights ? <>
              <Text style={ui.heading}>Uploads by member</Text>
              <Text style={ui.body}>Based on receipts you can view.</Text>
              {summary.people.map(([id, count]) => (
                <View key={id} style={s.share}>
                  <View style={ui.row}>
                    <Text style={[ui.label, ui.fill]}>{uploaderName(id, user, members)}</Text>
                    <Text style={ui.label}>{count}</Text>
                  </View>
                  <View style={s.track}>
                    <View style={[s.progress, { width: `${count / summary.count * 100}%` }]} />
                  </View>
                </View>
              ))}
            </> : <>
              <View style={ui.row}>
                <Text style={[ui.heading, ui.fill]}>{offset ? 'Latest in ' + month.toLocaleDateString(undefined, { month: 'short' }) : 'Recent activity'}</Text>
                <Pressable accessibilityRole="button" style={s.link} onPress={() => showReceipts()}>
                  <Text style={ui.link}>See all</Text>
                </Pressable>
              </View>
              <ReceiptRows rows={summary.latest} user={user} members={members} onOpen={showReceipts} />
            </>}
          </Animated.View>
        )}
      {ledger === null && !uploads && <Text style={s.caption}>Showing uploads until expense tracking is set up.</Text>}
      <Pressable accessibilityRole="button" style={({ pressed }) => [s.roster, pressed && ui.pressed]} onPress={showMembers}>
        <View style={s.avatars}>
          {members.slice(0, 3).map((member, i) => (
            <View key={member.user_id} style={[s.avatar, { backgroundColor: [color.lilac, '#D5EDC5', '#FFE0AD'][i] }]}>
              <Text style={ui.link}>{Array.from(member.nickname)[0]?.toUpperCase()}</Text>
            </View>
          ))}
        </View>
        <Text style={[ui.link, ui.fill]}>{members.length} {members.length === 1 ? 'member' : 'members'}</Text>
        <Ionicons name="chevron-forward" color={color.muted} size={17} />
      </Pressable>
    </>
  );
}

function DailyChart({ days, month, cumulative, spending = false }: { days: number[]; month: Date; cumulative: boolean; spending?: boolean }) {
  let total = 0;
  const values = cumulative ? days.map(count => (total += count)) : days;
  const peak = Math.max(...values, 1);
  const label = spending ? 'Spending to date' : cumulative ? 'Receipts to date' : 'Daily uploads';
  const [day, setDay] = useState<number>();
  const [width, setWidth] = useState(0);
  const monthName = month.toLocaleDateString(undefined, { month: 'short' });
  const value = day === undefined ? undefined : values[day];
  const detail = day === undefined ? label :
    (cumulative ? 'By ' : '') + monthName + ' ' + (day + 1) + ' · ' +
    (spending ? money(value ?? 0) : value + (value === 1 ? ' receipt' : ' receipts'));
  const ticks = [...new Set([0, 0.25, 0.5, 0.75, 1].map(fraction => Math.round((days.length - 1) * fraction)))];

  return (
    <View style={s.chart}>
      <Text style={ui.body} accessibilityLiveRegion="polite">{detail}</Text>
      <Pressable accessibilityRole="adjustable" accessibilityLabel={label}
        accessibilityValue={{ text: detail }} accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={event => {
          const step = event.nativeEvent.actionName === 'increment' ? 1 : -1;
          setDay(d => Math.min(days.length - 1, Math.max(0, (d ?? -1) + step)));
        }}
        onLayout={e => setWidth(e.nativeEvent.layout.width)}
        onPress={event => {
          if (!width) return;
          const index = Math.max(0, Math.min(days.length - 1, Math.floor(event.nativeEvent.locationX / width * days.length)));
          setDay(index === day ? undefined : index);
        }}
        style={s.bars}>
        {[0, 0.5, 1].map(fraction => (
          <View pointerEvents="none" key={fraction} style={[s.guide, { bottom: fraction * 110 }]} />
        ))}
        {values.map((count, i) => {
          const h = count / peak * 110;
          return (
            <View pointerEvents="none" key={i} style={[s.slot, i === day && s.focus]}>
              {cumulative ? (
                <View style={[s.step, { height: h + 3 }]}>
                  {/* The vertical edge represents exactly this day's additions. */}
                  {days[i] > 0 && <View style={[s.rise, { height: days[i] / peak * 110 + 3 }]} />}
                  {i === (day ?? days.length - 1) && <View style={s.dot} />}
                </View>
              ) : (
                <View style={[s.bar, { height: Math.max(4, h),
                  backgroundColor: i === day ? color.lime : count ? color.pine : '#CCCFCA' }]} />
              )}
            </View>
          );
        })}
      </Pressable>
      <View style={s.axis}>
        {days.map((_, i) => (
          <View key={i} style={s.tickSlot}>
            {ticks.includes(i) && <Text style={s.tick}>{i + 1}</Text>}
          </View>
        ))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  switch: { ...ui.row, backgroundColor: color.soft, padding: 4, borderRadius: 20, gap: 4 },
  option: { ...ui.row, flex: 1, gap: 7, justifyContent: 'center', minHeight: 46, borderRadius: 16 },
  selected: { backgroundColor: 'white' },
  inactive: { color: color.muted },
  arrow: { height: 48, width: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: color.soft },
  loader: { height: 245 },
  empty: { alignItems: 'center', paddingVertical: 22, gap: 9 },
  caption: { ...ui.body, textAlign: 'center' },
  cta: { paddingHorizontal: 28, marginTop: 12 },
  link: { minHeight: 48, justifyContent: 'center' },
  number: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 12, marginTop: -13 },
  count: { fontFamily: face.heavy, fontSize: 57, letterSpacing: -2, color: color.ink },
  unit: { fontFamily: face.medium, fontSize: 19, color: color.muted },
  chart: { gap: 6, marginTop: 8, marginBottom: 22 },
  bars: { height: 122, flexDirection: 'row', alignItems: 'stretch' },
  guide: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: color.line },
  step: { borderTopWidth: 3, borderColor: color.pine, backgroundImage: 'linear-gradient(180deg, #BDE8B7, #F8F7F4)' },
  rise: { position: 'absolute', top: -3, left: 0, width: 3, backgroundColor: color.pine, borderRadius: 2 },
  dot: { position: 'absolute', top: -10, alignSelf: 'center', width: 17, height: 17, borderRadius: 9,
    backgroundColor: color.pine, borderWidth: 5, borderColor: color.lime },
  slot: { flex: 1, justifyContent: 'flex-end', borderRadius: 8 },
  focus: { backgroundColor: color.lilac },
  bar: { borderRadius: 8, marginHorizontal: 1.5, maxWidth: 32, width: '78%', alignSelf: 'center' },
  axis: { flexDirection: 'row', justifyContent: 'space-between' },
  tickSlot: { flex: 1, alignItems: 'center', minHeight: 24 },
  tick: { position: 'absolute', textAlign: 'center', width: 32, fontFamily: face.medium, color: color.muted, fontSize: 12 },
  roster: { ...ui.row, paddingVertical: 12 },
  avatars: { flexDirection: 'row', paddingLeft: 9 },
  avatar: { borderWidth: 2, borderColor: color.paper, width: 34, height: 34, borderRadius: 17,
    marginLeft: -9, alignItems: 'center', justifyContent: 'center' },
  share: { gap: 9, marginTop: 20 },
  track: { backgroundColor: color.soft, borderRadius: 8, overflow: 'hidden' },
  progress: { height: 9, backgroundColor: color.pine, borderRadius: 8 },
});
