// Draws the 3D piece images from the models in pieces.js.
// The app itself doesn't need this; run it only to change how the pieces look:
//
//   cd some/empty/folder && npm i three@0.170 three-mesh-bvh@0.7.8 three-bvh-csg@0.0.16 playwright
//   node <repo>/scripts/pieces3d/render.mjs "$PWD/node_modules"
//
// "standing" in themes/themes.json tells the app how to place the images: baseY is
// the one below, size is the image width in squares (a bit under the model's 1.6,
// so pieces hide less of the square behind them).
import http from 'node:http';
import { createRequire } from 'node:module';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const VIEW = { px: 1024, size: 1.6, baseY: 0.8, elevation: 42 };
const OUT_PX = 384;

const here = path.dirname(fileURLToPath(import.meta.url));
const modules = path.resolve(process.argv[2] || 'node_modules');
const out = path.resolve(process.argv[3] || path.join(here, '../../themes/pieces'));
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
  window.finishes = Object.keys(FINISHES);
  window.shoot = ([finish, code]) => {
    let src = draw(finish, code), w = src.width;
    // Halve in steps, which keeps edges smoother than one big jump.
    while (w > ${OUT_PX}) {
      const n = Math.max(${OUT_PX}, w / 2);
      const c = Object.assign(document.createElement('canvas'), { width: n, height: n });
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(src, 0, 0, n, n);
      src = c; w = n;
    }
    return src.toDataURL('image/webp', 0.92);
  };
</script>`;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x').pathname;
  try {
    const file = url.startsWith('/m/') ? path.join(modules, url.slice(3)) : url === '/pieces.js' ? path.join(here, 'pieces.js') : null;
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
for (const finish of await tab.evaluate(() => window.finishes)) {
  await mkdir(path.join(out, finish), { recursive: true });
  for (const color of 'wb') for (const type of 'KQRBNP') {
    const data = await tab.evaluate((c) => window.shoot(c), [finish, color + type]);
    await writeFile(path.join(out, finish, `${color}${type}.webp`), Buffer.from(data.split(',')[1], 'base64'));
  }
}
await browser.close();
server.close();
console.log(`Wrote the images to ${out}`);
