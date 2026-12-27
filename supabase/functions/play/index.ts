// The "play" Edge Function. It checks chess moves, and tells the other player
// (with a notification) when something happens. The rest of the rules are in
// the database: see supabase/migrations.

import { createClient } from 'npm:@supabase/supabase-js@2.121.0';
import { Chess } from 'npm:chess.js@1.4.0';
import webpush from 'npm:web-push@3.6.7';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const admin = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const CONTACT = 'https://hmchambe-crypto.github.io/chess-puzzles/';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS });

// Actions passed straight to the database function of the same name, as the player.
const ACTIONS = ['add_friend', 'answer_friend', 'challenge', 'join_invite', 'answer_challenge', 'resign', 'offer_draw', 'answer_timeout', 'resume_clock', 'live_challenge', 'claim_time'];

type Done = { match?: string; notify?: string; event?: string; error?: string; status?: number; game?: unknown };

const TEXT: Record<string, (who: string) => string> = {
  move: (who) => `${who} moved. It's your turn.`,
  over: (who) => `${who} made the last move. Your game is over.`,
  challenge: (who) => `${who} challenged you to a game.`,
  live_challenge: (who) => `${who} wants to play a live game right now.`,
  accepted: (who) => `${who} accepted your challenge.`,
  declined: (who) => `${who} declined your challenge.`,
  joined: (who) => `${who} joined your game.`,
  resigned: (who) => `${who} resigned. You won!`,
  draw: (who) => `${who} accepted the draw.`,
  draw_offer: (who) => `${who} offered a draw.`,
  paused: (who) => `Your time ran out, but ${who} paused the game. Move whenever you're ready.`,
  resumed: (who) => `${who} started the clock again. It's your turn.`,
  time_up: (who) => `Your time ran out, and ${who} ended the game.`,
  friend_request: (who) => `${who} wants to be friends.`,
  friends: (who) => `You and ${who} are now friends.`,
};

/** The keys notifications are signed with, made once and kept in the database. */
async function pushKeys() {
  const read = () => admin.from('push_keys').select('public_key, private_key').maybeSingle();
  let { data } = await read();
  if (!data) {
    const k = webpush.generateVAPIDKeys();
    await admin.from('push_keys').upsert({ one: true, public_key: k.publicKey, private_key: k.privateKey }, { ignoreDuplicates: true });
    ({ data } = await read());
  }
  if (!data) throw new Error('No push keys');
  return data;
}

async function notify(done: Done, from: string) {
  if (!done.notify || !done.event) return;
  const [{ data: subs }, { data: sender }] = await Promise.all([
    admin.from('push_subscriptions').select('endpoint, p256dh, auth').eq('user_id', done.notify),
    admin.from('profiles').select('username').eq('id', from).maybeSingle(),
  ]);
  if (!subs?.length) return;
  const keys = await pushKeys();
  const body = JSON.stringify({ title: 'Chess', body: TEXT[done.event](sender?.username ?? 'Your friend'), match: done.match ?? null });
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, {
        vapidDetails: { subject: CONTACT, publicKey: keys.public_key, privateKey: keys.private_key },
        TTL: 86400, urgency: 'high', timeout: 8000,
      });
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await admin.from('push_subscriptions').delete().eq('endpoint', s.endpoint);
      else console.error('Notification failed', code ?? err);
    }
  }));
}

async function move(player: string, args: { match: string; ply: number; move: string }): Promise<Done> {
  const { data: m } = await admin.from('matches').select('moves, white, black, status').eq('id', args.match).maybeSingle();
  if (!m || (m.white !== player && m.black !== player)) return { error: 'Game not found.' };
  if (m.status !== 'active') return { error: 'This game is over.' };
  if (m.moves.length !== args.ply || (m.moves.length % 2 === 0 ? m.white : m.black) !== player) return { error: 'It is not your turn.' };
  const chess = new Chess();
  const apply = (u: string) => chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
  for (const u of m.moves) apply(u);
  let made;
  try {
    made = apply(String(args.move));
  } catch {
    return { error: 'That move is not allowed.' };
  }
  let outcome: string | null = null, why: string | null = null;
  if (chess.isCheckmate()) [outcome, why] = [made.color, 'checkmate'];
  else if (chess.isStalemate()) [outcome, why] = ['draw', 'stalemate'];
  else if (chess.isInsufficientMaterial()) [outcome, why] = ['draw', 'material'];
  else if (chess.isThreefoldRepetition()) [outcome, why] = ['draw', 'repetition'];
  else if (chess.isDraw()) [outcome, why] = ['draw', 'fifty'];
  const { data, error } = await admin.rpc('commit_move', {
    match: args.match, player, ply: args.ply, move: made.from + made.to + (made.promotion ?? ''), outcome, why,
  });
  if (error) return { error: error.message };
  // Out of time in a live game: the game has ended, so the app should load it again.
  return data.error ? { error: data.error, status: 409 } : data;
}

const KINDS = ['bullet', 'blitz', 'rapid', 'classical'];
const COACHES = [300, 500, 700, 900, 1200, 1500, 1900];  // LEVELS in js/engine.js

/**
 * Replays a finished timed game against the coach, and counts what really
 * happened on the board. Resigning and running out of time aren't on the board,
 * so for those it goes by what the app says.
 */
async function coachGame(player: string, args: { id: string; kind: string; coach_rating: number; color: string; moves: string[]; end: string }): Promise<Done> {
  const bad = { error: "That game can't be counted.", status: 422 };  // the app won't send it again
  const { id, kind, coach_rating, color, moves, end } = args;
  if (!/^[0-9a-f-]{36}$/.test(String(id)) || !KINDS.includes(kind) || !COACHES.includes(coach_rating) || !['w', 'b'].includes(color)
    || !Array.isArray(moves) || moves.length < 2 || moves.length > 1000) return bad;
  const chess = new Chess();
  try {
    for (const u of moves) chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
  } catch {
    return bad;
  }
  let winner;
  if (chess.isCheckmate()) winner = chess.turn() === 'w' ? 'b' : 'w';
  else if (chess.isGameOver()) winner = 'draw';
  else if (end === 'resign') winner = color === 'w' ? 'b' : 'w';
  else if (end === 'time') winner = 'time';
  else return bad;
  const { data, error } = await admin.rpc('commit_coach_game', { game: id, player, kind, coach_rating, color, moves, winner });
  return error ? { error: error.message } : { game: data };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  try {
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
    const { data: { user } } = await admin.auth.getUser(token);
    if (!user) return json({ error: 'Log in first.' }, 401);
    const { action, ...args } = await req.json();

    if (action === 'push_key') return json({ key: (await pushKeys()).public_key });

    let done: Done;
    if (action === 'move') {
      done = await move(user.id, args);
    } else if (action === 'coach_game') {
      done = await coachGame(user.id, args);
    } else if (ACTIONS.includes(action)) {
      const asPlayer = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, {
        auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } },
      });
      const { data, error } = await asPlayer.rpc(action, args);
      done = error ? { error: error.message } : data;
    } else {
      return json({ error: 'Unknown action.' }, 400);
    }
    if (done.error) return json({ error: done.error }, done.status ?? 400);
    // Send the notification after answering, so moves feel quick.
    EdgeRuntime.waitUntil(notify(done, user.id).catch((err) => console.error(err)));
    return json({ match: done.match ?? null, game: done.game ?? null });
  } catch (err) {
    console.error(err);
    return json({ error: 'Something went wrong. Try again.' }, 500);
  }
});

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };
