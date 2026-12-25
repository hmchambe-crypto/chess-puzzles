// The skills the app teaches: what they are called, which puzzles belong to
// which one, and plain explanations of why a puzzle's answer works.

import { Chess } from './vendor/chess.js';
import { applyUci, pieceName, positionMap } from './chess-util.js';
import { POINTS, playLine } from './insight.js';

/** kind: how a skill is practiced ('puzzle', 'drill' or 'squares'). */
export const GROUPS = [
  { id: 'mates', name: 'Finish the game', skills: [
    { id: 'mate1', name: 'Mate in 1', kind: 'puzzle', what: 'Checkmate in a single move', tip: 'Look at every check first. Then ask where the king could run.' },
    { id: 'backrank', name: 'Back-rank mate', kind: 'puzzle', what: 'A king trapped behind its own pawns', tip: 'When a king has no way off its first row, look for a rook or queen that can land there.' },
    { id: 'mate2', name: 'Mate in 2', kind: 'puzzle', what: 'A forced checkmate in two moves', tip: 'Start with checks that leave only one or two answers, then look for the mate.' },
    { id: 'mate3', name: 'Longer mates', kind: 'puzzle', what: 'A forced checkmate in three moves or more', tip: 'Keep giving checks and count the squares the king has left after each one.' },
    { id: 'passed', name: 'Passed pawns', kind: 'puzzle', what: 'Getting a pawn to the last row', tip: 'A pawn close to the last row is worth a lot. See if anything can still stop it.' },
  ] },
  { id: 'win', name: 'Win pieces', skills: [
    { id: 'loose', name: 'Loose pieces', kind: 'puzzle', what: 'Taking a piece nothing protects', tip: 'After every move, ask which of their pieces has no protector.' },
    { id: 'fork', name: 'Forks', kind: 'puzzle', what: 'One piece attacks two things at once', tip: 'Look for a square where one of your pieces hits two of theirs. Knights and queens are best at it.' },
    { id: 'pin', name: 'Pins', kind: 'puzzle', what: 'A piece that can’t move, because of what’s behind it', tip: 'When their king or queen stands behind another piece on a line, attack the piece in front.' },
    { id: 'skewer', name: 'Skewers', kind: 'puzzle', what: 'Hit a big piece and win the one behind it', tip: 'Look for two of their pieces on one line, with the more valuable one in front.' },
    { id: 'discovered', name: 'Discovered attacks', kind: 'puzzle', what: 'Move one piece to open the way for another', tip: 'Look for your pieces standing in front of your own rook, bishop or queen.' },
    { id: 'combo', name: 'Combinations', kind: 'puzzle', what: 'Several ideas in a row, often giving something up first', tip: 'Look at checks, captures and threats, even the ones that seem to lose a piece.' },
  ] },
  { id: 'safety', name: 'Stay safe', skills: [
    { id: 'safe', name: 'Is it safe?', kind: 'drill', what: 'Checking your move before you play it', tip: 'Before you let go of a piece, ask what they can take or attack next.' },
    { id: 'threat', name: 'Their threat', kind: 'drill', what: 'Seeing what their last move attacks', tip: 'After each of their moves, ask what it attacks now that it didn’t before.' },
    { id: 'trade', name: 'Count the trade', kind: 'drill', what: 'Working out who comes out ahead', tip: 'Count attackers and protectors on the square, and take with your cheapest piece first.' },
  ] },
  { id: 'board', name: 'Know the board', skills: [
    { id: 'center4', name: 'Center 4', kind: 'squares', what: 'd4, e4, d5 and e5', tip: 'Start from e4: column e, row 4. The other three touch it.' },
    { id: 'center16', name: 'Center 16', kind: 'squares', what: 'c3 to f6, the middle of the board', tip: 'Find the center 4 first, then step one square out.' },
    { id: 'side', name: 'Your side', kind: 'squares', what: 'Rows 1 to 4', tip: 'The queens start on column d and the kings on column e.' },
    { id: 'all64', name: 'All 64', kind: 'squares', what: 'Every square on the board', tip: 'Rows count up from White’s side. Black’s pieces start on 7 and 8.' },
  ] },
];

export const SKILLS = GROUPS.flatMap((g) => g.skills.map((s) => ({ ...s, group: g.id })));
const BY_ID = new Map(SKILLS.map((s) => [s.id, s]));
export const skill = (id) => BY_ID.get(id);

/** Puzzle themes that make up each skill; the first match wins. The same list is in scripts/build_puzzles.py. */
const THEMES = [
  ['backrank', ['backRankMate']],
  ['mate1', ['mateIn1']],
  ['mate2', ['mateIn2']],
  ['mate3', ['mateIn3', 'mateIn4', 'mateIn5']],
  ['fork', ['fork']],
  ['pin', ['pin']],
  ['skewer', ['skewer']],
  ['discovered', ['discoveredAttack', 'doubleCheck', 'discoveredCheck']],
  ['passed', ['promotion', 'advancedPawn', 'pawnEndgame']],
  ['loose', ['hangingPiece', 'trappedPiece']],
];

/** The skill a puzzle teaches. */
export function skillOf(puzzle) {
  if (puzzle.skill) return puzzle.skill;
  return THEMES.find(([, themes]) => themes.some((t) => puzzle.themes.includes(t)))?.[0] || 'combo';
}

// ---------- Geometry ----------

const LINES = { b: [[1, 1], [1, -1], [-1, 1], [-1, -1]], r: [[1, 0], [-1, 0], [0, 1], [0, -1]] };
LINES.q = [...LINES.b, ...LINES.r];
const other = (c) => (c === 'w' ? 'b' : 'w');
const worth = (type) => (type === 'k' ? 100 : POINTS[type]);

const at = (file, rank) => (file >= 0 && file < 8 && rank >= 1 && rank <= 8 ? 'abcdefgh'[file] + rank : null);

/** The first two pieces a line piece on `from` sees in one direction. */
function along(chess, from, [df, dr]) {
  const seen = [];
  let f = 'abcdefgh'.indexOf(from[0]) + df, r = Number(from[1]) + dr;
  for (let sq = at(f, r); sq && seen.length < 2; sq = at(f += df, r += dr)) {
    const p = chess.get(sq);
    if (p) seen.push({ ...p, square: sq });
  }
  return seen;
}

export const pieces = (chess, color) => Object.entries(positionMap(chess))
  .filter(([, code]) => code[0] === color)
  .map(([square, code]) => ({ square, color, type: code[1].toLowerCase() }));

/** Things of theirs that the piece on `from` attacks and that are worth attacking. */
export function targets(chess, from) {
  const me = chess.get(from);
  return pieces(chess, other(me.color)).filter((p) => {
    if (p.type === 'p' || !chess.attackers(p.square, me.color).includes(from)) return false;
    return worth(p.type) > worth(me.type) || !chess.attackers(p.square, p.color).length;
  }).sort((a, b) => worth(b.type) - worth(a.type));
}

/** A line on which `color` pins or skewers something: { by, front, behind }, or null. Looks at the piece on `first` before the others. */
export function lineUp(chess, color, wanted, first) {
  for (const p of pieces(chess, color).sort((a, b) => (b.square === first) - (a.square === first))) {
    for (const dir of LINES[p.type] || []) {
      const [front, behind] = along(chess, p.square, dir);
      if (!behind || front.color === color || behind.color === color || front.type === 'p' && wanted === 'skewer') continue;
      const pinned = worth(behind.type) > worth(front.type) && worth(behind.type) > worth(p.type);
      if (wanted === 'pin' ? pinned : worth(front.type) > worth(behind.type) && worth(front.type) > worth(p.type) && behind.type !== 'p') {
        return { by: p, front, behind };
      }
    }
  }
  return null;
}

/** A line piece behind the move that now attacks something it didn't before. */
export function uncovered(before, after, move) {
  for (const p of pieces(after, move.color)) {
    if (p.square === move.to || !LINES[p.type] || !before.get(p.square)) continue;  // not the rook that just castled
    const old = new Set(targets(before, p.square).map((t) => t.square));
    const hit = targets(after, p.square).find((t) => !old.has(t.square));
    if (hit) return { by: p, hit };
  }
  return null;
}

/** Fewest points `color` gives up or most it wins by starting captures on `square` (0 if it's better not to). */
export function exchange(chess, square) {
  const options = chess.moves({ verbose: true }).filter((m) => m.to === square && m.captured);
  if (!options.length) return 0;
  const m = options.sort((a, b) => worth(a.piece) - worth(b.piece))[0];
  chess.move(m);
  const gain = POINTS[m.captured] + (m.promotion ? POINTS[m.promotion] - 1 : 0) - exchange(chess, square);
  chess.undo();
  return Math.max(0, gain);
}

/** What capturing with `move` comes to, in points, once both sides stop taking on that square. */
export function tradeValue(chess, move) {
  const m = chess.move(move);
  const value = POINTS[m.captured] + (m.promotion ? POINTS[m.promotion] - 1 : 0) - exchange(chess, m.to);
  chess.undo();
  return value;
}

// ---------- Explaining ----------

const list = (words) => (words.length < 2 ? words[0] || '' : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);
const the = (p) => `the ${pieceName(p.type)} on ${p.square}`;

/** Points won by `color` along a line of chess.js moves. */
export function net(moves, color) {
  return moves.reduce((sum, m) => sum + (m.color === color ? 1 : -1) * ((m.captured ? POINTS[m.captured] : 0) + (m.promotion ? POINTS[m.promotion] - 1 : 0)), 0);
}

/** What makes the line work, for one skill, or null if it can't be pointed at. */
function reason(id, fen, moves) {
  const chess = new Chess(fen);
  const me = moves[0].color;
  for (const m of moves) {
    const before = new Chess(chess.fen());
    chess.move(m.san);
    if (m.color !== me) continue;
    if (id === 'fork') {
      const hit = targets(chess, m.to);
      if (hit.length > 1) return `Your ${pieceName(m.promotion || m.piece)} on ${m.to} attacks ${list(hit.slice(0, 3).map(the))} at once, and they can’t save everything.`;
    } else if (id === 'pin' || id === 'skewer') {
      const x = lineUp(chess, me, id, m.to);
      if (x && id === 'pin') return `Their ${pieceName(x.front.type)} on ${x.front.square} is pinned by your ${pieceName(x.by.type)}: ${x.behind.type === 'k' ? 'it isn’t allowed to move, because their king is' : `if it moves, you take ${the(x.behind)}`} ${x.behind.type === 'k' ? 'right behind it' : 'behind it'}.`;
      if (x) return `Your ${pieceName(x.by.type)} attacks ${the(x.front)}. When it moves away, ${the(x.behind)} behind it is yours.`;
    } else if (id === 'discovered') {
      const x = uncovered(before, chess, m);
      if (x) return `Moving your ${pieceName(m.piece)} opened the line for your ${pieceName(x.by.type)} on ${x.by.square}, which now attacks ${the(x.hit)}.`;
    } else if (id === 'loose' && m.captured) {
      const guards = before.attackers(m.to, other(me)).length;
      if (!guards) return `Nothing protected the ${pieceName(m.captured)} on ${m.to}, so you could take it for free.`;
      if (worth(m.captured) > worth(m.piece)) return `The ${pieceName(m.captured)} on ${m.to} is worth more than your ${pieceName(m.piece)}, so taking it wins points even if they take back.`;
    } else if (id === 'passed' && m.promotion) {
      return `Your pawn reached ${m.to} and became a ${pieceName(m.promotion)}.`;
    } else if (id === 'combo' && moves.length > 1) {
      const lost = moves[1].captured && moves[1].to === m.to ? POINTS[m.piece] - (m.captured ? POINTS[m.captured] : 0) : 0;
      if (lost > 0) return `You gave up your ${pieceName(m.piece)} on ${m.to} to pull their ${pieceName(moves[1].piece)} away from its job.`;
      return null;
    }
  }
  return null;
}

/** Why a checkmate is one. */
function mateReason(chess, last, backrank) {
  const king = pieces(chess, chess.turn()).find((p) => p.type === 'k');
  const by = chess.attackers(king.square, last.color).map((sq) => `your ${pieceName(chess.get(sq).type)} on ${sq}`);
  if (backrank) return `${last.san} is checkmate. ${cap(list(by))} checks the king along its first row, and its own pawns block the way out.`;
  const guard = chess.attackers(last.to, last.color);
  const safe = king && Math.abs(last.to.charCodeAt(0) - king.square.charCodeAt(0)) < 2 && Math.abs(last.to[1] - king.square[1]) < 2 && guard.length;
  return `${last.san} is checkmate. ${cap(list(by))} give${by.length > 1 ? '' : 's'} check, and the king has no safe square.${safe ? ` It can’t take on ${last.to}, because your ${pieceName(chess.get(guard[0]).type)} protects that square.` : ''}`;
}

const cap = (s) => s && s[0].toUpperCase() + s.slice(1);

function outcome(moves, chess, color) {
  if (chess.isCheckmate()) return '';
  const points = net(moves, color);
  if (points > 0) return `You come out ${points} point${points === 1 ? '' : 's'} ahead.`;
  return '';
}

/**
 * Explains a puzzle once it's over: { name, why, tip }.
 * `own` puzzles come from the player's games and carry what happened there.
 */
export function explain(puzzle) {
  const id = skillOf(puzzle);
  const { name, tip } = skill(id);
  const start = playLine(puzzle.fen, puzzle.moves.slice(0, 1)).chess.fen();
  const { own } = puzzle;
  const { moves, chess } = playLine(start, own?.line?.length ? own.line : puzzle.moves.slice(1));
  if (!moves.length) return { id, name, why: '', tip };
  const me = moves[0].color;
  let why;
  if (own?.kind === 'mistake') {
    why = `In the game you played ${own.played}. ${whatHappens(puzzle, own)}`;
    why += ` ${moves[0].san} was better.`;
  } else {
    why = chess.isCheckmate() ? mateReason(chess, moves.at(-1), id === 'backrank')
      : reason(id, start, moves)
        || (id === 'passed' ? `${moves[0].san} helps your pawn toward the last row, where it becomes a queen.` : `${moves[0].san} was the strongest move here.`);
    why = `${why} ${outcome(moves, chess, me)}`.trim();
    if (own) why += ` In the game you played ${own.played}.`;
  }
  return { id, name, why, tip };
}

/** What the other side could do after a mistake in the player's own game. */
function whatHappens(puzzle, own) {
  const after = playLine(puzzle.fen, [puzzle.moves[0], own.playedUci]).chess;
  const { moves, chess } = playLine(after.fen(), own.bad || []);
  if (!moves.length) return 'That gave something away.';
  if (chess.isCheckmate()) return `That let them play ${moves[0].san}, with checkmate to follow.`;
  const lost = net(moves, moves[0].color);
  const first = moves[0].captured ? `take your ${pieceName(moves[0].captured)} with ${moves[0].san}` : `play ${moves[0].san}`;
  return `That let them ${first}${lost > 0 ? `, and you end up ${lost} point${lost === 1 ? '' : 's'} behind` : ''}.`;
}

// ---------- Naming what happened in the player's own games ----------

/**
 * The skill that would have found `line` (UCI, the player to move first),
 * or null if the move is good for reasons that don't make a clear lesson.
 */
export function skillOfLine(fen, line) {
  const { moves, chess } = playLine(fen, line);
  if (!moves.length) return null;
  const last = moves.at(-1);
  if (chess.isCheckmate() && last.color === moves[0].color) {
    const n = Math.ceil(moves.length / 2);
    const king = pieces(chess, chess.turn()).find((p) => p.type === 'k');
    const home = chess.turn() === 'w' ? '1' : '8';
    if ('rq'.includes(last.promotion || last.piece) && king.square[1] === home && last.to[1] === home) {
      const up = home === '1' ? 2 : 7, f = 'abcdefgh'.indexOf(king.square[0]);
      const own = [f - 1, f, f + 1].map((x) => at(x, up)).filter(Boolean).filter((sq) => chess.get(sq)?.color === king.color).length;
      if (own > 1) return 'backrank';
    }
    return n === 1 ? 'mate1' : n === 2 ? 'mate2' : 'mate3';
  }
  const me = moves[0].color;
  if (net(moves, me) <= 0) return null;
  const short = moves.slice(0, 3);
  if (moves[0].captured && !new Chess(fen).attackers(moves[0].to, other(me)).length) return 'loose';
  if (short.some((m) => m.color === me && m.promotion)) return 'passed';
  for (const id of ['fork', 'discovered']) if (reason(id, fen, moves.slice(0, 1))) return id;
  const after = new Chess(fen);
  after.move(moves[0].san);
  for (const id of ['skewer', 'pin']) if (lineUp(after, me, id, moves[0].to)?.by.square === moves[0].to) return id;
  if (moves[0].captured && worth(moves[0].captured) > worth(moves[0].piece)) return 'loose';
  return 'combo';
}
