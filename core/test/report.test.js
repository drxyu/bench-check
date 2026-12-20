// core/test/report.test.js
// The practical record travels in the report QR: it must round-trip, stay short, and refuse anything malformed.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeReport, decodeReport, zoneFromLink } from '../report.js';
import { createState, reduce } from '../rules.js';

const base = new Date(2026, 11, 17, 10, 40, 30).getTime();

function verifiedState() {
  let s = createState();
  let t = base;
  const go = (a, dt = 20) => {
    t += dt * 1000;
    s = reduce(s, { ...a, at: t }).state;
  };
  go({ type: 'lock' }, 0);
  go({ type: 'check', codes: ['S-101|T1'], ai: true });
  go({ type: 'label', sampleId: 'S-101', tag: 'T1', handwriting: 'S-101' }, 1);
  go({ type: 'confirm', well: null, via: 'voice' });
  go({ type: 'check', codes: ['S-207|T3'], ai: true });
  go({ type: 'setAside' });
  go({ type: 'check', codes: ['S-102|T4'], ai: true });
  go({ type: 'label', sampleId: 'S-102', tag: 'T4', handwriting: 'S-108' }, 2);
  go({ type: 'setAside' });
  go({ type: 'check', codes: ['S-101|T1'], ai: true });
  go({ type: 'setAside', via: 'tap' });
  go({ type: 'check', codes: ['S-102|T2'], ai: true });
  go({ type: 'labelTimeout', sampleId: 'S-102', tag: 'T2', why: 'error' }, 6);
  go({ type: 'confirm', well: null, via: 'nod' });
  go({ type: 'finish' });
  return s;
}

test('round trip keeps every well, stop and the sign-off', () => {
  const s = verifiedState();
  const r = decodeReport(encodeReport(s));
  assert.ok(r);
  assert.equal(r.runId, 12);
  assert.equal(r.lockedAt, Math.floor(s.lockedAt / 1000) * 1000);
  assert.deepEqual(
    r.wells.map((w) => [w.well, w.sampleId, w.via, w.labelCheck, w.at]),
    s.wells.map((w) => [w.well, w.sampleId, w.via, w.labelCheck, Math.floor(w.at / 1000) * 1000]),
  );
  assert.deepEqual(r.wells.map((w) => w.labelCheck), ['match', 'skipped']);
  assert.deepEqual(r.wells.map((w) => [w.name, w.detail, w.drops]), [['Silver nitrate', '0.1 M, kept dark', 3], ['Barium chloride', '0.1 M', 2]]);
  assert.deepEqual(r.controls.map((c) => [c.well, c.sampleId, c.name]), [['H11', 'CL-12', 'Chloride reference'], ['H12', 'SO-12', 'Sulfate reference']]);
  assert.deepEqual(r.stops.map((x) => [x.sampleId, x.tag, x.reason]), [['S-207', 'T3', 'wrong-run'], ['S-102', 'T4', 'label-conflict'], ['S-101', 'T1', 'duplicate']]);
  assert.deepEqual([r.stops[0].run, r.stops[1].printed, r.stops[1].handwriting, r.stops[2].well], [13, 'S-102', 'S-108', 'A1']);
  assert.equal(r.verified.by, 'JS');
  assert.equal(r.verified.at, Math.floor(s.verified.at / 1000) * 1000);
});

test('an unfinished run encodes without a sign-off', () => {
  let s = createState();
  s = reduce(s, { type: 'lock', at: base }).state;
  s = reduce(s, { type: 'check', codes: ['S-101|T1'], at: base + 5000 }).state;
  s = reduce(s, { type: 'confirm', well: 'A1', via: 'voice', at: base + 9000 }).state;
  const r = decodeReport(encodeReport(s));
  assert.equal(r.verified, null);
  assert.deepEqual(r.wells.map((w) => w.at === null), [false, true]);
});

test('the encoded record stays short enough for a big-screen QR', () => {
  const text = encodeReport(verifiedState());
  assert.ok(text.length < 400, `length ${text.length}`);
  assert.match(text, /^[A-Za-z0-9_-]+$/);
});

test('malformed input decodes to null', () => {
  for (const bad of ['', null, undefined, '!!!', 'abc', encodeURIComponent('{"v":1}'), 'eyJ2Ijo5fQ']) {
    assert.equal(decodeReport(bad), null, String(bad));
  }
});

test('the run-record link carries the bench clock offset, and only a sane one is used', () => {
  assert.equal(zoneFromLink('300'), 300);
  assert.equal(zoneFromLink('-480'), -480);
  assert.equal(zoneFromLink('0'), 0);
  assert.equal(zoneFromLink('840'), 840);
  assert.equal(zoneFromLink('-840'), -840);
  for (const bad of [null, '', '841', '-841', '1e2', '30.5', ' 60', 'abc', '0x10', '--1']) assert.equal(zoneFromLink(bad), null, String(bad));
});
