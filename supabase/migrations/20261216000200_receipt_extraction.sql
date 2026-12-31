-- Only the Edge Function may claim work or write drafts. No mobile grants.
create table household_private.receipt_attempts (
  token uuid primary key default gen_random_uuid(),
  receipt_id uuid not null references public.receipts(id) on delete cascade,
  object_id uuid not null,
  actor_id uuid not null,
  started_at timestamptz not null default clock_timestamp(),
  state text not null default 'processing' check (state in ('processing','failed','ready')),
  draft jsonb,
  check ((state = 'ready') = (draft is not null))
);
alter table household_private.receipt_attempts enable row level security;
revoke all on household_private.receipt_attempts from public, anon, authenticated;
create index receipt_attempt_history on household_private.receipt_attempts(receipt_id, started_at desc);

-- Permanently retire a pending ticket on manual confirmation, even if the
-- expense is then deleted before the provider returns. Keep ready drafts.
create function household_private.end_pending_extraction() returns trigger
language plpgsql set search_path = '' as $$
begin
  update household_private.receipt_attempts set state = 'failed'
    where receipt_id = new.receipt_id and state = 'processing';
  return new;
end $$;
revoke all on function household_private.end_pending_extraction() from public, anon, authenticated;
create trigger expense_ends_extraction after insert on public.expenses
  for each row when (new.receipt_id is not null)
  execute function household_private.end_pending_extraction();

-- Keep only rate-limit timestamps, independent of deleting a receipt.
create table household_private.extraction_usage (
  actor_id uuid not null,
  requested_at timestamptz not null default clock_timestamp()
);
alter table household_private.extraction_usage enable row level security;
revoke all on household_private.extraction_usage from public, anon, authenticated;
create index extraction_usage_actor on household_private.extraction_usage(actor_id, requested_at);

-- Lock the same receipt as confirm_expense. Check membership on both sides of
-- the network call, including when serving an already prepared draft.
create function household_private.lock_receipt(target uuid, actor uuid)
returns table (path text, mime text, object_id uuid)
language sql set search_path = '' as $$
  select r.object_path, r.mime, o.id from public.receipts r
    join public.households h on h.id = r.household_id
    join public.household_members m on m.household_id = h.id and m.user_id = actor
    join storage.objects o on o.bucket_id = 'receipts' and o.name = r.object_path
    where r.id = target and (r.uploader_id = actor or h.owner_id = actor)
    for update of r for key share of m
$$;
revoke all on function household_private.lock_receipt(uuid,uuid) from public, anon, authenticated;

create function public.claim_extraction(target uuid, actor uuid, retry boolean)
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
    if prev.state = 'ready' then
      return jsonb_build_object('state','ready','draft',prev.draft);
    elsif prev.state = 'processing' and prev.started_at > clock_timestamp() - interval '60 seconds' then
      return jsonb_build_object('state','processing');
    elsif retry is not true then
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

create function public.finish_extraction(target uuid, actor uuid, ticket uuid, payload jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  image record;
begin
  select * into image from household_private.lock_receipt(target, actor);
  if not found then raise insufficient_privilege; end if;
  if exists (select from public.expenses where receipt_id = target) then return false; end if;
  update household_private.receipt_attempts
    set state = case when payload is null then 'failed' else 'ready' end, draft = payload
    where token = ticket and receipt_id = target and actor_id = actor
      and object_id = image.object_id and state = 'processing'
      and started_at > clock_timestamp() - interval '60 seconds';
  return found;
end $$;

revoke all on function public.claim_extraction(uuid,uuid,boolean),
  public.finish_extraction(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.claim_extraction(uuid,uuid,boolean),
  public.finish_extraction(uuid,uuid,uuid,jsonb) to service_role;
