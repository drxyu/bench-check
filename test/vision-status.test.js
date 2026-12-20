// test/vision-status.test.js
// What the AI label check reports before its first use and when it is switched off.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVision } from '../glasses/lib/caps/vision.js';

test('the AI check is idle until used, off while switched off, idle again when switched back', () => {
  const values = { vision: 'auto' };
  const vision = createVision({ settings: { get: (k) => values[k] }, log: () => {}, camera: null });
  assert.equal(vision.status().mode, 'idle');
  values.vision = 'off';
  assert.equal(vision.status().mode, 'off');
  assert.equal(vision.enabled(), false);
  values.vision = 'real';
  assert.equal(vision.status().mode, 'idle');
  const mock = createVision({ settings: { get: () => 'mock' }, log: () => {}, camera: null });
  assert.equal(mock.status().mode, 'mock');
});

test('a fallback answer for a check the AI did not answer in time comes only while the AI is on', () => {
  for (const mode of ['real', 'mock', 'off']) {
    const vision = createVision({ settings: { get: () => mode }, log: () => {}, camera: null });
    assert.equal(vision.fallbackFor('T4'), undefined, mode);
  }
  const lines = [];
  const on = createVision({ settings: { get: () => 'auto' }, log: (tag, text) => lines.push(`${tag} ${text}`), camera: null });
  assert.equal(on.fallbackFor('T4'), 'S-108');
  assert.deepEqual([on.status().mode, on.status().ok], ['mock', false]);
  assert.match(on.status().detail, /^fallback: no answer/);
  assert.ok(lines.some((l) => l.startsWith('vision ') && l.includes('T4')));
});

test('the timeout fallback and the error fallback give the same scripted answer, known tag or not', async () => {
  const on = createVision({ settings: { get: () => 'auto' }, log: () => {}, camera: { photo: async () => { throw new Error('camera gone'); } } });
  for (const tag of ['T1', 'T4', 'T9']) {
    const afterError = await on.readHandwriting({ tag, photo: null });
    assert.equal(on.fallbackFor(tag), afterError, tag);
  }
});
