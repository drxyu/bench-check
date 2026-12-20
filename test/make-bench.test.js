// test/make-bench.test.js
// The placeholder bench draws every container on the bench, in bench order, one rack slot each.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TUBES } from '../core/scenario.js';
import { PLACEHOLDER_ORDER, placeholderSvg } from '../tools/make-bench.js';

test('the placeholder bench draws each container once, left to right, with one rack slot each', () => {
  assert.deepEqual(PLACEHOLDER_ORDER, TUBES.map((t) => t.tag));
  const svg = placeholderSvg();
  const tags = [...svg.matchAll(/font-size="15" fill="#555">(T\d+)</g)].map((m) => m[1]);
  assert.deepEqual(tags, TUBES.map((t) => t.tag));
  assert.equal((svg.match(/<ellipse [^>]*ry="12" fill="#5a6b7c"\/>/g) ?? []).length, TUBES.length);
  assert.equal((svg.match(/r="20" fill="#7c9bb6"/g) ?? []).length, TUBES.length);
});
