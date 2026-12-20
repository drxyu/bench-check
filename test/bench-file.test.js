// test/bench-file.test.js
// Saving the prepared bench scan: what the bench tool sends is checked and rebuilt, the written module reads
// back as the same scan, and only the bench tool page on this laptop can save.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseBenchSave, benchScanSource, scanId, isLoopback, MAX_TUBES } from '../tools/bench-file.js';
import { startServer, benchRefusal, staticFile } from '../tools/stage-server.js';

const JPEG = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64')}`;
const NOW = new Date(2026, 11, 4, 16, 53, 1).getTime();
const body = (over = {}) => ({
  size: [1920, 1080],
  photo: JPEG,
  tubes: [
    { code: 'S-207|T5', box: [0.5, 0.3, 0.1, 0.2] },
    { code: ' S-101|T1 ', box: [0.1, 0.3, 0.1, 0.2] },
  ],
  ...over,
});

test('a save is rebuilt from checked parts: id from the clock, fixed photo path, codes trimmed, tubes left to right', () => {
  const { scan, jpeg } = parseBenchSave({ ...body(), id: 'evil', photoPath: '../../x', extra: 1 }, NOW);
  assert.deepEqual(scan, {
    id: 'bench-20261204-165301',
    photo: 'bench/bench-20261204-165301.jpg',
    size: [1920, 1080],
    tubes: [
      { code: 'S-101|T1', box: [0.1, 0.3, 0.1, 0.2] },
      { code: 'S-207|T5', box: [0.5, 0.3, 0.1, 0.2] },
    ],
  });
  assert.deepEqual([...jpeg.subarray(0, 3)], [0xff, 0xd8, 0xff]);
  assert.equal(scanId(NOW), 'bench-20261204-165301');
});

test('anything malformed is refused with the reason, never saved half right', () => {
  const bad = [
    [null, /body missing/],
    [body({ size: [1920] }), /size/],
    [body({ size: [0, 1080] }), /size/],
    [body({ size: [1920.5, 1080] }), /size/],
    [body({ tubes: 'S-101' }), /tubes must be a list/],
    [body({ tubes: Array.from({ length: MAX_TUBES + 1 }, () => ({ code: 'S-101|T1', box: [0, 0, 0.1, 0.1] })) }), /more than/],
    [body({ tubes: [{ code: 42, box: [0, 0, 0.1, 0.1] }] }), /tube 1: code must be text/],
    [body({ tubes: [{ code: '   ', box: [0, 0, 0.1, 0.1] }] }), /code is empty/],
    [body({ tubes: [{ code: 'x'.repeat(65), box: [0, 0, 0.1, 0.1] }] }), /longer than/],
    [body({ tubes: [{ code: 'S-101\nT1', box: [0, 0, 0.1, 0.1] }] }), /control characters/],
    [body({ tubes: [{ code: 'S-101|T1', box: [0, 0, 0.1] }] }), /box must be/],
    [body({ tubes: [{ code: 'S-101|T1', box: [0, 0, 'a', 0.1] }] }), /not a number/],
    [body({ tubes: [{ code: 'S-101|T1', box: [0.95, 0, 0.1, 0.1] }] }), /outside the photo/],
    [body({ tubes: [{ code: 'S-101|T1', box: [0, 0, 0, 0.1] }] }), /outside the photo/],
    [body({ tubes: [{ code: 'S-101|T1', box: [-0.01, 0, 0.1, 0.1] }] }), /outside the photo/],
    [body({ tubes: [null] }), /tube 1: code must be text/],
    [body({ photo: 'data:image/png;base64,iVBORw0KGgo=' }), /JPEG data URL/],
    [body({ photo: `data:image/jpeg;base64,${Buffer.from('GIF89a').toString('base64')}` }), /not a JPEG/],
    [body({ photo: undefined }), /JPEG data URL/],
  ];
  for (const [b, why] of bad) assert.throws(() => parseBenchSave(b, NOW), why, JSON.stringify(b)?.slice(0, 80));
});

test('an empty bench saves as an empty scan', () => {
  assert.deepEqual(parseBenchSave(body({ tubes: [] }), NOW).scan.tubes, []);
});

test('the written module reads back as the same scan, quotes and all', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bench-file-'));
  try {
    const scan = { id: 'bench-x', photo: 'bench/bench.jpg', size: [1600, 1200], tubes: [{ code: 'S-1"0\\1|T1', box: [0.1, 0.2, 0.3, 0.4] }, { code: 'PC-12', box: [0.5, 0.5, 0.1, 0.1] }] };
    const file = join(dir, 'bench-scan.mjs');
    writeFileSync(file, benchScanSource(scan));
    const { BENCH_SCAN } = await import(pathToFileURL(file).href);
    assert.deepEqual(JSON.parse(JSON.stringify(BENCH_SCAN)), scan);
    assert.ok(Object.isFrozen(BENCH_SCAN.tubes[0].box));
    writeFileSync(join(dir, 'empty.mjs'), benchScanSource({ ...scan, tubes: [] }));
    assert.deepEqual((await import(pathToFileURL(join(dir, 'empty.mjs')).href)).BENCH_SCAN.tubes, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('only the bench tool page on this laptop can save or read the raw photo', () => {
  const req = (address, headers) => ({ socket: { remoteAddress: address }, headers: { host: 'localhost:8787', 'content-type': 'application/json', ...headers } });
  const save = (r) => benchRefusal(r, 8787, { json: true });
  assert.equal(save(req('127.0.0.1', {})), null);
  assert.equal(save(req('::1', { origin: 'http://127.0.0.1:8787' })), null);
  assert.equal(save(req('::ffff:127.0.0.1', { host: '[::1]:8787', origin: 'http://localhost:8787' })), null);
  assert.match(save(req('192.168.1.20', {})), /from 192/);
  assert.match(save(req('127.0.0.1', { origin: 'http://evil.example' })), /origin/);
  assert.match(save(req('127.0.0.1', { origin: 'http://localhost:9999' })), /origin/);
  assert.match(save(req('127.0.0.1', { origin: 'null' })), /origin/);
  assert.match(save(req('127.0.0.1', { host: 'rebind.example:8787' })), /host/);
  assert.match(save(req('127.0.0.1', { host: undefined })), /host/);
  assert.match(save(req('127.0.0.1', { 'content-type': 'text/plain' })), /not JSON/);
  assert.equal(benchRefusal(req('127.0.0.1', { 'content-type': undefined }), 8787), null, 'reading the photo is a plain GET');
  assert.match(benchRefusal(req('192.168.1.20', { 'content-type': undefined }), 8787), /from 192/);
  assert.match(benchRefusal(req('127.0.0.1', { 'content-type': undefined, host: 'rebind.example:8787' }), 8787), /host/);
  assert.equal(isLoopback('10.0.0.1'), false);
});

test('a save through the real server writes the photo and the scan, then syncs; a bad save writes nothing', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'bench-save-'));
  let synced = 0;
  const files = { scan: join(dir, 'bench-scan.js'), photos: dir, source: join(dir, 'source.jpg') };
  const photo = join(dir, 'bench', 'bench-20261204-165301.jpg');
  const server = await startServer({ port: 0, log: () => {}, now: () => NOW, benchFiles: files, sync: () => ((synced += 1), null) });
  t.after(() => new Promise((r) => (server.closeAllConnections?.(), server.close(r), rmSync(dir, { recursive: true, force: true }))));
  const base = `http://localhost:${server.address().port}`;
  const save = (b, headers = {}) => fetch(`${base}/bench/save`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(b) });

  const refused = await save(body({ tubes: [{ code: 'S-101|T1', box: [2, 0, 0.1, 0.1] }] }));
  assert.equal(refused.status, 400);
  assert.match((await refused.json()).error, /outside the photo/);
  assert.equal(existsSync(photo) || existsSync(files.scan), false);
  assert.equal((await save(body(), { origin: 'http://evil.example' })).status, 403);
  assert.equal(existsSync(files.scan), false);

  const ok = await save(body());
  assert.deepEqual(await ok.json(), { ok: true, id: 'bench-20261204-165301', tubes: 2, synced: true, syncError: null });
  assert.deepEqual([...readFileSync(photo)], [0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  assert.match(readFileSync(files.scan, 'utf8'), /photo: "bench\/bench-20261204-165301\.jpg"/);
  assert.match(readFileSync(files.scan, 'utf8'), /code: "S-101\|T1", box: Object\.freeze\(\[0\.1, 0\.3, 0\.1, 0\.2\]\)/);
  assert.equal(synced, 1);
});

test('no spelling of a served path reaches the raw bench photo, which sits outside the served folders', () => {
  const raw = join(dirname(fileURLToPath(import.meta.url)), '..', 'bench');
  const paths = ['/stage/../bench/source.jpg', '/stage/%2E%2E/bench/source.jpg', '/stage/..%2Fbench%2Fsource.jpg', '/print/../bench/source.jpg', '/stage/bench/%C5%BFource.jpg', '/stage/bench/SOURCE.JPG', '/stage//../bench/source.jpg'];
  for (const path of paths) {
    const file = staticFile(path);
    assert.ok(file === null || file === false || !file.toLowerCase().startsWith(raw.toLowerCase()), `${path} -> ${file}`);
  }
  assert.equal(staticFile('/link/status'), null);
});

test('the raw photo route answers this laptop only, and says when there is no photo yet', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'bench-src-'));
  const files = { scan: join(dir, 'bench-scan.js'), photos: dir, source: join(dir, 'source.jpg') };
  const server = await startServer({ port: 0, log: () => {}, benchFiles: files, sync: () => null });
  t.after(() => new Promise((r) => (server.closeAllConnections?.(), server.close(r), rmSync(dir, { recursive: true, force: true }))));
  const url = `http://localhost:${server.address().port}/bench/source.jpg`;
  assert.equal((await fetch(url)).status, 404);
  writeFileSync(files.source, Buffer.from([0xff, 0xd8, 0xff, 9]));
  const got = await fetch(url);
  assert.deepEqual([got.status, got.headers.get('content-type'), [...new Uint8Array(await got.arrayBuffer())]], [200, 'image/jpeg', [0xff, 0xd8, 0xff, 9]]);
  assert.equal((await fetch(url, { headers: { origin: 'http://evil.example' } })).status, 404);
});
