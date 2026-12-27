// Every finished game the device knows about, kept in IndexedDB so there is
// room for thousands: games against the coach and friends, and games brought
// over from Chess.com or Lichess (js/importer.js). Nothing here is sent anywhere.
//
// One game:
//   { id, at: when it ended (ms), src: 'coach' | 'friend' | 'live' | 'chesscom' | 'lichess',
//     moves: [uci], color: the owner's side, 'w' or 'b', vs: the opponent's name,
//     result: 'win' | 'loss' | 'draw' }
// and, when they're known:
//   startFen (only if it isn't the usual one), white: { name, rating }, black: { name, rating },
//   speed: 'bullet' | 'blitz' | 'rapid' | 'classical' | 'daily', tc: '600+5', rated,
//   url, opening: { eco, name }, end: 'mate' | 'resign' | 'time' | 'draw' | 'abandon',
//   who: the username on that site whose games these are (not set for games played in this app)
// Ids of imported games start with 'cc-' (Chess.com) or 'li-' (Lichess).

const DB = 'knight-sky';
const STORE = 'games';

let opening = null;

function open() {
  opening ||= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore(STORE, { keyPath: 'id' });
      store.createIndex('at', 'at');
      store.createIndex('src', 'src');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('The game store is open somewhere else'));
  }).catch((err) => { opening = null; throw err; });
  return opening;
}

/** False where the browser has no IndexedDB, or won't open it (some private windows). */
export async function available() {
  if (typeof indexedDB === 'undefined') return false;
  return open().then(() => true, () => false);
}

async function tx(mode, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    let out;
    t.oncomplete = () => resolve(out);
    t.onerror = t.onabort = () => reject(t.error || new Error('The game store could not save'));
    out = work(t.objectStore(STORE));
  });
}

const matches = (g, { src, who }) => (!src || g.src === src) && (who === undefined || g.who === who);

/** Adds games, or replaces the ones with the same id. Resolves to how many were written. */
export async function putGames(list) {
  if (!list.length) return 0;
  await tx('readwrite', (store) => { for (const g of list) store.put(g); });
  return list.length;
}

export async function getGame(id) {
  let req;
  await tx('readonly', (store) => { req = store.get(id); });
  return req.result || null;
}

/**
 * Games, newest first. src and who narrow them down, `before` (ms) gives the
 * ones that ended earlier than that, and `limit` stops after that many.
 */
export async function listGames({ src, who, limit = Infinity, before } = {}) {
  const out = [];
  await tx('readonly', (store) => {
    const range = before === undefined ? null : IDBKeyRange.upperBound(before, true);
    const req = store.index('at').openCursor(range, 'prev');
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor || out.length >= limit) return;
      if (matches(cursor.value, { src, who })) out.push(cursor.value);
      cursor.continue();
    };
  });
  return out;
}

export async function countGames({ src, who } = {}) {
  if (who !== undefined) return (await listGames({ src, who })).length;
  let req;
  await tx('readonly', (store) => { req = src ? store.index('src').count(src) : store.count(); });
  return req.result;
}

export async function removeGame(id) {
  await tx('readwrite', (store) => { store.delete(id); });
}

/** Removes the games from one place (and of one username, if given). Resolves to how many went. */
export async function removeGames({ src, who }) {
  if (!src) throw new Error('removeGames needs a src');
  let gone = 0;
  await tx('readwrite', (store) => {
    const req = store.index('src').openCursor(IDBKeyRange.only(src));
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      if (matches(cursor.value, { src, who })) { cursor.delete(); gone += 1; }
      cursor.continue();
    };
  });
  return gone;
}
