// How the player's games went, split three ways: by color, by time of day and
// by opening. Counting only, for the Progress page (js/report.js draws it).
//
// A game is a record from the game store: { id, at, src, startFen, moves,
// color: 'w' | 'b', result: 'win' | 'loss' | 'draw', opening: { eco, name } },
// where `opening` is optional and worked out from the moves when it's missing.

import { readOpening } from './openings.js';

/** Parts of the day, by the hour a game ended (the device's clock). */
export const TIMES = [
  { id: 'morning', name: 'Morning', note: '5 to noon', from: 5, to: 12 },
  { id: 'afternoon', name: 'Afternoon', note: 'noon to 5', from: 12, to: 17 },
  { id: 'evening', name: 'Evening', note: '5 to 10', from: 17, to: 22 },
  { id: 'night', name: 'Night', note: '10 to 5', from: 22, to: 29 },
];

export const SOURCES = { coach: 'Coach', friend: 'Friends', live: 'Live', chesscom: 'Chess.com', lichess: 'Lichess' };
const MIN = 3;  // games before a group is worth a sentence

const tally = (extra = {}) => ({ ...extra, games: 0, won: 0, lost: 0, drawn: 0 });
function count(t, result) {
  t.games += 1;
  t[{ win: 'won', loss: 'lost' }[result] || 'drawn'] += 1;
}
/** Points out of 100: a win is one, a draw is half. */
export const score = (t) => (t.games ? Math.round(((t.won + t.drawn / 2) / t.games) * 100) : null);

/** "Italian Game: Giuoco Piano" belongs with the other Italian Games. */
const family = (name) => name.split(/[:,]/)[0].trim();

/** The opening a game went into, or null for one from an unusual position, or before the book has loaded. */
function openingOf(game) {
  if (game.opening?.name) return family(game.opening.name);
  if (game.startFen && !game.startFen.startsWith('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w')) return null;
  // An imported game was already looked up in the book when it came in.
  if (game.src === 'chesscom' || game.src === 'lichess') return '';
  const plies = readOpening(game.moves.slice(0, 24), game.startFen);
  if (!plies) return null;
  const name = plies.at(-1)?.name;
  return name ? family(name) : '';
}

/**
 * games: finished games. Returns
 * { total, color: { w, b }, times: [per part of the day], openings: { w: [], b: [] } most played first, notes: [sentences] },
 * where every group is { name, games, won, lost, drawn }.
 */
export function playStats(games) {
  const all = tally();
  const color = { w: tally({ name: 'White' }), b: tally({ name: 'Black' }) };
  const times = TIMES.map((t) => tally({ ...t }));
  const openings = { w: new Map(), b: new Map() };
  for (const g of games) {
    if (!['win', 'loss', 'draw'].includes(g.result) || !color[g.color]) continue;
    count(all, g.result);
    count(color[g.color], g.result);
    const hour = new Date(g.at).getHours();
    count(times.find((t) => (hour >= t.from && hour < t.to) || hour + 24 < t.to), g.result);
    const name = openingOf(g);
    if (name === null) continue;
    const key = name || 'No named opening';
    if (!openings[g.color].has(key)) openings[g.color].set(key, tally({ name: key, unnamed: !name }));
    count(openings[g.color].get(key), g.result);
  }
  const sorted = (map) => [...map.values()].sort((a, b) => a.unnamed - b.unnamed || b.games - a.games || score(b) - score(a));
  const out = { total: all.games, all, color, times, openings: { w: sorted(openings.w), b: sorted(openings.b) } };
  out.notes = notes(out);
  return out;
}

/** What stands out, in words. Only says something when there are enough games behind it. */
function notes({ color, times, openings }) {
  const out = [];
  const { w, b } = color;
  if (w.games >= MIN && b.games >= MIN) {
    const gap = score(w) - score(b);
    if (Math.abs(gap) >= 10) {
      const [up, down] = gap > 0 ? [w, b] : [b, w];
      out.push(`You do better as ${up.name}: ${score(up)} points out of 100, against ${score(down)} as ${down.name}.`);
    } else out.push(`You do about as well with either color: ${score(w)} out of 100 as White, ${score(b)} as Black.`);
  } else if (w.games + b.games >= MIN && Math.min(w.games, b.games) === 0) {
    out.push(`All of these games were as ${w.games ? 'White' : 'Black'}. Play some as ${w.games ? 'Black' : 'White'} too.`);
  }
  const played = times.filter((t) => t.games >= MIN).sort((x, y) => score(y) - score(x));
  if (played.length >= 2 && score(played[0]) - score(played.at(-1)) >= 15) {
    out.push(`Your best time of day is the ${played[0].name.toLowerCase()} (${score(played[0])} out of 100). The ${played.at(-1).name.toLowerCase()} is your worst (${score(played.at(-1))}).`);
  }
  for (const c of ['w', 'b']) {
    const known = openings[c].filter((o) => !o.unnamed && o.games >= MIN).sort((x, y) => score(y) - score(x));
    if (!known.length) continue;
    const best = known[0], worst = known.at(-1);
    const side = c === 'w' ? 'White' : 'Black';
    if (known.length >= 2 && score(best) - score(worst) >= 15) {
      out.push(`As ${side}, the ${best.name} works best for you (${won(best)}). The ${worst.name} costs you most (${won(worst)}).`);
    }
  }
  return out;
}

const won = (t) => `${t.won} of ${t.games} won`;
