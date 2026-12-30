// How words sound: turns the coach's sentences into the sound symbols the
// Kokoro voice reads. Most words come from a pronunciation list
// (voice/words.txt.gz). Endings (-s, -ed, -ing) and joined words are worked out
// from words on the list, and names it has never seen get a best guess from
// their spelling. No espeak-ng here: it is under the GPL, which would bind any app sold with it.

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const LETTERS = {
  a: 'ˈA', b: 'bˈi', c: 'sˈi', d: 'dˈi', e: 'ˈi', f: 'ˈɛf', g: 'ʤˈi', h: 'ˈAʧ', i: 'ˈI', j: 'ʤˈA', k: 'kˈA', l: 'ˈɛl', m: 'ˈɛm',
  n: 'ˈɛn', o: 'ˈO', p: 'pˈi', q: 'kjˈu', r: 'ˈɑɹ', s: 'ˈɛs', t: 'tˈi', u: 'jˈu', v: 'vˈi', w: 'dˈʌbᵊlju', x: 'ˈɛks', y: 'wˈI', z: 'zˈi',
};
const PIECES = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight' };
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');

// Chess words and names that the list lacks or says wrongly.
const OWN = {
  a: 'ə', an: 'ən', elo: 'ˈilO', fianchetto: 'fˌiənkˈɛtO', fianchettoed: 'fˌiənkˈɛtOd', zugzwang: 'zˈuɡzwæŋ', zwischenzug: 'zwˈɪʃənzuɡ',
  caro: 'kˈɑɹO', kann: 'kˈɑn', nimzo: 'nˈɪmzO', nimzowitsch: 'nˈɪmzəvɪʧ', najdorf: 'nˈIdɔɹf', grünfeld: 'ɡɹˈunfɛld', grunfeld: 'ɡɹˈunfɛld',
  philidor: 'fˈɪlɪdɔɹ', réti: 'ɹˈɛti', reti: 'ɹˈɛti', giuoco: 'ʤwˈOkO', pirc: 'pˈɪɹts', benoni: 'bənˈOni', ruy: 'ɹˈuˌi', catalan: 'kˈæɾəlæn',
  scheveningen: 'skˈAvənɪŋən', sveshnikov: 'svˈɛʃnɪkɔf', alekhine: 'əljˈɛkin', kasparov: 'kæspˈɑɹɔf', petrov: 'pˈɛtɹɔf', tarrasch: 'tˈɑɹɑʃ',
  lopez: 'lˈOpɛz', benko: 'bˈɛŋkO', larsen: 'lˈɑɹsᵊn', steinitz: 'stˈInɪts', tartakower: 'tˌɑɹtəkˈOvəɹ', rubinstein: 'ɹˈubɪnstˌIn', alapin: 'ˈæləpɪn',
  ponziani: 'pˌɑnziˈɑni', chigorin: 'ʧɪɡˈɔɹɪn', lange: 'lˈɑŋə', maróczy: 'mˈɑɹOʦi', smyslov: 'smˈɪslɔf', petrosian: 'pɪtɹˈOʒən', taimanov: 'tImˈɑnɔf',
  euwe: 'ˈɜɹvə', trompowsky: 'tɹɑmpˈɔfski', panov: 'pˈænɔf', morra: 'mˈɔɹə', colle: 'kˈɑlA', bogoljubow: 'bˌOɡəljˈubɔf', korchnoi: 'kˈɔɹʧnY', cochrane: 'kˈɑkɹən',
  winawer: 'vˈɪnɑvəɹ', maroczy: 'mˈɑɹOʦi', stockfish: 'stˈɑkfɪʃ', lichess: 'lˈiʧˌɛs', backrank: 'bˈækɹˌæŋk',
};

const SOFT = 'ptkfθ';        // after these, -s is "s" and -ed is "t"
const HISS = 'szʃʒʧʤ';       // after these, -s is a syllable of its own
const VOWEL = /^[ˈˌ]?[AIOQWYaeiouæɑɐɒɔəɚɛɜɪʊʌᵻ]/;

let list = null;

function words() {
  if (list) return list;
  list = new Map();
  const text = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'voice', 'words.txt.gz'))).toString('utf8');
  for (const line of text.split('\n')) {
    const at = line.indexOf(' ');
    if (at > 0) list.set(line.slice(0, at), line.slice(at + 1));
  }
  for (const [word, sound] of Object.entries(OWN)) list.set(word, sound);
  return list;
}

function number(n) {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10) - 2] + (n % 10 ? ` ${ONES[n % 10]}` : '');
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${number(n % 100)}` : ''}`;
  if (n < 1e6) return `${number(Math.floor(n / 1000))} thousand${n % 1000 ? ` ${number(n % 1000)}` : ''}`;
  return [...String(n)].map((d) => ONES[d]).join(' ');
}

/** Moves, numbers and signs written out as words. */
function spell(text) {
  return text.normalize('NFC')
    .replace(/[‘’´`]/g, "'")
    .replace(/\bO-O-O\b|\b0-0-0\b/g, 'castles queenside').replace(/\bO-O\b|\b0-0\b/g, 'castles kingside')
    // Nf3, Rfe1, Bxc6+, exd5, e8=Q
    .replace(/\b([KQRBN])([a-h]?[1-8]?)(x?)([a-h])([1-8])(?:=([QRBN]))?/g, (_, p, from, x, f, r, q) =>
      `${PIECES[p]} ${[...from].join(' ').toUpperCase()} ${x ? 'takes ' : ''}${f.toUpperCase()} ${r}${q ? ` becomes a ${PIECES[q]}` : ''}`)
    .replace(/\b([a-h])x([a-h])([1-8])/g, (_, a, f, r) => `${a.toUpperCase()} takes ${f.toUpperCase()} ${r}`)
    .replace(/\b([a-hA-H])([1-8])=([QRBN])/g, (_, f, r, q) => `${f.toUpperCase()} ${r} becomes a ${PIECES[q]}`)
    .replace(/\b([a-h])([1-8])\b/g, (_, f, r) => `${f.toUpperCase()} ${r}`)
    .replace(/(\d)\+(?=\s|$|[.,;!?])/g, '$1, check').replace(/(\d)#/g, '$1, checkmate')
    .replace(/(becomes a (?:queen|rook|bishop|knight))\+/g, '$1, check').replace(/(becomes a (?:queen|rook|bishop|knight))#/g, '$1, checkmate')
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/(\d+)\.(\d+)/g, (_, a, b) => `${a} point ${[...b].join(' ')}`)
    .replace(/%/g, ' percent').replace(/&/g, ' and ').replace(/\+(?=\d)/g, 'plus ').replace(/(^|\s)[-−](?=\d)/g, '$1minus ')
    .replace(/(\d)\s*[–-]\s*(?=\d)/g, '$1 to ')
    .replace(/\s+[–-]\s+/g, ' — ')
    // A letter in front of a number is a file of the board: "A 4" is not "uh four".
    .replace(/\b([A-H]) (?=[1-8]\b)/g, '$1\u0001 ')
    .replace(/\d+/g, (d) => number(Number(d)));
}

function ending(word) {
  const known = words();
  const find = (w) => (w.length > 1 && known.get(w)) || null;
  if (word.endsWith("'s") || word.endsWith("s'")) {
    const stem = sound(word.slice(0, -2) + (word.endsWith("s'") ? 's' : ''));
    return word.endsWith("s'") ? stem : plural(stem);
  }
  if (word.endsWith('s') && !word.endsWith('ss')) {
    const stem = find(word.slice(0, -1)) || (word.endsWith('es') && find(word.slice(0, -2))) || (word.endsWith('ies') && find(`${word.slice(0, -3)}y`));
    if (stem) return plural(stem);
  }
  if (word.endsWith('ed')) {
    const stem = find(word.slice(0, -1)) || find(word.slice(0, -2)) || (word.endsWith('ied') && find(`${word.slice(0, -3)}y`)) || (word.at(-3) === word.at(-4) && find(word.slice(0, -3)));
    if (stem) {
      const last = stem.at(-1);
      if (last === 't') return `${VOWEL.test(stem.at(-2) || '') ? `${stem.slice(0, -1)}ɾ` : stem}ᵻd`;
      return stem + (last === 'd' ? 'ᵻd' : (SOFT + HISS).includes(last) && !'zʒʤ'.includes(last) ? 't' : 'd');
    }
  }
  if (word.endsWith('ing')) {
    const stem = find(word.slice(0, -3)) || find(`${word.slice(0, -3)}e`) || (word.at(-4) === word.at(-5) && find(word.slice(0, -4)));
    if (stem) return `${stem.at(-1) === 't' && VOWEL.test(stem.at(-2) || '') ? `${stem.slice(0, -1)}ɾ` : stem}ɪŋ`;
  }
  return null;
}

function plural(stem) {
  const last = stem.at(-1);
  return stem + (HISS.includes(last) ? 'ᵻz' : SOFT.includes(last) ? 's' : 'z');
}

/** "queenside" is "queen" and "side". */
function joined(word) {
  for (let i = word.length - 3; i >= 3; i--) {
    const a = words().get(word.slice(0, i));
    const b = a && (words().get(word.slice(i)) || ending(word.slice(i)));
    if (b) return a + b.replace('ˈ', 'ˌ');
  }
  return null;
}

const SPELLING = [
  ['tion', 'ʃən'], ['sch', 'ʃ'], ['tch', 'ʧ'], ['igh', 'I'], ['ch', 'ʧ'], ['sh', 'ʃ'], ['th', 'θ'], ['ph', 'f'], ['ck', 'k'], ['qu', 'kw'], ['ng', 'ŋ'], ['wh', 'w'],
  ['tz', 'ts'], ['ee', 'i'], ['ea', 'i'], ['oo', 'u'], ['ou', 'W'], ['ow', 'O'], ['ai', 'A'], ['ay', 'A'], ['ei', 'I'], ['ie', 'i'], ['au', 'ɔ'], ['oi', 'Y'], ['oy', 'Y'],
  ['er', 'əɹ'], ['ar', 'ɑɹ'], ['or', 'ɔɹ'], ['ir', 'ɪɹ'], ['ur', 'ɜɹ'],
  ['a', 'æ'], ['b', 'b'], ['c', 'k'], ['d', 'd'], ['e', 'ɛ'], ['f', 'f'], ['g', 'ɡ'], ['h', 'h'], ['i', 'ɪ'], ['j', 'ʤ'], ['k', 'k'], ['l', 'l'], ['m', 'm'], ['n', 'n'],
  ['o', 'ɑ'], ['p', 'p'], ['q', 'k'], ['r', 'ɹ'], ['s', 's'], ['t', 't'], ['u', 'ʌ'], ['v', 'v'], ['w', 'w'], ['x', 'ks'], ['y', 'i'], ['z', 'z'],
];

/** A name nobody has written down: read it as it is spelled, stressed on the first vowel. */
function guess(word) {
  let rest = word.normalize('NFD').replace(/[^a-z]/g, '').replace(/(.)\1/g, (m, c) => ('eo'.includes(c) ? m : c)).replace(/([^aeiou])e$/, '$1');
  let out = '';
  let stressed = false;
  while (rest) {
    const [from, to] = SPELLING.find(([s]) => rest.startsWith(s));
    if (!stressed && VOWEL.test(to)) { out += 'ˈ'; stressed = true; }
    out += to === 'ɑ' && rest.length === 1 ? 'O' : to === 'æ' && rest.length === 1 ? 'ə' : to;
    rest = rest.slice(from.length);
  }
  return out;
}

/** The sound of one word, in small letters. `unknown` collects words that had to be guessed. */
function sound(word, unknown) {
  const known = words().get(word) || ending(word) || joined(word);
  if (known) return known;
  unknown?.push(word);
  return guess(word);
}

/** Sentences to sound symbols: "Knight to F 3." -> "nˈIt tə ˈɛf θɹˈi." */
function toSounds(text, unknown) {
  const parts = spell(text).match(/[\p{L}']+\u0001?|[;:,.!?—…"()“”]|\s+|-/gu) || [];
  const out = [];
  parts.forEach((part, i) => {
    if (/^\s+$/.test(part) || part === '-') return out.push(' ');
    if (!/\p{L}/u.test(part)) return out.push(part);
    if (part.endsWith('\u0001')) return out.push(LETTERS[part[0].toLowerCase()]);
    const word = part.replace(/^'+|'+$/g, (q, at) => (at && part.endsWith("s'") ? q : '')).toLowerCase();
    if (!word) return;
    const next = parts.slice(i + 1).find((p) => /\p{L}/u.test(p)) || '';
    const beforeVowel = VOWEL.test(next.endsWith('\u0001') ? LETTERS[next[0].toLowerCase()] : (next && sound(next.toLowerCase())) || '');
    if (word === 'the') return out.push(beforeVowel ? 'ði' : 'ðə');
    if (word === 'to') return out.push(beforeVowel ? 'tʊ' : 'tə');
    // AI, FIDE's cousins: short words in capitals that aren't words are read letter by letter.
    if (/^[A-Z]{1,4}$/.test(part) && part !== 'A' && part !== 'I' && (part.length === 1 || !words().has(word) || part === 'AI')) {
      return out.push([...word].map((c) => LETTERS[c]).join(''));
    }
    out.push(sound(word, unknown));
  });
  return out.join('').replace(/\s+/g, ' ').replace(/ ([;:,.!?…])/g, '$1').trim();
}

module.exports = { toSounds };
