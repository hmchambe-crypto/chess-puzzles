// Service worker: makes the app work offline.
// Everything is served from the cache first, and refreshed in the background,
// so a new version shows up the next time the app is opened
// (or right away, if nothing has been touched yet: see js/app.js).
// Bump VERSION when you want every device to drop its old cache.
const VERSION = 'v54';
const CACHE = `chess-puzzles-${VERSION}`;

// Not js/vendor/supabase.js: it's large and only needed online, so it's saved the first time it's used.
// The same goes for the big engine (js/vendor/stockfish*) and the sun's pictures (themes/sun, themes/pieces/*/sun):
// several megabytes that only Analyze and the sun view need, and for the text reader for screenshots (js/vendor/tesseract). The fetch handler below saves them on first use.
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'css/basics.css',
  'js/ahead.js',
  'js/analysis.js',
  'js/analyst.js',
  'js/app.js',
  'js/basics.js',
  'js/basics-mode.js',
  'js/badge-art.js',
  'js/badges.js',
  'js/board.js',
  'js/chess-util.js',
  'js/clock.js',
  'js/coach-ai.js',
  'js/coach.js',
  'js/daily.js',
  'js/live-coach.js',
  'js/desktop-update.js',
  'js/usage.js',
  'js/drills.js',
  'js/explain.js',
  'js/explorer.js',
  'js/famous.js',
  'js/effects.js',
  'js/endgame-mode.js',
  'js/endgame-tb.js',
  'js/endgame-worker.js',
  'js/endgames.js',
  'js/engine.js',
  'js/events.js',
  'js/engine-client.js',
  'js/engine-worker.js',
  'js/friends.js',
  'js/game-store.js',
  'js/games.js',
  'js/heads.js',
  'js/history.js',
  'js/import-page.js',
  'js/ocr.js',
  'js/puzzle-shots.js',
  'js/puzzle-times.js',
  'js/shot-digits.js',
  'js/shot-source.js',
  'js/site-puzzles.js',
  'js/site-puzzles-card.js',
  'js/importer.js',
  'js/insight.js',
  'js/leagues.js',
  'js/learn.js',
  'js/masters.js',
  'js/mic-worklet.js',
  'js/mic.js',
  'js/moon.js',
  'js/online.js',
  'js/openings.js',
  'js/opening-lessons.js',
  'js/opening-mode.js',
  'js/online-config.js',
  'js/pages.js',
  'js/play-stats.js',
  'js/session.js',
  'js/review.js',
  'js/skills.js',
  'js/speech.js',
  'js/desktop-voice.js',
  'js/speed.js',
  'js/squares.js',
  'js/star-arrows.js',
  'js/progress.js',
  'js/puzzle-maker.js',
  'js/orbit.js',
  'js/projection.js',
  'js/puzzles.js',
  'js/report.js',
  'js/sky.js',
  'js/sound.js',
  'js/statues/carve.js',
  'js/statues/gods.js',
  'js/statues/statue.js',
  'js/store.js',
  'js/study.js',
  'js/sunboard.js',
  'js/themes.js',
  'js/trends.js',
  'js/ufo.js',
  'js/sunbeam.js',
  'js/videos.js',
  'js/voice-moves.js',
  'js/video/dialog.js',
  'js/video/director.js',
  'js/video/export.js',
  'js/video/scene.js',
  'js/video/soundtrack.js',
  'js/vendor/chess.js',
  'js/vendor/mp4-muxer.js',
  'fonts/archivo-wide.woff2',
  'openings/openings.json',
  'puzzles/ahead.json',
  'puzzles/puzzles.json',
  'puzzles/videos.json',
  'themes/themes.json',
  'themes/effects/rock.webp',
  'themes/effects/ufo.webp',
  'icons/logo.png',
  'icons/favicon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
];

const PIECE_CODES = ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'];

// Every registered piece set, board and style gets cached too.
async function themeFiles() {
  try {
    const reg = await (await fetch('themes/themes.json', { cache: 'no-cache' })).json();
    // The Moon background's two pictures: without them it would fall back to plain stars offline.
    const files = ['themes/skies/moon.webp', 'themes/skies/moon-slopes.webp'];
    for (const p of reg.pieces || []) for (const c of PIECE_CODES) {
      files.push(`themes/pieces/${p.id}/${c}.${p.ext || 'svg'}`);
      if (p.turns && (c[1] !== 'P' || typeof p.turns === 'object')) files.push(`themes/pieces/${p.id}/turns/${c}.webp`);
    }
    for (const b of reg.boards || []) {
      const url = `themes/boards/${b.id}.json`;
      files.push(url);
      const { image } = await fetch(url, { cache: 'no-cache' }).then((r) => r.json()).catch(() => ({}));
      if (image) files.push(`themes/boards/${image}`);
    }
    for (const s of reg.styles || []) {
      const url = `themes/styles/${s.id}.json`;
      files.push(url);
      const { picture } = await fetch(url, { cache: 'no-cache' }).then((r) => r.json()).catch(() => ({}));
      if (picture) files.push(`themes/styles/${picture}`);
    }
    return files;
  } catch {
    return [];
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL.map((u) => new Request(u, { cache: 'no-cache' })));
    // Theme files are cached one by one so a single missing file doesn't break install.
    const extra = await themeFiles();
    await Promise.all(extra.map((u) => cache.add(new Request(u, { cache: 'no-cache' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('chess-puzzles-') && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  // The natural voice's model (about 95 MB, once it lives on this site) keeps its own saved copy, which outlives app updates: see js/natural-voice-worker.js.
  if (url.pathname.includes('/voice/')) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    const network = fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) cache.put(req, res.clone());
        return res;
      })
      .catch(() => null);
    if (cached) {
      event.waitUntil(network);
      return cached;
    }
    const res = await network;
    if (res) return res;
    if (req.mode === 'navigate') return (await cache.match('index.html')) || Response.error();
    return Response.error();
  })());
});

// ---------- "Your turn" notifications (sent by supabase/functions/play) ----------

self.addEventListener('push', (event) => {
  const data = event.data?.json() ?? {};
  event.waitUntil(self.registration.showNotification(data.title || 'Chess', {
    body: data.body || 'Something happened in your game.',
    icon: 'icons/icon-192.png',
    tag: data.match || undefined,  // a newer message about the same game replaces the old one
    data: { match: data.match },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const game = event.notification.data?.match;
  event.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (open) {
      if (game) open.postMessage({ type: 'open-game', game });
      return open.focus();
    }
    return self.clients.openWindow(game ? `./?game=${game}` : './');
  })());
});
