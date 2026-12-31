import type { Expense } from '../expenses/ledger.ts';
import { uploaderName, type Member } from './dashboard.ts';

export type SpendingGroup = { key: string; label: string; total: number; rows: Expense[] };

// The ledger amount already includes just the confirmed household share.
export function spendingGroups(rows: Expense[], members: Member[], user: string) {
  const people = new Map<string, SpendingGroup>();
  const categories = new Map<string, SpendingGroup>();
  const merchants = new Map<string, SpendingGroup>();

  function add(groups: Map<string, SpendingGroup>, key: string, label: string, row?: Expense) {
    const group: SpendingGroup = groups.get(key) ?? { key, label, total: 0, rows: [] };
    if (row) {
      group.total += row.amount_minor;
      group.rows.push(row);
    }
    groups.set(key, group);
  }

  for (const member of members) {
    add(people, member.user_id, uploaderName(member.user_id, user, members));
  }
  for (const row of rows) {
    add(people, row.creator_id, uploaderName(row.creator_id, user, members), row);
    add(categories, row.category, row.category, row);
    const merchant = row.merchant.trim().replace(/\s+/g, ' ');
    add(merchants, merchant.toLowerCase(), merchant, row);
  }
  // A nickname can belong to multiple people, including former members.
  const labels = new Map<string, number>();
  for (const { label } of people.values()) labels.set(label, (labels.get(label) ?? 0) + 1);
  for (const person of people.values()) {
    if (labels.get(person.label)! > 1) person.label += ' · ' + person.key.slice(0,6);
  }
  const ranked = (groups: Map<string, SpendingGroup>) =>
    [...groups.values()].sort((a,b) => b.total - a.total || a.label.localeCompare(b.label));
  return { people: ranked(people), categories: ranked(categories), merchants: ranked(merchants) };
}

export function compareMonths(total: number, previous: number) {
  const difference = total - previous;
  return {
    difference,
    percent: previous ? Math.round(Math.abs(difference) / previous * 1000) / 10 : null,
  };
}
