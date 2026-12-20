// test/follow-source.test.js
// Following the glasses: the loud-room and AI-offline switches show what the glasses report, and the
// autopilot switches both back on the glasses whatever the stage believed.

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createFollow } from '../stage/js/sources.js';
import { createAutopilot } from '../stage/js/autopilot.js';

let streams;
let posted;
class FakeEventSource {
  constructor(url) {
    this.url = url;
    streams.push(this);
  }
  close() {}
}
beforeEach(() => {
  streams = [];
  posted = [];
  globalThis.EventSource = FakeEventSource;
  globalThis.fetch = async (url, opts) => {
    posted.push(JSON.parse(opts.body).command);
    return { ok: true, status: 200 };
  };
});
afterEach(() => {
  delete globalThis.EventSource;
  delete globalThis.fetch;
});

const snapshot = (voice, vision, caps = {}) => ({ data: JSON.stringify({ snapshot: { state: {}, caps, switches: { voice, vision } } }) });

test('the switches follow what the glasses report, including after a stage reload', () => {
  const follow = createFollow({ log: () => {}, onSnapshot: () => {}, onLink: () => {} });
  follow.start();
  assert.deepEqual([follow.toggles.loudRoom(), follow.toggles.aiOffline()], [false, false]);
  streams[0].onmessage(snapshot('mock', 'off'));
  assert.deepEqual([follow.toggles.loudRoom(), follow.toggles.aiOffline()], [true, true]);
  streams[0].onmessage(snapshot('real', 'real'));
  assert.deepEqual([follow.toggles.loudRoom(), follow.toggles.aiOffline()], [false, false]);
  streams[0].onmessage(snapshot('auto', 'auto', { voice: { mode: 'mock', ok: false, detail: 'gave up: web ended' } }));
  assert.equal(follow.toggles.loudRoom(), false, 'voice that gave up on its own is not the loud-room switch');
});

test('the autopilot switches both back on the glasses when it starts and when it stops', async () => {
  const follow = createFollow({ log: () => {}, onSnapshot: () => {}, onLink: () => {} });
  follow.start();
  const pilot = createAutopilot({ beats: [{ id: 'c', kind: 'caption', caption: 'x', holdMs: 60_000 }], getSource: () => follow, onBeat: () => {}, onEnd: () => {}, sleep: () => new Promise(() => {}) });
  pilot.start();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(posted, [
    { type: 'setting', key: 'voice', value: 'auto' },
    { type: 'setting', key: 'vision', value: 'auto' },
    { type: 'reset' },
  ]);
  posted.length = 0;
  pilot.stop();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(posted, [
    { type: 'setting', key: 'voice', value: 'auto' },
    { type: 'setting', key: 'vision', value: 'auto' },
  ]);
});
