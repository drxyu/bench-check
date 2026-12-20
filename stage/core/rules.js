// GENERATED from core/rules.js by tools/sync-core.js. Edit core/rules.js, not this copy.
// core/rules.js
// The run rules: one pure reducer that decides every check, label read, confirm, set aside and sign-off.
// The barcode decides the well; the AI label read can only stop a tube, never approve one.

import { DEMO_RUN_ID, LAB, findRun, findSample, liveWellsFor, preloadedFor } from './scenario.js';
import { readCodes, parseCode } from './codes.js';

export const STOP_REASONS = Object.freeze(['no-record', 'wrong-run', 'duplicate', 'label-conflict']);

export const OUTCOME_CODES = Object.freeze([
  'run-locked', 'already-locked', 'not-locked', 'verified-already', 'stop-active',
  'no-read', 'two-codes', 'not-sample',
  'no-record', 'wrong-run', 'duplicate', 'label-conflict',
  'target', 'label-ok', 'label-unsure', 'label-stale', 'label-skipped',
  'confirmed', 'no-target', 'wrong-well', 'label-pending',
  'set-aside', 'target-cleared', 'nothing-to-set-aside',
  'verified', 'finish-refused', 'repeat', 'unknown-action',
  'bench-scanned', 'tube-in-hand',
]);

export function createState(runId = DEMO_RUN_ID) {
  const run = findRun(runId);
  return {
    runId,
    plate: run ? run.plate : null,
    locked: false,
    lockedAt: null,
    wells: liveWellsFor(runId).map((w) => ({ well: w.well, sampleId: w.sampleId, status: 'pending', at: null, via: null, tag: null, labelCheck: null })),
    controls: preloadedFor(runId).map((p) => ({ well: p.well, sampleId: p.sampleId, time: p.at, by: p.by })),
    target: null,
    stop: null,
    setAside: [],
    verified: null,
    bench: null,
    log: [],
    seq: 0,
  };
}

export function doneCount(state) {
  return state.wells.filter((w) => w.status === 'done').length;
}

export function missingWells(state) {
  return state.wells.filter((w) => w.status !== 'done').map((w) => w.well);
}

export function normalizeHandwriting(raw) {
  const text = String(raw ?? '').toUpperCase().replace(/\s+/g, '');
  const m = /^([A-Z]{1,4})-?(\d{2,4})$/.exec(text);
  return m ? `${m[1]}-${m[2]}` : null;
}

function guard(s) {
  if (!s.locked) return { code: 'not-locked' };
  if (s.verified) return { code: 'verified-already' };
  return null;
}

function stopActive(s) {
  return { code: 'stop-active', reason: s.stop.reason, sampleId: s.stop.sampleId };
}

/** What checking this sample now would decide, before the tube in hand and the AI are considered. */
export function sampleVerdict(s, sampleId) {
  const sample = findSample(sampleId);
  if (!sample) return { kind: 'no-record' };
  if (sample.run !== s.runId) return { kind: 'wrong-run', run: sample.run, slot: sample.slot };
  const control = s.controls.find((c) => c.sampleId === sampleId);
  if (control) return { kind: 'duplicate', well: control.well };
  const well = s.wells.find((w) => w.sampleId === sampleId);
  if (!well) return { kind: 'no-record' };
  if (well.status === 'done') return { kind: 'duplicate', well: well.well };
  return { kind: 'ok', well: well.well };
}

/** One verdict per tube in photo order; a sample ID on more than one tube flags every copy, since code cannot tell which is real. */
function benchTubes(s, codes) {
  const tubes = (Array.isArray(codes) ? codes : []).map((raw, i) => {
    const parsed = parseCode(raw);
    if (!parsed.ok) return { i, sampleId: null, tag: null, kind: 'unreadable' };
    return { i, sampleId: parsed.sampleId, tag: parsed.tag, ...sampleVerdict(s, parsed.sampleId) };
  });
  for (const t of tubes) {
    if (!t.sampleId) continue;
    const others = tubes.filter((o) => o !== t && o.sampleId === t.sampleId);
    if (!others.length) continue;
    t.also = others.map((o) => o.tag ?? '?');
    if (t.kind === 'ok') t.kind = 'same-id';
  }
  return tubes;
}

function targetMatches(t, action) {
  return Boolean(t) && t.sampleId === action.sampleId && t.tag === (action.tag ?? null) && t.labelCheck === 'pending';
}

const HANDLERS = {
  lock(s, action, at) {
    if (s.locked) return { code: 'already-locked' };
    s.locked = true;
    s.lockedAt = at;
    return { code: 'run-locked', runId: s.runId, total: s.wells.length };
  },

  check(s, action, at) {
    const g = guard(s);
    if (g) return g;
    if (s.stop) return stopActive(s);
    const read = readCodes(action.codes);
    if (read.kind === 'none') return { code: 'no-read' };
    if (read.kind === 'many') return { code: 'two-codes', values: read.values };
    if (!read.parsed.ok) return { code: 'not-sample' };
    const { sampleId, tag } = read.parsed;

    const stopWith = (reason, extra = {}) => {
      s.target = null;
      s.stop = { reason, sampleId, tag, at, ...extra };
      return { code: reason, sampleId, tag, ...extra };
    };

    const verdict = sampleVerdict(s, sampleId);
    if (verdict.kind === 'no-record') return stopWith('no-record');
    if (verdict.kind === 'wrong-run') return stopWith('wrong-run', { run: verdict.run, slot: verdict.slot });
    if (verdict.kind === 'duplicate') return stopWith('duplicate', { well: verdict.well });
    const well = verdict.well;

    const prev = s.target;
    if (prev && prev.sampleId === sampleId && prev.tag === tag) {
      return { code: 'target', sampleId, tag, well, labelCheck: prev.labelCheck, repeat: true, replaced: null };
    }
    s.target = { sampleId, tag, well, at, labelCheck: action.ai ? 'pending' : 'off' };
    return { code: 'target', sampleId, tag, well, labelCheck: s.target.labelCheck, repeat: false, replaced: prev ? prev.sampleId : null };
  },

  label(s, action, at) {
    const g = guard(s);
    if (g) return g;
    const t = s.target;
    if (!targetMatches(t, action)) return { code: 'label-stale', sampleId: action.sampleId ?? null, tag: action.tag ?? null };
    const handwriting = normalizeHandwriting(action.handwriting);
    const base = { sampleId: t.sampleId, tag: t.tag, well: t.well };
    if (handwriting === null) {
      t.labelCheck = 'unsure';
      return { code: 'label-unsure', ...base, raw: String(action.handwriting ?? '') };
    }
    if (handwriting === t.sampleId) {
      t.labelCheck = 'match';
      return { code: 'label-ok', ...base, handwriting };
    }
    s.stop = { reason: 'label-conflict', ...base, printed: t.sampleId, handwriting, at };
    s.target = null;
    return { code: 'label-conflict', ...base, printed: t.sampleId, handwriting };
  },

  labelTimeout(s, action) {
    const g = guard(s);
    if (g) return g;
    const t = s.target;
    if (!targetMatches(t, action)) return { code: 'label-stale', sampleId: action.sampleId ?? null, tag: action.tag ?? null };
    t.labelCheck = 'skipped';
    return { code: 'label-skipped', sampleId: t.sampleId, tag: t.tag, well: t.well, why: action.why === 'error' ? 'error' : 'timeout' };
  },

  confirm(s, action, at) {
    const g = guard(s);
    if (g) return g;
    if (s.stop) return stopActive(s);
    const t = s.target;
    const said = action.well ?? null;
    if (!t) return { code: 'no-target', said };
    if (said && said !== t.well) return { code: 'wrong-well', said, well: t.well, sampleId: t.sampleId };
    if (t.labelCheck === 'pending') return { code: 'label-pending', well: t.well, sampleId: t.sampleId };
    const via = action.via ?? 'voice';
    const well = s.wells.find((w) => w.well === t.well);
    Object.assign(well, { status: 'done', at, via, tag: t.tag, labelCheck: t.labelCheck });
    s.target = null;
    const done = doneCount(s);
    const total = s.wells.length;
    return { code: 'confirmed', well: t.well, sampleId: t.sampleId, tag: t.tag, via, labelCheck: t.labelCheck, done, total, allDone: done === total };
  },

  setAside(s, action, at) {
    const g = guard(s);
    if (g) return g;
    if (s.stop) {
      const stop = s.stop;
      s.setAside.push({ ...stop, setAsideAt: at });
      s.stop = null;
      return { code: 'set-aside', sampleId: stop.sampleId, tag: stop.tag, reason: stop.reason };
    }
    if (s.target) {
      const t = s.target;
      s.target = null;
      return { code: 'target-cleared', sampleId: t.sampleId, tag: t.tag, well: t.well };
    }
    return { code: 'nothing-to-set-aside' };
  },

  benchScan(s, action, at) {
    if (s.verified) return { code: 'verified-already' };
    if (s.stop) return stopActive(s);
    if (s.target) return { code: 'tube-in-hand', sampleId: s.target.sampleId, well: s.target.well };
    const tubes = benchTubes(s, action.codes);
    const forRun = tubes.filter((t) => t.kind === 'ok').length;
    const scanId = action.scanId ?? null;
    s.bench = { at, scanId, tubes, forRun, toCheck: tubes.length - forRun };
    return { code: 'bench-scanned', total: tubes.length, forRun, toCheck: tubes.length - forRun, scanId };
  },

  finish(s, action, at) {
    const g = guard(s);
    if (g) return g;
    if (s.stop) return stopActive(s);
    const total = s.wells.length;
    const done = doneCount(s);
    const missing = missingWells(s);
    if (missing.length) return { code: 'finish-refused', missing, done, total };
    const by = action.by ?? LAB.technician.initials;
    s.verified = { at, by };
    s.target = null;
    return { code: 'verified', runId: s.runId, done, total, stopped: s.setAside.length, by };
  },
};

const clone = (value) => JSON.parse(JSON.stringify(value));

export function reduce(state, action) {
  const at = typeof action?.at === 'number' ? action.at : Date.now();
  const type = action?.type;
  if (type === 'repeat') return { state, outcome: { code: 'repeat', at } };
  const handler = Object.prototype.hasOwnProperty.call(HANDLERS, type) ? HANDLERS[type] : null;
  if (!handler) return { state, outcome: { code: 'unknown-action', at, type: type ?? null } };
  const next = clone(state);
  const outcome = { at, ...handler(next, action, at) };
  next.seq += 1;
  next.log.push(clone(outcome));
  return { state: next, outcome };
}
