// test/lens-model.test.js
// The lens page model: which screen shows, chip states, notices, the heard line and the side panels.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lensModel, PANELS } from '../core/lens-model.js';
import { createState, reduce } from '../core/rules.js';
import { lensView, plateView } from '../core/view.js';

const t0 = new Date(2026, 11, 17, 10, 40, 30).getTime();
const CAPS = {
  voice: { mode: 'real', ok: true },
  camera: { mode: 'mock', ok: true },
  vision: { mode: 'real', ok: false },
  link: { mode: 'off', ok: false },
};

function snap(actions = [], extra = {}) {
  let s = createState();
  actions.forEach((a, i) => {
    s = reduce(s, { at: t0 + i * 1000, ...a }).state;
  });
  return { at: t0, state: s, view: lensView(s), plate: plateView(s), busy: null, notice: null, flash: null, heard: null, effect: null, caps: CAPS, ...extra };
}

const UI = { panel: 'main', sysFocus: 0, settings: { voice: 'auto', camera: 'mock' }, logs: [], build: 'dev', runtime: '0.21.1' };

test('screen follows the run, with the scan and flashes on top', () => {
  const standby = lensModel(snap(), UI);
  assert.deepEqual([standby.screen, standby.standbyLine, standby.plateTitle], ['standby', 'PRACTICAL 12 READY · 2 REAGENTS · PLATE P-0012', 'PLATE P-0012 · PRACTICAL 12']);
  const locked = [{ type: 'lock' }];
  assert.equal(lensModel(snap(locked), UI).screen, 'ready');
  assert.equal(lensModel(snap(locked, { busy: 'scan' }), UI).screen, 'scan');
  const lockFlash = lensModel(snap(locked, { flash: { kind: 'locked' } }), UI);
  assert.deepEqual([lockFlash.screen, lockFlash.lockedTitle, lockFlash.lockedSub], ['locked', 'PRACTICAL 12 LOCKED', '2 REAGENTS · WELLS A1 AND A2']);
  const confirmed = lensModel(snap(locked, { flash: { kind: 'confirmed', well: 'A1', done: 1, total: 2 } }), UI);
  assert.equal(confirmed.screen, 'confirmed');
  assert.equal(confirmed.flashWell, 'A1');
  assert.equal(confirmed.flashText, 'DONE · 1 OF 2');
  const stop = snap([{ type: 'lock' }, { type: 'check', codes: ['S-207|T3'] }], { busy: 'scan' });
  assert.equal(lensModel(stop, UI).screen, 'stop');
});

test('chips show real, mock and off with different line styles', () => {
  const m = lensModel(snap([{ type: 'lock' }]), UI);
  const chip = (id) => m.chips.find((c) => c.id === id).cls;
  assert.equal(chip('MIC'), 'chip chip-on');
  assert.equal(chip('CAM'), 'chip chip-mock');
  assert.equal(chip('AI'), 'chip chip-off');
  assert.equal(m.chips.some((c) => c.id === 'LINK'), false);
});

test('target screen carries the AI badge for each label state', () => {
  const base = [{ type: 'lock' }, { type: 'check', codes: ['S-102|T2'], ai: true }];
  const pending = lensModel(snap(base), UI);
  assert.equal(pending.target.well, 'A2');
  assert.equal(pending.target.sample, 'S-102');
  assert.equal(pending.target.name, 'BARIUM CHLORIDE');
  assert.deepEqual([pending.aiBadge.text, pending.aiBadge.cls], ['AI LABEL CHECK', 'ai ai-pending']);
  const ok = lensModel(snap([...base, { type: 'label', sampleId: 'S-102', tag: 'T2', handwriting: 'S-102' }]), UI);
  assert.deepEqual([ok.aiBadge.text, ok.aiBadge.cls], ['LABEL MATCHES', 'ai ai-ok']);
  const unsure = lensModel(snap([...base, { type: 'label', sampleId: 'S-102', tag: 'T2', handwriting: null }]), UI);
  assert.deepEqual([unsure.aiBadge.text, unsure.aiBadge.cls], ['LABEL UNREADABLE', 'ai ai-dashed']);
  const off = lensModel(snap([{ type: 'lock' }, { type: 'check', codes: ['S-102|T2'], ai: false }]), UI);
  assert.equal(off.aiBadge, null);
});

test('wells carry classes for the strip', () => {
  const m = lensModel(snap([{ type: 'lock' }, { type: 'check', codes: ['S-101|T1'] }, { type: 'confirm', well: 'A1' }, { type: 'check', codes: ['S-102|T2'] }]), UI);
  assert.deepEqual(m.wells.map((w) => w.cls), ['well well-done', 'well well-target']);
  assert.deepEqual(m.controls.map((c) => c.id), ['H11', 'H12']);
  assert.equal(m.progress, '1/2');
});

test('notice and heard line', () => {
  const m = lensModel(snap([{ type: 'lock' }], { notice: { text: 'NO READ · HOLD CLOSER', tone: 'warn' }, heard: { text: 'check', source: 'voice' } }), UI);
  assert.deepEqual(m.notice, { text: 'NO READ · HOLD CLOSER', cls: 'notice notice-warn' });
  assert.deepEqual(m.heard, { text: 'HEARD "check"', cls: 'heard' });
  const op = lensModel(snap([], { heard: { text: 'A3 done', source: 'operator' } }), UI);
  assert.equal(op.heard.text, 'OPERATOR "A3 done"');
});

test('panels: plate map, log and system list', () => {
  assert.deepEqual(PANELS, ['main', 'plate', 'log', 'system']);
  const s = snap([{ type: 'lock' }, { type: 'check', codes: ['S-101|T1'] }]);
  const plate = lensModel(s, { ...UI, panel: 'plate' });
  assert.equal(plate.plateRows.length, 8);
  assert.equal(plate.plateRows[0].wells[0].cls, 'pw pw-target');
  assert.equal(plate.plateRows[7].wells[10].cls, 'pw pw-control');
  assert.deepEqual(plate.panelDots.map((d) => d.cls), ['dot', 'dot dot-on', 'dot', 'dot']);

  const log = lensModel(s, { ...UI, panel: 'log', logs: [{ t: t0, tag: 'camera', text: 'read ["S-101|T1"]' }] });
  assert.equal(log.logLines.length, 1);
  assert.equal(log.logLines[0].text, 'camera: read ["S-101|T1"]');

  const sys = lensModel(s, { ...UI, panel: 'system', sysFocus: 1 });
  assert.equal(sys.sysItems[0].label, 'VOICE');
  assert.equal(sys.sysItems[0].value, 'AUTO · REAL OK');
  assert.equal(sys.sysItems[1].cls, 'sys sys-focus');
  assert.equal(sys.sysItems.at(-1).label, 'RESET RUN');
  assert.match(sys.buildLine, /BUILD dev · INK 0\.21\.1/);
});

test('times on the lens use the stamped zone offset when the build has one', () => {
  const at = Date.UTC(2026, 11, 17, 15, 40, 30);
  const s = snap([{ type: 'lock' }]);
  const done = { ...s, state: { ...s.state, verified: { at, by: 'JS' } } };
  done.view = lensView(done.state);
  const m = lensModel(done, { ...UI, tzOffset: -345 });
  assert.equal(m.screen, 'verified');
  assert.match(m.verified.footer, / · 21:25:30 · JS$/);
  const log = lensModel(s, { ...UI, tzOffset: -345, panel: 'log', logs: [{ t: at, tag: 'run', text: 'reset' }] });
  assert.equal(log.logLines[0].time, '21:25:30');
});

test('system values say when a capability fell back to the mock, without repeating the setting', () => {
  const s = snap([{ type: 'lock' }]);
  const value = (key, setting, status) => {
    const caps = { ...CAPS, [key]: status };
    const m = lensModel({ ...s, caps }, { ...UI, panel: 'system', settings: { [key]: setting } });
    return m.sysItems.find((it) => it.key === key).value;
  };
  assert.equal(value('voice', 'auto', { mode: 'real', ok: true }), 'AUTO · REAL OK');
  assert.equal(value('voice', 'auto', { mode: 'mock', ok: false }), 'AUTO · MOCK FALLBACK');
  assert.equal(value('voice', 'mock', { mode: 'mock', ok: false }), 'MOCK');
  assert.equal(value('camera', 'real', { mode: 'real', ok: false }), 'REAL · DOWN');
  assert.equal(value('camera', 'real', { mode: 'idle', ok: true }), 'REAL · IDLE');
  assert.equal(value('link', 'off', { mode: 'off', ok: false }), 'OFF');
  assert.equal(value('link', 'on', { mode: 'real', ok: false }), 'ON · REAL DOWN');
});

test('log lines are cut to one lens line', () => {
  const s = snap([{ type: 'lock' }]);
  const long = 'label-ok <- label (ai-mock) {"at":1796410333763,"code":"label-ok","sampleId":"S-101"}';
  const m = lensModel(s, { ...UI, panel: 'log', logs: [{ t: t0, tag: 'outcome', text: long }] });
  assert.equal(m.logLines[0].text, `outcome: ${long}`.slice(0, 58));
});

test('a flash never hides a newer target', () => {
  const afterConfirm = snap([{ type: 'lock' }, { type: 'check', codes: ['S-102|T2'] }], { flash: { kind: 'confirmed', well: 'A1', done: 1, total: 4 } });
  assert.equal(lensModel(afterConfirm, UI).screen, 'target');
  const afterLock = snap([{ type: 'lock' }, { type: 'check', codes: ['S-101|T1'] }], { flash: { kind: 'locked' } });
  assert.equal(lensModel(afterLock, UI).screen, 'target');
});

test('a capability not used yet shows a dim chip, not an on one', () => {
  const m = lensModel(snap([], { caps: { ...CAPS, camera: { mode: 'idle', ok: true }, vision: { mode: 'idle', ok: true } } }), UI);
  assert.deepEqual(m.chips.map((c) => c.cls), ['chip chip-on', 'chip chip-idle', 'chip chip-idle']);
});

test('while the AI reads the label the well waits, and locks in once the label clears', () => {
  const check = [{ type: 'lock' }, { type: 'check', codes: ['S-101|T1'], ai: true }];
  const pending = lensModel(snap(check), UI);
  assert.deepEqual([pending.target.heading, pending.target.boxCls], ['CHECKING HANDWRITING', 'cbox cbox-big cbox-wait cshape-amber-bottle']);
  const ok = lensModel(snap([...check, { type: 'label', sampleId: 'S-101', tag: 'T1', handwriting: 'S-101' }]), UI);
  assert.deepEqual([ok.target.heading, ok.target.boxCls], ['3 DROPS FROM THIS CONTAINER INTO', 'cbox cbox-big cshape-amber-bottle']);
  const noAi = lensModel(snap([{ type: 'lock' }, { type: 'check', codes: ['S-101|T1'], ai: false }]), UI);
  assert.deepEqual([noAi.target.heading, noAi.target.boxCls], ['3 DROPS FROM THIS CONTAINER INTO', 'cbox cbox-big cshape-amber-bottle']);
  const glass = lensModel(snap([{ type: 'lock' }, { type: 'check', codes: ['S-102|T2'], ai: false }]), UI);
  assert.equal(glass.target.heading, '2 DROPS FROM THIS CONTAINER INTO');
});

const SCANNED = { seq: 9, outcome: { code: 'bench-scanned' }, presentation: {}, source: 'voice' };
const BENCH = ['S-101|T1', 'S-102|T2', 'S-207|T3', 'S-102|T4', 'S-999|T7'];
const benchScan = (codes = BENCH) => ({ type: 'benchScan', scanId: 'x', codes });

test('the bench scan shows a scanning screen, then the rack until the next command', () => {
  assert.equal(lensModel(snap([], { busy: 'bench' }), UI).screen, 'benchscan');
  assert.equal(lensModel(snap([{ type: 'lock' }], { busy: 'bench' }), UI).screen, 'benchscan');
  assert.equal(lensModel(snap([benchScan()], { effect: SCANNED }), UI).screen, 'bench');
  assert.equal(lensModel(snap([{ type: 'lock' }, benchScan()], { effect: SCANNED }), UI).screen, 'bench');
  const stays = { effect: SCANNED, notice: { text: 'RUN IN PROGRESS · BACK AGAIN TO EXIT', tone: 'warn' }, heard: { text: 'so', source: 'voice' } };
  assert.equal(lensModel(snap([benchScan()], stays), UI).screen, 'bench');
  assert.equal(lensModel(snap([benchScan(), { type: 'lock' }], { effect: { seq: 10, outcome: { code: 'run-locked' } } }), UI).screen, 'ready');
  assert.equal(lensModel(snap([benchScan()]), UI).screen, 'standby');
  assert.equal(lensModel(snap([{ type: 'lock' }, benchScan()], { effect: SCANNED, busy: 'scan' }), UI).screen, 'scan');
  assert.equal(lensModel(snap([], { effect: SCANNED }), UI).screen, 'standby');
  assert.equal(lensModel(snap([{ type: 'lock' }, benchScan()], { effect: SCANNED, flash: { kind: 'locked' } }), UI).screen, 'bench');
});

test('a STOP, a tube in hand or a signed-off run is never covered by the bench screens', () => {
  const stop = snap([{ type: 'lock' }, benchScan(), { type: 'check', codes: ['S-207|T3'] }], { effect: SCANNED, busy: 'bench' });
  assert.equal(lensModel(stop, UI).screen, 'stop');
  const inHand = snap([{ type: 'lock' }, { type: 'check', codes: ['S-102|T2'] }], { busy: 'bench' });
  assert.equal(lensModel(inHand, UI).screen, 'target');
});

test('the rack row shows each tube in photo order with its short verdict, staggered, and the summary', () => {
  const m = lensModel(snap([benchScan()], { effect: SCANNED }), UI);
  assert.equal(m.bench.title, 'BENCH SCAN · 5 CONTAINERS');
  assert.deepEqual(m.bench.tubes.map((t) => [t.id, t.sample, t.verdict, t.cls]), [
    ['0', 'S-101', 'A1', 'btube btube-ok bd0'],
    ['1', 'S-102', '2 COPIES', 'btube btube-flag bd1'],
    ['2', 'S-207', 'PRAC 13', 'btube btube-flag bd2'],
    ['3', 'S-102', '2 COPIES', 'btube btube-flag bd3'],
    ['4', 'S-999', 'UNKNOWN', 'btube btube-flag bd4'],
  ]);
  assert.deepEqual([m.bench.summary, m.bench.summaryCls, m.bench.more], ['1 FOR PRACTICAL 12 · 4 TO CHECK', 'bench-sum bench-sum-warn', '']);
  const other = lensModel(snap([], { effect: SCANNED }), UI);
  assert.equal(other.bench, null);
});

test('the rack row holds eight tubes and counts the rest; an all-clear and an empty scan read differently', () => {
  const many = lensModel(snap([benchScan([...BENCH, 'S-101|T1', 'S-102|T2', 'S-207|T3', 'S-102|T4', 'X'])], { effect: SCANNED }), UI);
  assert.equal(many.bench.tubes.length, 8);
  assert.equal(many.bench.tubes.at(-1).cls.endsWith('bd7'), true);
  assert.equal(many.bench.more, '+2 MORE');
  const clean = lensModel(snap([benchScan(['S-101|T1', 'S-102|T2'])], { effect: SCANNED }), UI);
  assert.deepEqual([clean.bench.title, clean.bench.summary, clean.bench.summaryCls], ['BENCH SCAN · 2 CONTAINERS', 'ALL 2 FOR PRACTICAL 12', 'bench-sum']);
  const one = lensModel(snap([benchScan(['S-101|T1'])], { effect: SCANNED }), UI);
  assert.equal(one.bench.title, 'BENCH SCAN · 1 CONTAINER');
  const none = lensModel(snap([benchScan([])], { effect: SCANNED }), UI);
  assert.deepEqual([none.bench.title, none.bench.summary, none.bench.summaryCls, none.bench.tubes], ['BENCH SCAN · NOTHING FOUND', 'NOTHING READ · CHECK EACH ONE', 'bench-sum bench-sum-warn', []]);
});
