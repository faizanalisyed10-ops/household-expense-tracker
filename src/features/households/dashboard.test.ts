import assert from 'node:assert/strict';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { activeHousehold, breakdown, dashboardMonth, monthSummary, type DashboardMonths } from './dashboard.ts';

const a = { id: 'a', name: 'Home', currency: 'CAD', owner_id: 'member' };
const b = { ...a, id: 'b' };

test('one household opens directly, multiple households need a known selection', () => {
  assert.equal(activeHousehold([]), undefined);
  assert.equal(activeHousehold([a]), a);
  assert.equal(activeHousehold([a, b]), undefined);
  assert.equal(activeHousehold([a, b], 'b'), b);
  assert.equal(activeHousehold([a], 'b'), undefined);
});

function client(fetch: typeof globalThis.fetch) {
  return createClient('https://example.supabase.co', 'sb_publishable_test', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch },
  });
}

test('Home keeps a past purchase month while Insights starts in the local upload month', () => {
  const now = new Date(2026,11,26);
  const selected: DashboardMonths = {home:'2022-11-01'};
  assert.deepEqual(dashboardMonth(selected.home,now),new Date(2022,10,1));
  assert.deepEqual(dashboardMonth(selected.insights,now),new Date(2026,11,1));
  selected.insights = '2025-12-31';
  assert.deepEqual(dashboardMonth(selected.insights,now),new Date(2025,11,1));
  assert.deepEqual(dashboardMonth(selected.home,now),new Date(2022,10,1));
});

test('Insights requests three recent uploads for the selected household and counts the full local month', async () => {
  const rows = [{ id: 'new' }, { id: 'second' }, { id: 'third' }].map(row => ({
    ...row, created_at: '2026-12-15T12:30:00', uploader_id: 'first',
  }));
  const db = client(async (url, init) => {
    const request = new URL(String(url));
    assert.equal(request.pathname, '/rest/v1/rpc/receipt_history');
    assert.deepEqual(JSON.parse(String(init?.body)), { h: 'b' });
    assert.deepEqual(request.searchParams.getAll('created_at'), [
      'gte.' + new Date(2026, 11, 1).toISOString(),
      'lt.' + new Date(2027, 0, 1).toISOString(),
    ]);
    assert.equal(request.searchParams.get('order'), 'created_at.desc,id.desc');
    const offset = request.searchParams.get('offset');
    if (offset) {
      assert.equal(offset, '3');
      assert.equal(request.searchParams.get('limit'), '9');
      assert.equal(request.searchParams.get('select'), 'id,created_at,uploader_id');
      return Response.json(Array.from({length:9},(_,i) => ({ id:String(i),created_at: '2026-12-11T14:00:00', uploader_id: 'second' })));
    }
    assert.equal(request.searchParams.get('limit'), '3');
    assert.match(new Headers(init?.headers).get('Prefer') ?? '', /count=exact/);
    return Response.json(rows, { headers: { 'Content-Range': '0-2/12' } });
  });
  const result = await monthSummary(db, 'b', new Date(2026, 11, 31, 23, 59));
  assert.equal(result.count, 12);
  assert.deepEqual(result.latest, rows);
  assert.equal(result.days[14], 3);
  assert.equal(result.days[10], 9);
  assert.deepEqual(result.people, [['second', 9], ['first', 3]]);
});

test('five uploads can be paged when the RPC must return every sort column', async () => {
  const rows = Array.from({length:5},(_,i) => ({id:String(5-i),created_at:'2026-12-26T17:00:00',uploader_id:'a'}));
  const db = client(async url => {
    const params = new URL(String(url)).searchParams;
    const select = params.get('select')?.split(',');
    const order = params.get('order')!.split(',').map(field => field.split('.')[0]);
    if (select && order.some(column => !select.includes(column))) {
      return Response.json({message:'Missing sort column'}, {status:400});
    }
    const start = Number(params.get('offset'));
    const page = rows.slice(start,start + Number(params.get('limit')));
    return Response.json(page,{status:206,headers:{'Content-Range':start ? '3-4/5' : '0-2/5'}});
  });
  const summary = await monthSummary(db,'a',new Date(2026,11,1));
  assert.equal(summary.count,5);
  assert.equal(summary.latest.length,3);
  assert.equal(summary.days[25],5);
  assert.deepEqual(summary.people,[['a',5]]);
});

test('empty results show zero while permission failures do not look like an empty month', async () => {
  const empty = client(async () => Response.json([], { headers: { 'Content-Range': '*/0' } }));
  assert.equal((await monthSummary(empty, 'a', new Date())).count, 0);
  const denied = client(async () => Response.json({ message: 'denied' }, { status: 403 }));
  await assert.rejects(monthSummary(denied, 'a', new Date()), /unavailable/);
});

test('daily totals use the local calendar including leap days and empty dates', () => {
  const { days } = breakdown([
    { created_at: '2024-02-29T23:58:00', uploader_id: 'a' },
    { created_at: '2024-02-01T00:02:00', uploader_id: 'a' },
  ], new Date(2024, 1, 1));
  assert.equal(days.length, 29);
  assert.equal(days[28], 1);
  assert.equal(days[0], 1);
  assert.equal(days[14], 0);
});
