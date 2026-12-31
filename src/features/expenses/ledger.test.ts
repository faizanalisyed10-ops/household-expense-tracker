import assert from 'node:assert/strict';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { decimal, latestPurchaseDate, money, readMonth, readPreviousMonths, saveExpense, validate, type Draft } from './ledger.ts';

const draft: Draft = { merchant: ' Cafe ', category: 'Dining', amount: '1.05', date: '2024-02-29', notes: ' ' };

test('confirmation converts CAD directly to integer cents and checks calendar dates', () => {
  for (const [input, cents] of [['1.05', 105], ['0,1', 10], ['0.29', 29], ['21474836.47', 2147483647]] as const) {
    const row = validate({ ...draft, amount: input });
    assert.deepEqual(row, { merchant: 'Cafe', amount_minor: cents, category: 'Dining', purchased_on: draft.date, notes: null });
  }
  for (const amount of ['1.001','1,000','-4','0','1e3','21474836.48','']) {
    assert.equal(typeof validate({ ...draft, amount }), 'string');
  }
  for (const change of [{ merchant: '  ' }, { date: '2023-02-29' }, { date: '9999-12-31' }, { category: '' as const }, { notes:'a'.repeat(501) }]) {
    assert.equal(typeof validate({ ...draft, ...change }), 'string');
  }
  assert.equal(money(1234567), '$12,345.67');
  assert.equal(decimal(1), '0.01');
});

function client(fetch: typeof globalThis.fetch) {
  return createClient('https://example.supabase.co', 'sb_publishable_test', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch },
  });
}

test('monthly spending uses all pages of confirmed expenses by purchase date across a year boundary', async () => {
  const db = client(async url => {
    const request = new URL(String(url));
    assert.equal(request.pathname, '/rest/v1/expenses');
    assert.equal(request.searchParams.get('household_id'), 'eq.A');
    assert.deepEqual(request.searchParams.getAll('purchased_on'), ['gte.2026-12-01', 'lt.2027-01-01']);
    const second = request.searchParams.get('offset') === '1';
    return Response.json([{ id: second ? 'second' : 'first', currency: 'CAD', amount_minor: second ? 10 : 20, purchased_on: '2026-12-31' }],
      { headers: { 'Content-Range': second ? '1-1/2' : '0-0/2' } });
  });
  const summary = await readMonth(db, 'A', new Date(2026, 11, 14));
  assert.equal(summary?.total, 30);
  assert.equal(summary?.days[30], 30);
});

test('the trend reads five full preceding months across years, with empty months and leap day', async () => {
  const db = client(async url => {
    const request = new URL(String(url));
    assert.equal(request.pathname,'/rest/v1/expenses');
    const params = request.searchParams;
    assert.equal(params.get('select'),'id,purchased_on,currency,amount_minor');
    assert.equal(params.get('household_id'),'eq.B');
    assert.equal(params.get('order'),'purchased_on.desc,created_at.desc,id.desc');
    assert.deepEqual(params.getAll('purchased_on'), ['gte.2023-10-01','lt.2024-03-01']);
    const offset = Number(params.get('offset'));
    const dates = ['2024-02-29','2024-02-01','2023-10-01'];
    return Response.json([{id:String(offset), purchased_on:dates[offset], currency:'CAD',amount_minor:101+offset}],
      {headers:{'Content-Range':offset + '-' + offset + '/3'}});
  });
  const history = await readPreviousMonths(db,'B',new Date(2024,2,31));
  assert.deepEqual(history.map(row => row.total),[103,0,0,0,203]);
  assert.deepEqual(history.map(row => row.date.getMonth()),[9,10,11,0,1]);
  assert.equal(history[0].date.getFullYear(),2023);
  assert.equal(history[4].date.getFullYear(),2024);
});

test('history distinguishes no activity from denial, invalid money and inconsistent pages', async () => {
  const month = new Date(2026,0,1);
  const empty = client(async () => Response.json([],{headers:{'Content-Range':'*/0'}}));
  assert.deepEqual((await readPreviousMonths(empty,'A',month)).map(row => row.total),[0,0,0,0,0]);
  const denied = client(async () => Response.json({code:'42501'},{status:403}));
  await assert.rejects(readPreviousMonths(denied,'A',month),/unavailable/);
  const row = {id:'one',purchased_on:'2025-12-29',currency:'CAD',amount_minor:201};
  for (const invalid of [{currency:'USD'},{amount_minor:1.1},{amount_minor:0},{purchased_on:'2026-01-01'}]) {
    const db = client(async () => Response.json([{...row,...invalid}],{headers:{'Content-Range':'0-0/1'}}));
    await assert.rejects(readPreviousMonths(db,'A',month),/Invalid/);
  }
  const duplicate = client(async () => Response.json([row],{headers:{'Content-Range':'0-0/2'}}));
  await assert.rejects(readPreviousMonths(duplicate,'A',month),/changed/);
  const changed = client(async url => new URL(String(url)).searchParams.get('offset') === '0'
    ? Response.json([row],{headers:{'Content-Range':'0-0/2'}})
    : Response.json([],{headers:{'Content-Range':'*/1'}}));
  await assert.rejects(readPreviousMonths(changed,'A',month),/changed/);
});

test('the empty-month shortcut requests only the latest purchase date in the active household', async () => {
  const db = client(async url => {
    const request = new URL(String(url));
    assert.equal(request.pathname,'/rest/v1/expenses');
    assert.equal(request.searchParams.get('select'),'purchased_on');
    assert.equal(request.searchParams.get('household_id'),'eq.A');
    assert.equal(request.searchParams.get('order'),'purchased_on.desc');
    assert.equal(request.searchParams.get('limit'),'1');
    return Response.json([{purchased_on:'2022-11-23'}]);
  });
  assert.equal(await latestPurchaseDate(db,'A'),'2022-11-23');
  assert.equal(await latestPurchaseDate(client(async () => Response.json([])),'A'),undefined);
  const denied = client(async () => Response.json({code:'42501'},{status:403}));
  await assert.rejects(latestPurchaseDate(denied,'A'),/unavailable/);
});

test('manual retry repeats its key without sending household role, currency or creator', async () => {
  const values = validate(draft);
  if (typeof values === 'string') throw Error(values);
  let attempts = 0;
  const db = client(async (url, init) => {
    if (String(url).includes('/rpc/')) {
      attempts++;
      assert.deepEqual(JSON.parse(String(init?.body)), { h: 'A', request_key: 'key', receipt: null,
        description: 'Cafe', purchase_date: '2024-02-29', cents: 105, expense_category: 'Dining', memo: null });
      return Response.json('id');
    }
    return attempts === 1 ? Response.json({}, {status:403}) : Response.json({ id:'id', ...values });
  });
  await assert.rejects(saveExpense(db, 'A', values, 'key'));
  assert.equal((await saveExpense(db, 'A', values, 'key'))?.id, 'id');
});

test('only a missing migration falls back to receipt activity, never a permission error', async () => {
  const db = (code: string) => client(async () => Response.json({ code }, { status: 403 }));
  assert.equal(await readMonth(db('PGRST205'), 'A', new Date()), null);
  await assert.rejects(readMonth(db('42501'), 'A', new Date()), /unavailable/);
});
