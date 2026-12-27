// Brings a player's games over from Chess.com or Lichess. Both sites publish
// finished games for any username, without logging in, and the browser asks
// them directly: nothing goes through a server of ours.
//
// What comes over: every finished game of normal chess, with both names and
// ratings, the result and how it ended, the time control, and the date. From
// those come the rating lines on the Progress page, and the coach's puzzles.
// What the sites don't hand out without a login (puzzle history, lessons,
// friends, messages) is listed on the import page (js/import-page.js).

import { Chess } from './vendor/chess.js';
import { uci } from './chess-util.js';
import { lookUp } from './openings.js';
import { dayKey } from './learn.js';

export const SITES = {
  chesscom: { name: 'Chess.com', prefix: 'cc-' },
  lichess: { name: 'Lichess', prefix: 'li-' },
};
export const SPEEDS = [['rapid', 'Rapid'], ['blitz', 'Blitz'], ['bullet', 'Bullet'], ['classical', 'Classical'], ['daily', 'Daily']];

const BOOK_PLIES = 30;       // how far into a game its opening is looked for
const SERIES_DAYS = 400;     // days kept in a rating line
const USER = /^[A-Za-z0-9_-]{2,30}$/;

/** A problem worth telling the player about, in words they can act on. */
export class ImportError extends Error {}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// What the two sites send is shown on the page later, so only the expected kind of value is kept.
const rating = (v) => (Number.isFinite(v) ? v : undefined);
const text = (v, max = 60) => (typeof v === 'string' ? v.slice(0, max) : undefined);

/** The username as typed, tidied up, or null if it can't be one. A pasted profile link works too. */
export function cleanUser(text) {
  const name = String(text || '').trim().replace(/^https?:\/\/[^/]+\/(?:member\/|@\/)?/i, '').replace(/[/?#].*$/, '').replace(/^@/, '');
  return USER.test(name) ? name : null;
}

async function ask(url, { signal, headers } = {}) {
  for (let tries = 0; ; tries++) {
    let res;
    try {
      res = await fetch(url, { signal, headers, cache: 'no-store' });
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      throw new ImportError(navigator.onLine === false ? 'You’re offline. Importing needs a connection.' : 'The site couldn’t be reached. Check your connection and try again.');
    }
    if (res.ok) return res;
    if (res.status === 404) throw new ImportError('NOT_FOUND');
    // Both sites ask a client that goes too fast to wait a while.
    if (res.status === 429 && tries < 2) { await wait(tries ? 60000 : 15000); continue; }
    throw new ImportError(res.status === 429 ? 'The site is busy and asked to wait. Try again in a few minutes.' : `The site answered with an error (${res.status}). Try again later.`);
  }
}

// ---------- Reading one game ----------

/** The moves of a PGN's movetext or a list of moves in words, as text without comments, numbers or the result. */
function sanList(text) {
  return text.replace(/\{[^}]*\}/g, ' ').replace(/\([^)]*\)/g, ' ').replace(/\$\d+/g, ' ')
    .split(/\s+/).filter((t) => t && !/^\d+\.+$/.test(t) && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t))
    .map((t) => t.replace(/^\d+\.+/, ''));
}

/** Plays the moves through: { moves: [uci], opening: { eco, name } or undefined }, or null if one of them isn't legal. */
export function readMoves(sans) {
  const chess = new Chess();
  const moves = [];
  let opening;
  for (const san of sans) {
    let m;
    try { m = chess.move(san); } catch { return null; }
    moves.push(uci(m));
    if (moves.length <= BOOK_PLIES) {
      const found = lookUp(chess.fen());
      if (found?.name) opening = found;
    }
  }
  return { moves, opening };
}

const CC_END = { checkmated: 'mate', resigned: 'resign', timeout: 'time', abandoned: 'abandon' };
const CC_DRAW = ['agreed', 'stalemate', 'repetition', 'insufficient', '50move', 'timevsinsufficient'];

/** One game from Chess.com's monthly list as a record for the store, or null if it isn't a game of normal chess that got going. */
export function fromChessCom(g, who) {
  if (g.rules !== 'chess' || !g.pgn || !g.white || !g.black) return null;
  if (/\[SetUp "1"\]/.test(g.pgn)) return null;  // started from a set-up position
  const me = g.white.username?.toLowerCase() === who.toLowerCase() ? 'w' : g.black.username?.toLowerCase() === who.toLowerCase() ? 'b' : null;
  if (!me) return null;
  const read = readMoves(sanList(g.pgn.replace(/^\s*(\[[^\n]*\]\s*\n)+/, '')))  // the moves come after the lines of tags;
  if (!read || read.moves.length < 2) return null;
  const [mine, theirs] = me === 'w' ? [g.white, g.black] : [g.black, g.white];
  const result = mine.result === 'win' ? 'win' : theirs.result === 'win' ? 'loss' : 'draw';
  const loser = result === 'win' ? theirs.result : mine.result;
  // "600", "180+2", or "1/86400" for one day a move.
  const tc = String(g.time_control || '');
  return {
    id: `cc-${g.uuid || g.url?.split('/').pop()}`, at: (g.end_time || 0) * 1000, src: 'chesscom', who,
    moves: read.moves, color: me, vs: text(theirs.username), result,
    white: { name: text(g.white.username), rating: rating(g.white.rating) }, black: { name: text(g.black.username), rating: rating(g.black.rating) },
    speed: text(g.time_class, 20), tc: tc.includes('/') ? tc : tc.includes('+') ? tc : `${tc}+0`, rated: Boolean(g.rated),
    url: /^https:\/\/(www\.)?chess\.com\//.test(g.url) ? g.url : undefined, opening: read.opening, end: result === 'draw' ? 'draw' : CC_END[loser] || (CC_DRAW.includes(loser) ? 'draw' : undefined),
    myRating: g.rated && Number.isFinite(mine.rating) ? mine.rating : undefined,
  };
}

const LI_SPEED = { ultraBullet: 'bullet', bullet: 'bullet', blitz: 'blitz', rapid: 'rapid', classical: 'classical', correspondence: 'daily' };
const LI_END = { mate: 'mate', resign: 'resign', outoftime: 'time', timeout: 'abandon', draw: 'draw', stalemate: 'draw' };
const LI_SKIP = ['created', 'started', 'aborted', 'noStart', 'unknownFinish'];

/** One game from Lichess's export as a record for the store, or null (a variant, a game that never started). */
export function fromLichess(g, who) {
  if (g.variant !== 'standard' || !g.moves || LI_SKIP.includes(g.status) || g.initialFen) return null;
  const name = (p) => text(p?.user?.name) || (Number.isFinite(p?.aiLevel) ? `Stockfish level ${p.aiLevel}` : 'Anonymous');
  const { white, black } = g.players || {};
  const me = white?.user?.name?.toLowerCase() === who.toLowerCase() ? 'w' : black?.user?.name?.toLowerCase() === who.toLowerCase() ? 'b' : null;
  if (!me) return null;
  const read = readMoves(g.moves.split(' '));
  if (!read || read.moves.length < 2) return null;
  const [mine, theirs] = me === 'w' ? [white, black] : [black, white];
  const result = !g.winner ? 'draw' : (g.winner === 'white') === (me === 'w') ? 'win' : 'loss';
  const after = g.rated && Number.isFinite(mine.rating) ? mine.rating + (mine.ratingDiff || 0) : undefined;
  return {
    id: `li-${g.id}`, at: g.lastMoveAt || g.createdAt || 0, src: 'lichess', who,
    moves: read.moves, color: me, vs: name(theirs), result,
    white: { name: name(white), rating: rating(white?.rating) }, black: { name: name(black), rating: rating(black?.rating) },
    speed: LI_SPEED[g.speed] || text(g.speed, 20), tc: g.clock ? `${g.clock.initial}+${g.clock.increment}` : g.daysPerTurn ? `1/${g.daysPerTurn * 86400}` : undefined,
    rated: Boolean(g.rated), url: `https://lichess.org/${g.id}`, opening: read.opening,
    end: result === 'draw' ? 'draw' : LI_END[g.status], myRating: after,
  };
}

// ---------- Fetching ----------

/**
 * Brings games over, newest first, and hands them on in batches.
 *   site: 'chesscom' | 'lichess', user: the username, since: only games that ended after this (ms), for topping up
 *   onGames(records): save them; may be async. onProgress({ done, total, skipped, note })
 *   signal: an AbortSignal, to stop early. What was handed on before that is kept.
 * Resolves to { who: the username as the site spells it, found, skipped }.
 */
export async function importGames({ site, user, since = 0, onGames, onProgress = () => {}, signal }) {
  const run = site === 'chesscom' ? chessCom : lichess;
  try {
    return await run({ user, since, onGames, onProgress, signal });
  } catch (err) {
    if (err.message === 'NOT_FOUND') throw new ImportError(`${SITES[site].name} has no player called “${user}”. Check the spelling.`);
    throw err;
  }
}

/** Reads games one at a time without holding up the page, and passes on the ones that count. */
async function convert(list, read, tally, onGames) {
  const out = [];
  let last = performance.now();
  for (const g of list) {
    const rec = read(g);
    if (rec) out.push(rec); else tally.skipped += 1;
    if (performance.now() - last > 40) { await wait(0); last = performance.now(); }
  }
  tally.found += out.length;
  if (out.length) await onGames(out);
}

async function chessCom({ user, since, onGames, onProgress, signal }) {
  const base = `https://api.chess.com/pub/player/${encodeURIComponent(user.toLowerCase())}`;
  const profile = await (await ask(base, { signal })).json();
  const who = profile.url?.split('/').pop() || user;
  const { archives = [] } = await (await ask(`${base}/games/archives`, { signal })).json();
  // One list a month, the newest month first. A top-up only needs the months since the last one.
  const from = since ? new Date(since) : null;
  const months = archives.filter((url) => {
    const [, y, m] = url.match(/(\d{4})\/(\d{2})$/) || [];
    return y && (!from || Number(y) > from.getUTCFullYear() || (Number(y) === from.getUTCFullYear() && Number(m) >= from.getUTCMonth() + 1));
  }).reverse();
  const tally = { found: 0, skipped: 0 };
  for (const [i, url] of months.entries()) {
    const [, y, m] = url.match(/(\d{4})\/(\d{2})$/);
    onProgress({ ...tally, done: i, total: months.length, note: new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) });
    // A month the site can't find is passed over; the others still come.
    const { games = [] } = await ask(url, { signal }).then((res) => res.json(), (err) => { if (err.message === 'NOT_FOUND') return {}; throw err; });
    const fresh = games.filter((g) => (g.end_time || 0) * 1000 > since).reverse();
    await convert(fresh, (g) => fromChessCom(g, who), tally, onGames);
  }
  onProgress({ ...tally, done: months.length, total: months.length });
  return { who, ...tally };
}

async function lichess({ user, since, onGames, onProgress, signal }) {
  const profile = await (await ask(`https://lichess.org/api/user/${encodeURIComponent(user)}`, { signal })).json();
  if (profile.disabled) throw new ImportError('That Lichess account is closed.');
  const who = profile.username || user;
  const total = since ? 0 : profile.count?.all || 0;
  const url = `https://lichess.org/api/games/user/${encodeURIComponent(who)}?moves=true&tags=false&clocks=false&evals=false&opening=false${since ? `&since=${since + 1}` : ''}`;
  const res = await ask(url, { signal, headers: { Accept: 'application/x-ndjson' } }).catch((err) => {
    // The player exists, so this isn't a misspelled name.
    throw err.message === 'NOT_FOUND' ? new ImportError('Lichess didn’t hand over the games this time. Try again in a few minutes.') : err;
  });
  const tally = { found: 0, skipped: 0 };
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let seen = 0;
  // The games arrive one line at a time, about twenty a second.
  for (;;) {
    const { value, done } = await reader.read();
    text += decoder.decode(value || new Uint8Array(), { stream: !done });
    const lines = text.split('\n');
    text = done ? '' : lines.pop();
    const batch = [];
    for (const line of lines) {
      if (!line.trim()) continue;
      try { batch.push(JSON.parse(line)); } catch { tally.skipped += 1; }
    }
    seen += batch.length;
    await convert(batch, (g) => fromLichess(g, who), tally, onGames);
    onProgress({ ...tally, done: seen, total: Math.max(total, seen) });
    if (done) break;
  }
  return { who, ...tally };
}

// ---------- What the games add up to ----------

/**
 * A summary of one site's games (records from the store, in any order), small enough to keep in settings:
 *   { count, first, last: when the oldest and newest ended, record: { rapid: [won, lost, drawn], … },
 *     now: { rapid: latest rating, … }, best: { rapid: highest, … },
 *     ratings: { rapid: [[day, rating], …] oldest first, the last rated game of each day } }
 */
export function summarize(games) {
  const out = { count: games.length, first: null, last: null, record: {}, now: {}, best: {}, ratings: {} };
  const days = {};
  for (const g of [...games].sort((a, b) => a.at - b.at)) {
    out.first ??= g.at;
    out.last = g.at;
    if (!g.speed) continue;
    const rec = (out.record[g.speed] ||= [0, 0, 0]);
    rec[{ win: 0, loss: 1 }[g.result] ?? 2] += 1;
    if (!Number.isFinite(g.myRating)) continue;
    out.now[g.speed] = g.myRating;
    out.best[g.speed] = Math.max(out.best[g.speed] || 0, g.myRating);
    (days[g.speed] ||= new Map()).set(dayKey(g.at), g.myRating);
  }
  for (const [speed, map] of Object.entries(days)) out.ratings[speed] = [...map].slice(-SERIES_DAYS);
  return out;
}

/** Rating lines for the Progress page: [{ kind, name, series: [{ t, v }] }], rapid and blitz first. imports: { chesscom: summary, … } */
export function ratingLines(imports) {
  const rows = [];
  for (const [site, sum] of Object.entries(imports || {})) {
    for (const [speed, label] of SPEEDS) {
      const days = sum?.ratings?.[speed];
      if (!days?.length || !SITES[site]) continue;
      rows.push({ kind: `${site}:${speed}`, name: `${SITES[site].name} ${label.toLowerCase()}`, series: days.map(([key, v]) => ({ t: new Date(`${key}T12:00:00`).getTime(), v })) });
    }
  }
  const order = (r) => SPEEDS.findIndex(([s]) => r.kind.endsWith(`:${s}`));
  return rows.sort((a, b) => order(a) - order(b));
}

/** The rating to go by when suggesting openings: the latest rapid one, or else the type played most. */
export function importedRating(imports) {
  let best = null;
  for (const sum of Object.values(imports || {})) {
    for (const [speed, v] of Object.entries(sum?.now || {})) {
      const played = (sum.record[speed] || []).reduce((a, b) => a + b, 0) * (speed === 'rapid' ? 3 : 1);
      if (!best || played > best.played) best = { rating: v, played };
    }
  }
  return best?.rating ?? null;
}
