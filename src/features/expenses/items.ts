import type { SupabaseClient } from '@supabase/supabase-js';

export type Product = { name: string; quantity: number; amount: number; tax: number | null };
export type Selection = {
  items: (Product & { included: number })[];
  total: number;
  tax: number;
  discount: number;
};
export type StoredSelection = { selection: Selection; revision: string };
export const maxItems = 150;
const max = 2147483647;

export function parsePrice(value: string) {
  const match = /^(\d{1,8})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const amount = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return amount <= max ? amount : null;
}

// Round half up. Products of two valid cent values can exceed JS safe integers.
export function portion(cents: number, part: number, whole: number) {
  if (!whole) return 0;
  return Number((BigInt(cents) * BigInt(part) + BigInt(Math.floor(whole / 2))) / BigInt(whole));
}

export function calculate(selection: Selection, printedItemCount?: number) {
  const { items, total, tax, discount } = selection;
  let count = 0, sharedCount = 0, gross = 0, included = 0;
  let knownTax = 0, includedTax = 0, taxable = 0, includedTaxable = 0;
  for (const line of items) {
    count += line.quantity;
    sharedCount += line.included;
    gross += line.amount;
    const amount = portion(line.amount, line.included, line.quantity);
    included += amount;
    if (line.tax === null) {
      taxable += line.amount;
      includedTaxable += amount;
    } else {
      knownTax += line.tax;
      includedTax += portion(line.tax, line.included, line.quantity);
    }
  }
  const full = gross - discount + tax;
  const sharedDiscount = portion(discount, included, gross);
  const sharedTax = includedTax + portion(tax - knownTax, includedTaxable, taxable);
  const shared = included - sharedDiscount + sharedTax;
  let issue = '';
  if (!items.length || items.length > maxItems || gross <= 0 || gross > max || discount > gross)
    issue = 'Check the item prices and discount.';
  else if (knownTax > tax || (!taxable && knownTax !== tax))
    issue = 'Check the tax on each line against the receipt tax.';
  else if (full !== total || total <= 0)
    issue = 'The item prices, discount and tax must match the full receipt total.';
  else if (!sharedCount || shared <= 0 || shared > total)
    issue = 'Include at least one paid item to save a household expense.';
  const countMismatch = printedItemCount !== undefined && printedItemCount !== count;
  return { count, sharedCount, countMismatch, gross, included, full, sharedDiscount, sharedTax, shared, issue };
}

export function selectAll(items: Product[], total: number, tax: number, discount: number): Selection {
  return { items: items.map(line => ({ ...line, included: line.quantity })), total, tax, discount };
}

// Highlight candidates, never silently remove legitimate repeat purchases.
export function lineWarnings(selection: Selection, printedCount?: number) {
  const {full, count} = calculate(selection);
  const extra = full - selection.total;
  const over = printedCount !== undefined && count > printedCount;
  return selection.items.map((line,index,rows) => {
    if (over && line.quantity > 1) return 'Check the quantity';
    if ((over || extra > 0) && rows.some((other,i) => i !== index &&
        line.name.trim().toLowerCase() === other.name.trim().toLowerCase() && line.amount === other.amount)) {
      return 'Check this repeated charge';
    }
    if (extra > 0 && selection.total > 0 && line.amount === extra) return 'Matches the extra amount';
    return '';
  });
}

export async function readSelection(db: SupabaseClient, receipt: string): Promise<StoredSelection | null> {
  const { data, error } = await db.from('receipt_selections').select('selection,revision')
    .eq('receipt_id', receipt).maybeSingle();
  // The installed Milestone 6 backend still supports total-only expenses.
  if (error?.code === 'PGRST205' || error?.code === '42P01') return null;
  if (error) throw error;
  return data;
}
