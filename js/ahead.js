// "Look ahead": checkmate puzzles on a board that doesn't move.
// Step 1 is a checkmate in one move, step 2 in two, and so on. You enter the
// whole line first, your moves and the replies you expect, and only then is it
// played out. Right goes up a step, wrong goes down one.
//
// The puzzles are in puzzles/ahead.json (made by scripts/build_ahead.mjs). Each
// comes with every line that mates in time, so checking an answer is a lookup:
// no engine is needed, and another line that also mates counts.

import { Chess } from './vendor/chess.js';
import { applyUci, colorName, drawPosition, pieceName, positionMap, wait } from './chess-util.js';

const $ = (id) => document.getElementById(id);
const SEEN_LIMIT = 600;
const EASIEST = 20;  // a new puzzle is one of this many easiest ones not seen yet
const other = (c) => (c === 'w' ? 'b' : 'w');
const movesWord = (n) => `${n} move${n === 1 ? '' : 's'}`;

let loading = null;
let steps = [];  // steps[0] holds the checkmates in 1, and so on

/** Loads the puzzles once. Resolves to how many steps there are (0 if they couldn't be loaded). */
export function loadAhead() {
  return (loading ||= fetch(new URL('../puzzles/ahead.json', import.meta.url))
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`Could not load (${res.status})`))))
    .then((data) => {
      steps = data.steps.map((list) => list.map(([id, fen, last, main, rating, tree]) => ({ id, fen, last, main: main.split(' '), rating, tree })));
      return steps.length;
    })
    .catch((err) => {
      console.warn(err);
      loading = null;
      return 0;
    }));
}

/**
 * Checks a line against a puzzle's tree of mating lines.
 * Returns { ok, played, at, why }: `played` is how many of the moves can be shown on the board,
 * and for a wrong line `at` is the move that fails and `why` is 'illegal', 'slow' (no mate in time
 * after it) or 'short' (the line stops before the mate).
 */
export function checkLine(q, line) {
  const chess = new Chess(q.fen);
  let node = q.tree, replies = null;
  for (let i = 0; i < line.length; i++) {
    const u = line[i];
    if (!applyUci(chess, u)) return { ok: false, played: i, at: i, why: 'illegal', check: chess.inCheck() };
    if (i % 2 === 0) {
      if (!(u in node)) return { ok: false, played: i + 1, at: i, why: 'slow', check: chess.inCheck(), mate: chess.isCheckmate() };
      replies = node[u];
      if (replies === 0) return { ok: true, played: i + 1, extra: line.length - i - 1 };
    } else {
      node = replies[u];
      if (!node) return { ok: false, played: i, at: i, why: 'illegal', check: false };  // every legal reply is in the tree
    }
  }
  return { ok: false, played: line.length, at: line.length, why: 'short' };
}

export class AheadMode {
  /** ctx also has the explorer. */
  constructor(ctx) {
    this.ctx = ctx;
    this.gen = 0;      // goes up with every puzzle and every leave, so older timers know to stop
    this.q = null;     // the puzzle on the board
    this.line = [];    // what has been entered: [{ from, to, promotion, piece }]
    this.from = null;  // the square tapped first
    this.over = false; // the puzzle has been answered
    this.bind();
  }

  /** What this device remembers: the arrows switch and the puzzles already seen. */
  get s() {
    const st = this.ctx.state;
    st.ahead ||= { arrows: true, seen: [] };
    return st.ahead;
  }

  get top() {
    return steps.length;
  }

  /** The step being played, never past the last one there is. */
  get step() {
    return Math.max(1, Math.min(this.top || 1, this.ctx.learn.ahead.step));
  }

  async enter() {
    $('ahead-panel').hidden = false;
    $('ah-arrows').checked = this.s.arrows;
    const gen = ++this.gen;
    if (!this.top) {
      this.ctx.setStatus('Look ahead', 'Loading…', '');
      this.renderLadder();
      await loadAhead();
      if (gen !== this.gen) return;
      if (!this.top) return this.ctx.setStatus('Look ahead', 'Couldn’t load the puzzles. Check your connection and open it again.', 'bad');
    }
    if (this.q && !this.over) this.show();
    else this.next();
  }

  leave() {
    this.gen++;
    this.from = null;
    this.ctx.explorer.close();
    $('ahead-panel').hidden = true;
    const { board } = this.ctx;
    board.cancelPromotion();
    board.setTapMode(false);
    board.setAutoShapes([]);
    board.setMarks({ hint: [], wrong: [], right: [] });
  }

  // ----- A puzzle -----

  /** A puzzle for the step: one of the easiest that hasn't been seen. */
  pick() {
    const pool = steps[this.step - 1];
    const seen = new Set(this.s.seen);
    let fresh = pool.filter((p) => !seen.has(p.id));
    if (!fresh.length) {
      // All of this step's puzzles have been seen: they can come around again.
      const here = new Set(pool.map((p) => p.id));
      this.s.seen = this.s.seen.filter((id) => !here.has(id));
      fresh = pool.filter((p) => p.id !== this.q?.id);
      if (!fresh.length) fresh = pool;
    }
    const few = fresh.slice(0, EASIEST);
    return few[Math.floor(Math.random() * few.length)];
  }

  next() {
    this.gen++;
    const p = this.pick();
    const n = this.step;
    this.q = { ...p, n, color: p.fen.split(' ')[1] };
    this.line = [];
    this.over = false;
    this.result = null;
    this.s.seen = [...this.s.seen, p.id].slice(-SEEN_LIMIT);
    this.ctx.save();
    this.show();
  }

  /** Draws the puzzle as it is: the position it starts from, and what has been entered so far. */
  show() {
    const { board, explorer } = this.ctx;
    const { q } = this;
    explorer.close();
    this.from = null;
    board.setOrientation(q.color);
    board.setMoves?.(0);
    const chess = new Chess(q.fen);
    this.start = positionMap(chess);
    drawPosition(board, chess, null, { last: [q.last.slice(0, 2), q.last.slice(2, 4)], right: [], wrong: [] });
    board.setTapMode(true);
    $('ah-entry').hidden = false;
    $('ah-answer').hidden = false;
    $('ah-next').hidden = true;
    $('ah-result').hidden = true;
    this.render();
  }

  /** How many moves the whole line has: yours and their replies. */
  get length() {
    return this.q.n * 2 - 1;
  }

  /** Whose move is entered next. */
  get turn() {
    return this.line.length % 2 === 0 ? this.q.color : other(this.q.color);
  }

  /**
   * Where the pieces would stand after the moves entered so far. It only moves
   * what was entered, without asking whether a move is allowed: finding that
   * out is the player's job.
   */
  imagined() {
    const map = { ...this.start };
    for (const m of this.line) {
      const code = map[m.from];
      delete map[m.from];
      map[m.to] = m.promotion ? code[0] + m.promotion.toUpperCase() : code;
      // Castling takes the rook along.
      if (code?.[1] === 'K' && Math.abs(m.from.charCodeAt(0) - m.to.charCodeAt(0)) === 2) {
        const rank = m.from[1];
        const [rookFrom, rookTo] = m.to[0] === 'g' ? ['h', 'f'] : ['a', 'd'];
        if (map[rookFrom + rank]) { map[rookTo + rank] = map[rookFrom + rank]; delete map[rookFrom + rank]; }
      }
    }
    return map;
  }

  /** Is the piece shown on this square still there in the line so far? Then a tap on its top means that square. */
  stands(sq) {
    return !this.over && Boolean(this.map?.[sq]) && this.map[sq] === this.start[sq];
  }

  // ----- Entering the line -----

  async onTap(sq) {
    if (!this.q || this.over || this.busy) return;
    const { board } = this.ctx;
    if (this.line.length >= this.length) return this.prompt('That’s the whole line. Play it out, or undo to change it.');
    const { map } = this;
    const mine = map[sq]?.[0] === this.turn;
    if (mine) {
      // A piece of the side to move: pick it up, or put it down again.
      this.from = this.from === sq ? null : sq;
      board.setMarks({ hint: this.from ? [this.from] : [] });
      return this.prompt();
    }
    if (!this.from) {
      const yours = this.turn === this.q.color;
      return this.prompt(map[sq]
        ? `That’s ${yours ? 'their' : 'your'} piece. Tap one of ${yours ? 'yours' : 'theirs'} first.`
        : `No ${yours ? 'piece of yours' : 'piece of theirs'} stands on ${sq} at this point. Tap the piece that moves.`);
    }
    const from = this.from;
    const code = map[from];
    let promotion;
    if (code[1] === 'P' && (sq[1] === '8' || sq[1] === '1')) {
      const gen = this.gen;
      this.busy = true;
      promotion = await board.askPromotion(code[0]);
      this.busy = false;
      if (gen !== this.gen) return;
      if (!promotion) return;
    }
    this.from = null;
    this.line.push({ from, to: sq, promotion, piece: code });
    board.setMarks({ hint: [] });
    this.render();
  }

  undo() {
    if (this.over || this.busy) return;
    if (this.from) this.from = null;
    else this.line.pop();
    this.ctx.board.setMarks({ hint: [] });
    this.render();
  }

  clear() {
    if (this.over || this.busy) return;
    this.line = [];
    this.from = null;
    this.ctx.board.setMarks({ hint: [] });
    this.render();
  }

  /** What to do next, in the status card. */
  prompt(note = '') {
    const { q } = this;
    const n = Math.floor(this.line.length / 2) + 1;
    const yours = this.turn === q.color;
    const full = this.line.length >= this.length;
    const title = `Checkmate in ${q.n}`;
    let sub = note;
    if (!sub) {
      if (full) sub = 'That’s the whole line. Play it out to see if you’re right.';
      else if (this.from) sub = `${yours ? 'Your' : 'Their'} piece on ${this.from}: now tap where it goes.`;
      else if (!this.line.length) sub = `You are ${colorName(q.color)}. The pieces stay still: tap your move${q.n > 1 ? `, then ${colorName(other(q.color))}’s reply, and so on until it’s checkmate` : ''}.`;
      else sub = yours ? `Your move ${n}: tap the piece, then where it goes.` : `${colorName(other(q.color))}’s reply to move ${n}: tap the piece, then where it goes.`;
    }
    this.ctx.setStatus(title, sub, 'turn');
  }

  // ----- Drawing -----

  render() {
    this.map = this.imagined();
    this.renderLadder();
    this.renderLine();
    this.renderArrows();
    const n = this.line.length;
    $('ah-undo').disabled = !n && !this.from;
    $('ah-clear').disabled = !n;
    // A line can be played out after any of your moves: the mate may come sooner than asked.
    $('ah-go').disabled = n % 2 === 0;
    $('ah-go').classList.toggle('primary', n >= this.length);
    if (!this.over) this.prompt();
  }

  renderLadder() {
    const a = this.ctx.learn.ahead;
    const top = this.top || 1;
    const now = this.q && !this.over ? this.q.n : this.step;
    $('ah-ladder').innerHTML = `
      <div class="ah-steps" role="img" aria-label="Step ${now} of ${top}">${Array.from({ length: top }, (_, i) => {
        const n = i + 1;
        return `<span class="${n === now ? 'now' : ''} ${n <= a.best ? 'done' : ''}">${n}${n === a.best ? '<i aria-hidden="true">★</i>' : ''}</span>`;
      }).join('')}</div>
      <small>${a.best ? `Your record: ${movesWord(a.best)} ahead (★)` : 'Each step is one move deeper. A miss drops you one step.'}</small>`;
  }

  moveHtml(m) {
    const icon = m.piece ? `<img src="${this.ctx.iconUrl(m.piece)}" alt="${pieceName(m.piece[1].toLowerCase())}">` : '';
    return `${icon}<span>${m.from} → ${m.to}${m.promotion ? ` (${pieceName(m.promotion)})` : ''}</span>`;
  }

  /** The line as a table: a row for each move number, yours on the left and their reply on the right. */
  renderLine() {
    const { q, line, result } = this;
    const cell = (i) => {
      const m = line[i];
      const now = !this.over && i === line.length;
      const mark = result && i < result.played && (result.ok || i < result.at) ? 'ok' : result && i === result.at ? 'bad' : '';
      const sign = mark === 'bad' ? '<b class="sign">✕</b>' : '';
      return `<div class="ah-move ${m ? 'set' : ''} ${now ? 'now' : ''} ${mark}">${m ? this.moveHtml(m) + sign : now ? '<span>?</span>' : ''}</div>`;
    };
    const rows = [];
    for (let n = 0; n < q.n; n++) {
      rows.push(`<span class="ah-num">${n + 1}</span>${cell(n * 2)}${n * 2 + 1 < this.length ? cell(n * 2 + 1) : '<div></div>'}`);
    }
    $('ah-line').innerHTML = `<span></span><small>You</small><small>${q.n > 1 ? colorName(other(q.color)) : ''}</small>${rows.join('')}`;
  }

  renderArrows() {
    const { board } = this.ctx;
    if (this.over) return;
    board.setAutoShapes(this.s.arrows ? this.line.map((m, i) => ({ from: m.from, to: m.to, color: i % 2 ? 'orange' : 'blue' })) : []);
  }

  // ----- The answer -----

  describe(m) {
    return `${m.piece ? `${pieceName(m.piece[1].toLowerCase())} ` : ''}${m.from} to ${m.to}`;
  }

  /** Plays the entered line on the board and says how it went. */
  async playOut({ gaveUp = false } = {}) {
    if (!this.q || this.over || this.busy) return;
    const { q } = this;
    const { board, explorer, learn } = this.ctx;
    const gen = ++this.gen;
    this.over = true;
    this.from = null;
    const moves = this.line.map((m) => m.from + m.to + (m.promotion || ''));
    const r = gaveUp ? { ok: false, played: 0, at: -1, why: 'gave-up' } : checkLine(q, moves);
    $('ah-entry').hidden = true;
    $('ah-answer').hidden = true;
    board.setTapMode(false);
    board.setAutoShapes([]);
    board.setMarks({ hint: [] });

    // The moves that can be played are, one at a time.
    const chess = new Chess(q.fen);
    if (r.played) this.ctx.setStatus('Playing your line…', '', '');
    for (let i = 0; i < r.played; i++) {
      await wait(i ? 850 + board.showLeft() : 400);
      if (gen !== this.gen) return;
      const m = applyUci(chess, moves[i]);
      this.ctx.playSound(m);
      drawPosition(board, chess, m, { right: [], wrong: [] });
      this.result = { ...r, played: i + 1, ok: true, at: -1 };  // ticks the moves off as they are played
      this.renderLine();
    }
    if (r.played) await wait(500 + board.showLeft());
    if (gen !== this.gen) return;

    this.result = r;
    const was = learn.ahead.best;
    const a = learn.aheadDone(r.ok, this.top);
    const record = a.best > was;
    const [title, text] = this.verdict(r, chess);
    const where = r.ok
      ? (q.n >= this.top ? 'That’s the top step. The next one is as deep.' : `Up to step ${a.step}: checkmate in ${a.step}.`)
      : (q.n > 1 ? `Back to step ${a.step}: checkmate in ${a.step}.` : 'You stay on step 1.');
    this.ctx.playEvent(r.ok ? 'solved' : 'wrong', 200);
    this.ctx.setStatus(title, text, r.ok ? 'good' : 'bad');
    $('ah-result').hidden = false;
    $('ah-result').classList.toggle('missed', !r.ok);
    $('ah-result-title').textContent = r.ok ? `${record ? 'New record: you' : 'You'} saw ${movesWord(q.n)} ahead` : 'The answer';
    $('ah-result-text').textContent = `${r.ok ? '' : 'Step through the answer with ▶ above, or move the pieces to try things. '}${where}`;
    $('ah-next').hidden = false;
    if (r.why === 'illegal') {
      const bad = this.line[r.at];
      board.setMarks({ wrong: [bad.from, bad.to] });
    }
    this.renderLadder();
    this.renderLine();
    this.ctx.save();

    // After that the position is theirs to work through: a wrong line starts over with the answer ahead.
    if (r.ok) explorer.open({ fen: q.fen, line: moves.slice(0, r.played), at: r.played, color: q.color });
    else {
      await wait(r.played ? 2200 : 300);
      if (gen !== this.gen) return;
      explorer.open({ fen: q.fen, line: q.main, at: 0, color: q.color });
      explorer.draw();  // back to the start
      if (gaveUp) explorer.playLine(500);
    }
  }

  /** [title, what happened] for a checked line. `chess` is the position after the moves that were played. */
  verdict(r, chess) {
    const { q } = this;
    const them = colorName(other(q.color));
    if (r.ok) return ['Checkmate!', r.extra ? 'It was already checkmate there, so the rest of your line wasn’t needed.' : 'Your whole line was right.'];
    if (r.why === 'gave-up') return ['Here’s the answer', 'Watch it play out.'];
    if (r.why === 'short') return ['Not quite', 'Your line stops before checkmate.'];
    const bad = this.line[r.at];
    const yours = r.at % 2 === 0;
    const n = Math.floor(r.at / 2) + 1;
    if (r.why === 'illegal') {
      const who = yours ? `Your move ${n}` : `${them}’s reply to move ${n}`;
      const why = r.check ? ` ${yours ? 'Your' : 'Their'} king is in check there.` : '';
      return ['Not quite', `${who}, ${this.describe(bad)}, can’t be played in that position.${why}`];
    }
    // A move of yours that can be played, but lets them off.
    const left = q.n - n;
    if (!left) return ['Not quite', chess.inCheck() ? `Your move ${n} is check, but not checkmate: ${them} can still get out.` : `Your move ${n} isn’t checkmate.`];
    return ['Not quite', `After your move ${n}, ${this.describe(bad)}, there’s no checkmate in ${movesWord(left)} any more.`];
  }

  bind() {
    $('ah-undo').addEventListener('click', () => this.undo());
    $('ah-clear').addEventListener('click', () => this.clear());
    $('ah-go').addEventListener('click', () => this.playOut());
    $('ah-answer').addEventListener('click', () => this.playOut({ gaveUp: true }));
    $('ah-next').addEventListener('click', () => this.next());
    $('ah-arrows').addEventListener('change', (e) => {
      this.s.arrows = e.target.checked;
      this.ctx.save();
      if (this.q) this.renderArrows();
    });
  }
}
