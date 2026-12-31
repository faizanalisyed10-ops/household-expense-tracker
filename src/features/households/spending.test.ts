import assert from 'node:assert/strict';
import test from 'node:test';
import type { Expense } from '../expenses/ledger.ts';
import { compareMonths, spendingGroups } from './spending.ts';

const first: Expense = { id:'1', merchant:'Corner Market', amount_minor:483, currency:'CAD',
  purchased_on:'2026-12-26', category:'Groceries', creator_id:'a', receipt_id:'receipt', notes:null };
const members = [{user_id:'a',nickname:'Alex'},{user_id:'b',nickname:'Sam'},{user_id:'c',nickname:'Jo'}];

test('all breakdowns reconcile shared cents and retain the matching purchases in ledger order', () => {
  const rows: Expense[] = [
    first,
    {...first,id:'2',merchant:'  CORNER   market ',amount_minor:100,creator_id:'b',receipt_id:null},
    {...first,id:'3',merchant:'Corner Market #2',amount_minor:200,category:'Dining',creator_id:'b'},
  ];
  const groups = spendingGroups(rows,members,'a');
  for (const list of Object.values(groups)) {
    assert.equal(list.reduce((sum,group) => sum+group.total,0),783);
    assert.deepEqual(list.flatMap(group => group.rows.map(row => row.id)).sort(),['1','2','3']);
  }
  assert.deepEqual(groups.people.map(g => [g.label,g.total]),[['You',483],['Sam',300],['Jo',0]]);
  assert.deepEqual(groups.categories.map(g => [g.label,g.total]),[['Groceries',583],['Dining',200]]);
  assert.deepEqual(groups.merchants.map(g => g.label),['Corner Market','Corner Market #2']);
  assert.deepEqual(groups.merchants[0].rows,rows.slice(0,2));
});

test('duplicate nicknames and former members retain separate attribution', () => {
  const people = ['alpha','beta','former1','departed'].map((id,i) => ({...first,id,creator_id:id,amount_minor:i+1}));
  const roster = people.slice(0,2).map(row => ({user_id:row.creator_id,nickname:'Sam'}));
  const result = spendingGroups(people,roster,'viewer').people;
  assert.equal(new Set(result.map(g => g.label)).size,4);
  assert.deepEqual(result.map(g => g.total),[4,3,2,1]);
  assert.match(result[0].label,/Former member/);
});

test('comparisons show a signed cent difference and handle a zero baseline', () => {
  assert.deepEqual(compareMonths(500,400),{difference:100,percent:25});
  assert.deepEqual(compareMonths(200,300),{difference:-100,percent:33.3});
  assert.deepEqual(compareMonths(100,100),{difference:0,percent:0});
  assert.deepEqual(compareMonths(0,100),{difference:-100,percent:100});
  assert.deepEqual(compareMonths(300,0),{difference:300,percent:null});
  assert.deepEqual(compareMonths(0,0),{difference:0,percent:null});
});
