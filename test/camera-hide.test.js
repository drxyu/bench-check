// test/camera-hide.test.js
// Hiding the app never cuts a camera read short, and the camera does not stay on in the background:
// work in progress finishes, then the camera closes; work started while hidden closes it when done.
// A read looks for a QR code until one is found or its 5 s run out; a miss leaves the camera on.

import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createCamera, READ_TIMEOUT_MS } from '../glasses/lib/caps/camera.js';
import { SCRIPTED_READ_MS } from '../glasses/lib/caps/vision.js';
import { STEP_BUDGET_MS } from '../glasses/lib/core/controller.js';

let saved;
let frames;
let opened;
let stopped;

function deferred() {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
}

beforeEach(() => {
  saved = { BarcodeDetector: globalThis.BarcodeDetector, ImageCapture: globalThis.ImageCapture, navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator') };
  frames = [];
  opened = 0;
  stopped = 0;
  globalThis.BarcodeDetector = class {
    async detect() {
      return [{ rawValue: 'S-101|T1' }];
    }
  };
  globalThis.ImageCapture = class {
    async grabFrame() {
      const d = deferred();
      frames.push(d);
      await d.promise;
      return { close() {} };
    }
    async takePhoto() {
      const d = deferred();
      frames.push(d);
      await d.promise;
      return { type: 'image/jpeg', size: 10 };
    }
  };
  const track = { stop: () => (stopped += 1), getSettings: () => ({}) };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        getUserMedia: async () => {
          opened += 1;
          return { getVideoTracks: () => [track], getTracks: () => [track] };
        },
      },
    },
  });
});
afterEach(() => {
  globalThis.BarcodeDetector = saved.BarcodeDetector;
  globalThis.ImageCapture = saved.ImageCapture;
  if (saved.navigator) Object.defineProperty(globalThis, 'navigator', saved.navigator);
});

const flush = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r));
};
const camera = () => createCamera({ settings: { get: () => 'real' }, log: () => {} });

test('hiding during a read lets the read finish, then turns the camera off', async () => {
  const cam = camera();
  const reading = cam.read();
  await flush();
  cam.suspend();
  assert.equal(stopped, 0, 'not cut short');
  frames[0].resolve();
  const r = await reading;
  assert.deepEqual(r.codes, ['S-101|T1']);
  assert.equal(stopped, 1, 'off once the read is done');
});

test('hiding while idle turns the camera off at once', async () => {
  const cam = camera();
  const reading = cam.read();
  await flush();
  frames[0].resolve();
  await reading;
  cam.suspend();
  assert.equal(stopped, 1);
});

test('a label photo taken while hidden turns the camera off again when done', async () => {
  const cam = camera();
  cam.suspend();
  const shot = cam.photo('telephoto');
  await flush();
  assert.equal(opened, 1);
  frames[0].resolve();
  await shot;
  assert.equal(stopped, 1);
});

test('showing the app again before the read ends keeps the camera on', async () => {
  const cam = camera();
  const reading = cam.read();
  await flush();
  cam.suspend();
  cam.resume();
  frames[0].resolve();
  await reading;
  assert.equal(stopped, 0);
});

test('a real read that began before a reset does not move the scripted tubes on', async () => {
  const cam = camera();
  const reading = cam.read();
  await flush();
  cam.resetMock();
  frames[0].resolve();
  assert.deepEqual((await reading).codes, ['S-101|T1']);
  assert.equal((await cam.mock.read()).tube, 'T1');
});

test('a camera read that never finishes does not keep the camera on after the app is hidden', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const cam = camera();
    const hung = cam.read().catch((err) => err);
    await flush();
    mock.timers.tick(READ_TIMEOUT_MS);
    await flush();
    assert.match(String((await hung).message), /timed out/);
    const good = cam.read();
    await flush();
    frames[1].resolve();
    await good;
    cam.suspend();
    assert.ok(stopped >= 1, `stopped ${stopped}`);
    const before = stopped;
    const shot = cam.photo('telephoto').catch((err) => err);
    await flush();
    cam.suspend();
    mock.timers.tick(READ_TIMEOUT_MS);
    await flush();
    assert.match(String((await shot).message), /timed out/);
    assert.equal(stopped, before + 1, 'a label photo that never finishes is given up on and the camera closes');
  } finally {
    mock.timers.reset();
  }
});

test('a real read that fails is reported as a failure, never a scripted tube, and leaves the script alone', async () => {
  let fail = false;
  globalThis.BarcodeDetector = class {
    async detect() {
      if (fail) throw new Error('camera gone');
      return [{ rawValue: 'S-101|T1' }];
    }
  };
  const cam = camera();
  const reading = cam.read().then(
    (r) => r,
    (err) => err,
  );
  await flush();
  cam.resetMock();
  cam.mock.setNext('T4');
  fail = true;
  frames[0].resolve();
  assert.match(String((await reading).message), /camera gone/);
  assert.deepEqual([cam.status().mode, cam.status().ok], ['real', false]);
  assert.equal((await cam.mock.read()).tube, 'T4', 'the tube picked after the reset is still next');
  assert.equal((await cam.mock.read()).tube, 'T1', 'the script starts over');
});

test('a read given up on while the app is hidden cannot turn the camera back on later', async () => {
  globalThis.BarcodeDetector = class {
    async detect() {
      return [];
    }
  };
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const cam = camera();
    const reading = cam.read().catch((err) => err);
    await flush();
    frames[0].resolve();
    await flush();
    assert.equal(frames.length, 2, 'a second look is under way');
    cam.suspend();
    mock.timers.tick(READ_TIMEOUT_MS);
    await flush();
    assert.match(String((await reading).message), /timed out/);
    frames[1].resolve();
    await flush();
    assert.equal(frames.length, 2, 'no look after the give-up');
    assert.equal(opened, 1, 'the camera was not opened again');
    assert.equal(stopped, 1);
  } finally {
    mock.timers.reset();
  }
});

test('a camera that finishes opening after its read was given up on while hidden is closed at once', async () => {
  globalThis.BarcodeDetector = class {
    static getSupportedFormats() {
      return new Promise((r) => setTimeout(() => r(['qr_code']), READ_TIMEOUT_MS + 500));
    }
    async detect() {
      return [];
    }
  };
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const cam = camera();
    const reading = cam.read().catch((err) => err);
    await flush();
    cam.suspend();
    mock.timers.tick(READ_TIMEOUT_MS);
    await flush();
    assert.match(String((await reading).message), /timed out/);
    mock.timers.tick(500);
    await flush();
    assert.equal(opened, 1);
    assert.equal(stopped, 1, 'closed as soon as it opened');
  } finally {
    mock.timers.reset();
  }
});

test('a camera read gives up after 5 s', () => {
  assert.equal(READ_TIMEOUT_MS, 5000);
});

test('the warm-up opens the camera once, and a check right after it shares that open', async () => {
  const cam = camera();
  cam.warm();
  const reading = cam.read();
  await flush();
  assert.equal(opened, 1);
  frames[0].resolve();
  assert.deepEqual((await reading).codes, ['S-101|T1']);
  assert.equal(opened, 1);
});

test('with scripted tubes the warm-up leaves the camera alone', async () => {
  const cam = createCamera({ settings: { get: () => 'mock' }, log: () => {} });
  cam.warm();
  await flush();
  assert.equal(opened, 0);
});

test('a real read that gives up fails at 5 s, never with a scripted tube, leaving the AI time to answer', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const cam = camera();
    let got = null;
    cam.read().then(
      (r) => (got = r),
      (err) => (got = err),
    );
    await flush();
    mock.timers.tick(READ_TIMEOUT_MS - 1);
    await flush();
    assert.equal(got, null);
    mock.timers.tick(1);
    await flush();
    assert.match(String(got?.message), /timed out/);
    assert.deepEqual([cam.status().mode, cam.status().ok], ['real', false]);
    assert.ok(READ_TIMEOUT_MS + SCRIPTED_READ_MS <= STEP_BUDGET_MS - 200, `${READ_TIMEOUT_MS} + ${SCRIPTED_READ_MS} within ${STEP_BUDGET_MS}`);
  } finally {
    mock.timers.reset();
  }
});

test('after a failed warm-up the next check tries the real camera again and fails as a failure, not a scripted tube', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    let asked = 0;
    navigator.mediaDevices.getUserMedia = () => {
      asked += 1;
      return new Promise(() => {});
    };
    const cam = camera();
    cam.warm();
    await flush();
    mock.timers.tick(4000);
    await flush();
    let got = null;
    cam.read().then(
      (r) => (got = r),
      (err) => (got = err),
    );
    await flush();
    assert.equal(asked, 2, 'the check opens the camera again');
    mock.timers.tick(READ_TIMEOUT_MS);
    await flush();
    assert.match(String(got?.message), /timed out/);
    assert.deepEqual([cam.status().mode, cam.status().ok], ['real', false]);
  } finally {
    mock.timers.reset();
  }
});

const LOOK_MS = 700;

/** Each look takes LOOK_MS on the fake clock, or hangs until released; codesOn(n) is what look n sees. */
function timedLooks({ codesOn = () => [], hangOn = [] } = {}) {
  const grabs = [];
  const hung = [];
  const formats = [];
  globalThis.BarcodeDetector = class {
    constructor(opts) {
      formats.push(opts?.formats);
    }
    async detect(frame) {
      return codesOn(frame.look).map((rawValue) => ({ rawValue }));
    }
  };
  globalThis.ImageCapture = class {
    constructor(track) {
      this.track = track;
    }
    async grabFrame() {
      const look = grabs.length + 1;
      grabs.push({ look, track: this.track.id });
      if (hangOn.includes(look)) {
        const d = deferred();
        hung.push(d);
        await d.promise;
      } else {
        await new Promise((r) => setTimeout(r, LOOK_MS));
      }
      return { look, close() {} };
    }
  };
  return { grabs, hung, formats };
}

async function advance(ms, step = 100) {
  for (let t = 0; t < ms; t += step) {
    await flush();
    mock.timers.tick(step);
  }
  await flush();
}

const settle = (promise) => {
  const box = { value: null };
  promise.then(
    (r) => (box.value = r),
    (err) => (box.value = err),
  );
  return box;
};

test('with nothing in view the read keeps looking for a QR code until its 5 s run out, reports no code, and leaves the camera on', async () => {
  const { grabs, formats } = timedLooks();
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const lines = [];
    const cam = createCamera({ settings: { get: () => 'real' }, log: (scope, msg) => lines.push(`${scope} | ${msg}`) });
    const first = settle(cam.read());
    await advance(4900);
    assert.deepEqual(formats, [['qr_code']], 'the detector looks for QR codes only');
    assert.deepEqual([first.value?.codes, first.value?.source], [[], 'frame'], 'a plain no-code result before 5 s, not a time-out');
    assert.equal(grabs.length, 7, 'seven looks fit in 5 s');
    assert.equal(lines.filter((l) => /^camera \| look \d: grab 700 ms, read 0 ms, 0 code\(s\)$/.test(l)).length, 7, 'one line per look');
    assert.ok(lines.includes('camera | no code in 7 looks over 4900 ms'), lines.join('\n'));
    assert.deepEqual([cam.status().mode, cam.status().ok], ['real', true]);
    assert.equal(stopped, 0, 'the camera stays on after a miss');
    const second = settle(cam.read());
    await advance(4900);
    assert.deepEqual(second.value?.codes, []);
    assert.equal(opened, 1, 'the next check uses the same open camera');
    assert.equal(stopped, 0);
  } finally {
    mock.timers.reset();
  }
});

test('a label first seen on the fourth look is read', async () => {
  timedLooks({ codesOn: (n) => (n === 4 ? ['S-101|T1'] : []) });
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const got = settle(camera().read());
    await advance(2900);
    assert.deepEqual([got.value?.codes, got.value?.source], [['S-101|T1'], 'frame']);
  } finally {
    mock.timers.reset();
  }
});

test('a look that hangs past 5 s fails as timed out, turns the camera off, and its read starts no look on the next open', async () => {
  const { grabs, hung } = timedLooks({ hangOn: [2] });
  navigator.mediaDevices.getUserMedia = async () => {
    opened += 1;
    const track = { id: opened, stop: () => (stopped += 1), getSettings: () => ({}) };
    return { getVideoTracks: () => [track], getTracks: () => [track] };
  };
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const cam = camera();
    const first = settle(cam.read());
    await advance(READ_TIMEOUT_MS);
    assert.match(String(first.value?.message), /timed out/);
    assert.deepEqual([cam.status().mode, cam.status().ok], ['real', false]);
    assert.equal(stopped, 1, 'a hung look turns the camera off');
    const second = settle(cam.read());
    await flush();
    assert.equal(opened, 2);
    hung[0].resolve();
    await advance(4900);
    assert.deepEqual(second.value?.codes, []);
    assert.deepEqual(grabs.map((g) => g.track), [1, 1, 2, 2, 2, 2, 2, 2, 2], 'the given-up read took no look on the new open');
  } finally {
    mock.timers.reset();
  }
});

test('with the camera set to real, a failed warm-up does not switch to scripted tubes', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    navigator.mediaDevices.getUserMedia = () => new Promise(() => {});
    const cam = camera();
    cam.warm();
    await flush();
    mock.timers.tick(4000);
    await flush();
    assert.notEqual(cam.status().mode, 'mock');
  } finally {
    mock.timers.reset();
  }
});
