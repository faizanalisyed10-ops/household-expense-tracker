import assert from 'node:assert/strict';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { validateExtraction } from '../../../supabase/functions/extract-receipt/validation.ts';
import { calculate, parsePrice, readSelection, selectAll } from './items.ts';
import { saveExpense } from './ledger.ts';

const milk = { name: 'Milk', quantity: 2, amount: 1000, tax: 0 };
const headphones = { name: 'Headphones', quantity: 1, amount: 2000, tax: null };
const basket = selectAll([milk,headphones],3150,250,100);

test('all units start included and personal items never count toward the shared total', () => {
  const full = calculate(basket);
  assert.equal(full.shared,3150);
  assert.equal(full.count,3);
  assert.equal(full.sharedCount,3);
  assert.equal(full.issue,'');
  const part = calculate({ ...basket, items: [{...milk,included:1},{...headphones,included:0}] });
  assert.equal(part.shared,483);
  assert.equal(part.sharedDiscount,17);
  assert.equal(part.sharedTax,0);
  assert.equal(part.sharedCount,1);
  assert.equal(part.issue,'');
});

test('unknown tax is split by value, after assigning any explicit line tax', () => {
  const selected = { ...basket,items: [
    { ...milk,tax:50,included:1 }, { ...headphones,amount:500,included:1 },
    { ...headphones,amount:1500,included:0 },
  ] };
  const result = calculate(selected);
  assert.equal(result.sharedTax,75);
  assert.equal(result.sharedDiscount,33);
  assert.equal(result.shared,1042);
  assert.equal(result.issue,'');
});

test('integer math rounds half cents up, including large proportions', () => {
  const split = {items:[{...milk,amount:201,included:1,tax:1}],discount:0,total:202,tax:1};
  assert.equal(calculate(split).shared,102);
  const large = {items:[{...milk,amount:2147483647,included:1}],discount:2147483645,total:2,tax:0};
  assert.equal(calculate(large).shared,1);
  assert.equal(parsePrice('2,99'),299);
  for (const value of ['-1','1.001','1e2','21474836.48','']) assert.equal(parsePrice(value),null);
});

test('mismatches, excess tax and an empty share require a correction', () => {
  assert.ok(calculate({ ...basket,total:3151 }).issue);
  assert.ok(calculate({ ...basket,items:basket.items.map(item=>({...item,included:0})) }).issue);
  assert.ok(calculate({ ...basket,items:basket.items.map(item=>({...item,tax:0})) }).issue);
  assert.ok(calculate({ ...basket,items:[] }).issue);
});

test('a multi-unit line counts once and identical separate purchases survive review', () => {
  const pair = {name:'Milk',quantity:2,quantityMark:'2 @',amount:'6.98',tax:'0'};
  const tea = {name:'Tea',quantity:1,amount:'2.00',tax:null};
  const draft = validateExtraction({currency:'CAD',items:[pair,tea,tea],
    subtotal:'10.98',discount:'1.00',tax:'0.52',total:'10.50'});
  assert.equal(draft.mismatch,false);
  assert.ok(draft.items && draft.total && draft.tax && draft.discount);
  const selection = selectAll(draft.items,draft.total,draft.tax,draft.discount);
  const result = calculate(selection);
  assert.equal(result.count,4);
  assert.equal(result.full,1050);
  assert.equal(result.issue,'');
  const extra = [...selection.items,selection.items[0]];
  assert.ok(calculate({...selection,items:extra}).issue);
});

test('three separate charges stay three units without an explicit matching multiplier', () => {
  const line = {name:'Milk',quantity:1,amount:'3.00',tax:'0'};
  for (const quantityMark of [null,undefined,2,'3 @','2.00','2 L','2 pack','2 for $6','x'.repeat(30)]) {
    const draft = validateExtraction({merchant:'Shop',currency:'CAD',printedItemCount:3,
      items:[line,{...line,quantity:2,quantityMark},line]});
    assert.deepEqual(draft.items?.map(item => item.quantity),[1,1,1]);
    assert.equal(draft.printedItemCount,3);
    assert.equal(calculate(selectAll(draft.items!,900,0,0),draft.printedItemCount).countMismatch,false);
  }
});

test('only matching quantity markers survive and raw marker text is discarded', () => {
  for (const quantityMark of ['2 @','2 x','2×','QTY: 2','02','×2']) {
    const draft = validateExtraction({merchant:'Shop',currency:'CAD',
      items:[{name:'Milk',quantity:2,quantityMark,amount:'10.00',tax:'0'}]});
    assert.deepEqual(draft.items,[milk]);
  }
});

test('count warning follows purchased units even when totals match or personal items are excluded', () => {
  const single = {...milk,quantity:1};
  const selection = selectAll([single,milk,single],3000,0,0);
  const result = calculate(selection,3);
  assert.equal(result.count,4);
  assert.equal(result.issue,'');
  assert.equal(result.countMismatch,true);
  selection.items[0].included = 0;
  assert.equal(calculate(selection,3).countMismatch,true);
  selection.items[1] = {...single,included:1};
  assert.equal(calculate(selection,3).countMismatch,false);
  assert.equal(calculate(selection,4).countMismatch,true);
  assert.equal(calculate(selection).countMismatch,false);
});

test('invalid and missing printed counts never create a warning', () => {
  for (const printedItemCount of [null,undefined,0,-1,2.5,'3',149851]) {
    const draft = validateExtraction({merchant:'Shop',currency:'CAD',printedItemCount});
    assert.equal(draft.printedItemCount,undefined);
    assert.equal(calculate(basket,draft.printedItemCount).countMismatch,false);
  }
});

test('model quantities, prices and tax are sanitized and private AI fields are discarded', () => {
  const line = {name:' Milk ',quantity:2,quantityMark:'2 @',amount:'10.00',tax:'0',included:0,extra:'ignore'};
  const source = {merchant:'Shop',currency:'CAD',discount:'1.00',items:[line,line]};
  const result = validateExtraction(source);
  assert.deepEqual(result.items,[milk,milk]);
  assert.equal(result.discount,100);
  assert.equal(validateExtraction({...source,currency:'USD'}).items,undefined);
  assert.equal(validateExtraction({...source,items:Array(151).fill(line)}).items,undefined);
  for (const invalid of [null, {quantity:0},{quantity:1.5},{quantity:1000},{name:' '},
    {amount:3.14},{amount:'-1.00'},{tax:'-2.00'},{name:'a'.repeat(121)}]) {
    const partial = validateExtraction({...source,items:[line,invalid && {...line,...invalid}]});
    assert.deepEqual(partial.items,[milk]);
    assert.equal(partial.incompleteItems,true);
  }
});

test('only the private RPC receives items and the database supplies the confirmed total', async () => {
  const db = createClient('https://example.supabase.co','sb_publishable_test',{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global:{fetch:async (url,init) => {
      const path = new URL(String(url));
      if (path.pathname.endsWith('/receipt_selections')) {
        assert.equal(path.searchParams.get('receipt_id'),'eq.photo');
        return Response.json([{selection:basket,revision:'v1'}]);
      }
      if (path.pathname.includes('/rpc/')) {
        assert.equal(path.pathname,'/rest/v1/rpc/save_receipt_items');
        const body = JSON.parse(String(init?.body));
        assert.equal(body.expected_revision,'v1');
        assert.equal(body.expected_expense,'expense');
        assert.equal(body.cents,undefined);
        assert.deepEqual(body.basket,basket);
        return Response.json('expense');
      }
      assert.equal(path.pathname,'/rest/v1/expenses');
      assert.equal(init?.method,'GET');
      return Response.json({id:'expense',amount_minor:3150});
    }},
  });
  const stored = await readSelection(db,'photo');
  assert.deepEqual(stored?.selection,basket);
  const row = {id:'expense',creator_id:'owner',receipt_id:'photo',currency:'CAD' as const,merchant:'Shop',
    purchased_on:'2024-02-29',category:'Shopping' as const,amount_minor:1,notes:null};
  const result = await saveExpense(db,'home',row,'key','photo',row,basket,stored?.revision);
  assert.equal(result?.amount_minor,3150);
});
