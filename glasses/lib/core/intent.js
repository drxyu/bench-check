// GENERATED from core/intent.js by tools/sync-core.js. Edit core/intent.js, not this copy.
// core/intent.js
// Turns one recognized utterance into a command. The whole utterance must match a command, spelled or by sound,
// followed only by tail words; anything else is chatter.

const phrases = (...list) => new Set(list);

const CHECK = phrases('check', 'check tube', 'check this', 'check it', 'check the tube', 'check this tube', 'check please', 'checks', 'scan', 'scan tube', 'czech');
const SET_ASIDE = phrases('set aside', 'set it aside', 'set this aside', 'set a side', 'put it aside', 'put aside', 'aside');
const FINISH = phrases('finish run', 'finish the run', 'finish', 'finished run', 'finished', 'finnish run', 'sign off');
const START = phrases('start', 'start run', 'start the run', ...['start', 'open', 'load'].flatMap((v) => [`${v} run 12`, `${v} run twelve`]));
const REPEAT = phrases('repeat', 'say again', 'say that again', 'which well', 'what well');
const HELP = phrases('help', 'what can i say');
const BENCH = phrases('scan bench', 'scan the bench', 'bench scan', 'scan my bench', 'scan the rack', 'scan rack', 'check the bench', 'scan benches', 'scan bench please');
const CONFIRM_BARE = phrases('done', 'loaded', 'confirm', 'confirmed');

const DONE_WORDS = phrases('done', 'don', 'dun', 'loaded');

const TAIL_WORDS = phrases('this', 'that', 'these', 'those', 'it', 'the', 'a', 'at', 'tube', 'now', 'please');

const SOUND_COMMANDS = [
  ['check', 'check'],
  ['set aside', 'setAside'],
  ['put aside', 'setAside'],
  ['finish run', 'finish'],
  ['start run', 'start'],
  ['bench scan', 'benchScan'],
  ['scan bench', 'benchScan'],
  ['repeat', 'repeat'],
];

const SOUND_OF = { j: 'C', c: 'K', b: 'P', p: 'P', d: 'T', t: 'T', f: 'F', v: 'F', s: 'S', z: 'S', k: 'K', g: 'K', q: 'K', x: 'KS', l: 'L', m: 'M', n: 'N', r: 'R' };

/** Consonants only, with ch/sh/j, k/g, t/d, p/b, s/z and f/v each read as one sound; vowels, h, w and y drop out. */
function soundKey(text) {
  let key = '';
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    const next = text[i + 1] ?? '';
    let sound;
    if ((c === 'c' || c === 's') && next === 'h') {
      sound = 'C';
      i += 1;
    } else sound = SOUND_OF[c] ?? (/\d/.test(c) ? c : '');
    if (sound && !key.endsWith(sound)) key += sound;
  }
  return key;
}

const stem = (word) => word.replace(/(ing|ed|s)$/, '');

/** One key per sounded word; a word of vowels only (the "a" in "set a side") drops out. */
const wordsKey = (words) => words.map(soundKey).filter(Boolean).join(' ');

export const SOUND_KEYS = SOUND_COMMANDS.map(([phrase]) => wordsKey(phrase.split(' ')));
const SOUND = new Map(SOUND_COMMANDS.map(([, type], i) => [SOUND_KEYS[i], type]));
const DONE_SOUND = soundKey('done');

function bySound(tokens) {
  if (!soundKey(tokens[0])) return null;
  const type = SOUND.get(wordsKey(tokens)) ?? SOUND.get(wordsKey(tokens.map(stem)));
  return type ? { type } : null;
}

const ROW_WORDS = {
  A: ['a', 'ay', 'eh', 'hey', 'hay', 'ei', '8', 'eight'],
  B: ['b', 'be', 'bee', 'bea'],
  C: ['c', 'see', 'sea', 'si', 'cee'],
  D: ['d', 'dee', 'de'],
  E: ['e', 'ee'],
  F: ['f', 'eff', 'ef'],
  G: ['g', 'gee', 'jee', 'ji'],
  H: ['h', 'aitch', 'haitch', 'age', 'each'],
};
const COL_WORDS = {
  1: ['one', 'won'], 2: ['two', 'to', 'too'], 3: ['three', 'tree'], 4: ['four', 'for', 'fore'], 5: ['five'], 6: ['six'],
  7: ['seven'], 8: ['eight', 'ate'], 9: ['nine'], 10: ['ten'], 11: ['eleven'], 12: ['twelve'],
};

const ROW = new Map(Object.entries(ROW_WORDS).flatMap(([row, words]) => words.map((w) => [w, row])));
const COL = new Map(Object.entries(COL_WORDS).flatMap(([col, words]) => words.map((w) => [w, Number(col)])));

function normalize(text) {
  if (text === null || text === undefined) return '';
  return String(text).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function column(token) {
  if (/^\d{1,2}$/.test(token)) {
    const n = Number(token);
    return n >= 1 && n <= 12 ? n : null;
  }
  return COL.get(token) ?? null;
}

function wellFrom(tokens) {
  if (tokens.length === 1) {
    const m = /^([a-h])(\d{1,2})$/.exec(tokens[0]);
    const col = m ? column(m[2]) : null;
    return col ? `${m[1].toUpperCase()}${col}` : null;
  }
  if (tokens.length === 2) {
    const row = ROW.get(tokens[0]);
    const col = column(tokens[1]);
    return row && col ? `${row}${col}` : null;
  }
  return null;
}

function confirmWithWell(tokens) {
  const last = tokens[tokens.length - 1];
  if (tokens.length < 2 || !(DONE_WORDS.has(last) || soundKey(last) === DONE_SOUND)) return null;
  let body = tokens.slice(0, -1);
  if (body[0] === 'well') body = body.slice(1);
  if (body[body.length - 1] === 'is') body = body.slice(0, -1);
  const well = wellFrom(body);
  return well ? { type: 'confirm', well } : null;
}

export function parseUtterance(text) {
  const words = normalize(text).split(' ').filter(Boolean);
  let end = words.length;
  while (end > 0 && TAIL_WORDS.has(words[end - 1])) end -= 1;
  const tokens = words.slice(0, end);
  if (!tokens.length) return null;
  const norm = tokens.join(' ');
  if (CHECK.has(norm)) return { type: 'check' };
  if (BENCH.has(norm)) return { type: 'benchScan' };
  if (CONFIRM_BARE.has(norm)) return { type: 'confirm', well: null };
  if (SET_ASIDE.has(norm)) return { type: 'setAside' };
  if (FINISH.has(norm)) return { type: 'finish' };
  if (START.has(norm)) return { type: 'start' };
  if (REPEAT.has(norm)) return { type: 'repeat' };
  if (HELP.has(norm)) return { type: 'help' };
  return bySound(tokens) ?? confirmWithWell(tokens);
}

const WELL_BOOSTS = [...Array.from({ length: 12 }, (_, i) => `A${i + 1}`), 'H11', 'H12'];

export const BOOST_PHRASES = Object.freeze([
  'check', 'done', 'set aside', 'finish run', 'start run', 'repeat', 'help', 'bench scan', 'scan bench',
  ...WELL_BOOSTS,
  ...['A1', 'A2', 'A3', 'A4'].map((w) => `${w} done`),
]);

export const VOICE_CONTEXT = Object.freeze([{ role: 'user', text: `Short lab voice commands, one at a time: ${BOOST_PHRASES.join(', ')}.` }]);
