// "Play the coach": a full game against the built-in engine at a chosen level,
// with tips after each of your moves, hints and take-backs.

import { Chess } from './vendor/chess.js';
import { LEVELS, MATE } from './engine.js';
import { drawPosition, tryMove, applyUci, uci, lastMove, colorName, wait } from './chess-util.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

// ---------- Engine in a worker (falls back to the main thread) ----------

class EngineClient {
  constructor() {
    this.pending = new Map();
    this.nextId = 1;
    this.queue = Promise.resolve();
    try {
      this.worker = new Worker(new URL('./engine-worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e) => {
        const p = this.pending.get(e.data.id);
        if (!p) return;
        this.pending.delete(e.data.id);
        e.data.error ? p.reject(new Error(e.data.error)) : p.resolve(e.data.result);
      };
      this.worker.onerror = () => this.useInline();
    } catch {
      this.useInline();
    }
  }

  useInline() {
    if (this.inline) return;
    this.worker?.terminate();
    this.worker = null;
    this.inline = import('./engine.js');
    // Anything that was waiting on the worker is re-run here.
    for (const [, p] of this.pending) this.runInline(p);
    this.pending.clear();
  }

  runInline(p) {
    this.inline.then((eng) => {
      setTimeout(() => {
        try {
          p.resolve(p.type === 'play' ? eng.chooseMove(p.args) : eng.analyze(p.args));
        } catch (err) {
          p.reject(err);
        }
      }, 0);
    });
  }

  request(type, args) {
    return new Promise((resolve, reject) => {
      const p = { type, args, resolve, reject };
      if (!this.worker) return this.runInline(p);
      const id = this.nextId++;
      this.pending.set(id, p);
      this.worker.postMessage({ id, type, args });
    });
  }
}

// ---------- Coach mode ----------

export class CoachMode {
  constructor(ctx) {
    this.ctx = ctx;
    this.engine = null;
    this.chess = new Chess();
    this.gen = 0;          // bumps on every take-back / new game so stale engine replies are dropped
    this.thinking = false;
    this.pre = null;       // promise of the analysis of the position before the player's move
    this.lastTip = null;
    this.hintShown = false;
    this.bind();
  }

  get s() {
    const st = this.ctx.state;
    st.coach ||= { level: 2, color: 'w', tips: true, game: null, record: {} };
    return st.coach;
  }

  // ----- Mode hooks -----

  enter() {
    this.engine ||= new EngineClient();
    $('coach-panel').hidden = false;
    const g = this.s.game;
    if (g) {
      this.chess = new Chess(g.startFen);
      for (const m of g.moves) applyUci(this.chess, m);
    } else {
      this.chess = new Chess();
    }
    this.renderSetup();
    this.showGame();
    this.redraw();
    if (g && !g.result) this.resume();
    else this.update();
  }

  leave() {
    $('coach-panel').hidden = true;
    this.gen++;
    this.thinking = false;
  }

  playing() {
    const g = this.s.game;
    return Boolean(g && !g.result);
  }

  myTurn() {
    return this.playing() && !this.thinking && this.chess.turn() === this.s.game.color;
  }

  destsFor(sq) {
    if (!this.myTurn()) return [];
    const p = this.chess.get(sq);
    if (!p || p.color !== this.chess.turn()) return [];
    return this.chess.moves({ square: sq, verbose: true }).map((m) => m.to);
  }

  legalMoves() {
    return this.myTurn() ? this.chess.moves({ verbose: true }) : [];
  }

  // ----- Game flow -----

  newGame() {
    const s = this.s;
    const color = s.color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : s.color;
    s.game = { startFen: START, moves: [], color, level: s.level, result: null };
    this.ctx.save();
    this.gen++;
    this.thinking = false;
    this.chess = new Chess();
    this.lastTip = null;
    this.showGame();
    this.redraw();
    this.resume();
  }

  /** Continue from the current position: the coach moves, or the player is told it's their turn. */
  resume() {
    if (!this.playing()) return this.update();
    if (this.chess.turn() === this.s.game.color) this.startPlayerTurn();
    else this.coachMove();
  }

  startPlayerTurn() {
    this.hintShown = false;
    const g = this.s.game;
    this.pre = this.engine.request('analyze', { startFen: g.startFen, moves: g.moves.slice() }).catch(() => null);
    this.ctx.board.setInteractive(true);
    this.update();
  }

  async onMove(from, to) {
    if (!this.myTurn()) return;
    const piece = this.chess.get(from);
    let promotion;
    if (piece?.type === 'p' && (to[1] === '8' || to[1] === '1')) {
      promotion = await this.ctx.board.askPromotion(piece.color);
      if (!promotion) return this.redraw();
    }
    const m = tryMove(this.chess, { from, to, promotion });
    if (!m) return this.redraw();
    const g = this.s.game;
    g.moves.push(uci(m));
    this.ctx.save();
    this.ctx.playSound(m);
    this.redraw(m);
    this.lastTip = null;
    if (this.checkEnd()) return;

    const gen = this.gen;
    const pre = this.pre;
    this.thinking = true;
    this.ctx.board.setInteractive(false);
    this.update();
    if (this.s.tips) {
      const [before, after] = await Promise.all([
        pre,
        this.engine.request('analyze', { startFen: g.startFen, moves: g.moves.slice() }).catch(() => null),
      ]);
      if (gen !== this.gen) return;
      this.lastTip = this.tipFor(m, before, after);
      this.update();
    }
    this.coachMove();
  }

  async coachMove() {
    const g = this.s.game;
    const gen = this.gen;
    this.thinking = true;
    this.ctx.board.setInteractive(false);
    this.update();
    const started = performance.now();
    let reply;
    try {
      reply = await this.engine.request('play', { startFen: g.startFen, moves: g.moves.slice(), level: g.level });
    } catch (err) {
      console.error(err);
      if (gen !== this.gen) return;
      this.thinking = false;
      this.ctx.setStatus('The coach got stuck', 'Tap Take back or start a new game.', 'bad');
      return;
    }
    // A short pause so the reply doesn't land the instant you let go of your piece.
    const elapsed = performance.now() - started;
    if (elapsed < 450) await wait(450 - elapsed);
    if (gen !== this.gen || !reply?.move) return;
    const m = applyUci(this.chess, reply.move);
    if (!m) return;
    g.moves.push(reply.move);
    this.ctx.save();
    this.ctx.playSound(m);
    this.thinking = false;
    this.redraw(m);
    if (this.checkEnd()) return;
    this.startPlayerTurn();
  }

  /** Turns "how good was that move" into a short coach comment. */
  tipFor(move, before, after) {
    if (!before || !after || !before.best) return null;
    const scoreBefore = before.score;          // player's view, best play
    const scoreAfter = -after.score;           // player's view, after the move played
    const drop = scoreBefore - scoreAfter;
    const san = (u) => {
      const mv = applyUci(new Chess(this.fenBefore()), u);
      return mv ? mv.san : u;
    };
    const replySan = () => {
      if (!after.best) return null;
      const c = new Chess(this.chess.fen());
      const mv = applyUci(c, after.best);
      return mv ? mv.san : null;
    };
    const played = uci(move);
    if (scoreBefore > MATE - 100 && scoreAfter < MATE - 100) {
      return { tone: 'bad', title: 'You missed a checkmate', text: `${san(before.best)} would have won faster. Look for checks first!` };
    }
    // Small differences are mostly noise, especially in the opening.
    const okMargin = this.s.game.moves.length <= 12 ? 70 : 40;
    if (played === before.best || drop <= okMargin) {
      if (move.san.includes('#')) return null;
      const praise = played === before.best ? 'Best move!' : 'Good move.';
      return { tone: 'good', title: praise, text: '' };
    }
    if (drop <= 100) return { tone: 'turn', title: 'Okay move.', text: `${san(before.best)} was a little better.` };
    const threat = replySan();
    if (drop <= 200) {
      return { tone: 'bad', title: 'Inaccuracy', text: `${threat ? `This lets me play ${threat}. ` : ''}Better was ${san(before.best)}.` };
    }
    const lost = drop > 700 ? 'That loses a lot.' : drop > 250 ? 'That loses a piece.' : 'That loses material.';
    return {
      tone: 'bad',
      title: drop > 300 ? 'Blunder!' : 'Mistake',
      text: `${lost} ${threat ? `Watch out for ${threat}. ` : ''}Better was ${san(before.best)}. You can take it back.`,
    };
  }

  fenBefore() {
    const c = new Chess(this.s.game.startFen);
    const moves = this.s.game.moves;
    // The player's move is the last one played when the tip is computed.
    for (const m of moves.slice(0, -1)) applyUci(c, m);
    return c.fen();
  }

  checkEnd() {
    const c = this.chess;
    const g = this.s.game;
    let result = null;
    let reason = '';
    if (c.isCheckmate()) {
      result = c.turn() === g.color ? 'loss' : 'win';
      reason = 'Checkmate';
    } else if (c.isStalemate()) { result = 'draw'; reason = 'Stalemate'; }
    else if (c.isInsufficientMaterial()) { result = 'draw'; reason = 'Not enough pieces to checkmate'; }
    else if (c.isThreefoldRepetition()) { result = 'draw'; reason = 'Same position three times'; }
    else if (c.isDraw()) { result = 'draw'; reason = '50 moves without a capture or pawn move'; }
    if (!result) return false;
    this.endGame(result, reason);
    return true;
  }

  endGame(result, reason) {
    const g = this.s.game;
    g.result = result;
    g.reason = reason;
    const rec = (this.s.record[g.level] ||= { win: 0, loss: 0, draw: 0 });
    rec[result] += 1;
    this.ctx.save();
    this.thinking = false;
    this.gen++;
    this.ctx.board.setInteractive(false);
    this.renderSetup();
    this.showGame();
    this.update();
  }

  resign() {
    if (!this.playing()) return;
    this.endGame('loss', 'You resigned');
  }

  takeBack() {
    const g = this.s.game;
    if (!g || g.moves.length === 0) return;
    const plies = g.moves.length;
    if (g.result) {
      // Reopen a finished game (e.g. after a blunder that got mated).
      const rec = this.s.record[g.level];
      if (rec && rec[g.result] > 0) rec[g.result] -= 1;
      g.result = null;
      g.reason = '';
    }
    // Go back to the player's previous turn: their move, plus the coach's reply if it came.
    const n = Math.min(plies, this.chess.turn() === g.color ? 2 : 1);
    g.moves.splice(plies - n);
    this.gen++;
    this.thinking = false;
    this.chess = new Chess(g.startFen);
    for (const m of g.moves) applyUci(this.chess, m);
    this.ctx.save();
    this.lastTip = null;
    this.redraw(lastMove(this.chess));
    this.renderSetup();
    this.showGame();
    this.resume();
  }

  async showHint() {
    if (!this.myTurn()) return;
    const gen = this.gen;
    this.ctx.setStatus('Thinking about a hint…', '', 'turn');
    const a = await this.pre;
    if (gen !== this.gen || !a?.best) return this.update();
    const from = a.best.slice(0, 2), to = a.best.slice(2, 4);
    this.hintShown = !this.hintShown ? 1 : 2;
    this.ctx.board.setMarks({ hint: this.hintShown === 1 ? [from] : [from, to] });
    this.ctx.setStatus('Hint', this.hintShown === 1 ? 'Try moving this piece. Tap Hint again to see where.' : 'Move it here.', 'turn');
  }

  // ----- Drawing -----

  redraw(move) {
    const g = this.s.game;
    this.ctx.board.setOrientation(g ? g.color : this.s.color === 'b' ? 'b' : 'w');
    drawPosition(this.ctx.board, this.chess, move ?? lastMove(this.chess), { wrong: [], right: [] });
    this.renderMoves();
  }

  renderMoves() {
    const h = this.chess.history();
    let html = '';
    for (let i = 0; i < h.length; i += 2) {
      html += `<span class="num">${i / 2 + 1}.</span><span>${h[i]}</span><span>${h[i + 1] || ''}</span>`;
    }
    const el = $('coach-moves');
    el.innerHTML = html;
    el.scrollTop = el.scrollHeight;
  }

  update() {
    const g = this.s.game;
    const L = LEVELS.find((l) => l.id === (g?.level ?? this.s.level));
    $('coach-take').disabled = !g || g.moves.length === 0 || (g.moves.length === 1 && g.color === 'b' && !g.result);
    $('coach-hint').disabled = !this.myTurn();
    $('coach-resign').disabled = !this.playing();
    if (!g) {
      this.ctx.setStatus('Play the coach', 'Pick a level and a color, then start a game.', '');
      return;
    }
    if (g.result) {
      const title = g.result === 'win' ? 'You won!' : g.result === 'loss' ? 'The coach won' : 'Draw';
      const rec = this.s.record[g.level] || { win: 0, loss: 0, draw: 0 };
      this.ctx.setStatus(title, `${g.reason}. Against ${L.name}: ${rec.win} won, ${rec.loss} lost, ${rec.draw} drawn.`, g.result === 'win' ? 'good' : g.result === 'loss' ? 'bad' : '');
      return;
    }
    const tip = this.lastTip;
    if (this.thinking) {
      if (tip) this.ctx.setStatus(tip.title, tip.text || 'The coach is thinking…', tip.tone);
      else this.ctx.setStatus('The coach is thinking…', `${L.name} plays ${colorName(g.color === 'w' ? 'b' : 'w')}`, '');
      return;
    }
    const check = this.chess.inCheck() ? 'You are in check! ' : '';
    if (tip && tip.tone === 'bad') {
      this.ctx.setStatus(tip.title, `${check}${tip.text}`, 'bad');
    } else if (tip) {
      this.ctx.setStatus('Your move', `${tip.title}${tip.text ? ' ' + tip.text : ''} ${check}`.trim(), 'turn');
    } else {
      this.ctx.setStatus('Your move', `${check}You play ${colorName(g.color)}.`, 'turn');
    }
  }

  showGame() {
    const g = this.s.game;
    const inGame = Boolean(g && !g.result);
    $('coach-setup').hidden = inGame;
    $('coach-game').hidden = !g;
    $('coach-new').hidden = inGame;
  }

  renderSetup() {
    const s = this.s;
    $('coach-levels').innerHTML = LEVELS.map((l) => {
      const rec = s.record[l.id];
      const score = rec && rec.win + rec.loss + rec.draw ? `<span class="rec">${rec.win}–${rec.loss}–${rec.draw}</span>` : '';
      return `<button class="level ${l.id === s.level ? 'active' : ''}" data-level="${l.id}">
        <span class="lv-dots">${'●'.repeat(l.id)}${'○'.repeat(LEVELS.length - l.id)}</span>
        <span class="lv-name">${l.name}</span><span class="lv-blurb">${l.blurb}</span>${score}</button>`;
    }).join('');
    for (const btn of document.querySelectorAll('#coach-color button')) {
      btn.classList.toggle('active', btn.dataset.color === s.color);
    }
    $('coach-tips').checked = s.tips;
  }

  bind() {
    $('coach-levels').addEventListener('click', (e) => {
      const btn = e.target.closest('.level');
      if (!btn) return;
      this.s.level = Number(btn.dataset.level);
      this.ctx.save();
      this.renderSetup();
      this.update();
    });
    $('coach-color').addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      this.s.color = btn.dataset.color;
      this.ctx.save();
      this.renderSetup();
      if (!this.s.game) this.redraw();
    });
    $('coach-tips').addEventListener('change', (e) => {
      this.s.tips = e.target.checked;
      this.ctx.save();
    });
    $('coach-start').addEventListener('click', () => this.newGame());
    $('coach-hint').addEventListener('click', () => this.showHint());
    $('coach-take').addEventListener('click', () => this.takeBack());
    $('coach-new').addEventListener('click', () => {
      $('coach-setup').hidden = false;
      $('coach-setup').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    // Two taps to resign, so it can't happen by accident.
    let armTimer = null;
    $('coach-resign').addEventListener('click', (e) => {
      const btn = e.currentTarget;
      if (!btn.classList.contains('armed')) {
        btn.classList.add('armed');
        btn.textContent = 'Tap again';
        armTimer = setTimeout(() => {
          btn.classList.remove('armed');
          btn.textContent = 'Resign';
        }, 3000);
        return;
      }
      clearTimeout(armTimer);
      btn.classList.remove('armed');
      btn.textContent = 'Resign';
      this.resign();
    });
  }
}

const $ = (id) => document.getElementById(id);
