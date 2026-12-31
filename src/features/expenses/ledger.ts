import type { SupabaseClient } from '@supabase/supabase-js';
import { parsePrice, type Selection } from './items.ts';

export const categories = ['Groceries', 'Dining', 'Transportation', 'Housing', 'Utilities',
  'Shopping', 'Health', 'Entertainment', 'Other'] as const;
export type Category = typeof categories[number];
export type Values = {
  merchant: string; amount_minor: number; purchased_on: string; category: Category; notes: string | null;
};
export type Expense = Values & {
  id: string; creator_id: string; receipt_id: string | null; currency: 'CAD';
};
export type Draft = { merchant: string; amount: string; date: string; category: Category | ''; notes: string };

export function localDate(date: Date) {
  return [String(date.getFullYear()).padStart(4, '0'), String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')].join('-');
}

export function decimal(cents: number) {
  return Math.floor(cents / 100) + '.' + String(cents % 100).padStart(2, '0');
}

export function money(cents: number) {
  const [dollars, fraction] = decimal(cents).split('.');
  return '$' + dollars.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + fraction;
}

export function validate(draft: Draft): Values | string {
  const merchant = draft.merchant.trim();
  if (!merchant || merchant.length > 120) return 'Enter a merchant or description up to 120 characters.';
  const cents = parsePrice(draft.amount);
  if (cents === null || cents < 1) return 'Enter a total between $0.01 and $21,474,836.47.';
  const date = draft.date.trim();
  const parsed = new Date(date + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000') ||
      !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    return 'Enter a valid date in YYYY-MM-DD format.';
  }
  if (date > localDate(new Date())) return 'Choose today or an earlier purchase date.';
  if (!draft.category || !categories.includes(draft.category)) return 'Choose a category.';
  if (draft.notes.length > 500) return 'Keep notes to 500 characters or fewer.';
  return { merchant, purchased_on: date, amount_minor: cents, category: draft.category, notes: draft.notes.trim() || null };
}

const fields = 'id,creator_id,receipt_id,merchant,amount_minor,currency,purchased_on,category,notes';

export async function latestPurchaseDate(db: SupabaseClient, home: string) {
  const { data, error } = await db.from('expenses').select('purchased_on')
    .eq('household_id', home).order('purchased_on', { ascending: false }).limit(1);
  if (error) throw new Error('Latest purchase unavailable');
  return data[0]?.purchased_on as string | undefined;
}

type AmountRow = Pick<Expense, 'id' | 'purchased_on' | 'currency' | 'amount_minor'>;
const trendFields = 'id,purchased_on,currency,amount_minor';

// Trend queries need dates and amounts only. Use the same household scope,
// stable page order and completeness checks as the full ledger.
async function readRange(db: SupabaseClient, home: string, start: Date, next: Date, columns: typeof fields | typeof trendFields) {
  const rows: AmountRow[] = [];
  const seen = new Set<string>();
  let count: number | undefined;
  do {
    const expenses = db.from('expenses');
    const query = columns === fields ? expenses.select(fields, { count: 'exact' })
      : expenses.select(trendFields, { count: 'exact' });
    const result = await query
      .eq('household_id', home).gte('purchased_on', localDate(start)).lt('purchased_on', localDate(next))
      .order('purchased_on', { ascending: false }).order('created_at', { ascending: false })
      .order('id', { ascending: false }).range(rows.length, rows.length + 499);
    if (result.error?.code === 'PGRST205' || result.error?.code === '42P01') return null;
    if (result.error || result.count === null || (!result.data.length && result.count > rows.length)) {
      throw new Error('Ledger unavailable');
    }
    if (count !== undefined && count !== result.count) throw new Error('Ledger changed during refresh');
    count = result.count;
    for (const row of result.data as AmountRow[]) {
      if (!row.id || seen.has(row.id)) throw new Error('Ledger changed during refresh');
      seen.add(row.id);
      rows.push(row);
    }
  } while (rows.length < count);
  if (rows.length !== count) throw new Error('Incomplete ledger');
  return rows;
}

export async function readMonth(db: SupabaseClient, home: string, month: Date) {
  const start = new Date(month.getFullYear(), month.getMonth(), 1);
  const next = new Date(month.getFullYear(), month.getMonth() + 1, 1);
  const rows = await readRange(db, home, start, next, fields);
  return rows && summarize(rows as Expense[], next);
}

export async function readPreviousMonths(db: SupabaseClient, home: string, month: Date) {
  const start = new Date(month.getFullYear(), month.getMonth() - 5, 1);
  const end = new Date(month.getFullYear(), month.getMonth(), 1);
  const rows = await readRange(db, home, start, end, trendFields);
  if (!rows) throw new Error('History unavailable');
  const months = Array.from({length: 5}, (_, i) => ({
    date: new Date(start.getFullYear(), start.getMonth() + i, 1), total: 0,
  }));
  for (const row of rows) {
    const [year, number] = row.purchased_on.split('-').map(Number);
    const entry = months[(year - start.getFullYear()) * 12 + number - 1 - start.getMonth()];
    if (!entry) throw new Error('Invalid purchase month');
    entry.total = addAmount(entry.total, row);
  }
  return months;
}

function addAmount(total: number, row: AmountRow) {
  const next = total + row.amount_minor;
  if (!Number.isSafeInteger(next) || row.amount_minor <= 0 || row.currency !== 'CAD') throw new Error('Invalid total');
  return next;
}

export function summarize(rows: Expense[], nextMonth: Date) {
  const days: number[] = Array(new Date(nextMonth.getTime() - 1).getDate()).fill(0);
  let total = 0;
  for (const row of rows) {
    total = addAmount(total, row);
    days[Number(row.purchased_on.slice(-2)) - 1] += row.amount_minor;
  }
  return { rows, total, days };
}

export async function linkedExpense(db: SupabaseClient, home: string, receipt: string) {
  const { data, error } = await db.from('expenses').select(fields)
    .eq('household_id', home).eq('receipt_id', receipt).maybeSingle();
  if (error) throw error;
  return data as Expense | null;
}

export async function saveExpense(db: SupabaseClient, home: string, values: Values,
  requestKey: string, receiptId?: string, existing?: Expense, basket?: Selection, revision?: string) {
  if (existing && !basket) {
    const { data, error } = await db.from('expenses').update(values)
      .eq('household_id', home).eq('id', existing.id).select('id').single();
    if (error || !data) throw new Error('Update failed');
    return;
  }
  const details = {
    h: home, request_key: requestKey, receipt: receiptId ?? null, description: values.merchant,
    purchase_date: values.purchased_on, expense_category: values.category, memo: values.notes,
  };
  const { data, error } = basket
    ? await db.rpc('save_receipt_items', { ...details, basket, expected_expense: existing?.id ?? null,
        expected_revision: revision ?? null })
    : await db.rpc('confirm_expense', { ...details, cents: values.amount_minor });
  if (basket && error?.code === 'P0001') throw Error('stale');
  if (basket && error?.code === 'PGRST202') throw Error('setup');
  if (error || !data) throw new Error('Confirmation failed');
  // A concurrent confirmation or a retry can return a previously saved row.
  const result = await db.from('expenses').select(fields).eq('household_id', home).eq('id', data).single();
  if (result.error || !result.data) throw new Error('Check ledger');
  return result.data as Expense;
}

export async function deleteExpense(db: SupabaseClient, home: string, id: string) {
  const { data, error } = await db.from('expenses').delete().eq('household_id', home).eq('id', id)
    .select('id').single();
  if (error || !data) throw new Error('Delete failed');
}
