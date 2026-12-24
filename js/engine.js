// A small chess engine for the coach. It runs in a Web Worker (engine-worker.js)
// and has no DOM access. 0x88 board, alpha-beta search with quiescence,
// a transposition table and piece-square-table evaluation.
//
// Moves cross the API as UCI strings ("e2e4", "e7e8q").

const P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6;
const FILES = 'abcdefgh';
const PROMO_CHAR = { [N]: 'n', [B]: 'b', [R]: 'r', [Q]: 'q' };
const CHAR_PIECE = { p: P, n: N, b: B, r: R, q: Q, k: K };

const F_CAPTURE = 1, F_EP = 2, F_CASTLE = 4, F_DOUBLE = 8;

const KNIGHT_D = [33, 31, 18, 14, -33, -31, -18, -14];
const BISHOP_D = [15, 17, -15, -17];
const ROOK_D = [16, -16, 1, -1];
const KING_D = [15, 16, 17, 1, -1, -15, -16, -17];

export const MATE = 30000;
const INF = 32000;

// ---------- Zobrist keys (two 32-bit halves to keep collisions rare) ----------

let seed = 0x9e3779b9;
function rand32() {
  seed ^= seed << 13; seed >>>= 0;
  seed ^= seed >>> 17;
  seed ^= seed << 5; seed >>>= 0;
  return seed | 0;
}
const Z1 = new Int32Array(16 * 128), Z2 = new Int32Array(16 * 128);
for (let i = 0; i < Z1.length; i++) { Z1[i] = rand32(); Z2[i] = rand32(); }
const ZS1 = rand32(), ZS2 = rand32();
const ZC1 = new Int32Array(16), ZC2 = new Int32Array(16);
for (let i = 0; i < 16; i++) { ZC1[i] = rand32(); ZC2[i] = rand32(); }
const ZE1 = new Int32Array(8), ZE2 = new Int32Array(8);
for (let i = 0; i < 8; i++) { ZE1[i] = rand32(); ZE2[i] = rand32(); }

// Castling rights bits: 1 = white O-O, 2 = white O-O-O, 4 = black O-O, 8 = black O-O-O.
const CASTLE_MASK = new Uint8Array(128).fill(15);
CASTLE_MASK[0x04] = 15 & ~3; CASTLE_MASK[0x07] = 15 & ~1; CASTLE_MASK[0x00] = 15 & ~2;
CASTLE_MASK[0x74] = 15 & ~12; CASTLE_MASK[0x77] = 15 & ~4; CASTLE_MASK[0x70] = 15 & ~8;

export function sqName(sq) { return FILES[sq & 7] + ((sq >> 4) + 1); }
function sqIndex(name) { return (Number(name[1]) - 1) * 16 + FILES.indexOf(name[0]); }

// ---------- Evaluation tables (from White's view, a8 first) ----------

const VALUE = [0, 100, 320, 330, 500, 900, 0];
const PST = {
  [P]: [
    0, 0, 0, 0, 0, 0, 0, 0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
    5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0,
    5, -5, -10, 0, 0, -10, -5, 5,
    5, 10, 10, -20, -20, 10, 10, 5,
    0, 0, 0, 0, 0, 0, 0, 0],
  [N]: [
    -50, -40, -30, -30, -30, -30, -40, -50,
    -40, -20, 0, 0, 0, 0, -20, -40,
    -30, 0, 10, 15, 15, 10, 0, -30,
    -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30,
    -30, 5, 10, 15, 15, 10, 5, -30,
    -40, -20, 0, 5, 5, 0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50],
  [B]: [
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 10, 10, 5, 0, -10,
    -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10,
    -10, 10, 10, 10, 10, 10, 10, -10,
    -10, 5, 0, 0, 0, 0, 5, -10,
    -20, -10, -10, -10, -10, -10, -10, -20],
  [R]: [
    0, 0, 0, 0, 0, 0, 0, 0,
    5, 10, 10, 10, 10, 10, 10, 5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    0, 0, 0, 5, 5, 0, 0, 0],
  [Q]: [
    -20, -10, -10, -5, -5, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 5, 5, 5, 0, -10,
    -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5,
    -10, 5, 5, 5, 5, 5, 0, -10,
    -10, 0, 5, 0, 0, 0, 0, -10,
    -20, -10, -10, -5, -5, -10, -10, -20],
  [K]: [
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20,
    -10, -20, -20, -20, -20, -20, -20, -10,
    20, 20, 0, 0, 0, 0, 20, 20,
    20, 30, 10, 0, 0, 10, 30, 20],
};
const KING_END = [
  -50, -40, -30, -20, -20, -30, -40, -50,
  -30, -20, -10, 0, 0, -10, -20, -30,
  -30, -10, 20, 30, 30, 20, -10, -30,
  -30, -10, 30, 40, 40, 30, -10, -30,
  -30, -10, 30, 40, 40, 30, -10, -30,
  -30, -10, 20, 30, 30, 20, -10, -30,
  -30, -30, 0, 0, 0, 0, -30, -30,
  -50, -30, -30, -30, -30, -30, -30, -50];

// Pre-computed per-square tables for both colors: TABLE[piece][sq] including material.
const TABLE = [];
const KING_END_T = [new Int16Array(128), new Int16Array(128)];
for (let color = 0; color < 2; color++) {
  for (let type = 1; type <= 6; type++) {
    const t = new Int16Array(128);
    for (let sq = 0; sq < 128; sq++) {
      if (sq & 0x88) continue;
      const r = sq >> 4, f = sq & 7;
      const idx = color === 0 ? (7 - r) * 8 + f : r * 8 + f;
      t[sq] = VALUE[type] + PST[type][idx];
      if (type === K) KING_END_T[color][sq] = KING_END[idx];
    }
    TABLE[type | (color << 3)] = t;
  }
}

// ---------- Position ----------

export class Position {
  constructor(fen) {
    this.b = new Int8Array(128);
    this.kings = [0, 0];
    this.stack = [];
    this.hist1 = [];
    this.hist2 = [];
    this.load(fen || 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  }

  load(fen) {
    const [placement, side, castling, ep, half] = fen.trim().split(/\s+/);
    this.b.fill(0);
    let r = 7, f = 0;
    for (const ch of placement) {
      if (ch === '/') { r--; f = 0; continue; }
      if (/\d/.test(ch)) { f += Number(ch); continue; }
      const type = CHAR_PIECE[ch.toLowerCase()];
      const color = ch === ch.toLowerCase() ? 1 : 0;
      const sq = r * 16 + f;
      this.b[sq] = type | (color << 3);
      if (type === K) this.kings[color] = sq;
      f++;
    }
    this.side = side === 'b' ? 1 : 0;
    this.castling = 0;
    if (castling?.includes('K')) this.castling |= 1;
    if (castling?.includes('Q')) this.castling |= 2;
    if (castling?.includes('k')) this.castling |= 4;
    if (castling?.includes('q')) this.castling |= 8;
    this.ep = ep && ep !== '-' ? sqIndex(ep) : -1;
    this.half = Number(half) || 0;
    this.stack.length = 0;
    this.computeHash();
    this.hist1 = [this.h1];
    this.hist2 = [this.h2];
  }

  computeHash() {
    let h1 = 0, h2 = 0;
    for (let sq = 0; sq < 128; sq++) {
      if (sq & 0x88 || !this.b[sq]) continue;
      h1 ^= Z1[this.b[sq] * 128 + sq];
      h2 ^= Z2[this.b[sq] * 128 + sq];
    }
    if (this.side) { h1 ^= ZS1; h2 ^= ZS2; }
    h1 ^= ZC1[this.castling]; h2 ^= ZC2[this.castling];
    if (this.ep >= 0) { h1 ^= ZE1[this.ep & 7]; h2 ^= ZE2[this.ep & 7]; }
    this.h1 = h1; this.h2 = h2;
  }

  /** Is square sq attacked by color `by`? */
  attacked(sq, by) {
    const b = this.b;
    const pawn = P | (by << 3);
    if (by === 0) {
      if (!((sq - 15) & 0x88) && b[sq - 15] === pawn) return true;
      if (!((sq - 17) & 0x88) && b[sq - 17] === pawn) return true;
    } else {
      if (!((sq + 15) & 0x88) && b[sq + 15] === pawn) return true;
      if (!((sq + 17) & 0x88) && b[sq + 17] === pawn) return true;
    }
    const knight = N | (by << 3), king = K | (by << 3);
    for (const d of KNIGHT_D) { const t = sq + d; if (!(t & 0x88) && b[t] === knight) return true; }
    for (const d of KING_D) { const t = sq + d; if (!(t & 0x88) && b[t] === king) return true; }
    const bishop = B | (by << 3), rook = R | (by << 3), queen = Q | (by << 3);
    for (const d of BISHOP_D) {
      let t = sq + d;
      while (!(t & 0x88)) {
        const p = b[t];
        if (p) { if (p === bishop || p === queen) return true; break; }
        t += d;
      }
    }
    for (const d of ROOK_D) {
      let t = sq + d;
      while (!(t & 0x88)) {
        const p = b[t];
        if (p) { if (p === rook || p === queen) return true; break; }
        t += d;
      }
    }
    return false;
  }

  inCheck() { return this.attacked(this.kings[this.side], this.side ^ 1); }

  /** Pseudo-legal moves as ints: from | to<<7 | promo<<14 | flags<<17. */
  generate(out, capturesOnly = false) {
    const b = this.b, us = this.side, them = us ^ 1;
    out.length = 0;
    for (let from = 0; from < 128; from++) {
      if (from & 0x88) { from += 7; continue; }
      const p = b[from];
      if (!p || (p >> 3) !== us) continue;
      const type = p & 7;
      if (type === P) {
        const dir = us === 0 ? 16 : -16;
        const startRank = us === 0 ? 1 : 6, lastRank = us === 0 ? 7 : 0;
        const one = from + dir;
        if (!capturesOnly || (one >> 4) === lastRank) {
          if (!(one & 0x88) && !b[one]) {
            if ((one >> 4) === lastRank) {
              for (const pr of [Q, N, R, B]) out.push(from | (one << 7) | (pr << 14));
            } else if (!capturesOnly) {
              out.push(from | (one << 7));
              const two = one + dir;
              if ((from >> 4) === startRank && !b[two]) out.push(from | (two << 7) | (F_DOUBLE << 17));
            }
          }
        }
        for (const cd of [dir - 1, dir + 1]) {
          const to = from + cd;
          if (to & 0x88) continue;
          const t = b[to];
          if (t && (t >> 3) === them) {
            if ((to >> 4) === lastRank) {
              for (const pr of [Q, N, R, B]) out.push(from | (to << 7) | (pr << 14) | (F_CAPTURE << 17));
            } else out.push(from | (to << 7) | (F_CAPTURE << 17));
          } else if (to === this.ep) {
            out.push(from | (to << 7) | ((F_CAPTURE | F_EP) << 17));
          }
        }
        continue;
      }
      const dirs = type === N ? KNIGHT_D : type === B ? BISHOP_D : type === R ? ROOK_D : KING_D;
      const slide = type === B || type === R || type === Q;
      for (const d of dirs) {
        let to = from + d;
        while (!(to & 0x88)) {
          const t = b[to];
          if (t) {
            if ((t >> 3) === them) out.push(from | (to << 7) | (F_CAPTURE << 17));
            break;
          }
          if (!capturesOnly) out.push(from | (to << 7));
          if (!slide) break;
          to += d;
        }
      }
      if (type === K && !capturesOnly) {
        const base = us === 0 ? 0 : 0x70;
        if (from === base + 4 && !this.attacked(from, them)) {
          if (this.castling & (us === 0 ? 1 : 4) && !b[base + 5] && !b[base + 6]
            && b[base + 7] === (R | (us << 3)) && !this.attacked(base + 5, them)) {
            out.push(from | ((base + 6) << 7) | (F_CASTLE << 17));
          }
          if (this.castling & (us === 0 ? 2 : 8) && !b[base + 3] && !b[base + 2] && !b[base + 1]
            && b[base] === (R | (us << 3)) && !this.attacked(base + 3, them)) {
            out.push(from | ((base + 2) << 7) | (F_CASTLE << 17));
          }
        }
      }
    }
    return out;
  }

  put(sq, p) {
    this.b[sq] = p;
    this.h1 ^= Z1[p * 128 + sq]; this.h2 ^= Z2[p * 128 + sq];
  }

  take(sq) {
    const p = this.b[sq];
    this.b[sq] = 0;
    this.h1 ^= Z1[p * 128 + sq]; this.h2 ^= Z2[p * 128 + sq];
    return p;
  }

  /** Makes a pseudo-legal move. Returns false (and undoes it) if it leaves the king in check. */
  make(m) {
    const from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7, flags = m >> 17;
    const us = this.side;
    this.stack.push(m, this.castling, this.ep, this.half, this.h1, this.h2, 0);
    const top = this.stack.length - 1;
    if (this.ep >= 0) { this.h1 ^= ZE1[this.ep & 7]; this.h2 ^= ZE2[this.ep & 7]; }
    this.h1 ^= ZC1[this.castling]; this.h2 ^= ZC2[this.castling];

    let captured = 0;
    if (flags & F_EP) captured = this.take(to + (us === 0 ? -16 : 16));
    else if (this.b[to]) captured = this.take(to);
    this.stack[top] = captured;

    const piece = this.take(from);
    this.put(to, promo ? promo | (us << 3) : piece);
    if ((piece & 7) === K) {
      this.kings[us] = to;
      if (flags & F_CASTLE) {
        if (to > from) this.put(from + 1, this.take(from + 3));
        else this.put(from - 1, this.take(from - 4));
      }
    }
    this.castling &= CASTLE_MASK[from] & CASTLE_MASK[to];
    // Only noted when a pawn is there to take, so the same position always looks the same.
    const foe = P | ((us ^ 1) << 3);
    this.ep = flags & F_DOUBLE && ((!((to - 1) & 0x88) && this.b[to - 1] === foe) || (!((to + 1) & 0x88) && this.b[to + 1] === foe))
      ? (from + to) >> 1 : -1;
    this.half = (piece & 7) === P || captured ? 0 : this.half + 1;
    this.side ^= 1;
    this.h1 ^= ZS1; this.h2 ^= ZS2;
    this.h1 ^= ZC1[this.castling]; this.h2 ^= ZC2[this.castling];
    if (this.ep >= 0) { this.h1 ^= ZE1[this.ep & 7]; this.h2 ^= ZE2[this.ep & 7]; }
    this.hist1.push(this.h1); this.hist2.push(this.h2);

    if (this.attacked(this.kings[us], us ^ 1)) { this.unmake(); return false; }
    return true;
  }

  unmake() {
    const s = this.stack;
    const captured = s.pop(), h2 = s.pop(), h1 = s.pop(), half = s.pop(), ep = s.pop(), castling = s.pop(), m = s.pop();
    this.hist1.pop(); this.hist2.pop();
    const from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7, flags = m >> 17;
    this.side ^= 1;
    const us = this.side;
    const moved = this.b[to];
    this.b[to] = 0;
    this.b[from] = promo ? P | (us << 3) : moved;
    if ((moved & 7) === K) {
      this.kings[us] = from;
      if (flags & F_CASTLE) {
        if (to > from) { this.b[from + 3] = this.b[from + 1]; this.b[from + 1] = 0; }
        else { this.b[from - 4] = this.b[from - 1]; this.b[from - 1] = 0; }
      }
    }
    if (captured) {
      if (flags & F_EP) this.b[to + (us === 0 ? -16 : 16)] = captured;
      else this.b[to] = captured;
    }
    this.castling = castling; this.ep = ep; this.half = half; this.h1 = h1; this.h2 = h2;
  }

  legalMoves() {
    const out = [];
    for (const m of this.generate([])) if (this.make(m)) { this.unmake(); out.push(m); }
    return out;
  }

  isRepetition() {
    const n = this.hist1.length - 1;
    for (let i = n - 2; i >= 0 && i >= n - this.half; i -= 2) {
      if (this.hist1[i] === this.h1 && this.hist2[i] === this.h2) return true;
    }
    return false;
  }

  /** Static evaluation from the side to move's point of view. */
  evaluate() {
    const b = this.b;
    let mg = 0, phase = 0, bishops0 = 0, bishops1 = 0;
    for (let sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      const p = b[sq];
      if (!p) continue;
      const type = p & 7, color = p >> 3;
      const v = TABLE[p][sq];
      mg += color === 0 ? v : -v;
      if (type === N || type === B) phase += 1;
      else if (type === R) phase += 2;
      else if (type === Q) phase += 4;
      if (type === B) color === 0 ? bishops0++ : bishops1++;
    }
    // In the endgame the king should come to the centre.
    phase = Math.min(phase, 24);
    const kingAdj = ((KING_END_T[0][this.kings[0]] - TABLE[K][this.kings[0]])
      - (KING_END_T[1][this.kings[1]] - TABLE[K | 8][this.kings[1]])) * (24 - phase) / 24;
    let score = mg + kingAdj;
    if (bishops0 >= 2) score += 30;
    if (bishops1 >= 2) score -= 30;
    return (this.side === 0 ? score : -score) | 0;
  }

  toFen() {
    let out = '';
    for (let r = 7; r >= 0; r--) {
      let empty = 0;
      for (let f = 0; f < 8; f++) {
        const p = this.b[r * 16 + f];
        if (!p) { empty++; continue; }
        if (empty) { out += empty; empty = 0; }
        const ch = 'pnbrqk'[(p & 7) - 1];
        out += p >> 3 ? ch : ch.toUpperCase();
      }
      if (empty) out += empty;
      if (r) out += '/';
    }
    let c = '';
    if (this.castling & 1) c += 'K';
    if (this.castling & 2) c += 'Q';
    if (this.castling & 4) c += 'k';
    if (this.castling & 8) c += 'q';
    return `${out} ${this.side ? 'b' : 'w'} ${c || '-'} ${this.ep >= 0 ? sqName(this.ep) : '-'} ${this.half} 1`;
  }

  moveToUci(m) {
    const promo = (m >> 14) & 7;
    return sqName(m & 127) + sqName((m >> 7) & 127) + (promo ? PROMO_CHAR[promo] : '');
  }

  findMove(uci) {
    const from = sqIndex(uci.slice(0, 2)), to = sqIndex(uci.slice(2, 4));
    const promo = uci[4] ? CHAR_PIECE[uci[4]] : 0;
    for (const m of this.legalMoves()) {
      if ((m & 127) === from && ((m >> 7) & 127) === to && ((m >> 14) & 7) === promo) return m;
    }
    return 0;
  }

  /** Plays a list of UCI moves (keeps hash history for repetition checks). */
  playUci(list) {
    for (const u of list) {
      const m = this.findMove(u);
      if (!m) throw new Error('Illegal move ' + u);
      this.make(m);
      // Game moves are never unmade, so drop them from the undo stack.
      this.stack.length = 0;
    }
  }
}

// ---------- Search ----------

const TT_SIZE = 1 << 18;
const TT_MASK = TT_SIZE - 1;
const TT_EXACT = 1, TT_LOWER = 2, TT_UPPER = 3;

export class Searcher {
  constructor() {
    this.ttKey = new Int32Array(TT_SIZE);
    this.ttMove = new Int32Array(TT_SIZE);
    this.ttScore = new Int16Array(TT_SIZE);
    this.ttDepth = new Int8Array(TT_SIZE);
    this.ttFlag = new Int8Array(TT_SIZE);
    this.killers = new Int32Array(128 * 2);
    this.moveBufs = Array.from({ length: 128 }, () => []);
    this.scoreBufs = Array.from({ length: 128 }, () => new Int32Array(256));
  }

  start(pos, timeMs = Infinity) {
    this.pos = pos;
    this.nodes = 0;
    this.stopped = false;
    this.deadline = timeMs === Infinity ? Infinity : performance.now() + timeMs;
    this.killers.fill(0);
  }

  checkTime() {
    if ((++this.nodes & 2047) === 0 && performance.now() > this.deadline) this.stopped = true;
  }

  orderScores(moves, scores, ttMove, ply) {
    const b = this.pos.b;
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      let s = 0;
      if (m === ttMove) s = 1e6;
      else if ((m >> 17) & F_CAPTURE) {
        const victim = (m >> 17) & F_EP ? P : b[(m >> 7) & 127] & 7;
        s = 1e5 + VALUE[victim] * 10 - VALUE[b[m & 127] & 7] / 10;
      } else if ((m >> 14) & 7) s = 9e4;
      else if (m === this.killers[ply * 2]) s = 8e4;
      else if (m === this.killers[ply * 2 + 1]) s = 7e4;
      scores[i] = s;
    }
  }

  static pickNext(moves, scores, i) {
    let best = i;
    for (let j = i + 1; j < moves.length; j++) if (scores[j] > scores[best]) best = j;
    if (best !== i) {
      const m = moves[i]; moves[i] = moves[best]; moves[best] = m;
      const s = scores[i]; scores[i] = scores[best]; scores[best] = s;
    }
    return moves[i];
  }

  quiesce(alpha, beta, ply) {
    this.checkTime();
    if (this.stopped) return 0;
    const pos = this.pos;
    const stand = pos.evaluate();
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    if (ply >= 100) return stand;
    const moves = pos.generate(this.moveBufs[ply], true);
    const scores = this.scoreBufs[ply];
    this.orderScores(moves, scores, 0, ply);
    for (let i = 0; i < moves.length; i++) {
      const m = Searcher.pickNext(moves, scores, i);
      if (!pos.make(m)) continue;
      const score = -this.quiesce(-beta, -alpha, ply + 1);
      pos.unmake();
      if (this.stopped) return 0;
      if (score >= beta) return score;
      if (score > alpha) alpha = score;
    }
    return alpha;
  }

  search(depth, alpha, beta, ply) {
    const pos = this.pos;
    if (ply > 0 && (pos.half >= 100 || pos.isRepetition())) return 0;
    const inCheck = pos.inCheck();
    if (inCheck && ply < 40) depth++;
    if (depth <= 0) return this.quiesce(alpha, beta, ply);
    this.checkTime();
    if (this.stopped) return 0;

    const idx = pos.h1 & TT_MASK;
    let ttMove = 0;
    if (this.ttKey[idx] === pos.h2 && this.ttFlag[idx]) {
      ttMove = this.ttMove[idx];
      if (ply > 0 && this.ttDepth[idx] >= depth) {
        let s = this.ttScore[idx];
        if (s > MATE - 500) s -= ply; else if (s < -MATE + 500) s += ply;
        const f = this.ttFlag[idx];
        if (f === TT_EXACT || (f === TT_LOWER && s >= beta) || (f === TT_UPPER && s <= alpha)) return s;
      }
    }

    const moves = pos.generate(this.moveBufs[ply]);
    const scores = this.scoreBufs[ply];
    this.orderScores(moves, scores, ttMove, ply);
    const alpha0 = alpha;
    let best = -INF, bestMove = 0, legal = 0;
    for (let i = 0; i < moves.length; i++) {
      const m = Searcher.pickNext(moves, scores, i);
      if (!pos.make(m)) continue;
      legal++;
      const score = -this.search(depth - 1, -beta, -alpha, ply + 1);
      pos.unmake();
      if (this.stopped) return 0;
      if (score > best) { best = score; bestMove = m; }
      if (score > alpha) alpha = score;
      if (alpha >= beta) {
        if (!((m >> 17) & F_CAPTURE)) {
          if (this.killers[ply * 2] !== m) { this.killers[ply * 2 + 1] = this.killers[ply * 2]; this.killers[ply * 2] = m; }
        }
        break;
      }
    }
    if (!legal) return inCheck ? -MATE + ply : 0;

    let stored = best;
    if (stored > MATE - 500) stored += ply; else if (stored < -MATE + 500) stored -= ply;
    this.ttKey[idx] = pos.h2;
    this.ttMove[idx] = bestMove;
    this.ttScore[idx] = stored;
    this.ttDepth[idx] = depth;
    this.ttFlag[idx] = best <= alpha0 ? TT_UPPER : best >= beta ? TT_LOWER : TT_EXACT;
    return best;
  }

  /** Iterative deepening. Returns { move, score, depth }. */
  best(pos, { maxDepth = 64, timeMs = Infinity } = {}) {
    this.start(pos, timeMs);
    const root = pos.legalMoves();
    if (!root.length) return { move: 0, score: pos.inCheck() ? -MATE : 0, depth: 0 };
    let result = { move: root[0], score: 0, depth: 0 };
    for (let d = 1; d <= maxDepth; d++) {
      const score = this.search(d, -INF, INF, 0);
      if (this.stopped) break;
      const idx = pos.h1 & TT_MASK;
      const move = this.ttKey[idx] === pos.h2 ? this.ttMove[idx] : 0;
      if (move) result = { move, score, depth: d };
      if (Math.abs(score) > MATE - 100) break;
      if (root.length === 1) break;
    }
    return result;
  }

  /** Follows the best moves stored in the table from this position (UCI list). */
  principalVariation(pos, maxLen) {
    const line = [];
    let made = 0;
    for (let i = 0; i < maxLen; i++) {
      const idx = pos.h1 & TT_MASK;
      if (this.ttKey[idx] !== pos.h2 || !this.ttMove[idx]) break;
      const m = this.ttMove[idx];
      if (!pos.legalMoves().includes(m)) break;
      line.push(pos.moveToUci(m));
      pos.make(m);
      made++;
      if (pos.isRepetition()) break;
    }
    while (made--) pos.unmake();
    return line;
  }

  /** Scores every root move at the given depth: [{ move, score }], best first. */
  scoreAll(pos, depth, timeMs = Infinity) {
    // Warm the table so the per-move searches are cheap.
    this.best(pos, { maxDepth: depth, timeMs: timeMs / 2 });
    this.start(pos, timeMs);
    const out = [];
    for (const m of pos.legalMoves()) {
      pos.make(m);
      const score = -this.search(depth - 1, -INF, INF, 1);
      pos.unmake();
      if (this.stopped) break;
      out.push({ move: m, score });
    }
    return out.sort((a, b) => b.score - a.score);
  }
}

// ---------- Coach levels ----------

// depth: how far it looks. spread: how much worse (in centipawns) a move may be
// and still get picked sometimes. blunder: chance of a careless random move.
export const LEVELS = [
  { id: 1, rating: 300, name: 'Rookie', blurb: 'Just learning, gives pieces away', depth: 1, spread: 300, blunder: 0.3 },
  { id: 2, rating: 500, name: 'Beginner', blurb: 'Often leaves pieces hanging', depth: 1, spread: 200, blunder: 0.18 },
  { id: 3, rating: 700, name: 'Casual', blurb: 'Sees simple threats', depth: 2, spread: 150, blunder: 0.1 },
  { id: 4, rating: 900, name: 'Improver', blurb: 'Takes free pieces, misses tricks', depth: 2, spread: 90, blunder: 0.05 },
  { id: 5, rating: 1200, name: 'Club player', blurb: 'Good at short tactics', depth: 3, spread: 50, blunder: 0.02 },
  { id: 6, rating: 1500, name: 'Strong', blurb: 'Rarely gives anything away', depth: 4, spread: 20, blunder: 0 },
  { id: 7, rating: 1900, name: 'Expert', blurb: 'Plays its best move', depth: 64, timeMs: 1500, spread: 0, blunder: 0 },
];

const searcher = new Searcher();

function buildPosition(startFen, moves) {
  const pos = new Position(startFen);
  pos.playUci(moves || []);
  return pos;
}

/** The coach's move at a level, in at most about timeMs. Returns { move: uci, score }. */
export function chooseMove({ startFen, moves, level, timeMs = Infinity, random = Math.random }) {
  const pos = buildPosition(startFen, moves);
  const L = LEVELS.find((l) => l.id === level) || LEVELS[1];
  const legal = pos.legalMoves().length;
  if (!legal) return { move: null, score: 0 };
  if (L.spread === 0) {
    const r = searcher.best(pos, { maxDepth: L.depth, timeMs: Math.min(L.timeMs, timeMs) });
    return { move: pos.moveToUci(r.move), score: r.score };
  }
  let scored = searcher.scoreAll(pos, L.depth, Math.min(4000, timeMs));
  // Not enough clock time to look at every move: take a quick look at all of them instead.
  if (timeMs < 4000 && scored.length < legal) scored = searcher.scoreAll(pos, 1);
  if (L.blunder && random() < L.blunder) {
    // A careless move: it may drop a pawn or a piece, but not the queen or the game.
    const ok = scored.filter((s) => s.score > -MATE + 100 && s.score >= scored[0].score - 400);
    const pick = ok.length ? ok[Math.floor(random() * ok.length)] : scored[0];
    return { move: pos.moveToUci(pick.move), score: pick.score };
  }
  const top = scored[0].score;
  // Always take a forced mate; otherwise weight moves by how close they are to the best.
  const pool = top > MATE - 100 ? [scored[0]] : scored.filter((s) => s.score >= top - L.spread);
  const weights = pool.map((s) => Math.exp(-(top - s.score) / Math.max(1, L.spread / 3)));
  let x = random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < pool.length; i++) {
    x -= weights[i];
    if (x <= 0) return { move: pos.moveToUci(pool[i].move), score: pool[i].score };
  }
  return { move: pos.moveToUci(pool[0].move), score: pool[0].score };
}

/** Best move and score (side to move's view) for coaching feedback. */
/**
 * Best move, score (side to move's view) and expected line for coaching.
 * With pass: true, the side to move "passes" first, which shows what the
 * other side is threatening. Returns null if passing is impossible (in check).
 */
export function analyze({ startFen, moves, depth = 5, timeMs = 1200, pass = false, pvLength = 6 }) {
  const pos = buildPosition(startFen, moves);
  if (pass) {
    if (pos.inCheck()) return null;
    pos.side ^= 1;
    pos.ep = -1;
    pos.computeHash();
    pos.hist1 = [pos.h1];
    pos.hist2 = [pos.h2];
    pos.half = 0;
    // The side now to move could take the king: not a real position.
    if (pos.inCheck()) return null;
  }
  const r = searcher.best(pos, { maxDepth: depth, timeMs });
  return {
    best: r.move ? pos.moveToUci(r.move) : null,
    score: r.score,
    depth: r.depth,
    pv: r.move ? searcher.principalVariation(pos, pvLength) : [],
    fen: pass ? pos.toFen() : undefined,
  };
}

/**
 * The most promising moves, best first, each with the line that could follow.
 * Returns [{ move, score (side to move's view), line }], all as UCI.
 */
export function ideas({ startFen, moves, count = 4, depth = 4, timeMs = 1500, pvLength = 4 }) {
  const pos = buildPosition(startFen, moves);
  return searcher.scoreAll(pos, depth, timeMs).slice(0, count).map(({ move, score }) => {
    const uci = pos.moveToUci(move);
    pos.make(move);
    const line = [uci, ...searcher.principalVariation(pos, pvLength - 1)];
    pos.unmake();
    return { move: uci, score, line };
  });
}

/** For tests: counts leaf nodes. */
export function perft(pos, depth) {
  if (depth === 0) return 1;
  let n = 0;
  for (const m of pos.generate([])) {
    if (!pos.make(m)) continue;
    n += perft(pos, depth - 1);
    pos.unmake();
  }
  return n;
}
