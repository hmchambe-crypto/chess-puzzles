-- Play against friends: accounts, friends, matches, move timer and ratings.
--
-- The app never writes to these tables directly. Everything goes through the
-- functions below, which check who is asking. Chess moves are checked by the
-- "play" Edge Function, and only that function may call commit_move().

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null check (username ~ '^[A-Za-z0-9_]{3,16}$'),
  rating int not null default 1200,
  wins int not null default 0,
  losses int not null default 0,
  draws int not null default 0,
  created_at timestamptz not null default now()
);
create unique index profiles_username on public.profiles (lower(username));

create table public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester uuid not null references public.profiles (id) on delete cascade,
  addressee uuid not null references public.profiles (id) on delete cascade,
  accepted boolean not null default false,
  created_at timestamptz not null default now(),
  check (requester <> addressee)
);
create unique index friendships_pair on public.friendships (least(requester, addressee), greatest(requester, addressee));
create index friendships_addressee on public.friendships (addressee);

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references public.profiles (id) on delete set null,
  white uuid references public.profiles (id) on delete set null,
  black uuid references public.profiles (id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'active', 'finished', 'cancelled')),
  invite_code text unique,                      -- set when the match was made as an invite link
  days_per_move int not null check (days_per_move in (1, 3, 7)),
  moves text[] not null default '{}',           -- like e2e4, e7e8q
  deadline timestamptz,                         -- when the player to move runs out of time
  draw_offer text check (draw_offer in ('w', 'b')),
  result text check (result in ('w', 'b', 'draw')),
  reason text,
  rated boolean not null default false,         -- did it count on the leaderboard?
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index matches_white on public.matches (white);
create index matches_black on public.matches (black);
create index matches_deadline on public.matches (deadline) where status = 'active';

create table public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index push_subscriptions_user on public.push_subscriptions (user_id);

-- Keys that notifications are signed with. The Edge Function makes them the first time.
create table public.push_keys (
  one boolean primary key default true check (one),
  public_key text not null,
  private_key text not null
);

-- ---------- Who may read what ----------
-- Players can watch their own matches and friend requests change (for live
-- updates). Nothing else can be read from outside.

alter table public.profiles enable row level security;
alter table public.friendships enable row level security;
alter table public.matches enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.push_keys enable row level security;

revoke all on public.profiles, public.friendships, public.matches, public.push_subscriptions, public.push_keys from anon, authenticated;
grant all on public.profiles, public.friendships, public.matches, public.push_subscriptions, public.push_keys to service_role;
grant select on public.matches, public.friendships to authenticated;

create policy "players see their matches" on public.matches for select to authenticated
  using ((select auth.uid()) in (white, black));
create policy "people see their friendships" on public.friendships for select to authenticated
  using ((select auth.uid()) in (requester, addressee));

alter publication supabase_realtime add table public.matches, public.friendships;

-- ---------- Internal helpers (not callable from outside) ----------

create schema if not exists internal;

/** The signed-in player's id, or an error if they have no username yet. */
create function internal.me() returns uuid language plpgsql stable set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Log in first.'; end if;
  if not exists (select 1 from public.profiles where id = uid) then raise exception 'Choose a username first.'; end if;
  return uid;
end $$;

/** Ends a match and, if both sides have moved, updates both ratings (Elo, K = 32). */
create function internal.finish(m public.matches, res text, why text) returns void language plpgsql set search_path = '' as $$
declare
  counts boolean := cardinality(m.moves) >= 2 and m.white is not null and m.black is not null;
  rw int; rb int; score numeric; change int;
begin
  update public.matches set status = 'finished', result = res, reason = why, rated = counts,
    deadline = null, draw_offer = null, updated_at = now() where id = m.id;
  if not counts then return; end if;
  -- Always lock in the same order, so two games ending at once can't block each other.
  perform 1 from public.profiles where id in (m.white, m.black) order by id for update;
  select rating into rw from public.profiles where id = m.white;
  select rating into rb from public.profiles where id = m.black;
  score := case res when 'w' then 1 when 'b' then 0 else 0.5 end;
  change := round(32 * (score - 1 / (1 + power(10::numeric, (rb - rw) / 400.0))));
  update public.profiles set rating = rating + change,
    wins = wins + (res = 'w')::int, losses = losses + (res = 'b')::int, draws = draws + (res = 'draw')::int where id = m.white;
  update public.profiles set rating = rating - change,
    wins = wins + (res = 'b')::int, losses = losses + (res = 'w')::int, draws = draws + (res = 'draw')::int where id = m.black;
end $$;

/** Whose turn it is. */
create function internal.turn(moves text[]) returns text language sql immutable set search_path = '' as $$
  select case when cardinality(moves) % 2 = 0 then 'w' else 'b' end
$$;

/** Ends matches where the player to move ran out of time, and drops invites nobody took. */
create function internal.expire(player uuid default null) returns void language plpgsql set search_path = '' as $$
declare m public.matches;
begin
  for m in select * from public.matches
    where status = 'active' and deadline < now() and (player is null or player in (white, black))
    order by id for update skip locked
  loop
    perform internal.finish(m, case internal.turn(m.moves) when 'w' then 'b' else 'w' end, 'time');
  end loop;
  update public.matches set status = 'cancelled', updated_at = now()
    where status = 'pending' and created_at < now() - interval '14 days' and (player is null or player in (white, black));
end $$;

/** One of the player's own active matches, locked for a change. */
create function internal.my_active(match uuid, player uuid) returns public.matches language plpgsql set search_path = '' as $$
declare m public.matches;
begin
  select * into m from public.matches where id = match and player in (white, black) for update;
  if m.id is null then raise exception 'Game not found.'; end if;
  if m.status <> 'active' or m.deadline < now() then raise exception 'This game is over.'; end if;
  return m;
end $$;

create function internal.new_match(player uuid, opponent uuid, color text, days int, code text) returns uuid language plpgsql set search_path = '' as $$
declare new_id uuid; mine text := color;
begin
  if (select count(*) from public.matches where created_by = player and status in ('pending', 'active')) >= 50 then
    raise exception 'You have too many games going. Finish or cancel some first.';
  end if;
  if color not in ('w', 'b', 'random') or color is null then raise exception 'Pick a color.'; end if;
  if days is null or days not in (1, 3, 7) then raise exception 'Pick 1, 3 or 7 days.'; end if;
  if color = 'random' then mine := case when random() < 0.5 then 'w' else 'b' end; end if;
  insert into public.matches (created_by, white, black, days_per_move, invite_code)
    values (player, case mine when 'w' then player else opponent end, case mine when 'b' then player else opponent end, days, code)
    returning id into new_id;
  return new_id;
end $$;

create function internal.are_friends(a uuid, b uuid) returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from public.friendships where accepted
    and least(requester, addressee) = least(a, b) and greatest(requester, addressee) = greatest(a, b))
$$;

-- ---------- What the app can do ----------
-- Functions that change something for another player return who to notify.

create function public.set_username(name text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Log in first.'; end if;
  if name is null or name !~ '^[A-Za-z0-9_]{3,16}$' then
    raise exception 'Use 3 to 16 letters, numbers or underscores.';
  end if;
  insert into public.profiles (id, username) values (auth.uid(), name)
    on conflict (id) do update set username = excluded.username;
exception when unique_violation then
  raise exception 'That username is taken.';
end $$;

/** Everything the Friends screen shows, in one call. */
create function public.home() returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Log in first.'; end if;
  perform internal.expire(uid);
  return jsonb_build_object(
    'now', now(),
    'me', (select to_jsonb(p) - 'created_at' from public.profiles p where p.id = uid),
    'friends', coalesce((select jsonb_agg(to_jsonb(p) - 'created_at' order by p.rating desc, p.username)
      from public.profiles p where internal.are_friends(uid, p.id)), '[]'),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'username', p.username, 'incoming', f.addressee = uid) order by f.created_at)
      from public.friendships f join public.profiles p on p.id = case when f.requester = uid then f.addressee else f.requester end
      where not f.accepted and uid in (f.requester, f.addressee)), '[]'),
    'matches', coalesce((select jsonb_agg(row_to_json(x) order by x.updated_at desc) from (
      select m.*, w.username as white_name, b.username as black_name,
        w.rating as white_rating, b.rating as black_rating
      from public.matches m
      left join public.profiles w on w.id = m.white
      left join public.profiles b on b.id = m.black
      where uid in (m.white, m.black) and m.status <> 'cancelled'
        and (m.status <> 'finished' or m.id in (
          select r.id from public.matches r where uid in (r.white, r.black) and r.status = 'finished'
          order by r.updated_at desc limit 20))
    ) x), '[]'));
end $$;

create function public.add_friend(name text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := internal.me(); other uuid; f public.friendships;
begin
  select id into other from public.profiles where lower(username) = lower(trim(name));
  if other is null then raise exception 'Nobody has that username.'; end if;
  if other = uid then raise exception 'That is you!'; end if;
  select * into f from public.friendships
    where least(requester, addressee) = least(uid, other) and greatest(requester, addressee) = greatest(uid, other) for update;
  if f.accepted then raise exception 'You are already friends.'; end if;
  if f.requester = uid then raise exception 'You already asked. Waiting for them to accept.'; end if;
  if f.id is not null then
    update public.friendships set accepted = true where id = f.id;  -- they had asked first
    return jsonb_build_object('notify', other, 'event', 'friends');
  end if;
  if (select count(*) from public.friendships where requester = uid and not accepted) >= 30 then
    raise exception 'You have too many requests waiting.';
  end if;
  insert into public.friendships (requester, addressee) values (uid, other) on conflict do nothing;
  return jsonb_build_object('notify', other, 'event', 'friend_request');
end $$;

create function public.answer_friend(request uuid, accept boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := internal.me(); f public.friendships;
begin
  select * into f from public.friendships where id = request and not accepted and uid in (requester, addressee) for update;
  if f.id is null then raise exception 'That request is gone.'; end if;
  if accept and f.addressee = uid then
    update public.friendships set accepted = true where id = f.id;
    return jsonb_build_object('notify', f.requester, 'event', 'friends');
  end if;
  delete from public.friendships where id = f.id;  -- declined, or taken back
  return '{}';
end $$;

create function public.remove_friend(friend uuid) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := internal.me();
begin
  delete from public.friendships
    where least(requester, addressee) = least(uid, friend) and greatest(requester, addressee) = greatest(uid, friend);
end $$;

create function public.challenge(friend uuid, color text, days int) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := internal.me();
begin
  if friend is null or not internal.are_friends(uid, friend) then raise exception 'Add them as a friend first.'; end if;
  return jsonb_build_object('match', internal.new_match(uid, friend, color, days, null), 'notify', friend, 'event', 'challenge');
end $$;

create function public.create_invite(color text, days int) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := internal.me(); code text := replace(gen_random_uuid()::text, '-', '');
begin
  code := upper(substr(code, 1, 10));
  return jsonb_build_object('match', internal.new_match(uid, null, color, days, code), 'code', code);
end $$;

/** Join from an invite link. The two players become friends too. */
create function public.join_invite(code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := internal.me(); m public.matches; other uuid;
begin
  select * into m from public.matches where invite_code = upper(trim(code)) for update;
  if m.id is null or m.status = 'cancelled' then raise exception 'That invite is no longer open.'; end if;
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

/** Accept or decline a challenge; the player who sent it can only cancel. */
create function public.answer_challenge(match uuid, accept boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := internal.me(); m public.matches;
begin
  select * into m from public.matches where id = match and status = 'pending' and uid in (white, black) for update;
  if m.id is null then raise exception 'That challenge is gone.'; end if;
  if accept and m.created_by is distinct from uid then
    if m.white is null or m.black is null then raise exception 'That challenge is gone.'; end if;
    update public.matches set status = 'active', deadline = now() + make_interval(days => days_per_move), updated_at = now() where id = m.id;
    return jsonb_build_object('match', m.id, 'notify', m.created_by, 'event', 'accepted');
  end if;
  update public.matches set status = 'cancelled', updated_at = now() where id = m.id;
  if m.created_by is distinct from uid then
    return jsonb_build_object('notify', m.created_by, 'event', 'declined');
  end if;
  return '{}';
end $$;

create function public.resign(match uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := internal.me(); m public.matches := internal.my_active(match, uid);
begin
  perform internal.finish(m, case when m.white = uid then 'b' else 'w' end, 'resign');
  return jsonb_build_object('match', m.id, 'notify', case when m.white = uid then m.black else m.white end, 'event', 'resigned');
end $$;

/** Offer a draw, or accept the other player's offer. */
create function public.offer_draw(match uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := internal.me(); m public.matches := internal.my_active(match, uid);
  mine text := case when m.white = uid then 'w' else 'b' end;
  other uuid := case when m.white = uid then m.black else m.white end;
begin
  if m.draw_offer = mine then return '{}'; end if;
  if m.draw_offer is not null then
    perform internal.finish(m, 'draw', 'agreed');
    return jsonb_build_object('match', m.id, 'notify', other, 'event', 'draw');
  end if;
  update public.matches set draw_offer = mine, updated_at = now() where id = m.id;
  return jsonb_build_object('match', m.id, 'notify', other, 'event', 'draw_offer');
end $$;

create function public.decline_draw(match uuid) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := internal.me(); m public.matches := internal.my_active(match, uid);
begin
  update public.matches set draw_offer = null, updated_at = now() where id = m.id;
end $$;

create function public.save_push(endpoint text, p256dh text, auth text) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := internal.me();
begin
  -- Only real push services, so nobody can point notifications at another site.
  if endpoint !~ '^https://([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)/' then
    raise exception 'Notifications are not supported in this browser.';
  end if;
  insert into public.push_subscriptions as s (endpoint, user_id, p256dh, auth) values ($1, uid, $2, $3)
    on conflict on constraint push_subscriptions_pkey do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
  -- Keep the ten newest devices.
  delete from public.push_subscriptions d where d.user_id = uid and d.endpoint not in (
    select k.endpoint from public.push_subscriptions k where k.user_id = uid order by k.created_at desc limit 10);
end $$;

create function public.remove_push(endpoint text) returns void language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions s where s.endpoint = $1 and s.user_id = auth.uid()
$$;

/** Deletes the account and email address. Games in progress count as resigned. */
create function public.delete_account() returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); m public.matches;
begin
  if uid is null then raise exception 'Log in first.'; end if;
  for m in select * from public.matches where status = 'active' and uid in (white, black) order by id for update loop
    perform internal.finish(m, case when m.white = uid then 'b' else 'w' end, 'resign');
  end loop;
  update public.matches set status = 'cancelled', updated_at = now() where status = 'pending' and uid in (white, black);
  delete from auth.users where id = uid;
end $$;

-- ---------- Only for the Edge Function ----------

/** Saves a move the Edge Function has already checked. `ply` stops two moves landing at once. */
create function public.commit_move(match uuid, player uuid, ply int, move text, outcome text, why text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.matches; mine text;
begin
  select * into m from public.matches where id = match and player in (white, black) for update;
  if m.id is null then raise exception 'Game not found.'; end if;
  mine := case when m.white = player then 'w' else 'b' end;
  if m.status = 'active' and m.deadline < now() then
    perform internal.finish(m, case internal.turn(m.moves) when 'w' then 'b' else 'w' end, 'time');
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

-- By default anyone may call a new function, so close them all and open the right ones.
revoke all on schema internal from public, anon, authenticated;
revoke execute on all functions in schema internal from public, anon, authenticated;
revoke execute on function
  public.set_username(text), public.home(), public.add_friend(text), public.answer_friend(uuid, boolean), public.remove_friend(uuid),
  public.challenge(uuid, text, int), public.create_invite(text, int), public.join_invite(text), public.answer_challenge(uuid, boolean),
  public.resign(uuid), public.offer_draw(uuid), public.decline_draw(uuid), public.save_push(text, text, text), public.remove_push(text),
  public.delete_account(), public.commit_move(uuid, uuid, int, text, text, text)
  from public, anon, authenticated;
grant execute on function
  public.set_username(text), public.home(), public.add_friend(text), public.answer_friend(uuid, boolean), public.remove_friend(uuid),
  public.challenge(uuid, text, int), public.create_invite(text, int), public.join_invite(text), public.answer_challenge(uuid, boolean),
  public.resign(uuid), public.offer_draw(uuid), public.decline_draw(uuid), public.save_push(text, text, text), public.remove_push(text),
  public.delete_account()
  to authenticated;
grant execute on function public.commit_move(uuid, uuid, int, text, text, text) to service_role;

-- Check the clocks every five minutes, even when nobody has the app open.
create extension if not exists pg_cron;
select cron.schedule('expire-matches', '*/5 * * * *', 'select internal.expire()');
