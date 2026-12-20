// test/voice-clips.test.js
// The recorded voice clips: one file per line in both places, the effect timings match the effect files,
// nothing recorded parses as a command, and every line the demo speaks has a recording.

import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VOICE_LINES, EFFECT_MS, clipName, clipFor } from '../core/voice-lines.js';
import { parseUtterance } from '../core/intent.js';
import { HELP_LINE } from '../core/present.js';
import { TUBES } from '../core/scenario.js';
import { DEMO_BEATS, PLAYBOOK, seedTime } from '../core/script.js';
import { createSim } from '../stage/js/sources.js';
import { createAutopilot } from '../stage/js/autopilot.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const GLASSES_VOICE = join(root, 'glasses', 'assets', 'voice');
const STAGE_VOICE = join(root, 'stage', 'voice');
const tube = (tag) => TUBES.find((t) => t.tag === tag);

function wavInfo(buf) {
  assert.equal(buf.toString('ascii', 0, 4), 'RIFF');
  assert.equal(buf.toString('ascii', 8, 12), 'WAVE');
  let at = 12;
  let fmt = null;
  while (at + 8 <= buf.length) {
    const id = buf.toString('ascii', at, at + 4);
    const size = buf.readUInt32LE(at + 4);
    if (id === 'fmt ') fmt = { format: buf.readUInt16LE(at + 8), channels: buf.readUInt16LE(at + 10), rate: buf.readUInt32LE(at + 12), bits: buf.readUInt16LE(at + 22) };
    if (id === 'data') return { ...fmt, ms: (size / (fmt.rate * fmt.channels * (fmt.bits / 8))) * 1000 };
    at += 8 + size + (size % 2);
  }
  throw new Error('no data chunk');
}

test('every recorded line has one 16 kHz mono 16-bit clip, the same file for the glasses and the stage', () => {
  const names = VOICE_LINES.map(clipName);
  assert.equal(new Set(names).size, names.length, 'clip names are unique');
  for (const dir of [GLASSES_VOICE, STAGE_VOICE]) {
    assert.deepEqual(readdirSync(dir).filter((f) => f.endsWith('.wav')).sort(), names.map((n) => `${n}.wav`).sort(), dir);
  }
  for (const [i, name] of names.entries()) {
    const g = readFileSync(join(GLASSES_VOICE, `${name}.wav`));
    assert.ok(g.equals(readFileSync(join(STAGE_VOICE, `${name}.wav`))), `stage copy of "${VOICE_LINES[i]}"`);
    const info = wavInfo(g);
    assert.deepEqual([info.format, info.channels, info.rate, info.bits], [1, 1, 16000, 16], VOICE_LINES[i]);
    assert.ok(info.ms > 1000 && info.ms < 12000, `${VOICE_LINES[i]}: ${info.ms} ms`);
  }
});

test('a clip name follows the wording, so a reworded line never plays an old recording', () => {
  assert.equal(clipName('Silver nitrate. Three drops into A1.'), 'v-a2495f63');
  assert.notEqual(clipName('Silver nitrate. Three drops into A1.'), clipName('Silver nitrate. Three drops into A2.'));
  assert.equal(clipFor('Silver nitrate. Three drops into A1.'), 'v-a2495f63');
  assert.equal(clipFor('Silver nitrate. Three drops into A3.'), null);
  assert.equal(clipFor(''), null);
  assert.equal(clipFor('constructor'), null);
});

test('the effect lengths the clips wait for match the effect files', () => {
  for (const dir of [join(root, 'glasses', 'assets', 'sounds'), join(root, 'stage', 'sounds')]) {
    const files = readdirSync(dir).filter((f) => f.endsWith('.wav'));
    assert.deepEqual(files.map((f) => f.slice(0, -4)).sort(), Object.keys(EFFECT_MS).sort(), dir);
    for (const f of files) assert.ok(Math.abs(wavInfo(readFileSync(join(dir, f))).ms - EFFECT_MS[f.slice(0, -4)]) < 10, f);
  }
});

test('no recorded line, sentence or clause parses as a command if the mic hears it', () => {
  for (const line of VOICE_LINES) {
    const parts = [line, ...line.split(/(?<=[.?!])\s+/), ...line.split(/[.,?!]\s*/)].map((p) => p.trim()).filter(Boolean);
    for (const part of parts) assert.equal(parseUtterance(part), null, `"${part}" in "${line}"`);
  }
});

beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 }));
afterEach(() => mock.timers.reset());

const flush = () => new Promise((r) => setImmediate(r));

async function settle(ms = 5000) {
  for (let t = 0; t < ms; t += 100) {
    mock.timers.tick(100);
    await flush();
  }
}

function speakingSim(spoken, clock = () => Date.now()) {
  let seq = null;
  let last = null;
  const sim = createSim({
    log: () => {},
    clock,
    onSnapshot: (snap) => {
      last = snap;
      if (!snap.effect || snap.effect.seq === seq) return;
      seq = snap.effect.seq;
      if (snap.effect.presentation.speak) spoken.push(snap.effect.presentation.speak);
    },
  });
  sim.start();
  return { sim, last: () => last };
}

/** Steps: a spoken command, a container picked up and checked, injected codes, a nod or tap, or loud room on or off. */
async function play(steps) {
  const spoken = [];
  const { sim } = speakingSim(spoken);
  for (const step of steps) {
    if (step.say) sim.command({ type: 'say', text: step.say });
    else if (step.tube) {
      sim.command({ type: 'mockNext', tag: step.tube });
      sim.command({ type: 'check' });
    } else if (step.codes) sim.command({ type: 'check', codes: step.codes });
    else if (step.gesture) sim.command({ type: step.gesture });
    else if ('loud' in step) sim.setLoudRoom(step.loud);
    await settle();
  }
  return spoken;
}


const SLIPS = [
  [{ say: 'repeat' }, { say: 'start run' }, { say: 'repeat' }, { say: 'done' }, { codes: [] }, { codes: [tube('T1').code, tube('T2').code] }, { codes: ['hello'] }, { codes: ['S-150|T9'] }, { say: 'repeat' }, { tube: 'T2' }, { say: 'set aside' }],
  [{ say: 'start run' }, { tube: 'T1' }, { say: 'A2 done' }, { say: 'bench scan' }, { say: 'done' }, { say: 'finish run' }, { tube: 'T2' }, { say: 'A1 done' }],
  [{ say: 'start run' }, { say: 'finish run' }, { tube: 'T2' }, { say: 'done' }, { say: 'finish run' }, { tube: 'T2' }, { say: 'set aside' }],
  [{ say: 'start run' }, { tube: 'T1' }, { say: 'done' }, { loud: true }, { tube: 'T2' }, { gesture: 'tap' }, { gesture: 'tap' }, { loud: false }, { say: 'repeat' }],
];

test('the playbook run speaks the nine recorded lines in order', async () => {
  assert.deepEqual(await play(PLAYBOOK), [
    "I see four containers. One's ready for Practical 12, three need a closer look.",
    'Practical 12 is set. Two reagents today, wells A1 and A2.',
    'Silver nitrate. Three drops into A1.',
    "Stop. That one's for Practical 13. Put it to one side.",
    "Stop. The handwriting doesn't match the label. Put it to one side.",
    "Stop. You've already used this one, in A1.",
    'Barium chloride. Two drops into A2.',
    "That's both wells. Say finish run when you're ready.",
    'Practical 12 is verified. Nice work.',
  ]);
});

test('every line the playbook and the autopilot show speak has a recording, and every recording is spoken somewhere', async () => {
  const demo = new Set(await play(PLAYBOOK));
  const spoken = new Set([HELP_LINE, ...demo]);
  for (const steps of SLIPS) for (const line of await play(steps)) spoken.add(line);

  const showSpoken = [];
  let offset = 0;
  let ended = false;
  const show = speakingSim(showSpoken, () => Date.now() + offset);
  const pilot = createAutopilot({
    beats: DEMO_BEATS,
    getSource: () => show.sim,
    getSnapshot: show.last,
    log: () => {},
    onBeat: (beat) => {
      if (beat.seedAt) offset = seedTime(beat.seedAt) - Date.now();
    },
    onEnd: () => (ended = true),
  });
  pilot.start();
  for (let t = 0; t < 400_000 && !ended; t += 100) {
    mock.timers.tick(100);
    await flush();
  }
  assert.ok(ended, 'show finished');
  for (const line of showSpoken) {
    spoken.add(line);
    demo.add(line);
  }

  const missing = [...demo].filter((line) => !clipFor(line));
  assert.deepEqual(missing, [], 'lines spoken with no recording');
  const unused = VOICE_LINES.filter((line) => !spoken.has(line));
  assert.deepEqual(unused, [], 'recordings no path speaks');
});
