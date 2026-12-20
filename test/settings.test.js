// test/settings.test.js
// Lens System switches: defaults per build, and only the switches a person changed are stored.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSettings, SETTING_ITEMS } from '../core/settings.js';

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return { get: (k) => map.get(k), set: (k, v) => map.set(k, v), map };
}
const KEY = 'bench-check-settings-v2';
const stored = (storage) => JSON.parse(storage.map.get(KEY) ?? '{}');

test('each switch starts at its first option, and a build can change a default', () => {
  const plain = createSettings({ storage: memoryStorage() });
  for (const item of SETTING_ITEMS) assert.equal(plain.get(item.key), item.options[0], item.key);
  const linked = createSettings({ storage: memoryStorage(), defaults: { link: 'on' } });
  assert.equal(linked.get('link'), 'on');
  const bogus = createSettings({ storage: memoryStorage(), defaults: { link: 'maybe', nope: 'on' } });
  assert.equal(bogus.get('link'), 'off');
  assert.equal(bogus.get('nope'), undefined);
});

test('only switches that differ from the build default are stored', () => {
  const storage = memoryStorage();
  const s = createSettings({ storage, defaults: { link: 'on' } });
  s.set('voice', 'mock');
  assert.deepEqual(stored(storage), { voice: 'mock' });
  s.set('link', 'off');
  assert.deepEqual(stored(storage), { voice: 'mock', link: 'off' });
  s.set('voice', 'auto');
  assert.deepEqual(stored(storage), { link: 'off' });
  s.reset();
  assert.deepEqual(stored(storage), {});
  assert.equal(s.get('link'), 'on');
});

test('a stored override wins over the build default; invalid stored values are ignored', () => {
  const storage = memoryStorage({ [KEY]: JSON.stringify({ link: 'off', camera: 'telepathy', vision: 'mock' }) });
  const s = createSettings({ storage, defaults: { link: 'on' } });
  assert.equal(s.get('link'), 'off');
  assert.equal(s.get('camera'), 'real');
  assert.equal(s.get('vision'), 'mock');
});

test('the camera is real or scripted and starts real; the AI check starts on; a stored scripted camera is kept', () => {
  assert.deepEqual(SETTING_ITEMS.find((i) => i.key === 'camera').options, ['real', 'mock']);
  const fresh = createSettings({ storage: memoryStorage() });
  assert.equal(fresh.get('camera'), 'real');
  assert.equal(fresh.get('vision'), 'auto');
  assert.equal(createSettings({ storage: memoryStorage({ [KEY]: JSON.stringify({ camera: 'mock' }) }) }).get('camera'), 'mock');
  assert.equal(createSettings({ storage: memoryStorage({ [KEY]: JSON.stringify({ camera: 'auto' }) }) }).get('camera'), 'real');
});

test('values stored under the old key are not read', () => {
  const storage = memoryStorage({ 'bench-check-settings-v1': JSON.stringify({ link: 'off' }) });
  assert.equal(createSettings({ storage, defaults: { link: 'on' } }).get('link'), 'on');
});
