// Small helpers shared by the puzzle and coach modes.

/** Square -> piece code ("wK") for the board. */
export function positionMap(chess) {
  const map = {};
  for (const row of chess.board()) {
    for (const p of row) if (p) map[p.square] = p.color + p.type.toUpperCase();
  }
  return map;
}

export function kingInCheckSquare(chess) {
  if (!chess.inCheck()) return null;
  for (const row of chess.board()) {
    for (const p of row) if (p && p.type === 'k' && p.color === chess.turn()) return p.square;
  }
  return null;
}

/** chess.js throws on illegal moves; return null instead. */
export function tryMove(chess, move) {
  try {
    return chess.move(move);
  } catch {
    return null;
  }
}

export function applyUci(chess, u) {
  return tryMove(chess, { from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
}

export function uci(m) {
  return m.from + m.to + (m.promotion || '');
}

export function lastMove(chess) {
  const h = chess.history({ verbose: true });
  return h[h.length - 1] || null;
}

export function drawPosition(board, chess, move, extra = {}) {
  board.setPosition(positionMap(chess), move);
  board.setMarks({
    last: move ? [move.from, move.to] : [],
    check: kingInCheckSquare(chess),
    hint: [],
    ...extra,
  });
}

/** Draws a position from a whole game, with the sun as far around as the game is. */
export function drawGame(board, chess, move, extra) {
  const [, turn, , , , number] = chess.fen().split(' ');
  board.setMoves(Number(number) - 1 + (turn === 'b' ? 0.5 : 0));
  drawPosition(board, chess, move, extra);
}

export const colorName = (c) => (c === 'w' ? 'White' : 'Black');

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const PIECE_NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
export const pieceName = (t) => PIECE_NAMES[t] || 'piece';

/** Scrolls back up if the board is out of view (on phones the page is longer than the screen). */
export function showBoard() {
  const r = document.getElementById('board').getBoundingClientRect();
  if (r.top < -r.height * 0.15) scrollTo({ top: 0, behavior: 'smooth' });
}
