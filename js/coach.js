// "Play the coach": a full game against the built-in engine at a chosen level,
// with tips after each of your moves, hints and take-backs.

import { Chess } from './vendor/chess.js';
import { LEVELS, MATE } from './engine.js';
import { EngineClient } from './engine-client.js';
import { drawGame, tryMove, applyUci, uci, lastMove, colorName, wait, showBoard } from './chess-util.js';
import * as insight from './insight.js';
import { lessonHtml } from './pages.js';
import { BOOK_COST, bookMark, openingHtml, readOpening } from './openings.js';
import { LiveCoach } from './live-coach.js';
import { TIME_CONTROLS, timeControl, describeControl, formatClock, lowTime, coachThinkTime, canWinOnTime } from './clock.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

// ---------- Coach mode ----------

const LIVE = { depth: 5, timeMs: 1200 };
const REVIEW = { depth: 4, timeMs: 500 };
const LIVE_TIMED = { depth: 5, timeMs: 500 };  // quicker, to keep up in fast games

/** The signs chess players write after a move, so ratings don't depend on color. */
const SIGNS = { best: '★', good: '✓', inaccuracy: '?!', mistake: '?', blunder: '??' };

export class CoachMode {
  constructor(ctx) {
    this.ctx = ctx;
    this.engine = null;     // analysis: tips, hints, ideas, reviews
    this.player = null;     // the coach's moves, in their own worker so analysis can't cost it clock time
    this.chess = new Chess();
    this.gen = 0;          // bumps on every take-back / new game so stale engine replies are dropped
    this.thinking = false;
    this.lastTip = null;
    this.hintShown = 0;
    this.cache = new Map(); // analysis promises, keyed by the moves played (+ "pass")
    this.evals = [];        // White's-view score after each ply, where known
    this.viewPly = null;    // browsing an earlier position (null = the live game)
    this.idea = null;       // "the idea" walkthrough that is showing
    this.ideaTimer = null;
    this.reviewing = false;
    this.lastTick = 0;      // when the running clock was last updated
    this.clockTimer = null;
    this.warned = false;    // the low-time sound has played
    this.active = false;    // this mode is the one on screen
    this.bind();
    this.live = new LiveCoach(this);  // speaks up during the game
  }

  get s() {
    const st = this.ctx.state;
    st.coach ||= { level: 2, color: 'w', tips: true, evalBar: true, game: null, record: {} };
    const c = st.coach;
    if (!c.v2) {
      // Levels were re-numbered when ratings were added; old records don't match any more.
      c.record = {};
      if (!c.game || c.game.result) c.level = 2;
      c.v2 = true;
    }
    c.evalBar ??= true;
    c.time ??= 'none';
    c.live ??= true;        // the live coach talks you through the game
    c.liveVoice ??= true;   // and reads what it says aloud
    return c;
  }

  get g() {
    return this.s.game;
  }

  level(id) {
    return LEVELS.find((l) => l.id === id) || LEVELS[1];
  }

  levelLabel(id) {
    const L = this.level(id);
    return `${L.name} (~${L.rating})`;
  }

  names() {
    const me = this.g?.color || 'w';
    return { [me]: 'You', [me === 'w' ? 'b' : 'w']: 'The coach' };
  }

  // ----- Mode hooks -----

  enter() {
    this.engine ||= new EngineClient();
    this.player ||= new EngineClient();
    this.active = true;
    $('coach-panel').hidden = false;
    document.body.classList.add('coach-board');
    this.chess = this.chessAt(this.g ? this.g.moves.length : 0);
    this.evals = this.g?.review?.evals?.slice() || [];
    this.viewPly = null;
    this.idea = null;
    // A timed game always waits for you to come back to it.
    if (this.clockStarted()) this.g.paused = true;
    this.warned = Boolean(this.g?.left && this.g.left[this.g.color] <= lowTime(this.g.tc));
    this.lastTick = performance.now();
    this.clockTimer = setInterval(() => this.tick(), 100);
    this.renderSetup();
    this.showGame();
    this.redraw();
    if (this.g && !this.g.result) this.resume();
    else this.update();
  }

  leave() {
    this.active = false;
    this.live.clear();
    this.live.stopMic();
    this.pause();
    this.ctx.heads.show(null);
    clearInterval(this.clockTimer);
    document.body.classList.remove('coach-clock');
    $('clocks').hidden = true;
    $('coach-panel').hidden = true;
    document.body.classList.remove('coach-board');
    $('evalbar').hidden = true;
    this.closeIdea(false);
    this.viewPly = null;
    this.gen++;
    this.thinking = false;
    this.reviewing = false;
  }

  playing() {
    return Boolean(this.g && !this.g.result);
  }

  /** Is a game with a clock going on? Then nothing else should use the processor. */
  timed() {
    return this.clockRunning();
  }

  myTurn() {
    return this.playing() && !this.g.paused && !this.thinking && !this.idea && this.viewPly === null
      && this.chess.turn() === this.g.color;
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

  /** The statue heads beside the board. */
  showHeads() {
    const g = this.g;
    const color = g?.color || (this.s.color === 'b' ? 'b' : 'w');
    const other = color === 'w' ? 'b' : 'w';
    this.ctx.heads.show({
      id: g?.id || 'new', color, chess: this.chess, moves: g?.moves || [], undos: g?.takebacks || 0, vs: 'Coach',
      turn: this.playing() && !g.paused ? this.chess.turn() : null,
      result: g?.result ? { win: color, loss: other, draw: 'draw' }[g.result] : null,
    });
  }

  // ----- Positions and analysis -----

  chessAt(ply) {
    const c = new Chess(this.g?.startFen || START);
    if (this.g) for (const m of this.g.moves.slice(0, ply)) applyUci(c, m);
    return c;
  }

  turnAt(ply) {
    const startTurn = (this.g?.startFen || START).split(' ')[1];
    return ply % 2 === 0 ? startTurn : startTurn === 'w' ? 'b' : 'w';
  }

  /** Engine analysis of the position after `ply` moves (cached). */
  analyzeAt(ply, { pass = false, ...opts } = {}) {
    const moves = this.g.moves.slice(0, ply);
    const key = moves.join(' ') + (pass ? ' pass' : '');
    if (!this.cache.has(key)) {
      const p = this.engine.request('analyze', { startFen: this.g.startFen, moves, pass, ...(this.g.tc ? LIVE_TIMED : LIVE), ...opts })
        .catch(() => null);
      this.cache.set(key, p);
      if (!pass) {
        const g = this.g;
        p.then((r) => {
          if (!r || this.g !== g || g.moves.slice(0, ply).join(' ') !== moves.join(' ')) return;
          this.evals[ply] = insight.whiteScore(r.score, this.turnAt(ply));
          if (this.shownPly() === ply) this.renderExtras();
        });
      }
    }
    return this.cache.get(key);
  }

  shownPly() {
    return this.viewPly ?? (this.g ? this.g.moves.length : 0);
  }

  // ----- Clocks (timed games only: g.tc is the time control, g.left the ms left) -----

  /** Clocks start once both sides have made their first move. */
  clockStarted() {
    return Boolean(this.playing() && this.g.tc && this.g.moves.length >= 2);
  }

  /** The clock stands still while paused, and while "the idea" is being explained. */
  clockRunning() {
    return this.clockStarted() && !this.g.paused && !this.idea;
  }

  /** Takes the time since the last tick off the clock of the side to move. */
  tick() {
    const now = performance.now();
    const spent = now - this.lastTick;
    this.lastTick = now;
    if (!this.clockRunning()) return;
    const g = this.g;
    const side = this.chess.turn();
    g.left[side] = Math.max(0, g.left[side] - spent);
    if (g.left[side] === 0) {
      this.runOutOfTime(side);
    } else if (side === g.color && !this.warned && g.left[side] <= lowTime(g.tc)) {
      this.warned = true;
      this.ctx.playEvent('lowtime');
    }
    this.renderClocks();
  }

  runOutOfTime(side) {
    const mine = side === this.g.color;
    this.ctx.board.closePromotion?.(null);
    const who = mine ? 'You ran out of time' : 'The coach ran out of time';
    if (!canWinOnTime(this.chess, side === 'w' ? 'b' : 'w')) {
      this.endGame('draw', `${who}, but ${mine ? 'the coach doesn’t' : 'you don’t'} have enough pieces to checkmate`);
    } else {
      this.endGame(mine ? 'loss' : 'win', who);
    }
  }

  /** After `color` has moved: add their increment, and note both clocks for take-backs. */
  punchClock(color, wasRunning) {
    const g = this.g;
    if (!g.tc) return;
    if (wasRunning) g.left[color] += g.tc.inc * 1000;
    g.clocks[g.moves.length] = { ...g.left };
    this.lastTick = performance.now();
    this.renderClocks();
  }

  pause() {
    if (!this.clockStarted() || this.g.paused) return;
    this.tick();
    if (!this.playing()) return;  // time ran out just now
    this.g.paused = true;
    this.gen++;                   // drops the coach's move if it is thinking; it starts over on resume
    this.thinking = false;
    this.ctx.board.closePromotion?.(null);
    this.ctx.board.setInteractive(false);
    this.ctx.save();
    this.update();
    this.renderClocks();
  }

  unpause() {
    if (!this.playing() || !this.g.paused) return;
    this.g.paused = false;
    this.closeIdea(false);
    this.viewPly = null;
    this.lastTick = performance.now();
    this.redraw();
    this.renderClocks();
    this.resume();
  }

  renderClocks() {
    const g = this.g;
    const timed = Boolean(g?.tc);
    $('clocks').hidden = !timed;
    if (document.body.classList.contains('coach-clock') !== timed) {
      document.body.classList.toggle('coach-clock', timed);
    }
    if (!timed) return;
    const turn = this.playing() ? this.chess.turn() : null;
    for (const [id, color] of [['clock-me', g.color], ['clock-coach', g.color === 'w' ? 'b' : 'w']]) {
      const el = $(id);
      const text = formatClock(g.left[color]);
      const time = el.querySelector('.time');
      if (time.textContent !== text) time.textContent = text;
      el.classList.toggle('active', color === turn);
      el.classList.toggle('low', g.left[color] <= lowTime(g.tc));
    }
    const btn = $('clock-pause');
    btn.disabled = !this.clockStarted();
    const label = g.paused ? 'Resume' : 'Pause';
    if (btn.textContent !== label) btn.textContent = label;
    btn.classList.toggle('primary', Boolean(g.paused));
  }

  // ----- Game flow -----

  /**
   * Starts a game. book: the id of an opening to practice (js/opening-lessons.js): the player gets `side`,
   * and the coach plays that opening's moves for as long as the game stays in its lines.
   */
  newGame({ book = null, side = null } = {}) {
    const s = this.s;
    const color = side || (s.color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : s.color);
    s.game = { id: crypto.randomUUID(), startFen: START, moves: [], color, level: s.level, result: null };
    // The coach is steered, so the game isn't rated.
    if (book) Object.assign(s.game, { book, helped: true });
    const tc = timeControl(s.time);
    if (tc.base) {
      s.game.tc = tc;
      s.game.left = { w: tc.base * 60000, b: tc.base * 60000 };
      s.game.clocks = [{ ...s.game.left }];
    }
    this.warned = false;
    this.ctx.save();
    this.gen++;
    this.thinking = false;
    this.cache.clear();
    this.evals = [];
    this.viewPly = null;
    this.closeIdea(false);
    this.chess = new Chess();
    this.lastTip = null;
    this.showGame();
    this.redraw();
    scrollTo(0, 0);
    this.live.started();
    this.resume();
  }

  /** Continue from the current position: the coach moves, or the player is told it's their turn. */
  resume() {
    if (!this.playing() || this.g.paused) return this.update();
    if (this.chess.turn() === this.g.color) this.startPlayerTurn();
    else this.coachMove();
  }

  startPlayerTurn() {
    this.hintShown = 0;
    this.thinking = false;
    this.analyzeAt(this.g.moves.length);
    this.ctx.board.setInteractive(this.myTurn());
    this.update();
  }

  async onMove(from, to) {
    if (!this.myTurn()) return;
    const piece = this.chess.get(from);
    let promotion;
    if (piece?.type === 'p' && (to[1] === '8' || to[1] === '1')) {
      promotion = await this.ctx.board.askPromotion(piece.color);
      if (!promotion || !this.myTurn()) return this.redraw();
    }
    this.tick();
    if (!this.myTurn()) return this.redraw();  // time ran out just now
    const wasRunning = this.clockRunning();
    const m = tryMove(this.chess, { from, to, promotion });
    if (!m) return this.redraw();
    const g = this.g;
    const ply = g.moves.length;
    g.moves.push(uci(m));
    this.punchClock(g.color, wasRunning);
    delete g.review;
    this.ctx.save();
    this.ctx.playSound(m);
    this.redraw(m);
    this.lastTip = null;
    if (this.checkEnd()) return;

    if (g.tc) {
      // The coach's clock is running, so it doesn't wait for the tip.
      if (this.s.tips || this.s.live) this.showTipWhenReady(m, ply);
      this.coachMove();
      return;
    }
    const gen = this.gen;
    this.thinking = true;
    this.ctx.board.setInteractive(false);
    this.update();
    if (this.s.tips || this.s.evalBar || this.s.live) {
      const [before, after] = await Promise.all([this.analyzeAt(ply), this.analyzeAt(ply + 1)]);
      if (gen !== this.gen) return;
      if (this.s.tips) this.lastTip = this.tipFor(m, ply, before, after);
      this.live.afterPlayer(m, ply, before, after);
      this.update();
    }
    this.coachMove();
  }

  async showTipWhenReady(m, ply) {
    const g = this.g;
    const key = g.moves.join(' ');
    const [before, after] = await Promise.all([this.analyzeAt(ply), this.analyzeAt(ply + 1)]);
    // Too late if the game has moved on past the coach's reply.
    const now = g.moves.slice(0, ply + 1).join(' ');
    if (this.g !== g || !this.playing() || now !== key || g.moves.length > ply + 2) return;
    if (this.s.tips) this.lastTip = this.tipFor(m, ply, before, after);
    if (g.moves.length === ply + 1) this.live.afterPlayer(m, ply, before, after);
    this.update();
  }

  async coachMove() {
    const g = this.g;
    const gen = this.gen;
    const think = g.tc ? coachThinkTime(g.left[this.chess.turn()], g.tc, g.moves.length) : 450;
    this.thinking = true;
    this.ctx.board.setInteractive(false);
    this.update();
    const started = performance.now();
    let reply;
    try {
      const fromBook = g.book && this.ctx.bookReply(g.book, g.moves);
      reply = fromBook ? { move: fromBook } : await this.player.request('play', {
        startFen: g.startFen, moves: g.moves.slice(), level: g.level, timeMs: g.tc ? think : undefined,
      });
    } catch (err) {
      console.error(err);
      if (gen !== this.gen) return;
      this.thinking = false;
      this.ctx.setStatus('The coach got stuck', 'Tap Take back or start a new game.', 'bad');
      return;
    }
    // A short pause so the reply doesn't land the instant you let go of your piece.
    const elapsed = performance.now() - started;
    if (elapsed < think) await wait(think - elapsed);
    // Your capture may still be on its way down.
    const show = this.ctx.board.showLeft();
    if (show) await wait(show + 400);
    if (gen !== this.gen || !reply?.move) return;
    this.tick();
    if (gen !== this.gen) return;  // its time ran out just now
    const wasRunning = this.clockRunning();
    const m = applyUci(this.chess, reply.move);
    if (!m) return;
    g.moves.push(reply.move);
    this.punchClock(m.color, wasRunning);
    this.ctx.save();
    this.ctx.playSound(m);
    this.thinking = false;
    if (this.viewPly === null && !this.idea) this.redraw(m);
    else this.renderMoves();
    if (this.checkEnd()) return;
    this.startPlayerTurn();
    this.live.afterCoach(m, g.moves.length - 1);
  }

  san(ply, u) {
    const mv = applyUci(this.chessAt(ply), u);
    return mv ? mv.san : u;
  }

  /** Is move number `i` (0-based) of the game a known opening move? */
  isBook(i) {
    return Boolean(readOpening(this.g.moves, this.g.startFen)?.[i]?.book);
  }

  openingsLoaded() {
    this.renderMoves();
    this.update();
  }

  /** Turns "how good was that move" into a short coach comment. */
  tipFor(move, ply, before, after) {
    if (!before || !after || !before.best) return null;
    const scoreBefore = before.score;          // player's view, best play
    const scoreAfter = -after.score;           // player's view, after the move played
    const drop = scoreBefore - scoreAfter;
    const played = uci(move);
    const better = this.san(ply, before.best);
    const idea = ' Tap “The idea” to see why.';
    if (scoreBefore > MATE - 100 && scoreAfter < MATE - 100) {
      return { tone: 'bad', title: 'You missed a checkmate', text: `${better} would have won faster. Look for checks first!` };
    }
    // Small differences are mostly noise, especially in the opening.
    const okMargin = this.isBook(ply) ? BOOK_COST : ply < 12 ? 70 : 40;
    if (played === before.best || drop <= okMargin) {
      if (move.san.includes('#')) return null;
      return { tone: 'good', title: played === before.best ? 'Best move!' : 'Good move.', text: '' };
    }
    if (drop <= 100) return { tone: 'turn', title: 'Okay move.', text: `${better} was a little better.` };
    const threat = after.best ? this.san(ply + 1, after.best) : null;
    if (drop <= 200) {
      return { tone: 'bad', title: insight.ratingWords('inaccuracy'), text: `${threat ? `This lets me play ${threat}. ` : ''}Better was ${better}.${idea}` };
    }
    const lost = drop > 700 ? 'That loses a lot.' : drop > 250 ? 'That loses a piece.' : 'That loses material.';
    return {
      tone: 'bad',
      title: insight.ratingWords(drop > 300 ? 'blunder' : 'mistake'),
      text: `${lost} ${threat ? `Watch out for ${threat}. ` : ''}Better was ${better}. You can take it back.${idea}`,
    };
  }

  checkEnd() {
    const c = this.chess;
    const g = this.g;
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
    const g = this.g;
    g.result = result;
    g.reason = reason;
    const rec = (this.s.record[g.level] ||= { win: 0, loss: 0, draw: 0 });
    rec[result] += 1;
    this.ctx.save();
    this.rateGame(g);
    g.id ||= crypto.randomUUID();
    this.ctx.gameOver({ id: g.id, startFen: g.startFen, moves: g.moves.slice(), color: g.color, vs: 'the coach', result,
      coach: { rating: this.level(g.level).rating, mine: this.ctx.ratings.get(this.ratingKind(g.tc)), fair: !g.helped && !g.takebacks } });
    this.thinking = false;
    this.gen++;
    this.ctx.board.setInteractive(false);
    this.live.over(result);
    this.ctx.playEvent(result, reason === 'Checkmate' ? 1500 : /resigned|ran out of time/.test(reason) ? 0 : 600);
    this.renderSetup();
    this.showGame();
    this.update();
  }

  /** The rating a timed game counts toward ('blitz'), or null for a game without a clock. */
  ratingKind(tc) {
    return tc?.base ? tc.name.toLowerCase() : null;
  }

  /** Moves the player's rating after a timed game they played without help. */
  async rateGame(g) {
    const kind = this.ratingKind(g.tc);
    const was = this.ctx.ratings.get(kind);
    if (!kind || was === null || g.helped || g.takebacks || g.moves.length < 2) return;
    const done = await this.ctx.ratings.coachGame({ kind, coachRating: this.level(g.level).rating, color: g.color, moves: g.moves.slice(),
      end: /resigned/.test(g.reason) ? 'resign' : /ran out of time/.test(g.reason) ? 'time' : 'board' });
    if (done?.rejected) return;
    g.rated = done
      ? `${g.tc.name} rating ${done.rating} (${done.change > 0 ? '+' : done.change < 0 ? '−' : ''}${Math.abs(done.change)}).`
      : `Your ${kind} rating will update when you’re back online.`;
    this.ctx.save();
    if (this.g === g && $('coach-panel').hidden === false) { this.renderSetup(); this.update(); }
  }

  resign() {
    if (!this.playing()) return;
    this.endGame('loss', 'You resigned');
  }

  takeBack() {
    const g = this.g;
    if (!g || g.moves.length === 0) return;
    this.closeIdea(false);
    this.viewPly = null;
    const plies = g.moves.length;
    if (g.result) {
      // Reopen a finished game (e.g. after a blunder that got mated).
      const rec = this.s.record[g.level];
      if (rec && rec[g.result] > 0) rec[g.result] -= 1;
      g.result = null;
      g.reason = '';
      delete g.rated;
      this.ctx.gameReopened(g.id);
    }
    // Go back to the player's previous turn: their move, plus the coach's reply if it came.
    const n = Math.min(plies, this.chess.turn() === g.color ? 2 : 1);
    g.moves.splice(plies - n);
    if (g.tc) {
      // Both clocks go back to what they showed at that point.
      g.clocks.length = g.moves.length + 1;
      g.left = { ...g.clocks[g.moves.length] };
      g.paused = false;
      this.warned = g.left[g.color] <= lowTime(g.tc);
      this.lastTick = performance.now();
    }
    g.takebacks = (g.takebacks || 0) + 1;
    const recT = (this.s.record[g.level] ||= { win: 0, loss: 0, draw: 0 });
    recT.takebacks = (recT.takebacks || 0) + 1;
    delete g.review;
    this.evals.length = g.moves.length + 1;
    this.gen++;
    this.thinking = false;
    this.chess = this.chessAt(g.moves.length);
    this.ctx.save();
    this.lastTip = null;
    this.live.clear();
    this.redraw();
    this.renderSetup();
    this.showGame();
    this.resume();
  }

  async showHint() {
    if (!this.myTurn()) return;
    const gen = this.gen;
    this.ctx.setStatus('Thinking about a hint…', '', 'turn');
    const a = await this.analyzeAt(this.g.moves.length);
    if (gen !== this.gen || !a?.best || !this.myTurn()) return this.update();
    const from = a.best.slice(0, 2), to = a.best.slice(2, 4);
    this.hintShown = this.hintShown ? 2 : 1;
    this.g.helped = true;
    this.ctx.board.setMarks({ hint: this.hintShown === 1 ? [from] : [from, to] });
    this.ctx.setStatus('Hint', this.hintShown === 1 ? 'Try moving this piece. Tap Hint again to see where.' : 'Move it here.', 'turn');
  }

  // ----- Browsing earlier positions -----

  showPly(ply) {
    if (!this.g) return;
    this.closeIdea(false);
    const n = this.g.moves.length;
    ply = Math.max(0, Math.min(n, ply));
    this.viewPly = ply === n ? null : ply;
    const c = this.chessAt(ply);
    this.ctx.board.setInteractive(this.myTurn());
    drawGame(this.ctx.board, c, lastMove(c), { wrong: [], right: [] });
    this.ctx.board.setAutoShapes([]);
    this.renderMoves();
    this.renderExtras();
    this.update();
    showBoard();
  }

  backToGame() {
    this.closeIdea(false);
    this.viewPly = null;
    this.redraw();
    this.ctx.board.setInteractive(this.myTurn());
    this.update();
  }

  // ----- "The idea" -----

  /** Explains move number `i` (0-based) of the game. */
  async explain(i) {
    const g = this.g;
    if (!g || i < 0 || i >= g.moves.length) return;
    const gen = this.gen;
    const token = {};
    this.ideaToken = token;
    $('coach-idea').disabled = true;
    $('coach-idea').textContent = 'Thinking…';
    try {
      const names = this.names();
      const mover = this.turnAt(i);
      const moverName = names[mover];
      const you = moverName === 'You';
      const fenBefore = this.chessAt(i).fen();
      const fenAfter = this.chessAt(i + 1).fen();
      const played = g.moves[i];
      const playedSan = this.san(i, played);
      const [a, b] = await Promise.all([this.analyzeAt(i), this.analyzeAt(i + 1)]);
      if (this.ideaToken !== token || gen !== this.gen && this.playing()) return;
      if (!a) throw new Error('no analysis');
      const moverAfter = b ? -b.score : a.score;
      const drop = a.best === played ? 0 : a.score - moverAfter;
      const verdict = this.verdict(i, drop, a.best === played);
      const tabs = [];
      const describe = (fen, line) => insight.describeLine(fen, line, names).text;

      if (drop > 100 && a.best) {
        if (b?.pv?.length) {
          tabs.push({
            label: 'Why it’s bad', fen: fenAfter, line: b.pv.slice(0, 6), color: 'red',
            text: `After ${playedSan}, the best reply is ${this.san(i + 1, b.pv[0])}. ${describe(fenAfter, b.pv.slice(0, 6))}`,
          });
        }
        tabs.push({
          label: `Better: ${this.san(i, a.best)}`, fen: fenBefore, line: a.pv.slice(0, 5), color: 'blue',
          text: `${this.san(i, a.best)} was better. ${describe(fenBefore, a.pv.slice(0, 5))}`,
        });
      } else {
        const [stopped, threat] = await Promise.all([this.analyzeAt(i, { pass: true }), this.analyzeAt(i + 1, { pass: true })]);
        if (this.ideaToken !== token) return;
        // What the other side could have done if this move hadn't been played.
        if (stopped?.pv?.length && stopped.score + a.score >= 150) {
          const first = insight.playLine(stopped.fen, stopped.pv.slice(0, 1)).moves[0]?.san;
          tabs.push({
            label: 'Threat it stopped', fen: stopped.fen, line: stopped.pv.slice(0, 4), color: 'red',
            text: `Without ${playedSan}, ${you ? 'the coach' : 'you'} could play ${first}. ${describe(stopped.fen, stopped.pv.slice(0, 4))}`,
          });
        }
        // What this move would do next if the other side ignored it.
        if (threat?.pv?.length && threat.score - moverAfter >= 150) {
          const first = insight.playLine(threat.fen, threat.pv.slice(0, 1)).moves[0]?.san;
          tabs.push({
            label: 'What it threatens', fen: threat.fen, line: threat.pv.slice(0, 4), color: 'orange',
            text: `${playedSan} threatens ${first}. ${describe(threat.fen, threat.pv.slice(0, 4))}`,
          });
        }
        if (b?.pv?.length) {
          tabs.push({
            label: 'Likely next moves', fen: fenAfter, line: b.pv.slice(0, 5), color: 'blue',
            text: `A likely way the game goes on. ${describe(fenAfter, b.pv.slice(0, 5))}`,
          });
        }
      }
      for (const t of tabs) {
        const { moves } = insight.playLine(t.fen, t.line);
        t.moves = moves;
        t.sans = insight.lineSan(t.fen, moves);
      }
      this.openIdea({
        ply: i,
        title: `${you ? 'Your' : 'The coach’s'} move ${playedSan}: ${insight.ratingWords(verdict.id)}`,
        tone: ['best', 'good', 'book'].includes(verdict.id) ? 'good' : verdict.id === 'inaccuracy' ? 'turn' : 'bad',
        tabs,
        tab: 0,
      });
    } catch (err) {
      console.error(err);
      this.ctx.setStatus('Couldn’t work that out', 'Try again in a moment.', 'bad');
    } finally {
      $('coach-idea').disabled = false;
      $('coach-idea').textContent = '💡 The idea';
    }
  }

  explainShown() {
    const ply = this.shownPly();
    this.explain(ply - 1);
  }

  openIdea(idea) {
    this.closeIdea(false);
    this.idea = idea;
    if (this.playing()) this.g.helped = true;  // it shows good moves, so the game isn't rated
    this.ctx.board.setInteractive(false);
    $('coach-idea-box').hidden = false;
    this.setIdeaTab(idea.tab);
    showBoard();
  }

  setIdeaTab(t) {
    const idea = this.idea;
    if (!idea) return;
    idea.tab = t;
    idea.step = 0;
    this.renderIdea();
    this.autoPlayIdea();
  }

  autoPlayIdea() {
    clearTimeout(this.ideaTimer);
    const tab = this.idea?.tabs[this.idea.tab];
    if (!tab) return;
    this.ideaTimer = setTimeout(() => {
      if (!this.idea || this.idea.step >= tab.moves.length) return;
      this.stepIdea(1);
      this.autoPlayIdea();
    }, (this.idea.step === 0 ? 1200 : 1300) + this.ctx.board.showLeft());
  }

  stepIdea(d) {
    const idea = this.idea;
    const tab = idea?.tabs[idea.tab];
    if (!tab) return;
    idea.step = Math.max(0, Math.min(tab.moves.length, idea.step + d));
    this.renderIdea();
  }

  renderIdea() {
    const idea = this.idea;
    const tab = idea.tabs[idea.tab];
    $('idea-title').textContent = idea.title;
    $('coach-idea-box').className = `idea ${idea.tone}`;
    $('idea-tabs').innerHTML = idea.tabs.map((t, i) => `<button class="${i === idea.tab ? 'active' : ''}" data-i="${i}">${t.label}</button>`).join('');
    $('idea-tabs').hidden = idea.tabs.length < 2;
    $('idea-text').textContent = tab ? tab.text : 'A quiet move: nothing is threatened, and nothing changes much.';
    $('idea-line').innerHTML = tab
      ? tab.sans.map((s, i) => `<span class="${i < idea.step ? 'played' : ''} ${i === idea.step ? 'next' : ''}">${s}</span>`).join(' ')
      : '';
    $('idea-prev').disabled = !tab || idea.step === 0;
    $('idea-next').disabled = !tab || idea.step >= tab.moves.length;
    // Board: the start of the line plus the moves stepped through, with an arrow for the next one.
    const c = new Chess(tab ? tab.fen : this.chessAt(idea.ply + 1).fen());
    let last = null;
    if (tab) for (const m of tab.moves.slice(0, idea.step)) last = c.move(m.san);
    if (!tab) last = lastMove(this.chessAt(idea.ply + 1));
    drawGame(this.ctx.board, c, last, { wrong: [], right: [] });
    const next = tab?.moves[idea.step];
    this.ctx.board.setAutoShapes(next ? [{ from: next.from, to: next.to, color: tab.color }] : []);
    this.renderExtras(c);
  }

  closeIdea(redraw = true) {
    clearTimeout(this.ideaTimer);
    this.ideaToken = null;
    if (!this.idea) return;
    this.idea = null;
    $('coach-idea-box').hidden = true;
    this.ctx.board.setAutoShapes([]);
    if (redraw) this.showPly(this.shownPly());
  }

  // ----- Game review -----

  /** How good move number `i` was. Known opening moves are "book" unless they lose a lot. */
  verdict(i, drop, wasBest) {
    if (drop <= BOOK_COST && this.isBook(i)) return insight.rating('book');
    return insight.classify(drop, wasBest);
  }

  async review() {
    const g = this.g;
    if (!g || this.reviewing || g.moves.length === 0) return;
    // A finished game gets the full review: every move, the big moments and the tactics landed (js/analysis.js).
    if (g.result) return this.ctx.analyze({ ...this.forAnalysis(), me: g.color, ply: 0, review: true });
    this.reviewing = true;
    const gen = this.gen;
    const n = g.moves.length;
    const results = [];
    $('coach-review').disabled = true;
    try {
      for (let ply = 0; ply <= n; ply++) {
        $('coach-review').textContent = `Reviewing… ${Math.round((ply / n) * 100)}%`;
        results[ply] = await this.analyzeAt(ply, REVIEW);
        if (gen !== this.gen || this.g !== g || !this.reviewing) return;
      }
      const labels = [];
      for (let i = 0; i < n; i++) {
        const a = results[i], b = results[i + 1];
        if (!a) { labels.push(null); continue; }
        const after = b ? -b.score : a.score;
        const best = a.best === g.moves[i];
        labels.push(this.verdict(i, best ? 0 : a.score - after, best).id);
      }
      g.review = { labels, evals: results.map((r, ply) => (r ? insight.whiteScore(r.score, this.turnAt(ply)) : null)) };
      this.evals = g.review.evals.slice();
      this.ctx.save();
      this.renderReview();
      this.renderMoves();
      this.renderExtras();
    } finally {
      this.reviewing = false;
      $('coach-review').disabled = false;
      $('coach-review').textContent = 'Review game';
    }
  }

  renderReview() {
    const g = this.g;
    const box = $('coach-review-box');
    if (!g?.review || g.review.labels.length !== g.moves.length) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    const { labels, evals } = g.review;
    const counts = { w: {}, b: {} };
    labels.forEach((l, i) => {
      if (l) counts[this.turnAt(i)][l] = (counts[this.turnAt(i)][l] || 0) + 1;
    });
    const names = this.names();
    const row = (c) => {
      const k = counts[c];
      const bits = ['blunder', 'mistake', 'inaccuracy']
        .filter((id) => k[id]).map((id) => `<span class="tag ${id}">${insight.RATINGS[id].name} ×${k[id]}</span>`);
      const good = (k.best || 0) + (k.good || 0);
      return `<div class="rv-row"><b>${names[c]}</b> ${k.book ? `<span class="tag book">${k.book} book</span> ` : ''}${good || !k.book ? `<span class="tag good">${good} good</span>` : ''} ${bits.join(' ') || '<span class="muted">no mistakes</span>'}</div>`;
    };
    // Eval graph: White's share of the bar after each move.
    const pts = evals.map((e, i) => `${(i / Math.max(1, evals.length - 1)) * 100},${100 - insight.whiteShare(e ?? 0)}`).join(' ');
    const moments = labels
      .map((l, i) => ({ l, i }))
      .filter(({ l, i }) => (l === 'blunder' || l === 'mistake'))
      .slice(0, 12)
      .map(({ l, i }) => {
        const num = Math.floor(i / 2) + 1;
        return `<button class="moment ${l}" data-i="${i}">${num}${this.turnAt(i) === 'w' ? '.' : '…'} ${this.san(i, g.moves[i])} <small>${names[this.turnAt(i)] === 'You' ? 'you' : 'coach'} · ${insight.RATINGS[l].name}</small></button>`;
      }).join('');
    box.innerHTML = `
      <h3>Game review</h3>
      ${row(g.color)}${row(g.color === 'w' ? 'b' : 'w')}
      <svg class="graph" viewBox="0 0 100 100" preserveAspectRatio="none" id="rv-graph">
        <rect x="0" y="0" width="100" height="100" class="graph-bg"/>
        <polygon points="0,100 ${pts} 100,100" class="graph-white"/>
        <line x1="0" y1="50" x2="100" y2="50" class="graph-mid"/>
      </svg>
      ${moments ? `<div class="moments-title">Key moments (tap to see the idea)</div><div class="moments">${moments}</div>` : ''}`;
  }

  // ----- Analysis board -----

  /** The game as the analysis board wants it, or null. Opening one that's still going counts as help. */
  forAnalysis() {
    const g = this.g;
    if (!g || !g.moves.length) return null;
    return { id: (g.id ||= crypto.randomUUID()), title: 'You against the coach', startFen: g.startFen, moves: g.moves.slice(), color: g.color, vs: 'the coach', result: g.result, at: Date.now(),
      onOpen: () => { if (this.playing() && this.g === g) { g.helped = true; this.ctx.save(); } } };
  }

  analyze() {
    const game = this.forAnalysis();
    if (!game) return;
    game.onOpen();
    this.ctx.analyze({ ...game, me: game.color, ply: this.shownPly() });
  }

  // ----- Video -----

  async makeVideo() {
    const g = this.g;
    if (!g || g.moves.length < 2) return;
    this.pause();
    this.closeIdea();
    if (!this.video) {
      const { VideoDialog } = await import('./video/dialog.js');
      this.video ||= new VideoDialog({ settings: () => (this.s.video ||= { rating: true, sound: true }), save: () => this.ctx.save() });
    }
    const { startFen, color, result } = g;
    const moves = g.moves.slice();
    const ask = (type, ply, opts) => this.engine.request(type, { startFen, moves: moves.slice(0, ply), ...opts });
    this.video.open({ startFen, moves, color, result, rating: this.level(g.level).rating }, {
      analyze: (ply) => ask('analyze', ply, REVIEW).catch(() => null),
      ideas: (ply) => ask('ideas', ply).catch(() => []),
    });
  }

  // ----- Drawing -----

  redraw(move) {
    const g = this.g;
    this.ctx.board.setOrientation(g ? g.color : this.s.color === 'b' ? 'b' : 'w');
    this.ctx.board.setAutoShapes([]);
    drawGame(this.ctx.board, this.chess, move ?? lastMove(this.chess), { wrong: [], right: [] });
    this.renderMoves();
    this.renderExtras();
  }

  /** Eval bar and captured pieces for the position on the board. */
  renderExtras(shownChess) {
    const c = shownChess || (this.viewPly === null ? this.chess : this.chessAt(this.viewPly));
    const g = this.g;
    const me = g?.color || (this.s.color === 'b' ? 'b' : 'w');
    const coachColor = me === 'w' ? 'b' : 'w';

    // Captured pieces and points.
    $('mat-me').innerHTML = insight.materialHtml(c, me, 'You', this.ctx.iconUrl);
    $('mat-coach').innerHTML = insight.materialHtml(c, coachColor, 'Coach', this.ctx.iconUrl);

    // Who's winning.
    const bar = $('evalbar');
    bar.hidden = !this.s.evalBar;
    bar.classList.toggle('flipped', me === 'b');
    const ply = this.idea ? null : this.shownPly();
    const e = ply === null ? null : this.evals[ply];
    if (ply !== null && c.isCheckmate()) {
      this.setBar(c.turn() === 'w' ? -MATE : MATE, true);
    } else if (ply !== null && (c.isDraw() || c.isStalemate())) {
      this.setBar(0, true, '½');
    } else if (e !== undefined && e !== null) {
      this.setBar(e, true);
    } else {
      bar.classList.add('pending');
    }
  }

  setBar(white, known, label) {
    const bar = $('evalbar');
    bar.classList.toggle('pending', !known);
    bar.style.setProperty('--share', `${insight.whiteShare(white)}%`);
    const text = label || insight.evalText(white);
    $('eval-label').textContent = text;
    $('eval-label').className = white >= 0 ? 'top-white' : 'top-black';
    bar.title = `Evaluation ${text} (White's view)`;
  }

  renderMoves() {
    const g = this.g;
    const c = new Chess(g?.startFen || START);
    const sans = [];
    if (g) for (const m of g.moves) sans.push(applyUci(c, m)?.san || m);
    const labels = g?.review?.labels || [];
    const shown = this.shownPly();
    let html = '';
    for (let i = 0; i < sans.length; i += 2) {
      html += `<span class="num">${i / 2 + 1}.</span>`;
      for (const j of [i, i + 1]) {
        if (j >= sans.length) { html += '<span></span>'; continue; }
        const label = labels[j];
        const book = this.isBook(j) && !['mistake', 'blunder'].includes(label);
        const mark = book ? bookMark : label ? `<span class="mark ${label}" role="img" aria-label="${label}" title="${label}">${SIGNS[label]}</span>` : '';
        html += `<button class="mv ${j + 1 === shown ? 'current' : ''}" data-ply="${j + 1}">${sans[j]}${mark}</button>`;
      }
    }
    const el = $('coach-moves');
    el.innerHTML = html;
    const cur = el.querySelector('.current');
    if (cur) {
      // Scroll only the list: scrollIntoView would also move the page on phones.
      const top = cur.offsetTop - el.offsetTop;
      if (top < el.scrollTop) el.scrollTop = top;
      else if (top + cur.offsetHeight > el.scrollTop + el.clientHeight) el.scrollTop = top + cur.offsetHeight - el.clientHeight;
    }
    $('coach-viewbar').hidden = this.viewPly === null || Boolean(this.idea);
    if (this.viewPly !== null) $('view-label').textContent = `Move ${Math.ceil(this.viewPly / 2) || 0} of ${Math.ceil(sans.length / 2)}`;
  }

  update() {
    this.showHeads();
    this.live.render();
    const g = this.g;
    const L = this.level(g?.level ?? this.s.level);
    const busy = this.thinking || Boolean(this.idea);
    $('coach-take').disabled = !g || g.moves.length === 0 || (g.moves.length === 1 && g.color === 'b' && !g.result);
    $('coach-hint').disabled = !this.myTurn();
    $('coach-resign').disabled = !this.playing();
    $('coach-idea').disabled = !g || this.shownPly() === 0 || this.thinking;
    $('coach-review').disabled = !g || g.moves.length < 2 || this.reviewing || (this.playing() && this.thinking);
    $('coach-analyze').disabled = !g || !g.moves.length || (this.playing() && this.thinking);
    $('coach-video').disabled = !g || g.moves.length < 2 || (this.playing() && this.thinking);
    this.renderReview();
    this.renderClocks();
    const me = g?.color || 'w';
    this.ctx.setOpening(g ? openingHtml(g.moves, g.startFen, this.shownPly(), { [me]: 'You', [me === 'w' ? 'b' : 'w']: 'Coach' }) : '');
    $('coach-takebacks').textContent = g?.takebacks
      ? `Take-backs this game: ${g.takebacks}` : '';
    if (!g) {
      this.ctx.setStatus('Play the coach', 'Pick a level, a color and a clock, then start a game.', '');
      return;
    }
    if (this.viewPly !== null && !busy) {
      this.ctx.setStatus('Looking back', 'Tap a move, use the arrows, or go back to the game.', '');
      return;
    }
    if (g.result) {
      const title = g.result === 'win' ? 'You won!' : g.result === 'loss' ? 'The coach won' : 'Draw';
      const rec = this.s.record[g.level] || { win: 0, loss: 0, draw: 0 };
      const tb = g.takebacks ? ` You took back ${g.takebacks} move${g.takebacks > 1 ? 's' : ''} this game.` : '';
      this.ctx.setStatus(title, `${g.reason}. Against ${this.levelLabel(g.level)}: ${rec.win} won, ${rec.loss} lost, ${rec.draw} drawn.${tb}${g.rated ? ` ${g.rated}` : ''}`, g.result === 'win' ? 'good' : g.result === 'loss' ? 'bad' : '');
      return;
    }
    if (g.paused) {
      this.ctx.setStatus('Clock paused', 'Tap Resume when you’re ready to go on.', '');
      return;
    }
    const tip = this.lastTip;
    if (this.thinking) {
      if (tip) this.ctx.setStatus(tip.title, tip.text || 'The coach is thinking…', tip.tone);
      else this.ctx.setStatus('The coach is thinking…', `${this.levelLabel(g.level)} plays ${colorName(g.color === 'w' ? 'b' : 'w')}`, '');
      return;
    }
    const check = this.chess.inCheck() ? 'You are in check! ' : '';
    if (tip && tip.tone === 'bad') {
      this.ctx.setStatus(tip.title, `${check}${tip.text}`, 'bad');
    } else if (tip) {
      this.ctx.setStatus('Your move', `${tip.title}${tip.text ? ' ' + tip.text : ''} ${check}`.trim(), 'turn');
    } else {
      this.ctx.setStatus('Your move', `${check}You play ${colorName(g.color)} against ${this.levelLabel(g.level)}.`, 'turn');
    }
  }

  renderLesson() {
    const g = this.g;
    const html = g?.result && g.id ? lessonHtml(this.ctx.lesson(g.id)) : '';
    $('coach-lesson').hidden = !html;
    if (this.lessonShown === html) return;
    this.lessonShown = html;
    $('coach-lesson').innerHTML = html;
  }

  showGame() {
    this.renderLesson();
    const g = this.g;
    const inGame = Boolean(g && !g.result);
    $('coach-setup').hidden = inGame;
    $('coach-game').hidden = !g;
    $('coach-new').hidden = inGame;
    $('coach-evalbar').checked = this.s.evalBar;
  }

  renderSetup() {
    const s = this.s;
    $('coach-levels').innerHTML = LEVELS.map((l) => {
      const rec = s.record[l.id];
      const played = rec && rec.win + rec.loss + rec.draw;
      const score = played || rec?.takebacks
        ? `<span class="rec">${played ? `${rec.win}–${rec.loss}–${rec.draw}` : ''}${rec.takebacks ? `<br>↩ ${rec.takebacks}` : ''}</span>` : '';
      return `<button class="level ${l.id === s.level ? 'active' : ''}" data-level="${l.id}">
        <span class="lv-rating">~${l.rating}</span>
        <span class="lv-name">${l.name}</span><span class="lv-blurb">${l.blurb}</span>${score}</button>`;
    }).join('');
    for (const btn of document.querySelectorAll('#coach-color button')) {
      btn.classList.toggle('active', btn.dataset.color === s.color);
    }
    $('coach-time').innerHTML = TIME_CONTROLS.map((t) => `<button class="${t.id === s.time ? 'active' : ''}" data-time="${t.id}" aria-pressed="${t.id === s.time}">
        ${t.base ? `<b>${t.base} + ${t.inc}</b><small>${t.name}</small>` : `<b>${t.name}</b>`}</button>`).join('');
    const tc = timeControl(s.time);
    const kind = this.ratingKind(tc);
    const mine = this.ctx.ratings.get(kind);
    $('coach-time-note').textContent = describeControl(tc) + (mine === null ? ''
      : ` Counts toward your ${kind} rating (${mine}), unless you use a hint, a take-back, “The idea” or the analysis board.`);
    $('coach-tips').checked = s.tips;
    $('coach-live').checked = s.live;
    $('coach-live-note').textContent = mine !== null && s.live
      ? `With the live coach on, a timed game is practice and won’t change your ${kind} rating. Turn it off to play for your rating.`
      : 'The coach talks you through the game as you play. No microphone needed.';
  }

  onKey(e) {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const d = e.key === 'ArrowLeft' ? -1 : 1;
      e.preventDefault();
      if (this.idea) {
        clearTimeout(this.ideaTimer);
        this.stepIdea(d);
      } else if (this.g) {
        this.showPly(this.shownPly() + d);
      }
    } else if (e.key === 'Escape' && (this.idea || this.viewPly !== null)) {
      this.backToGame();
    }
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
      if (!this.g) this.redraw();
    });
    $('coach-time').addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      this.s.time = btn.dataset.time;
      this.ctx.save();
      this.renderSetup();
    });
    $('clock-pause').addEventListener('click', () => (this.g?.paused ? this.unpause() : this.pause()));
    // Leaving the app (or closing it) pauses a timed game.
    document.addEventListener('visibilitychange', () => document.hidden && this.pause());
    addEventListener('pagehide', () => this.pause());
    $('coach-tips').addEventListener('change', (e) => {
      this.s.tips = e.target.checked;
      this.ctx.save();
    });
    $('coach-evalbar').addEventListener('change', (e) => {
      this.s.evalBar = e.target.checked;
      this.ctx.save();
      this.renderExtras();
      if (this.s.evalBar && this.g) this.analyzeAt(this.shownPly());
    });
    $('coach-lesson').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-lesson]');
      if (btn) this.ctx.tryAgain(btn.dataset.lesson, 'coach');
    });
    $('coach-start').addEventListener('click', () => this.newGame());
    $('coach-hint').addEventListener('click', () => this.showHint());
    $('coach-take').addEventListener('click', () => this.takeBack());
    $('coach-idea').addEventListener('click', () => this.explainShown());
    $('coach-review').addEventListener('click', () => this.review());
    $('coach-analyze').addEventListener('click', () => this.analyze());
    $('coach-video').addEventListener('click', () => this.makeVideo());
    $('coach-new').addEventListener('click', () => {
      $('coach-setup').hidden = false;
      $('coach-setup').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    $('coach-moves').addEventListener('click', (e) => {
      const btn = e.target.closest('.mv');
      if (btn) this.showPly(Number(btn.dataset.ply));
    });
    $('view-prev').addEventListener('click', () => this.showPly(this.shownPly() - 1));
    $('view-next').addEventListener('click', () => this.showPly(this.shownPly() + 1));
    $('view-back').addEventListener('click', () => this.backToGame());
    $('idea-prev').addEventListener('click', () => { clearTimeout(this.ideaTimer); this.stepIdea(-1); });
    $('idea-next').addEventListener('click', () => { clearTimeout(this.ideaTimer); this.stepIdea(1); });
    $('idea-replay').addEventListener('click', () => this.setIdeaTab(this.idea?.tab ?? 0));
    $('idea-done').addEventListener('click', () => this.closeIdea(true));
    $('idea-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (btn) this.setIdeaTab(Number(btn.dataset.i));
    });
    $('coach-review-box').addEventListener('click', (e) => {
      const m = e.target.closest('.moment');
      if (m) {
        const i = Number(m.dataset.i);
        this.showPly(i + 1);
        this.explain(i);
        return;
      }
      const graph = e.target.closest('#rv-graph');
      if (graph) {
        const r = graph.getBoundingClientRect();
        this.showPly(Math.round(((e.clientX - r.left) / r.width) * this.g.moves.length));
      }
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
