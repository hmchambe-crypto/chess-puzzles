// "Against the clock": puzzles one after another, as many as you can.
//
// Meteor shower: 3 or 5 minutes on the clock. Night watch: no clock.
// Every run starts with easy puzzles and each one is a little harder than the
// last. One wrong move ends a puzzle, and the third miss ends the run.
//
// The clock only runs while it is your move, so the opponent's replies, the
// capture shows and a slow device cost nothing. Runs don't change the puzzle
// rating. The best score of each kind is kept with the rest of the learning
// (js/learn.js), so it follows the player's account: learn.d.speed[kind] = { best, n, at }.

import { Chess } from './vendor/chess.js';
import { applyUci, colorName, drawPosition, lastMove, tryMove, uci, wait } from './chess-util.js';
import { formatClock } from './clock.js';

export const SPEED_KINDS = [
  { id: 'm3', name: 'Meteor shower', blurb: '3 minutes on the clock', ms: 180000 },
  { id: 'm5', name: 'Meteor shower', blurb: '5 minutes on the clock', ms: 300000 },
  { id: 'watch', name: 'Night watch', blurb: 'No clock. Take your time', ms: 0 },
];
const kindOf = (id) => SPEED_KINDS.find((k) => k.id === id) || SPEED_KINDS[0];

const MISSES = 3;       // the run ends on this one
const FIRST = 400;      // the first puzzle's rating
const CLIMB = 35;       // how much harder each puzzle is than the last
const LONGEST = 6;      // moves in a puzzle's line, counting both sides
const LOW_MS = 10000;   // the clock turns yellow
const SEEN_LIMIT = 500; // puzzles from earlier runs that aren't asked again yet

const $ = (id) => document.getElementById(id);
const other = (c) => (c === 'w' ? 'b' : 'w');
const STAR = 'M12 1.8l3.1 6.6 7.2.9-5.3 5 1.4 7.1L12 17.9l-6.4 3.5L7 14.3 1.7 9.3l7.2-.9z';
const star = (on) => `<svg class="star ${on ? 'on' : ''}" viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR}"/></svg>`;
const puzzles = (n) => `${n} puzzle${n === 1 ? '' : 's'}`;

/** The best score of a kind, or 0. */
export const speedBest = (learn, id) => learn.d.speed?.[id]?.best || 0;

/**
 * The puzzle for place `i` of a run (0 is the first): near that place's rating, and not in `skip`.
 * `all` is every puzzle, easiest first.
 */
export function pickFor(all, i, skip, random = Math.random) {
  const target = FIRST + CLIMB * i;
  const fits = (p) => p.moves.length <= LONGEST && !skip.has(p.id);
  for (const reach of [30, 60, 120, 250, 500, 5000]) {
    const pool = all.filter((p) => Math.abs(p.rating - target) <= reach && fits(p));
    if (pool.length >= 5) return pool[Math.floor(random() * pool.length)];
  }
  return all[Math.floor(random() * all.length)];
}

export class SpeedMode {
  /** ctx also has puzzles() (every puzzle, easiest first) and review(puzzle), which opens a missed one without the clock. */
  constructor(ctx) {
    this.ctx = ctx;
    this.gen = 0;       // goes up with every puzzle and every stop, so older timers know to stop
    this.run = null;    // the run going on
    this.done = null;   // the last run, for the card that shows how it went
    this.chess = new Chess();
    this.since = null;  // the moment the clock has been counted up to, or null while it stands still
    this.bind();
  }

  /** What this device remembers: the kind chosen last, and puzzles from earlier runs. */
  get s() {
    const st = this.ctx.state;
    st.speed ||= { kind: 'm3', seen: [] };
    return st.speed;
  }

  choose(id) {
    this.s.kind = kindOf(id).id;
    this.done = null;
  }

  // ----- Coming and going -----

  enter() {
    $('speed-panel').hidden = false;
    $('speed-hud').hidden = false;
    this.render();
    if (this.done) return this.showOver();
    this.atRest();
  }

  leave() {
    if (this.run) this.finish('left');
    this.gen++;
    $('speed-panel').hidden = true;
    $('speed-hud').hidden = true;
    document.body.classList.remove('no-game');
    const { board } = this.ctx;
    board.cancelPromotion();
    board.setInteractive(false);
    board.setAutoShapes([]);
    board.setMarks({ hint: [], wrong: [], right: [] });
  }

  /** Before a run: the starting position, and what the chosen kind is. */
  atRest() {
    const { board } = this.ctx;
    const k = kindOf(this.s.kind);
    board.setOrientation('w');
    board.setMoves?.(0);
    drawPosition(board, new Chess(), null, { wrong: [], right: [] });
    board.setInteractive(false);
    this.ctx.setStatus(k.name, `${k.ms ? `${k.blurb}.` : 'No clock.'} The puzzles start easy and get harder. Three misses end the run.`, '');
  }

  // ----- A run -----

  start() {
    const k = kindOf(this.s.kind);
    this.done = null;
    this.run = { kind: k.id, ms: k.ms, left: k.ms, score: 0, misses: 0, list: [], p: null, step: 0, color: 'w', can: false, warned: false };
    this.since = null;
    this.render();
    this.next();
  }

  /** Puts the next puzzle on the board and plays the move that sets it up. */
  async next() {
    const gen = ++this.gen;
    const r = this.run;
    const { board } = this.ctx;
    const skip = new Set([...this.s.seen, ...r.list.map((e) => e.p.id)]);
    const p = pickFor(this.ctx.puzzles(), r.list.length, skip);
    Object.assign(r, { p, step: 1, can: false });
    this.s.seen = [...this.s.seen, p.id].slice(-SEEN_LIMIT);
    this.chess = new Chess(p.fen);
    r.color = other(this.chess.turn());
    board.setAutoShapes([]);
    board.setOrientation(r.color);
    board.setMoves?.(r.list.length);  // the sun goes one small step for each puzzle
    drawPosition(board, this.chess, null, { wrong: [], right: [] });
    board.setInteractive(false);
    this.ctx.setStatus(r.list.length ? `Puzzle ${r.list.length + 1}` : 'Get ready…', `You play ${colorName(r.color)}.`, '');
    this.render();

    await wait(r.list.length ? 350 : 800);
    if (gen !== this.gen) return;
    const m = applyUci(this.chess, p.moves[0]);
    this.ctx.playSound(m);
    drawPosition(board, this.chess, m);
    this.yourMove();
  }

  /** The player is to move: the clock runs once the move just drawn has landed. */
  yourMove() {
    const r = this.run;
    const { board } = this.ctx;
    r.can = true;
    board.setInteractive(true);
    this.since = performance.now() + board.showLeft();
    this.ctx.setStatus('Your turn', `Find the best move for ${colorName(r.color)}.`, 'turn');
  }

  destsFor(sq) {
    if (!this.run?.can) return [];
    const piece = this.chess.get(sq);
    if (!piece || piece.color !== this.chess.turn()) return [];
    return this.chess.moves({ square: sq, verbose: true }).map((m) => m.to);
  }

  async onMove(from, to) {
    const r = this.run;
    if (!r?.can) return;
    const { board } = this.ctx;
    const gen = this.gen;
    const piece = this.chess.get(from);
    let promotion;
    if (piece?.type === 'p' && (to[1] === '8' || to[1] === '1')) {
      promotion = await board.askPromotion(piece.color);
      if (gen !== this.gen) return;
      if (!promotion) return drawPosition(board, this.chess, lastMove(this.chess));
    }
    const m = tryMove(this.chess, { from, to, promotion });
    if (!m) return drawPosition(board, this.chess, lastMove(this.chess));

    r.can = false;
    this.stopClock();
    board.setInteractive(false);
    this.ctx.playSound(m);
    drawPosition(board, this.chess, m);
    const { p } = r;
    // Like Lichess, any move that gives checkmate counts.
    if (uci(m) !== p.moves[r.step] && !this.chess.isCheckmate()) return this.missed(m);

    board.setMarks({ right: [m.to] });
    r.step += 1;
    if (r.step >= p.moves.length || this.chess.isCheckmate()) return this.solved();
    this.ctx.setStatus('Good move!', 'Keep going…', 'good');
    await wait(350 + board.showLeft());
    if (gen !== this.gen) return;
    const reply = applyUci(this.chess, p.moves[r.step]);
    r.step += 1;
    this.ctx.playSound(reply);
    drawPosition(board, this.chess, reply, { right: [] });
    if (r.step >= p.moves.length) return this.solved();
    this.yourMove();
  }

  async solved() {
    const gen = this.gen;
    const r = this.run;
    r.score += 1;
    r.list.push({ p: r.p, ok: true });
    this.ctx.setStatus('Solved!', '', 'good');
    this.render();
    await wait((this.chess.isCheckmate() ? 900 : 450) + this.ctx.board.showLeft());
    if (gen === this.gen) this.next();
  }

  /** A wrong move: the puzzle is over. The right move is shown for a moment before the next one. */
  async missed(m) {
    const gen = this.gen;
    const r = this.run;
    const { board } = this.ctx;
    r.misses += 1;
    r.list.push({ p: r.p, ok: false });
    board.setMarks({ wrong: [m.to] });
    this.ctx.playEvent('wrong', 420);
    const left = MISSES - r.misses;
    this.ctx.setStatus('That’s not it', left ? `${left === 1 ? 'One miss' : `${left} misses`} left. Here’s the move.` : 'Here’s the move.', 'bad');
    this.render();
    await wait(750 + board.showLeft());
    if (gen !== this.gen) return;
    this.chess.undo();
    drawPosition(board, this.chess, lastMove(this.chess), { wrong: [], right: [] });
    const right = r.p.moves[r.step];
    board.setAutoShapes([{ from: right.slice(0, 2), to: right.slice(2, 4), color: 'blue' }]);
    await wait(1300);
    if (gen !== this.gen) return;
    if (r.misses >= MISSES) this.finish('misses');
    else this.next();
  }

  // ----- The clock -----

  /** Counts the time used up to now. The clock stands still while `since` is null. */
  count(now = performance.now()) {
    const r = this.run;
    if (!r?.ms || this.since === null || now <= this.since) return;
    r.left -= now - this.since;
    this.since = now;
  }

  stopClock() {
    this.count();
    this.since = null;
  }

  tick() {
    const r = this.run;
    if (!r?.ms) return;
    this.count();
    if (r.left <= 0) return this.finish('time');
    if (r.left <= LOW_MS && !r.warned) {
      r.warned = true;
      this.ctx.playEvent('lowtime');
    }
    this.renderClock();
  }

  /** The app was put away or came back: the clock waits. */
  onVisibility(hidden) {
    if (!this.run) return;
    if (hidden) {
      this.away = this.since !== null;
      this.stopClock();
    } else if (this.away) {
      this.away = false;
      this.since = performance.now();
    }
  }

  // ----- The end -----

  /** why: 'time', 'misses', 'stopped', or 'left' (another page was opened). */
  finish(why) {
    const r = this.run;
    if (!r) return;
    this.gen++;
    this.stopClock();
    this.run = null;
    const { board, learn } = this.ctx;
    board.cancelPromotion();
    board.setInteractive(false);
    // The puzzle on the board when the run ended wasn't answered. It can be tried afterwards.
    if (r.p && r.list.at(-1)?.p !== r.p) r.list.push({ p: r.p, ok: null });
    const was = speedBest(learn, r.kind);
    const tried = r.list.some((e) => e.ok !== null);
    if (tried) {
      const all = (learn.d.speed ||= {});
      all[r.kind] = { best: Math.max(was, r.score), n: (all[r.kind]?.n || 0) + 1, at: Date.now() };
      if (r.score) learn.countDay();  // counts as practice for the day, and saves
      else learn.save();
    }
    this.ctx.save();
    this.done = { ...r, why, was, record: r.score > was };
    if (why === 'left') return;
    this.ctx.playEvent(this.done.record ? 'win' : r.score ? 'solved' : 'loss', 200);
    this.showOver();
  }

  showOver() {
    const d = this.done;
    const k = kindOf(d.kind);
    const title = { time: 'Time’s up', misses: 'Three misses', stopped: 'Stopped', left: 'Stopped' }[d.why];
    const best = Math.max(d.was, d.score);
    const text = d.record ? `You solved ${puzzles(d.score)}. That’s a new record!`
      : `You solved ${puzzles(d.score)}.${best ? ` Your record is ${best}.` : ''}`;
    this.ctx.setStatus(`${k.name}: ${title.toLowerCase()}`, text, d.record ? 'good' : '');
    this.render();
  }

  // ----- Drawing -----

  render() {
    const r = this.run;
    const d = this.done;
    $('sp-setup').hidden = Boolean(r || d);
    // On a phone, choosing a kind needs the room more than an idle board does.
    document.body.classList.toggle('no-game', !r && !d);
    $('sp-play').hidden = !r;
    $('sp-over').hidden = Boolean(r) || !d;
    this.renderHud();
    if (r) {
      $('sp-trail').innerHTML = this.trailHtml(r.list, false) || '<small>Your puzzles show up here as you go.</small>';
    } else if (d) {
      const again = d.list.filter((e) => !e.ok).length;
      $('sp-over-score').textContent = d.score;
      $('sp-over-label').textContent = d.record ? 'New record' : `Solved · record ${Math.max(d.was, d.score)}`;
      $('sp-list').innerHTML = this.trailHtml(d.list, true);
      $('sp-list-note').textContent = again ? 'Tap one you missed to try it again without the clock.' : '';
      $('sp-list-note').hidden = !again;
      $('sp-again').textContent = `Play ${kindOf(d.kind).name.toLowerCase()} again`;
    } else {
      this.renderSetup();
    }
  }

  /** The puzzles of a run as small tiles: a tick or a cross, and the puzzle's rating. */
  trailHtml(list, open) {
    return list.map((e, i) => {
      const mark = e.ok ? '✓' : e.ok === false ? '✕' : '…';
      const words = e.ok ? 'solved' : e.ok === false ? 'missed' : 'not answered';
      const inner = `<b aria-hidden="true">${mark}</b><small>${e.p.rating}</small>`;
      const label = `Puzzle ${i + 1}, rated ${e.p.rating}, ${words}`;
      return open && !e.ok
        ? `<button class="sp-tile ${e.ok === false ? 'miss' : 'open'}" data-i="${i}" aria-label="${label}. Try it again">${inner}</button>`
        : `<span class="sp-tile ${e.ok ? 'ok' : e.ok === false ? 'miss' : 'open'}" role="img" aria-label="${label}">${inner}</span>`;
    }).join('');
  }

  renderSetup() {
    const { learn } = this.ctx;
    $('sp-kinds').innerHTML = SPEED_KINDS.map((k) => {
      const best = speedBest(learn, k.id);
      return `<button class="level ${k.id === this.s.kind ? 'active' : ''}" data-kind="${k.id}" aria-pressed="${k.id === this.s.kind}">
        <span class="lv-rating">${k.ms ? `${k.ms / 60000} min` : '∞'}</span><span class="lv-name">${k.name}</span>
        <span class="lv-blurb">${k.blurb}</span><span class="rec">${best ? `Best ${best}` : ''}</span></button>`;
    }).join('');
    $('sp-start').textContent = `Start ${kindOf(this.s.kind).name.toLowerCase()}`;
  }

  /** The strip above the board: puzzles solved, misses left, and the clock. */
  renderHud() {
    const r = this.run || this.done;
    const k = kindOf(r?.kind || this.s.kind);
    const misses = r?.misses || 0;
    $('sp-score').textContent = r?.score || 0;
    $('sp-lives').innerHTML = Array.from({ length: MISSES }, (_, i) => star(i < MISSES - misses)).join('');
    $('sp-lives').setAttribute('aria-label', `${MISSES - misses} of ${MISSES} misses left`);
    $('sp-clock').classList.toggle('active', Boolean(this.run));
    $('sp-time-label').textContent = k.ms ? 'Time' : 'Puzzle';
    this.renderClock();
  }

  renderClock() {
    const r = this.run || this.done;
    const k = kindOf(r?.kind || this.s.kind);
    const el = $('sp-time');
    if (!k.ms) {
      el.textContent = r ? Math.max(1, r.list.length + (this.run ? 1 : 0)) : '1';
      $('sp-clock').classList.remove('low');
      return;
    }
    const left = r ? r.left : k.ms;
    el.textContent = formatClock(left);
    $('sp-clock').classList.toggle('low', Boolean(this.run) && left <= LOW_MS);
  }

  bind() {
    $('sp-kinds').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-kind]');
      if (!btn) return;
      this.s.kind = btn.dataset.kind;
      this.ctx.save();
      this.render();
      this.atRest();
    });
    $('sp-start').addEventListener('click', () => this.start());
    $('sp-stop').addEventListener('click', () => this.finish('stopped'));
    $('sp-again').addEventListener('click', () => { this.choose(this.done.kind); this.start(); });
    $('sp-other').addEventListener('click', () => { this.done = null; this.render(); this.atRest(); });
    $('sp-list').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-i]');
      if (btn) this.ctx.review(this.done.list[Number(btn.dataset.i)].p);
    });
    setInterval(() => this.tick(), 100);
    document.addEventListener('visibilitychange', () => this.onVisibility(document.hidden));
  }
}
