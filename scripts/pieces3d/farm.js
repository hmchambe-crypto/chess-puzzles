// Models for the farm piece set, themes/pieces/farm3d/: a farmer with his pitchfork (king),
// his wife (queen), cows (rooks), sheep (bishops), horses (knights) and chickens (pawns).
// Each model is a list of parts, { geo, c }, where c names a color in the side's palette.
// Both sides share the shapes. The light side is pale all over and the dark side dark,
// so they differ in brightness and not only in color.
// Units: 1 = the side of one board square. Animals look to the left, people at the viewer.
import * as THREE from 'three';

const { PI, sin, cos, sqrt } = Math;

// ---------- Shapes ----------

const ell = (rx, ry, rz, x, y, z) => new THREE.SphereGeometry(1, 32, 22).scale(rx, ry, rz).translate(x, y, z);
const ball = (r, x, y, z) => ell(r, r, r, x, y, z);

/** A rod from a to b. With one radius its ends are round. With two it tapers from r to r2. */
function rod(r, a, b, r2 = r) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const len = A.distanceTo(B);
  const g = r2 === r ? new THREE.CapsuleGeometry(r, len, 8, 20) : new THREE.CylinderGeometry(r2, r, len, 20);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()));
  const mid = A.add(B).multiplyScalar(0.5);
  return g.translate(mid.x, mid.y, mid.z);
}

/** A cone with its foot at a and its tip at b. */
const spike = (r, a, b) => rod(r, a, b, 0.001);

/** A ring lying flat around the y axis, or standing up facing the viewer. */
const ring = (r, tube, x, y, z, flat = true) => {
  const g = new THREE.TorusGeometry(r, tube, 10, 28);
  if (flat) g.rotateX(PI / 2);
  return g.translate(x, y, z);
};

/** The low stand every piece is on. It can be longer than it is wide. */
function stand(r, long = 1) {
  const pts = [[0.0001, 0], [r, 0], [r, 0.035], [r - 0.02, 0.06], [0.0001, 0.06]].map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(pts, 48).scale(long, 1, 1);
}

/** Points spread evenly over a ball: for wool. */
function spread(n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n, r = sqrt(1 - y * y), a = i * PI * (3 - sqrt(5));
    out.push([cos(a) * r, y, sin(a) * r]);
  }
  return out;
}

const part = (c, ...geos) => geos.map((geo) => ({ geo, c }));
const both = (fn) => [fn(1), fn(-1)];

/** Turns and scales a finished model. */
function pose(parts, { turn = 0, scale = 1 }) {
  for (const p of parts) {
    if (p.c === 'stand') continue;
    p.geo.scale(scale, scale, scale).translate(0, 0.06 * (1 - scale), 0).rotateY(turn);
  }
  return parts;
}

// ---------- The animals ----------

function chicken() {
  return pose([
    ...part('stand', stand(0.24)),
    ...part('coat', ell(0.17, 0.145, 0.13, 0.02, 0.3, 0), ell(0.12, 0.125, 0.115, -0.07, 0.3, 0),
      rod(0.07, [-0.1, 0.36, 0], [-0.155, 0.47, 0]), ell(0.076, 0.076, 0.07, -0.165, 0.5, 0)),
    ...part('wing', ...both((s) => ell(0.11, 0.085, 0.03, 0.04, 0.315, s * 0.122).rotateZ(-0.12))),
    ...part('tail', ...[-0.045, 0, 0.045].map((z) => ell(0.045, 0.12, 0.028, 0, 0, 0).rotateZ(-0.75).translate(0.2, 0.43, z))),
    ...part('red', ...[[-0.2, 0.58], [-0.165, 0.6], [-0.13, 0.585]].map(([x, y]) => ell(0.028, 0.03, 0.016, x, y, 0)),
      ell(0.017, 0.032, 0.017, -0.222, 0.44, 0)),
    ...part('beak', spike(0.03, [-0.225, 0.495, 0], [-0.3, 0.485, 0])),
    ...part('eye', ...both((s) => ball(0.013, -0.195, 0.52, s * 0.058))),
    ...part('beak', ...both((s) => rod(0.014, [-0.01, 0.06, s * 0.055], [-0.01, 0.19, s * 0.055])),
      ...both((s) => ell(0.045, 0.012, 0.03, -0.035, 0.07, s * 0.055))),
  ], { turn: 0.5, scale: 1.4 });
}

function sheep() {
  const wool = spread(46).map(([x, y, z], i) => ball(0.07 + 0.012 * ((i * 7) % 3), 0.03 + x * 0.21, 0.45 + y * 0.14, z * 0.15));
  return pose([
    ...part('stand', stand(0.29, 1.12)),
    ...part('wool', ell(0.24, 0.18, 0.18, 0.03, 0.45, 0), ...wool, ell(0.08, 0.05, 0.08, -0.27, 0.635, 0), ball(0.05, 0.3, 0.47, 0)),
    ...part('face', ell(0.08, 0.1, 0.075, 0, 0, 0).rotateZ(0.35).translate(-0.3, 0.54, 0),
      ...both((s) => ell(0.05, 0.02, 0.03, 0, 0, 0).rotateX(s * 0.5).translate(-0.27, 0.585, s * 0.1)),
      ...[-0.13, 0.17].flatMap((x) => both((s) => rod(0.034, [x, 0.07, s * 0.085], [x, 0.32, s * 0.085])))),
    ...part('eye', ...both((s) => ball(0.014, -0.345, 0.57, s * 0.052)), ell(0.02, 0.014, 0.03, -0.365, 0.475, 0)),
  ], { turn: 0.5, scale: 1.2 });
}

function cow() {
  const spots = [[0.05, 0.6, 0.15, 0.13, 0.1], [0.24, 0.5, 0.14, 0.1, 0.09], [-0.1, 0.5, -0.16, 0.11, 0.1], [0.14, 0.62, -0.14, 0.12, 0.09], [-0.12, 0.63, 0.13, 0.08, 0.07]];
  return pose([
    ...part('stand', stand(0.27, 1.3)),
    ...part('coat', rod(0.195, [-0.13, 0.53, 0], [0.19, 0.53, 0]), rod(0.12, [-0.25, 0.57, 0], [-0.36, 0.65, 0]),
      ell(0.11, 0.12, 0.105, -0.42, 0.69, 0),
      ...both((s) => ell(0.06, 0.024, 0.035, 0, 0, 0).rotateX(s * 0.4).translate(-0.39, 0.74, s * 0.145)),
      ...[-0.2, 0.22].flatMap((x) => both((s) => rod(0.05, [x, 0.1, s * 0.1], [x, 0.42, s * 0.1]))),
      rod(0.015, [0.38, 0.6, 0], [0.43, 0.32, 0])),
    ...part('patch', ...spots.map(([x, y, z, rx, ry]) => ell(rx, ry, 0.07, x, y, z)), ell(0.13, 0.05, 0.11, 0.02, 0.69, 0), ell(0.03, 0.05, 0.03, 0.43, 0.28, 0)),
    ...part('pink', ell(0.085, 0.07, 0.09, -0.49, 0.615, 0), ell(0.07, 0.05, 0.06, 0.13, 0.335, 0)),
    ...part('horn', ...both((s) => spike(0.026, [-0.41, 0.78, s * 0.07], [-0.43, 0.88, s * 0.13]))),
    ...part('eye', ...both((s) => ball(0.016, -0.485, 0.725, s * 0.082)), ...both((s) => ball(0.012, -0.565, 0.63, s * 0.035)),
      ...[-0.2, 0.22].flatMap((x) => both((s) => rod(0.053, [x, 0.07, s * 0.1], [x, 0.09, s * 0.1])))),
  ], { turn: 0.5, scale: 1.02 });
}

function horse() {
  const mane = Array.from({ length: 9 }, (_, i) => {
    const k = i / 8;
    return ell(0.045, 0.06, 0.028, -0.255 + 0.15 * k + 0.02 * sin(k * PI), 1.1 - 0.3 * k, 0);
  });
  return pose([
    ...part('stand', stand(0.26, 1.3)),
    ...part('coat', rod(0.16, [-0.13, 0.68, 0], [0.19, 0.68, 0]), ell(0.17, 0.19, 0.155, -0.17, 0.7, 0), ell(0.18, 0.18, 0.165, 0.2, 0.7, 0),
      rod(0.13, [-0.19, 0.74, 0], [-0.33, 1.02, 0], 0.085), ell(0.09, 0.1, 0.075, -0.34, 1.03, 0),
      rod(0.075, [-0.34, 1.04, 0], [-0.5, 0.91, 0], 0.052), ball(0.055, -0.51, 0.9, 0),
      ...both((s) => spike(0.03, [-0.31, 1.1, s * 0.045], [-0.3, 1.2, s * 0.055])),
      ...[-0.2, 0.22].flatMap((x) => both((s) => rod(0.043, [x, 0.1, s * 0.09], [x, 0.58, s * 0.09])))),
    ...part('mane', ...mane, ell(0.04, 0.05, 0.03, -0.375, 1.105, 0), rod(0.045, [0.37, 0.74, 0], [0.46, 0.38, 0], 0.022)),
    ...part('eye', ...both((s) => ball(0.016, -0.395, 1.035, s * 0.068)), ...both((s) => ball(0.011, -0.545, 0.905, s * 0.028)),
      ...[-0.2, 0.22].flatMap((x) => both((s) => rod(0.048, [x, 0.07, s * 0.09], [x, 0.1, s * 0.09])))),
  ], { turn: 0.5, scale: 0.98 });
}

// ---------- The farmer and his wife ----------

const face = (y, z) => [
  ...part('skin', ell(0.018, 0.03, 0.025, 0, y - 0.02, z + 0.005)),
  ...part('eye', ...both((s) => ball(0.012, s * 0.037, y + 0.018, z - 0.012)), ell(0.03, 0.005, 0.01, 0, y - 0.07, z - 0.012)),
];

function farmer() {
  const fork = 0.21, grip = 0.17;
  return pose([
    ...part('stand', stand(0.28)),
    ...part('boot', ...both((s) => ell(0.065, 0.04, 0.09, s * 0.08, 0.09, 0.02))),
    ...part('overalls', ...both((s) => rod(0.066, [s * 0.08, 0.12, 0], [s * 0.075, 0.62, 0])), ell(0.15, 0.1, 0.11, 0, 0.62, 0),
      new THREE.BoxGeometry(0.19, 0.24, 0.04).translate(0, 0.84, 0.105),
      ...both((s) => rod(0.017, [s * 0.075, 0.94, 0.115], [s * 0.085, 1.05, 0.03]))),
    ...part('shirt', ell(0.16, 0.27, 0.115, 0, 0.83, 0), ring(0.055, 0.016, 0, 1.085, 0.005)),
    ...part('jacket', ell(0.17, 0.27, 0.1, 0, 0.83, -0.035), ...both((s) => ell(0.07, 0.26, 0.12, s * 0.135, 0.83, 0)),
      rod(0.05, [-0.2, 1.0, 0], [-0.235, 0.66, 0.03]),
      rod(0.05, [0.2, 1.0, 0], [0.26, 0.8, 0.03]), rod(0.046, [0.26, 0.8, 0.03], [fork + 0.01, 0.9, grip - 0.02])),
    ...part('skin', ball(0.045, -0.24, 0.61, 0.035), ball(0.047, fork, 0.91, grip), rod(0.05, [0, 1.05, 0], [0, 1.13, 0]),
      ell(0.095, 0.125, 0.105, 0, 1.23, 0), ...both((s) => ell(0.015, 0.03, 0.02, s * 0.096, 1.22, 0))),
    ...face(1.23, 0.105),
    ...part('hair', ell(0.1, 0.06, 0.09, 0, 1.225, -0.035)),
    ...part('eye', ...both((s) => ring(0.03, 0.006, s * 0.038, 1.248, 0.098, false)), rod(0.005, [-0.01, 1.25, 0.1], [0.01, 1.25, 0.1])),
    ...part('wood', rod(0.016, [fork, 0.07, grip], [fork, 1.28, grip])),
    ...part('steel', rod(0.013, [fork - 0.075, 1.28, grip], [fork + 0.075, 1.28, grip]),
      ...[-0.075, 0, 0.075].map((x) => spike(0.013, [fork + x, 1.28, grip], [fork + x, 1.54, grip]))),
  ], { scale: 1.06 });
}

function wife() {
  const skirt = [[0.0001, 0.06], [0.24, 0.06], [0.225, 0.22], [0.15, 0.6], [0.13, 0.74], [0.0001, 0.76]].map(([x, y]) => new THREE.Vector2(x, y));
  return pose([
    ...part('stand', stand(0.28)),
    ...part('dress', new THREE.LatheGeometry(skirt, 48), ell(0.145, 0.22, 0.105, 0, 0.87, 0),
      ...both((s) => rod(0.045, [s * 0.165, 1.0, 0], [s * 0.2, 0.7, 0.05]))),
    ...part('apron', ell(0.14, 0.3, 0.05, 0, 0, 0).rotateX(-0.2).translate(0, 0.43, 0.15), ell(0.09, 0.13, 0.04, 0, 0.87, 0.08),
      ...both((s) => rod(0.014, [s * 0.06, 0.96, 0.1], [s * 0.08, 1.05, 0.02]))),
    ...part('shirt', ring(0.058, 0.02, 0, 1.065, 0.005)),
    ...part('red', ell(0.022, 0.028, 0.014, 0, 1.045, 0.075)),
    ...part('skin', ...both((s) => ball(0.042, s * 0.2, 0.66, 0.055)), rod(0.045, [0, 1.05, 0], [0, 1.12, 0]), ell(0.09, 0.115, 0.098, 0, 1.2, 0)),
    ...face(1.2, 0.098),
    ...part('hair', ell(0.097, 0.1, 0.1, 0, 1.24, -0.028), ball(0.048, 0, 1.25, -0.125)),
  ], { scale: 1.06 });
}

export const FARM = { K: farmer, Q: wife, R: cow, B: sheep, N: horse, P: chicken };

// ---------- Colors ----------

const SHARED = { red: 0xc7392b, beak: 0xe2a233, eye: 0x17130f, skin: 0xd9a585, pink: 0xd99a96, steel: 0x9aa3ab };

export const FARM_COLORS = {
  w: {
    ...SHARED, stand: 0xe9dfc2,
    coat: 0xf1ece0, wing: 0xddd5c4, tail: 0xe3dccb,                       // white hen
    wool: 0xf3efe6, face: 0xcbb394,                                       // white sheep
    patch: 0xd7b98e, horn: 0xf5efdc,                                      // pale cow with tan patches
    mane: 0xf6f0de,                                                       // palomino horse
    boot: 0x8a6a4a, overalls: 0x9db9d6, shirt: 0xf4f1ea, jacket: 0xd9c9a6, hair: 0xd9d6cf, wood: 0xc9a56c,
    dress: 0xe9dcc0, apron: 0xbcd0de,
  },
  b: {
    ...SHARED, stand: 0x2b2622, skin: 0xc79676, pink: 0x8f6460, steel: 0x6d757d,
    coat: 0x26252b, wing: 0x1b1a20, tail: 0x1d1c22,                       // black hen
    wool: 0x2a2a30, face: 0x17161a,                                       // black sheep
    patch: 0x15141a, horn: 0x8c8574,                                      // black cow
    mane: 0x121116,                                                       // dark horse
    boot: 0x15110e, overalls: 0x27344d, shirt: 0x6a6f7a, jacket: 0x1c1a1f, hair: 0x2a2320, wood: 0x5a4028,
    dress: 0x2b2029, apron: 0x4a3340,
  },
};
// The palomino's coat and the dark horse's are their own colors.
const COATS = { w: { N: 0xe4c88f }, b: { N: 0x2e1f19 } };

/** The parts of a piece like "wN", each with its color. */
export function farmParts(code) {
  const colors = FARM_COLORS[code[0]];
  return FARM[code[1]]().map(({ geo, c }) => ({ geo, color: (c === 'coat' && COATS[code[0]][code[1]]) || colors[c] }));
}
