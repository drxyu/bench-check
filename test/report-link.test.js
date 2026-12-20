// test/report-link.test.js
// The stage's run-record QR link: a bad base never throws, and the link carries the bench clock offset.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reportUrl } from '../stage/js/overlays.js';
import { createState, reduce } from '../core/rules.js';
import { decodeReport, zoneFromLink } from '../core/report.js';

const locked = reduce(createState(), { type: 'lock', at: Date.UTC(2026, 11, 17, 15, 40, 30) }).state;

test('the QR link uses the given base, or this page when the base is unusable', () => {
  const here = 'http://localhost:8787/stage/';
  assert.match(reportUrl(locked, 'http://192.168.1.20:8787/stage/report.html', here), /^http:\/\/192\.168\.1\.20:8787\/stage\/report\.html#r=/);
  assert.match(reportUrl(locked, null, here), /^http:\/\/localhost:8787\/stage\/report\.html#r=/);
  assert.match(reportUrl(locked, 'http://[bad', here), /^http:\/\/localhost:8787\/stage\/report\.html#r=/);
});

test('the QR link carries the record and the bench offset at run time', () => {
  const url = new URL(reportUrl(locked, null, 'http://localhost:8787/stage/'));
  const hash = new URLSearchParams(url.hash.slice(1));
  assert.equal(decodeReport(hash.get('r')).runId, locked.runId);
  assert.equal(zoneFromLink(hash.get('z')), new Date(locked.lockedAt).getTimezoneOffset());
});
