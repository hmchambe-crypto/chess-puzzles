// Progress and settings, saved in this browser's localStorage.

import { FRESH } from './progress.js';

const KEY = 'chess-puzzles:v1';

const DEFAULTS = {
  ...FRESH,
  settings: {
    pieces: 'night3d',
    tilt: true,     // board tilted back in 3D
    oneFinger: true,  // one finger turns the 3D board, on squares with nothing to move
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
  // coach and squares are added by their modes (see coach.js and squares.js),
  // and sync by progress.js.
};

export function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    // Settings saved before the 3D look existed: switch to it once.
    if (raw.settings && raw.settings.tilt === undefined) {
      for (const key of ['pieces', 'board', 'style']) delete raw.settings[key];
    }
    // Saved before you could choose a starting rating: carry on at the same pace.
    raw.sinceStart ??= raw.games ?? 0;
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
