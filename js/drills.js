// "Stay safe" drills: short questions about not losing things.
//   safe    You're about to play a move. Is it safe?
//   threat  They're about to take something. Tap the piece in danger.
//   trade   You can take a piece that's protected. Who comes out ahead?
// The positions come from the bundled puzzles: the first move of a puzzle is
// always one that went wrong for somebody.

import { Chess } from './vendor/chess.js';
import { EngineClient } from './engine-client.js';
import { applyUci, drawPosition, pieceName, uci, wait } from './chess-util.js';
import { describeLine, playLine, POINTS } from './insight.js';
import { allPuzzles } from './puzzles.js';
import { skill, skillOf, tradeValue } from './skills.js';

const $ = (id) => document.getElementById(id);
const CLEAR = ['loose', 'fork', 'mate1', 'backrank', 'pin', 'skewer'];
const LOOK = { depth: 4, timeMs: 700, count: 60 };

const shuffled = (list) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

const ANSWERS = {
  safe: [['yes', 'Safe'], ['no', 'Not safe']],
  trade: [['ahead', 'Ahead'], ['even', 'Even'], ['behind', 'Behind']],
  threat: [],
};

export class DrillMode {
  /** ctx also has: answered(kind, ok), called with each first answer, and next(). */
  constructor(ctx) {
    this.ctx = ctx;
    this.gen = 0;       // goes up with every question, so older timers know to stop
    this.used = new Set();
    this.q = null;
    $('drill-answers').addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (btn) this.answer(btn.dataset.v);
    });
    $('drill-next').addEventListener('click', () => ctx.next());
  }

  enter() {
    $('drill-panel').hidden = false;
  }

  leave() {
    this.gen++;
    this.q = null;
    $('drill-panel').hidden = true;
    this.ctx.board.setTapMode(false);
    this.ctx.board.setAutoShapes([]);
    this.ctx.board.setMarks({ right: [], wrong: [], hint: [] });
  }

  /** Puzzles of a comfortable difficulty that haven't been used for a drill yet. */
  pool(test) {
    const top = Math.max(900, Math.min(1500, this.ctx.state.rating + 250));
    const fits = allPuzzles().filter((p) => p.rating <= top && p.moves.length <= 4 && CLEAR.includes(skillOf(p)) && (!test || test(p)));
    const fresh = fits.filter((p) => !this.used.has(p.id));
    return shuffled(fresh.length > 20 ? fresh : fits);
  }

  /** Shows a new question of a kind ('safe', 'threat' or 'trade'). */
  async ask(kind) {
    const gen = ++this.gen;
    const { board } = this.ctx;
    this.kind = kind;
    this.q = null;
    $('drill-answers').innerHTML = '';
    $('drill-why').hidden = true;
    $('drill-next').textContent = 'Skip';
    $('drill-next').classList.remove('primary');
    board.setInteractive(false);
    board.setAutoShapes([]);
    board.setTapMode(false);
    board.setMarks({ right: [], wrong: [], hint: [] });
    this.ctx.setStatus(skill(kind).name, 'Setting up a position…', '');
    let q = null;
    try {
      q = await this[`${kind}Question`]();
    } catch (err) {
      console.warn(err);
    }
    if (gen !== this.gen) return;
    if (!q) {
      this.ctx.setStatus(skill(kind).name, 'Couldn’t set one up. Tap Skip to go on.', 'bad');
      return;
    }
    this.used.add(q.id);
    this.q = q;
    board.setOrientation(q.color);
    const chess = new Chess(q.fen);
    const last = q.last ? applyUci(chess, q.last) : null;
    this.chess = chess;
    drawPosition(board, chess, null, { right: [], wrong: [], last: last ? [last.from, last.to] : [] });
    if (q.arrow) board.setAutoShapes([{ from: q.arrow.slice(0, 2), to: q.arrow.slice(2, 4), color: 'blue' }]);
    if (kind === 'threat') board.setTapMode(true);
    $('drill-answers').innerHTML = ANSWERS[kind].map(([v, label]) => `<button class="btn" data-v="${v}">${label}</button>`).join('');
    $('drill-answers').className = `actions ${kind === 'trade' ? 'three' : ''}`;
    this.ctx.setStatus(q.title, q.sub, 'turn');
  }

  engineIdeas(fen) {
    this.engine ||= new EngineClient();
    return this.engine.request('ideas', { startFen: fen, moves: [], ...LOOK });
  }

  // ----- Questions -----

  async safeQuestion() {
    const wantSafe = Math.random() < 0.5;
    for (const p of this.pool().slice(0, 12)) {
      const ideas = await this.engineIdeas(p.fen);
      const slip = ideas.find((x) => x.move === p.moves[0]);
      const best = ideas[0];
      const fine = ideas.filter((x) => x.score >= best.score - 50 && x.move !== p.moves[0]);
      if (!slip || best.score - slip.score < 200 || best.score < -150 || !fine.length) continue;
      const move = wantSafe ? shuffled(fine.slice(0, 4))[0].move : p.moves[0];
      const chess = new Chess(p.fen);
      const color = chess.turn();
      const m = applyUci(chess, move);
      const names = { [color]: 'You', [color === 'w' ? 'b' : 'w']: 'They' };
      let why, line = [];
      if (wantSafe) {
        why = `${m.san} doesn’t give anything away. Nothing they can take or attack next wins material.`;
      } else {
        line = p.moves.slice(1);
        const reply = playLine(chess.fen(), line.slice(0, 1)).moves[0].san;
        const { mate, text } = describeLine(chess.fen(), line, names);
        why = `After ${m.san} they have ${reply}${mate ? ', and it ends in checkmate' : ''}. ${mate ? '' : text.replace(/They takes/g, 'They take').replace(/They comes/g, 'They come')} ${playLine(p.fen, [best.move]).moves[0].san} was safer.`.replace(/ +/g, ' ');
      }
      return {
        id: p.id, fen: p.fen, color, arrow: move, right: wantSafe ? 'yes' : 'no', line: [move, ...line], why,
        title: `Is ${m.san} safe?`, sub: `You play ${color === 'w' ? 'White' : 'Black'}, and you’re about to make the move with the arrow. Does it lose anything?`,
      };
    }
    return null;
  }

  async threatQuestion() {
    for (const p of this.pool()) {
      const chess = new Chess(p.fen);
      const color = chess.turn();
      applyUci(chess, p.moves[0]);
      const after = chess.fen();
      const guards = chess.attackers(p.moves[1].slice(2, 4), color).length;
      const m = applyUci(chess, p.moves[1]);
      if (!m.captured || POINTS[m.captured] < 3 || (guards && POINTS[m.piece] >= POINTS[m.captured])) continue;
      return {
        id: p.id, fen: p.fen, last: p.moves[0], color, right: m.to, line: p.moves.slice(1, 2), from: after,
        why: `Their ${pieceName(m.piece)} on ${m.from} can take your ${pieceName(m.captured)} on ${m.to}${guards ? ', which is worth more' : ', and nothing protects it'}.`,
        title: 'What are they about to take?', sub: 'It’s their move. Tap your piece that’s in danger.',
      };
    }
    return null;
  }

  async tradeQuestion() {
    const want = shuffled(['ahead', 'even', 'behind'])[0];
    let spare = null;
    for (const p of this.pool().slice(0, 150)) {
      const chess = new Chess(p.fen);
      const color = chess.turn();
      const them = color === 'w' ? 'b' : 'w';
      const captures = chess.moves({ verbose: true }).filter((m) => m.captured && !m.promotion && !m.san.includes('#')
        && chess.attackers(m.to, them).length && POINTS[m.captured] + POINTS[m.piece] > 2);
      for (const m of captures) {
        const value = tradeValue(chess, m);
        const right = value > 0 ? 'ahead' : value < 0 ? 'behind' : 'even';
        const line = tradeLine(chess, m);
        if (line.length < 2) continue;
        const q = {
          id: p.id, fen: p.fen, color, arrow: uci(m), right, line,
          why: `${tradeText(p.fen, line)} ${value ? `You end up ${Math.abs(value)} point${Math.abs(value) === 1 ? '' : 's'} ${right}.` : 'That’s an even trade.'}`,
          title: `Take on ${m.to}?`, sub: `You take with the ${pieceName(m.piece)}, and they can take back. Count only the trades on ${m.to}: where do you end up?`,
        };
        if (right === want) return q;
        spare ||= q;
      }
    }
    return spare;
  }

  // ----- Answers -----

  onTap(sq) {
    if (this.kind !== 'threat' || !this.q || this.q.given) return;
    const p = this.chess.get(sq);
    if (p?.color === this.q.color) this.answer(sq);
  }

  async answer(v) {
    const { q, gen } = this;
    if (!q || q.given) return;
    q.given = v;
    const ok = v === q.right;
    const { board } = this.ctx;
    for (const btn of $('drill-answers').children) {
      btn.disabled = true;
      if (btn.dataset.v === q.right) { btn.classList.add('right'); btn.textContent = `✓ ${btn.textContent}`; }
      else if (btn.dataset.v === v) { btn.classList.add('wrong'); btn.textContent = `✕ ${btn.textContent}`; }
    }
    if (this.kind === 'threat') {
      board.setTapMode(false);
      board.setMarks({ right: [q.right], wrong: ok ? [] : [v] });
    }
    this.ctx.playEvent(ok ? 'solved' : 'wrong');
    this.ctx.setStatus(ok ? 'Right!' : 'Not quite', ok ? '' : `The answer was ${this.kind === 'threat' ? q.right : ANSWERS[this.kind].find(([id]) => id === q.right)[1].toLowerCase()}.`, ok ? 'good' : 'bad');
    $('drill-why').hidden = false;
    $('drill-why-text').textContent = q.why;
    $('drill-tip').textContent = skill(this.kind).tip;
    $('drill-next').textContent = 'Next';
    $('drill-next').classList.add('primary');
    this.ctx.answered(this.kind, ok);
    // Show what happens on the board.
    await wait(this.kind === 'threat' ? 1100 : 700);
    board.setMarks({ right: [], wrong: [] });
    for (const u of q.line) {
      if (gen !== this.gen) return;
      const m = applyUci(this.chess, u);
      if (!m) return;
      board.setAutoShapes([]);
      this.ctx.playSound(m);
      drawPosition(board, this.chess, m, { right: [], wrong: [] });
      await wait(900);
    }
  }
}

const cheapest = (chess, square) => chess.moves({ verbose: true }).filter((m) => m.to === square && m.captured)
  .sort((a, b) => (a.piece === 'k' ? 100 : POINTS[a.piece]) - (b.piece === 'k' ? 100 : POINTS[b.piece]))[0];

/** The captures on one square, starting with `move`, for as long as taking pays. */
function tradeLine(chess, move) {
  const c = new Chess(chess.fen());
  c.move(move.san);
  const line = [uci(move)];
  for (let m = cheapest(c, move.to); m && tradeValue(c, m) >= 0; m = cheapest(c, move.to)) {
    c.move(m.san);
    line.push(uci(m));
  }
  return line;
}

function tradeText(fen, line) {
  const { moves } = playLine(fen, line);
  return moves.map((m, i) => `${i % 2 ? 'They take' : 'You take'} ${m.captured === 'q' ? 'the' : 'a'} ${pieceName(m.captured)} (${POINTS[m.captured]})`).join('. ') + '.';
}
