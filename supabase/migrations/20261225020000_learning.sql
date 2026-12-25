-- What the app has learned about a player (skills, puzzles that come back,
-- mistakes from their games, squares they know, days practiced), kept in their
-- account so it's the same on every device. Optional: until this is run, the
-- app keeps it on each device by itself. Safe to run more than once.
--
-- The app puts two copies together itself (js/learn.js), so this only keeps the
-- latest one. `base` is the version the app last saw: if another device saved
-- in between, the app gets that copy back, merges it, and tries again.

create table if not exists public.learning (
  user_id uuid primary key references auth.users (id) on delete cascade,
  version int not null default 1,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

-- Only reachable through the function below.
alter table public.learning enable row level security;
revoke all on public.learning from anon, authenticated;
grant all on public.learning to service_role;

create or replace function public.sync_learning(base int, data jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  cur public.learning;
begin
  if uid is null then raise exception 'Log in first.'; end if;
  if base is null or jsonb_typeof(sync_learning.data) is distinct from 'object' or octet_length(sync_learning.data::text) > 1000000 then
    raise exception 'Something went wrong. Try again.';
  end if;
  insert into public.learning (user_id, data) values (uid, sync_learning.data) on conflict do nothing;
  if found then return jsonb_build_object('saved', true, 'version', 1); end if;
  select * into cur from public.learning l where l.user_id = uid for update;
  if cur.version <> base then
    return jsonb_build_object('saved', false, 'version', cur.version, 'data', cur.data);
  end if;
  if cur.data <> sync_learning.data then
    update public.learning l set data = sync_learning.data, version = cur.version + 1, updated_at = now() where l.user_id = uid
      returning * into cur;
  end if;
  return jsonb_build_object('saved', true, 'version', cur.version);
end $$;

revoke execute on function public.sync_learning(int, jsonb) from public, anon, authenticated;
grant execute on function public.sync_learning(int, jsonb) to authenticated;
