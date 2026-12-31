// The provider returns decimal strings. Never turn financial amounts into floats.
function cents(value: unknown) {
  if (typeof value !== 'string') return null;
  const parts = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(value);
  if (!parts) return null;
  const amount = Number(parts[1]) * 100 + Number((parts[2] ?? '').padEnd(2, '0'));
  return amount <= 2147483647 ? amount : null;
}

function purchaseDate(value: unknown, now: Date) {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) return null;
  return parsed.getTime() <= now.getTime() + 86400000 ? value : null;
}

// Only resolve short dates that lack printed format evidence. Never move a
// clearly dated older purchase into the current year.
function resolveDate(input: Record<string, unknown>, now: Date) {
  const iso = purchaseDate(input.date, now);
  if (input.unlabeledDate == null) return iso;
  if (typeof input.unlabeledDate !== 'string') return null;
  const parts = /^(\d{2})[ ./-](\d{2})[ ./-](\d{2})$/.exec(input.unlabeledDate.trim());
  if (!parts) return null;
  const [, a, b, c] = parts;
  const today = now.toISOString().slice(0, 10);
  const candidates = new Set([
    '20' + a + '-' + b + '-' + c,
    '20' + c + '-' + b + '-' + a,
    '20' + c + '-' + a + '-' + b,
  ].filter(date => date <= today && purchaseDate(date, now)));
  if (candidates.size === 1) return [...candidates][0];
  const recent = [...candidates].filter(date => Date.parse(today) - Date.parse(date) <= 365 * 86400000);
  return recent.length === 1 ? recent[0] : null;
}

// A price or pack size alone cannot establish how many units were purchased.
// Keep the marker out of the saved draft. The user still checks the photo.
function checkedQuantity(quantity: number, mark: unknown) {
  if (quantity === 1 || typeof mark !== 'string' || mark.length > 24) return 1;
  const match = /^(?:qty\s*[:=]?\s*|[x×]\s*)?(\d{1,3})(?:\s*(?:[@x×]|for))?$/i.exec(mark.trim());
  return match && Number(match[1]) === quantity ? quantity : 1;
}

function products(raw: unknown) {
  if (!Array.isArray(raw) || !raw.length || raw.length > 150) return null;
  const items = [];
  for (const row of raw) {
    const name = typeof row?.name === 'string' ? row.name.trim() : '';
    const amount = cents(row?.amount);
    const tax = cents(row?.tax);
    if (!name || name.length > 120 || /[\p{Cc}\p{Cf}]/u.test(name) ||
        !Number.isInteger(row.quantity) || row.quantity < 1 || row.quantity > 999 ||
        amount === null || (row.tax != null && tax === null)) continue;
    items.push({ name, quantity: checkedQuantity(row.quantity, row.quantityMark), amount, tax });
  }
  return items;
}

export function validateExtraction(raw: unknown, now = new Date()) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('Invalid response');
  const input = raw as Record<string, unknown>;
  const name = typeof input.merchant === 'string' ? input.merchant.trim() : '';
  const merchant = name && name.length <= 120 && !/[\p{Cc}\p{Cf}]/u.test(name) ? name : null;
  const date = resolveDate(input, now);
  const currency = typeof input.currency === 'string' && /^[A-Z]{3}$/.test(input.currency) ? input.currency : null;
  const total = cents(input.total) || null;
  if (!merchant && !date && !(total && currency === 'CAD')) throw Error('No readable fields');

  // Keep only the allowed fields. Amounts in other currencies must never be treated as CAD.
  const subtotal = currency === 'CAD' ? cents(input.subtotal) : null;
  const tax = currency === 'CAD' ? cents(input.tax) : null;
  const items = currency === 'CAD' ? products(input.items) : null;
  const discount = cents(input.discount);
  const count = input.printedItemCount;
  const choices = ['Groceries','Dining','Transportation','Housing','Utilities',
    'Shopping','Health','Entertainment','Other'] as const;
  const category = choices.find(choice => choice === input.suggestedCategory);
  const time = input.purchaseTime;
  const number = typeof input.receiptNumber === 'string' ? input.receiptNumber.trim().toUpperCase() : '';
  return {
    ...(category ? { suggestedCategory: category } : {}),
    ...(typeof time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) ? { purchaseTime: time } : {}),
    ...(/^[A-Z0-9-]{3,32}$/.test(number) && /\d/.test(number) && number.replace(/\D/g,'').length < 13
      ? { receiptNumber: number } : {}),
    ...(currency === 'CAD' && typeof count === 'number' && Number.isInteger(count) &&
      count > 0 && count <= 150 * 999 ? { printedItemCount: count } : {}),
    ...(items?.length ? { items, discount } : {}),
    ...(currency === 'CAD' && Array.isArray(input.items) && input.items.length !== (items?.length ?? 0)
      ? { incompleteItems: true } : {}),
    merchant, date, currency, subtotal, tax, total: currency === 'CAD' ? total : null,
    mismatch: subtotal !== null && tax !== null && total !== null && subtotal + tax !== total && subtotal - (discount ?? 0) + tax !== total,
  };
}

type Reading = ReturnType<typeof validateExtraction>;

export function discrepancies(draft: Reading) {
  const problems: string[] = [];
  if (draft.mismatch) problems.push('subtotal, tax and discount');
  if (draft.currency !== 'CAD') return problems;
  const lines = draft.items ?? [];
  const units = lines.reduce((sum,line) => sum + line.quantity,0);
  const net = lines.reduce((sum,line) => sum + line.amount,0) - (draft.discount ?? 0);
  const knownTax = lines.reduce((sum,line) => sum + (line.tax ?? 0),0);
  if (draft.printedItemCount && units !== draft.printedItemCount) problems.push('unit count and repeated charges');
  if (lines.length && draft.total !== null && net + (draft.tax ?? 0) !== draft.total) problems.push('line prices and total');
  if (lines.length && draft.tax !== null && (knownTax > draft.tax ||
    (lines.every(line => line.tax !== null) && knownTax !== draft.tax))) problems.push('line taxes');
  return problems;
}

export function improvedReading(first: Reading, second: Reading) {
  // Never resolve a mismatch by losing evidence or changing the purchase.
  if (second.incompleteItems || discrepancies(second).length || !discrepancies(first).length ||
      (first.items?.length && !second.items?.length)) return false;
  for (const key of ['currency','merchant','date','total','printedItemCount','receiptNumber','purchaseTime'] as const) {
    if (first[key] != null && first[key] !== second[key]) return false;
  }
  for (const key of ['subtotal','discount','tax'] as const) {
    if (first[key] != null && second[key] == null) return false;
  }
  return true;
}
