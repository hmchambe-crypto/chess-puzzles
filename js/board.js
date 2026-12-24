// A small touch-friendly chess board. It draws squares and pieces, animates
// moves, and turns taps or drags into move requests. It knows nothing about
// the rules: the caller passes legal destinations in and gets moves out.
//
// The squares lie on a plate that can be tilted back (see projection.js). The
// pieces are not on the plate: they stand upright in front of it.

import { Projection } from './projection.js';
import { Effects } from './effects.js';

const FILES = 'abcdefgh';

// How a piece image sits on its square: image width in squares, how far down
// the image the piece touches the board, and where in the square that point goes.
const FLAT_ART = { size: 1, baseY: 0.5 };
const FLAT_ART_UPRIGHT = { size: 1, baseY: 0.84 };
const STANDING_ON_FLAT = { shrink: 0.73, foot: 0.8 };

// Height of each piece above its foot, in squares, for touches on its upper part.
const HEIGHTS = { K: 1.2, Q: 1.05, B: 0.92, N: 0.8, R: 0.82, P: 0.62 };

const SLIDE_MS = 330;
const KNIGHT_MS = 420;
const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');

export class Board {
  /**
   * @param {HTMLElement} el
   * @param {object} opts
   * @param {(sq: string) => string[]} opts.destsFor  legal target squares for the piece on sq
   * @param {(from: string, to: string) => void} opts.onMove
   * @param {(sq: string) => string} opts.pieceUrl     image URL for a piece code like "wK"
   * @param {(sq: string) => void} [opts.onTap]       called for every tap while in tap mode
   */
  constructor(el, opts) {
    this.el = el;
    this.opts = opts;
    this.orientation = 'w';
    this.position = {};   // square -> piece code ("wK")
    this.pieceEls = {};   // square -> element
    this.squareEls = {};
    this.selected = null;
    this.interactive = false;
    this.tapMode = false;
    this.marks = { last: [], check: null, hint: [], wrong: [], right: [] };
    this.drag = null;
    this.userShapes = [];  // arrows/circles you draw: { from, to } (from === to is a circle)
    this.autoShapes = [];  // arrows the app draws: { from, to, color }
    this.drawing = null;
    this.view = { tilt: false, effects: true, standing: null, glow: null };
    this.proj = new Projection(false);
    this.dropped = null;   // square a dragged piece was just dropped on
    this.pending = [];     // effects waiting for a piece to land
    this.leaving = [];     // captured pieces still on their way out
    this.buildSquares();
    this.effects = new Effects(el);
    this.bindPointer();
    new ResizeObserver(() => this.updateSize()).observe(el);
  }

  /**
   * @param {object} view
   * @param {boolean} view.tilt      show the board tilted in 3D
   * @param {boolean} view.effects   hops, chips, rings
   * @param {{size:number, baseY:number}|null} view.standing  set for piece art drawn standing up
   * @param {{white:string, black:string, check:string}|null} view.glow  light colors, for boards that glow
   */
  setView(view) {
    this.view = { ...this.view, ...view };
    this.effects.glow = this.view.glow;
    this.proj = new Projection(this.view.tilt);
    this.el.classList.toggle('tilt', this.view.tilt);
    this.el.classList.toggle('upright', this.view.tilt || Boolean(this.view.standing));
    this.el.classList.toggle('standing', Boolean(this.view.standing));
    document.documentElement.style.setProperty('--board-ratio', this.proj.ratio.toFixed(4));
    this.updateSize();
  }

  get animated() {
    return this.view.effects && !reducedMotion?.matches;
  }

  /** The art's size and foot, for the current mix of board view and piece set. */
  art() {
    const { tilt, standing } = this.view;
    if (!standing) return tilt ? { ...FLAT_ART_UPRIGHT, foot: 0.62 } : { ...FLAT_ART, foot: 0.5 };
    if (tilt) return { ...standing, foot: 0.54 };
    return { size: standing.size * STANDING_ON_FLAT.shrink, baseY: standing.baseY, foot: STANDING_ON_FLAT.foot };
  }

  updateSize() {
    if (!this.el.clientWidth) return;
    const p = this.proj;
    p.resize(this.el.clientWidth);
    document.documentElement.style.setProperty('--sq', `${p.cell}px`);
    const art = this.art();
    this.el.style.setProperty('--art', `${art.size * p.cell}px`);
    this.el.style.setProperty('--art-base', art.baseY);
    for (const layer of [this.plane, this.svg]) {
      Object.assign(layer.style, {
        width: `${p.side}px`,
        height: `${p.side}px`,
        left: `${p.cx - p.side / 2}px`,
        top: `${p.cy - p.side / 2}px`,
        transform: p.tilted ? `perspective(${p.perspective}px) rotateX(${p.angle}deg)` : 'none',
      });
    }
    const rim = p.frame * 8;
    const [left, bottom] = p.project(-rim, 8 + rim);
    Object.assign(this.edge.style, { left: `${left}px`, top: `${bottom - 1}px`, width: `${p.width - 2 * left}px`, height: `${p.edge * p.side}px` });
    this.el.classList.add('still');
    for (const [sq, el] of Object.entries(this.pieceEls)) this.placeEl(el, sq);
    void this.el.offsetWidth;  // apply the new places before transitions come back
    this.el.classList.remove('still');
  }

  buildSquares() {
    this.el.innerHTML = '';
    this.squareEls = {};
    this.pieceEls = {};
    this.plane = document.createElement('div');
    this.plane.className = 'plane';
    this.edge = document.createElement('div');
    this.edge.className = 'edge';
    this.el.append(this.edge, this.plane);
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const sq = FILES[f] + (r + 1);
        const div = document.createElement('div');
        div.className = 'square ' + ((f + r) % 2 === 0 ? 'dark' : 'light');
        div.dataset.sq = sq;
        this.squareEls[sq] = div;
        this.plane.appendChild(div);
      }
    }
    this.layoutSquares();
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('class', 'shapes');
    this.svg.setAttribute('viewBox', '0 0 8 8');
    this.el.appendChild(this.svg);
  }

  /** Square name -> [x, y] in board cells from the top-left, honouring orientation. */
  cell(sq) {
    const f = FILES.indexOf(sq[0]);
    const r = Number(sq[1]) - 1;
    return this.orientation === 'w' ? [f, 7 - r] : [7 - f, r];
  }

  layoutSquares() {
    for (const [sq, div] of Object.entries(this.squareEls)) {
      const [x, y] = this.cell(sq);
      div.style.left = `${x * 12.5}%`;
      div.style.top = `${y * 12.5}%`;
      div.querySelectorAll('.coord').forEach((c) => c.remove());
      if (y === 7) div.insertAdjacentHTML('beforeend', `<span class="coord file">${sq[0]}</span>`);
      if (x === 0) div.insertAdjacentHTML('beforeend', `<span class="coord rank">${sq[1]}</span>`);
    }
  }

  setOrientation(color) {
    if (color === this.orientation) return;
    this.orientation = color;
    this.layoutSquares();
    for (const [sq, el] of Object.entries(this.pieceEls)) this.placeEl(el, sq);
    this.renderShapes();
  }

  // ---------- Arrows and circles ----------

  /** Arrows the app shows, e.g. for "the idea": [{ from, to, color }]. */
  setAutoShapes(shapes) {
    this.autoShapes = shapes || [];
    this.renderShapes();
  }

  clearUserShapes() {
    if (!this.userShapes.length) return;
    this.userShapes = [];
    this.renderShapes();
  }

  toggleUserShape(from, to) {
    const i = this.userShapes.findIndex((s) => s.from === from && s.to === to);
    if (i >= 0) this.userShapes.splice(i, 1);
    else this.userShapes.push({ from, to });
    this.renderShapes();
  }

  renderShapes(preview) {
    const COLORS = { user: '#15781b', blue: '#2f7bff', red: '#e0403a', orange: '#f08a24' };
    const parts = [];
    const defs = new Set();
    const shapes = [
      ...this.autoShapes.map((s) => ({ ...s, color: s.color || 'blue' })),
      ...this.userShapes.map((s) => ({ ...s, color: 'user' })),
      ...(preview ? [{ ...preview, color: 'user', preview: true }] : []),
    ];
    for (const s of shapes) {
      const col = COLORS[s.color] || s.color;
      const op = s.preview ? 0.5 : 0.8;
      const [x1, y1] = this.cell(s.from).map((v) => v + 0.5);
      if (s.from === s.to) {
        parts.push(`<circle cx="${x1}" cy="${y1}" r="0.44" fill="none" stroke="${col}" stroke-width="0.07" opacity="${op}"/>`);
        continue;
      }
      const [x2, y2] = this.cell(s.to).map((v) => v + 0.5);
      const id = 'ah-' + s.color;
      defs.add(`<marker id="${id}" orient="auto" markerWidth="4" markerHeight="4" refX="2.05" refY="2"><path d="M0,0 V4 L3,2 Z" fill="${col}"/></marker>`);
      // Stop short so the head ends inside the target square.
      const len = Math.hypot(x2 - x1, y2 - y1);
      const ex = x2 - ((x2 - x1) / len) * 0.3, ey = y2 - ((y2 - y1) / len) * 0.3;
      parts.push(`<line x1="${x1}" y1="${y1}" x2="${ex}" y2="${ey}" stroke="${col}" stroke-width="0.16" stroke-linecap="round" marker-end="url(#${id})" opacity="${op}"/>`);
    }
    const beams = [...this.svg.querySelectorAll('.beam')];
    this.svg.innerHTML = `<defs>${[...defs].join('')}</defs>${parts.join('')}`;
    this.svg.append(...beams);
  }

  placeEl(el, sq) {
    const [x, y] = this.cell(sq);
    this.placeAt(el, x + 0.5, y + this.art().foot);
    el.style.zIndex = 10 + y;  // nearer pieces cover the ones behind them
  }

  /** Puts a piece's foot on a board point, given in cells from the top-left. */
  placeAt(el, u, v) {
    const [x, y, s] = this.proj.project(u, v);
    el.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
  }

  makePieceEl(code, sq) {
    const el = document.createElement('div');
    el.className = 'piece';
    el.dataset.code = code;
    el.innerHTML = '<div class="shade"></div><div class="lift"></div>';
    const img = document.createElement('img');
    img.src = this.opts.pieceUrl(code);
    img.alt = code;
    img.draggable = false;
    el.lastChild.appendChild(img);
    el.style.transition = 'none';
    this.placeEl(el, sq);
    this.el.appendChild(el);
    // Re-enable transitions after the first frame so new pieces don't slide in.
    requestAnimationFrame(() => requestAnimationFrame(() => (el.style.transition = '')));
    return el;
  }

  /** Re-draws all piece images (used when the piece set changes). */
  refreshPieceImages() {
    for (const el of Object.values(this.pieceEls)) {
      el.querySelector('img').src = this.opts.pieceUrl(el.dataset.code);
    }
    if (this.promoEl) this.promoEl.querySelectorAll('img').forEach((img) => (img.src = this.opts.pieceUrl(img.dataset.code)));
  }

  /**
   * Sync the drawn pieces with a position (square -> code). Pieces that moved
   * hop to their new square; captured pieces are knocked off when they land.
   * @param {Record<string,string>} position
   * @param {{from:string,to:string}} [move] hint for which piece moved
   */
  setPosition(position, move) {
    const dropped = this.dropped;
    this.dropped = null;
    const codes = Object.entries(position);
    if (codes.length === Object.keys(this.pieceEls).length && codes.every(([sq, c]) => this.pieceEls[sq]?.dataset.code === c)) {
      // Nothing changed, so let running effects finish.
      for (const [sq, el] of Object.entries(this.pieceEls)) this.placeEl(el, sq);
      this.renderShapes();
      this.select(null);
      return;
    }
    this.stopEffects();
    const old = this.pieceEls;
    const next = {};
    const orphans = [];
    const used = new Set();
    let mover = null;

    // The piece that just moved goes first so it wins over look-alikes.
    if (move && old[move.from] && position[move.to] && old[move.from].dataset.code[0] === position[move.to][0]) {
      const el = old[move.from];
      mover = el;
      if (el.dataset.code !== position[move.to]) {
        // Promotion: swap the image as it slides.
        el.dataset.code = position[move.to];
        el.querySelector('img').src = this.opts.pieceUrl(el.dataset.code);
      }
      next[move.to] = el;
      used.add(move.from);
    }
    for (const [sq, el] of Object.entries(old)) {
      if (used.has(sq)) continue;
      if (!next[sq] && position[sq] === el.dataset.code) {
        next[sq] = el;
      } else {
        orphans.push([sq, el]);
      }
    }
    for (const [sq, code] of Object.entries(position)) {
      if (next[sq]) continue;
      const i = orphans.findIndex(([, el]) => el.dataset.code === code);
      if (i >= 0) {
        next[sq] = orphans[i][1];
        orphans.splice(i, 1);
      } else {
        next[sq] = this.makePieceEl(code, sq);
      }
    }
    for (const [sq, el] of Object.entries(next)) this.placeEl(el, sq);
    if (mover && this.animated) {
      this.playEffects(mover, move, orphans, next, dropped === move.to);
    } else {
      for (const [, el] of orphans) this.fadeOut(el);
    }
    this.pieceEls = next;
    this.position = { ...position };
    if (move) this.userShapes = [];
    this.renderShapes();
    this.select(null);
  }

  fadeOut(el) {
    this.leaving.push(el);
    el.classList.add('fading');
    setTimeout(() => el.remove(), 250);
  }

  // ---------- Effects ----------

  /** How long until a move about to be drawn lands, in ms, so its sound can match. */
  landingDelay(move) {
    if (!move || !this.animated || this.dropped === move.to) return 0;
    return (move.piece === 'n' ? KNIGHT_MS : SLIDE_MS) * 0.88;
  }

  later(ms, fn) {
    if (ms <= 0) fn();
    else this.pending.push(setTimeout(fn, ms));
  }

  stopEffects() {
    this.pending.forEach(clearTimeout);
    this.pending = [];
    this.leaving.forEach((el) => el.remove());
    this.leaving = [];
    this.effects.clear();
    for (const el of Object.values(this.pieceEls)) el.classList.remove('toppled', 'airborne');
  }

  playEffects(el, move, captured, next, wasDropped) {
    const ms = move.piece === 'n' ? KNIGHT_MS : SLIDE_MS;
    const land = wasDropped ? 0 : ms * 0.88;
    const [, fromRow] = this.cell(move.from);
    const [, toRow] = this.cell(move.to);

    if (!wasDropped) {
      // Travel in an arc. Knights jump, everything else is lifted a little.
      const height = this.proj.cell * (move.piece === 'n' ? 0.75 : 0.22);
      el.style.setProperty('--move-ms', `${ms}ms`);
      el.style.zIndex = 10 + Math.max(fromRow, toRow);
      el.classList.add('airborne');
      el.querySelector('.lift').animate([
        { transform: 'translateY(0)', easing: 'ease-out' },
        { transform: `translateY(${-height}px)`, offset: 0.45, easing: 'ease-in' },
        { transform: 'translateY(0)', offset: 0.88 },
        { transform: `translateY(${-height * 0.07}px)`, offset: 0.94 },
        { transform: 'translateY(0)' },
      ], { duration: ms });
      this.later(ms, () => {
        el.classList.remove('airborne');
        el.style.zIndex = 10 + toRow;
      });
    }
    this.leaving.push(...captured.map(([, c]) => c));
    const { glow } = this.view;
    if (glow) this.beam(move.from, move.to, move.color === 'w' ? glow.white : glow.black, land + 450);

    this.later(land, () => {
      this.effects.ring(this.squareEls[move.to], captured.length ? 'capture' : 'land', move.color);
      if (glow) this.burstAt(move.to, { kind: move.color, count: 10, power: 0.7 });
      for (const [sq, c] of captured) this.knockOff(sq, c, move);
      if (move.promotion) {
        this.effects.ring(this.squareEls[move.to], 'promote');
        this.burstAt(move.to, { kind: 'gold', count: 30, power: 1.15 });
      }
      const san = move.san || '';
      if (/[+#]/.test(san)) {
        const enemy = (move.color === 'w' ? 'b' : 'w') + 'K';
        const king = Object.entries(next).find(([, k]) => k.dataset.code === enemy);
        if (king && glow && this.attacks(next, move.to, king[0])) this.beam(move.to, king[0], glow.check, 1100);
        if (king) this.strikeKing(king[0], king[1], san.includes('#'));
      }
    });
  }

  beam(from, to, color, ms) {
    const mid = (sq) => this.cell(sq).map((v) => v + 0.5);
    this.effects.beam(this.svg, mid(from), mid(to), color, ms);
  }

  /** Does the piece on `from` hit `to`? Tells a direct check from a discovered one. */
  attacks(pieces, from, to) {
    const type = pieces[from]?.dataset.code[1];
    const dx = FILES.indexOf(to[0]) - FILES.indexOf(from[0]);
    const dy = to[1] - from[1];
    const ax = Math.abs(dx);
    const ay = Math.abs(dy);
    if (type === 'N') return ax * ay === 2;
    if (type === 'P') return ax === 1 && ay === 1;
    const straight = ax === 0 || ay === 0;
    if (!(straight && 'RQ'.includes(type)) && !(ax === ay && 'BQ'.includes(type))) return false;
    for (let i = 1; i < Math.max(ax, ay); i++) {
      if (pieces[FILES[FILES.indexOf(from[0]) + Math.sign(dx) * i] + (Number(from[1]) + Math.sign(dy) * i)]) return false;
    }
    return true;
  }

  burstAt(sq, opts) {
    const [x, y] = this.cell(sq);
    const [px, py, s] = this.proj.project(x + 0.5, y + 0.5);
    const unit = this.proj.cell * s;
    this.effects.burst(px, py - unit * 0.25, unit, opts);
  }

  /** A captured piece tips over and flies off, away from the piece that took it. */
  knockOff(sq, el, move) {
    const dir = this.cell(move.to)[0] >= this.cell(move.from)[0] ? 1 : -1;
    const c = this.proj.cell;
    el.classList.add('knocked');
    el.querySelector('.lift').animate([
      { transform: 'translate(0, 0) rotate(0)', opacity: 1, easing: 'ease-out' },
      { transform: `translate(${dir * c * 0.45}px, ${-c * 0.4}px) rotate(${dir * 50}deg)`, opacity: 1, offset: 0.45, easing: 'ease-in' },
      { transform: `translate(${dir * c * 0.85}px, ${c * 0.1}px) rotate(${dir * 115}deg)`, opacity: 0 },
    ], { duration: 420, fill: 'forwards' });
    setTimeout(() => el.remove(), 420);
    this.burstAt(sq, { kind: el.dataset.code[0] });
    this.el.animate([{ transform: 'none' }, { transform: `translateY(${c * 0.045}px)` }, { transform: 'none' }], { duration: 150 });
  }

  strikeKing(sq, el, mate) {
    const c = this.proj.cell;
    this.effects.ring(this.squareEls[sq], 'check');
    this.later(170, () => this.effects.ring(this.squareEls[sq], 'check'));
    el.querySelector('.lift').animate(
      [0, -0.07, 0.07, -0.05, 0.04, 0].map((d) => ({ transform: `translateX(${d * c}px) rotate(${d * 60}deg)` })),
      { duration: 380 },
    );
    if (mate) this.later(420, () => {
      el.classList.add('toppled');
      this.later(330, () => {
        this.effects.ring(this.squareEls[sq], 'land');
        this.burstAt(sq, { kind: 'gold', count: 36, power: 1.2 });
      });
    });
  }

  setMarks(marks) {
    this.marks = { ...this.marks, ...marks };
    this.renderMarks();
  }

  renderMarks() {
    const mover = this.position[this.marks.last[1]]?.[0];
    for (const [sq, div] of Object.entries(this.squareEls)) {
      const last = this.marks.last.includes(sq);
      div.classList.toggle('last', last);
      div.classList.toggle('by-w', last && mover === 'w');
      div.classList.toggle('by-b', last && mover === 'b');
      div.classList.toggle('check', this.marks.check === sq);
      div.classList.toggle('hint', this.marks.hint.includes(sq));
      div.classList.toggle('wrong', this.marks.wrong.includes(sq));
      div.classList.toggle('right', this.marks.right.includes(sq));
      div.classList.toggle('selected', this.selected === sq);
      div.querySelectorAll('.dot, .ring').forEach((d) => d.remove());
    }
    if (this.selected) {
      for (const d of this.dests) {
        const mark = document.createElement('div');
        mark.className = this.position[d] ? 'ring' : 'dot';
        this.squareEls[d].appendChild(mark);
      }
    }
  }

  select(sq) {
    this.selected = sq;
    this.dests = sq ? this.opts.destsFor(sq) : [];
    for (const [s, el] of Object.entries(this.pieceEls)) el.classList.toggle('picked', s === sq);
    this.renderMarks();
  }

  setInteractive(on) {
    this.interactive = on;
    if (!on) {
      this.cancelDrag();
      this.select(null);
    }
  }

  /** In tap mode every tap reports its square (used by the square trainer). */
  setTapMode(on) {
    this.tapMode = on;
    if (on) this.setInteractive(false);
  }

  /** Pointer position -> board point in cells. */
  pointAt(clientX, clientY) {
    const rect = this.el.getBoundingClientRect();
    return this.proj.unproject(clientX - rect.left, clientY - rect.top);
  }

  squareAtPoint(u, v) {
    const x = Math.floor(u);
    const y = Math.floor(v);
    if (x < 0 || x > 7 || y < 0 || y > 7) return null;
    const f = this.orientation === 'w' ? x : 7 - x;
    const r = this.orientation === 'w' ? 7 - y : y;
    return FILES[f] + (r + 1);
  }

  squareAt(clientX, clientY) {
    return this.squareAtPoint(...this.pointAt(clientX, clientY));
  }

  /**
   * The square a tap is meant for. On the tilted board the top of a piece
   * covers the square behind it, so a tap there goes to the piece you see,
   * as long as `usable` says that square can be tapped.
   */
  pickSquare(clientX, clientY, usable) {
    const plain = this.squareAt(clientX, clientY);
    if (!this.view.tilt) return plain;
    const rect = this.el.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const [u, v] = this.proj.unproject(px, py);
    // Between two pieces you could mean, the upper half of a square is always its own.
    if (plain && v % 1 < 0.55 && this.position[plain] && usable(plain)) return plain;
    const front = this.squareAtPoint(u, v + 1);
    if (front && this.position[front] && usable(front)) {
      const [x, y] = this.cell(front);
      const [fx, fy, s] = this.proj.project(x + 0.5, y + this.art().foot);
      const unit = this.proj.cell * s;
      const height = this.view.standing ? HEIGHTS[this.position[front][1]] : 0.78;
      if (Math.abs(px - fx) < unit * 0.27 && fy - py < unit * height) return front;
    }
    return plain;
  }

  bindPointer() {
    this.el.addEventListener('pointerdown', (e) => this.onDown(e));
    this.el.addEventListener('pointermove', (e) => this.onMoveEvt(e));
    this.el.addEventListener('pointerup', (e) => this.onUp(e));
    this.el.addEventListener('pointercancel', () => {
      this.cancelDrag();
      if (this.drawing) { this.drawing = null; this.renderShapes(); }
    });
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Apple Pencil, or a right-click / two-finger click on a trackpad, draws. */
  isDrawPointer(e) {
    return e.pointerType === 'pen' || e.button === 2;
  }

  onDown(e) {
    if (!this.promoEl && !this.tapMode && this.isDrawPointer(e)) {
      const sq = this.squareAt(e.clientX, e.clientY);
      if (!sq) return;
      e.preventDefault();
      this.cancelDrag();
      try { this.el.setPointerCapture(e.pointerId); } catch { /* synthetic or finished pointer */ }
      this.drawing = { from: sq, to: sq, pointerId: e.pointerId };
      this.renderShapes(this.drawing);
      return;
    }
    if (!this.tapMode && (e.button === undefined || e.button === 0)) this.clearUserShapes();
    if (this.tapMode) {
      const sq = this.squareAt(e.clientX, e.clientY);
      if (sq && (e.button === undefined || e.button === 0)) this.opts.onTap?.(sq);
      return;
    }
    if (!this.interactive || this.promoEl || (e.button !== undefined && e.button !== 0)) return;
    const isDest = (s) => Boolean(this.selected) && this.dests.includes(s);
    const sq = this.pickSquare(e.clientX, e.clientY, (s) => isDest(s) || this.opts.destsFor(s).length > 0);
    if (!sq) return;
    // Tap on a highlighted destination completes a tap-tap move.
    if (this.selected && this.dests.includes(sq)) {
      const from = this.selected;
      this.select(null);
      this.opts.onMove(from, sq);
      return;
    }
    const dests = this.opts.destsFor(sq);
    if (!this.position[sq] || dests.length === 0) {
      this.select(null);
      return;
    }
    const wasSelected = this.selected === sq;
    this.select(sq);
    const el = this.pieceEls[sq];
    if (!el) return;
    this.el.setPointerCapture(e.pointerId);
    const [x, y] = this.cell(sq);
    const [u, v] = this.pointAt(e.clientX, e.clientY);
    // On the flat board the piece centers under the finger. On the tilted one it
    // keeps the spot where you grabbed it, which may be its head.
    const grab = this.view.tilt ? [u - x - 0.5, v - y - 0.5] : [0, 0];
    this.drag = { sq, el, wasSelected, grab, startX: e.clientX, startY: e.clientY, moved: false };
  }

  onMoveEvt(e) {
    if (this.drawing) {
      const sq = this.squareAt(e.clientX, e.clientY);
      if (sq && sq !== this.drawing.to) {
        this.drawing.to = sq;
        this.renderShapes(this.drawing);
      }
      return;
    }
    const d = this.drag;
    if (!d) return;
    const dist = Math.hypot(e.clientX - d.startX, e.clientY - d.startY);
    if (!d.moved && dist < 6) return;
    d.moved = true;
    d.el.classList.add('dragging');
    const [u, v] = this.dragPoint(e);
    this.placeAt(d.el, u, v + this.art().foot - 0.5);
    this.markOver(this.squareAtPoint(u, v));
  }

  /** Where on the board the center of the dragged piece's square is. */
  dragPoint(e) {
    const [u, v] = this.pointAt(e.clientX, e.clientY);
    return [u - this.drag.grab[0], v - this.drag.grab[1]];
  }

  /** Lights up the square a dragged piece would land on. */
  markOver(sq) {
    if (sq && !this.dests.includes(sq)) sq = null;
    if (this.over === sq) return;
    this.squareEls[this.over]?.classList.remove('over');
    this.squareEls[sq]?.classList.add('over');
    this.over = sq;
  }

  onUp(e) {
    if (this.drawing) {
      const { from, to } = this.drawing;
      this.drawing = null;
      this.toggleUserShape(from, to);
      return;
    }
    const d = this.drag;
    if (!d) return;
    const target = this.squareAtPoint(...this.dragPoint(e));
    this.drag = null;
    this.markOver(null);
    d.el.classList.remove('dragging');
    if (d.moved && target && target !== d.sq && this.dests.includes(target)) {
      // Drop the piece where the finger is, without a slide-back animation.
      d.el.style.transition = 'none';
      this.placeEl(d.el, target);
      requestAnimationFrame(() => (d.el.style.transition = ''));
      this.select(null);
      this.dropped = target;
      this.opts.onMove(d.sq, target);
      return;
    }
    this.placeEl(d.el, d.sq);
    // Tapping a selected piece again deselects it.
    if (!d.moved && d.wasSelected) this.select(null);
  }

  cancelDrag() {
    if (!this.drag) return;
    this.markOver(null);
    this.drag.el.classList.remove('dragging');
    this.placeEl(this.drag.el, this.drag.sq);
    this.drag = null;
  }

  /** Shows a promotion picker and resolves with 'q' | 'r' | 'b' | 'n', or null if cancelled. */
  askPromotion(color) {
    return new Promise((resolve) => {
      const wrap = document.createElement('div');
      wrap.className = 'promo';
      const row = document.createElement('div');
      row.className = 'promo-row';
      for (const p of ['q', 'r', 'b', 'n']) {
        const btn = document.createElement('button');
        const code = color + p.toUpperCase();
        btn.innerHTML = `<img data-code="${code}" src="${this.opts.pieceUrl(code)}" alt="${p}">`;
        btn.addEventListener('pointerdown', (e) => {
          e.stopPropagation();
          close(p);
        });
        row.appendChild(btn);
      }
      wrap.appendChild(row);
      wrap.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        close(null);
      });
      const close = (v) => {
        wrap.remove();
        this.promoEl = null;
        this.closePromotion = null;
        resolve(v);
      };
      this.closePromotion = close;
      this.promoEl = wrap;
      this.el.appendChild(wrap);
    });
  }

  /** Closes the promotion choice, if it is open, without picking a piece. */
  cancelPromotion() {
    this.closePromotion?.(null);
  }
}
