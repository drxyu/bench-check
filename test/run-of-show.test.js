// test/run-of-show.test.js
// The stage autopilot plays the whole demo script against the in-browser simulation (the glasses'
// own controller with scripted tubes) and the run ends exactly as the script says.

import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createSim } from '../stage/js/sources.js';
import { createAutopilot, SETTLE_MAX_MS } from '../stage/js/autopilot.js';
import { DEMO_BEATS, seedTime } from '../core/script.js';

const flush = () => new Promise((r) => setImmediate(r));

beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 }));
afterEach(() => mock.timers.reset());

async function runUntil(cond, limitMs) {
  for (let t = 0; t < limitMs && !cond(); t += 100) {
    mock.timers.tick(100);
    await flush();
  }
}

function playShow() {
  const outcomes = [];
  const logs = [];
  const snaps = [];
  let offset = 0;
  let seq = null;
  let ended = false;
  const sim = createSim({
    log: () => {},
    clock: () => Date.now() + offset,
    onSnapshot: (snap) => {
      snaps.push(snap);
      if (snap.effect && snap.effect.seq !== seq) {
        seq = snap.effect.seq;
        outcomes.push(snap.effect.outcome.code);
      }
    },
  });
  sim.start();
  const pilot = createAutopilot({
    beats: DEMO_BEATS,
    getSource: () => sim,
    getSnapshot: () => snaps.at(-1),
    log: (tag, text) => logs.push(text),
    onBeat: (beat) => {
      if (beat.seedAt) offset = seedTime(beat.seedAt) - Date.now();
    },
    onEnd: () => (ended = true),
  });
  return { sim, pilot, outcomes, logs, snaps, ended: () => ended };
}

test('the autopilot plays the show to a verified practical with three containers stopped', async () => {
  const show = playShow();
  show.pilot.start();
  await runUntil(show.ended, 400_000);
  assert.ok(show.ended(), 'show finished');
  assert.deepEqual(show.outcomes.filter((c) => c !== 'reset'), [
    'bench-scanned',
    'run-locked',
    'target', 'label-ok', 'confirmed',
    'no-target',
    'finish-refused',
    'wrong-run', 'set-aside',
    'target', 'label-conflict', 'set-aside',
    'duplicate', 'set-aside',
    'target', 'label-skipped', 'confirmed',
    'verified',
  ]);
  const { state } = show.snaps.at(-1);
  assert.ok(state.verified);
  assert.deepEqual(state.wells.map((w) => [w.well, w.status, w.via, w.labelCheck]), [
    ['A1', 'done', 'voice', 'match'],
    ['A2', 'done', 'nod', 'skipped'],
  ]);
  assert.deepEqual(state.setAside.map((x) => [x.sampleId, x.tag, x.reason]), [
    ['S-207', 'T3', 'wrong-run'],
    ['S-102', 'T4', 'label-conflict'],
    ['S-101', 'T1', 'duplicate'],
  ]);
  const hhmmss = (ms) => [new Date(ms).getHours(), new Date(ms).getMinutes(), new Date(ms).getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
  assert.equal(hhmmss(state.lockedAt), '10:40:30');
  assert.deepEqual([state.bench.tubes.length, state.bench.forRun, state.bench.toCheck, hhmmss(state.bench.at)], [4, 1, 3, '10:40:17']);
  assert.deepEqual(state.wells.map((w) => hhmmss(w.at)), ['10:41:12', '10:44:25']);
  assert.equal(hhmmss(state.verified.at), '10:45:00');
  assert.ok(!show.logs.some((l) => /waited|still busy/.test(l)), show.logs.filter((l) => /waited|still busy/.test(l)).join('; '));
  assert.equal(show.sim.toggles.loudRoom(), false);
  assert.equal(show.sim.toggles.aiOffline(), false);
});

test('in the loud-room beats the lens offers tap, not speech', async () => {
  const show = playShow();
  show.pilot.start();
  const voice = [];
  const seen = (id) => show.logs.some((l) => l.startsWith(`beat ${id}:`));
  for (const id of ['L2', 'L3', 'L4']) {
    await runUntil(() => seen(id), 400_000);
    mock.timers.tick(100);
    await flush();
    voice.push(show.snaps.at(-1).inputs.voice);
  }
  assert.deepEqual(voice, [false, false, true]);
  show.pilot.stop();
});

function fakeSource(busyUntil, how = 'scan') {
  const calls = [];
  let loud = true;
  let off = true;
  const working = () => Date.now() < busyUntil;
  return {
    calls,
    kind: 'fake',
    snap: () =>
      how !== 'label'
        ? { busy: working() ? how : null, state: { target: null } }
        : { busy: null, state: { target: { well: 'A1', labelCheck: working() ? 'pending' : 'match' } } },
    command: (cmd) => calls.push(cmd.type),
    wearerSays: (t) => calls.push(`say ${t}`),
    toggles: { loudRoom: () => loud, aiOffline: () => off },
    setLoudRoom: (on) => ((loud = on), calls.push(`loud ${on}`)),
    setAiOffline: (on) => ((off = on), calls.push(`ai ${on}`)),
  };
}

test('an action waits while the glasses read a tube or its label, but not forever', async () => {
  for (const [busyFor, expectAt, how] of [[3000, 3000, 'scan'], [2500, 2500, 'label'], [1800, 1800, 'bench'], [60_000, SETTLE_MAX_MS, 'scan']]) {
    const start = Date.now();
    const src = fakeSource(start + 900 + busyFor, how);
    let actedAt = null;
    const pilot = createAutopilot({
      beats: [{ id: 'b', say: 'check', holdMs: 100 }],
      getSource: () => src,
      getSnapshot: src.snap,
      onBeat: () => (actedAt = Date.now() - start - 900),
      onEnd: () => {},
    });
    pilot.start();
    await runUntil(() => actedAt !== null, 120_000);
    assert.ok(Math.abs(actedAt - expectAt) <= 100, `${busyFor}: acted at ${actedAt}`);
    pilot.stop();
  }
});

test('a stage-only beat does not wait for the glasses', async () => {
  const start = Date.now();
  const src = fakeSource(start + 60_000);
  let shownAt = null;
  const pilot = createAutopilot({
    beats: [{ id: 'c', kind: 'caption', caption: 'x', holdMs: 100 }],
    getSource: () => src,
    getSnapshot: src.snap,
    onBeat: () => (shownAt = Date.now() - start),
    onEnd: () => {},
  });
  pilot.start();
  await runUntil(() => shownAt !== null, 20_000);
  assert.equal(shownAt, 900);
  pilot.stop();
});

test('the autopilot clears both switches when it starts and when it is stopped', async () => {
  const src = fakeSource(0);
  const pilot = createAutopilot({
    beats: [{ id: 'z', toggle: 'loudRoom', on: true, holdMs: 5000 }, { id: 'x', toggle: 'aiOffline', on: true, holdMs: 5000 }],
    getSource: () => src,
    getSnapshot: src.snap,
    onBeat: () => {},
    onEnd: () => {},
  });
  pilot.start();
  assert.deepEqual(src.calls.slice(0, 3), ['loud false', 'ai false', 'reset']);
  await runUntil(() => src.toggles.aiOffline(), 20_000);
  assert.equal(src.toggles.loudRoom(), true);
  pilot.stop();
  assert.equal(src.toggles.loudRoom(), false);
  assert.equal(src.toggles.aiOffline(), false);
});
