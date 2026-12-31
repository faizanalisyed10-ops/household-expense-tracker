-- No client writes directly to these tables. Each mutation below is one transaction.
create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  currency text not null default 'CAD' check (currency = 'CAD'),
  owner_id uuid not null references auth.users(id)
);

create table public.household_members (
  household_id uuid not null references public.households(id),
  user_id uuid not null references auth.users(id),
  nickname text not null check (char_length(btrim(nickname)) between 1 and 32),
  primary key (household_id, user_id)
);
create index memberships_by_user on public.household_members(user_id);
-- Exactly one owner, always a member, including at the end of creation.
alter table public.households add constraint owner_is_member
  foreign key (id, owner_id) references public.household_members(household_id, user_id)
  deferrable initially deferred;

-- One outstanding code per household. Replacing a code invalidates the old one.
create table public.household_invitations (
  household_id uuid primary key references public.households(id),
  code_hash bytea not null unique,
  expires_at timestamptz not null
);

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.household_invitations enable row level security;
revoke all on public.households, public.household_members, public.household_invitations
  from public, anon, authenticated;
grant select on public.households, public.household_members to authenticated;
grant select (household_id, expires_at) on public.household_invitations to authenticated;

-- Keep the membership lookup outside the API and avoid recursive RLS.
create schema if not exists household_private;
revoke all on schema household_private from public, anon, authenticated;
grant usage on schema household_private to authenticated;
create function household_private.is_member(h uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select from public.household_members where household_id = h and user_id = auth.uid())
$$;
revoke all on function household_private.is_member(uuid) from public, anon;
grant execute on function household_private.is_member(uuid) to authenticated;

create policy read_homes on public.households for select to authenticated
  using (household_private.is_member(id));
create policy read_roster on public.household_members for select to authenticated
  using (household_private.is_member(household_id));
create policy read_invite_status on public.household_invitations for select to authenticated
  using (exists(select from public.households where id = household_id and owner_id = auth.uid()));

create function public.create_household(home_name text, display_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare h uuid;
begin
  insert into public.households(name, owner_id) values (btrim(home_name), auth.uid()) returning id into h;
  insert into public.household_members values (h, auth.uid(), btrim(display_name));
  return h;
end $$;

create function public.issue_invite(h uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare code text := replace(gen_random_uuid()::text, '-', '');
begin
  if not exists(select from public.households where id = h and owner_id = auth.uid()) then
    raise insufficient_privilege;
  end if;
  insert into public.household_invitations values
    (h, sha256(convert_to(code, 'UTF8')), now() + interval '24 hours')
    on conflict (household_id) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at;
  return code;
end $$;

create function public.revoke_invite(h uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists(select from public.households where id = h and owner_id = auth.uid()) then
    raise insufficient_privilege;
  end if;
  delete from public.household_invitations where household_id = h;
end $$;

create function public.join_household(code text, display_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare h uuid;
begin
  -- Only one concurrent delete can succeed. Failed insertion rolls back consumption.
  delete from public.household_invitations
    where code_hash = sha256(convert_to(lower(btrim(code)), 'UTF8')) and expires_at > clock_timestamp()
    returning household_id into h;
  if h is null then raise exception 'Invalid invitation'; end if;
  insert into public.household_members values (h, auth.uid(), btrim(display_name));
  return h;
end $$;

create function public.remove_household_member(h uuid, target uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.household_members m using public.households home
    where m.household_id = h and home.id = h and m.user_id = target
    and target <> home.owner_id and (auth.uid() = home.owner_id or auth.uid() = target);
  if not found then raise insufficient_privilege; end if;
end $$;

revoke all on function public.create_household(text,text), public.issue_invite(uuid),
  public.revoke_invite(uuid), public.join_household(text,text), public.remove_household_member(uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.create_household(text,text), public.issue_invite(uuid),
  public.revoke_invite(uuid), public.join_household(text,text), public.remove_household_member(uuid,uuid)
  to authenticated;
