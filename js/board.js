// A small touch-friendly chess board. It draws squares and pieces, animates
// moves, and turns taps or drags into move requests. It knows nothing about
// the rules: the caller passes legal destinations in and gets moves out.

const FILES = 'abcdefgh';

export class Board {
  /**
   * @param {HTMLElement} el
   * @param {object} opts
   * @param {(sq: string) => string[]} opts.destsFor  legal target squares for the piece on sq
   * @param {(from: string, to: string) => void} opts.onMove
   * @param {(sq: string) => string} opts.pieceUrl     image URL for a piece code like "wK"
   * @param {(sq: string) => void} [opts.onTap]       called for every tap while in tap mode
   */
  constructor(el, opts) {
    this.el = el;
    this.opts = opts;
    this.orientation = 'w';
    this.position = {};   // square -> piece code ("wK")
    this.pieceEls = {};   // square -> element
    this.squareEls = {};
    this.selected = null;
    this.interactive = false;
    this.tapMode = false;
    this.marks = { last: [], check: null, hint: [], wrong: [], right: [] };
    this.drag = null;
    this.buildSquares();
    this.bindPointer();
    new ResizeObserver(() => this.updateSize()).observe(el);
  }

  updateSize() {
    const sq = this.el.clientWidth / 8;
    document.documentElement.style.setProperty('--sq', `${sq}px`);
  }

  buildSquares() {
    this.el.innerHTML = '';
    this.squareEls = {};
    this.pieceEls = {};
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const sq = FILES[f] + (r + 1);
        const div = document.createElement('div');
        div.className = 'square ' + ((f + r) % 2 === 0 ? 'dark' : 'light');
        div.dataset.sq = sq;
        this.squareEls[sq] = div;
        this.el.appendChild(div);
      }
    }
    this.layoutSquares();
  }

  /** Square name -> [x, y] in board cells from the top-left, honouring orientation. */
  cell(sq) {
    const f = FILES.indexOf(sq[0]);
    const r = Number(sq[1]) - 1;
    return this.orientation === 'w' ? [f, 7 - r] : [7 - f, r];
  }

  layoutSquares() {
    for (const [sq, div] of Object.entries(this.squareEls)) {
      const [x, y] = this.cell(sq);
      div.style.left = `${x * 12.5}%`;
      div.style.top = `${y * 12.5}%`;
      div.querySelectorAll('.coord').forEach((c) => c.remove());
      if (y === 7) div.insertAdjacentHTML('beforeend', `<span class="coord file">${sq[0]}</span>`);
      if (x === 0) div.insertAdjacentHTML('beforeend', `<span class="coord rank">${sq[1]}</span>`);
    }
  }

  setOrientation(color) {
    if (color === this.orientation) return;
    this.orientation = color;
    this.layoutSquares();
    for (const [sq, el] of Object.entries(this.pieceEls)) this.placeEl(el, sq);
  }

  placeEl(el, sq) {
    const [x, y] = this.cell(sq);
    el.style.transform = `translate(${x * 100}%, ${y * 100}%)`;
  }

  makePieceEl(code, sq) {
    const el = document.createElement('div');
    el.className = 'piece';
    el.dataset.code = code;
    const img = document.createElement('img');
    img.src = this.opts.pieceUrl(code);
    img.alt = code;
    img.draggable = false;
    el.appendChild(img);
    el.style.transition = 'none';
    this.placeEl(el, sq);
    this.el.appendChild(el);
    // Re-enable transitions after the first frame so new pieces don't slide in.
    requestAnimationFrame(() => requestAnimationFrame(() => (el.style.transition = '')));
    return el;
  }

  /** Re-draws all piece images (used when the piece set changes). */
  refreshPieceImages() {
    for (const el of Object.values(this.pieceEls)) {
      el.querySelector('img').src = this.opts.pieceUrl(el.dataset.code);
    }
    if (this.promoEl) this.promoEl.querySelectorAll('img').forEach((img) => (img.src = this.opts.pieceUrl(img.dataset.code)));
  }

  /**
   * Sync the drawn pieces with a position (square -> code). Pieces that moved
   * slide to their new square; captured pieces fade out.
   * @param {Record<string,string>} position
   * @param {{from:string,to:string}} [move] hint for which piece moved
   */
  setPosition(position, move) {
    const old = this.pieceEls;
    const next = {};
    const orphans = [];
    const used = new Set();

    // The piece that just moved goes first so it wins over look-alikes.
    if (move && old[move.from] && position[move.to] && old[move.from].dataset.code[0] === position[move.to][0]) {
      const el = old[move.from];
      if (el.dataset.code !== position[move.to]) {
        // Promotion: swap the image as it slides.
        el.dataset.code = position[move.to];
        el.querySelector('img').src = this.opts.pieceUrl(el.dataset.code);
      }
      next[move.to] = el;
      used.add(move.from);
    }
    for (const [sq, el] of Object.entries(old)) {
      if (used.has(sq)) continue;
      if (!next[sq] && position[sq] === el.dataset.code) {
        next[sq] = el;
      } else {
        orphans.push([sq, el]);
      }
    }
    for (const [sq, code] of Object.entries(position)) {
      if (next[sq]) continue;
      const i = orphans.findIndex(([, el]) => el.dataset.code === code);
      if (i >= 0) {
        next[sq] = orphans[i][1];
        orphans.splice(i, 1);
      } else {
        next[sq] = this.makePieceEl(code, sq);
      }
    }
    for (const [, el] of orphans) {
      el.classList.add('fading');
      el.style.zIndex = 1;
      setTimeout(() => el.remove(), 250);
    }
    for (const [sq, el] of Object.entries(next)) this.placeEl(el, sq);
    this.pieceEls = next;
    this.position = { ...position };
    this.select(null);
  }

  setMarks(marks) {
    this.marks = { ...this.marks, ...marks };
    this.renderMarks();
  }

  renderMarks() {
    for (const [sq, div] of Object.entries(this.squareEls)) {
      div.classList.toggle('last', this.marks.last.includes(sq));
      div.classList.toggle('check', this.marks.check === sq);
      div.classList.toggle('hint', this.marks.hint.includes(sq));
      div.classList.toggle('wrong', this.marks.wrong.includes(sq));
      div.classList.toggle('right', this.marks.right.includes(sq));
      div.classList.toggle('selected', this.selected === sq);
      div.querySelectorAll('.dot, .ring').forEach((d) => d.remove());
    }
    if (this.selected) {
      for (const d of this.dests) {
        const mark = document.createElement('div');
        mark.className = this.position[d] ? 'ring' : 'dot';
        this.squareEls[d].appendChild(mark);
      }
    }
  }

  select(sq) {
    this.selected = sq;
    this.dests = sq ? this.opts.destsFor(sq) : [];
    this.renderMarks();
  }

  setInteractive(on) {
    this.interactive = on;
    if (!on) {
      this.cancelDrag();
      this.select(null);
    }
  }

  /** In tap mode every tap reports its square (used by the square trainer). */
  setTapMode(on) {
    this.tapMode = on;
    if (on) this.setInteractive(false);
  }

  squareAt(clientX, clientY) {
    const rect = this.el.getBoundingClientRect();
    const x = Math.floor(((clientX - rect.left) / rect.width) * 8);
    const y = Math.floor(((clientY - rect.top) / rect.height) * 8);
    if (x < 0 || x > 7 || y < 0 || y > 7) return null;
    const f = this.orientation === 'w' ? x : 7 - x;
    const r = this.orientation === 'w' ? 7 - y : y;
    return FILES[f] + (r + 1);
  }

  bindPointer() {
    this.el.addEventListener('pointerdown', (e) => this.onDown(e));
    this.el.addEventListener('pointermove', (e) => this.onMoveEvt(e));
    this.el.addEventListener('pointerup', (e) => this.onUp(e));
    this.el.addEventListener('pointercancel', () => this.cancelDrag());
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  onDown(e) {
    if (this.tapMode) {
      const sq = this.squareAt(e.clientX, e.clientY);
      if (sq && (e.button === undefined || e.button === 0)) this.opts.onTap?.(sq);
      return;
    }
    if (!this.interactive || this.promoEl || (e.button !== undefined && e.button !== 0)) return;
    const sq = this.squareAt(e.clientX, e.clientY);
    if (!sq) return;
    // Tap on a highlighted destination completes a tap-tap move.
    if (this.selected && this.dests.includes(sq)) {
      const from = this.selected;
      this.select(null);
      this.opts.onMove(from, sq);
      return;
    }
    const dests = this.opts.destsFor(sq);
    if (!this.position[sq] || dests.length === 0) {
      this.select(null);
      return;
    }
    const wasSelected = this.selected === sq;
    this.select(sq);
    const el = this.pieceEls[sq];
    if (!el) return;
    this.el.setPointerCapture(e.pointerId);
    this.drag = { sq, el, wasSelected, startX: e.clientX, startY: e.clientY, moved: false };
  }

  onMoveEvt(e) {
    const d = this.drag;
    if (!d) return;
    const dist = Math.hypot(e.clientX - d.startX, e.clientY - d.startY);
    if (!d.moved && dist < 6) return;
    d.moved = true;
    d.el.classList.add('dragging');
    const rect = this.el.getBoundingClientRect();
    const size = rect.width / 8;
    const x = (e.clientX - rect.left - size / 2) / size;
    const y = (e.clientY - rect.top - size / 2) / size;
    d.el.style.transform = `translate(${x * 100}%, ${y * 100}%)`;
  }

  onUp(e) {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    d.el.classList.remove('dragging');
    const target = this.squareAt(e.clientX, e.clientY);
    if (d.moved && target && target !== d.sq && this.dests.includes(target)) {
      // Drop the piece where the finger is, without a slide-back animation.
      d.el.style.transition = 'none';
      this.placeEl(d.el, target);
      requestAnimationFrame(() => (d.el.style.transition = ''));
      this.select(null);
      this.opts.onMove(d.sq, target);
      return;
    }
    this.placeEl(d.el, d.sq);
    // Tapping a selected piece again deselects it.
    if (!d.moved && d.wasSelected) this.select(null);
  }

  cancelDrag() {
    if (!this.drag) return;
    this.drag.el.classList.remove('dragging');
    this.placeEl(this.drag.el, this.drag.sq);
    this.drag = null;
  }

  /** Shows a promotion picker and resolves with 'q' | 'r' | 'b' | 'n', or null if cancelled. */
  askPromotion(color) {
    return new Promise((resolve) => {
      const wrap = document.createElement('div');
      wrap.className = 'promo';
      const row = document.createElement('div');
      row.className = 'promo-row';
      for (const p of ['q', 'r', 'b', 'n']) {
        const btn = document.createElement('button');
        const code = color + p.toUpperCase();
        btn.innerHTML = `<img data-code="${code}" src="${this.opts.pieceUrl(code)}" alt="${p}">`;
        btn.addEventListener('pointerdown', (e) => {
          e.stopPropagation();
          close(p);
        });
        row.appendChild(btn);
      }
      wrap.appendChild(row);
      wrap.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        close(null);
      });
      const close = (v) => {
        wrap.remove();
        this.promoEl = null;
        resolve(v);
      };
      this.promoEl = wrap;
      this.el.appendChild(wrap);
    });
  }
}
