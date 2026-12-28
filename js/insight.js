// Turning engine numbers into things a person can read: material counts,
// "who's winning" percentages, move labels and one-line descriptions of a line.

import { Chess } from './vendor/chess.js';
import { MATE } from './engine.js';
import { applyUci } from './chess-util.js';

export const POINTS = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const START_COUNT = { p: 8, n: 2, b: 2, r: 2, q: 1 };
const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const PLURAL = { p: 'pawns', n: 'knights', b: 'bishops', r: 'rooks', q: 'queens' };

/**
 * Pieces each side has taken, and the material difference.
 * @returns {{ took: { w: string[], b: string[] }, diff: number }}  diff > 0 means White is ahead
 */
export function material(chess) {
  const count = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
  let diff = 0;
  for (const row of chess.board()) {
    for (const p of row) {
      if (!p || p.type === 'k') continue;
      count[p.color][p.type]++;
      diff += (p.color === 'w' ? 1 : -1) * POINTS[p.type];
    }
  }
  // What White took is what Black is missing (and the other way round).
  const took = { w: [], b: [] };
  for (const [taker, victim] of [['w', 'b'], ['b', 'w']]) {
    for (const t of ['q', 'r', 'b', 'n', 'p']) {
      const missing = Math.max(0, START_COUNT[t] - count[victim][t]);
      for (let i = 0; i < missing; i++) took[taker].push(t);
    }
  }
  return { took, diff };
}

/** One side of the captured-pieces row: who, what they took, and their lead in points. */
export function materialHtml(chess, color, who, pieceUrl) {
  const { took, diff } = material(chess);
  const victim = color === 'w' ? 'b' : 'w';
  const img = (t) => `<img src="${pieceUrl(victim + t.toUpperCase())}" alt="${NAMES[t]}">`;
  // One group per kind of piece, so phones can put a gap between them.
  const pieces = [...new Set(took[color])]
    .map((t) => `<span class="grp ${t}">${took[color].filter((x) => x === t).map(img).join('')}</span>`).join('');
  const lead = color === 'w' ? diff : -diff;
  return `<span class="who">${who}</span><span class="caps">${pieces}</span>${lead > 0 ? `<span class="lead">+${lead}</span>` : ''}`;
}

/** Engine score (side to move's view) -> White's view. */
export function whiteScore(score, turn) {
  return turn === 'w' ? score : -score;
}

export function isMate(score) {
  return Math.abs(score) > MATE - 200;
}

/** Text for an eval in White's view: "+1.4", "-0.3", "M3" / "-M2". */
export function evalText(white) {
  if (isMate(white)) {
    const n = Math.ceil((MATE - Math.abs(white)) / 2);
    return `${white > 0 ? '' : '-'}M${Math.max(1, n)}`;
  }
  const v = white / 100;
  return `${v > 0 ? '+' : ''}${v.toFixed(1)}`;
}

/** 0..100: how much of the bar is White's. */
export function whiteShare(white) {
  if (isMate(white)) return white > 0 ? 100 : 0;
  return 50 + 50 * (2 / (1 + Math.exp(-white / 350)) - 1);
}

/**
 * The app's own names for how good a move was, from the night sky: bright for
 * good, dark for bad. `plain` is the usual chess word, shown next to the name.
 * tone: 'good' is drawn in blue and 'bad' in yellow. big: a moment worth stopping at.
 */
export const RATINGS = {
  brilliant: { name: 'Supernova', plain: 'brilliant move', what: 'You gave something up, and it was the best move on the board.', tone: 'good', big: true },
  great: { name: 'North Star', plain: 'the only good move', what: 'The one move that worked. Everything else was clearly worse.', tone: 'good', big: true },
  best: { name: 'Bright star', plain: 'best move', what: 'The engine’s favorite move.', tone: 'good' },
  good: { name: 'Steady star', plain: 'good move', what: 'A solid move that gives nothing away.', tone: 'good' },
  book: { name: 'Star chart', plain: 'opening move', what: 'A known opening move.', tone: 'good' },
  inaccuracy: { name: 'Haze', plain: 'inaccuracy', what: 'Not the clearest move. There was something a little better.', tone: 'bad' },
  miss: { name: 'Passing comet', plain: 'missed chance', what: 'There was a chance to get well ahead, and it flew by.', tone: 'bad', big: true },
  mistake: { name: 'Storm', plain: 'mistake', what: 'This move made things clearly worse.', tone: 'bad', big: true },
  blunder: { name: 'Black hole', plain: 'blunder', what: 'This move gave away a lot.', tone: 'bad', big: true },
};

/** A rating by id: { id, label: the sky name, plain, what, tone, big }. */
export const rating = (id) => ({ id, label: RATINGS[id].name, ...RATINGS[id] });
/** "Bright star (best move)" */
export const ratingWords = (id) => `${RATINGS[id].name} (${RATINGS[id].plain})`;

/** How good a move was, from the drop in the mover's evaluation (centipawns). */
export function classify(drop, wasBest) {
  if (wasBest) return rating('best');
  if (drop <= 40) return rating('good');
  if (drop <= 120) return rating('inaccuracy');
  if (drop <= 300) return rating('mistake');
  return rating('blunder');
}

/** Plays a UCI line from a FEN. Returns the chess.js moves (stops at the first illegal one). */
export function playLine(fen, line) {
  const c = new Chess(fen);
  const out = [];
  for (const u of line) {
    const m = applyUci(c, u);
    if (!m) break;
    out.push(m);
  }
  return { moves: out, chess: c };
}

function listPieces(types) {
  const counts = {};
  for (const t of types) counts[t] = (counts[t] || 0) + 1;
  const parts = Object.entries(counts)
    .sort((a, b) => POINTS[b[0]] - POINTS[a[0]])
    .map(([t, n]) => (n === 1 ? `${/^[aeiou]/.test(NAMES[t]) ? 'an' : 'a'} ${NAMES[t]}` : `${n} ${PLURAL[t]}`));
  if (parts.length <= 1) return parts[0] || '';
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/**
 * Describes what happens along a line for `me` (the player's color), e.g.
 * "You lose a bishop." / "The coach wins a pawn, and it's checkmate."
 * @param names  { w: 'You', b: 'The coach' } style labels for each color
 */
export function describeLine(fen, line, names) {
  const { moves, chess } = playLine(fen, line);
  const took = { w: [], b: [] };
  for (const m of moves) if (m.captured) took[m.color].push(m.captured);
  const parts = [];
  const net = { w: 0, b: 0 };
  for (const c of ['w', 'b']) net[c] = took[c].reduce((s, t) => s + POINTS[t], 0) - took[c === 'w' ? 'b' : 'w'].reduce((s, t) => s + POINTS[t], 0);
  if (chess.isCheckmate()) {
    const winner = chess.turn() === 'w' ? 'b' : 'w';
    parts.push(`${names[winner]} ${names[winner] === 'You' ? 'win' : 'wins'} by checkmate.`);
  } else {
    for (const c of ['w', 'b']) {
      if (!took[c].length) continue;
      parts.push(`${names[c]} ${names[c] === 'You' ? 'take' : 'takes'} ${listPieces(took[c])}.`);
    }
    const ahead = net.w > 0 ? 'w' : net.b > 0 ? 'b' : null;
    if (ahead && parts.length > 1) parts.push(`${names[ahead]} ${names[ahead] === 'You' ? 'come' : 'comes'} out ${net[ahead]} point${net[ahead] === 1 ? '' : 's'} ahead.`);
    if (!parts.length) parts.push('No material changes hands.');
  }
  return { text: parts.join(' '), moves, mate: chess.isCheckmate(), net };
}

/** "1. e4 e5 2. Nf3" style text for a line, starting from a FEN. */
export function lineSan(fen, moves) {
  const c = new Chess(fen);
  let num = Number(fen.split(' ')[5]) || 1;
  let white = c.turn() === 'w';
  const out = [];
  moves.forEach((m, i) => {
    if (white) out.push(`${num}. ${m.san}`);
    else out.push(i === 0 ? `${num}… ${m.san}` : m.san);
    if (!white) num++;
    white = !white;
  });
  return out;
}
