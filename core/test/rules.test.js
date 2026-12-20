// core/test/rules.test.js
// Run rules: every outcome a check, confirm, set aside, label read or finish can produce.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState, reduce, OUTCOME_CODES, missingWells } from '../rules.js';

const T0 = new Date(2026, 11, 17, 10, 40, 30).getTime();
let clock = T0;
const at = () => (clock += 1000);

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o)) deepFreeze(v);
  }
  return o;
}

/** Applies actions in order on frozen states (proves reduce never mutates) and returns every outcome. */
function play(actions, start = createState()) {
  let state = deepFreeze(start);
  const outcomes = [];
  for (const a of actions) {
    const r = reduce(state, { at: at(), ...a });
    outcomes.push(r.outcome);
    state = deepFreeze(r.state);
  }
  return { state, outcomes, last: outcomes[outcomes.length - 1] };
}

const lock = { type: 'lock' };
const check = (code, extra = {}) => ({ type: 'check', codes: code === null ? [] : [].concat(code), ai: false, ...extra });
const confirm = (well = null, via = 'voice') => ({ type: 'confirm', well, via });

test('a new state is not locked and has two live wells plus preloaded references', () => {
  const s = createState();
  assert.equal(s.locked, false);
  assert.deepEqual(s.wells.map((w) => [w.well, w.sampleId, w.status]), [
    ['A1', 'S-101', 'pending'],
    ['A2', 'S-102', 'pending'],
  ]);
  assert.deepEqual(s.controls.map((c) => [c.well, c.sampleId]), [['H11', 'CL-12'], ['H12', 'SO-12']]);
});

test('nothing works before the run is locked', () => {
  const { outcomes } = play([check('S-101|T1'), confirm('A1'), { type: 'finish' }, { type: 'setAside' }]);
  assert.deepEqual(outcomes.map((o) => o.code), ['not-locked', 'not-locked', 'not-locked', 'not-locked']);
});

test('lock once', () => {
  const { outcomes, state } = play([lock, lock]);
  assert.deepEqual(outcomes.map((o) => o.code), ['run-locked', 'already-locked']);
  assert.equal(state.locked, true);
});

test('a tube on the run gets its well', () => {
  const { last, state } = play([lock, check('S-102|T2')]);
  assert.equal(last.code, 'target');
  assert.equal(last.well, 'A2');
  assert.equal(last.sampleId, 'S-102');
  assert.equal(last.tag, 'T2');
  assert.deepEqual(state.target && [state.target.sampleId, state.target.well, state.target.labelCheck], ['S-102', 'A2', 'off']);
});

test('with the AI check on, the label check starts pending', () => {
  const { state } = play([lock, check('S-102|T2', { ai: true })]);
  assert.equal(state.target.labelCheck, 'pending');
});

test('a tube from another run is a STOP and clears the target', () => {
  const { last, state } = play([lock, check('S-101|T1'), check('S-207|T3')]);
  assert.equal(last.code, 'wrong-run');
  assert.equal(last.run, 13);
  assert.equal(state.target, null);
  assert.deepEqual([state.stop.reason, state.stop.sampleId, state.stop.tag], ['wrong-run', 'S-207', 'T3']);
});

test('a Practical 11 bottle is a STOP too', () => {
  assert.equal(play([lock, check('S-107')]).last.run, 11);
});

test('a code with no record is a STOP', () => {
  const { last, state } = play([lock, check('S-999|T7')]);
  assert.equal(last.code, 'no-record');
  assert.equal(state.stop.reason, 'no-record');
});

test('a stray barcode is not a sample and changes nothing', () => {
  const before = play([lock, check('S-101|T1')]).state;
  const r = reduce(before, { type: 'check', codes: ['HELLO'], at: at() });
  assert.equal(r.outcome.code, 'not-sample');
  assert.deepEqual(r.state.target, before.target);
  assert.equal(r.state.stop, null);
});

test('no read and two codes give no decision and keep the target', () => {
  const s = play([lock, check('S-101|T1')]).state;
  const none = reduce(s, { type: 'check', codes: [], at: at() });
  assert.equal(none.outcome.code, 'no-read');
  assert.equal(none.state.target.sampleId, 'S-101');
  const two = reduce(s, { type: 'check', codes: ['S-101|T1', 'S-102|T2'], at: at() });
  assert.equal(two.outcome.code, 'two-codes');
  assert.equal(two.state.target.sampleId, 'S-101');
});

test('a sample already loaded is a STOP naming its well', () => {
  const { last } = play([lock, check('S-101|T1'), confirm('A1'), check('S-101|T1')]);
  assert.equal(last.code, 'duplicate');
  assert.equal(last.well, 'A1');
});

test('a preloaded control is a STOP naming its well', () => {
  const { last } = play([lock, check('CL-12')]);
  assert.equal(last.code, 'duplicate');
  assert.equal(last.well, 'H11');
});

test('checking during a STOP is refused and the STOP stays', () => {
  const { last, state } = play([lock, check('S-207|T3'), check('S-101|T1')]);
  assert.equal(last.code, 'stop-active');
  assert.equal(state.stop.sampleId, 'S-207');
  assert.equal(state.target, null);
});

test('set aside clears the STOP and records the tube', () => {
  const { last, state } = play([lock, check('S-207|T3'), { type: 'setAside' }]);
  assert.equal(last.code, 'set-aside');
  assert.equal(last.sampleId, 'S-207');
  assert.equal(state.stop, null);
  assert.deepEqual(state.setAside.map((x) => [x.sampleId, x.tag, x.reason]), [['S-207', 'T3', 'wrong-run']]);
});

test('set aside with a target and no STOP drops the target', () => {
  const { last, state } = play([lock, check('S-101|T1'), { type: 'setAside' }]);
  assert.equal(last.code, 'target-cleared');
  assert.equal(state.target, null);
  assert.deepEqual(state.setAside, []);
});

test('set aside with nothing to set aside', () => {
  assert.equal(play([lock, { type: 'setAside' }]).last.code, 'nothing-to-set-aside');
});

test('confirm needs a checked tube', () => {
  assert.equal(play([lock, confirm('A2')]).last.code, 'no-target');
  assert.equal(play([lock, confirm(null, 'nod')]).last.code, 'no-target');
});

test('confirming the wrong well is refused and the target stays', () => {
  const { last, state } = play([lock, check('S-101|T1'), confirm('A2')]);
  assert.equal(last.code, 'wrong-well');
  assert.equal(last.said, 'A2');
  assert.equal(last.well, 'A1');
  assert.equal(state.target.well, 'A1');
  assert.equal(state.wells[0].status, 'pending');
});

test('confirm by voice, nod or tap fills the target well', () => {
  for (const [well, via] of [['A1', 'voice'], [null, 'voice'], [null, 'nod'], [null, 'tap']]) {
    const { last, state } = play([lock, check('S-101|T1'), confirm(well, via)]);
    assert.equal(last.code, 'confirmed', via);
    assert.equal(last.well, 'A1');
    assert.equal(last.via, via);
    assert.equal(last.done, 1);
    assert.equal(last.total, 2);
    assert.equal(last.allDone, false);
    assert.equal(state.target, null);
    assert.deepEqual([state.wells[0].status, state.wells[0].via, state.wells[0].tag], ['done', via, 'T1']);
    assert.equal(typeof state.wells[0].at, 'number');
  }
});

test('confirm waits for a pending label check', () => {
  const { last, state } = play([lock, check('S-101|T1', { ai: true }), confirm('A1')]);
  assert.equal(last.code, 'label-pending');
  assert.equal(state.wells[0].status, 'pending');
});

test('label read that matches lets the confirm through', () => {
  const { outcomes, state } = play([
    lock,
    check('S-101|T1', { ai: true }),
    { type: 'label', sampleId: 'S-101', tag: 'T1', handwriting: 'S-101' },
    confirm('A1'),
  ]);
  assert.deepEqual(outcomes.slice(2).map((o) => o.code), ['label-ok', 'confirmed']);
  assert.equal(state.wells[0].labelCheck, 'match');
});

test('label read that disagrees is a STOP with both values', () => {
  const { last, state } = play([
    lock,
    check('S-102|T4', { ai: true }),
    { type: 'label', sampleId: 'S-102', tag: 'T4', handwriting: 'S-108' },
  ]);
  assert.equal(last.code, 'label-conflict');
  assert.deepEqual([last.printed, last.handwriting], ['S-102', 'S-108']);
  assert.equal(state.target, null);
  assert.deepEqual([state.stop.reason, state.stop.printed, state.stop.handwriting], ['label-conflict', 'S-102', 'S-108']);
});

test('handwriting is normalized before comparing', () => {
  for (const hw of ['s 108', 'S108', ' S-108 ', 's-108']) {
    const { last } = play([lock, check('S-102|T4', { ai: true }), { type: 'label', sampleId: 'S-102', tag: 'T4', handwriting: hw }]);
    assert.equal(last.code, 'label-conflict', hw);
    assert.equal(last.handwriting, 'S-108', hw);
  }
  const same = play([lock, check('S-102|T2', { ai: true }), { type: 'label', sampleId: 'S-102', tag: 'T2', handwriting: 's102' }]);
  assert.equal(same.last.code, 'label-ok');
});

test('an unreadable label never stops and never approves: confirm is allowed and flagged', () => {
  for (const hw of [null, '', 'S-1O8', 'smudge', 'S-108 or S-102']) {
    const { outcomes, state } = play([
      lock,
      check('S-102|T2', { ai: true }),
      { type: 'label', sampleId: 'S-102', tag: 'T2', handwriting: hw },
      confirm('A2'),
    ]);
    assert.deepEqual(outcomes.slice(2).map((o) => o.code), ['label-unsure', 'confirmed'], String(hw));
    assert.equal(state.wells[1].labelCheck, 'unsure');
  }
});

test('a label read for another tube is stale and ignored', () => {
  const s = play([lock, check('S-101|T1', { ai: true })]).state;
  for (const a of [
    { sampleId: 'S-102', tag: 'T2' },
    { sampleId: 'S-101', tag: 'T9' },
  ]) {
    const r = reduce(s, { type: 'label', handwriting: 'S-999', at: at(), ...a });
    assert.equal(r.outcome.code, 'label-stale');
    assert.equal(r.state.target.labelCheck, 'pending');
    assert.equal(r.state.stop, null);
  }
});

test('a label read after the well is confirmed is stale', () => {
  const { last } = play([
    lock,
    check('S-101|T1', { ai: true }),
    { type: 'labelTimeout', sampleId: 'S-101', tag: 'T1' },
    confirm('A1'),
    { type: 'label', sampleId: 'S-101', tag: 'T1', handwriting: 'S-108' },
  ]);
  assert.equal(last.code, 'label-stale');
});

test('label timeout lets the confirm through and is recorded', () => {
  const { outcomes, state } = play([
    lock,
    check('S-101|T1', { ai: true }),
    { type: 'labelTimeout', sampleId: 'S-101', tag: 'T1' },
    { type: 'labelTimeout', sampleId: 'S-101', tag: 'T1' },
    confirm(null, 'nod'),
  ]);
  assert.deepEqual(outcomes.slice(2).map((o) => o.code), ['label-skipped', 'label-stale', 'confirmed']);
  assert.equal(state.wells[0].labelCheck, 'skipped');
});

test('checking the same tube again keeps its label check', () => {
  const { last, state } = play([
    lock,
    check('S-101|T1', { ai: true }),
    { type: 'label', sampleId: 'S-101', tag: 'T1', handwriting: 'S-101' },
    check('S-101|T1', { ai: true }),
  ]);
  assert.equal(last.code, 'target');
  assert.equal(last.repeat, true);
  assert.equal(state.target.labelCheck, 'match');
});

test('checking a different tube replaces the target', () => {
  const { last, state } = play([lock, check('S-101|T1'), check('S-102|T2')]);
  assert.equal(last.code, 'target');
  assert.equal(last.replaced, 'S-101');
  assert.equal(state.target.well, 'A2');
});

test('finish lists what is missing', () => {
  const { last, state } = play([lock, check('S-101|T1'), confirm('A1'), { type: 'finish' }]);
  assert.equal(last.code, 'finish-refused');
  assert.deepEqual(last.missing, ['A2']);
  assert.deepEqual(missingWells(state), ['A2']);
  assert.equal(state.verified, null);
});

test('finish is refused during a STOP', () => {
  assert.equal(play([lock, check('S-207|T3'), { type: 'finish' }]).last.code, 'stop-active');
});

const fullRun = [
  lock,
  check('S-101|T1'), confirm('A1'),
  check('S-207|T3'), { type: 'setAside' },
  check('S-102|T2'), confirm(null, 'nod'),
];

test('finish after every well verifies the run', () => {
  const { last, state } = play([...fullRun, { type: 'finish' }]);
  assert.equal(last.code, 'verified');
  assert.deepEqual([last.done, last.total, last.stopped, last.by], [2, 2, 1, 'JS']);
  assert.equal(typeof state.verified.at, 'number');
  assert.equal(state.verified.by, 'JS');
});

test('the last confirm says all done', () => {
  assert.equal(play(fullRun).last.allDone, true);
});

test('after verification everything is refused', () => {
  const { outcomes } = play([...fullRun, { type: 'finish' }, check('S-101|T1'), confirm('A1'), { type: 'finish' }, { type: 'setAside' }]);
  assert.deepEqual(outcomes.slice(-4).map((o) => o.code), ['verified-already', 'verified-already', 'verified-already', 'verified-already']);
});

test('repeat changes nothing and is not logged', () => {
  const s = play([lock, check('S-101|T1')]).state;
  const r = reduce(s, { type: 'repeat', at: at() });
  assert.equal(r.outcome.code, 'repeat');
  assert.equal(r.state, s);
});

test('unknown actions are reported, not thrown', () => {
  const s = createState();
  const r = reduce(s, { type: 'explode', at: at() });
  assert.equal(r.outcome.code, 'unknown-action');
  assert.equal(r.state, s);
});

test('every logged outcome gets a log entry and bumps seq', () => {
  const { state, outcomes } = play([lock, check(null), check('S-101|T1'), confirm('A2'), confirm('A1')]);
  assert.equal(state.log.length, outcomes.length);
  assert.equal(state.seq, outcomes.length);
  assert.deepEqual(state.log.map((e) => e.code), ['run-locked', 'no-read', 'target', 'wrong-well', 'confirmed']);
  assert.ok(state.log.every((e) => typeof e.at === 'number'));
});

test('OUTCOME_CODES lists every code the tests saw', () => {
  for (const code of ['run-locked', 'already-locked', 'not-locked', 'verified-already', 'stop-active', 'no-read', 'two-codes', 'not-sample', 'no-record', 'wrong-run', 'duplicate', 'target', 'label-ok', 'label-unsure', 'label-conflict', 'label-stale', 'label-skipped', 'confirmed', 'no-target', 'wrong-well', 'label-pending', 'set-aside', 'target-cleared', 'nothing-to-set-aside', 'verified', 'finish-refused', 'repeat', 'unknown-action']) {
    assert.ok(OUTCOME_CODES.includes(code), code);
  }
});

test('a failed AI read records the label as not checked, with why, and lets the confirm through', () => {
  const { outcomes, state } = play([
    lock,
    check('S-102|T4', { ai: true }),
    { type: 'labelTimeout', sampleId: 'S-102', tag: 'T4', why: 'error' },
    confirm(null, 'tap'),
  ]);
  assert.deepEqual(outcomes.slice(2).map((o) => [o.code, o.why]), [['label-skipped', 'error'], ['confirmed', undefined]]);
  assert.equal(state.wells.find((w) => w.well === 'A2').labelCheck, 'skipped');
  const timedOut = play([lock, check('S-101|T1', { ai: true }), { type: 'labelTimeout', sampleId: 'S-101', tag: 'T1' }]);
  assert.equal(timedOut.last.why, 'timeout');
  const odd = play([lock, check('S-101|T1', { ai: true }), { type: 'labelTimeout', sampleId: 'S-101', tag: 'T1', why: '<b>' }]);
  assert.equal(odd.last.why, 'timeout');
});
