-- Game history: a player's finished games against other people, for the
-- Games screen. You can always see your own. Each player chooses who else can:
-- their friends (the default), nobody, or everyone with an account.
--
-- Only finished games are ever shown, so nobody can follow a game in play.
-- A player's name is only given to people that player lets see their games,
-- and to the people they played. Everyone else sees "Someone".
--
-- Safe to run more than once.

alter table public.profiles add column if not exists games_seen text not null default 'friends'
  check (games_seen in ('me', 'friends', 'everyone'));

-- Finished games are listed newest first for one player at a time.
create index if not exists matches_white_done on public.matches (white, updated_at desc) where status = 'finished';
create index if not exists matches_black_done on public.matches (black, updated_at desc) where status = 'finished';

/** May `viewer` see the finished games of `player`, and their name beside a game? */
create or replace function internal.sees_games(viewer uuid, player uuid) returns boolean language sql stable set search_path = '' as $$
  select viewer = player or coalesce((
    select p.games_seen = 'everyone' or (p.games_seen = 'friends' and internal.are_friends(viewer, player))
    from public.profiles p where p.id = player), false)
$$;

/** Who can see your finished games: 'me', 'friends' or 'everyone'. */
create or replace function public.set_games_seen(who text) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := internal.me();
begin
  if who is null or who not in ('me', 'friends', 'everyone') then raise exception 'Pick who can see your games.'; end if;
  update public.profiles set games_seen = who where id = uid;
end $$;

/** Finds a player by username, to look at their games. Null if there is nobody by that name. */
create or replace function public.find_player(name text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := internal.me();
begin
  return (select jsonb_build_object('id', p.id, 'username', p.username)
    from public.profiles p where lower(p.username) = lower(trim(name)));
end $$;

/**
 * A player's finished games, newest first, 30 at a time. `before` is the "ended"
 * time of the last game already shown.
 *
 * Returns { player, allowed, record, games, more }. `record` is how the asker
 * has done against this player. When the asker may not see the games, `games`
 * is empty and `allowed` is false.
 */
create or replace function public.player_games(player uuid, before timestamptz default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := internal.me();
  who public.profiles;
  allowed boolean;
  page constant int := 30;
  list jsonb;
begin
  select * into who from public.profiles p where p.id = player;
  if who.id is null then raise exception 'Player not found.'; end if;
  allowed := internal.sees_games(uid, player);

  if allowed then
    select coalesce(jsonb_agg(to_jsonb(x) order by x.ended desc), '[]') into list from (
      select m.id, m.moves, m.result, m.reason, m.rated, m.days_per_move, m.updated_at as ended,
        -- Live games have a kind and a time control (20261227010000_live_games.sql). Read this way, it works before that has run too.
        coalesce(to_jsonb(m) ->> 'kind', 'daily') as speed, to_jsonb(m) ->> 'tc' as tc,
        case m.white when player then 'w' else 'b' end as color,
        -- Names and ids only of players who let the asker see their games, and of the asker's own opponents.
        case when ws.ok then m.white end as white, case when ws.ok then w.username end as white_name,
        case when bs.ok then m.black end as black, case when bs.ok then b.username end as black_name
      from public.matches m
      left join public.profiles w on w.id = m.white
      left join public.profiles b on b.id = m.black
      cross join lateral (select m.white is not null and (uid in (m.white, m.black) or internal.sees_games(uid, m.white)) as ok) ws
      cross join lateral (select m.black is not null and (uid in (m.white, m.black) or internal.sees_games(uid, m.black)) as ok) bs
      where m.status = 'finished' and cardinality(m.moves) > 0 and player in (m.white, m.black)
        and (before is null or m.updated_at < before)
      order by m.updated_at desc limit page + 1
    ) x;
  else
    list := '[]';
  end if;

  return jsonb_build_object(
    'player', jsonb_build_object('id', who.id, 'username', who.username, 'ratings', internal.ratings_of(who.id))
      || case when uid = player then jsonb_build_object('games_seen', who.games_seen) else '{}'::jsonb end,
    'allowed', allowed,
    'friend', internal.are_friends(uid, player),
    'record', case when uid = player then null else (
      select jsonb_build_object(
        'wins', count(*) filter (where m.result = case m.white when uid then 'w' else 'b' end),
        'losses', count(*) filter (where m.result = case m.white when uid then 'b' else 'w' end),
        'draws', count(*) filter (where m.result = 'draw'))
      from public.matches m
      where m.status = 'finished' and cardinality(m.moves) > 0
        and ((m.white = uid and m.black = player) or (m.white = player and m.black = uid))) end,
    'games', case when jsonb_array_length(list) > page then list - page else list end,
    'more', jsonb_array_length(list) > page);
end $$;

revoke execute on all functions in schema internal from public, anon, authenticated;
revoke execute on function public.set_games_seen(text), public.find_player(text), public.player_games(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.set_games_seen(text), public.find_player(text), public.player_games(uuid, timestamptz) to authenticated;
