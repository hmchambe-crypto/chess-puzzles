// The Moon as it looks right now: its phase, and a picture lit to match.
// The pictures in themes/skies/ are made from NASA's maps by scripts/moon/bake.py.

const RAD = Math.PI / 180;
const STEEP = 0.6;  // as in scripts/moon/bake.py

/**
 * How far around the Moon is, in degrees: 0 is new, 90 first quarter, 180 full, 270 last quarter.
 * The main terms from Jean Meeus, "Astronomical Algorithms", chapter 48; good to about half a degree.
 */
export function moonAngle(date = new Date()) {
  const T = (date.getTime() / 86400000 + 2440587.5 - 2451545) / 36525;
  const D = (297.8501921 + 445267.1114034 * T) * RAD;   // the Moon from the Sun, on average
  const S = (357.5291092 + 35999.0502909 * T) * RAD;    // where the Sun is in its year
  const M = (134.9633964 + 477198.8675055 * T) * RAD;   // where the Moon is in its orbit
  const angle = D / RAD + 6.289 * Math.sin(M) - 2.1 * Math.sin(S) + 1.274 * Math.sin(2 * D - M)
    + 0.658 * Math.sin(2 * D) + 0.214 * Math.sin(2 * M) + 0.11 * Math.sin(D);
  return ((angle % 360) + 360) % 360;
}

const NAMES = ['new moon', 'waxing crescent', 'first quarter', 'waxing gibbous', 'full moon', 'waning gibbous', 'last quarter', 'waning crescent'];

/** { name, lit }: the phase in words, and how much of the side we see is lit, from 0 to 1. */
export function moonPhase(date) {
  const angle = moonAngle(date), quarter = Math.round(angle / 90);
  const near = Math.abs(angle - quarter * 90) < 6.1;  // within half a day of it
  return { name: NAMES[near ? (quarter % 4) * 2 : Math.floor(angle / 90) * 2 + 1], lit: (1 - Math.cos(angle * RAD)) / 2 };
}

let loading = null;

/** Fetches the two pictures, once. */
export function loadMoon() {
  loading ??= Promise.all(['moon', 'moon-slopes'].map(async (file) => {
    const img = new Image();
    img.src = new URL(`../themes/skies/${file}.webp`, import.meta.url).href;
    await img.decode();
    return img;
  })).catch((err) => { loading = null; throw err; });
  return loading;
}

const pixels = (img, sx, sw, n) => {
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, sx, 0, sw, img.naturalHeight, 0, 0, n, n);
  return g.getImageData(0, 0, n, n);
};

// Slopes are stored with finer steps near level ground.
const SLOPE = Float32Array.from({ length: 256 }, (_, v) => { const s = (v - 128) / 127; return s * Math.abs(s) * STEEP; });

// A little more contrast between the seas and the bright highlands.
const TONE = Float32Array.from({ length: 256 }, (_, v) => (v / 255) ** 1.3 * 255 * 1.12);

/** Paints the Moon n pixels wide, lit from where the Sun is at `angle` (see moonAngle). North is up. */
export function paintMoon([color, slopes], n, angle, dim = 1) {
  n = Math.min(Math.round(n), color.naturalWidth);
  const im = pixels(color, 0, color.naturalWidth, n), px = im.data, half = slopes.naturalWidth / 2;
  const east = pixels(slopes, 0, half, n).data, north = pixels(slopes, half, half, n).data;
  const sx = Math.sin(angle * RAD), sz = -Math.cos(angle * RAD);
  const earth = (.11 + .15 * (1 - sz) / 2) * dim;  // the dark side is faintly lit by Earth, most of all near a new moon
  for (let j = 0, i = 0; j < n; j++) {
    const y = 1 - (j + .5) / n * 2, up = Math.sqrt(1 - y * y);
    for (let k = 0; k < n; k++, i += 4) {
      const x = (k + .5) / n * 2 - 1, d = Math.sqrt(x * x + y * y);
      if (d >= 1) { px[i + 3] = 0; continue; }
      const z = Math.sqrt(1 - d * d), e = SLOPE[east[i]], q = SLOPE[north[i]], sl = x / up, cl = z / up;
      // The ground's own tilt, on top of the globe's.
      const nx = x - e * cl + q * y * sl, ny = y - q * up, nz = z + e * sl + q * y * cl, len = Math.sqrt(nx * nx + ny * ny + nz * nz);
      const sun = (nx * sx + nz * sz) / len, see = Math.max(.04, nz / len), day = Math.min(1, Math.max(0, (x * sx + z * sz + .05) / .07));
      // Moon dust sends light back the way it came, so a full Moon is as bright at its edge as in the middle.
      const light = sun > 0 ? 2 * sun / (sun + see) * day : 0, shine = (1 - Math.exp(-1.6 * light)) * 1.25 * dim;
      px[i] = TONE[px[i]] * (shine + earth);
      px[i + 1] = TONE[px[i + 1]] * (shine + earth * 1.3);
      px[i + 2] = TONE[px[i + 2]] * (shine + earth * 2.1);
      px[i + 3] = 255 * Math.min(1, (1 - d) * n / 2);
    }
  }
  const c = document.createElement('canvas');
  c.width = c.height = n;
  c.getContext('2d').putImageData(im, 0, 0);
  return c;
}
