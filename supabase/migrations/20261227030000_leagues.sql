-- Leagues: each player's starlight for the week, so friends can see each
-- other's on one table (js/leagues.js). Optional: until this is run, leagues
-- work on each device without the friends' table. Safe to run more than once.
--
-- The app works out starlight and the league itself, from the learning it
-- already keeps. This only stores the week's number so friends can read it.

create table if not exists public.league_weeks (
  player uuid not null references public.profiles (id) on delete cascade,
  week date not null,                 -- the Monday the week starts on
  points int not null default 0,
  level int not null default 0,       -- 0 (Moon) to 7 (Fixed Stars)
  updated_at timestamptz not null default now(),
  primary key (player, week)
);

-- Only reachable through the function below.
alter table public.league_weeks enable row level security;
revoke all on public.league_weeks from anon, authenticated;
grant all on public.league_weeks to service_role;

-- Saves the caller's week and returns it with their friends' weeks:
-- { week, rows: [{ id, username, points, level, me }] }, most starlight first.
create or replace function public.league_week(pts int, lvl int) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  wk date := date_trunc('week', now())::date;
begin
  if uid is null then raise exception 'Log in first.'; end if;
  if exists (select 1 from public.profiles p where p.id = uid) then
    insert into public.league_weeks as w (player, week, points, level)
      values (uid, wk, least(greatest(coalesce(pts, 0), 0), 100000), least(greatest(coalesce(lvl, 0), 0), 7))
      on conflict (player, week) do update
        set points = greatest(w.points, excluded.points), level = excluded.level, updated_at = now();
  end if;
  return jsonb_build_object('week', wk, 'rows', coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', p.id, 'username', p.username, 'me', p.id = uid,
        'points', coalesce((select w.points from public.league_weeks w where w.player = p.id and w.week = wk), 0),
        -- Someone who hasn't played this week is still in the league they were last in.
        'level', coalesce((select w.level from public.league_weeks w where w.player = p.id order by w.week desc limit 1), 0))
      order by coalesce((select w.points from public.league_weeks w where w.player = p.id and w.week = wk), 0) desc, p.username)
    from public.profiles p
    where p.id = uid or internal.are_friends(uid, p.id)), '[]'::jsonb));
end $$;

revoke execute on function public.league_week(int, int) from public, anon, authenticated;
grant execute on function public.league_week(int, int) to authenticated;
