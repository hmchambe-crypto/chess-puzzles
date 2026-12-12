import { Chess } from './vendor/chess.js';
import { Board } from './board.js';
import * as themes from './themes.js';
import * as store from './store.js';
import { loadPuzzles, pickPuzzle, recordResult, FOCUS_OPTIONS, countForFocus } from './puzzles.js';
import { playMove } from './sound.js';

const $ = (id) => document.getElementById(id);

let state = store.load();
let chess = new Chess();
let puzzle = null;
let step = 0;          // index into puzzle.moves of the move the player must find
let graded = false;    // has this puzzle already counted toward the rating?
let usedHint = false;
let hintLevel = 0;
let finished = false;
let busy = false;      // opponent or solution moves are playing
let autoNextTimer = null;

const board = new Board($('board'), {
  pieceUrl: (code) => themes.pieceUrl(state.settings.pieces, code),
  destsFor: (sq) => {
    if (!puzzle || finished || busy) return [];
    const piece = chess.get(sq);
    if (!piece || piece.color !== chess.turn()) return [];
    return chess.moves({ square: sq, verbose: true }).map((m) => m.to);
  },
  onMove: (from, to) => onUserMove(from, to),
});

// ---------- Rendering helpers ----------

function positionMap() {
  const map = {};
  for (const row of chess.board()) {
    for (const p of row) if (p) map[p.square] = p.color + p.type.toUpperCase();
  }
  return map;
}

function kingInCheckSquare() {
  if (!chess.inCheck()) return null;
  for (const row of chess.board()) {
    for (const p of row) if (p && p.type === 'k' && p.color === chess.turn()) return p.square;
  }
  return null;
}

function drawPosition(move) {
  board.setPosition(positionMap(), move);
  board.setMarks({
    last: move ? [move.from, move.to] : [],
    check: kingInCheckSquare(),
    hint: [],
  });
}

function setStatus(title, sub = '', tone = '') {
  $('status-title').textContent = title;
  $('status-sub').textContent = sub;
  $('status').className = 'status ' + tone;
}

function colorName(c) {
  return c === 'w' ? 'White' : 'Black';
}

function updateStats(delta) {
  const r = $('rating');
  r.textContent = state.rating;
  r.classList.remove('up', 'down');
  if (delta) {
    r.classList.add(delta > 0 ? 'up' : 'down');
    setTimeout(() => r.classList.remove('up', 'down'), 1500);
  }
  $('streak').textContent = state.streak;
  $('solved-count').textContent = state.solved;
  $('failed-count').textContent = state.failed;
  $('best-streak').textContent = state.bestStreak;
  $('history').innerHTML = state.history
    .map((h) => `<span class="${h.result}" title="Puzzle ${h.rating}">${h.delta > 0 ? '+' : ''}${h.delta}</span>`)
    .join('');
}

function updateButtons() {
  $('hint-btn').disabled = !puzzle || finished || busy;
  $('solution-btn').disabled = !puzzle || finished || busy;
  $('next-btn').textContent = finished ? 'Next puzzle' : 'Skip';
  $('next-btn').classList.toggle('primary', finished);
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

function uci(m) {
  return m.from + m.to + (m.promotion || '');
}

// chess.js throws on illegal moves; return null instead.
function tryMove(move) {
  try {
    return chess.move(move);
  } catch {
    return null;
  }
}

function applyUci(u) {
  return tryMove({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function startPuzzle(p) {
  clearTimeout(autoNextTimer);
  puzzle = p;
  step = 1;
  graded = false;
  usedHint = false;
  hintLevel = 0;
  finished = false;
  busy = true;
  chess = new Chess(p.fen);
  // The first move in the data is the opponent's; the player has the other color.
  const playerColor = chess.turn() === 'w' ? 'b' : 'w';
  board.setOrientation(playerColor);
  drawPosition(null);
  board.setMarks({ wrong: [], right: [] });
  board.setInteractive(false);
  showInfo(false);
  setStatus('Get ready…', `You play ${colorName(playerColor)}`);
  updateButtons();

  await wait(700);
  if (puzzle !== p) return;
  const m = applyUci(p.moves[0]);
  playMove(state.settings.sound, m);
  drawPosition(m);
  busy = false;
  board.setInteractive(true);
  setStatus('Your turn', `Find the best move for ${colorName(playerColor)}.`, 'turn');
  updateButtons();
}

async function onUserMove(from, to) {
  if (!puzzle || finished || busy) return;
  const p = puzzle;
  const piece = chess.get(from);
  let promotion;
  if (piece?.type === 'p' && (to[1] === '8' || to[1] === '1')) {
    promotion = await board.askPromotion(piece.color);
    if (!promotion) {
      drawPosition(lastMove());
      return;
    }
  }
  const before = chess.fen();
  const m = tryMove({ from, to, promotion });
  if (!m) {
    drawPosition(lastMove());
    return;
  }
  const expected = p.moves[step];
  const isLast = step === p.moves.length - 1;
  // Like Lichess, any move that gives checkmate counts on the final move.
  const correct = uci(m) === expected || (isLast && chess.isCheckmate());

  playMove(state.settings.sound, m);
  drawPosition(m);

  if (!correct) {
    busy = true;
    board.setInteractive(false);
    board.setMarks({ wrong: [m.to] });
    if (!graded) grade('loss');
    setStatus("That's not it", 'Try again, or tap Solution to see the answer.', 'bad');
    updateButtons();
    await wait(800);
    if (puzzle !== p) return;
    chess.load(before);
    board.setMarks({ wrong: [] });
    drawPosition(lastMove());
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
  if (puzzle !== p) return;
  const reply = applyUci(p.moves[step]);
  step += 1;
  playMove(state.settings.sound, reply);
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
  const delta = recordResult(state, puzzle, result);
  store.save(state);
  updateStats(delta);
  return delta;
}

function finish(solved) {
  finished = true;
  busy = false;
  board.setInteractive(false);
  let delta = null;
  if (!graded) delta = grade(usedHint ? 'assist' : 'win');
  const last = state.history[0];
  if (solved && delta !== null) {
    const sign = delta > 0 ? '+' : '';
    setStatus(usedHint ? 'Solved with a hint' : 'Solved!', `Rating ${sign}${delta} · Streak ${state.streak}`, 'good');
  } else if (solved) {
    setStatus('Solved', `This one counted as missed (${last.delta}). Streak reset.`, 'good');
  } else {
    setStatus('Solution shown', `Rating ${last?.delta ?? ''} · Streak reset`, 'bad');
  }
  showInfo(true);
  updateButtons();
  if (state.settings.autoNext && solved) {
    autoNextTimer = setTimeout(nextPuzzle, 1500);
  }
}

function showHint() {
  if (!puzzle || finished || busy) return;
  usedHint = true;
  const u = puzzle.moves[step];
  hintLevel = Math.min(2, hintLevel + 1);
  const squares = hintLevel === 1 ? [u.slice(0, 2)] : [u.slice(0, 2), u.slice(2, 4)];
  board.setMarks({ hint: squares });
  setStatus('Hint', hintLevel === 1 ? 'Move this piece. Tap Hint again to see where.' : 'Move here.', 'turn');
}

async function showSolution() {
  if (!puzzle || finished || busy) return;
  const p = puzzle;
  if (!graded) grade('loss');
  busy = true;
  board.setInteractive(false);
  updateButtons();
  setStatus('Showing solution…', '', 'bad');
  while (step < p.moves.length) {
    await wait(700);
    if (puzzle !== p) return;
    const m = applyUci(p.moves[step]);
    step += 1;
    playMove(state.settings.sound, m);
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
  await Promise.all([themes.applyBoard(state.settings.board), themes.applyStyle(state.settings.style)]);
  board.refreshPieceImages();
  $('board').classList.toggle('no-coords', !state.settings.coords);
  const set = r.pieces.find((s) => s.id === state.settings.pieces);
  $('piece-credit').textContent = set?.credit ? `Pieces: ${set.name} by ${set.credit}.` : '';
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
  return `<div class="mini-board"${style}>${cells.join('')}</div>`;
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
        <div class="swatch" style="background:${v.background}">
          <div class="bar" style="background:${v.surface}"></div>
          <div class="chip" style="background:${v.accent}"></div>
        </div><span class="name">${st.name}</span></button>`;
    })
    .join('');

  $('focus-select').innerHTML = FOCUS_OPTIONS.map(([id, label]) => {
    const n = countForFocus(id);
    return `<option value="${id}" ${id === s.focus ? 'selected' : ''} ${n === 0 ? 'disabled' : ''}>${label} (${n})</option>`;
  }).join('');
  $('coords-toggle').checked = s.coords;
  $('sound-toggle').checked = s.sound;
  $('autonext-toggle').checked = s.autoNext;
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
  toggle('coords-toggle', 'coords', () => $('board').classList.toggle('no-coords', !state.settings.coords));
  toggle('sound-toggle', 'sound');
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
    state = store.resetProgress(state);
    store.save(state);
    updateStats();
    btn.classList.remove('armed');
    btn.textContent = 'Progress reset';
  });
}

// ---------- Start ----------

async function init() {
  bindSettings();
  $('hint-btn').addEventListener('click', showHint);
  $('solution-btn').addEventListener('click', showSolution);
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

  try {
    await loadPuzzles();
  } catch (err) {
    setStatus('Could not load puzzles', String(err.message || err), 'bad');
    return;
  }
  startPuzzle(pickPuzzle(state));

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('SW registration failed', err));
  }
}

init();
