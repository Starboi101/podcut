-- Teams: invite people to one show / series / collection, or to one piece.
-- Members see only what they're invited to. Invites live in the app (no email):
-- by the email someone signed up with, or by a one-time link.

create table if not exists public.team_members (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users on delete cascade,   -- owns the shared thing
  show_id text not null,                                          -- the group (or a single piece's container)
  episode_id text,                                                -- set when only one piece of a group is shared
  item_name text not null default '',
  item_kind text,
  role text not null check (role in ('editor', 'commenter')),
  email text,                                                     -- who it's for (lowercase); null for a link invite
  token text unique,                                              -- link invites
  user_id uuid references auth.users on delete cascade,           -- set once accepted
  name text,                                                      -- the member's name, as they gave it
  from_name text,                                                 -- the owner's name, as they gave it
  status text not null default 'invited' check (status in ('invited', 'active')),
  created_at timestamptz not null default now(),
  accepted_at timestamptz
);
create index if not exists team_members_user on public.team_members (user_id) where user_id is not null;
create index if not exists team_members_email on public.team_members (email) where status = 'invited';
create index if not exists team_members_show on public.team_members (owner, show_id);
create unique index if not exists team_members_one_seat on public.team_members (show_id, coalesce(episode_id, ''), user_id) where user_id is not null;
alter table public.team_members enable row level security;
alter table public.team_members replica identity full;

-- ---- Helpers (security definer so policies don't loop) ------------------------

create or replace function public.my_email()
returns text language sql stable set search_path = '' as $$
  select lower(coalesce((select auth.jwt()) ->> 'email', ''));
$$;

-- Groups I'm an active member of (all of it, or one piece in it).
create or replace function public.my_team_shows()
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct show_id), '{}') from public.team_members
  where user_id = (select auth.uid()) and status = 'active';
$$;

create or replace function public.can_see_episode(p_ep text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.records e
    where e.id = p_ep and e.coll = 'episodes'
      and (e.owner = (select auth.uid()) or exists (
        select 1 from public.team_members m
        where m.user_id = (select auth.uid()) and m.status = 'active' and m.owner = e.owner
          and (m.episode_id = p_ep or (m.episode_id is null and m.show_id = e.data ->> 'showId'))))
  );
$$;

create or replace function public.can_edit_episode(p_ep text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.records e
    where e.id = p_ep and e.coll = 'episodes'
      and (e.owner = (select auth.uid()) or exists (
        select 1 from public.team_members m
        where m.user_id = (select auth.uid()) and m.status = 'active' and m.role = 'editor' and m.owner = e.owner
          and (m.episode_id = p_ep or (m.episode_id is null and m.show_id = e.data ->> 'showId'))))
  );
$$;

revoke all on function public.my_team_shows() from public, anon;
revoke all on function public.can_see_episode(text) from public, anon;
revoke all on function public.can_edit_episode(text) from public, anon;
grant execute on function public.my_team_shows() to authenticated;
grant execute on function public.can_see_episode(text) to authenticated;
grant execute on function public.can_edit_episode(text) to authenticated;

-- ---- Who sees which team rows ---------------------------------------------------

drop policy if exists "team: read" on public.team_members;
create policy "team: read" on public.team_members for select to authenticated using (
  owner = (select auth.uid())
  or user_id = (select auth.uid())
  or (status = 'invited' and email = (select public.my_email()))
  or (status = 'active' and show_id = any ((select public.my_team_shows())::text[]))
);
-- No direct writes: everything goes through the functions below.

-- ---- Records: members read and (editors) change what they're invited to ----------

drop policy if exists "records: team read" on public.records;
create policy "records: team read" on public.records for select to authenticated using (
  (coll = 'shows' and id = any ((select public.my_team_shows())::text[]))
  or (episode_id is not null and public.can_see_episode(episode_id))
);

drop policy if exists "records: team change" on public.records;
create policy "records: team change" on public.records for update to authenticated
using (coll in ('episodes', 'versions', 'ideas', 'notes') and episode_id is not null and public.can_edit_episode(episode_id))
with check (coll in ('episodes', 'versions', 'ideas', 'notes') and episode_id is not null and public.can_edit_episode(episode_id));

-- New versions and ideas only on pieces you can edit; notes on pieces you can see.
drop policy if exists "records: team add" on public.records;
create policy "records: team add" on public.records as restrictive for insert to authenticated with check (
  coll not in ('versions', 'ideas', 'notes')
  or episode_id is null
  or public.can_edit_episode(episode_id)
  or (coll = 'notes' and public.can_see_episode(episode_id))
);

-- ---- Invites -------------------------------------------------------------------------

create or replace function public.invite_member(p_show text, p_episode text, p_item_name text, p_kind text, p_email text, p_role text, p_from_name text)
returns public.team_members language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); e text := nullif(lower(trim(coalesce(p_email, ''))), ''); r public.team_members;
begin
  if me is null then raise exception 'sign_in_first'; end if;
  if p_role not in ('editor', 'commenter') then raise exception 'bad_role'; end if;
  if not exists (select 1 from public.records where id = p_show and coll = 'shows' and owner = me) then
    raise exception 'not_yours';
  end if;
  if p_episode is not null and not exists (
    select 1 from public.records where id = p_episode and coll = 'episodes' and owner = me and data ->> 'showId' = p_show) then
    raise exception 'not_yours';
  end if;
  if e is not null then
    if e = public.my_email() then raise exception 'thats_you'; end if;
    if exists (select 1 from public.team_members m join auth.users u on u.id = m.user_id
               where m.owner = me and m.show_id = p_show and coalesce(m.episode_id, '') = coalesce(p_episode, '')
                 and m.status = 'active' and lower(u.email) = e) then
      raise exception 'already_in';
    end if;
    select * into r from public.team_members
    where owner = me and show_id = p_show and coalesce(episode_id, '') = coalesce(p_episode, '') and status = 'invited' and email = e;
    if found then
      update public.team_members set role = p_role, item_name = p_item_name, from_name = p_from_name, created_at = now()
      where id = r.id returning * into r;
      return r;
    end if;
  end if;
  if (select count(*) from public.team_members where owner = me and status = 'invited') >= 50 then
    raise exception 'too_many';
  end if;
  insert into public.team_members (owner, show_id, episode_id, item_name, item_kind, role, email, token, from_name)
  values (me, p_show, p_episode, coalesce(p_item_name, ''), p_kind, p_role, e,
          case when e is null then replace(gen_random_uuid()::text, '-', '') end, p_from_name)
  returning * into r;
  return r;
end $$;

-- What a link invite is for, before signing in.
create or replace function public.invite_preview(p_token text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('item_name', item_name, 'item_kind', item_kind, 'from_name', from_name, 'role', role,
                            'one_piece', episode_id is not null, 'used', status <> 'invited')
  from public.team_members where token = p_token;
$$;

create or replace function public.accept_invite(p_id uuid, p_token text, p_name text)
returns public.team_members language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); r public.team_members; seat public.team_members;
begin
  if me is null then raise exception 'sign_in_first'; end if;
  if p_token is not null then
    select * into r from public.team_members where token = p_token for update;
  else
    select * into r from public.team_members where id = p_id and email = public.my_email() for update;
  end if;
  if not found then raise exception 'no_invite'; end if;
  if r.owner = me then raise exception 'thats_you'; end if;
  if r.status = 'active' then
    if r.user_id = me then return r; end if;
    raise exception 'used';
  end if;
  select * into seat from public.team_members
  where user_id = me and show_id = r.show_id and coalesce(episode_id, '') = coalesce(r.episode_id, '');
  if found then
    delete from public.team_members where id = r.id;
    return seat;
  end if;
  update public.team_members
  set user_id = me, status = 'active', accepted_at = now(), name = nullif(trim(coalesce(p_name, '')), ''),
      email = coalesce(email, public.my_email())
  where id = r.id returning * into r;
  return r;
end $$;

create or replace function public.decline_invite(p_id uuid)
returns void language sql security definer set search_path = '' as $$
  delete from public.team_members where id = p_id and status = 'invited' and email = public.my_email();
$$;

-- Owner: change a role. Owner or the member: remove (leave).
create or replace function public.set_member_role(p_id uuid, p_role text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_role not in ('editor', 'commenter') then raise exception 'bad_role'; end if;
  update public.team_members set role = p_role where id = p_id and owner = auth.uid();
end $$;

create or replace function public.remove_member(p_id uuid)
returns void language sql security definer set search_path = '' as $$
  delete from public.team_members where id = p_id and (owner = (select auth.uid()) or user_id = (select auth.uid()));
$$;

-- Keep my name up to date on every team I'm in.
create or replace function public.set_my_team_name(p_name text)
returns void language sql security definer set search_path = '' as $$
  update public.team_members set name = nullif(trim(coalesce(p_name, '')), '') where user_id = (select auth.uid());
  update public.team_members set from_name = nullif(trim(coalesce(p_name, '')), '') where owner = (select auth.uid());
$$;

revoke all on function public.invite_member(text, text, text, text, text, text, text) from public, anon;
revoke all on function public.accept_invite(uuid, text, text) from public, anon;
revoke all on function public.decline_invite(uuid) from public, anon;
revoke all on function public.set_member_role(uuid, text) from public, anon;
revoke all on function public.remove_member(uuid) from public, anon;
revoke all on function public.set_my_team_name(text) from public, anon;
revoke all on function public.invite_preview(text) from public;
grant execute on function public.invite_member(text, text, text, text, text, text, text) to authenticated;
grant execute on function public.accept_invite(uuid, text, text) to authenticated;
grant execute on function public.decline_invite(uuid) to authenticated;
grant execute on function public.set_member_role(uuid, text) to authenticated;
grant execute on function public.remove_member(uuid) to authenticated;
grant execute on function public.set_my_team_name(text) to authenticated;
grant execute on function public.invite_preview(text) to anon, authenticated;

-- When a show or piece is deleted, its team goes with it.
create or replace function public.team_cleanup()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.coll = 'shows' then delete from public.team_members where owner = old.owner and show_id = old.id;
  elsif old.coll = 'episodes' then delete from public.team_members where owner = old.owner and episode_id = old.id;
  end if;
  return old;
end $$;
revoke all on function public.team_cleanup() from public, anon, authenticated;
drop trigger if exists team_cleanup on public.records;
create trigger team_cleanup after delete on public.records for each row execute function public.team_cleanup();

-- Live updates for the Teams page (invites arrive without a refresh).
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'team_members') then
    alter publication supabase_realtime add table public.team_members;
  end if;
end $$;
