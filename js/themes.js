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
  return new URL(`pieces/${setId}/${code}.svg`, ROOT).href;
}

export async function getBoard(id) {
  const url = new URL(`boards/${id}.json`, ROOT).href;
  const board = await getJson(url);
  // An optional "image" is relative to the boards folder.
  return { ...board, imageUrl: board.image ? new URL(board.image, url).href : null };
}

export async function getStyle(id) {
  return getJson(new URL(`styles/${id}.json`, ROOT).href);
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
  // Coordinates keep using real colors even on image boards.
  s.setProperty('--coord-light', b.light);
  s.setProperty('--coord-dark', b.dark);
  return b;
}

export async function applyStyle(id) {
  const st = await getStyle(id);
  const s = document.documentElement.style;
  const map = { background: '--bg', surface: '--surface', text: '--text', muted: '--muted', accent: '--accent', good: '--good', bad: '--bad' };
  for (const [key, cssVar] of Object.entries(map)) if (st[key]) s.setProperty(cssVar, st[key]);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', st.background);
  return st;
}
