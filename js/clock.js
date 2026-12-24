// Chess clocks for games against the coach: the time controls, and the small
// calculations around them. The running clock itself lives in coach.js.

/** base: minutes each. inc: seconds added after every move. */
export const TIME_CONTROLS = [
  { id: 'none', name: 'No clock' },
  { id: '1+0', name: 'Bullet', base: 1, inc: 0 },
  { id: '2+1', name: 'Bullet', base: 2, inc: 1 },
  { id: '3+0', name: 'Blitz', base: 3, inc: 0 },
  { id: '3+2', name: 'Blitz', base: 3, inc: 2 },
  { id: '5+0', name: 'Blitz', base: 5, inc: 0 },
  { id: '5+3', name: 'Blitz', base: 5, inc: 3 },
  { id: '10+0', name: 'Rapid', base: 10, inc: 0 },
  { id: '15+10', name: 'Rapid', base: 15, inc: 10 },
  { id: '30+0', name: 'Classical', base: 30, inc: 0 },
];

export const timeControl = (id) => TIME_CONTROLS.find((t) => t.id === id) || TIME_CONTROLS[0];

/** What a time control means, in words. */
export function describeControl(t) {
  if (!t.base) return 'Take as long as you like.';
  const each = `${t.base} minute${t.base === 1 ? '' : 's'} each`;
  return t.inc
    ? `${t.name}: ${each}, plus ${t.inc} second${t.inc === 1 ? '' : 's'} back after every move.`
    : `${t.name}: ${each} for the whole game.`;
}

/** "4:05", or "0:09.3" in the last ten seconds. */
export function formatClock(ms) {
  ms = Math.max(0, ms);
  if (ms < 10000) {
    const tenths = Math.ceil(ms / 100);
    if (tenths < 100) return `0:0${Math.floor(tenths / 10)}.${tenths % 10}`;
  }
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** When a clock counts as low: 10 seconds in bullet, up to 30 in longer games. */
export const lowTime = (tc) => Math.min(30, Math.max(10, tc.base * 6)) * 1000;

/**
 * How long the coach takes over a move, in ms. It spends a small share of the
 * time it has left, so it speeds up as its clock runs down, and it never keeps
 * you waiting more than a few seconds in long games.
 */
export function coachThinkTime(left, tc, ply, random = Math.random) {
  const opening = ply < 12 ? 0.4 : 1;
  const share = (left / 35 + tc.inc * 700) * opening * (0.4 + random() * 1.2);
  return Math.max(Math.min(share, 5000, left / 4), Math.min(300, left / 4));
}

/**
 * Running out of time is only a draw if the other side could never checkmate,
 * however badly the game was played. internal.can_win in supabase/migrations
 * does the same for games with friends, so keep the two in step.
 */
export function canWinOnTime(chess, color) {
  const all = chess.board().flat().filter((p) => p && p.type !== 'k');
  const mine = all.filter((p) => p.color === color);
  const theirs = all.filter((p) => p.color !== color);
  if (mine.some((p) => 'pqr'.includes(p.type))) return true;
  // A lone knight needs one of their own pieces in the king's way. A queen won't do: she can always step in.
  if (mine.some((p) => p.type === 'n')) return mine.length > 1 || theirs.some((p) => p.type !== 'q');
  if (!mine.length) return false;
  // Only bishops: no mate if every piece left is a bishop on the same color of square, or a rook or queen of theirs.
  const shades = new Set(all.filter((p) => p.type === 'b').map((p) => chess.squareColor(p.square)));
  return shades.size > 1 || theirs.some((p) => 'pn'.includes(p.type));
}
