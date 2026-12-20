// GENERATED from core/present.js by tools/sync-core.js. Edit core/present.js, not this copy.
// core/present.js
// How each outcome is presented: tone, sound effect, spoken line, short lens notice and the log line.

import { lensView } from './view.js';
import { RUN_WORD, findSample } from './scenario.js';

/** offsetMin follows Date#getTimezoneOffset (minutes behind UTC); without it the runtime's own zone is used. */
export function clock(ms, offsetMin = null) {
  if (typeof ms !== 'number') return '--:--:--';
  const parts =
    typeof offsetMin === 'number'
      ? ((z) => [z.getUTCHours(), z.getUTCMinutes(), z.getUTCSeconds()])(new Date(ms - offsetMin * 60000))
      : ((d) => [d.getHours(), d.getMinutes(), d.getSeconds()])(new Date(ms));
  return parts.map((n) => String(n).padStart(2, '0')).join(':');
}

export const REASON_TEXT = Object.freeze({
  'wrong-run': 'wrong practical',
  'no-record': 'no record',
  duplicate: 'already used',
  'label-conflict': 'label conflict',
});

const VIA_TEXT = { voice: 'voice', nod: 'nod', tap: 'tap', operator: 'operator' };

function missingNotice(o) {
  const list = o.missing || [];
  const tail = list.length > 2 ? `MISSING ${list.length} WELLS` : `MISSING ${list.join(', ')}`;
  return `${o.done} OF ${o.total} DONE · ${tail}`;
}

function spokenList(list) {
  if (list.length <= 1) return list.join('');
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

function repeatLine(state) {
  if (state.stop) return SET_ASIDE_FIRST;
  if (state.target) return dropLine(state.target);
  if (!state.locked) return "Say start run when you're ready.";
  if (state.verified) return verifiedLine(state.runId);
  return 'Pick up a container and say check.';
}

const P = (tone, sound, speak, notice, log) => ({ tone, sound, speak, notice, log });

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const said = (n) => WORDS[n] ?? String(n);
const saidLower = (n) => said(n).toLowerCase();
const plural = (n, word) => `${word}${n === 1 ? '' : 's'}`;
const containers = (n) => `${n} ${plural(n, 'container')}`;
const runName = (id) => `${RUN_WORD} ${id}`;

const SET_ASIDE_FIRST = 'Set that one aside first.';
const TO_ONE_SIDE = 'Put it to one side.';
const verifiedLine = (runId) => `${runName(runId)} is verified. Nice work.`;

/** The spoken instruction for the reagent in hand: "Silver nitrate. Three drops into A1." */
function dropLine(t) {
  const sample = findSample(t.sampleId);
  const drops = sample?.drops;
  const into = drops ? `${said(drops)} ${plural(drops, 'drop')} into ${t.well}.` : `This one goes into ${t.well}.`;
  return sample?.name ? `${sample.name}. ${into}` : into;
}

function benchLine(o, s) {
  if (!o.total) return "I don't see any containers on the bench.";
  const head = `I see ${saidLower(o.total)} ${plural(o.total, 'container')}`;
  if (!o.toCheck) return `${head}, ${o.total === 1 ? 'ready' : 'all ready'} for ${runName(s.runId)}.`;
  const ready = o.forRun === 0 ? 'None are' : o.forRun === 1 ? "One's" : `${said(o.forRun)} are`;
  const check = o.toCheck === 1 ? 'one needs' : `${saidLower(o.toCheck)} need`;
  return `${head}. ${ready} ready for ${runName(s.runId)}, ${check} a closer look.`;
}

function lockedLine(s) {
  const n = s.wells.length;
  return `${runName(s.runId)} is set. ${said(n)} ${plural(n, 'reagent')} today, ${plural(n, 'well')} ${spokenList(s.wells.map((w) => w.well))}.`;
}

function allInLine(o, voice) {
  const head = o.total === 1 ? "That well's filled." : o.total === 2 ? "That's both wells." : `That's all ${saidLower(o.total)} wells.`;
  return `${head} ${voice === false ? 'Tap to finish' : 'Say finish run'} when you're ready.`;
}

function missingLine(o) {
  const list = o.missing || [];
  return `Not yet. ${spokenList(list)} still ${list.length === 1 ? 'needs its' : 'need their'} drops.`;
}

const TABLE = {
  'run-locked': (o, s) => P('ok', 'tick', lockedLine(s), null, `${runName(s.runId)} sent and locked on the glasses`),
  'already-locked': (o, s) => P('info', null, null, null, `${runName(s.runId)} already locked`),
  'not-locked': () => P('warn', 'low', null, 'START THE PRACTICAL FIRST', 'Refused: practical not started'),
  'verified-already': (o, s) => P('info', 'low', null, 'PRACTICAL ALREADY VERIFIED', `Refused: ${runName(s.runId)} already verified`),
  'stop-active': () => P('warn', 'low', SET_ASIDE_FIRST, 'SET IT ASIDE FIRST', 'Refused: STOP still open'),
  'no-read': () => P('warn', 'low', "I can't read that one. Bring it a bit closer.", 'NO READ · HOLD CLOSER', 'No decision: no code read'),
  'two-codes': () => P('warn', 'low', 'I can see two labels. Hold up just one.', 'TWO LABELS IN VIEW · HOLD ONE', 'No decision: two codes in view'),
  'not-sample': () => P('warn', 'low', "That's not a sample label.", 'NOT A SAMPLE LABEL', 'No decision: not a sample label'),
  'no-record': (o) => P('stop', 'buzz', `Stop. I can't find this one in any practical. ${TO_ONE_SIDE}`, null, `STOP ${o.sampleId}: no record in any practical`),
  'wrong-run': (o, s) => P('stop', 'buzz', o.run ? `Stop. That one's for ${runName(o.run)}. ${TO_ONE_SIDE}` : `Stop. That one's not for this practical. ${TO_ONE_SIDE}`, null, `STOP ${o.sampleId}: not in ${runName(s.runId)} (for ${runName(o.run)})`),
  duplicate: (o) => P('stop', 'buzz', `Stop. You've already used this one, in ${o.well}.`, null, `STOP ${o.sampleId}: already used in ${o.well}`),
  'label-conflict': (o) => P('stop', 'buzz', `Stop. The handwriting doesn't match the label. ${TO_ONE_SIDE}`, null, `STOP ${o.printed}: label conflict, handwriting reads ${o.handwriting}`),
  target: (o) => P('info', 'tick', o.repeat || o.labelCheck === 'pending' ? null : dropLine(o), null, `Scan ${o.sampleId}, target ${o.well}${o.repeat ? ' (same container)' : ''}`),
  'label-ok': (o) => P('ok', null, dropLine(o), null, `AI label check ${o.sampleId}: handwriting matches`),
  'label-unsure': (o) => P('info', null, dropLine(o), null, `AI label check ${o.sampleId}: unreadable, not used`),
  'label-stale': () => P('info', null, null, null, 'Late AI label result ignored'),
  'label-skipped': (o) => P('info', null, dropLine(o), null, `AI label check ${o.sampleId}: ${o.why === 'error' ? 'AI unavailable' : 'timed out'}, not used`),
  confirmed: (o, s, inputs) => P('ok', 'chime', o.allDone ? allInLine(o, inputs.voice) : null, null, `${o.well} done, ${o.sampleId} (${VIA_TEXT[o.via] || o.via})`),
  'no-target': () => P('warn', 'low', 'Pick up a container and check it first.', 'CHECK A CONTAINER FIRST', 'Refused: no container checked'),
  'wrong-well': (o) => P('warn', 'low', `Those drops go into ${o.well}, not ${o.said}.`, `INTO ${o.well}, NOT ${o.said}`, `Refused: said ${o.said}, drops go into ${o.well}`),
  'label-pending': () => P('warn', 'low', null, 'CHECKING LABEL · WAIT', 'Waiting for the AI label check'),
  'set-aside': (o) => P('ok', 'tick', null, null, `${o.sampleId} set aside (${REASON_TEXT[o.reason] || o.reason})`),
  'target-cleared': (o) => P('info', 'tick', null, null, `${o.sampleId} put back, no drops added`),
  'nothing-to-set-aside': () => P('info', 'low', null, 'NOTHING TO SET ASIDE', 'Nothing to set aside'),
  verified: (o, s) => P('ok', 'fanfare', verifiedLine(s.runId), null, `${runName(s.runId)} verified by ${o.by}`),
  'finish-refused': (o) => P('warn', 'low', missingLine(o), missingNotice(o), `Finish refused: ${(o.missing || []).join(', ')} missing`),
  repeat: (o, s) => P('info', null, repeatLine(s), null, 'Repeat'),
  'unknown-action': (o) => P('info', null, null, null, `Ignored unknown action ${o.type ?? ''}`.trim()),
  'bench-scanned': (o, s) =>
    P(o.toCheck ? 'warn' : 'ok', 'tick', benchLine(o, s), null, o.total ? `Bench scan: ${containers(o.total)}, ${o.forRun} for ${runName(s.runId)}, ${o.toCheck} to check` : 'Bench scan: nothing found'),
  'tube-in-hand': (o) => P('warn', 'low', 'Finish with this container first.', 'FINISH OR SET ASIDE THIS ONE FIRST', `Bench scan refused: ${o.sampleId} still in hand`),
};

/** `inputs` (what the wearer can use right now) only changes spoken lines; the log text never depends on it. */
export function present(outcome, state, inputs = { voice: true }) {
  const row = TABLE[outcome.code];
  if (!row) return P('info', null, null, null, `Outcome ${outcome.code}`);
  return row(outcome, state, inputs);
}

export const HELP_LINE = 'Pick up a container and say check. When the drops are in, say done or nod. After a stop, say set aside. At the end, say finish run.';

