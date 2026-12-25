// Live space backgrounds behind the app ("sky" in themes/styles/*.json), drawn on one canvas.
// The heavy parts (clouds, faint stars, the planet) are painted once for the screen's size;
// each frame only moves those pictures and draws the brighter stars on top.

const FRAME_MS = 31;       // about 30 pictures a second: enough for a slow sky, and easier on the battery
const MAX_PIXELS = 2.6e6;
const DIM = .74;           // clouds stay dark enough to read text on

import { loadMoon, moonAngle, moonPhase, paintMoon } from './moon.js';

const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { v = clamp((v - a) / (b - a)); return v * v * (3 - 2 * v); };
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);

function random(seed) {  // same stars every time
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function canvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }

// ---------- Smooth noise, for clouds ----------
const GRID = (() => { const r = random(7), g = new Float32Array(65536); for (let i = 0; i < 65536; i++) g[i] = r(); return g; })();
function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y); let fx = x - xi, fy = y - yi;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = xi & 255, b = (xi + 1) & 255, c = (yi & 255) << 8, d = ((yi + 1) & 255) << 8;
  const top = GRID[a + c] + (GRID[b + c] - GRID[a + c]) * fx, low = GRID[a + d] + (GRID[b + d] - GRID[a + d]) * fx;
  return top + (low - top) * fy;
}
function fbm(x, y, n = 5) { let s = 0, a = .5; for (let i = 0; i < n; i++) { s += a * noise(x, y); x = x * 2.03 + 17.1; y = y * 2.03 + 9.7; a *= .5; } return s; }
function ridges(x, y, n = 5) { let s = 0, a = .5; for (let i = 0; i < n; i++) { s += a * (1 - Math.abs(2 * noise(x, y) - 1)); x = x * 2.03 + 5.3; y = y * 2.03 + 21.9; a *= .5; } return s; }

// Paint a cloud small, one color per point; drawing it big softens it.
function cloud(w, h, long, fn) {
  const k = long / Math.max(w, h), c = canvas(w * k, h * k), g = c.getContext('2d'), im = g.createImageData(c.width, c.height);
  for (let y = 0, i = 0; y < c.height; y++) for (let x = 0; x < c.width; x++, i += 4) {
    const p = fn(x / k, y / k);
    im.data[i] = p[0]; im.data[i + 1] = p[1]; im.data[i + 2] = p[2]; im.data[i + 3] = p[3] ?? 255;
  }
  g.putImageData(im, 0, 0); return c;
}

// ---------- Stars ----------
const ICE = [170, 208, 255], WHITE = [240, 246, 255], GOLD = [255, 214, 140], AMBER = [255, 164, 74], BLUE = [120, 180, 255];
const sprites = new Map();
function glow(color, spikes = false) {
  const key = color.join() + spikes; if (sprites.has(key)) return sprites.get(key);
  const c = canvas(256, 256), g = c.getContext('2d'), rgb = color.join();
  let f = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  for (const [at, a] of [[0, 1], [.05, .95], [.09, .5], [.16, .24], [.32, .085], [.6, .02], [1, 0]]) f.addColorStop(at, `rgba(${rgb},${a})`);
  g.fillStyle = f; g.fillRect(0, 0, 256, 256);
  f = g.createRadialGradient(128, 128, 0, 128, 128, 14); f.addColorStop(0, '#fff'); f.addColorStop(.55, 'rgba(255,255,255,.9)'); f.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = f; g.fillRect(0, 0, 256, 256);
  if (spikes) for (const turn of [0, Math.PI / 2]) {
    g.save(); g.translate(128, 128); g.rotate(turn);
    f = g.createLinearGradient(-124, 0, 124, 0); f.addColorStop(0, `rgba(${rgb},0)`); f.addColorStop(.5, `rgba(255,255,255,.75)`); f.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = f; g.beginPath(); g.moveTo(-124, 0); g.lineTo(0, -2.2); g.lineTo(124, 0); g.lineTo(0, 2.2); g.fill(); g.restore();
  }
  sprites.set(key, c); return c;
}
function star(g, x, y, r, color, a = 1, spikes = false) { g.globalAlpha = a; g.drawImage(glow(color, spikes), x - r, y - r, r * 2, r * 2); }

// Faint stars go into the painted picture. Returns the brighter ones, which twinkle.
function field(g, w, h, u, seed, density = 1, weight = () => 1) {
  const r = random(seed), n = w * h / (u * u) / 520 * density, bright = [];
  for (let i = 0; i < n; i++) {
    const x = r() * w, y = r() * h, m = r() ** 7, c = r(), pick = r();
    if (pick > weight(x, y)) continue;
    const color = c < .13 ? GOLD : c < .55 ? ICE : WHITE;
    if (m > .42) bright.push({ x, y, r: (4 + m * 7) * u, color, p: r() * TAU, s: .5 + r() * 1.3 });
    else { g.globalAlpha = .22 + r() * .5 + m * .25; g.fillStyle = `rgb(${color})`; g.beginPath(); g.arc(x, y, (.42 + m * 1.3) * u, 0, TAU); g.fill(); }
  }
  g.globalAlpha = 1; return bright;
}
function twinkle(g, stars, t, dim = 1) { for (const s of stars) star(g, s.x, s.y, s.r, s.color, dim * (.62 + .25 * Math.sin(t * s.s + s.p) + .13 * Math.sin(t * s.s * 2.7 + s.p * 3))); }

// Shooting stars: one every `every` seconds, each on its own path.
function meteors(g, w, h, u, t, every, seed) {
  for (let k = Math.floor(t / every), i = Math.max(0, k - 1); i <= k; i++) {
    const r = random(seed + i * 977), start = i * every + r() * every * .5, life = .9 + r() * .7, p = (t - start) / life;
    if (p < 0 || p > 1) continue;
    const left = r() < .8, a = (left ? Math.PI - 1 : 1) * (.62 + r() * .22) + (left ? .5 : 0);
    const far = Math.max(w, h) * (.32 + r() * .25), x0 = w * (.12 + r() * .85), y0 = h * r() * .6;
    const e = 1 - (1 - p) ** 1.6, x = x0 + Math.cos(a) * far * e, y = y0 + Math.sin(a) * far * e;
    const tail = far * .42 * Math.sin(Math.min(1, p * 1.5) * Math.PI / 2), show = Math.sin(p * Math.PI) ** .6;
    const color = r() < .35 ? GOLD : ICE, f = g.createLinearGradient(x, y, x - Math.cos(a) * tail, y - Math.sin(a) * tail);
    f.addColorStop(0, `rgba(255,255,255,${.95 * show})`); f.addColorStop(.12, `rgba(${color},${.6 * show})`); f.addColorStop(1, `rgba(${color},0)`);
    const nx = -Math.sin(a) * 1.3 * u, ny = Math.cos(a) * 1.3 * u;
    g.globalAlpha = 1; g.fillStyle = f; g.beginPath(); g.moveTo(x + nx, y + ny); g.lineTo(x - Math.cos(a) * tail, y - Math.sin(a) * tail); g.lineTo(x - nx, y - ny); g.fill();
    star(g, x, y, 11 * u, color, show);
  }
}
// A little grain, so dark gradients don't show steps.
function grain(g, w, h) {
  const c = canvas(128, 128), q = c.getContext('2d'), im = q.createImageData(128, 128), r = random(3);
  for (let i = 0; i < im.data.length; i += 4) { im.data[i] = im.data[i + 1] = im.data[i + 2] = r() < .5 ? 0 : 255; im.data[i + 3] = r() * 7; }
  q.putImageData(im, 0, 0); g.globalAlpha = 1; g.fillStyle = g.createPattern(c, 'repeat'); g.fillRect(0, 0, w, h);
}
const cover = (g, c, w, h, grow = 0, dx = 0, dy = 0) => g.drawImage(c, -w * grow + dx, -h * grow + dy, w * (1 + 2 * grow), h * (1 + 2 * grow));

// ---------- Orion, from the stars' real positions (right ascension in hours, declination, magnitude) ----------
const ORION = {
  betelgeuse: [5.919, 7.41, .5, AMBER], rigel: [5.242, -8.2, .13, ICE], bellatrix: [5.419, 6.35, 1.64, ICE], mintaka: [5.533, -.3, 2.1, ICE],
  alnilam: [5.604, -1.2, 1.69, ICE], alnitak: [5.679, -1.94, 1.77, ICE], saiph: [5.796, -9.67, 2.07, ICE], meissa: [5.585, 9.93, 3.4, ICE],
  sword1: [5.590, -4.84, 4.3, WHITE], sword2: [5.588, -5.39, 3.4, WHITE], sword3: [5.591, -5.91, 2.8, ICE], eta: [5.408, -2.4, 3.35, ICE],
  bow1: [4.915, 10.15, 4.2, WHITE], bow2: [4.844, 8.9, 4.1, WHITE], bow3: [4.831, 6.96, 3.19, WHITE], bow4: [4.853, 5.6, 3.68, ICE], bow5: [4.904, 2.44, 3.71, ICE], bow6: [4.976, 1.71, 4.2, GOLD],
  club1: [6.04, 9.65, 4.1, WHITE], club2: [6.199, 14.21, 4.2, ICE], club3: [6.126, 14.77, 4.2, ICE], club4: [5.906, 20.28, 4.2, WHITE], club5: [6.065, 20.14, 4.3, ICE],
};
const LINES = [['saiph', 'alnitak'], ['alnitak', 'betelgeuse'], ['betelgeuse', 'meissa'], ['meissa', 'bellatrix'], ['betelgeuse', 'bellatrix'], ['bellatrix', 'mintaka'], ['alnitak', 'alnilam'], ['alnilam', 'mintaka'], ['mintaka', 'rigel'], ['rigel', 'saiph'],
  ['betelgeuse', 'club1'], ['club1', 'club2'], ['club2', 'club5'], ['club1', 'club3'], ['club3', 'club4'], ['bellatrix', 'bow3'], ['bow1', 'bow2'], ['bow2', 'bow3'], ['bow3', 'bow4'], ['bow4', 'bow5'], ['bow5', 'bow6']];
const NEIGHBORS = [[6.752, -16.72, -1.4, ICE], [7.655, 5.22, .4, GOLD], [4.599, 16.51, .87, AMBER], [5.438, 28.6, 1.65, ICE], [6.378, -17.96, 1.98, ICE], [5.545, -17.82, 2.58, WHITE], [5.471, -20.76, 2.8, GOLD], [5.131, -5.09, 2.8, WHITE],
  [3.79, 24.1, 2.9, BLUE], [3.77, 24.4, 3.7, BLUE], [3.82, 24.05, 3.6, BLUE], [3.75, 24.1, 3.7, BLUE], [3.763, 23.9, 3.9, BLUE], [3.755, 24.45, 4.2, BLUE], [6.629, 16.4, 1.9, WHITE], [5.627, 21.14, 3, ICE]];

function orion({ w, h, u, spot, lines }) {
  const deg = spot.r / 15.5, place = ([ra, dec]) => [-(ra - 5.56) * 15 * Math.cos(dec * Math.PI / 180) * deg, -(dec - 2.6) * deg];
  const base = canvas(w, h), g = base.getContext('2d'), unit = Math.max(w, h);
  cover(g, cloud(w, h, 420, (x, y) => {
    const a = x / unit, b = y / unit, dx = (x - spot.x) / deg, dy = (y - spot.y) / deg;
    const river = Math.exp(-(((dx + 14 + dy * .35) / 9) ** 2)) * (.35 + fbm(a * 5 + 3, b * 5, 5));          // the winter Milky Way passes on Orion's left
    const veil = smooth(.35, .8, fbm(a * 3.2 + fbm(a * 4, b * 4, 3), b * 3.2 + 8, 5));
    const loop = Math.exp(-(((Math.hypot(dx - 1, dy - 5) - 9) / 3) ** 2)) * smooth(.36, .75, ridges(a * 6, b * 6 + 4, 5)) * (1 - .85 * smooth(-3, 9, dx));  // Barnard's Loop
    const k = DIM;
    let c = mix([6, 10, 27], [15, 35, 88], (veil * .75 + .12) * k);
    c = mix(c, [74, 120, 205], clamp(river * .33 * k)); return mix(c, [104, 134, 214], clamp(loop * .33 * k));
  }), w, h);
  const bright = field(g, w, h, u, 11, 1, (x, y) => { const d = (x - spot.x) / deg + 14 + (y - spot.y) / deg * .35; return .5 + .5 * Math.exp(-((d / 10) ** 2)); });
  grain(g, w, h);
  const nebula = cloud(200, 200, 140, (x, y) => {
    const a = (x - 100) / 100, b = (y - 100) / 100, d = Math.hypot(a, b), n = ridges(a * 2 + 4, b * 2 + 1, 5);
    const v = clamp(1.05 - d + (n - .6) * .9) ** 1.5 * smooth(1, .7, d);
    return [...mix([88, 140, 255], [255, 214, 170], clamp(1 - d * 2.6)), v * 235];
  });
  const at = Object.fromEntries(Object.entries(ORION).map(([k, s]) => [k, place(s)]));
  const lens = LINES.map(([a, b]) => Math.hypot(at[a][0] - at[b][0], at[a][1] - at[b][1])), gap = 1.0 * deg;
  const size = m => clamp(spot.r / (230 * u), .55, 1.5) * u * (9 + 9.5 * clamp(4.6 - m, 0, 5.2));
  return (c, t) => {
    c.globalAlpha = 1; cover(c, base, w, h); twinkle(c, bright, t, .9);
    c.save(); c.translate(spot.x, spot.y); c.rotate(Math.sin(t * TAU / 140) * .045); const s = 1 + .018 * Math.sin(t * TAU / 90); c.scale(s, s);
    c.globalAlpha = .8 + .2 * Math.sin(t * .5); const R = 3.3 * deg; c.drawImage(nebula, at.sword2[0] - R, at.sword2[1] - R, R * 2, R * 2);
    // The figure draws itself star by star, holds, then fades back to a whisper.
    const T = (t + 5) % 34, fade = T < 24 ? 1 : 1 - smooth(24, 30, T) * .75, before = t + 5 >= 34 ? .25 : 0;
    c.lineCap = 'round'; c.lineWidth = 1.5 * u; c.strokeStyle = '#8cc4ff';
    if (lines()) LINES.forEach(([a, b], i) => {
      const p = smooth(0, 1, (T - i * .27) / 1.1), [x1, y1] = at[a], [x2, y2] = at[b], L = lens[i], k = Math.min(gap / L, .3);
      const px = q => x1 + (x2 - x1) * q, py = q => y1 + (y2 - y1) * q, end = k + (1 - 2 * k) * p, main = i < 10 ? .72 : .42;
      if (before && p < 1) { c.globalAlpha = main * before; c.beginPath(); c.moveTo(px(k), py(k)); c.lineTo(px(1 - k), py(1 - k)); c.stroke(); }
      if (p > 0) { c.globalAlpha = main * fade; c.beginPath(); c.moveTo(px(k), py(k)); c.lineTo(px(end), py(end)); c.stroke(); }
      if (p > 0 && p < 1) star(c, px(end), py(end), 13 * u, ICE, Math.sin(p * Math.PI));
    });
    let i = 0;
    for (const q of NEIGHBORS) { const [x, y] = place(q); star(c, x, y, size(q[2]), q[3], .8 + .15 * Math.sin(t * 1.1 + i++ * 2), q[2] < 1); }
    for (const k in ORION) { const q = ORION[k], big = q[2] < 1, slow = k === 'betelgeuse'; star(c, ...at[k], size(q[2]) * (big ? 1.25 + .1 * Math.sin(t * (slow ? .55 : 1.3)) : 1), q[3], .88 + .12 * Math.sin(t * 1.4 + i++ * 1.7), q[2] < 2.2); }
    c.restore(); meteors(c, w, h, u, t, 17, 400);
  };
}

// ---------- The Milky Way, turning, with shooting stars ----------
function milkyway({ w, h, u, spot, beside }) {
  const D = Math.ceil(Math.hypot(w, h) * 1.02), sky = canvas(D, D), g = sky.getContext('2d'), k = DIM;
  const cx = beside ? D * .5 + (spot.x - w / 2) * .5 : D / 2, band = (x, y) => (x - cx) * .8 + (y - D / 2) * .6 + (fbm(x / D * 3, y / D * 3, 3) - .5) * D * .16;
  cover(g, cloud(D, D, 560, (x, y) => {
    const a = x / D, b = y / D, d = band(x, y) / D, along = (x - D / 2) * -.6 + (y - D / 2) * .8, n = fbm(a * 6, b * 6 + 5, 6);
    const wide = Math.exp(-((d / .19) ** 2)), core = Math.exp(-((d / .085) ** 2)), heart = Math.exp(-((along / D / .3) ** 2));
    const torn = fbm(a * 9 + 9, b * 9, 4), lane = Math.exp(-(((d + .02 + (torn - .47) * .16) / .024) ** 2)) * smooth(.3, .62, fbm(a * 14 + 2, b * 14, 5)) * 1.1 + smooth(.62, .84, ridges(a * 11 + 31, b * 11, 5)) * core * .55;
    let c = mix([5, 9, 25], [30, 62, 142], wide * (.25 + n * .85) * k); c = mix(c, [128, 176, 250], clamp(core * n * n * 1.75 * k)); c = mix(c, [255, 200, 116], clamp(core * heart * n * n * 1.9 * k));
    return mix(c, [9, 13, 32], clamp(lane) * .8);
  }), D, D);
  const near = (x, y) => .18 + .82 * Math.exp(-((band(x, y) / D / .15) ** 2));
  const bright = field(g, D, D, u, 31, 5, near).slice(0, 170); grain(g, D, D);
  return (c, t) => {
    c.save(); c.translate(w / 2, h / 2); c.rotate(Math.sin(t * TAU / 260) * .5); c.translate(-D / 2, -D / 2);
    c.globalAlpha = 1; c.drawImage(sky, 0, 0); twinkle(c, bright, t); c.restore();
    meteors(c, w, h, u, t, 4.2, 90); meteors(c, w, h, u, t + 2, 6.7, 700);
  };
}

// ---------- Flying slowly through the stars ----------
function starflight({ w, h, u, spot }) {
  const base = canvas(w, h), g = base.getContext('2d'), L = Math.max(w, h), k = DIM;
  cover(g, cloud(w, h, 420, (x, y) => {
    const a = (x - spot.x) / L, b = (y - spot.y) / L, d = Math.hypot(a, b), n = fbm(a * 4 + 9 + fbm(a * 5, b * 5, 3), b * 4 + 3, 6);
    let c = mix([4, 7, 20], [20, 52, 134], clamp(Math.exp(-((d / .4) ** 2)) * n * 1.35 * k)); return mix(c, [92, 158, 240], clamp(Math.exp(-((d / .16) ** 2)) * n * .7 * k));
  }), w, h);
  field(g, w, h, u, 41, .45); grain(g, w, h);
  const r = random(5), stars = Array.from({ length: 260 }, () => ({ a: r() * TAU, d: .06 + r() ** .6 * 1.2, z: r(), m: .6 + r() ** 4 * 1.5, color: r() < .3 ? GOLD : r() < .6 ? ICE : WHITE }));
  return (c, t) => {
    c.globalAlpha = 1; cover(c, base, w, h, .015 + .012 * Math.sin(t / 20));
    c.save(); c.translate(spot.x, spot.y); c.rotate(t * .006); c.lineCap = 'round';
    for (const s of stars) {
      const z = 1 - ((s.z + t * .021) % 1), near = 1 - z, f = L * .17 / (z + .03), x = Math.cos(s.a) * s.d * f, y = Math.sin(s.a) * s.d * f;
      if (Math.hypot(x, y) > L * 1.3) continue;
      const a = smooth(0, .22, near) * (1 - smooth(.95, 1, near)), z2 = z + .006 + near * .008, f2 = L * .17 / (z2 + .03);
      c.globalAlpha = a * .4; c.strokeStyle = `rgb(${s.color})`; c.lineWidth = (.5 + near ** 3 * 1.7) * u * s.m; c.beginPath(); c.moveTo(Math.cos(s.a) * s.d * f2, Math.sin(s.a) * s.d * f2); c.lineTo(x, y); c.stroke();
      star(c, x, y, (3.4 + near ** 3 * 17) * u * s.m, s.color, a);
    }
    c.restore();
  };
}

// ---------- A blue planet with golden rings ----------
function planet({ w, h, u, spot }) {
  const base = canvas(w, h), g = base.getContext('2d'), L = Math.max(w, h), k = DIM;
  cover(g, cloud(w, h, 420, (x, y) => { const a = x / L, b = y / L, n = fbm(a * 3 + 5 + fbm(a * 4, b * 4, 3) * .8, b * 3 + 40, 6); return mix([5, 8, 23], [27, 54, 132], smooth(.36, .86, n) * .8 * k); }), w, h);
  const bright = field(g, w, h, u, 53, .9); grain(g, w, h);
  const P = spot.r * .52, n = Math.min(900, Math.ceil(P * 2)), ball = canvas(n, n), q = ball.getContext('2d'), im = q.createImageData(n, n), tilt = -.33, flat = .27, sun = [-.62, -.5, .6];
  const bands = [[24, 62, 146], [58, 122, 214], [128, 190, 246], [44, 98, 192], [92, 160, 234], [30, 74, 162], [70, 136, 222]];
  for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i += 4) {
    const a = (x + .5) / n * 2 - 1, b = (y + .5) / n * 2 - 1, d = Math.hypot(a, b); if (d > 1.0) continue;
    const z = Math.sqrt(1 - d * d), ra = a * Math.cos(tilt) + b * Math.sin(tilt), rb = -a * Math.sin(tilt) + b * Math.cos(tilt), lat = rb * Math.cos(flat) - z * Math.sin(flat);
    const swirl = fbm(ra * 3 + 5, lat * 14, 5), v = (lat + 1) * 5.2 + (swirl - .5) * 1.25, j = Math.floor(v), f = smooth(.25, .75, v - j);
    let c = mix(bands[((j % 7) + 7) % 7], bands[(((j + 1) % 7) + 7) % 7], f); c = c.map(m => m * (.84 + fbm(ra * 7, lat * 40, 4) * .34));
    const light = smooth(-.12, 1, a * sun[0] + b * sun[1] + z * sun[2]), lit = .035 + light * 1.12;
    const shade = lat > .1 && lat < .3 ? .55 + .45 * smooth(0, .07, Math.abs(lat - .2)) : 1;  // the rings' shadow
    c = c.map(m => m * lit * shade); c = mix(c, [150, 205, 255], (1 - z) ** 3 * light * .75);
    im.data[i] = c[0]; im.data[i + 1] = c[1]; im.data[i + 2] = c[2]; im.data[i + 3] = 255 * smooth(1, 1 - 3 / n, d);
  }
  q.putImageData(im, 0, 0);
  // Rings, drawn flat from above and squashed; the far half goes behind the planet.
  const O = P * 2.15, N = Math.min(1500, Math.ceil(O * 2)), ring = canvas(N, N), y0 = N / 2, rg = ring.getContext('2d'), rr = random(9);
  for (let i = 0; i < 150; i++) {
    const f = i / 149, rad = (1.27 + f * .86) / 2.15, gap = f > .56 && f < .625 ? .06 : 1, edge = smooth(0, .1, f) * (1 - smooth(.95, 1, f)), a = gap * edge * (.36 + .5 * noise(f * 22, 3) + rr() * .14) * (f > .625 ? .72 : 1);
    rg.strokeStyle = `rgba(${mix([255, 194, 104], [255, 234, 196], noise(f * 15, 8)).map(Math.round)},${a})`; rg.lineWidth = N / 2 * .86 / 2.15 / 149 * 1.25; rg.beginPath(); rg.arc(y0, y0, rad * N / 2 * .99, 0, TAU); rg.stroke();
  }
  // The planet's shadow across the far side of the rings.
  rg.globalCompositeOperation = 'destination-out'; rg.translate(y0, y0); rg.rotate(.8);
  const wd = N / 2 / 2.15, sh = rg.createLinearGradient(-wd, 0, wd, 0); for (const [p, a] of [[0, 0], [.1, .85], [.9, .85], [1, 0]]) sh.addColorStop(p, `rgba(0,0,0,${a})`);
  rg.fillStyle = sh; rg.fillRect(-wd, -N, wd * 2, N);
  const bits = Array.from({ length: 46 }, () => ({ a: rr() * TAU, r: 1.32 + rr() * .78, p: rr() * TAU, z: .5 + rr() }));
  const squash = Math.sin(flat), spin = (a, r) => [Math.cos(a) * r * P, Math.sin(a) * r * P * squash];
  const half = (c, back) => {
    c.save(); c.beginPath(); c.rect(-O * 1.05, back ? -O : 0, O * 2.1, O); c.clip(); c.globalAlpha = 1; c.drawImage(ring, -O, -O * squash, O * 2, O * 2 * squash); c.restore();
  };
  const moon = (c, t, r, a0, speed, size, tint, back) => {
    const a = a0 + t * speed, [x, y] = spin(a, r); if ((Math.sin(a) < 0) !== back) return;
    const m = P * size, f = c.createRadialGradient(x - m * .45, y - m * .3, m * .1, x, y, m * 1.02);
    f.addColorStop(0, `rgb(${mix(tint, [255, 255, 255], .5)})`); f.addColorStop(.55, `rgb(${tint})`); f.addColorStop(1, `rgb(${tint.map(v => v * .12)})`); c.globalAlpha = 1; c.fillStyle = f; c.beginPath(); c.arc(x, y, m, 0, TAU); c.fill();
  };
  const halo = glow([70, 140, 255]);
  return (c, t) => {
    c.globalAlpha = 1; cover(c, base, w, h, .02, Math.sin(t / 30) * w * .012, 0); twinkle(c, bright, t);
    c.save(); c.translate(spot.x, spot.y + Math.sin(t * TAU / 30) * P * .025);
    c.globalAlpha = .3; c.drawImage(halo, 28, 28, 200, 200, -P * 2.3, -P * 2.3, P * 4.6, P * 4.6);
    const layer = back => { half(c, back); for (const b of bits) { const a = b.a + t * .16 / b.r ** 1.5; if ((Math.sin(a) < 0) === back) { const [x, y] = spin(a, b.r); star(c, x, y, 5 * u * b.z, GOLD, .28 + .28 * Math.sin(t * 1.5 + b.p)); } } moon(c, t, 2.5, 2.45, .05, .085, [198, 212, 236], back); moon(c, t, 1.9, 5.3, .085, .05, [255, 206, 140], back); };
    c.rotate(tilt); layer(true); c.rotate(-tilt); c.globalAlpha = 1; c.drawImage(ball, -P, -P, P * 2, P * 2); c.rotate(tilt); layer(false); c.restore();
    meteors(c, w, h, u, t, 13, 210);
  };
}

// ---------- The Moon, in the phase it's in right now ----------
let moonPictures = null;
const safeTop = () => parseFloat(getComputedStyle(document.body).paddingTop) || 0;  // the iPad's or phone's own status bar

function moon({ w, h, u, spot, beside }) {
  const base = canvas(w, h), g = base.getContext('2d'), L = Math.max(w, h);
  cover(g, cloud(w, h, 420, (x, y) => { const a = x / L, b = y / L, n = fbm(a * 3 + 60 + fbm(a * 4, b * 4, 3) * .7, b * 3 + 12, 6); return mix([5, 8, 23], [24, 48, 116], smooth(.36, .9, n) * .8 * DIM); }), w, h);
  const bright = field(g, w, h, u, 67, .9); grain(g, w, h);
  // In the open corner beside the board; in upright layouts, small in the free part of the top bar, since the board covers
  // the rest; and otherwise behind everything, big and dimmed so that text stays readable.
  const upright = !beside && h > w, big = !beside && !upright;
  const R = beside ? spot.r * .78 : upright ? 22 * u : Math.min(w * .46, h * .4);
  const X = upright ? (w < 561 * u ? w * .235 : (w < 800 * u ? w + 294 * u : w + 212 * u) / 2) : spot.x, Y = beside ? spot.y + spot.r * .22 : upright ? 30 * u + safeTop() * u : spot.y;
  const halo = glow([120, 160, 235]);
  let disk = null, lit = 0, painted = 0;
  const paint = () => { painted = Date.now(); disk = paintMoon(moonPictures, R * 2, moonAngle(), big ? .42 : 1); lit = moonPhase().lit; };
  return (c, t) => {
    if (Date.now() - painted > 30 * 60000) paint();
    c.globalAlpha = 1; cover(c, base, w, h, .02, Math.sin(t / 30) * w * .012, Math.cos(t / 37) * h * .008); twinkle(c, bright, t);
    const x = X, y = Y + Math.sin(t * TAU / 40) * R * .012, H = R * 2.1;
    c.globalAlpha = (.1 + lit * .5) * (big ? .5 : 1) * (.92 + .08 * Math.sin(t * .6)); c.drawImage(halo, 28, 28, 200, 200, x - H, y - H, H * 2, H * 2);
    c.globalAlpha = 1; c.drawImage(disk, x - R, y - R, R * 2, R * 2);
    meteors(c, w, h, u, t, 15, 820);
  };
}

const SKIES = { orion, milkyway, starflight, planet, moon };
// Skies that need pictures fetch them first.
const LOAD = { moon: async () => { moonPictures = await loadMoon(); } };

// ---------- Showing one ----------
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const wide = matchMedia('(orientation: landscape) and (min-width: 761px) and (min-height: 481px)');  // the panel is beside the board (css/app.css)
let el = null, ctx = null, name = null, draw = null, clock = 14, last = 0, timer = 0, looping = false;
let ready = false;  // the sky's pictures are in
let sharp = 1, frames = 0, spent = 0;

/** Where the constellation or planet goes: the open corner under the panel, or the middle where there's none. */
function openSpot(w, h) {
  if (!wide.matches) return { x: w / 2, y: h * .45, r: Math.min(w * .6, h * .46) };
  const r = Math.min(160, h * .185);
  return { x: w - 186, y: h - r * 1.1, r };
}

function build() {
  const w = el.clientWidth, h = el.clientHeight;
  if (!name || !ready || !w || !h) return;
  const u = Math.min(devicePixelRatio || 1, 2, Math.sqrt(MAX_PIXELS / (w * h))) * sharp, spot = openSpot(w, h);
  el.width = Math.round(w * u);
  el.height = Math.round(h * u);
  draw = SKIES[name]({
    w: el.width, h: el.height, u, spot: { x: spot.x * u, y: spot.y * u, r: spot.r * u }, beside: wide.matches,
    // Only where the whole figure shows: elsewhere bits of line would peek out between the board and the panel.
    // "My sky" draws its own lines between stars.
    lines: () => wide.matches && document.body.dataset.mode !== 'sky',
  });
  draw(ctx, clock);
  document.documentElement.classList.add('live-sky');
  loop();
}

function loop() {
  if (looping || !draw || reduced.matches) return;
  looping = true;
  last = performance.now();
  requestAnimationFrame(frame);
}

function frame(now) {
  if (!draw || reduced.matches) { looping = false; return; }
  requestAnimationFrame(frame);
  const gap = now - last;
  if (gap < FRAME_MS) return;
  last = now;
  // If this device can't keep up, draw fewer pixels.
  if (gap < 1000) { frames++; spent += gap; }
  if (frames === 60) {
    const slow = spent / frames > 55;
    frames = spent = 0;
    if (slow && sharp > .5) { sharp *= .72; build(); return; }
  }
  clock += Math.min(gap, 100) / 1000;
  draw(ctx, clock);
}

const later = (ms) => { clearTimeout(timer); timer = setTimeout(build, ms); };

/** Shows a live sky by name, or none. */
export function showSky(next) {
  if (!SKIES[next]) next = null;
  if (next === name) return;
  name = next;
  if (!name) {
    clearTimeout(timer);
    draw = null;
    document.documentElement.classList.remove('live-sky');
    if (el) el.width = el.height = 1;  // gives the memory back
    return;
  }
  if (!el) {
    el = document.createElement('canvas');
    el.id = 'live-sky';
    el.setAttribute('aria-hidden', 'true');
    document.body.prepend(el);
    ctx = el.getContext('2d', { alpha: false });
    new ResizeObserver(() => later(draw ? 200 : 30)).observe(el);
    reduced.addEventListener('change', loop);
  }
  clock = 14;
  ready = !LOAD[name];
  if (ready) later(30);  // let the app itself show first
  else {
    // Until the pictures are in, the plain stars show.
    draw = null;
    document.documentElement.classList.remove('live-sky');
    LOAD[name]().then(() => { if (name === next) { ready = true; later(0); } }, (err) => {
      console.warn('No picture for the live background', err);
      if (name === next) name = null;  // choosing it again tries again
    });
  }
}
