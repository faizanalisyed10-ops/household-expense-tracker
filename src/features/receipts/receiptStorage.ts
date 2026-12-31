import type { SupabaseClient } from '@supabase/supabase-js';

export const maxBytes = 10 * 1024 * 1024;
export type Receipt = { id: string; object_path: string; created_at: string; uploader_id: string };
export type Reservation = Pick<Receipt, 'id' | 'object_path'>;

export function imageType(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length > maxBytes) return null;
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if ([137,80,78,71,13,10,26,10].every((b,i) => b === bytes[i])) return 'image/png';
  return null;
}

export async function history(db: SupabaseClient, household: string): Promise<Receipt[]> {
  const { data, error } = await db.rpc('receipt_history', { h: household });
  if (error) throw error;
  return data;
}

export async function uploadReceipt(db: SupabaseClient, household: string, bytes: ArrayBuffer,
  attempt: { current: Reservation | null }, progress: (stage: string) => void) {
  const mime = imageType(bytes);
  if (!mime) throw new Error('format');
  if (!attempt.current) {
    progress('Preparing upload…');
    const { data, error } = await db.from('receipts').insert({ household_id: household, mime })
      .select('id,object_path').single();
    if (error || !data) throw new Error('reservation');
    attempt.current = data;
  }
  const row = attempt.current;
  progress('Uploading receipt…');
  // Do not overwrite an existing object, even when retrying a lost response.
  const { error } = await db.storage.from('receipts').upload(row.object_path, bytes,
    { contentType: mime, upsert: false, cacheControl: '0' });
  progress('Checking upload…');
  const { data, error: checkError } = await db.rpc('receipt_history', { h: household })
    .eq('id', row.id).maybeSingle();
  if (checkError || !data) throw error ?? new Error('unverified');
}

export async function deleteReceipt(db: SupabaseClient, row: Receipt) {
  const { error } = await db.storage.from('receipts').remove([row.object_path]);
  if (error) throw error;
  const result = await db.rpc('forget_receipt', { receipt_id: row.id });
  if (result.error || !result.data) throw new Error('cleanup');
}

export async function downloadReceipt(db: SupabaseClient, row: Receipt): Promise<string> {
  const { data, error } = await db.storage.from('receipts').download(row.object_path, {}, { cache: 'no-store' });
  if (error || !data || data.size > maxBytes) throw new Error('download');
  // Keep only the open image in memory. Never pass a token or remote URL to Image.
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read'));
    reader.onload = () => {
      const value = reader.result;
      if (typeof value !== 'string' || !/^data:image\/(jpeg|png);base64,/.test(value)) {
        reject(new Error('format'));
      } else resolve(value);
    };
    reader.readAsDataURL(data);
  });
}
