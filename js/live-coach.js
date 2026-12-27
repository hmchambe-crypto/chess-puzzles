// The live coach: sits in on a game against the coach's engine and speaks up
// after moves, the way a coach next to you would. What it says is worked out
// from the rules and the engine (js/explain.js), so it works everywhere with no
// AI and no microphone. In the desktop app with an AI connected, the same facts
// are put in the AI's words, and you can ask it questions by typing or talking.

import { Chess } from './vendor/chess.js';
import { MATE } from './engine.js';
import { applyUci, uci } from './chess-util.js';
import { Talk, inDanger, lineSteps, moveWords } from './explain.js';
import { skill } from './skills.js';
import * as speech from './speech.js';
import * as coachAI from './coach-ai.js';

const COLORS = { w: '#4fa8ff', b: '#ff9a2e' };   // the same as the Analyze coach's arrows
const LOOK = { lines: 3, ms: 1200, depth: 16 };
const AI_WAIT = 4500;      // how long the voice waits for the AI's wording before using its own
const $ = (id) => document.getElementById(id);

/** Which weak spots from the training plan a kind of slip belongs to. */
const SLIPS = {
  hung: ['safe', 'loose'],        // left something to be taken
  threat: ['threat'],             // didn't see what their move attacked
  mate: ['mate1', 'mate2', 'mate3', 'backrank'],
  chance: ['loose', 'fork', 'pin', 'skewer', 'discovered', 'combo'],
};

export class LiveCoach {
  /** mode: the CoachMode this coach sits in on. */
  constructor(mode) {
    this.mode = mode;
    this.said = [];        // what's showing: [{ who, tone, title, text, arrows }]
    this.token = 0;        // bumps whenever what was said no longer fits the board
    this.voiceQueue = Promise.resolve();
    this.ai = false;       // an AI is connected (desktop app only)
    this.busy = false;     // a question is being answered
    this.mic = null;
    this.analyst = null;
    this.chat = [];
    this.earlier = [];
    this.bind();
  }

  get s() { return this.mode.s; }
  get g() { return this.mode.g; }
  get on() { return Boolean(this.s.live); }
  get talk() { return new Talk(this.g?.color || 'w'); }

  // ----- What the training plan says -----

  weak() {
    return this.mode.ctx.learn.weakSpots().map((w) => w.id);
  }

  /** A sentence tying a slip to the training plan, or ''. */
  planLine(kind) {
    const id = this.weak().find((w) => SLIPS[kind].includes(w));
    return id ? `This is on your training plan (“${skill(id).name}”). ${skill(id).tip}` : '';
  }

  planFacts() {
    const learn = this.mode.ctx.learn;
    const weak = learn.weakSpots().slice(0, 3).map((w) => `Weak spot: ${skill(w.id).name} (${skill(w.id).what}).`);
    const next = learn.focus(2, ['puzzle', 'drill']).map((id) => `Practicing next: ${skill(id).name}.`);
    return [...weak, ...next];
  }

  // ----- Speaking up -----

  /** The game has just started. */
  started() {
    this.clear();
    if (!this.on || !this.g) return;
    this.g.helped = true;
    const ids = this.mode.ctx.learn.focus(2, ['puzzle', 'drill']);
    const names = ids.map((id) => `“${skill(id).name}”`);
    const plan = names.length ? ` From your training plan, I’ll watch for ${names.join(' and ')}.` : '';
    this.say({ who: 'coach', title: 'I’m watching this game with you', text: `I’ll speak up after the moves.${plan}`, arrows: [] }, { fresh: true, reword: false });
  }

  /**
   * The player has moved. m: the move; ply: its number (0-based);
   * before, after: the engine's look at the position before and after it.
   */
  afterPlayer(m, ply, before, after) {
    if (!this.on || !this.g || !before?.best) return;
    const mode = this.mode;
    const talk = this.talk;
    const tip = mode.tipFor(m, ply, before, after);
    const fenBefore = mode.chessAt(ply).fen();
    const fenAfter = mode.chessAt(ply + 1).fen();
    const prev = ply > 0 ? lastOf(mode.chessAt(ply)) : null;
    const mine = lineSteps(fenBefore, [uci(m)], talk, { max: 1, detail: 2, prev }).steps;
    const did = mine.map((s) => s.text).join(' ');
    let text = '', arrows = mine.flatMap((s) => s.arrows), title = tip?.title || 'Your move', tone = tip?.tone || 'turn', slip = '';

    if (!tip || tip.tone === 'good') {
      text = did;
    } else if (/checkmate/.test(tip.title)) {
      const best = applyUci(new Chess(fenBefore), before.best);
      text = `There was a faster win: ${best ? moveWords(best) : 'a checkmate'}. Look at every check first.`;
      slip = 'mate';
    } else {
      const better = lineSteps(fenBefore, [before.best], talk, { max: 1, lead: (b) => `Better was ${moveWords(b)}.` }).steps;
      const reply = after?.best && tip.tone === 'bad' ? lineSteps(fenAfter, [after.best], talk, { max: 1 }).steps : [];
      text = [reply[0] && `Watch what it allows. ${reply[0].text}`, better[0]?.text].filter(Boolean).join(' ');
      arrows = reply[0] ? [{ from: after.best.slice(0, 2), to: after.best.slice(2, 4), by: other(m.color), kind: 'attack' }] : [];
      if (tip.tone === 'bad' && !this.g.tc) text += ' You can take it back and try again.';
      if (tip.tone === 'bad') slip = reply[0] && applyUci(new Chess(fenAfter), after.best)?.captured ? 'hung' : 'threat';
    }
    const plan = slip ? this.planLine(slip) : '';
    this.say({ who: 'you', tone, title: `${m.san}: ${title.replace(/[.!]$/, '')}`, text: [text, plan].filter(Boolean).join(' '), arrows },
      { fresh: true, quiet: tone === 'good' && !text, fens: [fenBefore, fenAfter] });
  }

  /** The coach's engine has replied with move `m` (number `ply`, 0-based). */
  async afterCoach(m, ply) {
    if (!this.on || !this.g) return;
    const mode = this.mode;
    const talk = this.talk;
    const me = this.g.color;
    const token = this.token;
    const fenBefore = mode.chessAt(ply).fen();
    const now = mode.chessAt(ply + 1);
    const fenAfter = now.fen();
    if (now.isGameOver()) return;
    const steps = lineSteps(fenBefore, [uci(m)], talk, { max: 1, detail: 2, prev: ply > 0 ? lastOf(mode.chessAt(ply)) : null }).steps;
    let text = steps.map((s) => s.text).join(' ');
    let arrows = steps.flatMap((s) => s.arrows);
    let tone = 'turn';
    let slip = '';
    const danger = inDanger(now, me)[0];
    if (danger && !text.includes(danger.piece.square)) {
      text += ` Careful: ${talk.piece(danger.piece)} can be taken by ${talk.piece(danger.by)}${danger.free ? ', and nothing protects it' : ''}.`;
      arrows = [...arrows, { from: danger.by.square, to: danger.piece.square, by: danger.by.color, kind: 'attack' }];
    }
    if (danger) { tone = 'bad'; slip = 'threat'; }
    const remarkAt = this.say({ who: 'they', tone, title: `They played ${m.san}`, text, arrows }, { fens: [fenBefore, fenAfter], hold: true });

    // Did that move give the player a chance? A nudge, not the answer.
    const [was, is] = await Promise.all([mode.analyzeAt(ply), mode.analyzeAt(ply + 1)]);
    if (token !== this.token || !this.on || this.g?.moves.length !== ply + 1) return;
    let nudge = '';
    if (is?.score > MATE - 100) nudge = 'You have a checkmate here. Look at every check.';
    else if (was && is && is.score + was.score >= 200 && is.score > -100) nudge = 'That was a slip by them. Look at your checks and captures before you move.';
    if (nudge) {
      slip = is.score > MATE - 100 ? 'mate' : 'chance';
      tone = 'good';
    }
    const plan = slip && slip !== 'threat' ? this.planLine(slip) : '';
    this.finish(remarkAt, { tone, text: [text, nudge, plan].filter(Boolean).join(' ') });
  }

  /** The game has ended. */
  over(result) {
    if (!this.on) return;
    const text = result === 'win' ? 'Well played. Tap Review game and we’ll go through it together.'
      : result === 'loss' ? 'Good fight. Tap Review game to see the moments that decided it.'
        : 'A draw. Tap Review game to see where it could have gone your way.';
    this.say({ who: 'coach', tone: result === 'win' ? 'good' : '', title: result === 'win' ? 'You won!' : result === 'loss' ? 'They won this one' : 'A draw', text, arrows: [] }, { reword: false });
  }

  /**
   * Shows a comment and reads it out. fresh: it starts a new turn, so earlier comments go.
   * hold: more is still being worked out, so wait for finish() before reading it. Returns the comment.
   */
  say(remark, { fresh = false, quiet = false, reword = true, fens = [], hold = false } = {}) {
    if (fresh) this.said = [];
    this.said = [...this.said.slice(-1), remark];
    remark.fens = fens;
    remark.reword = reword;
    remark.quiet = quiet;
    remark.token = this.token;
    this.render();
    this.draw();
    if (!hold) this.finish(remark, {});
    return remark;
  }

  /** The comment is complete: put it in the AI's words if there is one, and read it out. */
  finish(remark, changes) {
    Object.assign(remark, changes);
    if (remark.token !== this.token) return;
    this.render();
    if (remark.quiet || !remark.text) return;
    const brief = Boolean(this.g?.tc);
    const own = brief ? firstSentences(remark.text, 2) : remark.text;
    let worded = Promise.resolve(null);
    if (this.ai && remark.reword && !brief) {
      const notes = `${remark.title}. ${remark.text}`;
      worded = Promise.race([
        coachAI.remark({ notes, fens: remark.fens, plan: this.planFacts(), earlier: this.earlier.slice(-3) }).catch((err) => { console.warn(err); return null; }),
        new Promise((r) => setTimeout(() => r(null), AI_WAIT)),
      ]).then((text) => {
        if (!text || remark.token !== this.token) return null;
        remark.text = text;
        remark.ai = true;
        this.render();
        return text;
      });
    }
    const plies = this.g?.moves.length ?? 0;
    this.voiceQueue = this.voiceQueue.then(async () => {
      const text = (await worded) || own;
      this.earlier = [...this.earlier, text].slice(-4);
      // Old news once the game has moved on.
      if (!this.s.liveVoice || remark.token !== this.token || !this.mode.active || (this.g?.moves.length ?? 0) > plies + 1) return;
      await speech.say(text);
    });
  }

  /** Forgets what was said: after a take-back, a new game, or leaving. */
  clear() {
    this.token++;
    this.said = [];
    this.chat = [];
    speech.stop();
    this.render();
  }

  draw() {
    const last = this.said.at(-1);
    if (!last?.arrows?.length || this.mode.viewPly !== null || this.mode.idea) return;
    this.mode.ctx.board.setAutoShapes(last.arrows.map((a, n) => ({
      from: a.from, to: a.to, color: a.kind === 'guard' ? '#c9d8f5' : COLORS[a.by], star: true, dashed: a.kind === 'guard', after: 300 + n * 350,
    })));
  }

  // ----- Switching it on and off -----

  setOn(on) {
    this.s.live = on;
    if (on && this.mode.playing()) {
      this.g.helped = true;
      this.say({ who: 'coach', title: 'I’m watching this game with you', text: 'I’ll speak up after the moves.', arrows: [] }, { fresh: true, reword: false });
    }
    if (!on) {
      this.clear();
      this.stopMic();
      this.mode.ctx.board.setAutoShapes([]);
    }
    this.mode.ctx.save();
    this.mode.renderSetup();
    this.mode.update();
  }

  /** An AI was connected or removed (desktop app only). */
  setAI(on) {
    this.ai = on;
    if (!on) this.stopMic();
    this.render();
  }

  render() {
    const g = this.g;
    const on = this.on;
    $('live-toggle').setAttribute('aria-pressed', String(on));
    $('live-toggle').textContent = on ? 'On' : 'Off';
    $('live-voice').hidden = !on || !speech.supported;
    $('live-voice').setAttribute('aria-pressed', String(Boolean(this.s.liveVoice)));
    $('live-voice').textContent = this.s.liveVoice ? '🔊 Voice on' : '🔇 Voice off';
    $('live-mic').hidden = !on || !this.ai;
    $('live-mic').setAttribute('aria-pressed', String(Boolean(this.mic)));
    $('live-mic').textContent = this.mic ? '🎙 Mic on' : '🎙 Mic off';
    $('live-ask').hidden = !on || !this.ai || !g;
    $('live-send').disabled = this.busy;
    $('live-send').classList.toggle('busy', this.busy);
    if (!on || !this.ai) $('live-note').hidden = true;
    const box = $('live-says');
    box.hidden = !on;
    if (!on) return;
    const html = this.said.length
      ? this.said.map((r) => `<div class="live-line ${r.tone || ''}"><b>${esc(r.title)}</b>${r.text ? ` <span>${esc(r.text)}</span>` : ''}</div>`).join('')
      : `<div class="live-line muted">${g && !g.result ? 'I’ll speak up after the moves.' : 'Start a game and I’ll talk you through it as you play.'}</div>`;
    if (box.innerHTML !== html) box.innerHTML = html;
    $('live-rated').hidden = !(g?.tc && !g.result && this.mode.ctx.ratings.get(this.mode.ratingKind(g.tc)) !== null);
  }

  // ----- Questions (desktop app with an AI connected) -----

  note(text) {
    $('live-note').textContent = text;
    $('live-note').hidden = !text;
  }

  /** What a question about the position on the board is given to work with (see js/coach-ai.js). */
  asked() {
    const mode = this.mode;
    const g = this.g;
    const n = g.moves.length;
    const chess = mode.chessAt(n);
    this.analyst ||= import('./analyst.js').then(({ Analyst }) => new Analyst());
    return {
      fen: chess.fen(),
      last: n > 0 ? { fen: mode.chessAt(n - 1).fen(), move: g.moves[n - 1] } : null,
      trail: chess.history({ verbose: true }),
      book: null,
      look: async (fen) => (await this.analyst).look(fen, LOOK),
      talk: this.talk,
      me: g.color,
    };
  }

  async ask(question) {
    if (!this.ai || !this.g || this.busy || !question) return;
    if (this.s.liveVoice) speech.prime();
    const token = ++this.token;
    this.busy = true;
    this.note('');
    this.render();
    let answer = null, problem = '';
    try {
      answer = await coachAI.answer(question, this.asked(), this.chat);
    } catch (err) {
      problem = err instanceof coachAI.CoachAIError ? err.message : 'Something went wrong. Try again in a moment.';
      if (!(err instanceof coachAI.CoachAIError)) console.error(err);
    }
    this.busy = false;
    this.render();
    if (token !== this.token || !this.mode.active) return;
    if (!answer) return this.note(problem);
    const text = answer.steps.map((s) => s.text).join(' ');
    this.chat = [...this.chat, { question, answer: text }].slice(-3);
    $('live-q').value = '';
    if (this.mode.playing()) this.g.helped = true;
    const first = answer.steps[0];
    this.say({ who: 'coach', title: answer.title, text, arrows: first?.move ? [] : first?.arrows || [] }, { fresh: true, reword: false });
  }

  async toggleMic() {
    if (this.mic) return this.stopMic();
    if (this.s.liveVoice) speech.prime();
    const { OpenMic } = await import('./mic.js');
    const mic = new OpenMic({
      onSpeech: (clip) => this.heard(clip),
      onTalking: (on) => $('live-mic').classList.toggle('talking', on),
      // Not while the coach is talking (it would hear itself) or an answer is on its way.
      blocked: () => !this.mode.active || this.busy || speech.speaking(),
    });
    try {
      await mic.start();
    } catch (err) {
      return this.note(err.message);
    }
    this.mic = mic;
    this.note('Listening. Ask a question, or say a move like “knight f3”.');
    this.render();
  }

  stopMic() {
    if (!this.mic) return;
    this.mic.stop();
    this.mic = null;
    $('live-mic').classList.remove('talking');
    this.render();
  }

  /** Something was said: a move is played, anything else is a question for the coach. */
  async heard(clip) {
    const plies = this.g?.moves.length;
    let text = '';
    this.busy = true;
    try {
      text = await coachAI.transcribe(clip);
    } catch (err) {
      this.note(err instanceof coachAI.CoachAIError ? err.message : 'Couldn’t work out what was said.');
    } finally {
      this.busy = false;
    }
    // A cough or a word in passing: not worth an answer.
    if (!this.mic || !this.mode.active || !this.g || this.g.moves.length !== plies || text.replace(/[^a-z0-9]/gi, '').length < 2) return;
    const { spokenMove } = await import('./voice-moves.js');
    const move = this.mode.myTurn() && spokenMove(this.mode.chess.moves({ verbose: true }), text);
    if (move) {
      this.note(`Heard: ${text}`);
      this.mode.onMove(move.from, move.to);
    } else {
      $('live-q').value = text;
      this.ask(text);
    }
  }

  bind() {
    $('live-toggle').addEventListener('click', () => this.setOn(!this.on));
    $('coach-live').addEventListener('change', (e) => this.setOn(e.target.checked));
    $('live-voice').addEventListener('click', () => {
      this.s.liveVoice = !this.s.liveVoice;
      if (this.s.liveVoice) speech.prime();
      else speech.stop();
      this.mode.ctx.save();
      this.render();
    });
    $('live-mic').addEventListener('click', () => this.toggleMic());
    $('live-ask').addEventListener('submit', (e) => {
      e.preventDefault();
      this.ask($('live-q').value.trim());
    });
  }
}

const other = (c) => (c === 'w' ? 'b' : 'w');
const lastOf = (chess) => chess.history({ verbose: true }).at(-1) || null;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const firstSentences = (text, n) => (text.match(/[^.!?]+[.!?]+/g) || [text]).slice(0, n).join('').trim();
