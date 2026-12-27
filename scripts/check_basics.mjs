// Checks the lessons for new players in js/basics.js.
//
//   node scripts/check_basics.mjs
//
// Every position loads, every task can be done, every "checkmate in one" has a
// checkmate, and positions the text calls check, checkmate or stalemate really are.

import { GROUPS, LESSONS, load, rightMoves, shortest, tapSquares } from '../js/basics.js';

let problems = 0;
const problem = (text) => { problems++; console.log(`  ✗ ${text}`); };
const SQUARE = /^[a-h][1-8]$/;

const listed = GROUPS.flatMap((g) => g.ids);
for (const l of LESSONS) if (listed.filter((id) => id === l.id).length !== 1) problem(`${l.id}: must be in exactly one group`);
for (const id of listed) if (!LESSONS.some((l) => l.id === id)) problem(`${id}: in a group, but there is no such lesson`);

for (const l of LESSONS) {
  l.steps.forEach((s, i) => {
    const at = `${l.id} step ${i + 1} (${s.t})`;
    let chess;
    try { chess = load(s.fen); } catch (err) { return problem(`${at}: ${err.message}`); }
    if (!s.text) problem(`${at}: no text`);
    if (/—/.test(s.text)) problem(`${at}: has a long dash`);
    for (const a of [...(s.arrows || []), ...(s.attack || [])]) if (!/^[a-h][1-8][a-h][1-8]$/.test(a)) problem(`${at}: bad arrow ${a}`);
    for (const sq of [...(s.circles || []), ...(s.last || [])]) if (!SQUARE.test(sq)) problem(`${at}: bad square ${sq}`);
    // A position that is played from must be a legal one: the side that just moved isn't left in check.
    if (s.fen.includes(' ')) {
      const f = chess.fen().split(' ');
      f[1] = f[1] === 'w' ? 'b' : 'w';
      f[3] = '-';
      if (load(f.join(' ')).inCheck()) problem(`${at}: the side that isn't to move is in check`);
    }

    if (s.t === 'say') {
      for (const u of s.demo || []) {
        try { chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { problem(`${at}: the demo can't play ${u}`); }
      }
    } else if (s.t === 'go') {
      const path = shortest(chess.fen(), s.stars);
      if (!path) problem(`${at}: the stars can't be collected`);
      else console.log(`  ${at}: ${path.map((m) => m.san).join(' ')}`);
    } else if (s.t === 'move') {
      const right = rightMoves(s);
      const want = Array.isArray(s.ok) ? s.ok.length : 1;
      if (right.length < want) problem(`${at}: ${right.length} right moves, expected ${want}`);
      else console.log(`  ${at}: ${right.map((m) => m.san).join(', ')}`);
      if (s.ok !== 'any' && !s.no && !['mate', 'check'].includes(s.ok)) console.log(`    (no "no" text: wrong tries get the stock answer)`);
      for (const [mine, theirs] of Object.entries(s.reply || {})) {
        const next = load(s.fen);
        try {
          next.move({ from: mine.slice(0, 2), to: mine.slice(2, 4), promotion: mine[4] });
          next.move({ from: theirs.slice(0, 2), to: theirs.slice(2, 4), promotion: theirs[4] });
        } catch { problem(`${at}: the reply ${theirs} to ${mine} can't be played`); }
      }
      for (const u of Array.isArray(s.ok) ? s.ok : []) if (s.reply && !s.reply[u]) problem(`${at}: no reply to ${u}`);
    } else if (s.t === 'tap') {
      const squares = tapSquares(s);
      if (!squares.length || squares.some((sq) => !SQUARE.test(sq))) problem(`${at}: nothing to tap`);
      else console.log(`  ${at}: ${squares.join(' ')}`);
    } else if (s.t === 'pick') {
      if (!(s.answer >= 0 && s.answer < s.options.length)) problem(`${at}: no such answer`);
      if (!s.why) problem(`${at}: no reason given`);
    } else {
      problem(`${at}: unknown kind`);
    }

    if (s.is) {
      const really = chess.isCheckmate() ? 'mate' : chess.isStalemate() ? 'stalemate' : chess.inCheck() ? 'check' : 'none';
      if (really !== s.is) problem(`${at}: marked ${s.is}, but it is ${really}`);
    }
  });
}

// Positions the text describes without a task: they are checked by name here.
const claims = [
  ['mate', 0, 'isCheckmate'], ['mate', 1, 'isCheckmate'],
  ['stalemate', 0, 'isStalemate'], ['stalemate', 1, 'isStalemate'],
  ['check', 0, 'inCheck'], ['check', 1, 'inCheck'],
];
for (const [id, i, test] of claims) {
  const s = LESSONS.find((l) => l.id === id).steps[i];
  if (!load(s.fen)[test]()) problem(`${id} step ${i + 1}: the text says ${test}, the board disagrees`);
}

const steps = LESSONS.reduce((n, l) => n + l.steps.length, 0);
console.log(problems ? `\n${problems} problem${problems === 1 ? '' : 's'}.` : `\n${LESSONS.length} lessons, ${steps} steps: all fine.`);
process.exit(problems ? 1 : 0);
