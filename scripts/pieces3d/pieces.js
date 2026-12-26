// Models of the twelve chess pieces, used by render.mjs to draw the images in
// themes/pieces/staunton3d/ and night3d/. Units: 1 = the side of one board square.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg';
import { farmParts } from './farm.js';

const { PI, sin, cos, hypot, max, min, exp, abs } = Math;

// ---------- Turned (lathe) parts ----------

// Outline from the axis at the bottom, up the outside. Each step is a line
// [r, y] or a curve [cr, cy, r, y] with one control point.
function turned(steps) {
  const path = new THREE.Path();
  path.moveTo(0.0001, 0);
  for (const s of steps) s.length === 2 ? path.lineTo(...s) : path.quadraticCurveTo(...s);
  const pts = [];
  for (const c of path.curves) {
    const n = c.isLineCurve ? 6 : 14;
    for (let i = pts.length ? 1 : 0; i <= n; i++) pts.push(c.getPoint(i / n));
  }
  return new THREE.LatheGeometry(pts, 96);
}

// The wide foot every piece stands on, for a foot of radius r. Ends at [0.66r, y].
const foot = (r) => [
  [r * 0.96, 0], [r, 0, r, 0.03], [r, 0.075], [r, 0.105, r * 0.92, 0.115],
  [r * 0.86, 0.12], [r * 0.93, 0.155, r * 0.82, 0.19], [r * 0.74, 0.2], [r * 0.7, 0.2, r * 0.66, 0.23],
];
// A thin ring around the stem at height y.
const ring = (r, y, h = 0.05) => [[r * 0.8, y], [r, y, r, y + h / 2], [r, y + h, r * 0.8, y + h]];

const ball = (r, y) => new THREE.SphereGeometry(r, 48, 32).translate(0, y, 0);

function subtract(geo, cutters) {
  const ev = new Evaluator();
  ev.attributes = ['position', 'normal'];
  let a = new Brush(geo);
  a.updateMatrixWorld();
  for (const c of cutters) {
    const b = new Brush(c);
    b.updateMatrixWorld();
    a = ev.evaluate(a, b, SUBTRACTION);
  }
  return a.geometry;
}

function pawn() {
  return [
    turned([...foot(0.29), [0.1, 0.33, 0.1, 0.52], ...ring(0.19, 0.53, 0.055), [0.08, 0.6], [0.0001, 0.62]]),
    ball(0.165, 0.735),
  ];
}

function rook() {
  const body = turned([
    ...foot(0.32), [0.175, 0.36, 0.17, 0.62], [0.175, 0.66], ...ring(0.24, 0.66, 0.045),
    [0.2, 0.72], [0.25, 0.74, 0.255, 0.78], [0.255, 0.96], [0.25, 0.97], [0.175, 0.97], [0.17, 0.965], [0.17, 0.84], [0.0001, 0.84],
  ]);
  const cuts = [0, 1, 2].map((i) => new THREE.BoxGeometry(0.8, 0.2, 0.085).translate(0, 0.98, 0).rotateY((i * PI) / 3 + PI / 6));
  return [subtract(body, cuts)];
}

function bishop() {
  const body = turned([
    ...foot(0.315), [0.1, 0.36, 0.095, 0.68], ...ring(0.2, 0.69, 0.05), ...ring(0.145, 0.745, 0.04), [0.1, 0.79],
    [0.19, 0.84, 0.175, 0.95], [0.15, 1.08, 0.03, 1.17], [0.0001, 1.175],
  ]);
  const slit = new THREE.BoxGeometry(0.035, 0.24, 0.6).rotateZ(-0.6).translate(0.105, 1.07, 0);
  return [subtract(body, [slit]), ball(0.048, 1.2)];
}

function queen() {
  const body = turned([
    ...foot(0.345), [0.11, 0.42, 0.105, 0.86], ...ring(0.225, 0.87, 0.05), ...ring(0.165, 0.925, 0.04), [0.115, 0.97],
    [0.125, 1.1, 0.235, 1.25], [0.235, 1.265], [0.205, 1.265], [0.15, 1.2], [0.1, 1.27, 0.0001, 1.29],
  ]);
  const n = 9;
  const cuts = Array.from({ length: n }, (_, i) =>
    new THREE.CylinderGeometry(0.043, 0.043, 0.3, 24).rotateX(PI / 2).translate(0, 1.275, 0.2).rotateY((i * 2 * PI) / n));
  return [subtract(body, cuts), ball(0.06, 1.325)];
}

function king() {
  const body = turned([
    ...foot(0.355), [0.12, 0.44, 0.115, 0.92], ...ring(0.24, 0.93, 0.055), ...ring(0.18, 0.99, 0.045), [0.13, 1.04],
    [0.14, 1.16, 0.215, 1.29], [0.22, 1.315, 0.19, 1.325], [0.1, 1.375, 0.05, 1.385], [0.0001, 1.39],
  ]);
  // A cross with arms that widen toward the ends.
  const s = new THREE.Shape();
  const a = 0.026, b = 0.052, L = 0.12;
  const p = [[a, a], [L, b], [L, -b], [a, -a], [b, -L], [-b, -L], [-a, -a], [-L, -b], [-L, b], [-a, a], [-b, L], [b, L]];
  p.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  const cross = new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 4 })
    .translate(0, 1.51, -0.025);
  return [body, cross];
}

// ---------- Knight: a horse head sculpted from its outline ----------

// Outline facing left, clockwise from the front of the neck.
const HORSE = [
  [-0.2, 0.2], [-0.19, 0.3], [-0.13, 0.4], [-0.07, 0.5], [-0.05, 0.58], [-0.09, 0.62], [-0.16, 0.62], [-0.22, 0.585],
  [-0.275, 0.565], [-0.325, 0.59], [-0.345, 0.645], [-0.325, 0.7], [-0.27, 0.77], [-0.225, 0.86], [-0.175, 0.95],
  [-0.12, 1.005], [-0.105, 1.06], [-0.075, 1.12], [-0.035, 1.06], [0.0, 1.03], [0.09, 0.985], [0.17, 0.89], [0.215, 0.76], [0.23, 0.6],
  [0.225, 0.42], [0.215, 0.3], [0.21, 0.2],
];

function knight() {
  const curve = new THREE.CatmullRomCurve3(HORSE.map(([x, y]) => new THREE.Vector3(x, y, 0)), true, 'centripetal');
  const poly = curve.getPoints(260).map((p) => [p.x, p.y]);
  // Signed distance to the outline, positive inside.
  const dist = (x, y) => {
    let d = 1e9, inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [ax, ay] = poly[j], [bx, by] = poly[i];
      const t = max(0, min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)));
      d = min(d, hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)));
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    }
    return inside ? d : -d;
  };
  const blob = (x, y, cx, cy, rx, ry = rx) => exp(-(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2));
  const segDist = (x, y, ax, ay, bx, by) => {
    const t = max(0, min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
    return hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay));
  };
  // Half thickness of the head at (x, y): wide at the neck, slim at the muzzle and ears, with carved details.
  const thick = (x, y, d) => {
    let t = 0.13 + 0.07 * max(0, min(1, (0.62 - y) / 0.4)) - 0.03 * max(0, min(1, (-0.12 - x) / 0.2)) - 0.05 * max(0, min(1, (y - 0.96) / 0.14));
    t += 0.03 * blob(x, y, -0.05, 0.74, 0.1);                                    // cheek
    t += 0.022 * blob(x, y, -0.13, 0.885, 0.05, 0.03);                            // brow
    t -= 0.035 * blob(x, y, -0.135, 0.845, 0.03, 0.018);                          // eye socket
    t += 0.03 * blob(x, y, -0.137, 0.845, 0.014);                                 // eye
    t -= 0.03 * blob(x, y, -0.293, 0.668, 0.018, 0.014);                          // nostril
    t -= 0.028 * exp(-((segDist(x, y, -0.33, 0.615, -0.21, 0.648) / 0.009) ** 2)); // mouth
    // Mane: wavy grooves along the back of the neck.
    const mane = max(0, min(1, (0.115 - d) / 0.03)) * (x > -0.02 && y > 0.3 ? min(1, (y - 0.3) / 0.08) * min(1, (x + 0.02) / 0.05) : 0);
    t += mane * (0.012 + 0.016 * sin((y * 0.95 + (0.12 - d) * 1.1 - x * 0.35) * 62));
    return max(0.03, t);
  };
  // Implicit surface G = 0, turned into a mesh with surface nets.
  const h = 0.0085, x0 = -0.4, y0 = 0.16, z0 = -0.255;
  const nx = 82, ny = 118, nz = 61;
  const D = new Float32Array(nx * ny), T = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const d = dist(x0 + i * h, y0 + j * h);
    D[j * nx + i] = d;
    T[j * nx + i] = thick(x0 + i * h, y0 + j * h, d);
  }
  const R = 0.115;
  const G = (i, j, k) => {
    const d = D[j * nx + i], z = (z0 + k * h) / T[j * nx + i];
    const q = max(0, R - d) / R;
    return 1 - q * q - z * z;
  };
  const val = new Float32Array(nx * ny * nz);
  const at = (i, j, k) => (k * ny + j) * nx + i;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) val[at(i, j, k)] = G(i, j, k);
  const idx = new Int32Array(nx * ny * nz).fill(-1);
  const pos = [], tri = [];
  const C = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => [c & 1, (c >> 1) & 1, c >> 2]);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const v = C.map(([a, b, c]) => val[at(i + a, j + b, k + c)]);
    let n = 0, sx = 0, sy = 0, sz = 0;
    for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) {
      const b = a | bit;
      if (b === a || v[a] > 0 === v[b] > 0) continue;
      const t = v[a] / (v[a] - v[b]);
      sx += C[a][0] + t * (C[b][0] - C[a][0]); sy += C[a][1] + t * (C[b][1] - C[a][1]); sz += C[a][2] + t * (C[b][2] - C[a][2]);
      n++;
    }
    if (!n) continue;
    idx[at(i, j, k)] = pos.length / 3;
    pos.push(x0 + (i + sx / n) * h, y0 + (j + sy / n) * h, z0 + (k + sz / n) * h);
  }
  const quad = (a, b, c, d, flip) => (flip ? tri.push(a, c, b, a, d, c) : tri.push(a, b, c, a, c, d));
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = val[at(i, j, k)] > 0;
    if (s !== val[at(i + 1, j, k)] > 0) quad(idx[at(i, j - 1, k - 1)], idx[at(i, j, k - 1)], idx[at(i, j, k)], idx[at(i, j - 1, k)], !s);
    if (s !== val[at(i, j + 1, k)] > 0) quad(idx[at(i - 1, j, k - 1)], idx[at(i - 1, j, k)], idx[at(i, j, k)], idx[at(i, j, k - 1)], !s);
    if (s !== val[at(i, j, k + 1)] > 0) quad(idx[at(i - 1, j - 1, k)], idx[at(i, j - 1, k)], idx[at(i, j, k)], idx[at(i - 1, j, k)], !s);
  }
  const head = new THREE.BufferGeometry();
  head.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  head.setIndex(tri);
  head.computeVertexNormals();
  head.rotateY(0.42); // turn the face a little toward the viewer
  return [turned([...foot(0.32), [0.24, 0.24], [0.23, 0.27, 0.0001, 0.27]]), head];
}

export const BUILD = { K: king, Q: queen, R: rook, B: bishop, N: knight, P: pawn };

// Finishes: one folder of images in themes/pieces/ for each.
export const FINISHES = {
  staunton3d: {  // boxwood and ebony
    w: { color: 0xe3c088, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.25, env: 0.42, key: 2.5, rim: 0.4 },
    b: { color: 0x1c1513, roughness: 0.38, clearcoat: 0.7, clearcoatRoughness: 0.22, env: 0.85, key: 3.0, rim: 2.6 },
  },
  night3d: {  // white porcelain and blue slate, for dark boards
    w: { color: 0xb9c6d6, roughness: 0.36, clearcoat: 0.6, clearcoatRoughness: 0.22, env: 0.42, key: 2.5, rim: 1.4 },
    b: { color: 0x2c354b, roughness: 0.4, clearcoat: 0.7, clearcoatRoughness: 0.25, env: 0.8, key: 2.7, rim: 4.2 },
  },
  // Painted farm figures (farm.js). `parts` gives each piece its own shapes and colors, so the set also
  // needs its own shadows (`shapes`), and views from every side of all six pieces (`turns`).
  farm3d: {
    w: { roughness: 0.62, clearcoat: 0.25, clearcoatRoughness: 0.4, env: 0.5, key: 2.3, rim: 0.9 },
    b: { roughness: 0.55, clearcoat: 0.35, clearcoatRoughness: 0.35, env: 0.95, key: 3.0, rim: 3.4 },
    parts: farmParts,
    shapes: true,
    turns: { frames: 24, step: 15, cols: 8 },
  },
};

const made = {};
/**
 * The meshes of a piece like "wN" in a finish. `material(color)` makes the material for a part:
 * the color is the finish's own, or that of the part for finishes with `parts`.
 */
export function meshes(finish, code, material) {
  const f = FINISHES[finish];
  const parts = (made[f.parts ? finish + code : code[1]] ||= f.parts ? f.parts(code) : BUILD[code[1]]().map((geo) => ({ geo })));
  return parts.map(({ geo, color }) => new THREE.Mesh(geo, material(color ?? f[code[0]].color)));
}

/**
 * Draws one piece and returns the canvas. `size` is the width of the image in
 * squares, `baseY` how far down the image the center of the foot sits, and `turn`
 * how many degrees the board is turned clockwise under the piece.
 */
export function makeRenderer({ px, size, baseY, elevation }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(px, px);
  renderer.setClearColor(0, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const env = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;

  const e = (elevation * PI) / 180;
  const cam = new THREE.OrthographicCamera(-size / 2, size / 2, size * baseY, -size * (1 - baseY), 0.1, 20);
  cam.position.set(0, 8 * sin(e), 8 * cos(e));
  cam.lookAt(0, 0, 0);

  return (finish, code, turn = 0) => {
    const m = FINISHES[finish][code[0]];
    const scene = new THREE.Scene();
    scene.environment = env;
    scene.environmentIntensity = m.env;
    const mats = {};
    for (const mesh of meshes(finish, code, (color) => (mats[color] ||= new THREE.MeshPhysicalMaterial({ ...pick(m), color, side: THREE.DoubleSide })))) {
      mesh.rotation.y = (-turn * PI) / 180;
      mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
    }
    const key = new THREE.DirectionalLight(0xfff4e2, m.key);
    key.position.set(-2.6, 4.2, 2.6);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -1.2, right: 1.2, top: 1.7, bottom: -1.2, near: 0.5, far: 12 });
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.012;
    key.shadow.radius = 5;
    const rim = new THREE.DirectionalLight(0xcfe0ff, m.rim);
    rim.position.set(3, 2.2, -2.6);
    scene.add(key, rim);
    renderer.render(scene, cam);
    return renderer.domElement;
  };
}

const pick = ({ color, roughness, clearcoat, clearcoatRoughness }) => ({ color, roughness, clearcoat, clearcoatRoughness });
