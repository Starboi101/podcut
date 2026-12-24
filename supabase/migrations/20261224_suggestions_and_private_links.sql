-- 1. Suggested edits are records too. The list of allowed kinds predates them, so
--    every suggestion was refused.
alter table public.records drop constraint if exists records_coll_check;
alter table public.records add constraint records_coll_check
  check (coll in ('shows', 'members', 'episodes', 'ideas', 'versions', 'notes', 'suggestions'));

-- 2. A share link gives out only what its page shows:
--    * the cut link on: the live version, plus the one before it without its audio
--      (for "What changed"). Never notes: listeners' own notes stay on their phone.
--    * the ideas board on: the ideas not set to private.
--    * one idea's own link (p_idea): just that idea.
--    * nothing open: only that the piece exists and is private.
drop function if exists public.shared(text);
create or replace function public.shared(p_slug text, p_idea text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  ep public.records; cut boolean; board boolean; live jsonb;
  versions jsonb := '[]'; ideas jsonb := '[]';
begin
  select * into ep from public.records where coll = 'episodes' and slug = p_slug limit 1;
  if ep.id is null then return null; end if;
  cut := coalesce(ep.data ->> 'shareAccess', 'private') = 'link';
  board := coalesce(ep.data ->> 'boardAccess', 'private') = 'link';

  if cut then
    select data into live from public.records
    where coll = 'versions' and episode_id = ep.id
    order by (id = coalesce(ep.data ->> 'liveVersionId', '')) desc, (data ->> 'number')::numeric desc limit 1;
    if live is not null then
      select jsonb_build_array(live) || coalesce(jsonb_agg(data || '{"audioKey": ""}'::jsonb), '[]') into versions
      from public.records
      where coll = 'versions' and episode_id = ep.id and (data ->> 'number')::numeric = (live ->> 'number')::numeric - 1;
    end if;
  end if;

  select coalesce(jsonb_agg(data), '[]') into ideas from public.records
  where coll = 'ideas' and episode_id = ep.id and (board or id = p_idea)
    and coalesce(data ->> 'shareAccess', 'link') = 'link';

  if not cut and not board and ideas = '[]'::jsonb then
    return jsonb_build_object(
      'episode', jsonb_build_object('id', ep.id, 'shareSlug', p_slug, 'shareAccess', 'private', 'boardAccess', 'private', 'title', ''),
      'show', null, 'versions', '[]'::jsonb, 'notes', '[]'::jsonb, 'ideas', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'episode', ep.data,
    'show', (select data from public.records where coll = 'shows' and id = ep.data ->> 'showId'),
    'versions', versions, 'notes', '[]'::jsonb, 'ideas', ideas);
end $$;
revoke all on function public.shared(text, text) from public;
grant execute on function public.shared(text, text) to anon, authenticated;
