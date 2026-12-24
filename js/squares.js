// "Learn the squares": a quick game for learning square names.
// Find it: a square name is shown, tap that square.
// Name it: a square lights up, pick (or say) its name.

import * as voice from './voice.js';

const FILES = 'abcdefgh';
const ROUND_MS = 30000;
const ALL = [];
for (const f of FILES) for (let r = 1; r <= 8; r++) ALL.push(f + r);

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
    return st.squares;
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
    this.ctx.setStatus('Learn the squares', best ? `Your best for this game: ${best}` : 'Get as many as you can in 30 seconds.', '');
  }

  // ----- Round -----

  start() {
    this.running = true;
    this.score = 0;
    this.misses = 0;
    this.streak = 0;
    this.missed = [];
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
    if (!this.running) return;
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
    if (!showResult) return;
    const key = this.bestKey();
    const prev = this.s.best[key] || 0;
    const record = this.score > prev;
    if (record) this.s.best[key] = this.score;
    this.ctx.save();
    $('sq-prompt').textContent = '';
    $('sq-options').innerHTML = '';
    $('sq-mic').hidden = true;
    const missed = [...new Set(this.missed)];
    $('sq-result').hidden = false;
    $('sq-result').innerHTML = `
      <div class="big">${this.score}</div>
      <div>${record ? 'New best score!' : `Best: ${Math.max(prev, this.score)}`}</div>
      ${missed.length ? `<div class="missed">Practise these: ${missed.map((m) => `<b>${m}</b>`).join(' ')}</div>` : ''}`;
    $('sq-setup').hidden = false;
    this.ctx.setStatus("Time's up!", `You got ${this.score} right${this.misses ? ` and ${this.misses} wrong` : ''}.`, record ? 'good' : '');
  }

  next() {
    let sq;
    do sq = pick(ALL); while (sq === this.target);
    this.target = sq;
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
    $('sq-start').addEventListener('click', () => this.start());
    $('sq-stop').addEventListener('click', () => this.stopRound(true));
    $('sq-options').addEventListener('click', (e) => {
      const btn = e.target.closest('.sq-opt');
      if (btn) this.answer(btn.dataset.sq, btn);
    });
    $('sq-mic').addEventListener('click', () => (voice.isListening() ? voice.stop() : this.listen()));
  }
}
