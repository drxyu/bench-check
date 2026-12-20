// test/pack.test.js
// The values the pack tool stamps into the glasses build.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeLinkUrl, configSource, linkHostWarning } from '../tools/pack-glasses.js';

test('the link URL is reduced to the server origin and anything else is refused', () => {
  assert.equal(normalizeLinkUrl(''), '');
  assert.equal(normalizeLinkUrl(null), '');
  assert.equal(normalizeLinkUrl('http://192.168.1.20:8787'), 'http://192.168.1.20:8787');
  assert.equal(normalizeLinkUrl('http://192.168.1.20:8787/'), 'http://192.168.1.20:8787');
  assert.equal(normalizeLinkUrl('https://demo.example.test'), 'https://demo.example.test');
  assert.throws(() => normalizeLinkUrl('http://192.168.1.20:8787/stage/'), /server root/);
  assert.throws(() => normalizeLinkUrl('ftp://x'), /http or https/);
  assert.throws(() => normalizeLinkUrl('192.168.1.20:8787'));
});

test('an address only this laptop can reach is refused', () => {
  for (const bad of ['http://localhost:8787', 'http://127.0.0.1:8787', 'http://127.1.2.3:8787', 'http://[::1]:8787', 'http://0.0.0.0:8787', 'http://stage.localhost:8787']) {
    assert.throws(() => normalizeLinkUrl(bad), /cannot reach/, bad);
  }
  assert.equal(normalizeLinkUrl('http://10.0.0.127:8787'), 'http://10.0.0.127:8787');
});

test('a numeric link host that is not this laptop gets a warning', () => {
  assert.equal(linkHostWarning('', ['192.168.1.20']), null);
  assert.equal(linkHostWarning('http://192.168.1.20:8787', ['10.0.0.2', '192.168.1.20']), null);
  assert.match(linkHostWarning('http://192.168.1.21:8787', ['192.168.1.20']), /not an address of this laptop/);
  assert.equal(linkHostWarning('http://bench-laptop.local:8787', ['192.168.1.20']), null);
});

test('the stamped config exports the three values the page imports', async () => {
  const src = configSource({ build: '1217-0930', linkUrl: 'http://10.0.0.5:8787', tzOffsetMin: 300 });
  const mod = await import(`data:text/javascript,${encodeURIComponent(src)}`);
  assert.deepEqual({ ...mod }, { BUILD: '1217-0930', LINK_URL: 'http://10.0.0.5:8787', TZ_OFFSET_MIN: 300 });
});
