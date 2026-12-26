#!/usr/bin/env node
// Makes puzzles/ahead.json, the puzzles of the "Look ahead" game (js/ahead.js).
//
// Step N of the game is a forced checkmate in N moves, entered as a whole line
// on a board that doesn't move. For each puzzle this works out every line that
// mates in time: all of the player's moves that still force the mate, and all
// of the other side's legal replies. The app then checks an answer by looking
// it up, so any line that mates in time counts and no engine is needed.
//
// Only forcing puzzles are kept: ones whose tree of mating lines is small.
//
// Usage:
//   node scripts/build_ahead.mjs                      from the bundled puzzles/puzzles.json
//   zstdcat lichess_db_puzzle.csv.zst | node scripts/build_ahead.mjs --csv
//                                                     from the whole Lichess puzzle database (CC0),
//                                                     which has many more deep checkmates
import fs from 'node:fs';
import readline from 'node:readline';
import { Position } from '../js/engine.js';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? fallback : Number(args[i + 1]);
};
const FROM_CSV = args.includes('--csv');
const MAX_STEP = flag('max-step', 8);
const PER_STEP = flag('per-step', 150);   // puzzles kept for each step, easiest first
const MAX_NODES = flag('max-nodes', 120); // moves in a puzzle's tree of mating lines; more than this isn't forcing
const MIN_PER_STEP = flag('min-per-step', 8);  // a step with fewer puzzles than this is left out, and so are the ones after it
const CAP_MS = flag('cap-seconds', 60) * 1000;      // time for one puzzle before it is left out
const STEP_MS = flag('step-minutes', 30) * 60000;  // time for one step before it makes do with what it has
const OUT = new URL('../puzzles/ahead.json', import.meta.url);

// ---------- Checkmate search ----------

const memo = new Map();
let deadline = 0;

/** The side to move can force checkmate with at most k moves of its own. */
function forced(pos, k) {
  if (k === 0) return false;
  const key = `${pos.h1}:${pos.h2}:${k}`;
  const known = memo.get(key);
  if (known !== undefined) return known;
  if (Date.now() > deadline) throw new Error('too slow');
  let ok = false;
  for (const m of pos.legalMoves()) {
    pos.make(m);
    // The last move has to be a check, which is quick to see.
    const wins = (k > 1 || pos.inCheck()) && lost(pos, k - 1);
    pos.unmake();
    if (wins) { ok = true; break; }
  }
  memo.set(key, ok);
  return ok;
}

/** The side to move is checkmated, or will be within k moves of the other side whatever it plays. */
function lost(pos, k) {
  const moves = pos.legalMoves();
  if (!moves.length) return pos.inCheck();
  if (k === 0) return false;
  for (const m of moves) {
    pos.make(m);
    const wins = forced(pos, k);
    pos.unmake();
    if (!wins) return false;
  }
  return true;
}

/**
 * Every way to mate within k moves: { move: replies }, where replies is 0 for
 * checkmate, or { reply: the tree after it } with all of the legal replies.
 */
function tree(pos, k, count) {
  const out = {};
  for (const m of pos.legalMoves()) {
    const u = pos.moveToUci(m);
    pos.make(m);
    if ((k > 1 || pos.inCheck()) && lost(pos, k - 1)) {
      count.n++;
      const replies = pos.legalMoves();
      if (!replies.length) out[u] = 0;
      else {
        out[u] = {};
        for (const r of replies) {
          const ru = pos.moveToUci(r);
          pos.make(r);
          count.n++;
          out[u][ru] = tree(pos, k - 1, count);
          pos.unmake();
        }
      }
    }
    pos.unmake();
    if (count.n > MAX_NODES) throw new Error('not forcing');
  }
  return out;
}

// ---------- Puzzles to choose from ----------

/** Checkmate puzzles as { id, fen, moves, rating }, from the bundled set or the Lichess CSV on stdin. */
async function candidates() {
  const list = [];
  if (!FROM_CSV) {
    const { puzzles } = JSON.parse(fs.readFileSync(new URL('../puzzles/puzzles.json', import.meta.url)));
    for (const [id, fen, moves, rating, themes] of puzzles) {
      if (themes.split(' ').includes('mate')) list.push({ id, fen, moves: moves.split(' '), rating });
    }
    return list;
  }
  // PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags
  for await (const row of readline.createInterface({ input: process.stdin })) {
    const [id, fen, moves, rating, deviation, popularity, plays, themes] = row.split(',');
    if (id === 'PuzzleId' || !themes?.split(' ').includes('mate')) continue;
    if (Number(popularity) < 85 || Number(plays) < 300 || Number(deviation) > 90) continue;
    list.push({ id, fen, moves: moves.split(' '), rating: Number(rating) });
  }
  return list;
}

const all = await candidates();
const steps = [];
for (let n = 1; n <= MAX_STEP; n++) {
  // The first move of a Lichess puzzle is the other side's, so n moves of yours make 2n in all.
  const pool = all.filter((p) => p.moves.length === n * 2).sort((a, b) => a.rating - b.rating || (a.id < b.id ? -1 : 1));
  const kept = [];
  let skipped = 0;
  const stepEnds = Date.now() + STEP_MS;
  for (const p of pool) {
    if (kept.length >= PER_STEP || Date.now() > stepEnds) break;
    const pos = new Position(p.fen);
    pos.playUci([p.moves[0]]);
    memo.clear();
    deadline = Date.now() + CAP_MS;
    try {
      const t = tree(pos, n, { n: 0 });
      // The puzzle's own answer has to be in there.
      let node = t;
      for (let i = 1; i < p.moves.length && node; i += 2) node = node[p.moves[i]] === 0 ? 0 : node[p.moves[i]]?.[p.moves[i + 1]];
      if (node !== 0) throw new Error('its answer is not a mate in time');
      kept.push([p.id, pos.toFen(), p.moves[0], p.moves.slice(1).join(' '), p.rating, t]);
    } catch (err) {
      skipped++;
      if (!/forcing|slow/.test(err.message)) console.warn(p.id, err.message);
    }
  }
  console.log(`Step ${n}: kept ${kept.length} of ${pool.length} (${skipped} left out)`);
  if (kept.length < MIN_PER_STEP) break;
  steps.push(kept);
}

fs.writeFileSync(OUT, JSON.stringify({
  source: 'Lichess puzzle database (CC0), https://database.lichess.org/#puzzles',
  generated: new Date().toISOString().slice(0, 10),
  format: ['id', 'fen (after the first move)', 'first move', 'answer', 'rating', 'every line that mates in time'],
  steps,
}) + '\n');
console.log(`Wrote ${steps.length} steps, ${steps.reduce((sum, s) => sum + s.length, 0)} puzzles`);
