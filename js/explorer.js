// Working through a position once its question is over: go back to the start,
// step through the answer, move the pieces for both sides, or let the engine
// show the best move. Nothing here counts toward ratings or stars.

import { Chess } from './vendor/chess.js';
import { EngineClient } from './engine-client.js';
import { applyUci, drawPosition, lastMove, showBoard, tryMove, uci, wait } from './chess-util.js';

const $ = (id) => document.getElementById(id);
const LOOK = { depth: 5, timeMs: 1000, count: 1 };

export class Explorer {
  /** ctx: board, playSound(move). */
  constructor(ctx) {
    this.ctx = ctx;
    this.on = false;
    this.run = 0;  // goes up with everything the person does, so playback and engine answers know to stop
    $('explore-start').addEventListener('click', () => this.touch(() => this.reset()));
    $('explore-prev').addEventListener('click', () => this.touch(() => this.go(this.ply - 1)));
    $('explore-next').addEventListener('click', () => this.touch(() => this.go(this.ply + 1)));
    $('explore-best').addEventListener('click', () => this.touch(() => this.playBest()));
  }

  /** The engine, shared with the drills. */
  get engine() {
    return (this._engine ||= new EngineClient());
  }

  /**
   * Starts exploring.
   *   line   the moves (UCI) from fen: what led to the question, then the answer
   *   base   how many of them come before the question
   *   at     how many of them are on the board now
   *   color  the player's side
   *   arrow  a move to point out at the start
   *   onUse  called when the person starts using it
   */
  open({ fen, line, base = 0, at = base, color, arrow = null, onUse = null }) {
    this.run++;
    this.q = { fen, line, base, color, arrow };
    this.onUse = onUse;
    this.line = [...line];
    this.ply = at;
    this.build();
    this.on = true;
    $('explore').hidden = false;
    this.ctx.board.setInteractive(true);
    this.update();
  }

  close() {
    this.run++;
    if (!this.on) return;
    this.on = false;
    $('explore').hidden = true;
    this.ctx.board.cancelPromotion();
    this.ctx.board.setAutoShapes([]);
    this.ctx.board.setInteractive(false);
  }

  /** Plays the answer on the board, unless the person takes over. */
  async playLine(pause) {
    const run = ++this.run;
    const { board } = this.ctx;
    board.setInteractive(false);
    await wait(pause);
    while (run === this.run && this.ply < this.line.length) {
      this.go(this.ply + 1);
      await wait(900 + board.showLeft());
    }
    if (run === this.run) board.setInteractive(true);
  }

  /** Something the person did: it stops whatever was playing. */
  touch(action) {
    if (!this.on) return;
    this.run++;
    this.onUse?.();
    this.ctx.board.cancelPromotion();
    this.ctx.board.setInteractive(true);
    showBoard();
    action();
  }

  build() {
    this.chess = new Chess(this.q.fen);
    for (const u of this.line.slice(0, this.ply)) applyUci(this.chess, u);
  }

  /** Back to the question's position, with the answer ahead again. */
  reset() {
    this.line = [...this.q.line];
    this.ply = this.q.base;
    this.build();
    this.ctx.board.clearUserShapes();
    this.draw();
  }

  go(ply) {
    if (ply < this.q.base || ply > this.line.length) return;
    if (ply === this.ply + 1) {
      const m = applyUci(this.chess, this.line[this.ply]);
      if (!m) return;
      this.ctx.playSound(m);
    } else {
      this.chess.undo();
    }
    this.ply = ply;
    this.draw();
  }

  draw() {
    const { board } = this.ctx;
    const { arrow, base } = this.q;
    board.setAutoShapes(arrow && this.ply === base ? [{ from: arrow.slice(0, 2), to: arrow.slice(2, 4), color: 'blue' }] : []);
    drawPosition(board, this.chess, lastMove(this.chess), { right: [], wrong: [] });
    this.update();
  }

  update(note = '') {
    const { chess } = this;
    const m = lastMove(chess);
    const mine = chess.turn() === this.q.color;
    const turn = mine ? 'Your move.' : 'Their move.';
    let text = `${turn} Move any piece to try an idea.`;
    if (this.ply > this.q.base) {
      const end = chess.isCheckmate() ? 'Checkmate.' : chess.isStalemate() ? 'Stalemate, a draw.' : chess.isDraw() ? 'A draw.' : `${chess.inCheck() ? 'Check. ' : ''}${turn}`;
      text = `${m.color === this.q.color ? 'You' : 'They'} played ${m.san}. ${end}`;
    }
    $('explore-text').textContent = note || text;
    $('explore-start').disabled = this.ply === this.q.base && this.line.join() === this.q.line.join();
    $('explore-prev').disabled = this.ply <= this.q.base;
    $('explore-next').disabled = this.ply >= this.line.length;
    $('explore-best').disabled = chess.isGameOver();
  }

  // ----- Moves -----

  legalMoves() {
    return this.chess.moves({ verbose: true });
  }

  destsFor(sq) {
    return this.chess.moves({ square: sq, verbose: true }).map((m) => m.to);
  }

  async onMove(from, to) {
    const run = ++this.run;
    this.onUse?.();
    const piece = this.chess.get(from);
    let promotion;
    if (piece?.type === 'p' && (to[1] === '8' || to[1] === '1')) {
      promotion = await this.ctx.board.askPromotion(piece.color);
      if (run !== this.run) return;
      if (!promotion) return this.draw();
    }
    const m = tryMove(new Chess(this.chess.fen()), { from, to, promotion });
    if (m) this.play(uci(m));
    else this.draw();
  }

  /** Plays a move here. One that differs from the line ahead replaces it. */
  play(u) {
    if (this.line[this.ply] !== u) this.line = [...this.line.slice(0, this.ply), u];
    this.go(this.ply + 1);
  }

  async playBest() {
    const run = this.run;
    this.update('Looking for the best move…');
    $('explore-best').disabled = true;
    let best = null;
    try {
      [best] = await this.engine.request('ideas', { startFen: this.chess.fen(), moves: [], ...LOOK });
    } catch (err) {
      console.warn(err);
    }
    if (run !== this.run) return;
    if (best) this.play(best.move);
    else this.update('Couldn’t find a move here.');
  }

  onKey(e) {
    if (e.shiftKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    this.touch(() => this.go(this.ply + (e.key === 'ArrowLeft' ? -1 : 1)));
  }
}
