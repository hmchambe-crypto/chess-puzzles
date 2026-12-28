// Captures on the 3D board, as a short show. An asteroid falls on the captured
// piece and smashes it. Then a flying saucer beams the capturing piece up,
// carries it over, and sets it down where the other piece stood. The saucer
// shoots off toward the sun, getting smaller until it is gone.
//
// It adds to SunBoard without changing it. The position after a capture is held
// back until the piece has been set down. Then the board carries on as usual,
// as if the piece had been dropped there by hand.
//
//   Sky canvas:    covers the page. The asteroid, the saucer and its beam, the
//                  piece on its way down, sparks, dust and bits.
//   Ground canvas: lies in the tilted board. Light, the shockwave and cracks.
//
// Everything in flight has a place on the board (u, v in squares) and a height
// h above it, so it stays put when the board is turned.
import { SunBoard } from './sunboard.js';

// The pictures are made by scripts/ufo/bake.py and rock.py. span: the saucer picture's width, in saucer radiuses.
const UFO = { url: new URL('../themes/effects/ufo.webp', import.meta.url).href, w: 640, h: 400, cy: 0.6, span: 2.24 };
const ROCK = { url: new URL('../themes/effects/rock.webp', import.meta.url).href, frames: 48, cols: 8, px: 160 };
const SAUCER = 1.2;       // the saucer's radius, in squares
const BEAM = '#7dffd6';
const FIRE = '#ffb347';   // on boards that don't glow in each side's color
// When each part of the show happens, in seconds.
const T = {
  hit: 0.45,                            // the asteroid strikes the captured piece
  come: 0.1, arrive: 0.58,              // the saucer flies in over the capturing piece,
  beam: 0.54, lift: 0.64, up: 1.02,     // beams it up,
  carry: 1.04, over: 1.32,              // carries it to its new square,
  down: 1.36, land: 1.74,               // sets it down,
  leave: 1.84, gone: 2.7,               // and shoots off toward the sun
};
const QUICK = 1.65;       // how much faster it all goes when the caller is in a hurry
const COOL = 3.2;         // seconds the cracks glow and fade after the asteroid
const ROCKS = { P: 0.26, N: 0.34, B: 0.34, R: 0.42, Q: 0.56, K: 0.5 };  // the asteroid's radius in squares, by the piece it comes for
const SMALL = 0.3;        // how small a piece looks by the time it is inside the saucer
const RIM = 0.36;         // the board's rim, in squares (as in sunboard.js)
const GROUND = 1024;      // size of the ground canvas
const CARGO_PX = 200;     // size of the picture of the piece on its way down
const GRAVITY = 15;
const rnd = (a, b) => a + Math.random() * (b - a);
const mix = (a, b, k) => a + (b - a) * k;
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
   * @param {(event: 'start'|'crash'|'land'|'cut', info: object) => void} [opts.onCapture]
   *   for the sounds. 'cut': the show ended early, or the move wasn't drawn after all
   */
  constructor(el, opts) {
    super(el, opts);
    this.captures = 'normal';  // 'ufo' gives captures the show ('sun' is in sunbeam.js)
    this.held = null;          // the capture being shown: { position, move, marks }
    this.strikes = [];         // the shows going on, and the cracks they left
    this.bits = [];            // what is flying
    this.promised = null;      // a move whose sounds the board said it would make
    this.sky = canvas(1, 'ufo-sky');
    this.scar = canvas(GROUND, 'ufo-ground');
    this.sky.hidden = this.scar.hidden = true;
    document.body.append(this.sky);
    this.plane.append(this.scar);
    this.hot = canvas(ROCK.px);
    this.dust = dot([[0, 'rgba(150,158,178,.5)'], [0.5, 'rgba(120,130,155,.24)'], [1, 'rgba(100,110,140,0)']]);
    this.glows = {};
    this.saucer = new Image();  // both fetched when the UFO is first switched on
    this.rock = new Image();
    this.ox = this.oy = 0;      // where the board is on the sky canvas
    this.tick = this.tick.bind(this);
  }

  /** 'ufo', 'sun' or 'normal'. */
  setCaptures(style) {
    if (style !== this.captures) this.endShow();
    this.captures = style;
    if (style === 'ufo' && !this.saucer.src) {
      [this.saucer.src, this.rock.src] = [UFO.url, ROCK.url];
      for (const img of [this.saucer, this.rock]) img.decode().catch(() => {});  // so that the first show doesn't stutter
    }
  }

  glowOf(hex) {
    return (this.glows[hex] ||= dot([[0, 'rgba(255,255,255,1)'], [0.16, 'rgba(255,255,255,.8)'], [0.36, rgba(hex, 0.55)], [0.65, rgba(hex, 0.16)], [1, rgba(hex, 0)]]));
  }

  // ---------- Which captures get the show ----------

  /** The square of the piece this move takes, if the asteroid and the saucer would come for it. */
  abducts(move) {
    if (this.captures === 'normal' || !move?.captured || !this.animated || !this.view.tilt || document.hidden) return null;
    if (!this.ready()) return null;
    const before = this.held ? this.held.position : this.position;
    const at = move.flags?.includes('e') ? move.to[0] + move.from[1] : move.to;
    const them = move.color === 'w' ? 'b' : 'w';
    return before[move.from] === move.color + move.piece.toUpperCase() && before[at] === them + move.captured.toUpperCase() ? at : null;
  }

  /** Are the show's pictures in? */
  ready() {
    return Boolean(this.saucer.naturalWidth && this.rock.naturalWidth);
  }

  /** Draws a position as the board usually would, with no show for its capture. */
  putDown(position, move) {
    super.setPosition(position, move);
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
   * Will the board make this move's sounds itself, because it gets the show?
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

  /** The show that hasn't set its piece down yet. */
  live() {
    return this.strikes.find((s) => !s.landed && !s.cut);
  }

  /** Milliseconds until the piece of the capture being shown is set down, or 0 if there is none. */
  showLeft() {
    const s = this.held && this.live();
    return s ? Math.max(0, (T.land / s.speed) * 1000 - (performance.now() - s.t0)) : 0;
  }

  // ---------- Holding the capture back until the piece is down ----------

  setPosition(position, move) {
    if (this.held) {
      if (same(position, this.held.position)) return;  // asked again for what is already on its way
      this.cut();
    }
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
    this.begin(at, this.pieceEls[at], mover, move, position[move.to]);
  }

  setMarks(marks) {
    if (this.held) this.held.marks = { ...this.held.marks, ...marks };
    else super.setMarks(marks);
  }

  /** The piece is down: now the board shows the move, as if the piece had been dropped there. */
  land(s) {
    const { position, move, marks } = this.held;
    const { mover } = s;
    this.held = null;
    s.landed = true;
    this.dropped = move.to;
    this.fell = true;
    mover.style.transition = 'none';
    this.release(mover);
    super.setPosition(position, move);
    this.fell = false;
    requestAnimationFrame(() => requestAnimationFrame(() => { mover.style.transition = ''; }));
    if (marks) super.setMarks(marks);
    this.opts.onCapture?.('land', { move });
  }

  /** Lets go of a piece the beam was lifting. */
  release(el) {
    const lift = el.querySelector('.lift');
    el.style.visibility = lift.style.transform = '';
    requestAnimationFrame(() => { lift.style.transition = ''; });
  }

  /** Ends the show early and puts the capture on the board: a newer position is coming, or the player wants to move. */
  cut() {
    const { position, move, marks } = this.held;
    const s = this.live();
    this.held = null;
    if (s) {
      // The asteroid is gone if it hadn't struck yet, and the saucer leaves from where it is.
      s.cut = true;
      s.leaveAt = Math.min(s.leaveAt, s.t);
      this.release(s.mover);
    }
    super.setPosition(position);
    if (marks) super.setMarks(marks);
    this.opts.onCapture?.('cut', { move });
  }

  /** Stops everything, leaving the board as it should be. */
  endShow() {
    if (this.held) this.cut();
    this.strikes = [];
    this.bits = [];
  }

  /** On your turn, a press on the board ends the show, so that you never wait for it. */
  onDown(e) {
    if (this.held && this.interactive && !this.isDrawPointer(e)) this.cut();
    super.onDown(e);
  }

  /** A piece that was carried didn't travel over the board, so it leaves no streak. */
  beam(from, to, color, ms) {
    if (!this.fell) super.beam(from, to, color, ms);
  }

  /** The asteroid has already dealt with the piece. */
  knockOff(sq, el, move) {
    if (el.struck) el.remove();
    else super.knockOff(sq, el, move);
  }

  facePiece(el) {
    super.facePiece(el);
    if (this.captures !== 'normal' && el.classList.contains('turned')) this.sheet(this.opts.pieceTurns(el.dataset.code)?.url);  // have it ready
  }

  // ---------- The show ----------

  begin(at, victim, mover, move, lands) {
    const mid = (sq) => this.cell(sq).map((c) => c + 0.5);
    const [u, v] = mid(move.to), [bu, bv] = mid(at), home = mid(move.from);
    const { glow } = this.view;
    const r = ROCKS[victim.dataset.code[1]];
    // The asteroid comes from the side with more of the board to cross, and the saucer from the nearer edge.
    const side = (p) => (this.proj.turn(p[0] - 4, p[1] - 4)[0] > 0 ? -1 : 1);
    // It starts just above the top of the page. With little sky over the square, it comes in flatter, from further off.
    const [, y, scale] = this.proj.project(bu, bv);
    const high = Math.min(9, (this.el.getBoundingClientRect().top + y) / (this.proj.cell * scale * 0.95) + 1.5);
    const wide = rnd(4.2, 5) + (9 - high) * 0.45;
    const s = {
      move, victim, mover, u, v, bu, bv, home, r,
      side: side(home),
      from: [...this.sideways(bu, bv, side([bu, bv]) * wide, (-2.4 * high) / 9), high],  // where the asteroid starts
      color: !glow ? FIRE : move.color === 'w' ? glow.white : glow.black,
      t0: performance.now(), t: 0, speed: this.opts.hurry?.() ? QUICK : 1,
      spin: rnd(0, ROCK.frames), shards: this.shatter(victim), cracks: this.crackLines(r),
      pic: this.snapshot(mover, CARGO_PX),   // the piece that comes back down
      leaveAt: T.leave, at: null, park: null,
    };
    if (lands !== mover.dataset.code) {  // a pawn comes down as what it promotes to
      const img = new Image();
      img.src = this.opts.pieceUrl(lands);
      img.decode().then(() => { s.pic = img; }, () => {});
    }
    victim.struck = true;
    this.strikes.push(s);
    this.opts.onCapture?.('start', { move, quick: s.speed > 1 });
    this.wake();
  }

  /** Starts drawing frames, until nothing is left to show. */
  wake() {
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

  /** How high the saucer hovers over a square: lower when there is little room above the board. */
  hover([u, v]) {
    const [, y, unit] = this.onSky([u, v, 0]);
    const room = (y - unit * SAUCER * 0.85) / (unit * 0.95);
    return Math.min(2.9, Math.max(1.75, room));
  }

  rockAt(s) {
    const k = clamp01(s.t / T.hit) ** 1.25;
    return [mix(s.from[0], s.bu, k), mix(s.from[1], s.bv, k), mix(s.from[2], 0.42, k)];
  }

  /** The asteroid hits: the captured piece flies apart, and the board around it jumps. */
  strike(s) {
    const { victim, bu, bv, r } = s;
    const l = Math.hypot(bu - s.from[0], bv - s.from[1]) || 1;
    const dx = (bu - s.from[0]) / l, dy = (bv - s.from[1]) / l, k = r / 0.4;
    s.hit = true;
    victim.style.visibility = 'hidden';
    this.spots.delete(victim);  // its shadow goes too
    this.redraw();
    for (const p of s.shards) {
      const [pu, pv] = this.sideways(bu, bv, p.x, 0);
      const a = rnd(0, 6.28), f = rnd(0.5, 2.6) * (0.75 + k * 0.35);
      this.bits.push({
        kind: 'shard', pic: p.pic, size: p.size, u: pu, v: pv, h: p.h,
        vu: Math.cos(a) * f + dx * 1.9, vv: Math.sin(a) * f + dy * 1.9, vh: rnd(1.2, 4.6) + p.h * 1.2,
        rot: 0, spin: rnd(-11, 11), life: 0, span: rnd(0.9, 1.5),
      });
    }
    this.debris(s, dx, dy);
    this.opts.onCapture?.('crash', { move: s.move, big: r >= 0.5 });
  }

  /** Rubble, sparks and dust, and a jolt for the board and the pieces near the hit. */
  debris(s, dx, dy) {
    const { bu: u, bv: v, r, color } = s, k = r / 0.4;
    for (let i = 0; i < 5 + k * 6; i++) {
      const a = rnd(0, 6.28), f = rnd(0.8, 3.4) * (0.7 + k * 0.4);
      this.bits.push({
        kind: 'chunk', size: r * rnd(0.2, 0.62), u, v, h: 0.35, color,
        vu: Math.cos(a) * f + dx, vv: Math.sin(a) * f + dy, vh: rnd(2.2, 6),
        frame: rnd(0, ROCK.frames), spin: rnd(-40, 40), life: 0, span: rnd(0.9, 1.6),
      });
    }
    for (let i = 0; i < 16 + k * 16; i++) {
      const a = rnd(0, 6.28), f = rnd(2, 8.5);
      this.bits.push({ kind: 'spark', u, v, h: 0.25, vu: Math.cos(a) * f, vv: Math.sin(a) * f, vh: rnd(1, 7), life: 0, span: rnd(0.25, 0.7), color, size: rnd(0.02, 0.045) });
    }
    this.puff(u, v, 12 + k * 6, k);
    // The pieces around it jump, the near ones first and highest. Not the one the saucer has come for.
    const c = this.proj.cell;
    for (const [sq, el] of Object.entries(this.pieceEls)) {
      const [x, y] = this.cell(sq);
      const d = Math.hypot(x + 0.5 - u, y + 0.5 - v);
      const up = c * 0.2 * k * (1 - d / (2 + k * 1.3));
      if (el === s.mover || d < 0.1 || up < 1) continue;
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

  /** How far up the beam a piece is (1: inside the saucer), `k` of the way through its ride. */
  ride(k) {
    return k * k * (1.6 - 0.6 * k);
  }

  /** Lifts the capturing piece up the beam and into the saucer. */
  liftMover(s) {
    const k = clamp01((s.t - T.lift) / (T.up - T.lift));
    if (!k || s.lifted) return;
    const { mover } = s;
    if (!s.lifting) {
      s.lifting = true;
      this.spots.delete(mover);  // its shadow goes
      this.redraw();
      mover.style.zIndex = 300;
    }
    if (k >= 1) {
      s.lifted = true;
      mover.style.visibility = 'hidden';
      return;
    }
    const c = this.proj.cell;
    const lift = mover.querySelector('.lift');
    lift.style.transition = 'none';
    lift.style.transform = `translate(${Math.sin(k * 11) * c * 0.07}px, ${-(this.hover(s.home) - 0.35) * c * 0.95 * this.ride(k)}px) rotate(${Math.sin(k * 8) * 16}deg) scale(${1 - (1 - SMALL) * k * k})`;
  }

  /** Is the beam on, and where does it shine? Up from where the piece stood, then down on its new square. */
  beamOf(s) {
    if (s.cut) return null;
    const up = clamp01((s.t - T.beam) / 0.12) * clamp01((T.up + 0.08 - s.t) / 0.1);
    if (up > 0) return { on: up, to: s.home, rise: 1 };
    const down = clamp01((s.t - T.down + 0.08) / 0.1) * clamp01((T.land + 0.14 - s.t) / 0.12);
    return down > 0 ? { on: down, to: [s.u, s.v], rise: -1 } : null;
  }

  /** Where the sun is on the sky canvas. Without a sun, a spot high over the far side of the board. */
  sunPoint(s) {
    const r = (this.sunny ? this.disc : this.el).getBoundingClientRect();
    if (this.sunny) return [r.left - this.skyAt[0], r.top - this.skyAt[1]];
    return [r.left - this.skyAt[0] + r.width * (0.5 - 0.3 * s.side), Math.max(16, r.top - this.skyAt[1] - r.height * 0.06)];
  }

  /** Where the saucer is on the sky canvas, its radius, and how far it leans. Null when it isn't there. */
  saucerAt(s) {
    if (s.t < T.come) return null;
    const { home, u, v } = s;
    let lean = Math.sin(s.t * 7) * 0.03;
    if (s.t >= s.leaveAt) {
      // It tips toward the sun, hangs for a moment, and is off: faster and smaller all the way.
      s.park ||= s.at;
      const k = (s.t - s.leaveAt) / (T.gone - T.leave);
      if (!s.park || k >= 1) return null;
      const [x0, y0, unit] = this.onSky(s.park), [sx, sy] = this.sunPoint(s);
      const ready = clamp01(k / 0.2), go = clamp01((k - 0.2) / 0.8) ** 2.6;
      const e = go - Math.sin(ready * Math.PI) * 0.03 * (1 - go);
      return { x: mix(x0, sx, e), y: mix(y0, sy, e), R: unit * SAUCER * (1 - go) ** 0.8, lean: lean + Math.sign(sx - x0) * 0.4 * ready, go, tail: [x0, y0] };
    }
    const bob = Math.sin(s.t * 9) * 0.05;
    if (s.t < T.arrive) {
      const k = 1 - (s.t - T.come) / (T.arrive - T.come), e = k * k * k - 0.35 * k * k * (1 - k);
      s.at = [...this.sideways(home[0], home[1], -s.side * 9 * e, -3 * e), this.hover(home) + bob + 3.5 * e];
      lean += s.side * 0.5 * k * k;
    } else {
      const k = clamp01((s.t - T.carry) / (T.over - T.carry)), e = k * k * (3 - 2 * k);
      s.at = [mix(home[0], u, e), mix(home[1], v, e), mix(this.hover(home), this.hover([u, v]), e) + bob];
      if (k > 0 && k < 1) lean += Math.sign(this.onSky([u, v, 0])[0] - this.onSky([...home, 0])[0]) * 0.3 * Math.sin(k * Math.PI);
    }
    const [x, y, unit] = this.onSky(s.at);
    return { x, y, R: unit * SAUCER, lean };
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
    if (this.showing()) {
      requestAnimationFrame(this.tick);
      return;
    }
    this.ticking = false;
    this.sky.hidden = this.scar.hidden = true;
  }

  /** Is anything still on its way, or fading? */
  showing() {
    return this.strikes.length > 0 || this.bits.length > 0;
  }

  advance(now, dt) {
    const ember = (u, v, h, vh, color, size, drift = 0) => this.bits.push({
      kind: 'ember', u, v, h, vu: rnd(-drift, drift), vv: rnd(-drift, drift), vh, life: 0, span: rnd(0.25, 0.6), color, size,
    });
    for (const s of [...this.strikes]) {
      // The show keeps to the clock, even when frames are slow, so that the sounds and the waits of others fit.
      const gone = Math.max(0, now - s.t0) / 1000, landed = T.land / s.speed;
      s.t = gone < landed ? gone * s.speed : T.land + gone - landed;
      if (!s.hit && !s.cut) {
        const p = this.rockAt(s);
        for (let i = 0; i < 2; i++) ember(p[0] + rnd(-0.5, 0.5) * s.r, p[1] + rnd(-0.5, 0.5) * s.r, p[2] + rnd(-0.5, 0.5) * s.r, rnd(-0.6, 0.8), s.color, s.r * rnd(0.12, 0.34), 0.6);
        if (s.t >= T.hit) this.strike(s);
      }
      if (s.landed || s.cut) continue;
      this.liftMover(s);
      const b = this.beamOf(s);
      if (b) ember(b.to[0] + rnd(-0.4, 0.4), b.to[1] + rnd(-0.4, 0.4), b.rise > 0 ? rnd(0, 0.8) : rnd(0.7, 1.6), b.rise * rnd(1.5, 3.5), BEAM, rnd(0.03, 0.08));
      if (s.t >= T.land) this.land(s);
    }
    // A show lasts until its cracks have cooled. One that was cut before the asteroid struck, until the saucer has gone.
    this.strikes = this.strikes.filter((s) => s.t < (s.hit ? T.hit + COOL : s.cut ? s.leaveAt + T.gone - T.leave + 0.4 : 99));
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
      if (b.h < 0.03 && b.vh < 0 && b.kind !== 'ember' && b.u > -RIM && b.u < 8 + RIM && b.v > -RIM && b.v < 8 + RIM) {
        b.h = 0.03;
        b.vh *= -0.32;
        b.vu *= 0.55;
        b.vv *= 0.55;
        if (b.spin) b.spin *= 0.5;
      }
      if (b.kind === 'chunk') b.frame += b.spin * dt;
      else if (b.spin) b.rot += b.spin * dt;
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
    this.skyAt = [box.left, box.top];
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

    for (const kind of ['dust', 'shard', 'chunk']) for (const b of this.bits) if (b.kind === kind) this.paintBit(g, b);
    for (const s of this.strikes) {
      if (!s.hit && !s.cut) this.paintRock(g, s);
      this.paintSaucer(g, s);
    }
    g.globalCompositeOperation = 'lighter';
    for (const b of this.bits) if (b.kind === 'spark' || b.kind === 'ember') this.paintBit(g, b);
    for (const s of this.strikes) {  // the flash of the hit
      const k = (s.t - T.hit) / 0.24;
      if (!s.hit || k > 1) continue;
      const [x, y, unit] = this.onSky([s.bu, s.bv, 0.35]);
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
    } else if (b.kind === 'chunk') {  // a bit of the asteroid, still hot
      g.globalAlpha = Math.min(1, left * 3);
      this.paintFrame(g, b.frame, x, y, unit * b.size, b.color, clamp01(1 - b.life * 1.6) * 0.75, 0, 0);
    } else {
      const d = unit * b.size;
      g.globalAlpha = Math.min(1, left * 3);
      g.save();
      g.translate(x, y);
      g.rotate(b.rot);
      g.drawImage(b.pic, -d / 2, -d / 2, d, d);
      g.restore();
    }
  }

  /** One view of the asteroid, glowing on the side (dx, dy) it is flying toward, or all over. */
  paintFrame(g, frame, x, y, radius, color, heat, dx, dy) {
    const { px, cols, frames } = ROCK, i = ((Math.floor(frame) % frames) + frames) % frames;
    const h = this.hot.getContext('2d'), m = px / 2;
    h.globalCompositeOperation = 'copy';
    h.drawImage(this.rock, (i % cols) * px, Math.floor(i / cols) * px, px, px, 0, 0, px, px);
    if (heat > 0) {
      h.globalCompositeOperation = 'source-atop';
      const c = h.createRadialGradient(m + dx * m * 0.85, m + dy * m * 0.85, 0, m + dx * m * 0.85, m + dy * m * 0.85, px * 0.78);
      c.addColorStop(0, `rgba(255,255,255,${0.95 * heat})`);
      c.addColorStop(0.28, rgba(color, 0.85 * heat));
      c.addColorStop(0.75, rgba(color, 0.12 * heat));
      c.addColorStop(1, rgba(color, 0));
      h.fillStyle = c;
      h.fillRect(0, 0, px, px);
    }
    const d = radius * 2 * 1.32;  // the pictures leave a little room around the rock
    g.drawImage(this.hot, x - d / 2, y - d / 2, d, d);
  }

  /** The asteroid on its way down, tumbling, with a tail of fire. */
  paintRock(g, s) {
    const [x, y, unit] = this.onSky(this.rockAt(s));
    const [ex, ey] = this.onSky([s.bu, s.bv, 0.42]), [sx, sy] = this.onSky(s.from);
    const l = Math.hypot(ex - sx, ey - sy) || 1, dx = (ex - sx) / l, dy = (ey - sy) / l;
    const R = unit * s.r;
    // The tail: long tapers behind the rock, then glows that flicker along it.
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
    this.paintFrame(g, s.spin + s.t * 46, x, y, R, s.color, 0.95, dx, dy);
  }

  /** The piece coming down the beam, growing until it stands on its new square. */
  paintCargo(g, s) {
    const k = clamp01((s.t - T.down) / (T.land - T.down)), q = 1 - k;
    if (s.landed || s.cut || !k) return;
    const art = this.art(), to = [s.u, s.v];
    const [x, y, scale] = this.proj.project(...this.proj.nearer(s.u, s.v, art.foot - 0.5));  // where its foot will stand
    const unit = this.proj.cell * scale, d = art.size * unit * (1 - (1 - SMALL) * q * q);
    g.save();
    g.translate(this.ox + x + Math.sin(q * 11) * unit * 0.07, this.oy + y - (this.hover(to) - 0.35) * unit * 0.95 * this.ride(q));
    g.rotate(Math.sin(q * 8) * 0.28);
    g.drawImage(s.pic, -d / 2, -d * art.baseY, d, d);
    g.restore();
  }

  paintSaucer(g, s) {
    const p = this.saucerAt(s);
    if (!p) {
      this.paintTwinkle(g, s);
      return;
    }
    const { x, y, R, lean } = p, unit = R / SAUCER;
    this.paintCargo(g, s);
    const b = this.beamOf(s);
    if (b) {
      const { on } = b;
      const [gx, gy, gu] = this.onSky([...b.to, 0]), top = R * 0.26, w = gu * 0.62, y0 = y + R * 0.38;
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
      // Rings of light running up the beam, or down it.
      g.strokeStyle = BEAM;
      g.lineWidth = Math.max(1, unit * 0.03);
      for (let i = 0; i < 4; i++) {
        const along = (s.t * 1.7 + i / 4) % 1, q = b.rise > 0 ? along : 1 - along, rw = w + (top - w) * q;
        g.globalAlpha = on * 0.6 * Math.sin(q * Math.PI);
        g.beginPath();
        g.ellipse(gx + (x - gx) * q, gy + (y0 - gy) * q, rw, rw * 0.45, 0, 0, 7);
        g.stroke();
      }
    }
    g.globalCompositeOperation = 'lighter';
    if (p.go > 0) {  // a streak behind it as it shoots off
      const [tx, ty] = [mix(x, p.tail[0], Math.min(1, p.go * 2.5) * 0.3), mix(y, p.tail[1], Math.min(1, p.go * 2.5) * 0.3)];
      const c = g.createLinearGradient(x, y, tx, ty);
      c.addColorStop(0, rgba(BEAM, 0.5));
      c.addColorStop(1, rgba(BEAM, 0));
      g.globalAlpha = 1;
      g.strokeStyle = c;
      g.lineCap = 'round';
      g.lineWidth = Math.max(1, R * 0.5);
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(tx, ty);
      g.stroke();
    }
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
      if (ly < 0 && Math.abs(lx) < 0.54) continue;  // behind the dome
      const d = R * (i % 3 === Math.floor(s.t * 9) % 3 ? 0.34 : 0.2);
      g.drawImage(this.glowOf(i % 2 ? '#ffd36b' : BEAM), lx * R - d / 2, (ly * 0.41 - 0.07) * R - d / 2, d, d);
    }
    g.restore();
    g.globalCompositeOperation = 'source-over';
  }

  /** A glint where the saucer went out of sight. */
  paintTwinkle(g, s) {
    const k = (s.t - s.leaveAt - (T.gone - T.leave)) / 0.32;
    if (!s.park || k < 0 || k >= 1) return;
    const [x, y] = this.sunPoint(s), unit = this.onSky(s.park)[2];
    const r = unit * 0.9 * Math.sin(k * Math.PI) ** 0.7;
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = 1 - k;
    g.drawImage(this.glowOf(BEAM), x - r * 0.5, y - r * 0.5, r, r);
    g.fillStyle = '#fff';
    for (const [w, h] of [[r, r * 0.05], [r * 0.05, r]]) {
      g.beginPath();
      g.ellipse(x, y, w, h, 0, 0, 7);
      g.fill();
    }
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
  }

  /** On the board: the light the asteroid throws ahead, the shockwave and the cracks as they cool, and the beam's light. */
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
        const k = clamp01(s.t / T.hit);
        if (!s.cut) pool(s.bu, s.bv, 3.4 - 1.7 * k, s.color, k ** 2.4 * 0.75);
        continue;
      }
      const t = s.t - T.hit, fade = clamp01((COOL - t) / 1.1), heat = clamp01(1 - t / 1.9);
      const r = s.r * 1.5;
      g.setTransform(cell, 0, 0, cell, (s.bu + RIM) * cell, (s.bv + RIM) * cell);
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
      pool(s.bu, s.bv, s.r * 4.5, s.color, clamp01(1 - t / 0.9) ** 2 * 0.85);
      const w = t / 0.45;
      if (w < 1) {  // the shockwave
        g.setTransform(cell, 0, 0, cell, (s.bu + RIM) * cell, (s.bv + RIM) * cell);
        g.globalCompositeOperation = 'lighter';
        for (const [width, color, a] of [[0.34, s.color, 0.35], [0.09, '#ffffff', 0.8]]) {
          g.globalAlpha = a * Math.sqrt(1 - w);
          g.strokeStyle = color;
          g.lineWidth = width;
          g.beginPath();
          g.arc(0, 0, (2.6 + s.r * 3) * (1 - (1 - w) ** 2), 0, 7);
          g.stroke();
        }
        g.globalCompositeOperation = 'source-over';
      }
    }
    for (const s of this.strikes) {
      const b = this.beamOf(s);
      if (b) pool(b.to[0], b.to[1], 1.3, BEAM, 0.3 * b.on);
    }
  }
}
