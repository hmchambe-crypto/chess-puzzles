// Checks the reading of Chess.com puzzle recordings from end to end, in a real browser.
//
//   node scripts/check_puzzle_shots.mjs            (needs Playwright: npm i -g playwright, or NODE_PATH set to it)
//
// It draws a made-up "Recent Puzzles" list that looks like the phone app's (day headings that stick,
// rating, moves, target / time, points, a tick or a cross), records the screen while scrolling it at
// changing speeds, and gives the recording to the app's import page. What the app saves must be the
// made-up list (a stray digit aside: see below). Then it adds two screenshots and pasted text that overlap what is
// saved, and checks nothing is counted twice. No real recording is used or kept in the repository.

import { createServer } from 'node:http';
import { readFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.gz': 'application/gzip', '.webmanifest': 'application/manifest+json' };

const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '') || 'index.html';
  try {
    const body = await readFile(join(ROOT, path));
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}/`;

// ---------- A made-up list ----------

let seed = 20261228;
const dice = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed % n; };
const puzzles = [];
const start = new Date(2026, 11, 28, 12);
for (let d = 0; puzzles.length < 150; d += 1 + dice(3)) {
  const day = new Date(start); day.setDate(start.getDate() - d);
  for (let k = 3 + dice(18); k > 0 && puzzles.length < 150; k -= 1) {
    const of = 1 + dice(4) + (dice(12) === 0 ? 5 : 0);
    const solved = dice(4) > 0;
    const target = 8 + dice(50);
    const mine = dice(40) === 0 ? 3600 : dice(15) === 0 ? 600 + dice(900) : 4 + dice(110);
    // As on Chess.com, the points follow the puzzle's rating: more for solving a hard one, less lost for missing it.
    const rating = 900 + dice(900);
    const change = solved ? 2 + Math.round((rating - 900) / 110) + dice(2) : -(16 - Math.round((rating - 900) / 90) - dice(2));
    puzzles.push({ day: day.getTime(), rating, got: solved ? of : dice(of), of, target, mine, change });
  }
}
const clock = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
const heading = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).toUpperCase();
const rowHtml = (p) => `<div class="row"><span class="r">${p.rating}</span><span class="m">${p.got}/${p.of}</span>
  <span class="t"><i>${clock(p.target)} /</i> <b>${clock(p.mine)}</b></span><span class="c ${p.change > 0 ? 'up' : 'down'}">${p.change > 0 ? '+' : ''}${p.change}</span><span class="box ${p.change > 0 ? 'up' : 'down'}"></span></div>`;
const listHtml = (list) => {
  let html = '', day = 0;
  for (const p of list) {
    if (p.day !== day) { html += `${day ? '</section>' : ''}<section><h4>${heading(p.day)}</h4>`; day = p.day; }
    html += rowHtml(p);
  }
  return `<!doctype html><meta name="viewport" content="width=device-width"><style>
    html { zoom: 1.5; }
    body { margin: 0; background: #262421; color: #fff; font: 15px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; }
    header { position: fixed; inset: 0 0 auto 0; height: 150px; background: #1f1e1b; z-index: 2; }
    header p { position: absolute; bottom: 14px; left: 20px; margin: 0; color: #aaa; }
    main { padding-top: 150px; }
    h4 { position: sticky; top: 150px; margin: 0; padding: 12px 14px; background: #1f1e1b; color: #9a9896; font-size: 12px; font-weight: 500; letter-spacing: .04em; z-index: 1; }
    .row { display: flex; align-items: center; height: 40px; padding: 0 12px 0 22px; }
    .r { width: 80px; } .m { width: 90px; text-align: center; } .t { flex: 1; text-align: center; } .t i { font-style: normal; color: #8b8987; } .t b { font-weight: 600; }
    .c { width: 44px; text-align: right; } .up { color: #81b64c; } .down { color: #c33; }
    .box { width: 19px; height: 19px; margin-left: 10px; border-radius: 3px; } .box.up { background: #81b64c; } .box.down { background: #c33; }
  </style><header><p>Rating &nbsp; Moves &nbsp; Target / My Time</p></header><main>${html}</section></main>`;
};

// ---------- Recording it ----------

const work = await mkdtemp(join(tmpdir(), 'puzzle-shots-'));
const browser = await chromium.launch();
const phone = { viewport: { width: 590, height: 1280 }, deviceScaleFactor: 2 };   // about what a phone's recording is once it has been shared
const filming = await browser.newContext({ ...phone, recordVideo: { dir: work, size: phone.viewport } });
const list = await filming.newPage();
await list.setContent(listHtml(puzzles));
await list.waitForTimeout(600);
// Flicks like a thumb's: off quickly, slowing down, a rest, then the next.
await list.evaluate(() => new Promise((done) => {
  const end = document.documentElement.scrollHeight - innerHeight;
  let speed = 0, rest = 0;
  const tick = () => {
    if (scrollY >= end - 1) return setTimeout(done, 700);
    if (rest > 0) rest -= 1;
    else if (speed < 1) speed = 14 + Math.random() * 18;
    else { scrollBy(0, speed); speed *= 0.975; if (speed < 1) rest = 20 + Math.random() * 30; }
    requestAnimationFrame(tick);
  };
  tick();
}));
await filming.close();
const recording = join(work, (await readdir(work)).find((f) => f.endsWith('.webm')));

// Two screenshots, the second starting inside the first.
const still = await browser.newContext(phone);
const shotPage = await still.newPage();
await shotPage.setContent(listHtml(puzzles));
const shots = [];
for (const y of [0, 600]) { await shotPage.evaluate((to) => scrollTo(0, to), y); shots.push(join(work, `shot-${y}.png`)); await shotPage.screenshot({ path: shots.at(-1) }); }
await still.close();

// ---------- Giving it to the app ----------

const problems = [];
const expect = (ok, what) => { if (!ok) problems.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };
// No service worker: on a first visit it reloads the page once it has taken over, which would cut a reading short.
const app = await (await browser.newContext({ viewport: { width: 820, height: 1180 }, serviceWorkers: 'block' })).newPage();
app.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
const openImport = async () => {
  await app.evaluate(async () => { window.sitePuzzles = await import('./js/site-puzzles.js'); });
  // A first visit asks for a starting rating before anything else.
  await app.waitForTimeout(800);
  if (await app.locator('#rating-sheet').isVisible()) await app.locator('#rating-close').click();
  await app.locator('[data-tab="progress"]').click();
  await app.locator('[data-act="import"]').first().click();
  await app.locator('#sp-files').waitFor({ state: 'attached' });
};
await app.goto(base);
await openImport();
const saved = () => app.evaluate(() => window.sitePuzzles.load());
const same = (a, b) => ['day', 'rating', 'got', 'of', 'target', 'mine', 'change'].every((k) => a[k] === b[k]);

const add = async (files) => {
  await app.setInputFiles('#sp-files', files);
  const watch = process.env.WATCH && setInterval(async () => console.log('     …', await app.locator('.sp-card').innerText().catch(() => '')), 5000);
  await app.locator('[data-sp="keep"]').waitFor({ timeout: 600000 }).finally(() => clearInterval(watch));
  const lead = await app.locator('.sp-card .lead').first().innerText();
  const warn = await app.locator('.sp-card .import-msg.bad').allInnerTexts();
  await app.locator('[data-sp="keep"]').click();
  await app.locator('.sp-card .import-msg.good').waitFor();
  return { lead, warn };
};

let t0 = Date.now();
const first = await add(recording);
console.log(`     recording read in ${((Date.now() - t0) / 1000).toFixed(1)} s: ${first.lead}${first.warn.length ? ` | ${first.warn.join(' | ')}` : ''}`);
let got = await saved();
// The test browser's recording is blurrier than a phone's and opens on a half-drawn frame, and the pace of the
// scrolling differs from run to run. So the very first row can be missed, and the red points, which video
// smears most, can come out a digit off (a 6 as an 8). The rest must be right in all but a row or two.
const key = (p, points = true) => ['day', 'rating', 'got', 'of', 'target', 'mine', ...(points ? ['change'] : [])].map((k) => p[k]).join(' ');
const count = (points) => { const have = new Set(got.map((p) => key(p, points))); return puzzles.filter((p) => !have.has(key(p, points))); };
const wrong = count(false), wrongPoints = count(true).filter((p) => !wrong.includes(p));
const readAs = (p) => got.filter((q) => q.rating === p.rating && q.target === p.target).map((q) => key(q)).join(' or ') || 'nothing';
expect(got.length <= puzzles.length && got.length >= puzzles.length - 1, `the recording gives ${puzzles.length} puzzles, or one fewer (got ${got.length})`);
expect(wrong.length <= 2, `rating, moves and both times are right in all but 2 of ${puzzles.length} at most (${wrong.length} this time${wrong.length ? `: ${wrong.map((p) => `${key(p)} read as ${readAs(p)}`).join('; ')}` : ''})`);
expect(wrongPoints.length <= 8, `the points are right in all but 8 at most (${wrongPoints.length} this time${wrongPoints.length ? `: ${wrongPoints.map((p) => `${key(p)} read as ${readAs(p)}`).join('; ')}` : ''})`);
expect(!got.some((p) => p.gap), 'no gaps are reported for a recording that could be followed');

t0 = Date.now();
const again = await add(shots);
got = await saved();
console.log(`     screenshots read in ${((Date.now() - t0) / 1000).toFixed(1)} s: ${again.lead}`);
expect(got.length <= puzzles.length, `screenshots of puzzles already saved add none twice (now ${got.length})`);

// On their own, the two overlapping screenshots give each puzzle once.
await app.evaluate(() => window.sitePuzzles.save([]));
await app.reload();
await openImport();
await add(shots);
got = await saved();
expect(got.length > 15 && got.every((p, i) => same(p, puzzles[i])), `two overlapping screenshots alone give the top of the list once, every number right (${got.length} puzzles)`);

// Pasted text that starts inside what's saved and runs past it.
const text = puzzles.slice(10, 60).map((p, i, all) => `${i === 0 || all[i - 1].day !== p.day ? `${heading(p.day)}\n` : ''}${p.rating}\t${p.got}/${p.of}\t${clock(p.target)} / ${clock(p.mine)}\t${p.change > 0 ? '+' : '−'}${Math.abs(p.change)}`).join('\n');
await app.locator('[data-sp="paste"]').click();
await app.fill('#sp-text', text);
await app.locator('[data-sp="read-text"]').click();
await app.locator('[data-sp="keep"]').click();
await app.locator('.sp-card .import-msg.good').waitFor();
got = await saved();
expect(got.length === 60 && got.every((p, i) => same(p, puzzles[i])), `pasted text is laid over what's saved (${got.length} puzzles)`);
expect(await app.locator('.sp-card .tile').count() === 6, 'the saved puzzles are shown in numbers');

await browser.close();
server.close();
await rm(work, { recursive: true, force: true });
if (problems.length) { console.error(`\n${problems.length} problem${problems.length === 1 ? '' : 's'}:\n- ${problems.join('\n- ')}`); process.exit(1); }
console.log('\nAll good.');
