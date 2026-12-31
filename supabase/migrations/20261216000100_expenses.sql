-- Only explicitly confirmed purchases live in this table. Images stay under receipt RLS.
alter table public.receipts add constraint receipt_in_home unique (household_id, id);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id),
  creator_id uuid not null references auth.users(id),
  request_id uuid not null,
  receipt_id uuid unique,
  merchant text not null check (char_length(merchant) between 1 and 120 and merchant ~ '[^[:space:]]'),
  -- Allow the local date in time zones ahead of UTC.
  purchased_on date not null check (purchased_on between date '0001-01-01' and
    (statement_timestamp() at time zone 'UTC')::date + 1),
  amount_minor integer not null check (amount_minor > 0),
  currency text not null check (currency = 'CAD'),
  category text not null check (category in ('Groceries','Dining','Transportation','Housing',
    'Utilities','Shopping','Health','Entertainment','Other')),
  notes text check (char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  unique (household_id, creator_id, request_id),
  foreign key (household_id, receipt_id) references public.receipts(household_id, id)
    on delete set null (receipt_id)
);
create index expenses_by_month on public.expenses(household_id, purchased_on desc, id desc);
alter table public.expenses enable row level security;
revoke all on public.expenses from public, anon, authenticated;
grant select, delete, update (merchant, purchased_on, amount_minor, category, notes)
  on public.expenses to authenticated;

create policy read_expenses on public.expenses for select to authenticated
  using (household_private.is_member(household_id));

-- The column grants above make the ownership, currency and receipt link immutable.
create policy edit_expenses on public.expenses for update to authenticated using (
  household_private.is_member(household_id) and (creator_id = auth.uid() or exists (
    select from public.households h where h.id = household_id and h.owner_id = auth.uid()
  ))
);
create policy delete_expenses on public.expenses for delete to authenticated using (
  household_private.is_member(household_id) and (creator_id = auth.uid() or exists (
    select from public.households h where h.id = household_id and h.owner_id = auth.uid()
  ))
);

-- The only insert path. Lock the caller's membership and any linked receipt
-- through commit. Never accept a creator, currency or object path from the app.
create function public.confirm_expense(
  h uuid, request_key uuid, receipt uuid, description text, purchase_date date,
  cents integer, expense_category text, memo text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  saved uuid;
  reporting_currency text;
begin
  select home.currency into reporting_currency
    from public.household_members m join public.households home on home.id = m.household_id
    where m.household_id = h and m.user_id = caller for key share of m;
  if not found then raise insufficient_privilege; end if;

  if receipt is not null then
    perform 1 from public.receipts r
      join public.households home on home.id = r.household_id
      join storage.objects o on o.bucket_id = 'receipts' and o.name = r.object_path
      where r.id = receipt and r.household_id = h
        and (r.uploader_id = caller or home.owner_id = caller)
      for update of r;
    if not found then raise insufficient_privilege; end if;
  end if;

  insert into public.expenses (household_id, creator_id, request_id, receipt_id,
      merchant, purchased_on, amount_minor, currency, category, notes)
    values (h, caller, request_key, receipt, btrim(description), purchase_date,
      cents, reporting_currency, expense_category, nullif(btrim(memo), ''))
    on conflict do nothing returning id into saved;

  -- A separate statement sees a concurrent winner after the unique check waits.
  if saved is null then
    select e.id into saved from public.expenses e where e.household_id = h and (
      (e.creator_id = caller and e.request_id = request_key and e.receipt_id is not distinct from receipt)
      or e.receipt_id = receipt
    );
    if saved is null then raise exception 'Cannot reuse this request'; end if;
  end if;
  return saved;
end $$;

revoke all on function public.confirm_expense(uuid,uuid,uuid,text,date,integer,text,text)
  from public, anon, authenticated;
grant execute on function public.confirm_expense(uuid,uuid,uuid,text,date,integer,text,text)
  to authenticated;
