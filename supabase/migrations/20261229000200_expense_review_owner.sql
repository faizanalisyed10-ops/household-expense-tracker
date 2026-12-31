-- Supabase Storage has its own owner_id. Use an unambiguous local name.
-- Private draft details never leave the database through this function.
-- Only the owner/uploader can use each side of a private comparison.
create or replace function public.expense_review(h uuid, target uuid, shop text, bought date, cents integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  household_owner uuid;
  normalized text := lower(btrim(regexp_replace(shop, '[[:space:]]+', ' ', 'g')));
  source jsonb;
  history_category text;
  reliable boolean;
  matched text;
begin
  select hh.owner_id into household_owner from public.households hh
    join public.household_members m on m.household_id = hh.id
    where hh.id = h and m.user_id = actor;
  if not found then raise insufficient_privilege; end if;
  if target is not null then
    select d.draft into source from public.receipts r
      join storage.objects o on o.bucket_id='receipts' and o.name=r.object_path
      left join lateral (
        select a.draft from household_private.receipt_attempts a
        where a.receipt_id=r.id and a.object_id=o.id and a.state='ready'
        order by a.started_at desc limit 1
      ) d on true
      where r.id=target and r.household_id=h and (r.uploader_id=actor or household_owner=actor);
    if not found then raise insufficient_privilege; end if;
  end if;
  if normalized is null or normalized='' or length(shop)>120 or cents <= 0 then
    raise invalid_parameter_value;
  end if;

  -- A consistent merchant history can override the model. Mixed stores fall
  -- back to the current basket, then the most recently recorded category.
  with recent as (
    select e.category, e.created_at, e.id from public.expenses e
    where e.household_id=h
      and lower(btrim(regexp_replace(e.merchant,'[[:space:]]+',' ','g')))=normalized
    order by e.created_at desc,e.id desc limit 5
  )
  select (array_agg(category order by created_at desc,id desc))[1],
    count(*)>=2 and count(distinct category)=1 into history_category,reliable from recent;

  if bought is not null and cents is not null then
    with candidates as (
      select e.amount_minor, d.draft, s.selection
      from public.expenses e
      left join public.receipts r on r.id=e.receipt_id and r.household_id=h
        and (r.uploader_id=actor or household_owner=actor)
      left join storage.objects o on o.bucket_id='receipts' and o.name=r.object_path
      left join public.receipt_selections s on s.receipt_id=r.id and s.expense_id=e.id and o.id is not null
      left join lateral (
        select a.draft from household_private.receipt_attempts a
        where a.receipt_id=r.id and a.object_id=o.id and a.state='ready'
        order by a.started_at desc limit 1
      ) d on true
      where e.household_id=h and e.purchased_on=bought
        and (target is null or e.receipt_id is distinct from target)
        and lower(btrim(regexp_replace(e.merchant,'[[:space:]]+',' ','g')))=normalized
    )
    select case max(case
      when source->>'receiptNumber'=draft->>'receiptNumber' then 4
      when source->>'purchaseTime'=draft->>'purchaseTime' then 3
      when jsonb_array_length(source->'items')>0 and source->'items'=draft->'items' then 2
      else 1 end)
      when 4 then 'number' when 3 then 'time' when 2 then 'items' when 1 then 'purchase' end
    into matched from candidates
    where amount_minor=cents or selection->>'total'=cents::text or draft->>'total'=cents::text
      or source->>'receiptNumber'=draft->>'receiptNumber';
  end if;
  return jsonb_build_object('category',history_category,'consistent',reliable,'match',matched);
end $$;

revoke all on function public.expense_review(uuid,uuid,text,date,integer) from public,anon;
grant execute on function public.expense_review(uuid,uuid,text,date,integer) to authenticated;
