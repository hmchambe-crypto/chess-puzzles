// The chisels: small helpers that draw locks of hair, leaves, feathers and so
// on, shaded like carved stone.

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (c) => '#' + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
export const mix = (a, b, t) => toHex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));
export const n = (v) => Math.round(v * 10) / 10;
export const mirror = (pts) => pts.map(([x, y]) => [-x, y]).reverse();

/** A smooth line through points. Closed, or a piece that continues a path. */
export function smooth(pts, { closed = false, start = true, k = 0.17 } = {}) {
  const at = (i) => (closed ? pts[(i + pts.length) % pts.length] : pts[Math.min(pts.length - 1, Math.max(0, i))]);
  let d = `${start ? 'M' : 'L'}${n(pts[0][0])} ${n(pts[0][1])}`;
  for (let i = 0; i < (closed ? pts.length : pts.length - 1); i++) {
    const [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    d += `C${n(b[0] + (c[0] - a[0]) * k)} ${n(b[1] + (c[1] - a[1]) * k)} ${n(c[0] - (e[0] - b[0]) * k)} ${n(c[1] - (e[1] - b[1]) * k)} ${n(c[0])} ${n(c[1])}`;
  }
  return d + (closed ? 'Z' : '');
}

const RAD = Math.PI / 180;

export function kit(g, c, id) {
  const hair = `url(#${id}hair)`, metal = `url(#${id}metal)`;
  /** Points in shares of the skull's half width and height, to drawing units. */
  const P = (list) => list.map(([u, v]) => [u * g.temple, g.top + g.tall * v]);

  /** A line that sets off at an angle (0 right, 90 down), bends, and curls up at its end. */
  function spine(x, y, deg, len, bend = 0, curl = 0, steps = 16) {
    const pts = [[x, y]];
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, a = (deg + bend * t + curl * t ** 4) * RAD, s = (len / steps) * (curl ? 1.15 - 0.6 * t ** 3 : 1);
      pts.push([(x += Math.cos(a) * s), (y += Math.sin(a) * s)]);
    }
    return pts;
  }
  /** Points beside a line, `off(t)` away from it. */
  const beside = (pts, off, from = 0, to = 1) => pts.map(([x, y], i) => {
    const t = i / (pts.length - 1), a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, o = off(t);
    return t < from || t > to ? null : [x - (dy / l) * o, y + (dx / l) * o];
  }).filter(Boolean);
  const ribbon = (pts, wide) => `${smooth(beside(pts, (t) => wide(t)))}${smooth(beside(pts, (t) => -wide(t)).reverse(), { start: false })}Z`;

  /** One carved lock of hair: a tapering ribbon with a lit side and a groove. */
  function lock(u, v, deg, len, w, bend = 0, curl = 0, { fill = hair, lit = c.hairLit, dark = c.deep } = {}) {
    const [[x, y]] = P([[u, v]]);
    const pts = spine(x, y, deg, len, bend, curl);
    const wide = (t) => (w / 2) * Math.min(1, 0.55 + t * 3) * (1 - t ** 2.6 * 0.88);
    const side = Math.cos((deg + bend * 0.5) * RAD) > 0 ? -1 : 1; // the light comes from the upper left
    const line = (at, from, to, color, sw, o) => `<path d="${smooth(beside(pts, (t) => at * wide(t), from, to))}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" opacity="${o}"/>`;
    return `<path d="${ribbon(pts, wide)}" fill="${fill}" stroke="${dark}" stroke-width="2.2" stroke-linejoin="round" stroke-opacity=".75"/>${line(side * 0.42, 0.08, 0.82, lit, n(w * 0.17), 0.75)}${line(side * -0.3, 0.05, 0.75, dark, n(Math.max(1.6, w * 0.08)), 0.45)}`;
  }
  /** The same lock on both sides, the right one first so the lit left lies on top. */
  const pair = (u, v, deg, len, w, bend = 0, curl = 0, o) => lock(u, v, deg, len, w, bend, curl, o) + lock(-u, v, 180 - deg, len, w, -bend, -curl, o);

  /** A round snail curl. */
  function snail(u, v, r, turn = 1) {
    const [[x, y]] = P([[u, v]]);
    const pts = Array.from({ length: 15 }, (_, i) => { const a = turn * (i / 14) * 560 * RAD + 2.4, q = r * 0.78 * (1 - i / 16); return [x + Math.cos(a) * q, y + Math.sin(a) * q]; });
    return `<circle cx="${n(x)}" cy="${n(y)}" r="${r}" fill="${hair}" stroke="${c.deep}" stroke-width="2.2" stroke-opacity=".75"/><path d="${smooth(pts)}" fill="none" stroke="${c.deep}" stroke-width="2.6" stroke-linecap="round" opacity=".55"/><path d="M${n(x - r * 0.62)} ${n(y - r * 0.2)}A${n(r * 0.66)} ${n(r * 0.66)} 0 0 1 ${n(x - r * 0.05)} ${n(y - r * 0.68)}" fill="none" stroke="${c.hairLit}" stroke-width="${n(r * 0.17)}" stroke-linecap="round" opacity=".8"/>`;
  }

  const shape = (list, fill = hair, extra = '') => `<path d="${smooth(P(list), { closed: true })}" fill="${fill}" stroke="${c.deep}" stroke-width="2.2" stroke-opacity=".7" ${extra}/>`;
  /** From the left over the top to the right, and back along the hairline. */
  const cap = (outer, inner, fill = hair) => `<path d="${smooth(P(outer))}${smooth(P(inner), { start: false })}Z" fill="${fill}" stroke="${c.deep}" stroke-width="2.4" stroke-opacity=".75" stroke-linejoin="round"/>`;
  const line = (list, color, w = 3, o = 1) => `<path d="${smooth(P(list))}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" opacity="${o}"/>`;
  /** The shadow that hair or a helmet throws on the forehead. */
  const shade = (list) => `<path d="${smooth(P(list.map(([u, v]) => [u, v + 0.045])))}L${n(-g.temple * 1.4)} ${g.top - 40}L${n(g.temple * 1.4)} ${g.top - 40}Z" fill="${c.deep}" opacity=".38"/>`;

  /** A laurel leaf from a point, at an angle. */
  function leaf(x, y, deg, len, fill = metal, dark = c.metalShade, lit = c.metalLit) {
    const w = len * 0.26;
    return `<g transform="translate(${n(x)} ${n(y)}) rotate(${n(deg)})"><path d="M0 0C${n(len * 0.25)} ${n(-w)} ${n(len * 0.7)} ${n(-w)} ${n(len)} 0C${n(len * 0.7)} ${n(w)} ${n(len * 0.25)} ${n(w)} 0 0Z" fill="${fill}" stroke="${dark}" stroke-width="2"/><path d="M${n(len * 0.12)} ${n(-w * 0.2)}Q${n(len * 0.5)} ${n(-w * 0.55)} ${n(len * 0.86)} -1" fill="none" stroke="${lit}" stroke-width="2.2" stroke-linecap="round" opacity=".85"/></g>`;
  }

  const stops = (list) => list.map(([o, col]) => `<stop offset="${o}" stop-color="${col}"/>`).join('');
  const gradients = () => `
    <radialGradient id="${id}skin" cx="34%" cy="28%" r="85%">${stops([[0, c.lit], [0.4, c.base], [1, c.shade]])}</radialGradient>
    <linearGradient id="${id}neck" x1="0" y1="0" x2="1" y2=".25">${stops([[0, mix(c.base, c.lit, 0.45)], [0.45, c.base], [1, c.shade]])}</linearGradient>
    <linearGradient id="${id}foot" x1="0" y1="0" x2="1" y2="0">${stops([[0, '#3a4050'], [0.3, '#8b93a8'], [0.6, '#3f4658'], [1, '#1b1f2b']])}</linearGradient>
    <linearGradient id="${id}hair" gradientUnits="userSpaceOnUse" x1="-90" y1="-170" x2="90" y2="150">${stops([[0, mix(c.hair, c.hairLit, 0.6)], [0.4, c.hair], [1, c.hairShade]])}</linearGradient>
    <linearGradient id="${id}deep" gradientUnits="userSpaceOnUse" x1="0" y1="-160" x2="0" y2="170">${stops([[0, c.hairShade], [1, mix(c.hairShade, c.deep, 0.55)]])}</linearGradient>
    <linearGradient id="${id}metal" gradientUnits="userSpaceOnUse" x1="-110" y1="-190" x2="110" y2="60">${stops([[0, c.metalLit], [0.3, c.metal], [0.55, mix(c.metal, c.metalLit, 0.5)], [0.75, c.metal], [1, c.metalShade]])}</linearGradient>
    <linearGradient id="${id}leaf" x1="0" y1="0" x2="1" y2="1">${stops([[0, c.metalLit], [0.45, c.metal], [1, c.metalShade]])}</linearGradient>`;

  return { g, c, id, n, P, mix, smooth, spine, ribbon, beside, lock, pair, snail, shape, cap, line, shade, leaf, gradients, hair, metal, deep: `url(#${id}deep)`, leafy: `url(#${id}leaf)`, RAD };
}
