// core/test/demo-script.test.js
// The demo script itself: every spoken line parses, seeded times run forward, the mock camera hands out
// the scripted containers, and the whole show fits the 3-5 minute slot. The played-through run is in
// test/run-of-show.test.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_BEATS, MOCK_TUBE_ORDER, RUN_OF_SHOW_MS, beatAction, seedTime } from '../script.js';
import { parseUtterance } from '../intent.js';
import { findTube } from '../scenario.js';

test('every spoken line in the script parses to a command', () => {
  for (const beat of DEMO_BEATS.filter((b) => b.say)) assert.ok(parseUtterance(beat.say), `${beat.id} "${beat.say}"`);
});

test('seeded times run forward', () => {
  const timed = DEMO_BEATS.filter((b) => b.seedAt);
  const times = timed.map((b) => seedTime(b.seedAt));
  for (let i = 1; i < times.length; i += 1) assert.ok(times[i] > times[i - 1], timed[i].id);
});

test('every beat that acts on the glasses has a seeded time, and stage-only beats have none', () => {
  for (const b of DEMO_BEATS) {
    const onGlasses = Boolean(b.say || b.nod || b.tap);
    assert.equal(Boolean(b.seedAt), onGlasses, b.id);
  }
});

test('the mock camera hands out the scripted containers in order', () => {
  assert.deepEqual(MOCK_TUBE_ORDER, ['T1', 'T3', 'T4', 'T1', 'T2']);
  for (const tag of MOCK_TUBE_ORDER) assert.ok(findTube(tag), tag);
});

test('the show fits the 3-5 minute slot with room for slow reads', () => {
  assert.ok(RUN_OF_SHOW_MS >= 210_000, `${RUN_OF_SHOW_MS} ms`);
  assert.ok(RUN_OF_SHOW_MS <= 270_000, `${RUN_OF_SHOW_MS} ms`);
});

test('the presenter card names an action for every beat', () => {
  const actions = DEMO_BEATS.map(beatAction);
  for (const [i, a] of actions.entries()) assert.doesNotMatch(a, /\?|undefined/, DEMO_BEATS[i].id);
  assert.equal(beatAction(DEMO_BEATS.find((b) => b.id === 'L2')), 'tap the glasses, pick up container 1');
  assert.equal(beatAction(DEMO_BEATS.find((b) => b.id === 'O1')), 'AI offline (X)');
  assert.equal(beatAction(DEMO_BEATS.find((b) => b.id === 'O3')), 'nod');
  assert.equal(beatAction(DEMO_BEATS.find((b) => b.id === 'N3')), 'say "done"');
});
