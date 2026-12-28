// The game review: how good each move of a finished game was, in the app's own
// sky names (see RATINGS in js/insight.js), and which tactics each side landed.
// It only works things out from what the engine found; js/analysis.js shows it.

import { Chess } from './vendor/chess.js';
import { MATE } from './engine.js';
import { judge } from './explain.js';
import { POINTS, RATINGS, rating, whiteShare } from './insight.js';
import { applyUci } from './chess-util.js';
import { exchange, net, skill, skillOfLine, tradeValue } from './skills.js';

const SACRIFICE = 2;    // points a move has to give up to count as a sacrifice
const ONLY_MOVE = 20;   // how much better than the next move, in shares of the winning bar, the only good move is
const CHANCE = 200;     // centipawns ahead a move could have put you, for a missed chance
const LOOK_AHEAD = 5;   // half-moves a tactic gets to win something
const BAD = ['miss', 'mistake', 'blunder'];

const isMate = (score) => score > MATE - 200;
/** Moves until mate for the side whose score this is. */
const mateIn = (score) => Math.ceil((MATE - score) / 2);

/** Does this move leave the piece that moved to be taken, for less than it took? */
function sacrifices(fen, move) {
  const chess = new Chess(fen);
  const m = applyUci(chess, move);
  if (!m || m.piece === 'k' || m.promotion) return false;
  return exchange(chess, m.to) - (m.captured ? POINTS[m.captured] : 0) >= SACRIFICE;
}

/**
 * How good a move was: a rating from RATINGS.
 *   fen, move      the position before, and the move played (UCI)
 *   top, second    the engine's best two lines before the move: { move, score } for the mover
 *   after          the engine's score after the move, for the mover
 *   book           { name } if it's a known opening move
 *   prev           the move played just before (a chess.js move), if any
 */
export function rate({ fen, move, top, second = null, after, book = null, prev = null }) {
  const v = judge(top, move, after, book);
  if (v.id === 'best') {
    const share = (score) => whiteShare(Math.max(-MATE, Math.min(MATE, score)));
    // A sacrifice only shines when there was no easy win without it, and it doesn't lose.
    if (after > -50 && (isMate(top.score) || !second || second.score < 600) && sacrifices(fen, move)) return rating('brilliant');
    if (second && share(top.score) - share(second.score) >= ONLY_MOVE && share(top.score) >= 30) {
      const chess = new Chess(fen);
      const m = applyUci(new Chess(fen), move);
      const takesBack = m?.captured && prev?.captured && prev.to === m.to;
      // Taking back, or taking something that's free, is the only good move too, but anyone finds it.
      if (m && !takesBack && !(m.captured && tradeValue(chess, m.san) >= 1)) return rating('great');
    }
  } else if (['mistake', 'blunder'].includes(v.id) && top.score >= CHANCE && after >= -100) {
    return rating('miss');
  }
  return v;
}

/**
 * The tactics each side landed in a game: [{ ply, color, skill }], where ply is the move's number counted in half-moves from 1.
 * plies: one entry per move played: { fen: the position before, m: the chess.js move, uci, rating: its id,
 *   after: the engine's score once it was played, for the mover, top: its best line before: { score }, line: the engine's best play after it (UCI) }
 * A tactic counts when the engine agrees it wins something and the game then showed it: points won
 * within a few moves, or checkmate at the end of a mate that was played the quickest way.
 */
export function tactics(plies) {
  const found = [];
  const worth = (m) => (m.captured ? POINTS[m.captured] : 0) + (m.promotion ? POINTS[m.promotion] - 1 : 0);
  const busyUntil = { w: -1, b: -1 };  // the moves that carry out a tactic are part of it
  for (const [i, p] of plies.entries()) {
    const me = p.m.color;
    if (i <= busyUntil[me] || BAD.includes(p.rating) || isMate(p.after)) continue;
    // What happened next in the game, until the taking stops.
    let end = Math.min(plies.length, i + LOOK_AHEAD);
    while (end < plies.length && end < i + 2 * LOOK_AHEAD && plies[end].m.captured) end += 1;
    const played = plies.slice(i, end).map((x) => x.m);
    // Taking back is a trade, not a win: what they just took on that square comes off.
    const before = plies[i - 1]?.m;
    const owed = before?.captured && p.m.captured && before.to === p.m.to ? worth(before) : 0;
    const won = net(played, me) - owed;
    if (won <= 0) continue;
    const id = skillOfLine(p.fen, [p.uci, ...(p.line || []).slice(0, LOOK_AHEAD - 1)]);
    if (!id || id.startsWith('mate') || id === 'backrank') continue;
    if (id === 'loose' && POINTS[p.m.captured] < 3) continue;  // a pawn is not a piece
    // With no pattern to point at, only a clear win that starts quietly or with a sacrifice is a combination.
    if (id === 'combo' && !(p.rating === 'brilliant' || (!p.m.captured && won >= 2))) continue;
    found.push({ ply: i + 1, color: me, skill: id });
    // It lasts until the move that puts them ahead for good measure: ahead even after the reply.
    let sum = -owed;
    busyUntil[me] = i;
    for (const [j, m] of played.entries()) {
      sum += (m.color === me ? 1 : -1) * worth(m);
      if (m.color !== me && sum > 0) { busyUntil[me] = i + j - 1; break; }
      if (j === played.length - 1) busyUntil[me] = i + j;
    }
  }
  const mate = mated(plies);
  if (mate) found.push(mate);
  return found.sort((a, b) => a.ply - b.ply);
}

/** The checkmate at the end, counted from the first move of the quickest mate the winner played all the way. */
function mated(plies) {
  const last = plies.at(-1);
  if (!last || !last.m.san.endsWith('#')) return null;
  const me = last.m.color;
  let start = plies.length - 1;
  for (let i = start - 2, n = 2; i >= 0; i -= 2, n += 1) {
    const p = plies[i];
    if (!p.top || !isMate(p.top.score) || mateIn(p.top.score) !== n || !isMate(p.after)) break;
    start = i;
  }
  const id = skillOfLine(plies[start].fen, plies.slice(start).map((p) => p.uci));
  return id ? { ply: start + 1, color: me, skill: id } : null;
}

/** How many moves of each rating each side played: { w: { best: 3, … }, b: { … } }. */
export function tally(plies) {
  const out = { w: {}, b: {} };
  for (const p of plies) if (p.rating) out[p.m.color][p.rating] = (out[p.m.color][p.rating] || 0) + 1;
  return out;
}

/** "a fork", "a back-rank mate": a landed tactic in a sentence. */
export function tacticWords(id) {
  return { fork: 'a fork', pin: 'a pin', skewer: 'a skewer', discovered: 'a discovered attack', loose: 'a loose piece', combo: 'a combination',
    passed: 'a passed pawn', mate1: 'a mate in 1', backrank: 'a back-rank mate', mate2: 'a mate in 2', mate3: 'a longer mate' }[id] || skill(id).name.toLowerCase();
}

/** One word for the bubble on the board. */
export function tacticShort(id) {
  return { fork: 'Fork', pin: 'Pin', skewer: 'Skewer', discovered: 'Discovered attack', loose: 'Loose piece', combo: 'Combination',
    passed: 'Passed pawn', mate1: 'Mate in 1', backrank: 'Back-rank mate', mate2: 'Mate in 2', mate3: 'Long mate' }[id] || skill(id).name;
}

// ---------- Pictures ----------

// One small picture per rating, so no two are told apart by color alone.
const ICONS = {
  // A star bursting: eight rays.
  brilliant: '<path d="M12 1.5l1.7 6.4 5.7-3.3-3.3 5.7 6.4 1.7-6.4 1.7 3.3 5.7-5.7-3.3-1.7 6.4-1.7-6.4-5.7 3.3 3.3-5.7L1.5 12l6.4-1.7-3.3-5.7 5.7 3.3z"/>',
  // The North Star: four long points.
  great: '<path d="M12 1c.9 6.2 3.8 9.1 10 11-6.2 1.9-9.1 4.8-10 11-.9-6.2-3.8-9.1-10-11 6.2-1.9 9.1-4.8 10-11z"/>',
  best: '<path d="M12 2.2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8-6.1-3.5-6.1 3.5 1.4-6.8-5.1-4.7 6.9-.8z"/>',
  good: '<circle cx="12" cy="12" r="5"/>',
  book: '<path d="M11 6.2C9.3 5 7 4.5 3 4.5v13.6c4 0 6.3.5 8 1.7V6.2Zm2 0v13.6c1.7-1.2 4-1.7 8-1.7V4.5c-4 0-6.3.5-8 1.7Z"/>',
  // Haze: three wavy lines.
  inaccuracy: '<path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M3 7c3-2.5 6 2.5 9 0s6 2.5 9 0M3 12c3-2.5 6 2.5 9 0s6 2.5 9 0M3 17c3-2.5 6 2.5 9 0s6 2.5 9 0"/>',
  // A comet going by: a head and its tail.
  miss: '<circle cx="17" cy="7" r="4.2"/><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M12.5 9.5L3 16M15 12.5L7.5 21M10 6.5L3.5 9.5"/>',
  // Storm: a bolt of lightning.
  mistake: '<path d="M14.5 1.5L4.5 13.5h6l-2 9 11-13h-6.5z"/>',
  // A black hole: a ring around nothing.
  blunder: '<path fill-rule="evenodd" d="M12 2a10 10 0 100 20 10 10 0 000-20zm0 5a5 5 0 110 10 5 5 0 010-10z"/>',
};

/** The picture for a rating, in the color of the text around it. */
export const ratingIcon = (id, size = 16) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="currentColor" aria-hidden="true">${ICONS[id]}</svg>`;

/** A rating as a small round (good) or square (bad) mark with its picture, named for screen readers. */
export const ratingMark = (id) => `<span class="mark ${id} tone-${RATINGS[id].tone}" role="img" aria-label="${RATINGS[id].name}, ${RATINGS[id].plain}" title="${RATINGS[id].name} (${RATINGS[id].plain})">${ratingIcon(id, 14)}</span>`;
