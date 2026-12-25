// Captures on the 3D board, shown as an abduction. A flying saucer beams the
// captured piece up, then the capturing piece falls from the sky like an
// asteroid. Its shockwave smashes the copy of it that still stood where it
// came from.
//
// It adds to SunBoard without changing it. The position after a capture is held
// back until the falling piece has landed. Then the board carries on as usual,
// as if the piece had been dropped there by hand.
//
//   Sky canvas:    covers the page. The saucer, its beam, the falling piece,
//                  sparks, dust and bits.
//   Ground canvas: lies in the tilted board. Light, the shockwave and cracks.
//
// Everything in flight has a place on the board (u, v in squares) and a height
// h above it, so it stays put when the board is turned.
import { SunBoard } from './sunboard.js';

// The saucer's picture is made by scripts/ufo/bake.py. span: its width, in saucer radiuses.
const UFO = { url: new URL('../themes/effects/ufo.webp', import.meta.url).href, w: 520, h: 300, cy: 0.55, span: 2.24 };
const SAUCER = 1.2;       // the saucer's radius, in squares
const BEAM = '#7dffd6';
const FIRE = '#ffb347';   // on boards that don't glow in each side's color
// When each part of the show happens, in seconds.
const T = { arrive: 0.5, beam: 0.42, lift: 0.56, up: 1.12, leave: 1.18, gone: 1.7, fall: 1.22, land: 1.74 };
const QUICK = 1.65;       // how much faster it all goes when the caller is in a hurry
const COOL = 3.2;         // seconds the cracks glow and fade after the landing
const WEIGHT = { P: 0.34, N: 0.34, B: 0.34, R: 0.42, Q: 0.56, K: 0.5 };  // how hard each piece lands
const RIM = 0.36;         // the board's rim, in squares (as in sunboard.js)
const GROUND = 1024;      // size of the ground canvas
const FALL_PX = 200;      // size of the falling piece's picture
const GRAVITY = 15;
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const rgba = (hex, a) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',')},${a})`;
const same = (a, b) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((sq) => a[sq] === b[sq]);
const canvas = (size, cls = '') => Object.assign(document.createElement('canvas'), { width: size, height: size, className: cls });

/** A soft round dot, for glows and dust. */
function dot(stops) {
  const c = canvas(128);
  const g = c.getContext('2d');
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, color] of stops) r.addColorStop(at, color);
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  return c;
}

export class UfoBoard extends SunBoard {
  /**
   * As for Board, and also:
   * @param {() => boolean} [opts.hurry]  is there a clock running? Then the show is quicker
   * @param {(event: 'start'|'crash'|'smash'|'cut', info: object) => void} [opts.onCapture]
   *   for the sounds. 'cut': the show ended early, or the move wasn't drawn after all
   */
  constructor(el, opts) {
    super(el, opts);
    this.captures = 'normal';  // 'ufo' shows captures as abductions
    this.held = null;          // the capture being shown: { position, move, marks }
    this.strikes = [];         // the shows going on, and the cracks they left
    this.ghosts = [];          // copies of capturing pieces, standing where they came from until the shockwave gets there
    this.bits = [];            // what is flying
    this.promised = null;      // a move whose sounds the board said it would make
    this.sky = canvas(1, 'ufo-sky');
    this.scar = canvas(GROUND, 'ufo-ground');
    this.sky.hidden = this.scar.hidden = true;
    document.body.append(this.sky);
    this.plane.append(this.scar);
    this.hot = canvas(FALL_PX);
    this.dust = dot([[0, 'rgba(150,158,178,.5)'], [0.5, 'rgba(120,130,155,.24)'], [1, 'rgba(100,110,140,0)']]);
    this.glows = {};
    this.saucer = new Image();  // fetched when the UFO is first switched on
    this.ox = this.oy = 0;      // where the board is on the sky canvas
    this.tick = this.tick.bind(this);
  }

  /** 'ufo' or 'normal'. */
  setCaptures(style) {
    this.captures = style;
    if (style !== 'ufo') this.endShow();
    else if (!this.saucer.src) this.saucer.src = UFO.url;
  }

  glowOf(hex) {
    return (this.glows[hex] ||= dot([[0, 'rgba(255,255,255,1)'], [0.16, 'rgba(255,255,255,.8)'], [0.36, rgba(hex, 0.55)], [0.65, rgba(hex, 0.16)], [1, rgba(hex, 0)]]));
  }

  // ---------- Which captures get the show ----------

  /** The square of the piece this move takes, if the UFO would come for it. */
  abducts(move) {
    if (this.captures !== 'ufo' || !move?.captured || !this.animated || !this.view.tilt || !this.saucer.naturalWidth || document.hidden) return null;
    const before = this.held ? this.held.position : this.position;
    const at = move.flags?.includes('e') ? move.to[0] + move.from[1] : move.to;
    const them = move.color === 'w' ? 'b' : 'w';
    return before[move.from] === move.color + move.piece.toUpperCase() && before[at] === them + move.captured.toUpperCase() ? at : null;
  }

  /** Is `position` what the board shows now, with this capture made and nothing else changed? */
  follows(position, move, at) {
    const before = this.position;
    const lands = move.promotion ? move.color + move.promotion.toUpperCase() : before[move.from];
    if (position[move.to] !== lands || position[move.from] || (at !== move.to && position[at])) return false;
    if (!this.pieceEls[move.from] || !this.pieceEls[at]) return false;
    const moved = [move.from, move.to, at];
    const rest = (a, b) => Object.keys(a).every((sq) => moved.includes(sq) || a[sq] === b[sq]);
    return rest(before, position) && rest(position, before);
  }

  /**
   * Will the board make this move's sounds itself, because the UFO comes for it?
   * Ask just before drawing the move. If it then isn't drawn, the caller hears of it as a 'cut'.
   */
  takesSound(move) {
    if (!this.abducts(move)) return false;
    const key = (this.promised = move.from + move.to);
    setTimeout(() => {
      if (this.promised !== key) return;
      this.promised = null;
      this.opts.onCapture?.('cut', { move });
    });
    return true;
  }

  /** Milliseconds until the falling piece of the capture being shown lands, or 0 if there is none. */
  showLeft() {
    const s = this.held && this.strikes.find((x) => !x.hit);
    return s ? Math.max(0, (T.land / s.speed) * 1000 - (performance.now() - s.t0)) : 0;
  }

  // ---------- Holding the capture back until the piece has landed ----------

  setPosition(position, move) {
    if (this.held) {
      if (same(position, this.held.position)) return;  // asked again for what is already on its way
      this.cut();
    } else if (this.ghosts.length && same(position, this.position)) {
      this.draw(position, move);                       // nothing changed, so the shockwave carries on
      return;
    }
    this.dropGhosts();
    const at = this.abducts(move);
    if (!at || !this.follows(position, move, at)) {
      super.setPosition(position, move);
      return;
    }
    const mover = this.pieceEls[move.from];
    if (this.dropped === move.to) this.placeEl(mover, move.from);  // a piece dragged there goes back to wait
    this.dropped = null;
    this.promised = null;
    this.held = { position, move, marks: null };
    this.userShapes = [];
    this.renderShapes();
    this.select(null);
    this.abduct(at, this.pieceEls[at], mover, move, position[move.to]);
  }

  /** Draws a position the usual way. The copies keep their shadows. */
  draw(position, move) {
    super.setPosition(position, move);
    for (const g of this.ghosts) this.spots.set(g.el, g.spot);
  }

  setMarks(marks) {
    if (this.held) this.held.marks = { ...this.held.marks, ...marks };
    else super.setMarks(marks);
  }

  /** The falling piece has landed: now the board shows the move, as if the piece had been dropped there. */
  land() {
    const { position, move, marks } = this.held;
    this.held = null;
    this.dropped = move.to;
    this.fell = true;
    this.draw(position, move);
    this.fell = false;
    if (marks) super.setMarks(marks);
  }

  /** Ends the show early and puts the capture on the board: a newer position is coming, or the player wants to move. */
  cut() {
    const { position, move, marks } = this.held;
    this.held = null;
    this.strikes = this.strikes.filter((s) => s.hit);
    super.setPosition(position);
    if (marks) super.setMarks(marks);
    this.opts.onCapture?.('cut', { move });
  }

  /** Stops everything, leaving the board as it should be. */
  endShow() {
    if (this.held) this.cut();
    this.dropGhosts();
    this.strikes = [];
    this.bits = [];
  }

  /** On your turn, a press on the board ends the show, so that you never wait for it. */
  onDown(e) {
    if (this.held && this.interactive && !this.isDrawPointer(e)) this.cut();
    super.onDown(e);
  }

  /** A piece that fell from the sky didn't travel over the board, so it leaves no streak. */
  beam(from, to, color, ms) {
    if (!this.fell) super.beam(from, to, color, ms);
  }

  /** The saucer has already taken the piece. */
  knockOff(sq, el, move) {
    if (el.struck) el.remove();
    else super.knockOff(sq, el, move);
  }

  dropGhosts() {
    for (const g of this.ghosts) {
      g.el.remove();
      this.spots.delete(g.el);
    }
    if (this.ghosts.length) this.redraw();
    this.ghosts = [];
  }

  applyCamera() {
    super.applyCamera();
    for (const g of this.ghosts || []) this.placeEl(g.el, g.sq);
  }

  facePiece(el) {
    super.facePiece(el);
    if (this.captures === 'ufo' && el.classList.contains('turned')) this.sheet(this.opts.pieceTurns(el.dataset.code)?.url);  // have it ready
  }

  // ---------- The show ----------

  abduct(at, victim, mover, move, lands) {
    const mid = (sq) => this.cell(sq).map((c) => c + 0.5);
    const [u, v] = mid(move.to), [bu, bv] = mid(at), home = mid(move.from);
    const type = mover.dataset.code[1];
    const { glow } = this.view;
    // It comes in from the side with more of the board to cross.
    const side = this.proj.turn(u - 4, v - 4)[0] > 0 ? -1 : 1;
    const dist = Math.hypot(home[0] - u, home[1] - v);
    const reach = Math.max(4.2, dist + 1.4), wave = 0.34 + reach * 0.035;
    // The fall starts just above the top of the page. With little sky over the square, it comes in flatter, from further off.
    const [, y, scale] = this.proj.project(u, v);
    const high = Math.min(9, (this.el.getBoundingClientRect().top + y) / (this.proj.cell * scale * 0.95) + 1.5);
    const wide = rnd(4.2, 5) + (9 - high) * 0.45;
    const s = {
      move, victim, mover, side, u, v, bu, bv, home,
      r: WEIGHT[type],
      from: [...this.sideways(u, v, side * wide, (-2.4 * high) / 9), high],  // where the fall starts
      color: !glow ? FIRE : move.color === 'w' ? glow.white : glow.black,
      t0: performance.now(), t: 0, speed: this.opts.hurry?.() ? QUICK : 1,
      pic: this.snapshot(mover, FALL_PX), copy: this.shatter(mover), cracks: this.crackLines(WEIGHT[type]),
      // The shockwave: how far it goes, how long it takes, and when it reaches the copy.
      reach, wave, smashAt: T.land + wave * (1 - Math.sqrt(1 - clamp01((dist - 0.35) / reach))),
    };
    if (lands !== mover.dataset.code) {  // a pawn lands as what it promotes to
      const img = new Image();
      img.src = this.opts.pieceUrl(lands);
      img.decode().then(() => { s.pic = img; }, () => {});
    }
    victim.struck = true;
    this.strikes.push(s);
    this.opts.onCapture?.('start', { move, quick: s.speed > 1 });
    if (this.ticking) return;
    this.ticking = true;
    this.last = performance.now();
    this.sky.hidden = this.scar.hidden = false;
    requestAnimationFrame(this.tick);
  }

  /** The board point `x` to the right and `y` nearer, as the viewer sees it. */
  sideways(u, v, x, y) {
    const { cosYaw: c, sinYaw: s } = this.proj;
    return [u + x * c + y * s, v - x * s + y * c];
  }

  /** A picture of a piece from every side, once it is in. */
  sheet(url) {
    if (!url) return null;
    const p = this.picture(url);
    if (p instanceof Image) return p;
    p.catch(() => {});
    return null;
  }

  /** The piece as it looks on the board now, on a canvas of its own. */
  snapshot(el, px, opts) {
    const c = canvas(px);
    const g = c.getContext('2d', opts);
    try {
      const turns = el.classList.contains('turned') && this.opts.pieceTurns?.(el.dataset.code);
      const sheet = turns && this.sheet(turns.url);
      if (this.el.classList.contains('relit') && el.lit?.width > 2) g.drawImage(el.lit, 0, 0, px, px);
      else if (sheet) {
        const { frames, step, cols } = turns;
        const i = ((Math.round(this.proj.yaw / step) % frames) + frames) % frames;
        const w = sheet.naturalWidth / cols, h = sheet.naturalHeight / Math.ceil(frames / cols);
        g.drawImage(sheet, (i % cols) * w, Math.floor(i / cols) * h, w, h, 0, 0, px, px);
      } else g.drawImage(el.querySelector('img'), 0, 0, px, px);
    } catch { /* a picture that didn't load: then it flies unseen */ }
    return c;
  }

  /** Cuts the piece's picture into jagged bits, each with its place on the piece. */
  shatter(el) {
    const N = 240, art = this.art();
    const pic = this.snapshot(el, N, { willReadFrequently: true });
    let alpha = null;
    try { alpha = pic.getContext('2d').getImageData(0, 0, N, N).data; } catch { /* then empty bits fly too, unseen */ }
    const cols = 6, rows = 8, x0 = 0.2 * N, y0 = 0.04 * N, w = (0.6 * N) / cols, h = (0.84 * N) / rows;
    const pts = Array.from({ length: rows + 1 }, (_, j) => Array.from({ length: cols + 1 }, (_, i) => [
      x0 + w * (i + (i % cols ? rnd(-0.34, 0.34) : 0)), y0 + h * (j + (j % rows ? rnd(-0.34, 0.34) : 0))]));
    const out = [];
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const quad = [pts[j][i], pts[j][i + 1], pts[j + 1][i + 1], pts[j + 1][i]];
      const cx = quad.reduce((a, p) => a + p[0], 0) / 4, cy = quad.reduce((a, p) => a + p[1], 0) / 4;
      if (alpha && !quad.concat([[cx, cy]]).some(([x, y]) => alpha[(Math.min(N - 1, y | 0) * N + Math.min(N - 1, x | 0)) * 4 + 3] > 60)) continue;
      const S = 64, c = canvas(S), q = c.getContext('2d');
      q.translate(S / 2 - cx, S / 2 - cy);
      q.beginPath();
      quad.forEach(([x, y]) => q.lineTo(x, y));
      q.clip();
      q.drawImage(pic, 0, 0);
      out.push({ pic: c, size: (S / N) * art.size, x: (cx / N - 0.5) * art.size, h: Math.max(0.03, (art.baseY - cy / N) * art.size) });
    }
    return out;
  }

  /** Jagged lines out from the middle, in squares. */
  crackLines(r) {
    const n = Math.round(6 + r * 7), a0 = rnd(0, 6.28), lines = [];
    const walk = (x, y, a, len, w) => {
      const pts = [[x, y]];
      const steps = Math.max(2, Math.round(len / 0.13));
      for (let i = 0; i < steps; i++) {
        a += rnd(-0.55, 0.55);
        x += (Math.cos(a) * len) / steps;
        y += (Math.sin(a) * len) / steps;
        pts.push([x, y]);
        if (w > 0.03 && i && Math.random() < 0.3) walk(x, y, a + (Math.random() < 0.5 ? 0.8 : -0.8), len * rnd(0.25, 0.45), w * 0.5);
      }
      lines.push({ pts, w });
    };
    for (let i = 0; i < n; i++) {
      const a = a0 + ((i + rnd(-0.3, 0.3)) / n) * 6.28;
      walk(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, a, r * rnd(1.3, 2.5), 0.05);
    }
    return lines;
  }

  /** How high the saucer hovers: lower when there is little room above the board. */
  hover(s) {
    const [, y, unit] = this.onSky([s.bu, s.bv, 0]);
    const room = (y - unit * SAUCER * 0.85) / (unit * 0.95);
    return Math.min(2.9, Math.max(1.75, room));
  }

  /** Where the saucer is, and how far it leans. */
  saucerAt(s) {
    let x = 0, y = 0, h = this.hover(s) + Math.sin(s.t * 9) * 0.05, lean = Math.sin(s.t * 7) * 0.03;
    if (s.t < T.arrive) {
      const k = 1 - s.t / T.arrive, e = k * k * k - 0.35 * k * k * (1 - k);
      [x, y, h] = [-s.side * 9 * e, -3 * e, h + 3.5 * e];
      lean += s.side * 0.5 * k * k;
    } else if (s.t > T.leave) {
      const k = (s.t - T.leave) / (T.gone - T.leave), e = k * k * k;
      [x, y, h] = [-s.side * 11 * e, -4 * e, h + 7 * e];
      lean -= s.side * 0.55 * Math.min(1, k * 2.2);
    }
    return { at: [...this.sideways(s.bu, s.bv, x, y), h], lean };
  }

  /** Where the falling piece is. */
  fallAt(s) {
    const k = clamp01((s.t - T.fall) / (T.land - T.fall)) ** 1.25;
    return [s.from[0] + (s.u - s.from[0]) * k, s.from[1] + (s.v - s.from[1]) * k, s.from[2] + (0.45 - s.from[2]) * k];
  }

  /** Lifts the captured piece up the beam and into the saucer. */
  liftVictim(s) {
    const k = clamp01((s.t - T.lift) / (T.up - T.lift));
    if (!k || s.taken) return;
    if (!s.lifting) {
      s.lifting = true;
      this.spots.delete(s.victim);  // its shadow goes
      this.redraw();
      s.victim.style.zIndex = 300;
    }
    if (k >= 1) {
      s.taken = true;
      s.victim.style.visibility = 'hidden';
      return;
    }
    const c = this.proj.cell, e = k * k * (1.6 - 0.6 * k);
    const lift = s.victim.querySelector('.lift');
    lift.style.transition = 'none';
    lift.style.transform = `translate(${Math.sin(k * 11) * c * 0.07}px, ${-(this.hover(s) - 0.35) * c * 0.95 * e}px) rotate(${Math.sin(k * 8) * 16}deg) scale(${1 - 0.72 * k * k})`;
  }

  /** The falling piece hits. From here on it is the real one, and a copy stays where it came from. */
  crash(s) {
    const { move, mover, u, v } = s;
    s.hit = true;
    s.victim.style.visibility = 'hidden';
    const ghost = this.makePieceEl(mover.dataset.code, move.from);
    if (mover.lit?.width > 2) {
      ghost.lit.width = ghost.lit.height = mover.lit.width;
      ghost.lit.getContext('2d').drawImage(mover.lit, 0, 0);
    }
    this.ghosts.push({ el: ghost, sq: move.from, spot: { u: s.home[0], v: s.home[1] }, strike: s });
    mover.style.transition = 'none';
    this.land();
    requestAnimationFrame(() => requestAnimationFrame(() => { mover.style.transition = ''; }));
    this.spots.set(mover, { u, v });
    this.redraw();
    const c = this.proj.cell;
    mover.querySelector('.lift').animate([
      { filter: `brightness(3) drop-shadow(0 0 ${c * 0.2}px ${s.color})` },
      { filter: `brightness(1.5) drop-shadow(0 0 ${c * 0.12}px ${s.color})`, offset: 0.4 },
      { filter: 'brightness(1) drop-shadow(0 0 0 transparent)' },
    ], { duration: 1100 });
    this.debris(s);
    this.opts.onCapture?.('crash', { move, big: s.r >= 0.5 });
  }

  /** Stones, sparks and dust, and a jolt for the board and the pieces near the landing. */
  debris(s) {
    const { u, v, r, color, mover } = s, k = r / 0.4;
    for (let i = 0; i < 3 + k * 3; i++) {
      const a = rnd(0, 6.28), f = rnd(0.8, 3.4) * (0.7 + k * 0.4);
      const n = 5 + Math.floor(rnd(0, 3)), turn = rnd(0, 6.28);
      this.bits.push({
        kind: 'stone', size: r * rnd(0.08, 0.26), u, v, h: 0.35, color,
        pts: Array.from({ length: n }, (_, j) => [Math.cos(turn + (j / n) * 6.28) * rnd(0.6, 1), Math.sin(turn + (j / n) * 6.28) * rnd(0.6, 1)]),
        vu: Math.cos(a) * f, vv: Math.sin(a) * f, vh: rnd(2.2, 6), rot: 0, spin: rnd(-12, 12), life: 0, span: rnd(0.9, 1.6),
      });
    }
    for (let i = 0; i < 16 + k * 16; i++) {
      const a = rnd(0, 6.28), f = rnd(2, 8.5);
      this.bits.push({ kind: 'spark', u, v, h: 0.25, vu: Math.cos(a) * f, vv: Math.sin(a) * f, vh: rnd(1, 7), life: 0, span: rnd(0.25, 0.7), color, size: rnd(0.02, 0.045) });
    }
    this.puff(u, v, 12 + k * 6, k);
    // The pieces around it jump, the near ones first and highest.
    const c = this.proj.cell;
    for (const [sq, el] of Object.entries(this.pieceEls)) {
      const [x, y] = this.cell(sq);
      const d = Math.hypot(x + 0.5 - u, y + 0.5 - v);
      const up = c * 0.2 * k * (1 - d / (2 + k * 1.3));
      if (el === mover || d < 0.1 || up < 1) continue;
      const lean = (this.proj.turn(x + 0.5 - u, y + 0.5 - v)[0] / d) * 35 * (up / c);
      el.querySelector('.lift').animate([
        { transform: 'none', easing: 'ease-out' }, { transform: `translateY(${-up}px) rotate(${lean}deg)`, offset: 0.4, easing: 'ease-in' },
        { transform: 'none', offset: 0.8 }, { transform: `translateY(${-up * 0.12}px)`, offset: 0.9 }, { transform: 'none' },
      ], { duration: 330, delay: d * 38 });
    }
    const j = c * 0.085 * k;
    this.el.animate([[0, 0], [0.5, 1], [-0.45, -0.55], [0.25, 0.35], [-0.12, -0.15], [0, 0]].map(([x, y]) => ({ transform: `translate(${x * j}px, ${y * j}px)` })), { duration: 340 });
  }

  /** A ring of dust. */
  puff(u, v, n, k) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.28, f = rnd(1.4, 2.6) * (0.6 + k * 0.5);
      this.bits.push({ kind: 'dust', u, v, h: 0.12, vu: Math.cos(a) * f, vv: Math.sin(a) * f, vh: rnd(0.1, 0.8), life: 0, span: rnd(0.7, 1.4), size: rnd(0.4, 0.8) * (0.6 + k * 0.4), drag: 3 });
    }
  }

  /** The shockwave reaches the copy, and it flies apart, away from the landing. */
  smashGhost(s) {
    s.smashed = true;
    const i = this.ghosts.findIndex((g) => g.strike === s);
    if (i < 0) return;
    const [{ el }] = this.ghosts.splice(i, 1);
    el.remove();
    this.spots.delete(el);
    this.redraw();
    const [u, v] = s.home, l = Math.hypot(u - s.u, v - s.v) || 1;
    const dx = ((u - s.u) / l) * 3, dy = ((v - s.v) / l) * 3;
    for (const p of s.copy) {
      const [pu, pv] = this.sideways(u, v, p.x, 0);
      const a = rnd(0, 6.28), f = rnd(0.5, 2.6) * 1.1;
      this.bits.push({
        kind: 'shard', pic: p.pic, size: p.size, u: pu, v: pv, h: p.h,
        vu: Math.cos(a) * f + dx, vv: Math.sin(a) * f + dy, vh: rnd(1.2, 4.6) + p.h * 1.2,
        rot: 0, spin: rnd(-11, 11), life: 0, span: rnd(0.9, 1.5),
      });
    }
    for (let n = 0; n < 16; n++) this.bits.push({ kind: 'spark', u, v, h: 0.4, vu: dx + rnd(-3, 3), vv: dy + rnd(-3, 3), vh: rnd(1, 5), life: 0, span: rnd(0.25, 0.6), color: s.color, size: rnd(0.02, 0.04) });
    this.puff(u, v, 9, 0.8);
    this.opts.onCapture?.('smash', { move: s.move });
  }

  // ---------- Each frame ----------

  tick(now) {
    try {
      if (!this.el.offsetParent) this.endShow();  // the board isn't on this page
      this.advance(now, Math.min(0.05, Math.max(0, now - this.last) / 1000));
      this.last = now;
      this.paint();
    } catch (err) {
      console.warn('The UFO broke down', err);
      this.endShow();
    }
    if (this.strikes.length || this.bits.length) {
      requestAnimationFrame(this.tick);
      return;
    }
    this.ticking = false;
    this.sky.hidden = this.scar.hidden = true;
  }

  advance(now, dt) {
    for (const s of [...this.strikes]) {
      // The show keeps to the clock, even when frames are slow, so that the sounds and the waits of others fit.
      const gone = Math.max(0, now - s.t0) / 1000, landed = T.land / s.speed;
      s.t = gone < landed ? gone * s.speed : T.land + gone - landed;
      if (!s.hit) {
        this.liftVictim(s);
        if (s.t > T.beam && s.t < T.up) this.bits.push({
          kind: 'ember', u: s.bu + rnd(-0.4, 0.4), v: s.bv + rnd(-0.4, 0.4), h: rnd(0, 0.8), vu: 0, vv: 0, vh: rnd(1.5, 3.5),
          life: 0, span: rnd(0.25, 0.5), color: BEAM, size: rnd(0.03, 0.08),
        });
        if (s.t > T.fall) {
          const p = this.fallAt(s);
          for (let i = 0; i < 2; i++) this.bits.push({
            kind: 'ember', u: p[0] + rnd(-0.5, 0.5) * s.r, v: p[1] + rnd(-0.5, 0.5) * s.r, h: p[2] + rnd(-0.5, 0.5) * s.r,
            vu: rnd(-0.6, 0.6), vv: rnd(-0.6, 0.6), vh: rnd(-0.6, 0.8), life: 0, span: rnd(0.25, 0.7), color: s.color, size: s.r * rnd(0.12, 0.34),
          });
        }
        if (s.t >= T.land) this.crash(s);
      }
      if (s.hit && !s.smashed && s.t >= s.smashAt) this.smashGhost(s);
    }
    this.strikes = this.strikes.filter((s) => s.t < T.land + COOL);
    for (const b of this.bits) {
      b.life += dt;
      if (b.kind !== 'dust' && b.kind !== 'ember') b.vh -= GRAVITY * dt;
      if (b.drag) {
        const k = Math.exp(-b.drag * dt);
        b.vu *= k;
        b.vv *= k;
      }
      b.u += b.vu * dt;
      b.v += b.vv * dt;
      b.h += b.vh * dt;
      // What comes down on the board bounces. The rest falls past it.
      if (b.h < 0.03 && b.vh < 0 && b.u > -RIM && b.u < 8 + RIM && b.v > -RIM && b.v < 8 + RIM) {
        b.h = 0.03;
        b.vh *= -0.32;
        b.vu *= 0.55;
        b.vv *= 0.55;
        if (b.spin) b.spin *= 0.5;
      }
      if (b.spin) b.rot += b.spin * dt;
    }
    this.bits = this.bits.filter((b) => b.life < b.span);
  }

  /** A place over the board -> its place on the page's canvas, and how big a square is there. */
  onSky([u, v, h]) {
    const [x, y, s] = this.proj.project(u, v);
    const unit = this.proj.cell * s;
    return [this.ox + x, this.oy + y - h * unit * 0.95, unit];
  }

  paint() {
    const { sky } = this;
    const g = sky.getContext('2d');
    const box = sky.getBoundingClientRect(), r = this.el.getBoundingClientRect();
    [this.ox, this.oy] = [r.left - box.left, r.top - box.top];
    // Sharp enough, without filling more pixels than a tablet can in a frame.
    const dpr = Math.min(1.5, devicePixelRatio || 1, Math.sqrt(2.6e6 / (box.width * box.height || 1)));
    const w = Math.round(box.width * dpr), h = Math.round(box.height * dpr);
    if (sky.width !== w || sky.height !== h) [sky.width, sky.height] = [w, h];
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.clearRect(0, 0, box.width, box.height);
    this.paintGround();

    for (const kind of ['dust', 'shard', 'stone']) for (const b of this.bits) if (b.kind === kind) this.paintBit(g, b);
    for (const s of this.strikes) {
      if (s.t < T.gone) this.paintSaucer(g, s);
      if (!s.hit && s.t > T.fall) this.paintFall(g, s);
    }
    g.globalCompositeOperation = 'lighter';
    for (const b of this.bits) if (b.kind === 'spark' || b.kind === 'ember') this.paintBit(g, b);
    for (const s of this.strikes) {  // the flash of the landing
      const k = (s.t - T.land) / 0.24;
      if (!s.hit || k > 1) continue;
      const [x, y, unit] = this.onSky([s.u, s.v, 0.35]);
      const d = unit * s.r * (7 + 6 * k);
      g.globalAlpha = (1 - k) ** 1.5 * 0.9;
      g.drawImage(this.glowOf(s.color), x - d / 2, y - d / 2, d, d);
    }
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
  }

  paintBit(g, b) {
    const [x, y, unit] = this.onSky([b.u, b.v, b.h]);
    const left = 1 - b.life / b.span;
    if (b.kind === 'dust') {
      const d = unit * b.size * (1 + (1 - left) * 1.8);
      g.globalAlpha = left * 0.5;
      g.drawImage(this.dust, x - d / 2, y - d * 0.35, d, d * 0.7);
    } else if (b.kind === 'ember') {
      const d = unit * b.size * 2.4;
      g.globalAlpha = left * 0.8;
      g.drawImage(this.glowOf(b.color), x - d / 2, y - d / 2, d, d);
    } else if (b.kind === 'spark') {
      const [x2, y2] = this.onSky([b.u - b.vu * 0.035, b.v - b.vv * 0.035, b.h - b.vh * 0.035]);
      g.globalAlpha = left;
      g.lineCap = 'round';
      for (const [width, color] of [[2.6, b.color], [1, '#fff']]) {
        g.strokeStyle = color;
        g.lineWidth = unit * b.size * width;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x2, y2);
        g.stroke();
      }
    } else {
      g.globalAlpha = Math.min(1, left * 3);
      g.save();
      g.translate(x, y);
      g.rotate(b.rot);
      if (b.kind === 'shard') {
        const d = unit * b.size;
        g.drawImage(b.pic, -d / 2, -d / 2, d, d);
      } else {  // a stone, still hot from the landing
        const d = unit * b.size, heat = clamp01(1 - b.life * 1.6) * 0.8;
        const shape = (n) => {
          g.beginPath();
          for (const [px, py] of b.pts.slice(0, n)) g.lineTo(px * d, py * d);
          g.fill();
        };
        g.fillStyle = '#2b303b';
        shape(b.pts.length);
        g.fillStyle = '#69717f';
        shape(3);
        g.fillStyle = rgba(b.color, heat);
        shape(b.pts.length);
      }
      g.restore();
    }
  }

  paintSaucer(g, s) {
    const { at, lean } = this.saucerAt(s);
    const [x, y, unit] = this.onSky(at);
    const R = unit * SAUCER;
    const on = clamp01((s.t - T.beam) / 0.12) * clamp01((T.leave + 0.02 - s.t) / 0.1);
    if (on > 0) {
      const [gx, gy, gu] = this.onSky([s.bu, s.bv, 0]), top = R * 0.26, w = gu * 0.62, y0 = y + R * 0.38;
      g.globalCompositeOperation = 'lighter';
      for (const [k, a] of [[1, 0.2], [0.72, 0.13], [0.4, 0.08]]) {
        const c = g.createLinearGradient(0, y0, 0, gy + w * 0.5);
        c.addColorStop(0, rgba(BEAM, a * 1.7 * on));
        c.addColorStop(1, rgba(BEAM, a * 0.55 * on));
        g.fillStyle = c;
        g.beginPath();
        g.moveTo(x - top * k, y0);
        g.lineTo(gx - w * k, gy);
        g.ellipse(gx, gy, w * k, w * k * 0.62, 0, Math.PI, 0, true);
        g.lineTo(x + top * k, y0);
        g.fill();
      }
      // Rings of light running up the beam.
      g.strokeStyle = BEAM;
      g.lineWidth = Math.max(1, unit * 0.03);
      for (let i = 0; i < 4; i++) {
        const q = (s.t * 1.7 + i / 4) % 1, rw = w + (top - w) * q;
        g.globalAlpha = on * 0.6 * Math.sin(q * Math.PI);
        g.beginPath();
        g.ellipse(gx + (x - gx) * q, gy + (y0 - gy) * q, rw, rw * 0.45, 0, 0, 7);
        g.stroke();
      }
    }
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = 0.35;
    g.drawImage(this.glowOf(BEAM), x - R * 1.7, y - R * 0.9, R * 3.4, R * 2.1);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    const w = R * UFO.span, h = (w * UFO.h) / UFO.w;
    g.save();
    g.translate(x, y);
    g.rotate(lean);
    g.drawImage(this.saucer, -w / 2, -h * UFO.cy, w, h);
    // The lights around its rim take turns.
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * 6.283 + s.t * 1.6, lx = Math.cos(a) * 0.79, ly = Math.sin(a) * 0.79;
      if (ly < 0 && Math.abs(lx) < 0.47) continue;  // behind the dome
      const d = R * (i % 3 === Math.floor(s.t * 9) % 3 ? 0.34 : 0.2);
      g.drawImage(this.glowOf(i % 2 ? '#ffd36b' : BEAM), lx * R - d / 2, (ly * 0.41 - 0.07) * R - d / 2, d, d);
    }
    g.restore();
    g.globalCompositeOperation = 'source-over';
  }

  /** The capturing piece on its way down, with a tail of fire. It turns over once and lands on its foot. */
  paintFall(g, s) {
    const [x, y, unit] = this.onSky(this.fallAt(s));
    const [ex, ey] = this.onSky([s.u, s.v, 0.45]), [sx, sy] = this.onSky(s.from);
    const l = Math.hypot(ex - sx, ey - sy) || 1, dx = (ex - sx) / l, dy = (ey - sy) / l;
    const R = unit * s.r;
    // The tail: long tapers behind the piece, then glows that flicker along it.
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = 1;
    const long = Math.min(Math.hypot(x - sx, y - sy), R * 13);
    for (const [wide, far, color, a] of [[1.05, 1, s.color, 0.22], [0.85, 0.85, s.color, 0.24], [0.6, 0.6, s.color, 0.3], [0.4, 0.45, '#ffffff', 0.5]]) {
      const tx = x - dx * long * far, ty = y - dy * long * far;
      const c = g.createLinearGradient(x, y, tx, ty);
      c.addColorStop(0, rgba(color, a));
      c.addColorStop(1, rgba(color, 0));
      g.fillStyle = c;
      g.beginPath();
      g.moveTo(x - dy * R * wide, y + dx * R * wide);
      g.lineTo(tx, ty);
      g.lineTo(x + dy * R * wide, y - dx * R * wide);
      g.fill();
    }
    const glow = this.glowOf(s.color);
    for (let i = 14; i >= 0; i--) {
      const q = i / 14, d = R * (3.6 - 2.7 * q) * rnd(0.88, 1.12);
      g.globalAlpha = (1 - q) ** 1.6 * 0.42;
      g.drawImage(glow, x - dx * long * q * 0.8 - d / 2, y - dy * long * q * 0.8 - d / 2, d, d);
    }
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    // The piece itself, white hot on the side it is falling toward.
    const h = this.hot.getContext('2d'), m = FALL_PX / 2;
    const k = clamp01((s.t - T.fall) / (T.land - T.fall)), turn = -s.side * (1 - k) * 6.6;
    const c0 = Math.cos(-turn), s0 = Math.sin(-turn);
    const [hx, hy] = [dx * c0 - dy * s0, dx * s0 + dy * c0];  // which way is ahead, on the turned piece
    h.globalCompositeOperation = 'copy';
    h.drawImage(s.pic, 0, 0, FALL_PX, FALL_PX);
    h.globalCompositeOperation = 'source-atop';
    const c = h.createRadialGradient(m + hx * m * 0.5, m + hy * m * 0.5, 0, m + hx * m * 0.5, m + hy * m * 0.5, FALL_PX * 0.55);
    c.addColorStop(0, 'rgba(255,255,255,.95)');
    c.addColorStop(0.35, rgba(s.color, 0.75));
    c.addColorStop(1, rgba(s.color, 0.1));
    h.fillStyle = c;
    h.fillRect(0, 0, FALL_PX, FALL_PX);
    const d = this.art().size * unit;
    g.save();
    g.translate(x, y);
    g.rotate(turn);
    g.drawImage(this.hot, -d / 2, -d / 2, d, d);
    g.restore();
  }

  /** On the board: the beam's light, the light the falling piece throws ahead, then the shockwave and the cracks as they cool. */
  paintGround() {
    const g = this.scar.getContext('2d');
    const cell = GROUND / (8 + 2 * RIM);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.clearRect(0, 0, GROUND, GROUND);
    const pool = (u, v, radius, color, a) => {
      g.setTransform(cell, 0, 0, cell, (u + RIM) * cell, (v + RIM) * cell);
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = a;
      g.drawImage(this.glowOf(color), -radius, -radius, radius * 2, radius * 2);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
    };
    for (const s of this.strikes) {
      if (!s.hit) {
        if (s.t > T.beam && s.t < T.leave) pool(s.bu, s.bv, 1.3, BEAM, 0.55 * clamp01((s.t - T.beam) / 0.12) * clamp01((T.leave - s.t) / 0.1));
        const k = clamp01((s.t - T.fall) / (T.land - T.fall));
        if (k) pool(s.u, s.v, 3.4 - 1.7 * k, s.color, k ** 2.4 * 0.75);
        continue;
      }
      const t = s.t - T.land, fade = clamp01((COOL - t) / 1.1), heat = clamp01(1 - t / 1.9);
      const r = s.r * 1.5;
      g.setTransform(cell, 0, 0, cell, (s.u + RIM) * cell, (s.v + RIM) * cell);
      g.globalAlpha = fade;
      const bowl = g.createRadialGradient(0, 0, r * 0.1, 0, 0, r * 1.7);
      bowl.addColorStop(0, 'rgba(2,3,8,.95)');
      bowl.addColorStop(0.45, 'rgba(5,7,14,.8)');
      bowl.addColorStop(1, 'rgba(5,7,14,0)');
      g.fillStyle = bowl;
      g.fillRect(-r * 1.7, -r * 1.7, r * 3.4, r * 3.4);
      const grown = clamp01(t / 0.13);
      g.lineJoin = g.lineCap = 'round';
      const lines = (width, color, a) => {
        g.strokeStyle = color;
        g.globalAlpha = a * fade;
        for (const { pts, w } of s.cracks) {
          g.lineWidth = w * width;
          g.beginPath();
          const n = Math.max(2, Math.ceil(pts.length * grown));
          for (let i = 0; i < n; i++) g.lineTo(...pts[i]);
          g.stroke();
        }
      };
      lines(1.3, '#03050b', 0.95);
      g.globalCompositeOperation = 'lighter';
      lines(4, s.color, heat * 0.3);
      lines(1.2, s.color, heat);
      lines(0.45, '#ffffff', heat ** 2);
      pool(s.u, s.v, s.r * 4.5, s.color, clamp01(1 - t / 0.9) ** 2 * 0.85);
      const w = t / s.wave;
      if (w < 1) {
        g.setTransform(cell, 0, 0, cell, (s.u + RIM) * cell, (s.v + RIM) * cell);
        g.globalCompositeOperation = 'lighter';
        for (const [width, color, a] of [[0.34, s.color, 0.35], [0.09, '#ffffff', 0.8]]) {
          g.globalAlpha = a * Math.sqrt(1 - w);
          g.strokeStyle = color;
          g.lineWidth = width;
          g.beginPath();
          g.arc(0, 0, s.reach * (1 - (1 - w) ** 2), 0, 7);
          g.stroke();
        }
        g.globalCompositeOperation = 'source-over';
      }
    }
  }
}
