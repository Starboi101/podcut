-- Team members leave notes on ideas they can see. The idea itself belongs to
-- its owner, so the note is appended here instead of rewriting the idea.
create or replace function public.add_team_idea_note(p_idea text, p_note jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare ep text; n jsonb;
begin
  if auth.uid() is null then raise exception 'sign_in_first'; end if;
  select episode_id into ep from public.records where id = p_idea and coll = 'ideas';
  if ep is null or not public.can_see_episode(ep) then raise exception 'not_allowed'; end if;
  if octet_length(p_note::text) > 8000 then raise exception 'too_long'; end if;
  n := jsonb_build_object('id', p_note ->> 'id', 'author', left(coalesce(p_note ->> 'author', 'Someone'), 80),
                          'authorId', auth.uid(), 'text', left(coalesce(p_note ->> 'text', ''), 4000),
                          'createdAt', coalesce((p_note ->> 'createdAt')::bigint, (extract(epoch from now()) * 1000)::bigint));
  update public.records
  set data = jsonb_set(data, '{notes}', coalesce(data -> 'notes', '[]'::jsonb) || n), updated_at = now()
  where id = p_idea and coll = 'ideas'
    and not exists (select 1 from jsonb_array_elements(coalesce(data -> 'notes', '[]'::jsonb)) x where x ->> 'id' = n ->> 'id');
end $$;
revoke all on function public.add_team_idea_note(text, jsonb) from public, anon;
grant execute on function public.add_team_idea_note(text, jsonb) to authenticated;

-- Live updates: shared pieces, notes and ideas change on everyone's screen.
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'records') then
    alter publication supabase_realtime add table public.records;
  end if;
end $$;
