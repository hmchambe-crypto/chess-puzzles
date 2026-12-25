// The statue heads beside a game: yours and the other player's. They follow the
// pieces and react to what happens, and there's a sheet to choose who they are.

import { Statue, FACES } from './statues/statue.js';
import { GODS } from './statues/gods.js';

const $ = (id) => document.getElementById(id);
const PHONE = matchMedia('(orientation: portrait) and (max-width: 560px), (orientation: landscape) and (max-height: 480px)');
const LANDS = 320;  // ms until a moved piece is down (js/board.js)
const WORTH = { p: 1, n: 3, b: 3, r: 5, q: 9 };

/**
 * How the two players take a move: [the one who moved, the other one, for how long].
 * Only what both can see on the board counts. A face must never give away that
 * a move was a mistake, least of all in a game with a friend.
 */
function feelings(chess, move, before) {
  if (chess.isCheckmate()) return ['laughing', 'sad'];
  if (chess.isGameOver()) return ['annoyed', 'annoyed'];
  if (move.promotion) return ['laughing', 'surprised', 3200];
  if (move.captured) {
    const tookBack = before?.captured && before.to === move.to;
    if (move.captured === 'q') return ['laughing', tookBack ? 'annoyed' : 'angry', 3600];
    if (tookBack) return ['smug', 'annoyed', 2400];
    return WORTH[move.captured] >= 3 ? ['happy', 'angry', 3000] : ['smug', 'annoyed', 2000];
  }
  if (chess.inCheck()) return ['smug', 'worried', 2600];
  if (move.san.startsWith('O')) return ['happy', 'calm', 1600];
  return null;
}

/** The statue of a player who hasn't picked one: always the same for the same player. */
function statueFor(id) {
  const all = Object.keys(GODS);
  return all[[...String(id)].reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) % 9973, 7) % all.length];
}

export class Heads {
  /** getSettings: the app's settings. save: stores them. onPick: you chose another statue for yourself. */
  constructor({ getSettings, save, board, onPick }) {
    Object.assign(this, { getSettings, save, board, onPick });
    this.game = null;
    this.timers = [];
    this.me = new Statue($('seat-me').querySelector('svg'), this.mine);
    this.them = new Statue($('seat-them').querySelector('svg'), this.coach);
    this.place();
    PHONE.addEventListener('change', () => this.place());
    this.bindSheet();
  }

  get mine() { return GODS[this.getSettings().statues.me] ? this.getSettings().statues.me : 'zeus'; }
  get coach() { return GODS[this.getSettings().statues.coach] ? this.getSettings().statues.coach : 'athena'; }

  /** On phones the heads stand beside the captured pieces, elsewhere at the top of the panel. */
  place() {
    const phone = PHONE.matches;
    $(phone ? 'material' : 'seats').prepend($('seat-me'));
    $(phone ? 'material' : 'seats').append($('seat-them'));
    // Phones have no room for the foot of the bust.
    for (const s of [this.me, this.them]) s.svg.setAttribute('viewBox', phone ? '-150 -212 300 340' : '-196 -262 392 482');
  }

  // ----- During a game -----

  /**
   * Shows the heads for a game as it stands now, or hides them with null. Call it
   * after anything changes: what's new since the last call is what they react to.
   * { id, color (yours), chess, moves, turn (null if nobody is to move), result ('w', 'b', 'draw', 'agreed' or null),
   *   undos, vs (the other player's name), player and statue (theirs; without them it's the coach) }
   */
  show(game) {
    if (!this.getSettings().heads) game = null;
    const was = this.game;
    this.game = game && { ...game, chess: null, moves: game.moves.length };
    $('seats').hidden = $('seat-me').hidden = $('seat-them').hidden = !game;
    document.body.classList.toggle('heads-on', Boolean(game));
    this.me.run(Boolean(game));
    this.them.run(Boolean(game));
    if (!game) return this.stop();

    this.dress(game);
    const count = game.moves.length;
    const same = was?.id === game.id;
    if (same && game.result && !was.result) this.end(game, count > was.moves ? LANDS : 0);
    else if (same && count > was.moves) this.react(game, LANDS);
    else if (same && count < was.moves) {
      this.settle(game);
      if (game.undos > was.undos) this.them.show('annoyed', 1600);
    } else if (!same) {
      this.relax();
      if (game.result) this.end(game, 0);
      else if (count) this.react(game, 700);  // what happened while you were away
      else this.settle(game);
    } else if (game.turn !== was.turn || (was.result && !game.result)) this.settle(game);
  }

  /** The right statues and names. */
  dress({ vs, player, statue }) {
    const theirs = player === undefined ? this.coach : GODS[statue] ? statue : statueFor(player);
    if (this.me.who !== this.mine) this.me.become(this.mine);
    if (this.them.who !== theirs) this.them.become(theirs);
    this.label($('seat-me'), 'You', this.mine, true);
    this.label($('seat-them'), vs, theirs, player === undefined);
  }

  label(seat, name, who, canChange) {
    const god = GODS[who];
    seat.querySelector('b').textContent = name;
    seat.querySelector('span').textContent = canChange ? `${god.name} ▾` : god.name;
    seat.disabled = !canChange;
    seat.setAttribute('aria-label', `${name}, as ${god.called || god.name}.${canChange ? ' Choose another statue' : ''}`);
  }

  stop() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }

  later(ms, fn) { this.timers.push(setTimeout(fn, ms)); }

  relax() {
    this.stop();
    for (const s of [this.me, this.them]) { s.lookAt(); s.rest = 'calm'; s.show('calm'); }
  }

  /** The head of the side to move starts to think: theirs at once, yours after a moment. */
  settle({ turn, color }) {
    this.stop();
    for (const s of [this.me, this.them]) { s.lookAt(); s.setRest('calm'); }
    if (turn) this.later(turn === color ? 3500 : 250, () => (turn === color ? this.me : this.them).setRest('thinking'));
  }

  /** Both look at the piece that moved, and show how they feel as it lands. */
  react(game, wait) {
    const [before, move] = game.chess.history({ verbose: true }).slice(-2);
    const last = move || before;
    this.settle(game);
    const felt = feelings(game.chess, last, move && before);
    this.later(Math.max(0, wait - LANDS), () => this.watch(last.to));
    if (!felt) return;
    const [mover, other] = last.color === game.color ? [this.me, this.them] : [this.them, this.me];
    this.later(wait, () => this.feel(mover, felt[0], other, felt[1], felt[2]));
  }

  end({ result, color }, wait) {
    this.settle({ turn: null });
    const mine = { draw: 'annoyed', agreed: 'happy' }[result] || (result === color ? 'laughing' : 'sad');
    const theirs = { laughing: 'sad', sad: 'laughing' }[mine] || mine;
    this.later(wait, () => this.feel(this.me, mine, this.them, theirs));
  }

  /** Without a time, the faces stay. */
  feel(a, faceA, b, faceB, ms) {
    for (const [s, face] of [[a, faceA], [b, faceB]]) {
      if (!ms) s.rest = face;
      s.show(face, ms);
    }
  }

  watch(square) {
    const r = this.board.squareEls[square]?.getBoundingClientRect();
    if (!r) return;
    for (const s of [this.me, this.them]) s.lookAt(r.left + r.width / 2, r.top + r.height / 2);
    this.later(1900, () => { this.me.lookAt(); this.them.lookAt(); });
  }

  // ----- Choosing -----

  bindSheet() {
    $('seat-me').addEventListener('click', () => this.open('me'));
    $('seat-them').addEventListener('click', () => this.open('coach'));
    $('statues-for').addEventListener('click', (e) => {
      const { v } = e.target.closest('button')?.dataset || {};
      if (v) this.open(v);
    });
    $('statue-choices').addEventListener('click', (e) => {
      const id = e.target.closest('.choice')?.dataset.id;
      if (id) this.pick(id);
    });
    $('statue-try').addEventListener('click', () => {
      const faces = Object.keys(FACES);
      this.preview(faces[(faces.indexOf(this.big.face) + 1) % faces.length]);
    });
    const close = () => { $('statues').hidden = true; this.big.run(false); };
    $('statues-close').addEventListener('click', close);
    $('statues').addEventListener('click', (e) => e.target === $('statues') && close());
  }

  /** side: 'me' or 'coach' */
  open(side) {
    this.side = side;
    if (!this.big) {
      this.big = new Statue($('statue-try').querySelector('svg'));
      this.big.svg.setAttribute('viewBox', '-196 -262 392 482');
      $('statue-choices').innerHTML = Object.entries(GODS).map(([id, god]) => `<button class="choice" data-id="${id}"><svg aria-hidden="true"></svg><span class="name">${god.name}</span></button>`).join('');
      for (const btn of $('statue-choices').children) new Statue(btn.firstChild, btn.dataset.id);
    }
    $('statues').hidden = false;
    this.big.run(true);
    this.renderSheet();
    this.preview('calm');
  }

  renderSheet() {
    const who = this.side === 'me' ? this.mine : this.coach;
    if (this.big.who !== who) this.big.become(who);
    $('statue-name').textContent = GODS[who].name;
    $('statue-title').textContent = GODS[who].title;
    for (const btn of $('statues-for').children) {
      btn.classList.toggle('active', btn.dataset.v === this.side);
      btn.setAttribute('aria-pressed', String(btn.dataset.v === this.side));
    }
    for (const btn of $('statue-choices').children) {
      btn.classList.toggle('active', btn.dataset.id === who);
      btn.setAttribute('aria-pressed', String(btn.dataset.id === who));
    }
  }

  preview(face) {
    this.big.show(face);
    $('statue-face').textContent = FACES[face].label;
  }

  pick(id) {
    const s = this.getSettings();
    s.statues = { ...s.statues, [this.side]: id };
    if (this.side === 'me') s.statues.unsent = true;  // until your account has it (js/friends.js)
    this.save();
    this.renderSheet();
    this.preview('happy');
    if (this.game) this.dress(this.game);
    if (this.side === 'me') this.onPick();
  }

  /** Your statue as your account has it: it may have been chosen on another device. */
  fromAccount(id) {
    const s = this.getSettings();
    if (s.statues.me === id && !s.statues.unsent) return;
    s.statues = { ...s.statues, me: id, unsent: false };
    this.save();
    if (this.game) this.dress(this.game);
  }
}
