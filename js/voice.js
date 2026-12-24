// Voice input: listens once with the browser's speech recognition and turns
// what was said ("knight to f3", "e4", "bee five", "castle short") into a move request.

import { setListening } from './sound.js';

const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;

export const supported = Boolean(Recognition);

let active = null;

/**
 * Listens for one phrase. Resolves with the recognizer's guesses (best first),
 * or rejects with an Error whose message is friendly enough to show.
 * With hold: true it keeps listening until release() is called (push to talk).
 */
export function listen({ hold = false } = {}) {
  if (!Recognition) return Promise.reject(new Error("Voice input isn't available in this browser. Try Safari or Chrome."));
  stop();
  return new Promise((resolve, reject) => {
    const rec = new Recognition();
    active = rec;
    rec.lang = navigator.language?.startsWith('en') ? navigator.language : 'en-US';
    rec.interimResults = false;
    rec.continuous = hold;
    rec.maxAlternatives = 5;
    let done = false;
    let latest = null;
    const finish = (fn, v) => {
      if (done) return;
      done = true;
      if (active === rec) active = null;
      if (!active) setListening(false);
      fn(v);
    };
    rec.onresult = (e) => {
      const res = e.results[e.results.length - 1];
      const out = [];
      for (let i = 0; i < res.length; i++) out.push(res[i].transcript);
      latest = out;
      // Push to talk waits for the key to come up; tap to talk takes the first phrase.
      if (!hold) finish(resolve, out);
    };
    rec.onerror = (e) => {
      const msg = {
        'not-allowed': 'Microphone access is blocked. Allow it for this site in Settings, then try again.',
        'service-not-allowed': 'Speech recognition is turned off. On iPad, turn on Dictation in Settings > General > Keyboard.',
        'no-speech': "I didn't hear anything. Tap the mic and say a square, like \"e4\".",
        'audio-capture': "Couldn't use the microphone.",
        network: 'Speech recognition needs an internet connection.',
        aborted: '',
      }[e.error] ?? `Voice input failed (${e.error}).`;
      finish(reject, new Error(msg));
    };
    rec.onend = () => (latest ? finish(resolve, latest) : finish(reject, new Error("I didn't catch that. Try again.")));
    setListening(true);
    try {
      rec.start();
    } catch (err) {
      finish(reject, new Error(String(err.message || err)));
    }
  });
}

export function stop() {
  if (active) {
    try { active.abort(); } catch { /* already stopped */ }
    active = null;
    setListening(false);
  }
}

/** Push to talk: stop listening and use what was heard so far. */
export function release() {
  if (active) {
    try { active.stop(); } catch { /* already stopped */ }
  }
}

export const isListening = () => active !== null;

// ---------- Understanding what was said ----------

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

/**
 * First square named in the guesses (for the square trainer). Guesses that
 * match one of the offered answers win over ones that don't.
 */
export function firstSquare(alternatives, preferred = []) {
  const found = alternatives.map((h) => parsePhrase(h).square).filter(Boolean);
  return found.find((sq) => preferred.includes(sq)) || found[0] || null;
}
