-- Team members can change or delete their own notes on someone else's idea. The idea
-- belongs to its owner, so (like adding one) it goes through a function that touches
-- only that person's note. No text means delete.
create or replace function public.change_team_idea_note(p_idea text, p_note text, p_text text)
returns void language plpgsql security definer set search_path = '' as $$
declare ep text;
begin
  if auth.uid() is null then raise exception 'sign_in_first'; end if;
  select episode_id into ep from public.records where id = p_idea and coll = 'ideas';
  if ep is null or not public.can_see_episode(ep) or coalesce(public.my_role_on(ep), 'listener') = 'listener' then
    raise exception 'not_allowed';
  end if;
  if length(coalesce(p_text, '')) > 4000 then raise exception 'too_long'; end if;
  update public.records r
  set updated_at = now(),
      data = jsonb_set(r.data, '{notes}', (
        select coalesce(jsonb_agg(
          case when x.n ->> 'id' = p_note and x.n ->> 'authorId' = auth.uid()::text
               then x.n || jsonb_build_object('text', p_text, 'editedAt', (extract(epoch from now()) * 1000)::bigint)
               else x.n end order by x.i), '[]'::jsonb)
        from jsonb_array_elements(r.data -> 'notes') with ordinality x(n, i)
        where not (p_text is null and x.n ->> 'id' = p_note and x.n ->> 'authorId' = auth.uid()::text)))
  where r.id = p_idea and r.coll = 'ideas'
    and exists (select 1 from jsonb_array_elements(r.data -> 'notes') y
                where y ->> 'id' = p_note and y ->> 'authorId' = auth.uid()::text);
  if not found then raise exception 'not_allowed'; end if;
end $$;
revoke all on function public.change_team_idea_note(text, text, text) from public, anon;
grant execute on function public.change_team_idea_note(text, text, text) to authenticated;
