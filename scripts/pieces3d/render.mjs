// Draws the 3D piece images from the models in pieces.js.
// The app itself doesn't need this; run it only to change how the pieces look:
//
//   cd some/empty/folder && npm i three@0.170 three-mesh-bvh@0.7.8 three-bvh-csg@0.0.16 playwright
//   node <repo>/scripts/pieces3d/render.mjs "$PWD/node_modules" [folder for the images] [one finish]
//
// "standing" in themes/themes.json tells the app how to place the images: baseY is
// the one below, size is the image width in squares (a bit under the model's 1.6,
// so pieces hide less of the square behind them).
import http from 'node:http';
import { createRequire } from 'node:module';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TURNS } from '../../js/themes.js';

const VIEW = { px: 1024, size: 1.6, baseY: 0.8, elevation: 42 };
const OUT_PX = 384;
const TURN_PX = 320;  // each view in the pictures from every side

const here = path.dirname(fileURLToPath(import.meta.url));
const modules = path.resolve(process.argv[2] || 'node_modules');
const out = path.resolve(process.argv[3] || path.join(here, '../../themes/pieces'));
const only = process.argv[4];  // one finish, like farm3d, to leave the others as they are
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
  import { makeRenderer, FINISHES } from '/pieces.js';
  const draw = makeRenderer(${JSON.stringify(VIEW)});
  // For each finish: its own views from every side, if it has them, or false for ones with no such pictures (the ships).
  window.finishes = Object.fromEntries(Object.entries(FINISHES).map(([id, f]) => [id, f.build ? false : f.turns || null]));
  const view = (finish, code, turn, px) => {
    let src = draw(finish, code, turn), w = src.width;
    // Halve in steps, which keeps edges smoother than one big jump.
    while (w > px) {
      const n = Math.max(px, w / 2);
      const c = Object.assign(document.createElement('canvas'), { width: n, height: n });
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(src, 0, 0, n, n);
      src = c; w = n;
    }
    return src;
  };
  window.shoot = ([finish, code]) => view(finish, code, 0, ${OUT_PX}).toDataURL('image/webp', 0.92);
  window.shootTurns = ([finish, code, { frames, step, cols }]) => {
    const px = ${TURN_PX};
    const c = Object.assign(document.createElement('canvas'), { width: px * cols, height: px * Math.ceil(frames / cols) });
    const g = c.getContext('2d');
    for (let i = 0; i < frames; i++) g.drawImage(view(finish, code, i * step, px), (i % cols) * px, Math.floor(i / cols) * px);
    return c.toDataURL('image/webp', 0.86);
  };
</script>`;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x').pathname;
  try {
    const file = url.startsWith('/m/') ? path.join(modules, url.slice(3)) : /^\/(pieces|farm)\.js$/.test(url) ? path.join(here, url.slice(1)) : null;
    res.setHeader('content-type', file ? 'text/javascript' : 'text/html');
    res.end(file ? await readFile(file) : page);
  } catch {
    res.statusCode = 404;
    res.end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const tab = await browser.newPage();
tab.on('pageerror', (e) => console.error(e));
tab.on('console', (m) => m.type() === 'error' && console.error(m.text()));
await tab.goto(`http://127.0.0.1:${server.address().port}/`);
await tab.waitForFunction(() => window.shoot);
for (const [finish, own] of Object.entries(await tab.evaluate(() => window.finishes))) {
  if (only && finish !== only) continue;
  await mkdir(path.join(out, finish, own === false ? '' : 'turns'), { recursive: true });
  for (const color of 'wb') for (const type of 'KQRBNP') {
    const data = await tab.evaluate((c) => window.shoot(c), [finish, color + type]);
    await writeFile(path.join(out, finish, `${color}${type}.webp`), Buffer.from(data.split(',')[1], 'base64'));
    const views = own === false ? null : own || TURNS[type];
    if (!views) continue;
    const turns = await tab.evaluate((c) => window.shootTurns(c), [finish, color + type, views]);
    await writeFile(path.join(out, finish, 'turns', `${color}${type}.webp`), Buffer.from(turns.split(',')[1], 'base64'));
  }
}
await browser.close();
server.close();
console.log(`Wrote the images to ${out}`);
