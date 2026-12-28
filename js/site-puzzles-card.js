// The card on the import page for Chess.com puzzle times: the player adds a
// screen recording (or screenshots, or pasted text) of their "Recent Puzzles"
// list, it is read on this device, they see what was found, and only the
// numbers are kept. The reading is in js/puzzle-shots.js, the saved list and
// its sums in js/site-puzzles.js.

import { ReadError, openReader } from './ocr.js';
import { ShotReader, Stopped } from './puzzle-shots.js';
import { picturesSource, recordingSource } from './shot-source.js';
import { addReading, clock, load, parseText, save, stats } from './site-puzzles.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const many = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;
const date = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const pct = (n, of) => (of ? `${Math.round((n / of) * 100)}%` : '–');
const signed = (n) => (n > 0 ? `+${n}` : String(n));
const SHOWN = 12;   // latest puzzles listed

// In a table the year is only said when it isn't this one, so the row fits a phone.
const shortDate = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(new Date(t).getFullYear() === new Date().getFullYear() ? {} : { year: '2-digit' }) });
const rowHtml = (p) => `<tr class="${p.got === p.of ? 'ok' : 'miss'}"><td>${p.day ? esc(shortDate(p.day)) : '–'}</td><td>${p.rating}</td><td>${p.got}/${p.of}</td>
  <td>${clock(p.target)}</td><td class="${p.mine <= p.target ? 'fast' : ''}">${clock(p.mine)}</td><td>${signed(p.change)}</td></tr>`;
const tableHtml = (list, caption) => `<div class="sp-scroll"><table class="sp-table"><caption>${esc(caption)}</caption>
  <thead><tr><th>Day</th><th>Rating</th><th>Moves</th><th>Target</th><th>Yours</th><th>Points</th></tr></thead>
  <tbody>${list.map(rowHtml).join('')}</tbody></table></div>`;

export class SitePuzzlesCard {
  constructor() {
    this.saved = null;      // the saved puzzles, once loaded
    this.busy = null;       // { text, done: 0-1, stop() } while reading
    this.found = null;      // what a reading gave, waiting for a yes: { reading, merged, added }
    this.message = null;    // { tone, text }
    this.pasting = false;
    this.asking = false;    // about to remove everything
    this.el = null;
  }

  /** Draws the card into `el` (again after the page around it was redrawn). */
  mount(el) {
    this.el = el;
    if (!el.dataset.wired) {
      el.dataset.wired = '1';
      el.addEventListener('click', (e) => this.onClick(e));
      // A screenshot can be pasted straight in, and so can copied text.
      el.addEventListener('paste', (e) => {
        const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
        if (files.length) { e.preventDefault(); this.readFiles(files); }
      });
      el.addEventListener('dragover', (e) => e.preventDefault());
      el.addEventListener('drop', (e) => { e.preventDefault(); this.readFiles([...(e.dataTransfer?.files || [])]); });
    }
    if (this.saved === null) load().then((list) => { this.saved = list; this.render(); });
    this.render();
  }

  onClick(e) {
    const go = e.target.closest('button')?.dataset.sp;
    if (!go) return;
    if (go === 'stop') this.busy?.stop();
    else if (go === 'paste') { this.pasting = !this.pasting; this.message = null; this.render(); this.el.querySelector('#sp-text')?.focus(); }
    else if (go === 'read-text') this.readText(this.el.querySelector('#sp-text').value);
    else if (go === 'keep') this.keep();
    else if (go === 'drop') { this.found = null; this.message = { tone: 'good', text: 'Nothing was saved.' }; this.render(); }
    else if (go === 'ask-remove') { this.asking = true; this.render(); }
    else if (go === 'stay') { this.asking = false; this.render(); }
    else if (go === 'remove') this.remove();
  }

  // ---------- Reading ----------

  async readFiles(files) {
    if (this.busy || !files.length) return;
    const videos = files.filter((f) => f.type.startsWith('video/'));
    const pictures = files.filter((f) => f.type.startsWith('image/'));
    if (!videos.length && !pictures.length) { this.message = { tone: 'bad', text: 'That’s neither a recording nor a picture.' }; return this.render(); }
    if (videos.length > 1) { this.message = { tone: 'bad', text: 'One recording at a time, please. The next one is added to what’s saved, and overlaps are counted once.' }; return this.render(); }
    this.found = null;
    this.message = null;
    this.pasting = false;
    let shots = null, source = null, reader = null, stopped = false;
    this.busy = { text: 'Getting the reader ready…', done: 0, stop: () => { stopped = true; shots?.stop(); } };
    this.render();
    try {
      reader = await openReader();
      source = videos.length ? await recordingSource(videos[0]) : picturesSource(pictures);
      shots = new ShotReader({
        grab: (t) => source.grab(t),
        reader,
        onProgress: (p) => {
          this.busy.done = p.stage === 'learn' ? 0.1 * (p.done / p.total) : 0.1 + 0.9 * (p.done / p.total);
          this.busy.text = p.stage === 'learn' ? 'Learning what the digits look like…' : `Reading… ${many(p.found, 'puzzle')} so far`;
          this.renderBusy();
        },
      });
      if (stopped) throw new Stopped();
      const reading = videos.length ? await shots.readRecording(source.length) : await shots.readPictures(source.count);
      this.show(reading, videos.length ? 'recording' : pictures.length > 1 ? 'pictures' : 'picture');
    } catch (err) {
      if (err instanceof Stopped) this.message = { tone: 'good', text: 'Stopped. Nothing was saved.' };
      else {
        if (!(err instanceof ReadError)) console.warn(err);
        this.message = { tone: 'bad', text: err instanceof ReadError ? err.message : 'Something went wrong while reading. Nothing was saved.' };
      }
    } finally {
      // The recording or picture is let go of here, whatever happened.
      source?.close();
      reader?.close();
      this.busy = null;
      this.render();
    }
  }

  readText(text) {
    const reading = parseText(text);
    this.pasting = false;
    this.show({ ...reading, holes: [], unread: 0, learned: true }, 'text');
    this.render();
  }

  /** Puts a reading in front of the player, laid over what's saved so they see what would be new. */
  show(reading, from) {
    if (!reading.puzzles.length) {
      this.message = { tone: 'bad', text: from === 'text'
        ? 'No puzzle rows were found in that text. Each needs a rating, moves like 2/3, two times like 0:20 / 0:35 and the points.'
        : `No puzzle list was found in that ${from === 'pictures' ? 'set of pictures' : from}. It should show Chess.com’s Recent Puzzles list, on the Rated tab.` };
      return;
    }
    const { puzzles: merged, added } = addReading(this.saved || [], reading);
    this.found = { reading, merged, added, from };
  }

  async keep() {
    const { merged, added } = this.found;
    try {
      await save(merged);
      this.saved = merged;
      this.message = { tone: 'good', text: added ? `${many(added, 'puzzle')} saved. The ${this.found.from} itself wasn’t kept.` : 'Those were all saved already.' };
    } catch {
      this.message = { tone: 'bad', text: 'This browser wouldn’t save them (private windows often don’t).' };
    }
    this.found = null;
    this.render();
  }

  async remove() {
    await save([]).catch(() => {});
    this.saved = [];
    this.asking = false;
    this.message = { tone: 'good', text: 'The Chess.com puzzles were removed from this device.' };
    this.render();
  }

  // ---------- Drawing ----------

  renderBusy() {
    const box = this.el?.querySelector('#sp-run');
    if (!box || !this.busy) return;
    box.querySelector('progress').value = this.busy.done;
    box.querySelector('span').textContent = this.busy.text;
  }

  /** Where puzzles may be missing in a list, in words. */
  gapsHtml(list) {
    const at = list.map((p, i) => (p.gap && i > 0 ? i : -1)).filter((i) => i > 0);
    if (!at.length) return '';
    const where = at.slice(0, 4).map((i) => {
      const a = list[i - 1].day, b = list[i].day;
      return a && b ? (a === b ? `on ${date(a)}` : `between ${date(b)} and ${date(a)}`) : 'at a place with no date';
    });
    return `<p class="import-msg bad" role="status">Puzzles may be missing ${esc(where.join(', '))}${at.length > 4 ? ` and ${at.length - 4} more places` : ''}:
      the list jumped further than could be followed there. Record that part again, scrolling slowly, and it’s filled in.</p>`;
  }

  foundHtml() {
    const { reading, merged, added, from } = this.found;
    const days = reading.puzzles.map((p) => p.day).filter(Boolean);
    const doubt = reading.puzzles.filter((p) => p.check);
    const range = days.length ? `, from ${date(Math.min(...days))} to ${date(Math.max(...days))}` : '';
    return `<p class="lead"><b>${many(reading.puzzles.length, 'puzzle')}</b> read${range}. ${added === reading.puzzles.length ? '' : `<b>${added.toLocaleString()}</b> ${added === 1 ? 'is' : 'are'} new; the rest ${reading.puzzles.length - added === 1 ? 'is' : 'are'} saved already.`}</p>
      ${this.gapsHtml(merged)}
      ${reading.unread ? `<p class="import-msg bad" role="status">${many(reading.unread, 'row')} could be seen but not read, and ${reading.unread === 1 ? 'is' : 'are'} left out.</p>` : ''}
      ${doubt.length ? `<p class="note">${doubt.length === 1 ? 'One row is' : `${doubt.length} rows are`} worth a look: the frames didn’t agree on a digit, so the likeliest reading was taken.</p>${tableHtml(doubt.slice(0, 20), 'Rows to look at')}` : ''}
      ${tableHtml(reading.puzzles.slice(0, 5), 'The first few, to compare with the list')}
      <div class="actions"><button class="btn primary" data-sp="keep">${added ? `Save ${many(added, 'puzzle')}` : 'Done'}</button><button class="btn" data-sp="drop">Throw away</button></div>
      <p class="note">The ${esc(from)} was read on this device and is already gone. Only these numbers are kept, here on this device.</p>`;
  }

  statsHtml() {
    const s = stats(this.saved);
    const a = s.all;
    const tile = (label, value, under) => `<div class="tile"><small>${label}</small><b>${value}</b><span class="was"><i>${under}</i></span></div>`;
    const bands = s.bands.filter((b) => b.count >= 3);
    return `<p class="lead"><b>${many(a.count, 'puzzle')}</b>${s.first ? `, from ${date(s.first)} to ${date(s.last)}` : ''}.</p>
      <div class="tiles">
        ${tile('Your usual time', a.mine === null ? '–' : clock(a.mine), `target ${a.target === null ? '–' : clock(a.target)}`)}
        ${tile('Against the target', a.pace === null ? '–' : `${a.pace.toFixed(1)}<i>×</i>`, a.pace === null ? '' : a.pace > 1 ? 'slower than the target' : 'at or under the target')}
        ${tile('Inside the target', pct(a.inTime, a.count), `${a.inTime} of ${a.count}`)}
        ${tile('Solved', pct(a.solved, a.count), `${a.solved} of ${a.count}`)}
        ${tile('When you solve it', s.solved.mine === null ? '–' : clock(s.solved.mine), `target ${s.solved.target === null ? '–' : clock(s.solved.target)}`)}
        ${tile('When you miss it', s.missed.mine === null ? '–' : clock(s.missed.mine), `target ${s.missed.target === null ? '–' : clock(s.missed.target)}`)}
      </div>
      <p class="note">Usual time is the middle one of all your times, so a puzzle left open doesn’t skew it. The target is Chess.com’s own for each puzzle. Chess.com shows no average of other players in this list.</p>
      ${bands.length > 1 ? `<div class="sp-scroll"><table class="sp-table"><caption>By puzzle rating</caption>
        <thead><tr><th>Rating</th><th>Puzzles</th><th>Solved</th><th>Target</th><th>Yours</th><th>Inside target</th></tr></thead>
        <tbody>${bands.map((b) => `<tr><td>${b.from}–${b.to}</td><td>${b.count}</td><td>${pct(b.solved, b.count)}</td><td>${clock(b.target)}</td><td class="${b.mine <= b.target ? 'fast' : ''}">${clock(b.mine)}</td><td>${pct(b.inTime, b.count)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${this.gapsHtml(this.saved)}
      ${tableHtml(this.saved.slice(0, SHOWN), 'Latest puzzles')}`;
  }

  render() {
    const { el } = this;
    if (!el) return;
    const has = this.saved?.length;
    const typed = el.querySelector('#sp-text')?.value;
    el.innerHTML = `<div class="card sp-card">
      <h3>Your puzzle times on Chess.com</h3>
      ${this.busy ? `<div class="import-run" id="sp-run" role="status"><progress max="1" value="0" aria-label="How far the reading is"></progress><span></span></div>
          <button class="btn wide" data-sp="stop">Stop</button><p class="note">Keep the app open. It’s read on this device, nothing is uploaded.</p>`
      : this.found ? this.foundHtml()
      : `${has ? this.statsHtml() : `<p class="lead">Chess.com keeps how long each puzzle took you next to its target time, but only shows it to you. Bring it here with a screen recording.</p>
          <ol class="import-list"><li>In the Chess.com app, open your puzzle stats and then <b>Recent Puzzles</b>, on the <b>Rated</b> tab.</li>
          <li>Start a screen recording and scroll down the list at a steady pace, as far back as you like.</li>
          <li>Stop the recording and add it here. Screenshots work too.</li></ol>`}
        <label class="btn primary wide sp-pick">${has ? 'Add another recording or screenshots' : 'Add a recording or screenshots'}
          <input type="file" id="sp-files" accept="video/*,image/*" multiple hidden></label>
        <button class="btn wide" data-sp="paste" aria-expanded="${this.pasting}">Paste the list as text instead</button>
        ${this.pasting ? `<textarea class="field sp-text" id="sp-text" rows="6" aria-label="The puzzle list, copied as text" placeholder="Paste the rows here: rating, moves, target / your time, points"></textarea>
          <button class="btn primary wide" data-sp="read-text">Read this text</button>` : ''}
        <p class="note">It’s read on this device by a plain text reader, not an AI. The recording is never uploaded and never saved: only the numbers are kept, on this device. Adding the same puzzles again counts them once.</p>
        ${has ? (this.asking ? `<p class="lead">Remove all ${many(this.saved.length, 'puzzle')} from this device?</p>
            <div class="actions"><button class="btn danger" data-sp="remove">Remove them</button><button class="btn" data-sp="stay">Keep them</button></div>`
          : '<button class="btn wide" data-sp="ask-remove">Remove these puzzles</button>') : ''}`}
      ${this.message ? `<p class="import-msg ${this.message.tone}" role="status">${esc(this.message.text)}</p>` : ''}
    </div>`;
    // On the input itself: the card may be drawn again while the file picker is open, and the picker
    // then answers to an input that is no longer on the page.
    el.querySelector('#sp-files')?.addEventListener('change', (e) => this.readFiles([...e.target.files]));
    const field = el.querySelector('#sp-text');
    if (field && typed) field.value = typed;
    this.renderBusy();
  }
}
