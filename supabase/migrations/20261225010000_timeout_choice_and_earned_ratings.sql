-- 1. When someone runs out of time in a game with a friend, the other player
--    chooses: pause the game, or end it. After three days without an answer it ends.
-- 2. Ratings are entered once. After that only results move them, and the
--    changes are worked out here instead of in the app.
-- Safe to run more than once.

-- ---------- Running out of time ----------

-- Paused: no deadline until the player to move has moved, or the other one restarts the clock.
alter table public.matches add column if not exists paused boolean not null default false;

/** Ends matches where time ran out three days ago and nobody chose, and drops invites nobody took. */
create or replace function internal.expire(player uuid default null) returns void language plpgsql set search_path = '' as $$
declare m public.matches;
begin
  for m in select * from public.matches
    where status = 'active' and deadline < now() - interval '3 days' and (player is null or player in (white, black))
    order by id for update skip locked
  loop
    perform internal.time_out(m);
  end loop;
  update public.matches set status = 'cancelled', updated_at = now()
    where status = 'pending' and created_at < now() - interval '14 days' and (player is null or player in (white, black));
end $$;

/** One of the player's own active matches where it's the other player's turn, locked for a change. */
create or replace function internal.waiting_match(match uuid, player uuid) returns public.matches language plpgsql set search_path = '' as $$
declare m public.matches;
begin
  select * into m from public.matches where id = match and player in (white, black) for update;
  if m.id is null then raise exception 'Game not found.'; end if;
  if m.status <> 'active' then raise exception 'This game is over.'; end if;
  if player is distinct from (case internal.turn(m.moves) when 'w' then m.black else m.white end) then
    raise exception 'Only the other player can do that.';
  end if;
  return m;
end $$;

/** The other player ran out of time: pause the game, or end it. */
create or replace function public.answer_timeout(match uuid, pause boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := internal.me(); m public.matches := internal.waiting_match(match, uid);
begin
  if m.deadline is null or m.deadline >= now() then raise exception 'There is still time left.'; end if;
  if pause then
    update public.matches set paused = true, deadline = null, draw_offer = null, updated_at = now() where id = m.id;
  else
    perform internal.time_out(m);
  end if;
  return jsonb_build_object('match', m.id, 'notify', case when m.white = uid then m.black else m.white end,
    'event', case when pause then 'paused' else 'time_up' end);
end $$;

/** Starts the clock of a paused game again, with the full time for the move. */
create or replace function public.resume_clock(match uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := internal.me(); m public.matches := internal.waiting_match(match, uid);
begin
  if not m.paused then raise exception 'The clock is already running.'; end if;
  update public.matches set paused = false, deadline = now() + make_interval(days => days_per_move), updated_at = now() where id = m.id;
  return jsonb_build_object('match', m.id, 'notify', case when m.white = uid then m.black else m.white end, 'event', 'resumed');
end $$;

/** Saves a move the Edge Function has already checked. `ply` stops two moves landing at once. */
create or replace function public.commit_move(match uuid, player uuid, ply int, move text, outcome text, why text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.matches; mine text;
begin
  select * into m from public.matches where id = match and player in (white, black) for update;
  if m.id is null then raise exception 'Game not found.'; end if;
  mine := case when m.white = player then 'w' else 'b' end;
  if m.status <> 'active' then return jsonb_build_object('error', 'This game is over.'); end if;
  if internal.turn(m.moves) <> mine or cardinality(m.moves) <> ply then
    return jsonb_build_object('error', 'It is not your turn.');
  end if;
  if m.deadline < now() then
    return jsonb_build_object('error', 'Time ran out before that move. The other player can pause the game or end it.');
  end if;
  update public.matches set moves = moves || move, deadline = now() + make_interval(days => days_per_move), paused = false,
    draw_offer = case when draw_offer = mine then draw_offer end, updated_at = now()
    where id = m.id returning * into m;
  if outcome is not null then perform internal.finish(m, outcome, why); end if;
  return jsonb_build_object('match', m.id, 'notify', case mine when 'w' then m.black else m.white end,
    'event', case when outcome is null then 'move' else 'over' end);
end $$;

-- ---------- Ratings for each type of game ----------

/** Sets ratings the player doesn't have yet, like {"blitz": 650, "daily": 800}. After that only games move them. */
create or replace function public.set_ratings(ratings jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := internal.me(); k text; v text;
begin
  if jsonb_typeof(ratings) is distinct from 'object' then raise exception 'Enter your ratings as numbers.'; end if;
  for k, v in select key, value from jsonb_each_text(ratings) loop
    if k not in ('bullet', 'blitz', 'rapid', 'classical', 'daily') then raise exception 'Unknown type of game.'; end if;
    if v is null or v !~ '^[0-9]{3,4}$' or v::int not between 100 and 3200 then raise exception 'Ratings go from 100 to 3200.'; end if;
    insert into public.ratings (user_id, kind, rating) values (uid, k, v::int) on conflict do nothing;
  end loop;
end $$;

-- Coach games now go through the "play" Edge Function, which replays the moves first.
drop function if exists public.coach_game(uuid, text, int, text);

/**
 * Counts a timed game against the coach that the Edge Function has checked.
 * winner: 'w', 'b', 'draw', or 'time' if the player to move ran out of time.
 */
create or replace function public.commit_coach_game(game uuid, player uuid, kind text, coach_rating int, color text, moves text[], winner text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare other text; res text; change int; now_at int;
begin
  -- One at a time for each player, so the same game sent twice at once counts once.
  perform 1 from public.profiles p where p.id = player for update;
  if not found then raise exception 'Choose a username first.'; end if;
  if winner = 'time' then
    other := case internal.turn(moves) when 'w' then 'b' else 'w' end;
    winner := case when internal.can_win(moves, other) then other else 'draw' end;
  end if;
  select g.change, g.result into change, res from public.coach_games g where g.id = game and g.user_id = player;
  if not found then
    res := case winner when 'draw' then 'draw' when color then 'win' else 'loss' end;
    insert into public.ratings (user_id, kind, rating) values (player, $3, 800) on conflict do nothing;
    change := internal.rate(player, $3, $4, case res when 'win' then 1 when 'loss' then 0 else 0.5 end);
    insert into public.coach_games (id, user_id, kind, coach_rating, result, change) values (game, player, $3, $4, res, change);
  end if;
  select r.rating into now_at from public.ratings r where r.user_id = player and r.kind = $3;
  return jsonb_build_object('rating', now_at, 'change', change, 'result', res);
end $$;

-- ---------- Puzzle ratings ----------

-- How hard each puzzle is. Read from the app's own puzzle file, so it follows when the puzzles are rebuilt.
create table if not exists public.puzzles (
  id text primary key,
  rating int not null
);
alter table public.puzzles enable row level security;
revoke all on public.puzzles from anon, authenticated;
grant all on public.puzzles to service_role;

create extension if not exists http with schema extensions;

create or replace function internal.load_puzzles(url text default 'https://hmchambe-crypto.github.io/chess-puzzles/puzzles/puzzles.json')
returns int language plpgsql set search_path = '' as $$
declare res extensions.http_response; n int;
begin
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '30000');
  res := extensions.http_get(url);
  if res.status <> 200 then raise exception 'Could not load the puzzles (%).', res.status; end if;
  insert into public.puzzles (id, rating)
    select p ->> 0, (p ->> 3)::int from jsonb_array_elements(res.content::jsonb -> 'puzzles') p
    on conflict (id) do update set rating = excluded.rating where puzzles.rating <> excluded.rating;
  get diagnostics n = row_count;
  return n;
end $$;

/**
 * Applies events this account hasn't had yet, and returns the latest progress.
 * What a result is worth is worked out here, the same way as ratingChange in js/puzzles.js.
 */
create or replace function public.sync_puzzles(device text, events jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  p public.puzzle_progress;
  ev jsonb; old jsonb; change int; done bigint;
  res text; hard int; k float8; expected float8;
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
      res := case when ev ->> 'result' in ('win', 'assist') then ev ->> 'result' else 'loss' end;
      -- A puzzle this list doesn't have yet counts as one at the player's own level.
      hard := coalesce((select z.rating from public.puzzles z where z.id = ev ->> 'id'), p.rating);
      k := greatest(16, 48 - p.since_start * 2);
      expected := 1 / (1 + power(10::float8, (hard - p.rating) / 400.0::float8));
      change := case res when 'loss' then least(-1, floor(0.5 - k * expected))
        else greatest(1, floor(0.5 + k * (1 - expected) / case res when 'assist' then 2 else 1 end)) end;
      p.rating := greatest(400, least(3000, p.rating + change));
      p.games := p.games + 1;
      p.since_start := p.since_start + 1;
      if res = 'loss' then
        p.failed := p.failed + 1;
        p.streak := 0;
      else
        p.solved := p.solved + 1;
        p.streak := p.streak + 1;
        p.best_streak := greatest(p.best_streak, p.streak);
      end if;
      p.seen := p.seen || left(ev ->> 'id', 10);
      p.history := jsonb_build_array(jsonb_build_object('id', ev ->> 'id', 'result', res, 'delta', change, 'rating', hard)) || p.history;
    when 'start' then
      -- Only once. Starting over takes a reset.
      if not p.started then
        p.rating := greatest(400, least(3000, (ev ->> 'rating')::int));
        p.started := true;
        p.since_start := 0;
      end if;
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

select internal.load_puzzles();
select cron.schedule('load-puzzles', '17 4 * * *', 'select internal.load_puzzles()');

-- By default anyone may call a new function, so close them all and open the right ones.
revoke execute on all functions in schema internal from public, anon, authenticated;
revoke execute on function public.answer_timeout(uuid, boolean), public.resume_clock(uuid),
  public.commit_coach_game(uuid, uuid, text, int, text, text[], text) from public, anon, authenticated;
grant execute on function public.answer_timeout(uuid, boolean), public.resume_clock(uuid) to authenticated;
grant execute on function public.commit_coach_game(uuid, uuid, text, int, text, text[], text) to service_role;
