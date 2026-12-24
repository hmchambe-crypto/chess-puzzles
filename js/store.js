// Progress and settings, saved in this browser's localStorage.

const KEY = 'chess-puzzles:v1';

const DEFAULTS = {
  rating: 1200,
  games: 0,
  solved: 0,
  failed: 0,
  streak: 0,
  bestStreak: 0,
  seen: [],      // recent puzzle ids, so puzzles don't repeat too soon
  history: [],   // last results: { id, result: 'win'|'loss'|'assist', delta, rating }
  settings: {
    pieces: 'night3d',
    tilt: true,     // board tilted back in 3D
    effects: true,  // hops, chips and rings when pieces move
    board: 'night',
    style: 'night',
    coords: true,
    sound: true,
    autoNext: false,
    focus: 'all',
    voice: true,
    mode: 'puzzles',
  },
  // coach and squares are added by their modes (see coach.js and squares.js).
};

export function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    // Settings saved before the 3D look existed: switch to it once.
    if (raw.settings && raw.settings.tilt === undefined) {
      for (const key of ['pieces', 'board', 'style']) delete raw.settings[key];
    }
    return { ...structuredClone(DEFAULTS), ...raw, settings: { ...DEFAULTS.settings, ...(raw.settings || {}) } };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

export function save(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Storage full or disabled (private browsing): keep going without saving.
  }
}

export function resetProgress(state) {
  const fresh = structuredClone(DEFAULTS);
  fresh.settings = state.settings;
  // Only puzzle progress is reset; coach games and square-trainer scores stay.
  if (state.coach) fresh.coach = state.coach;
  if (state.squares) fresh.squares = state.squares;
  return fresh;
}
