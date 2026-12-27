// Free questions to the coach, answered through an AI that the player has
// connected themselves. Only the desktop app has one (window.desktop.ai): the
// web app never talks to an AI.
//
// The AI is only the voice. It is given a sheet of facts worked out by the
// engine and the app's own coach (js/explain.js), may ask the engine for more
// through tools, and its answer is checked against the board before it is
// shown. An answer that names an illegal move or a piece that isn't there is
// sent back once, and dropped if it is still wrong.
//
// An answer has the same shape as the built-in ones: { title, steps }, see js/explain.js.

import { Chess } from './vendor/chess.js';
import { applyUci, colorName, pieceName, uci } from './chess-util.js';
import { QUESTIONS, Talk, aboutPiece, inDanger, judge, whoIsWinning } from './explain.js';
import { MATE } from './engine.js';
import { whiteScore } from './insight.js';
import { pieces } from './skills.js';

const bridge = globalThis.desktop?.ai ?? null;

/** Whether this is the desktop app, which is the only place an AI can be connected. */
export const available = Boolean(bridge);

const ROUNDS = 6;          // calls to the AI for one question, tool calls included
const MAX_STEPS = 6;
const HISTORY = 3;         // earlier questions the AI is reminded of
const NOTES = ['why', 'best', 'threat', 'danger'];
const SQUARE = /^[a-h][1-8]$/;
const FAILED = { title: 'I’m not sure', steps: [{ text: 'My answer didn’t match the board, so I won’t say it. Try asking another way, or use the buttons below.', arrows: [], rings: [] }] };

const RULES = `You are a friendly chess coach sitting next to a learner, looking at the same board. They ask you questions out loud.

How to talk:
- Short, plain sentences a beginner understands. One or two sentences per step.
- Say what a piece does before naming squares: "your knight in the middle" is better than "Nd5". No engine numbers and no jargon without explaining it.
- Call the learner "you" when you know which side they play. Be honest and encouraging.

Rules about chess facts:
- You cannot work out chess moves yourself. Every chess fact you state must come from FACTS or from a tool result.
- Before you talk about a move or idea that FACTS doesn't cover, call look_at_line to see what really happens.
- If you still can't tell, say so. Never guess.
- If the question isn't about chess or this position, say briefly that you can only help with the chess.

Answer by calling "say" with 1 to 5 steps. A step can play one move on the board, written like Nf3 or exd5. Moves are played one after another starting from the current position, so each must be legal in the position the earlier steps reached. Set back_to_start to true on a step to put the board back to the current position first, to show a different line. Arrows point from a piece's square to a square it attacks, protects or moves to; rings mark a square.`;

const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'look_at_line',
      description: 'Plays moves from the current position and asks the chess engine what the result is: who is better, the best continuation, and what is in danger. Use it to check any move or idea before talking about it.',
      strict: true,
      parameters: {
        type: 'object',
        properties: { moves: { type: 'array', items: { type: 'string' }, description: 'Moves in order from the current position, like ["Nf3", "d5"]. May be empty.' } },
        required: ['moves'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'about_piece',
      description: 'Says what the piece on a square of the current position attacks, protects and is attacked by.',
      strict: true,
      parameters: {
        type: 'object',
        properties: { square: { type: 'string', description: 'A square such as e4.' } },
        required: ['square'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'say',
      description: 'Gives the answer to the learner. It is shown and read aloud step by step.',
      strict: true,
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'A few words naming the answer.' },
          steps: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                text: { type: 'string', description: 'What the coach says: one or two short sentences.' },
                move: { type: ['string', 'null'], description: 'A move to play on the board before the sentence, or null.' },
                back_to_start: { type: 'boolean', description: 'Put the board back to the current position before this step.' },
                arrows: { type: 'array', items: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } }, required: ['from', 'to'], additionalProperties: false } },
                rings: { type: 'array', items: { type: 'string' } },
              },
              required: ['text', 'move', 'back_to_start', 'arrows', 'rings'],
              additionalProperties: false,
            },
          },
        },
        required: ['title', 'steps'],
        additionalProperties: false,
      },
    },
  },
];

// ---------- Facts ----------

const neutral = new Talk(null);
const side = (c) => colorName(c).toLowerCase();
const named = (p) => `${colorName(p.color)} ${pieceName(p.type)} on ${p.square}`;

/** Plays a move written as "Nf3" or "g1f3". Returns the chess.js move, or null. */
function play(chess, text) {
  const t = String(text).trim();
  try {
    return chess.move(t);
  } catch {
    return /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(t) ? applyUci(chess, t) : null;
  }
}

/** The first moves of an engine line, as "Nf3 d5 c4". */
function sanLine(fen, line, max = 6) {
  const chess = new Chess(fen);
  const out = [];
  for (const u of line.slice(0, max)) {
    const m = applyUci(chess, u);
    if (!m) break;
    out.push(m.san);
  }
  return out.join(' ');
}

function ending(chess) {
  if (chess.isCheckmate()) return `Checkmate: ${colorName(chess.turn() === 'w' ? 'b' : 'w')} has won.`;
  if (chess.isStalemate()) return 'Stalemate: a draw.';
  return 'The game is a draw.';
}

function dangers(chess) {
  return ['w', 'b'].flatMap((c) => inDanger(chess, c).map((d) =>
    `${named(d.piece)} can be taken by the ${pieceName(d.by.type)} on ${d.by.square}, which wins ${d.gain} point${d.gain === 1 ? '' : 's'}${d.free ? ' (nothing protects it)' : ''}`));
}

function describe(chess) {
  const of = (c) => pieces(chess, c).map((p) => `${pieceName(p.type)} ${p.square}`).join(', ');
  return { white: of('w'), black: of('b') };
}

/** What the engine and the coach know about the position the question is about. */
async function factSheet(q) {
  const chess = new Chess(q.fen);
  const turn = chess.turn();
  const facts = {
    learner_plays: q.me ? side(q.me) : 'not known: say White and Black',
    side_to_move: side(turn),
    move_number: Number(q.fen.split(' ')[5]) || 1,
    moves_so_far: q.trail.slice(-24).map((m) => m.san).join(' ') || 'none',
    pieces: describe(chess),
    in_check: chess.inCheck(),
  };
  if (q.book?.name) facts.opening = q.book.name;
  if (chess.isGameOver()) return { ...facts, game_over: ending(chess) };

  const seen = await q.look(q.fen);
  if (seen?.lines.length) {
    facts.evaluation = whoIsWinning(whiteScore(seen.lines[0].score, turn), neutral);
    facts.best_moves = seen.lines.map((l) => ({
      move: sanLine(q.fen, l.line, 1),
      then: sanLine(q.fen, l.line),
      leads_to: whoIsWinning(whiteScore(l.score, turn), neutral),
    }));
  }
  facts.in_danger = dangers(chess);
  if (q.last) {
    const before = await q.look(q.last.fen);
    const m = applyUci(new Chess(q.last.fen), q.last.move);
    if (m && before?.lines.length) {
      const after = seen?.lines.length ? -seen.lines[0].score : 0;
      facts.last_move = { move: m.san, by: side(m.color), how_good: judge(before.lines[0], q.last.move, after, q.book).label, engine_preferred: sanLine(q.last.fen, before.lines[0].line, 1) };
    }
  }
  // The built-in coach's own answers, which are already checked against the engine.
  facts.coach_notes = {};
  for (const kind of NOTES) {
    if (kind === 'why' && !q.last) continue;
    try {
      const a = await QUESTIONS[kind]({ ...q, talk: neutral });
      if (a) facts.coach_notes[kind] = a.steps.map((s) => s.text).join(' ');
    } catch (err) {
      console.warn(err);
    }
  }
  return facts;
}

// ---------- Tools ----------

async function lookAtLine(q, moves) {
  const chess = new Chess(q.fen);
  const played = [];
  for (const text of Array.isArray(moves) ? moves.slice(0, 12) : []) {
    const m = play(chess, text);
    if (!m) return { error: `${text} is not a legal move ${played.length ? `after ${played.join(' ')}` : 'in the current position'}. Legal moves there: ${chess.moves().join(', ')}` };
    played.push(m.san);
  }
  const out = { played: played.join(' ') || 'nothing (the current position)', side_to_move: side(chess.turn()), in_check: chess.inCheck(), pieces: describe(chess) };
  if (chess.isGameOver()) return { ...out, game_over: ending(chess) };
  const seen = await q.look(chess.fen());
  if (!seen?.lines.length) return { ...out, error: 'The engine could not look at this right now.' };
  const top = seen.lines[0];
  return {
    ...out,
    evaluation: whoIsWinning(whiteScore(top.score, chess.turn()), neutral),
    forced_mate: top.score > MATE - 200 || top.score < -MATE + 200,
    best_continuation: sanLine(chess.fen(), top.line),
    in_danger: dangers(chess),
  };
}

function aboutSquare(q, square) {
  const sq = String(square).trim().toLowerCase();
  const a = SQUARE.test(sq) && aboutPiece(q.fen, sq, neutral);
  return a ? { piece: a.title, facts: a.steps.map((s) => s.text) } : { error: `There is no piece on ${square} in the current position.` };
}

// ---------- Checking the answer ----------

const PIECE_ON = /\b(king|queen|rook|bishop|knight|pawn)s? (?:on|at|from) ([a-h][1-8])\b/gi;
const LETTER = { king: 'k', queen: 'q', rook: 'r', bishop: 'b', knight: 'n', pawn: 'p' };

/**
 * Turns what the AI said into steps the board can play, or lists what is wrong with it.
 * @returns {{ answer?: { title, steps }, errors: string[] }}
 */
export function checkAnswer(fen, said) {
  const errors = [];
  const steps = [];
  const list = Array.isArray(said?.steps) ? said.steps.slice(0, MAX_STEPS) : [];
  if (!list.length) return { errors: ['Give at least one step.'] };
  let chess = new Chess(fen);
  list.forEach((s, i) => {
    const n = i + 1;
    const text = String(s.text ?? '').trim();
    if (!text) errors.push(`Step ${n} has no text.`);
    const step = { text: text.slice(0, 600), arrows: [], rings: [] };
    if (s.back_to_start && i > 0) {
      chess = new Chess(fen);
      step.back = 'now';
    }
    const before = new Chess(chess.fen());
    if (s.move) {
      const m = play(chess, s.move);
      if (m) step.move = uci(m);
      else errors.push(`Step ${n}: ${s.move} is not a legal move in the position that step starts from. Legal moves there: ${chess.moves().join(', ')}`);
    }
    // A piece the text places on a square has to be there, before or after the step's move.
    for (const [, name, sq] of text.matchAll(PIECE_ON)) {
      const type = LETTER[name.toLowerCase()];
      if (![before, chess].some((c) => c.get(sq)?.type === type)) errors.push(`Step ${n} says there is a ${name.toLowerCase()} on ${sq}, but there isn't one.`);
    }
    for (const a of Array.isArray(s.arrows) ? s.arrows.slice(0, 6) : []) {
      const piece = SQUARE.test(a?.from) && SQUARE.test(a?.to) && chess.get(a.from);
      // An arrow from an empty square is only decoration gone wrong: leave it out.
      if (piece) step.arrows.push({ from: a.from, to: a.to, by: piece.color, kind: chess.get(a.to)?.color === piece.color ? 'guard' : 'attack' });
    }
    for (const sq of Array.isArray(s.rings) ? s.rings.slice(0, 6) : []) {
      if (SQUARE.test(sq)) step.rings.push({ square: sq, by: chess.get(sq)?.color || chess.turn() });
    }
    steps.push(step);
  });
  return errors.length ? { errors } : { errors, answer: { title: String(said.title || 'The coach').slice(0, 80), steps } };
}

// ---------- Asking ----------

/** Thrown when the AI could not be reached or refused: its message can be shown as it is. */
export class CoachAIError extends Error {}

/**
 * Answers a typed question about a position.
 * q: { fen, last, trail, book, look } as for QUESTIONS in js/explain.js, plus me ('w' | 'b' | null).
 * history: earlier [{ question, answer }] of this conversation, oldest first.
 * Resolves to { title, steps }.
 */
export async function answer(question, q, history = []) {
  const facts = await factSheet(q);
  const messages = [{ role: 'system', content: RULES }];
  for (const h of history.slice(-HISTORY)) {
    messages.push({ role: 'user', content: h.question }, { role: 'assistant', content: h.answer });
  }
  messages.push({ role: 'user', content: `FACTS about the current position:\n${JSON.stringify(facts, null, 1)}\n\nThe learner asks: ${question}` });

  let corrected = false;
  for (let round = 0; round < ROUNDS; round++) {
    const r = await bridge.chat({ messages, tools: TOOLS, tool_choice: 'required', parallel_tool_calls: false });
    if (!r.ok) throw new CoachAIError(r.error);
    const calls = r.message.tool_calls || [];
    if (!calls.length) {
      // It answered in plain words instead of calling "say": check those the same way.
      const { answer: plain } = checkAnswer(q.fen, { title: 'The coach', steps: [{ text: r.message.content, move: null, back_to_start: false, arrows: [], rings: [] }] });
      return plain || FAILED;
    }
    messages.push({ role: 'assistant', content: r.message.content ?? null, tool_calls: calls });
    let wrong = false;
    for (const call of calls) {
      let args = {};
      try { args = JSON.parse(call.function.arguments || '{}'); } catch { /* answered below as a mistake */ }
      let result;
      if (call.function.name === 'look_at_line') result = await lookAtLine(q, args.moves);
      else if (call.function.name === 'about_piece') result = aboutSquare(q, args.square);
      else if (call.function.name === 'say') {
        const checked = checkAnswer(q.fen, args);
        if (checked.answer) return checked.answer;
        wrong = true;
        result = { error: 'That answer does not match the board. Fix these and call say again.', problems: checked.errors };
      } else result = { error: 'There is no such tool.' };
      messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
    }
    if (wrong) {
      if (corrected) return FAILED;
      corrected = true;
    }
  }
  return FAILED;
}

// ---------- Live coaching ----------

const LIVE_RULES = `You are a friendly chess coach sitting next to a learner while they play a game. You speak up for a moment after a move.

- Say one or two short, plain sentences a beginner understands. Call the learner "you" and the other player "they".
- Use only the chess facts in NOTES. Do not add moves, squares, threats or judgements of your own, because you cannot work out chess yourself.
- Never give away a move for the learner's coming turn unless NOTES names it.
- If TRAINING_PLAN lists something that fits what just happened, tie it in with a few words. Otherwise leave the plan out.
- Don't repeat the wording of EARLIER. No greetings, no engine numbers, no jargon.
- Answer with only the words you say aloud.`;

const MOVE_WORD = /\b(?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8]|O-O(?:-O)?)\b/g;
const SQUARE_WORD = /\b[a-h][1-8]\b/g;

/**
 * Says a live comment in the AI's own words, or resolves to null when it can't be trusted or reached.
 * notes: what the built-in coach worked out (sentences). fens: positions a named piece may stand in.
 * plan: lines about the learner's training plan. earlier: the last few comments.
 */
export async function remark({ notes, fens, plan = [], earlier = [] }) {
  if (!bridge) return null;
  const content = `NOTES:\n${notes}\n\nTRAINING_PLAN:\n${plan.join('\n') || 'nothing yet'}\n\nEARLIER:\n${earlier.join('\n') || 'nothing yet'}`;
  const r = await bridge.chat({ messages: [{ role: 'system', content: LIVE_RULES }, { role: 'user', content }] });
  if (!r.ok) throw new CoachAIError(r.error);
  const text = String(r.message.content ?? '').trim().replace(/^["“]|["”]$/g, '');
  if (!text || text.length > 420) return null;
  // Every square and move it names has to come from the notes, and every piece has to stand where it says.
  const known = new Set(notes.match(SQUARE_WORD) || []);
  if ((text.match(SQUARE_WORD) || []).some((sq) => !known.has(sq))) return null;
  if ((text.match(MOVE_WORD) || []).some((mv) => !notes.includes(mv))) return null;
  const boards = fens.map((f) => new Chess(f));
  for (const [, name, sq] of text.matchAll(PIECE_ON)) {
    if (!boards.some((c) => c.get(sq)?.type === LETTER[name.toLowerCase()])) return null;
  }
  return text;
}

// ---------- Listening ----------

/** Turns a clip from the open mic (js/mic.js) into text. Resolves to '' when nothing clear was said. */
export async function transcribe(clip) {
  const r = await bridge.transcribe(clip);
  if (!r.ok) throw new CoachAIError(r.error);
  return r.text.trim();
}

// ---------- Settings ----------

const $ = (id) => document.getElementById(id);

/** Draws the "Coach AI" part of Settings. onChange(connected) is told when an AI is connected or removed. */
export async function bindSettings(onChange) {
  if (!available) return;
  $('ai-settings').hidden = false;
  const show = (s, note = '') => {
    $('ai-off').hidden = s.connected;
    $('ai-on').hidden = !s.connected;
    $('ai-model').innerHTML = s.models.map((m) => `<option${m === s.model ? ' selected' : ''}>${m}</option>`).join('');
    $('ai-status').textContent = note || (s.connected
      ? `Connected to OpenAI.${s.kept ? '' : ' This computer can’t keep the key safely, so it is forgotten when the app closes.'}`
      : 'Not connected.');
    onChange(s.connected);
  };
  $('ai-off').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('ai-connect').disabled = true;
    $('ai-status').textContent = 'Checking the key with OpenAI…';
    const r = await bridge.connect($('ai-key').value);
    $('ai-connect').disabled = false;
    if (!r.ok) {
      $('ai-status').textContent = r.error;
      return;
    }
    $('ai-key').value = '';
    show(r);
  });
  $('ai-model').addEventListener('change', async () => show(await bridge.setModel($('ai-model').value)));
  $('ai-disconnect').addEventListener('click', async () => show(await bridge.disconnect(), 'Disconnected. The key has been removed from this computer.'));
  show(await bridge.status());
}
