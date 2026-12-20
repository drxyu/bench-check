// core/test/intent.test.js
// Input variants for speech: what the recognizer may return for each command, and chatter that must be ignored.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseUtterance, BOOST_PHRASES, VOICE_CONTEXT, SOUND_KEYS } from '../intent.js';
import { DEMO_BEATS } from '../script.js';

const cases = (list, expected) => {
  for (const text of list) {
    assert.deepEqual(parseUtterance(text), expected, JSON.stringify(text));
  }
};

test('check', () => {
  cases(
    ['check', 'Check.', 'CHECK!', ' check ', 'check tube', 'check this', 'check it', 'check the tube', 'check this tube', 'scan', 'scan tube', 'Czech', 'checks', 'check please'],
    { type: 'check' },
  );
});

test('confirm with a spoken well', () => {
  const expect = (text, well) => assert.deepEqual(parseUtterance(text), { type: 'confirm', well }, text);
  expect('A3 done', 'A3');
  expect('a three done', 'A3');
  expect('A 3 done', 'A3');
  expect('a3 don', 'A3');
  expect('8 3 done', 'A3');
  expect('A3 done.', 'A3');
  expect('A3, done', 'A3');
  expect('well A3 done', 'A3');
  expect('A3 is done', 'A3');
  expect('A3 loaded', 'A3');
  expect('hey three done', 'A3');
  expect('H12 done', 'H12');
  expect('h twelve done', 'H12');
  expect('aitch 12 done', 'H12');
  expect('B ten done', 'B10');
  expect('see four done', 'C4');
  expect('a for done', 'A4');
  expect('a too done', 'A2');
  expect('a 03 done', 'A3');
  expect('A1 done', 'A1');
  expect('a one done', 'A1');
  expect('a won done', 'A1');
});

test('confirm without a well', () => {
  cases(['done', 'Done.', 'loaded', 'confirm', 'confirmed'], { type: 'confirm', well: null });
});

test('not a confirm', () => {
  cases(
    ['A13 done', 'I3 done', 'A done', 'we are done here', 'done with A3', 'A3', 'not done', 'A3 not done', 'are we done', 'A 3 4 done', 'A zero done'],
    null,
  );
});

test('set aside', () => {
  cases(['set aside', 'Set aside.', 'set it aside', 'set a side', 'put it aside', 'aside', 'put aside', 'set this aside'], { type: 'setAside' });
});

test('finish', () => {
  cases(['finish run', 'finish', 'finish the run', 'finished run', 'finished', 'sign off', 'Finish run.', 'finnish run'], { type: 'finish' });
  cases(['finish later', 'finish run 13'], null);
});

test('start run', () => {
  cases(['start run', 'start', 'start run 12', 'start run twelve', 'open run 12', 'load run twelve', 'start the run'], { type: 'start' });
  cases(['start run 13', 'start later'], null);
});

test('repeat and help', () => {
  cases(['repeat', 'say again', 'which well', 'what well', 'say that again'], { type: 'repeat' });
  cases(['help', 'what can I say'], { type: 'help' });
});

test('chatter and empty input are ignored', () => {
  cases(['', '   ', null, undefined, 'so as you can see', 'let me check this out later', 'check check', 'it is done when it is done', 'the run is set', 'uh'], null);
});

test('boost phrases cover every command word', () => {
  for (const word of ['check', 'done', 'set aside', 'finish run', 'start run', 'A1', 'A4', 'H12']) {
    assert.ok(BOOST_PHRASES.includes(word), word);
  }
});

test('what the glasses heard on Dec 18: misses that now count, and the ones that stay ignored', () => {
  cases(['Chuck.', 'Jack.', 'checking.', 'check those.', 'Check at this.', 'check.', 'Check this.'], { type: 'check' });
  cases(['set aside.', 'Put aside.', 'put aside.'], { type: 'setAside' });
  cases(['Put a sign.', 'könnte sein.'], null);
});

test('a command said with other vowels or a close consonant', () => {
  cases(['chek', 'chick', 'cheque', 'shack', 'jock', 'chug', 'chuck this', 'checked', 'checks this'], { type: 'check' });
  cases(['sat aside', 'said aside', 'zet aside', 'put a side', 'but aside'], { type: 'setAside' });
  cases(['finish ran', 'vinish run', 'finished run'], { type: 'finish' });
  cases(['stard run', 'started run', 'start ran'], { type: 'start' });
  cases(['bench skin', 'pench scan', 'scan pench'], { type: 'benchScan' });
  cases(['ripeat', 'repeated'], { type: 'repeat' });
});

test('a short tail after a command', () => {
  cases(['check now', 'check those', 'check these', 'check that', 'check at this', 'check the tube please', 'chuck it'], { type: 'check' });
  cases(['set aside now', 'set aside please', 'sat aside please'], { type: 'setAside' });
  cases(['finish run now', 'finish the run please'], { type: 'finish' });
  cases(['start run please'], { type: 'start' });
  cases(['bench scan now'], { type: 'benchScan' });
});

test('a spoken well with done said another way', () => {
  const expect = (text, well) => assert.deepEqual(parseUtterance(text), { type: 'confirm', well }, text);
  expect('A1 dawn', 'A1');
  expect('A3 down', 'A3');
  expect('a two tone', 'A2');
});

test('bare done stays strict', () => {
  cases(['down', 'dawn', 'then', 'ton', 'tune'], null);
});

test('words before a command, other tails and single sounds stay ignored', () => {
  cases(
    ['let me check this tube', 'say start run', 'so set aside', 'now check', 'check it out', 'check check', 'chalk', 'a check', 'check please now and then', 'setter side', 'set', 'oh check', 'finish later', 'start later', 'chuck norris', 'check one two', 'this', 'the tube', 'please', 'h', 'oh'],
    null,
  );
});

test('the stage narration never reads as a command, apart from the one-word caption that is one', () => {
  for (const beat of DEMO_BEATS) {
    if (beat.caption && beat.caption !== 'Confirmed') assert.equal(parseUtterance(beat.caption), null, beat.caption);
  }
});

test('the recognizer hint lists the commands', () => {
  assert.equal(VOICE_CONTEXT.length, 1);
  assert.equal(VOICE_CONTEXT[0].role, 'user');
  for (const phrase of ['check', 'set aside', 'finish run', 'start run', 'A1 done']) assert.ok(VOICE_CONTEXT[0].text.includes(phrase), phrase);
});

test('commands matched by sound never share a sound', () => {
  assert.equal(new Set(SOUND_KEYS).size, SOUND_KEYS.length);
});
