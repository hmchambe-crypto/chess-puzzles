-- The Greek statue each player chose, so friends see it beside the board.
-- Optional: until this is run, the app gives every friend a statue by itself.
-- Safe to run more than once.
--
-- Only the name is kept. The app knows the characters (js/statues/gods.js), and
-- shows another one for a name it doesn't know, so new ones need no change here.

alter table public.profiles add column if not exists statue text check (statue ~ '^[a-z]{1,20}$');

create or replace function public.set_statue(statue text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Log in first.'; end if;
  if set_statue.statue is null or set_statue.statue !~ '^[a-z]{1,20}$' then raise exception 'Pick a statue.'; end if;
  update public.profiles p set statue = set_statue.statue where p.id = auth.uid();
end $$;

/** Everything the Friends screen shows, in one call. */
create or replace function public.home() returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Log in first.'; end if;
  perform internal.expire(uid);
  return jsonb_build_object(
    'now', now(),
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

revoke execute on function public.set_statue(text) from public, anon, authenticated;
grant execute on function public.set_statue(text) to authenticated;
