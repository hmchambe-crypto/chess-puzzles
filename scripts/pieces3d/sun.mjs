// Draws the pictures js/sunboard.js needs, from the same piece models as render.mjs:
//   themes/pieces/<id>/sun/<code>.webp  the piece without direct light, from every side
//   themes/sun/facing-<type>.webp       which way its surface faces (red, green) and how high it is (blue)
//   themes/sun/outline-<type>.webp      its outline as the sun sees it, which gets laid on the board as a shadow
//   themes/pieces/<id>/sun/facing-<type>.webp, outline-<type>.webp  the same, for a set with shapes of its own
// Run it like render.mjs: node <repo>/scripts/pieces3d/sun.mjs "$PWD/node_modules" [one finish]
import http from 'node:http';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TURNS } from '../../js/themes.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const modules = path.resolve(process.argv[2] || 'node_modules');
const out = path.join(here, '../../themes');
let chromium;
try {
  ({ chromium } = createRequire(path.join(modules, 'x.js'))('playwright'));
} catch {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
}
const page = `<!doctype html><script type="importmap">{"imports":{
"three":"/m/three/build/three.module.js","three/addons/":"/m/three/examples/jsm/",
"three-mesh-bvh":"/m/three-mesh-bvh/src/index.js","three-bvh-csg":"/m/three-bvh-csg/src/index.js"}}</script>
<script type="module">
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { FINISHES, meshes } from '/pieces.js';
const PX = 640, r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
r.setSize(PX, PX); r.setClearColor(0, 0);
const env = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
const e = 42 * Math.PI / 180, S = 1.6, B = 0.8, H = 1.7;
const cam = new THREE.OrthographicCamera(-S / 2, S / 2, S * B, -S * (1 - B), .1, 20);
cam.position.set(0, 8 * Math.sin(e), 8 * Math.cos(e)); cam.lookAt(0, 0, 0);
const side = new THREE.OrthographicCamera(-H / 2, H / 2, H, 0, .1, 20);
side.position.set(0, 0, 8);
const normals = new THREE.ShaderMaterial({ side: THREE.DoubleSide,
  vertexShader: 'varying vec3 n; varying float h; void main(){ n = normalMatrix * normal; h = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: 'varying vec3 n; varying float h; void main(){ vec3 m = normalize(n); if (m.z < 0.) m = -m; gl_FragColor = vec4(m.xy * .5 + .5, h / 1.7, 1.); }' });
const black = new THREE.MeshBasicMaterial({ color: 0x050914, side: THREE.DoubleSide });
// finish and code say which piece. mat(color) gives the material for a part, and m the finish's light.
const draw = (finish, code, mat, turn, camera, m) => {
  const scene = new THREE.Scene();
  if (m) {
    scene.environment = env; scene.environmentIntensity = m.env * 1.15;
    const rim = new THREE.DirectionalLight(0xcfe0ff, m.rim * .45); rim.position.set(3, 2.2, -2.6); scene.add(rim);
  }
  r.toneMapping = m ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
  for (const o of meshes(finish, code, mat)) { o.rotation.y = -turn * Math.PI / 180; scene.add(o); }
  r.render(scene, camera);
  return r.domElement;
};
const canvas = (w, h) => { const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; return [c, g]; };
const sheet = (px, { frames: n, step, cols }, one) => {
  const [c, g] = canvas(px * cols, px * Math.ceil(n / cols));
  for (let i = 0; i < n; i++) g.drawImage(one(i * step), (i % cols) * px, Math.floor(i / cols) * px, px, px);
  return c.toDataURL('image/webp', .9);
};
window.base = (finish, code, t) => {
  const m = FINISHES[finish][code[0]], { roughness, clearcoat, clearcoatRoughness } = m, mats = {};
  const mat = (color) => (mats[color] ||= new THREE.MeshPhysicalMaterial({ color, roughness, clearcoat, clearcoatRoughness, side: THREE.DoubleSide }));
  return sheet(320, t, (a) => draw(finish, code, mat, a, cam, m));
};
window.normal = (finish, type, t) => sheet(320, t, (a) => draw(finish, 'w' + type, () => normals, a, cam));
// Shadows start sharp at the foot and get softer toward the top of the piece.
window.outline = (finish, type, t) => sheet(128, t, (a) => {
  const src = draw(finish, 'w' + type, () => black, a, side), [c, g] = canvas(256, 256), N = 16;
  for (let i = 0; i < N; i++) {
    const y = 256 - (i + 1) * 16;
    g.save(); g.beginPath(); g.rect(0, y, 256, 16); g.clip();
    g.filter = 'blur(' + (1 + i * .42) + 'px)'; g.drawImage(src, 0, 0, 256, 256); g.restore();
  }
  return c;
});
// The ships (finishes with "build") get no light from the sun.
window.finishes = Object.fromEntries(Object.entries(FINISHES).filter(([, f]) => !f.build).map(([id, f]) => [id, { turns: f.turns || null, shapes: Boolean(f.shapes) }]));
</script>`;
const server = http.createServer(async (q, s) => {
  const u = new URL(q.url, 'http://x').pathname;
  const f = u.startsWith('/m/') ? path.join(modules, u.slice(3)) : /^\/(pieces|farm)\.js$/.test(u) ? path.join(here, u.slice(1)) : null;
  try { s.setHeader('content-type', f ? 'text/javascript' : 'text/html'); s.end(f ? await readFile(f) : page); } catch { s.statusCode = 404; s.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const tab = await browser.newPage();
tab.on('pageerror', (e) => console.error(e));
await tab.goto(`http://127.0.0.1:${server.address().port}/`);
await tab.waitForFunction(() => window.finishes);
const save = async (name, fn, ...a) => writeFile(path.join(out, name + '.webp'), Buffer.from((await tab.evaluate(([f, a]) => window[f](...a), [fn, a])).split(',')[1], 'base64'));
const ONE = { frames: 1, step: 0, cols: 1 };
// The turned pieces share their shapes, so one set of facing and outline pictures does for all their finishes.
// A finish with shapes of its own gets them in its own folder.
const only = process.argv[3];  // one finish, like farm3d, to leave the others as they are
const finishes = await tab.evaluate(() => window.finishes);
const shared = Object.keys(finishes).find((id) => !finishes[id].shapes);
if (!only) {
  await mkdir(path.join(out, 'sun'), { recursive: true });
  for (const t of 'KQRBNP') {
    await save(`sun/facing-${t}`, 'normal', shared, t, TURNS[t] || ONE);
    await save(`sun/outline-${t}`, 'outline', shared, t, 'KN'.includes(t) ? TURNS[t] : ONE);
  }
}
for (const [finish, { turns, shapes }] of Object.entries(finishes)) {
  if (only && finish !== only) continue;
  await mkdir(path.join(out, 'pieces', finish, 'sun'), { recursive: true });
  for (const t of 'KQRBNP') {
    const views = turns || TURNS[t] || ONE;
    for (const c of 'wb') await save(`pieces/${finish}/sun/${c}${t}`, 'base', finish, c + t, views);
    if (!shapes) continue;
    await save(`pieces/${finish}/sun/facing-${t}`, 'normal', finish, t, views);
    await save(`pieces/${finish}/sun/outline-${t}`, 'outline', finish, t, views);
  }
}
await browser.close();
server.close();
console.log(`Wrote the images to ${out}`);
