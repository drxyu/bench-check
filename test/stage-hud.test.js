// test/stage-hud.test.js
// The capture view's Space stepper and the readouts around the lens, driven through the real simulation.

import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { PLAYBOOK } from '../stage/core/script.js';
import { createSim } from '../stage/js/sources.js';
import { working } from '../stage/js/autopilot.js';
import { createStepper, sendStep, stepText } from '../stage/js/stepper.js';
import { hudModel, runTime, frameAge } from '../stage/js/hud.js';

beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 }));
afterEach(() => mock.timers.reset());

const flush = () => new Promise((r) => setImmediate(r));

async function settle(ms) {
  for (let t = 0; t < ms; t += 100) {
    mock.timers.tick(100);
    await flush();
  }
}

const CTX = { now: 0, wall: 0, mode: 'SIMULATION', link: 'sim', frames: 0, lastFrameAt: null };

/** Steps the demo run with Space; `hurry` presses again 300 ms after each check, during its label read. */
async function steppedRun({ hurry = false } = {}) {
  const spoken = [];
  const after = [];
  const reading = [];
  const logs = [];
  let last = null;
  let seq = null;
  let stepper = null;
  const sim = createSim({
    log: () => {},
    clock: () => Date.now(),
    onSnapshot: (snap) => {
      last = snap;
      if (snap.state.target?.labelCheck === 'pending') reading.push(snap);
      if (snap.effect && snap.effect.seq !== seq) {
        seq = snap.effect.seq;
        if (snap.effect.presentation.speak) spoken.push(snap.effect.presentation.speak);
      }
      stepper?.onSnapshot(snap);
    },
  });
  stepper = createStepper({ steps: PLAYBOOK, perform: (step) => sendStep(sim, step), isBusy: working, log: (_, text) => logs.push(text) });
  sim.start();
  for (let i = 0; i < PLAYBOOK.length; i += 1) {
    stepper.press(last);
    await settle(300);
    if (hurry && PLAYBOOK[i].tube) continue;
    for (let w = 0; stepper.waiting && w < 100; w += 1) await settle(100);
    await settle(3000);
    after.push(last);
  }
  return { spoken, after, reading, logs, stepper, last: () => last };
}

const model = (snap, ctx = {}) => hudModel(snap, { ...CTX, now: Date.now(), ...ctx });
const statuses = (m) => m.bench.map((t) => t.status);
const figures = (m) => Object.fromEntries(m.figures.map((f) => [f.key, f.value]));

test('stepText names what the wearer does for each kind of step', () => {
  assert.equal(stepText({ say: 'bench scan' }), 'say "bench scan"');
  assert.equal(stepText({ tube: 'T3' }), 'pick up 3, say "check"');
  assert.equal(stepText({ gesture: 'nod' }), 'nod');
  assert.equal(stepText({ qr: true }), 'record QR card');
});

test('each press performs the next step once, in order, and nothing after the last', () => {
  const done = [];
  const s = createStepper({ steps: [{ say: 'a' }, { say: 'b' }, { say: 'c' }], perform: (st) => done.push(st.say), isBusy: () => false });
  for (let i = 0; i < 5; i += 1) s.press(null);
  assert.deepEqual(done, ['a', 'b', 'c']);
  assert.equal(s.finished, true);
});

test('a press during a read waits, runs once when the read ends, and a second press is not queued too', () => {
  const done = [];
  const s = createStepper({ steps: [{ say: 'a' }, { say: 'b' }], perform: (st) => done.push(st.say), isBusy: (snap) => snap.busy });
  s.press({ busy: true });
  s.press({ busy: true });
  assert.deepEqual(done, []);
  assert.equal(s.waiting, true);
  s.onSnapshot({ busy: true });
  assert.deepEqual(done, []);
  s.onSnapshot({ busy: false });
  assert.deepEqual(done, ['a']);
  s.onSnapshot({ busy: false });
  assert.deepEqual(done, ['a']);
  assert.equal(s.waiting, false);
});

test('reset goes back to step 1 and drops a waiting press', () => {
  const done = [];
  const s = createStepper({ steps: [{ say: 'a' }, { say: 'b' }], perform: (st) => done.push(st.say), isBusy: (snap) => snap.busy });
  s.press({ busy: false });
  s.press({ busy: true });
  s.reset();
  s.onSnapshot({ busy: false });
  assert.deepEqual(done, ['a']);
  assert.equal(s.position, 0);
  s.press({ busy: false });
  assert.deepEqual(done, ['a', 'a']);
});

test('a check step reads the container it names, whatever the scripted camera order', async () => {
  let last = null;
  const sim = createSim({ log: () => {}, clock: () => Date.now(), onSnapshot: (snap) => (last = snap) });
  sim.start();
  sendStep(sim, { say: 'start run' });
  await settle(3000);
  sendStep(sim, { tube: 'T4' });
  await settle(5000);
  assert.equal(last.state.stop?.tag, 'T4');
});

test('stepping the demo run on the simulation speaks the nine recorded lines and verifies, with presses made during reads', async () => {
  const run = await steppedRun({ hurry: true });
  assert.equal(run.stepper.finished, true);
  assert.ok(run.logs.some((l) => /waits for the read/.test(l)), 'no press landed during a read');
  assert.deepEqual(run.spoken, [
    "I see four containers. One's ready for Practical 12, three need a closer look.",
    'Practical 12 is set. Two reagents today, wells A1 and A2.',
    'Silver nitrate. Three drops into A1.',
    "Stop. That one's for Practical 13. Put it to one side.",
    "Stop. The handwriting doesn't match the label. Put it to one side.",
    "Stop. You've already used this one, in A1.",
    'Barium chloride. Two drops into A2.',
    "That's both wells. Say finish run when you're ready.",
    'Practical 12 is verified. Nice work.',
  ]);
  assert.ok(run.last().state.verified);
  assert.equal(run.last().state.wells.find((w) => w.well === 'A1').via, 'voice');
});

test('the readouts follow the run: bench, figures, assessment, steps and log', async () => {
  const { after, reading } = await steppedRun();

  const scanned = model(after[0]);
  assert.deepEqual(statuses(scanned), ['FOR A1', '2 COPIES', 'PRAC 13', '2 COPIES']);
  assert.deepEqual(scanned.assessment.lines.slice(0, 2), ['STANDBY', 'BENCH · 4 CONTAINERS · 3 TO CHECK']);
  assert.deepEqual(scanned.steps.map((s) => s.state), ['done', 'done', 'next', 'todo']);
  assert.equal(figures(scanned).time, '--:--');

  const read = model(reading[0]);
  assert.equal(read.bench[0].status, 'READING LABEL');
  assert.equal(read.bench[0].live, true);
  assert.deepEqual([read.assessment.tone, read.assessment.lines[1]], ['warn', 'AI READING THE HANDWRITING']);

  const held = model(after[2]);
  assert.deepEqual([held.bench[0].status, held.bench[0].tone], ['IN HAND · A1', 'hi']);
  assert.deepEqual(held.assessment.lines.slice(0, 2), ['TARGET · S-101 · SILVER NITRATE', '3 DROPS INTO WELL A1']);
  assert.equal(held.steps[2].note, '0 OF 2 WELLS');

  const confirmed = figures(model(after[3]));
  assert.deepEqual([confirmed.wells, confirmed.drops, confirmed.checks, confirmed.match], ['1 / 2', '3 / 5', '1', '1']);

  const wrong = model(after[4]);
  assert.deepEqual([wrong.bench[2].status, wrong.bench[2].tone], ['STOP · WRONG PRACTICAL', 'bad']);
  assert.deepEqual([wrong.assessment.tone, wrong.assessment.lines[0]], ['bad', 'STOP · WRONG PRACTICAL: S-207']);
  assert.equal(wrong.bench[0].status, 'A1 DONE');

  const conflict = model(after[6]);
  assert.equal(conflict.bench[3].status, 'STOP · LABEL CONFLICT');
  assert.equal(conflict.bench[2].status, 'SET ASIDE');

  const end = after[after.length - 1];
  const done = model(end);
  assert.deepEqual(statuses(done), ['A1 DONE · SET ASIDE', 'A2 DONE', 'SET ASIDE', 'SET ASIDE']);
  const secs = Math.floor((end.state.verified.at - end.state.lockedAt) / 1000);
  assert.deepEqual(figures(done), {
    wells: '2 / 2',
    drops: '5 / 5',
    checks: '5',
    stops: '3',
    aside: '3',
    match: '2',
    conflict: '1',
    unchecked: '0',
    time: `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`,
  });
  assert.ok(secs > 0);
  assert.equal(model(end, { now: Date.now() + 600_000 }).figures.at(-1).value, figures(done).time, 'run time keeps counting after the sign-off');
  assert.deepEqual(done.assessment.lines, ['PRACTICAL VERIFIED', '2 OF 2 WELLS · 3 STOPPED · SET ASIDE', 'SENT TO THE TA']);
  assert.deepEqual(done.steps.map((s) => s.state), ['done', 'done', 'done', 'next']);
  assert.deepEqual(done.log.map((e) => e.n), Array.from({ length: 16 }, (_, i) => i + 1));
  assert.equal(done.log[0].text, 'Bench scan: 4 containers, 1 for Practical 12, 3 to check');
  assert.equal(done.log.at(-1).text, 'Practical 12 verified by JS');
  assert.equal(done.log.filter((e) => e.tone === 'stop').length, 3);
  assert.match(done.log[0].time, /^\d\d:\d\d:\d\d\.\d$/);
  assert.deepEqual(done.run, ['PRACTICAL 12', 'ION TESTS ON AN UNKNOWN SOLUTION', 'PLATE P-0012', 'BENCH 3']);
  assert.equal(done.lensNote, 'PLATE P-0012 · 2 OF 2 WELLS');
});

test('the event log keeps the latest 30 lines, numbered from the start of the run', async () => {
  const { after } = await steppedRun();
  const end = after[after.length - 1];
  const log = Array.from({ length: 35 }, (_, i) => ({ ...end.state.log[i % end.state.log.length], at: 1_000_000 + i }));
  const m = model({ ...end, state: { ...end.state, log } });
  assert.equal(m.log.length, 30);
  assert.deepEqual([m.log[0].n, m.log.at(-1).n], [6, 35]);
});

test('inputs read each capability state, and a run that has not started shows no run time', () => {
  let snap = null;
  createSim({ log: () => {}, clock: () => Date.now(), onSnapshot: (s) => (snap ??= s) }).start();
  const off = { mode: 'off', ok: false };
  const waiting = { ...snap, inputs: { voice: false, nod: false }, caps: { voice: off, camera: off, vision: off, link: off }, heard: null };
  const value = (m, key) => m.inputs.find((r) => r.key === key);
  const w = model(waiting, { link: 'waiting' });
  assert.deepEqual(['voice', 'heard', 'nod', 'camera', 'vision', 'link', 'frames'].map((k) => value(w, k).text), ['OFF', '-', 'OFF', 'OFF', 'OFF', 'WAITING', 'NONE YET']);
  assert.deepEqual(['voice', 'camera', 'vision'].map((k) => value(w, k).tone), ['off', 'off', 'off']);

  const live = model(
    { ...snap, inputs: { voice: true, nod: true }, heard: { text: 'check', source: 'voice' }, caps: { voice: { mode: 'real', ok: true }, camera: { mode: 'mock', ok: false }, vision: { mode: 'real', ok: false }, link: off } },
    { link: 'live', frames: 12, lastFrameAt: 1000, wall: 3500 },
  );
  assert.deepEqual(['voice', 'heard', 'nod', 'camera', 'vision', 'link', 'frames'].map((k) => value(live, k).text), ['LISTENING', '"check"', 'ARMED', 'FALLBACK', 'OFFLINE', 'LIVE', '2.5 S AGO']);
  assert.equal(value(live, 'frames').label, 'FRAMES 12');
  assert.deepEqual(model({ ...snap, caps: { ...snap.caps, camera: { mode: 'idle', ok: true }, vision: { mode: 'real', ok: true } } }).inputs.filter((r) => ['camera', 'vision'].includes(r.key)).map((r) => r.text), ['READY', 'ONLINE']);
  assert.equal(model({ ...snap, inputs: { voice: false, nod: true }, caps: { ...snap.caps, voice: { mode: 'real', ok: false } } }).inputs[0].tone, 'warn');
  assert.equal(runTime(snap.state, 5_000_000), '--:--');
});

test('run time counts from the lock to now, or to the sign-off once verified', () => {
  assert.equal(runTime({ lockedAt: 1_000_000 }, 1_125_900), '02:05');
  assert.equal(runTime({ lockedAt: 1_000_000 }, 999_000), '00:00');
  assert.equal(runTime({ lockedAt: 1_000_000, verified: { at: 1_061_000 } }, 9_000_000), '01:01');
  assert.equal(frameAge(null, 5000), 'NONE YET');
});
