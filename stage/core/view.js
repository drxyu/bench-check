// GENERATED from core/view.js by tools/sync-core.js. Edit core/view.js, not this copy.
// core/view.js
// View models derived from the run state: the lens screen and the 96-well plate. Shared by the glasses and the stage.

import { LAB, LIVE_STEP, PLATE_COLS, PLATE_ROWS, RUN_WORD, STEPS, findSample } from './scenario.js';
import { doneCount } from './rules.js';

const DEFAULT_INPUTS = { voice: true, nod: true };
const RUN = RUN_WORD.toUpperCase();

/** How a bench-scan verdict reads: short on the lens, long on the big screen. */
export function benchVerdict(t, runId) {
  const copies = (t.also?.length ?? 0) + 1;
  switch (t.kind) {
    case 'ok':
      return { ok: true, short: t.well, long: `${RUN} ${runId} · WELL ${t.well}` };
    case 'wrong-run':
      return { ok: false, short: `PRAC ${t.run}`, long: `${RUN} ${t.run} · NOT THIS ONE` };
    case 'no-record':
      return { ok: false, short: 'UNKNOWN', long: `NO RECORD IN ANY ${RUN}` };
    case 'duplicate':
      return { ok: false, short: `IN ${t.well}`, long: `ALREADY IN ${t.well}` };
    case 'same-id':
      return { ok: false, short: `${copies} COPIES`, long: `SAME ID ON ${copies} CONTAINERS · CHECK ${copies === 2 ? 'BOTH' : 'ALL'}` };
    case 'unreadable':
      return { ok: false, short: 'NO READ', long: 'UNREADABLE · CHECK BY HAND' };
    default:
      return { ok: false, short: '?', long: 'CHECK BY HAND' };
  }
}

function stopView(state, voice) {
  const s = state.stop;
  const by = {
    'wrong-run': { reason: `WRONG ${RUN}: ${s.sampleId}`, detail: `NOT IN ${RUN} ${state.runId} · FOR ${RUN} ${s.run}` },
    'no-record': { reason: `NO RECORD: ${s.sampleId}`, detail: `NOT IN ANY ${RUN}` },
    duplicate: { reason: `ALREADY USED: ${s.sampleId}`, detail: `IN WELL ${s.well}` },
    'label-conflict': { reason: 'LABEL CONFLICT', detail: `BARCODE ${s.printed} · HANDWRITING ${s.handwriting}` },
  }[s.reason] ?? { reason: s.sampleId, detail: '' };
  return {
    title: 'STOP',
    kind: s.reason,
    ai: s.reason === 'label-conflict',
    ...by,
    warn: 'DO NOT ADD DROPS',
    action: voice ? 'SET IT ASIDE, THEN SAY "SET ASIDE"' : 'SET IT ASIDE, THEN TAP',
  };
}

/** The reagent in hand: what it is, how many drops go in, and which well. */
function targetView(t) {
  const sample = findSample(t.sampleId);
  const name = sample?.name ?? '';
  return { sampleId: t.sampleId, well: t.well, name, drops: sample?.drops ?? null, line: name ? `${t.sampleId} · ${name.toUpperCase()}` : t.sampleId, labelCheck: t.labelCheck };
}

const allLoaded = (state) => state.wells.length > 0 && doneCount(state) === state.wells.length;

function promptFor(screen, state, inputs) {
  const { voice, nod } = inputs;
  switch (screen) {
    case 'standby':
      return voice ? 'SAY "START RUN" OR TAP' : 'TAP TO START RUN';
    case 'ready':
      if (allLoaded(state)) return voice ? 'ALL DROPS IN · SAY "FINISH RUN"' : 'ALL DROPS IN · TAP TO FINISH RUN';
      return voice ? 'PICK UP A CONTAINER · SAY "CHECK"' : 'PICK UP A CONTAINER · TAP TO CHECK';
    case 'target': {
      if (state.target.labelCheck === 'pending') return 'AI CHECKING LABEL · WAIT';
      if (voice) return `SAY "DONE"${nod ? ' OR NOD' : ''}`;
      return nod ? 'NOD OR TAP WHEN DONE' : 'TAP WHEN DONE';
    }
    case 'stop':
      return voice ? 'SET IT ASIDE, THEN SAY "SET ASIDE"' : 'SET IT ASIDE, THEN TAP';
    case 'verified':
      return `PLATE ${state.plate} · TO ${LAB.instrument.toUpperCase()}`;
    default:
      return '';
  }
}

export function lensView(state, ui = {}) {
  const inputs = { ...DEFAULT_INPUTS, ...(ui.inputs || {}) };
  const done = doneCount(state);
  const total = state.wells.length;
  const screen = !state.locked ? 'standby' : state.verified ? 'verified' : state.stop ? 'stop' : state.target ? 'target' : 'ready';
  const step = state.verified
    ? `STEP ${STEPS.length} OF ${STEPS.length} · ${STEPS[STEPS.length - 1].title.toUpperCase()}`
    : `STEP ${LIVE_STEP} OF ${STEPS.length} · ${STEPS[LIVE_STEP - 1].title.toUpperCase()}`;

  const wells = state.wells.map((w) => ({
    id: w.well,
    sampleId: w.sampleId,
    status: w.status === 'done' ? 'done' : state.target && state.target.well === w.well ? 'target' : 'pending',
  }));

  return {
    screen,
    header: { run: `${RUN} ${state.runId}`, assay: 'ION TESTS', locked: state.locked, plate: state.plate },
    step,
    wells,
    controls: state.controls.map((c) => ({ id: c.well, sampleId: c.sampleId, status: 'control' })),
    progress: { done, total, text: `${done} OF ${total}` },
    allLoaded: allLoaded(state),
    prompt: promptFor(screen, state, inputs),
    target: state.target
      ? targetView(state.target)
      : null,
    stop: state.stop ? stopView(state, inputs.voice) : null,
    verified: state.verified
      ? {
          title: `${RUN} VERIFIED`,
          wells: `${done} OF ${total} WELLS`,
          stopped: `${state.setAside.length} STOPPED · SET ASIDE`,
          next: `NEXT: ${STEPS[STEPS.length - 1].title.toUpperCase()}`,
          sent: 'SENT TO THE TA',
          by: state.verified.by,
          at: state.verified.at,
        }
      : null,
  };
}

function stoppedWell(state) {
  const s = state.stop;
  if (!s) return null;
  if (s.reason === 'duplicate' || s.reason === 'label-conflict') return s.well ?? null;
  return null;
}

export function plateView(state) {
  const live = new Map(state.wells.map((w) => [w.well, w]));
  const controls = new Map(state.controls.map((c) => [c.well, c]));
  const stopWell = stoppedWell(state);
  const targetWell = state.target ? state.target.well : null;
  return {
    cols: [...PLATE_COLS],
    rows: PLATE_ROWS.map((row) => ({
      id: row,
      wells: PLATE_COLS.map((col) => {
        const id = `${row}${col}`;
        let status = 'empty';
        let sampleId = null;
        if (controls.has(id)) {
          status = 'control';
          sampleId = controls.get(id).sampleId;
        } else if (live.has(id)) {
          const w = live.get(id);
          sampleId = w.sampleId;
          status = w.status === 'done' ? 'done' : targetWell === id ? 'target' : 'planned';
        }
        if (stopWell === id) status = 'stop';
        return { id, row, col, status, sampleId };
      }),
    })),
  };
}
