-- Suggested edits: two new team roles and a new kind of record.
--   listener  = play only
--   commenter = listen + notes (as before)
--   suggester = notes + suggest cuts and moves (records with coll 'suggestions')
--   editor    = everything the owner can do on the cut (as before)
-- Suggestions are rows like notes: the person who suggests owns the row (so they
-- can take it back), and the owner and editors can change it (accept / reject).

alter table public.team_members drop constraint if exists team_members_role_check;
alter table public.team_members add constraint team_members_role_check
  check (role in ('listener', 'commenter', 'suggester', 'editor'));

-- The role I have on a piece: 'owner', a team role, or null.
create or replace function public.my_role_on(p_ep text)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when e.owner = (select auth.uid()) then 'owner'
    else (
      select m.role from public.team_members m
      where m.user_id = (select auth.uid()) and m.status = 'active' and m.owner = e.owner
        and (m.episode_id = p_ep or (m.episode_id is null and m.show_id = e.data ->> 'showId'))
      order by case m.role when 'editor' then 3 when 'suggester' then 2 when 'commenter' then 1 else 0 end desc
      limit 1)
  end
  from public.records e where e.id = p_ep and e.coll = 'episodes';
$$;
revoke all on function public.my_role_on(text) from public, anon;
grant execute on function public.my_role_on(text) to authenticated;

-- Notes: everyone but listeners. Suggestions: suggesters, editors and the owner.
drop policy if exists "records: team add" on public.records;
create policy "records: team add" on public.records as restrictive for insert to authenticated with check (
  coll not in ('versions', 'ideas', 'notes', 'suggestions')
  or episode_id is null
  or public.can_edit_episode(episode_id)
  or (coll = 'notes' and coalesce(public.my_role_on(episode_id), 'listener') <> 'listener')
  or (coll = 'suggestions' and public.my_role_on(episode_id) = 'suggester')
);

-- Owner and editors can accept or reject suggestions.
drop policy if exists "records: team change" on public.records;
create policy "records: team change" on public.records for update to authenticated
using (coll in ('episodes', 'versions', 'ideas', 'notes', 'suggestions') and episode_id is not null and public.can_edit_episode(episode_id))
with check (coll in ('episodes', 'versions', 'ideas', 'notes', 'suggestions') and episode_id is not null and public.can_edit_episode(episode_id));

-- Invites and role changes take the four roles.
create or replace function public.set_member_role(p_id uuid, p_role text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_role not in ('listener', 'commenter', 'suggester', 'editor') then raise exception 'bad_role'; end if;
  update public.team_members set role = p_role where id = p_id and owner = auth.uid();
end $$;

create or replace function public.invite_member(p_show text, p_episode text, p_item_name text, p_kind text, p_email text, p_role text, p_from_name text)
returns public.team_members language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); e text := nullif(lower(trim(coalesce(p_email, ''))), ''); r public.team_members;
begin
  if me is null then raise exception 'sign_in_first'; end if;
  if p_role not in ('listener', 'commenter', 'suggester', 'editor') then raise exception 'bad_role'; end if;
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

-- Listeners can't leave notes on ideas either.
create or replace function public.add_team_idea_note(p_idea text, p_note jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare ep text; n jsonb;
begin
  if auth.uid() is null then raise exception 'sign_in_first'; end if;
  select episode_id into ep from public.records where id = p_idea and coll = 'ideas';
  if ep is null or not public.can_see_episode(ep) or coalesce(public.my_role_on(ep), 'listener') = 'listener' then
    raise exception 'not_allowed';
  end if;
  if octet_length(p_note::text) > 8000 then raise exception 'too_long'; end if;
  n := jsonb_build_object('id', p_note ->> 'id', 'author', left(coalesce(p_note ->> 'author', 'Someone'), 80),
                          'authorId', auth.uid(), 'text', left(coalesce(p_note ->> 'text', ''), 4000),
                          'createdAt', coalesce((p_note ->> 'createdAt')::bigint, (extract(epoch from now()) * 1000)::bigint));
  update public.records
  set data = jsonb_set(data, '{notes}', coalesce(data -> 'notes', '[]'::jsonb) || n), updated_at = now()
  where id = p_idea and coll = 'ideas'
    and not exists (select 1 from jsonb_array_elements(coalesce(data -> 'notes', '[]'::jsonb)) x where x ->> 'id' = n ->> 'id');
end $$;
