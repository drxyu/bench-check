// test/favicon.test.js
// Every demo page links the Bench Check icon, and every icon file a page links exists.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pages = ['stage', 'print'].flatMap((dir) =>
  readdirSync(join(root, dir))
    .filter((f) => f.endsWith('.html'))
    .map((f) => join(dir, f)),
);

test('every demo page links the icon, and every linked icon file exists', () => {
  assert.deepEqual(pages.sort(), ['print/container-labels.html', 'print/labels.html', 'stage/bench-tool.html', 'stage/index.html', 'stage/lens-preview.html', 'stage/report.html']);
  for (const page of pages) {
    const html = readFileSync(join(root, page), 'utf8');
    const hrefs = [...html.matchAll(/<link rel="(?:icon|apple-touch-icon)" href="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(hrefs.some((h) => h.endsWith('favicon.svg')), `${page} links no icon`);
    for (const href of hrefs) assert.ok(existsSync(resolve(root, dirname(page), href)), `${page}: ${href} is missing`);
  }
});
