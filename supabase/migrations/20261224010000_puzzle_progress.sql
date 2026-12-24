-- Puzzle ratings and history, kept in each player's account.
--
-- The app sends small events (a puzzle result, a new starting rating, a reset)
-- and gets the latest progress back. js/progress.js makes the same changes on
-- the device, so keep the two in step. Works without a username.

create table public.puzzle_progress (
  user_id uuid primary key references auth.users (id) on delete cascade,
  rating int not null default 1200,
  started boolean not null default false,       -- has the player chosen a starting rating?
  since_start int not null default 0,
  games int not null default 0,
  solved int not null default 0,
  failed int not null default 0,
  streak int not null default 0,
  best_streak int not null default 0,
  seen text[] not null default '{}',            -- recent puzzle ids, oldest first
  history jsonb not null default '[]',          -- last 30 results, newest first
  devices jsonb not null default '{}',          -- the last event number from each device
  updated_at timestamptz not null default now()
);

-- Only reachable through the function below.
alter table public.puzzle_progress enable row level security;
revoke all on public.puzzle_progress from anon, authenticated;
grant all on public.puzzle_progress to service_role;

/** Applies events this account hasn't had yet, and returns the latest progress. */
create function public.sync_puzzles(device text, events jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  p public.puzzle_progress;
  ev jsonb; old jsonb; change int; done bigint;
begin
  if uid is null then raise exception 'Log in first.'; end if;
  if device is null or device !~ '^[0-9a-f]{16}$' or jsonb_typeof(events) is distinct from 'array' or jsonb_array_length(events) > 100 then
    raise exception 'Something went wrong. Try again.';
  end if;
  insert into public.puzzle_progress (user_id) values (uid) on conflict do nothing;
  select * into p from public.puzzle_progress where user_id = uid for update;
  done := coalesce((p.devices ->> device)::bigint, 0);

  for ev in select value from jsonb_array_elements(events) loop
    continue when (ev ->> 'n')::bigint <= done;  -- sent twice
    done := (ev ->> 'n')::bigint;
    case ev ->> 'kind'
    when 'result' then
      change := greatest(-100, least(100, (ev ->> 'delta')::int));
      p.rating := greatest(400, least(3000, p.rating + change));
      p.games := p.games + 1;
      p.since_start := p.since_start + 1;
      if ev ->> 'result' = 'loss' then
        p.failed := p.failed + 1;
        p.streak := 0;
      else
        p.solved := p.solved + 1;
        p.streak := p.streak + 1;
        p.best_streak := greatest(p.best_streak, p.streak);
      end if;
      p.seen := p.seen || left(ev ->> 'id', 10);
      p.history := jsonb_build_array(ev) || p.history;
    when 'start' then
      p.rating := greatest(400, least(3000, (ev ->> 'rating')::int));
      p.started := true;
      p.since_start := 0;
    when 'reset' then
      p.rating := 1200; p.started := false; p.since_start := 0;
      p.games := 0; p.solved := 0; p.failed := 0; p.streak := 0; p.best_streak := 0;
      p.seen := '{}'; p.history := '[]';
    when 'import' then
      -- Progress from before logging in: kept if the account has none, or less.
      old := ev -> 'progress';
      if (p.games = 0 and not p.started) or (old ->> 'games')::int > p.games then
        p.rating := greatest(400, least(3000, (old ->> 'rating')::int));
        p.started := (old ->> 'started')::boolean;
        p.since_start := (old ->> 'sinceStart')::int;
        p.games := (old ->> 'games')::int;
        p.solved := (old ->> 'solved')::int;
        p.failed := (old ->> 'failed')::int;
        p.streak := (old ->> 'streak')::int;
        p.best_streak := (old ->> 'bestStreak')::int;
        p.seen := array(select left(value, 10) from jsonb_array_elements_text(old -> 'seen') with ordinality order by ordinality);
        p.history := old -> 'history';
      end if;
    else
      raise exception 'Something went wrong. Try again.';
    end case;
  end loop;

  if jsonb_array_length(events) > 0 then
    -- Keep what the app shows, and nothing else that was sent along.
    p.seen := p.seen[greatest(1, cardinality(p.seen) - 1499):];
    p.history := coalesce((select jsonb_agg(jsonb_build_object(
        'id', left(h ->> 'id', 10),
        'result', case when h ->> 'result' in ('win', 'assist') then h ->> 'result' else 'loss' end,
        'delta', (h ->> 'delta')::int,
        'rating', (h ->> 'rating')::int) order by i)
      from jsonb_array_elements(p.history) with ordinality as x (h, i) where i <= 30), '[]');
    p.devices := p.devices || jsonb_build_object(device, done);
    update public.puzzle_progress set rating = p.rating, started = p.started, since_start = p.since_start,
      games = p.games, solved = p.solved, failed = p.failed, streak = p.streak, best_streak = p.best_streak,
      seen = p.seen, history = p.history, devices = p.devices, updated_at = now() where user_id = uid;
  end if;

  return jsonb_build_object('rating', p.rating, 'started', p.started, 'sinceStart', p.since_start,
    'games', p.games, 'solved', p.solved, 'failed', p.failed, 'streak', p.streak, 'bestStreak', p.best_streak,
    'seen', to_jsonb(p.seen), 'history', p.history);
end $$;

revoke execute on function public.sync_puzzles(text, jsonb) from public, anon, authenticated;
grant execute on function public.sync_puzzles(text, jsonb) to authenticated;
