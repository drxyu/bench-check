// GENERATED from core/script.js by tools/sync-core.js. Edit core/script.js, not this copy.
// core/script.js
// The demo script: the beats the presenter performs, with seeded clock times for the video and
// autopilot hold times for the stage. The glasses' mock camera hands out containers in MOCK_TUBE_ORDER.
// Beat kinds: title and caption beats only change the stage; action beats say, nod, tap or flip a
// stage switch (loud room, AI offline); the qr beat holds on the run-record card.

export const DEMO_DAY = Object.freeze({ year: 2026, monthIndex: 11, day: 17 });

/** Local time on the demo day; "10:41:12" -> epoch ms. */
export function seedTime(hhmmss) {
  const [h, m, s = 0] = String(hhmmss).split(':').map(Number);
  return new Date(DEMO_DAY.year, DEMO_DAY.monthIndex, DEMO_DAY.day, h, m, s).getTime();
}

export const LABEL_DELAY_MS = 1400;

export const DEMO_BEATS = Object.freeze([
  { id: 'open', kind: 'title', holdMs: 34000, caption: null },
  { id: 'setup', kind: 'caption', holdMs: 16000, caption: 'Practical 12: a first-year student tests an unknown solution. One TA watches 25 students.' },
  { id: 'B1', say: 'bench scan', seedAt: '10:40:16', holdMs: 14000, caption: 'One look at the bench: four containers. The beaker is for Practical 13, and two carry the same code' },
  { id: 'N1', say: 'start run', seedAt: '10:40:30', holdMs: 9000, caption: 'Practical 12 is sent to the glasses and locks: wells A1 and A2' },
  { id: 'N2', say: 'check', tube: 'T1', seedAt: '10:40:55', holdMs: 9000, caption: 'Silver nitrate, in the brown bottle. The AI reads the handwriting: three drops into A1' },
  { id: 'N3', say: 'done', seedAt: '10:41:12', holdMs: 6000, caption: 'Done, by voice' },
  { id: 'E3', say: 'A2 done', seedAt: '10:41:30', holdMs: 7000, caption: 'Too early: no bottle checked for A2' },
  { id: 'E4', say: 'finish run', seedAt: '10:41:40', holdMs: 8000, caption: 'Too early: A2 is still empty' },
  { id: 'E1', say: 'check', tube: 'T3', seedAt: '10:42:05', holdMs: 15000, caption: 'The beaker: sodium hydroxide left out for Practical 13. Flagged in the scan, picked up anyway' },
  { id: 'N5', say: 'set aside', seedAt: '10:42:20', holdMs: 5000, caption: 'Wrong practical, set aside' },
  { id: 'E2', say: 'check', tube: 'T4', seedAt: '10:42:40', holdMs: 18000, caption: 'A reused flask: the printed label says barium chloride, the handwriting says lead nitrate. The AI stops it' },
  { id: 'E2b', say: 'set aside', seedAt: '10:42:58', holdMs: 5000, caption: 'Relabeled flask set aside' },
  { id: 'L1', toggle: 'loudRoom', on: true, holdMs: 7000, caption: 'Loud room: voice is off. Tap and nod still work' },
  { id: 'L2', tap: true, tube: 'T1', seedAt: '10:43:25', holdMs: 12000, caption: 'Out of habit, the silver nitrate again. It is already in A1' },
  { id: 'L3', tap: true, seedAt: '10:43:40', holdMs: 5000, caption: 'Tap to set it aside' },
  { id: 'L4', toggle: 'loudRoom', on: false, holdMs: 4000, caption: 'Voice back on' },
  { id: 'O1', toggle: 'aiOffline', on: true, holdMs: 6000, caption: 'AI offline: the barcode rule still decides on the glasses' },
  { id: 'O2', say: 'check', tube: 'T2', seedAt: '10:44:05', holdMs: 9000, caption: 'Barium chloride, in the glass bottle: two drops into A2. Label marked not checked' },
  { id: 'O3', nod: true, seedAt: '10:44:25', holdMs: 6000, caption: 'Hands full: done with a nod' },
  { id: 'O4', toggle: 'aiOffline', on: false, holdMs: 4000, caption: 'AI back online' },
  { id: 'N8', say: 'finish run', seedAt: '10:45:00', holdMs: 9000, caption: 'Practical 12 verified. The record goes to the TA' },
  { id: 'qr', kind: 'qr', holdMs: 24000, caption: 'The TA scans for the record' },
  { id: 'close', kind: 'title', holdMs: 14000, caption: null },
]);

/** The demo video's run, one entry per thing the wearer does: say a command, check a container (tube) or nod. */
export const PLAYBOOK = Object.freeze([
  { say: 'bench scan' },
  { say: 'start run' },
  { tube: 'T1' },
  { say: 'done' },
  { tube: 'T3' },
  { say: 'set aside' },
  { tube: 'T4' },
  { say: 'set aside' },
  { tube: 'T1' },
  { say: 'set aside' },
  { tube: 'T2' },
  { gesture: 'nod' },
  { say: 'finish run' },
].map((step) => Object.freeze(step)));

export const MOCK_TUBE_ORDER = Object.freeze(DEMO_BEATS.filter((b) => b.tube).map((b) => b.tube));

/** Any read of the tube the script expects next (forced, scripted or real) moves the script on; others leave it. */
export function scriptStep(index, tag) {
  return MOCK_TUBE_ORDER[index % MOCK_TUBE_ORDER.length] === tag ? index + 1 : index;
}

const TOGGLE_TEXT = { loudRoom: ['loud room on (Z)', 'loud room off (Z)'], aiOffline: ['AI offline (X)', 'AI back online (X)'] };

/** What the presenter (or the autopilot) does on a beat, in words. */
export function beatAction(beat) {
  if (beat.kind === 'title') return 'title card (T)';
  if (beat.kind === 'qr') return 'practical record QR (Q)';
  if (beat.kind === 'caption') return 'narrate';
  if (beat.toggle) return TOGGLE_TEXT[beat.toggle][beat.on ? 0 : 1];
  const act = beat.say ? `say "${beat.say}"` : beat.nod ? 'nod' : beat.tap ? 'tap the glasses' : '?';
  return beat.tube ? `${act}, pick up container ${beat.tube.slice(1)}` : act;
}

export const RUN_OF_SHOW_MS = DEMO_BEATS.reduce((sum, b) => sum + b.holdMs, 0);
