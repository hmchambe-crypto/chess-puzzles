-- How many people use the app (js/usage.js). Safe to run more than once.
--
-- Most people play without an account, so accounts can't be counted instead.
-- Each device makes up a random number the first time it opens the app, and
-- sends it at most once a day. What is kept is one row per device per day:
-- the day, the random number, how the app was opened, and whether an account
-- is logged in on that device. No name, email, account id, IP address or
-- browser details are kept, and the number is tied to nothing else.

create table if not exists public.usage_days (
  day date not null,
  device uuid not null,
  kind text not null default 'browser',     -- 'browser', 'home' (Home Screen app), 'mac' or 'windows'
  account boolean not null default false,   -- someone is logged in on the device
  primary key (day, device)
);

-- Who may read the numbers. Rows are added by hand, so that nobody's account
-- is named in this file:
--   insert into public.usage_owners select id from auth.users where email = '...';
create table if not exists public.usage_owners (
  id uuid primary key references auth.users (id) on delete cascade
);

-- Both are only reachable through the functions below.
alter table public.usage_days enable row level security;
alter table public.usage_owners enable row level security;
revoke all on public.usage_days, public.usage_owners from anon, authenticated;
grant all on public.usage_days, public.usage_owners to service_role;

-- Counts a device for today. Anyone may call it, with or without an account,
-- so a day stops taking new devices at 20,000: made-up numbers can't fill the
-- database.
create or replace function public.seen(device uuid, kind text default 'browser', account boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'utc')::date;
begin
  if device is null then return; end if;
  if (select count(*) from public.usage_days d where d.day = today) >= 20000 then return; end if;
  insert into public.usage_days (day, device, kind, account)
    values (today, device,
            case when kind in ('browser', 'home', 'mac', 'windows') then kind else 'browser' end,
            coalesce(account, false))
    on conflict do nothing;
end $$;

revoke execute on function public.seen(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.seen(uuid, text, boolean) to anon, authenticated;

-- The numbers, for the app's owner only; null for everyone else.
-- { today, week, month, new_week, accounts, since,
--   days: [{ day, n }] for the last 30 days, oldest first,
--   kinds: { browser, home, mac, windows } over the last 30 days }
-- Rows older than 400 days are dropped here, so nothing is kept for ever.
create or replace function public.usage_stats() returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  today date := (now() at time zone 'utc')::date;
begin
  if uid is null or not exists (select 1 from public.usage_owners o where o.id = uid) then return null; end if;
  delete from public.usage_days d where d.day < today - 400;
  return jsonb_build_object(
    'today', (select count(*) from public.usage_days d where d.day = today),
    'week', (select count(distinct d.device) from public.usage_days d where d.day > today - 7),
    'month', (select count(distinct d.device) from public.usage_days d where d.day > today - 30),
    'new_week', (select count(*) from (
        select d.device from public.usage_days d group by d.device having min(d.day) > today - 7) f),
    'accounts', (select count(*) from public.profiles),
    'since', (select min(d.day) from public.usage_days d),
    'days', (select jsonb_agg(jsonb_build_object('day', g.day::date,
          'n', (select count(*) from public.usage_days d where d.day = g.day::date)) order by g.day)
        from generate_series(today - 29, today, interval '1 day') g (day)),
    'kinds', (select coalesce(jsonb_object_agg(k.kind, k.n), '{}'::jsonb) from (
        -- A device counts under the way it was last opened.
        select l.kind, count(*) as n from (
          select distinct on (d.device) d.device, d.kind from public.usage_days d
          where d.day > today - 30 order by d.device, d.day desc) l
        group by l.kind) k));
end $$;

revoke execute on function public.usage_stats() from public, anon, authenticated;
grant execute on function public.usage_stats() to authenticated;
