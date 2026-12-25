// A Greek statue's head drawn as SVG. A character (gods.js) says what it
// looks like; an expression is a set of numbers (brows, lids, mouth, head
// angle) that it glides between.

import { GODS } from './gods.js';
import { kit, mix, n, smooth, mirror } from './carve.js';

// ---------- Expressions ----------
const CALM = {
  open: 0.84, low: 0, slant: 0, gx: 0, gy: 0, inner: 0, outer: 0, one: 0,
  mw: 1, curve: 0.3, gape: 0, round: 0, skew: 0, teeth: 1, grit: 0,
  roll: 0, yaw: 0, pitch: 0, rise: 0, size: 1, sweat: 0, tear: 0, rage: 0, dots: 0, stars: 0, crack: 0,
};
export const FACES = {
  calm: { label: 'Calm' },
  thinking: { label: 'Thinking', open: 0.72, slant: 0.1, gx: 0.6, gy: -0.75, inner: -0.15, outer: 0.1, one: 0.9, mw: 0.66, curve: -0.05, skew: 0.55, roll: -6, yaw: 0.35, pitch: -0.25, dots: 1 },
  happy: { label: 'Happy', open: 0.8, low: 0.42, inner: 0.3, outer: 0.3, mw: 1.14, curve: 1, gape: 0.42, rise: -3, roll: 3 },
  laughing: { label: 'Laughing', open: 0.25, low: 1.25, inner: 0.65, outer: 0.5, mw: 1.2, curve: 1.05, gape: 1, pitch: -0.5, rise: -7, roll: -5, size: 1.03, stars: 1 },
  smug: { label: 'Smug', open: 0.5, low: 0.3, gx: -0.35, inner: -0.25, outer: 0.35, one: 0.7, mw: 0.95, curve: 0.55, skew: 0.95, roll: 6, yaw: -0.3, pitch: -0.3 },
  surprised: { label: 'Surprised', open: 1.32, low: -0.25, inner: 1, outer: 0.95, mw: 0.46, curve: 0, gape: 0.85, round: 1, teeth: 0, rise: -6, size: 1.04, pitch: -0.2, crack: 0.35 },
  worried: { label: 'Worried', open: 1.02, low: 0.05, inner: 0.95, outer: -0.35, mw: 0.88, curve: -0.5, gape: 0.26, grit: 1, pitch: 0.25, sweat: 1, roll: -3 },
  annoyed: { label: 'Annoyed', open: 0.55, low: 0.12, slant: 0.35, inner: -0.5, outer: 0, one: 0.35, mw: 0.78, curve: -0.4, skew: -0.4, roll: 4, yaw: 0.25 },
  angry: { label: 'Angry', open: 0.78, low: 0.25, slant: 0.95, inner: -1.1, outer: 0.55, mw: 1, curve: -0.55, gape: 0.45, grit: 1, pitch: 0.4, rise: 2, size: 1.03, rage: 1, crack: 1 },
  sad: { label: 'Sad', open: 0.6, low: 0.1, slant: -0.6, gy: 0.55, inner: 1.05, outer: -0.65, mw: 0.76, curve: -0.95, pitch: 0.6, rise: 5, roll: -5, size: 0.98, tear: 1, crack: 0.7 },
};
for (const f of Object.values(FACES)) f.pose = { ...CALM, ...Object.fromEntries(Object.entries(f).filter(([k]) => k !== 'label')) };

const still = window.matchMedia?.('(prefers-reduced-motion: reduce)');
let serial = 0;

export class Statue {
  /** @param {SVGElement} svg  its viewBox is set here */
  constructor(svg, who = 'zeus') {
    this.svg = svg;
    this.id = `st${serial++}`;
    svg.setAttribute('viewBox', '-196 -276 392 498');
    this.pose = { ...CALM };
    this.speed = Object.fromEntries(Object.keys(CALM).map((k) => [k, 0]));
    this.goal = FACES.calm.pose;
    this.face = 'calm';
    this.rest = 'calm';
    this.gaze = null;
    this.blink = 0;
    this.nextBlink = 1500 + Math.random() * 2500;
    this.phase = Math.random() * 7;
    this.become(who);
  }

  /** Brings it to life, or leaves it standing still. */
  run(on) {
    if (on) running.add(this), start();
    else running.delete(this);
  }

  become(who) {
    this.who = GODS[who] ? who : 'zeus';
    this.god = GODS[this.who];
    this.build();
    this.label();
    this.draw(0);
  }

  label() {
    this.svg.setAttribute('aria-label', `${this.god.name}, ${FACES[this.face].label.toLowerCase()}`);
  }

  /** Shows an expression; with `ms`, goes back to the resting one after that long. */
  show(face, ms = 0) {
    clearTimeout(this.timer);
    this.face = face;
    this.goal = FACES[face].pose;
    this.label();
    if (ms) this.timer = setTimeout(() => { this.busy = false; this.show(this.rest); }, ms);
    this.busy = Boolean(ms);
    if (still?.matches || !running.has(this)) { this.pose = { ...this.goal }; this.draw(0); }
  }

  /** The expression to fall back to. A short reaction that is still showing finishes first. */
  setRest(face) {
    this.rest = face;
    if (!this.busy) this.show(face);
  }

  /** Looks toward a point on the screen, or ahead with no point. */
  lookAt(x, y) {
    if (x == null) { this.gaze = null; return; }
    const r = this.svg.getBoundingClientRect();
    const dx = x - (r.left + r.width / 2), dy = y - (r.top + r.height * 0.5), far = Math.hypot(dx, dy) || 1;
    const pull = Math.min(1, far / (r.width || 1));
    this.gaze = { x: (dx / far) * pull, y: (dy / far) * pull };
  }

  step(now) {
    if (still?.matches) return;
    // A resting face only breathes, which needs fewer pictures a second.
    const since = now - (this.drawn ?? 0);
    if (since < (this.quiet ? 32 : 15)) return;
    this.drawn = now;
    const dt = Math.min(0.034, since / 1000);
    for (const k in this.pose) {
      const v = (this.goal[k] - this.pose[k]) * 170 - this.speed[k] * 19;
      this.speed[k] += v * dt;
      this.pose[k] += this.speed[k] * dt;
    }
    this.nextBlink -= dt * 1000;
    if (this.nextBlink < 0) { this.blinkAt = now; this.nextBlink = 2400 + Math.random() * 4200; }
    const b = (now - (this.blinkAt ?? -1e9)) / 190;
    this.blink = b < 1 ? Math.sin(b * Math.PI) : 0;
    this.quiet = b >= 1 && this.pose.rage < 0.1 && Object.values(this.speed).every((v) => Math.abs(v) < 0.05);
    this.draw(now / 1000);
  }

  // ---------- Parts that only change with the character ----------
  build() {
    const { god, id } = this, f = god.face || {};
    const g = (this.g = {
      cheek: 97, temple: 93, jaw: 84, chin: 42, top: -128, bottom: 124, eyeX: 41, eyeY: 4, eyeW: 25, eyeH: 21,
      noseW: 18, mouthW: 35, lip: 5, brow: 10, mouthY: 76, ...f,
    });
    g.tall = g.bottom - g.top;
    const c = (this.c = { ...god.stone, hair: god.stone.base, hairLit: god.stone.lit, hairShade: god.stone.shade, metal: '#d9a441', metalLit: '#fff0b8', metalShade: '#7f5214', ...god.tones });
    c.inside = mix(c.deep, '#000000', 0.35);
    c.eye ||= mix(c.base, '#ffffff', 0.5);
    c.iris ||= mix(c.deep, c.shade, 0.45);
    c.pupil ||= mix(c.deep, '#000000', 0.4);
    c.brow ||= mix(c.hairShade, c.deep, 0.45);
    const k = kit(g, c, id);
    const art = god.carve(k);
    this.sway = art.sway || 0;
    const glow = god.glow ? `<ellipse rx="${n(g.eyeW * 1.5)}" ry="${n(g.eyeH * 1.5)}" fill="url(#${id}glow)"/>` : '';
    const eye = (s) => `
      <g data-p="eye${s}">
        <clipPath id="${id}c${s}"><path data-p="hole${s}"/></clipPath>
        <path data-p="lid${s}" fill="none" stroke="${c.lit}" stroke-width="9" stroke-linecap="round" opacity=".55"/>
        <path data-p="white${s}" fill="url(#${id}eye)"/>
        <g clip-path="url(#${id}c${s})">
          <g data-p="iris${s}">${glow}
            <circle r="${n(g.eyeW * 0.52)}" fill="${c.iris}" stroke="${c.pupil}" stroke-width="2.6"/>
            ${god.slit ? `<ellipse rx="3.4" ry="${n(g.eyeW * 0.48)}" fill="${c.pupil}"/>` : `<circle r="${n(g.eyeW * 0.29)}" fill="${c.pupil}"/>`}
            <circle cx="${n(-g.eyeW * 0.17)}" cy="${n(-g.eyeW * 0.19)}" r="${n(g.eyeW * 0.12)}" fill="#fff" opacity=".85"/>
          </g>
          <path data-p="lidshade${s}" fill="none" stroke="${c.deep}" stroke-opacity=".38" stroke-width="10"/>
        </g>
        <path data-p="low${s}" fill="none" stroke="${c.shade}" stroke-width="3.4" stroke-linecap="round"/>
        <path data-p="crease${s}" fill="none" stroke="${c.shade}" stroke-width="3.4" stroke-linecap="round"/>
        <path data-p="lash${s}" fill="none" stroke="${c.deep}" stroke-width="4.6" stroke-linecap="round"/>
      </g>`;
    const N = g.noseW, bridge = N * 0.5;
    const nose = art.nose ?? `
      <path d="M${n(-bridge * 1.5)} -62C${n(-bridge * 0.9)} -44 ${n(-bridge)} -26 ${n(-N * 0.72)} -6C${n(-N * 1.25)} -2 ${n(-N * 1.2)} 13 ${n(-N * 0.62)} 11C${n(-N * 0.3)} 18 ${n(N * 0.3)} 18 ${n(N * 0.62)} 11C${n(N * 1.2)} 13 ${n(N * 1.25)} -2 ${n(N * 0.72)} -6C${n(bridge)} -26 ${n(bridge * 0.9)} -44 ${n(bridge * 1.5)} -62Z" fill="url(#${id}nose)"/>
      <path d="M${n(bridge * 0.55)} -56C${n(bridge * 0.5)} -34 ${n(bridge * 0.8)} -16 ${n(N * 0.45)} -3C${n(N * 0.5)} 4 ${n(N * 0.3)} 9 ${n(N * 0.62)} 11C${n(N * 1.2)} 13 ${n(N * 1.25)} -2 ${n(N * 0.72)} -6C${n(bridge)} -26 ${n(bridge * 0.9)} -44 ${n(bridge * 1.35)} -58Z" fill="${c.shade}" opacity=".62"/>
      <path d="M${n(-bridge * 0.25)} -50C${n(-bridge * 0.3)} -30 ${n(-bridge * 0.3)} -16 ${n(-N * 0.1)} -1" fill="none" stroke="${c.lit}" stroke-width="5" stroke-linecap="round" opacity=".5"/><ellipse cx="${n(-N * 0.2)}" cy="0" rx="4.6" ry="3.6" fill="${c.lit}" opacity=".9"/>
      <path d="M${n(-N * 0.62)} 11C${n(-N * 0.3)} 18 ${n(N * 0.3)} 18 ${n(N * 0.62)} 11" fill="none" stroke="${c.deep}" stroke-width="3.6" stroke-linecap="round" opacity=".75"/>
      <path d="M-4 22V30M5 22V30" stroke="${c.shade}" stroke-width="2.6" stroke-linecap="round" opacity=".6"/>`;
    const veins = [[[-90, -70], [-52, -58], [-34, -84], [6, -96], [30, -128]], [[-34, -84], [-40, -110], [-28, -130]], [[100, 6], [74, 24], [66, 52], [36, 66], [30, 98], [12, 126]], [[66, 52], [84, 70], [80, 96]], [[-98, 26], [-70, 38], [-60, 62], [-72, 84]]];
    const ears = art.ears ?? [-1, 1].map((s) => `<g transform="translate(${n(s * (g.cheek - 2))} 14) scale(${s} 1)"><path d="M-8 -26C10 -40 25 -27 21 -4C19 14 7 26 -8 22Z" fill="${s < 0 ? c.base : c.shade}" stroke="${c.deep}" stroke-opacity=".5" stroke-width="2"/><path d="M1 -17C11 -24 16 -14 12 -1C10 7 6 8 3 13" fill="none" stroke="${s < 0 ? c.shade : c.deep}" stroke-width="4" stroke-linecap="round"/></g>`).join('');
    const rage = art.rage ?? [-1, 1].map((s) => `<g data-p="puff${s}"><circle r="15"/><circle cx="${s * 15}" cy="-8" r="11"/><circle cx="${s * 13}" cy="9" r="9"/></g>`).join('');

    this.svg.innerHTML = `
      <defs>
        ${k.gradients()}
        <linearGradient id="${id}eye" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${mix(c.eye, c.shade, 0.5)}"/><stop offset=".55" stop-color="${c.eye}"/></linearGradient>
        <linearGradient id="${id}nose" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.base}" stop-opacity="0"/><stop offset=".45" stop-color="${mix(c.base, c.lit, 0.4)}"/><stop offset="1" stop-color="${c.base}"/></linearGradient>
        <radialGradient id="${id}socket"><stop offset=".25" stop-color="${c.shade}" stop-opacity=".85"/><stop offset="1" stop-color="${c.shade}" stop-opacity="0"/></radialGradient>
        <radialGradient id="${id}shine"><stop offset="0" stop-color="${c.lit}" stop-opacity=".7"/><stop offset="1" stop-color="${c.lit}" stop-opacity="0"/></radialGradient>
        <radialGradient id="${id}glow"><stop offset="0" stop-color="${god.glow || '#fff'}"/><stop offset="1" stop-color="${god.glow || '#fff'}" stop-opacity="0"/></radialGradient>
        <clipPath id="${id}face"><path data-p="faceclip"/></clipPath>
        <clipPath id="${id}mouth"><path data-p="mouthclip"/></clipPath>
      </defs>
      <ellipse cx="0" cy="214" rx="86" ry="7" fill="#000" opacity=".35"/>
      ${art.behind ? `<g data-p="behind">${art.behind}</g>` : ''}
      <g data-p="rageback" style="opacity:0">${art.rageBack || ''}</g>
      ${this.bust(k, art)}
      <g data-p="all">
        <g data-p="back">${art.back || ''}</g>
        <g data-p="ears">${ears}</g>
        <path data-p="head" fill="url(#${id}skin)" stroke="${c.deep}" stroke-opacity=".45" stroke-width="2"/>
        <g clip-path="url(#${id}face)">
          <path data-p="chinshade" fill="none" stroke="${c.deep}" stroke-opacity=".2" stroke-width="26"/>
          <path data-p="rim" fill="none" stroke="${c.lit}" stroke-opacity=".5" stroke-width="7" transform="translate(4 3)"/>
          <g fill="none" stroke="${c.vein}" stroke-linecap="round" stroke-linejoin="round" opacity="${god.stone.veins ?? 0.4}">${veins.map((v, i) => `<path d="${smooth(v)}" stroke-width="${[3, 2, 2.8, 1.8, 2][i]}"/>`).join('')}</g>
          <g data-p="planes"><ellipse cx="${-g.eyeX}" cy="${g.eyeY - 7}" rx="37" ry="30" fill="url(#${id}socket)" opacity=".75"/><ellipse cx="${g.eyeX}" cy="${g.eyeY - 7}" rx="37" ry="30" fill="url(#${id}socket)"/>
            <ellipse cx="${-g.cheek * 0.62}" cy="40" rx="34" ry="19" fill="url(#${id}shine)" transform="rotate(18 ${-g.cheek * 0.62} 40)"/></g>
          ${art.shade || ''}
          <g data-p="crack" fill="none" stroke="${god.crack || c.deep}" stroke-linejoin="round" stroke-linecap="round" stroke-width="4"><path pathLength="1" stroke-dasharray="1.01" d="M-104 -34L-82 -22L-86 -4L-66 14L-72 32L-54 50"/><path pathLength="1" stroke-dasharray="1.01" stroke-width="2.6" d="M-66 14L-46 20M-82 -22L-68 -34L-70 -46"/><path pathLength="1" stroke-dasharray="1.01" stroke-width="3" d="M104 30L88 40L90 56L72 66L74 82"/></g>
        </g>
        ${art.over || ''}
        <g data-p="beard">${art.beard || ''}</g>
        <g data-p="muzzle">${art.muzzle || ''}</g>
        <g data-p="mouth">
          <path data-p="underlip" fill="none" stroke="${c.shade}" stroke-width="6" stroke-linecap="round"/>
          <path data-p="lips" fill="${c.lips || mix(c.base, c.shade, 0.62)}"/>
          <path data-p="lipshine" fill="none" stroke="${c.lit}" stroke-width="3" stroke-linecap="round" opacity=".55"/>
          <g clip-path="url(#${id}mouth)"><path data-p="inside" fill="${c.inside}"/><ellipse data-p="tongue" fill="${mix(c.shade, c.deep, 0.35)}"/><path data-p="teeth" fill="${mix(c.lit, '#ffffff', 0.4)}"/><path data-p="gap" stroke="${c.shade}" stroke-width="2.4" fill="none"/></g>
          <path data-p="line" fill="none" stroke="${c.deep}" stroke-width="4.4" stroke-linecap="round"/>
          <path data-p="dimple" fill="none" stroke="${c.shade}" stroke-width="3.4" stroke-linecap="round"/>
        </g>
        <g data-p="tache">${art.tache || ''}</g>
        <g data-p="eyes">${eye(-1)}${eye(1)}</g>
        <g data-p="nose">${nose}</g>
        <path data-p="brow-1" fill="${c.brow}"/><path data-p="brow1" fill="${c.brow}"/>
        <g data-p="front">${art.front || ''}</g>
        <path data-p="tear1" d="M0 -12C6 -3 9 1 9 7A9 9 0 0 1 -9 7C-9 1 -6 -3 0 -12Z" fill="#8fd4ff" stroke="#3f8fd0" stroke-width="1.6"/>
        <path data-p="sweat" d="M0 -17C8 -5 12 1 12 8A12 12 0 0 1 -12 8C-12 1 -8 -5 0 -17Z" fill="#9fdcff" stroke="#3f8fd0" stroke-width="2"/>
      </g>
      <g data-p="rage" fill="#e8ecf5" style="opacity:0">${rage}</g>
      <g data-p="dots" fill="#eaf3ff"><circle data-p="dot0" cx="126" cy="-142" r="6"/><circle data-p="dot1" cx="144" cy="-168" r="8.5"/><circle data-p="dot2" cx="166" cy="-200" r="12"/></g>
      <g data-p="stars" fill="#ffd84a">${[[-156, -96, 15], [154, -118, 17], [-138, -160, 9], [166, -62, 9]].map(([x, y, r]) => `<path transform="translate(${x} ${y})" d="M0 ${-r}Q${r * 0.16} ${-r * 0.16} ${r} 0Q${r * 0.16} ${r * 0.16} 0 ${r}Q${-r * 0.16} ${r * 0.16} ${-r} 0Q${-r * 0.16} ${-r * 0.16} 0 ${-r}Z"/>`).join('')}</g>`;
    this.p = Object.fromEntries([...this.svg.querySelectorAll('[data-p]')].map((el) => [el.dataset.p, el]));
    this.swaying = [...this.svg.querySelectorAll('[data-sway]')].map((el) => { const [x, y, by, at] = el.dataset.sway.split(' ').map(Number); return { el, x, y, by, at }; });
  }

  /** The neck, a cut chest and a turned foot, like a museum bust. */
  bust(k, art) {
    const { c, id } = this;
    return `<g>
      <path d="M-30 182H30C30 192 42 196 46 204H-46C-42 196 -30 192 -30 182Z" fill="url(#${id}foot)"/><rect x="-54" y="202" width="108" height="12" rx="3" fill="url(#${id}foot)"/>
      <path d="M-47 84C-46 118 -50 130 -70 140C-94 150 -108 158 -110 168C-78 192 -34 194 0 194C34 194 78 192 110 168C108 158 94 150 70 140C50 130 46 118 47 84Z" fill="url(#${id}neck)" stroke="${c.deep}" stroke-opacity=".45" stroke-width="2"/>
      <path d="M-46 92C-20 142 24 142 47 92L48 112C30 150 -28 150 -48 112Z" fill="${c.deep}" opacity=".42"/>
      <path d="M-34 130C-22 146 -12 156 -6 168M36 128C24 146 14 156 8 168" fill="none" stroke="${c.shade}" stroke-width="5" stroke-linecap="round" opacity=".8"/>
      <path d="M-104 166C-76 184 -34 187 0 187C34 187 76 184 104 166" fill="none" stroke="${c.lit}" stroke-width="3" opacity=".4"/>
      ${art.chest || ''}</g>`;
  }

  outline(drop = 0) {
    const g = this.g, y = (v) => g.top + g.tall * v;
    const right = [[g.temple * 0.62, y(0.055)], [g.temple, y(0.3)], [g.cheek, y(0.53)], [g.jaw, y(0.78) + drop * 0.4], [g.chin + drop * 0.4, y(0.958) + drop]];
    return smooth([[0, g.top], ...right, [0, g.bottom + drop], ...mirror(right)], { closed: true });
  }

  // ---------- Every frame ----------
  draw(now) {
    const { g, p } = this, e = this.pose;
    const set = (k, a, v) => p[k].setAttribute(a, v);
    const show = (k, amount) => { p[k].style.opacity = Math.max(0, Math.min(1, amount)); };
    const idle = still?.matches ? 0 : 1;
    const shake = e.rage > 0.5 ? Math.sin(now * 42) * 1.5 * idle : 0, bounce = e.stars > 0.5 ? Math.sin(now * 19) * 2.2 * idle : 0;
    const yaw = e.yaw + (this.gaze ? this.gaze.x * 0.35 : 0) + Math.sin(now * 0.55 + this.phase) * 0.06 * idle;
    const pitch = e.pitch + (this.gaze ? this.gaze.y * 0.3 : 0);
    set('all', 'transform', `translate(${n(shake)} ${n(e.rise + bounce + Math.sin(now * 1.3 + this.phase) * 1.4 * idle)}) rotate(${n(e.roll + Math.sin(now * 0.8 + this.phase) * 0.7 * idle)} 0 110) scale(${Math.round(e.size * 1000) / 1000})`);
    const move = (k, x, y) => set(k, 'transform', `translate(${n(yaw * x)} ${n(pitch * y)})`);
    move('back', -8, -5); move('ears', -7, -7); move('front', 5, 5); move('eyes', 13, 9); move('planes', 12, 8);

    const drop = Math.max(0, e.gape) * (e.round > 0.5 ? 15 : 9) * (1 - e.grit * 0.6);
    const head = this.outline(drop);
    for (const k of ['head', 'faceclip', 'chinshade', 'rim']) set(k, 'd', head);
    set('beard', 'transform', `translate(${n(yaw * 7)} ${n(pitch * 5 + drop)})`);
    set('nose', 'transform', `translate(${n(yaw * 18)} ${n(42 + pitch * 12)})`);
    set('muzzle', 'transform', `translate(${n(yaw * 15)} ${n(pitch * 10 + drop * 0.4)})`);

    // Eyes. Closed eyes become a line that bows up when the cheeks push.
    const W = g.eyeW, H = g.eyeH;
    for (const k of [-1, 1]) {
      const open = e.open - this.blink * (e.open + 0.5);
      let up = -H * open, low = H * (0.72 - e.low * 1.05);
      const shut = up > low - 2.5;
      if (shut) up = low = Math.min(low, this.blink > 0.4 && e.low < 1 ? H * 0.35 : low);
      const slant = e.slant * H * 0.45, inX = -k * W, outX = k * W;
      const cIn = [inX, H * 0.14 + slant * 0.35], cOut = [outX, H * 0.02 - slant * 0.2];
      const upper = `M${n(cIn[0])} ${n(cIn[1])}C${n(inX * 0.75)} ${n(up * 1.15 + slant)} ${n(outX * 0.5)} ${n(up * 1.25 - slant * 0.5)} ${n(cOut[0])} ${n(cOut[1])}`;
      const lower = `C${n(outX * 0.7)} ${n(low * 1.2)} ${n(inX * 0.65)} ${n(low * 1.2)} ${n(cIn[0])} ${n(cIn[1])}`;
      set(`eye${k}`, 'transform', `translate(${n(k * g.eyeX)} ${g.eyeY})`);
      for (const part of ['hole', 'white']) set(part + k, 'd', `${upper}${lower}Z`);
      set(`low${k}`, 'd', `M${n(cOut[0])} ${n(cOut[1])}${lower}`);
      show(`low${k}`, shut ? 0 : 0.9);
      set(`lidshade${k}`, 'd', upper); set(`lash${k}`, 'd', upper);
      set(`lid${k}`, 'd', `M${n(inX * 0.85)} ${n(up * 0.5 - 4 + slant)}Q${n(outX * 0.1)} ${n(up * 1.2 - 6)} ${n(outX * 0.95)} ${n(up * 0.4 - 4 - slant * 0.3)}`);
      set(`crease${k}`, 'd', `M${n(inX * 0.8)} ${n(up * 0.85 - 8 + slant)}Q${n(outX * 0.15)} ${n(up * 1.05 - 13)} ${n(outX * 1.02)} ${n(up * 0.55 - 8 - slant * 0.3)}`);
      show(`crease${k}`, shut ? 0.3 : 0.9);
      for (const part of ['white', 'iris']) p[part + k].style.display = shut ? 'none' : '';
      const far = this.gaze && !(e.dots > 0.5) ? this.gaze : { x: 0, y: 0 };
      const gx = Math.max(-1, Math.min(1, e.gx + far.x * 0.9)) * W * 0.36, gy = Math.max(-1, Math.min(1, e.gy + far.y * 0.8)) * H * 0.32;
      set(`iris${k}`, 'transform', `translate(${n(gx)} ${n(gy)}) scale(${e.open > 1.15 ? 0.84 : 1})`);

      // Brows: carved ridges that nearly meet above the nose.
      const lift = (v) => -v * 14 - (k > 0 ? e.one * 12 : -e.one * 2);
      const by = g.eyeY - H - 19 + Math.min(0, -(e.open - 0.9) * 9);
      const a = [k * (g.eyeX - W * 1.08), by + 6 + lift(e.inner)], b = [k * (g.eyeX + W * 0.2), by - 7 + lift((e.inner + e.outer) / 2 + 0.05)], d = [k * (g.eyeX + W * 1.34), by + 7 + lift(e.outer)];
      const th = g.brow / 2;
      set(`brow${k}`, 'd', `M${n(a[0])} ${n(a[1] - th)}Q${n(b[0])} ${n(b[1] - th * 1.6)} ${n(d[0])} ${n(d[1])}Q${n(b[0])} ${n(b[1] + th * 1.5)} ${n(a[0])} ${n(a[1] + th * 1.25)}Q${n(a[0] - k * th)} ${n(a[1])} ${n(a[0])} ${n(a[1] - th)}Z`);
      set(`brow${k}`, 'transform', `translate(${n(yaw * 13)} ${n(pitch * 8)})`);
    }

    // Mouth
    const w = g.mouthW * e.mw * (1 + e.round * 0.1), curve = e.curve * 14, open = Math.max(0, e.gape) * (e.round > 0.5 ? 38 : 36) * (1 - e.grit * 0.35);
    const yl = -curve + e.skew * 6, yr = -curve - e.skew * 9;
    const upY = curve * 0.45 - open * (0.18 + e.round * 0.4), lowY = curve * 0.75 + open * (0.95 - e.round * 0.25);
    const flat = 0.52 + e.round * 0.5 + e.grit * 0.25;
    const topLip = `M${n(-w)} ${n(yl)}C${n(-w * flat)} ${n(upY)} ${n(w * flat)} ${n(upY)} ${n(w)} ${n(yr)}`;
    const hole = `${topLip}C${n(w * (flat + 0.2))} ${n(lowY)} ${n(-w * (flat + 0.2))} ${n(lowY)} ${n(-w)} ${n(yl)}Z`;
    const isOpen = open > 1.5, thick = g.lip * (isOpen ? 1 : 1.6), base = (yl + yr) / 8;
    const at = `translate(${n(yaw * 15)} ${n(g.mouthY + pitch * 9 + drop * 0.15)})`;
    set('mouth', 'transform', at);
    set('mouthclip', 'd', hole); set('inside', 'd', hole);
    set('lips', 'd', `M${n(-w - 2)} ${n(yl)}C${n(-w * 0.55)} ${n(upY - thick * 1.7)} ${n(-w * 0.14)} ${n(upY - thick * 1.7)} 0 ${n(base + upY * 0.75 - thick * 0.75)}C${n(w * 0.14)} ${n(upY - thick * 1.7)} ${n(w * 0.55)} ${n(upY - thick * 1.7)} ${n(w + 2)} ${n(yr)}C${n(w * (flat + 0.2))} ${n(lowY + thick * 2.4)} ${n(-w * (flat + 0.2))} ${n(lowY + thick * 2.4)} ${n(-w - 2)} ${n(yl)}Z`);
    const midUp = base + upY * 0.75, midLow = base + lowY * 0.75, foot = midLow + thick * 1.8;
    set('lipshine', 'd', `M${n(-w * 0.42)} ${n(foot - thick * 0.9)}Q0 ${n(foot - thick * 0.35)} ${n(w * 0.25)} ${n(foot - thick * 0.75)}`);
    set('underlip', 'd', `M${n(-w * 0.4)} ${n(foot + 6)}Q0 ${n(foot + 12)} ${n(w * 0.4)} ${n(foot + 6)}`);
    show('underlip', this.god.bearded ? 0 : 0.5);
    set('line', 'd', topLip); show('line', isOpen ? 0 : 1);
    set('teeth', 'd', e.grit > 0.5 ? hole : `M${n(-w)} ${n(Math.min(yl, yr) - 20)}H${n(w)}V${n(yr + 4)}Q0 ${n(midUp + Math.min(13, open * 0.4) * 1.6)} ${n(-w)} ${n(yl + 4)}Z`);
    show('teeth', isOpen ? Math.max(e.teeth, e.grit) : 0);
    const mid = (midUp + midLow) / 2;
    set('gap', 'd', e.grit > 0.5 ? `M${n(-w)} ${n((yl + mid) / 2 + 1)}Q0 ${n(mid * 1.3)} ${n(w)} ${n((yr + mid) / 2 + 1)}${[-0.6, -0.3, 0, 0.3, 0.6].map((u) => `M${n(u * w)} ${n(midUp - 12)}V${n(midLow + 12)}`).join('')}` : '');
    set('tongue', 'cy', n(midLow + 3)); set('tongue', 'rx', n(w * 0.58)); set('tongue', 'ry', n(Math.max(0, open * 0.34)));
    show('tongue', e.grit > 0.5 ? 0 : 1);
    set('dimple', 'd', `M${n(-w - 7)} ${n(yl - 7)}Q${n(-w - 12)} ${n(yl)} ${n(-w - 6)} ${n(yl + 7)}M${n(w + 7)} ${n(yr - 7)}Q${n(w + 12)} ${n(yr)} ${n(w + 6)} ${n(yr + 7)}`);
    show('dimple', this.god.bearded ? 0 : e.curve * 0.9);
    // The moustache rides on the upper lip and spreads with a smile.
    set('tache', 'transform', `translate(${n(yaw * 15)} ${n(g.mouthY + pitch * 9 + drop * 0.15 + midUp * 0.9 - thick)}) rotate(${n(-e.skew * 4)}) scale(${n(0.72 + e.mw * 0.28)} ${n(1 - e.curve * 0.12)})`);

    // Extras
    for (const el of p.crack.children) el.style.strokeDashoffset = Math.max(0, 1.01 - e.crack * 1.01);
    show('crack', e.crack * 4);
    show('sweat', e.sweat); set('sweat', 'transform', `translate(${n(-g.temple * 0.8)} ${n(g.top + 74 + ((now * 26) % 30) * idle * (e.sweat > 0.5))}) rotate(14)`);
    show('tear1', e.tear * 1.2 - 0.2);
    const run = idle ? (now * 0.45) % 1 : 0.4;
    set('tear1', 'transform', `translate(${n(-g.eyeX - W * 0.3 + yaw * 13)} ${n(g.eyeY + H + run * 48)}) scale(${n(0.6 + Math.min(1, run * 3) * 0.4)})`);
    const puff = idle ? (now * 1.1) % 1 : 0.4;
    if (p['puff-1']) {
      show('rage', e.rage > 0.3 ? (1 - puff) * 0.9 : 0);
      const [px, py] = this.god.puffs || [g.cheek + 34, -4];
      for (const k of [-1, 1]) set(`puff${k}`, 'transform', `translate(${n(k * (px + puff * 16))} ${n(py - puff * 14)}) scale(${Math.round((0.5 + puff * 0.6) * 100) / 100})`);
    } else show('rage', e.rage * (idle ? 0.55 + 0.45 * Math.sign(Math.sin(now * 23) + Math.sin(now * 11)) : 1));
    show('rageback', e.rage);
    show('dots', e.dots); for (const i of [0, 1, 2]) show(`dot${i}`, idle ? 0.35 + 0.65 * Math.max(0, Math.sin(now * 3.2 - i * 0.9)) : 1);
    show('stars', e.stars); set('stars', 'transform', `scale(${n(0.94 + 0.08 * Math.sin(now * 7) * idle)})`);
    const lively = 1 + e.rage * 1.4 + e.stars * 0.6 + e.sweat * 0.5;
    this.wind = (this.wind || 0) + (now - (this.then ?? now)) * lively; this.then = now;
    for (const s of this.swaying) s.el.setAttribute('transform', `rotate(${n(Math.sin(this.wind * 1.7 + s.at) * s.by * (0.7 + lively * 0.3) * idle)} ${s.x} ${s.y})`);
  }
}

// One clock for every living head. It stops when there are none, and leaves alone the ones that aren't showing.
const running = new Set();
let ticking = false;
function start() {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(function tick(now) {
    for (const a of running) if (a.svg.getClientRects().length) a.step(now);
    ticking = running.size > 0;
    if (ticking) requestAnimationFrame(tick);
  });
}
