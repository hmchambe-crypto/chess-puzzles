-- Live games against friends: both players have a chess clock, like 5 minutes
-- each, and play in one sitting. They sit in the same table as the games played
-- over days ("daily"), and count toward the bullet, blitz, rapid or classical
-- rating. Safe to run more than once.

alter table public.matches
  add column if not exists kind text not null default 'daily' check (kind in ('daily', 'bullet', 'blitz', 'rapid', 'classical')),
  add column if not exists tc text,                    -- like 5+3: minutes each, plus seconds back after every move
  add column if not exists inc_ms int,
  add column if not exists white_ms int,               -- time left when the clock of the side to move started
  add column if not exists black_ms int,
  add column if not exists turn_started timestamptz;   -- when that clock started
alter table public.matches alter column days_per_move drop not null;
alter table public.matches drop constraint if exists matches_live_or_daily;
alter table public.matches add constraint matches_live_or_daily check ((kind = 'daily') = (days_per_move is not null) and (kind = 'daily') = (tc is null));

-- How long a live challenge or invite waits for the other player.
create or replace function internal.live_wait() returns interval language sql immutable set search_path = '' as $$ select interval '15 minutes' $$;

/** Tells the other player with a notification, but only in daily games: in a live game both are looking at the board. */
create or replace function internal.tell(m public.matches, who uuid, event text) returns jsonb language sql immutable set search_path = '' as $$
  select case when m.kind = 'daily' then jsonb_build_object('match', m.id, 'notify', who, 'event', event) else jsonb_build_object('match', m.id) end
$$;

/** Ends a match and, if both sides have moved, updates both ratings for that type of game. */
create or replace function internal.finish(m public.matches, res text, why text) returns void language plpgsql set search_path = '' as $$
declare
  counts boolean := cardinality(m.moves) >= 2 and m.white is not null and m.black is not null;
  rw int; rb int; score numeric;
begin
  update public.matches set status = 'finished', result = res, reason = why, rated = counts,
    deadline = null, draw_offer = null, updated_at = now() where id = m.id;
  if not counts then return; end if;
  -- Someone who never set a rating starts at 800.
  insert into public.ratings (user_id, kind, rating) values (m.white, m.kind, 800), (m.black, m.kind, 800) on conflict do nothing;
  -- Always lock in the same order, so two games ending at once can't block each other.
  perform 1 from public.ratings where user_id in (m.white, m.black) and kind = m.kind order by user_id for update;
  select rating into rw from public.ratings where user_id = m.white and kind = m.kind;
  select rating into rb from public.ratings where user_id = m.black and kind = m.kind;
  score := case res when 'w' then 1 when 'b' then 0 else 0.5 end;
  perform internal.rate(m.white, m.kind, rb, score);
  perform internal.rate(m.black, m.kind, rw, 1 - score);
end $$;

/**
 * Ends daily matches where time ran out three days ago and nobody chose, and live
 * ones as soon as a clock runs out. Drops invites and challenges nobody took.
 */
create or replace function internal.expire(player uuid default null) returns void language plpgsql set search_path = '' as $$
declare m public.matches;
begin
  for m in select * from public.matches
    where status = 'active' and deadline < now() - case when kind = 'daily' then interval '3 days' else interval '0' end
      and (player is null or player in (white, black))
    order by id for update skip locked
  loop
    perform internal.time_out(m);
  end loop;
  update public.matches set status = 'cancelled', updated_at = now()
    where status = 'pending' and created_at < now() - case when kind = 'daily' then interval '14 days' else internal.live_wait() end
      and (player is null or player in (white, black));
end $$;

/** Is this player in a live game right now? Nobody plays two at once. */
create or replace function internal.in_live_game(player uuid) returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from public.matches where status = 'active' and kind <> 'daily' and deadline >= now() and player in (white, black))
$$;

create or replace function internal.new_live(player uuid, opponent uuid, color text, tc text, code text) returns uuid language plpgsql set search_path = '' as $$
declare new_id uuid; mine text := color; base int; inc int;
begin
  if tc is null or tc not in ('1+0', '2+1', '3+0', '3+2', '5+0', '5+3', '10+0', '15+10', '30+0') then raise exception 'Pick a clock.'; end if;
  if color not in ('w', 'b', 'random') or color is null then raise exception 'Pick a color.'; end if;
  if (select count(*) from public.matches where created_by = player and status in ('pending', 'active')) >= 50 then
    raise exception 'You have too many games going. Finish or cancel some first.';
  end if;
  base := split_part(tc, '+', 1)::int;
  inc := split_part(tc, '+', 2)::int;
  if color = 'random' then mine := case when random() < 0.5 then 'w' else 'b' end; end if;
  -- One open live challenge at a time: a new one replaces the old ones.
  update public.matches set status = 'cancelled', updated_at = now() where created_by = player and status = 'pending' and kind <> 'daily';
  insert into public.matches (created_by, white, black, invite_code, kind, tc, inc_ms, white_ms, black_ms)
    values (player, case mine when 'w' then player else opponent end, case mine when 'b' then player else opponent end, code,
      case when base < 3 then 'bullet' when base < 10 then 'blitz' when base < 30 then 'rapid' else 'classical' end,
      tc, inc * 1000, base * 60000, base * 60000)
    returning id into new_id;
  return new_id;
end $$;

/** Starts a match both players have agreed to. In a live game White's clock starts right away. */
create or replace function internal.start(m public.matches, joiner uuid) returns void language plpgsql set search_path = '' as $$
begin
  if m.kind <> 'daily' then
    if m.created_at < now() - internal.live_wait() then raise exception 'That challenge is too old. Send a new one.'; end if;
    if internal.in_live_game(joiner) then raise exception 'Finish your live game first.'; end if;
    if internal.in_live_game(m.created_by) then raise exception 'They are in another live game right now.'; end if;
  end if;
  update public.matches set white = coalesce(white, joiner), black = coalesce(black, joiner), status = 'active',
    turn_started = now(),
    deadline = now() + case when kind = 'daily' then make_interval(days => days_per_move) else white_ms * interval '1 millisecond' end,
    updated_at = now() where id = m.id;
end $$;

create or replace function public.live_challenge(friend uuid, color text, tc text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := internal.me();
begin
  if friend is null or not internal.are_friends(uid, friend) then raise exception 'Add them as a friend first.'; end if;
  return jsonb_build_object('match', internal.new_live(uid, friend, color, tc, null), 'notify', friend, 'event', 'live_challenge');
end $$;

create or replace function public.live_invite(color text, tc text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := internal.me(); code text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
begin
  return jsonb_build_object('match', internal.new_live(uid, null, color, tc, code), 'code', code);
end $$;

/** Join from an invite link. The two players become friends too. */
create or replace function public.join_invite(code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := internal.me(); m public.matches; other uuid;
begin
  select * into m from public.matches where invite_code = upper(trim(code)) for update;
  if m.id is null or m.status = 'cancelled' then raise exception 'That invite is no longer open.'; end if;
  if uid in (m.white, m.black) then return jsonb_build_object('match', m.id); end if;
  -- Normally cancelled by then, but the check that does it only runs every few minutes.
  if m.status = 'pending' and m.created_at < now() - (case when m.kind = 'daily' then interval '14 days' else internal.live_wait() end) then
    raise exception 'That invite is no longer open.';
  end if;
  if m.status <> 'pending' then raise exception 'Someone already joined that game.'; end if;
  other := m.created_by;
  if other is null then raise exception 'That invite is no longer open.'; end if;
  perform internal.start(m, uid);
  insert into public.friendships (requester, addressee, accepted) values (other, uid, true)
    on conflict (least(requester, addressee), greatest(requester, addressee)) do update set accepted = true;
  return jsonb_build_object('match', m.id, 'notify', other, 'event', 'joined');
end $$;

/** Accept or decline a challenge; the player who sent it can only cancel. */
create or replace function public.answer_challenge(match uuid, accept boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := internal.me(); m public.matches;
begin
  select * into m from public.matches where id = match and status = 'pending' and uid in (white, black) for update;
  if m.id is null then raise exception 'That challenge is gone.'; end if;
  if accept and m.created_by is distinct from uid then
    if m.white is null or m.black is null then raise exception 'That challenge is gone.'; end if;
    perform internal.start(m, uid);
    return jsonb_build_object('match', m.id, 'notify', m.created_by, 'event', 'accepted');
  end if;
  update public.matches set status = 'cancelled', updated_at = now() where id = m.id;
  if m.created_by is distinct from uid then
    return jsonb_build_object('notify', m.created_by, 'event', 'declined');
  end if;
  return '{}';
end $$;

create or replace function public.resign(match uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := internal.me(); m public.matches := internal.my_active(match, uid);
begin
  perform internal.finish(m, case when m.white = uid then 'b' else 'w' end, 'resign');
  return internal.tell(m, case when m.white = uid then m.black else m.white end, 'resigned');
end $$;

/** Offer a draw, or accept the other player's offer. */
create or replace function public.offer_draw(match uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := internal.me(); m public.matches := internal.my_active(match, uid);
  mine text := case when m.white = uid then 'w' else 'b' end;
  other uuid := case when m.white = uid then m.black else m.white end;
begin
  if m.draw_offer = mine then return '{}'; end if;
  if m.draw_offer is not null then
    perform internal.finish(m, 'draw', 'agreed');
    return internal.tell(m, other, 'draw');
  end if;
  update public.matches set draw_offer = mine, updated_at = now() where id = m.id;
  return internal.tell(m, other, 'draw_offer');
end $$;

/** A clock in a live game has run out: end the game. Either player's app asks, and the server's own clock decides. */
create or replace function public.claim_time(match uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := internal.me(); m public.matches;
begin
  select * into m from public.matches where id = match and uid in (white, black) for update;
  if m.id is null then raise exception 'Game not found.'; end if;
  if m.status = 'active' and m.kind <> 'daily' and m.deadline < now() then perform internal.time_out(m); end if;
  return jsonb_build_object('match', m.id);
end $$;

/** The other player ran out of time in a daily game: pause the game, or end it. */
create or replace function public.answer_timeout(match uuid, pause boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := internal.me(); m public.matches := internal.waiting_match(match, uid);
begin
  if m.kind <> 'daily' then raise exception 'Live games can''t be paused.'; end if;
  if m.deadline is null or m.deadline >= now() then raise exception 'There is still time left.'; end if;
  if pause then
    update public.matches set paused = true, deadline = null, draw_offer = null, updated_at = now() where id = m.id;
  else
    perform internal.time_out(m);
  end if;
  return jsonb_build_object('match', m.id, 'notify', case when m.white = uid then m.black else m.white end,
    'event', case when pause then 'paused' else 'time_up' end);
end $$;

/**
 * Saves a move the Edge Function has already checked. `ply` stops two moves landing at once.
 * In a live game the time the move took comes off the mover's clock, less a moment
 * for the trip to the server, and the other player's clock starts.
 */
create or replace function public.commit_move(match uuid, player uuid, ply int, move text, outcome text, why text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.matches; mine text; spent int; mine_left int;
begin
  select * into m from public.matches where id = match and player in (white, black) for update;
  if m.id is null then raise exception 'Game not found.'; end if;
  mine := case when m.white = player then 'w' else 'b' end;
  if m.status <> 'active' then return jsonb_build_object('error', 'This game is over.'); end if;
  if internal.turn(m.moves) <> mine or cardinality(m.moves) <> ply then
    return jsonb_build_object('error', 'It is not your turn.');
  end if;
  if m.kind = 'daily' then
    if m.deadline < now() then
      return jsonb_build_object('error', 'Time ran out before that move. The other player can pause the game or end it.');
    end if;
    update public.matches set moves = moves || move, deadline = now() + make_interval(days => days_per_move), paused = false,
      draw_offer = case when draw_offer = mine then draw_offer end, updated_at = now()
      where id = m.id returning * into m;
  else
    spent := greatest(0, (extract(epoch from now() - m.turn_started) * 1000)::int - 150);
    mine_left := case mine when 'w' then m.white_ms else m.black_ms end - spent;
    if mine_left <= 0 then
      perform internal.time_out(m);
      return jsonb_build_object('error', 'Your time ran out before that move.', 'match', m.id);
    end if;
    mine_left := mine_left + m.inc_ms;
    update public.matches set moves = moves || move,
      white_ms = case mine when 'w' then mine_left else white_ms end,
      black_ms = case mine when 'b' then mine_left else black_ms end,
      turn_started = now(),
      deadline = now() + (case mine when 'w' then black_ms else white_ms end) * interval '1 millisecond',
      draw_offer = case when draw_offer = mine then draw_offer end, updated_at = now()
      where id = m.id returning * into m;
  end if;
  if outcome is not null then perform internal.finish(m, outcome, why); end if;
  return internal.tell(m, case mine when 'w' then m.black else m.white end, case when outcome is null then 'move' else 'over' end);
end $$;

/** Everything the Friends screen shows, in one call. `live` tells the app that live games work here. */
create or replace function public.home() returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Log in first.'; end if;
  perform internal.expire(uid);
  return jsonb_build_object(
    'now', now(),
    'live', true,
    'me', (select jsonb_build_object('id', p.id, 'username', p.username, 'statue', p.statue, 'ratings', internal.ratings_of(p.id)) from public.profiles p where p.id = uid),
    'friends', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'ratings', internal.ratings_of(p.id)) order by p.username)
      from public.profiles p where internal.are_friends(uid, p.id)), '[]'),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'username', p.username, 'incoming', f.addressee = uid) order by f.created_at)
      from public.friendships f join public.profiles p on p.id = case when f.requester = uid then f.addressee else f.requester end
      where not f.accepted and uid in (f.requester, f.addressee)), '[]'),
    'matches', coalesce((select jsonb_agg(row_to_json(x) order by x.updated_at desc) from (
      select m.*, w.username as white_name, b.username as black_name, w.statue as white_statue, b.statue as black_statue
      from public.matches m
      left join public.profiles w on w.id = m.white
      left join public.profiles b on b.id = m.black
      where uid in (m.white, m.black) and m.status <> 'cancelled'
        and (m.status <> 'finished' or m.id in (
          select r.id from public.matches r where uid in (r.white, r.black) and r.status = 'finished'
          order by r.updated_at desc limit 20))
    ) x), '[]'));
end $$;

-- By default anyone may call a new function, so close them all and open the right ones.
revoke execute on all functions in schema internal from public, anon, authenticated;
revoke execute on function public.live_challenge(uuid, text, text), public.live_invite(text, text), public.claim_time(uuid) from public, anon, authenticated;
grant execute on function public.live_challenge(uuid, text, text), public.live_invite(text, text), public.claim_time(uuid) to authenticated;

-- Live games can't wait five minutes for the check that ends games on time.
-- The players' own apps ask the moment a clock runs out; this catches games both players left.
select cron.schedule('expire-matches', '* * * * *', 'select internal.expire()');
