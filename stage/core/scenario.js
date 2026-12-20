// GENERATED from core/scenario.js by tools/sync-core.js. Edit core/scenario.js, not this copy.
// core/scenario.js
// Made-up teaching-lab scenario for the Bench Check demo: a first-year chemistry practical, its reagent bottles,
// the four containers on the bench and the seeded timeline. Single source of truth for demo data; the glasses app
// and the stage both import it.

import { parseCode } from './codes.js';

export const LAB = Object.freeze({
  name: 'Demo Teaching Lab',
  bench: 'Bench 3',
  assay: 'Ion tests on an unknown solution',
  instrument: 'the TA',
  technician: { name: 'J. Sato', initials: 'JS' },
  reviewer: { name: 'M. Okafor', initials: 'MO' },
});

export const PLATE_ROWS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
export const PLATE_COLS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

export const STEPS = Object.freeze([
  { n: 1, title: 'Unknown solution, 5 drops', wells: 'A1, A2' },
  { n: 2, title: 'Reference drops in H11, H12', wells: 'H11, H12' },
  { n: 3, title: 'Test drops from the bottles', wells: 'A1, A2' },
  { n: 4, title: 'Read the colours', wells: 'Plate' },
]);

export const LIVE_STEP = 3;

/** A reagent on a practical: the bottle's sample ID, the well it goes into, and how many drops. */
const sample = (id, run, well, slot, name, detail, drops = null) => Object.freeze({ id, run, well, slot, name, detail, drops });

export const SAMPLES = Object.freeze([
  sample('S-101', 12, 'A1', 'P12-1', 'Silver nitrate', '0.1 M, kept dark', 3),
  sample('S-102', 12, 'A2', 'P12-2', 'Barium chloride', '0.1 M', 2),
  sample('CL-12', 12, 'H11', 'P12-R1', 'Chloride reference', 'Prepared by the TA'),
  sample('SO-12', 12, 'H12', 'P12-R2', 'Sulfate reference', 'Prepared by the TA'),
  sample('S-107', 11, 'A1', 'P11-1', 'Potassium iodide', '0.1 M', 3),
  sample('S-108', 11, 'A2', 'P11-2', 'Lead nitrate', '0.1 M, toxic', 2),
  sample('S-206', 13, 'A1', 'P13-1', 'Copper sulfate', '0.5 M', 3),
  sample('S-207', 13, 'A2', 'P13-2', 'Sodium hydroxide', '2 M, corrosive', 3),
]);

export const RUNS = Object.freeze([
  Object.freeze({ id: 11, name: 'Practical 11', plate: 'P-0011', status: 'verified', verifiedAt: '09:55', verifiedBy: 'JS', reviewedBy: 'MO' }),
  Object.freeze({ id: 12, name: 'Practical 12', plate: 'P-0012', status: 'ready' }),
  Object.freeze({ id: 13, name: 'Practical 13', plate: 'P-0013', status: 'queued' }),
]);

export const DEMO_RUN_ID = 12;

/** What a run is called on every screen: a practical, numbered like the run. */
export const RUN_WORD = 'Practical';

/** Wells the TA filled before the practical starts (reference drops, step 2). */
export const PRELOADED = Object.freeze([
  Object.freeze({ run: 12, well: 'H11', sampleId: 'CL-12', at: '10:38:00', by: 'MO' }),
  Object.freeze({ run: 12, well: 'H12', sampleId: 'SO-12', at: '10:38:00', by: 'MO' }),
]);

/**
 * The four containers on the bench, numbered left to right: the outline drawn for each, its QR label payload
 * (`code`), and what is written on it by hand (what the AI label check reads).
 */
export const TUBES = Object.freeze([
  Object.freeze({ tag: 'T1', shape: 'amber-bottle', name: 'Amber bottle', code: 'S-101|T1', handwriting: 'S-101', role: 'normal' }),
  Object.freeze({ tag: 'T2', shape: 'glass-bottle', name: 'Glass bottle', code: 'S-102|T2', handwriting: 'S-102', role: 'normal' }),
  Object.freeze({ tag: 'T3', shape: 'beaker', name: 'Yellow beaker', code: 'S-207|T3', handwriting: 'S-207', role: 'wrong-run' }),
  Object.freeze({ tag: 'T4', shape: 'flask', name: 'Red flask', code: 'S-102|T4', handwriting: 'S-108', role: 'label-conflict' }),
]);

/** Seeded clock for the video and the report preview (live demo uses the real clock). */
export const SEED_TIMELINE = Object.freeze([
  { at: '10:35:00', text: 'Unknown solution in A1, A2' },
  { at: '10:38:00', text: 'Reference drops in H11, H12 by MO' },
  { at: '10:40:16', text: 'Bench scanned: 4 containers, 3 to check' },
  { at: '10:40:30', text: 'Practical 12 sent and locked' },
  { at: '10:41:12', text: 'A1 done, S-101 silver nitrate' },
  { at: '10:42:20', text: 'STOP S-207, set aside' },
  { at: '10:42:58', text: 'STOP label conflict (container 4), set aside' },
  { at: '10:43:40', text: 'STOP S-101 already used in A1, set aside' },
  { at: '10:44:25', text: 'A2 done, S-102 barium chloride (AI offline: label not checked)' },
  { at: '10:45:00', text: 'Practical 12 verified by JS' },
]);

const SAMPLE_BY_ID = new Map(SAMPLES.map((s) => [s.id, s]));
const TUBE_BY_TAG = new Map(TUBES.map((t) => [t.tag, t]));

export function findSample(sampleId) {
  return SAMPLE_BY_ID.get(sampleId) ?? null;
}

export function findTube(tag) {
  return TUBE_BY_TAG.get(tag) ?? null;
}

/** The bench tube a sample is meant to arrive in: the normal tube whose barcode names it. */
export function plannedTagFor(sampleId) {
  return TUBES.find((t) => t.role === 'normal' && parseCode(t.code).sampleId === sampleId)?.tag ?? null;
}

export function findRun(runId) {
  return RUNS.find((r) => r.id === runId) ?? null;
}

/** Patient wells to load live on a run (excludes preloaded controls). */
export function liveWellsFor(runId) {
  const preloaded = new Set(PRELOADED.filter((p) => p.run === runId).map((p) => p.well));
  return SAMPLES.filter((s) => s.run === runId && !preloaded.has(s.well)).map((s) => ({ well: s.well, sampleId: s.id }));
}

export function preloadedFor(runId) {
  return PRELOADED.filter((p) => p.run === runId);
}
