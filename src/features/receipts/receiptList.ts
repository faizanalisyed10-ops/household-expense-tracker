import type { Receipt } from './receiptStorage';
import type { Member } from '../households/dashboard';
import { uploaderName } from '../households/dashboard.ts';

export const filters = ['All', 'Mine', 'This month'] as const;
export type Filter = typeof filters[number];

export function receiptList(rows: Receipt[], user: string, members: Member[], filter: Filter, query: string, now: Date) {
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const needle = query.trim().toLocaleLowerCase();
  return rows.flatMap(row => {
    const date = new Date(row.created_at);
    if (filter === 'Mine' && row.uploader_id !== user) return [];
    if (filter === 'This month' && (date.getFullYear() !== now.getFullYear() || date.getMonth() !== now.getMonth())) return [];

    const day = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    const group = date.toDateString() === now.toDateString() ? 'Today' :
      date.toDateString() === yesterday.toDateString() ? 'Yesterday' : day;
    const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    const name = uploaderName(row.uploader_id, user, members);
    const nickname = members.find(member => member.user_id === row.uploader_id)?.nickname ?? '';
    if (needle && ![day, group, time, name, nickname].some(value => value.toLocaleLowerCase().includes(needle))) return [];
    return [{ row, day, group, time, name }];
  });
}
