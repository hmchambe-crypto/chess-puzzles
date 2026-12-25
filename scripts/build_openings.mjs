// Builds openings/openings.json, the book of known openings.
//
//   npm pack chess-openings-graph && tar xzf chess-openings-graph-*.tgz
//   node scripts/build_openings.mjs package/dist/index.mjs
//
// That package carries Lichess's table of named openings (CC0). Every position on the
// way to a named opening goes into the book, so moves that reach it in another order count too.

import { readFileSync, writeFileSync } from 'node:fs';
import { Chess } from '../js/vendor/chess.js';
import { positionKey } from '../js/openings.js';

const text = readFileSync(process.argv[2], 'utf8');
const field = (block, name) => {
  const m = block.match(new RegExp(`^\\t\\t${name}: ("(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*')`, 'm'));
  return m && (m[1][0] === '"' ? JSON.parse(m[1]) : m[1].slice(1, -1).replace(/\\'/g, "'"));
};
const lines = text.split(/^\t"(?=1\. )/m).slice(1)
  .map((b) => ({ eco: field(b, 'eco'), name: field(b, 'name'), sans: field(b, 'pgn').split(' ').filter((s) => !/^\d+\.$/.test(s)) }))
  .sort((a, b) => a.sans.length - b.sans.length);  // when two lines end in one position, the shorter one names it

const names = [];
const index = new Map();       // "eco name" -> its place in names
const positions = new Map();   // key -> place in names, or -1 for a position on the way
const seen = new Map();        // key -> position, to be sure no two share a key

function add(fen, name = -1) {
  const key = positionKey(fen);
  const position = fen.split(' ').slice(0, 3).join(' ');
  if (seen.has(key) && seen.get(key) !== position) throw new Error(`Two positions share the key ${key}`);
  seen.set(key, position);
  if ((positions.get(key) ?? -1) === -1) positions.set(key, name);
}

for (const { eco, name, sans } of lines) {
  const chess = new Chess();
  add(chess.fen());
  sans.forEach((san, i) => {
    chess.move(san);
    if (i < sans.length - 1) return add(chess.fen());
    const full = `${eco} ${name}`;
    if (!index.has(full)) { index.set(full, names.length); names.push(full); }
    add(chess.fen(), index.get(full));
  });
}

const sorted = [...positions].sort(([a], [b]) => (a < b ? -1 : 1));
writeFileSync(new URL('../openings/openings.json', import.meta.url),
  `{"names":${JSON.stringify(names)},\n"positions":${JSON.stringify(Object.fromEntries(sorted))}}\n`);
console.log(`${lines.length} lines, ${names.length} names, ${positions.size} positions`);
