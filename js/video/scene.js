// Draws a highlight video, one frame at a time. A frame depends only on its
// time, never on the frames before it, so the video comes out the same however
// fast or slow the device is.

import { pieceUrl, standingArt, getBoard } from '../themes.js';

export const WIDTH = 1080;
export const HEIGHT = 1920;

const FILES = 'abcdefgh';
const PIECES = 'night3d';
const BOARD = 'night';
const FONT = 'Archivo Wide';
const LIGHT = { w: '#38b6ff', b: '#ff9a1f', check: '#ff2e7e' };
const TEXT = { w: '#8fe6ff', b: '#ffb347' };
const CENTER = { x: WIDTH / 2, y: HEIGHT * 0.41 };  // where the camera's target ends up
const DISTANCE = 13;             // from the camera to its target, in squares
const RIM = 0.36;                // the frame around the squares, in squares
const FALL = 0.16;               // seconds a slammed piece takes to come down
const LIFT = 1.5;                // how high it is held first, in squares
const CAPTION_Y = 1345;

// ---------- Small math ----------

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const mix = (a, b, k) => a + (b - a) * k;
const smooth = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
const easeOut = (x) => 1 - (1 - clamp(x)) ** 3;
const span = (t, a, b) => clamp((t - a) / (b - a));
/** 0 -> 1 -> 0, with the given fade lengths at each end. */
const window01 = (t, a, b, fadeIn = 0.2, fadeOut = 0.2) => Math.min(span(t, a, a + fadeIn), 1 - span(t, b - fadeOut, b));

function randomFrom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// ---------- Pictures ----------

let assets = null;

/** Loads the pictures and the caption font (once). */
export function loadAssets() {
  assets ||= (async () => {
    const image = async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      return img;
    };
    const codes = ['w', 'b'].flatMap((c) => [...'KQRBNP'].map((t) => c + t));
    const board = await getBoard(BOARD);
    const font = new FontFace(FONT, `url("${new URL('../../fonts/archivo-wide.woff2', import.meta.url).href}")`);
    const [texture, , ...pieces] = await Promise.all([
      image(board.imageUrl),
      font.load().then((f) => document.fonts.add(f)),
      ...codes.map((c) => image(pieceUrl(PIECES, c))),
    ]);
    return { art: standingArt(PIECES), texture, frame: board.frame, pieces: Object.fromEntries(codes.map((c, i) => [c, pieces[i]])) };
  })().catch((err) => {
    assets = null;
    throw err;
  });
  return assets;
}

/** The whole board seen from above, with its frame and a crisp edge around every square. */
function paintBoard({ texture, frame }) {
  const cell = 200;
  const rim = RIM * cell;
  const c = makeCanvas(cell * 8 + rim * 2, cell * 8 + rim * 2);
  const g = c.getContext('2d');
  g.fillStyle = frame || '#262c38';
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = 'rgba(150, 205, 255, .45)';
  g.lineWidth = 4;
  g.strokeRect(2, 2, c.width - 4, c.height - 4);
  g.imageSmoothingQuality = 'high';
  g.drawImage(texture, rim, rim, cell * 8, cell * 8);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const px = rim + x * cell, py = rim + y * cell;
      g.fillStyle = (x + y) % 2 ? 'rgba(4, 7, 14, .3)' : 'rgba(150, 175, 205, .08)';
      g.fillRect(px, py, cell, cell);
      g.fillStyle = 'rgba(255, 255, 255, .1)';
      g.fillRect(px, py, cell, 2);
      g.fillRect(px, py, 2, cell);
      g.fillStyle = 'rgba(0, 0, 0, .5)';
      g.fillRect(px, py + cell - 3, cell, 3);
      g.fillRect(px + cell - 3, py, 3, cell);
    }
  }
  return { canvas: c, cell, rim };
}

function paintSky() {
  const c = makeCanvas(WIDTH, HEIGHT);
  const g = c.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 0, HEIGHT);
  sky.addColorStop(0, '#0a1530');
  sky.addColorStop(0.45, '#070c1b');
  sky.addColorStop(1, '#0a1230');
  g.fillStyle = sky;
  g.fillRect(0, 0, WIDTH, HEIGHT);
  for (const [x, y, r, color] of [[200, 260, 620, 'rgba(38, 84, 190, .3)'], [900, 1650, 760, 'rgba(46, 56, 170, .32)']]) {
    const glow = g.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, color);
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, WIDTH, HEIGHT);
  }
  return c;
}

/** Darkens the edges of the picture and the area behind the captions. */
function paintShade() {
  const c = makeCanvas(WIDTH / 2, HEIGHT / 2);
  const g = c.getContext('2d');
  const w = c.width, h = c.height;
  const edge = g.createRadialGradient(w / 2, h * 0.42, w * 0.55, w / 2, h * 0.46, h * 0.68);
  edge.addColorStop(0, 'rgba(3, 5, 14, 0)');
  edge.addColorStop(1, 'rgba(3, 5, 14, .82)');
  g.fillStyle = edge;
  g.fillRect(0, 0, w, h);
  return c;
}

function paintGlow(color) {
  const c = makeCanvas(256, 256);
  const g = c.getContext('2d');
  const r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  r.addColorStop(0, color);
  r.addColorStop(0.35, color + '88');
  r.addColorStop(1, color + '00');
  g.fillStyle = r;
  g.fillRect(0, 0, 256, 256);
  return c;
}

// ---------- The scene ----------

export class Scene {
  constructor(plan, loaded) {
    this.plan = plan;
    this.art = loaded.art;
    this.images = loaded.pieces;
    this.board = paintBoard(loaded);
    this.sky = paintSky();
    this.shade = paintShade();
    this.glows = Object.fromEntries(Object.entries({ ...LIGHT, white: '#ffffff', dark: '#000000' }).map(([k, c]) => [k, paintGlow(c)]));
    this.moves = plan.beats.filter((b) => b.type === 'move');
    this.outro = plan.beats[plan.beats.length - 1];
    this.track();
    this.film();
    const rnd = randomFrom(7);
    this.dust = Array.from({ length: 90 }, () => ({
      x: rnd(), y: rnd(), depth: 0.3 + rnd() * 1.2, r: 1 + rnd() * 2.6, vx: (rnd() - 0.5) * 14, vy: 8 + rnd() * 26, a: 0.15 + rnd() * 0.55, wink: rnd() * 6,
    }));
    this.shapes = Array.from({ length: 12 }, () => ({ x: rnd(), y: rnd(), r: 14 + rnd() * 40, sides: 3 + Math.floor(rnd() * 4), spin: (rnd() - 0.5) * 0.7, vy: -6 - rnd() * 14, a: 0.05 + rnd() * 0.09 }));
    const g = makeCanvas(8, 8).getContext('2d');
    this.captions = plan.captions.map((c, i) => this.prepareCaption(g, c, plan.captions[i + 1]));
  }

  /** Middle of a square, in squares from the top left corner of the picture. */
  spot(sq) {
    const f = FILES.indexOf(sq[0]);
    const r = Number(sq[1]) - 1;
    return this.plan.orientation === 'w' ? [f + 0.5, 7.5 - r] : [7.5 - f, r + 0.5];
  }

  // ----- What every piece does, from start to end -----

  track() {
    const { beats, positions } = this.plan;
    const at = {};
    this.pieces = Object.entries(positions[0]).map(([sq, code]) => (at[sq] = { codes: [{ t: -1, code }], start: this.spot(sq), segs: [], dead: null }));
    const plies = [];
    for (const b of beats) {
      if (b.type === 'move') this.trackMove(at, b);
      else if (b.type === 'skip') plies.push(b);
      if (b.type === 'skip') this.trackSkip(at, b);
    }
    // The loser's king on the run, for the glowing trail behind it.
    const last = this.moves[this.moves.length - 1];
    this.hunt = null;
    if (last?.ply.mate) {
      const start = this.moves.find((b) => b.ply.toMate);
      const steps = this.moves.filter((b) => b.ply.piece === 'k' && b.ply.color !== last.ply.color && b.land > start.t0);
      if (steps.length >= 2) this.hunt = [{ t: steps[0].t0, sq: steps[0].ply.from }, ...steps.map((b) => ({ t: b.land, t0: b.t0, sq: b.ply.to }))];
      const total = start.ply.toMate;
      this.countdown = total >= 2 ? { t0: start.t0, total, color: last.ply.color === 'w' ? 'b' : 'w', hits: this.moves.filter((b) => b.ply.toMate).map((b) => b.land) } : null;
    }
  }

  trackMove(at, b) {
    const { ply } = b;
    const mover = at[ply.from];
    if (!mover) return;
    if (ply.captureSquare && at[ply.captureSquare]) {
      const [u] = this.spot(ply.to), [u0] = this.spot(ply.from);
      at[ply.captureSquare].dead = { t: b.land, dir: u >= u0 ? 1 : -1, hard: b.liftAt !== undefined };
      delete at[ply.captureSquare];
    }
    delete at[ply.from];
    at[ply.to] = mover;
    const slam = b.liftAt !== undefined;
    mover.segs.push({ t0: slam ? b.liftAt : b.t0, t1: b.land, from: this.spot(ply.from), to: this.spot(ply.to), style: slam ? 'slam' : ply.piece === 'n' ? 'jump' : 'hop', color: ply.color });
    if (ply.promotion) mover.codes.push({ t: b.land, code: ply.color + ply.promotion.toUpperCase() });
    const rook = { k: ['h', 'f'], q: ['a', 'd'] }[/[kq]/.exec(ply.flags)?.[0]];
    if (rook) {
      const [from, to] = rook.map((f) => f + ply.from[1]);
      if (at[from]) {
        at[from].segs.push({ t0: b.t0, t1: b.land + 0.1, from: this.spot(from), to: this.spot(to), style: 'jump', color: ply.color });
        at[to] = at[from];
        delete at[from];
      }
    }
    if (ply.mate) at[ply.enemyKing].falls = b.land + 0.75;
  }

  /** Fast-forward: every piece glides straight to where it is some moves later. */
  trackSkip(at, b) {
    const before = Object.entries(at);
    const target = this.plan.positions[b.to];
    const [t0, t1] = [b.t0 + 0.05, b.t0 + 0.75];
    const left = [];
    const next = {};
    for (const [sq, p] of before) {
      if (target[sq] === p.codes[p.codes.length - 1].code) next[sq] = p;
      else left.push([sq, p]);
    }
    for (const [sq, code] of Object.entries(target)) {
      if (next[sq]) continue;
      let i = left.findIndex(([, p]) => p.codes[p.codes.length - 1].code === code);
      if (i < 0) {
        // Promoted while we weren't looking.
        i = left.findIndex(([, p]) => p.codes[p.codes.length - 1].code === code[0] + 'P');
        left[i][1].codes.push({ t: t1, code });
      }
      const [[from, p]] = left.splice(i, 1);
      p.segs.push({ t0, t1, from: this.spot(from), to: this.spot(sq), style: 'glide' });
      next[sq] = p;
    }
    for (const [, p] of left) p.dead = { t: t0 + 0.2, fade: true };
    for (const sq of Object.keys(at)) delete at[sq];
    Object.assign(at, next);
  }

  /** Where a piece is: { u, v, h, code, alpha, tilt }, or null if it is gone. */
  pieceAt(p, t) {
    const gone = p.dead ? t - p.dead.t : -1;
    if (gone > (p.dead?.hard ? 0.9 : 0.55)) return null;
    let code = p.codes[0].code;
    for (const c of p.codes) if (t >= c.t) code = c.code;
    let [u, v] = p.start;
    let h = 0, blur = null, lean = 0;
    for (const s of p.segs) {
      if (t < s.t0) break;
      const k = span(t, s.t0, s.t1);
      if (k >= 1) { [u, v] = s.to; continue; }
      let m;
      if (s.style === 'slam') {
        const drop = s.t1 - FALL;
        if (t < drop) {
          const up = easeOut((t - s.t0) / (drop - s.t0));
          h = LIFT * up + Math.sin(t * 9) * 0.02 * up;
          m = 0.45 * smooth((t - s.t0) / (drop - s.t0));
        } else {
          const f = span(t, drop, s.t1);
          h = LIFT * (1 - f * f);
          m = 0.45 + 0.55 * f;
        }
      } else {
        m = s.style === 'glide' ? smooth(k) : k < 0.5 ? 2 * k * k : 1 - 2 * (1 - k) ** 2;
        h = Math.sin(Math.PI * k) * (s.style === 'jump' ? 0.8 : 0.2);
        if (s.style !== 'glide') blur = s;
      }
      u = mix(s.from[0], s.to[0], m);
      v = mix(s.from[1], s.to[1], m);
    }
    let alpha = 1;
    if (gone >= 0) {
      if (p.dead.fade) alpha = 1 - gone / 0.5;
      else {
        const len = p.dead.hard ? 0.9 : 0.55;
        const k = gone / len;
        u += p.dead.dir * (p.dead.hard ? 2.4 : 1.1) * easeOut(k);
        v -= (p.dead.hard ? 0.8 : 0.2) * k;
        h += Math.sin(Math.PI * Math.min(1, k * 1.1)) * (p.dead.hard ? 1.3 : 0.5);
        lean = p.dead.dir * k * (p.dead.hard ? 5 : 2.2);
        alpha = 1 - k * k;
      }
    }
    if (p.falls && t > p.falls) {
      // The king tips over, and rocks a little when it hits the board.
      const k = (t - p.falls) / 0.42;
      lean = k < 1 ? 1.45 * k * k : 1.45 - Math.abs(Math.sin((k - 1) * 4)) * 0.2 * Math.exp(-(k - 1) * 2.2);
    }
    return { u, v, h, code, alpha, lean, blur };
  }

  // ----- Camera -----

  /** Plans the camera: a list of targets, followed smoothly like on a spring. */
  film() {
    const { beats, duration } = this.plan;
    const shots = [];
    const look = (t, sqs, zoom, extra = {}) => {
      const spots = sqs.map((s) => (typeof s === 'string' ? this.spot(s) : s));
      const u = spots.reduce((a, s) => a + s[0], 0) / spots.length;
      const v = spots.reduce((a, s) => a + s[1], 0) / spots.length;
      shots.push({ t, u, v, zoom, tilt: 33, roll: 0, speed: 5, ...extra });
    };
    let side = 1;
    for (const b of beats) {
      if (b.type === 'intro') {
        look(b.t0, [[4, 4.4]], 150, { tilt: 34, speed: 2.2 });
      } else if (b.type === 'skip') {
        look(b.t0, [[4, 4]], 142, { tilt: 30, roll: side * 2 });
      } else if (b.type === 'outro') {
        if (!this.moves[this.moves.length - 1]?.ply.mate) look(b.t0, [[4, 4]], 140, { tilt: 40, speed: 2 });
        else look(b.t0, [this.moves[this.moves.length - 1].ply.enemyKing, [4, 4]], 175, { tilt: 42, roll: -2, speed: 1.6 });
      } else {
        const p = b.ply;
        side = -side;
        if (b.kind === 'quick') look(b.t0, [p.to, p.to, p.from, [4, 4]], 180, { roll: side * 1.2 });
        else if (b.kind === 'hit') look(b.t0, p.check ? [p.to, p.enemyKing] : [p.to, p.to, p.from], 208, { roll: side * 2.5, speed: 7 });
        else {
          const all = b.lines.flatMap((l) => l.moves.flatMap((m) => [m.from, m.to]));
          if (all.length) {
            const spots = [...all, p.from].map((s) => this.spot(s));
            const [us, vs] = [0, 1].map((i) => spots.map((s) => s[i]));
            const width = Math.max(...us) - Math.min(...us) + 1.7;
            const height = Math.max(...vs) - Math.min(...vs) + 2;
            look(b.t0, [[(Math.max(...us) + Math.min(...us)) / 2, (Math.max(...vs) + Math.min(...vs)) / 2]],
              clamp(Math.min(WIDTH / width, 1150 / height), 126, 215), { tilt: 28, speed: 6 });
          }
          look(b.liftAt, [p.from, p.to], 235, { tilt: 41, roll: side * 4, speed: 4.5 });
          look(b.land - 0.1, [p.to], 262, { tilt: 38, roll: side * 3, speed: 13 });
          if (b.kind === 'mate') look(b.land + 0.6, [p.enemyKing, p.enemyKing, p.to], 285, { tilt: 43, roll: -side * 3, speed: 3 });
          else look(b.land + 0.7, p.check ? [p.to, p.enemyKing] : [p.to, p.to, [4, 4]], 205, { roll: side * 1.5, speed: 3.5 });
        }
      }
    }
    // Follow the targets in small steps, and keep every position on file.
    const RATE = (this.rate = 120);
    const keys = ['u', 'v', 'zoom', 'tilt', 'roll'];
    const pos = { u: 4, v: 5.2, zoom: 112, tilt: 60, roll: -7 };
    const vel = Object.fromEntries(keys.map((k) => [k, 0]));
    this.path = [];
    let s = 0;
    for (let i = 0; i <= duration * RATE + 1; i++) {
      while (shots[s + 1] && shots[s + 1].t <= i / RATE) s++;
      const goal = { ...shots[s] };
      // Keep the board in the picture: at most about a square of empty space beside it.
      const half = WIDTH / 2 / goal.zoom - 0.9;
      goal.u = half >= 4 ? 4 : clamp(goal.u, half, 8 - half);
      goal.v = clamp(goal.v, 1.5, 6.2);
      for (const k of keys) {
        vel[k] += (goal.speed ** 2 * (goal[k] - pos[k]) - 2 * goal.speed * vel[k]) / RATE;
        pos[k] += vel[k] / RATE;
      }
      this.path.push({ ...pos });
    }
  }

  cameraAt(t) {
    const x = clamp(t * this.rate, 0, this.path.length - 1.001);
    const a = this.path[Math.floor(x)], b = this.path[Math.floor(x) + 1];
    const k = x % 1;
    const cam = {};
    for (const key of Object.keys(a)) cam[key] = mix(a[key], b[key], k);
    cam.roll += Math.sin(t * 0.7) * 0.6;
    cam.x = CENTER.x;
    cam.y = CENTER.y;
    // Every landing gives the camera a knock.
    for (const m of this.moves) {
      const d = t - m.land;
      if (d < 0 || d > 0.8) continue;
      const power = m.liftAt !== undefined ? 26 : m.kind === 'hit' ? 9 : 2.5;
      const fade = Math.exp(-d * 8);
      cam.x += Math.sin(d * 75) * power * fade;
      cam.y += Math.cos(d * 62) * power * fade;
      cam.zoom *= 1 + (power / 420) * fade;
    }
    const a0 = (cam.tilt * Math.PI) / 180;
    cam.sin = Math.sin(a0);
    cam.cos = Math.cos(a0);
    cam.f = cam.zoom * DISTANCE;
    const r = (cam.roll * Math.PI) / 180;
    cam.rollSin = Math.sin(r);
    cam.rollCos = Math.cos(r);
    return cam;
  }

  /** Board point (and height above it) -> [x, y, pixels per square] in the picture. */
  project(u, v, h = 0) {
    const c = this.cam;
    const y = v - c.v;
    const s = c.f / (DISTANCE - y * c.sin - h * c.cos);
    const px = (u - c.u) * s;
    const py = (y * c.cos - h * c.sin) * s;
    return [c.x + px * c.rollCos - py * c.rollSin, c.y + px * c.rollSin + py * c.rollCos, s];
  }

  // ----- Drawing -----

  /** Draws the frame at `t` seconds. */
  draw(g, t) {
    this.g = g;
    this.t = t;
    this.cam = this.cameraAt(t);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    g.drawImage(this.sky, 0, 0);
    this.drawShapes();
    this.drawBoard();
    this.drawSquares();
    this.drawRings();
    this.drawPieces();
    this.drawTrails();
    this.drawHunt();
    this.drawFreeze();
    this.drawSparks();
    this.drawDust();
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.drawImage(this.shade, 0, 0, WIDTH, HEIGHT);
    this.drawOutroShade();
    this.drawCountdown();
    this.drawCaptions();
    this.drawFlash();
  }

  drawShapes() {
    const { g, t } = this;
    g.strokeStyle = '#8fc4ff';
    g.lineWidth = 2;
    for (const s of this.shapes) {
      const y = (((s.y * HEIGHT + s.vy * t) % HEIGHT) + HEIGHT) % HEIGHT;
      g.globalAlpha = s.a;
      g.beginPath();
      for (let i = 0; i <= s.sides; i++) {
        const a = (i / s.sides) * Math.PI * 2 + s.spin * t;
        g.lineTo(s.x * WIDTH + Math.cos(a) * s.r, y + Math.sin(a) * s.r);
      }
      g.stroke();
    }
    g.globalAlpha = 1;
  }

  /** The board in perspective: thin strips, because each picture row is one straight line across it. */
  drawBoard() {
    const { g, cam, board } = this;
    const { canvas, cell, rim } = board;
    const STRIP = 3;
    g.save();
    g.translate(cam.x, cam.y);
    g.rotate((cam.roll * Math.PI) / 180);
    const rowAt = (y) => (y * DISTANCE) / (cam.f * cam.cos + y * cam.sin);
    const edge = (v) => { const y = v - cam.v; return (y * cam.cos * cam.f) / (DISTANCE - y * cam.sin); };
    const top = Math.max(edge(-RIM), -cam.y - 160);
    const bottom = Math.min(edge(8 + RIM), HEIGHT - cam.y + 160);
    for (let y = top; y < bottom; y += STRIP) {
      const y2 = Math.min(y + STRIP, bottom);
      const v1 = rowAt(y), v2 = rowAt(y2);
      const s = cam.f / (DISTANCE - ((v1 + v2) / 2) * cam.sin);
      const src = (v1 + cam.v) * cell + rim;
      const srcH = Math.max(0.5, (v2 - v1) * cell);
      g.drawImage(canvas, 0, clamp(src, 0, canvas.height - srcH), canvas.width, srcH,
        (-RIM - cam.u) * s, y, (8 + RIM * 2) * s, y2 - y + 0.8);
    }
    // The front edge of the board, so it reads as a solid slab.
    const front = edge(8 + RIM);
    if (front < HEIGHT) {
      const s = cam.f / (DISTANCE - (8 + RIM - cam.v) * cam.sin);
      g.fillStyle = '#10141d';
      g.fillRect((-RIM - cam.u) * s, front - 1, (8 + RIM * 2) * s, 0.3 * s * cam.sin + 8);
    }
    g.restore();
  }

  quad(u, v, size = 1) {
    const { g } = this;
    const r = size / 2;
    g.beginPath();
    for (const [du, dv] of [[-r, -r], [r, -r], [r, r], [-r, r]]) {
      const [x, y] = this.project(u + du, v + dv);
      g.lineTo(x, y);
    }
    g.closePath();
  }

  lightSquare(sq, light, alpha) {
    if (alpha <= 0.01) return;
    const { g } = this;
    const [u, v] = this.spot(sq);
    const [x, y, s] = this.project(u, v);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 0.8 * alpha;
    g.fillStyle = LIGHT[light];
    this.quad(u, v, 0.99);
    g.fill();
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = 0.55 * alpha;
    g.drawImage(this.glows[light], x - s * 1.15, y - s * 1.0, s * 2.3, s * 2.0);
    g.globalAlpha = 0.35 * alpha;
    g.drawImage(this.glows.white, x - s * 0.6, y - s * 0.5, s * 1.2, s);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }

  drawSquares() {
    const { t } = this;
    this.moves.forEach((m, i) => {
      if (t < m.t0) return;
      const next = this.moves[i + 1];
      const skip = this.plan.beats.find((b) => b.type === 'skip' && b.t0 >= m.t1 - 0.01 && (!next || b.t0 < next.t0));
      const over = Math.min(next?.t0 ?? Infinity, skip?.t0 ?? Infinity);
      const fade = 1 - span(t, over, over + 0.3);
      if (fade <= 0) return;
      const p = m.ply;
      const start = m.liftAt ?? m.t0;
      this.lightSquare(p.from, p.color, span(t, start, start + 0.12) * fade * 0.75);
      this.lightSquare(p.to, p.color, span(t, m.land - 0.03, m.land + 0.02) * fade);
      if (p.check) this.lightSquare(p.enemyKing, 'check', span(t, m.land, m.land + 0.1) * fade);
    });
  }

  ring(u, v, r, width, color, alpha) {
    if (alpha <= 0) return;
    const { g } = this;
    g.globalAlpha = alpha;
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const [x, y] = this.project(u + Math.cos(a) * r, v + Math.sin(a) * r);
      g.lineTo(x, y);
    }
    g.stroke();
  }

  drawRings() {
    const { g, t } = this;
    g.globalCompositeOperation = 'lighter';
    for (const m of this.moves) {
      const d = t - m.land;
      if (d < 0 || d > 1.3) continue;
      const [u, v] = this.spot(m.ply.to);
      const color = LIGHT[m.ply.color];
      const slam = m.liftAt !== undefined;
      const k = d / (slam ? 1.2 : 0.7);
      if (k < 1) {
        const r = 0.4 + easeOut(k) * (slam ? 3.6 : m.kind === 'hit' ? 1.5 : 0.9);
        this.ring(u, v, r, slam ? 26 : 14, color, (1 - k) * 0.4);
        this.ring(u, v, r, slam ? 7 : 4, '#ffffff', (1 - k) * 0.8);
        if (slam) this.ring(u, v, r * 0.6, 10, color, (1 - k) * 0.6);
      }
      if (m.ply.check) {
        const [ku, kv] = this.spot(m.ply.enemyKing);
        const c = 0.5 + 0.06 * Math.sin(d * 18);
        this.ring(ku, kv, c, 12, LIGHT.check, (1 - span(d, 0.6, 1.3)) * 0.8);
        this.ring(ku, kv, c, 4, '#ffffff', (1 - span(d, 0.6, 1.3)) * 0.8);
      }
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }

  /** One standing piece. `light` adds a glow in that color. */
  drawPiece(s, { light = null, ghost = false } = {}) {
    const { g } = this;
    const [gx, gy, gs] = this.project(s.u, s.v + 0.04);
    if (!ghost) {
      const spread = 1 + s.h * 0.25;
      g.globalAlpha = 0.6 * s.alpha * Math.max(0.25, 1 - s.h * 0.45);
      g.drawImage(this.glows.dark, gx - gs * 0.52 * spread, gy - gs * 0.27 * spread, gs * 1.04 * spread, gs * 0.5 * spread);
    }
    const [x, y, sc] = this.project(s.u, s.v + 0.04, s.h);
    const size = this.art.size * sc;
    if (light) {
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.5 * s.alpha;
      g.drawImage(this.glows[light], x - size * 0.75, y - size * 1.05, size * 1.5, size * 1.5);
      g.globalCompositeOperation = 'source-over';
    }
    g.save();
    g.translate(x, y);
    g.rotate((this.cam.roll * Math.PI) / 180 + (s.lean || 0));
    g.globalAlpha = s.alpha;
    const img = this.images[s.code];
    g.drawImage(img, -size / 2, -size * this.art.baseY, size, size);
    if (light || s.lit) {
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = s.alpha * (light ? 0.18 : s.lit);
      g.drawImage(img, -size / 2, -size * this.art.baseY, size, size);
    }
    g.restore();
    g.globalAlpha = 1;
  }

  drawPieces() {
    const { t } = this;
    const list = [];
    for (const p of this.pieces) {
      const s = this.pieceAt(p, t);
      if (!s) continue;
      if (s.blur) {
        // A fast piece leaves a few fading copies behind.
        for (let i = 3; i >= 1; i--) {
          const old = this.pieceAt(p, t - i * 0.016);
          if (old?.blur === s.blur) list.push({ ...old, alpha: 0.22 / i + 0.05, order: s.v - 0.01 });
        }
      }
      // A little extra light on the piece that just landed.
      const last = p.segs.findLast?.((q) => q.t1 <= t && q.color) ?? p.segs.filter((q) => q.t1 <= t && q.color).pop();
      s.lit = last ? 0.32 * Math.exp(-(t - last.t1) * 2.5) : 0;
      s.order = s.v + (s.h > 0.9 ? 2 : 0);
      list.push(s);
    }
    list.sort((a, b) => a.order - b.order);
    for (const s of list) this.drawPiece(s, { light: s.h > 0.9 && s.alpha === 1 ? s.code[0] : null });
  }

  /** A glowing line between two board points. */
  beam(a, b, light, alpha, width = 1) {
    if (alpha <= 0.01) return;
    const { g } = this;
    const [x1, y1, s] = this.project(...a);
    const [x2, y2] = this.project(...b);
    g.globalCompositeOperation = 'lighter';
    g.lineCap = 'round';
    for (const [w, color, op] of [[0.34, LIGHT[light], 0.18], [0.17, LIGHT[light], 0.55], [0.05, '#ffffff', 0.95]]) {
      g.globalAlpha = op * alpha;
      g.strokeStyle = color;
      g.lineWidth = w * s * width;
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
      g.stroke();
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }

  drawTrails() {
    const { t } = this;
    this.moves.forEach((m, i) => {
      const p = m.ply;
      const [a, b] = [this.spot(p.from), this.spot(p.to)];
      const start = m.liftAt !== undefined ? m.land - FALL : m.t0;
      if (t > start && t < m.land + 0.5) {
        const k = span(t, start, m.land);
        this.beam([mix(a[0], b[0], easeOut(k - 0.45)), mix(a[1], b[1], easeOut(k - 0.45))], [mix(a[0], b[0], k), mix(a[1], b[1], k)], p.color, 0.85 * (1 - span(t, m.land, m.land + 0.5)));
      }
      if (p.check && t > m.land) {
        const over = this.moves[i + 1]?.t0 ?? m.land + 2.2;
        const fade = 1 - span(t, over, over + 0.25);
        const k = easeOut((t - m.land) / 0.18);
        for (const sq of p.checkers) {
          const from = this.spot(sq), to = this.spot(p.enemyKing);
          this.beam(from, [mix(from[0], to[0], k), mix(from[1], to[1], k)], 'check', fade * 0.9, 0.7);
        }
      }
    });
  }

  /** The path of a king that is being chased. */
  drawHunt() {
    if (!this.hunt) return;
    const { t } = this;
    for (let i = 1; i < this.hunt.length; i++) {
      const step = this.hunt[i];
      if (t < step.t0) break;
      const a = this.spot(this.hunt[i - 1].sq), b = this.spot(step.sq);
      const k = span(t, step.t0, step.t);
      const age = this.hunt.filter((s) => s.t0 && s.t0 <= t).length - i;
      this.beam(a, [mix(a[0], b[0], k), mix(a[1], b[1], k)], age === 0 ? 'b' : 'w', 0.75 / (1 + age * 0.35), 0.6);
    }
  }

  /** The "what if" moment: everything goes dark, and other good moves play out in light. */
  drawFreeze() {
    const { g, t } = this;
    const m = this.moves.find((b) => b.liftAt !== undefined && t >= b.t0 && t < b.land + 0.3);
    if (!m) return;
    const lines = m.lines || [];
    const dark = window01(t, m.t0, m.land + 0.3, 0.4, 0.3) * (t < m.liftAt && lines.length ? 0.52 : 0.35);
    g.globalAlpha = dark;
    g.fillStyle = '#04071a';
    g.fillRect(0, 0, WIDTH, HEIGHT);
    g.globalAlpha = 1;
    if (t >= m.liftAt - 0.05) {
      // The real move: the piece rises out of the dark.
      const hero = this.pieces.find((p) => p.segs.some((s) => s.style === 'slam' && s.t1 === m.land));
      const s = this.pieceAt(hero, Math.min(t, m.land + 0.29));
      const prey = m.ply.captureSquare && t < m.land;
      if (prey) this.pulse(m.ply.captureSquare, 'check', t);
      if (s) this.drawPiece({ ...s, alpha: s.alpha * (1 - span(t, m.land, m.land + 0.3)) }, { light: m.ply.color, ghost: true });
      return;
    }
    lines.forEach((line) => {
      if (t >= line.t0 && t < line.t1) this.drawLine(line);
    });
  }

  pulse(sq, light, t) {
    const { g } = this;
    const [u, v] = this.spot(sq);
    g.globalCompositeOperation = 'lighter';
    const r = 0.47 + 0.04 * Math.sin(t * 14);
    this.ring(u, v, r, 14, LIGHT[light], 0.6);
    this.ring(u, v, r, 4, '#ffffff', 0.9);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }

  drawLine(line) {
    const { g, t } = this;
    const show = 1 - span(t, line.t1 - 0.2, line.t1);
    const each = (line.t1 - line.t0 - 0.35) / Math.max(2, line.moves.length);
    const ghosts = new Map();
    line.moves.forEach((m, i) => {
      const t0 = line.t0 + 0.02 + i * each;
      if (t < t0) return;
      const k = smooth((t - t0) / Math.min(0.32, each));
      const a = this.spot(m.from), b = this.spot(m.to);
      const strong = i === 0 ? 1 : 0.6;
      this.beam(a, [mix(a[0], b[0], k), mix(a[1], b[1], k)], m.color, show * strong, i === 0 ? 1 : 0.6);
      if (k >= 1) {
        const d = t - t0 - Math.min(0.32, each);
        g.globalCompositeOperation = 'lighter';
        this.ring(b[0], b[1], 0.42 + easeOut(d / 0.5) * 0.5, 9, m.captured ? LIGHT.check : LIGHT[m.color], show * (1 - span(d, 0, 0.5)));
        this.ring(b[0], b[1], 0.44, 5, m.captured ? LIGHT.check : '#ffffff', show * 0.7 * strong);
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
      }
      ghosts.delete(m.from);
      const done = k >= 1;
      ghosts.set(m.to, {
        u: mix(a[0], b[0], k), v: mix(a[1], b[1], k), h: Math.sin(Math.PI * k) * (m.piece === 'n' ? 0.7 : 0.25),
        code: m.color + (done && m.promotion ? m.promotion : m.piece).toUpperCase(), alpha: show * 0.85,
      });
    });
    for (const s of [...ghosts.values()].sort((x, y) => x.v - y.v)) this.drawPiece(s, { light: s.code[0], ghost: true });
  }

  /** Splinters thrown up by a landing piece. */
  drawSparks() {
    const { g, t } = this;
    g.globalCompositeOperation = 'lighter';
    for (const m of this.moves) {
      const slam = m.liftAt !== undefined;
      const bursts = [{ t: m.land, sq: m.ply.to, light: m.ply.color, n: slam ? 80 : m.kind === 'hit' ? 26 : 7, power: slam ? 1.9 : m.kind === 'hit' ? 1.1 : 0.6 }];
      if (m.ply.mate) bursts.push({ t: m.land + 1.17, sq: m.ply.enemyKing, light: 'b', n: 60, power: 1.4 });
      bursts.forEach((b, j) => {
        const d = t - b.t;
        if (d < 0 || d > 1.5) return;
        const rnd = randomFrom(m.ply.i * 97 + j * 13 + 5);
        const [u, v] = this.spot(b.sq);
        for (let i = 0; i < b.n; i++) {
          const a = rnd() * Math.PI * 2;
          const speed = (0.8 + rnd() * 3) * b.power;
          const up = (1.2 + rnd() * 3.4) * b.power;
          const life = 0.4 + rnd() * (slam ? 0.95 : 0.45);
          const size = 0.02 + rnd() * 0.05;
          const spin = rnd() * 20;
          const white = rnd() < 0.45;
          if (d > life) continue;
          const drag = (1 - Math.exp(-2.2 * d)) / 2.2;
          const h = Math.max(0, up * drag * 1.2 - 3.2 * d * d);
          const [x, y, s] = this.project(u + Math.cos(a) * speed * drag, v + Math.sin(a) * speed * drag, h);
          const r = size * s;
          g.globalAlpha = Math.min(1, (1 - d / life) * 1.8);
          g.fillStyle = white ? '#ffffff' : LIGHT[b.light];
          const c = Math.cos(a + spin * d) * r, q = Math.sin(a + spin * d) * r;
          g.beginPath();
          g.moveTo(x + c * 1.6, y + q * 1.6);
          g.lineTo(x - c - q * 0.8, y - q + c * 0.8);
          g.lineTo(x - c + q * 0.8, y - q - c * 0.8);
          g.fill();
        }
        g.globalAlpha = 1;
      });
    }
    g.globalCompositeOperation = 'source-over';
  }

  drawDust() {
    const { g, t, cam } = this;
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = '#cfe6ff';
    const wrap = (x, n) => ((x % n) + n) % n;
    for (const d of this.dust) {
      const x = wrap(d.x * WIDTH + d.vx * t - (cam.u - 4) * 60 * d.depth, WIDTH);
      const y = wrap(d.y * HEIGHT + d.vy * t - (cam.v - 4) * 60 * d.depth, HEIGHT);
      g.globalAlpha = d.a * (0.7 + 0.3 * Math.sin(t * 2 + d.wink));
      g.beginPath();
      g.arc(x, y, d.r * d.depth, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }

  drawOutroShade() {
    const { g, t, plan } = this;
    g.fillStyle = '#04071a';
    g.globalAlpha = 0.45 * smooth((t - this.outro.t0) / 0.8);
    g.fillRect(0, 0, WIDTH, HEIGHT);
    // Fade in from black, and out at the end.
    g.globalAlpha = Math.max(1 - span(t, 0, 0.35), span(t, plan.duration - 0.4, plan.duration - 0.03));
    if (g.globalAlpha > 0) {
      g.fillStyle = '#000';
      g.fillRect(0, 0, WIDTH, HEIGHT);
    }
    g.globalAlpha = 1;
  }

  drawFlash() {
    const { g, t } = this;
    for (const m of this.moves) {
      if (m.liftAt === undefined || t < m.land || t > m.land + 0.3) continue;
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.36 * (1 - span(t, m.land, m.land + 0.3)) ** 2;
      g.fillStyle = LIGHT[m.ply.color];
      g.fillRect(0, 0, WIDTH, HEIGHT);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    }
  }

  // ----- Words -----

  prepareCaption(g, c, next) {
    const lines = [[c.top, '#ffffff', 112], [c.bottom, TEXT[c.tone] || TEXT.w, 112]].filter(([text]) => text).map(([text, color, max]) => {
      g.font = `900 100px "${FONT}"`;
      const size = Math.min(max, (930 / g.measureText(text).width) * 100);
      g.font = `900 ${size}px "${FONT}"`;
      const width = g.measureText(text).width;
      const letters = [...text].map((ch, i) => ({ ch, x: g.measureText(text.slice(0, i + 1)).width - g.measureText(ch).width }));
      const glow = makeCanvas(Math.ceil(width + 160) / 2, Math.ceil(size * 1.2 + 160) / 2);
      const b = glow.getContext('2d');
      b.scale(0.5, 0.5);
      b.font = g.font;
      b.textBaseline = 'alphabetic';
      b.shadowColor = color;
      b.shadowBlur = 26;
      b.fillStyle = color;
      b.fillText(text, 80, 80 + size * 0.9);
      return { text, color, size, width, letters, glow };
    });
    return { ...c, t1: next ? Math.min(c.t1, Math.max(next.t0, c.t0 + 0.1)) : c.t1, lines };
  }

  drawCaptions() {
    const { g, t } = this;
    for (const c of this.captions) {
      if (t < c.t0 || t >= c.t1) continue;
      const out = 1 - span(t, c.t1 - 0.18, c.t1);
      const shown = (t - c.t0) / 0.032;  // letters so far
      let y = CAPTION_Y;
      let before = 0;
      g.textBaseline = 'alphabetic';
      for (const line of c.lines) {
        y += line.size * 0.98;
        const left = (WIDTH - line.width) / 2;
        const all = span(shown, before, before + line.letters.length + 4);
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = 0.6 * out;
        // The glow follows the letters as they appear.
        const lit = line.glow.width * all;
        if (lit >= 1) g.drawImage(line.glow, 0, 0, lit, line.glow.height, left - 80, y - 80 - line.size * 0.9, lit * 2, line.glow.height * 2);
        g.globalCompositeOperation = 'source-over';
        g.font = `900 ${line.size}px "${FONT}"`;
        for (const [i, l] of line.letters.entries()) {
          const k = clamp((shown - before - i) / 4);
          if (k <= 0) continue;
          const drop = (1 - easeOut(k)) * 46;
          g.globalAlpha = k * out;
          g.fillStyle = 'rgba(2, 5, 16, .55)';
          g.fillText(l.ch, left + l.x + 4, y + drop + 6);
          g.fillStyle = line.color;
          g.fillText(l.ch, left + l.x, y + drop);
        }
        before += line.letters.length;
      }
      g.globalAlpha = 1;
    }
  }

  /** "Mate in 3", counting down with every move of the side that is winning. */
  drawCountdown() {
    const c = this.countdown;
    if (!c) return;
    const { g, t } = this;
    const end = c.hits[c.hits.length - 1];
    const alpha = window01(t, c.t0, end + 0.35, 0.4, 0.3);
    if (alpha <= 0) return;
    const done = c.hits.filter((h) => h <= t);
    const left = c.total - done.length;
    const since = done.length ? t - done[done.length - 1] : 9;
    const [w, h, x, y] = [470, 150, (WIDTH - 470) / 2, 210];
    g.globalAlpha = alpha * 0.6;
    g.fillStyle = '#060b1c';
    g.fillRect(x, y, w, h);
    g.globalAlpha = alpha;
    g.strokeStyle = '#e8f6ff';
    g.lineWidth = 4;
    g.strokeRect(x, y, w, h);
    g.drawImage(this.images[`${c.color}K`], x + 4, y - 4, 150, 150);
    g.textBaseline = 'middle';
    g.fillStyle = '#ffffff';
    g.font = `900 38px "${FONT}"`;
    g.fillText('MATE IN', x + 142, y + h / 2 + 3);
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.font = `900 92px "${FONT}"`;
    const cx = x + w - 62;
    g.textAlign = 'center';
    const k = easeOut(since / 0.3);
    if (left > 0) g.fillText(String(left), cx, y + h / 2 + 6 + (1 - k) * h);
    if (k < 1) g.fillText(String(left + 1), cx, y + h / 2 + 6 - k * h);
    g.restore();
    g.globalAlpha = 1;
  }
}
