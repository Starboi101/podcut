-- Plans: Free and Creator. Test mode for now: set_test_plan() switches plans
-- with no payment. A payment provider (Stripe) will write public.plans later.
--
-- Free:    1 project, 1 hour of transcripts in total, 3 clips a month,
--          50 MB online audio, 20 MB a file, 1 collaborator.
-- Creator: unlimited projects, 10 hours of transcripts a month, 20 clips a month,
--          2 GB online audio, 100 MB a file, 3 collaborators.

create table if not exists public.plans (
  user_id uuid primary key references auth.users on delete cascade,
  plan text not null check (plan in ('free', 'creator')),
  period text not null default 'month' check (period in ('month', 'year')),
  test boolean not null default true,
  started_at timestamptz not null default now(),
  renews_at timestamptz
);
alter table public.plans enable row level security;
drop policy if exists "plans: read own" on public.plans;
create policy "plans: read own" on public.plans for select to authenticated using (user_id = (select auth.uid()));
-- No direct writes.

create table if not exists public.clip_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists clip_usage_user on public.clip_usage (user_id, created_at);
alter table public.clip_usage enable row level security;

alter table public.transcribe_usage add column if not exists user_id uuid references auth.users on delete cascade;
create index if not exists transcribe_usage_user on public.transcribe_usage (user_id, created_at) where user_id is not null;

-- ---- Plan and its limits -----------------------------------------------------------

create or replace function public.plan_of(p_user uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select plan from public.plans where user_id = p_user and (renews_at is null or renews_at > now())), 'free');
$$;

create or replace function public.plan_limits(p_plan text)
returns jsonb language sql immutable set search_path = '' as $$
  select case p_plan
    when 'creator' then jsonb_build_object('projects', null, 'transcribe_seconds', 36000, 'transcribe_per', 'month',
      'clips_month', 20, 'storage', 2147483648, 'file', 104857600, 'people', 3)
    else jsonb_build_object('projects', 1, 'transcribe_seconds', 3600, 'transcribe_per', 'total',
      'clips_month', 3, 'storage', 52428800, 'file', 20971520, 'people', 1)
  end;
$$;

-- Seconds of transcription used against the current allowance.
create or replace function public.transcribed_seconds(p_user uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(seconds), 0) from public.transcribe_usage
  where user_id = p_user and ok
    and (public.plan_of(p_user) = 'free' or created_at >= date_trunc('month', now()));
$$;

-- What the signed-in person is on, and how much of it they've used.
create or replace function public.my_plan()
returns jsonb language sql stable security definer set search_path = '' as $$
  with me as (select (select auth.uid()) as id), p as (select public.plan_of((select id from me)) as plan)
  select jsonb_build_object(
    'plan', (select plan from p),
    'period', (select period from public.plans where user_id = (select id from me)),
    'test', coalesce((select test from public.plans where user_id = (select id from me)), true),
    'renews_at', (select renews_at from public.plans where user_id = (select id from me)),
    'limits', public.plan_limits((select plan from p)),
    'transcribed', public.transcribed_seconds((select id from me)),
    'clips_month', (select count(*) from public.clip_usage where user_id = (select id from me) and created_at >= date_trunc('month', now())),
    'storage', (select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects where bucket_id = 'audio' and owner_id = (select id from me)::text),
    'people', (select count(distinct coalesce(m.user_id::text, m.email, m.token)) from public.team_members m where m.owner = (select id from me)),
    'projects', (select count(*) from public.records r where r.owner = (select id from me) and r.coll = 'shows'
                   and coalesce((r.data->>'demo')::boolean, false) = false and coalesce(r.data->>'kind', 'podcast') <> 'ideas')
  );
$$;
revoke all on function public.my_plan() from public, anon;
grant execute on function public.my_plan() to authenticated;
revoke all on function public.plan_of(uuid) from public, anon, authenticated;
revoke all on function public.transcribed_seconds(uuid) from public, anon, authenticated;

-- TEST ONLY: switch plan with no payment. Remove once real payments are on.
create or replace function public.set_test_plan(p_plan text, p_period text default 'month')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'sign_in_first'; end if;
  if p_plan = 'free' then
    delete from public.plans where user_id = me;
  elsif p_plan = 'creator' and p_period in ('month', 'year') then
    insert into public.plans (user_id, plan, period, test, started_at, renews_at)
    values (me, 'creator', p_period, true, now(), now() + case when p_period = 'year' then interval '1 year' else interval '1 month' end)
    on conflict (user_id) do update set plan = excluded.plan, period = excluded.period, test = true,
      started_at = now(), renews_at = excluded.renews_at;
  else
    raise exception 'bad_plan';
  end if;
  return public.my_plan();
end $$;
revoke all on function public.set_test_plan(text, text) from public, anon;
grant execute on function public.set_test_plan(text, text) to authenticated;

-- Count a finished social clip. Refuses once the month's clips are used.
create or replace function public.use_clip()
returns integer language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); n integer; lim integer;
begin
  if me is null then raise exception 'sign_in_first'; end if;
  lim := (public.plan_limits(public.plan_of(me)) ->> 'clips_month')::integer;
  select count(*) into n from public.clip_usage where user_id = me and created_at >= date_trunc('month', now());
  if n >= lim then raise exception 'clip_limit' using errcode = 'P0001'; end if;
  insert into public.clip_usage (user_id) values (me);
  return n + 1;
end $$;
revoke all on function public.use_clip() from public, anon;
grant execute on function public.use_clip() to authenticated;

-- ---- Online audio space by plan (Free stays at 50 MB total, 20 MB a file) -----------

update storage.buckets set file_size_limit = 104857600 where id = 'audio';

create or replace function public.audio_room_left(p_owner uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(sum((metadata->>'size')::bigint), 0) < (public.plan_limits(public.plan_of(p_owner)) ->> 'storage')::bigint
  from storage.objects where bucket_id = 'audio' and owner_id = p_owner::text;
$$;

create or replace function public.audio_quota_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare used bigint; incoming bigint; lim jsonb;
begin
  if new.bucket_id <> 'audio' or new.owner_id is null then return new; end if;
  lim := public.plan_limits(public.plan_of(new.owner_id::uuid));
  incoming := coalesce((new.metadata->>'size')::bigint, 0);
  if incoming > (lim ->> 'file')::bigint then
    raise exception 'storage_full: file is % bytes, limit %', incoming, lim ->> 'file' using errcode = 'P0001';
  end if;
  select coalesce(sum((metadata->>'size')::bigint), 0) into used from storage.objects
  where bucket_id = 'audio' and owner_id = new.owner_id and id <> new.id;
  if used + incoming > (lim ->> 'storage')::bigint then
    raise exception 'storage_full: % of % bytes used', used, lim ->> 'storage' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.audio_quota_guard() from public, anon, authenticated;
revoke all on function public.audio_room_left(uuid) from public, anon;
grant execute on function public.audio_room_left(uuid) to authenticated;

grant execute on function public.plan_of(uuid), public.transcribed_seconds(uuid), public.plan_limits(text) to service_role;
