// core/test/bench.test.js
// The bench scan: each container in the prepared photo gets the verdict checking it would get, decided once when
// the scan runs, plus the voice command, the spoken line and the verdict wording on the lens and the big screen.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState, reduce, OUTCOME_CODES } from '../rules.js';
import { parseUtterance, BOOST_PHRASES } from '../intent.js';
import { present } from '../present.js';
import { benchVerdict } from '../view.js';

const T0 = new Date(2026, 11, 17, 10, 40, 10).getTime();

function play(actions, start = createState()) {
  let state = start;
  let last = null;
  actions.forEach((a, i) => {
    const r = reduce(state, { at: T0 + i * 1000, ...a });
    state = r.state;
    last = r.outcome;
  });
  return { state, last };
}

const lock = { type: 'lock' };
const scan = (codes, scanId = 'scan-1') => ({ type: 'benchScan', scanId, codes });
const BENCH = ['S-101|T1', 'S-102|T2', 'S-207|T3', 'S-102|T4', 'S-999|T7'];
const brief = (t) => [t.sampleId, t.tag, t.kind, t.well ?? t.run ?? null, (t.also || []).join(',')];

test('each tube gets the verdict a check would give it, in photo order, with one sample ID on two tubes flagged on both', () => {
  const { state, last } = play([scan(BENCH)]);
  assert.deepEqual(state.bench.tubes.map(brief), [
    ['S-101', 'T1', 'ok', 'A1', ''],
    ['S-102', 'T2', 'same-id', 'A2', 'T4'],
    ['S-207', 'T3', 'wrong-run', 13, ''],
    ['S-102', 'T4', 'same-id', 'A2', 'T2'],
    ['S-999', 'T7', 'no-record', null, ''],
  ]);
  assert.deepEqual(state.bench.tubes.map((t) => t.i), [0, 1, 2, 3, 4]);
  assert.deepEqual([state.bench.forRun, state.bench.toCheck, state.bench.scanId, state.bench.at], [1, 4, 'scan-1', T0]);
  assert.deepEqual(last, { at: T0, code: 'bench-scanned', total: 5, forRun: 1, toCheck: 4, scanId: 'scan-1' });
  assert.deepEqual(state.log.at(-1), last);
});

test('a scan mid-run sees tubes already loaded and control tubes as already in their wells', () => {
  const { state } = play([lock, { type: 'check', codes: ['S-101|T1'], ai: false }, { type: 'confirm', well: 'A1', via: 'voice' }, scan(['S-101|T1', 'CL-12', 'S-102|T2'])]);
  assert.deepEqual(state.bench.tubes.map(brief), [
    ['S-101', 'T1', 'duplicate', 'A1', ''],
    ['CL-12', null, 'duplicate', 'H11', ''],
    ['S-102', 'T2', 'ok', 'A2', ''],
  ]);
  assert.deepEqual([state.bench.forRun, state.bench.toCheck], [1, 2]);
});

test('anything that is not a sample label is unreadable, never guessed', () => {
  const { state } = play([scan([null, '', 'HELLO', 'S-101|X9', 'S-101|T1|T2', 42, 's-102|t2 ', 'S-101'])]);
  assert.deepEqual(state.bench.tubes.map(brief), [
    [null, null, 'unreadable', null, ''],
    [null, null, 'unreadable', null, ''],
    [null, null, 'unreadable', null, ''],
    [null, null, 'unreadable', null, ''],
    [null, null, 'unreadable', null, ''],
    [null, null, 'unreadable', null, ''],
    ['S-102', 'T2', 'ok', 'A2', ''],
    ['S-101', null, 'ok', 'A1', ''],
  ]);
  assert.deepEqual([state.bench.forRun, state.bench.toCheck], [2, 6]);
});

test('the same code twice, and a wrong-run sample twice, are flagged on every copy', () => {
  const same = play([scan(['S-101|T1', 'S-101|T1'])]).state;
  assert.deepEqual(same.bench.tubes.map(brief), [
    ['S-101', 'T1', 'same-id', 'A1', 'T1'],
    ['S-101', 'T1', 'same-id', 'A1', 'T1'],
  ]);
  const wrong = play([scan(['S-207|T3', 'S-207', 'S-102|T2'])]).state;
  assert.deepEqual(wrong.bench.tubes.map(brief), [
    ['S-207', 'T3', 'wrong-run', 13, '?'],
    ['S-207', null, 'wrong-run', 13, 'T3'],
    ['S-102', 'T2', 'ok', 'A2', ''],
  ]);
});

test('an empty scan, or one with no list at all, finds no tubes', () => {
  for (const codes of [[], undefined, 'S-101|T1']) {
    const { state, last } = play([scan(codes)]);
    assert.deepEqual([last.code, last.total, state.bench.tubes.length, state.bench.toCheck], ['bench-scanned', 0, 0, 0], String(codes));
  }
});

test('the scan runs before or after the run starts, and is refused with a tube in hand, during a STOP and after sign-off', () => {
  assert.equal(play([scan(BENCH)]).last.code, 'bench-scanned');
  assert.equal(play([lock, scan(BENCH)]).last.code, 'bench-scanned');
  const inHand = play([lock, { type: 'check', codes: ['S-102|T2'], ai: false }, scan(BENCH)]);
  assert.deepEqual([inHand.last.code, inHand.last.sampleId, inHand.last.well, inHand.state.bench], ['tube-in-hand', 'S-102', 'A2', null]);
  const stopped = play([lock, { type: 'check', codes: ['S-207|T3'], ai: false }, scan(BENCH)]);
  assert.deepEqual([stopped.last.code, stopped.state.bench], ['stop-active', null]);
  const loads = ['S-101|T1', 'S-102|T2'].flatMap((c) => [{ type: 'check', codes: [c], ai: false }, { type: 'confirm', well: null, via: 'tap' }]);
  const done = play([lock, ...loads, { type: 'finish' }, scan(BENCH)]);
  assert.deepEqual([done.last.code, done.state.bench], ['verified-already', null]);
});

test('the verdicts are the scan\'s record: loading a tube later does not rewrite them, and a new scan replaces them', () => {
  const { state } = play([scan(BENCH), lock, { type: 'check', codes: ['S-101|T1'], ai: false }, { type: 'confirm', well: 'A1', via: 'voice' }]);
  assert.deepEqual(brief(state.bench.tubes[0]), ['S-101', 'T1', 'ok', 'A1', '']);
  const again = play([scan(['S-101|T1'], 'scan-2')], state).state;
  assert.deepEqual([again.bench.scanId, again.bench.tubes.map(brief)], ['scan-2', [['S-101', 'T1', 'duplicate', 'A1', '']]]);
});

test('a reset clears the scan', () => {
  assert.equal(createState().bench, null);
});

test('the scan never changes the run itself', () => {
  const before = play([lock]).state;
  const after = play([scan(BENCH)], before).state;
  for (const key of ['locked', 'wells', 'controls', 'target', 'stop', 'setAside', 'verified']) assert.deepEqual(after[key], before[key], key);
});

test('the new outcome codes are listed', () => {
  for (const code of ['bench-scanned', 'tube-in-hand']) assert.ok(OUTCOME_CODES.includes(code), code);
});

test('"scan bench" and its variants start a bench scan; "scan" alone still checks a tube', () => {
  for (const said of ['scan bench', 'Scan the bench.', 'bench scan', 'scan my bench', 'scan the rack', 'scan rack', 'check the bench', 'scan benches']) {
    assert.deepEqual(parseUtterance(said), { type: 'benchScan' }, said);
  }
  for (const said of ['scan', 'scan tube', 'check']) assert.deepEqual(parseUtterance(said), { type: 'check' }, said);
  for (const said of ['bench', 'scan the bench and start run', 'bench three']) assert.equal(parseUtterance(said), null, said);
  assert.ok(BOOST_PHRASES.includes('scan bench'));
  assert.ok(BOOST_PHRASES.includes('bench scan'));
});

test('the glasses say what the scan found, and nothing they say is a command', () => {
  const s = createState();
  const lines = [
    [{ code: 'bench-scanned', total: 4, forRun: 1, toCheck: 3 }, "I see four containers. One's ready for Practical 12, three need a closer look.", 'Bench scan: 4 containers, 1 for Practical 12, 3 to check'],
    [{ code: 'bench-scanned', total: 4, forRun: 4, toCheck: 0 }, 'I see four containers, all ready for Practical 12.', 'Bench scan: 4 containers, 4 for Practical 12, 0 to check'],
    [{ code: 'bench-scanned', total: 1, forRun: 0, toCheck: 1 }, 'I see one container. None are ready for Practical 12, one needs a closer look.', 'Bench scan: 1 container, 0 for Practical 12, 1 to check'],
    [{ code: 'bench-scanned', total: 0, forRun: 0, toCheck: 0 }, "I don't see any containers on the bench.", 'Bench scan: nothing found'],
    [{ code: 'bench-scanned', total: 23, forRun: 20, toCheck: 3 }, 'I see 23 containers. 20 are ready for Practical 12, three need a closer look.', 'Bench scan: 23 containers, 20 for Practical 12, 3 to check'],
  ];
  for (const [o, speak, log] of lines) {
    const p = present(o, s);
    assert.deepEqual([p.speak, p.log], [speak, log], JSON.stringify(o));
    assert.equal(parseUtterance(p.speak), null, p.speak);
  }
  const refused = present({ code: 'tube-in-hand', sampleId: 'S-102', well: 'A2' }, s);
  assert.deepEqual([refused.notice, refused.tone], ['FINISH OR SET ASIDE THIS ONE FIRST', 'warn']);
  assert.equal(parseUtterance(refused.speak), null);
});

test('each verdict has a short form for the lens and a long one for the big screen', () => {
  const run = 12;
  const v = (t) => {
    const r = benchVerdict(t, run);
    return [r.short, r.long, r.ok];
  };
  assert.deepEqual(v({ kind: 'ok', well: 'A1' }), ['A1', 'PRACTICAL 12 · WELL A1', true]);
  assert.deepEqual(v({ kind: 'wrong-run', run: 13 }), ['PRAC 13', 'PRACTICAL 13 · NOT THIS ONE', false]);
  assert.deepEqual(v({ kind: 'no-record' }), ['UNKNOWN', 'NO RECORD IN ANY PRACTICAL', false]);
  assert.deepEqual(v({ kind: 'duplicate', well: 'H11' }), ['IN H11', 'ALREADY IN H11', false]);
  assert.deepEqual(v({ kind: 'same-id', well: 'A2', sampleId: 'S-102', also: ['T4'] }), ['2 COPIES', 'SAME ID ON 2 CONTAINERS · CHECK BOTH', false]);
  assert.deepEqual(v({ kind: 'same-id', well: 'A2', sampleId: 'S-102', also: ['T4', 'T9'] }), ['3 COPIES', 'SAME ID ON 3 CONTAINERS · CHECK ALL', false]);
  assert.deepEqual(v({ kind: 'unreadable' }), ['NO READ', 'UNREADABLE · CHECK BY HAND', false]);
  assert.deepEqual(v({ kind: 'mystery' }), ['?', 'CHECK BY HAND', false]);
});
