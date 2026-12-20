// test/voice-engine.test.js
// One recognizer at a time, results only from the current one, and retries that always end.

import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createVoice } from '../glasses/lib/caps/voice.js';

let made = [];
class FakeRecognition {
  constructor() {
    this.aborted = false;
    made.push(this);
  }
  start() {}
  abort() {
    this.aborted = true;
  }
}
const said = (text) => ({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal: true })] });

beforeEach(() => {
  made = [];
  globalThis.SpeechRecognition = FakeRecognition;
  mock.timers.enable({ apis: ['setTimeout'] });
});
afterEach(() => {
  mock.timers.reset();
  delete globalThis.SpeechRecognition;
});

function setup() {
  let now = 5_000_000;
  const mode = { voice: 'auto' };
  const heard = [];
  const statuses = [];
  const voice = createVoice({
    settings: { get: (k) => mode[k] },
    log: () => {},
    onUtterance: (text) => heard.push(text),
    onChange: (st) => statuses.push(st),
    now: () => now,
  });
  return { voice, heard, statuses, mode, advance: (ms) => (now += ms) };
}

test('a second press while the first recognizer is still starting does not open another', () => {
  const { voice } = setup();
  voice.ensure();
  voice.ensure();
  voice.ensure({ gesture: false });
  assert.equal(made.length, 1);
  made[0].onstart();
  voice.ensure();
  assert.equal(made.length, 1);
});

test('words from a replaced recognizer are dropped; the current one is heard', () => {
  const { voice, heard } = setup();
  voice.ensure();
  made[0].onstart();
  made[0].onresult(said('check'));
  voice.restart();
  assert.equal(made.length, 2);
  assert.equal(made[0].aborted, true);
  made[0].onresult(said('a1 done'));
  made[1].onstart();
  made[1].onresult(said('set aside'));
  assert.deepEqual(heard, ['check', 'set aside']);
});

test('a session that starts and drops at once still gives up after the bounded retries', () => {
  const { voice, statuses } = setup();
  voice.ensure();
  for (let i = 0; i < 20 && made.length === i + 1; i += 1) {
    made[i].onstart();
    made[i].onend();
    mock.timers.tick(10_000);
  }
  assert.equal(made.length, 5);
  assert.equal(statuses.at(-1).ok, false);
  assert.equal(statuses.at(-1).mode, 'mock');
});

test('sessions that stayed up a while restart without counting toward giving up', () => {
  const { voice, statuses, advance } = setup();
  voice.ensure();
  for (let i = 0; i < 10; i += 1) {
    made[i].onstart();
    advance(6000);
    made[i].onend();
    mock.timers.tick(700);
  }
  assert.equal(made.length, 11);
  made[10].onstart();
  assert.equal(statuses.at(-1).ok, true);
});

test('a session that heard something resets the retry count', () => {
  const { voice, heard } = setup();
  voice.ensure();
  for (let i = 0; i < 8; i += 1) {
    made[i].onstart();
    made[i].onresult(said('check'));
    made[i].onend();
    mock.timers.tick(700);
  }
  assert.equal(made.length, 9);
  assert.equal(heard.length, 8);
});

test('a recognizer that never starts is abandoned and retried', () => {
  const { voice } = setup();
  voice.ensure();
  mock.timers.tick(7999);
  assert.equal(made[0].aborted, false);
  mock.timers.tick(1);
  assert.equal(made[0].aborted, true);
  mock.timers.tick(600);
  assert.equal(made.length, 2);
});

test('stop silences the current recognizer', () => {
  const { voice, heard } = setup();
  voice.ensure();
  made[0].onstart();
  voice.stop();
  assert.equal(made[0].aborted, true);
  made[0].onresult(said('finish run'));
  assert.deepEqual(heard, []);
});

test('between a session ending and the next one starting, voice is not reported as listening', () => {
  const { voice, statuses } = setup();
  voice.ensure();
  made[0].onstart();
  assert.equal(voice.status().ok, true);
  made[0].onend();
  assert.equal(voice.status().ok, false);
  assert.equal(voice.isListening(), false);
  assert.equal(statuses.at(-1).ok, false);
  mock.timers.tick(700);
  made[1].onstart();
  assert.equal(voice.status().ok, true);
});

test('after a restart, voice is not reported as listening until the new recognizer starts', () => {
  const { voice } = setup();
  voice.ensure();
  made[0].onstart();
  voice.restart();
  assert.equal(made.length, 2);
  assert.equal(voice.status().ok, false);
  made[1].onstart();
  assert.equal(voice.status().ok, true);
});
