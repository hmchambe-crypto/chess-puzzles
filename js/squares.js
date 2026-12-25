// "Learn the squares": a quick game for learning square names.
// Find it: a square name is shown, tap that square.
// Name it: a square lights up, pick (or say) its name.
// Squares come in groups, starting with the four in the center. The ones you
// get wrong come up more often, and the timer is off unless you turn it on.

import * as voice from './voice.js';
import { SQUARE_GROUPS } from './learn.js';
import { skill } from './skills.js';

const FILES = 'abcdefgh';
const ROUND_MS = 30000;
const ROUND = 10;  // squares in a round without the timer
const ALL = SQUARE_GROUPS.all64;

const $ = (id) => document.getElementById(id);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export class SquaresMode {
  constructor(ctx) {
    this.ctx = ctx;
    this.running = false;
    this.target = null;
    this.locked = false;
    this.timer = null;
    this.bind();
  }

  get s() {
    const st = this.ctx.state;
    st.squares ||= { game: 'find', side: 'w', coords: false, best: {} };
    st.squares.group ||= 'auto';
    st.squares.timer ??= false;
    return st.squares;
  }

  /** The group being learned: the chosen one, or the first that isn't finished. */
  group() {
    if (this.forced) return this.forced;
    return this.s.group === 'auto' ? this.ctx.learn.squareGroup() : this.s.group;
  }

  /** The next square: any in the group, but weak ones much more often. */
  pickSquare() {
    const { learn } = this.ctx;
    const pool = SQUARE_GROUPS[this.group()].filter((sq) => sq !== this.target);
    const weight = (sq) => 1 / (1 + learn.squareBox(sq)) ** 2;
    let roll = Math.random() * pool.reduce((sum, sq) => sum + weight(sq), 0);
    return pool.find((sq) => (roll -= weight(sq)) < 0) || pool.at(-1);
  }

  bestKey() {
    return `${this.s.game}-${this.s.side}`;
  }

  enter() {
    $('squares-panel').hidden = false;
    const b = this.ctx.board;
    b.setPosition({});
    b.setMarks({ last: [], check: null, hint: [], wrong: [], right: [] });
    b.setTapMode(true);
    b.setAutoShapes([]);
    b.setOrientation(this.s.side === 'b' ? 'b' : 'w');
    this.applyCoords();
    this.renderSetup();
    this.idle();
  }

  leave() {
    this.stopRound(false);
    $('squares-panel').hidden = true;
    this.ctx.board.setTapMode(false);
    this.ctx.board.setMarks({ hint: [], wrong: [], right: [] });
  }

  applyCoords() {
    $('board').classList.toggle('no-coords', !this.s.coords);
  }

  idle() {
    $('sq-setup').hidden = false;
    $('sq-play').hidden = true;
    const best = this.s.best[this.bestKey()] || 0;
    const g = skill(this.group());
    this.ctx.setStatus(`Squares: ${g.name}`, this.s.timer
      ? (best ? `Your best for this game: ${best}` : 'Get as many as you can in 30 seconds.')
      : `${ROUND} squares from ${g.what}. No timer.`, '');
  }

  // ----- Round -----

  /** A round without the timer, as one step of a longer practice. */
  startStep(group) {
    this.forced = group || null;
    this.start({ timer: false });
  }

  start({ timer = this.s.timer } = {}) {
    this.running = true;
    this.timed = timer;
    this.asked = 0;
    this.score = 0;
    this.misses = 0;
    this.streak = 0;
    this.missed = [];
    $('sq-next').hidden = true;
    $('sq-stop').hidden = false;
    $('sq-play').classList.toggle('untimed', !timer);
    $('sq-time-label').textContent = timer ? 'Time' : 'Square';
    this.endsAt = performance.now() + ROUND_MS;
    $('sq-setup').hidden = true;
    $('sq-play').hidden = false;
    scrollTo(0, 0);
    $('sq-result').hidden = true;
    $('sq-mic').hidden = !(this.s.game === 'name' && voice.supported);
    this.next();
    this.tick();
  }

  tick() {
    clearTimeout(this.timer);
    if (!this.running || !this.timed) return;
    const left = Math.max(0, this.endsAt - performance.now());
    $('sq-time').textContent = Math.ceil(left / 1000);
    $('sq-bar').style.width = `${(left / ROUND_MS) * 100}%`;
    if (left <= 0) return this.stopRound(true);
    this.timer = setTimeout(() => this.tick(), 200);
  }

  stopRound(showResult) {
    clearTimeout(this.timer);
    voice.stop();
    if (!this.running) return;
    this.running = false;
    this.ctx.board.setMarks({ hint: [], wrong: [], right: [] });
    $('sq-stop').hidden = true;
    const group = this.group();
    this.forced = null;
    if (!showResult) return;
    const key = this.bestKey();
    const prev = this.s.best[key] || 0;
    const record = this.timed && this.score > prev;
    if (record) this.s.best[key] = this.score;
    this.ctx.save();
    $('sq-prompt').textContent = '';
    $('sq-options').innerHTML = '';
    $('sq-mic').hidden = true;
    const missed = [...new Set(this.missed)];
    $('sq-result').hidden = false;
    $('sq-result').innerHTML = `
      <div class="big">${this.score}${this.timed ? '' : ` of ${this.score + this.misses}`}</div>
      <div>${this.timed ? (record ? 'New best score!' : `Best: ${Math.max(prev, this.score)}`) : `${skill(group).name}: ${this.ctx.learn.level(group)} of 5`}</div>
      ${missed.length ? `<div class="missed">Practise these: ${missed.map((m) => `<b>${m}</b>`).join(' ')}</div>` : ''}`;
    const inSession = this.ctx.stepDone('squares', this.misses === 0);
    $('sq-next').hidden = !inSession;
    $('sq-setup').hidden = inSession;
    this.renderSetup();
    this.ctx.setStatus(this.timed ? "Time's up!" : 'Round done', `You got ${this.score} right${this.misses ? ` and ${this.misses} wrong` : ''}.`, record ? 'good' : '');
  }

  next() {
    if (!this.timed && this.asked >= ROUND) return this.stopRound(true);
    this.asked++;
    const sq = this.pickSquare();
    this.target = sq;
    if (!this.timed) $('sq-time').textContent = `${this.asked}/${ROUND}`;
    this.locked = false;
    const side = this.s.side === 'both' ? pick(['w', 'b']) : this.s.side;
    this.ctx.board.setOrientation(side);
    this.ctx.board.setMarks({ wrong: [], right: [], hint: this.s.game === 'name' ? [sq] : [] });
    $('sq-score').textContent = this.score;
    if (this.s.game === 'find') {
      $('sq-prompt').textContent = sq;
      $('sq-options').innerHTML = '';
      this.ctx.setStatus('Tap this square', `Playing from ${side === 'w' ? "White's" : "Black's"} side`, 'turn');
    } else {
      $('sq-prompt').textContent = '?';
      const opts = new Set([sq]);
      // Mix in near-misses (same file or rank) so it can't be guessed by elimination.
      while (opts.size < 4) {
        const r = Math.random();
        const cand = r < 0.35 ? sq[0] + (1 + Math.floor(Math.random() * 8))
          : r < 0.7 ? pick(FILES) + sq[1] : pick(ALL);
        opts.add(cand);
      }
      $('sq-options').innerHTML = [...opts].sort(() => Math.random() - 0.5)
        .map((o) => `<button class="btn sq-opt" data-sq="${o}">${o}</button>`).join('');
      this.ctx.setStatus('Name the glowing square', `Playing from ${side === 'w' ? "White's" : "Black's"} side`, 'turn');
    }
  }

  answer(sq, el) {
    if (!this.running || this.locked) return;
    this.locked = true;
    const b = this.ctx.board;
    const ok = sq === this.target;
    for (const up of this.ctx.learn.answerSquare(this.target, ok)) this.ctx.levelUp(up.id, up.level);
    if (ok) {
      this.score++;
      this.streak++;
      b.setMarks({ hint: [], right: [this.target] });
      this.mark(el, 'right', '✓');
      $('sq-prompt').textContent = this.target;
      setTimeout(() => this.running && this.next(), 250);
    } else {
      this.misses++;
      this.streak = 0;
      this.missed.push(this.target);
      b.setMarks({ hint: [], right: [this.target], wrong: this.s.game === 'find' ? [sq] : [] });
      this.mark(el, 'wrong', '✕');
      $('sq-prompt').textContent = this.target;
      this.ctx.setStatus(`That was ${sq}`, `The answer is ${this.target}.`, 'bad');
      setTimeout(() => this.running && this.next(), 1100);
    }
    $('sq-score').textContent = this.score;
  }

  /** Colors the tapped answer and puts a sign on it, so it doesn't depend on the color. */
  mark(el, cls, sign) {
    if (!el) return;
    el.classList.add(cls);
    el.textContent = `${sign} ${el.dataset.sq}`;
  }

  onTap(sq) {
    if (!this.running) {
      // Outside a round, tapping a square just tells you its name.
      this.ctx.board.setMarks({ hint: [sq], right: [], wrong: [] });
      this.ctx.setStatus(sq, 'Tap Start when you are ready.', 'turn');
      return;
    }
    if (this.s.game === 'find') this.answer(sq);
  }

  async listen({ hold = false } = {}) {
    if (!this.running || this.locked || this.s.game !== 'name' || voice.isListening()) return;
    const btn = $('sq-mic');
    btn.classList.add('listening');
    try {
      const heard = await voice.listen({ hold });
      const options = [...document.querySelectorAll('.sq-opt')].map((b) => b.dataset.sq);
      const sq = voice.firstSquare(heard, options);
      if (sq) this.answer(sq, document.querySelector(`.sq-opt[data-sq="${sq}"]`));
      else this.ctx.setStatus(`Heard "${heard[0]}"`, 'Say a square like "e4".', 'bad');
    } catch (err) {
      if (err.message) this.ctx.setStatus('Voice', err.message, 'bad');
    } finally {
      btn.classList.remove('listening');
    }
  }

  // ----- Setup -----

  renderSetup() {
    const s = this.s;
    for (const btn of document.querySelectorAll('#sq-game button')) btn.classList.toggle('active', btn.dataset.v === s.game);
    for (const btn of document.querySelectorAll('#sq-side button')) btn.classList.toggle('active', btn.dataset.v === s.side);
    $('sq-coords').checked = s.coords;
    $('sq-timer').checked = s.timer;
    $('sq-start').textContent = s.timer ? 'Start 30-second round' : `Start (${ROUND} squares)`;
    const auto = this.ctx.learn.squareGroup();
    $('sq-group').innerHTML = [['auto', `Next up (${skill(auto).name})`], ...Object.keys(SQUARE_GROUPS).map((id) => [id, skill(id).name])]
      .map(([id, label]) => `<option value="${id}" ${id === s.group ? 'selected' : ''}>${label}${id === 'auto' ? '' : `, ${this.ctx.learn.level(id)} of 5`}</option>`).join('');
  }

  bind() {
    const seg = (id, key, after) => $(id).addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      this.s[key] = btn.dataset.v;
      this.ctx.save();
      this.stopRound(false);
      this.renderSetup();
      after?.();
      this.idle();
    });
    seg('sq-game', 'game', () => this.ctx.board.setMarks({ hint: [], right: [], wrong: [] }));
    seg('sq-side', 'side', () => this.ctx.board.setOrientation(this.s.side === 'b' ? 'b' : 'w'));
    $('sq-coords').addEventListener('change', (e) => {
      this.s.coords = e.target.checked;
      this.ctx.save();
      this.applyCoords();
    });
    $('sq-timer').addEventListener('change', (e) => {
      this.s.timer = e.target.checked;
      this.ctx.save();
      this.renderSetup();
      this.idle();
    });
    $('sq-group').addEventListener('change', (e) => {
      this.s.group = e.target.value;
      this.ctx.save();
      this.idle();
    });
    $('sq-next').addEventListener('click', () => this.ctx.next());
    $('sq-start').addEventListener('click', () => this.start());
    $('sq-stop').addEventListener('click', () => {
      const any = this.score + this.misses > 0;
      this.stopRound(any);
      if (!any) this.idle();
    });
    $('sq-options').addEventListener('click', (e) => {
      const btn = e.target.closest('.sq-opt');
      if (btn) this.answer(btn.dataset.sq, btn);
    });
    $('sq-mic').addEventListener('click', () => (voice.isListening() ? voice.stop() : this.listen()));
  }
}
