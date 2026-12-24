// Where board points land on screen. The board is a flat plate seen in
// perspective, tilted back by TILT degrees (0 for the flat view). CSS draws the
// plate with the same numbers, so pieces placed with project() line up with it.

const TILT = 31;
const DISTANCE = 3.1;    // eye distance, in board widths
const FRAME = 0.045;     // wooden rim around the squares, in board widths
const EDGE = 0.03;       // visible thickness of the board, in board widths
const HEADROOM = 0.075;   // space above the rim for tall pieces on the back row

export class Projection {
  constructor(tilted) {
    this.tilted = tilted;
    this.frame = tilted ? FRAME : 0;
    this.edge = tilted ? EDGE : 0;
    this.angle = tilted ? TILT : 0;
    this.sin = Math.sin((this.angle * Math.PI) / 180);
    this.cos = Math.cos((this.angle * Math.PI) / 180);
    const half = 0.5 + this.frame;
    // Everything below is for a board of width 1; resize() scales it up.
    this.front = this.scaleAt(half);
    this.unitWidth = 2 * half * this.front;
    this.unitTop = half * this.cos * this.scaleAt(-half) + (tilted ? HEADROOM : 0);
    const unitHeight = this.unitTop + half * this.cos * this.front + this.edge;
    /** Height of the whole drawing divided by its width. */
    this.ratio = unitHeight / this.unitWidth;
    this.resize(1);
  }

  scaleAt(y) {
    return DISTANCE / (DISTANCE - y * this.sin);
  }

  resize(width) {
    this.width = width;
    this.side = width / this.unitWidth;  // the 8x8 squares, before perspective
    this.cell = this.side / 8;
    this.cx = width / 2;
    this.cy = this.unitTop * this.side;
    this.perspective = DISTANCE * this.side;
  }

  /** Board point in cells (0..8 from the top-left) -> [x, y, scale] in pixels. */
  project(u, v) {
    const y = v / 8 - 0.5;
    const s = this.scaleAt(y);
    return [this.cx + (u / 8 - 0.5) * this.side * s, this.cy + y * this.side * this.cos * s, s];
  }

  /** The reverse: pixels -> board point in cells. */
  unproject(px, py) {
    const sy = (py - this.cy) / this.side;
    const y = (sy * DISTANCE) / (this.cos * DISTANCE + sy * this.sin);
    const x = (px - this.cx) / this.side / this.scaleAt(y);
    return [(x + 0.5) * 8, (y + 0.5) * 8];
  }
}
