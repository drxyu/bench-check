// test/bench-view.test.js
// When the glasses and the big screen hold different bench scans, the big screen says which side is behind.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mismatchAdvice } from '../stage/js/bench-view.js';

test('the side with the older save is the one to refresh', () => {
  assert.equal(mismatchAdvice('bench-20261204-170000', 'bench-20261204-165906'), 'RELOAD THE STAGE');
  assert.equal(mismatchAdvice('bench-20261204-165906', 'bench-20261204-170000'), 'REPACK THE GLASSES');
  assert.equal(mismatchAdvice('bench-20261205-090000', 'bench-20261204-235959'), 'RELOAD THE STAGE');
  for (const [g, s] of [['placeholder', 'bench-20261204-165906'], ['bench-20261204-165906', 'bench-20261204-165906'], [null, 'bench-20261204-165906'], ['preview', 'none']]) {
    assert.equal(mismatchAdvice(g, s), 'RELOAD THE STAGE AND REPACK THE GLASSES', `${g} vs ${s}`);
  }
});
