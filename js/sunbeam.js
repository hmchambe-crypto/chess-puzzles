// Captures on the 3D board, by the sun. A beam of sunlight hits the captured
// piece. It glows, chars, and crumbles to ash from the top down. Then the
// capturing piece hops over to its square as it always does.
//
// The beam comes from the sun when one is going around the board (js/sunboard.js).
// Without a sun it comes from off the top of the page.
//
// It adds to UfoBoard, which holds the capture back and owns the two canvases.
// The burning piece is drawn in a canvas of its own inside the piece, as sharp
// as the piece is and behind whatever stands in front of it.
import { UfoBoard } from './ufo.js';

const GOLD = '#ffc65c';
const AMBER = '#ff9a3c';
// When each part happens, in seconds.
const T = {
  reach: 0.07,                 // the beam gets to the piece
  char: 0.1, charred: 0.36,    // the piece darkens,
  crumble: 0.26, ash: 0.62,    // and is eaten away from the top down
  off: 0.52,                   // the beam lets go
  jump: 0.5,                   // the capturing piece sets off
};
const QUICK = 1.5;      // how much faster it goes while a clock runs
const COOL = 2.2;       // seconds the scorch mark takes to fade
const TEETH = 22;       // points along the burning edge
const MAX_PX = 720;     // the burning piece's picture is never bigger than this
const RIM = 0.36;       // the board's rim, in squares (as in sunboard.js)
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const rgba = (hex, a) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',')},${a})`;

export class SunbeamBoard extends UfoBoard {
  constructor(el, opts) {
    super(el, opts);
    this.burns = [];   // the captures being shown, and the scorch marks they left
    this.ashes = [];   // flakes on their way down
  }

  /** The sun needs no pictures. */
  ready() {
    return this.captures === 'sun' || super.ready();
  }

  /** The burn that hasn't let its capturing piece go yet. */
  burning() {
    return this.burns.find((b) => !b.jumped);
  }

  showLeft() {
    const b = this.held?.burn && this.burning();
    if (!b) return super.showLeft();
    return Math.max(0, (T.jump / b.speed) * 1000 - (performance.now() - b.t0)) + this.landingDelay(b.move);
  }

  showing() {
    return super.showing() || this.burns.length > 0 || this.ashes.length > 0;
  }

  endShow() {
    super.endShow();
    for (const b of this.burns) b.pane.remove();
    this.burns = [];
    this.ashes = [];
  }

  cut() {
    const b = this.held.burn;
    super.cut();
    if (!b) return;
    b.pane.remove();
    this.burns = this.burns.filter((o) => o !== b);
  }

  // ---------- The show ----------

  begin(at, victim, mover, move, lands) {
    if (this.captures !== 'sun') {
      super.begin(at, victim, mover, move, lands);
      return;
    }
    const [bu, bv] = this.cell(at).map((c) => c + 0.5);
    const art = this.art();
    // As sharp as the piece is on this screen.
    const scale = this.proj.project(bu, bv)[2];
    const px = Math.max(64, Math.min(MAX_PX, Math.round(art.size * this.proj.cell * scale * Math.min(3, devicePixelRatio || 1))));
    const pic = this.snapshot(victim, px);
    const pane = Object.assign(document.createElement('canvas'), { width: px, height: px, className: 'burnt' });
    pane.getContext('2d').drawImage(pic, 0, 0);
    victim.querySelector('.lift').append(pane);
    victim.classList.add('burning');
    victim.struck = true;  // nothing knocks it off later
    const b = {
      move, victim, bu, bv, art, px, pic, pane,
      box: this.outline(pic),
      teeth: Array.from({ length: TEETH + 1 }, () => rnd(-1, 1)),
      t0: performance.now(), t: 0, speed: this.opts.hurry?.() ? QUICK : 1,
      side: 0, jumped: false,
    };
    this.held.burn = b;
    this.burns.push(b);
    this.opts.onCapture?.('start', { move, show: 'sun', quick: b.speed > 1 });
    this.wake();
  }

  /** Where the piece is in its picture: left, right, top and bottom, each from 0 to 1. */
  outline(pic) {
    const N = 64, c = Object.assign(document.createElement('canvas'), { width: N, height: N });
    const g = c.getContext('2d', { willReadFrequently: true });
    const box = { x0: 1, x1: 0, y0: 1, y1: 0 };
    try {
      g.drawImage(pic, 0, 0, N, N);
      const a = g.getImageData(0, 0, N, N).data;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        if (a[(y * N + x) * 4 + 3] < 40) continue;
        box.x0 = Math.min(box.x0, x / N); box.x1 = Math.max(box.x1, (x + 1) / N);
        box.y0 = Math.min(box.y0, y / N); box.y1 = Math.max(box.y1, (y + 1) / N);
      }
    } catch { /* a picture that can't be read: then guess */ }
    return box.x1 > box.x0 ? box : { x0: 0.2, x1: 0.8, y0: 0.05, y1: 0.92 };
  }

  /** How far down the piece's picture the burning edge is, from 0 to 1. Above the piece before it starts. */
  edge(b) {
    const k = clamp01((b.t - T.crumble) / (T.ash - T.crumble));
    const { y0, y1 } = b.box, m = 0.05;
    return y0 - m + (y1 - y0 + 2 * m) * (k * k * (3 - 2 * k));
  }

  /** How strongly the beam shines, from 0 to 1. */
  shine(b) {
    return clamp01(b.t / 0.04) * clamp01((T.off + 0.12 - b.t) / 0.12);
  }

  /** A point of the piece's picture (x across, y down, each 0 to 1) -> its place over the board. */
  above(b, x, y) {
    const { art } = b;
    return [...this.sideways(b.bu, b.bv, (x - 0.5) * art.size, 0), Math.max(0.02, (art.baseY - y) * art.size)];
  }

  /** The piece is ash: the capturing piece hops over, as for any move. */
  jump(b) {
    const { position, move, marks } = this.held;
    this.held = null;
    b.jumped = true;
    const delay = this.landingDelay(move);
    this.putDown(position, move);
    if (marks) this.setMarks(marks);
    this.opts.onCapture?.('land', { move, show: 'sun', delay });
  }

  // ---------- Each frame ----------

  advance(now, dt) {
    super.advance(now, dt);
    for (const b of this.burns) {
      b.t = (Math.max(0, now - b.t0) / 1000) * b.speed;
      const { box } = b, y = this.edge(b);
      if (b.t > T.reach && b.t < T.ash) {
        // Flames, where there is still something to burn.
        const from = Math.max(box.y0, y);
        for (let i = 0; i < 2 && from < box.y1; i++) {
          const [u, v, h] = this.above(b, rnd(box.x0, box.x1) * 0.6 + 0.2, rnd(from, box.y1));
          this.bits.push({ kind: 'ember', u, v, h, vu: rnd(-0.25, 0.25), vv: rnd(-0.25, 0.25), vh: rnd(1.2, 3), life: 0, span: rnd(0.18, 0.4), color: i ? AMBER : GOLD, size: rnd(0.07, 0.17) });
        }
      }
      if (b.t > T.crumble && b.t < T.ash) {
        if (!b.shadowless) {
          b.shadowless = true;
          this.spots.delete(b.victim);
          this.redraw();
        }
        // Ash comes off the burning edge.
        for (let i = 0; i < 4; i++) {
          const [u, v, h] = this.above(b, rnd(box.x0, box.x1), y + rnd(-0.02, 0.03));
          this.ashes.push({ u, v, h, vu: rnd(-0.5, 0.5), vv: rnd(-0.5, 0.5), vh: rnd(-0.3, 0.9), rot: rnd(0, 6.28), spin: rnd(-9, 9), life: 0, span: rnd(0.5, 1.05), size: rnd(0.025, 0.06), pale: Math.random() < 0.6 });
        }
      }
      this.paintBurn(b, y);
      if (!b.jumped && b.t >= T.jump) this.jump(b);
    }
    this.burns = this.burns.filter((b) => {
      if (b.t < T.ash + COOL) return true;
      b.pane.remove();
      return false;
    });
    for (const a of this.ashes) {
      a.life += dt;
      a.vh -= 3.4 * dt;
      const drag = Math.exp(-2.2 * dt);
      a.vu *= drag;
      a.vv *= drag;
      a.u += a.vu * dt;
      a.v += a.vv * dt;
      a.h += a.vh * dt;
      a.rot += a.spin * dt;
      if (a.h < 0.02) Object.assign(a, { h: 0.02, vh: 0, vu: 0, vv: 0, spin: 0 });  // it lies where it fell
    }
    this.ashes = this.ashes.filter((a) => a.life < a.span);
  }

  /** The piece as it burns, in its own canvas: glowing, then dark, and gone above the burning edge. */
  paintBurn(b, edge) {
    const { px, pane, box } = b;
    if (!pane.isConnected || b.t > T.ash + 0.1) return;
    const g = pane.getContext('2d');
    const heat = clamp01((b.t - T.reach) / 0.08), char = clamp01((b.t - T.char) / (T.charred - T.char));
    g.globalCompositeOperation = 'copy';
    g.drawImage(b.pic, 0, 0);
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = rgba(GOLD, 0.6 * heat * (1 - char));
    g.fillRect(0, 0, px, px);
    g.fillStyle = `rgba(24,17,15,${0.82 * char})`;
    g.fillRect(0, 0, px, px);
    // The edge glows as it eats its way down.
    const y = edge * px, deep = (box.y1 - box.y0) * px * 0.24;
    const hot = g.createLinearGradient(0, y - px * 0.05, 0, y + deep);
    hot.addColorStop(0, 'rgba(255,255,255,1)');
    hot.addColorStop(0.3, 'rgba(255,244,200,.95)');
    hot.addColorStop(0.55, rgba(GOLD, 0.8));
    hot.addColorStop(1, rgba(AMBER, 0));
    g.fillStyle = hot;
    g.fillRect(0, y - px * 0.05, px, deep + px * 0.05);
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = '#000';
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(px, 0);
    for (let i = TEETH; i >= 0; i--) g.lineTo((i / TEETH) * px, y + b.teeth[i] * px * 0.022);
    g.fill();
  }

  /** Where the beam starts, on the page's canvas: the sun, or a spot off the top of the page. */
  beamFrom(b, x, y) {
    if (this.sunny) return this.sunPoint(b);
    // From the side of the page the piece is nearer to, so the beam is steep and short.
    b.side ||= x < this.sky.getBoundingClientRect().width / 2 ? -1 : 1;
    return [x + b.side * (y + 80) * 0.5, -80];
  }

  paint() {
    super.paint();
    const g = this.sky.getContext('2d');
    for (const a of this.ashes) {
      const [x, y, unit] = this.onSky([a.u, a.v, a.h]);
      const d = unit * a.size;
      g.globalAlpha = Math.min(1, (1 - a.life / a.span) * 2.5);
      g.fillStyle = a.pale ? '#c3c6cf' : '#6c6d76';
      g.save();
      g.translate(x, y);
      g.rotate(a.rot);
      g.fillRect(-d / 2, -d * 0.3, d, d * 0.6);
      g.restore();
    }
    g.globalCompositeOperation = 'lighter';
    g.lineCap = 'round';
    for (const b of this.burns) {
      const on = this.shine(b);
      if (!on) continue;
      // It shines on the middle of what is left of the piece.
      const { box } = b;
      const [x, y, unit] = this.onSky(this.above(b, 0.5, (Math.max(box.y0, this.edge(b)) + box.y1) / 2));
      const [sx, sy] = this.beamFrom(b, x, y);
      const k = clamp01(b.t / T.reach), ex = sx + (x - sx) * k, ey = sy + (y - sy) * k;
      const flicker = 0.9 + 0.1 * Math.sin(b.t * 70);
      for (const [wide, color, a] of [[0.56, AMBER, 0.16], [0.3, GOLD, 0.4], [0.13, '#fff6d8', 0.75], [0.05, '#ffffff', 1]]) {
        g.globalAlpha = a * on * flicker;
        g.strokeStyle = color;
        g.lineWidth = Math.max(1, unit * wide);
        g.beginPath();
        g.moveTo(sx, sy);
        g.lineTo(ex, ey);
        g.stroke();
      }
      const glow = this.glowOf(GOLD);
      if (this.sunny) {  // the sun flares
        const d = unit * 3.2 * flicker;
        g.globalAlpha = 0.85 * on;
        g.drawImage(glow, sx - d / 2, sy - d / 2, d, d);
      }
      if (k >= 1) {
        const d = unit * 1.5 * flicker;
        g.globalAlpha = 0.55 * on;
        g.drawImage(glow, x - d / 2, y - d / 2, d, d);
      }
    }
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
  }

  /** On the board: the beam's light, and the scorch mark it leaves. */
  paintGround() {
    super.paintGround();
    const g = this.scar.getContext('2d');
    const cell = this.scar.width / (8 + 2 * RIM);
    for (const b of this.burns) {
      g.setTransform(cell, 0, 0, cell, (b.bu + RIM) * cell, (b.bv + RIM) * cell);
      const burnt = clamp01((b.t - T.reach) / 0.3), fade = clamp01((T.ash + COOL - b.t) / 1.2);
      const mark = g.createRadialGradient(0, 0, 0.05, 0, 0, 0.5);
      mark.addColorStop(0, 'rgba(8,7,9,.85)');
      mark.addColorStop(0.6, 'rgba(14,12,14,.5)');
      mark.addColorStop(1, 'rgba(14,12,14,0)');
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = burnt * fade;
      g.fillStyle = mark;
      g.fillRect(-0.5, -0.5, 1, 1);
      const on = this.shine(b);
      if (on) {
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = 0.7 * on;
        g.drawImage(this.glowOf(GOLD), -1.7, -1.7, 3.4, 3.4);
      }
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
  }
}
