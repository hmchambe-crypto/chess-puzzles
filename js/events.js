// Bonus events from the real sky: on these days practice earns more starlight
// (js/leagues.js). Everything is worked out on the device, so it needs no
// connection. Events never touch a rating.
//
// Meteor showers peak on nearly the same nights every year (American Meteor
// Society calendar, amsmeteors.org/calendar). Eclipses are NASA's list
// (eclipse.gsfc.nasa.gov), without the faint penumbral ones; add later years
// as they come up. Full moons are worked out from the Moon's position (js/moon.js).

import { moonAngle } from './moon.js';

const DAY = 86400000;
/** [name, month, day the peak night starts on]. The bonus runs that day and the next. */
const SHOWERS = [
  ['Quadrantids', 1, 3], ['Lyrids', 4, 21], ['Eta Aquariids', 5, 5], ['Perseids', 8, 12],
  ['Orionids', 10, 21], ['Leonids', 11, 16], ['Geminids', 12, 13], ['Ursids', 12, 21],
];
const ECLIPSES = {
  '2027-02-06': 'Annular solar eclipse', '2027-08-02': 'Total solar eclipse',
  '2028-01-12': 'Partial lunar eclipse', '2028-01-26': 'Annular solar eclipse', '2028-07-06': 'Partial lunar eclipse',
  '2028-07-22': 'Total solar eclipse', '2028-12-31': 'Total lunar eclipse',
  '2029-01-14': 'Partial solar eclipse', '2029-06-12': 'Partial solar eclipse', '2029-06-26': 'Total lunar eclipse',
  '2029-07-11': 'Partial solar eclipse', '2029-12-05': 'Partial solar eclipse', '2029-12-20': 'Total lunar eclipse',
  '2030-06-01': 'Annular solar eclipse', '2030-06-15': 'Partial lunar eclipse', '2030-11-25': 'Total solar eclipse',
};
export const WORDS = { 3: 'Triple', 2: 'Double', 1.5: 'One and a half times the' };

const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const startOf = (t) => new Date(t).setHours(0, 0, 0, 0);
const seen = new Map();

/** The event on the day `t` is in, by the device's clock: { kind: 'eclipse' | 'shower' | 'moon', name, mult }, or null. The rarest wins. */
export function eventOn(t = Date.now()) {
  const key = dayKey(t);
  if (!seen.has(key)) seen.set(key, find(t, key));
  return seen.get(key);
}

function find(t, key) {
  if (ECLIPSES[key]) return { kind: 'eclipse', name: ECLIPSES[key], mult: 3 };
  for (const back of [0, 1]) {
    const d = new Date(startOf(t) + 12 * 3600000 - back * DAY);
    const shower = SHOWERS.find(([, m, day]) => d.getMonth() + 1 === m && d.getDate() === day);
    if (shower) return { kind: 'shower', name: `${shower[0]} meteor shower`, mult: 2 };
  }
  // Full during this day: the Moon passes 180 degrees between one midnight and the next.
  const from = moonAngle(new Date(startOf(t))), to = moonAngle(new Date(startOf(t + 26 * 3600000)));
  if (from < 180 && to >= 180 && to - from < 30) return { kind: 'moon', name: 'Full moon', mult: 1.5 };
  return null;
}

/** How much starlight counts for at a moment: 1 on an ordinary day. */
export const multAt = (t) => eventOn(t)?.mult || 1;

/** The next `count` events after today: [{ ...event, at: its first day, days: how many days away }]. */
export function upcoming(now = Date.now(), count = 4) {
  const out = [];
  let last = eventOn(now)?.name;
  for (let i = 1; i < 400 && out.length < count; i++) {
    const at = startOf(now) + 12 * 3600000 + i * DAY;
    const e = eventOn(at);
    if (e && e.name !== last) out.push({ ...e, at, days: i });
    last = e?.name;
  }
  return out;
}
