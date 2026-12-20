// test/mock-tubes.test.js
// The scripted container order stays in step with what was actually read: the autopilot's forced tubes, the
// operator's number keys, the System panel's next tube and real camera reads all count, in order only.

import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createMockTubes, createCamera } from '../glasses/lib/caps/camera.js';
import { createSim } from '../stage/js/sources.js';
import { scriptStep, MOCK_TUBE_ORDER } from '../core/script.js';

const quiet = { log: () => {} };
const flush = () => new Promise((r) => setImmediate(r));

test('the script position moves only when the tube read is the one it expects next', () => {
  assert.equal(scriptStep(0, 'T1'), 1);
  assert.equal(scriptStep(0, 'T2'), 0);
  assert.equal(scriptStep(5, 'T1'), 6);
  assert.equal(scriptStep(2, 'T1'), 2);
  assert.equal(scriptStep(MOCK_TUBE_ORDER.length, 'T1'), MOCK_TUBE_ORDER.length + 1);
  assert.equal(scriptStep(0, 'T7'), 0);
});

async function readTags(source, n) {
  const out = [];
  for (let i = 0; i < n; i += 1) out.push((await source.read()).tube);
  return out;
}

test('after forced tubes the glasses hand out the next scripted tube, and out-of-order tubes do not skip ahead', async () => {
  const mock = createMockTubes(quiet);
  for (const tag of ['T1', 'T3']) {
    mock.setNext(tag);
    await mock.read();
  }
  mock.setNext('T2');
  await mock.read();
  mock.setNext('T1');
  await mock.read();
  assert.deepEqual(await readTags(mock, 2), ['T4', 'T1']);
});

test('the stage simulation keeps the same position after forced tubes', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const snaps = [];
    const sim = createSim({ log: () => {}, clock: () => 1_000_000, onSnapshot: (snap) => snaps.push(snap) });
    sim.start();
    const settle = async (pending) => {
      for (let i = 0; i < 40; i += 1) {
        mock.timers.tick(100);
        await flush();
      }
      await pending;
    };
    await sim.wearerSays('start run');
    for (const tag of ['T1', 'T3', null]) {
      if (tag) sim.command({ type: 'mockNext', tag });
      await settle(sim.command({ type: 'check' }));
      if (snaps.at(-1).state.stop) sim.wearerSays('set aside');
    }
    const tags = snaps.at(-1).state.log.filter((o) => o.tag && ['target', 'wrong-run', 'label-conflict'].includes(o.code)).map((o) => o.tag);
    assert.deepEqual([...new Set(tags)], ['T1', 'T3', 'T4']);
  } finally {
    mock.timers.reset();
  }
});

let saved;
beforeEach(() => {
  saved = { BarcodeDetector: globalThis.BarcodeDetector, ImageCapture: globalThis.ImageCapture, navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator') };
});
afterEach(() => {
  globalThis.BarcodeDetector = saved.BarcodeDetector;
  globalThis.ImageCapture = saved.ImageCapture;
  if (saved.navigator) Object.defineProperty(globalThis, 'navigator', saved.navigator);
});

test('switching the camera to scripted mid-run carries on after the tubes it really read', async () => {
  const reads = [['S-101|T1'], ['S-207|T3'], 'fail'];
  globalThis.BarcodeDetector = class {
    async detect() {
      const next = reads.shift();
      if (next === 'fail') throw new Error('camera gone');
      return next.map((rawValue) => ({ rawValue }));
    }
  };
  globalThis.ImageCapture = class {
    async grabFrame() {
      return { close() {} };
    }
  };
  const track = { stop() {}, getSettings: () => ({}) };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { mediaDevices: { getUserMedia: async () => ({ getVideoTracks: () => [track], getTracks: () => [track] }) } },
  });
  let mode = 'real';
  const camera = createCamera({ settings: { get: () => mode }, log: () => {} });
  const got = [];
  for (let i = 0; i < 2; i += 1) got.push((await camera.read()).codes[0]);
  mode = 'mock';
  got.push((await camera.read()).codes[0]);
  assert.deepEqual(got, ['S-101|T1', 'S-207|T3', 'S-102|T4']);
  assert.equal(reads.length, 1, 'the scripted read does not touch the camera');
});

test('a real read counts only when it saw exactly one tube, the one the script expects next', async () => {
  const twoInView = createMockTubes(quiet);
  twoInView.observe(['S-101|T1', 'S-102|T2']);
  assert.equal((await twoInView.read()).tube, 'T1');
  const one = createMockTubes(quiet);
  one.observe(['S-101|T1']);
  assert.equal((await one.read()).tube, 'T3');
  const garbled = createMockTubes(quiet);
  garbled.observe(['T1']);
  garbled.observe([]);
  assert.equal((await garbled.read()).tube, 'T1');
});

test('a read that saw the same code twice still counts as that one tube', async () => {
  const twice = createMockTubes(quiet);
  twice.observe(['S-101|T1', 's-101|t1 ']);
  assert.equal((await twice.read()).tube, 'T3');
});

test('a reset while a scripted read is under way starts the script over', async () => {
  const tubes = createMockTubes(quiet);
  const reading = tubes.read();
  tubes.reset();
  await reading;
  assert.equal((await tubes.read()).tube, 'T1');
  const observed = createMockTubes(quiet);
  const before = observed.generation();
  observed.reset();
  observed.observe(['S-101|T1'], before);
  assert.equal((await observed.read()).tube, 'T1');
});

test('in the stage simulation, a reset during a scan starts the script over', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const snaps = [];
    const sim = createSim({ log: () => {}, clock: () => 1_000_000, onSnapshot: (snap) => snaps.push(snap) });
    sim.start();
    const run = async (ms) => {
      for (let t = 0; t < ms; t += 100) {
        mock.timers.tick(100);
        await flush();
      }
    };
    sim.wearerSays('start run');
    sim.command({ type: 'check' });
    await run(300);
    sim.command({ type: 'reset' });
    await run(3000);
    sim.wearerSays('start run');
    sim.command({ type: 'check' });
    await run(3000);
    assert.equal(snaps.at(-1).state.target?.tag ?? snaps.at(-1).state.stop?.tag, 'T1');
  } finally {
    mock.timers.reset();
  }
});

test('in the stage simulation, a scan that began before a reset leaves a tube picked after the reset in place', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const snaps = [];
    const sim = createSim({ log: () => {}, clock: () => 1_000_000, onSnapshot: (snap) => snaps.push(snap) });
    sim.start();
    const run = async (ms) => {
      for (let t = 0; t < ms; t += 100) {
        mock.timers.tick(100);
        await flush();
      }
    };
    sim.wearerSays('start run');
    sim.command({ type: 'check' });
    await run(300);
    sim.command({ type: 'reset' });
    sim.command({ type: 'mockNext', tag: 'T2' });
    await run(3000);
    sim.wearerSays('start run');
    sim.command({ type: 'check' });
    await run(3000);
    assert.equal(snaps.at(-1).state.target?.tag, 'T2');
  } finally {
    mock.timers.reset();
  }
});

test('a laptop read of the glass bottle takes it to A2 without the camera', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const snaps = [];
    const sim = createSim({ log: () => {}, clock: () => 1_000_000, onSnapshot: (snap) => snaps.push(snap) });
    sim.start();
    await sim.wearerSays('start run');
    const pending = sim.command({ type: 'check', codes: ['S-102|T2'] });
    for (let i = 0; i < 40; i += 1) {
      mock.timers.tick(100);
      await flush();
    }
    await pending;
    const target = snaps.at(-1).state.target;
    assert.deepEqual([target?.tag, target?.well], ['T2', 'A2']);
  } finally {
    mock.timers.reset();
  }
});
