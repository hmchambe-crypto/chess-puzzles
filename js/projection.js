// Where board points land on screen. The board is a flat plate seen in
// perspective, turned by `yaw` and tilted back by `tilt` degrees. CSS draws the
// plate with the same numbers, so pieces placed with project() line up with it.
// The flat board is the same thing with no turn and no tilt.

export const HOME = { yaw: 0, tilt: 31 };
export const TILTS = [14, 56];
const DISTANCE = 3.1;    // eye distance, in board widths
const FRAME = 0.045;     // rim around the squares, in board widths
const EDGE = 0.03;       // visible thickness of the board at the home tilt
const HEADROOM = 0.075;  // space above the rim for tall pieces on the back row
const OVERHANG = 1.08;   // a turned board's corners may stick out of its box this much

const rad = (d) => (d * Math.PI) / 180;

export class Projection {
  /** @param {boolean} tilted  false for the flat board, which doesn't turn */
  constructor(tilted) {
    this.tilted = tilted;
    this.frame = tilted ? FRAME : 0;
    this.setCamera(HOME.yaw, tilted ? HOME.tilt : 0);
    const b = this.bounds();
    this.unitWidth = b.right - b.left;
    this.unitHeight = b.bottom - b.top;
    /** Height of the whole drawing divided by its width. */
    this.ratio = this.unitHeight / this.unitWidth;
    this.resize(1);
  }

  setCamera(yaw, tilt) {
    this.yaw = yaw;
    this.angle = tilt;
    this.sin = Math.sin(rad(tilt));
    this.cos = Math.cos(rad(tilt));
    this.sinYaw = Math.sin(rad(yaw));
    this.cosYaw = Math.cos(rad(yaw));
    this.lean = this.sin / Math.sin(rad(HOME.tilt));  // how much of the board's side we see
    this.edge = EDGE * this.lean;
    if (this.unitWidth) this.fit();
  }

  scaleAt(y) {
    return DISTANCE / (DISTANCE - y * this.sin);
  }

  /** Board point (from the center, in board widths) as seen after turning the board. */
  turn(x, y) {
    return [x * this.cosYaw - y * this.sinYaw, x * this.sinYaw + y * this.cosYaw];
  }

  /** The drawing's extent for a board of width 1, from the board's center. */
  bounds() {
    const h = 0.5 + this.frame;
    const pts = [[-h, -h], [h, -h], [h, h], [-h, h]].map(([x, y]) => {
      const [tx, ty] = this.turn(x, y);
      const s = this.scaleAt(ty);
      return [tx * s, ty * this.cos * s];
    });
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    return {
      left: Math.min(...xs), right: Math.max(...xs),
      top: Math.min(...ys) - HEADROOM * this.lean, bottom: Math.max(...ys) + this.edge,
    };
  }

  /** Shrinks and centers the turned board so it stays in the same box. */
  fit() {
    const b = this.bounds();
    const w = b.right - b.left;
    const h = b.bottom - b.top;
    this.zoom = Math.min(1, OVERHANG * Math.min(this.unitWidth / w, this.unitHeight / h));
    const unit = this.side * this.zoom;
    this.cx = this.width / 2 - ((b.left + b.right) / 2) * unit;
    this.cy = (this.width * this.ratio) / 2 - ((b.top + b.bottom) / 2) * unit;
  }

  resize(width) {
    this.width = width;
    this.side = width / this.unitWidth;  // the 8x8 squares, before perspective and zoom
    this.cell = this.side / 8;
    this.perspective = DISTANCE * this.side;
    this.fit();
  }

  /** Board point in cells (0..8 from the top-left) -> [x, y, scale] in pixels. */
  project(u, v) {
    const [x, y] = this.turn(u / 8 - 0.5, v / 8 - 0.5);
    const s = this.scaleAt(y) * this.zoom;
    return [this.cx + x * this.side * s, this.cy + y * this.side * this.cos * s, s];
  }

  /** The reverse: pixels -> board point in cells. */
  unproject(px, py) {
    const sy = (py - this.cy) / (this.side * this.zoom);
    const y = (sy * DISTANCE) / (this.cos * DISTANCE + sy * this.sin);
    const x = (px - this.cx) / (this.side * this.zoom) / this.scaleAt(y);
    return [(x * this.cosYaw + y * this.sinYaw + 0.5) * 8, (-x * this.sinYaw + y * this.cosYaw + 0.5) * 8];
  }

  /** How near a board point is to the viewer, in cells from the center. */
  depth(u, v) {
    return this.turn(u - 4, v - 4)[1];
  }

  /** Moves a board point toward the viewer by d cells. */
  nearer(u, v, d) {
    return [u + d * this.sinYaw, v + d * this.cosYaw];
  }
}
