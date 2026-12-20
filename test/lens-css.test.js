// test/lens-css.test.js
// Scoping the lens CSS for the stage mirror.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scopeLensCss, topLevelBlocks } from '../tools/lens-css.js';

test('selectors are scoped, keyframes renamed, and only known animation names change', () => {
  const css = `
    .a, .b .c { animation: enter 200ms both; color: red; }
    .stop { animation: none; }
    .x { animation: spin 1s; }
    /* a { } comment */
    @keyframes enter { from { opacity: 0; } to { opacity: 1; } }`;
  const out = scopeLensCss(css);
  assert.match(out, /^\.mirror \.a, \.mirror \.b \.c \{ animation: m-enter 200ms both; color: red; \}/);
  assert.match(out, /\.mirror \.stop \{ animation: none; \}/);
  assert.match(out, /\.mirror \.x \{ animation: spin 1s; \}/);
  assert.match(out, /@keyframes m-enter \{ from \{ opacity: 0; \} to \{ opacity: 1; \} \}/);
  assert.equal(out.includes('comment'), false);
});

test('unbalanced braces and unknown at-rules are refused', () => {
  assert.throws(() => topLevelBlocks('.a { color: red; '), /unbalanced/);
  assert.throws(() => topLevelBlocks('.a { } }'), /unbalanced/);
  assert.throws(() => scopeLensCss('@media (x) { .a { } }'), /unsupported/);
});

test('the real lens CSS scopes every rule and renames every animation it declares', () => {
  const ink = readFileSync(new URL('../glasses/pages/run/index.ink', import.meta.url), 'utf8');
  const css = /<style>([\s\S]*?)<\/style>/.exec(ink)[1];
  const out = scopeLensCss(css);
  const blocks = topLevelBlocks(out);
  for (const b of blocks) {
    if (b.head.startsWith('@keyframes')) assert.match(b.head, /^@keyframes m-/);
    else for (const sel of b.head.split(',')) assert.match(sel.trim(), /^\.mirror /, sel);
  }
  for (const m of out.matchAll(/animation\s*:\s*([\w-]+)/g)) assert.ok(m[1] === 'none' || m[1].startsWith('m-'), m[0]);
});
