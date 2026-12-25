import { Chess } from './vendor/chess.js';
import { Board } from './board.js';
import { Orbit } from './orbit.js';
import * as themes from './themes.js';
import * as store from './store.js';
import { Progress, MIN_RATING, clampRating } from './progress.js';
import { loadPuzzles, pickPuzzle, ratingChange, FOCUS_OPTIONS, countForFocus } from './puzzles.js';
import { play, playMove, setEnabled as setSoundEnabled, SOUND_LIST } from './sound.js';
import * as voice from './voice.js';
import { CoachMode } from './coach.js';
import { SquaresMode } from './squares.js';
import { FriendsMode } from './friends.js';
import * as online from './online.js';
import { materialHtml } from './insight.js';
import { positionMap, kingInCheckSquare, tryMove as tryMoveOn, uci, pieceName } from './chess-util.js';

const $ = (id) => document.getElementById(id);

let state = store.load();
let chess = new Chess();
let puzzle = null;
let step = 0;          // index into puzzle.moves of the move the player must find
let graded = false;    // has this puzzle already counted toward the rating?
let usedHint = false;
let hintLevel = 0;
let finished = false;
let replay = false;    // going through a finished puzzle again (never changes the rating)
let run = 0;           // goes up on every start or reset, so older timers know to stop
let busy = false;      // opponent or solution moves are playing
let autoNextTimer = null;
let playerColor = 'w';
let mode = 'puzzles';  // 'puzzles' | 'coach' | 'friends' | 'squares'

/** The mode that plays whole games, if one is showing. */
const gameMode = () => ({ coach, friends })[mode];

const realBoard = new Board($('board'), {
  pieceUrl: (code) => themes.pieceUrl(state.settings.pieces, code),
  pieceTurns: (code) => themes.pieceTurns(state.settings.pieces, code),
  destsFor: (sq) => {
    if (gameMode()) return gameMode().destsFor(sq);
    if (mode !== 'puzzles' || !puzzle || finished || busy) return [];
    const piece = chess.get(sq);
    if (!piece || piece.color !== chess.turn()) return [];
    return chess.moves({ square: sq, verbose: true }).map((m) => m.to);
  },
  onMove: (from, to) => {
    clearVoiceChoices();
    if (gameMode()) gameMode().onMove(from, to);
    else if (mode === 'puzzles') onUserMove(from, to);
  },
  onTap: (sq) => mode === 'squares' && squares.onTap(sq),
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
    return (...args) => (mode === 'puzzles' || key === 'askPromotion' ? v.apply(target, args) : undefined);
  },
});

/** The sound of a move, timed for when the piece lands. Call it before drawing the move. */
function moveSound(m) {
  playMove(state.settings.sound, m, realBoard.landingDelay(m));
}

function eventSound(name, delay = 0) {
  if (state.settings.sound) play(name, delay);
}

// Puzzle timers keep running behind the other modes, but shouldn't be heard there.
const puzzleSound = (m) => mode === 'puzzles' && moveSound(m);
const puzzleEvent = (name, delay) => mode === 'puzzles' && eventSound(name, delay);

function showStatus(title, sub = '', tone = '') {
  $('status-title').textContent = title;
  $('status-sub').textContent = sub;
  $('status').className = 'status ' + tone;
}

const ctx = {
  board: realBoard,
  get state() { return state; },
  save: () => store.save(state),
  setStatus: showStatus,
  playSound: moveSound,
  playEvent: eventSound,
  refreshVoice: () => updateVoiceBar(),
  ratings: { get: (kind) => friends.rating(kind), coachGame: (game) => friends.coachGame(game) },
  ratingsLoaded: () => mode === 'coach' && coach.renderSetup(),
  accountDeleted: () => progress.forgetAccount(),
  iconUrl: (code) => themes.iconUrl(state.settings.pieces, code),
};
const coach = new CoachMode(ctx);
const squares = new SquaresMode(ctx);
const friends = new FriendsMode(ctx);
const progress = new Progress({
  getState: () => state,
  save: () => store.save(state),
  onChange: () => updateStats(),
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
  if (mode !== 'puzzles') return;
  $('mat-me').innerHTML = materialHtml(chess, playerColor, 'You', ctx.iconUrl);
  $('mat-coach').innerHTML = materialHtml(chess, playerColor === 'w' ? 'b' : 'w', 'Opponent', ctx.iconUrl);
}

let puzzleStatus = ['Loading puzzles…', '', ''];
function setStatus(title, sub = '', tone = '') {
  puzzleStatus = [title, sub, tone];
  if (mode === 'puzzles') showStatus(title, sub, tone);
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
  $('next-btn').innerHTML = finished || replay ? 'Next<span class="long"> puzzle</span>' : 'Skip';
  $('next-btn').classList.toggle('primary', finished || replay);
}

function showInfo(show) {
  $('info').hidden = !show;
  if (!show || !puzzle) return;
  $('puzzle-rating').textContent = puzzle.rating;
  $('puzzle-themes').textContent = puzzle.themes.map(prettyTheme).join(', ');
  $('lichess-link').href = `https://lichess.org/training/${puzzle.id}`;
}

function prettyTheme(t) {
  return t.replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
}

// ---------- Puzzle flow ----------

function tryMove(move) {
  return tryMoveOn(chess, move);
}

function applyUci(u) {
  return tryMove({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function startPuzzle(p) {
  clearTimeout(autoNextTimer);
  const r = ++run;
  puzzle = p;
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
  setStatus('Your turn', `Find the best move for ${colorName(playerColor)}.`, 'turn');
  updateButtons();
}

/** Back to the position the puzzle started from, during or after solving it. */
function restartPuzzle() {
  if (!puzzle || step <= 1) return;
  clearTimeout(autoNextTimer);
  run += 1;
  replay = replay || finished;
  finished = false;
  busy = false;
  step = 1;
  hintLevel = 0;
  clearVoiceChoices();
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
  const correct = uci(m) === expected || (isLast && chess.isCheckmate());

  puzzleSound(m);
  drawPosition(m);

  if (!correct) {
    busy = true;
    board.setInteractive(false);
    board.setMarks({ wrong: [m.to] });
    puzzleEvent('wrong', 420);
    if (!graded) grade('loss');
    setStatus("That's not it", 'Try again, or tap Solution to see the answer.', 'bad');
    updateButtons();
    await wait(800);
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
  await wait(550);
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
  const delta = ratingChange(state, puzzle, result);
  progress.record({ kind: 'result', id: puzzle.id, result, delta, rating: puzzle.rating });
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
  if (replay) {
    setStatus(solved ? 'Solved again' : 'Solution shown', "Your rating didn't change.", solved ? 'good' : '');
  } else if (solved && delta !== null) {
    const sign = delta > 0 ? '+' : '';
    setStatus(usedHint ? 'Solved with a hint' : 'Solved!', `Rating ${sign}${delta} · Streak ${state.streak}`, 'good');
  } else if (solved) {
    setStatus('Solved', `This one counted as missed (${last.delta}). Streak reset.`, 'good');
  } else {
    setStatus('Solution shown', `Rating ${last?.delta ?? ''} · Streak reset`, 'bad');
  }
  showInfo(true);
  updateButtons();
  if (state.settings.autoNext && solved && !replay) {
    autoNextTimer = setTimeout(nextPuzzle, 1500);
  }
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
    await wait(700);
    if (run !== r) return;
    const m = applyUci(p.moves[step]);
    step += 1;
    puzzleSound(m);
    drawPosition(m);
  }
  finish(false);
}

function nextPuzzle() {
  if (!puzzle) return;
  // Skipping an unfinished, ungraded puzzle doesn't change the rating.
  startPuzzle(pickPuzzle(state));
}

// ---------- Settings ----------

async function applyAllThemes() {
  const r = themes.getRegistry();
  state.settings.pieces = themes.resolveId('pieces', state.settings.pieces);
  state.settings.board = themes.resolveId('boards', state.settings.board);
  state.settings.style = themes.resolveId('styles', state.settings.style);
  const [boardTheme] = await Promise.all([themes.applyBoard(state.settings.board), themes.applyStyle(state.settings.style)]);
  boardGlow = boardTheme.glow || null;
  realBoard.refreshPieceImages();
  applyView();
  if (puzzle) drawMaterial();
  applyCoords();
  const set = r.pieces.find((s) => s.id === state.settings.pieces);
  $('piece-credit').textContent = set?.credit ? `Pieces: ${set.name} by ${set.credit}.` : '';
}

let boardGlow = null;

function applyView() {
  realBoard.setView({
    glow: boardGlow,
    tilt: state.settings.tilt,
    effects: state.settings.effects,
    standing: themes.standingArt(state.settings.pieces),
  });
  orbit.setOn(state.settings.tilt);
  orbit.oneFinger = state.settings.oneFinger;
  $('turn-settings').hidden = !state.settings.tilt;
  // Until these pictures are in, pieces on a turned board show their front.
  if (state.settings.tilt) themes.loadTurns(state.settings.pieces).then(() => realBoard.refreshPieceImages());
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

  $('piece-choices').innerHTML = r.pieces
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

  $('focus-select').innerHTML = FOCUS_OPTIONS.map(([id, label]) => {
    const n = countForFocus(id);
    return `<option value="${id}" ${id === s.focus ? 'selected' : ''} ${n === 0 ? 'disabled' : ''}>${label} (${n})</option>`;
  }).join('');
  $('tilt-toggle').checked = s.tilt;
  $('turn-toggle').checked = s.oneFinger;
  $('effects-toggle').checked = s.effects;
  $('coords-toggle').checked = s.coords;
  $('sound-toggle').checked = s.sound;
  $('autonext-toggle').checked = s.autoNext;
  $('voice-toggle').checked = s.voice && voice.supported;
  $('voice-toggle').disabled = !voice.supported;
  if (!voice.supported) $('voice-note').textContent = "Voice moves aren't available in this browser. They work in Safari on iPad and in Chrome.";
}

const KIND_TO_SETTING = { pieces: 'pieces', boards: 'board', styles: 'style' };

function bindSettings() {
  $('settings-btn').addEventListener('click', async () => {
    await renderSettings();
    $('settings').hidden = false;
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
  $('focus-select').addEventListener('change', (e) => {
    state.settings.focus = e.target.value;
    store.save(state);
    if (puzzle && !graded && !finished) nextPuzzle();
  });
  const toggle = (id, key, after) =>
    $(id).addEventListener('change', (e) => {
      state.settings[key] = e.target.checked;
      store.save(state);
      after?.();
    });
  toggle('tilt-toggle', 'tilt', applyView);
  toggle('turn-toggle', 'oneFinger', applyView);
  $('straighten-btn').addEventListener('click', () => orbit.reset());
  toggle('effects-toggle', 'effects', applyView);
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
  toggle('voice-toggle', 'voice', updateVoiceBar);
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
  if (puzzle && !graded && !usedHint && step <= 1) nextPuzzle();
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
  if (!puzzle) return;
  board.setOrientation(playerColor);
  drawPosition(lastMove());
  board.setMarks({ wrong: [], right: [] });
  board.setInteractive(!finished && !busy);
  updateButtons();
}

function setMode(next) {
  if (!['puzzles', 'coach', 'friends', 'squares'].includes(next) || (next === 'friends' && !online.available)) next = 'puzzles';
  const prev = mode;
  if (prev === next && document.body.dataset.mode) return;
  voice.stop();
  clearVoiceChoices();
  if (prev === 'coach') coach.leave();
  if (prev === 'friends') friends.leave();
  if (prev === 'squares') squares.leave();
  if (prev === 'puzzles') $('puzzle-panel').hidden = true;
  realBoard.setInteractive(false);
  realBoard.setAutoShapes([]);
  realBoard.clearUserShapes();
  mode = next;
  document.body.dataset.mode = next;
  scrollTo(0, 0);
  state.settings.mode = next;
  store.save(state);
  for (const btn of document.querySelectorAll('#mode-tabs button')) {
    btn.setAttribute('aria-selected', String(btn.dataset.mode === next));
  }
  $('puzzle-stats').hidden = next !== 'puzzles';
  applyCoords();
  if (next === 'puzzles') enterPuzzles();
  else if (next === 'coach') coach.enter();
  else if (next === 'friends') friends.enter();
  else {
    orbit.reset();  // the trainer asks from White's or Black's side, so start there
    squares.enter();
  }
  updateVoiceBar();
}

// ---------- Voice moves ----------

function updateVoiceBar() {
  $('voice-bar').hidden = !(voice.supported && state.settings.voice && mode !== 'squares' && !(mode === 'friends' && !friends.playing()));
}

function clearVoiceChoices() {
  $('voice-choices').innerHTML = '';
}

function voiceLegalMoves() {
  if (gameMode()) return gameMode().legalMoves();
  if (mode === 'puzzles' && puzzle && !finished && !busy) return chess.moves({ verbose: true });
  return [];
}

function playVoiceMove(m) {
  clearVoiceChoices();
  realBoard.select(null);
  if (gameMode()) gameMode().onMove(m.from, m.to);
  else if (mode === 'puzzles') onUserMove(m.from, m.to);
}

let voiceChoices = [];

async function onMic(e, { hold = false } = {}) {
  if (voice.isListening()) {
    voice.stop();
    return;
  }
  clearVoiceChoices();
  const help = $('voice-help');
  if (!voiceLegalMoves().length) {
    $('voice-bar').classList.add('used');
    help.textContent = 'Wait until it is your move.';
    return;
  }
  const startMode = mode;
  $('voice-bar').classList.add('used');  // phones hide the help text until then
  $('mic-btn').classList.add('listening');
  $('mic-label').textContent = hold ? 'Listening… let go of space when done' : 'Listening…';
  help.textContent = 'Say the square, like “e4” or “knight f3”.';
  let heard;
  try {
    heard = await voice.listen({ hold });
  } catch (err) {
    if (err.message) help.textContent = err.message;
    return;
  } finally {
    $('mic-btn').classList.remove('listening');
    $('mic-label').textContent = 'Say a move';
  }
  if (mode !== startMode) return;
  const legal = voiceLegalMoves();
  const { moves, parsed, heard: phrase } = voice.matchMoves(legal, heard);
  if (moves.length === 1) {
    help.textContent = `Heard “${phrase}”: ${moves[0].san}`;
    playVoiceMove(moves[0]);
  } else if (moves.length > 1) {
    help.textContent = `Heard “${phrase}”. More than one piece can go to ${moves[0].to}. Which one?`;
    voiceChoices = moves;
    $('voice-choices').innerHTML = moves
      .map((m, i) => `<button class="btn" data-i="${i}">${cap(pieceName(m.piece))} on ${m.from}</button>`)
      .join('');
    realBoard.setMarks({ hint: moves.map((m) => m.from) });
  } else if (parsed?.square) {
    help.textContent = `Heard “${phrase}”. None of your pieces can move to ${parsed.square}.`;
  } else if (parsed?.castle) {
    help.textContent = `Heard “${phrase}”. You can't castle right now.`;
  } else {
    help.textContent = `Heard “${phrase}”. Say a square, like “e4”.`;
  }
}

const cap = (w) => w[0].toUpperCase() + w.slice(1);

function isTyping(e) {
  const t = e.target;
  return t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
}

const sheetOpen = () => Boolean(document.querySelector('.sheet:not([hidden])'));

function bindVoice() {
  $('mic-btn').addEventListener('click', onMic);
  // Push to talk: hold the space bar while you say the move.
  addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || isTyping(e) || sheetOpen()) return;
    e.preventDefault();
    if (e.repeat || !voice.supported) return;
    if (mode === 'squares') squares.listen({ hold: true });
    else if (state.settings.voice) onMic(e, { hold: true });
  });
  addEventListener('keydown', (e) => {
    if (gameMode() && !isTyping(e) && !sheetOpen()) gameMode().onKey(e);
  });
  addEventListener('keyup', (e) => {
    if (e.code !== 'Space' || isTyping(e) || sheetOpen()) return;
    e.preventDefault();
    voice.release();
  });
  $('voice-choices').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const m = voiceChoices[Number(btn.dataset.i)];
    const still = voiceLegalMoves().some((x) => x.from === m.from && x.to === m.to);
    if (still) playVoiceMove(m);
    else clearVoiceChoices();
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
  for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => { touched = true; }, { once: true, capture: true });

  bindSettings();
  bindRating();
  bindVoice();
  bindLinks();
  $('friends-tab').hidden = !online.available;
  $('mode-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (btn) setMode(btn.dataset.mode);
  });
  $('hint-btn').addEventListener('click', showHint);
  $('solution-btn').addEventListener('click', showSolution);
  $('restart-btn').addEventListener('click', restartPuzzle);
  $('next-btn').addEventListener('click', nextPuzzle);
  updateStats();
  updateButtons();

  try {
    await themes.loadRegistry();
    await applyAllThemes();
    store.save(state);
  } catch (err) {
    console.error('Theme loading failed', err);
  }
  // After the themes, which say where the piece images are.
  if (openLink(new URLSearchParams(location.search))) history.replaceState(null, '', location.pathname);
  else setMode(state.settings.mode);
  if (online.available && mode !== 'friends') friends.startQuietly();
  progress.start();
  navigator.storage?.persist?.().catch(() => {});  // ask the browser not to clear saved progress

  try {
    await loadPuzzles();
  } catch (err) {
    setStatus('Could not load puzzles', String(err.message || err), 'bad');
    return;
  }
  startPuzzle(pickPuzzle(state));
  // Someone new picks their own rating first, instead of getting one.
  if (mode === 'puzzles' && !state.started && !state.games && !online.remembered()) openRating();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    reloadWhenUpdated();
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('SW registration failed', err));
  }
}

init();
