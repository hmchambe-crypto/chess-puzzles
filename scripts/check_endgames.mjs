// Checks the endgame lessons in js/endgames.js against the tablebases.
//
//   node scripts/check_endgames.mjs
//
// The line to watch: every move can be played, the learner never gives the
// result away, the moves the words warn about really are mistakes, and it ends
// the way the lesson says. Practice: positions can be found for every lesson,
// and a learner who always plays the best move reaches the goal in each of them.
// It also checks the tables themselves against the rules of chess.

import { Chess } from '../js/vendor/chess.js';
import { build, inOrder, probe, read } from '../js/endgame-tb.js';
import { ENDGAMES, answer, bestMove, judge, look, moveFor, movesLeft, over, pick, readDemo, spot } from '../js/endgames.js';

/** The same "random" numbers every run, so a problem can be found again. */
const dice = (seed) => () => {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

let problems = 0;
const problem = (text) => { problems++; console.log(`  ✗ ${text}`); };

const tables = {};
for (const name of inOrder([...new Set(ENDGAMES.map((e) => e.table))])) {
  const t0 = Date.now();
  tables[name] = build(name, tables);
  console.log(`${name}: built in ${Date.now() - t0} ms`);
}

// ----- The tables against the rules -----
// A position's value has to follow from the values of the positions one move on.
{
  const random = dice(7);
  const sq = (n) => 'abcdefgh'[n & 7] + ((n >> 3) + 1);
  let checked = 0;
  for (const name of Object.keys(tables)) {
    const letters = name.slice(1, -1);
    for (let t = 0; t < 3000; t++) {
      const squares = new Set();
      while (squares.size < letters.length + 2) squares.add(Math.floor(random() * 64));
      const [wk, bk, ...xs] = [...squares];
      const flip = random() < 0.5;
      const chess = new Chess();
      chess.clear();
      const put = (type, white, s) => chess.put({ type, color: white !== flip ? 'w' : 'b' }, sq(s));
      if (xs.some((x, i) => letters[i] === 'P' && (x < 8 || x > 55))) continue;
      put('k', true, wk); put('k', false, bk);
      xs.forEach((x, i) => put(letters[i].toLowerCase(), true, x));
      const fen = `${chess.fen().split(' ')[0]} ${random() < 0.5 ? 'w' : 'b'} - - 0 1`;
      let game;
      try { game = new Chess(fen); } catch { continue; }
      const turned = fen.replace(/ [wb] /, (m) => (m === ' w ' ? ' b ' : ' w '));
      if (new Chess(turned, { skipValidation: true }).inCheck()) continue;
      const p = probe(tables, fen);
      const mine = game.turn() === p.strong;
      const next = game.moves({ verbose: true }).map((m) => probe(tables, m.after)).filter(Boolean);  // a pawn becoming a bishop or knight never wins
      let win, plies = 0;
      if (!game.moves().length) win = game.inCheck() && !mine;
      else if (mine) { win = next.some((k) => k.win); if (win) plies = 1 + Math.min(...next.filter((k) => k.win).map((k) => k.plies)); }
      else { win = next.every((k) => k.win); if (win) plies = 1 + Math.max(...next.map((k) => k.plies)); }
      checked += 1;
      if (win !== p.win || plies !== p.plies) problem(`${name}: ${fen} is ${JSON.stringify(p)} in the table, but its moves say win ${win} in ${plies}`);
    }
  }
  console.log(`Tables: ${checked} positions agree with the rules.`);
}

// ----- The lines to watch -----
for (const e of ENDGAMES) {
  let demo;
  try { demo = readDemo(e); } catch (err) { problem(`${e.id}: ${err.message}`); continue; }
  const chess = new Chess(demo.fen);
  const { strong } = read(demo.fen);
  const strongSide = demo.side === strong;
  const first = probe(tables, demo.fen);
  if (strongSide !== first.win && !e.kinds) problem(`${e.id}: the demo starts ${first.win ? 'won' : 'drawn'}`);
  demo.moves.forEach((m, i) => {
    const info = look(tables, chess.fen());
    if (m.mine) {
      if (!m.note && i < 2) problem(`${e.id}: the first move has nothing to say`);
      const played = info.moves.find((x) => x.san === m.san);
      if (!played) problem(`${e.id}: ${m.san} isn't a move the tables know`);
      else if (strongSide ? !played.win : played.win) problem(`${e.id}: ${m.san} gives the result away`);
      for (const san of m.not) {
        const other = info.moves.find((x) => x.san.replace(/[+#]/, '') === san.replace(/[+#]/, ''));
        if (!other) { problem(`${e.id}: ${san} (warned about at ${m.san}) can't be played`); continue; }
        const round = { you: demo.side, strong, goal: e.goal || 'hold' };
        if (judge(tables, round, info, other).kind !== 'bad') problem(`${e.id}: ${san} (warned about at ${m.san}) isn't a mistake`);
      }
    }
    for (const s of m.box || []) if (!/^[a-h][1-8]$/.test(s)) problem(`${e.id}: ${s} isn't a square`);
    chess.move(m.san);
  });
  const end = chess.isCheckmate() ? 'mate' : chess.isStalemate() ? 'stalemate' : read(chess.fen()).name === 'KK' ? 'taken' : !chess.fen().split(' ')[0].toLowerCase().includes('p') ? 'queen' : 'open';
  const want = e.kinds ? 'taken' : { mate: 'mate', promote: 'queen', hold: 'stalemate' }[e.goal];
  if (end !== want) problem(`${e.id}: the demo ends with "${end}", not "${want}"`);
  if (e.method.length < 3) problem(`${e.id}: the method needs at least three steps`);
}
console.log(`${ENDGAMES.length} lessons read.`);

// ----- Practice -----
// Someone who always plays the best move has to reach the goal, against the app's own replies.
{
  const random = dice(99);
  for (const e of ENDGAMES) {
    let longest = 0, found = 0;
    const fens = new Set();
    for (const level of ['practice', 'test']) {
      for (let n = 0; n < 40; n++) {
        const t0 = Date.now();
        const round = pick(e, tables, level, n, random);
        longest = Math.max(longest, Date.now() - t0);
        fens.add(round.fen);
        let fen = round.fen, held = 0, moves = 0, end = null;
        const seen = new Map();
        const chessTurn = () => fen.split(' ')[1];
        if (chessTurn() !== round.you) problem(`${e.id}: ${fen} doesn't start with the learner's move`);
        while (!(end = over(tables, round, fen, { held, seen })) && moves < 80) {
          const info = look(tables, fen);
          let m;
          if (info.turn === round.you) {
            const best = bestMove(info, round.you === round.strong);
            m = moveFor(info, best.from, best.to);
            const verdict = judge(tables, round, info, m);
            if (verdict.kind !== 'good') problem(`${e.id}: in ${fen} the best move ${m.san} is judged "${verdict.kind}"`);
            moves += 1;
            if (round.you !== round.strong) held += 1;
          } else m = answer(tables, round, info, new Set(seen.keys()), random);
          fen = m.after;
          seen.set(spot(fen), (seen.get(spot(fen)) || 0) + 1);
        }
        if (!end?.ok) problem(`${e.id}: best play from ${round.fen} ends with ${JSON.stringify(end)}`);
        else found += 1;
        if (round.goal === 'mate' && (moves !== round.best || round.best < e.range[level][0] || round.best > e.range[level][1])) problem(`${e.id}: ${round.fen} took ${moves} moves, expected ${round.best} within ${e.range[level]}`);
      }
    }
    if (fens.size < 40) problem(`${e.id}: only ${fens.size} different positions in 80 tries`);
    console.log(`${e.id}: ${found} of 80 rounds reach the goal, ${fens.size} different positions, slowest pick ${longest} ms`);
  }
}

console.log(problems ? `\n${problems} problem${problems === 1 ? '' : 's'}.` : '\nAll good.');
process.exit(problems ? 1 : 0);
