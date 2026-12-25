// Draws the app icon: a knight made of stars, joined up like a constellation.
// Run from the repo root (needs Playwright): node scripts/icon/render.mjs
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

// The top bar and browser tab show the knight small, so those get simpler, bolder drawings with round corners.
const OUT = [
  { file: 'icons/icon-512.png', size: 512, look: 'full' },
  { file: 'icons/icon-192.png', size: 192, look: 'full' },
  { file: 'icons/apple-touch-icon.png', size: 180, look: 'full' },
  { file: 'icons/logo.png', size: 168, look: 'logo' },
  { file: 'icons/favicon.png', size: 64, look: 'tab' },
];

// The knight's stars, on a 1024 x 1024 canvas: [x, y, size]. Everything stays inside the
// middle 80% circle, so Android can crop the icon to any shape.
const S = {
  ear: [452, 160, 30], notch: [540, 292, 16], crest: [674, 338, 21], mane: [776, 486, 25], back: [798, 660, 19],
  heel: [768, 826, 28], toe: [352, 826, 28], chest: [430, 700, 19], throat: [572, 548, 22],
  jaw: [414, 622, 16], chin: [274, 694, 21], nose: [196, 598, 28], bridge: [280, 440, 17], brow: [404, 306, 18],
};
const EYE = [446, 424, 28];
const OUTLINE = ['ear', 'notch', 'crest', 'mane', 'back', 'heel', 'toe', 'chest', 'throat', 'jaw', 'chin', 'nose', 'bridge', 'brow'];

// Same background stars every time.
let seed = 11;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

const r1 = (n) => Math.round(n * 10) / 10;
// Four-pointed sparkle: long thin rays around a round star.
const sparkle = (x, y, r, k = 0.13) => {
  const p = [];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 - Math.PI / 2, d = i % 2 ? r * k : r;
    p.push(`${r1(x + Math.cos(a) * d)},${r1(y + Math.sin(a) * d)}`);
  }
  return `<polygon points="${p.join(' ')}"/>`;
};
const star = ([x, y, r], glow, core, rays) => `
  <circle cx="${x}" cy="${y}" r="${r * 3.1}" fill="url(#${glow})"/>
  <g fill="${core}">${rays ? sparkle(x, y, r * 2.5) : ''}<circle cx="${x}" cy="${y}" r="${r}"/></g>`;

// view: the part of the canvas shown. stars: how much bigger the stars get; only those of at least minStar are drawn.
const LOOKS = {
  full: { view: [0, 0, 1024], corner: 0, line: 15, stars: 1, minStar: 0, body: 1, dust: true },
  logo: { view: [82, 78, 830], corner: 186, line: 24, stars: 1.3, minStar: 0, body: 1.3, dust: false },
  tab: { view: [72, 80, 830], corner: 186, line: 40, stars: 1.7, minStar: 25, body: 1.9, dust: false },
};

const dust = Array.from({ length: 70 }, () => {
  const [x, y, r, o] = [rand() * 1024, rand() * 1024, 1.5 + rand() ** 3 * 4.5, 0.25 + rand() * 0.5];
  return `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(r)}" opacity="${r1(o)}"/>`;
}).join('');

const pts = OUTLINE.map((k) => S[k].slice(0, 2).join(',')).join(' ');
const draw = ({ view: [vx, vy, vs], corner, line, stars, minStar, body, dust: withDust }) => {
  const big = ([x, y, r]) => [x, y, r1(r * stars)];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vs} ${vs}">
<defs>
  <linearGradient id="sky" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="#050a1c"/><stop offset=".55" stop-color="#0c1c4a"/><stop offset="1" stop-color="#1b3f8c"/></linearGradient>
  <radialGradient id="haze"><stop offset="0" stop-color="#3f7be0" stop-opacity=".5"/><stop offset="1" stop-color="#3f7be0" stop-opacity="0"/></radialGradient>
  <linearGradient id="body" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7cc0ff" stop-opacity="${0.5 * body}"/><stop offset="1" stop-color="#7cc0ff" stop-opacity="${0.2 * body}"/></linearGradient>
  <radialGradient id="blue"><stop offset="0" stop-color="#a9dcff" stop-opacity=".95"/><stop offset=".35" stop-color="#5fb0ff" stop-opacity=".5"/><stop offset="1" stop-color="#5fb0ff" stop-opacity="0"/></radialGradient>
  <radialGradient id="gold"><stop offset="0" stop-color="#ffd65a" stop-opacity=".95"/><stop offset=".35" stop-color="#ffb52e" stop-opacity=".45"/><stop offset="1" stop-color="#ffb52e" stop-opacity="0"/></radialGradient>
  <clipPath id="tile"><rect x="${vx}" y="${vy}" width="${vs}" height="${vs}" rx="${corner}"/></clipPath>
</defs>
<g clip-path="url(#tile)">
<rect width="1024" height="1024" fill="url(#sky)"/>
<ellipse cx="560" cy="560" rx="560" ry="480" fill="url(#haze)"/>
${withDust ? `<g fill="#dcecff">${dust}</g>` : ''}
<polygon points="${pts}" fill="url(#body)"/>
<polygon points="${pts}" fill="none" stroke="#5fb0ff" stroke-opacity=".28" stroke-width="${line * 2.4}" stroke-linejoin="round"/>
<polygon points="${pts}" fill="none" stroke="#9fd2ff" stroke-width="${line}" stroke-linejoin="round"/>
${OUTLINE.filter((k) => S[k][2] >= minStar).map((k) => star(big(S[k]), 'blue', '#fff', S[k][2] >= 24)).join('')}
${star(big(EYE), 'gold', '#ffd75e', true)}
</g>
</svg>
`;
};

const browser = await chromium.launch();
for (const { file, size, look } of OUT) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${draw(LOOKS[look])}`);
  await page.screenshot({ path: file, omitBackground: true });
  await page.close();
}
await browser.close();
