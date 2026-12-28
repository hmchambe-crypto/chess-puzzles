// Finds the lines of numbers in a screenshot or a frame of a screen recording,
// and reads them by the shape of each digit. A puzzle list is a handful of
// shapes (0-9 / : + -) in one font, over and over, so once a few are known
// (see js/puzzle-shots.js for how) every other one is matched against them.
// That is quicker and surer than a general text reader, which trips over
// small sparse numbers like "1/1". Everything here is plain arithmetic on
// pixels: no network, nothing kept.

const INK = 38;            // how far from the background a dot must be to count as part of a letter
const FULL = 0.62;         // a shape this tall, next to a digit, is a whole letter (small capitals in a heading are)
const GW = 8, GH = 12;     // every shape is brought to this size to compare

/**
 * Brings a frame to what the rest needs. rgba is ImageData.data. Gives
 *   { ink: Uint8Array (0 = background, up to 255), tint: Uint8Array (1 green, 2 red), width, height }
 */
export function inkOf(rgba, width, height) {
  const n = width * height;
  const v = new Uint8Array(n);
  const tint = new Uint8Array(n);
  let sum = 0;
  for (let i = 0; i < n; i += 7) sum += (rgba[i * 4] * 77 + rgba[i * 4 + 1] * 150 + rgba[i * 4 + 2] * 29) >> 8;
  const dark = sum / Math.ceil(n / 7) < 128;
  for (let j = 0, i = 0; j < n; j += 1, i += 4) {
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    if (g > 90 && g > r * 1.25 && g > b * 1.25) tint[j] = 1;
    else if (r > 90 && r > g * 1.5 && r > b * 1.5) tint[j] = 2;
    v[j] = dark ? Math.max(r, g, b) : 255 - Math.min(r, g, b);
  }
  // The background of each pixel row is its most common shade (bands and headers differ a little).
  const ink = new Uint8Array(n);
  const hist = new Uint32Array(64);
  for (let y = 0; y < height; y += 1) {
    hist.fill(0);
    const at = y * width;
    for (let x = 0; x < width; x += 1) hist[v[at + x] >> 2] += 1;
    let best = 0;
    for (let k = 1; k < 64; k += 1) if (hist[k] > hist[best]) best = k;
    const bg = best * 4 + 2;
    for (let x = 0; x < width; x += 1) ink[at + x] = Math.max(0, v[at + x] - bg);
  }
  return { ink, tint, width, height };
}

/** Connected blobs of ink: [{ x0, y0, x1, y1 (inclusive), n, peak }]. */
function blobs({ ink, width, height }, top = 0, bottom = height) {
  const seen = new Uint8Array(width * height);
  const out = [];
  const stack = [];
  for (let y = top; y < bottom; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const start = y * width + x;
      if (seen[start] || ink[start] < INK) continue;
      const b = { x0: x, y0: y, x1: x, y1: y, n: 0, peak: 0 };
      stack.push(start);
      seen[start] = 1;
      while (stack.length) {
        const p = stack.pop();
        const px = p % width, py = (p - px) / width;
        b.n += 1;
        if (ink[p] > b.peak) b.peak = ink[p];
        if (px < b.x0) b.x0 = px; else if (px > b.x1) b.x1 = px;
        if (py > b.y1) b.y1 = py;
        for (let dy = -1; dy <= 1; dy += 1) {
          const qy = py + dy;
          if (qy < top || qy >= bottom) continue;
          for (let dx = -1; dx <= 1; dx += 1) {
            const qx = px + dx;
            if (qx < 0 || qx >= width) continue;
            const q = qy * width + qx;
            if (!seen[q] && ink[q] >= INK) { seen[q] = 1; stack.push(q); }
          }
        }
      }
      out.push(b);
    }
  }
  return out;
}

const median = (list) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };

/**
 * The lines of text in a frame, top to bottom:
 *   [{ y0, y1, cells: [{ x0, x1, tint: 'green' | 'red' | '', glyphs: [{ x0, x1, y0, y1, vec, wide }] }] }]
 * A cell is a run of shapes with no wide gap; pictures (ticks, crosses, icons) are left out.
 * `size` is the height of a digit when it's already known from an earlier frame.
 */
export function linesOf(frame, { top = 0, bottom = frame.height, size = 0 } = {}) {
  const all = blobs(frame, top, bottom).filter((b) => b.n >= 2);
  if (!all.length) return { lines: [], size };
  // Digits are the most common tall shape on a page of numbers.
  const tall = all.map((b) => b.y1 - b.y0 + 1).filter((h) => h >= 6);
  const h = size || median(tall);
  if (!h) return { lines: [], size: 0 };
  const parts = all.filter((b) => b.y1 - b.y0 + 1 <= h * 1.45 && b.x1 - b.x0 + 1 <= h * 1.6);
  // Lines: shapes whose middles are within half a digit of each other, top to bottom.
  parts.sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1));
  const lines = [];
  for (const b of parts) {
    const mid = (b.y0 + b.y1) / 2;
    const line = lines.at(-1);
    if (line && mid - line.mid < h * 0.75) {
      line.parts.push(b);
      // Only full-height shapes say where the line is; dots and dashes would pull it about.
      if (b.y1 - b.y0 + 1 >= h * FULL) { line.sum += mid; line.count += 1; line.mid = line.sum / line.count; }
    } else lines.push({ parts: [b], mid, sum: b.y1 - b.y0 + 1 >= h * FULL ? mid : 0, count: b.y1 - b.y0 + 1 >= h * FULL ? 1 : 0 });
  }
  const out = [];
  for (const line of lines) {
    if (!line.count) continue;
    const full = line.parts.filter((b) => b.y1 - b.y0 + 1 >= h * FULL);
    const y0 = Math.round(median(full.map((b) => b.y0))), y1 = Math.round(median(full.map((b) => b.y1)));
    const inLine = line.parts.filter((b) => b.y1 >= y0 - h * 0.25 && b.y0 <= y1 + h * 0.25).sort((a, b) => a.x0 - b.x0);
    // Shapes above one another (the two dots of a colon) are one glyph.
    const glyphs = [];
    for (const b of inLine) {
      const g = glyphs.at(-1);
      if (g && b.x0 <= g.x1 - Math.min(b.x1 - b.x0, g.x1 - g.x0) * 0.4) {
        g.x1 = Math.max(g.x1, b.x1); g.y0 = Math.min(g.y0, b.y0); g.y1 = Math.max(g.y1, b.y1); g.peak = Math.max(g.peak, b.peak);
      } else glyphs.push({ x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1, peak: b.peak });
    }
    // Two characters that touch (a slash leaning on a 1) come apart where a column between them is faint:
    // no digit or sign has such a column inside it.
    for (let k = glyphs.length - 1; k >= 0; k -= 1) {
      const g = glyphs[k];
      if (g.x1 - g.x0 + 1 < h * 0.6) continue;
      const at = faintColumn(frame, g, h);
      if (at < 0) continue;
      const left = { ...g, x1: at - 1 }, right = { ...g, x0: at + 1 };
      glyphs.splice(k, 1, left, right);
    }
    const cells = [];
    for (const g of glyphs) {
      const cell = cells.at(-1);
      if (cell && g.x0 - cell.x1 < h * 1.6) { cell.glyphs.push(g); cell.x1 = g.x1; } else cells.push({ x0: g.x0, x1: g.x1, glyphs: [g] });
    }
    for (const cell of cells) {
      for (const g of cell.glyphs) { g.vec = shape(frame, g, y0, y1, g.peak); g.wide = (g.x1 - g.x0 + 1) / h; }
      cell.tint = tintIn(frame, cell.x0, y0, cell.x1, y1);
    }
    out.push({ y0, y1, cells });
  }
  return { lines: out, size: h };
}

/** The column inside a glyph where the ink is faint from top to bottom, leaving a fair piece either side; or -1. */
function faintColumn({ ink, width }, g, h) {
  const least = Math.max(2, Math.round(h * 0.2));
  let best = -1, bestPeak = g.peak * 0.45;
  for (let x = g.x0 + least; x <= g.x1 - least; x += 1) {
    let peak = 0;
    for (let y = g.y0; y <= g.y1; y += 1) if (ink[y * width + x] > peak) peak = ink[y * width + x];
    if (peak < bestPeak) { bestPeak = peak; best = x; }
  }
  return best;
}

function tintIn({ tint, width }, x0, y0, x1, y1) {
  let green = 0, red = 0;
  for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) {
    const t = tint[y * width + x];
    if (t === 1) green += 1; else if (t === 2) red += 1;
  }
  if (green > 3 && green > red * 2) return 'green';
  if (red > 3 && red > green * 2) return 'red';
  return '';
}

/** A glyph as GW x GH numbers from 0 to 1: its width stretched to fit, its place in the line's height kept. */
function shape({ ink, width, height }, g, y0, y1, peak) {
  const vec = new Float32Array(GW * GH);
  const gw = g.x1 - g.x0 + 1, lh = y1 - y0 + 1;
  // A little room above and below the digits, for slashes that reach further.
  const from = y0 - lh * 0.15, tall = lh * 1.3;
  for (let j = 0; j < GH; j += 1) {
    for (let i = 0; i < GW; i += 1) {
      // The mean of the dots under this square.
      const xa = g.x0 + (i * gw) / GW, xb = g.x0 + ((i + 1) * gw) / GW;
      const ya = from + (j * tall) / GH, yb = from + ((j + 1) * tall) / GH;
      let sum = 0, area = 0;
      for (let y = Math.floor(ya); y < yb; y += 1) {
        if (y < 0 || y >= height) continue;
        const hy = Math.min(yb, y + 1) - Math.max(ya, y);
        for (let x = Math.floor(xa); x < xb; x += 1) {
          const wx = Math.min(xb, x + 1) - Math.max(xa, x);
          sum += ink[y * width + x] * wx * hy;
          area += wx * hy;
        }
      }
      vec[j * GW + i] = area ? Math.min(1, sum / area / peak) : 0;
    }
  }
  return vec;
}

const WIDE_WEIGHT = 40;   // how much a difference in width counts next to a difference in shape

// Shapes are compared a square up and a square down as well: a frame caught mid-scroll sits between pixels.
function distance(a, b) {
  let best = Infinity;
  for (let shift = -1; shift <= 1; shift += 1) {
    let d = 0;
    for (let j = 0; j < GH; j += 1) {
      const k = j + shift;
      for (let i = 0; i < GW; i += 1) {
        const e = a.vec[j * GW + i] - (k < 0 || k >= GH ? 0 : b.vec[k * GW + i]);
        d += e * e;
      }
    }
    if (d < best) best = d;
  }
  const w = a.wide - b.wide;
  return best + WIDE_WEIGHT * w * w;
}

/**
 * Learns what each character looks like from examples [{ ch, vec, wide, style }], some of which may be wrong:
 * the ones furthest from the rest of their kind are dropped before the final average. The same digit can
 * look different in different columns (bold, grey, coloured), so each style gets its own picture of it.
 * Gives { known: 'characters it can tell', read(glyph), readAs(glyphs, patterns) }.
 */
export function learn(samples) {
  const mean = (list) => {
    const vec = new Float32Array(GW * GH);
    let wide = 0;
    for (const s of list) { for (let i = 0; i < vec.length; i += 1) vec[i] += s.vec[i] / list.length; wide += s.wide / list.length; }
    return { vec, wide };
  };
  const by = new Map();
  for (const s of samples) {
    const key = `${s.ch} ${s.style || ''}`;
    by.set(key, [...(by.get(key) || []), s]);
  }
  const models = [];
  for (const list of by.values()) {
    const { ch } = list[0];
    // One or two examples of a style are too few to trust, unless there is nothing else for that character.
    if (list.length < 3 && [...by.values()].some((other) => other !== list && other[0].ch === ch && other.length >= 3)) continue;
    let m = mean(list);
    if (list.length >= 4) {
      const near = [...list].sort((x, y) => distance(x, m) - distance(y, m)).slice(0, Math.ceil(list.length * 0.7));
      m = mean(near);
    }
    models.push({ ch, ...m });
  }
  const digits = models.filter((m) => m.ch >= '0' && m.ch <= '9');
  const kinds = { d: digits, s: models.filter((m) => m.ch === '+' || m.ch === '-') };
  // The nearest picture, and how much nearer it is than the nearest picture of any other character.
  const among = (glyph, list) => {
    let best = null, bestD = Infinity;
    const dist = list.map((m) => distance(glyph, m));
    dist.forEach((d, i) => { if (d < bestD) { bestD = d; best = list[i]; } });
    if (!best) return { ch: '?', far: 99, sure: 0 };
    let nextD = Infinity;
    dist.forEach((d, i) => { if (list[i].ch !== best.ch && d < nextD) nextD = d; });
    return { ch: best.ch, far: bestD, sure: nextD === Infinity ? 1 : 1 - bestD / nextD };
  };
  return {
    known: [...new Set(models.map((m) => m.ch))].join(''),
    /** The nearest character of all. */
    read: (glyph) => among(glyph, models),
    /**
     * Reads a cell whose make-up is known: each pattern is a string of d (a digit), s (a sign) and
     * characters that stand for themselves, like 'd:dd/d:dd'. The pattern that fits the shapes best wins.
     * Gives { text, sure: how clear the least clear digit was, 0-1 } or null when no pattern has that many shapes.
     */
    readAs(glyphs, patterns) {
      let best = null;
      for (const pattern of patterns) {
        if (pattern.length !== glyphs.length) continue;
        let far = 0, sure = 1, text = '';
        for (let i = 0; i < pattern.length; i += 1) {
          const r = among(glyphs[i], kinds[pattern[i]] || models.filter((m) => m.ch === pattern[i]));
          far += r.far;
          if (kinds[pattern[i]]) sure = Math.min(sure, r.sure);
          text += r.ch;
        }
        if (!best || far < best.far) best = { text, far, sure };
      }
      return best;
    },
  };
}
