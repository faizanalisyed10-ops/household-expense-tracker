-- One private snapshot per confirmed receipt. No line names on the shared ledger.
create table public.receipt_selections (
  receipt_id uuid primary key references public.receipts(id) on delete cascade,
  expense_id uuid not null unique references public.expenses(id) on delete cascade,
  revision uuid not null default gen_random_uuid(),
  selection jsonb not null,
  shared_amount integer not null check (shared_amount > 0)
);
alter table public.receipt_selections enable row level security;
revoke all on public.receipt_selections from public, anon, authenticated;
grant select on public.receipt_selections to authenticated;
-- The receipt lookup inherits its current membership and uploader / owner RLS.
create policy read_selection on public.receipt_selections for select to authenticated
  using (exists (select from public.receipts r where r.id = receipt_id));

-- Reject strings, null, negative values, fractions and overflow before arithmetic.
create function household_private.item_number(value jsonb, upper_bound integer)
returns bigint language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(value) is distinct from 'number' or value::text !~ '^[0-9]{1,10}$'
    or value::bigint > upper_bound then raise check_violation; end if;
  return value::bigint;
end $$;

create function household_private.shared_cents(basket jsonb)
returns integer language plpgsql immutable set search_path = '' as $$
declare
  line jsonb;
  units bigint;
  included bigint;
  price bigint;
  part bigint;
  line_tax bigint;
  gross bigint := 0;
  chosen bigint := 0;
  known_tax bigint := 0;
  chosen_tax bigint := 0;
  taxable bigint := 0;
  chosen_taxable bigint := 0;
  full_total bigint := household_private.item_number(basket->'total',2147483647);
  tax bigint := household_private.item_number(basket->'tax',2147483647);
  discount bigint := household_private.item_number(basket->'discount',2147483647);
  amount bigint;
begin
  if jsonb_typeof(basket->'items') is distinct from 'array'
    or jsonb_array_length(basket->'items') not between 1 and 150
    or basket - array['items','total','tax','discount'] <> '{}'::jsonb then
    raise check_violation;
  end if;
  for line in select jsonb_array_elements(basket->'items') loop
    if jsonb_typeof(line->'name') is distinct from 'string'
      or char_length(btrim(line->>'name')) not between 1 and 120
      or char_length(line->>'name') > 120 or line->>'name' ~ '[[:cntrl:]]'
      or line->>'name' !~ '[^[:space:]]'
      or line - array['name','quantity','included','amount','tax'] <> '{}'::jsonb
      then raise check_violation; end if;
    units := household_private.item_number(line->'quantity',999);
    if units = 0 then raise check_violation; end if;
    included := household_private.item_number(line->'included',units::integer);
    price := household_private.item_number(line->'amount',2147483647);
    -- Round selected fractions of a whole line half up, in cents.
    part := (price * included + units / 2) / units;
    gross := gross + price;
    chosen := chosen + part;
    if line->'tax' = 'null'::jsonb then
      taxable := taxable + price;
      chosen_taxable := chosen_taxable + part;
    else
      line_tax := household_private.item_number(line->'tax',2147483647);
      known_tax := known_tax + line_tax;
      chosen_tax := chosen_tax + (line_tax * included + units / 2) / units;
    end if;
  end loop;
  if gross not between 1 and 2147483647 or discount > gross or gross - discount + tax <> full_total
    or known_tax > tax or (taxable = 0 and known_tax <> tax) then raise check_violation; end if;
  if taxable > 0 then
    chosen_tax := chosen_tax + ((tax - known_tax) * chosen_taxable + taxable / 2) / taxable;
  end if;
  amount := chosen + chosen_tax - (discount * chosen + gross / 2) / gross;
  if amount not between 1 and full_total then raise check_violation; end if;
  return amount::integer;
end $$;

-- Prevent older clients from changing a total without changing the items.
create function household_private.check_item_amount() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select from public.receipt_selections s where s.expense_id = old.id
    and s.shared_amount <> new.amount_minor) then raise check_violation; end if;
  return new;
end $$;
create trigger check_item_amount before update of amount_minor on public.expenses
  for each row execute function household_private.check_item_amount();

revoke all on function household_private.item_number(jsonb,integer),
  household_private.shared_cents(jsonb), household_private.check_item_amount()
  from public, anon, authenticated;

-- Confirming and editing both use a single database transaction. No amount
-- is accepted from the phone. A stale editor cannot overwrite newer choices.
create function public.save_receipt_items(
  h uuid, request_key uuid, receipt uuid, description text, purchase_date date,
  expense_category text, memo text, basket jsonb, expected_expense uuid, expected_revision uuid
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  saved uuid;
  prev public.expenses;
  revision_seen uuid;
  amount integer;
begin
  perform 1 from household_private.lock_receipt(receipt,caller);
  if not found or not exists (select from public.receipts where id=receipt and household_id=h)
    then raise insufficient_privilege; end if;
  select * into prev from public.expenses where receipt_id=receipt for update;
  if expected_expense is null and prev.id is not null then
    if prev.creator_id=caller and prev.request_id=request_key then return prev.id; end if;
    raise exception 'Reopen expense' using errcode='P0001';
  end if;
  if prev.id is distinct from expected_expense then raise exception 'Reopen expense'; end if;
  if prev.id is not null and prev.creator_id <> caller and not exists (
    select from public.households where id=h and owner_id=caller
  ) then raise insufficient_privilege; end if;
  select revision into revision_seen from public.receipt_selections where receipt_id=receipt;
  if revision_seen is distinct from expected_revision then raise exception 'Reopen expense'; end if;

  amount := household_private.shared_cents(basket);
  saved := prev.id;
  if saved is null then
    saved := public.confirm_expense(h,request_key,receipt,description,purchase_date,
      amount,expense_category,memo);
  end if;
  insert into public.receipt_selections(receipt_id,expense_id,selection,shared_amount)
    values(receipt,saved,basket,amount)
    on conflict(receipt_id) do update set selection=excluded.selection,
      shared_amount=excluded.shared_amount, revision=gen_random_uuid();
  if prev.id is not null then
    update public.expenses set amount_minor=amount, merchant=btrim(description),
      purchased_on=purchase_date, category=expense_category, notes=nullif(btrim(memo),'')
      where id=saved;
  end if;
  return saved;
end $$;
revoke all on function public.save_receipt_items(uuid,uuid,uuid,text,date,text,text,jsonb,uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.save_receipt_items(uuid,uuid,uuid,text,date,text,text,jsonb,uuid,uuid)
  to authenticated;

-- Allow a deliberate item read for old total-only drafts. Reuse any saved
-- item list, and keep the previous draft available if the new read fails.
create or replace function public.claim_extraction(target uuid, actor uuid, retry boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  image record;
  prev household_private.receipt_attempts;
  ticket uuid;
begin
  select * into image from household_private.lock_receipt(target, actor);
  if not found then raise insufficient_privilege; end if;
  if exists (select from public.expenses where receipt_id = target) then
    return jsonb_build_object('state','confirmed');
  end if;
  select * into prev from household_private.receipt_attempts
    where receipt_id = target and object_id = image.object_id order by started_at desc limit 1;
  if found then
    if prev.state = 'ready' and (retry is not true or prev.draft ? 'items') then
      return jsonb_build_object('state','ready','draft',prev.draft);
    elsif prev.state = 'processing' and prev.started_at > clock_timestamp() - interval '60 seconds' then
      return jsonb_build_object('state','processing');
    elsif retry is not true then
      select * into prev from household_private.receipt_attempts
        where receipt_id = target and object_id = image.object_id and state = 'ready'
        order by started_at desc limit 1;
      if found then return jsonb_build_object('state','ready','draft',prev.draft); end if;
      return jsonb_build_object('state','failed');
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(actor::text, 0));
  delete from household_private.extraction_usage where requested_at < now() - interval '1 hour';
  if (select count(*) from household_private.extraction_usage where actor_id = actor) >= 30
    or (select count(*) from household_private.receipt_attempts
      where receipt_id = target and started_at > now() - interval '1 hour') >= 3 then
    return jsonb_build_object('state','limited');
  end if;

  insert into household_private.extraction_usage(actor_id) values (actor);
  insert into household_private.receipt_attempts(receipt_id,object_id,actor_id)
    values (target,image.object_id,actor) returning token into ticket;
  return jsonb_build_object('state','claimed','token',ticket,'path',image.path,'mime',image.mime);
end $$;
