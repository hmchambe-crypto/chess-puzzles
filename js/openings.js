// The opening book: which positions are known openings, and what they're called.
// Everything is in openings/openings.json, so it works offline.

import { Chess } from './vendor/chess.js';
import { applyUci } from './chess-util.js';

/** Losing more than this (centipawns) is still called a mistake, even in the book: some named openings are traps. */
export const BOOK_COST = 200;

let book = null;     // { names, positions } once loaded
let loading = null;
let last = null;     // the latest answer from readOpening, which is asked for over and over

/** Loads the book. Resolves to true, or false if it couldn't be loaded (the next call tries again). */
export function loadOpenings() {
  loading ||= fetch('openings/openings.json')
    .then((r) => { if (!r.ok) throw new Error(`openings.json: ${r.status}`); return r.json(); })
    .then((data) => { book = data; return true; })
    .catch((err) => { console.warn('No opening book', err); loading = null; return false; });
  return loading;
}

/** A short key for a position: the pieces, whose turn it is and castling, but not the move number. */
export function positionKey(fen) {
  const s = fen.split(' ').slice(0, 3).join(' ');
  // cyrb53, a 53-bit hash by bryc (public domain).
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    a = Math.imul(a ^ ch, 2654435761);
    b = Math.imul(b ^ ch, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** null if the position isn't in the book, otherwise { eco, name }, which are null if it has no name of its own. */
export function lookUp(fen) {
  const i = book?.positions[positionKey(fen)];
  if (i === undefined) return null;
  if (i < 0) return { eco: null, name: null };
  const full = book.names[i];
  return { eco: full.slice(0, 3), name: full.slice(4) };
}

/**
 * The opening of a game, move by move. Entry i is about moves[i]:
 *   { san, color, book: was it a book move, eco, name: the opening so far, or null }
 * null until the book has loaded.
 */
export function readOpening(moves, startFen) {
  if (!book) return null;
  const id = `${startFen || ''} ${moves.join(' ')}`;
  if (last?.id === id) return last.plies;
  const chess = startFen ? new Chess(startFen) : new Chess();
  const plies = [];
  let eco = null, name = null;
  for (const u of moves) {
    const m = applyUci(chess, u);
    if (!m) break;
    const found = lookUp(chess.fen());
    if (found?.name) ({ eco, name } = found);
    plies.push({ san: m.san, color: m.color, book: Boolean(found), eco, name });
  }
  last = { id, plies };
  return plies;
}

const BOOK_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M11 6.2C9.3 5 7 4.5 3 4.5v13.6c4 0 6.3.5 8 1.7V6.2Zm2 0v13.6c1.7-1.2 4-1.7 8-1.7V4.5c-4 0-6.3.5-8 1.7Z"/></svg>';

/** The mark for a book move in a list of moves. */
export const bookMark = `<span class="mark book" role="img" aria-label="book move" title="Book move">${BOOK_ICON}</span>`;

/**
 * The opening after `ply` moves, for the status card: its name, and whether each side's latest move was a book move.
 * names: { w: 'You', b: 'Coach' }, already safe to put in HTML. '' when there's nothing to say.
 */
export function openingHtml(moves, startFen, ply, names) {
  const plies = readOpening(moves, startFen)?.slice(0, ply);
  if (!plies?.length) return '';
  const now = plies.at(-1);
  let out = plies.length;  // the first move after the last book move
  while (out && !plies[out - 1].book) out--;
  // The latest two moves, until both sides have played on outside the book.
  let note;
  if (plies.length - out < 2) {
    note = plies.slice(-2).map((p) => `<span class="op-move ${p.book ? 'in' : ''}">${p.book ? BOOK_ICON : ''}${names[p.color]}: ${p.san}<span class="op-word">, ${p.book ? 'book move' : 'not in the book'}</span></span>`).join('');
  } else {
    const p = plies[out];
    note = `<span class="op-move">Out of the book since move ${Math.floor(out / 2) + 1} (${names[p.color]}: ${p.san})</span>`;
  }
  return `${now.name ? `<div class="op-name">${now.name}</div>` : ''}<div class="op-moves">${note}</div>`;
}
