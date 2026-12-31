-- A receipt reserves exactly one immutable object path. Only Storage writes bytes.
create table public.receipts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id),
  uploader_id uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  mime text not null check (mime in ('image/jpeg','image/png')),
  object_path text generated always as (
    household_id::text || '/' || id::text || case mime when 'image/png' then '.png' else '.jpg' end
  ) stored unique
);
create index receipts_history on public.receipts(household_id, created_at desc);
alter table public.receipts enable row level security;
revoke all on public.receipts from public, anon, authenticated;
grant select, insert (household_id, mime) on public.receipts to authenticated;

create policy reserve_receipt on public.receipts for insert to authenticated
  with check (uploader_id = auth.uid() and household_private.is_member(household_id));
create policy read_receipt on public.receipts for select to authenticated using (
  household_private.is_member(household_id) and
  (uploader_id = auth.uid() or exists (
    select from public.households h where h.id = household_id and h.owner_id = auth.uid()
  ))
);

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('receipts','receipts',false,10485760,array['image/jpeg','image/png']);

-- The subqueries inherit receipt RLS. Grant no UPDATE or upsert policy.
create policy upload_receipt on storage.objects for insert to authenticated with check (
  bucket_id = 'receipts' and exists (
    select from public.receipts r where r.object_path = name and r.uploader_id = auth.uid()
  )
);
create policy download_receipt on storage.objects for select to authenticated using (
  bucket_id = 'receipts' and exists (select from public.receipts r where r.object_path = name)
);
create policy delete_receipt_image on storage.objects for delete to authenticated using (
  bucket_id = 'receipts' and exists (select from public.receipts r where r.object_path = name)
);

-- Read through both sets of policies. Never modify storage.objects via SQL.
create function public.receipt_history(h uuid)
returns table(id uuid, object_path text, created_at timestamptz, uploader_id uuid)
language sql stable security invoker set search_path = '' as $$
  select r.id, r.object_path, r.created_at, r.uploader_id
  from public.receipts r join storage.objects o
    on o.bucket_id = 'receipts' and o.name = r.object_path
  where r.household_id = h order by r.created_at desc, r.id desc
$$;
-- A direct DELETE policy referencing Storage would recurse through its read policy.
create function public.forget_receipt(receipt_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.receipts r where r.id = receipt_id
    and household_private.is_member(r.household_id)
    and (r.uploader_id = auth.uid() or exists (
      select from public.households h where h.id = r.household_id and h.owner_id = auth.uid()
    )) and not exists (
      select from storage.objects o where o.bucket_id = 'receipts' and o.name = r.object_path
    );
  return found;
end $$;
revoke all on function public.forget_receipt(uuid) from public, anon;
grant execute on function public.forget_receipt(uuid) to authenticated;
revoke all on function public.receipt_history(uuid) from public, anon;
grant execute on function public.receipt_history(uuid) to authenticated;
