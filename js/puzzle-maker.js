// The coach's puzzle maker: takes a moment from a game where a better move was
// there, and decides whether it makes a fair puzzle. It asks the strong engine,
// and only keeps positions where one move (or two) is clearly better than the
// rest. When the next move is the only good one as well, the puzzle goes on.

import { Chess } from './vendor/chess.js';
import { MATE } from './engine.js';
import { applyUci } from './chess-util.js';

export const WORTH = 0.25;    // how much of the winning chances a move has to throw away to be worth a puzzle
const CLOSE = 0.07;    // moves this near the best one are right answers too
const CLEAR = 0.2;     // every other move has to be at least this much worse
const LOST = -0.5;     // a position this bad even with the best move teaches little
const MATE_PLIES = 5;  // checkmates up to three moves deep are puzzles in themselves
const MAX_MOVES = 3;   // the player's moves in one puzzle
const LINES = 4;

const mateIn = (score) => (score > MATE - 200 ? MATE - score : 0);  // half-moves, or 0

/** A score (centipawns for the side to move) as winning chances, from -1 (lost) to 1 (won). */
export function chances(score) {
  if (Math.abs(score) > MATE - 200) return Math.sign(score);
  return 2 / (1 + Math.exp(-0.00368208 * score)) - 1;
}

/**
 * The right answers in a position, if there are few enough to ask for.
 * look(fen, lines) resolves to { lines: [{ move, score, line }] }, best first.
 * Returns { best, answers: [uci], clear } or null if the engine has nothing.
 */
async function judge(look, fen) {
  const seen = await look(fen, LINES);
  const lines = seen?.lines;
  if (!lines?.length || seen.weak) return null;
  const [best] = lines;
  const legal = new Chess(fen).moves().length;
  const quick = mateIn(best.score) && mateIn(best.score) <= MATE_PLIES;
  const right = quick ? lines.filter((l) => l.score >= best.score)
    : lines.filter((l) => chances(best.score) - chances(l.score) <= CLOSE);
  const rest = lines.filter((l) => !right.includes(l));
  const clear = right.length <= 2 && right.length < legal
    && (quick || (rest.length > 0 && chances(best.score) - chances(rest[0].score) >= CLEAR));
  return { best, answers: right.map((l) => l.move), clear, quick, lines };
}

/**
 * Looks at one move of a game. fen is the position before it, played the move (UCI).
 * Resolves to null when the engine can't say, otherwise
 *   { cost, drop, best, after, reply, puzzle }
 * cost is in centipawns and drop in winning chances; best is the engine's line, after the
 * score once the move was played (for the player) and reply the line that punishes it.
 * puzzle is { moves, ok } when the moment makes a fair one: the player's moves and the
 * replies between them, and every right answer to the last move.
 */
export async function studyMove(look, fen, played) {
  const first = await judge(look, fen);
  if (!first) return null;
  const { best } = first;
  const chess = new Chess(fen);
  if (!applyUci(chess, played)) return null;
  let after, reply = [];
  if (chess.isGameOver()) after = chess.isCheckmate() ? MATE : 0;
  else {
    const seen = await look(chess.fen(), 1);
    if (!seen?.lines?.length || seen.weak) return null;
    after = -seen.lines[0].score;
    reply = seen.lines[0].line;
  }
  // The engine may have looked deeper after the move than before it.
  const top = Math.max(best.score, after);
  let drop = chances(top) - chances(after);
  // Walking past a quick checkmate is a miss, even when the game was won anyway.
  const missedMate = first.quick && !(mateIn(after) && mateIn(after) <= mateIn(best.score) + 1);
  if (missedMate) drop = Math.max(drop, WORTH);
  const out = { cost: top - after, drop, best, after, reply, puzzle: null };
  if (drop < WORTH || first.answers.includes(played) || !first.clear || chances(best.score) < LOST) return out;

  // The puzzle goes on while there is exactly one good move.
  const moves = [best.move];
  let ok = first.answers;
  let at = new Chess(fen);
  applyUci(at, best.move);
  let line = best.line.slice(1);
  for (let n = 1; n < MAX_MOVES && ok.length === 1 && !at.isGameOver(); n++) {
    let answer = line[0];
    if (!answer || !applyUci(new Chess(at.fen()), answer)) {
      answer = (await look(at.fen(), 1))?.lines?.[0]?.move;
      if (!answer) break;
    }
    const next = new Chess(at.fen());
    if (!applyUci(next, answer) || next.isGameOver()) break;
    const then = await judge(look, next.fen());
    if (!then?.clear) break;
    // Not a puzzle move if anything else keeps most of the advantage, or the fight is over.
    if (!then.quick && chances(then.best.score) < chances(best.score) - CLOSE * 2) break;
    moves.push(answer, then.best.move);
    ok = then.answers;
    at = next;
    applyUci(at, then.best.move);
    line = then.best.line.slice(1);
  }
  out.puzzle = { moves, ok, line: [...moves, ...line].slice(0, Math.max(5, moves.length)) };
  return out;
}
