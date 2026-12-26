// The board with a sun travelling around it. How far around it is depends on how
// many moves have been played: tell it with setMoves().
//
//   Shadows: each piece's outline, as the sun sees it, laid on the board in one
//            canvas that lies in the tilted board, so the perspective is free.
//   Light:   a small WebGL canvas shades every piece from the sun's side, using
//            pictures of which way its surface faces. Then it is copied out.
//
// Nothing is drawn unless the sun, a piece or the view moves. The pictures are
// made by scripts/pieces3d/sun.mjs, and only loaded while the sun is on.
import { Board } from './board.js';
import { TURNS, sunUrl } from './themes.js';

const ONE = { frames: 1, step: 0, cols: 1 };
const TALL = { K: 1.63, Q: 1.38, B: 1.25, N: 1.12, R: 0.97, P: 0.9 };
const PIC = 320;          // size of one view in the sheets
const OUT = 1.7;          // width and height of an outline picture, in squares
const RIM = 0.36;         // the board's rim, in squares
const TRACK = 4 + RIM + 0.52;  // from the board's middle to the sun's path, in squares
const COLS = 8;           // pieces in a row of the WebGL canvas
const START = -90;        // the sun starts on the left
const HEIGHTS = { short: 50, medium: 34, long: 22 };  // of a level sun, in degrees
const TRAVEL_MS = 900;
const LIGHT_BOARD = { light: 0.5, shadow: 0.5 };  // boards that aren't dark need less of both
const rad = Math.PI / 180;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const mix = (a, b, k) => a + (b - a) * k;
const wrap = (d) => d - 360 * Math.round(d / 360);
const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** Where the sun's path is at angle `a` (degrees, 0 = far side, clockwise), in squares from the middle. */
function onTrack(a) {
  const s = Math.sin(a * rad), c = -Math.cos(a * rad), n = 9;
  const r = TRACK / (Math.abs(s) ** n + Math.abs(c) ** n) ** (1 / n);
  return [s * r, c * r];
}

/** Low sun is deep orange, high sun is nearly white. */
function sunColor(height) {
  const k = clamp01((height - 16) / 36);
  return [1, mix(0.7, 0.97, k), mix(0.38, 0.92, k)];
}
const css = (c, a) => `rgba(${c.map((v) => Math.round(v * 255)).join(',')},${a})`;

const VERT = 'attribute vec2 p; varying vec2 v; void main(){ v = vec2(p.x, 1. - p.y); gl_Position = vec4(p * 2. - 1., 0., 1.); }';
const FRAG = `precision mediump float;
varying vec2 v; uniform sampler2D base, facing; uniform vec3 L, sun, paint; uniform vec2 shade; uniform float fill, own;
void main(){
  vec4 b = texture2D(base, v); if (b.a < .01) { gl_FragColor = vec4(0.); return; }
  vec3 f = texture2D(facing, v).rgb; vec2 q = f.rg * 2. - 1.;
  vec3 n = vec3(q, sqrt(max(0., 1. - dot(q, q))));
  float lit = 1. - shade.y * smoothstep(shade.x + .1, shade.x - .1, f.b * 1.7);
  float d = max(0., dot(n, L));
  float s = pow(max(0., dot(n, normalize(L + vec3(0., 0., 1.)))), 38.) * .55;
  float edge = pow(1. - n.z, 2.) * max(0., .35 - L.z) * d;
  vec3 tint = mix(paint, paint * b.rgb, own);
  vec3 c = b.rgb * fill + (tint * d * 1.12 + s + edge * 1.3) * sun * lit;
  c = c / (1. + max(0., max(c.r, max(c.g, c.b)) - .8) * .8);
  gl_FragColor = vec4(c * b.a, b.a);
}`;

export class SunBoard extends Board {
  constructor(el, opts) {
    super(el, opts);
    this.sun = null;          // what setSun() was given, once its pictures are in
    this.wanted = null;       // what it was given last
    this.moves = 0;
    this.sunAt = { angle: START, height: HEIGHTS.medium };
    this.spots = new Map();   // piece element -> where it stands: { u, v, from, to, t0, ms }
    this.pictures = {};       // address -> promise of an image, then the image
    const make = (tag, cls) => Object.assign(document.createElement(tag), { className: cls });
    this.ground = make('canvas', 'ground');
    this.mask = make('canvas', '');
    this.ground.width = this.ground.height = this.mask.width = this.mask.height = 1024;
    this.plane.append(this.ground);
    this.halo = make('div', 'sun-halo');
    this.disc = make('div', 'sun-disc');
    this.track = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.track.setAttribute('class', 'sun-track');
    el.prepend(this.halo, this.track);
    el.append(this.disc);
  }

  // ---------- The sun ----------

  /**
   * Turns the sun on with these choices, or off with null. It only shows on the tilted board.
   * @param {object|null} sun
   * @param {number} sun.trip     moves in one trip around the board
   * @param {'day'|'level'} sun.path  rises and sets on each trip, or stays level
   * @param {'short'|'medium'|'long'} sun.shadows  length of the shadows of a level sun
   * @param {boolean} sun.line    show the sun's path
   * @param {{id:string, white:number[], black:number[], own?:boolean}|null} sun.art  the piece set, if it can be lit.
   *   `own`: the pieces have colors of their own, which white and black only make stronger
   * @param {{id:string, views:Function, tall:object}|null} [sun.shapes]  set for a piece set with its own shadow pictures
   * @param {{height:number, radius:Object<string, number>}|null} sun.hover  the piece set, if it floats
   */
  async setSun(sun) {
    this.wanted = sun;
    if (!sun) {
      this.sun = null;
      this.el.classList.remove('sunny', 'relit', 'sun-line');
      return;
    }
    const types = [...'KQRBNP'];
    const load = (urls) => Promise.all(urls.map((u) => this.picture(u)));
    let { art } = sun;
    const own = sun.shapes?.id;
    const [outlinesIn, artIn] = await Promise.allSettled([
      load(types.map((t) => sunUrl(`outline-${t}`, own))),
      art && load(types.flatMap((t) => [sunUrl(`facing-${t}`, own), sunUrl(`w${t}`, art.id), sunUrl(`b${t}`, art.id)])),
    ]);
    if (this.wanted !== sun || outlinesIn.reason) return;  // changed while loading, or offline before the pictures were saved
    if (artIn.reason) art = null;
    const fresh = !this.sunny;
    this.sun = { ...sun, art };
    if (art && !this.crop) this.startLight();
    this.el.classList.add('sunny');
    this.el.classList.toggle('sun-line', sun.line);
    this.el.classList.toggle('relit', Boolean(art && this.gl));
    this.moveSun(fresh ? 0 : TRAVEL_MS);
  }

  /** Is the sun up, with everything it needs loaded? */
  get sunny() {
    return Boolean(this.sun);
  }

  /** The views in a piece's sheets, and in its outline sheet: most of the usual pieces look the same from all sides. */
  views(type) {
    return this.sun.shapes?.views(type) || TURNS[type] || ONE;
  }

  outlines(type) {
    return this.sun.shapes?.views(type) || ('KN'.includes(type) ? TURNS[type] : ONE);
  }

  picture(url) {
    this.pictures[url] ||= (async () => {
      const img = new Image();
      img.src = url;
      await img.decode();
      this.pictures[url] = img;
    })().catch((err) => {
      delete this.pictures[url];
      throw err;
    });
    return this.pictures[url];
  }

  /** How many moves have been played. The sun goes where that puts it. */
  setMoves(moves) {
    if (moves === this.moves) return;
    this.moves = moves;
    if (this.sunny) this.moveSun(TRAVEL_MS);
  }

  moveSun(ms) {
    const { trip, path, shadows } = this.sun;
    const k = (this.moves / trip) % 1;
    const to = { angle: START + 360 * k, height: path === 'day' ? 16 + 40 * Math.sin(Math.PI * k) : HEIGHTS[shadows] };
    const from = { ...this.sunAt };
    from.angle = to.angle - wrap(to.angle - from.angle);  // the short way round
    this.sunMove = { from, to, t0: performance.now(), ms: calm.matches ? 0 : ms };
    this.redraw();
  }

  redraw() {
    if (!this.sunny) return;
    this.stale = true;
    this.loop ||= requestAnimationFrame(() => this.step());
  }

  step() {
    this.loop = 0;
    if (!this.sunny) return;
    const now = performance.now();
    let more = false;
    const m = this.sunMove;
    if (m) {
      const k = m.ms ? clamp01((now - m.t0) / m.ms) : 1;
      const e = k < 0.5 ? 2 * k * k : 1 - 2 * (1 - k) ** 2;
      this.sunAt = { angle: mix(m.from.angle, m.to.angle, e), height: mix(m.from.height, m.to.height, e) };
      if (k < 1) more = true;
      else this.sunMove = null;
    }
    for (const s of this.spots.values()) {
      if (!s.to) continue;
      const k = clamp01((now - s.t0) / s.ms), e = k * k * (3 - 2 * k);
      [s.u, s.v] = [mix(s.from[0], s.to[0], e), mix(s.from[1], s.to[1], e)];
      if (k < 1) more = true;
      else s.to = null;
    }
    this.stale = false;
    this.drawGround();
    this.drawSun();
    this.drawLight();
    if (more || this.stale) this.loop = requestAnimationFrame(() => this.step());
  }

  drawSun() {
    const p = this.proj, { angle, height } = this.sunAt;
    const [x, y] = onTrack(angle);
    const [px, py, s] = p.project(x + 4, y + 4);
    const unit = p.cell * s, color = sunColor(height);
    // Behind the board it hangs above the edge. In front it sinks below it, clear of the letters.
    const near = clamp01(p.depth(x + 4, y + 4) / TRACK);
    const up = unit * mix(0.1 + height / 110, -0.3, near);
    this.disc.style.transform = `translate(${px}px, ${py - up}px) scale(${(unit * 0.74) / 100})`;
    this.disc.style.zIndex = 100 + Math.round(p.depth(x + 4, y + 4) * 10);
    this.disc.style.setProperty('--c', css(color, 1));
    this.disc.style.setProperty('--c2', css(color, 0.45));
    this.halo.style.transform = `translate(${px}px, ${py - up}px) scale(${(unit * 7) / 400})`;
    this.halo.style.setProperty('--c2', css(color, 0.4));
    this.drawTrack();
  }

  drawTrack() {
    if (!this.sun.line) return;
    const { trip } = this.sun;
    const at = (a) => { const [x, y] = onTrack(a); return this.proj.project(x + 4, y + 4); };
    const line = (a, b) => {
      const n = Math.max(1, Math.ceil((b - a) / 2));
      return 'M' + Array.from({ length: n + 1 }, (_, i) => at(a + ((b - a) * i) / n).slice(0, 2).map((v) => v.toFixed(1)).join(' ')).join('L');
    };
    const gone = (((this.sunAt.angle - START) % 360) + 360) % 360;
    const dots = Array.from({ length: trip }, (_, i) => {
      const a = (360 * i) / trip;
      const [x, y, s] = at(START + a);
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(this.proj.cell * s * (i ? 0.034 : 0.07)).toFixed(1)}"${a <= gone + 0.5 ? ' class="past"' : ''}/>`;
    });
    this.track.innerHTML = `<path d="${line(START, START + 360)}"/><path class="past" d="${line(START, START + gone)}"/>${dots.join('')}`;
  }

  // ---------- Shadows on the board ----------

  /** Unit vectors on the board: toward the sun, and to the right as seen from the sun. */
  sunAxes() {
    const [x, y] = onTrack(this.sunAt.angle), l = Math.hypot(x, y);
    const d = [x / l, y / l];
    return { d, right: [d[1], -d[0]], slope: Math.tan(this.sunAt.height * rad) };
  }

  drawGround() {
    const size = this.mask.width, cell = size / (8 + 2 * RIM);
    const { d, right, slope } = this.sunAxes();
    const m = this.mask.getContext('2d');
    m.setTransform(1, 0, 0, 1, 0, 0);
    m.clearRect(0, 0, size, size);
    const faces = Math.atan2(d[0], d[1]) / rad;
    const { hover } = this.sun;
    for (const [el, s] of this.spots) {
      const type = el.dataset.code[1];
      const ox = (s.u + RIM) * cell, oy = (s.v + RIM) * cell, w = OUT * cell, len = w / slope;
      if (hover) {
        // A floating piece is round, and so is its shadow: it lies away from the sun, further the lower the sun is.
        const r = hover.radius[type], far = hover.height / slope;
        m.setTransform(cell, 0, 0, cell, ox - d[0] * far * cell, oy - d[1] * far * cell);
        const blot = m.createRadialGradient(0, 0, r * 0.55, 0, 0, r * 1.06);
        blot.addColorStop(0, 'rgba(5,9,20,.82)');
        blot.addColorStop(1, 'rgba(5,9,20,0)');
        m.fillStyle = blot;
        m.fillRect(-r * 1.1, -r * 1.1, r * 2.2, r * 2.2);
        continue;
      }
      const { frames: n, step, cols } = this.outlines(type);
      const i = step ? ((Math.round(faces / step) % n) + n) % n : 0;
      m.setTransform(right[0] * w, right[1] * w, d[0] * len, d[1] * len, ox, oy);
      m.drawImage(this.pictures[sunUrl(`outline-${type}`, this.sun.shapes?.id)], (i % cols) * 128, Math.floor(i / cols) * 128, 128, 128, -0.5, -1, 1, 1);
      m.setTransform(cell, 0, 0, cell, ox, oy);
      const foot = m.createRadialGradient(0, 0, 0.22, 0, 0, 0.4);
      foot.addColorStop(0, '#050914');
      foot.addColorStop(1, 'rgba(5,9,20,0)');
      m.fillStyle = foot;
      m.fillRect(-0.4, -0.4, 0.8, 0.8);
    }
    const g = this.ground.getContext('2d');
    const c = sunColor(this.sunAt.height), mid = size / 2;
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.clearRect(0, 0, size, size);
    // Sunlight, strongest on the sun's side, with the shadows cut out of it.
    const bright = this.view.glow ? 1 : LIGHT_BOARD.light;
    const light = g.createRadialGradient(mid + d[0] * mid * 1.1, mid + d[1] * mid * 1.1, 0, mid + d[0] * mid * 1.1, mid + d[1] * mid * 1.1, size * 1.25);
    light.addColorStop(0, css(c, 0.52 * bright));
    light.addColorStop(0.3, css(c, 0.32 * bright));
    light.addColorStop(1, css(c, 0.17 * bright));
    g.fillStyle = light;
    g.fillRect(0, 0, size, size);
    g.globalCompositeOperation = 'destination-out';
    g.drawImage(this.mask, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = this.view.glow ? 0.62 : LIGHT_BOARD.shadow;
    g.drawImage(this.mask, 0, 0);
  }

  // ---------- Light on the pieces ----------

  startLight() {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl', { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false });
    if (!gl) return;  // without WebGL the pieces keep their usual light
    this.crop = Object.assign(document.createElement('canvas'), { width: PIC, height: PIC });
    this.setUpLight(gl);
    // A device may take WebGL away while the app is in the background.
    c.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.gl = null;
      this.el.classList.remove('relit');
    });
    c.addEventListener('webglcontextrestored', () => {
      this.setUpLight(gl);
      this.el.classList.toggle('relit', this.sunny && Boolean(this.sun.art));
      this.redraw();
    });
  }

  setUpLight(gl) {
    const prog = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, code);
      gl.compileShader(s);
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      if (!gl.isContextLost()) console.warn('No light on the pieces', gl.getProgramInfoLog(prog));
      return;
    }
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const p = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    this.at = Object.fromEntries(['base', 'facing', 'L', 'sun', 'paint', 'shade', 'fill', 'own'].map((n) => [n, gl.getUniformLocation(prog, n)]));
    gl.uniform1i(this.at.base, 0);
    gl.uniform1i(this.at.facing, 1);
    this.textures = {};
    this.gl = gl;
  }

  /** The texture of one sheet, showing the view for the board's current turn. */
  texture(url, type) {
    const { gl } = this;
    const { frames: n, step, cols } = this.views(type);
    const i = step ? ((Math.round(this.proj.yaw / step) % n) + n) % n : 0;
    const t = (this.textures[url] ||= { id: gl.createTexture(), i: -1 });
    gl.bindTexture(gl.TEXTURE_2D, t.id);
    if (t.i === i) return;
    t.i = i;
    const g = this.crop.getContext('2d');
    g.clearRect(0, 0, PIC, PIC);
    g.drawImage(this.pictures[url], (i % cols) * PIC, Math.floor(i / cols) * PIC, PIC, PIC, 0, 0, PIC, PIC);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.crop);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }

  /** How high up a piece the shadows of others reach, and how squarely they hit it. */
  shadeOn(el, s, { d, right, slope }) {
    let best = [0, 0];
    for (const [o, t] of this.spots) {
      if (o === el) continue;
      const x = t.u - s.u, y = t.v - s.v;
      const along = x * d[0] + y * d[1];
      if (along < 0.3) continue;
      const h = (this.sun.shapes?.tall || TALL)[o.dataset.code[1]] - (along - 0.2) * slope;
      const hit = clamp01((0.5 - Math.abs(x * right[0] + y * right[1])) / 0.3) * 0.9;
      if (h > 0 && h * hit > best[0] * best[1]) best = [h, hit];
    }
    return best;
  }

  drawLight() {
    const { gl } = this;
    const { art } = this.sun;
    if (!gl || !art) return;
    const px = Math.min(PIC, Math.round(this.art().size * this.proj.cell * Math.min(2, devicePixelRatio || 1)));
    if (!(px > 0)) return;
    const c = gl.canvas;
    if (c.width !== px * COLS) { c.width = px * COLS; c.height = px * 5; }
    const axes = this.sunAxes();
    const [x, z] = this.proj.turn(...axes.d);
    const h = this.sunAt.height * rad, e = 42 * rad;  // the piece pictures look down at 42 degrees
    const y = Math.sin(h);
    const flat = Math.cos(h);
    gl.uniform3f(this.at.L, x * flat, y * Math.cos(e) - z * flat * Math.sin(e), y * Math.sin(e) + z * flat * Math.cos(e));
    gl.uniform3f(this.at.sun, ...sunColor(this.sunAt.height));
    gl.uniform1f(this.at.own, art.own ? 1 : 0);
    const list = [...this.spots].sort((a, b) => (a[0].dataset.code < b[0].dataset.code ? -1 : 1));
    let last;
    list.forEach(([el, s], i) => {
      const code = el.dataset.code;
      if (code !== last) {
        gl.activeTexture(gl.TEXTURE1); this.texture(sunUrl(`facing-${code[1]}`, this.sun.shapes?.id), code[1]);
        gl.activeTexture(gl.TEXTURE0); this.texture(sunUrl(code, art.id), code[1]);
        gl.uniform3f(this.at.paint, ...(code[0] === 'w' ? art.white : art.black));
        gl.uniform1f(this.at.fill, code[0] === 'w' ? 0.72 : 0.95);
        last = code;
      }
      gl.uniform2f(this.at.shade, ...this.shadeOn(el, s, axes));
      gl.viewport((i % COLS) * px, c.height - (Math.floor(i / COLS) + 1) * px, px, px);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    });
    list.forEach(([el], i) => {
      const own = el.lit;
      if (own.width !== px) own.width = own.height = px;
      const g = own.getContext('2d');
      g.globalCompositeOperation = 'copy';
      g.drawImage(c, (i % COLS) * px, Math.floor(i / COLS) * px, px, px, 0, 0, px, px);
    });
  }

  // ---------- Following the board ----------

  makePieceEl(code, sq) {
    const el = super.makePieceEl(code, sq);
    el.lit = document.createElement('canvas');
    el.lit.className = 'sunlit';
    el.lastChild.append(el.lit);
    return el;
  }

  setPosition(position, move) {
    const dropped = this.dropped;
    super.setPosition(position, move);
    const now = performance.now(), keep = new Map();
    for (const [sq, el] of Object.entries(this.pieceEls)) {
      const to = this.cell(sq).map((v) => v + 0.5);
      const s = this.spots.get(el);
      if (!s) keep.set(el, { u: to[0], v: to[1] });
      else {
        const far = Math.hypot(s.u - to[0], s.v - to[1]) > 0.01 && !calm.matches;
        keep.set(el, far
          ? { u: s.u, v: s.v, from: [s.u, s.v], to, t0: now, ms: dropped === sq ? 120 : move?.piece === 'n' ? 420 : move ? 330 : 220 }
          : { u: to[0], v: to[1] });
      }
    }
    this.spots = keep;
    this.redraw();
  }

  setOrientation(color) {
    super.setOrientation(color);
    for (const [sq, el] of Object.entries(this.pieceEls)) {
      const [x, y] = this.cell(sq);
      this.spots.set(el, { u: x + 0.5, v: y + 0.5 });
    }
    this.redraw();
  }

  onMoveEvt(e) {
    super.onMoveEvt(e);
    const s = this.drag?.moved && this.spots.get(this.drag.el);
    if (!s) return;
    [s.u, s.v] = this.dragPoint(e);
    s.to = null;
    this.redraw();
  }

  /** A dragged piece that wasn't dropped on a legal square goes back, and so does its shadow. */
  cancelDrag() {
    const d = this.drag;
    super.cancelDrag();
    this.shadowBack(d);
  }

  onUp(e) {
    const d = this.drag;
    super.onUp(e);
    this.shadowBack(d);
  }

  shadowBack(d) {
    const s = d?.moved && this.pieceEls[d.sq] === d.el && this.spots.get(d.el);
    if (!s) return;
    Object.assign(s, { from: [s.u, s.v], to: this.cell(d.sq).map((v) => v + 0.5), t0: performance.now(), ms: 220 });
    this.redraw();
  }

  applyCamera() {
    super.applyCamera();
    if (this.spots) this.redraw();
  }
}
