// Chess basics, for someone who has never played: a page that lists the lessons,
// and a lesson on the board. A lesson is read and done one step at a time: something
// to read, then a task on the board (collect the stars, find the move, tap the squares)
// or a question. The lessons themselves are in js/basics.js.

import { GROUPS, LESSONS, lessonById, load, rightMoves, sameSide, shortest, tapSquares } from './basics.js';
import { drawPosition, pieceName, tryMove, wait } from './chess-util.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const STAR_COLOR = '#ffd54a';
const TASK = { go: 'Your move. Land on every star.', move: 'Your move.', tap: 'Tap the board.', pick: 'Choose an answer.' };
const number = (id) => LESSONS.findIndex((l) => l.id === id) + 1;

/** The panels and the styles are added here, so the lessons need nothing in index.html or css/app.css. */
function panel(id) {
  const el = document.createElement('div');
  el.id = id;
  el.hidden = true;
  document.querySelector('.panel').append(el);
  return el;
}

function addStyles() {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'css/basics.css';
  document.head.append(link);
}

export class BasicsMode {
  /** ctx also has: openLesson(), openPage(), restBoard(), can(name) and go(name) for the app's other pages. */
  constructor(ctx) {
    this.ctx = ctx;
    this.l = null;  // the lesson that is open: { lesson, i: step, run, ended }
    this.s = null;  // the step on the board
    addStyles();
    this.page = panel('basics-panel');
    this.box = panel('lesson-panel');
    this.bind();
  }

  get done() { return this.ctx.learn.basics.done; }

  count() { return LESSONS.filter((l) => this.done[l.id]).length; }

  /** The first lesson that hasn't been done, or null. */
  nextUp() { return LESSONS.find((l) => !this.done[l.id]) || null; }

  /** One line for the card on Practice. */
  note() {
    const n = this.count();
    const next = this.nextUp();
    if (!next) return `All ${LESSONS.length} lessons done`;
    return n ? `Next: ${next.name}. ${n} of ${LESSONS.length} done` : 'How the pieces move, check and checkmate';
  }

  /** A card for Today: for someone who has started the lessons, or (fresh) who has done nothing in the app yet. */
  todayCard(fresh) {
    const n = this.count();
    const next = this.nextUp();
    if (!next || (!n && !fresh)) return null;
    return { title: n ? 'Chess basics' : 'New to chess?', note: n ? `Next: ${next.name}` : 'Learn the rules, one piece at a time', act: 'basics' };
  }

  // ---------- The list ----------

  enterPage() {
    this.page.hidden = false;
    this.renderPage();
  }

  leavePage() {
    this.page.hidden = true;
  }

  renderPage() {
    const n = this.count();
    const next = this.nextUp();
    const row = (l) => `<button class="skill-row" data-do="lesson" data-id="${l.id}">
      <span class="bs-num ${this.done[l.id] ? 'done' : ''}" aria-hidden="true">${this.done[l.id] ? '✓' : number(l.id)}</span>
      <span class="bs-name"><b>${esc(l.name)}</b><small>${esc(l.what)}</small></span>
      ${this.done[l.id] ? '<span class="ol-tag on">Done</span>' : l === next ? '<span class="ol-tag new">Next</span>' : ''}</button>`;
    this.page.innerHTML = `
      ${next ? `<div class="card today-game ol-next"><span><b>${n ? 'Next' : 'Start here'}: ${esc(next.name)}</b><small>${esc(next.what)}</small></span>
          <button class="btn primary" data-do="lesson" data-id="${next.id}">${n ? 'Go' : 'Start'}</button></div>`
        : `<div class="card result"><b>You know the rules of chess</b><span>All ${LESSONS.length} lessons are done. You can do any of them again.</span></div>${this.nextHtml()}`}
      ${GROUPS.map((g) => `<div class="card"><h3>${g.name}</h3>${g.ids.map((id) => row(lessonById(id))).join('')}</div>`).join('')}
      <p class="note">${n} of ${LESSONS.length} lessons done. Each takes a few minutes, and you can do them in any order.</p>`;
    document.querySelector('.panel').scrollTop = 0;
    this.ctx.setStatus('Chess basics', 'The rules of chess from the very start, one small step at a time.', '');
    this.ctx.restBoard();
  }

  /** Where to go once the rules are known. */
  nextHtml() {
    const { can } = this.ctx;
    const link = (name, title, note) => (can(name) ? `<button class="skill-row" data-go="${name}"><span><b>${title}</b><small>${note}</small></span></button>` : '');
    return `<div class="card"><h3>What to do next</h3>
      ${link('coach', 'Play the coach', 'Pick the lowest level for your first games')}
      ${link('free', 'Solve puzzles', 'Short positions with one best move')}
      ${link('openings', 'Learn an opening', 'How to start a game, move by move')}
      ${link('endgames', 'Endgame practice', 'Checkmate a king that is all alone')}</div>`;
  }

  // ---------- A lesson on the board ----------

  /** Starts a lesson from the list. */
  start(id) {
    const lesson = lessonById(id);
    if (!lesson) return;
    this.l = null;
    this.ctx.openLesson();  // first, because changing screens clears the board
    this.l = { lesson, i: 0, run: 0, ended: false };
    this.show(0);
  }

  enterLesson() {
    this.box.hidden = false;
    document.getElementById('board').classList.remove('no-coords');  // the lessons talk about squares by name
    if (this.l) this.show(this.l.i);
  }

  leaveLesson() {
    if (this.l) this.l.run++;
    this.box.hidden = true;
    const { board } = this.ctx;
    board.cancelPromotion();
    board.setTapMode(false);
    board.setInteractive(false);
    board.setAutoShapes([]);
    board.setMarks({ last: [], wrong: [], right: [], hint: [] });
  }

  /** Puts a step on the board, as it is before anything has been done. */
  show(i) {
    const { l } = this;
    const { board } = this.ctx;
    const step = l.lesson.steps[i];
    l.i = i;
    l.ended = false;
    l.run++;
    this.s = {
      step, chess: load(step.fen),
      done: step.t === 'say',
      left: [...(step.stars || [])],                      // stars still to collect
      best: step.t === 'go' ? shortest(load(step.fen).fen(), step.stars)?.length : 0,
      moves: 0,
      targets: step.t === 'tap' ? tapSquares(step) : [],  // squares to tap, and the ones found
      found: [],
      crossed: [],                                        // wrong answers to a question
      tries: 0, hint: null, warn: '', good: '',
    };
    board.cancelPromotion();
    board.setOrientation(step.side || 'w');
    board.clearUserShapes();
    board.setTapMode(step.t === 'tap');
    this.draw(null);
    board.setInteractive(step.t === 'go' || step.t === 'move');
    this.render();
    if (step.demo) this.demo();
  }

  /** Draws the step's position. extra: squares to mark right or wrong. */
  draw(move, extra = {}) {
    const { s } = this;
    const { board } = this.ctx;
    drawPosition(board, s.chess, move, { wrong: [], right: [], ...extra });
    if (!move && s.step.last && !s.done) board.setMarks({ last: s.step.last });
    const ring = (color, star) => (sq) => ({ from: sq, to: sq, color, star });
    const line = (color) => (a) => ({ from: a.slice(0, 2), to: a.slice(2, 4), color });
    const shown = !s.moves && !s.done || s.step.t === 'say';  // what the text points at, until the board changes
    board.setAutoShapes([
      ...(shown && !s.demoed ? [...(s.step.arrows || []).map(line('blue')), ...(s.step.attack || []).map(line('orange')), ...(s.step.circles || []).map(ring('blue'))] : []),
      ...s.left.map(ring(STAR_COLOR, true)),
      ...(s.hint ? [line('blue')(s.hint)] : []),
    ]);
  }

  /** Plays a step's moves for the learner to watch. */
  async demo() {
    const { l, s } = this;
    const run = l.run;
    const on = () => this.l === l && l.run === run && this.s === s;
    s.chess = load(s.step.fen);
    s.demoed = false;
    this.draw(null);
    for (const u of s.step.demo) {
      await wait(1300 + this.ctx.board.showLeft());
      if (!on()) return;
      const m = tryMove(s.chess, { from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      if (!m) return;
      s.demoed = true;
      this.ctx.playSound(m);
      this.draw(m);
    }
  }

  destsFor(sq) {
    const { s, l } = this;
    if (!s || !l || l.ended || s.done || !['go', 'move'].includes(s.step.t)) return [];
    return s.chess.moves({ square: sq, verbose: true }).map((m) => m.to);
  }

  async onMove(from, to) {
    const { s, l } = this;
    if (!s || !l || l.ended || s.done) return;
    if (s.step.t === 'go') return this.collect(from, to);
    if (s.step.t !== 'move') return;
    const { board } = this.ctx;
    const piece = s.chess.get(from);
    let promotion = '';
    if (piece?.type === 'p' && (to[1] === '8' || to[1] === '1')) {
      const run = l.run;
      promotion = await board.askPromotion(piece.color);
      if (this.s !== s || l.run !== run) return;
      if (!promotion) return this.draw(null);
    }
    const hit = rightMoves(s.step, s.chess).find((m) => m.from === from && m.to === to && (m.promotion || '') === promotion);
    if (!hit) {
      const tried = tryMove(load(s.chess.fen()), { from, to, promotion: promotion || undefined });
      s.tries += 1;
      s.warn = this.whyNot(tried);
      if (s.tries >= 2) this.point();
      this.ctx.playEvent('wrong');
      this.draw(null, { wrong: [to] });
      return this.render();
    }
    const m = s.chess.move(hit);
    s.done = true;
    s.hint = null;
    s.warn = '';
    s.good = s.chess.isCheckmate() ? 'Checkmate!' : s.step.ok === 'check' ? 'Check!' : 'That’s it.';
    board.setInteractive(false);
    this.ctx.playSound(m);
    this.draw(m, { right: [to] });
    this.render();
    const reply = s.step.reply?.[from + to + promotion];
    if (!reply) return;
    const run = l.run;
    await wait(800 + board.showLeft());
    if (this.s !== s || l.run !== run) return;
    const answer = tryMove(s.chess, { from: reply.slice(0, 2), to: reply.slice(2, 4), promotion: reply[4] });
    if (!answer) return;
    this.ctx.playSound(answer);
    this.draw(answer);
  }

  /** A move in a step where only the learner moves, and the job is to land on every star. */
  collect(from, to) {
    const { s } = this;
    const m = tryMove(s.chess, { from, to, promotion: 'q' });
    if (!m) return this.draw(null);
    s.moves += 1;
    s.hint = null;
    s.warn = '';
    s.left = s.left.filter((sq) => sq !== to);
    s.chess = sameSide(s.chess);
    this.ctx.playSound(m);
    if (!s.left.length) {
      s.done = true;
      s.good = s.moves > s.best ? `Done, in ${s.moves} moves. It can be done in ${s.best}. Start over if you want to find the shorter way.` : 'Well done.';
      this.ctx.board.setInteractive(false);
    }
    this.draw(m);
    this.render();
  }

  /** What to say about a wrong try in a 'move' step. tried: the move as chess.js saw it, or null. */
  whyNot(tried) {
    const { step, chess } = this.s;
    if (step.ok === 'mate' && tried) {
      const after = load(chess.fen());
      after.move(tried);
      if (after.isStalemate()) return 'That is stalemate. The king isn’t in check and has no move left, so the game would be a draw. Look for a move that gives check.';
      if (after.inCheck()) return 'That is check, but not checkmate: there is still a way out. Look for a check with no escape.';
      return 'That doesn’t attack the king. A checkmate is always a check first.';
    }
    return step.no || 'Not that one. Have another look.';
  }

  /** Shows an arrow for the next move that works. */
  point() {
    const { s } = this;
    const m = s.step.t === 'go' ? shortest(s.chess.fen(), s.left)?.[0] : rightMoves(s.step, s.chess)[0];
    if (m) s.hint = m.from + m.to;
  }

  onTap(sq) {
    const { s, l } = this;
    if (!s || !l || l.ended || s.done || s.step.t !== 'tap') return;
    const { board } = this.ctx;
    if (s.found.includes(sq)) return;
    if (s.targets.includes(sq)) {
      s.found.push(sq);
      s.warn = '';
      s.done = s.found.length === s.targets.length;
      if (s.done) s.good = s.targets.length > 1 ? 'That’s all of them.' : 'That’s it.';
      board.setMarks({ hint: [], wrong: [], right: s.found });
      return this.render();
    }
    s.tries += 1;
    const mover = s.step.of && s.chess.get(s.step.of);
    s.warn = mover ? `The ${pieceName(mover.type)} can’t move to ${sq}.`
      : s.targets.some((t) => s.chess.get(t)) ? 'Not that one. Have another look.' : `That square is <b>${sq}</b>.`;
    this.ctx.playEvent('wrong');
    board.setMarks({ hint: [], wrong: [sq], right: s.found });
    this.render();
  }

  answer(i) {
    const { s } = this;
    if (!s || s.done || s.step.t !== 'pick' || s.crossed.includes(i)) return;
    if (i === s.step.answer) {
      s.done = true;
      s.warn = '';
      s.good = s.step.why;
    } else {
      s.crossed.push(i);
      s.warn = 'Not quite. Have another look at the board.';
      this.ctx.playEvent('wrong');
    }
    this.render();
  }

  /** "Show me": an arrow, or a square that lights up. */
  help() {
    const { s } = this;
    if (!s || s.done) return;
    if (s.step.t === 'tap') {
      this.ctx.board.setMarks({ wrong: [], right: s.found, hint: [s.targets.find((sq) => !s.found.includes(sq))] });
      return;
    }
    this.point();
    this.draw(null);
  }

  forward() {
    const { l } = this;
    if (l.i + 1 < l.lesson.steps.length) return this.show(l.i + 1);
    // The lesson is over.
    l.ended = true;
    l.run++;
    this.ctx.learn.basicsDone(l.lesson.id);
    this.ctx.board.setInteractive(false);
    this.ctx.board.setTapMode(false);
    this.ctx.playEvent('solved');
    this.render();
  }

  render() {
    const { l, s } = this;
    if (!l || !s || this.box.hidden) return;
    const { lesson } = l;
    const steps = lesson.steps.length;
    if (l.ended) {
      const next = this.nextUp();
      this.ctx.setStatus(lesson.name, 'Lesson done.', 'good');
      this.box.innerHTML = `
        <div class="card bs-end">
          <b class="lesson-title">✓ Lesson done: ${esc(lesson.name)}</b>
          <p class="lead">${next ? `${this.count()} of ${LESSONS.length} lessons done.` : 'That was the last one. You know the rules of chess.'}</p>
          ${next ? `<button class="btn primary wide" data-do="lesson" data-id="${next.id}">Next lesson: ${esc(next.name)}</button>` : ''}
          <button class="btn wide" data-do="again">Do this lesson again</button>
        </div>
        ${next ? '' : this.nextHtml()}
        <button class="btn wide" data-do="leave">‹ All lessons</button>`;
      return;
    }
    const { step } = s;
    this.ctx.setStatus(lesson.name, s.done ? (step.t === 'say' ? '' : 'Right. Tap Next to go on.') : TASK[step.t], step.t === 'say' ? '' : s.done ? 'good' : 'turn');
    const left = s.targets.length - s.found.length;
    const last = l.i === steps - 1;
    const nextBtn = `<button class="btn ${s.done ? 'primary' : ''}" data-do="next" ${s.done ? '' : 'disabled'}>${last ? 'Finish' : 'Next'}</button>`;
    const middle = step.demo ? '<button class="btn" data-do="demo">Watch again</button>'
      : step.t === 'go' ? `<button class="btn" data-do="reset" ${s.moves ? '' : 'disabled'}>Start over</button>` : '';
    const right = s.done || step.t === 'pick' ? nextBtn : '<button class="btn" data-do="help">Show me</button>';
    this.box.innerHTML = `
      <div class="card">
        <div class="bs-top"><progress max="${steps}" value="${l.i + (s.done ? 1 : 0)}" aria-label="How far you are in this lesson"></progress><small><span class="bs-where">${esc(lesson.name)}, </span>${l.i + 1} of ${steps}</small></div>
        <div class="bs-says" aria-live="polite">
          <p>${step.text}</p>
          ${step.t === 'tap' && s.targets.length > 1 && !s.done ? `<p class="note">${left} more to find.</p>` : ''}
          ${step.t === 'go' && s.step.stars.length > 1 && !s.done ? `<p class="note">${s.left.length} ${s.left.length === 1 ? 'star' : 'stars'} left.</p>` : ''}
          ${s.warn ? `<p class="bs-warn">${s.warn}</p>` : ''}
          ${s.good ? `<p class="bs-good">✓ ${s.good}</p>` : ''}
        </div>
        ${step.t === 'pick' ? `<div class="bs-options">${step.options.map((o, i) => {
          const state = s.done && i === step.answer ? 'right' : s.crossed.includes(i) ? 'wrong' : '';
          return `<button class="btn ${state}" data-answer="${i}" ${s.done || state ? 'disabled' : ''}>${state === 'right' ? '✓ ' : state === 'wrong' ? '✕ ' : ''}${esc(o)}</button>`;
        }).join('')}</div>` : ''}
        <div class="actions ${middle ? 'three' : ''}">
          <button class="btn" data-do="back" ${l.i ? '' : 'disabled'}>Back</button>${middle}${right}
        </div>
      </div>
      <button class="btn wide" data-do="leave">‹ All lessons</button>`;
  }

  // ---------- Buttons ----------

  bind() {
    const go = (e) => {
      const btn = e.target.closest('[data-go]');
      if (btn) this.ctx.go(btn.dataset.go);
      return Boolean(btn);
    };
    this.page.addEventListener('click', (e) => {
      if (go(e)) return;
      const btn = e.target.closest('[data-do="lesson"]');
      if (btn) this.start(btn.dataset.id);
    });
    this.box.addEventListener('click', (e) => {
      if (go(e)) return;
      const pick = e.target.closest('[data-answer]');
      if (pick) return this.answer(Number(pick.dataset.answer));
      const btn = e.target.closest('[data-do]');
      const { l } = this;
      if (!btn || !l) return;
      switch (btn.dataset.do) {
        case 'next': this.forward(); break;
        case 'back': this.show(l.i - 1); break;
        case 'reset': this.show(l.i); break;
        case 'demo': this.demo(); break;
        case 'help': this.help(); break;
        case 'again': this.show(0); break;
        case 'lesson': this.start(btn.dataset.id); break;
        case 'leave': this.ctx.openPage(); break;
      }
    });
  }
}
