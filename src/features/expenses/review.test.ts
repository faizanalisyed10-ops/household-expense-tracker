import assert from 'node:assert/strict';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { reviewPurchase, suggestCategory } from './review.ts';
import { lineWarnings, selectAll } from './items.ts';
import { photoWarning } from '../receipts/photoQuality.ts';
import { validateExtraction } from '../../../supabase/functions/extract-receipt/validation.ts';

test('consistent corrections outrank AI and mixed retailers use the current purchase', () => {
  assert.deepEqual(suggestCategory({category:'Health',consistent:true},'Shopping'),
    {category:'Health',source:'Household history'});
  assert.equal(suggestCategory({category:'Health',consistent:false},'Groceries')?.category,'Groceries');
  assert.equal(suggestCategory({category:'Housing'})?.category,'Housing');
  assert.equal(suggestCategory(undefined),undefined);
});

test('review passes only household and purchase criteria and uses fixed warning messages', async () => {
  const db = createClient('https://example.supabase.co','sb_publishable_test',{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global:{fetch:async (url,init) => {
      assert.equal(new URL(String(url)).pathname,'/rest/v1/rpc/expense_review');
      const body = JSON.parse(String(init?.body));
      assert.equal(body.h,'A');
      assert.equal(body.target,'id');
      assert.equal(body.shop,'Shop');
      if (body.cents === null) return Response.json({category:'Bad',match:null});
      if (body.cents === 100) return Response.json({}, {status:403});
      assert.equal(body.bought,'2026-12-29');
      return Response.json({category:'Dining',consistent:true,match:'time'});
    }},
  });
  const history = await reviewPurchase(db,'A','id',' Shop ');
  assert.equal(history.category,undefined);
  const check = await reviewPurchase(db,'A','id','Shop','2026-12-29',200);
  assert.equal(check.category,'Dining');
  assert.match(check.warning!,/time/);
  await assert.rejects(reviewPurchase(db,'A','id','Shop','2026-12-29',100),/unavailable/);
});

test('receipt metadata and category are validated, with pack sizes and weighed goods counted once', () => {
  const raw = {merchant:'Test',currency:'CAD',receiptNumber:'abc-123',purchaseTime:'13:20',
    suggestedCategory:'Groceries',items:['3 for','3 kg','3 pack'].map(quantityMark =>
      ({name:'Apples',amount:'3.00',quantity:3,quantityMark}))};
  const result = validateExtraction(raw);
  assert.equal(result.suggestedCategory,'Groceries');
  assert.equal(result.receiptNumber,'ABC-123');
  assert.equal(result.purchaseTime,'13:20');
  assert.deepEqual(result.items?.map(item=>item.quantity),[3,1,1]);
  const invalid = validateExtraction({...raw,suggestedCategory:'Invalid',purchaseTime:'25:70',receiptNumber:'1234567890123456'});
  assert.equal(invalid.suggestedCategory,undefined);
  assert.equal(invalid.purchaseTime,undefined);
  assert.equal(invalid.receiptNumber,undefined);
});

test('only suspicious repeats and quantities are flagged and exclusions keep original receipt checks', () => {
  const milk = {name:'Milk',quantity:1,amount:100,tax:0};
  const basket = selectAll([milk,milk,{...milk,name:'Cereal',quantity:2,amount:300}],500,0,0);
  assert.deepEqual(lineWarnings(basket,4),['','','']);
  basket.items[0].included = 0;
  assert.deepEqual(lineWarnings(basket,4),['','','']);
  assert.match(lineWarnings(basket,3)[2],/quantity/);
  assert.match(lineWarnings({...basket,total:400})[0],/repeated/);
  assert.match(lineWarnings({...basket,total:200})[2],/extra/);
});

test('the preflight suggests better light, focus or framing and tolerates unavailable native checks', () => {
  const normal = {light:160,shortSide:800,detail:10,edgeDensity:0.03,borderDensity:0.01};
  assert.equal(photoWarning(normal),'');
  assert.equal(photoWarning(null),'');
  assert.match(photoWarning({...normal,light:45}),/dark/);
  assert.match(photoWarning({...normal,detail:2}),/blurry/);
  assert.match(photoWarning({...normal,borderDensity:0.14}),/cut off/);
});
