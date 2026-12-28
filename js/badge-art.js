// The pictures on the badges (js/badges.js). Each is drawn as SVG on a 200 by 200
// square, so it is sharp at any size. Three kinds of medal tell the families apart
// by more than color: a dark night-sky medallion, a light marble coin with a laurel
// rim, and a bronze shield with rivets.

const f = (x) => String(Math.round(x * 10) / 10);
const rad = (deg) => (deg * Math.PI) / 180;
const INK = '#3a2613';   // engraving on marble
const EDGE = '#2a1608';  // outline on bronze

const DEFS = `<svg class="badge-defs" width="0" height="0" aria-hidden="true" focusable="false"><defs>
<linearGradient id="bdGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3c0"/><stop offset=".35" stop-color="#e8b84a"/><stop offset=".7" stop-color="#9c6a14"/><stop offset="1" stop-color="#f6d77a"/></linearGradient>
<radialGradient id="bdNight" cx=".35" cy=".28" r=".9"><stop offset="0" stop-color="#3550b0"/><stop offset=".55" stop-color="#101a4a"/><stop offset="1" stop-color="#050816"/></radialGradient>
<radialGradient id="bdMarble" cx=".38" cy=".3" r=".85"><stop offset="0" stop-color="#fffdf6"/><stop offset=".6" stop-color="#ece3cf"/><stop offset="1" stop-color="#c9bb9c"/></radialGradient>
<linearGradient id="bdDark" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5a3d20"/><stop offset="1" stop-color="#24160a"/></linearGradient>
<radialGradient id="bdBronze" cx=".36" cy=".28" r=".9"><stop offset="0" stop-color="#96592a"/><stop offset=".55" stop-color="#532e14"/><stop offset="1" stop-color="#241208"/></radialGradient>
<radialGradient id="bdSun" cx=".4" cy=".35" r=".8"><stop offset="0" stop-color="#fffbe0"/><stop offset=".5" stop-color="#ffcf55"/><stop offset="1" stop-color="#e8892a"/></radialGradient>
<radialGradient id="bdMoon" cx=".38" cy=".32" r=".8"><stop offset="0" stop-color="#ffffff"/><stop offset=".6" stop-color="#dfe3ee"/><stop offset="1" stop-color="#a4acc4"/></radialGradient>
<clipPath id="bdClipA"><circle cx="100" cy="100" r="86"/></clipPath>
<clipPath id="bdClipJ"><circle cx="100" cy="100" r="52"/></clipPath>
<clipPath id="bdClipP"><circle cx="100" cy="100" r="80"/></clipPath>
<filter id="bdSoft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5"/></filter>
</defs></svg>`;

/** The colors and shapes every badge shares. Added to the page once. */
function defs() {
  if (document.querySelector('.badge-defs')) return;
  document.body.insertAdjacentHTML('beforeend', DEFS);
}

// ---------- Shapes ----------

const star = (cx, cy, r, fill = '#fff6d0') => {
  const k = r * 0.13;
  return `<path d="M${f(cx)} ${f(cy - r)} Q${f(cx + k)} ${f(cy - k)} ${f(cx + r)} ${f(cy)} Q${f(cx + k)} ${f(cy + k)} ${f(cx)} ${f(cy + r)} Q${f(cx - k)} ${f(cy + k)} ${f(cx - r)} ${f(cy)} Q${f(cx - k)} ${f(cy - k)} ${f(cx)} ${f(cy - r)}Z" fill="${fill}"/>`;
};
const dots = (pts, fill = '#dfe6ff', op = 0.8) => pts.map(([x, y, r]) => `<circle cx="${f(x)}" cy="${f(y)}" r="${r}" fill="${fill}" opacity="${op}"/>`).join('');
const glow = (cx, cy, r, fill = '#ffd36a', op = 0.5) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" opacity="${op}" filter="url(#bdSoft)"/>`;

/** Rays around a point, alternating between two lengths. */
function burst(cx, cy, n, r1, r2, w, fill) {
  let s = '';
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n - Math.PI / 2, r = i % 2 ? r2 : r1;
    const px = Math.cos(a + Math.PI / 2) * w, py = Math.sin(a + Math.PI / 2) * w;
    s += `<path d="M${f(cx + px)} ${f(cy + py)} L${f(cx + r * Math.cos(a))} ${f(cy + r * Math.sin(a))} L${f(cx - px)} ${f(cy - py)}Z" fill="${fill}"/>`;
  }
  return s;
}

/** Short lines pointing away from a point, at the given angles. */
const spokes = (cx, cy, from, to, angles, stroke, w = 2) => angles.map((a) =>
  `<line x1="${f(cx + from * Math.cos(rad(a)))}" y1="${f(cy + from * Math.sin(rad(a)))}" x2="${f(cx + to * Math.cos(rad(a)))}" y2="${f(cy + to * Math.sin(rad(a)))}" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round"/>`).join('');

const BACK_STARS = [[46, 62, 1.2], [152, 50, 1], [160, 128, 1.3], [40, 120, 1], [70, 160, 1.1], [130, 165, 0.9], [118, 34, 0.9], [64, 36, 0.8]];

// ---------- The three medals ----------

const night = (art, back = BACK_STARS) => `<circle cx="100" cy="100" r="98" fill="url(#bdGold)"/><circle cx="100" cy="100" r="94" fill="none" stroke="#5a3c0c" stroke-width="4" stroke-dasharray="1.2 8.643"/>
<circle cx="100" cy="100" r="89.5" fill="#060a1e"/><circle cx="100" cy="100" r="86" fill="url(#bdNight)"/>${dots(back)}<g clip-path="url(#bdClipA)">${art}</g>
<ellipse cx="100" cy="56" rx="66" ry="36" fill="#fff" opacity=".06"/><circle cx="100" cy="100" r="86" fill="none" stroke="#f6d77a" stroke-width="1.2" opacity=".75"/>`;

function laurel(r, rx, ry, fill, count = 13, gap = 12.2) {
  let s = '';
  for (const side of [1, -1]) for (let i = 0; i < count; i++) {
    const a = rad(90 + side * (14 + i * gap));
    const x = 100 + r * Math.cos(a), y = 100 + r * Math.sin(a);
    s += `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${rx}" ry="${ry}" transform="rotate(${f((a * 180) / Math.PI + 90 - side * 28)} ${f(x)} ${f(y)})" fill="${fill}"/>`;
  }
  return s;
}

const marble = (art, shine = 0.28) => `<circle cx="100" cy="100" r="98" fill="url(#bdDark)" stroke="#c99a3a" stroke-width="1.5"/>${laurel(90.5, 7.4, 3.1, 'url(#bdGold)')}
<circle cx="100" cy="194" r="3" fill="#f6d77a"/><circle cx="100" cy="100" r="82" fill="#8a6a2c"/><circle cx="100" cy="100" r="80" fill="url(#bdMarble)"/><g clip-path="url(#bdClipP)">${art}</g>
<ellipse cx="100" cy="58" rx="60" ry="32" fill="#fff" opacity="${shine}"/><circle cx="100" cy="100" r="76" fill="none" stroke="#8a6a2c" stroke-width=".8" opacity=".6"/>`;

const shield = (art) => `<circle cx="100" cy="100" r="98" fill="url(#bdGold)"/><circle cx="100" cy="100" r="92" fill="url(#bdDark)"/>
${Array.from({ length: 16 }, (_, i) => `<circle cx="${f(100 + 87 * Math.cos(rad(i * 22.5)))}" cy="${f(100 + 87 * Math.sin(rad(i * 22.5)))}" r="2.6" fill="url(#bdGold)"/>`).join('')}
<circle cx="100" cy="100" r="81" fill="#f6d77a"/><circle cx="100" cy="100" r="79" fill="url(#bdBronze)"/><circle cx="100" cy="100" r="72" fill="none" stroke="#2a1608" stroke-width="1" opacity=".45"/>
<g clip-path="url(#bdClipP)">${art}</g><ellipse cx="100" cy="56" rx="58" ry="30" fill="#fff" opacity=".12"/>`;

// ---------- Night sky ----------

const gold = `fill="url(#bdGold)" stroke="${EDGE}" stroke-width="1"`;

function spiral() {
  let s = '';
  for (const turn of [0, 180]) {
    const pts = [];
    for (let t = 0.5; t <= 5.4; t += 0.15) pts.push(`${f(100 + 11 * t * Math.cos(t + rad(turn)))} ${f(100 + 11 * t * Math.sin(t + rad(turn)))}`);
    s += `<path d="M${pts.join(' L')}" fill="none" stroke="#cfdcff" stroke-width="9" stroke-linecap="round" opacity=".28"/><path d="M${pts.join(' L')}" fill="none" stroke="#fff6d0" stroke-width="2.6" stroke-linecap="round" stroke-dasharray="1 5"/>`;
  }
  return `<g transform="rotate(-20 100 100) translate(0 34) scale(1 .66)">${s}</g>${glow(100, 100, 20, '#ffe9a0', 0.9)}<ellipse cx="100" cy="100" rx="13" ry="9" transform="rotate(-20 100 100)" fill="#fffbe0"/>`;
}

const CONSTELLATION = [[56, 134], [78, 98], [68, 64], [104, 52], [134, 76], [124, 112], [148, 140]];

const NIGHT = {
  first: () => night(glow(100, 104, 44, '#ffd36a', 0.35)
    + Array.from({ length: 11 }, (_, i) => spokes(100, 104, 34, i % 2 ? 62 : 74, [195 + i * 15], '#ffe9a0', 1.6)).join('')
    + star(100, 104, 46, 'url(#bdSun)') + star(100, 104, 20, '#fff')
    + '<path d="M10 142 Q100 114 190 142 V190 H10Z" fill="#070b22" stroke="#f6d77a" stroke-width="1.4"/><path d="M30 160 Q100 140 170 160" fill="none" stroke="#3550b0" stroke-width="1" opacity=".8"/>'),
  stargazer: () => night(`${glow(148, 52, 12, '#ffe9a0', 0.7)}${star(148, 52, 15)}${star(60, 60, 6)}${star(118, 84, 4)}
    <path d="M100 118 L76 166 M100 118 L100 168 M100 118 L124 166" stroke="url(#bdGold)" stroke-width="5" stroke-linecap="round"/>
    <g transform="rotate(-38 100 112)"><rect x="52" y="104" width="14" height="14" rx="2" fill="#9c6a14"/><rect x="64" y="100" width="62" height="22" rx="3" fill="url(#bdGold)"/><rect x="122" y="95" width="26" height="32" rx="4" fill="url(#bdGold)" stroke="#5a3c0c" stroke-width="1.2"/><rect x="84" y="100" width="5" height="22" fill="#5a3c0c" opacity=".6"/></g>
    <circle cx="100" cy="118" r="6" fill="#fff3c0" stroke="#5a3c0c" stroke-width="1.2"/>`),
  galaxy: () => night(spiral(), [[40, 60, 1], [160, 140, 1.2], [150, 44, 1], [48, 150, 1]]),
  crescent: () => night(`${glow(96, 100, 44, '#dfe6ff', 0.3)}<path d="M112 56 A46 46 0 1 0 150 122 A38 38 0 1 1 112 56Z" fill="url(#bdMoon)"/>
    ${dots([[74, 92, 6], [88, 122, 5], [70, 114, 3]], '#aeb5cb', 0.7)}
    ${Array.from({ length: 7 }, (_, i) => star(100 + 62 * Math.cos(rad(-62 + i * 21)), 100 + 62 * Math.sin(rad(-62 + i * 21)), i === 3 ? 8 : 5.5, '#f6d77a')).join('')}`),
  moon: () => night(`${glow(100, 100, 50, '#dfe6ff', 0.3)}<circle cx="100" cy="100" r="42" fill="url(#bdMoon)"/>
    ${dots([[84, 86, 10], [114, 110, 8], [106, 80, 4.5], [86, 116, 5.5], [124, 90, 3.5], [98, 100, 3]], '#aeb5cb', 0.75)}
    ${Array.from({ length: 28 }, (_, i) => `<circle cx="${f(100 + 66 * Math.cos((2 * Math.PI * i) / 28))}" cy="${f(100 + 66 * Math.sin((2 * Math.PI * i) / 28))}" r="2.7" fill="#f6d77a"/>`).join('')}`),
  orbit: () => night(`<g transform="rotate(-22 100 100)"><ellipse cx="100" cy="100" rx="70" ry="30" fill="none" stroke="#a9bdff" stroke-width="1.4" opacity=".8"/><ellipse cx="100" cy="100" rx="44" ry="18" fill="none" stroke="#a9bdff" stroke-width="1.4" opacity=".8"/>
    <circle cx="144" cy="100" r="6" fill="#9fd0ff" stroke="#fff" stroke-width="1"/><circle cx="46" cy="81" r="10" fill="url(#bdMoon)"/><circle cx="118" cy="128" r="4.5" fill="#f6d77a"/></g>
    ${glow(100, 100, 24, '#ffd36a', 0.7)}<circle cx="100" cy="100" r="15" fill="url(#bdSun)"/>`),
  aurora: () => night(`${[[40, '#9fe8ff', 0.75], [78, '#c9b6ff', 0.7], [116, '#9fe8ff', 0.8], [150, '#e6f6ff', 0.6]].map(([x, c, o], i) =>
    `<path d="M${x} ${28 + i * 5} q14 26 -4 52 t6 56" fill="none" stroke="${c}" stroke-width="20" stroke-linecap="round" opacity="${o * 0.45}" filter="url(#bdSoft)"/><path d="M${x} ${28 + i * 5} q14 26 -4 52 t6 56" fill="none" stroke="${c}" stroke-width="3.5" stroke-linecap="round" opacity="${o}"/>`).join('')}
    <path d="M10 190 V150 L44 118 L66 140 L98 104 L128 142 L150 124 L190 156 V190Z" fill="#050816" stroke="#f6d77a" stroke-width="1.2"/><path d="M98 104 L88 116 L98 113 L106 120Z" fill="#dfe6ff"/>`),
  pulsar: () => night(`<g transform="rotate(-32 100 100)"><path d="M100 100 L24 82 L24 118Z" fill="#bcd6ff" opacity=".55"/><path d="M100 100 L176 82 L176 118Z" fill="#bcd6ff" opacity=".55"/>
    <path d="M100 100 L20 96 L20 104Z" fill="#fff"/><path d="M100 100 L180 96 L180 104Z" fill="#fff"/></g>
    ${[22, 34, 46].map((r, i) => `<circle cx="100" cy="100" r="${r}" fill="none" stroke="#f6d77a" stroke-width="${2 - i * 0.4}" stroke-dasharray="${r * 0.9} ${r * 0.67}" opacity="${0.9 - i * 0.2}" transform="rotate(${30 + i * 8} 100 100)"/>`).join('')}
    ${glow(100, 100, 16, '#fff', 0.9)}<circle cx="100" cy="100" r="10" fill="#fff"/>`),
  starburst: () => night(`<circle cx="100" cy="100" r="70" fill="none" stroke="#9fc4ff" stroke-width="1.2" stroke-dasharray="3 6" opacity=".6"/><circle cx="100" cy="100" r="52" fill="none" stroke="#bcd6ff" stroke-width="1.8" opacity=".8"/>
    ${glow(100, 100, 34, '#ffd36a', 0.55)}${burst(100, 100, 16, 76, 44, 5, 'url(#bdSun)')}${burst(100, 100, 8, 40, 26, 6, '#fff')}<circle cx="100" cy="100" r="11" fill="#fff"/>`),
  zenith: () => night(`<path d="M24 150 A76 76 0 0 1 176 150" fill="none" stroke="#a9bdff" stroke-width="1.5" stroke-dasharray="4 6"/>
    ${spokes(100, 150, 70, 80, [-150, -120, -60, -30], '#f6d77a', 2.4)}<path d="M100 150 V62" stroke="#f6d77a" stroke-width="2" stroke-dasharray="2 6" stroke-linecap="round"/>
    ${glow(100, 46, 18, '#ffe9a0', 0.8)}${star(100, 46, 24, 'url(#bdSun)')}${star(100, 46, 10, '#fff')}
    <path d="M8 150 H192 V192 H8Z" fill="#070b22" stroke="#f6d77a" stroke-width="1.4"/><path d="M92 150 L100 136 L108 150Z" fill="#f6d77a"/>`, [[46, 92, 1.2], [150, 100, 1], [64, 60, 1], [140, 60, 1.1]]),
  hole: () => night(`<g transform="rotate(-16 100 100)"><ellipse cx="100" cy="102" rx="68" ry="19" fill="none" stroke="#e8892a" stroke-width="12" opacity=".35" filter="url(#bdSoft)"/>
    <ellipse cx="100" cy="102" rx="68" ry="19" fill="none" stroke="url(#bdSun)" stroke-width="7"/><ellipse cx="100" cy="102" rx="50" ry="12" fill="none" stroke="#ffe9a0" stroke-width="1.5" opacity=".8"/>
    <circle cx="100" cy="96" r="37" fill="none" stroke="#ffcf55" stroke-width="2.5" opacity=".9"/><circle cx="100" cy="96" r="34" fill="#000"/>
    <path d="M32 102 A68 19 0 0 0 168 102" fill="none" stroke="url(#bdSun)" stroke-width="7" stroke-linecap="round"/><path d="M50 102 A50 12 0 0 0 150 102" fill="none" stroke="#fff3c0" stroke-width="1.5" opacity=".9"/></g>`),
  eclipse: () => night(`${glow(100, 100, 50, '#ffe9a0', 0.6)}${burst(100, 100, 24, 72, 54, 3.2, '#ffe9a0')}<circle cx="100" cy="100" r="41" fill="#fff6d0"/><circle cx="100" cy="100" r="37" fill="#03051a"/>
    ${glow(127, 73, 10, '#fff', 0.7)}${star(127, 73, 13, '#fff')}`),
  const: () => night(`<path d="M${CONSTELLATION.map(([x, y]) => `${x} ${y}`).join(' L')} M78 98 L124 112" fill="none" stroke="#a9bdff" stroke-width="1.5" opacity=".85"/>
    ${CONSTELLATION.map(([x, y], i) => glow(x, y, [9, 13, 10, 16, 11, 13, 9][i] + 5, '#ffe9a0', 0.45) + star(x, y, [9, 13, 10, 16, 11, 13, 9][i])).join('')}`, [[46, 62, 1], [160, 128, 1.2], [40, 150, 1], [150, 40, 1]]),
  atlas: () => night(`${glow(100, 100, 56, '#3550b0', 0.6)}<circle cx="100" cy="100" r="56" fill="#0b1235" stroke="url(#bdGold)" stroke-width="3"/>
    <g fill="none" stroke="#f6d77a" stroke-width="1.3" opacity=".85"><ellipse cx="100" cy="100" rx="20" ry="56"/><ellipse cx="100" cy="100" rx="40" ry="56"/><path d="M100 44 V156 M44 100 H156"/><path d="M50 74 Q100 88 150 74 M50 126 Q100 112 150 126"/></g>
    ${star(86, 80, 6)}${star(122, 92, 8)}${star(110, 124, 5)}${star(76, 116, 4)}<path d="M38 100 A62 62 0 0 1 162 100" fill="none" stroke="url(#bdGold)" stroke-width="3.5" transform="rotate(-28 100 100)"/>`, []),
  deepfield: () => night(`${[[60, 66, 14, 30], [136, 60, 10, -40], [120, 118, 17, 15], [62, 128, 11, -20], [150, 142, 8, 60], [96, 90, 7, 80], [92, 152, 9, 10]].map(([x, y, r, a]) =>
    `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${f(r * 0.38)}" transform="rotate(${a} ${x} ${y})" fill="#cfdcff" opacity=".5"/><ellipse cx="${x}" cy="${y}" rx="${f(r * 0.4)}" ry="${f(r * 0.22)}" transform="rotate(${a} ${x} ${y})" fill="#fff6d0"/>`).join('')}
    ${star(150, 96, 7)}${star(40, 98, 5)}${star(104, 44, 6)}<circle cx="100" cy="100" r="70" fill="none" stroke="#f6d77a" stroke-width="1.4" stroke-dasharray="2 5"/>${spokes(100, 100, 62, 78, [0, 90, 180, 270], '#f6d77a', 2.2)}`, []),
  bigbang: () => night(`${[30, 50, 70].map((r, i) => `<circle cx="100" cy="100" r="${r}" fill="none" stroke="#bcd6ff" stroke-width="${1.8 - i * 0.4}" opacity="${0.85 - i * 0.2}"/>`).join('')}
    ${Array.from({ length: 12 }, (_, i) => { const a = rad(i * 30 + 12), r = 40 + (i % 3) * 16; return star(100 + r * Math.cos(a), 100 + r * Math.sin(a), 4 + (i % 3) * 2, i % 2 ? '#fff6d0' : '#f6d77a'); }).join('')}
    ${glow(100, 100, 26, '#ffd36a', 0.8)}${burst(100, 100, 12, 34, 20, 4.5, 'url(#bdSun)')}<circle cx="100" cy="100" r="9" fill="#fff"/>`, []),
  binary: () => night(`<g transform="rotate(-24 100 100)"><ellipse cx="100" cy="100" rx="58" ry="24" fill="none" stroke="#a9bdff" stroke-width="1.4" stroke-dasharray="4 5"/>
    ${glow(52, 100, 26, '#ffd36a', 0.6)}<circle cx="52" cy="100" r="20" fill="url(#bdSun)"/>${glow(150, 100, 20, '#9fd0ff', 0.7)}<circle cx="150" cy="100" r="14" fill="#e6f1ff" stroke="#9fd0ff" stroke-width="2"/>
    <path d="M72 100 Q100 88 136 100" fill="none" stroke="#fff3c0" stroke-width="2" opacity=".8"/></g>`),
};

// ---------- Marble ----------

const ink = `fill="${INK}"`;
const wave = (x, y, n, op = 1, stroke = INK) => `<path d="M${x} ${y} q8 -9 16 0${' t16 0'.repeat(n - 1)}" fill="none" stroke="${stroke}" stroke-width="4" stroke-linecap="round" opacity="${op}"/>`;

const MARBLE = {
  temple: () => marble(`<g ${ink}><path d="M48 80 L100 50 L152 80Z"/><rect x="50" y="83" width="100" height="8"/>${[56, 81, 108, 133].map((x) => `<rect x="${x}" y="94" width="11" height="42" rx="1.5"/>`).join('')}
    <rect x="50" y="139" width="100" height="6"/><rect x="42" y="147" width="116" height="7"/></g><circle cx="100" cy="68" r="5" fill="url(#bdGold)" stroke="#8a6a2c" stroke-width=".8"/>
    ${[56, 81, 108, 133].map((x) => `<line x1="${x + 5.5}" y1="97" x2="${x + 5.5}" y2="133" stroke="#ece3cf" stroke-width="1.2"/>`).join('')}`),
  examined: () => marble(`<path d="M112 118 L140 150" stroke="${INK}" stroke-width="11" stroke-linecap="round"/><path d="M112 118 L140 150" stroke="#c99a3a" stroke-width="3" stroke-linecap="round"/>
    <circle cx="90" cy="92" r="36" ${ink}/><circle cx="90" cy="92" r="29" fill="url(#bdGold)"/><circle cx="90" cy="92" r="25" fill="#fffdf6" stroke="#8a6a2c" stroke-width="1"/>
    <circle cx="90" cy="86" r="8" ${ink}/><path d="M74 108 Q76 96 90 96 Q104 96 106 108 Q98 116 90 116 Q82 116 74 108Z" ${ink}/>`),
  owl: () => marble(`<path d="M66 70 L80 82 Q100 74 120 82 L134 70 Q138 96 134 118 Q128 146 100 148 Q72 146 66 118 Q62 96 66 70Z" ${ink}/>
    <circle cx="85" cy="96" r="14" fill="#fffdf6" stroke="#c99a3a" stroke-width="2.5"/><circle cx="115" cy="96" r="14" fill="#fffdf6" stroke="#c99a3a" stroke-width="2.5"/>
    <circle cx="85" cy="96" r="6" ${ink}/><circle cx="115" cy="96" r="6" ${ink}/><circle cx="87" cy="94" r="1.8" fill="#fff"/><circle cx="117" cy="94" r="1.8" fill="#fff"/>
    <path d="M100 104 L94 112 L100 121 L106 112Z" fill="url(#bdGold)" stroke="#8a6a2c" stroke-width=".8"/>
    <path d="M86 126 q4 5 8 0 M98 126 q4 5 8 0 M110 126 q4 5 8 0 M92 135 q4 5 8 0 M104 135 q4 5 8 0" fill="none" stroke="#ece3cf" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M52 152 H148" stroke="${INK}" stroke-width="5" stroke-linecap="round"/><path d="M88 147 v6 M94 147 v6 M106 147 v6 M112 147 v6" stroke="#c99a3a" stroke-width="2.4" stroke-linecap="round"/>`),
  gadfly: () => marble(`<g transform="rotate(-30 100 100)"><ellipse cx="76" cy="84" rx="30" ry="13" transform="rotate(24 76 84)" fill="#fffdf6" stroke="#8a6a2c" stroke-width="1.6"/><ellipse cx="124" cy="84" rx="30" ry="13" transform="rotate(-24 124 84)" fill="#fffdf6" stroke="#8a6a2c" stroke-width="1.6"/>
    <path d="M60 80 L84 92 M68 74 L88 90 M140 80 L116 92 M132 74 L112 90" stroke="#8a6a2c" stroke-width="1"/>
    <path d="M90 108 L66 122 M90 118 L68 138 M110 108 L134 122 M110 118 L132 138 M92 98 L72 100 M108 98 L128 100" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>
    <ellipse cx="100" cy="122" rx="13" ry="26" ${ink}/><path d="M88 116 H112 M88 126 H112 M90 136 H110" stroke="#c99a3a" stroke-width="2.6"/><circle cx="100" cy="88" r="13" ${ink}/><circle cx="100" cy="72" r="9" ${ink}/>
    <circle cx="96" cy="70" r="3" fill="url(#bdGold)"/><circle cx="104" cy="70" r="3" fill="url(#bdGold)"/><path d="M96 64 Q90 52 84 50 M104 64 Q110 52 116 50" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round"/></g>`),
  stoic: () => marble(`<g ${ink}><rect x="74" y="50" width="52" height="8" rx="1"/><path d="M78 58 H122 L117 66 H83Z"/><rect x="84" y="66" width="32" height="64"/><rect x="78" y="130" width="44" height="6"/></g>
    ${[91, 97, 103, 109].map((x) => `<line x1="${x}" y1="69" x2="${x}" y2="127" stroke="#ece3cf" stroke-width="1.3"/>`).join('')}${wave(36, 146, 8)}${wave(44, 159, 7, 0.75)}
    <path d="M150 44 L136 74 H146 L134 100 L160 66 H149 L158 44Z" fill="url(#bdGold)" stroke="#8a6a2c" stroke-width="1"/><path d="M50 44 L40 66 H48 L40 86 L60 60 H51 L57 44Z" fill="url(#bdGold)" stroke="#8a6a2c" stroke-width="1" opacity=".9"/>`),
  cave: () => marble(`${glow(100, 84, 26, '#ffd36a', 0.6)}${burst(100, 84, 16, 34, 24, 2.6, '#e8a93a')}<circle cx="100" cy="84" r="15" fill="url(#bdSun)" stroke="#a8741a" stroke-width="1"/>
    <path fill-rule="evenodd" d="M10 10 H190 V190 H10Z M58 158 V98 Q60 52 100 46 Q140 52 142 98 V158Z" ${ink}/><path d="M58 158 V98 Q60 52 100 46 Q140 52 142 98 V158" fill="none" stroke="#c99a3a" stroke-width="2"/>
    <circle cx="100" cy="124" r="6.5" ${ink}/><path d="M90 158 Q90 134 100 134 Q110 134 110 158Z" ${ink}/>
    <path d="M30 70 l8 6 M26 100 l10 2 M164 62 l-8 6 M172 96 l-10 2 M40 136 l8 -3 M160 134 l-8 -3" stroke="#8a6a3c" stroke-width="2" stroke-linecap="round"/>`, 0),
  mean: () => marble(`<g ${ink}><rect x="97" y="64" width="6" height="78"/><path d="M72 150 Q72 142 84 142 H116 Q128 142 128 150Z"/></g><path d="M50 74 H150" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>
    <path d="M54 76 L40 112 M54 76 L68 112 M146 76 L132 112 M146 76 L160 112" stroke="${INK}" stroke-width="1.8"/>
    <path d="M36 112 H72 A18 13 0 0 1 36 112Z" fill="url(#bdGold)" stroke="#8a6a2c" stroke-width="1"/><path d="M128 112 H164 A18 13 0 0 1 128 112Z" fill="url(#bdGold)" stroke="#8a6a2c" stroke-width="1"/>
    <circle cx="100" cy="68" r="7.5" fill="url(#bdGold)" stroke="#8a6a2c" stroke-width="1"/>`),
  lantern: () => marble(`${glow(100, 102, 40, '#ffd36a', 0.7)}${spokes(100, 102, 46, 60, [150, 180, 210, -30, 0, 30], '#c99a3a', 2.4)}
    <circle cx="100" cy="50" r="8" fill="none" stroke="${INK}" stroke-width="4"/><path d="M78 74 L100 58 L122 74Z" ${ink}/><rect x="80" y="74" width="40" height="56" fill="#fff0b8" stroke="${INK}" stroke-width="5"/><path d="M100 74 V130" stroke="${INK}" stroke-width="2" opacity=".55"/>
    <path d="M100 86 C112 102 107 118 100 118 C93 118 88 102 100 86Z" fill="#e8892a"/><path d="M100 98 C105 108 103 116 100 116 C97 116 95 108 100 98Z" fill="#fff6d0"/>
    <rect x="74" y="130" width="52" height="9" rx="2" ${ink}/><rect x="84" y="139" width="32" height="6" ${ink}/>`),
  academy: () => marble(`<path d="M56 150 Q84 132 96 100 Q106 74 140 52" fill="none" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
    ${[[72, 138, -70], [84, 142, 20], [84, 118, -80], [100, 122, 10], [92, 96, -90], [110, 98, 0], [104, 76, -100], [124, 78, -10], [122, 60, -110], [140, 62, -30]].map(([x, y, a]) =>
    `<ellipse cx="${x}" cy="${y}" rx="14" ry="5.5" transform="rotate(${a} ${x} ${y}) translate(12 0)" ${ink}/>`).join('')}
    ${[[70, 114], [86, 84], [120, 108]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="6.5" ry="8.5" fill="url(#bdGold)" stroke="#8a6a2c" stroke-width="1"/>`).join('')}`),
  library: () => marble(`<rect x="58" y="62" width="84" height="76" fill="#fffdf6" stroke="${INK}" stroke-width="3"/>
    ${[76, 88, 100, 112, 124].map((y, i) => `<path d="M70 ${y} H${i === 4 ? 108 : 130}" stroke="${INK}" stroke-width="2.6" stroke-linecap="round" opacity=".75"/>`).join('')}
    <rect x="46" y="50" width="108" height="16" rx="8" ${ink}/><rect x="46" y="134" width="108" height="16" rx="8" ${ink}/>
    ${[[42, 58], [158, 58], [42, 142], [158, 142]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="7" fill="url(#bdGold)" stroke="#8a6a2c" stroke-width="1"/>`).join('')}`),
  tortoise: () => marble(`<g ${ink}><ellipse cx="60" cy="136" rx="9" ry="13" transform="rotate(20 60 136)"/><ellipse cx="126" cy="138" rx="9" ry="13" transform="rotate(-20 126 138)"/><path d="M36 124 l-12 6 l12 2Z"/>
    <path d="M140 118 Q150 96 164 100 Q176 106 168 118 Q160 126 142 128Z"/><path d="M38 128 Q40 72 92 72 Q144 72 146 128Z"/></g>
    <path d="M48 126 Q52 84 92 82 Q132 84 136 126" fill="none" stroke="#c99a3a" stroke-width="2.4"/>
    <path d="M92 84 L78 100 L84 126 M92 84 L106 100 L100 126 M78 100 L56 106 M106 100 L128 106 M78 100 H106" fill="none" stroke="#ece3cf" stroke-width="2"/><circle cx="162" cy="108" r="2.6" fill="#fffdf6"/>
    <path d="M30 150 H170" stroke="${INK}" stroke-width="3" stroke-linecap="round" opacity=".6"/>`),
  river: () => marble(`${glow(100, 66, 22, '#ffd36a', 0.6)}${burst(100, 66, 12, 30, 22, 2.4, '#e8a93a')}<circle cx="100" cy="66" r="14" fill="url(#bdSun)" stroke="#a8741a" stroke-width="1"/>
    ${wave(28, 104, 9)}${wave(36, 120, 8, 0.85)}${wave(28, 136, 9, 0.7)}${wave(44, 152, 7, 0.55)}
    <path d="M118 112 q12 -10 24 -2 q-12 10 -24 2Z" fill="url(#bdGold)" stroke="#8a6a2c" stroke-width="1"/>`),
  harmony: () => marble(`<path d="M100 44 L158 148 H42Z" fill="none" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
    ${[[100, 70], [88, 92], [112, 92], [76, 114], [100, 114], [124, 114], [64, 136], [88, 136], [112, 136], [136, 136]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="7" fill="url(#bdGold)" stroke="#8a6a2c" stroke-width="1.2"/>`).join('')}`),
  laurels: () => marble(`${laurel(46, 12, 5, INK, 8, 19)}<path d="M84 144 Q100 154 116 144" fill="none" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
    ${glow(100, 98, 16, '#ffd36a', 0.6)}${star(100, 98, 24, 'url(#bdGold)')}${star(100, 98, 10, '#fffdf6')}`),
  odyssey: () => marble(`<path d="M100 48 V122" stroke="${INK}" stroke-width="4"/><path d="M66 58 H134 Q140 84 130 108 H70 Q60 84 66 58Z" fill="#fffdf6" stroke="${INK}" stroke-width="3"/>
    <path d="M82 60 Q78 84 84 106 M100 60 V106 M118 60 Q122 84 116 106" stroke="#c99a3a" stroke-width="2.4" fill="none"/>
    <path d="M40 120 Q46 112 50 100 L54 122 H146 Q160 120 162 104 Q170 120 160 134 Q150 144 60 144 Q46 140 40 120Z" ${ink}/>
    <circle cx="150" cy="126" r="4" fill="#fffdf6"/><path d="M62 132 H138" stroke="#c99a3a" stroke-width="2"/>${wave(36, 156, 8, 0.8)}`),
};

// ---------- Bronze ----------

const SHIELD = {
  trident: () => shield(`<path d="M100 164 V58" stroke="#f2cf6e" stroke-width="8" stroke-linecap="round"/><path d="M70 66 V88 Q70 104 100 104 Q130 104 130 88 V66" fill="none" stroke="#f2cf6e" stroke-width="8" stroke-linecap="round"/>
    ${[70, 100, 130].map((x, i) => `<path d="M${x - 11} ${i === 1 ? 60 : 70} L${x} ${i === 1 ? 34 : 44} L${x + 11} ${i === 1 ? 60 : 70}Z" ${gold}/>`).join('')}
    <rect x="88" y="110" width="24" height="8" rx="3" ${gold}/><path d="M94 164 H106" stroke="#fff3c0" stroke-width="5" stroke-linecap="round"/>`),
  medusa: () => shield(`${Array.from({ length: 9 }, (_, i) => {
    const a = rad(-180 + i * 22.5), c = Math.cos(a), s = Math.sin(a), x = 100 + 26 * c, y = 104 + 26 * s, px = -s * 12, py = c * 12, side = i % 2 ? 1 : -1;
    return `<path d="M${f(x)} ${f(y)} Q${f(x + 12 * c + px * side)} ${f(y + 12 * s + py * side)} ${f(x + 24 * c)} ${f(y + 24 * s)} T${f(x + 44 * c)} ${f(y + 44 * s)}" fill="none" stroke="#f2cf6e" stroke-width="6.5" stroke-linecap="round"/><circle cx="${f(x + 44 * c)}" cy="${f(y + 44 * s)}" r="4.6" fill="#fff3c0" stroke="${EDGE}" stroke-width="1"/>`;
  }).join('')}
    <path d="M70 102 Q70 74 100 74 Q130 74 130 102 Q130 132 100 148 Q70 132 70 102Z" ${gold}/>
    <ellipse cx="88" cy="104" rx="8" ry="5.5" fill="#fff"/><ellipse cx="112" cy="104" rx="8" ry="5.5" fill="#fff"/><circle cx="88" cy="104" r="3" fill="${EDGE}"/><circle cx="112" cy="104" r="3" fill="${EDGE}"/>
    <path d="M80 94 L96 98 M120 94 L104 98" stroke="${EDGE}" stroke-width="2.4" stroke-linecap="round"/><path d="M90 126 Q100 122 110 126" fill="none" stroke="${EDGE}" stroke-width="2.4" stroke-linecap="round"/>`),
  spear: () => shield(`<g transform="rotate(-45 100 100)"><path d="M26 100 H150" stroke="#f2cf6e" stroke-width="7" stroke-linecap="round"/>
    <circle cx="74" cy="100" r="17" fill="#fff3c0" stroke="${EDGE}" stroke-width="2"/><circle cx="74" cy="100" r="8" fill="none" stroke="#9c6a14" stroke-width="2"/>
    <circle cx="118" cy="100" r="13" fill="#fff3c0" stroke="${EDGE}" stroke-width="2"/><circle cx="118" cy="100" r="5.5" fill="none" stroke="#9c6a14" stroke-width="2"/>
    <path d="M57 100 H91 M105 100 H131" stroke="#f2cf6e" stroke-width="7"/><path d="M142 88 L178 100 L142 112 L150 100Z" ${gold}/><path d="M26 92 V108" stroke="#fff3c0" stroke-width="5" stroke-linecap="round"/></g>`),
  horse: () => shield(`<g ${gold} stroke-linejoin="round"><path d="M60 92 H112 L120 60 L112 50 L126 46 L140 56 L150 76 L140 82 L130 74 L128 122 H60Z"/>
    <rect x="62" y="120" width="10" height="24"/><rect x="82" y="120" width="10" height="24"/><rect x="102" y="120" width="10" height="24"/><rect x="118" y="120" width="10" height="24"/>
    <rect x="50" y="142" width="92" height="7" rx="2"/></g><circle cx="134" cy="62" r="2.8" fill="${EDGE}"/>
    <path d="M112 50 L104 66 L112 70 L106 84" fill="none" stroke="#fff3c0" stroke-width="3" stroke-linecap="round"/>
    <rect x="78" y="98" width="20" height="14" fill="${EDGE}" opacity=".7"/><path d="M78 98 H98 M88 98 V112" stroke="#fff3c0" stroke-width="1.4"/>
    ${[66, 126].map((x) => `<circle cx="${x}" cy="156" r="10" fill="#fff3c0" stroke="${EDGE}" stroke-width="2"/><path d="M${x - 10} 156 H${x + 10} M${x} 146 V166" stroke="${EDGE}" stroke-width="1.6"/>`).join('')}`),
  sandal: () => shield(`${['M66 102 Q38 92 28 60 Q54 68 74 98Z', 'M70 100 Q52 76 52 44 Q72 60 82 96Z', 'M78 98 Q72 70 84 48 Q94 72 90 96Z'].map((d) => `<path d="${d}" fill="#fff3c0" stroke="${EDGE}" stroke-width="1.4" stroke-linejoin="round"/>`).join('')}
    <path d="M50 140 Q50 130 62 130 H140 Q160 130 160 140 Q160 150 140 150 H62 Q50 150 50 140Z" ${gold}/><path d="M62 132 V106 Q62 96 72 96 H88 V132Z" ${gold}/>
    <path d="M88 104 L142 132 M88 120 L116 132" stroke="#fff3c0" stroke-width="5" stroke-linecap="round"/><path d="M62 112 H88" stroke="${EDGE}" stroke-width="1.6" opacity=".6"/>`),
  labyrinth: () => shield(`${[[58, 30, 0], [46, 26, 140], [34, 22, 260], [22, 18, 30]].map(([r, gap, turn]) =>
    `<circle cx="100" cy="100" r="${r}" fill="none" stroke="#f2cf6e" stroke-width="6.5" stroke-linecap="round" stroke-dasharray="${f(2 * Math.PI * r - gap)} ${gap}" transform="rotate(${turn} 100 100)"/>`).join('')}
    ${spokes(100, 100, 46, 58, [200], '#e8b84a', 6.5)}${spokes(100, 100, 34, 46, [60], '#e8b84a', 6.5)}${spokes(100, 100, 22, 34, [320], '#e8b84a', 6.5)}
    <circle cx="100" cy="100" r="9" fill="#fff3c0" stroke="${EDGE}" stroke-width="1.4"/><path d="M95 103 V97 L98 100 L100 96 L102 100 L105 97 V103Z" fill="${EDGE}"/>`),
  bolt: () => shield(`<path d="M52 78 Q40 78 42 66 Q44 54 58 56 Q62 40 80 42 Q92 34 104 44 Q122 38 130 54 Q150 52 152 68 Q152 80 140 80Z" fill="#fff3c0" stroke="${EDGE}" stroke-width="1.6"/>
    ${glow(100, 120, 30, '#ffe9a0', 0.5)}<path d="M112 70 L74 122 H98 L84 168 L132 108 H106 L124 70Z" ${gold} stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M110 76 L86 114 H104" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" opacity=".8"/>`),
  olympus: () => shield(`${glow(100, 46, 14, '#ffe9a0', 0.8)}<path d="M82 52 L86 36 L94 46 L100 32 L106 46 L114 36 L118 52Z" ${gold}/>
    <path d="M28 152 L78 84 L98 108 L118 70 L172 152Z" ${gold} stroke-linejoin="round"/><path d="M118 70 L104 98 L114 94 L120 104 L128 94 L136 98Z" fill="#fff" stroke="${EDGE}" stroke-width="1"/>
    <path d="M78 84 L68 100 L78 97 L86 104 L90 98Z" fill="#fff" stroke="${EDGE}" stroke-width="1"/>
    <path d="M40 128 q10 -8 20 0 t20 0 M124 134 q10 -8 20 0 t20 0" fill="none" stroke="#fff3c0" stroke-width="4" stroke-linecap="round"/>`),
  fire: () => shield(`${glow(100, 78, 30, '#ffd36a', 0.7)}<path d="M100 28 C128 60 126 82 116 96 C118 84 110 74 106 70 C108 88 96 92 92 102 C84 92 70 78 86 56 C88 66 94 66 96 60 C98 48 96 38 100 28Z" fill="url(#bdSun)" stroke="${EDGE}" stroke-width="1.4"/>
    <path d="M100 62 C110 78 108 90 102 98 C96 94 90 84 100 62Z" fill="#fff"/>
    <path d="M70 100 H130 L122 116 H78Z" ${gold}/><path d="M84 116 H116 L106 168 H94Z" ${gold}/><path d="M88 128 H112 M90 142 H110 M92 156 H108" stroke="${EDGE}" stroke-width="1.8" opacity=".7"/>`),
};

// ---------- Leagues (js/leagues.js): the seven wanderers of the Greek sky, then the fixed stars ----------

const planet = (r, from, to) => `<circle cx="100" cy="100" r="${r + 8}" fill="${from}" opacity=".3" filter="url(#bdSoft)"/><circle cx="100" cy="100" r="${r}" fill="${to}"/><circle cx="${100 - r * 0.28}" cy="${100 - r * 0.3}" r="${r * 0.72}" fill="${from}" opacity=".85" filter="url(#bdSoft)"/>`;

const LEAGUE = {
  'league-0': () => night(`${glow(100, 100, 56, '#dfe6ff', 0.3)}<circle cx="100" cy="100" r="50" fill="url(#bdMoon)"/>${dots([[82, 84, 12], [118, 112, 9], [108, 78, 5], [84, 120, 6.5], [128, 90, 4], [98, 102, 3.5]], '#aeb5cb', 0.75)}`),
  'league-1': () => night(`<circle cx="-20" cy="100" r="78" fill="url(#bdSun)"/>${glow(30, 100, 40, '#ffd36a', 0.5)}<g transform="translate(22 0)">${planet(28, '#e6d6ba', '#7a6a54')}${dots([[90, 92, 5.5], [108, 108, 4.5], [104, 86, 3]], '#5a4c3a', 0.6)}</g>`),
  'league-2': () => night(`${planet(46, '#fff6d0', '#d9a85a')}<g clip-path="url(#bdClipJ)" fill="none" stroke="#fffdf6" stroke-width="5" stroke-linecap="round" opacity=".7"><path d="M52 84 q24 -12 48 0 t48 0"/><path d="M52 104 q24 12 48 0 t48 0"/><path d="M52 124 q24 -10 48 0 t48 0"/></g>${glow(150, 52, 10, '#fff', 0.7)}${star(150, 52, 14, '#fff')}`),
  'league-3': () => night(`${glow(100, 100, 56, '#ffd36a', 0.6)}${burst(100, 100, 24, 78, 62, 4.5, 'url(#bdSun)')}<circle cx="100" cy="100" r="44" fill="url(#bdSun)" stroke="#fff3c0" stroke-width="1.5"/><circle cx="88" cy="88" r="16" fill="#fffbe0" opacity=".7" filter="url(#bdSoft)"/>`, []),
  'league-4': () => night(`${planet(44, '#f6b070', '#a0401a')}<path d="M74 66 Q100 54 126 66 Q112 74 100 73 Q88 74 74 66Z" fill="#fff" opacity=".95"/>
    <path d="M70 104 q14 -10 26 0 q10 8 22 -2 q8 -6 16 2 q-10 14 -24 10 q-10 10 -22 2 q-12 2 -18 -12Z" fill="#6a2610" opacity=".55"/><circle cx="158" cy="64" r="5" fill="#cfc0aa"/><circle cx="40" cy="134" r="3.5" fill="#cfc0aa"/>`),
  'league-5': () => night(`${planet(52, '#f6dcb4', '#b88a5a')}<g clip-path="url(#bdClipJ)"><path d="M40 72 H160 M40 112 H160" stroke="#8a5a34" stroke-width="9" opacity=".7"/><path d="M40 90 H160 M40 132 H160" stroke="#fff3dc" stroke-width="6" opacity=".6"/>
    <ellipse cx="122" cy="113" rx="13" ry="8" fill="#b84a20" stroke="#fff3dc" stroke-width="1.5"/></g>${dots([[30, 66, 3], [166, 80, 2.5], [172, 130, 3], [26, 118, 2.5]], '#dfe6ff', 0.9)}`),
  'league-6': () => night(`<g transform="rotate(-18 100 100)"><ellipse cx="100" cy="100" rx="74" ry="20" fill="none" stroke="#f6e2a0" stroke-width="9"/><ellipse cx="100" cy="100" rx="74" ry="20" fill="none" stroke="#8a6a2c" stroke-width="1.2"/>
    ${planet(38, '#fff3c0', '#c99a4a')}<path d="M62 92 H138 M64 108 H136" stroke="#a87a34" stroke-width="4" opacity=".6"/>
    <path d="M26 100 A74 20 0 0 0 174 100" fill="none" stroke="#f6e2a0" stroke-width="9"/><path d="M26 100 A74 20 0 0 0 174 100" fill="none" stroke="#8a6a2c" stroke-width="1.2"/></g>`),
  'league-7': () => night(`<circle cx="100" cy="100" r="70" fill="none" stroke="#f6d77a" stroke-width="1.4"/>${spokes(100, 100, 64, 76, Array.from({ length: 12 }, (_, i) => i * 30), '#f6d77a', 2.2)}
    ${[[100, 100, 26], [66, 74, 12], [134, 78, 14], [72, 128, 10], [128, 126, 12], [100, 56, 8], [100, 146, 7], [52, 102, 6], [148, 104, 6]].map(([x, y, r], i) => glow(x, y, r * 0.7, '#ffe9a0', 0.5) + star(x, y, r, i ? '#fff6d0' : 'url(#bdSun)')).join('')}${star(100, 100, 10, '#fff')}`, []),
};

const ART = { ...NIGHT, ...MARBLE, ...SHIELD, ...LEAGUE };
const cache = new Map();

const LOCK = `<circle cx="100" cy="100" r="98" fill="#080c20" opacity=".55"/><circle cx="100" cy="100" r="97" fill="none" stroke="#aab3d0" stroke-width="2" stroke-dasharray="5 5"/><circle cx="100" cy="104" r="34" fill="#080c20" opacity=".8"/>
<rect x="80" y="98" width="40" height="30" rx="6" fill="#dfe4f3"/><path d="M87 98 V88 a13 13 0 0 1 26 0 V98" fill="none" stroke="#dfe4f3" stroke-width="6"/><circle cx="100" cy="110" r="4" fill="#080c20"/><rect x="98.3" y="110" width="3.4" height="9" fill="#080c20"/>`;

/**
 * A badge's picture. `art` is a key of the lists above. A locked one is dimmed, with a
 * padlock and a dashed rim, so it never depends on color to tell the two apart.
 */
export function badgeSvg(art, { locked = false, label = '' } = {}) {
  defs();
  if (!cache.has(art)) cache.set(art, (ART[art] || ART.first)());
  const name = label ? `role="img" aria-label="${label}${locked ? ', locked' : ''}"` : 'aria-hidden="true"';
  return `<svg class="badge-art ${locked ? 'locked' : ''}" viewBox="0 0 200 200" ${name}><g class="badge-pic">${cache.get(art)}</g>${locked ? LOCK : ''}</svg>`;
}

