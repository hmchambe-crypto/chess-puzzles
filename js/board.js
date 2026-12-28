// A small touch-friendly chess board. It draws squares and pieces, animates
// moves, and turns taps or drags into move requests. It knows nothing about
// the rules: the caller passes legal destinations in and gets moves out.
//
// The squares lie on a plate that can be tilted back (see projection.js). The
// pieces are not on the plate: they stand upright in front of it.

import { Projection } from './projection.js';
import { Effects } from './effects.js';
import { starArrow, starRing } from './star-arrows.js';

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
   * @param {(code: string) => {url:string, frames:number, step:number, cols:number}|null} [opts.pieceTurns]
   *   a picture of the piece from every side: `frames` views, `step` degrees apart, in rows of `cols`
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
    this.tap = null;       // a press that counts when it lifts: { sq, from?, x, y }
    this.before = null;    // what was selected and drawn before the current press
    this.view = { tilt: false, effects: true, standing: null, glow: null, island: false };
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
   * @param {{size:number, baseY:number, heights?:object}|null} view.standing  set for piece art drawn standing up.
   *   `heights`: how high each piece reaches above its foot, in squares, if not as high as the usual pieces
   * @param {{white:string, black:string, check:string}|null} view.glow  light colors, for boards that glow
   * @param {boolean} view.island  the board floats, with a clod of earth hanging under it
   */
  setView(view) {
    this.view = { ...this.view, ...view };
    this.effects.glow = this.view.glow;
    if (this.proj.tilted !== this.view.tilt) this.proj = new Projection(this.view.tilt);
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
      Object.assign(layer.style, { width: `${p.side}px`, height: `${p.side}px`, left: `${-p.side / 2}px`, top: `${-p.side / 2}px` });
    }
    this.applyCamera();
  }

  /** Turns the board to `yaw` and tilts it back by `tilt` degrees. */
  setCamera(yaw, tilt) {
    this.proj.setCamera(yaw, tilt);
    this.applyCamera();
  }

  /** Puts everything where the camera sees it. Runs on every frame of a turn. */
  applyCamera() {
    const p = this.proj;
    const transform = `translate(${p.cx}px, ${p.cy}px)${p.tilted
      ? ` scale(${p.zoom}) perspective(${p.perspective}px) rotateX(${p.angle}deg) rotateZ(${p.yaw}deg)` : ''}`;
    this.plane.style.transform = transform;
    this.svg.style.transform = transform;
    const light = `${180 - Math.round(p.yaw / 15) * 15}deg`;
    if (light !== this.light) this.plane.style.setProperty('--far', (this.light = light));
    const quarter = ((Math.round(p.yaw / 90) % 4) + 4) % 4;
    if (quarter !== this.quarter) {
      this.quarter = quarter;
      this.layoutSquares();
    }
    this.drawSides();
    this.el.classList.add('still');
    for (const [sq, el] of Object.entries(this.pieceEls)) this.placeEl(el, sq);
    this.placeBadge();
    cancelAnimationFrame(this.stillFrame);
    this.stillFrame = requestAnimationFrame(() => { this.stillFrame = requestAnimationFrame(() => this.el.classList.remove('still')); });
  }

  /** The sides of the board that face the viewer. */
  drawSides() {
    const p = this.proj;
    if (!p.tilted) return;
    const a = -p.frame * 8;
    const b = 8 - a;
    const corners = [[a, a], [b, a], [b, b], [a, b]];
    let out = '';
    corners.forEach((from, i) => {
      const to = corners[(i + 1) % 4];
      const facing = p.depth((from[0] + to[0]) / 2, (from[1] + to[1]) / 2) / (4 - a);
      if (facing < 0.01) return;
      const [x1, y1, s1] = p.project(...from);
      const [x2, y2, s2] = p.project(...to);
      const t = p.edge * p.side;
      if (this.view.island) out += this.earth(from, to, i, facing);
      const quad = (h) => `${x1},${y1 - 1} ${x2},${y2 - 1} ${x2},${y2 + t * s2 * h} ${x1},${y1 + t * s1 * h}`;
      out += `<polygon points="${quad(1.5)}" fill="rgba(0,0,0,.35)"/><polygon points="${quad(1)}" style="fill:color-mix(in srgb, var(--rim) ${Math.round(10 + 70 * facing)}%, var(--rim-dark))"/>`;
    });
    this.sides.innerHTML = out;
  }

  /**
   * The earth hanging under one side of a floating board: deepest in the middle of the side,
   * with a ragged lower edge that stays the same from frame to frame.
   */
  earth(from, to, side, facing) {
    const p = this.proj;
    const N = 28;
    const top = [], low = [], mid = [];
    for (let i = 0; i <= N; i++) {
      const k = i / N;
      const [x, y, s] = p.project(from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k);
      const rough = Math.sin(i * 12.9898 + side * 78.233) * 43758.5453;
      const jag = rough - Math.floor(rough);  // 0 to 1, fixed for each point
      const hang = (0.034 + (0.062 + 0.026 * jag) * Math.sin(Math.PI * k) ** 0.7 + (i % N ? 0.014 * jag : 0)) * p.lean * p.side * s;
      top.push(`${x},${y - 1}`);
      low.push(`${x},${y + hang}`);
      mid.push(`${x},${y + hang * (0.34 + 0.12 * jag)}`);
    }
    const shade = Math.round(25 + 60 * facing);
    return `<polygon points="${top.join(' ')} ${low.reverse().join(' ')}" style="fill:color-mix(in srgb, #7a5230 ${shade}%, #2c1b10)"/>`
      + `<polygon points="${top.join(' ')} ${mid.reverse().join(' ')}" style="fill:color-mix(in srgb, #9a6b3f ${shade}%, #3a2415)"/>`;
  }

  buildSquares() {
    this.el.innerHTML = '';
    this.squareEls = {};
    this.pieceEls = {};
    this.quarter = 0;
    this.plane = document.createElement('div');
    this.plane.className = 'plane';
    this.sides = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.sides.setAttribute('class', 'sides');
    this.el.append(this.sides, this.plane);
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
      div.querySelectorAll('.coords').forEach((c) => c.remove());
      // Letters and numbers go on the two sides nearest the viewer, the right way up.
      const q = this.quarter;
      const [front, left] = [[y === 7, x === 0], [x === 7, y === 7], [y === 0, x === 7], [x === 0, y === 0]][q];
      const [a, b] = q % 2 ? [sq[1], sq[0]] : [sq[0], sq[1]];
      if (front || left) {
        div.insertAdjacentHTML('beforeend', `<div class="coords" style="transform:rotate(${-90 * q}deg)">${front ? `<span class="coord file">${a}</span>` : ''}${left ? `<span class="coord rank">${b}</span>` : ''}</div>`);
      }
    }
  }

  setOrientation(color) {
    if (color === this.orientation) return;
    this.orientation = color;
    this.layoutSquares();
    for (const [sq, el] of Object.entries(this.pieceEls)) this.placeEl(el, sq);
    this.placeBadge();
    this.renderShapes();
  }

  // ---------- Arrows and circles ----------

  /** Arrows the app shows, e.g. for "the idea": [{ from, to, color, star? }]. star draws them as constellations. */
  setAutoShapes(shapes) {
    this.autoShapes = shapes || [];
    this.shapesAt = performance.now();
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
      if (s.star) {
        const age = this.animated ? performance.now() - this.shapesAt - (s.after || 0) : Infinity;
        parts.push(s.from === s.to ? starRing(x1, y1, col, age) : starArrow([x1, y1], this.cell(s.to).map((v) => v + 0.5), col, age, s.dashed));
        continue;
      }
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
    this.placeAt(el, ...this.proj.nearer(x + 0.5, y + 0.5, this.art().foot - 0.5));
    if (!el.classList.contains('airborne')) el.style.zIndex = this.layer(sq);
    this.facePiece(el);
  }

  /** Stacking order: nearer pieces cover the ones behind them. */
  layer(sq) {
    const [x, y] = this.cell(sq);
    return 100 + Math.round(this.proj.depth(x + 0.5, y + 0.5) * 10);
  }

  /** Shows the piece as seen from the camera's side, for piece sets drawn from every side. */
  facePiece(el) {
    const turns = this.opts.pieceTurns?.(el.dataset.code);
    let i = 0;
    if (turns?.step) i = ((Math.round(this.proj.yaw / turns.step) % turns.frames) + turns.frames) % turns.frames;
    const face = i ? `${turns.url} ${i}` : '';
    if (el.face === face) return;
    el.face = face;
    el.classList.toggle('turned', i > 0);
    if (!i) return;  // the plain picture is the view from the front
    const { url, frames, cols } = turns;
    const rows = Math.ceil(frames / cols);
    const place = (n, of) => (of > 1 ? (n / (of - 1)) * 100 : 0);
    Object.assign(el.querySelector('.art').style, {
      backgroundImage: `url("${url}")`,
      backgroundSize: `${cols * 100}% ${rows * 100}%`,
      backgroundPosition: `${place(i % cols, cols)}% ${place(Math.floor(i / cols), rows)}%`,
    });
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
    const art = document.createElement('div');
    art.className = 'art';
    el.lastChild.append(img, art);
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
      this.facePiece(el);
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

    if (!wasDropped) {
      // Travel in an arc. Knights jump, everything else is lifted a little.
      const height = this.proj.cell * (move.piece === 'n' ? 0.75 : 0.22);
      el.style.setProperty('--move-ms', `${ms}ms`);
      el.style.zIndex = Math.max(this.layer(move.from), this.layer(move.to));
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
        el.style.zIndex = this.layer(move.to);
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
    const screenX = (s) => this.proj.project(...this.cell(s).map((v) => v + 0.5))[0];
    const dir = screenX(move.to) >= screenX(move.from) ? 1 : -1;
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

  /**
   * A bubble beside the piece on a square, saying something about its move: { sq, html, cls }, or null for none.
   * It hangs at the piece's shoulder and opens toward the middle of the board.
   */
  setBadge(badge) {
    const same = badge && this.badge && badge.sq === this.badge.sq && badge.html === this.badge.html && badge.cls === this.badge.cls;
    this.badge = badge || null;
    if (same && this.badgeEl?.isConnected) return this.placeBadge();
    this.badgeEl?.remove();
    this.badgeEl = null;
    if (!badge) return;
    const el = (this.badgeEl = document.createElement('div'));
    el.className = `move-badge ${badge.cls || ''}`;
    el.innerHTML = `<div class="bubble">${badge.html}</div>`;
    this.el.appendChild(el);
    this.placeBadge();
  }

  placeBadge() {
    const el = this.badgeEl;
    if (!el) return;
    const [u, v] = this.cell(this.badge.sq);
    const art = this.art();
    const [x, y, s] = this.proj.project(...this.proj.nearer(u + 0.5, v + 0.5, art.foot - 0.5));
    const cell = this.proj.cell * s;
    // Up by the piece's shoulder: higher for pieces that stand.
    const up = (this.view.tilt || this.view.standing ? 0.82 : 0.4) * cell;
    const left = x > this.el.clientWidth * 0.6;
    el.classList.toggle('left', left);
    el.style.transform = `translate(${x + (left ? -0.3 : 0.3) * cell}px, ${Math.max(14, y - up)}px)`;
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
    // Between two pieces you could mean, the far half of a square is always its own.
    if (plain && this.position[plain] && usable(plain)) {
      const [x, y] = this.cell(plain);
      if (this.proj.depth(...this.proj.unproject(px, py)) - this.proj.depth(x + 0.5, y + 0.5) < 0.05) return plain;
    }
    let best = null;
    for (const [sq, code] of Object.entries(this.position)) {
      const [x, y] = this.cell(sq);
      const [fx, fy, s] = this.proj.project(...this.proj.nearer(x + 0.5, y + 0.5, this.art().foot - 0.5));
      const unit = this.proj.cell * s;
      if (Math.abs(px - fx) < unit * 0.27 && py < fy && fy - py < unit * (this.view.standing ? this.view.standing.heights?.[code[1]] ?? HEIGHTS[code[1]] : 0.78) && usable(sq)
        && (!best || this.layer(sq) > this.layer(best))) best = sq;
    }
    return best || plain;
  }

  /** Would pressing here pick up a piece or finish a move? If not, the press can turn the board. */
  grabs(clientX, clientY) {
    if (this.promoEl) return true;
    if (!this.interactive) return false;
    const usable = (s) => (this.selected && this.dests.includes(s)) || this.opts.destsFor(s).length > 0;
    const sq = this.pickSquare(clientX, clientY, usable);
    return Boolean(sq) && usable(sq);
  }

  /** Undoes what the current press did, because it turned out to be a turn of the board. */
  undoPress() {
    this.cancelDrag();
    this.tap = null;
    if (!this.before) return;
    this.select(this.before.selected);
    this.userShapes = this.before.shapes;
    this.renderShapes();
    this.before = null;
  }

  bindPointer() {
    this.el.addEventListener('pointerdown', (e) => this.onDown(e));
    this.el.addEventListener('pointermove', (e) => this.onMoveEvt(e));
    this.el.addEventListener('pointerup', (e) => this.onUp(e));
    this.el.addEventListener('pointercancel', () => {
      this.cancelDrag();
      this.tap = null;
      if (this.drawing) { this.drawing = null; this.renderShapes(); }
    });
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Apple Pencil, or a right-click / two-finger click on a trackpad, draws. */
  isDrawPointer(e) {
    return e.pointerType === 'pen' || e.button === 2;
  }

  onDown(e) {
    this.before = { selected: this.selected, shapes: this.userShapes };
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
      // tapPiece says which standing pieces can be tapped by their top, like pieces that can move.
      const sq = this.pickSquare(e.clientX, e.clientY, (s) => Boolean(this.opts.tapPiece?.(s)));
      // Counts when the finger lifts, because a drag turns the board instead.
      if (sq && (e.button === undefined || e.button === 0)) this.tap = { sq, x: e.clientX, y: e.clientY };
      return;
    }
    if (!this.interactive || this.promoEl || (e.button !== undefined && e.button !== 0)) return;
    const isDest = (s) => Boolean(this.selected) && this.dests.includes(s);
    let sq = this.pickSquare(e.clientX, e.clientY, (s) => isDest(s) || this.opts.destsFor(s).length > 0);
    if (!sq) return;
    // The picked piece's own head can cover a square it may go to (a king stepping straight ahead): the tap means that square.
    const under = this.squareAt(e.clientX, e.clientY);
    if (sq === this.selected && isDest(under)) sq = under;
    // Tap on a highlighted destination completes a tap-tap move.
    if (this.selected && this.dests.includes(sq)) {
      const from = this.selected;
      if (e.pointerType === 'touch' && this.view.tilt) {
        // Wait for the finger to lift: a second finger would make this a turn of the board.
        this.tap = { from, sq, x: e.clientX, y: e.clientY };
        return;
      }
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
    this.placeAt(d.el, ...this.proj.nearer(u, v, this.art().foot - 0.5));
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
    if (this.tap) {
      const { from, sq, x, y } = this.tap;
      this.tap = null;
      if (Math.hypot(e.clientX - x, e.clientY - y) > 20) return;
      if (this.tapMode) this.opts.onTap?.(sq);
      else if (from && this.interactive && this.selected === from) {
        this.select(null);
        this.opts.onMove(from, sq);
      }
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
