// Understanding a spoken move: turns what was heard ("knight to f3", "e4",
// "bee five", "castle short") into one of the legal moves. Used by the open
// mic of the desktop app (js/mic.js, js/analysis.js).

const LETTER_WORDS = {
  a: 'a', ay: 'a', eh: 'a', alpha: 'a', alfa: 'a',
  b: 'b', be: 'b', bee: 'b', bea: 'b', bravo: 'b',
  c: 'c', see: 'c', sea: 'c', cee: 'c', si: 'c', charlie: 'c',
  d: 'd', dee: 'd', de: 'd', delta: 'd',
  e: 'e', ee: 'e', echo: 'e',
  f: 'f', ef: 'f', eff: 'f', foxtrot: 'f',
  g: 'g', gee: 'g', ji: 'g', jee: 'g', golf: 'g',
  h: 'h', aitch: 'h', age: 'h', each: 'h', hotel: 'h',
};
const DIGIT_WORDS = {
  1: '1', one: '1', won: '1', first: '1',
  2: '2', two: '2', to: '2', too: '2', second: '2',
  3: '3', three: '3', tree: '3', free: '3', third: '3',
  4: '4', four: '4', for: '4', fore: '4', fourth: '4',
  5: '5', five: '5', fifth: '5',
  6: '6', six: '6', sex: '6', sixth: '6',
  7: '7', seven: '7', seventh: '7',
  8: '8', eight: '8', ate: '8', eighth: '8',
};
const PIECE_WORDS = {
  knight: 'n', night: 'n', nite: 'n', knights: 'n', horse: 'n', n: 'n',
  bishop: 'b', bishops: 'b',
  rook: 'r', rock: 'r', rooks: 'r', tower: 'r', brook: 'r',
  queen: 'q', queens: 'q',
  king: 'k', kings: 'k',
  pawn: 'p', pawns: 'p', porn: 'p', prawn: 'p', pond: 'p', paun: 'p',
};
// Whole phrases the recognizer often hears instead of a square.
const PHRASES = [
  [/\bbefore\b/g, 'b 4'],
  [/\bbe for\b/g, 'b 4'],
  [/\bsee for\b/g, 'c 4'],
  [/\beat\b/g, 'e 8'],
  [/\bhey\b/g, 'a'],
];

/**
 * Pulls a target square (and maybe a piece) out of a phrase.
 * @returns {{ square: string|null, piece: string|null, castle: 'k'|'q'|null }}
 */
export function parsePhrase(text) {
  let t = ` ${String(text).toLowerCase()} `.replace(/[.,!?;:'"]/g, ' ').replace(/-/g, ' ');
  for (const [re, rep] of PHRASES) t = t.replace(re, rep);
  // "e4", "f 3", "B5" are split into a letter token and a digit token.
  t = t.replace(/\b([a-h])\s*([1-8])\b/g, '$1 $2');
  const words = t.split(/\s+/).filter(Boolean);

  let square = null;
  let piece = null;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const letter = LETTER_WORDS[w];
    const digit = DIGIT_WORDS[words[i + 1]];
    if (letter && digit) {
      square = letter + digit; // keep the last square said ("knight on g1 to f3" -> f3)
      i++;
      continue;
    }
    if (PIECE_WORDS[w] && w !== 'b') {
      // "b" alone is a file, not a bishop.
      piece = PIECE_WORDS[w];
    }
  }

  let castle = null;
  if (!square && /\b(castle|castles|castling|o o)\b/.test(t)) {
    castle = /\b(long|queen ?side|queens side|o o o)\b/.test(t) ? 'q' : 'k';
  }
  return { square, piece, castle };
}

/**
 * Finds the legal moves a phrase could mean.
 * @param {Array<{from,to,piece,flags}>} legal  chess.js verbose moves
 * @param {string[]} alternatives               recognizer guesses
 * @returns {{ moves: object[], parsed: object|null, heard: string }}
 */
export function matchMoves(legal, alternatives) {
  let fallback = null;
  for (const heard of alternatives) {
    const parsed = parsePhrase(heard);
    let moves = [];
    if (parsed.castle) {
      moves = legal.filter((m) => m.flags.includes(parsed.castle));
    } else if (parsed.square) {
      moves = legal.filter((m) => m.to === parsed.square);
      if (parsed.piece) {
        const narrowed = moves.filter((m) => m.piece === parsed.piece);
        if (narrowed.length) moves = narrowed;
      }
    }
    // Promotions come as four moves to the same square: keep one, the board asks which piece.
    const seen = new Set();
    moves = moves.filter((m) => !seen.has(m.from + m.to) && seen.add(m.from + m.to));
    if (moves.length) return { moves, parsed, heard };
    fallback ||= { moves: [], parsed: parsed.square || parsed.castle ? parsed : null, heard };
  }
  return fallback || { moves: [], parsed: null, heard: alternatives[0] || '' };
}

const ASKING = /\b(what|why|how|should|could|would|can|is|are|does|do|did|if|which|where|when|who|tell|show|explain)\b/i;

/**
 * The one legal move a short phrase names, or null. A longer sentence or a
 * question that happens to name a square ("what if I play e4?") is not a move.
 */
export function spokenMove(legal, text) {
  if (ASKING.test(text) || text.trim().split(/\s+/).length > 5) return null;
  const { moves } = matchMoves(legal, [text]);
  return moves.length === 1 ? moves[0] : null;
}
