import type { SupabaseClient } from '@supabase/supabase-js';
import { categories, type Category } from './ledger.ts';

const reasons = {
  number: 'The merchant, date and receipt number match a saved purchase.',
  time: 'The merchant, date, amount and time match a saved purchase.',
  items: 'The merchant, date, amount and items match a saved purchase.',
  purchase: 'The same merchant, date and amount are already in this household.',
};

export type Review = { category?: Category; consistent?: boolean; warning?: string };

export async function reviewPurchase(db: SupabaseClient, household: string, receipt: string | undefined,
  shop: string, bought?: string, cents?: number): Promise<Review> {
  const {data,error} = await db.rpc('expense_review', {
    h:household, target:receipt ?? null, shop:shop.trim(), bought:bought ?? null, cents:cents ?? null,
  });
  if (error || !data || !Object.hasOwn(data,'match')) throw Error('Review unavailable');
  return {
    category:categories.includes(data.category) ? data.category : undefined,
    consistent:data.consistent === true,
    warning:typeof data.match === 'string' && Object.hasOwn(reasons,data.match)
      ? reasons[data.match as keyof typeof reasons] : undefined,
  };
}

export function suggestCategory(history: Review | undefined, model?: Category) {
  if (history?.category && history.consistent) return { category:history.category, source:'Household history' };
  if (model && categories.includes(model)) return { category:model, source:'Receipt suggestion' };
  if (history?.category) return { category:history.category, source:'Last used here' };
}
