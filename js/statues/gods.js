// The characters. Each has a stone, a face shape, and a `carve` function that
// draws its hair, beard and headgear with the tools in js/carve.js.

const STONE = {
  marble: { base: '#ddd8cf', lit: '#fffdf8', shade: '#a09a94', deep: '#4d4846', vein: '#8d94a3' },
  honey: { base: '#e9d3ad', lit: '#fff8e6', shade: '#b18d5e', deep: '#5a3f24', vein: '#b98f5a' },
  rose: { base: '#eccfc6', lit: '#fff6f2', shade: '#b98a83', deep: '#5e3a3b', vein: '#c78f8a' },
  moon: { base: '#bcc7d8', lit: '#f6faff', shade: '#76839b', deep: '#2f384e', vein: '#e8f0ff', veins: 0.5 },
  basalt: { base: '#4a5064', lit: '#9aa6c2', shade: '#262a38', deep: '#0b0d14', vein: '#e0ac4b', veins: 0.95 },
  verdigris: { base: '#6fb3a6', lit: '#d2f5ea', shade: '#357370', deep: '#0f3538', vein: '#b27a45', veins: 0.6 },
  bronze: { base: '#b07a44', lit: '#ffdca6', shade: '#693d1d', deep: '#2b1407', vein: '#5fa394', veins: 0.45 },
  serpentine: { base: '#93b277', lit: '#e8f6c8', shade: '#506f43', deep: '#1b2c16', vein: '#e3f2c4', veins: 0.5 },
  sandstone: { base: '#dcb98c', lit: '#fff0d2', shade: '#a37a50', deep: '#4f3119', vein: '#b98a5c' },
  umber: { base: '#8a6250', lit: '#dcb29a', shade: '#4f3126', deep: '#1f100b', vein: '#c79a7d', veins: 0.35 },
};

const skull = (up = 0.1, out = 1.1) => [[-out + 0.04, 0.5], [-out - 0.02, 0.28], [-out + 0.12, 0.05], [-0.58, -up + 0.03], [0, -up], [0.58, -up + 0.03], [out - 0.12, 0.05], [out + 0.02, 0.28], [out - 0.04, 0.5]];
const hairline = (v = 0.17, side = 0.46) => [[1.0, side], [0.92, 0.33], [0.72, v + 0.02], [0.3, v], [0, v - 0.015], [-0.3, v], [-0.72, v + 0.02], [-0.92, 0.33], [-1.0, side]];

/** A thick beard of hanging locks. `long` 1 is chin length and a bit. */
function fullBeard(k, { long = 1, curl = 230, w = 24, rows = 3 } = {}) {
  const { pair, lock, shape, deep } = k;
  const base = shape([[-1.05, 0.5], [-1.07, 0.7], [-0.92, 0.9], [-0.55, 1.0 + 0.1 * long], [0, 1.03 + 0.14 * long], [0.55, 1.0 + 0.1 * long], [0.92, 0.9], [1.07, 0.7], [1.05, 0.5], [0.9, 0.62], [0.72, 0.74], [0.36, 0.745], [0, 0.75], [-0.36, 0.745], [-0.72, 0.74], [-0.9, 0.62]], deep);
  let s = base;
  s += pair(0.98, 0.52, 86, 52, w * 0.85, 16, -curl) + pair(0.9, 0.62, 80, 62 * long + 6, w, 26, -curl);
  if (rows > 2) s += pair(0.62, 0.92, 74, 58 * long, w * 1.05, 30, -curl) + pair(0.22, 0.97, 80, 62 * long, w * 1.1, 18, -curl);
  s += pair(0.74, 0.74, 78, 66 * long, w * 1.05, 30, -curl) + pair(0.48, 0.82, 82, 66 * long, w * 1.1, 22, curl * 0.9) + pair(0.2, 0.86, 86, 66 * long, w * 1.05, 14, -curl);
  return s + lock(0, 0.86, 90, 58 * long, w * 0.95, 10, 120);
}
/** Two swags of moustache that part under the nose. Drawn around the middle of the upper lip. */
function moustache(k, { w = 17, len = 60, curl = 150 } = {}) {
  const { smooth, spine, ribbon, c, hair, beside } = k;
  return [1, -1].map((s) => {
    const pts = spine(s * 3, -7, s > 0 ? 6 : 174, len, s * 48, -s * curl), wide = (t) => (w / 2) * Math.min(1, 0.5 + t * 3) * (1 - t ** 2.4 * 0.85);
    return `<path d="${ribbon(pts, wide)}" fill="${hair}" stroke="${c.deep}" stroke-width="2.2" stroke-opacity=".75"/><path d="${smooth(beside(pts, (t) => (s > 0 ? -0.35 : 0.35) * wide(t), 0.1, 0.8))}" fill="none" stroke="${c.hairLit}" stroke-width="3" stroke-linecap="round" opacity=".75"/>`;
  }).join('');
}
/** Short curls packed over the skull. */
function curls(k, { r = 21, rows, line = 0.17 } = {}) {
  const list = rows || [[-1.02, 0.4, 0.8], [1.02, 0.4, 0.8], [-1.08, 0.27, 0.95], [1.08, 0.27, 0.95], [-1.03, 0.12, 1], [1.03, 0.12, 1], [-0.86, -0.0, 1.05], [0.86, 0.0, 1.05], [-0.58, -0.08, 1.1], [0.58, -0.08, 1.1], [-0.2, -0.115, 1.15], [0.22, -0.115, 1.15],
    [-0.88, 0.2, 0.95], [0.88, 0.2, 0.95], [-0.68, 0.09, 1], [0.68, 0.09, 1], [-0.36, 0.03, 1.05], [0.36, 0.03, 1.05], [0, 0.01, 1.05],
    [-0.52, line, 0.85], [0.54, line, 0.85], [-0.2, line - 0.025, 0.9], [0.18, line - 0.03, 0.9]];
  return k.shape(skull(0.1, 1.05).concat([[0.8, 0.25], [0, 0.1], [-0.8, 0.25]]), k.deep) + list.map(([u, v, s], i) => k.snail(u, v, k.n(r * s), i % 2 ? 1 : -1)).join('');
}
/** Long hair behind the head, down to the shoulders. */
function fall(k, { long = 1.2, wide = 1.3, w = 28, curl = 120 } = {}) {
  const { shape, pair, deep } = k;
  const right = [[1.1, 0.06], [wide - 0.06, 0.3], [wide - 0.05, 0.65], [wide - 0.12, long - 0.16], [wide - 0.42, long - 0.06]];
  let s = shape([[0, -0.1], [0.62, -0.08], ...right, [0, long - 0.1], ...right.map(([u, v]) => [-u, v]).reverse(), [-0.62, -0.08]], deep);
  const len = (long - 0.4) * 250;
  s += pair(0.66, 0.56, 88, len * 0.86, w, 4, curl) + pair(0.86, 0.46, 90, len * 0.94, w, 0, -curl * 0.6) + pair(1.02, 0.36, 84, len * 1.1, w, 16, curl) + pair(wide - 0.16, 0.2, 80, len * 1.26, w * 1.05, 14, curl * 0.7);
  return s;
}
/** Waves from a middle parting to the ears, the way goddesses wear it. */
function parted(k, { vol = 1 } = {}) {
  const { pair, cap, deep } = k;
  const line = [[1.02, 0.47], [0.95, 0.35], [0.72, 0.23], [0.34, 0.14], [0, 0.07], [-0.34, 0.14], [-0.72, 0.23], [-0.95, 0.35], [-1.02, 0.47]];
  const art = cap(skull(0.11 * vol, 1.1), line, deep)
    + pair(0.08, -0.06, 2, 128, 28, 78, 60) + pair(0.05, -0.015, 8, 124, 27, 66, 60) + pair(0.03, 0.035, 14, 122, 25, 56, 70) + pair(0.02, 0.085, 20, 112, 21, 46, 60);
  return { art, line };
}
/** A laurel wreath around the hairline, open at the front. */
function laurel(k, { v = 0.08, size = 34, fill, dark, lit, berries = true } = {}) {
  let s = '';
  for (const side of [1, -1]) for (let i = 6; i >= 0; i--) {
    const t = i / 6, u = side * (1.12 - 0.98 * t), y = v + 0.23 - 0.34 * Math.sin(t * 1.35) * 0.9;
    const [[x, py]] = k.P([[u, y]]), a = side > 0 ? -128 - t * 38 : -52 + t * 38;
    s += k.leaf(x, py, a - side * 34, size, fill || k.leafy, dark, lit) + k.leaf(x, py, a + side * 26, size * 0.92, fill || k.leafy, dark, lit);
    if (berries && i % 2) s += `<circle cx="${k.n(x)}" cy="${k.n(py)}" r="4.6" fill="${k.c.metalLit}" stroke="${k.c.metalShade}" stroke-width="1.6"/>`;
  }
  return s;
}
const bolt = (x, y, s, r = 0) => `<path transform="translate(${x} ${y}) rotate(${r}) scale(${s})" d="M6 -34L-16 4H-2L-8 34L18 -8H3L14 -34Z" fill="#ffe27a" stroke="#fff8d8" stroke-width="2.5" stroke-linejoin="round"/>`;

export const GODS = {
  zeus: {
    name: 'Zeus', title: 'King of the gods', stone: STONE.marble, bearded: true, face: { jaw: 87, brow: 13, eyeH: 19, lip: 4.4 },
    carve(k) {
      const { pair, cap, shade, metal, c, deep } = k, line = hairline(0.17);
      return {
        back: k.shape([[-1.2, 0.7], [-1.36, 0.4], [-1.26, 0.04], [-0.72, -0.18], [0, -0.23], [0.72, -0.18], [1.26, 0.04], [1.36, 0.4], [1.2, 0.7]], deep)
          + pair(0.36, -0.1, -72, 74, 34, 84, -170) + pair(0.74, -0.03, -46, 78, 34, 84, -180) + pair(1.0, 0.1, -18, 74, 34, 78, -190) + pair(1.08, 0.27, 14, 74, 34, 66, -200) + pair(1.08, 0.44, 42, 74, 33, 50, -200) + pair(1.0, 0.58, 66, 70, 30, 36, -200)
          + pair(0.1, -0.1, -92, 60, 32, 100, -170) + pair(0.56, -0.06, -56, 62, 32, 96, -180) + pair(0.9, 0.02, -28, 62, 32, 90, -190) + pair(1.06, 0.19, 2, 60, 32, 74, -200) + pair(1.08, 0.36, 28, 60, 32, 56, -200) + pair(1.04, 0.52, 56, 60, 30, 40, -200),
        shade: shade(line),
        front: cap(skull(0.13, 1.12), line, deep)
          + pair(0.94, 0.3, -20, 58, 26, 118, -170) + pair(0.76, 0.21, -42, 78, 30, 128, -160) + pair(0.48, 0.17, -58, 92, 32, 128, -150) + pair(0.16, 0.165, -74, 96, 33, 132, -140)
          + `<path d="${k.smooth(k.P([[-1.1, 0.2], [-0.98, 0.09], [-0.58, -0.015], [0, -0.055], [0.58, -0.015], [0.98, 0.09], [1.1, 0.2]]))}" fill="none" stroke="${c.metalShade}" stroke-width="15" stroke-linecap="round"/><path d="${k.smooth(k.P([[-1.1, 0.2], [-0.98, 0.09], [-0.58, -0.015], [0, -0.055], [0.58, -0.015], [0.98, 0.09], [1.1, 0.2]]))}" fill="none" stroke="${metal}" stroke-width="10" stroke-linecap="round"/>` + pair(1.04, 0.2, 40, 66, 26, 66, -190) + bolt(0, k.P([[0, -0.07]])[0][1], 0.92, 8).replace('#fff8d8', c.metalShade).replace('#ffe27a', c.metalLit),
        beard: fullBeard(k, { long: 1.12 }), tache: moustache(k, { w: 19, len: 66 }),
        rage: bolt(-150, -196, 1.35, -14) + bolt(152, -200, 1.45, 12) + bolt(-172, 96, 1, -20) + bolt(172, 104, 1, 18),
      };
    },
  },
  poseidon: {
    name: 'Poseidon', title: 'God of the sea', stone: STONE.verdigris, bearded: true, face: { jaw: 85, brow: 12, eyeH: 19, lip: 4.4 },
    carve(k) {
      const { pair, cap, shade, c, metal } = k, line = hairline(0.16);
      const spike = (u, h, w) => { const [[x, y]] = k.P([[u, 0.03 + Math.abs(u) * 0.08]]); return `<path d="M${k.n(x - w)} ${k.n(y + 6)}L${k.n(x - w * 0.55)} ${k.n(y - h * 0.62)}L${k.n(x - w * 1.25)} ${k.n(y - h * 0.62)}L${k.n(x)} ${k.n(y - h)}L${k.n(x + w * 1.25)} ${k.n(y - h * 0.62)}L${k.n(x + w * 0.55)} ${k.n(y - h * 0.62)}L${k.n(x + w)} ${k.n(y + 6)}Z" fill="${metal}" stroke="${c.metalShade}" stroke-width="2.2" stroke-linejoin="round"/>`; };
      return {
        back: fall(k, { long: 1.08, wide: 1.34, curl: 170 }),
        shade: shade(line),
        front: cap(skull(0.1, 1.1), line, k.deep) + pair(0.1, 0.06, -8, 122, 27, 96, 50) + pair(0.06, 0.1, 2, 112, 25, 84, 60) + pair(0.05, 0.14, 8, 100, 21, 70, -50)
          + spike(-0.84, 58, 8) + spike(0.84, 58, 8) + spike(-0.44, 74, 9) + spike(0.44, 74, 9) + spike(0, 94, 11)
          + `<path d="${k.smooth(k.P([[-1.08, 0.13], [-0.6, 0.055], [0, 0.03], [0.6, 0.055], [1.08, 0.13]]))}" fill="none" stroke="${c.metalShade}" stroke-width="19" stroke-linecap="round"/><path d="${k.smooth(k.P([[-1.08, 0.13], [-0.6, 0.055], [0, 0.03], [0.6, 0.055], [1.08, 0.13]]))}" fill="none" stroke="${metal}" stroke-width="14" stroke-linecap="round"/>`
          + [-0.7, -0.36, 0, 0.36, 0.7].map((u) => { const [[x, y]] = k.P([[u, 0.03 + u * u * 0.07]]); return `<circle cx="${k.n(x)}" cy="${k.n(y)}" r="5.4" fill="#e9fff9" stroke="${c.deep}" stroke-width="1.6"/>`; }).join(''),
        beard: fullBeard(k, { long: 1.32, curl: 120, w: 22 }), tache: moustache(k, { w: 17, len: 72, curl: 90 }),
      };
    },
  },
  hades: {
    name: 'Hades', title: 'Lord of the underworld', stone: STONE.basalt, bearded: true, glow: '#6fd0ff', crack: '#ffcf6b',
    tones: { iris: '#6fd0ff', pupil: '#06131f', brow: '#0b0d14', eye: '#c9d8ee', hair: '#2b2f3f', hairLit: '#8492b4', hairShade: '#151823', lips: '#363b4c' }, face: { temple: 90, cheek: 91, jaw: 76, chin: 36, brow: 12, eyeH: 19 },
    carve(k) {
      const { pair, cap, shade, c, metal, lock } = k, line = [[1.0, 0.46], [0.92, 0.33], [0.66, 0.12], [0.34, 0.12], [0, 0.2], [-0.34, 0.12], [-0.66, 0.12], [-0.92, 0.33], [-1.0, 0.46]];
      const thorn = (u, h, lean) => { const [[x, y]] = k.P([[u, 0.0 + u * u * 0.09]]); return `<path d="M${k.n(x - 12)} ${k.n(y + 6)}Q${k.n(x - 5 + lean * 0.4)} ${k.n(y - h * 0.5)} ${k.n(x + lean)} ${k.n(y - h)}Q${k.n(x + 8 + lean * 0.4)} ${k.n(y - h * 0.4)} ${k.n(x + 12)} ${k.n(y + 6)}Z" fill="${metal}" stroke="${c.metalShade}" stroke-width="2.2" stroke-linejoin="round"/>`; };
      const flame = (x, y, s) => `<path transform="translate(${x} ${y}) scale(${s})" d="M0 24C-20 20 -20 -2 -8 -16C-6 -6 0 -8 -2 -34C16 -18 24 4 14 16C10 22 6 24 0 24Z" fill="#58b8ff" stroke="#d6f1ff" stroke-width="3"/>`;
      return {
        back: fall(k, { long: 1.16, wide: 1.2, w: 26, curl: 0 }), shade: shade(line),
        front: cap(skull(0.09, 1.07), line, k.deep) + pair(0.06, 0.13, -62, 128, 27, 130, 0) + pair(0.34, 0.09, -38, 110, 27, 112, 0) + pair(0.66, 0.11, -4, 92, 24, 84, 0)
          + thorn(-0.86, 50, -16) + thorn(0.86, 50, 16) + thorn(-0.45, 70, -10) + thorn(0.45, 70, 10) + thorn(0, 92, 0)
          + `<path d="${k.smooth(k.P([[-1.06, 0.12], [-0.6, 0.03], [0, 0.0], [0.6, 0.03], [1.06, 0.12]]))}" fill="none" stroke="${c.metalShade}" stroke-width="16"/><path d="${k.smooth(k.P([[-1.06, 0.12], [-0.6, 0.03], [0, 0.0], [0.6, 0.03], [1.06, 0.12]]))}" fill="none" stroke="${metal}" stroke-width="11"/><path d="M0 ${k.n(k.P([[0, 0]])[0][1] - 11)}l9 11l-9 11l-9 -11Z" fill="#6fd0ff" stroke="#e4f7ff" stroke-width="2"/>`,
        beard: k.shape([[-1.0, 0.5], [-1.0, 0.7], [-0.78, 0.9], [-0.36, 1.06], [0, 1.26], [0.36, 1.06], [0.78, 0.9], [1.0, 0.7], [1.0, 0.5], [0.88, 0.64], [0.66, 0.76], [0.3, 0.75], [0, 0.76], [-0.3, 0.75], [-0.66, 0.76], [-0.88, 0.64]], k.deep)
          + pair(0.94, 0.56, 88, 66, 18, 40) + pair(0.76, 0.72, 78, 66, 21, 44) + pair(0.5, 0.82, 76, 78, 22, 40) + pair(0.24, 0.86, 82, 88, 22, 22) + lock(0, 0.87, 90, 98, 22),
        tache: moustache(k, { w: 14, len: 62, curl: 0 }),
        rageBack: flame(-140, -30, 1.5) + flame(142, -24, 1.55) + flame(-118, -116, 1.9) + flame(122, -114, 1.8) + flame(-60, -178, 1.6) + flame(64, -180, 1.7) + flame(-146, 50, 1.1) + flame(148, 54, 1.1), rage: '',
      };
    },
  },
  athena: {
    name: 'Athena', title: 'Goddess of wisdom and strategy', stone: STONE.marble, tones: { metal: '#c98d45', metalLit: '#ffe6b0', metalShade: '#6d3f16' }, face: { jaw: 76, chin: 34, brow: 8, noseW: 16, lip: 6, mouthW: 31, eyeH: 22 },
    carve(k) {
      const { pair, c, metal } = k, line = hairline(0.2);
      const crest = Array.from({ length: 13 }, (_, i) => { const t = i / 12; return k.lock(-0.3 + 0.6 * t, -0.2, -132 + 84 * t, 86 - 30 * Math.abs(t - 0.5), 21, (t - 0.5) * 40, 0, { fill: i % 2 ? '#2f63b8' : '#3b78d6', lit: '#a9d0ff', dark: '#122a58' }); }).join('');
      return {
        back: crest + fall(k, { long: 1.12, wide: 1.2, w: 25, curl: 160 }), shade: k.shade(line),
        front: pair(0.72, 0.2, 40, 74, 23, 62, -120) + pair(0.42, 0.17, 24, 82, 21, 44, 40) + pair(0.06, 0.16, 8, 74, 18, 40, 30)
          + k.cap([[-1.1, 0.27], [-1.14, 0.08], [-0.98, -0.1], [-0.56, -0.235], [0, -0.275], [0.56, -0.235], [0.98, -0.1], [1.14, 0.08], [1.1, 0.27]], [[1.04, 0.27], [0.7, 0.19], [0.24, 0.165], [0, 0.22], [-0.24, 0.165], [-0.7, 0.19], [-1.04, 0.27]], metal)
          // the raised face of the helmet, with its eye holes and nose guard
          + `<path d="${k.smooth(k.P([[-0.8, 0.02], [-0.5, -0.05], [-0.16, 0.0], [-0.2, 0.075], [-0.5, 0.07]]), { closed: true })}" fill="${c.deep}" opacity=".88"/><path d="${k.smooth(k.P([[0.8, 0.02], [0.5, -0.05], [0.16, 0.0], [0.2, 0.075], [0.5, 0.07]]), { closed: true })}" fill="${c.deep}" opacity=".88"/>`
          + k.line([[-0.92, 0.0], [-0.5, -0.1], [-0.08, -0.03], [0, -0.06], [0.08, -0.03], [0.5, -0.1], [0.92, 0.0]], c.metalShade, 4) + k.line([[-0.9, -0.015], [-0.5, -0.115], [-0.08, -0.045]], c.metalLit, 3, 0.9)
          + k.line([[-1.02, 0.235], [-0.7, 0.16], [-0.24, 0.135], [0, 0.18], [0.24, 0.135], [0.7, 0.16], [1.02, 0.235]], c.metalShade, 3) + k.line([[-0.66, -0.15], [-0.42, -0.2], [-0.2, -0.22]], '#ffffff', 7, 0.55)
          + `<path d="M-13 ${k.n(k.P([[0, -0.28]])[0][1])}H13V${k.n(k.P([[0, -0.1]])[0][1])}Q0 ${k.n(k.P([[0, -0.06]])[0][1])} -13 ${k.n(k.P([[0, -0.1]])[0][1])}Z" fill="${metal}" stroke="${c.metalShade}" stroke-width="2.4"/>`,
      };
    },
  },
  ares: {
    name: 'Ares', title: 'God of war', stone: STONE.bronze, bearded: true, tones: { hair: '#6b3f20', hairLit: '#d79a5e', hairShade: '#3a1f0e', metal: '#8a8f9e', metalLit: '#f2f5ff', metalShade: '#3b404e' }, face: { jaw: 88, chin: 48, brow: 13, eyeH: 17, noseW: 20 },
    carve(k) {
      const { c, metal, pair } = k;
      const fan = Array.from({ length: 19 }, (_, i) => { const t = i / 18, a = -172 + 164 * t; return k.lock(Math.cos(a * k.RAD) * 0.86, -0.06 + Math.sin(a * k.RAD) * 0.17, a, 58 + 14 * Math.sin(t * Math.PI), 23, 0, 0, { fill: i % 2 ? '#a3262c' : '#c5383b', lit: '#ffab9c', dark: '#470d14' }); }).join('');
      const guard = (s) => `<path d="${k.smooth(k.P([[0.98, 0.22], [1.17, 0.4], [1.12, 0.72], [0.86, 0.97], [0.62, 1.0], [0.7, 0.82], [0.66, 0.66], [0.84, 0.5], [0.86, 0.34]].map(([u, v]) => [u * s, v])), { closed: true })}" fill="${metal}" stroke="${c.metalShade}" stroke-width="2.6"/>` + k.line([[0.92, 0.36], [0.92, 0.52], [0.76, 0.68], [0.79, 0.82], [0.73, 0.94]].map(([u, v]) => [u * s, v]), c.metalLit, 3, 0.7);
      return {
        back: fan, shade: k.shade(hairline(0.2)), ears: '',
        beard: k.shape([[-0.9, 0.6], [-0.92, 0.8], [-0.6, 1.0], [0, 1.09], [0.6, 1.0], [0.92, 0.8], [0.9, 0.6], [0.66, 0.76], [0.32, 0.75], [0, 0.77], [-0.32, 0.75], [-0.66, 0.76]], k.deep) + pair(0.7, 0.8, 70, 42, 20, 30, -180) + pair(0.44, 0.85, 78, 46, 21, 24, -180) + pair(0.16, 0.87, 84, 48, 21, 14, -180),
        tache: moustache(k, { w: 14, len: 48 }),
        front: guard(1) + guard(-1)
          + k.cap([[-1.13, 0.34], [-1.2, 0.12], [-1.04, -0.1], [-0.6, -0.21], [0, -0.25], [0.6, -0.21], [1.04, -0.1], [1.2, 0.12], [1.13, 0.34]], [[1.0, 0.31], [0.62, 0.2], [0.2, 0.19], [0.12, 0.29], [0, 0.4], [-0.12, 0.29], [-0.2, 0.19], [-0.62, 0.2], [-1.0, 0.31]], metal)
          + k.line([[-1.04, 0.27], [-0.62, 0.155], [-0.2, 0.15], [0, 0.19], [0.2, 0.15], [0.62, 0.155], [1.04, 0.27]], c.metalShade, 4) + k.line([[-1.04, 0.25], [-0.62, 0.135], [-0.2, 0.13], [0, 0.17]], c.metalLit, 3, 0.8)
          + k.line([[-0.76, -0.08], [-0.44, -0.155], [-0.08, -0.18]], '#ffffff', 8, 0.6)
          + [-0.84, -0.46, 0.46, 0.84].map((u) => { const [[x, y]] = k.P([[u, 0.09 + u * u * 0.07]]); return `<circle cx="${k.n(x)}" cy="${k.n(y)}" r="4.4" fill="${c.metalLit}" stroke="${c.metalShade}" stroke-width="1.6"/>`; }).join(''),
      };
    },
  },
  apollo: {
    name: 'Apollo', title: 'God of the sun and music', stone: STONE.honey, tones: { hair: '#dcae62', hairLit: '#fff2c4', hairShade: '#9a6a2c' }, face: { jaw: 78, chin: 38, brow: 9, lip: 5.6 },
    carve(k) {
      const rays = Array.from({ length: 22 }, (_, i) => { const a = -180 + (i * 180) / 21, r = i % 2 ? 176 : 150; const x = Math.cos(a * k.RAD), y = Math.sin(a * k.RAD); return `<path d="M${k.n(x * 104 - y * 7)} ${k.n(y * 104 - 46 + x * 7)}L${k.n(x * r)} ${k.n(y * r - 46)}L${k.n(x * 104 + y * 7)} ${k.n(y * 104 - 46 - x * 7)}Z"/>`; }).join('');
      return {
        behind: `<g fill="#f3bd4c" stroke="#8a5a14" stroke-width="1.6">${rays}</g>`,
        shade: k.shade(hairline(0.2)), front: curls(k, { r: 22, line: 0.18 }) + laurel(k, { v: 0.05 }),
        rageBack: '',
      };
    },
  },
  artemis: {
    name: 'Artemis', title: 'Goddess of the hunt and moon', stone: STONE.moon, tones: { metal: '#c9d6ea', metalLit: '#ffffff', metalShade: '#5a6884', hair: '#8f9db5', hairLit: '#eaf2ff', hairShade: '#566481' }, face: { jaw: 74, chin: 33, brow: 7.5, noseW: 15.5, lip: 5.6, mouthW: 31, eyeH: 22 },
    carve(k) {
      const { c, metal } = k, { art, line } = parted(k), y = k.P([[0, -0.03]])[0][1];
      return {
        back: k.pair(0.9, 0.44, 84, 120, 20, 10, 160), shade: k.shade(line),
        front: art + k.line([[-1.08, 0.14], [-0.6, 0.02], [0, -0.03], [0.6, 0.02], [1.08, 0.14]], c.metalShade, 10) + k.line([[-1.08, 0.14], [-0.6, 0.02], [0, -0.03], [0.6, 0.02], [1.08, 0.14]], c.metalLit, 5.5)
          + `<g transform="translate(0 ${k.n(y - 38)})"><path d="M-31 -31A44 44 0 1 0 31 -31A36 36 0 1 1 -31 -31Z" fill="${metal}" stroke="${c.metalShade}" stroke-width="2.6" stroke-linejoin="round"/><path d="M-37 -10A38 38 0 0 0 -8 35" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".9"/></g>`,
      };
    },
  },
  aphrodite: {
    name: 'Aphrodite', title: 'Goddess of love', stone: STONE.rose, tones: { hair: '#dba58d', hairLit: '#ffe9dc', hairShade: '#a0645a', lips: '#cf8580' }, face: { jaw: 74, chin: 32, brow: 7, noseW: 15, lip: 5.6, mouthW: 30, eyeH: 23 },
    carve(k) {
      const { c } = k, { art, line } = parted(k, { vol: 1.2 });
      const rose = (u, v, r) => { const [[x, y]] = k.P([[u, v]]); return `<g transform="translate(${k.n(x)} ${k.n(y)}) scale(${r / 20})">${k.leaf(6, 8, 40, 26)}${k.leaf(-6, 8, 140, 26)}<circle r="20" fill="#f7eae4" stroke="${c.deep}" stroke-opacity=".6" stroke-width="2.2"/><path d="M-14 2C-12 -14 12 -16 14 0C14 12 -6 14 -7 2C-7 -7 7 -7 6 1M-19 4C-10 18 10 18 19 3" fill="none" stroke="#c98d88" stroke-width="3.4" stroke-linecap="round"/></g>`; };
      const pearl = (s) => `<g transform="translate(${s * 101} 0)"><path d="M0 36V46" stroke="${c.metal}" stroke-width="3"/><circle cy="54" r="9" fill="#fffaf4" stroke="${c.shade}" stroke-width="1.8"/><circle cx="-3" cy="51" r="2.6" fill="#fff"/></g>`;
      return {
        back: fall(k, { long: 1.2, wide: 1.36, w: 31, curl: 200 }), shade: k.shade(line),
        front: art + pearl(-1) + pearl(1) + rose(-0.78, 0.06, 17) + rose(0.78, 0.06, 17) + rose(-0.42, -0.045, 20) + rose(0.42, -0.045, 20) + rose(0, -0.085, 23),
      };
    },
  },
  hermes: {
    name: 'Hermes', title: 'Messenger of the gods', stone: STONE.marble, tones: { hair: '#c9bfae', hairLit: '#fffaf0', hairShade: '#8c8272' }, face: { jaw: 76, chin: 36, brow: 8.5, eyeH: 22 },
    carve(k) {
      const { c, metal } = k;
      const wing = (s) => `<g data-sway="${s * 96} -78 7 ${s > 0 ? 0 : 3.1}" transform="translate(0 0)"><g transform="translate(${s * 92} -84) scale(${s} 1)">${[[-22, 92, 26], [-40, 104, 27], [-58, 104, 26], [-76, 92, 24]].map(([a, l, w]) => `<path transform="rotate(${a})" d="M0 ${-w / 2}C${l * 0.4} ${-w * 0.9} ${l * 0.85} ${-w * 0.7} ${l} 0C${l * 0.8} ${w * 0.6} ${l * 0.4} ${w * 0.6} 0 ${w / 2}Z" fill="${s < 0 ? c.lit : c.base}" stroke="${c.deep}" stroke-width="2.2" stroke-opacity=".75"/><path transform="rotate(${a})" d="M12 -1Q${l * 0.5} -5 ${l * 0.88} -1" fill="none" stroke="${c.shade}" stroke-width="2.4" stroke-linecap="round"/>`).join('')}<circle r="15" fill="${k.leafy}" stroke="${c.metalShade}" stroke-width="2.4"/></g></g>`;
      return {
        shade: k.shade(hairline(0.25)),
        front: [[-1.0, 0.42, 16], [1.0, 0.42, 16], [-1.0, 0.31, 18], [1.0, 0.31, 18], [-0.78, 0.245, 18], [0.78, 0.245, 18], [-0.5, 0.215, 18], [0.5, 0.215, 18], [-0.18, 0.2, 18], [0.16, 0.2, 18]].map(([u, v, r], i) => k.snail(u, v, r, i % 2 ? 1 : -1)).join('')
          + wing(1) + wing(-1)
          + k.cap([[-1.1, 0.17], [-1.05, -0.03], [-0.72, -0.2], [0, -0.28], [0.72, -0.2], [1.05, -0.03], [1.1, 0.17]], [[0.7, 0.13], [0, 0.11], [-0.7, 0.13]], metal)
          + `<path d="${k.smooth(k.P([[-1.32, 0.2], [-0.8, 0.1], [0, 0.07], [0.8, 0.1], [1.32, 0.2], [0.8, 0.175], [0, 0.155], [-0.8, 0.175]]), { closed: true })}" fill="${metal}" stroke="${c.metalShade}" stroke-width="2.6"/>` + k.line([[-1.16, 0.165], [-0.7, 0.105], [0, 0.085]], c.metalLit, 3.4, 0.9) + k.line([[-0.66, -0.09], [-0.36, -0.17], [0, -0.2]], '#ffffff', 7, 0.6)
          + [1, -1].map((s) => `<circle cx="${s * 92}" cy="-84" r="15" fill="${k.leafy}" stroke="${c.metalShade}" stroke-width="2.4"/><circle cx="${s * 92 - 4}" cy="-89" r="4.5" fill="#fff" opacity=".7"/>`).join(''),
      };
    },
  },
  medusa: {
    name: 'Medusa', title: 'The gorgon', stone: STONE.serpentine, slit: true, glow: '#ffe45c', tones: { iris: '#ffd83a', pupil: '#121a0c', eye: '#f7f7d6', hair: '#5f8a4e', hairLit: '#cfeca0', hairShade: '#33532d', lips: '#5d7d4c' }, face: { jaw: 74, chin: 31, brow: 9, noseW: 15, lip: 5.2, mouthW: 33, eyeH: 23, eyeW: 26 },
    carve(k) {
      const { c } = k;
      const snake = (u, v, deg, len, w, bend, curl, i) => {
        const [[x, y]] = k.P([[u, v]]), pts = k.spine(x, y, deg, len, bend, curl, 18), wide = (t) => (w / 2) * (1 - t * 0.3), end = pts.at(-1), b4 = pts.at(-3);
        const a = Math.atan2(end[1] - b4[1], end[0] - b4[0]) / k.RAD, s = w / 20, flip = Math.cos(a * k.RAD) < 0 ? -1 : 1;
        return `<g data-sway="${k.n(x)} ${k.n(y)} 6 ${i * 1.7}"><path d="${k.ribbon(pts, wide)}" fill="${i % 2 ? k.hair : k.deep}" stroke="${c.deep}" stroke-width="2.2"/><path d="${k.smooth(k.beside(pts, () => 0, 0.05, 0.95))}" fill="none" stroke="${c.hairLit}" stroke-width="${k.n(w * 0.34)}" stroke-dasharray="1 ${k.n(w * 0.5)}" stroke-linecap="round" opacity=".65"/>
          <g transform="translate(${k.n(end[0])} ${k.n(end[1])}) rotate(${k.n(a)}) scale(${k.n(s * 1.1)} ${k.n(s * 1.1 * flip)})"><path d="M22 0H31L37 -4M31 0L37 4" fill="none" stroke="#e2574c" stroke-width="2.4" stroke-linecap="round"/><path d="M-6 -7C2 -15 16 -11 23 -3Q25 0 23 3C16 11 2 14 -6 7Z" fill="${c.hair}" stroke="${c.deep}" stroke-width="2.2"/><path d="M0 -8Q9 -10 17 -4" fill="none" stroke="${c.hairLit}" stroke-width="2.6" stroke-linecap="round"/><circle cx="11" cy="-3.6" r="3.7" fill="#ffe45c" stroke="${c.deep}" stroke-width="1.4"/><circle cx="12" cy="-3.6" r="1.5" fill="${c.deep}"/></g></g>`;
      };
      const two = (u, v, deg, len, w, bend, curl, i) => snake(u, v, deg, len, w, bend, curl, i) + snake(-u, v, 180 - deg, len * 0.95, w, -bend, -curl, i + 1);
      return {
        back: two(1.0, 0.42, 40, 112, 19, 70, -150, 0) + two(1.02, 0.2, 10, 96, 20, 46, -190, 2) + two(0.86, 0.02, -24, 92, 20, 60, -230, 4) + two(0.5, -0.06, -58, 96, 20, 76, -200, 6) + two(0.14, -0.08, -84, 88, 20, 50, -170, 8),
        shade: k.shade(hairline(0.2)),
        front: k.shape(skull(0.08, 1.04).concat([[0.86, 0.28], [0.4, 0.17], [0, 0.14], [-0.4, 0.17], [-0.86, 0.28]]), k.deep) + two(0.72, 0.16, 22, 78, 18, 60, -160, 1) + two(0.44, 0.08, -34, 92, 19, 96, -150, 3) + snake(0.1, 0.12, -108, 92, 20, -70, 190, 5) + snake(-0.12, 0.13, -60, 76, 18, 96, -180, 9),
      };
    },
  },
  heracles: {
    name: 'Heracles', title: 'Hero of the twelve labors', stone: STONE.sandstone, bearded: true, tones: { hair: '#9c6b3f', hairLit: '#efc996', hairShade: '#5f3b1f', metal: '#d99a3f', metalLit: '#ffe3a6', metalShade: '#7a4814' }, face: { jaw: 91, chin: 50, brow: 13, noseW: 20, eyeH: 18 },
    carve(k) {
      const { c, metal, pair } = k, y = (v) => k.n(k.P([[0, v]])[0][1]);
      const mane = { fill: k.leafy, lit: c.metalLit, dark: c.metalShade };
      const fur = [[1.02, 0.86, 74], [1.14, 0.7, 56], [1.2, 0.52, 36], [1.22, 0.34, 16], [1.2, 0.16, -4], [1.1, -0.02, -26], [0.9, -0.16, -46], [0.62, -0.25, -62], [0.3, -0.29, -78]].map(([u, v, d]) => pair(u, v, d, 50, 32, 24, 40, mane)).join('');
      const tooth = (u, h) => { const [[x, py]] = k.P([[u, 0.115 + u * u * 0.06]]); return `<path d="M${k.n(x - 7)} ${k.n(py)}Q${k.n(x)} ${k.n(py + h * 1.1)} ${k.n(x + 7)} ${k.n(py)}Z" fill="#fff8ea" stroke="${c.deep}" stroke-width="1.8"/>`; };
      return {
        back: k.shape([[-1.24, 0.9], [-1.4, 0.4], [-1.26, -0.05], [-0.7, -0.29], [0, -0.35], [0.7, -0.29], [1.26, -0.05], [1.4, 0.4], [1.24, 0.9]], metal) + fur, ears: '', shade: k.shade(hairline(0.17)),
        beard: fullBeard(k, { long: 0.66, w: 21, curl: 260 }), tache: moustache(k, { w: 15, len: 50 }),
        front: [[-0.86, 0.27, 15], [0.86, 0.27, 15], [-0.62, 0.2, 17], [0.62, 0.2, 17], [-0.34, 0.165, 17], [0.34, 0.165, 17], [0, 0.155, 17]].map(([u, v, r], i) => k.snail(u, v, r, i % 2 ? 1 : -1)).join('')
          + [-0.62, 0.62].map((u) => tooth(u, 30)).join('') + [-0.38, -0.16, 0.16, 0.38].map((u) => tooth(u, 15)).join('')
          + [1, -1].map((s) => `<g transform="translate(${s * 86} ${y(-0.2)}) scale(${s} 1)"><circle r="23" fill="${metal}" stroke="${c.metalShade}" stroke-width="2.6"/><circle r="12" fill="${c.metalShade}" opacity=".8"/></g>`).join('')
          + k.cap([[-1.12, 0.3], [-1.16, 0.08], [-0.94, -0.14], [-0.5, -0.27], [0, -0.3], [0.5, -0.27], [0.94, -0.14], [1.16, 0.08], [1.12, 0.3]], [[1.0, 0.3], [0.86, 0.17], [0.5, 0.115], [0, 0.12], [-0.5, 0.115], [-0.86, 0.17], [-1.0, 0.3]], metal)
          // the lion's face resting on the forehead
          + `<path d="${k.smooth(k.P([[-0.34, 0.1], [-0.42, 0.0], [-0.2, -0.1], [-0.13, -0.23], [0.13, -0.23], [0.2, -0.1], [0.42, 0.0], [0.34, 0.1], [0, 0.125]]), { closed: true })}" fill="${k.leafy}" stroke="${c.metalShade}" stroke-width="2.4"/><path d="M-17 ${y(-0.075)}Q0 ${y(-0.11)} 17 ${y(-0.075)}Q12 ${y(-0.02)} 0 ${y(-0.012)}Q-12 ${y(-0.02)} -17 ${y(-0.075)}Z" fill="${c.deep}"/><path d="M0 ${y(-0.012)}V${y(0.05)}M0 ${y(0.05)}Q-16 ${y(0.085)} -30 ${y(0.055)}M0 ${y(0.05)}Q16 ${y(0.085)} 30 ${y(0.055)}" fill="none" stroke="${c.metalShade}" stroke-width="3.4" stroke-linecap="round"/>`
          + [1, -1].map((s) => `<path d="M${s * 24} ${y(-0.1)}Q${s * 42} ${y(-0.18)} ${s * 62} ${y(-0.1)}Q${s * 42} ${y(-0.07)} ${s * 24} ${y(-0.1)}Z" fill="${c.deep}"/><path d="M${s * 20} ${y(-0.135)}Q${s * 42} ${y(-0.215)} ${s * 68} ${y(-0.135)}" fill="none" stroke="${c.metalShade}" stroke-width="5" stroke-linecap="round"/>`).join(''),
        chest: [1, -1].map((s) => `<path d="M${s * 76} 142C${s * 50} 146 ${s * 24} 158 ${s * -4} 176L${s * 6} 190C${s * 40} 182 ${s * 80} 176 ${s * 106} 162Z" fill="${metal}" stroke="${c.metalShade}" stroke-width="2.4"/>`).join('') + `<circle cx="0" cy="178" r="13" fill="${k.leafy}" stroke="${c.metalShade}" stroke-width="2.4"/>`,
      };
    },
  },
  minotaur: {
    name: 'Minotaur', called: 'the Minotaur', title: 'Beast of the labyrinth', stone: STONE.umber, bearded: true, puffs: [58, 62],
    tones: { hair: '#5a392c', hairLit: '#bd8b70', hairShade: '#301a13', eye: '#f1e2c8', metal: '#d9a441', lips: '#6b4838' }, face: { temple: 92, cheek: 92, jaw: 72, chin: 48, bottom: 130, mouthY: 109, mouthW: 38, lip: 3.6, brow: 14, eyeX: 47, eyeY: -8, eyeW: 23, eyeH: 18 },
    carve(k) {
      const { c } = k;
      const horn = (s) => { const pts = k.spine(s * 66, -98, s > 0 ? -14 : 194, 128, -s * 92, -s * 20), wide = (t) => 19 * (1 - t ** 1.7 * 0.93); return `<path d="${k.ribbon(pts, wide)}" fill="#e9dcc2" stroke="${c.deep}" stroke-width="2.6"/><path d="${k.smooth(k.beside(pts, (t) => (s > 0 ? 0.45 : -0.45) * wide(t), 0.05, 0.9))}" fill="none" stroke="#a8906c" stroke-width="7" opacity=".6" stroke-linecap="round"/><path d="${k.smooth(k.beside(pts, (t) => (s > 0 ? -0.4 : 0.4) * wide(t), 0.1, 0.85))}" fill="none" stroke="#fff" stroke-width="5" opacity=".8" stroke-linecap="round"/>${[0.12, 0.2, 0.28].map((t) => { const i = Math.round(t * 16), [a] = k.beside(pts, wide).slice(i), [b] = k.beside(pts, (q) => -wide(q)).slice(i); return `<path d="M${k.n(a[0])} ${k.n(a[1])}L${k.n(b[0])} ${k.n(b[1])}" stroke="#a8906c" stroke-width="3"/>`; }).join('')}`; };
      const ear = (s) => `<g transform="translate(${s * 88} -34) rotate(${s * 14}) scale(${s} 1)"><path d="M-8 -16C22 -34 54 -22 68 4C44 22 14 22 -8 12Z" fill="${s < 0 ? c.base : c.shade}" stroke="${c.deep}" stroke-width="2.4"/><path d="M4 -5C24 -16 42 -9 54 3C36 11 18 10 4 4Z" fill="${c.deep}" opacity=".6"/></g>`;
      return {
        back: horn(1) + horn(-1), ears: ear(1) + ear(-1),
        nose: `<g transform="translate(0 -40)"><path d="M-12 79A16 17 0 1 0 12 79" fill="none" stroke="${c.metalShade}" stroke-width="9" stroke-linecap="round"/><path d="M-12 79A16 17 0 1 0 12 79" fill="none" stroke="${c.metal}" stroke-width="5.5" stroke-linecap="round"/><path d="M-13 92A15 15 0 0 0 -4 102" fill="none" stroke="${c.metalLit}" stroke-width="3" stroke-linecap="round"/></g>`,
        shade: k.shade([[1, 0.4], [0.6, 0.18], [0, 0.26], [-0.6, 0.18], [-1, 0.4]]),
        muzzle: `<path d="M-36 6C-30 24 -58 36 -66 60C-74 92 -58 128 0 130C58 128 74 92 66 60C58 36 30 24 36 6C24 -30 -24 -30 -36 6Z" fill="url(#${k.id}skin)" /><path d="M-66 60C-74 92 -58 128 0 130C58 128 74 92 66 60" fill="none" stroke="${c.deep}" stroke-width="2.6" stroke-opacity=".6"/><path d="M-40 60C-30 44 30 44 40 60C48 80 22 88 0 88C-22 88 -48 80 -40 60Z" fill="${c.hairShade}"/><path d="M-30 58C-18 50 8 50 18 54" fill="none" stroke="${c.hairLit}" stroke-width="5" stroke-linecap="round" opacity=".7"/>`
          + [1, -1].map((s) => `<path d="M${s * 14} 70C${s * 16} 58 ${s * 34} 58 ${s * 34} 70C${s * 32} 78 ${s * 18} 80 ${s * 14} 70Z" fill="#0d0605"/>`).join('') + `<path d="M-20 -8C-16 14 -22 26 -24 38" fill="none" stroke="${c.lit}" stroke-width="7" stroke-linecap="round" opacity=".35"/>`,
        front: k.shape([[-0.86, 0.14], [-0.6, -0.05], [0, -0.1], [0.6, -0.05], [0.86, 0.14], [0.5, 0.2], [0, 0.24], [-0.5, 0.2]], k.deep) + k.pair(0.66, 0.06, 50, 52, 25, 40, 160) + k.pair(0.36, -0.02, 66, 66, 27, 24, 180) + k.pair(0.1, -0.04, 82, 82, 27, 10, 170) + k.snail(0, -0.04, 20),
      };
    },
  },
};
