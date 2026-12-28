// Endgame tablebases, worked out on the device: every position of king and queen,
// king and rook, king and pawn, and king and two rooks against a lone king, with
// whether the stronger side wins and how many moves the checkmate takes with
// best play. Endgame practice (js/endgame-mode.js) uses them to answer every
// move perfectly and to tell a winning move from one that throws the win away.
//
// Nothing is downloaded: build() works the tables out backwards from the
// checkmates, in a worker (js/endgame-worker.js). It takes a second or two.
//
// Squares are numbers: a1 = 0, b1 = 1 … h8 = 63. In a table the stronger side
// is always White. A position with the colors the other way round is turned over first.

/** The tables there are, each with the tables its captures and promotions lead to. */
export const NEEDS = { KQK: [], KRK: [], KPK: ['KQK', 'KRK'], KRRK: ['KRK'] };

const file = (s) => s & 7;
const rank = (s) => s >> 3;

const KING = [];      // the squares a king reaches from each square
const NEXT = new Uint8Array(64 * 64);  // 1 where two squares touch
const RAYS = { R: [], B: [], Q: [] };  // for each square, the lines a piece moves along
for (let s = 0; s < 64; s++) {
  const line = (df, dr) => {
    const out = [];
    for (let f = file(s) + df, r = rank(s) + dr; f >= 0 && f < 8 && r >= 0 && r < 8; f += df, r += dr) out.push(r * 8 + f);
    return out;
  };
  const straight = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => line(a, b)).filter((l) => l.length);
  const slanted = [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([a, b]) => line(a, b)).filter((l) => l.length);
  RAYS.R.push(straight);
  RAYS.B.push(slanted);
  RAYS.Q.push([...straight, ...slanted]);
  KING.push([...straight, ...slanted].map((l) => l[0]));
  for (const t of KING[s]) NEXT[s * 64 + t] = 1;
}

// Without pawns a position can be turned and mirrored eight ways without changing
// anything, so those tables only keep the ones with the lone king in the triangle a1-d1-d4.
const TURNS = Array.from({ length: 8 }, (_, t) => Uint8Array.from({ length: 64 }, (_, s) => {
  let f = file(s), r = rank(s);
  if (t & 1) f = 7 - f;
  if (t & 2) r = 7 - r;
  if (t & 4) [f, r] = [r, f];
  return r * 8 + f;
}));
const inTriangle = (s) => file(s) <= 3 && rank(s) <= file(s);
const CORNER = Array.from({ length: 64 }, (_, s) => s).filter(inTriangle);  // the 10 squares
const CORNER_AT = new Int8Array(64).fill(-1);
CORNER.forEach((s, i) => { CORNER_AT[s] = i; });
const TURN_FOR = Uint8Array.from({ length: 64 }, (_, s) => TURNS.findIndex((turn) => inTriangle(turn[s])));

const DRAWN = 254;    // while building: stalemate
const NEVER = 255;    // while building: a position that can't happen

/**
 * Works out one table. tables: the ones built so far, by name (see NEEDS).
 * Returns { name, extras, small, twins, data }. In data, 0 is a draw, and any other number n
 * means White checkmates in n - 1 half-moves.
 */
export function build(name, tables = {}) {
  const extras = name.slice(1, -1).split('');
  const n = extras.length;
  const small = !extras.includes('P');
  const kings = small ? CORNER.length : 64;
  const size = 2 * 64 * 64 ** n * kings;
  const data = new Uint8Array(size);
  const twins = n === 2 && extras[0] === extras[1];  // two of a kind are kept one way round only
  const tb = { name, extras, small, twins, data };
  const xs = new Uint8Array(n);       // where White's other pieces are
  const used = new Uint8Array(64);    // squares with a white piece on them
  const without = extras.map((_, i) => 'K' + extras.filter((__, j) => j !== i).join('') + 'K');
  const left = new Uint8Array(1);     // what is left of two pieces when one is taken
  let wk = 0, bk = 0;

  const open = (i) => {
    let rest = i;
    bk = small ? CORNER[rest % kings] : rest % kings;
    rest = Math.floor(rest / kings);
    for (let j = n - 1; j >= 0; j--) { xs[j] = rest & 63; rest >>= 6; }
    wk = rest & 63;
    return rest >> 6;  // 1 when it is Black's move
  };

  /** Does White attack `sq`? `gone` is a piece that has just been taken. */
  const attacked = (sq, gone = -1) => {
    if (NEXT[wk * 64 + sq]) return true;
    for (let j = 0; j < n; j++) {
      if (j === gone) continue;
      const from = xs[j];
      if (extras[j] === 'P') {
        if (rank(sq) === rank(from) + 1 && Math.abs(file(sq) - file(from)) === 1) return true;
        continue;
      }
      for (const ray of RAYS[extras[j]][from]) {
        for (const s of ray) {
          if (s === sq) return true;
          if (used[s] && s !== (gone < 0 ? -1 : xs[gone])) break;
        }
      }
    }
    return false;
  };

  const mark = (v) => { used[wk] = v; for (let j = 0; j < n; j++) used[xs[j]] = v; };

  /**
   * Black's king moves, one at a time, to `see(value)`, where value is what White has in the position after.
   * Stops early when `see` returns true. Returns how many moves there were.
   */
  const blackMoves = (see) => {
    let count = 0;
    for (const to of KING[bk]) {
      if (to === wk || NEXT[wk * 64 + to]) continue;
      let taken = -1;
      for (let j = 0; j < n; j++) if (xs[j] === to) taken = j;
      if (attacked(to, taken)) continue;
      count += 1;
      if (!see) continue;
      let value;
      if (taken < 0) value = data[at(tb, 0, wk, xs, to)];
      else if (n === 1) value = 0;
      else {
        const t = tables[without[taken]];
        left[0] = xs[1 - taken];
        value = t.data[at(t, 0, wk, left, to)];
      }
      if (see(value)) break;
    }
    return count;
  };

  /** White's moves, to `see(value)`: what White has in the position after, with Black to move. */
  const whiteMoves = (see) => {
    for (const to of KING[wk]) {
      if (used[to] || to === bk || NEXT[bk * 64 + to]) continue;
      if (see(data[at(tb, 1, to, xs, bk)])) return;
    }
    for (let j = 0; j < n; j++) {
      const from = xs[j];
      if (extras[j] === 'P') {
        for (const to of rank(from) === 1 ? [from + 8, from + 16] : [from + 8]) {
          if (used[to] || to === bk) break;
          if (rank(to) < 7) {
            xs[j] = to;
            const value = data[at(tb, 1, wk, xs, bk)];
            xs[j] = from;
            if (see(value)) return;
            continue;
          }
          for (const piece of 'QR') {
            const t = tables['K' + piece + 'K'];
            if (see(t.data[at(t, 1, wk, [to], bk)])) return;
          }
        }
        continue;
      }
      for (const ray of RAYS[extras[j]][from]) {
        for (const to of ray) {
          if (used[to] || to === bk) break;
          xs[j] = to;
          const value = data[at(tb, 1, wk, xs, bk)];
          xs[j] = from;
          if (see(value)) return;
        }
      }
    }
  };

  // First the positions that can happen, with the checkmates and stalemates among them.
  let whites = new Int32Array(size / 2), blacks = new Int32Array(size / 2);
  let nw = 0, nb = 0;
  for (let i = 0; i < size; i++) {
    const black = open(i);
    let ok = wk !== bk && !NEXT[wk * 64 + bk];
    for (let j = 0; ok && j < n; j++) {
      if (xs[j] === wk || xs[j] === bk || (extras[j] === 'P' && (rank(xs[j]) === 0 || rank(xs[j]) === 7))) ok = false;
      for (let k = 0; k < j; k++) if (xs[k] === xs[j]) ok = false;
    }
    if (twins && xs[0] > xs[1]) ok = false;
    if (!ok) { data[i] = NEVER; continue; }
    mark(1);
    const check = attacked(bk);
    if (!black) {
      if (check) data[i] = NEVER;
      else whites[nw++] = i;
    } else if (blackMoves(null)) blacks[nb++] = i;
    else data[i] = check ? 1 : DRAWN;
    mark(0);
  }

  // Then backwards from the checkmates, one half-move at a time.
  let most = 1;
  for (const need of NEEDS[name]) for (const v of tables[need].data) if (v > most && v < DRAWN) most = v;
  for (let k = 1, quiet = 0; quiet < 2 || k <= most + 1; k++) {
    let found = 0;
    const list = k % 2 ? whites : blacks;
    const count = k % 2 ? nw : nb;
    let kept = 0;
    for (let c = 0; c < count; c++) {
      const i = list[c];
      open(i);
      mark(1);
      let hit;
      if (k % 2) {
        // White to move wins if some move reaches a position Black loses.
        hit = false;
        whiteMoves((v) => (hit = v === k));
      } else {
        // Black to move loses if every move does, and the longest way out takes k.
        let longest = 0, all = true;
        blackMoves((v) => {
          if (!v || v >= DRAWN) return !(all = false);
          if (v > longest) longest = v;
          return false;
        });
        hit = all && longest === k;
      }
      mark(0);
      if (hit) { data[i] = k + 1; found += 1; } else list[kept++] = i;
    }
    if (k % 2) nw = kept; else nb = kept;
    quiet = found ? 0 : quiet + 1;
  }
  for (let i = 0; i < size; i++) if (data[i] >= DRAWN) data[i] = 0;
  return tb;
}

/** Where a position is in a table. black: 1 when it is Black's move. */
function at(tb, black, wk, xs, bk) {
  const n = xs.length;
  if (!tb.small) {
    let i = black * 64 + wk;
    for (let j = 0; j < n; j++) i = i * 64 + xs[j];
    return i * 64 + bk;
  }
  const turn = TURNS[TURN_FOR[bk]];
  let i = black * 64 + turn[wk];
  if (tb.twins) {
    const a = turn[xs[0]], b = turn[xs[1]];
    i = a < b ? (i * 64 + a) * 64 + b : (i * 64 + b) * 64 + a;
  } else for (let j = 0; j < n; j++) i = i * 64 + turn[xs[j]];
  return i * 10 + CORNER_AT[turn[bk]];
}

const SQUARE = (name) => (name.charCodeAt(1) - 49) * 8 + name.charCodeAt(0) - 97;

/**
 * Reads a position: { name: its table, strong: 'w' or 'b', black, wk, xs, bk }, or null when no
 * table covers it. Two bare kings give { name: 'KK' }.
 */
export function read(fen) {
  const [rows, turn] = fen.split(' ');
  const pieces = { w: [], b: [] };
  rows.split('/').forEach((row, r) => {
    let f = 0;
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') { f += Number(ch); continue; }
      const color = ch === ch.toUpperCase() ? 'w' : 'b';
      pieces[color].push({ type: ch.toUpperCase(), sq: (7 - r) * 8 + f });
      f += 1;
    }
  });
  const strong = pieces.b.length > 1 ? 'b' : 'w';
  const weak = strong === 'w' ? 'b' : 'w';
  if (pieces[weak].length !== 1) return null;
  // The stronger side is White in the tables, moving up the board.
  const sq = (s) => (strong === 'w' ? s : s ^ 56);
  const extras = pieces[strong].filter((p) => p.type !== 'K').sort((a, b) => (a.type < b.type ? -1 : a.type > b.type ? 1 : a.sq - b.sq));
  const name = 'K' + extras.map((p) => p.type).join('') + 'K';
  if (name !== 'KK' && !NEEDS[name]) return null;
  return {
    name, strong, black: turn === strong ? 0 : 1,
    wk: sq(pieces[strong].find((p) => p.type === 'K').sq), xs: extras.map((p) => sq(p.sq)), bk: sq(pieces[weak][0].sq),
  };
}

/**
 * What the tables say about a position: { win: the stronger side wins, strong: 'w' or 'b',
 * plies: half-moves until checkmate with best play }, or null when no table covers it.
 */
export function probe(tables, fen) {
  const p = read(fen);
  if (!p) return null;
  if (p.name === 'KK') return { win: false, strong: p.strong, plies: 0 };
  const tb = tables[p.name];
  if (!tb) return null;
  const v = tb.data[at(tb, p.black, p.wk, p.xs, p.bk)];
  return { win: v > 0, strong: p.strong, plies: v ? v - 1 : 0 };
}

/** The tables a set of endgames needs, in the order to build them. */
export function inOrder(names) {
  const out = [];
  const add = (name) => {
    if (out.includes(name)) return;
    NEEDS[name].forEach(add);
    out.push(name);
  };
  names.forEach(add);
  return out;
}
