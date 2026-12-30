import { Chess } from './vendor/chess.js';
import { SunbeamBoard } from './sunbeam.js';
import { Orbit } from './orbit.js';
import * as themes from './themes.js';
import { moonPhase } from './moon.js';
import * as store from './store.js';
import { Progress, MIN_RATING, clampRating } from './progress.js';
import { loadPuzzles, allPuzzles, pickPuzzle, pickForSkill, ratingChange } from './puzzles.js';
import { Learn } from './learn.js';
import { explain, skillOf } from './skills.js';
import * as sessions from './session.js';
import * as pages from './pages.js';
import * as report from './report.js';
import { Badges } from './badges.js';
import { Leagues } from './leagues.js';
import * as gameStore from './game-store.js';
import { ImportPage } from './import-page.js';
import { ThinkClock, puzzleTimesHtml } from './puzzle-times.js';
import * as sitePuzzles from './site-puzzles.js';
import { SITES, ratingLines, importedRating } from './importer.js';
import { DrillMode } from './drills.js';
import { Explorer } from './explorer.js';
import { GameAnalyzer } from './games.js';
import { Analyst } from './analyst.js';
import { play, playMove, playUfo, setEnabled as setSoundEnabled, SOUND_LIST } from './sound.js';
import { CoachMode } from './coach.js';
import { loadOpenings } from './openings.js';
import { SquaresMode } from './squares.js';
import { AheadMode, loadAhead } from './ahead.js';
import { SpeedMode } from './speed.js';
import { dailyPuzzle, dailyDone, dailyStreak, dateWords, todayKey } from './daily.js';
import { OpeningMode, dueLines, leftLineHtml } from './opening-mode.js';
import { openingById, replies } from './study.js';
import { BasicsMode } from './basics-mode.js';
import { EndgameMode } from './endgame-mode.js';
import { FriendsMode } from './friends.js';
import { Heads } from './heads.js';
import { AnalysisMode } from './analysis.js';
import { HistoryMode } from './history.js';
import * as coachAI from './coach-ai.js';
import * as desktopVoice from './desktop-voice.js';
import { checkForUpdate } from './desktop-update.js';
import * as online from './online.js';
import { startCounting, showStats } from './usage.js';
import { materialHtml } from './insight.js';
import { drawPosition as drawPositionOn, positionMap, kingInCheckSquare, tryMove as tryMoveOn, uci } from './chess-util.js';

const $ = (id) => document.getElementById(id);

let state = store.load();
let chess = new Chess();
let puzzle = null;
let step = 0;          // index into puzzle.moves of the move the player must find
let graded = false;    // has this puzzle already counted toward the rating?
const thinkClock = new ThinkClock();   // how long the puzzle on the board has been thought about
let usedHint = false;
let hintLevel = 0;
let finished = false;
let puzzleRated = true;
let replay = false;    // going through a finished puzzle again (never changes the rating)
let run = 0;           // goes up on every start or reset, so older timers know to stop
let busy = false;      // opponent or solution moves are playing
let autoNextTimer = null;
let playerColor = 'w';
let mode = 'today';    // 'today' | 'practice' | 'puzzles' | 'drill' | 'squares' | 'ahead' | 'speed' | 'openings' | 'line' | 'basics' | 'lesson' | 'coach' | 'friends' | 'analysis' | 'sky' | 'progress' | 'badges' | 'leagues' | 'import'

let session = null;    // the practice going on (js/session.js), or null when playing freely
let freePlay = {};      // where the sun is while playing puzzles freely (see stepSun)
let stepBusy = false;  // the current step hasn't been answered yet
let practice = { shown: null, note: null };  // the open weak spot, and how the last session went
let skyShown = null;   // the star whose card is open
let ratingShown = null;  // the rating whose chart is open on the Progress page

/** Today shows its first puzzle ready to play, so the puzzle code runs there too. */
const onPuzzle = () => mode === 'puzzles' || mode === 'today';

/** The mode that plays whole games, if one is showing. */
const gameMode = () => ({ coach, friends, analysis })[mode];
/** Is this one of the screens under Play? */
const playPage = () => PAGES[mode].tab === 'play';

const realBoard = new SunbeamBoard($('board'), {
  pieceUrl: (code) => themes.pieceUrl(state.settings.pieces, code),
  pieceTurns: (code) => themes.pieceTurns(state.settings.pieces, code),
  destsFor: (sq) => {
    if (explorer.on) return explorer.destsFor(sq);
    if (mode === 'line') return openings.destsFor(sq);
    if (mode === 'speed') return speed.destsFor(sq);
    if (mode === 'lesson') return basics.destsFor(sq);
    if (mode === 'endgame') return endgames.destsFor(sq);
    if (gameMode()) return gameMode().destsFor(sq);
    if (!onPuzzle() || !puzzle || finished || busy) return [];
    const piece = chess.get(sq);
    if (!piece || piece.color !== chess.turn()) return [];
    return chess.moves({ square: sq, verbose: true }).map((m) => m.to);
  },
  onMove: (from, to) => {
    if (explorer.on) explorer.onMove(from, to);
    else if (mode === 'line') openings.onMove(from, to);
    else if (mode === 'speed') speed.onMove(from, to);
    else if (mode === 'lesson') basics.onMove(from, to);
    else if (mode === 'endgame') endgames.onMove(from, to);
    else if (gameMode()) gameMode().onMove(from, to);
    else if (onPuzzle()) onUserMove(from, to);
  },
  onTap: (sq) => {
    if (mode === 'squares') squares.onTap(sq);
    else if (mode === 'ahead') ahead.onTap(sq);
    else if (mode === 'drill') drills.onTap(sq);
    else if (mode === 'analysis') analysis.onTap(sq);
    else if (mode === 'lesson') basics.onTap(sq);
  },
  tapPiece: (sq) => mode === 'ahead' && ahead.stands(sq),
  // The show for captures (the sun's beam, or the UFO): quicker while a clock runs, and it makes its own sounds.
  hurry: () => (mode === 'coach' && coach.timed()) || mode === 'speed',
  onCapture: (event, info) => playUfo(state.settings.sound, event, info),
});

// Turns the 3D board. The view stays as it is until you straighten it.
const orbit = new Orbit(document.querySelector('.board-area'), realBoard, {
  keysOn: (e) => !isTyping(e) && !sheetOpen(),
  onChange: () => { $('straighten-btn').hidden = orbit.home; },
});

// Puzzle code keeps running (timers, animations) when another mode is open,
// so it talks to the board through this wrapper, which only passes calls on
// while the puzzle mode is showing.
const board = new Proxy(realBoard, {
  get(target, key) {
    const v = target[key];
    if (typeof v !== 'function') return v;
    return (...args) => (onPuzzle() || key === 'askPromotion' ? v.apply(target, args) : undefined);
  },
});

/** The sound of a move, timed for when the piece lands. Call it before drawing the move. */
function moveSound(m) {
  if (realBoard.takesSound(m)) return;  // a capture that gets a show
  playMove(state.settings.sound, m, realBoard.landingDelay(m));
}

/** A sound for something other than a move. One that follows a move waits for a capture's show to land. */
function eventSound(name, delay = 0) {
  if (state.settings.sound) play(name, delay && delay + realBoard.showLeft());
}

// Puzzle timers keep running behind the other modes, but shouldn't be heard there.
const puzzleSound = (m) => onPuzzle() && moveSound(m);
const puzzleEvent = (name, delay) => onPuzzle() && eventSound(name, delay);

function showStatus(title, sub = '', tone = '') {
  $('status-title').textContent = title;
  $('status-sub').textContent = sub;
  $('status').className = 'status ' + tone;
}

const learn = new Learn({
  getState: () => state,
  save: () => store.save(state),
  onChange: () => { $('day-streak').textContent = learn.streak(); badges?.checkSoon(); leagues?.tickSoon(); },
});

/** Badges (js/badges.js): looked at again after anything about the player's learning changes. */
let badges = null;
/** Leagues and XP (js/leagues.js): the day's starlight is banked after every change. */
let leagues = null;

function levelUp(id, level) {
  if (!level) return;
  pages.celebrate(id, level);
  if (level === 5) eventSound('win', 300);
}

/** The opening being played, at the bottom of the status card. '' hides it. */
function showOpening(html) {
  const el = $('opening');
  el.hidden = !html;
  if (el.innerHTML !== html) el.innerHTML = html;
}

const heads = new Heads({
  getSettings: () => state.settings,
  save: () => store.save(state),
  board: realBoard,
  onPick: () => friends.sendStatue(),
});

/** The strong engine. The analysis board uses it, and so does the coach when it makes puzzles from finished games. */
const analyst = new Analyst();

const ctx = {
  learn,
  analyst,
  heads,
  levelUp,
  board: realBoard,
  get state() { return state; },
  save: () => store.save(state),
  setStatus: showStatus,
  setOpening: showOpening,
  playSound: moveSound,
  playEvent: eventSound,
  ratings: { get: (kind) => friends.rating(kind), coachGame: (game) => friends.coachGame(game).then((done) => { noteRatings(); return done; }) },
  ratingsLoaded: () => {
    noteRatings();
    if (mode === 'coach') coach.renderSetup();
    else if (mode === 'today' && puzzlesReady) renderToday();  // games with friends waiting for a move
    else if (mode === 'progress') renderProgress();
  },
  // A live game against a friend has started, or a friend asks for one. A game on the coach's clock isn't interrupted.
  openLive: (id) => {
    if (mode === 'coach' && coach.timed()) return false;
    friends.openLink({ game: id });
    setMode('friends');
    return true;
  },
  accountDeleted: () => { progress.forgetAccount(); learn.forgetAccount(); },
  iconUrl: (code) => themes.iconUrl(state.settings.pieces, code),
  // Practice sessions
  stepDone: (kind, ok) => stepDone(ok),
  next: () => nextStep(),
  answered: (id, ok) => {
    stepSun();
    levelUp(id, learn.practice(id, ok ? 'win' : 'loss', { src: 'drill' }));
    stepDone(ok);
  },
  // Finished games
  gameOver: (game) => { keepGame(game); games.add(game); badges.gameOver(game); },
  gameReopened: (id) => { state.library = (state.library || []).filter((g) => g.id !== id); games.remove(id); gameStore.removeGame(id).catch(() => {}); },
  finishedGames,
  analyze: (game) => {
    analysis.open(game);
    if (game.flip) { analysis.flipped = true; analysis.save(); }  // someone else's game, seen from their side
    setMode('analysis');
    if (game?.id && game.result && !game.flip) learn.feat('reviewed', game.id);
  },
  // The Games screen
  gameList,
  openGames: () => setMode('history'),
  openFriends: () => setMode('friends'),
  restBoard: () => showBoardAtRest(),
  signedIn: async () => online.available && online.remembered() && Boolean(await online.userId().catch(() => null)),
  friendsList: async () => { if (!friends.data) await friends.refresh({ quiet: true }); return friends.data?.friends || []; },
  lesson: (id) => ({ found: games.summary(id), progress: games.waiting(id) ? games.progress.get(id) || 0 : null, opening: openingNote(id) }),
  // A coach game that practices an opening: the coach's next move from its lines, or null once the game has left them.
  bookReply: (id, moves) => {
    const o = openingById(id);
    const list = o ? replies(o, moves) : [];
    return list[Math.floor(Math.random() * list.length)] || null;
  },
  tryAgain: (id, home) => tryAgain(id, home),
};

/** Games that weren't played here: brought over from another site, or pasted on the analysis board. */
const imported = (id) => Object.values(SITES).some((s) => String(id).startsWith(s.prefix));
const played = (g) => g.result && !imported(g.id) && !String(g.id).startsWith('pasted-');

/** A finished game as the game store keeps it (js/game-store.js). Games with friends have ids from the server. */
const storeRecord = ({ id, startFen, moves, color, vs, result, at }) => ({
  id, at, src: vs === 'the coach' ? 'coach' : 'friend', moves, color, vs, result,
  ...(startFen && startFen !== new Chess().fen() ? { startFen } : {}),
});

/** Finished games are kept on the device, newest first: the latest 60 for the analysis board, and all of them in the game store. */
function keepGame({ id, startFen, moves, color, vs, result }) {
  if (imported(id)) return;  // already in the game store, with more about it
  const game = { id, startFen, moves, color, vs, result, at: Date.now() };
  state.library = [game, ...(state.library || []).filter((g) => g.id !== id)].slice(0, 60);
  store.save(state);
  if (played(game)) gameStore.putGames([storeRecord(game)]).catch(() => {});
}

/** Games finished before the game store existed are copied into it, once. */
async function fillGameStore() {
  if (state.stored || !(await gameStore.available())) return;
  await gameStore.putGames((state.library || []).filter(played).map(storeRecord));
  state.stored = true;
  store.save(state);
}

/** Games that can be opened on the analysis board. Games with friends only show up once they're over. */
function finishedGames() {
  const all = new Map();
  for (const g of [coach.forAnalysis(), ...friends.finished(), ...(state.library || [])]) if (g && !all.has(g.id)) all.set(g.id, g);
  const words = { win: 'You won', loss: 'You lost', draw: 'Draw' };
  return [...all.values()].sort((a, b) => b.at - a.at).slice(0, 60).map((g) => ({
    ...g, title: `You against ${g.vs}`,
    note: [words[g.result] || 'Still going', `${Math.ceil(g.moves.length / 2)} moves`, g.result && new Date(g.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })].filter(Boolean).join(' · '),
  }));
}

/**
 * This device's finished games for the Games screen, newest first: { games, more }.
 * A game is { id, at, src: 'coach' | 'friend' | …, startFen, moves, color, vs, result }.
 * src narrows it to one kind, before to games that ended earlier than that time.
 */
async function gameList({ src, limit = 30, before } = {}) {
  const all = new Map();
  // The game store has every finished game, also the ones brought over from Chess.com or Lichess.
  const kept = await gameStore.listGames({ src, before, limit: limit + 1 }).catch(() => []);
  for (const g of kept) all.set(g.id, g);
  // Games the store may not have yet: finished on another device, or before the store existed.
  for (const g of [coach.forAnalysis(), ...friends.finished(), ...(state.library || [])]) {
    if (!g?.result || all.has(g.id)) continue;
    const game = { ...g, src: g.src || (g.vs === 'the coach' ? 'coach' : 'friend') };
    if ((!src || game.src === src) && (!before || game.at < before)) all.set(g.id, game);
  }
  const games = [...all.values()].sort((a, b) => b.at - a.at);
  return { games: games.slice(0, limit), more: games.length > limit };
}

/** For the card after a game: where it left an opening the player is learning. */
function openingNote(id) {
  const g = [coach.forAnalysis(), ...friends.finished(), ...(state.library || [])].find((x) => x?.id === id);
  if (!g || (g.startFen && g.startFen !== new Chess().fen())) return '';
  return leftLineHtml(g.moves, g.color, learn);
}

/** The game rating that opening suggestions go by: the one typed in, or else a rating earned here. */
function gameRating() {
  const typed = learn.openings.rating;
  if (typed) return { rating: typed, here: null };
  const here = ['rapid', 'blitz', 'classical', 'daily', 'bullet'].find((k) => friends.rating(k) !== null);
  // Failing that, the rating from games brought over from Chess.com or Lichess.
  return { rating: here ? friends.rating(here) : importedRating(state.imports), here: here || null };
}

const coach = new CoachMode(ctx);
const squares = new SquaresMode(ctx);
const friends = new FriendsMode(ctx);

leagues = new Leagues({
  learn,
  onLevel: (level, title) => badges.note({ custom: { art: 'starburst', kicker: 'Level up', title: `Level ${level} · ${title}`, text: 'Your starlight keeps adding up' }, open: () => { session = null; stepBusy = false; setMode('leagues'); } }),
});

badges = new Badges({
  learn,
  getState: () => state,
  // The best of the ratings earned here and the ones brought over from Chess.com or Lichess.
  gameRating: () => Math.max(0, ...['daily', 'bullet', 'blitz', 'rapid', 'classical'].map((k) => friends.rating(k) || 0),
    ...Object.values(state.imports || {}).flatMap((sum) => Object.values(sum?.now || {})).filter(Number.isFinite)),
  open: () => { session = null; stepBusy = false; setMode('badges'); },
  sound: () => eventSound('win'),
});
const analysis = new AnalysisMode(ctx);
const pastGames = new HistoryMode(ctx);
const explorer = new Explorer({ board: realBoard, playSound: moveSound });
const drills = new DrillMode({ ...ctx, explorer });
const ahead = new AheadMode({ ...ctx, explorer });
const speed = new SpeedMode({ ...ctx, puzzles: allPuzzles, review: (p) => startSession(sessions.reviewSession(p, 'speed')) });
const openings = new OpeningMode({
  ...ctx,
  gameRating,
  openLine: () => { session = null; stepBusy = false; setMode('line'); },
  openPage: () => setMode('openings'),
  restBoard: () => showBoardAtRest(),
  explore: (from) => { session = null; analysis.explore(from); setMode('analysis'); },
  playOpening: (o) => {
    if (coach.playing()) return false;
    session = null;
    setMode('coach');
    coach.newGame({ book: o.id, side: o.side });
    return true;
  },
});
const endgames = new EndgameMode({
  ...ctx,
  gameRating,
  openLesson: () => { session = null; stepBusy = false; setMode('endgame'); },
  openPage: () => setMode('endgames'),
  restBoard: () => showBoardAtRest(),
});
// The lessons for new players. `go` opens another part of the app by the name of its button (see `act`).
const basics = new BasicsMode({
  ...ctx,
  openLesson: () => { session = null; stepBusy = false; setMode('lesson'); },
  openPage: () => setMode('basics'),
  restBoard: () => showBoardAtRest(),
  can: (name) => name === 'coach' || Boolean(act[name]),
  go: (name) => { session = null; if (name === 'coach') setMode('coach'); else act[name]?.(); },
});
const importPage = new ImportPage({
  get state() { return state; },
  save: () => store.save(state),
  setStatus: showStatus,
  study: (game) => games.add({ id: game.id, startFen: game.startFen, moves: game.moves, color: game.color, vs: game.vs, result: game.result, at: game.at }),
  waiting: (id) => games.waiting(id),
  analyze: (g) => {
    const won = g.result === 'draw' ? '1/2-1/2' : (g.result === 'win') === (g.color === 'w') ? '1-0' : '0-1';
    analysis.open({ title: `You against ${g.vs}`, startFen: g.startFen, moves: g.moves, me: g.color, id: g.id, pasted: { white: g.white?.name || '', black: g.black?.name || '', result: won } });
    setMode('analysis');
  },
  openGames: () => setMode('history'),
  changed: () => { ratingShown = null; },  // the Progress page opens on the rating that just came over
});
const games = new GameAnalyzer({
  getState: () => state,
  save: () => store.save(state),
  learn,
  analyst,
  busy: () => mode === 'coach' && coach.timed(),
  onProgress: () => {
    if (mode === 'coach') coach.renderLesson();
    else if (mode === 'friends') friends.lessonChanged();
    else if (mode === 'analysis') analysis.lessonChanged();
    else if (mode === 'practice') renderPractice();
  },
});
loadOpenings().then((ok) => ok && gameMode()?.openingsLoaded());
const progress = new Progress({
  getState: () => state,
  save: () => store.save(state),
  onChange: () => { updateStats(); noteRatings(); },
});

// ---------- Rendering helpers ----------

function drawPosition(move) {
  board.setPosition(positionMap(chess), move);
  board.setMarks({
    last: move ? [move.from, move.to] : [],
    check: kingInCheckSquare(chess),
    hint: [],
  });
  drawMaterial();
}

/** Puts the board back to an earlier position, without it looking like a new move. */
function redrawPosition() {
  const last = lastMove();
  board.setPosition(positionMap(chess));
  board.setMarks({
    last: last ? [last.from, last.to] : [],
    check: kingInCheckSquare(chess),
    hint: [],
    wrong: [],
    right: [],
  });
  drawMaterial();
}

/** Captured pieces under the board, counting the ones taken before the puzzle began. */
function drawMaterial() {
  if (!onPuzzle()) return;
  $('mat-me').innerHTML = materialHtml(chess, playerColor, 'You', ctx.iconUrl);
  $('mat-coach').innerHTML = materialHtml(chess, playerColor === 'w' ? 'b' : 'w', 'Opponent', ctx.iconUrl);
}

let puzzleStatus = ['Loading puzzles…', '', ''];
function setStatus(title, sub = '', tone = '') {
  puzzleStatus = [title, sub, tone];
  if (mode === 'puzzles') showStatus(title, sub, tone);
  else if (mode === 'today') todayStatus();
}

function colorName(c) {
  return c === 'w' ? 'White' : 'Black';
}

function updateStats(delta) {
  const r = $('rating');
  r.textContent = state.rating;
  if (delta) {
    r.classList.remove('up', 'down');
    r.classList.add(delta > 0 ? 'up' : 'down');
    setTimeout(() => r.classList.remove('up', 'down'), 1500);
  }
  $('streak').textContent = state.streak;
  $('solved-count').textContent = state.solved;
  $('failed-count').textContent = state.failed;
  $('best-streak').textContent = state.bestStreak;
  $('start-card').hidden = state.started;
  $('start-now').textContent = state.rating;
  $('start-keep').textContent = `Keep ${state.rating}`;
  renderSaved();
  $('history').innerHTML = state.history
    .map((h) => `<span class="${h.delta > 0 ? 'plus' : 'minus'} ${h.result}" title="Puzzle ${h.rating}${h.result === 'assist' ? ', solved with a hint' : ''}">${h.delta > 0 ? '+' : ''}${h.delta}</span>`)
    .join('');
}

function updateButtons() {
  $('hint-btn').disabled = !puzzle || finished || busy;
  $('solution-btn').disabled = !puzzle || finished || busy;
  // Step 1 is the player's first move, so there is nothing to go back to yet.
  $('restart-btn').disabled = !puzzle || step <= 1;
  // Once it's over, the explorer's Reset goes back without solving it again.
  $('restart-btn').textContent = finished ? 'Redo' : 'Reset';
  $('restart-btn').setAttribute('aria-label', finished ? 'Solve this puzzle again' : 'Reset to the original position');
  const last = session && session.data.i >= session.data.steps.length;
  $('next-btn').innerHTML = !(finished || replay) ? 'Skip' : last ? 'Finish' : `Next<span class="long">${session ? '' : ' puzzle'}</span>`;
  $('next-btn').classList.toggle('primary', finished || replay);
}

/** What the puzzle was about, once it's over. */
function showInfo(show) {
  $('info').hidden = !show;
  if (!show || !puzzle) return;
  const { name, why, tip } = explain(puzzle);
  $('why-name').textContent = name;
  $('why-text').textContent = why;
  $('why-tip').textContent = tip;
  const back = learn.comesBack(puzzle.id);
  $('why-back').textContent = back ? `This one comes back ${back}.` : '';
  $('why-back').hidden = !back;
  $('why-source').hidden = Boolean(puzzle.own);
  $('puzzle-rating').textContent = puzzle.rating;
  $('lichess-link').href = `https://lichess.org/training/${puzzle.id}`;
}

// ---------- The sun during practice ----------

// In a game the sun follows the moves. Puzzles come from all over a game, so
// there it would swing about. Instead it starts afresh with each session, and
// goes one step for each guess and one for each new puzzle or question.

/** Where the sun of this practice is kept. Today's is saved, so it carries on after a break. */
const sunOf = () => (session ? session.data : freePlay);

const placeSun = () => realBoard.setMoves(sunOf().sun || 0);

function stepSun() {
  sunOf().sun = (sunOf().sun || 0) + 1;
  placeSun();
}

/** A puzzle or question comes up. The first one leaves the sun at its start, and one that was up already doesn't count again. */
function sunForStep() {
  const { data } = session;
  if (data.sunStep !== undefined && data.sunStep !== data.i) data.sun = (data.sun || 0) + 1;
  data.sunStep = data.i;
  placeSun();
}

// ---------- Puzzle flow ----------

function tryMove(move) {
  return tryMoveOn(chess, move);
}

function applyUci(u) {
  return tryMove({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** A pause after a move that was just drawn. It starts once a capture's show has landed. */
const waitAfterMove = (ms) => wait(ms + realBoard.showLeft());

/** opts.rated: does the result move the puzzle rating? Only the first try at a new puzzle does. */
async function startPuzzle(p, { rated = true } = {}) {
  explorer.close();
  clearTimeout(autoNextTimer);
  const r = ++run;
  puzzle = p;
  puzzleRated = rated && !p.own;
  step = 1;
  graded = false;
  usedHint = false;
  hintLevel = 0;
  finished = false;
  replay = false;
  busy = true;
  chess = new Chess(p.fen);
  // The first move in the data is the opponent's; the player has the other color.
  playerColor = chess.turn() === 'w' ? 'b' : 'w';
  board.setOrientation(playerColor);
  drawPosition(null);
  board.setMarks({ wrong: [], right: [] });
  board.setInteractive(false);
  showInfo(false);
  setStatus('Get ready…', `You play ${colorName(playerColor)}`);
  updateButtons();

  await wait(700);
  if (run !== r) return;
  const m = applyUci(p.moves[0]);
  puzzleSound(m);
  drawPosition(m);
  busy = false;
  board.setInteractive(true);
  setStatus('Your turn', prompt(), 'turn');
  updateButtons();
  thinkClock.start();
}

function prompt() {
  const find = `Find the best move for ${colorName(playerColor)}.`;
  if (puzzle.own) return `From your game against ${puzzle.own.vs}. ${find}`;
  if (puzzle.daily) return `${puzzle.daily === todayKey() ? 'Today’s puzzle' : `The puzzle of ${dateWords(puzzle.daily)}`}, the same for everyone. ${find}`;
  return puzzleRated ? find : `You missed this one before. ${find}`;
}

/** Back to the position the puzzle started from, during or after solving it. */
function restartPuzzle() {
  if (!puzzle || step <= 1) return;
  explorer.close();
  clearTimeout(autoNextTimer);
  run += 1;
  replay = replay || finished;
  finished = false;
  busy = false;
  step = 1;
  hintLevel = 0;
  board.cancelPromotion();
  chess = new Chess(puzzle.fen);
  applyUci(puzzle.moves[0]);
  board.clearUserShapes();
  redrawPosition();
  board.setInteractive(true);
  setStatus('Original position', `Find the best move for ${colorName(playerColor)}.${replay ? " Your rating won't change." : ''}`, 'turn');
  updateButtons();
}

async function onUserMove(from, to) {
  if (!puzzle || finished || busy) return;
  if (mode === 'today') setMode('puzzles');  // playing the first move starts today's session
  const p = puzzle;
  const r = run;
  const piece = chess.get(from);
  let promotion;
  if (piece?.type === 'p' && (to[1] === '8' || to[1] === '1')) {
    promotion = await board.askPromotion(piece.color);
    if (run !== r) return;
    if (!promotion) {
      drawPosition(lastMove());
      return;
    }
  }
  const m = tryMove({ from, to, promotion });
  if (!m) {
    drawPosition(lastMove());
    return;
  }
  const expected = p.moves[step];
  const isLast = step === p.moves.length - 1;
  // Like Lichess, any move that gives checkmate counts on the final move.
  const correct = uci(m) === expected || (isLast && (chess.isCheckmate() || Boolean(p.ok?.includes(uci(m)))));

  puzzleSound(m);
  drawPosition(m);
  stepSun();

  if (!correct) {
    busy = true;
    board.setInteractive(false);
    board.setMarks({ wrong: [m.to] });
    puzzleEvent('wrong', 420);
    if (!graded) grade('loss');
    setStatus("That's not it", 'Try again, or tap Solution to see the answer.', 'bad');
    updateButtons();
    await waitAfterMove(800);
    if (run !== r) return;
    chess.undo();
    redrawPosition();
    busy = false;
    board.setInteractive(true);
    updateButtons();
    return;
  }

  step += 1;
  board.setMarks({ right: [m.to] });
  hintLevel = 0;
  if (step >= p.moves.length) return finish(true);

  setStatus('Good move!', 'Keep going…', 'good');
  busy = true;
  board.setInteractive(false);
  updateButtons();
  await waitAfterMove(550);
  if (run !== r) return;
  const reply = applyUci(p.moves[step]);
  step += 1;
  puzzleSound(reply);
  board.setMarks({ right: [] });
  drawPosition(reply);
  busy = false;
  if (step >= p.moves.length) return finish(true);
  board.setInteractive(true);
  setStatus('Your turn', 'Find the next move.', 'turn');
  updateButtons();
}

// chess.js history lets us re-draw the last-move highlight after an undo.
function lastMove() {
  const h = chess.history({ verbose: true });
  return h[h.length - 1] || null;
}

function grade(result) {
  graded = true;
  // How long it took is kept with the result (only counted on the Progress page: it moves no rating).
  levelUp(skillOf(puzzle), learn.puzzleDone(puzzle, result, Date.now(), thinkClock.stop()));
  if (puzzle.daily) dailyDone(learn, puzzle.daily, result);
  stepDone(result !== 'loss');
  if (!puzzleRated) return 0;
  const delta = ratingChange(state, puzzle, result);
  progress.record({ kind: 'result', id: puzzle.id, result, delta, rating: puzzle.rating });
  noteRatings();
  updateStats(delta);
  return delta;
}

function finish(solved) {
  finished = true;
  busy = false;
  board.setInteractive(false);
  let delta = null;
  if (!graded) delta = grade(usedHint ? 'assist' : 'win');
  if (solved) puzzleEvent('solved', chess.isCheckmate() ? 1300 : 480);
  const last = state.history[0];
  if (!replay) learn.countDay();
  if (replay) {
    setStatus(solved ? 'Solved again' : 'Solution shown', "Your rating didn't change.", solved ? 'good' : '');
  } else if (!puzzleRated) {
    setStatus(solved ? (delta === null || usedHint ? 'Solved in the end' : 'Solved!') : 'Solution shown', puzzle.daily ? dailyNote() : 'This one doesn’t change your rating.', solved ? 'good' : 'bad');
  } else if (solved && delta !== null) {
    const sign = delta > 0 ? '+' : '';
    setStatus(usedHint ? 'Solved with a hint' : 'Solved!', `Rating ${sign}${delta} · ${state.streak} in a row`, 'good');
  } else if (solved) {
    setStatus('Solved', `This one counted as missed (${last.delta}).`, 'good');
  } else {
    setStatus('Solution shown', `Rating ${last?.delta ?? ''}`, 'bad');
  }
  showInfo(true);
  updateButtons();
  explorePuzzle();
  // On a phone the explanation starts below the screen.
  if (mode === 'puzzles') $('info').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  if (state.settings.autoNext && solved && !replay) {
    autoNextTimer = setTimeout(nextPuzzle, 1500 + realBoard.showLeft());
  }
}

/** Under a finished daily puzzle: how many days in a row it has been played. */
function dailyNote() {
  const days = dailyStreak(learn);
  return `The daily puzzle doesn’t change your rating.${days > 1 ? ` ${days} days in a row.` : ''}`;
}

/** A finished puzzle can be stepped through, and other moves tried in it. */
function explorePuzzle() {
  if (mode !== 'puzzles' || !finished) return;
  explorer.open({
    fen: puzzle.fen,
    // The moves on the board, because another checkmate counts as solving it too.
    line: chess.history({ verbose: true }).map(uci),
    base: 1,
    at: chess.history().length,
    color: playerColor,
    onUse: () => clearTimeout(autoNextTimer),
  });
}

function showHint() {
  if (!puzzle || finished || busy) return;
  usedHint = true;
  const u = puzzle.moves[step];
  hintLevel = Math.min(2, hintLevel + 1);
  const hintSquares = hintLevel === 1 ? [u.slice(0, 2)] : [u.slice(0, 2), u.slice(2, 4)];
  board.setMarks({ hint: hintSquares });
  setStatus('Hint', hintLevel === 1 ? 'Move this piece. Tap Hint again to see where.' : 'Move here.', 'turn');
}

async function showSolution() {
  if (!puzzle || finished || busy) return;
  const p = puzzle;
  const r = run;
  if (!graded) grade('loss');
  busy = true;
  board.setInteractive(false);
  updateButtons();
  setStatus('Showing solution…', '', 'bad');
  while (step < p.moves.length) {
    await waitAfterMove(700);
    if (run !== r) return;
    const m = applyUci(p.moves[step]);
    step += 1;
    puzzleSound(m);
    drawPosition(m);
  }
  finish(false);
}

function nextPuzzle() {
  if (session) return nextStep();
  if (!puzzle) return;
  // Skipping an unfinished, ungraded puzzle doesn't change the rating.
  stepSun();
  startPuzzle(pickPuzzle(state, learn.focus(2)));
}

// ---------- Practice sessions ----------

function startSession(next) {
  session = next;
  practice.note = null;
  if (sessions.isDone(session)) return endSession();
  runStep();
}

/** Free play: one puzzle after another, for as long as you like. */
function playFreely() {
  session = null;
  freePlay = {};
  placeSun();
  startPuzzle(pickPuzzle(state, learn.focus(2)));
  setMode('puzzles');
}

function tryAgain(id, home) {
  const p = learn.d.back[id]?.p;
  if (p) startSession(sessions.lessonSession(p, home));
}

/** The puzzle for a step, or null for steps that aren't one. */
function puzzleFor(s) {
  if (s.k === 'own') return s.p;
  if (s.k === 'new') return pickForSkill(state, s.s);
  if (s.k !== 'back') return null;
  // Comebacks solved in this session are no longer due, but missed ones shouldn't repeat right away.
  session.tried ||= new Set();
  const next = learn.comebacks().find((b) => !session.tried.has(b.p.id));
  if (next) session.tried.add(next.p.id);
  return next?.p || null;
}

/** The opening line for a step: one that is due and hasn't come up in this session. peek: only look. */
function lineFor(peek) {
  session.linesTried ||= new Set();
  const id = dueLines(learn).find((x) => !session.linesTried.has(x));
  if (id && !peek) session.linesTried.add(id);
  return id || null;
}

/** Gets the current step ready. preview: only puts a puzzle on the board, for the Today page. */
function runStep({ preview = false } = {}) {
  let s, p, line;
  const ready = () => {
    s = sessions.stepOf(session);
    p = s && puzzleFor(s);
    line = s?.k === 'line' ? lineFor(preview) : null;
  };
  ready();
  while (s && ((s.k === 'back' && !p) || (s.k === 'line' && !line))) {  // fewer left than planned
    session.data.i += 1;
    ready();
  }
  if (!s) return preview ? undefined : endSession();
  stepBusy = true;
  previewed = Boolean(p);
  sunForStep();
  if (p) {
    startPuzzle(p, { rated: s.k === 'new' });
    if (!preview) setMode('puzzles');
  } else if (line) {
    if (!preview) { setMode('line'); openings.begin(line, { stage: 'memory', session: true }); }
  } else if (!preview) {
    setMode(s.k);
    if (s.k === 'drill') drills.ask(s.s);
    else squares.startStep(s.s);
  }
  renderSession();
}

/** The current step has its answer. Returns whether there is a session it belongs to. */
function stepDone(ok) {
  if (!session || !stepBusy) return false;
  stepBusy = false;
  session.data.i += 1;
  if (ok) session.data.right += 1;
  store.save(state);
  renderSession();
  return true;
}

function nextStep() {
  if (!session) return mode === 'squares' ? squares.idle() : nextPuzzle();
  if (stepBusy) session.data.i += 1;  // skipped
  stepBusy = false;
  store.save(state);
  runStep();
}

/** Back to where the session was started from, with a word on how it went. */
function endSession({ stopped = false } = {}) {
  const { home, skill: id, title, kind, data } = session;
  session = null;
  stepBusy = false;
  if (kind === 'today') return setMode('today');
  if (data.i && kind !== 'daily' && !['coach', 'friends', 'analysis'].includes(home)) {
    const squares = data.steps[0].k === 'squares';
    practice.note = { title, text: squares ? 'Round done.' : `${data.right} of ${data.i} right.`, again: stopped ? null : id };
  }
  setMode(home === 'sky' ? 'sky' : home);
}

function renderSession() {
  const show = Boolean(session) && ['puzzles', 'drill', 'squares', 'line'].includes(mode);
  $('session-bar').hidden = !show;
  if (!show) return;
  const { i, steps } = session.data;
  const n = Math.min(steps.length, i + (stepBusy ? 1 : 0));
  $('session-title').textContent = session.title;
  $('session-count').textContent = steps.length > 1 ? `${n} of ${steps.length}` : '';
  $('session-stop').hidden = i >= steps.length;
  $('session-progress').value = i / steps.length;
  $('session-progress').hidden = steps.length < 2;
  $('sq-next').textContent = i >= steps.length ? 'Finish' : 'Next';
  updateButtons();
}

// ---------- Today, Practice and My sky ----------

function todayStatus() {
  if (!session || sessions.isDone(session)) return showStatus('Today', 'All done. Come back tomorrow, or keep going.', 'good');
  const left = sessions.parts(session, learn).reduce((sum, p) => sum + (p.done < p.count ? p.minutes : 0), 0);
  showStatus(session.data.i ? 'Today' : `Today, about ${left} minutes`, puzzle && !busy && !finished && stepBusy ? `${prompt()} Play it on the board to begin.` : 'A bit of everything you need most.', 'turn');
}

/** Games waiting for a move, for cards on the Today page. */
function waitingGames() {
  const list = friends.waiting().map((g) => ({ ...g, act: 'friend-game' }));
  if (coach.playing()) list.push({ title: 'Your game with the coach', note: `Move ${Math.floor(state.coach.game.moves.length / 2) + 1}`, act: 'coach-game' });
  const start = basics.todayCard(!state.started && !state.games);
  if (start) list.unshift(start);
  list.push({ title: 'Openings', note: openings.nextNote(), act: 'openings' });
  list.push({ title: 'Endgames', note: endgames.nextNote(), act: 'endgames' });
  return list;
}

function enterToday() {
  $('today-panel').hidden = false;
  const now = sessions.today(state, learn, dueLines(learn).length);
  if (session?.kind !== 'today' || session.data !== now.data) { session = now; stepBusy = false; }
  if (!puzzlesReady) return showStatus('Today', 'Loading puzzles…', '');
  // The next step's puzzle is on the board already, unless the one there is still being solved.
  if (!stepBusy || !puzzle || !previewed) {
    puzzle = null;
    runStep({ preview: true });
  }
  if (puzzle) showPuzzle();
  else showBoardAtRest();
  todayStatus();
  renderToday();
}

const renderToday = () => {
  pages.renderToday({ session, learn, games: waitingGames() });
  $('today-panel').insertAdjacentHTML('afterbegin', leagues.eventHtml());  // a bonus day in the real sky (js/events.js)
};

let puzzlesReady = false;
let previewed = false;  // is the puzzle on the board the current step of today's session?

/** The starting position, for pages without a position of their own. */
function showBoardAtRest() {
  drawPositionOn(realBoard, new Chess(), null, { wrong: [], right: [] });
  realBoard.setOrientation('w');
  realBoard.setInteractive(false);
  $('mat-me').innerHTML = $('mat-coach').innerHTML = '';
}

function renderPractice() {
  const list = pages.weakList(learn);
  if (practice.shown !== '' && !list.some((w) => w.id === practice.shown)) practice.shown = list[0].id;
  const waiting = games.queue.length;
  pages.renderPractice({
    learn, state, shown: practice.shown, note: practice.note,
    studying: waiting ? `Looking through ${waiting === 1 ? 'your last game' : `your last ${waiting} games`} for more…` : '',
    openings: openings.nextNote(),
    basics: basics.note(),
    endgames: endgames.nextNote(),
  });
  showStatus('Your weak spots', learn.weakSpots().length ? summary() : 'Nothing found yet. These are good ones to start with.', '');
  const example = list.find((w) => w.id === practice.shown)?.example;
  if (!example) return showBoardAtRest();
  realBoard.setOrientation(example.fen.split(' ')[1]);
  drawPositionOn(realBoard, new Chess(example.fen), null, { wrong: [], right: [] });
}

function summary() {
  const n = Object.keys(learn.d.games).length;
  const solved = learn.d.log.filter((e) => e.src !== 'game').length;
  const of = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
  return `From ${[n && of(n, 'game'), solved && of(solved, 'puzzle')].filter(Boolean).join(' and ')}, worst first.`;
}

const renderSky = () => pages.renderSky({ learn, shown: skyShown, openings: openings.forSky() });

/** Keeps today's ratings for the charts on the Progress page. The puzzle rating counts once it's the player's own. */
function noteRatings() {
  const kinds = ['daily', 'bullet', 'blitz', 'rapid', 'classical'];
  learn.noteRatings({ puzzle: state.started || state.games ? state.rating : null, ...Object.fromEntries(kinds.map((k) => [k, friends.rating(k)])) });
}

function renderProgress() {
  noteRatings();
  const sums = Object.entries(state.imports || {}).filter(([site]) => SITES[site]);
  ratingShown = report.renderProgress({
    learn, state, kind: ratingShown, play: gameStats, extra: ratingLines(state.imports), badges: leagues.cardHtml() + badges.cardHtml(),
    times: puzzleTimesHtml({ site: gameStats.site, log: learn.d.log }),
    imported: sums.map(([site, sum]) => `${SITES[site].name}: ${sum.count.toLocaleString()} game${sum.count === 1 ? '' : 's'}`).join(' · '),
  });
}

/** The games behind "Your games" on the Progress page: null until they've been fetched, and which kind is counted. */
const gameStats = { games: null, src: '', site: null };   // site: the Chess.com puzzles brought over (js/site-puzzles.js)

/** The player's own finished games, as game store records (see js/play-stats.js). */
async function statGames() {
  // The game store has every finished game, also the ones brought over from Chess.com or Lichess.
  const all = new Map((await gameStore.listGames().catch(() => [])).map((g) => [g.id, g]));
  // Games the store may not have yet: finished on another device, or before the store existed.
  for (const g of [...(state.library || []), ...friends.finished()]) {
    if (g.result && !all.has(g.id)) all.set(g.id, { ...g, src: g.src || (g.vs === 'the coach' ? 'coach' : 'friend') });
  }
  return [...all.values()];
}

async function loadPlay() {
  await loadOpenings();  // openings are named from the moves
  gameStats.site = await sitePuzzles.load().catch(() => []);
  gameStats.games = await statGames().catch((err) => { console.warn('Could not read the games', err); return []; });
  if (mode === 'progress') renderProgress();
}

/** What the buttons on these pages do, by their data-act. */
const act = {
  today: () => { if (stepBusy && puzzle) setMode('puzzles'); else runStep(); },
  free: playFreely,
  skill: (id) => startSession(sessions.skillSession(id, mode === 'sky' ? 'sky' : 'practice')),
  comebacks: () => startSession(sessions.comebackSession(learn.comebacks().length, 'practice')),
  own: (id) => tryAgain(id, 'practice'),
  owns: () => startSession(sessions.ownSession(learn.fromGames().map((b) => b.p), 'practice')),
  squares: () => { session = null; setMode('squares'); },
  ahead: () => { session = null; setMode('ahead'); },
  speed: (id) => { session = null; speed.choose(id); setMode('speed'); },
  daily: (date) => {
    const p = dailyPuzzle(date || undefined);
    if (p) startSession(sessions.dailySession(p, mode === 'practice' ? 'practice' : 'today', date && date !== todayKey() ? `Daily puzzle, ${dateWords(date)}` : undefined));
  },
  openings: () => { session = null; openings.show(null); setMode('openings'); },
  basics: () => { session = null; setMode('basics'); },
  opening: (id) => { session = null; openings.show(id); setMode('openings'); },
  endgames: () => { session = null; setMode('endgames'); },
  weak: (id) => { practice.shown = practice.shown === id ? '' : id; renderPractice(); },
  star: (id) => { skyShown = skyShown === id ? null : id; renderSky(); },
  badges: () => setMode('badges'),
  leagues: () => setMode('leagues'),
  progress: () => setMode('progress'),
  'coach-game': () => setMode('coach'),
  import: () => { session = null; setMode('import'); },
  'friend-game': (id) => { friends.openLink({ game: id }); setMode('friends'); },
};

function bindPages() {
  for (const id of ['today-panel', 'practice-panel', 'sky-panel', 'progress-panel', 'badges-panel', 'leagues-panel']) {
    $(id).addEventListener('click', (e) => {
      const btn = e.target.closest('[data-act]');
      if (btn) act[btn.dataset.act](btn.dataset.id);
    });
  }
  $('practice-panel').addEventListener('change', (e) => {
    if (e.target.id !== 'focus-select') return;
    state.settings.focus = e.target.value;
    store.save(state);
  });
  report.bindCharts($('progress-panel'));
  $('progress-panel').addEventListener('click', (e) => {
    const pick = e.target.closest('[data-rating]');
    if (pick) { ratingShown = pick.dataset.rating; renderProgress(); }
    const src = e.target.closest('[data-src]');
    if (src) { gameStats.src = src.dataset.src; renderProgress(); }
  });
  $('progress-panel').addEventListener('change', (e) => {
    if (e.target.id !== 'goal-input') return;
    state.settings.goal = Math.min(3000, Math.max(400, Math.round(Number(e.target.value)) || 1000));
    store.save(state);
    renderProgress();
  });
  // The charts are drawn to fit, so they're drawn again when the room changes.
  let fit = 0;
  addEventListener('resize', () => { clearTimeout(fit); fit = setTimeout(() => mode === 'progress' && renderProgress(), 150); });
  $('session-stop').addEventListener('click', () => endSession({ stopped: true }));
  // "Practice that line", on the card after a game.
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-line]');
    if (btn) { session = null; openings.start(btn.dataset.line); }
  });
  // A button anywhere that leads to endgame practice: data-endgame="queen" opens that lesson, and with no id, the list.
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-endgame]');
    if (!btn) return;
    session = null;
    if (btn.dataset.endgame) endgames.start(btn.dataset.endgame);
    else setMode('endgames');
  });
  $('toast').addEventListener('click', () => { $('toast').hidden = true; });
  badges.bind();
  leagues.tickSoon(3500);
}

// ---------- Settings ----------

async function applyAllThemes() {
  const r = themes.getRegistry();
  state.settings.pieces = themes.resolveId('pieces', state.settings.pieces);
  state.settings.board = themes.resolveId('boards', state.settings.board);
  state.settings.style = themes.resolveId('styles', state.settings.style);
  const [boardTheme] = await Promise.all([themes.applyBoard(state.settings.board), themes.applyStyle(state.settings.style)]);
  boardGlow = boardTheme.glow || null;
  boardIsland = Boolean(boardTheme.island);
  realBoard.refreshPieceImages();
  applyView();
  if (puzzle) drawMaterial();
  applyCoords();
  const set = r.pieces.find((s) => s.id === state.settings.pieces);
  $('piece-credit').textContent = set?.credit ? `Pieces: ${set.name} by ${set.credit}.` : '';
}

let boardGlow = null;
let boardIsland = false;

function applyView() {
  realBoard.setView({
    glow: boardGlow,
    island: boardIsland,
    tilt: state.settings.tilt,
    effects: state.settings.effects,
    standing: themes.standingArt(state.settings.pieces),
  });
  $('board').classList.toggle('lit', themes.litArt(state.settings.pieces));
  $('board').classList.toggle('floating', Boolean(themes.hoverArt(state.settings.pieces)));
  orbit.setOn(state.settings.tilt);
  orbit.oneFinger = state.settings.oneFinger;
  $('turn-settings').hidden = !state.settings.tilt;
  realBoard.setCaptures(state.settings.captures);
  applySun();
  // Until these pictures are in, pieces on a turned board show their front.
  if (state.settings.tilt) themes.loadTurns(state.settings.pieces).then(() => realBoard.refreshPieceImages());
}

function applySun() {
  const s = state.settings;
  const on = s.tilt && s.sun;
  document.body.classList.toggle('sun-on', on);  // leaves room for it around the board
  realBoard.setSun(on ? { trip: s.sunTrip, path: s.sunPath, shadows: s.shadows, line: s.sunLine, art: themes.sunArt(s.pieces), shapes: themes.sunShapes(s.pieces), hover: themes.hoverArt(s.pieces) } : null);
}

function miniBoardHtml(b, pieceSet, codes = ['bR', 'bN', 'wB', 'wQ']) {
  const cells = [];
  for (let i = 0; i < 16; i++) {
    const dark = (Math.floor(i / 4) + i) % 2 === 1;
    const bg = b.imageUrl ? 'transparent' : dark ? b.dark : b.light;
    const code = i === 5 ? codes[0] : i === 6 ? codes[1] : i === 9 ? codes[2] : i === 10 ? codes[3] : null;
    const img = code ? `<img src="${themes.pieceUrl(pieceSet, code)}" alt="">` : '';
    cells.push(`<div style="background:${bg}">${img}</div>`);
  }
  const style = b.imageUrl ? ` style="background-image:url('${b.imageUrl}')"` : '';
  return `<div class="mini-board${themes.standingArt(pieceSet) ? ' standing' : ''}"${style}>${cells.join('')}</div>`;
}

async function renderSettings() {
  const r = themes.getRegistry();
  const s = state.settings;
  const currentBoard = await themes.getBoard(s.board);

  // The sets made for the current view come first.
  const fits = (p) => Boolean(p.standing) === s.tilt;
  $('piece-choices').innerHTML = [...r.pieces.filter(fits), ...r.pieces.filter((p) => !fits(p))]
    .map((p) => `<button class="choice ${p.id === s.pieces ? 'active' : ''}" data-kind="pieces" data-id="${p.id}">
        ${miniBoardHtml(currentBoard, p.id, ['bK', 'bN', 'wP', 'wQ'])}<span class="name">${p.name}</span></button>`)
    .join('');

  const boards = await Promise.all(r.boards.map((b) => themes.getBoard(b.id).catch(() => null)));
  $('board-choices').innerHTML = r.boards
    .map((b, i) => boards[i] && `<button class="choice ${b.id === s.board ? 'active' : ''}" data-kind="boards" data-id="${b.id}">
        ${miniBoardHtml(boards[i], s.pieces)}<span class="name">${b.name}</span></button>`)
    .filter(Boolean)
    .join('');

  const styles = await Promise.all(r.styles.map((st) => themes.getStyle(st.id).catch(() => null)));
  const phase = moonPhase();
  $('moon-note').hidden = s.style !== 'moon';
  $('moon-note').textContent = `The Moon right now: ${phase.name}, ${Math.round(phase.lit * 100)}% lit. Pictures: NASA's Scientific Visualization Studio.`;
  $('style-choices').innerHTML = r.styles
    .map((st, i) => {
      const v = styles[i];
      if (!v) return '';
      return `<button class="choice ${st.id === s.style ? 'active' : ''}" data-kind="styles" data-id="${st.id}">
        <div class="swatch" style="background:${v.background}${v.pictureUrl ? ` url('${v.pictureUrl}') center / cover` : ''}">
          ${v.pictureUrl ? '' : `<div class="bar" style="background:${v.surface}"></div>
          <div class="chip" style="background:${v.accent}"></div>`}
        </div><span class="name">${st.name}</span></button>`;
    })
    .join('');

  for (const btn of $('view-choice').children) {
    const on = (btn.dataset.view === '3d') === s.tilt;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
  }
  $('turn-toggle').checked = s.oneFinger;
  renderSunSettings();
  $('effects-toggle').checked = s.effects;
  renderCaptureSettings();
  $('coords-toggle').checked = s.coords;
  $('sound-toggle').checked = s.sound;
  $('autonext-toggle').checked = s.autoNext;
  $('heads-toggle').checked = s.heads;
}

function renderSunSettings() {
  const s = state.settings;
  $('sun-settings').hidden = !s.tilt;
  $('sun-toggle').checked = s.sun;
  $('sun-choices').hidden = !s.sun;
  $('shadow-row').hidden = s.sunPath === 'day';  // the shadows change length by themselves
  for (const btn of $('sun-choices').querySelectorAll('button')) {
    const on = String(s[btn.parentElement.dataset.key]) === btn.dataset.value;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
  }
}

/** Captures only get a show on the 3D board, and only while move effects are on. */
function renderCaptureSettings() {
  const s = state.settings;
  $('capture-settings').hidden = !s.tilt || !s.effects || matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const btn of $('capture-choice').children) {
    const on = btn.dataset.value === s.captures;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
  }
}

const KIND_TO_SETTING = { pieces: 'pieces', boards: 'board', styles: 'style' };

function bindSettings() {
  $('settings-btn').addEventListener('click', async () => {
    await renderSettings();
    $('settings').hidden = false;
    showStats($('usage-stats'));
  });
  $('settings-close').addEventListener('click', () => ($('settings').hidden = true));
  $('settings').addEventListener('click', (e) => {
    if (e.target === $('settings')) $('settings').hidden = true;
  });
  for (const id of ['piece-choices', 'board-choices', 'style-choices']) {
    $(id).addEventListener('click', async (e) => {
      const btn = e.target.closest('.choice');
      if (!btn) return;
      state.settings[KIND_TO_SETTING[btn.dataset.kind]] = btn.dataset.id;
      store.save(state);
      await applyAllThemes();
      await renderSettings();
    });
  }
  const toggle = (id, key, after) =>
    $(id).addEventListener('change', (e) => {
      state.settings[key] = e.target.checked;
      store.save(state);
      after?.();
    });
  $('view-choice').addEventListener('click', async (e) => {
    const view = e.target.closest('button')?.dataset.view;
    const s = state.settings;
    if (!view || (view === '3d') === s.tilt) return;
    const look = s.otherLook;
    s.otherLook = { pieces: s.pieces, board: s.board };
    Object.assign(s, { tilt: view === '3d', pieces: look.pieces, board: look.board });
    store.save(state);
    await applyAllThemes();
    await renderSettings();
  });
  toggle('turn-toggle', 'oneFinger', applyView);
  toggle('sun-toggle', 'sun', () => { applySun(); renderSunSettings(); });
  $('sun-choices').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const { key } = btn.parentElement.dataset;
    const { value } = btn.dataset;
    state.settings[key] = { sunTrip: Number(value), sunLine: value === 'true' }[key] ?? value;
    store.save(state);
    applySun();
    renderSunSettings();
  });
  $('straighten-btn').addEventListener('click', () => orbit.reset());
  toggle('effects-toggle', 'effects', () => { applyView(); renderCaptureSettings(); });
  $('capture-choice').addEventListener('click', (e) => {
    const value = e.target.closest('button')?.dataset.value;
    if (!value) return;
    state.settings.captures = value;
    store.save(state);
    applyView();
    renderCaptureSettings();
  });
  $('sound-list').innerHTML = SOUND_LIST.map(([id, label]) => `<button class="btn" data-sound="${id}">${label}</button>`).join('');
  $('sound-list').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    play(btn.dataset.sound).then((ok) => {
      $('sound-note').textContent = ok
        ? "Playing now. If you can't hear it, turn the volume up while it plays, and check that no headphones or speaker are connected."
        : 'Sound is blocked right now. Close the app fully, open it again and try once more.';
    });
  });
  toggle('coords-toggle', 'coords', applyCoords);
  toggle('heads-toggle', 'heads', () => { if (mode === 'coach' || mode === 'friends') gameMode().showHeads(); });
  $('statues-btn').addEventListener('click', () => { $('settings').hidden = true; heads.open('me'); });
  toggle('sound-toggle', 'sound', () => setSoundEnabled(state.settings.sound));
  setSoundEnabled(state.settings.sound);
  toggle('autonext-toggle', 'autoNext');

  // Two taps to reset, so it can't happen by accident.
  let armTimer = null;
  $('reset-btn').addEventListener('click', (e) => {
    const btn = e.currentTarget;
    if (!btn.classList.contains('armed')) {
      btn.classList.add('armed');
      btn.textContent = 'Tap again to reset';
      armTimer = setTimeout(() => {
        btn.classList.remove('armed');
        btn.textContent = 'Reset rating and history';
      }, 3000);
      return;
    }
    clearTimeout(armTimer);
    progress.record({ kind: 'reset' });  // coach games and square-trainer scores stay
    updateStats();
    btn.classList.remove('armed');
    btn.textContent = 'Progress reset';
  });
}

// ---------- Puzzle rating ----------

const LEVELS = [[500, 'New to chess'], [800, 'Beginner'], [1200, 'Casual player'], [1600, 'Club player'], [2000, 'Strong player']];
const MAX_START = 2800;  // the hardest puzzles are about 2900
let startPick = 1200;

const SAVED_TEXT = {
  out: ['Saved on this device only', 'Log in with your email to keep your rating if this device clears it, and to have it on your other devices.'],
  saving: ['Saving to your account…', ''],
  saved: ['Saved to your account', 'Log in on another device to carry on there.'],
  waiting: ['Not in your account yet', 'It’s safe on this device and will be saved when the server can be reached.'],
};

function renderSaved() {
  const [title, note] = SAVED_TEXT[progress.status];
  $('saved-title').textContent = title;
  $('saved-note').textContent = note;
  $('saved-login').hidden = progress.status !== 'out';
  $('saved').hidden = !online.available;
}

function pickStart(rating) {
  startPick = Math.min(MAX_START, clampRating(rating));
  $('start-pick').textContent = startPick;
  $('start-use').textContent = `Start from ${startPick}`;
  $('start-less').disabled = startPick <= MIN_RATING;
  $('start-more').disabled = startPick >= MAX_START;
  for (const btn of $('start-levels').children) btn.setAttribute('aria-pressed', String(Number(btn.dataset.rating) === startPick));
}

function openRating() {
  $('start-pick-box').hidden = state.started;
  $('start-done').hidden = !state.started;
  pickStart(state.rating);
  $('rating-sheet').hidden = false;
}

function setStart(rating) {
  progress.record({ kind: 'start', rating });
  updateStats();
  $('rating-sheet').hidden = true;
  // Swap an untouched puzzle for one that fits the new rating.
  if (!puzzle || !puzzleRated || graded || usedHint || step > 1) return;
  if (session) { previewed = false; stepBusy = false; if (mode === 'today') enterToday(); else runStep(); } else nextPuzzle();
}

function bindRating() {
  $('start-levels').innerHTML = LEVELS.map(([r, label]) => `<button class="btn" data-rating="${r}"><b>${r}</b><small>${label}</small></button>`).join('');
  $('start-levels').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (btn) pickStart(Number(btn.dataset.rating));
  });
  $('rating-btn').addEventListener('click', openRating);
  $('start-choose').addEventListener('click', openRating);
  $('start-keep').addEventListener('click', () => setStart(state.rating));
  $('start-less').addEventListener('click', () => pickStart(startPick - 50));
  $('start-more').addEventListener('click', () => pickStart(startPick + 50));
  $('start-use').addEventListener('click', () => setStart(startPick));
  const close = () => ($('rating-sheet').hidden = true);
  $('rating-close').addEventListener('click', close);
  $('rating-sheet').addEventListener('click', (e) => e.target === $('rating-sheet') && close());
  $('saved-login').addEventListener('click', () => { close(); setMode('friends'); });
}

// ---------- Modes ----------

function applyCoords() {
  if (mode === 'squares') squares.applyCoords();
  else $('board').classList.toggle('no-coords', !state.settings.coords);
}

function enterPuzzles() {
  $('puzzle-panel').hidden = false;
  showStatus(...puzzleStatus);
  if (puzzle) showPuzzle();
  explorePuzzle();
}

/** Draws the puzzle where it was left. */
function showPuzzle() {
  placeSun();
  board.setOrientation(playerColor);
  drawPosition(lastMove());
  board.setMarks({ wrong: [], right: [] });
  board.setInteractive(!finished && !busy);
  updateButtons();
}

const PAGES = {
  today: { tab: 'today', enter: enterToday, leave: () => { $('today-panel').hidden = true; } },
  practice: { tab: 'practice', enter: () => { $('practice-panel').hidden = false; renderPractice(); }, leave: () => { $('practice-panel').hidden = true; } },
  puzzles: { tab: null, enter: enterPuzzles, leave: () => { $('puzzle-panel').hidden = true; } },
  drill: { tab: null, enter: () => drills.enter(), leave: () => drills.leave() },
  squares: { tab: null, enter: () => {
    orbit.reset();  // the trainer asks from White's or Black's side, so start there
    squares.enter();
  }, leave: () => squares.leave() },
  ahead: { tab: null, enter: () => ahead.enter(), leave: () => ahead.leave() },
  speed: { tab: null, enter: () => speed.enter(), leave: () => speed.leave() },
  openings: { tab: 'practice', enter: () => openings.enterPage(), leave: () => openings.leavePage() },
  line: { tab: null, enter: () => openings.enterLine(), leave: () => openings.leaveLine() },
  basics: { tab: 'practice', enter: () => basics.enterPage(), leave: () => basics.leavePage() },
  lesson: { tab: null, enter: () => basics.enterLesson(), leave: () => basics.leaveLesson() },
  endgames: { tab: 'practice', enter: () => endgames.enterPage(), leave: () => endgames.leavePage() },
  endgame: { tab: null, enter: () => endgames.enterLesson(), leave: () => endgames.leaveLesson() },
  coach: { tab: 'play', enter: () => coach.enter(), leave: () => coach.leave() },
  friends: { tab: 'play', enter: () => friends.enter(), leave: () => friends.leave() },
  analysis: { tab: 'play', enter: () => analysis.enter(), leave: () => analysis.leave() },
  history: { tab: 'play', enter: () => pastGames.enter(), leave: () => pastGames.leave() },
  sky: { tab: 'sky', enter: () => { $('sky-panel').hidden = false; renderSky(); showStatus('My sky', '', ''); }, leave: () => { $('sky-panel').hidden = true; } },
  progress: { tab: 'progress', enter: () => { $('progress-panel').hidden = false; renderProgress(); loadPlay(); showStatus('Progress', '', ''); }, leave: () => { $('progress-panel').hidden = true; } },
  leagues: { tab: 'progress', enter: () => { $('leagues-panel').hidden = false; leagues.render(); showStatus('Leagues', '', ''); }, leave: () => { $('leagues-panel').hidden = true; } },
  badges: { tab: 'progress', enter: () => { $('badges-panel').hidden = false; badges.render(); showStatus('Badges', '', ''); }, leave: () => { $('badges-panel').hidden = true; } },
  import: { tab: 'progress', enter: () => importPage.enter(), leave: () => importPage.leave() },
};
/** Pages that need the room more than a phone needs an idle board. */
const NO_BOARD = ['practice', 'openings', 'basics', 'endgames', 'history'];

/** The tab that is lit: for a puzzle or drill, the one it was started from. */
function tabOf(m) {
  const home = session?.home;
  return PAGES[m].tab || (home && PAGES[home].tab) || 'practice';
}

function setMode(next) {
  if (!PAGES[next] || (next === 'friends' && !online.available)) next = 'today';
  const prev = mode;
  if (prev === next && document.body.dataset.mode) {
    // The same screen again (the next step of a session): only what's around the board changes.
    renderSession();
    return;
  }
  if (document.body.dataset.mode) PAGES[prev].leave();
  explorer.close();
  showOpening('');
  realBoard.setInteractive(false);
  realBoard.setAutoShapes([]);
  realBoard.clearUserShapes();
  mode = next;
  document.body.dataset.mode = next;
  document.body.classList.toggle('no-game', NO_BOARD.includes(next));
  scrollTo(0, 0);
  document.querySelector('.panel').scrollTop = 0;
  const tab = tabOf(next);
  if (gameMode()) state.settings.play = next;
  store.save(state);
  for (const btn of document.querySelectorAll('#mode-tabs button')) btn.setAttribute('aria-selected', String(btn.dataset.tab === tab));
  $('play-switch').hidden = !playPage();
  document.querySelector('#play-switch [data-mode="friends"]').hidden = !online.available;
  for (const btn of document.querySelectorAll('#play-switch button')) btn.classList.toggle('active', btn.dataset.mode === next);
  $('puzzle-stats').hidden = playPage();
  if (next !== 'practice' && next !== 'sky') practice.note = null;
  applyCoords();
  PAGES[next].enter();
  renderSession();
}

function openTab(tab) {
  if (tab === 'play') return setMode(state.settings.play || 'coach');
  // Leaving a session by its own tab goes back to the page it came from.
  if (session && session.kind !== 'today') { session = null; stepBusy = false; }
  setMode(tab);
}

// ---------- Keys ----------

function isTyping(e) {
  const t = e.target;
  return t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
}

const sheetOpen = () => Boolean(document.querySelector('.sheet:not([hidden])'));

function bindKeys() {
  addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || isTyping(e) || sheetOpen() || mode !== 'analysis') return;
    e.preventDefault();
    if (!e.repeat) analysis.toggleTalk();
  });
  addEventListener('keydown', (e) => {
    if (!isTyping(e) && !sheetOpen()) (explorer.on ? explorer : gameMode())?.onKey(e);
  });
}

// ---------- Links into the app ----------

let touched = false;  // has the player done anything yet?

/** Opens an invite link (?join=CODE), or a game from a notification (?game=ID). */
function openLink(params) {
  const join = params.get('join'), game = params.get('game');
  if (!online.available || (!join && !game)) return false;
  touched = true;  // reloading would lose the link
  friends.openLink({ join, game });
  setMode('friends');
  return true;
}

function bindLinks() {
  // A notification was tapped while the app was already open.
  navigator.serviceWorker?.addEventListener('message', (e) => {
    if (e.data?.type === 'open-game') openLink(new URLSearchParams({ game: e.data.game }));
  });
}

// ---------- Start ----------

/**
 * A new version usually shows up the next time the app is opened. If it arrives
 * before anything has been touched, switch to it right away.
 */
function reloadWhenUpdated() {
  if (!navigator.serviceWorker.controller) return;  // the very first visit
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!touched) location.reload();
  }, { once: true });
}

async function init() {
  // The browser, on the way back from a sign-in that the desktop app started: pass it on to the app.
  const handoff = online.desktopHandoff(new URLSearchParams(location.search));
  if (handoff) return location.replace(handoff);

  for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => { touched = true; }, { once: true, capture: true });

  bindSettings();
  bindRating();
  bindKeys();
  coachAI.bindSettings((connected) => { analysis.setAI(connected); coach.live.setAI(connected); });
  desktopVoice.bindSettings();
  checkForUpdate();
  startCounting();
  bindLinks();
  bindPages();
  $('an-import').addEventListener('click', () => act.import());
  fillGameStore().catch((err) => console.warn('No game store', err));
  $('mode-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (btn) openTab(btn.dataset.tab);
  });
  $('play-switch').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (btn) setMode(btn.dataset.mode);
  });
  $('hint-btn').addEventListener('click', showHint);
  $('solution-btn').addEventListener('click', showSolution);
  $('restart-btn').addEventListener('click', restartPuzzle);
  $('next-btn').addEventListener('click', nextPuzzle);
  updateStats();
  updateButtons();
  $('day-streak').textContent = learn.streak();

  try {
    await themes.loadRegistry();
    await applyAllThemes();
    store.save(state);
  } catch (err) {
    console.error('Theme loading failed', err);
  }
  // After the themes, which say where the piece images are.
  const params = new URLSearchParams(location.search);
  if (online.returning(params)) {
    // Back from Google's or Apple's sign-in page.
    touched = true;  // reloading would lose the sign-in
    friends.finishSignIn(params);
    setMode('friends');
  } else if (!openLink(params)) setMode('today');
  if (['join', 'game', 'code', 'error_description'].some((key) => params.has(key))) history.replaceState(null, '', location.pathname);
  if (online.available && mode !== 'friends') friends.startQuietly();
  progress.start();
  learn.start();
  games.run();  // games that were still waiting when the app was closed
  navigator.storage?.persist?.().catch(() => {});  // ask the browser not to clear saved progress

  try {
    await loadPuzzles();
  } catch (err) {
    setStatus('Could not load puzzles', String(err.message || err), 'bad');
    return;
  }
  puzzlesReady = true;
  if (mode === 'today') enterToday();
  else if (mode === 'practice') renderPractice();
  // Someone new picks their own rating first, instead of getting one.
  if (mode === 'today' && !state.started && !state.games && !online.remembered()) openRating();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    reloadWhenUpdated();
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('SW registration failed', err));
  }
}

init();
