// test/glasses-controller.test.js
// The glasses app loop against fake capabilities: camera, AI label read, speaker, voice and link.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createController, STEP_BUDGET_MS, BENCH_SCAN_MS } from '../core/controller.js';

function fakeTimers() {
  let now = 0;
  let id = 0;
  const queue = new Map();
  return {
    setTimeout(fn, ms) {
      id += 1;
      queue.set(id, { fn, at: now + ms });
      return id;
    },
    clearTimeout(handle) {
      if (handle === null || handle === undefined) throw new TypeError("Error converting from js 'null' into type 'i32'");
      queue.delete(handle);
    },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const due = [...queue.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        queue.delete(due[0]);
        now = due[1].at;
        due[1].fn();
      }
      now = end;
    },
  };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const tick = () => new Promise((r) => setImmediate(r));

function setup({ reads = [], vision = 'mock', listening = true, settings: over = {}, cameraRead = null, nodActive = null, clock = () => 1_000_000, fallback = null } = {}) {
  const timers = fakeTimers();
  const calls = { sounds: [], says: [], published: 0, visionCalls: [], warm: 0, visionWarm: 0 };
  const pendingVision = [];
  const values = { nod: 'on', sound: 'on', speech: 'on', heard: 'on', ...over };
  const caps = {
    camera: {
      read: async () => {
        if (cameraRead) return cameraRead();
        const next = reads.shift();
        if (next instanceof Error) throw next;
        return next ?? { codes: [], source: 'frame' };
      },
      status: () => ({ mode: 'real', ok: true }),
      resetMock: () => {},
      warm: () => (calls.warm += 1),
    },
    vision: {
      enabled: () => vision !== 'off',
      status: () => ({ mode: vision, ok: true }),
      warm: () => (calls.visionWarm += 1),
      readHandwriting: (job) => {
        calls.visionCalls.push(job);
        const d = deferred();
        pendingVision.push(d);
        return d.promise;
      },
      ...(fallback ? { fallbackFor: fallback } : {}),
    },
    speaker: { sound: (n) => calls.sounds.push(n), say: (t, urgent) => calls.says.push([t, urgent]) },
    voice: { isListening: () => listening, status: () => ({ mode: 'real', ok: listening }) },
    ...(nodActive === null ? {} : { nod: { active: () => nodActive } }),
    link: { publish: () => (calls.published += 1), status: () => ({ mode: 'off', ok: false }) },
  };
  const settings = { get: (k) => values[k], set: (k, v) => (values[k] = v) };
  const snaps = [];
  const c = createController({ caps, settings, timers, clock, onChange: (s) => snaps.push(s) });
  return { c, calls, timers, pendingVision, snaps, values };
}

test('tap walks the run: start, check, confirm', async () => {
  const { c, calls } = setup({ reads: [{ codes: ['S-101|T1'], source: 'frame' }], vision: 'off' });
  assert.equal(c.tap().code, 'run-locked');
  assert.equal((await c.tap()).code, 'target');
  assert.equal(c.tap().code, 'confirmed');
  assert.equal(c.state.wells[0].via, 'tap');
  assert.deepEqual(calls.sounds, ['tick', 'scan', 'tick', 'chime']);
  assert.equal(calls.says[0][0], 'Practical 12 is set. Two reagents today, wells A1 and A2.');
});

test('a tap finishes the run only once every well is loaded', async () => {
  const codes = ['S-101|T1', 'S-102|T2'];
  const { c } = setup({ reads: codes.map((code) => ({ codes: [code], source: 'frame' })), vision: 'off' });
  c.tap();
  for (let i = 0; i < 1; i += 1) {
    assert.equal((await c.tap()).code, 'target');
    assert.equal(c.tap().code, 'confirmed');
  }
  assert.equal((await c.tap()).code, 'target');
  assert.equal(c.tap().code, 'confirmed');
  const o = await c.tap();
  assert.equal(o.code, 'verified');
  assert.equal(c.state.verified.by, 'JS');
  assert.equal(c.tap(), null);
});

test('voice commands map to rule actions; chatter is ignored', async () => {
  const { c, snaps } = setup({ reads: [{ codes: ['S-102|T2'], source: 'photo' }], vision: 'off' });
  assert.equal(c.hear('start run').code, 'run-locked');
  const shown = snaps.length;
  assert.equal(c.hear('so as you can see'), null);
  assert.equal(snaps.length, shown);
  assert.deepEqual(snaps.at(-1).heard, { text: 'start run', source: 'voice' });
  assert.equal((await c.hear('check')).code, 'target');
  assert.equal(c.hear('A1 done').code, 'wrong-well');
  assert.equal(c.hear('A2 done').code, 'confirmed');
});

test('a missed phrase never reaches the screen, even with the next update', async () => {
  const { c, snaps } = setup({ reads: [{ codes: ['S-102|T2'], source: 'photo' }], vision: 'off' });
  c.hear('start run');
  assert.equal(c.hear('so as you can see'), null);
  assert.equal((await c.tap()).code, 'target');
  assert.ok(snaps.every((s) => s.heard === null || s.heard.text === 'start run'), JSON.stringify(snaps.map((s) => s.heard)));
});

test('a matching AI label read lets the well be confirmed', async () => {
  const { c, pendingVision, calls } = setup({ reads: [{ codes: ['S-101|T1'], source: 'frame', photo: 'PHOTO' }] });
  c.tap();
  await c.tap();
  assert.equal(c.state.target.labelCheck, 'pending');
  assert.deepEqual(calls.visionCalls, [{ sampleId: 'S-101', tag: 'T1', photo: 'PHOTO' }]);
  assert.equal(c.tap().code, 'label-pending');
  pendingVision[0].resolve('S-101');
  await tick();
  assert.equal(c.state.target.labelCheck, 'match');
  assert.equal(c.nod().code, 'confirmed');
});

test('a conflicting AI label read stops the tube', async () => {
  const { c, pendingVision, calls } = setup({ reads: [{ codes: ['S-102|T4'], source: 'frame' }] });
  c.tap();
  await c.tap();
  pendingVision[0].resolve('S-108');
  await tick();
  assert.equal(c.state.stop.reason, 'label-conflict');
  assert.ok(calls.sounds.includes('buzz'));
  assert.deepEqual(calls.says.at(-1), ["Stop. The handwriting doesn't match the label. Put it to one side.", true]);
});

test('the label check times out and the confirm goes through', async () => {
  const { c, timers } = setup({ reads: [{ codes: ['S-101|T1'], source: 'frame' }] });
  c.tap();
  await c.tap();
  timers.advance(STEP_BUDGET_MS + 1);
  assert.equal(c.state.target.labelCheck, 'skipped');
  assert.equal(c.tap().code, 'confirmed');
});

test('an AI error is never a stop: the label is recorded as not checked and the timeout adds nothing later', async () => {
  const { c, timers, pendingVision } = setup({ reads: [{ codes: ['S-102|T4'], source: 'frame' }] });
  c.tap();
  await c.tap();
  pendingVision[0].reject(new Error('vision down'));
  await tick();
  assert.equal(c.state.stop, null);
  assert.equal(c.state.target.labelCheck, 'skipped');
  assert.deepEqual([c.state.log.at(-1).code, c.state.log.at(-1).why], ['label-skipped', 'error']);
  const logged = c.state.log.length;
  timers.advance(STEP_BUDGET_MS + 1);
  assert.equal(c.state.log.length, logged);
  assert.equal(c.tap().code, 'confirmed');
});

test('with no answer in the wait, the AI fallback answer is used and can stop the tube; the late answer is dropped', async () => {
  const asked = [];
  const { c, timers, pendingVision, snaps } = setup({ reads: [{ codes: ['S-101|T1'], source: 'frame' }], vision: 'auto', fallback: (tag) => (asked.push(tag), 'S-108') });
  c.tap();
  await c.tap();
  timers.advance(STEP_BUDGET_MS - 1);
  assert.equal(c.state.target.labelCheck, 'pending');
  assert.deepEqual(asked, []);
  timers.advance(2);
  assert.deepEqual(asked, ['T1']);
  assert.equal(c.state.stop.reason, 'label-conflict');
  assert.equal(snaps.at(-1).effect.source, 'ai-mock');
  const logged = c.state.log.length;
  pendingVision[0].resolve('S-101');
  await tick();
  assert.equal(c.state.log.length, logged);
  assert.equal(c.state.stop.reason, 'label-conflict');
});

test('a fallback answer that matches the barcode lets the drops go ahead as a label match', async () => {
  const { c, timers } = setup({ reads: [{ codes: ['S-101|T1'], source: 'frame' }], vision: 'auto', fallback: () => 'S-101' });
  c.tap();
  await c.tap();
  timers.advance(STEP_BUDGET_MS + 1);
  assert.equal(c.state.stop, null);
  assert.equal(c.state.target.labelCheck, 'match');
  assert.equal(c.tap().code, 'confirmed');
});

test('when the AI has no fallback answer, a timeout leaves the label not checked', async () => {
  const { c, timers } = setup({ reads: [{ codes: ['S-101|T1'], source: 'frame' }], vision: 'auto', fallback: () => undefined });
  c.tap();
  await c.tap();
  timers.advance(STEP_BUDGET_MS + 1);
  assert.equal(c.state.target.labelCheck, 'skipped');
  assert.equal(c.state.log.at(-1).code, 'label-skipped');
});

test('an AI answer before the wait ends is used and the fallback is never asked', async () => {
  const asked = [];
  const { c, timers, pendingVision, snaps } = setup({ reads: [{ codes: ['S-101|T1'], source: 'frame' }], vision: 'auto', fallback: (tag) => (asked.push(tag), 'S-108') });
  c.tap();
  await c.tap();
  pendingVision[0].resolve('S-101');
  await tick();
  assert.equal(c.state.target.labelCheck, 'match');
  assert.equal(snaps.at(-1).effect.source, 'ai');
  timers.advance(STEP_BUDGET_MS + 1);
  assert.deepEqual(asked, []);
  assert.equal(c.state.stop, null);
});

test('a fallback with no scripted handwriting for the tube reads as unreadable, as after an AI error', async () => {
  const { c, timers } = setup({ reads: [{ codes: ['S-101|T1'], source: 'frame' }], vision: 'auto', fallback: () => null });
  c.tap();
  await c.tap();
  timers.advance(STEP_BUDGET_MS + 1);
  assert.equal(c.state.target.labelCheck, 'unsure');
  assert.equal(c.state.log.at(-1).code, 'label-unsure');
});

test('a late AI result after the timeout is dropped', async () => {
  const { c, timers, pendingVision } = setup({ reads: [{ codes: ['S-102|T4'], source: 'frame' }] });
  c.tap();
  await c.tap();
  timers.advance(STEP_BUDGET_MS + 1);
  pendingVision[0].resolve('S-108');
  await tick();
  assert.equal(c.state.stop, null);
  assert.equal(c.state.log.at(-1).code, 'label-skipped');
});

test('checking a new tube abandons the old label check and its timer', async () => {
  const { c, timers, pendingVision } = setup({ reads: [{ codes: ['S-101|T1'], source: 'frame' }, { codes: ['S-102|T2'], source: 'frame' }] });
  c.tap();
  await c.tap();
  await c.hear('check');
  pendingVision[0].resolve('S-999');
  await tick();
  assert.equal(c.state.target.sampleId, 'S-102');
  assert.equal(c.state.target.labelCheck, 'pending');
  timers.advance(STEP_BUDGET_MS - 100);
  assert.equal(c.state.target.labelCheck, 'pending');
  assert.ok(!c.state.log.some((e) => e.code === 'label-stale' || e.code === 'label-skipped'));
});

test('a second check while the camera is busy is ignored', async () => {
  const d = deferred();
  let calls = 0;
  const { c } = setup({ vision: 'off', cameraRead: () => ((calls += 1), d.promise) });
  c.tap();
  const first = c.check('voice');
  assert.equal(c.snapshot().busy, 'scan');
  assert.equal(await c.check('voice'), null);
  assert.equal(calls, 1);
  d.resolve({ codes: ['S-101|T1'], source: 'photo' });
  assert.equal((await first).code, 'target');
  assert.equal(c.snapshot().busy, null);
});

test('a reset during a scan drops the scan result', async () => {
  const d = deferred();
  const { c } = setup({ vision: 'off', cameraRead: () => d.promise });
  c.tap();
  const pending = c.check('voice');
  c.reset();
  d.resolve({ codes: ['S-101|T1'], source: 'photo' });
  assert.equal(await pending, null);
  assert.equal(c.state.locked, false);
  assert.equal(c.state.target, null);
  assert.equal(c.snapshot().busy, null);
});

test('checks during a STOP or before the run start skip the camera', async () => {
  let reads = 0;
  const queue = [{ codes: ['S-207|T3'], source: 'frame' }];
  const { c } = setup({ vision: 'off', cameraRead: async () => ((reads += 1), queue.shift() ?? { codes: [], source: 'frame' }) });
  assert.equal((await c.check()).code, 'not-locked');
  c.tap();
  assert.equal((await c.check()).code, 'wrong-run');
  const before = c.state.seq;
  assert.equal((await c.check()).code, 'stop-active');
  assert.equal(c.state.seq, before + 1);
  assert.equal(reads, 1);
});

test('a nod never clears a STOP and is ignored without a checked tube', async () => {
  const { c } = setup({ vision: 'off', reads: [{ codes: ['S-207|T3'], source: 'frame' }] });
  c.tap();
  assert.equal(c.nod(), null);
  await c.tap();
  assert.equal(c.nod(), null);
  assert.equal(c.state.stop.reason, 'wrong-run');
  assert.equal(c.tap().code, 'set-aside');
});

test('nod can be switched off', async () => {
  const { c } = setup({ vision: 'off', reads: [{ codes: ['S-101|T1'], source: 'frame' }], settings: { nod: 'off' } });
  c.tap();
  await c.tap();
  assert.equal(c.nod(), null);
  assert.equal(c.state.target.well, 'A1');
});

test('sound and speech switches silence the speaker', async () => {
  const { c, calls } = setup({ vision: 'off', reads: [{ codes: ['S-207|T3'], source: 'frame' }], settings: { sound: 'off', speech: 'off' } });
  c.tap();
  await c.tap();
  assert.deepEqual(calls.sounds, []);
  assert.deepEqual(calls.says, []);
});

test('a camera error becomes a no-read, not a crash', async () => {
  const { c } = setup({ vision: 'off', reads: [new Error('camera busy')] });
  c.tap();
  assert.equal((await c.tap()).code, 'no-read');
});

test('operator commands drive the same paths', async () => {
  const { c } = setup({ vision: 'off' });
  c.command({ type: 'say', text: 'start run' });
  assert.equal((await c.command({ type: 'check', codes: ['S-102|T2'] })).code, 'target');
  assert.equal(c.command({ type: 'say', text: 'done' }).code, 'confirmed');
  assert.equal(c.state.wells[1].via, 'operator');
  c.command({ type: 'reset' });
  assert.equal(c.state.locked, false);
});

test('prompts follow the voice state', () => {
  const quiet = setup({ listening: false, settings: { nod: 'off' } });
  assert.match(quiet.c.snapshot().view.prompt, /TAP/);
  assert.deepEqual(quiet.c.snapshot().inputs, { voice: false, nod: false });
  const loud = setup({ listening: true });
  assert.match(loud.c.snapshot().view.prompt, /SAY/);
  assert.deepEqual(loud.c.snapshot().inputs, { voice: true, nod: true });
});

test('every change is published to the link', async () => {
  const { c, calls } = setup({ vision: 'off', reads: [{ codes: ['S-101|T1'], source: 'frame' }] });
  c.tap();
  await c.tap();
  assert.ok(calls.published >= 3);
});

test('a nod, tap or bare "done" during a re-check scan does not confirm the tube shown before', async () => {
  const d = deferred();
  let n = 0;
  const { c, snaps, calls } = setup({ vision: 'off', cameraRead: () => (n++ === 0 ? Promise.resolve({ codes: ['S-101|T1'], source: 'frame' }) : d.promise) });
  c.tap();
  await c.tap();
  assert.equal(c.state.target.well, 'A1');
  const checking = c.hear('check');
  assert.equal(c.nod(1), null);
  assert.equal(c.tap(), null);
  assert.equal(c.hear('done'), null);
  assert.equal(c.hear('a1 done'), null);
  assert.equal(snaps.at(-1).notice.text, 'READING LABEL · WAIT');
  assert.equal(calls.sounds.at(-1), 'low');
  d.resolve({ codes: ['S-207|T3'], source: 'frame' });
  await checking;
  assert.equal(c.state.stop.reason, 'wrong-run');
  assert.ok(!c.state.wells.some((w) => w.status === 'done'));
});

test('the last confirm says how to finish with the input the wearer has', async () => {
  const codes = ['S-101|T1', 'S-102|T2'];
  const quiet = setup({ reads: codes.map((code) => ({ codes: [code], source: 'frame' })), vision: 'off', listening: false });
  quiet.c.tap();
  for (let i = 0; i < 2; i += 1) {
    await quiet.c.tap();
    quiet.c.tap();
  }
  assert.equal(quiet.calls.says.at(-1)[0], "That's both wells. Tap to finish when you're ready.");
  const loud = setup({ reads: codes.map((code) => ({ codes: [code], source: 'frame' })), vision: 'off', listening: true });
  loud.c.tap();
  for (let i = 0; i < 2; i += 1) {
    await loud.c.tap();
    loud.c.tap();
  }
  assert.equal(loud.calls.says.at(-1)[0], "That's both wells. Say finish run when you're ready.");
});

test('without working head gestures the prompts do not offer a nod', async () => {
  const off = setup({ reads: [{ codes: ['S-101|T1'], source: 'frame' }], vision: 'off', listening: false, nodActive: false });
  off.c.tap();
  await off.c.tap();
  assert.equal(off.snaps.at(-1).view.prompt, 'TAP WHEN DONE');
  const on = setup({ reads: [{ codes: ['S-101|T1'], source: 'frame' }], vision: 'off', listening: false, nodActive: true });
  on.c.tap();
  await on.c.tap();
  assert.equal(on.snaps.at(-1).view.prompt, 'NOD OR TAP WHEN DONE');
});

test('the well is spoken only after the AI label check clears it', async () => {
  const { c, calls, pendingVision } = setup({ reads: [{ codes: ['S-101|T1'], source: 'frame' }, { codes: ['S-102|T4'], source: 'frame' }] });
  c.tap();
  await c.tap();
  assert.ok(!calls.says.some(([t]) => t === 'Silver nitrate. Three drops into A1.'));
  pendingVision[0].resolve('S-101');
  await tick();
  assert.equal(calls.says.at(-1)[0], 'Silver nitrate. Three drops into A1.');
  c.tap();
  await c.hear('check');
  pendingVision[1].resolve('S-108');
  await tick();
  assert.ok(!calls.says.some(([t]) => t === 'Barium chloride. Two drops into A2.'));
  assert.equal(calls.says.at(-1)[0], "Stop. The handwriting doesn't match the label. Put it to one side.");
});

test('the page can put a short notice on the lens', () => {
  const { c, snaps } = setup();
  c.notify('RUN IN PROGRESS · BACK AGAIN TO EXIT', 'warn');
  assert.deepEqual(snaps.at(-1).notice, { text: 'RUN IN PROGRESS · BACK AGAIN TO EXIT', tone: 'warn' });
});

test('each snapshot carries the voice and AI switches as set, not as the capability ended up', () => {
  const { c, snaps } = setup({ settings: { voice: 'mock', vision: 'off' } });
  c.emit();
  assert.deepEqual(snaps.at(-1).switches, { voice: 'mock', vision: 'off' });
});

test('a check has 8 s in all: the AI label check gets what the camera read left', async () => {
  assert.equal(STEP_BUDGET_MS, 8000);
  let now = 0;
  const d = deferred();
  const { c, timers } = setup({ clock: () => now, cameraRead: () => d.promise });
  c.tap();
  const checking = c.tap();
  now = 3000;
  d.resolve({ codes: ['S-101|T1'], source: 'frame' });
  await checking;
  assert.equal(c.state.target.labelCheck, 'pending');
  timers.advance(4999);
  assert.equal(c.state.target.labelCheck, 'pending');
  timers.advance(2);
  assert.equal(c.state.target.labelCheck, 'skipped');
  assert.equal(c.tap().code, 'confirmed');
});

test('a camera read that used the whole budget leaves the label not checked at once', async () => {
  let now = 0;
  const d = deferred();
  const { c, timers } = setup({ clock: () => now, cameraRead: () => d.promise });
  c.tap();
  const checking = c.tap();
  now = STEP_BUDGET_MS;
  d.resolve({ codes: ['S-101|T1'], source: 'frame' });
  await checking;
  timers.advance(0);
  assert.equal(c.state.target.labelCheck, 'skipped');
});

test('starting the run warms the camera and the AI up once', async () => {
  const { c, calls } = setup({ vision: 'off' });
  assert.deepEqual([calls.warm, calls.visionWarm], [0, 0]);
  c.hear('start run');
  assert.deepEqual([calls.warm, calls.visionWarm], [1, 1]);
  c.hear('start run');
  c.tap();
  assert.deepEqual([calls.warm, calls.visionWarm], [1, 1]);
});

const SCAN = { id: 'scan-test', photo: 'bench/test.jpg', tubes: [{ code: 'S-101|T1' }, { code: 'S-207|T3' }] };

const benchSetup = (extra = {}) => setup({ vision: 'off', ...extra });

test('"scan bench" plays a short scan, then records the prepared scan', async () => {
  const timers = fakeTimers();
  const snaps = [];
  const sounds = [];
  const c = createController({
    caps: {
      camera: { read: async () => ({ codes: [] }), status: () => ({ mode: 'mock', ok: true }), resetMock: () => {} },
      vision: { enabled: () => false, status: () => ({ mode: 'off', ok: false }) },
      speaker: { sound: (n) => sounds.push(n), say: () => {} },
      voice: { isListening: () => true, status: () => ({ mode: 'real', ok: true }) },
      link: { publish: () => {}, status: () => ({ mode: 'off', ok: false }) },
    },
    settings: { get: () => 'on', set: () => {} },
    timers,
    clock: () => 1_000_000,
    onChange: (s) => snaps.push(s),
    benchScan: SCAN,
  });
  const scanning = c.hear('bench scan');
  assert.equal(c.snapshot().busy, 'bench');
  assert.deepEqual(sounds, ['scan']);
  timers.advance(BENCH_SCAN_MS - 1);
  assert.equal(c.snapshot().busy, 'bench');
  timers.advance(1);
  const o = await scanning;
  assert.deepEqual([o.code, o.total, o.forRun, o.toCheck, o.scanId], ['bench-scanned', 2, 1, 1, 'scan-test']);
  assert.equal(c.snapshot().busy, null);
  assert.deepEqual(c.state.bench.tubes.map((t) => [t.sampleId, t.kind]), [['S-101', 'ok'], ['S-207', 'wrong-run']]);
  assert.equal(snaps.at(-1).effect.outcome.code, 'bench-scanned');
  assert.equal(BENCH_SCAN_MS, 1800);
});

test('the bench scan is refused at once with a tube in hand, and ignored while a tube is read', async () => {
  const { c } = benchSetup({ reads: [{ codes: ['S-102|T2'], source: 'frame' }] });
  c.hear('start run');
  await c.hear('check');
  const refused = await c.hear('scan bench');
  assert.deepEqual([refused.code, c.snapshot().busy, c.state.bench], ['tube-in-hand', null, null]);
  const d = deferred();
  const busy = benchSetup({ cameraRead: () => d.promise });
  busy.c.hear('start run');
  const reading = busy.c.check('voice');
  assert.equal(await busy.c.scanBench('voice'), null);
  d.resolve({ codes: ['S-101|T1'], source: 'frame' });
  await reading;
  assert.equal(busy.c.state.bench, null);
});

test('a check during the bench scan is ignored, and a reset during it drops the scan', async () => {
  const { c, timers } = benchSetup({ reads: [{ codes: ['S-101|T1'], source: 'frame' }] });
  c.hear('start run');
  const scanning = c.scanBench('voice');
  assert.equal(await c.check('voice'), null);
  c.reset();
  timers.advance(BENCH_SCAN_MS);
  assert.equal(await scanning, null);
  assert.equal(c.state.bench, null);
  assert.equal(c.snapshot().busy, null);
});

test('the stage can start the bench scan as an operator command', async () => {
  const { c, timers } = benchSetup();
  const scanning = c.command({ type: 'benchScan' });
  timers.advance(BENCH_SCAN_MS);
  const o = await scanning;
  assert.equal(o.code, 'bench-scanned');
  assert.equal(c.state.log.at(-1).code, 'bench-scanned');
});

test('the bench scan result clears a notice left on the lens', async () => {
  const { c, timers, snaps } = benchSetup();
  c.notify('RUN IN PROGRESS · BACK AGAIN TO EXIT', 'warn');
  const scanning = c.scanBench('voice');
  timers.advance(BENCH_SCAN_MS);
  await scanning;
  assert.equal(snaps.at(-1).notice, null);
});

test('a bench scan or check that a reset left behind does not end the next bench scan early', async () => {
  const { c, timers } = benchSetup();
  const outcomes = [];
  const first = c.scanBench('voice');
  timers.advance(1000);
  c.reset();
  const second = c.scanBench('voice').then((o) => outcomes.push(o?.code));
  timers.advance(BENCH_SCAN_MS - 1000);
  assert.equal(await first, null);
  assert.equal(c.snapshot().busy, 'bench', 'the stale timer leaves the new scan running');
  assert.equal(await c.scanBench('voice'), null, 'a third scan is still refused');
  timers.advance(1000);
  await second;
  assert.deepEqual(outcomes, ['bench-scanned']);

  const d = deferred();
  const reading = benchSetup({ cameraRead: () => d.promise });
  reading.c.hear('start run');
  const stale = reading.c.check('voice');
  reading.c.reset();
  reading.c.scanBench('voice');
  d.resolve({ codes: ['S-101|T1'], source: 'frame' });
  assert.equal(await stale, null);
  assert.equal(reading.c.snapshot().busy, 'bench');
});
