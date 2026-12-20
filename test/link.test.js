// test/link.test.js
// Glasses link: re-sends the current screen when the laptop comes back, and stops polling when told to.

import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createLink } from '../glasses/lib/caps/link.js';

let calls;
let answer;
let streams;
const flush = () => new Promise((r) => setImmediate(r));

class FakeEventSource {
  constructor(url) {
    this.url = url;
    streams.push(this);
  }
  close() {
    this.closed = true;
  }
}

beforeEach(() => {
  calls = [];
  streams = [];
  answer = () => ({ ok: true, status: 200, json: async () => [] });
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url, method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null });
    const a = answer(url);
    if (a instanceof Error) throw a;
    return a;
  };
  mock.timers.enable({ apis: ['setTimeout'] });
});
afterEach(() => {
  mock.timers.reset();
  delete globalThis.fetch;
  delete globalThis.EventSource;
});

function setup() {
  const settings = { get: (k) => (k === 'link' ? 'on' : null) };
  const commands = [];
  const link = createLink({ settings, log: () => {}, url: 'http://laptop:8787', onCommand: (c) => commands.push(c) });
  return { link, commands };
}
const posts = () => calls.filter((c) => c.method === 'POST');

test('when the command stream opens, the current screen is sent again', async () => {
  globalThis.EventSource = FakeEventSource;
  const { link } = setup();
  link.publish({ state: { n: 1 } });
  mock.timers.tick(200);
  await flush();
  assert.equal(posts().length, 1);
  link.sync();
  streams[0].onopen();
  mock.timers.tick(200);
  await flush();
  assert.equal(posts().length, 2);
  assert.deepEqual(posts()[1].body.snapshot, { state: { n: 1 } });
});

test('the screen is sent again once per outage, not on every poll', async () => {
  const ok = () => ({ ok: true, status: 200, json: async () => [] });
  const pollOnce = async () => {
    mock.timers.tick(1300);
    await flush();
    mock.timers.tick(200);
    await flush();
  };
  const { link } = setup();
  link.publish({ state: { n: 7 } });
  mock.timers.tick(200);
  await flush();
  assert.equal(posts().length, 1);
  link.sync();
  await pollOnce();
  assert.equal(posts().length, 2);
  await pollOnce();
  await pollOnce();
  assert.equal(posts().length, 2);
  answer = () => new Error('offline');
  await pollOnce();
  assert.equal(posts().length, 2);
  answer = ok;
  await pollOnce();
  assert.equal(posts().length, 3);
  assert.deepEqual(posts().at(-1).body.snapshot, { state: { n: 7 } });
});

test('stopping while a poll is in flight ends polling', async () => {
  let release;
  answer = (url) => (url.includes('/link/poll') ? { ok: true, status: 200, json: () => new Promise((r) => (release = () => r([]))) } : { ok: true, status: 200, json: async () => [] });
  const { link } = setup();
  link.sync();
  mock.timers.tick(1300);
  await flush();
  const polls = () => calls.filter((c) => c.url.includes('/link/poll')).length;
  assert.equal(polls(), 1);
  link.stop();
  release();
  await flush();
  mock.timers.tick(10_000);
  await flush();
  assert.equal(polls(), 1);
});

test('a poll still in flight when the link stops neither posts nor polls again', async () => {
  for (const outcome of ['answers', 'fails']) {
    calls = [];
    let settle;
    answer = (url) => (url.includes('/link/poll') ? new Promise((res, rej) => (settle = () => (outcome === 'answers' ? res({ ok: true, status: 200, json: async () => [] }) : rej(new Error('offline'))))) : { ok: true, status: 200, json: async () => [] });
    const { link } = setup();
    link.publish({ state: { n: 3 } });
    link.sync();
    mock.timers.tick(1300);
    await flush();
    const before = calls.length;
    link.stop();
    settle();
    await flush();
    mock.timers.tick(10_000);
    await flush();
    assert.equal(calls.length, before, outcome);
  }
});

test('an old command stream that errors after a new one opened does not start polling', async () => {
  globalThis.EventSource = FakeEventSource;
  const { link } = setup();
  link.sync();
  link.sync();
  streams[0].onerror();
  mock.timers.tick(5000);
  await flush();
  assert.equal(calls.filter((c) => c.url.includes('/link/poll')).length, 0);
});

test('commands are handed over once, in order', async () => {
  answer = (url) => (url.includes('/link/poll') ? { ok: true, status: 200, json: async () => [{ id: 5, command: { type: 'nod' } }, { id: 6, command: { type: 'tap' } }, { id: 5, command: { type: 'nod' } }] } : { ok: true, status: 200, json: async () => [] });
  const { link, commands } = setup();
  link.sync();
  mock.timers.tick(1300);
  await flush();
  assert.deepEqual(commands.map((c) => c.type), ['nod', 'tap']);
});

function setupWithLogs() {
  const settings = { get: (k) => (k === 'link' ? 'on' : null) };
  const lines = [];
  const listeners = new Set();
  const add = (text) => {
    lines.push({ t: lines.length, tag: 'vision', text });
    for (const fn of listeners) fn(lines.at(-1));
  };
  const link = createLink({
    settings,
    log: () => {},
    url: 'http://laptop:8787',
    onCommand: () => {},
    logs: (n) => lines.slice(-n),
    onLog: (fn) => listeners.add(fn),
  });
  return { link, add };
}

test('each posted screen carries the recent debug log lines', async () => {
  const { link, add } = setupWithLogs();
  add('answer in 3100 ms');
  link.publish({ state: { n: 1 } });
  mock.timers.tick(200);
  await flush();
  assert.deepEqual(posts()[0].body.snapshot.state, { n: 1 });
  assert.deepEqual(posts()[0].body.snapshot.logs.map((l) => l.text), ['answer in 3100 ms']);
});

test('a log line after the screen was sent re-sends the screen with the new line', async () => {
  globalThis.EventSource = FakeEventSource;
  const { link, add } = setupWithLogs();
  link.sync();
  streams[0].onopen();
  link.publish({ state: { n: 2 } });
  mock.timers.tick(200);
  await flush();
  assert.equal(posts().length, 1);
  add('late answer in 5200 ms');
  mock.timers.tick(200);
  await flush();
  assert.equal(posts().length, 2);
  assert.deepEqual(posts()[1].body.snapshot.state, { n: 2 });
  assert.equal(posts()[1].body.snapshot.logs.at(-1).text, 'late answer in 5200 ms');
});

test('a log line while the laptop is unreachable sends nothing', async () => {
  const { link, add } = setupWithLogs();
  link.publish({ state: { n: 3 } });
  mock.timers.tick(200);
  await flush();
  const before = posts().length;
  link.stop();
  add('answer in 900 ms');
  mock.timers.tick(10_000);
  await flush();
  assert.equal(posts().length, before);
});

test('a log line before any screen exists sends nothing', async () => {
  globalThis.EventSource = FakeEventSource;
  const { link, add } = setupWithLogs();
  link.sync();
  streams[0].onopen();
  add('page load');
  mock.timers.tick(1000);
  await flush();
  assert.equal(posts().length, 0);
});
