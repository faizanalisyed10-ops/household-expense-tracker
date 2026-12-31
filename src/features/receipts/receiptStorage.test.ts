import assert from 'node:assert/strict';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { imageType, maxBytes, uploadReceipt, deleteReceipt } from './receiptStorage.ts';

const jpeg = new Uint8Array([255,216,255,224]).buffer;
test('image signature and size checks before upload', () => {
  assert.equal(imageType(jpeg),'image/jpeg');
  assert.equal(imageType(new Uint8Array([137,80,78,71,13,10,26,10]).buffer),'image/png');
  assert.equal(imageType(new ArrayBuffer(0)),null);
  assert.equal(imageType(new Uint8Array([71,73,70]).buffer),null);
  const large = new Uint8Array(maxBytes + 1);
  large.set(new Uint8Array(jpeg));
  assert.equal(imageType(large.buffer),null);
});

test('retry keeps the assigned path, verifies a conflict and deletes bytes before metadata', async () => {
  const requests: string[] = [];
  const row = {id:'photo', object_path:'home/photo.jpg', created_at:'today', uploader_id:'user'};
  let verified = false;
  const db = createClient('https://example.supabase.co','sb_publishable_test',{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global:{fetch: async (url, init) => {
      const path = new URL(String(url)).pathname;
      requests.push(path);
      if (path === '/rest/v1/receipts') return Response.json(row);
      if (path.endsWith('/photo.jpg')) {
        assert.equal(new Headers(init?.headers).get('x-upsert'),'false');
        return Response.json({message:'Already exists'}, {status:409});
      }
      if (path.endsWith('receipt_history')) return Response.json(verified ? [row] : []);
      if (path.endsWith('forget_receipt')) return Response.json(true);
      return Response.json([]);
    }},
  });
  const attempt = {current:null};
  const send = () => uploadReceipt(db,'home',jpeg,attempt,() => {});
  await assert.rejects(send());
  verified = true;
  await send();
  await deleteReceipt(db,row);
  assert.deepEqual(requests,[
    '/rest/v1/receipts',
    '/storage/v1/object/receipts/home/photo.jpg','/rest/v1/rpc/receipt_history',
    '/storage/v1/object/receipts/home/photo.jpg','/rest/v1/rpc/receipt_history',
    '/storage/v1/object/receipts','/rest/v1/rpc/forget_receipt',
  ]);
});
