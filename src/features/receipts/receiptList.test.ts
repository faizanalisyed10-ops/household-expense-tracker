import assert from 'node:assert/strict';
import test from 'node:test';
import { receiptList, type Filter } from './receiptList.ts';

const now = new Date(2026, 0, 1, 14);
const rows = [
  { id: 'one', object_path: 'private', created_at: '2026-01-01T12:00:00', uploader_id: 'a' },
  { id: 'two', object_path: 'private', created_at: '2025-12-31T23:59:00', uploader_id: 'b' },
  { id: 'three', object_path: 'private', created_at: '2025-12-20T21:09:00', uploader_id: 'c' },
];
const members = [{ user_id: 'a', nickname: 'Alex' }, { user_id: 'b', nickname: 'Sam' }];
const find = (filter: Filter, q = '') => receiptList(rows, 'a', members, filter, q, now);

test('receipt date grouping and filters handle local midnight across years', () => {
  assert.equal(find('All')[1].group, 'Yesterday');
  assert.equal(find('All', 'today')[0].row.id, 'one');
  assert.equal(find('All', '2025').length, 2);
  assert.deepEqual(find('This month').map(entry => entry.row.id), ['one']);
});

test('receipt search uses names and dates, never paths, and respects the active filter', () => {
  assert.equal(find('All', '  sAm ')[0].row.id, 'two');
  assert.equal(find('Mine', 'Sam').length, 0);
  assert.equal(find('Mine', 'Alex')[0].name, 'You');
  assert.equal(find('All')[2].name, 'Former member');
  assert.equal(find('All', 'private').length, 0);
});
