// test/asr-context.test.js
// The streaming recognizer is told the command list up front when the device supports it, and a refused hint never stops listening.

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRecognizer } from '../glasses/lib/caps/asr.js';

const CONTEXT = [{ role: 'user', text: 'Short lab voice commands, one at a time: check, set aside.' }];
let sessions = [];
let recorders = [];

class FakeRecorder {
  static isTypeSupported() {
    return true;
  }
  constructor() {
    this.state = 'inactive';
    recorders.push(this);
  }
  start() {
    this.state = 'recording';
    this.startedAfterHints = sessions.at(-1).hints.length;
    this.onstart?.();
  }
  stop() {
    this.state = 'inactive';
  }
}

function sessionClass({ contextUpdates, update = () => Promise.resolve() }) {
  return class FakeSession {
    static async getCapabilities() {
      return { audioFormats: [{ mimeType: 'audio/ogg;codecs=opus' }], segmentationModes: ['vad'], phrases: true, contextUpdates };
    }
    constructor(options) {
      this.options = options;
      this.hints = [];
      this.audio = { getWriter: () => ({ write: async () => {}, close: async () => {}, abort: () => {} }) };
      sessions.push(this);
    }
    updateContext(messages) {
      this.hints.push(messages);
      return update(messages);
    }
  };
}

const savedNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

beforeEach(() => {
  sessions = [];
  recorders = [];
  globalThis.MediaRecorder = FakeRecorder;
  Object.defineProperty(globalThis, 'navigator', {
    value: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) } },
    configurable: true,
  });
});

afterEach(() => {
  delete globalThis.MediaRecorder;
  if (savedNavigator) Object.defineProperty(globalThis, 'navigator', savedNavigator);
  else delete globalThis.navigator;
});

async function start(Session) {
  const lines = [];
  const recognizer = createRecognizer({ SpeechRecognitionSession: Session, vad: true, phrases: ['check'], context: CONTEXT, log: (text) => lines.push(text) });
  let started = false;
  recognizer.onstart = () => {
    started = true;
  };
  await recognizer.start();
  await new Promise((resolve) => setImmediate(resolve));
  recognizer.abort();
  return { started, lines };
}

test('a device that takes context gets the command list before any audio', async () => {
  const { started, lines } = await start(sessionClass({ contextUpdates: true }));
  assert.equal(started, true);
  assert.deepEqual(sessions[0].hints, [CONTEXT]);
  assert.equal(recorders[0].startedAfterHints, 1);
  assert.ok(lines.includes('recognizer supports phrases true, context true'), lines.join(' | '));
  assert.ok(lines.includes('recognizer context set'), lines.join(' | '));
});

test('a device without context support is not sent one', async () => {
  const { started, lines } = await start(sessionClass({ contextUpdates: false }));
  assert.equal(started, true);
  assert.deepEqual(sessions[0].hints, []);
  assert.ok(lines.includes('recognizer supports phrases true, context false'), lines.join(' | '));
});

test('a refused context still listens', async () => {
  const { started, lines } = await start(sessionClass({ contextUpdates: true, update: () => Promise.reject(new Error('nope')) }));
  assert.equal(started, true);
  assert.ok(lines.includes('recognizer context refused: nope'), lines.join(' | '));
});

test('a context call that throws at once still listens', async () => {
  const { started, lines } = await start(
    sessionClass({
      contextUpdates: true,
      update: () => {
        throw new TypeError('bad role');
      },
    }),
  );
  assert.equal(started, true);
  assert.ok(lines.includes('recognizer context refused: bad role'), lines.join(' | '));
});
