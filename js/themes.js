// Loads the theme registry (themes/themes.json) and applies piece sets,
// board styles and app styles. See themes/README.md for how to add one.

const ROOT = new URL('../themes/', import.meta.url);

let registry = { pieces: [], boards: [], styles: [] };
const cache = new Map();

async function getJson(url) {
  if (!cache.has(url)) {
    cache.set(url, fetch(url).then((r) => {
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return r.json();
    }));
  }
  return cache.get(url);
}

export async function loadRegistry() {
  registry = await getJson(new URL('themes.json', ROOT).href);
  return registry;
}

export function getRegistry() {
  return registry;
}

export function pieceUrl(setId, code) {
  const set = registry.pieces.find((p) => p.id === setId);
  return new URL(`pieces/${setId}/${code}.${set?.ext || 'svg'}`, ROOT).href;
}

/** Small icons, like captured pieces: standing art is too fine for that, so it uses the flat set. */
export function iconUrl(setId, code) {
  const flat = standingArt(setId) && registry.pieces.find((p) => !p.standing);
  return pieceUrl(flat ? flat.id : setId, code);
}

/**
 * Piece sets with "turns" also have a picture of each piece from every side, in
 * pieces/<id>/turns/: `frames` views, `step` degrees apart, in rows of `cols`.
 * The views stop where the piece looks the same again. A pawn needs none.
 */
export const TURNS = {
  K: { frames: 24, step: 7.5, cols: 8 },
  Q: { frames: 5, step: 8, cols: 5 },
  R: { frames: 8, step: 7.5, cols: 8 },
  B: { frames: 48, step: 7.5, cols: 8 },
  N: { frames: 48, step: 7.5, cols: 8 },
};
/** The views of one type of piece in a set: the ones above, or the set's own for all six types. */
export function turnsOf(setId, type) {
  const turns = registry.pieces.find((p) => p.id === setId)?.turns;
  return (typeof turns === 'object' ? turns : turns && TURNS[type]) || null;
}
const turnsLoading = new Map();  // set id -> promise of its pictures
const turnsReady = new Set();

const turnsUrl = (setId, code) => new URL(`pieces/${setId}/turns/${code}.webp`, ROOT).href;

/** Fetches a set's pictures from every side, if it has them, so that turning the board doesn't flicker. */
export function loadTurns(setId) {
  if (!registry.pieces.find((p) => p.id === setId)?.turns) return Promise.resolve();
  if (!turnsLoading.has(setId)) {
    const all = ['w', 'b'].flatMap((c) => [...'KQRBNP'].filter((t) => turnsOf(setId, t)).map((t) => {
      const img = new Image();
      img.src = turnsUrl(setId, c + t);
      return img.decode().then(() => img);
    }));
    turnsLoading.set(setId, Promise.all(all).then(() => { turnsReady.add(setId); }, () => { turnsLoading.delete(setId); }));
  }
  return turnsLoading.get(setId);
}

/** Where to find a piece seen from every side, once loaded, or null. */
export function pieceTurns(setId, code) {
  const turns = turnsReady.has(setId) && turnsOf(setId, code[1]);
  return turns ? { ...turns, url: turnsUrl(setId, code) } : null;
}

/** { size, baseY } for piece sets drawn standing up, or null for flat ones. */
export function standingArt(setId) {
  return registry.pieces.find((p) => p.id === setId)?.standing || null;
}

/** The colors the sun board paints a piece set with, or null if it has no pictures for that. */
export function sunArt(setId) {
  const colors = registry.pieces.find((p) => p.id === setId)?.sun;
  return colors ? { id: setId, ...colors } : null;
}

/**
 * For a piece set whose pieces aren't the usual shapes: where its own shadow pictures are, how many
 * views each has, and how tall each piece is, in squares. Null for the sets that share the usual ones.
 */
export function sunShapes(setId) {
  const set = registry.pieces.find((p) => p.id === setId);
  return set?.shapes ? { id: setId, views: (type) => turnsOf(setId, type), tall: set.shapes.tall } : null;
}

/** { height, radius } for piece sets that float above the board, in squares, with a radius for each kind of piece. */
export function hoverArt(setId) {
  return registry.pieces.find((p) => p.id === setId)?.hover || null;
}

/** A picture for the sun board: one of a piece set's own, or one that all sets share. */
export function sunUrl(name, setId) {
  return new URL(setId ? `pieces/${setId}/sun/${name}.webp` : `sun/${name}.webp`, ROOT).href;
}

/** Whether a piece set brings its own light outline, so it needs none added on dark boards. */
export function litArt(setId) {
  return Boolean(registry.pieces.find((p) => p.id === setId)?.lit);
}

/** Mixes a hex color toward another, for the wooden rim around the board. */
function mix(hex, other, amount) {
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const a = rgb(hex), b = rgb(other);
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * amount)).join(', ')})`;
}

export async function getBoard(id) {
  const url = new URL(`boards/${id}.json`, ROOT).href;
  const board = await getJson(url);
  // An optional "image" is relative to the boards folder.
  return { ...board, imageUrl: board.image ? new URL(board.image, url).href : null };
}

export async function getStyle(id) {
  const url = new URL(`styles/${id}.json`, ROOT).href;
  const style = await getJson(url);
  // An optional "picture", shown in Settings, is relative to the styles folder.
  return { ...style, pictureUrl: style.picture ? new URL(style.picture, url).href : null };
}

/** Falls back to the first registered entry if a saved id no longer exists. */
export function resolveId(kind, id) {
  const list = registry[kind] || [];
  return list.some((t) => t.id === id) ? id : list[0]?.id;
}

export async function applyBoard(id) {
  const b = await getBoard(id);
  const s = document.documentElement.style;
  s.setProperty('--sq-light', b.imageUrl ? 'transparent' : b.light);
  s.setProperty('--sq-dark', b.imageUrl ? 'transparent' : b.dark);
  s.setProperty('--board-image', b.imageUrl ? `url("${b.imageUrl}")` : 'none');
  if (b.lastMove) s.setProperty('--sq-last', b.lastMove);
  if (b.selected) s.setProperty('--sq-selected', b.selected);
  const plain = (/^#[0-9a-f]{6}$/i.test(b.dark) ? b.dark : '#8a6a4a');
  s.setProperty('--rim', b.frame || mix(plain, '#4a2c18', 0.72));
  s.setProperty('--rim-dark', b.frame ? mix(b.frame, '#000000', 0.6) : mix(plain, '#1d0f07', 0.86));
  // Boards with a "glow" light up each side's moves in its own color.
  document.documentElement.classList.toggle('glow', Boolean(b.glow));
  // Boards with "island" float: a clod of earth hangs under them (js/board.js draws it).
  document.documentElement.classList.toggle('island', Boolean(b.island));
  s.setProperty('--glow-w', b.glow?.white || '#38b6ff');
  s.setProperty('--glow-b', b.glow?.black || '#ff9a1f');
  s.setProperty('--glow-check', b.glow?.check || '#ff2e7e');
  // Coordinates keep using real colors even on image boards.
  s.setProperty('--coord-light', b.light);
  s.setProperty('--coord-dark', b.dark);
  return b;
}

/** How light a hex color looks, from 0 to 1 (WCAG relative luminance). */
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Text that's easy to read on a color: white if it stands out enough, or else near black. */
const textOn = (hex) => (1.05 / (luminance(hex) + 0.05) >= 4.5 ? '#ffffff' : '#0b0d12');

let wantedSky = null;

/** Live backgrounds are only loaded by the styles that have one. Until then, or if it fails, the plain stars show. */
function applySky(sky) {
  if (!sky && !wantedSky) return;
  wantedSky = sky;
  import('./sky.js').then((m) => m.showSky(wantedSky), (err) => console.warn('No live background', err));
}

export async function applyStyle(id) {
  const st = await getStyle(id);
  const s = document.documentElement.style;
  const map = { background: '--bg', surface: '--surface', text: '--text', muted: '--muted', accent: '--accent', good: '--good', bad: '--bad' };
  for (const [key, cssVar] of Object.entries(map)) if (st[key]) s.setProperty(cssVar, st[key]);
  for (const key of ['accent', 'good', 'bad']) if (st[key]) s.setProperty(`--on-${key}`, textOn(st[key]));
  s.setProperty('--focus', luminance(st.background) < 0.2 ? '#f5c52b' : '#262421');
  document.documentElement.classList.toggle('stars', Boolean(st.stars));
  applySky(st.sky || null);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', st.background);
  return st;
}
