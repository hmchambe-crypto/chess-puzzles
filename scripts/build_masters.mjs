// Builds openings/masters.json: how often each opening move was played in master
// games, and how those games ended. It drives "What masters play" on the Analyze screen.
//
//   zstdcat lichess_db_broadcast_*.pgn.zst | node scripts/build_masters.mjs
//
// The games are Lichess's broadcast database (https://database.lichess.org/#broadcasts):
// over-the-board tournament games relayed on Lichess, released under CC BY-SA 4.0.
// A game counts when both players are rated MIN_ELO or more. Only the first PLIES
// half-moves are counted, and only the positions seen most often are kept, so the
// file stays small enough for a phone (see --budget-kb).
//
// Options: --min-elo 2200  --plies 24  --budget-kb 1800  --min-games 6  --out openings/masters.json

import { createInterface } from 'node:readline';
import { writeFileSync } from 'node:fs';
import { Chess } from '../js/vendor/chess.js';
import { positionKey } from '../js/openings.js';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const MIN_ELO = Number(arg('min-elo', 2200));
const PLIES = Number(arg('plies', 24));
const BUDGET = Number(arg('budget-kb', 1800)) * 1000;
const MIN_GAMES = Number(arg('min-games', 6));
const OUT = arg('out', new URL('../openings/masters.json', import.meta.url).pathname);
const TRIE_PLIES = 14;  // move orders this short are remembered, so the common openings are only worked out once

const RESULTS = { '1-0': 0, '1/2-1/2': 1, '0-1': 2 };
const START_KEY = positionKey(new Chess().fen());
const stats = new Map();  // position key -> { san: [white wins, draws, black wins] }
const trie = { key: START_KEY, kids: new Map() };
let games = 0, read = 0, first = '9999', last = '0000';

/** The moves of a game, without comments, side lines, move numbers and marks. */
function sans(text) {
  let out = text.replace(/\{[^}]*\}/g, ' ').replace(/;[^\n]*/g, ' ');
  for (let before = ''; before !== out;) { before = out; out = out.replace(/\([^()]*\)/g, ' '); }
  return out.split(/\s+/).map((t) => t.replace(/^\d+\.+/, '').replace(/[!?]+$/, ''))
    .filter((t) => t && !/^\$\d+$/.test(t) && !(t in RESULTS) && t !== '*' && !/^\d+\.*$/.test(t));
}

function count(tags, text) {
  read += 1;
  const result = RESULTS[tags.Result];
  if (result === undefined || tags.FEN || (tags.Variant && !/^standard$/i.test(tags.Variant))) return;
  if (!(Number(tags.WhiteElo) >= MIN_ELO && Number(tags.BlackElo) >= MIN_ELO)) return;
  const moves = sans(text).slice(0, PLIES);
  if (moves.length < 2) return;
  let node = trie, chess = null, key = START_KEY;
  const replay = (n) => { chess = new Chess(); for (const s of moves.slice(0, n)) chess.move(s); };
  try {
    for (let i = 0; i < moves.length; i++) {
      const san = moves[i];
      let next = node?.kids.get(san);
      let nextKey, clean = san;
      if (next) {
        ({ key: nextKey, san: clean } = next);
        chess = null;
      } else {
        if (!chess) replay(i);
        clean = chess.move(san).san;  // throws on a move that can't be played, which ends the game here
        nextKey = positionKey(chess.fen());
        next = node && i < TRIE_PLIES ? { key: nextKey, san: clean, kids: new Map() } : null;
        if (next) node.kids.set(san, next);
      }
      let at = stats.get(key);
      if (!at) stats.set(key, at = {});
      (at[clean] ||= [0, 0, 0])[result] += 1;
      key = nextKey;
      node = next;
    }
  } catch {
    // A broken game still counts up to the move that went wrong.
  }
  games += 1;
  const date = (tags.UTCDate || tags.Date || '').replace(/\./g, '-').slice(0, 7);
  if (/^\d{4}-\d{2}$/.test(date)) { if (date < first) first = date; if (date > last) last = date; }
}

let tags = {}, text = '', inMoves = false;
for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  const tag = line.match(/^\[(\w+) "(.*)"\]\s*$/);
  if (tag) {
    if (inMoves) { count(tags, text); tags = {}; text = ''; inMoves = false; }
    tags[tag[1]] = tag[2];
  } else if (line.trim()) {
    inMoves = true;
    text += `${line}\n`;
  }
  if (read && read % 100000 === 0 && !inMoves) console.error(`${read} games read, ${games} counted, ${stats.size} positions`);
}
if (inMoves) count(tags, text);

// The positions seen most often, as many as fit. Each is "san w d b san w d b …", most played move first.
const total = (moves) => Object.values(moves).reduce((n, [w, d, b]) => n + w + d + b, 0);
const ranked = [...stats].map(([key, moves]) => [key, moves, total(moves)]).filter((p) => p[2] >= MIN_GAMES).sort((a, b) => b[2] - a[2]);
const positions = {};
let size = 0, kept = 0, least = 0;
for (const [key, moves, n] of ranked) {
  const row = Object.entries(moves).map(([san, r]) => [san, ...r]).filter((m) => m[1] + m[2] + m[3] >= Math.max(2, n / 500))
    .sort((a, b) => (b[1] + b[2] + b[3]) - (a[1] + a[2] + a[3])).slice(0, 12).flat().join(' ');
  if (!row) continue;
  size += key.length + row.length + 6;
  if (size > BUDGET) break;
  positions[key] = row;
  kept += 1;
  least = n;
}
writeFileSync(OUT, JSON.stringify({
  source: 'Lichess broadcast database', license: 'CC BY-SA 4.0', url: 'https://database.lichess.org/#broadcasts',
  games, minElo: MIN_ELO, plies: PLIES, from: first, to: last, positions,
}));
console.error(`${read} games read, ${games} counted (${first} to ${last}). ${kept} of ${stats.size} positions kept, each seen ${least} times or more. ${Math.round(size / 1000)} KB.`);
if (!games) { console.error('No games counted.'); process.exit(1); }
