// Draws the flat "Constellation" pieces: stars joined up by lines, like the knight on the app icon.
// White is a light shape with white stars, Black a dark one with gold stars, so the sides differ in
// brightness and not only in color. Run from the repo root: node scripts/constellation/draw.mjs
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT = 'themes/pieces/constellation';

// The picture has a little more room around that, so the board letters stay readable.
// Each point is [x, y, size] on a 100 x 100 canvas; size 0 is a plain corner, and 5 or more gets rays.
// `half` is the right side, from the top down, and is mirrored. `lines` join points inside the shape.
const SHAPES = {
  P: {
    half: [[50, 25, 5], [62, 34, 3.4], [58, 49, 3.4], [61, 68, 0], [72, 86, 4.4]],
    lines: [[[42, 49], [58, 49]]],
  },
  R: {
    half: [[56, 17, 0], [56, 27, 0], [65, 27, 0], [65, 17, 0], [77, 17, 5], [75, 36, 3.4], [67, 45, 0], [68, 69, 3.4], [78, 87, 5]],
    lines: [[[25, 36], [75, 36]], [[32, 69], [68, 69]]],
  },
  B: {
    half: [[50, 14, 5.4], [63, 30, 3.4], [69, 46, 3.8], [60, 61, 3.4], [62, 73, 0], [76, 87, 5]],
    lines: [[[40, 61], [60, 61]], [[50, 28], [50, 48]], [[41, 38], [59, 38]]],
  },
  Q: {
    half: [[50, 14, 5.4], [58, 39, 0], [71, 18, 5], [73, 44, 0], [88, 29, 5], [75, 67, 3.8], [79, 87, 5]],
    lines: [[[25, 67], [75, 67]]],
  },
  K: {
    half: [[50, 36, 3.4], [67, 29, 3.8], [84, 40, 5], [82, 53, 3.4], [72, 68, 3.8], [77, 87, 5]],
    lines: [[[28, 68], [72, 68]], [[50, 36], [50, 68]]],
    cross: [[[50, 8], [50, 36]], [[40, 17], [60, 17]]],
    extra: [[50, 8, 4.4], [40, 17, 3], [60, 17, 3]],
  },
  // The app icon's outline (scripts/icon/render.mjs), scaled to fit.
  N: {
    outline: [[45, 13, 5.4], [55, 28, 3], [70, 33, 3.8], [81, 49, 5], [83, 69, 3.4], [80, 87, 5], [34, 87, 5],
      [42, 73, 3.4], [58, 56, 4], [40, 64, 3], [25, 72, 3.8], [16, 62, 5], [26, 44, 3], [39, 29, 3.4]],
    eye: [45, 42, 4.4],
  },
};

const SIDES = {
  w: { top: '#d3e9ff', bottom: '#74b2f7', line: '#ffffff', star: '#ffffff', halo: '#4fa8ff', key: '#0a1a42', inner: '#2465b8', eye: '#ffc93c' },
  b: { top: '#1d2233', bottom: '#080a12', line: '#ffa62b', star: '#ffe9b8', halo: '#ff9a1f', key: '#05070d', inner: '#c9771a', eye: '#ffffff' },
};

const r1 = (n) => Math.round(n * 10) / 10;

function sparkle([x, y, r]) {
  const points = Array.from({ length: 8 }, (_, i) => {
    const angle = (i * Math.PI) / 4 - Math.PI / 2;
    const d = i % 2 ? r * 0.45 : r * 2.1;
    return `${r1(x + Math.cos(angle) * d)},${r1(y + Math.sin(angle) * d)}`;
  });
  return `<polygon points="${points.join(' ')}"/>`;
}

const dot = ([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`;
const path = (lines) => (lines || []).map(([[x1, y1], [x2, y2]]) => `M${x1} ${y1}L${x2} ${y2}`).join('');

function draw(shape, c) {
  const mirrored = (shape.half || []).filter(([x]) => x !== 50).map(([x, y, r]) => [100 - x, y, r]).reverse();
  const outline = shape.outline || [...shape.half, ...mirrored];
  const stars = [...outline, ...(shape.extra || [])].filter(([, , r]) => r);
  const body = `M${outline.map(([x, y]) => `${x} ${y}`).join('L')}Z`;
  const drawn = body + path(shape.cross);
  const lit = stars.map((s) => (s[2] >= 5 ? sparkle(s) : '') + dot(s)).join('');
  const stroke = (d, color, width, more = '') => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}"${more}/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="-6 -6 112 112">
<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.top}"/><stop offset="1" stop-color="${c.bottom}"/></linearGradient></defs>
<g stroke-linejoin="round" stroke-linecap="round">
${stroke(drawn, c.halo, 13, ' opacity=".28"')}
<g fill="${c.key}" stroke="${c.key}" stroke-width="3">${lit}</g>
${stroke(drawn, c.key, 8)}
<path d="${body}" fill="url(#g)"/>
${shape.lines ? stroke(path(shape.lines), c.inner, 2.8) : ''}
${stroke(drawn, c.line, 3.6)}
<g fill="${c.star}">${lit}</g>
${shape.eye ? `<g fill="${c.eye}" stroke="${c.key}" stroke-width="1.6" paint-order="stroke">${sparkle(shape.eye)}${dot(shape.eye)}</g>` : ''}
</g></svg>
`;
}

mkdirSync(OUT, { recursive: true });
for (const [side, colors] of Object.entries(SIDES)) {
  for (const [type, shape] of Object.entries(SHAPES)) writeFileSync(`${OUT}/${side}${type}.svg`, draw(shape, colors));
}
