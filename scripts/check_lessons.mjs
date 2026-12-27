// Checks the opening lessons in js/opening-lessons.js.
//
//   node scripts/check_lessons.mjs            the quick checks
//   node scripts/check_lessons.mjs --engine   also asks Stockfish about every move (a few minutes)
//
// Quick checks: every move can be played, every move of the learner has a reason,
// and each line ends with the learner's move.
// With the engine: none of the learner's moves gives much away, and every move
// marked "?" for the other side really is a mistake.

import { spawn } from 'node:child_process';
import { Chess } from '../js/vendor/chess.js';
import { OPENINGS } from '../js/opening-lessons.js';
import { readOpening } from '../js/study.js';

const ENGINE = new URL('../js/vendor/stockfish-19-lite-single.js', import.meta.url).pathname;
const DEPTH = 16;
const LOSES = 70;     // a learner's move may cost this much (centipawns) against the engine's best
const MISTAKE = 80;   // a move marked "?" must cost at least this much

let problems = 0;
const problem = (text) => { problems++; console.log(`  ✗ ${text}`); };

const ids = new Set();
const toAsk = [];
for (const o of OPENINGS) {
  let lines;
  try { lines = readOpening(o); } catch (err) { problem(err.message); continue; }
  for (const line of o.lines) {
    if (ids.has(line.id)) problem(`${line.id}: two lines share this id`);
    ids.add(line.id);
    if (line.band < o.band) problem(`${line.id}: its band is below its opening's`);
    const moves = lines.get(line.id);
    if (!moves.at(-1).mine) problem(`${line.id}: doesn't end with the learner's move`);
    const chess = new Chess();
    moves.forEach((m, i) => {
      const n = `${Math.floor(i / 2) + 1}${i % 2 ? '...' : '.'} ${m.san}`;
      if (m.mine && !m.note) problem(`${line.id}: no reason for ${n}`);
      if (m.mine && m.bad) problem(`${line.id}: ${n} is the learner's move and marked "?"`);
      chess.move(m.san);
      toAsk.push({ line: line.id, n, m, after: chess.fen() });
    });
  }
  const main = o.lines.filter((l) => l.kind === 'main');
  if (main.length !== 1 || o.lines[0].kind !== 'main') problem(`${o.id}: needs one main line, first`);
}
console.log(`${OPENINGS.length} openings, ${ids.size} lines, ${toAsk.length} moves.`);

if (process.argv.includes('--engine')) {
  const sf = spawn('node', [ENGINE]);
  let waiting = null, score = 0, text = '';
  sf.stdout.on('data', (chunk) => {
    text += chunk;
    let end;
    while ((end = text.indexOf('\n')) >= 0) {
      const row = text.slice(0, end);
      text = text.slice(end + 1);
      const m = row.match(/ score (cp|mate) (-?\d+)/);
      if (m) score = m[1] === 'cp' ? Number(m[2]) : Math.sign(Number(m[2])) * (10000 - Math.abs(Number(m[2])));
      if (row.startsWith('bestmove')) waiting?.(score);
    }
  });
  /** The score for the side to move, in centipawns. */
  const ask = (fen) => new Promise((resolve) => {
    if (new Chess(fen).isGameOver()) return resolve(new Chess(fen).isCheckmate() ? -10000 : 0);
    waiting = resolve;
    sf.stdin.write(`position fen ${fen}\ngo depth ${DEPTH}\n`);
  });
  sf.stdin.write('uci\nsetoption name Hash value 64\n');
  const known = new Map();
  const scoreOf = async (fen) => {
    if (!known.has(fen)) known.set(fen, await ask(fen));
    return known.get(fen);
  };
  for (const { line, n, m, after } of toAsk) {
    const cost = (await scoreOf(m.fen)) + (await scoreOf(after));  // what the mover had, less what they have now
    if (m.mine && cost > LOSES) problem(`${line}: ${n} gives away ${cost}`);
    if (m.bad && cost < MISTAKE) problem(`${line}: ${n} is marked "?" but only costs ${cost}`);
    if (!m.mine && !m.bad && cost > 150) console.log(`  · ${line}: ${n} by the other side costs ${cost}, and isn't marked "?"`);
  }
  // Where each line ends, the learner should be no worse than about a pawn down.
  for (const o of OPENINGS) for (const [id, moves] of readOpening(o)) {
    const chess = new Chess(moves.at(-1).fen);
    chess.move(moves.at(-1).san);
    const mine = -(await scoreOf(chess.fen()));
    if (mine < -90) problem(`${id}: ends at ${mine} for the learner`);
  }
  sf.stdin.write('quit\n');
}

console.log(problems ? `${problems} problem${problems === 1 ? '' : 's'}.` : 'All good.');
process.exit(problems ? 1 : 0);
