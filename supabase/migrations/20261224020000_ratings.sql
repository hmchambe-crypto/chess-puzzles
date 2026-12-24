-- A rating for each type of game, starting from what the player says it is.
--
-- "daily" is games with friends (days for each move). The others are timed games
-- against the coach. Puzzle ratings are separate.

create table public.ratings (
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('bullet', 'blitz', 'rapid', 'classical', 'daily')),
  rating int not null check (rating between 100 and 3200),
  since_start int not null default 0,           -- games since the player last set it; it moves faster at first
  wins int not null default 0,
  losses int not null default 0,
  draws int not null default 0,
  primary key (user_id, kind)
);

-- Rated games against the coach. The app picks the id, so sending one twice counts once.
create table public.coach_games (
  id uuid primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,
  coach_rating int not null,
  result text not null check (result in ('win', 'loss', 'draw')),
  change int not null,
  created_at timestamptz not null default now()
);
create index coach_games_user on public.coach_games (user_id);

-- Only reachable through the functions below.
alter table public.ratings enable row level security;
alter table public.coach_games enable row level security;
revoke all on public.ratings, public.coach_games from anon, authenticated;
grant all on public.ratings, public.coach_games to service_role;

-- Anyone who already played keeps their rating as their daily one. Everyone else is asked.
insert into public.ratings (user_id, kind, rating, since_start, wins, losses, draws)
  select id, 'daily', greatest(100, least(3200, rating)), wins + losses + draws, wins, losses, draws
  from public.profiles where wins + losses + draws > 0;
alter table public.profiles drop column rating, drop column wins, drop column losses, drop column draws;

/** A player's ratings, like {"blitz": {"rating": 800, "wins": 1, "losses": 0, "draws": 0}}. */
create function internal.ratings_of(player uuid) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_object_agg(kind, jsonb_build_object('rating', rating, 'wins', wins, 'losses', losses, 'draws', draws)), '{}')
  from public.ratings where user_id = player
$$;

/** Moves one rating after a game (Elo). score: 1 win, 0.5 draw, 0 loss. Returns the change. */
create function internal.rate(player uuid, k text, opponent int, score numeric) returns int language plpgsql set search_path = '' as $$
declare r public.ratings; new_rating int;
begin
  select * into r from public.ratings where user_id = player and kind = k for update;
  new_rating := greatest(100, least(3200, r.rating + round(
    case when r.since_start < 15 then 40 else 20 end * (score - 1 / (1 + power(10::numeric, (opponent - r.rating) / 400.0))))));
  update public.ratings set rating = new_rating, since_start = since_start + 1,
    wins = wins + (score = 1)::int, losses = losses + (score = 0)::int, draws = draws + (score = 0.5)::int
    where user_id = player and kind = k;
  return new_rating - r.rating;
end $$;

/** Ends a match and, if both sides have moved, updates both daily ratings. */
create or replace function internal.finish(m public.matches, res text, why text) returns void language plpgsql set search_path = '' as $$
declare
  counts boolean := cardinality(m.moves) >= 2 and m.white is not null and m.black is not null;
  rw int; rb int; score numeric;
begin
  update public.matches set status = 'finished', result = res, reason = why, rated = counts,
    deadline = null, draw_offer = null, updated_at = now() where id = m.id;
  if not counts then return; end if;
  -- Someone who never set a rating starts at 800.
  insert into public.ratings (user_id, kind, rating) values (m.white, 'daily', 800), (m.black, 'daily', 800) on conflict do nothing;
  -- Always lock in the same order, so two games ending at once can't block each other.
  perform 1 from public.ratings where user_id in (m.white, m.black) and kind = 'daily' order by user_id for update;
  select rating into rw from public.ratings where user_id = m.white and kind = 'daily';
  select rating into rb from public.ratings where user_id = m.black and kind = 'daily';
  score := case res when 'w' then 1 when 'b' then 0 else 0.5 end;
  perform internal.rate(m.white, 'daily', rb, score);
  perform internal.rate(m.black, 'daily', rw, 1 - score);
end $$;

/** Sets one or more ratings, like {"blitz": 650, "daily": 800}. Wins and losses stay. */
create function public.set_ratings(ratings jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := internal.me(); k text; v text;
begin
  if jsonb_typeof(ratings) is distinct from 'object' then raise exception 'Enter your ratings as numbers.'; end if;
  for k, v in select key, value from jsonb_each_text(ratings) loop
    if k not in ('bullet', 'blitz', 'rapid', 'classical', 'daily') then raise exception 'Unknown type of game.'; end if;
    if v is null or v !~ '^[0-9]{3,4}$' or v::int not between 100 and 3200 then raise exception 'Ratings go from 100 to 3200.'; end if;
    insert into public.ratings as r (user_id, kind, rating) values (uid, k, v::int)
      on conflict (user_id, kind) do update set rating = excluded.rating, since_start = 0
      where r.rating <> excluded.rating;
  end loop;
end $$;

/** Counts a finished timed game against the coach. Returns the rating and how much it changed. */
create function public.coach_game(id uuid, kind text, coach_rating int, result text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := internal.me(); change int; now_at int;
begin
  if $2 is null or $2 not in ('bullet', 'blitz', 'rapid', 'classical') or $4 is null or $4 not in ('win', 'loss', 'draw')
    or $3 is null or $3 not between 100 and 2500 then
    raise exception 'That game can''t be counted.';
  end if;
  -- One at a time for each player, so the same game sent twice at once counts once.
  perform 1 from public.profiles p where p.id = uid for update;
  select g.change into change from public.coach_games g where g.id = $1 and g.user_id = uid;
  if change is null then
    insert into public.ratings (user_id, kind, rating) values (uid, $2, 800) on conflict do nothing;
    change := internal.rate(uid, $2, $3, case $4 when 'win' then 1 when 'loss' then 0 else 0.5 end);
    insert into public.coach_games (id, user_id, kind, coach_rating, result, change) values ($1, uid, $2, $3, $4, change);
  end if;
  select r.rating into now_at from public.ratings r where r.user_id = uid and r.kind = $2;
  return jsonb_build_object('rating', now_at, 'change', change);
end $$;

/** Everything the Friends screen shows, in one call. */
create or replace function public.home() returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Log in first.'; end if;
  perform internal.expire(uid);
  return jsonb_build_object(
    'now', now(),
    'me', (select jsonb_build_object('id', p.id, 'username', p.username, 'ratings', internal.ratings_of(p.id)) from public.profiles p where p.id = uid),
    'friends', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'ratings', internal.ratings_of(p.id)) order by p.username)
      from public.profiles p where internal.are_friends(uid, p.id)), '[]'),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'username', p.username, 'incoming', f.addressee = uid) order by f.created_at)
      from public.friendships f join public.profiles p on p.id = case when f.requester = uid then f.addressee else f.requester end
      where not f.accepted and uid in (f.requester, f.addressee)), '[]'),
    'matches', coalesce((select jsonb_agg(row_to_json(x) order by x.updated_at desc) from (
      select m.*, w.username as white_name, b.username as black_name
      from public.matches m
      left join public.profiles w on w.id = m.white
      left join public.profiles b on b.id = m.black
      where uid in (m.white, m.black) and m.status <> 'cancelled'
        and (m.status <> 'finished' or m.id in (
          select r.id from public.matches r where uid in (r.white, r.black) and r.status = 'finished'
          order by r.updated_at desc limit 20))
    ) x), '[]'));
end $$;

revoke execute on all functions in schema internal from public, anon, authenticated;
revoke execute on function public.set_ratings(jsonb), public.coach_game(uuid, text, int, text) from public, anon, authenticated;
grant execute on function public.set_ratings(jsonb), public.coach_game(uuid, text, int, text) to authenticated;
