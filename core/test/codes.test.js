// core/test/codes.test.js
// Input variants for barcode payloads: what the camera can hand us and how each is read.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCode, readCodes } from '../codes.js';

test('plain sample id', () => {
  assert.deepEqual(parseCode('S-101'), { ok: true, sampleId: 'S-101', tag: null });
});

test('sample id with prop tube tag', () => {
  assert.deepEqual(parseCode('S-103|T6'), { ok: true, sampleId: 'S-103', tag: 'T6' });
});

test('surrounding whitespace and line endings are trimmed', () => {
  assert.deepEqual(parseCode('  S-101|T1\r\n'), { ok: true, sampleId: 'S-101', tag: 'T1' });
  assert.deepEqual(parseCode('\tS-101\u0000'), { ok: true, sampleId: 'S-101', tag: null });
});

test('lowercase is read as uppercase', () => {
  assert.deepEqual(parseCode('s-101|t1'), { ok: true, sampleId: 'S-101', tag: 'T1' });
});

test('control ids parse', () => {
  assert.deepEqual(parseCode('PC-12'), { ok: true, sampleId: 'PC-12', tag: null });
  assert.deepEqual(parseCode('NTC-12'), { ok: true, sampleId: 'NTC-12', tag: null });
});

test('empty inputs', () => {
  for (const raw of ['', '   ', '\r\n', null, undefined]) {
    assert.deepEqual(parseCode(raw), { ok: false, reason: 'empty' }, JSON.stringify(raw));
  }
});

test('malformed payloads are not samples', () => {
  const bad = ['S101', 'S--101', 'S-101|', '|T1', 'S-101|T1|X', 'S-101|TX', 'HELLO', '0123456789012', 'S-1', 'S-10101', 'S-101 T1', 'S-1O1', 'https://example.com/S-101'];
  for (const raw of bad) {
    assert.deepEqual(parseCode(raw), { ok: false, reason: 'malformed' }, raw);
  }
});

test('readCodes: nothing read', () => {
  assert.deepEqual(readCodes([]), { kind: 'none' });
  assert.deepEqual(readCodes(['', '  ', null]), { kind: 'none' });
  assert.deepEqual(readCodes(undefined), { kind: 'none' });
});

test('readCodes: the same code reported twice is one tube', () => {
  const r = readCodes(['S-101|T1', ' s-101|t1 ']);
  assert.equal(r.kind, 'one');
  assert.deepEqual(r.parsed, { ok: true, sampleId: 'S-101', tag: 'T1' });
});

test('readCodes: two different codes give no decision', () => {
  const r = readCodes(['S-101|T1', 'S-102|T2']);
  assert.equal(r.kind, 'many');
  assert.deepEqual(r.values, ['S-101|T1', 'S-102|T2']);
});

test('readCodes: a valid code next to a stray barcode gives no decision', () => {
  assert.equal(readCodes(['S-101|T1', '0123456789012']).kind, 'many');
});

test('readCodes: one malformed code is reported as not a sample', () => {
  const r = readCodes(['HELLO']);
  assert.equal(r.kind, 'one');
  assert.deepEqual(r.parsed, { ok: false, reason: 'malformed' });
});
