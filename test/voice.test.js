// test/voice.test.js
// The voice capability's give-up rule: after both engines fail, a button press does not retry it for a while.

import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createVoice, GIVE_UP_COOLDOWN_MS } from '../glasses/lib/caps/voice.js';

let starts = 0;
class BrokenRecognition {
  start() {
    starts += 1;
    throw new Error('network');
  }
}

afterEach(() => {
  delete globalThis.SpeechRecognition;
  starts = 0;
});

function setup() {
  globalThis.SpeechRecognition = BrokenRecognition;
  let now = 1_000_000;
  const mode = { voice: 'auto' };
  const statuses = [];
  const voice = createVoice({
    settings: { get: (k) => mode[k] },
    log: () => {},
    onUtterance: () => {},
    onChange: (st) => statuses.push(st),
    now: () => now,
  });
  return { voice, statuses, mode, advance: (ms) => (now += ms) };
}

test('after giving up, presses inside the cooldown do not restart the engines', () => {
  const { voice, statuses, advance } = setup();
  voice.ensure();
  assert.equal(starts, 1);
  assert.equal(statuses.at(-1).ok, false);
  assert.equal(statuses.at(-1).mode, 'mock');
  advance(GIVE_UP_COOLDOWN_MS - 1);
  voice.ensure();
  assert.equal(starts, 1);
  advance(1);
  voice.ensure();
  assert.equal(starts, 2);
});

test('a settings restart ignores the cooldown and clears it for the next press', () => {
  const { voice, mode } = setup();
  voice.ensure();
  voice.restart();
  assert.equal(starts, 2);
  mode.voice = 'mock';
  voice.restart();
  assert.equal(starts, 2);
  mode.voice = 'auto';
  voice.ensure();
  assert.equal(starts, 3);
});

test('a give-up from the start at page load does not block the first press', () => {
  const { voice } = setup();
  voice.ensure({ gesture: false });
  assert.equal(starts, 1);
  voice.ensure();
  assert.equal(starts, 2);
  voice.ensure();
  assert.equal(starts, 2);
});
