// What masters play: for an opening position, the moves played in master games,
// how often, and how those games ended. The numbers are in openings/masters.json
// (made by scripts/build_masters.mjs from Lichess's broadcast database, CC BY-SA 4.0),
// so it needs no account or key, and works offline once it has been opened.

import { Chess } from './vendor/chess.js';
import { positionKey } from './openings.js';
import { uci } from './chess-util.js';

let data = null;
let loading = null;

/** Loads the numbers once. Resolves to true, or false if they couldn't be loaded (the next call tries again). */
export function loadMasters() {
  loading ||= fetch(new URL('../openings/masters.json', import.meta.url))
    .then((r) => { if (!r.ok) throw new Error(`masters.json: ${r.status}`); return r.json(); })
    .then((d) => { data = d; return true; })
    .catch((err) => { console.warn('No master games', err); loading = null; return false; });
  return loading;
}

export const mastersLoaded = () => Boolean(data);

/** About the games: { games, minElo, from, to, plies }, or null before they're loaded. */
export const mastersInfo = () => data && { games: data.games, minElo: data.minElo, from: data.from, to: data.to, plies: data.plies };

/**
 * The moves masters played in a position, most played first:
 *   { total, moves: [{ san, uci, games, white, draws, black }] }
 * null if the position isn't in the file (too rare, or past the opening).
 */
export function mastersAt(fen) {
  const row = data?.positions[positionKey(fen)];
  if (!row) return null;
  const parts = row.split(' ');
  const moves = [];
  for (let i = 0; i + 3 < parts.length; i += 4) {
    let m;
    try { m = new Chess(fen).move(parts[i]); } catch { continue; }  // the same pieces with other rights: not this position
    const [white, draws, black] = [1, 2, 3].map((k) => Number(parts[i + k]));
    moves.push({ san: m.san, uci: uci(m), games: white + draws + black, white, draws, black });
  }
  const total = moves.reduce((n, m) => n + m.games, 0);
  return total ? { total, moves } : null;
}

const pct = (n, of) => Math.round((n / of) * 100);
const count = (n) => n.toLocaleString();

/** A bar in three parts: White wins, draws, Black wins. Each part says its share when there's room. */
function bar(m) {
  const w = pct(m.white, m.games), b = pct(m.black, m.games), d = 100 - w - b;
  const part = (cls, share) => (share ? `<i class="${cls}" style="flex-grow:${share}">${share >= 14 ? `${share}%` : ''}</i>` : '');
  return `<span class="ms-bar" role="img" aria-label="White wins ${w}%, draws ${d}%, Black wins ${b}%">${part('w', w)}${part('d', d)}${part('b', b)}</span>`;
}

/**
 * The list for a position, as HTML. Each move is a button with data-move (UCI).
 * side: the side the person plays ('w' or 'b'), to point out the move that did best for them, or null.
 */
export function mastersHtml(fen, side = null) {
  if (!data) return '<p class="note">Loading the master games…</p>';
  const found = mastersAt(fen);
  const info = mastersInfo();
  const about = `From ${count(info.games)} tournament games where both players were rated ${info.minElo} or more (Lichess broadcasts, ${info.from.slice(0, 4)} to ${info.to.slice(0, 4)}).`;
  if (!found) {
    const past = Number(fen.split(' ')[5]) > info.plies / 2;
    return `<p class="note">${past ? `The numbers stop after move ${info.plies / 2}. From here it’s your own game.` : 'Masters rarely reach this position, so there’s nothing to go by. Go back a move to see what they play instead.'}</p>`;
  }
  const turn = fen.split(' ')[1];
  // The move that scored best for the side to move, among those played often enough to mean something.
  const score = (m) => ((turn === 'w' ? m.white : m.black) + m.draws / 2) / m.games;
  const enough = found.moves.filter((m) => m.games >= Math.max(20, found.total / 20));
  const best = enough.length > 1 ? enough.reduce((a, m) => (score(m) > score(a) ? m : a)) : null;
  const rows = found.moves.slice(0, 8).map((m, i) => `<button class="ms-move" data-move="${m.uci}">
      <span class="ms-san"><b>${m.san}</b><small>${pct(m.games, found.total) || '<1'}% · ${count(m.games)}</small></span>
      ${bar(m)}
      ${i === 0 ? '<small class="ms-tag">Most played</small>' : m === best && best !== found.moves[0] ? `<small class="ms-tag">Scores best for ${turn === 'w' ? 'White' : 'Black'}</small>` : ''}
    </button>`).join('');
  const mine = side && side !== turn ? '<p class="note">These are your opponent’s moves: the replies you’re most likely to meet.</p>' : '';
  return `<div class="ms-key" aria-hidden="true"><span><i class="w"></i>White wins</span><span><i class="d"></i>Draw</span><span><i class="b"></i>Black wins</span></div>
    ${rows}${mine}<p class="note">Tap a move to play it. ${about}</p>`;
}
