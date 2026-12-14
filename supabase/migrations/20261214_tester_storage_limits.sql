-- Tester limits: 20 MB per audio file, 50 MB of audio per person.
update storage.buckets set file_size_limit = 20971520, allowed_mime_types = array['audio/*'] where id = 'audio';

-- How much audio the signed-in person has stored, in bytes.
create or replace function public.my_storage_used()
returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum((metadata->>'size')::bigint), 0)::bigint from storage.objects
  where bucket_id = 'audio' and owner_id = (select auth.uid())::text;
$$;
revoke all on function public.my_storage_used() from public, anon;
grant execute on function public.my_storage_used() to authenticated;

-- Used by the upload policy (checked before the file is accepted).
create or replace function public.audio_room_left(p_owner uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(sum((metadata->>'size')::bigint), 0) < 52428800 from storage.objects
  where bucket_id = 'audio' and owner_id = p_owner::text;
$$;
revoke all on function public.audio_room_left(uuid) from public, anon;
grant execute on function public.audio_room_left(uuid) to authenticated;

drop policy if exists "audio: signed-in upload" on storage.objects;
create policy "audio: signed-in upload" on storage.objects for insert to authenticated
with check (
  bucket_id = 'audio'
  and name like 'a/%'
  and public.audio_room_left((select auth.uid()))
);

-- Exact check once the size is known: the new file must fit in what's left.
create or replace function public.audio_quota_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare used bigint; incoming bigint;
begin
  if new.bucket_id <> 'audio' or new.owner_id is null then return new; end if;
  incoming := coalesce((new.metadata->>'size')::bigint, 0);
  select coalesce(sum((metadata->>'size')::bigint), 0) into used from storage.objects
  where bucket_id = 'audio' and owner_id = new.owner_id and id <> new.id;
  if used + incoming > 52428800 then
    raise exception 'storage_full: % of 52428800 bytes used', used using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists audio_quota_guard on storage.objects;
create trigger audio_quota_guard before insert or update of metadata on storage.objects
for each row execute function public.audio_quota_guard();

-- Keep single records sane (transcripts included).
alter table public.records drop constraint if exists records_data_size;
alter table public.records add constraint records_data_size check (octet_length(data::text) < 2097152);
revoke all on function public.audio_quota_guard() from public, anon, authenticated;
