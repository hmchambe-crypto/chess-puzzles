// Reading the opening lessons (js/opening-lessons.js): turning a written line
// into moves with reasons, choosing what to suggest at a rating, and finding
// where a game left a line. No screens here: those are in js/opening-mode.js.

import { Chess } from './vendor/chess.js';
import { OPENINGS } from './opening-lessons.js';
import { uci } from './chess-util.js';

/** Rating bands for suggestions, by game rating (not puzzle rating). */
export const BANDS = [
  { from: 0, name: 'Under 800', focus: 'Principles first: center, pieces out, castle. About five moves of each line is plenty.' },
  { from: 800, name: '800 to 1200', focus: 'The first variations and the well-known traps.' },
  { from: 1200, name: '1200 and up', focus: 'A second choice for each job, and longer lines.' },
];

export const SLOTS = [
  { id: 'w', name: 'As White', short: 'White' },
  { id: 'e4', name: 'As Black, against the king’s pawn (e4)', short: 'Against e4' },
  { id: 'd4', name: 'As Black, against the queen’s pawn (d4)', short: 'Against d4' },
];

/** The band a rating falls in: 0, 1 or 2. No rating counts as the first band. */
export const bandOf = (rating) => BANDS.reduce((at, b, i) => ((rating || 0) >= b.from ? i : at), 0);

export const openingById = (id) => OPENINGS.find((o) => o.id === id) || null;

/** The opening and line for a line's id, or null. */
export function findLine(id) {
  for (const o of OPENINGS) {
    const line = o.lines.find((l) => l.id === id);
    if (line) return { opening: o, line };
  }
  return null;
}

/** A position without its move counters, so the same position reached in another order matches. */
const spot = (fen) => fen.split(' ').slice(0, 4).join(' ');

/** "1. e4 {why} e5" -> [{ san, note, bad }] */
function tokens(pgn) {
  const out = [];
  for (const [, note, word] of pgn.matchAll(/\{([^}]*)\}|(\S+)/g)) {
    if (note !== undefined) {
      if (out.length) out.at(-1).note = note.replace(/\s+/g, ' ').trim();
    } else if (!/^\d+\.+$/.test(word)) {
      out.push({ san: word.replace(/[?!]+$/, ''), note: '', bad: word.endsWith('?') });
    }
  }
  return out;
}

const parsed = new Map();

/**
 * An opening's lines as moves: Map of line id ->
 *   [{ san, uci, from, to, color, mine, note, bad, fen: the position before it }]
 * A learner's move with no reason of its own borrows the one another line gives the same move.
 * Throws if a line has a move that can't be played.
 */
export function readOpening(o) {
  if (parsed.has(o.id)) return parsed.get(o.id);
  const notes = new Map();
  const lines = new Map();
  for (const line of o.lines) {
    const chess = new Chess();
    const moves = tokens(line.pgn).map((t) => {
      const fen = chess.fen();
      let m;
      try { m = chess.move(t.san); } catch { throw new Error(`${line.id}: can't play ${t.san}`); }
      const key = `${spot(fen)} ${m.san}`;
      if (t.note && !notes.has(key)) notes.set(key, t.note);
      return { san: m.san, uci: uci(m), from: m.from, to: m.to, color: m.color, mine: m.color === o.side, note: t.note, bad: t.bad, fen, key };
    });
    lines.set(line.id, moves);
  }
  for (const moves of lines.values()) for (const m of moves) if (!m.note && m.mine) m.note = notes.get(m.key) || '';
  parsed.set(o.id, lines);
  return lines;
}

/** The moves of one line (see readOpening). */
export const readLine = (o, line) => readOpening(o).get(line.id);

/** How many moves the learner makes in a line. */
export const ownMoves = (o, line) => readLine(o, line).filter((m) => m.mine).length;

/** The lines of an opening that suit a band, main line first. */
export const linesFor = (o, band) => o.lines.filter((l) => l.band <= band);

/**
 * What to suggest at a rating: for each job (as White, against e4, against d4), the openings
 * of the player's band and below, newest band first. Moving up a band only ever adds.
 * [{ slot, openings: [opening] }]
 */
export function suggestions(rating) {
  const band = bandOf(rating);
  return SLOTS.map((slot) => ({
    slot,
    openings: OPENINGS.filter((o) => o.slot === slot.id && o.band <= band).sort((a, b) => b.band - a.band),
  }));
}

/** Another line of the same opening that plays `u` in this position, or null. */
export function otherLineWith(o, line, fen, u) {
  for (const [id, moves] of readOpening(o)) {
    if (id === line.id) continue;
    if (moves.some((m) => m.mine && m.uci === u && spot(m.fen) === spot(fen))) return o.lines.find((l) => l.id === id);
  }
  return null;
}

/**
 * The moves the other side might play next in an opening, after `played` (UCI moves from the start):
 * every line that has gone this way so far gives its next move. Main lines count three times.
 * [] once the game has left all of them.
 */
export function replies(o, played) {
  const out = [];
  for (const line of o.lines) {
    const moves = readLine(o, line);
    if (moves.length <= played.length || played.some((u, i) => moves[i].uci !== u)) continue;
    const next = moves[played.length];
    if (next.mine) continue;
    for (let n = line.kind === 'main' ? 3 : 1; n > 0; n--) out.push(next.uci);
  }
  return out;
}

/**
 * Where a game left the lines the player is learning.
 *   played: the game's moves (UCI, from the usual start), color: the player's side, ids: openings being learned
 * Returns null if the game never followed one of them, otherwise
 *   { opening, line, ply, move: the learned move there (see readOpening), played: what was played, stayed: true if it never left }
 * The line that was followed the longest counts.
 */
export function leftLine(played, color, ids) {
  let best = null;
  for (const id of ids) {
    const o = openingById(id);
    if (!o || o.side !== color) continue;
    for (const line of o.lines) {
      const moves = readLine(o, line);
      let ply = 0;
      while (ply < moves.length && ply < played.length && moves[ply].uci === played[ply]) ply++;
      // Following it means the player made at least two of its moves, and not only moves every opening shares.
      const own = moves.slice(0, ply).filter((m) => m.mine).length;
      if (own < 2) continue;
      const rank = ply * 2 + (line.kind === 'main' ? 1 : 0);
      if (best && best.rank >= rank) continue;
      const next = moves[ply];
      best = { rank, opening: o, line, ply, move: next || null, played: played[ply] || null, stayed: !next || !played[ply], theirs: Boolean(next && !next.mine) };
    }
  }
  return best;
}
