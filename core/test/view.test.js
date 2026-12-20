// core/test/view.test.js
// Lens and plate view models, and the presentation (sound, speech, log) of every outcome.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState, reduce, OUTCOME_CODES } from '../rules.js';
import { lensView, plateView } from '../view.js';
import { present, clock, HELP_LINE } from '../present.js';
import { parseUtterance } from '../intent.js';
import { DEMO_BEATS } from '../script.js';
import { findTube } from '../scenario.js';

const t0 = new Date(2026, 11, 17, 10, 40, 30).getTime();
const VOICE = { voice: true, nod: true };
const QUIET = { voice: false, nod: true };

function after(actions) {
  let s = createState();
  let o = null;
  actions.forEach((a, i) => {
    const r = reduce(s, { at: t0 + i * 1000, ...a });
    s = r.state;
    o = r.outcome;
  });
  return { s, o };
}

test('standby before the run is locked', () => {
  const v = lensView(createState(), { inputs: VOICE });
  assert.equal(v.screen, 'standby');
  assert.match(v.prompt, /START RUN/);
});

test('ready screen shows the step, the two wells and the prompt for the active inputs', () => {
  const { s } = after([{ type: 'lock' }]);
  const v = lensView(s, { inputs: VOICE });
  assert.equal(v.screen, 'ready');
  assert.equal(v.header.run, 'PRACTICAL 12');
  assert.equal(v.step, 'STEP 3 OF 4 · TEST DROPS FROM THE BOTTLES');
  assert.deepEqual(v.wells.map((w) => [w.id, w.status]), [['A1', 'pending'], ['A2', 'pending']]);
  assert.equal(v.progress.text, '0 OF 2');
  assert.match(v.prompt, /SAY "CHECK"/);
  assert.match(lensView(s, { inputs: QUIET }).prompt, /TAP TO CHECK/);
});

test('once every well is done the ready screen asks to finish the run', () => {
  const loads = ['S-101|T1', 'S-102|T2'].flatMap((code) => [{ type: 'check', codes: [code], ai: false }, { type: 'confirm', well: null, via: 'tap' }]);
  const { s } = after([{ type: 'lock' }, ...loads.slice(0, 2)]);
  assert.equal(lensView(s, { inputs: QUIET }).allLoaded, false);
  assert.match(lensView(s, { inputs: QUIET }).prompt, /TAP TO CHECK/);
  const all = after([{ type: 'lock' }, ...loads]).s;
  const v = lensView(all, { inputs: QUIET });
  assert.equal(v.screen, 'ready');
  assert.equal(v.allLoaded, true);
  assert.equal(v.prompt, 'ALL DROPS IN · TAP TO FINISH RUN');
  assert.equal(lensView(all, { inputs: VOICE }).prompt, 'ALL DROPS IN · SAY "FINISH RUN"');
  assert.equal(lensView(createState(), { inputs: QUIET }).allLoaded, false);
});

test('target screen names the reagent, its drops and the well', () => {
  const { s } = after([{ type: 'lock' }, { type: 'check', codes: ['S-102|T2'], ai: true }]);
  const v = lensView(s, { inputs: VOICE });
  assert.equal(v.screen, 'target');
  assert.equal(v.target.well, 'A2');
  assert.equal(v.target.line, 'S-102 · BARIUM CHLORIDE');
  assert.deepEqual([v.target.name, v.target.drops], ['Barium chloride', 2]);
  assert.equal(v.target.labelCheck, 'pending');
  assert.deepEqual(v.wells.map((w) => w.status), ['pending', 'target']);
  const plain = after([{ type: 'lock' }, { type: 'check', codes: ['S-102|T2'], ai: false }]).s;
  assert.equal(lensView(plain, { inputs: VOICE }).prompt, 'SAY "DONE" OR NOD');
  assert.equal(lensView(plain, { inputs: QUIET }).prompt, 'NOD OR TAP WHEN DONE');
  assert.match(lensView(plain, { inputs: VOICE }).prompt, /NOD/);
  assert.doesNotMatch(lensView(plain, { inputs: QUIET }).prompt, /SAY/);
});

test('stop screen for each reason', () => {
  const wrong = lensView(after([{ type: 'lock' }, { type: 'check', codes: ['S-207|T3'] }]).s, { inputs: VOICE });
  assert.equal(wrong.screen, 'stop');
  assert.equal(wrong.stop.title, 'STOP');
  assert.equal(wrong.stop.reason, 'WRONG PRACTICAL: S-207');
  assert.equal(wrong.stop.detail, 'NOT IN PRACTICAL 12 · FOR PRACTICAL 13');
  assert.equal(wrong.stop.warn, 'DO NOT ADD DROPS');
  assert.match(wrong.stop.action, /SET ASIDE/);

  const conflict = lensView(
    after([{ type: 'lock' }, { type: 'check', codes: ['S-102|T4'], ai: true }, { type: 'label', sampleId: 'S-102', tag: 'T4', handwriting: 'S-108' }]).s,
    { inputs: VOICE },
  );
  assert.equal(conflict.stop.reason, 'LABEL CONFLICT');
  assert.equal(conflict.stop.detail, 'BARCODE S-102 · HANDWRITING S-108');

  const dup = lensView(after([{ type: 'lock' }, { type: 'check', codes: ['CL-12'] }]).s, { inputs: VOICE });
  assert.equal(dup.stop.reason, 'ALREADY USED: CL-12');
  assert.equal(dup.stop.detail, 'IN WELL H11');

  const none = lensView(after([{ type: 'lock' }, { type: 'check', codes: ['S-999|T7'] }]).s, { inputs: VOICE });
  assert.equal(none.stop.reason, 'NO RECORD: S-999');
});

test('verified screen', () => {
  const actions = [{ type: 'lock' }];
  for (const [code, well] of [['S-101|T1', 'A1'], ['S-102|T2', 'A2']]) {
    actions.push({ type: 'check', codes: [code] }, { type: 'confirm', well, via: 'voice' });
  }
  actions.push({ type: 'finish' });
  const v = lensView(after(actions).s, { inputs: VOICE });
  assert.equal(v.screen, 'verified');
  assert.equal(v.verified.title, 'PRACTICAL VERIFIED');
  assert.equal(v.verified.wells, '2 OF 2 WELLS');
  assert.equal(v.verified.next, 'NEXT: READ THE COLOURS');
  assert.equal(v.verified.sent, 'SENT TO THE TA');
  assert.equal(v.prompt, 'PLATE P-0012 · TO THE TA');
  assert.equal(v.prompt.includes(v.verified.sent), false);
  assert.deepEqual(v.wells.map((w) => w.status), ['done', 'done']);
});

test('plate view has 96 wells with controls, planned wells, the target and a stopped well', () => {
  const { s } = after([{ type: 'lock' }, { type: 'check', codes: ['S-102|T2'] }]);
  const p = plateView(s);
  assert.equal(p.rows.length, 8);
  assert.ok(p.rows.every((r) => r.wells.length === 12));
  const cell = (id) => p.rows.flatMap((r) => r.wells).find((w) => w.id === id);
  assert.equal(cell('A1').status, 'planned');
  assert.equal(cell('A2').status, 'target');
  assert.equal(cell('A3').status, 'empty');
  const done = plateView(after([{ type: 'lock' }, { type: 'check', codes: ['S-101|T1'] }, { type: 'confirm', well: 'A1', via: 'voice' }]).s);
  assert.equal(done.rows[0].wells[0].status, 'done');
  assert.equal(cell('H11').status, 'control');
  assert.equal(cell('H12').status, 'control');
  assert.equal(cell('B1').status, 'empty');

  const dup = plateView(after([{ type: 'lock' }, { type: 'check', codes: ['S-101|T1'] }, { type: 'confirm', well: 'A1', via: 'voice' }, { type: 'check', codes: ['S-101|T1'] }]).s);
  assert.equal(dup.rows[0].wells[0].status, 'stop');
});

test('every outcome code has a presentation', () => {
  const s = createState();
  for (const code of OUTCOME_CODES) {
    const p = present({ code, at: t0, sampleId: 'S-101', well: 'A1', said: 'A2', run: 13, missing: ['A4'], printed: 'S-102', handwriting: 'S-108', done: 1, total: 4, stopped: 1, by: 'JS' }, s);
    assert.ok(['ok', 'info', 'warn', 'stop'].includes(p.tone), code);
    assert.ok(typeof p.log === 'string' && p.log.length > 0, code);
    assert.ok(p.speak === null || typeof p.speak === 'string', code);
  }
});

test('stops buzz and speak, confirms chime, the sign-off plays the fanfare', () => {
  for (const code of ['wrong-run', 'no-record', 'duplicate', 'label-conflict']) {
    const p = present({ code, sampleId: 'S-207', run: 13, well: 'A1', printed: 'S-102', handwriting: 'S-108' }, createState());
    assert.equal(p.tone, 'stop', code);
    assert.equal(p.sound, 'buzz', code);
    assert.match(p.speak, /^Stop\./, code);
  }
  assert.equal(present({ code: 'confirmed', well: 'A1', done: 1, total: 4 }, createState()).sound, 'chime');
  const v = present({ code: 'verified', done: 4, total: 4, stopped: 2, by: 'JS' }, createState());
  assert.equal(v.sound, 'fanfare');
  assert.equal(v.speak, 'Practical 12 is verified. Nice work.');
});

test('refusals use a low tone and a short lens notice', () => {
  for (const code of ['no-read', 'two-codes', 'no-target', 'wrong-well', 'finish-refused', 'label-pending', 'stop-active']) {
    const p = present({ code, well: 'A1', said: 'A2', missing: ['A4'], done: 3, total: 4 }, createState());
    assert.equal(p.sound, 'low', code);
    assert.ok(p.notice && p.notice.length <= 34, `${code}: ${p.notice}`);
  }
  assert.equal(present({ code: 'finish-refused', missing: ['A4'], done: 3, total: 4 }, createState()).notice, '3 OF 4 DONE · MISSING A4');
});

test('clock formats in a given zone offset, or the runtime zone without one', () => {
  const instant = Date.UTC(2026, 11, 17, 15, 40, 30);
  assert.equal(clock(instant, 300), '10:40:30');
  assert.equal(clock(instant, -345), '21:25:30');
  assert.equal(clock(instant, 0), '15:40:30');
  const local = new Date(instant);
  const pad = (n) => String(n).padStart(2, '0');
  assert.equal(clock(instant), `${pad(local.getHours())}:${pad(local.getMinutes())}:${pad(local.getSeconds())}`);
  assert.equal(clock(undefined, 300), '--:--:--');
});

test('nothing the glasses say aloud parses as a command if the mic hears it', () => {
  const said = new Set([HELP_LINE]);
  for (const code of OUTCOME_CODES) {
    const p = present({ code, at: t0, sampleId: 'S-101', well: 'A1', said: 'A2', run: 13, missing: ['A4'], printed: 'S-102', handwriting: 'S-108', done: 4, total: 4, allDone: true, stopped: 1, by: 'JS' }, createState());
    if (p.speak) said.add(p.speak);
  }
  let s = createState();
  DEMO_BEATS.forEach((beat, i) => {
    const action = beat.tube
      ? { type: 'check', codes: [findTube(beat.tube).code], ai: true }
      : beat.nod
        ? { type: 'confirm', well: null, via: 'nod' }
        : parseUtterance(beat.say) && { ...parseUtterance(beat.say), type: { start: 'lock', confirm: 'confirm', setAside: 'setAside', finish: 'finish' }[parseUtterance(beat.say).type] || parseUtterance(beat.say).type };
    const r = reduce(s, { at: t0 + i * 1000, via: 'voice', ...action });
    s = r.state;
    const p = present(r.outcome, s);
    if (p.speak) said.add(p.speak);
  });
  assert.ok(said.size >= 10, `only ${said.size} lines collected`);
  for (const line of said) assert.equal(parseUtterance(line), null, line);
});

test('the log says why a label was not checked', () => {
  const s = createState();
  assert.equal(present({ code: 'label-skipped', sampleId: 'S-101', why: 'timeout' }, s).log, 'AI label check S-101: timed out, not used');
  assert.equal(present({ code: 'label-skipped', sampleId: 'S-101', why: 'error' }, s).log, 'AI label check S-101: AI unavailable, not used');
  assert.equal(present({ code: 'label-skipped', sampleId: 'S-101' }, s).log, 'AI label check S-101: timed out, not used');
});

test('while the AI reads the label the lens says to wait, and the well is spoken once it clears', () => {
  const pending = after([{ type: 'lock' }, { type: 'check', codes: ['S-101|T1'], ai: true }]);
  assert.equal(lensView(pending.s, { inputs: VOICE }).prompt, 'AI CHECKING LABEL · WAIT');
  assert.equal(lensView(pending.s, { inputs: QUIET }).prompt, 'AI CHECKING LABEL · WAIT');
  assert.equal(present(pending.o, pending.s).speak, null);
  for (const end of [
    { type: 'label', sampleId: 'S-101', tag: 'T1', handwriting: 'S-101' },
    { type: 'label', sampleId: 'S-101', tag: 'T1', handwriting: 'smudge' },
    { type: 'labelTimeout', sampleId: 'S-101', tag: 'T1' },
    { type: 'labelTimeout', sampleId: 'S-101', tag: 'T1', why: 'error' },
  ]) {
    const r = after([{ type: 'lock' }, { type: 'check', codes: ['S-101|T1'], ai: true }, end]);
    assert.equal(present(r.o, r.s).speak, 'Silver nitrate. Three drops into A1.', JSON.stringify(end));
    assert.equal(lensView(r.s, { inputs: VOICE }).prompt, 'SAY "DONE" OR NOD', JSON.stringify(end));
  }
  const noAi = after([{ type: 'lock' }, { type: 'check', codes: ['S-101|T1'], ai: false }]);
  assert.equal(present(noAi.o, noAi.s).speak, 'Silver nitrate. Three drops into A1.');
  const two = after([{ type: 'lock' }, { type: 'check', codes: ['S-102|T2'], ai: false }]);
  assert.equal(present(two.o, two.s).speak, 'Barium chloride. Two drops into A2.');
  const again = after([{ type: 'lock' }, { type: 'check', codes: ['S-101|T1'], ai: false }, { type: 'check', codes: ['S-101|T1'], ai: false }]);
  assert.equal(present(again.o, again.s).speak, null);
});

test('the last confirm tells the wearer to finish with the input they have', () => {
  const o = { code: 'confirmed', well: 'A2', sampleId: 'S-102', via: 'tap', done: 2, total: 2, allDone: true };
  assert.equal(present(o, createState(), VOICE).speak, "That's both wells. Say finish run when you're ready.");
  assert.equal(present(o, createState(), QUIET).speak, "That's both wells. Tap to finish when you're ready.");
  assert.equal(present(o, createState()).speak, "That's both wells. Say finish run when you're ready.");
  assert.equal(present({ ...o, allDone: false, done: 1 }, createState(), QUIET).speak, null);
});
