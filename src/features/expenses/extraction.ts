import type { SupabaseClient } from '@supabase/supabase-js';
import type { Product } from './items.ts';
import { decimal, type Category, type Draft } from './ledger.ts';

export type Reading = {
  suggestedCategory?: Category; rechecked?: 'corrected' | 'review';
  items?: Product[]; incompleteItems?: boolean; discount?: number | null; printedItemCount?: number;
  merchant: string | null; date: string | null; currency: string | null;
  subtotal: number | null; tax: number | null; total: number | null; mismatch: boolean;
};

const failures = {
  storage: 'Couldn’t download the saved photo. Try again later.',
  image: 'This image couldn’t be opened. Try a new scan or a smaller JPEG or PNG.',
  dimensions: 'This photo is over 40 megapixels or 16,000 pixels on one side. Use Scan receipt or choose a smaller photo.',
  incomplete: 'The saved JPEG is incomplete. Scan the receipt again or choose a different photo.',
  format: 'The saved file doesn’t match the expected image format. Try scanning the receipt again.',
  access: 'Gemini denied access. Check the server’s API key and permissions.',
  model: 'The configured Gemini model is unavailable. Check the server settings.',
  quota: 'Gemini’s request limit was reached. Try again later.',
  rejected: 'Gemini rejected this request. Enter the details below.',
  busy: 'Gemini is temporarily unavailable. Try again later.',
  network: 'The server couldn’t reach Gemini in time. Try again later.',
  response: 'Gemini returned an incomplete or invalid reading. Check the photo or enter the details below.',
  unreadable: 'No receipt details were clear enough. Try a clearer scan or enter the details below.',
  provider: 'The server couldn’t process this photo for Gemini. Enter the details below.',
};

export type Extraction = { state: 'ready'; draft: Reading } |
  { state: 'failed'; message?: string } |
  { state: 'reading' | 'processing' | 'limited' | 'confirmed' | 'unavailable' };

export async function readReceipt(db: SupabaseClient, receiptId: string, retry: boolean): Promise<Extraction> {
  try {
    const { data, error } = await db.functions.invoke('extract-receipt', {
      body: { receiptId, retry }, timeout: 52000,
    });
    if (!error && data) {
      if (data.state === 'ready' && data.draft) return { state: 'ready', draft: data.draft };
      if (data.state === 'failed' && typeof data.reason === 'string' && Object.hasOwn(failures, data.reason)) {
        return { state: 'failed', message: failures[data.reason as keyof typeof failures] };
      }
      if (['processing','failed','limited','confirmed'].includes(data.state)) return { state: data.state };
    }
  } catch {
    // An offline or unconfigured function must leave the form usable.
  }
  return { state: 'unavailable' };
}

export function fillUntouched(form: Draft, reading: Reading, touched: ReadonlySet<keyof Draft>): Draft {
  const next = { ...form };
  if (!touched.has('merchant') && reading.merchant) next.merchant = reading.merchant;
  if (!touched.has('date') && reading.date) next.date = reading.date;
  if (!touched.has('amount') && reading.currency === 'CAD' && reading.total !== null) {
    next.amount = decimal(reading.total);
  }
  return next;
}
