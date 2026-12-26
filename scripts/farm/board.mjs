// Draws the grass for the Floating Farm board, themes/boards/farm.webp.
// The app doesn't need this; run it only to change how the grass looks:
//
//   cd some/empty/folder && npm i playwright
//   node <repo>/scripts/farm/board.mjs "$PWD/node_modules"
import { createRequire } from 'node:module';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const modules = path.resolve(process.argv[2] || 'node_modules');
const { chromium } = createRequire(path.join(modules, 'x.js'))('playwright');

// Mown meadow and longer, darker grass. They differ in brightness, not only in color.
const LOOK = { px: 1024, light: [168, 208, 108], dark: [88, 142, 62] };

function draw({ px, light, dark }) {
  let seed = 7;
  const rnd = (a = 0, b = 1) => { seed = (seed * 16807) % 2147483647; return a + (b - a) * (seed / 2147483647); };
  const c = Object.assign(document.createElement('canvas'), { width: px, height: px });
  const g = c.getContext('2d');
  const cell = px / 8;
  const shade = ([r, gr, b], k) => `rgb(${Math.round(r * k)},${Math.round(gr * k)},${Math.round(b * k)})`;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const isDark = (x + y) % 2 === 1;  // a1, bottom left, is dark
    const base = isDark ? dark : light;
    g.save();
    g.beginPath(); g.rect(x * cell, y * cell, cell, cell); g.clip();
    g.fillStyle = shade(base, 1); g.fillRect(x * cell, y * cell, cell, cell);
    // Blades of grass: short strokes a little lighter or darker than the square.
    g.lineCap = 'round';
    for (let i = 0; i < 520; i++) {
      const bx = x * cell + rnd(0, cell), by = y * cell + rnd(0, cell), len = rnd(3, isDark ? 10 : 7);
      g.strokeStyle = shade(base, rnd(0.86, 1.1));
      g.lineWidth = rnd(0.8, 1.8);
      g.beginPath(); g.moveTo(bx, by); g.lineTo(bx + rnd(-2.5, 2.5), by - len); g.stroke();
    }
    // A few daisies and buttercups, small enough not to look like dots for legal moves.
    for (let i = 0; i < 3; i++) {
      if (rnd() > 0.3) continue;
      const fx = x * cell + rnd(10, cell - 10), fy = y * cell + rnd(10, cell - 10);
      g.fillStyle = rnd() > 0.5 ? '#f6f3e4' : '#f0d24c';
      for (let p = 0; p < 5; p++) { g.beginPath(); g.arc(fx + Math.cos(p * 1.257) * 2.2, fy + Math.sin(p * 1.257) * 2.2, 1.5, 0, 7); g.fill(); }
      g.fillStyle = '#d99a1e'; g.beginPath(); g.arc(fx, fy, 1.2, 0, 7); g.fill();
    }
    g.restore();
  }
  return c.toDataURL('image/webp', 0.9);
}

const browser = await chromium.launch();
const tab = await browser.newPage();
const data = await tab.evaluate(`(${draw})(${JSON.stringify(LOOK)})`);
await browser.close();
const out = path.join(here, '../../themes/boards/farm.webp');
await writeFile(out, Buffer.from(data.split(',')[1], 'base64'));
console.log(`Wrote ${out}`);
