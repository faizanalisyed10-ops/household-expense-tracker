import type { SupabaseClient } from '@supabase/supabase-js';
import type { Receipt } from '../receipts/receiptStorage';

export type Household = { id: string; name: string; currency: string; owner_id: string };
export type Member = { user_id: string; nickname: string };
export type Tab = 'home' | 'insights' | 'scan' | 'history' | 'members';
export type DashboardMonths = { home?: string; insights?: string };

// Use the local calendar. A purchase date is a date without a time zone.
export function dashboardMonth(date?: string, today = new Date()) {
  if (!date) return new Date(today.getFullYear(), today.getMonth(), 1);
  return new Date(date.slice(0, 7) + '-01T00:00:00');
}

export function activeHousehold(homes: Household[], preferred?: string | null) {
  // A stale selection must never silently route a scan into another household.
  if (preferred) return homes.find(home => home.id === preferred);
  return homes.length === 1 ? homes[0] : undefined;
}

export async function monthSummary(db: SupabaseClient, household: string, date: Date) {
  const year = date.getFullYear();
  const month = date.getMonth();
  // Calendar boundaries follow the phone's time zone. Count only rows visible through RLS.
  const result = await db.rpc('receipt_history', { h: household }, { count: 'exact' })
    .gte('created_at', new Date(year, month, 1).toISOString())
    .lt('created_at', new Date(year, month + 1, 1).toISOString())
    .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(3);
  if (result.error || result.count === null) throw new Error('Receipt summary unavailable');
  const latest = result.data as Receipt[];
  // PostgREST needs both order columns in the RPC projection on later pages.
  const activity: Activity[] = [...latest];
  while (activity.length < result.count) {
    const { data, error } = await db.rpc('receipt_history', { h: household })
      .select('id,created_at,uploader_id')
      .gte('created_at', new Date(year, month, 1).toISOString())
      .lt('created_at', new Date(year, month + 1, 1).toISOString())
      .order('created_at', { ascending: false }).order('id', { ascending: false })
      .range(activity.length, result.count - 1);
    if (error || !Array.isArray(data) || !data.length) throw new Error('Receipt summary changed. Refresh to retry.');
    activity.push(...data);
  }
  return { count: result.count, latest, date, ...breakdown(activity, date) };
}

type Activity = Pick<Receipt, 'created_at' | 'uploader_id'>;

export function breakdown(rows: Activity[], date: Date) {
  const days: number[] = Array(new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()).fill(0);
  const people = new Map<string, number>();
  for (const row of rows) {
    days[new Date(row.created_at).getDate() - 1]++;
    people.set(row.uploader_id, (people.get(row.uploader_id) ?? 0) + 1);
  }
  return { days, people: [...people].sort((a, b) => b[1] - a[1]) };
}

export function uploaderName(id: string, user: string, members: Member[]) {
  if (id === user) return 'You';
  return members.find(member => member.user_id === id)?.nickname ?? 'Former member';
}
