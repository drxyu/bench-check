// test/vision-speed.test.js
// The AI label read asks whether the model is there once, uses a session made ahead, and recovers when that session fails.

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createVision } from '../glasses/lib/caps/vision.js';

const PHOTO = new Blob(['jpeg'], { type: 'image/jpeg' });
let model;

function fakeModel({ availability = 'available', failCreate = 0, failPromptOn = new Set() } = {}) {
  const m = { asked: 0, made: [], prompted: [], destroyed: [], failCreate, failPromptOn };
  m.LanguageModel = {
    async availability() {
      m.asked += 1;
      return availability;
    },
    async create() {
      if (m.failCreate > 0) {
        m.failCreate -= 1;
        throw new Error('no session');
      }
      const id = m.made.length + 1;
      m.made.push(id);
      return {
        async prompt() {
          m.prompted.push(id);
          if (m.failPromptOn.has(id)) throw new Error(`session ${id} expired`);
          return '{"handwritten": "S-108"}';
        },
        destroy() {
          m.destroyed.push(id);
        },
      };
    },
  };
  return m;
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

function setup(mode = 'real') {
  const lines = [];
  const vision = createVision({ settings: { get: () => mode }, log: (tag, text) => lines.push(`${tag} ${text}`), camera: null });
  return { vision, lines };
}

beforeEach(() => {
  model = fakeModel();
  globalThis.LanguageModel = model.LanguageModel;
});

afterEach(() => {
  delete globalThis.LanguageModel;
});

test('the model is asked whether it is there only once across checks', async () => {
  const { vision } = setup();
  assert.equal(await vision.readHandwriting({ tag: 'T6', photo: PHOTO }), 'S-108');
  assert.equal(await vision.readHandwriting({ tag: 'T6', photo: PHOTO }), 'S-108');
  assert.equal(model.asked, 1);
});

test('after a failed read the next check asks again', async () => {
  model = fakeModel({ failCreate: 1 });
  globalThis.LanguageModel = model.LanguageModel;
  const { vision } = setup();
  await assert.rejects(vision.readHandwriting({ tag: 'T6', photo: PHOTO }), /no session/);
  assert.equal(await vision.readHandwriting({ tag: 'T6', photo: PHOTO }), 'S-108');
  assert.equal(model.asked, 2);
});

test('warming at run start makes the session the first check uses, and each check leaves one ready for the next', async () => {
  const { vision, lines } = setup();
  vision.warm();
  await settle();
  assert.deepEqual(model.made, [1]);
  assert.equal(await vision.readHandwriting({ tag: 'T6', photo: PHOTO }), 'S-108');
  assert.deepEqual(model.prompted, [1]);
  assert.deepEqual(model.destroyed, [1]);
  await settle();
  assert.deepEqual(model.made, [1, 2]);
  assert.equal(await vision.readHandwriting({ tag: 'T6', photo: PHOTO }), 'S-108');
  assert.deepEqual(model.prompted, [1, 2]);
  assert.ok(lines.some((l) => /answer in \d+ ms \(session made ahead, total \d+ ms\)/.test(l)), lines.join('\n'));
});

test('a made-ahead session that fails is replaced by a fresh one in the same check', async () => {
  model = fakeModel({ failPromptOn: new Set([1]) });
  globalThis.LanguageModel = model.LanguageModel;
  const { vision } = setup();
  vision.warm();
  await settle();
  assert.equal(await vision.readHandwriting({ tag: 'T6', photo: PHOTO }), 'S-108');
  assert.deepEqual(model.prompted, [1, 2]);
  assert.deepEqual(model.destroyed.slice(0, 2), [1, 2]);
});

test('a session that could not be made ahead is made in the check', async () => {
  model = fakeModel({ failCreate: 1 });
  globalThis.LanguageModel = model.LanguageModel;
  const { vision } = setup();
  vision.warm();
  await settle();
  assert.equal(await vision.readHandwriting({ tag: 'T6', photo: PHOTO }), 'S-108');
  assert.deepEqual(model.prompted, [1]);
});

test('a fresh session that fails is not retried', async () => {
  model = fakeModel({ failPromptOn: new Set([1]) });
  globalThis.LanguageModel = model.LanguageModel;
  const { vision } = setup();
  await assert.rejects(vision.readHandwriting({ tag: 'T6', photo: PHOTO }), /session 1 expired/);
  assert.deepEqual(model.prompted, [1]);
});

test('release destroys the session waiting for the next check', async () => {
  const { vision } = setup();
  vision.warm();
  await settle();
  vision.release();
  await settle();
  assert.deepEqual(model.destroyed, [1]);
  await vision.readHandwriting({ tag: 'T6', photo: PHOTO });
  assert.deepEqual(model.prompted, [2]);
});

test('warming twice keeps one session', async () => {
  const { vision } = setup();
  vision.warm();
  vision.warm();
  await settle();
  assert.deepEqual(model.made, [1]);
});

for (const mode of ['mock', 'off']) {
  test(`no session is made ahead with the AI ${mode}`, async () => {
    const { vision } = setup(mode);
    vision.warm();
    await settle();
    assert.deepEqual(model.made, []);
    assert.equal(model.asked, 0);
  });
}

test('an unavailable model makes no session ahead', async () => {
  model = fakeModel({ availability: 'unavailable' });
  globalThis.LanguageModel = model.LanguageModel;
  const { vision } = setup();
  vision.warm();
  await settle();
  assert.deepEqual(model.made, []);
});

test('a session that could not be made ahead is tried again at the next warm-up', async () => {
  model = fakeModel({ failCreate: 1 });
  globalThis.LanguageModel = model.LanguageModel;
  const { vision } = setup();
  vision.warm();
  await settle();
  vision.warm();
  await settle();
  assert.deepEqual(model.made, [1]);
});
