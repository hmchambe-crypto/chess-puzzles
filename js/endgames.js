// The endgame lessons: what each one teaches, a line to watch, and how its
// practice positions are chosen. Also the rules of practice: how a move is
// judged, and how the other side answers. No screens here: those are in
// js/endgame-mode.js.
//
// Every position comes from the tablebases (js/endgame-tb.js), so the other side
// always plays the best move there is, and a move is only called a mistake when
// it really throws the result away.
//
// After editing a lesson, run `node scripts/check_endgames.mjs`.

import { Chess } from './vendor/chess.js';
import { probe, read } from './endgame-tb.js';

export const GROUPS = [
  { id: 'mates', name: 'Checkmates', note: 'Finishing a game you have already won.' },
  { id: 'pawns', name: 'King and pawn', note: 'One pawn left: does it become a queen?' },
];

/**
 * band: the rating band it is suggested from (see BANDS in js/study.js).
 * goal: 'mate' checkmate, 'promote' get a queen, 'hold' draw as the lone king. A lesson with `kinds` has more than one.
 * demo: the line to watch. view: the side of the board it is seen from, when that isn't the learner's. moves: [move, what to say], for both sides in turn. `not`: moves that would have been
 *   mistakes at that point, which the words mention (the check script makes sure they are).
 * range: how many moves the checkmate takes in the positions for practice and for the test.
 * slack: how many moves more than the fastest checkmate the test allows.
 */
export const ENDGAMES = [
  {
    id: 'ladder', group: 'mates', band: 0, table: 'KRRK', goal: 'mate',
    name: 'Two rooks: the ladder',
    what: 'Checkmate with two rooks. Your king doesn’t even have to help.',
    idea: 'A rook guards a whole row. One rook shuts the king in, the other checks on the next row, and they take turns like the rungs of a ladder until the king is on the edge.',
    method: [
      'One rook guards a row, so the king can’t cross it.',
      'The other rook checks on the next row. The king has to step back.',
      'Take turns, row by row. The check on the edge is checkmate.',
      'If the king comes next to a rook, don’t check. Slide that rook to the far side, along its own row.',
    ],
    range: { practice: [3, 5], test: [5, 7] }, slack: 4, rounds: 1,
    demo: {
      fen: '8/8/8/3k4/8/8/8/RR4K1 w - - 0 1',
      moves: [
        ['Ra4', 'A rook guards a whole row. The king can never step onto the 4th row now: it is shut into the top half.'],
        ['Ke5', ''],
        ['Rb5+', 'The other rook checks from the next row up. The king has to step back, because the first rook guards the row behind it.'],
        ['Kd6', ''],
        ['Ra6+', 'Now the rooks take turns, like climbing a ladder. The back rook jumps past the front one and checks.'],
        ['Kc7', 'The king walks toward the rooks, hoping to take one.'],
        ['Rh5', 'No check this time: on b7 the rook would be taken. First it slides to the far side. Rooks are just as strong from far away.', { not: ['Rb7+'] }],
        ['Kb7', 'Now the king attacks the other rook.'],
        ['Rg6', 'So that one slides away too, staying on its own row. The king is still shut in.'],
        ['Kc7', ''],
        ['Rh7+', 'Back to the ladder.'],
        ['Kd8', ''],
        ['Rg8#', 'Checkmate. One rook guards the 7th row, and the other checks on the last one.'],
      ],
    },
  },
  {
    id: 'queen', group: 'mates', band: 0, table: 'KQK', goal: 'mate',
    name: 'King and queen',
    what: 'Checkmate with a queen, without letting it slip into stalemate.',
    idea: 'The queen fences the king in from a knight’s move away, and follows it until it is in a corner. Then the queen waits, and your king walks over to help with the checkmate.',
    method: [
      'Put the queen a knight’s move away from their king.',
      'When the king moves, the queen copies the move. No checks: they only let it run.',
      'When the king is in the corner, stop. Make sure it still has a move, or it is stalemate and a draw.',
      'Walk your king over. Then checkmate with the queen, guarded by your king or on the edge row.',
    ],
    range: { practice: [5, 7], test: [8, 10] }, slack: 6, rounds: 1,
    demo: {
      fen: '8/8/8/5k2/8/1Q6/3K4/8 w - - 0 1',
      moves: [
        ['Qe3', 'The queen stands a knight’s move away from the king. From there it fences the king in without a check, and the king can’t attack it.'],
        ['Kg6', ''],
        ['Qf4', 'The king stepped away, and the queen follows with the same step. It is a knight’s move away again, and the fence is smaller.'],
        ['Kg7', ''],
        ['Qf5', 'Follow again. No checks needed.'],
        ['Kh8', 'The king is in the corner.'],
        ['Ke3', 'Stop! One more queen step, to g6 or f7, would leave the king with no move at all. That is stalemate, and a draw. The queen stays where it is, and my king starts walking.', { not: ['Qg6', 'Qf7'] }],
        ['Kg8', 'Their king can only shuffle about.'],
        ['Kf4', ''],
        ['Kh8', ''],
        ['Kg5', ''],
        ['Kg8', ''],
        ['Kg6', 'My king stands in front of theirs and guards the squares it could step forward to.'],
        ['Kh8', ''],
        ['Qf8#', 'Checkmate. The king guards the way out, and the queen checks along the edge.'],
      ],
    },
  },
  {
    id: 'rook', group: 'mates', band: 1, table: 'KRK', goal: 'mate',
    name: 'King and rook',
    what: 'Checkmate with one rook. It takes both your pieces.',
    idea: 'The rook can’t do it alone. Your king walks up to face theirs, and each time the two kings stand face to face, a rook check pushes their king back one row.',
    method: [
      'The rook guards a row, so their king can’t cross it.',
      'Walk your king up until the kings are face to face, one square apart.',
      'Kings face to face and it’s your move: check with the rook. The king has to step back a row.',
      'Not face to face yet? Follow their king, or pass with a small rook move along its row.',
      'If the king attacks your rook, slide it to the far side of the same row.',
    ],
    range: { practice: [5, 9], test: [10, 16] }, slack: 10, rounds: 1,
    demo: {
      fen: '8/4k3/8/4K3/8/8/8/R7 w - - 0 1',
      moves: [
        ['Ra7+', 'The kings are face to face, so their king can’t come forward. A rook check takes away its whole row, and it has to step back.'],
        ['Kd8', ''],
        ['Kd6', 'My king follows and faces theirs again.'],
        ['Ke8', 'The king steps aside.'],
        ['Rb7', 'A waiting move. The rook stays on its row and passes the turn. If their king steps back in front of mine, on d8, the rook checks on b8 and it is checkmate. So it runs the other way.'],
        ['Kf8', ''],
        ['Ke6', 'My king follows, always one row away.'],
        ['Kg8', ''],
        ['Kf6', ''],
        ['Kh8', 'Out of room.'],
        ['Kg6', 'Now their king has only one move, and it is back in front of mine.'],
        ['Kg8', ''],
        ['Rb8#', 'Kings face to face, rook check on the edge: checkmate.'],
      ],
    },
  },
  {
    id: 'square', group: 'pawns', band: 0, table: 'KPK', kinds: ['run', 'catch'],
    name: 'The pawn race',
    what: 'Can the king catch the pawn? See it at a glance, without counting.',
    idea: 'Picture a square from the pawn to the row where it becomes a queen, as wide as it is tall. If their king can step into that square, it catches the pawn. If not, the pawn gets there first.',
    method: [
      'Picture a square from the pawn to its last row, as wide as it is tall.',
      'Their king in the square, or able to step in: the pawn gets caught.',
      'Their king outside: push the pawn and don’t stop.',
      'A pawn on its starting row can jump two squares, so count it as one row further up.',
      'To catch a pawn, run diagonally toward its last row.',
    ],
    rounds: 3,
    demo: {
      fen: '8/8/8/6k1/2P5/8/8/7K w - - 0 1', view: 'w',
      moves: [
        ['c5', 'Can the black king catch this pawn? Picture a square from the pawn to its last row: c5, c8, f8, f5. The king is just outside it, but it is the king’s turn.', { box: ['c5', 'c8', 'f8', 'f5'] }],
        ['Kf6', 'It steps into the square. That is all it takes.', { box: ['c5', 'c8', 'f8', 'f5'] }],
        ['c6', 'The pawn moves, and the square gets smaller: c6, c8, e8, e6.', { box: ['c6', 'c8', 'e8', 'e6'] }],
        ['Ke7', 'The king steps in again, running diagonally toward the pawn’s last row.', { box: ['c6', 'c8', 'e8', 'e6'] }],
        ['c7', '', { box: ['c7', 'c8', 'd8', 'd7'] }],
        ['Kd7', 'In the square again, and right next to the pawn’s last square.', { box: ['c7', 'c8', 'd8', 'd7'] }],
        ['c8=Q+', ''],
        ['Kxc8', 'Caught. If the king had started one step further away, the pawn would have made it. White’s own king was too far away to help, and that is when the square decides.'],
      ],
    },
  },
  {
    id: 'escort', group: 'pawns', band: 1, table: 'KPK', goal: 'promote',
    name: 'King in front of the pawn',
    what: 'Win with one extra pawn: the king leads and the pawn follows.',
    idea: 'A pawn can’t get past a king by itself. Your king has to go first and push theirs out of the way, and it does that by standing face to face with it when it is their turn to move.',
    method: [
      'King first, pawn second. Get your king in front of your pawn.',
      'Stand face to face with their king, one square apart, when it is their move. They have to give way. That is called the opposition.',
      'Go forward on the side they left.',
      'Push the pawn only when your king guards the squares in front of it.',
    ],
    rounds: 3,
    demo: {
      fen: '8/4k3/8/5K2/4P3/8/8/8 w - - 0 1',
      moves: [
        ['Ke5', 'The king steps in front of its pawn, face to face with the other king. Whoever has to move now must give way, and it is Black. Pushing the pawn instead would only draw.', { not: ['e5'] }],
        ['Kd7', 'Black gives way to one side.'],
        ['Kf6', 'So my king goes forward on the other side.'],
        ['Ke8', ''],
        ['Ke6', 'Face to face again. My king is two rows ahead of its pawn, and from here it always wins.'],
        ['Kd8', ''],
        ['Kf7', 'Now the king guards e6, e7 and e8: every square the pawn still has to cross.'],
        ['Kd7', ''],
        ['e5', 'Only now does the pawn start walking.'],
        ['Kd8', ''],
        ['e6', ''],
        ['Kc7', ''],
        ['e7', ''],
        ['Kd7', ''],
        ['e8=Q+', 'A new queen. The rest is the checkmate with king and queen.'],
      ],
    },
  },
  {
    id: 'hold', group: 'pawns', band: 1, table: 'KPK', goal: 'hold',
    name: 'Hold the draw',
    what: 'A pawn down with only your king left? Often you can still save the game.',
    idea: 'Keep your king in front of the pawn. When you have to step back, go straight back, and when their king comes forward, step in front of it. Done right, it ends in stalemate.',
    method: [
      'Get your king in front of the pawn and stay in its way.',
      'When you have to step back, go straight back. Never to the side.',
      'When their king comes forward, step in front of it, face to face.',
      'Don’t be afraid of the last row. That is where the stalemate is.',
    ],
    rounds: 3,
    demo: {
      fen: '8/4k3/8/3KP3/8/8/8/8 b - - 0 1',
      moves: [
        ['Kd7', 'I am a pawn down with only my king. It stands in the pawn’s way, face to face with their king, so theirs can’t come forward.'],
        ['e6+', ''],
        ['Ke7', 'Stay right in front of the pawn.'],
        ['Ke5', ''],
        ['Ke8', 'The move to remember: straight back. A step to the side, to d8 or f8, loses, because their king gets in front of mine and the pawn goes through.', { not: ['Kd8', 'Kf8'] }],
        ['Kd6', ''],
        ['Kd8', 'Their king came forward, so mine steps in front of it. Face to face again.'],
        ['e7+', ''],
        ['Ke8', ''],
        ['Ke6', 'Stalemate. I have no move and I am not in check, so the game is a draw.'],
      ],
    },
  },
  {
    id: 'edge', group: 'pawns', band: 1, table: 'KPK', goal: 'hold',
    name: 'The pawn on the edge',
    what: 'A pawn on the a or h column is the easiest to stop. Know the corner trick.',
    idea: 'On the edge of the board their king has no room to go around yours. Reach the corner in front of the pawn and nothing can push you out of it.',
    method: [
      'Against a pawn on the a or h column, run for the corner in front of it.',
      'Once you are in or next to the corner, just step back and forth there.',
      'If their own king is stuck in front of its pawn on the edge, stay right beside it and it can never get out of the way.',
    ],
    rounds: 3,
    demo: {
      fen: '8/2k5/8/1K6/P7/8/8/8 b - - 0 1',
      moves: [
        ['Kb7', 'The pawn is on the edge, so I run for the corner in front of it.'],
        ['a5', ''],
        ['Ka7', ''],
        ['a6', ''],
        ['Ka8', 'In the corner. Nothing can push me out of here.'],
        ['Kb6', ''],
        ['Kb8', 'Back and forth between the corner and the square beside it.'],
        ['a7+', ''],
        ['Ka8', ''],
        ['Ka6', 'Stalemate, and a draw. With a pawn in the middle of the board their king could have gone around mine. On the edge there is no room.'],
      ],
    },
  },
];

export const endgameById = (id) => ENDGAMES.find((e) => e.id === id) || null;

// ---------- Reading a lesson ----------

/** The line to watch: { fen, side: who the lesson is for, view: whose side of the board it is seen from, moves: [{ san, from, to, note, mine, color, box, not }] }. */
export function readDemo(e) {
  const chess = new Chess(e.demo.fen);
  const side = sideOf(e, e.demo.fen);
  const moves = e.demo.moves.map(([san, note, more = {}]) => {
    const m = chess.move(san.replace(/[+#]$/, ''));
    return { san: m.san, from: m.from, to: m.to, note, mine: m.color === side, color: m.color, box: more.box || null, not: more.not || [] };
  });
  return { fen: e.demo.fen, side, view: e.demo.view || side, moves };
}

/** The side the learner plays in a lesson's demo. */
function sideOf(e, fen) {
  const { strong } = read(fen);
  const weak = strong === 'w' ? 'b' : 'w';
  if (e.kinds) return fen.split(' ')[1] === 'w' ? weak : strong;  // the pawn race is watched from the catching side
  return e.goal === 'hold' ? weak : strong;
}

// ---------- Positions ----------

const FILES = 'abcdefgh';
const file = (s) => s & 7;
const rank = (s) => s >> 3;
const name = (s) => FILES[file(s)] + (rank(s) + 1);
const apart = (a, b) => Math.max(Math.abs(file(a) - file(b)), Math.abs(rank(a) - rank(b)));

/** A position as text. pieces: [[letter, square]], White's in capitals. */
function fenOf(pieces, turn) {
  const at = new Map(pieces.map(([p, s]) => [s, p]));
  const rows = [];
  for (let r = 7; r >= 0; r--) {
    let row = '', gap = 0;
    for (let f = 0; f < 8; f++) {
      const p = at.get(r * 8 + f);
      if (!p) { gap += 1; continue; }
      row += (gap || '') + p;
      gap = 0;
    }
    rows.push(row + (gap || ''));
  }
  return `${rows.join('/')} ${turn} - - 0 1`;
}

/** The same position with the colors swapped and the board turned over. */
export function swapColors(fen) {
  const [rows, turn] = fen.split(' ');
  const swapped = rows.split('/').reverse().map((row) => [...row].map((ch) => (ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase())).join('')).join('/');
  return `${swapped} ${turn === 'w' ? 'b' : 'w'} - - 0 1`;
}

/**
 * What the tables say about a position and each move in it:
 * { win, strong, plies, turn, check, moves: [{ san, from, to, promotion, after, win, plies, takes }] }.
 * A pawn only promotes to a queen or a rook here.
 */
export function look(tables, fen) {
  const chess = new Chess(fen);
  const here = probe(tables, fen);
  const moves = chess.moves({ verbose: true }).filter((m) => !m.promotion || 'qr'.includes(m.promotion)).map((m) => {
    const p = probe(tables, m.after);
    return { san: m.san, from: m.from, to: m.to, promotion: m.promotion || '', after: m.after, win: p.win, plies: p.plies, takes: Boolean(m.captured) };
  });
  return { ...here, turn: chess.turn(), check: chess.inCheck(), moves };
}

/** Moves until checkmate, for the side that is winning. */
export const movesLeft = (plies) => Math.ceil(plies / 2);

/** The kind of round: what the learner has to do, and as which side. */
const KINDS = {
  mate: { you: 'strong', goal: 'mate' },
  promote: { you: 'strong', goal: 'promote' },
  hold: { you: 'weak', goal: 'hold' },
  run: { you: 'strong', goal: 'promote' },
  catch: { you: 'weak', goal: 'hold' },
};

/** Whether a position suits a lesson. w: White's king, b: Black's, xs: White's other pieces. */
const FITS = {
  ladder: ({ tables, fen, b, xs, level, e }) => {
    const p = probe(tables, fen);
    const [low, high] = e.range[level];
    return p.win && movesLeft(p.plies) >= low && movesLeft(p.plies) <= high && xs.every((x) => apart(x, b) > 1);
  },
  queen: (o) => FITS.ladder(o),
  rook: (o) => FITS.ladder(o),

  // The pawn race. Whoever is to move gets there first, and the pawn's own king is too far away to matter.
  square: ({ tables, fen, w, xs: [p], kind }) => {
    if (rank(p) > 4 || apart(w, p) < 3) return false;
    const other = fen.replace(/ [wb] /, (t) => (t === ' w ' ? ' b ' : ' w '));
    const white = probe(tables, kind === 'run' ? fen : other), black = probe(tables, kind === 'run' ? other : fen);
    if (!white.win || black.win) return false;
    const runs = look(tables, kind === 'run' ? fen : other);
    if (runs.moves.some((m) => m.win && m.san[0] === 'K')) return false;
    if (kind === 'run') return true;
    const saves = look(tables, fen).moves.filter((m) => !m.win);
    return saves.length <= 2 && !saves.some((m) => m.takes);
  },

  // The pawn can't win by itself: pushing it now would draw.
  escort: ({ tables, fen, w, b, xs: [p], level }) => {
    if (file(p) === 0 || file(p) === 7 || rank(p) > 4 || apart(w, p) > 2 || rank(b) <= rank(p) || Math.abs(file(b) - file(p)) > 2) return false;
    if (!probe(tables, fen).win) return false;
    const { moves } = look(tables, fen);
    const pushes = moves.filter((m) => m.san[0] !== 'K');
    return pushes.length > 0 && pushes.every((m) => !m.win) && moves.filter((m) => m.win).length <= (level === 'test' ? 1 : 2);
  },

  hold: ({ tables, fen, w, b, xs: [p], level }) => {
    if (file(p) === 0 || file(p) === 7 || rank(p) < 3 || rank(p) > 5 || apart(w, p) > 2 || apart(b, p) > 3) return false;
    return FITS.saved({ tables, fen, most: level === 'test' ? 1 : 2 });
  },
  edge: ({ tables, fen, w, b, xs: [p] }) => {
    if ((file(p) !== 0 && file(p) !== 7) || rank(p) < 2 || rank(p) > 5 || apart(w, p) > 2 || apart(b, p) > 4) return false;
    return FITS.saved({ tables, fen, most: 2 });
  },
  /** A draw that takes care: few moves hold it, and taking the pawn at once isn't one of them. */
  saved: ({ tables, fen, most }) => {
    if (probe(tables, fen).win) return false;
    const { moves } = look(tables, fen);
    const saves = moves.filter((m) => !m.win);
    return moves.length >= 3 && saves.length <= most && !moves.some((m) => m.takes);
  },
};

/**
 * A fresh position for a lesson.
 *   level: 'practice' or 'test'. n: which round it is, for lessons that take turns between kinds.
 * Returns { id, fen, you: 'w' or 'b', goal, kind, best: moves the fastest checkmate takes (for 'mate') }.
 */
export function pick(e, tables, level, n = 0, random = Math.random) {
  const kind = e.kinds ? e.kinds[n % e.kinds.length] : e.goal;
  const { you, goal } = KINDS[kind];
  const letters = read(e.demo.fen).name.slice(1, -1);
  const any = () => Math.floor(random() * 64);
  let fen = null;
  for (let tries = 0; tries < 20000 && !fen; tries++) {
    const w = any(), b = any();
    const xs = [...letters].map(any);
    const all = [w, b, ...xs];
    if (new Set(all).size < all.length || apart(w, b) < 2) continue;
    if (letters.includes('P') && (rank(xs[0]) === 0 || rank(xs[0]) === 7)) continue;
    const made = fenOf([['K', w], ['k', b], ...xs.map((x, i) => [letters[i], x])], you === 'strong' ? 'w' : 'b');
    // With White to move, Black can't already be in check.
    if (you === 'strong' && new Chess(swapTurn(made), { skipValidation: true }).inCheck()) continue;
    if (FITS[e.id]({ tables, fen: made, w, b, xs, level, kind, e })) fen = made;
  }
  if (!fen) fen = fallback(e, you);
  if (random() < 0.5) fen = swapColors(fen);
  return start(e, tables, fen, kind);
}

const swapTurn = (fen) => fen.replace(/ [wb] /, (t) => (t === ' w ' ? ' b ' : ' w '));

/** The demo's own position, if no other can be found. */
function fallback(e, you) {
  const demo = readDemo(e);
  const chess = new Chess(demo.fen);
  const { strong } = read(demo.fen);
  const mine = you === 'strong' ? strong : strong === 'w' ? 'b' : 'w';
  if (chess.turn() !== mine) chess.move(demo.moves[0].san);
  return chess.fen();
}

/** A round from a position. */
export function start(e, tables, fen, kind = e.kinds ? e.kinds[0] : e.goal) {
  const { you, goal } = KINDS[kind];
  const here = probe(tables, fen);
  const weak = here.strong === 'w' ? 'b' : 'w';
  return {
    id: e.id, fen, kind, goal, you: you === 'strong' ? here.strong : weak, strong: here.strong,
    best: goal === 'mate' ? movesLeft(here.plies) : 0,
    allowed: goal === 'mate' ? movesLeft(here.plies) + e.slack : 0,
  };
}

// ---------- Judging a move ----------

const PIECES = { q: 'queen', r: 'rook', p: 'pawn' };
const HOLD_MOVES = 12;  // a draw held this long is a draw

/** A move the learner can make here: a pawn promotes to a queen, or to a rook where only that wins. */
export function moveFor(info, from, to) {
  const found = info.moves.filter((m) => m.from === from && m.to === to);
  return found.find((m) => m.promotion === 'q' && m.win) || found.find((m) => m.win) || found[0] || null;
}

/**
 * What a move by the learner does. round: see start(). info: look() before the move. move: one of info.moves.
 * Returns { kind: 'good' | 'slow' | 'bad', why, answer: their best reply (for 'bad'), better: the move to play instead,
 *   left, was: moves to checkmate after and before (for 'slow') }.
 * why: 'stalemate', 'hangs' (with `piece`), 'draw' (the win is gone), 'loses' (the draw is gone).
 */
export function judge(tables, round, info, move) {
  const after = look(tables, move.after);
  const strong = round.you === round.strong;
  const better = bestMove(info, strong);
  if (!strong) {
    if (move.win) return { kind: 'bad', why: 'loses', better, answer: fastest(after.moves.filter((m) => m.win)) };
    return { kind: 'good' };
  }
  const takes = after.moves.find((m) => m.takes);
  const taken = takes && new Chess(move.after).get(takes.to).type;
  if (!move.win) {
    if (!after.moves.length && !after.check) return { kind: 'bad', why: 'stalemate', better };
    if (takes) return { kind: 'bad', why: 'hangs', piece: PIECES[taken], better, answer: takes };
    return { kind: 'bad', why: 'draw', better, answer: after.moves.find((m) => !m.win) || null };
  }
  if (round.goal !== 'mate') return { kind: 'good' };
  // Still winning with one rook, but that isn't what is being practiced.
  if (takes) return { kind: 'bad', why: 'hangs', piece: PIECES[taken], better, answer: takes };
  const was = movesLeft(info.plies), left = movesLeft(move.plies);
  if (left > was) return { kind: 'slow', left, was, better };
  return { kind: 'good' };
}

const fastest = (moves) => moves.reduce((a, m) => (!a || m.plies < a.plies ? m : a), null);

/** The best move in a position for the side to move: the fastest win, or a move that holds the draw. */
export function bestMove(info, strong) {
  if (strong) return fastest(info.moves.filter((m) => m.win)) || info.moves[0] || null;
  const saves = info.moves.filter((m) => !m.win);
  return saves.find((m) => m.takes) || saves[0] || info.moves.reduce((a, m) => (!a || m.plies > a.plies ? m : a), null);
}

// ---------- The other side ----------

const spot = (fen) => fen.split(' ').slice(0, 2).join(' ');

/**
 * The move the other side plays. seen: positions that have been on the board, so the stronger side
 * doesn't go round in circles when it can't win.
 */
export function answer(tables, round, info, seen = new Set(), random = Math.random) {
  if (!info.moves.length) return null;
  const any = (list) => list[Math.floor(random() * list.length)];
  if (info.turn !== round.strong) {
    // The lone king: take what can be taken, hold a draw if there is one, and otherwise last as long as possible.
    const saves = info.moves.filter((m) => !m.win);
    if (saves.length) return saves.find((m) => m.takes) || any(saves);
    const longest = Math.max(...info.moves.map((m) => m.plies));
    return any(info.moves.filter((m) => m.plies === longest));
  }
  const wins = info.moves.filter((m) => m.win);
  if (wins.length) return fastest(wins);
  // No win: keep the pawn and set the most traps, trying something new each time.
  const rated = info.moves.map((m) => {
    const next = look(tables, m.after);
    const saves = next.moves.filter((x) => !x.win).length;
    let score = next.moves.length ? saves / next.moves.length : 1;
    if (next.moves.some((x) => x.takes)) score += 5;
    if (seen.has(spot(m.after))) score += 2;
    if (m.san[0] !== 'K') score -= 0.05;
    return { m, score };
  });
  const least = Math.min(...rated.map((r) => r.score));
  return any(rated.filter((r) => r.score === least)).m;
}

/**
 * Whether a round is over in this position: null while it goes on, or { ok, why }.
 * why: 'mate', 'queen' (the pawn got there), 'stalemate', 'taken' (nothing left to win with), 'held', 'same' (repeated).
 * held: moves the lone king has made. seen: Map of positions to how often they have come up.
 */
export function over(tables, round, fen, { held = 0, seen = new Map() } = {}) {
  const chess = new Chess(fen);
  const strong = round.you === round.strong;
  if (chess.isCheckmate()) return { ok: strong, why: 'mate' };
  if (chess.isStalemate()) return { ok: !strong, why: 'stalemate' };
  const p = read(fen);
  if (!p || p.name === 'KK') return { ok: !strong, why: 'taken' };
  if (round.goal === 'promote' && !p.name.includes('P')) return probe(tables, fen).win ? { ok: true, why: 'queen' } : null;
  if (round.goal === 'hold' && !probe(tables, fen).win) {
    if (held >= HOLD_MOVES) return { ok: true, why: 'held' };
    if ((seen.get(spot(fen)) || 0) >= 3) return { ok: true, why: 'same' };
  }
  return null;
}

export { name as squareName, spot };
