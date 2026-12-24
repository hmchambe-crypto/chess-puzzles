// Visual effects for the board: chips and sparks (drawn on a canvas that only
// runs while something is flying) and rings that spread across a square.

const CHIPS = {
  w: ['#f3dfb4', '#dcbc84', '#b9935a'],
  b: ['#1f1816', '#463a35', '#8a7d76'],
  gold: ['#fff3c4', '#ffd54f', '#ffb300'],
};

export class Effects {
  /** @param {HTMLElement} host positioned element the effects are drawn over */
  constructor(host) {
    this.host = host;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'fx';
    this.g = this.canvas.getContext('2d');
    this.bits = [];
    this.frame = this.frame.bind(this);
    host.appendChild(this.canvas);
  }

  /**
   * Throws bits out from a point.
   * @param {number} x @param {number} y pixels inside the host
   * @param {number} unit size of a square there, in pixels
   * @param {{ kind: 'w'|'b'|'gold', count?: number, power?: number }} opts
   */
  burst(x, y, unit, { kind, count = 18, power = 1 }) {
    const colors = CHIPS[kind];
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = unit * (1.2 + Math.random() * 2.6) * power;
      this.bits.push({
        x, y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v * 0.55 - unit * (1.6 + Math.random() * 2.2) * power,
        g: unit * (kind === 'gold' ? 5 : 12),
        size: unit * (0.035 + Math.random() * 0.06),
        rot: a, spin: (Math.random() - 0.5) * 18,
        life: 0, span: 0.45 + Math.random() * 0.35,
        color: colors[i % colors.length],
        round: kind === 'gold',
      });
    }
    if (!this.running) {
      const r = Math.min(2, window.devicePixelRatio || 1);
      this.canvas.width = this.canvas.clientWidth * r;
      this.canvas.height = this.canvas.clientHeight * r;
      this.g.setTransform(r, 0, 0, r, -this.canvas.offsetLeft * r, -this.canvas.offsetTop * r);
      this.running = true;
      this.last = performance.now();
      requestAnimationFrame(this.frame);
    }
  }

  frame(now) {
    const dt = Math.min(0.04, Math.max(0, now - this.last) / 1000);
    this.last = now;
    const { g, canvas } = this;
    g.clearRect(canvas.offsetLeft, canvas.offsetTop, canvas.clientWidth, canvas.clientHeight);
    this.bits = this.bits.filter((b) => (b.life += dt) < b.span);
    for (const b of this.bits) {
      b.vy += b.g * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.rot += b.spin * dt;
      g.save();
      g.globalAlpha = Math.min(1, (1 - b.life / b.span) * 2);
      g.translate(b.x, b.y);
      g.rotate(b.rot);
      g.fillStyle = b.color;
      if (b.round) {
        g.beginPath();
        g.arc(0, 0, b.size * 0.7, 0, Math.PI * 2);
        g.fill();
      } else {
        g.fillRect(-b.size, -b.size * 0.6, b.size * 2, b.size * 1.2);
      }
      g.restore();
    }
    if (this.bits.length) requestAnimationFrame(this.frame);
    else this.running = false;
  }

  /** A ring that spreads out on a square: 'land', 'capture', 'check' or 'promote'. */
  ring(squareEl, kind) {
    const el = document.createElement('div');
    el.className = `wave ${kind}`;
    squareEl.appendChild(el);
    setTimeout(() => el.remove(), 900);
  }

  clear() {
    this.bits = [];
    this.host.querySelectorAll('.wave').forEach((el) => el.remove());
  }
}
