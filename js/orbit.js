// Turning the 3D board by touch, mouse, trackpad or keyboard.
//
//   Touch:     two fingers. Hold one and drag the other, twist them, or slide both.
//              Or one finger on anything you can't move (a setting).
//   Mouse:     drag anything you can't move (empty squares, the background),
//              or hold Shift and drag from anywhere.
//   Trackpad:  as the mouse, or swipe with two fingers over the board.
//   Keyboard:  Shift + arrows.
//
// Apple Pencil and right-click stay for drawing arrows.
import { HOME, TILTS } from './projection.js';

const START = { mouse: 5, touch: 10 };  // pixels before a press counts as a drag
const LOCK = 12;        // pixels of finger travel before we decide which gesture it is
const clamp = (v, [a, b]) => Math.min(b, Math.max(a, v));
const wrap = (d) => d - 360 * Math.round(d / 360);

export class Orbit {
  /**
   * @param {HTMLElement} area  where the gestures work: the board and the space around it
   * @param {import('./board.js').Board} board
   * @param {object} opts
   * @param {() => boolean} opts.keysOn  may the keyboard turn the board now?
   * @param {() => void} opts.onChange   called when the view changes
   */
  constructor(area, board, opts) {
    this.area = area;
    this.board = board;
    this.opts = opts;
    this.on = false;        // only the tilted board turns
    this.oneFinger = true;  // may one finger turn it, on squares with nothing to move?
    this.yaw = HOME.yaw;
    this.tilt = HOME.tilt;
    this.fingers = new Map();
    this.pair = null;     // the two-finger gesture under way
    this.busy = false;    // true until all fingers of a turn have lifted
    this.press = null;    // a one-pointer drag that may turn the board
    const on = (type, fn, opts) => area.addEventListener(type, fn.bind(this), opts);
    on('pointerdown', this.down, true);
    on('pointermove', this.move, true);
    on('pointerup', this.up, true);
    on('pointercancel', this.up, true);
    on('wheel', this.wheel, { passive: false });
    // Fingers are read from touch events, not pointer events: refusing the touch
    // here is what stops an app around the page from scrolling or zooming instead.
    const touch = { capture: true, passive: false };
    on('touchstart', this.touchStart, touch);
    on('touchmove', this.touchMove, touch);
    on('touchend', this.touchEnd, touch);
    on('touchcancel', this.touchEnd, touch);
    for (const t of ['gesturestart', 'gesturechange']) on(t, (e) => e.preventDefault(), { passive: false });
    // First in line, because the plain arrows step through a game.
    addEventListener('keydown', (e) => this.key(e), true);
  }

  setOn(on) {
    if (on === this.on) return;
    this.on = on;
    this.stop();
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.yaw = HOME.yaw;
    this.tilt = HOME.tilt;
    this.opts.onChange();
  }

  get home() {
    return Math.abs(wrap(this.yaw)) < 0.5 && Math.abs(this.tilt - HOME.tilt) < 0.5;
  }

  turnBy(yaw, tilt) {
    this.stop();
    this.yaw += yaw;
    this.tilt = clamp(this.tilt + tilt, TILTS);
    this.frame ||= requestAnimationFrame(() => this.draw());
  }

  /** The near edge follows your finger; dragging up lowers your eye. */
  dragBy(dx, dy) {
    const w = this.board.el.clientWidth;
    this.turnBy((-dx / w) * 170, (-dy / w) * 80);
  }

  draw() {
    this.frame = 0;
    this.board.setCamera(this.yaw, this.tilt);
    this.opts.onChange();
  }

  stop() {
    cancelAnimationFrame(this.anim);
    this.anim = 0;
  }

  /** Glides to a view, the short way round. */
  glide(yaw, tilt, ms = 380) {
    this.stop();
    const y0 = this.yaw;
    const t0 = this.tilt;
    const dy = wrap(yaw - y0);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) ms = 1;
    let start;
    const step = (now) => {
      start ??= now;
      const k = Math.min(1, (now - start) / ms);
      const e = 1 - (1 - k) ** 3;
      this.yaw = k === 1 ? wrap(yaw) : y0 + dy * e;
      this.tilt = t0 + (tilt - t0) * e;
      this.board.setCamera(this.yaw, this.tilt);
      this.anim = k < 1 ? requestAnimationFrame(step) : 0;
      if (k === 1) this.opts.onChange();
    };
    this.anim = requestAnimationFrame(step);
  }

  reset() {
    if (this.on && !this.home) this.glide(HOME.yaw, HOME.tilt);
  }

  /** A gesture ended: straighten the board if it is nearly straight. */
  settle() {
    if (Math.abs(wrap(this.yaw)) < 5 && Math.abs(this.tilt - HOME.tilt) < 5) this.glide(HOME.yaw, HOME.tilt, 160);
    else this.opts.onChange();
  }

  // ---------- Touch ----------

  isControl(e) {
    return Boolean(e.target.closest?.('button, input'));
  }

  /** Is one of the fingers on the board itself? */
  get onBoard() {
    return [...this.fingers.values()].some((f) => f.onBoard);
  }

  /** Can the page scroll up and down? */
  get scrolls() {
    return document.scrollingElement.scrollHeight > innerHeight + 1;
  }

  /** Brings `fingers` up to date with the touches on the area, leaving out Apple Pencil. */
  readTouches(e) {
    const now = [...e.touches].filter((t) => t.touchType !== 'stylus' && this.area.contains(t.target) && !this.isControl(t));
    for (const id of [...this.fingers.keys()]) if (!now.some((t) => t.identifier === id)) this.fingers.delete(id);
    for (const t of now) {
      const f = this.fingers.get(t.identifier);
      if (f) Object.assign(f, { x: t.clientX, y: t.clientY });
      else this.fingers.set(t.identifier, { x: t.clientX, y: t.clientY, onBoard: this.board.el.contains(t.target) });
    }
  }

  touchStart(e) {
    this.readTouches(e);
    // Beside the board, one finger still scrolls the page if there is anything to scroll.
    if (!this.on || this.board.promoEl || this.isControl(e) || (!this.onBoard && this.scrolls)) return;
    e.preventDefault();
    if (this.fingers.size >= 2) {
      if (!this.busy) this.board.undoPress();
      this.press = null;
      this.busy = true;
      this.startPair();
      this.opts.onChange();
    } else if (this.fingers.size === 1 && this.oneFinger) {
      const [[id, f]] = this.fingers;
      if (!this.board.grabs(f.x, f.y)) this.press = { id: 'touch' + id, x: f.x, y: f.y, moved: false };
    }
  }

  touchMove(e) {
    this.readTouches(e);
    if (!this.busy && !this.press) return;
    e.preventDefault();
    if (this.busy) {
      this.pairFrame ||= requestAnimationFrame(() => { this.pairFrame = 0; this.movePair(); });
    } else if (this.press) {
      const [f] = this.fingers.values();
      if (f) this.drag(f.x, f.y);
    }
  }

  touchEnd(e) {
    this.readTouches(e);
    if (this.busy) {
      this.pair = null;
      if (this.fingers.size >= 2) this.startPair();
      if (!this.fingers.size) {
        this.busy = false;
        this.settle();
      }
    } else if (String(this.press?.id).startsWith('touch') && !this.fingers.size) {
      this.release();
    }
  }

  // ---------- Mouse ----------

  down(e) {
    if (e.pointerType === 'touch') {
      // Only the first finger can move pieces.
      if (this.on && (!e.isPrimary || this.fingers.size)) e.stopPropagation();
      return;
    }
    if (!this.on || this.board.promoEl || this.isControl(e) || e.pointerType === 'pen' || e.button !== 0) return;
    if (!e.shiftKey && this.board.grabs(e.clientX, e.clientY)) return;
    this.press = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, forced: e.shiftKey };
    if (e.shiftKey) e.stopPropagation();
  }

  move(e) {
    if (this.press?.id !== e.pointerId) return;
    if (this.drag(e.clientX, e.clientY, e.pointerId)) e.stopPropagation();
  }

  up(e) {
    if (this.press?.id !== e.pointerId) return;
    if (this.press.moved) e.stopPropagation();
    this.release();
  }

  /** Follows a one-pointer drag. Returns whether it is turning the board yet. */
  drag(x, y, pointerId) {
    const p = this.press;
    if (!p.moved) {
      if (Math.hypot(x - p.x, y - p.y) < START[pointerId === undefined ? 'touch' : 'mouse']) return false;
      p.moved = true;
      if (!p.forced) this.board.undoPress();
      if (pointerId !== undefined) {
        try { this.area.setPointerCapture(pointerId); } catch { /* the pointer is already gone */ }
      }
      this.area.classList.add('turning');
    }
    this.dragBy(x - p.x, y - p.y);
    p.x = x;
    p.y = y;
    return true;
  }

  release() {
    const { moved } = this.press;
    this.press = null;
    this.area.classList.remove('turning');
    if (moved) this.settle();
  }

  // ---------- Two fingers ----------

  startPair() {
    const [a, b] = [...this.fingers.values()];
    this.pair = { a, b, start: [{ ...a }, { ...b }], last: [{ ...a }, { ...b }], kind: null };
  }

  movePair() {
    const p = this.pair;
    if (!p) return;
    const by = (from) => [p.a, p.b].map((f, i) => [f.x - from[i].x, f.y - from[i].y]);
    if (!p.kind) {
      const [d1, d2] = by(p.start);
      const [l1, l2] = [Math.hypot(...d1), Math.hypot(...d2)];
      if (Math.max(l1, l2) < LOCK) return;
      if (Math.min(l1, l2) < Math.max(l1, l2) * 0.35) p.kind = 'hold';
      else p.kind = d1[0] * d2[0] + d1[1] * d2[1] < 0 ? 'twist' : 'slide';
      p.mover = l1 > l2 ? 0 : 1;
      p.last = [{ ...p.a }, { ...p.b }];  // start from here, so the board doesn't jump
      return;
    }
    const d = by(p.last);
    if (p.kind === 'hold') {
      this.dragBy(...d[p.mover]);
    } else if (p.kind === 'slide') {
      this.dragBy((d[0][0] + d[1][0]) / 2, (d[0][1] + d[1][1]) / 2);
    } else {
      const angle = (a, b) => (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      this.turnBy(wrap(angle(p.a, p.b) - angle(...p.last)), 0);
    }
    p.last = [{ ...p.a }, { ...p.b }];
  }

  // ---------- Trackpad and keyboard ----------

  wheel(e) {
    if (!this.on || !this.board.el.contains(e.target)) return;
    if (!e.ctrlKey && this.scrolls && Math.abs(e.deltaY) > Math.abs(e.deltaX)) return;  // scrolling the page
    e.preventDefault();
    if (e.ctrlKey) return;  // a pinch
    const px = e.deltaMode === 1 ? 16 : 1;
    const cap = (v) => clamp(v * px, [-40, 40]) * 0.7;
    this.dragBy(-cap(e.deltaX), -cap(e.deltaY));
    clearTimeout(this.wheelEnd);
    this.wheelEnd = setTimeout(() => this.settle(), 220);
  }

  key(e) {
    const step = { ArrowLeft: [15, 0], ArrowRight: [-15, 0], ArrowUp: [0, 6], ArrowDown: [0, -6] }[e.key];
    if (!step || !e.shiftKey || !this.on || !this.opts.keysOn(e)) return;
    e.preventDefault();
    e.stopPropagation();
    const to = this.keyTo && this.anim ? this.keyTo : [this.yaw, this.tilt];
    this.keyTo = [to[0] + step[0], clamp(to[1] + step[1], TILTS)];
    this.opts.onChange();
    this.glide(...this.keyTo, 180);
  }
}
