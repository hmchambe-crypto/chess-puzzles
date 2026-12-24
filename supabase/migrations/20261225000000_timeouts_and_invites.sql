-- Running out of time is a draw when the other side could never checkmate, and
-- old invite links stop working on time. Safe to run more than once.

/**
 * Could this side still checkmate, however badly the game was played? The moves
 * were all checked before they were saved, so this only has to follow the pieces.
 * canWinOnTime in js/clock.js does the same for coach games, so keep the two in step.
 */
create or replace function internal.can_win(moves text[], color text) returns boolean language plpgsql immutable set search_path = '' as $$
declare
  board jsonb := '{}';  -- square: piece, capitals for White
  back text := 'rnbqkbnr';
  move text; f text; t text; piece text; i int;
  mine text := ''; theirs text := ''; shades int;
begin
  for i in 1..8 loop
    f := chr(96 + i);
    board := board || jsonb_build_object(f || '1', upper(substr(back, i, 1)), f || '2', 'P', f || '7', 'p', f || '8', substr(back, i, 1));
  end loop;
  foreach move in array moves loop
    f := substr(move, 1, 2);
    t := substr(move, 3, 2);
    piece := board ->> f;
    if piece in ('P', 'p') and left(f, 1) <> left(t, 1) and not board ? t then
      board := board - (left(t, 1) || right(f, 1));  -- en passant
    elsif piece in ('K', 'k') and f in ('e1', 'e8') and left(t, 1) in ('g', 'c') then  -- castling
      if left(t, 1) = 'g' then
        board := (board - ('h' || right(f, 1))) || jsonb_build_object('f' || right(f, 1), board ->> ('h' || right(f, 1)));
      else
        board := (board - ('a' || right(f, 1))) || jsonb_build_object('d' || right(f, 1), board ->> ('a' || right(f, 1)));
      end if;
    end if;
    if length(move) = 5 then
      piece := case when piece = 'P' then upper(right(move, 1)) else lower(right(move, 1)) end;
    end if;
    board := (board - f) || jsonb_build_object(t, piece);
  end loop;

  select coalesce(string_agg(lower(value), '') filter (where (value = upper(value)) = (color = 'w')), ''),
         coalesce(string_agg(lower(value), '') filter (where (value = upper(value)) <> (color = 'w')), ''),
         count(distinct (ascii(key) + right(key, 1)::int) % 2) filter (where lower(value) = 'b')
    into mine, theirs, shades from jsonb_each_text(board) where lower(value) <> 'k';
  if mine ~ '[pqr]' then return true; end if;
  -- A lone knight needs one of their own pieces in the king's way. A queen won't do: she can always step in.
  if mine ~ 'n' then return length(mine) > 1 or theirs ~ '[^q]'; end if;
  if mine = '' then return false; end if;
  -- Only bishops: no mate if every bishop left is on the same color of square, and they have no pawn or knight.
  return shades > 1 or theirs ~ '[pn]';
end $$;

/** Ends a match where the player to move ran out of time. */
create or replace function internal.time_out(m public.matches) returns void language plpgsql set search_path = '' as $$
declare other text := case internal.turn(m.moves) when 'w' then 'b' else 'w' end;
begin
  perform internal.finish(m, case when internal.can_win(m.moves, other) then other else 'draw' end, 'time');
end $$;

/** Ends matches where the player to move ran out of time, and drops invites nobody took. */
create or replace function internal.expire(player uuid default null) returns void language plpgsql set search_path = '' as $$
declare m public.matches;
begin
  for m in select * from public.matches
    where status = 'active' and deadline < now() and (player is null or player in (white, black))
    order by id for update skip locked
  loop
    perform internal.time_out(m);
  end loop;
  update public.matches set status = 'cancelled', updated_at = now()
    where status = 'pending' and created_at < now() - interval '14 days' and (player is null or player in (white, black));
end $$;

/** Join from an invite link. The two players become friends too. */
create or replace function public.join_invite(code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := internal.me(); m public.matches; other uuid;
begin
  select * into m from public.matches where invite_code = upper(trim(code)) for update;
  if m.id is null or m.status = 'cancelled' then raise exception 'That invite is no longer open.'; end if;
  -- Normally cancelled by then, but the check that does it only runs every few minutes.
  if m.status = 'pending' and m.created_at < now() - interval '14 days' then raise exception 'That invite is no longer open.'; end if;
  if uid in (m.white, m.black) then return jsonb_build_object('match', m.id); end if;
  if m.status <> 'pending' then raise exception 'Someone already joined that game.'; end if;
  other := m.created_by;
  if other is null then raise exception 'That invite is no longer open.'; end if;
  update public.matches set white = coalesce(white, uid), black = coalesce(black, uid), status = 'active',
    deadline = now() + make_interval(days => days_per_move), updated_at = now() where id = m.id;
  insert into public.friendships (requester, addressee, accepted) values (other, uid, true)
    on conflict (least(requester, addressee), greatest(requester, addressee)) do update set accepted = true;
  return jsonb_build_object('match', m.id, 'notify', other, 'event', 'joined');
end $$;

/** Saves a move the Edge Function has already checked. `ply` stops two moves landing at once. */
create or replace function public.commit_move(match uuid, player uuid, ply int, move text, outcome text, why text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.matches; mine text;
begin
  select * into m from public.matches where id = match and player in (white, black) for update;
  if m.id is null then raise exception 'Game not found.'; end if;
  mine := case when m.white = player then 'w' else 'b' end;
  if m.status = 'active' and m.deadline < now() then
    perform internal.time_out(m);
    return jsonb_build_object('error', 'Time ran out before that move.');
  end if;
  if m.status <> 'active' then return jsonb_build_object('error', 'This game is over.'); end if;
  if internal.turn(m.moves) <> mine or cardinality(m.moves) <> ply then
    return jsonb_build_object('error', 'It is not your turn.');
  end if;
  update public.matches set moves = moves || move, deadline = now() + make_interval(days => days_per_move),
    draw_offer = case when draw_offer = mine then draw_offer end, updated_at = now()
    where id = m.id returning * into m;
  if outcome is not null then perform internal.finish(m, outcome, why); end if;
  return jsonb_build_object('match', m.id, 'notify', case mine when 'w' then m.black else m.white end,
    'event', case when outcome is null then 'move' else 'over' end);
end $$;

revoke execute on all functions in schema internal from public, anon, authenticated;
