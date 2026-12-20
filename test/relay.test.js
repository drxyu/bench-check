// test/relay.test.js
// Stage relay: command ids keep rising across a restart, and the glasses only get recent commands.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextCommandId, freshCommands, startServer } from '../tools/stage-server.js';

test('command ids rise even when the clock does not move or the relay restarts', () => {
  assert.equal(nextCommandId(0, 1_700_000_000_000), 1_700_000_000_000);
  assert.equal(nextCommandId(1_700_000_000_000, 1_700_000_000_000), 1_700_000_000_001);
  assert.equal(nextCommandId(1_700_000_000_005, 1_700_000_000_002), 1_700_000_000_006);
});

test('the glasses get only commands after the last one they saw and under five seconds old', () => {
  const now = 1_000_000;
  const list = [
    { id: 1, at: now - 6000, command: { type: 'reset' } },
    { id: 2, at: now - 5001, command: { type: 'check' } },
    { id: 3, at: now - 5000, command: { type: 'nod' } },
    { id: 4, at: now - 10, command: { type: 'tap' } },
  ];
  assert.deepEqual(freshCommands(list, 0, now).map((m) => m.id), [3, 4]);
  assert.deepEqual(freshCommands(list, 3, now).map((m) => m.id), [4]);
  assert.deepEqual(freshCommands(list, 4, now), []);
});

test('a poll through the real relay skips commands older than five seconds', async (t) => {
  let clock = 1_800_000_000_000;
  const server = await startServer({ port: 0, log: () => {}, now: () => clock });
  t.after(() => new Promise((r) => (server.closeAllConnections?.(), server.close(r))));
  const base = `http://127.0.0.1:${server.address().port}`;
  await post(base, { type: 'reset' });
  clock += 6000;
  await post(base, { type: 'nod' });
  const got = await (await fetch(`${base}/link/poll?after=0`)).json();
  assert.deepEqual(got.map((m) => m.command.type), ['nod']);
});

async function post(base, command) {
  const res = await fetch(`${base}/link/command`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ command }) });
  return (await res.json()).id;
}

test('a restarted relay keeps numbering above what the glasses already saw, and polls skip old commands', async (t) => {
  const quiet = { log: () => {} };
  const closeLater = (server) => t.after(() => new Promise((r) => (server.listening ? (server.closeAllConnections?.(), server.close(r)) : r())));
  const a = await startServer({ port: 0, ...quiet });
  closeLater(a);
  const baseA = `http://127.0.0.1:${a.address().port}`;
  const first = await post(baseA, { type: 'reset' });
  const polled = await (await fetch(`${baseA}/link/poll?after=0`)).json();
  assert.deepEqual(polled.map((m) => m.command.type), ['reset']);
  await new Promise((r) => a.close(r));

  const b = await startServer({ port: 0, ...quiet });
  closeLater(b);
  const baseB = `http://127.0.0.1:${b.address().port}`;
  const second = await post(baseB, { type: 'nod' });
  assert.ok(second > first, `${second} > ${first}`);
  const after = await (await fetch(`${baseB}/link/poll?after=${first}`)).json();
  assert.deepEqual(after.map((m) => m.command.type), ['nod']);
  const status = await (await fetch(`${baseB}/link/status`)).json();
  assert.ok(Array.isArray(status.lan));
});
