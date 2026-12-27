// Progress and settings, saved in this browser's localStorage.

import { FRESH } from './progress.js';

const KEY = 'chess-puzzles:v1';

const DEFAULTS = {
  ...FRESH,
  settings: {
    pieces: 'night3d',
    tilt: true,     // 3D view, with the board tilted back; false is the 2D view
    otherLook: { pieces: 'constellation', board: 'starmap' },  // what the view not in use shows, for switching back
    oneFinger: true,  // one finger turns the 3D board, on squares with nothing to move
    sun: true,        // a sun goes around the 3D board as moves are played, and the pieces cast shadows
    sunTrip: 20,      // moves in one trip: 10, 20 or 40
    sunPath: 'day',   // 'day' rises and sets on each trip, 'level' stays at the height 'shadows' sets
    shadows: 'medium',  // 'short', 'medium' or 'long'
    sunLine: false,   // show the line the sun follows
    effects: true,  // hops, chips and rings when pieces move
    captures: 'sun',  // on the 3D board. 'sun': a beam of sunlight burns captured pieces to ash. 'ufo': an asteroid and a UFO come. 'normal': they are knocked off
    sunOffered: true, // the sun beam has been made the choice once, for settings saved while the UFO was the usual one
    board: 'night',
    style: 'night',
    coords: true,
    sound: true,
    autoNext: false,
    focus: 'all',
    heads: true,      // statue heads beside games (js/heads.js)
    statues: { me: null, coach: 'athena' },  // which ones; null until you choose
    goal: 1000,       // the game rating to reach, drawn on the Progress page's chart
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
    // Saved with the flat board before each view had its own look: 3D starts with the usual one.
    if (raw.settings?.tilt === false) raw.settings.otherLook ??= { pieces: DEFAULTS.settings.pieces, board: DEFAULTS.settings.board };
    // Saved while the UFO was the usual capture: the sun beam is now, once. Normal captures stay as chosen.
    if (raw.settings && !raw.settings.sunOffered) {
      if (raw.settings.captures === 'ufo') raw.settings.captures = 'sun';
      raw.settings.sunOffered = true;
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
