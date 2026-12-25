// Arrows drawn as little constellations: stars joined by thin lines, with the
// brightest star where the arrow points. Sizes are in board squares.

const DRAW_MS = 650;   // how long an arrow takes to draw itself

/** A four-pointed star. */
function star(x, y, r, color, delay) {
  const k = r * 0.24;
  const d = `M${x} ${y - r}L${x + k} ${y - k}L${x + r} ${y}L${x + k} ${y + k}L${x} ${y + r}L${x - k} ${y + k}L${x - r} ${y}L${x - k} ${y - k}Z`;
  return `<g class="st"${timing(delay)}><circle cx="${x}" cy="${y}" r="${r * 0.95}" fill="${color}" opacity=".3"/><path d="${d}" fill="#fff" stroke="${color}" stroke-width=".035" stroke-linejoin="round"/></g>`;
}

const timing = (delay) => (delay === null ? '' : ` style="animation-delay:${Math.round(delay)}ms"`);

function path(points, color, delay, dashed) {
  const d = `M${points.map((p) => p.map((v) => v.toFixed(3)).join(' ')).join('L')}`;
  // A dark edge keeps it readable on light boards. Dashes can't also be used to draw it in, so those fade in.
  const line = (width, stroke, opacity) => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" opacity="${opacity}" stroke-linecap="round" stroke-linejoin="round" ${dashed ? 'stroke-dasharray=".04 .15"' : 'pathLength="1"'}/>`;
  return `<g class="${dashed ? 'fade' : 'ln'}"${timing(delay)}>${line(0.19, '#050a18', 0.45)}${line(0.13, color, 0.55)}${line(0.05, '#fff', 0.95)}</g>`;
}

/**
 * @param {number[]} a  start, @param {number[]} b  end: middles of squares
 * @param {number} age  ms since it should have started drawing (negative: not yet). It's still once that's over.
 */
export function starArrow(a, b, color, age, dashed = false) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const u = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const at = (along, side) => [a[0] + u[0] * along - u[1] * side, a[1] + u[1] * along + u[0] * side];
  const from = 0.22, to = len - 0.2;
  const tip = at(to, 0);
  const moving = age < DRAW_MS + 500;
  const when = (k) => (moving ? k * DRAW_MS - age : null);
  // Stars on the way, a little off the straight line, like in a real constellation.
  const n = Math.max(0, Math.round((to - from) / 1.15) - 1);
  const mids = Array.from({ length: n }, (_, i) => ({ k: (i + 1) / (n + 1), side: (i % 2 ? -1 : 1) * 0.055 }));
  const way = [at(from, 0), ...mids.map((m) => at(from + (to - from) * m.k, m.side)), tip];
  const barbs = [at(to - 0.32, 0.23), at(to - 0.32, -0.23)];
  return `<g class="cst${moving ? ' draw' : ''}">${path(way, color, when(0), dashed)}${path([barbs[0], tip, barbs[1]], color, when(0.85))}
    ${star(...way[0], 0.13, color, when(0))}${mids.map((m, i) => star(...way[i + 1], 0.09, color, when(m.k))).join('')}
    ${barbs.map((p) => star(...p, 0.08, color, when(0.95))).join('')}${star(...tip, 0.2, color, when(0.85))}</g>`;
}

/** A ring of small stars around a square. */
export function starRing(x, y, color, age) {
  const moving = age < DRAW_MS + 500;
  const N = 8;
  const pts = Array.from({ length: N }, (_, i) => {
    const a = (i / N) * Math.PI * 2 + Math.PI / 8;
    return [x + Math.cos(a) * 0.45, y + Math.sin(a) * 0.45];
  });
  return `<g class="cst${moving ? ' draw' : ''}">${path([...pts, pts[0]], color, moving ? -age : null)}${pts.map((p, i) => star(...p, i % 2 ? 0.07 : 0.11, color, moving ? (i / N) * DRAW_MS - age : null)).join('')}</g>`;
}
