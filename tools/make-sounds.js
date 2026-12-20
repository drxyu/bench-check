// tools/make-sounds.js
// Synthesizes the demo's sound effects as small mono WAV files for the glasses and the stage.
// Everything is generated here, so there are no third-party audio assets.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const RATE = 22050;

const TAU = Math.PI * 2;
const note = (n) => 440 * 2 ** ((n - 69) / 12);

function buffer(seconds) {
  return new Float32Array(Math.ceil(seconds * RATE));
}

/** Bell-like tone: a few decaying partials. */
function bell(out, start, freq, dur, gain = 1, decay = 6) {
  const s0 = Math.floor(start * RATE);
  const n = Math.floor(dur * RATE);
  const partials = [[1, 1], [2.01, 0.35], [3.02, 0.12], [4.17, 0.05]];
  for (let i = 0; i < n && s0 + i < out.length; i += 1) {
    const t = i / RATE;
    const env = Math.min(1, t / 0.004) * Math.exp(-decay * t);
    let v = 0;
    for (const [mult, amp] of partials) v += amp * Math.sin(TAU * freq * mult * t);
    out[s0 + i] += gain * env * v;
  }
}

function sine(out, start, f0, f1, dur, gain = 1, attack = 0.005, release = 0.03) {
  const s0 = Math.floor(start * RATE);
  const n = Math.floor(dur * RATE);
  let phase = 0;
  for (let i = 0; i < n && s0 + i < out.length; i += 1) {
    const t = i / RATE;
    const f = f0 + (f1 - f0) * (i / n);
    phase += (TAU * f) / RATE;
    const env = Math.min(1, t / attack) * Math.min(1, (dur - t) / release);
    out[s0 + i] += gain * env * Math.sin(phase);
  }
}

function square(out, start, freq, dur, gain = 1) {
  const s0 = Math.floor(start * RATE);
  const n = Math.floor(dur * RATE);
  for (let i = 0; i < n && s0 + i < out.length; i += 1) {
    const t = i / RATE;
    const env = Math.min(1, t / 0.004) * Math.min(1, (dur - t) / 0.02);
    let v = 0;
    for (let k = 1; k <= 9; k += 2) v += Math.sin(TAU * freq * k * t) / k;
    out[s0 + i] += gain * env * v;
  }
}

const SOUNDS = {
  tick() {
    const b = buffer(0.07);
    bell(b, 0, 2093, 0.07, 1, 60);
    return b;
  },
  scan() {
    const b = buffer(0.16);
    sine(b, 0, 1200, 1250, 0.05, 0.8);
    sine(b, 0.07, 1600, 1680, 0.07, 0.8);
    return b;
  },
  lock() {
    const b = buffer(0.42);
    bell(b, 0, note(76), 0.3, 0.8, 9);
    bell(b, 0.12, note(83), 0.3, 0.9, 8);
    return b;
  },
  chime() {
    const b = buffer(0.62);
    bell(b, 0, note(88), 0.5, 0.8, 7);
    bell(b, 0.11, note(93), 0.5, 1, 6);
    return b;
  },
  buzz() {
    const b = buffer(0.66);
    for (let k = 0; k < 3; k += 1) {
      square(b, k * 0.22, 155, 0.16, 0.55);
      square(b, k * 0.22, 207, 0.16, 0.35);
    }
    return b;
  },
  low() {
    const b = buffer(0.22);
    sine(b, 0, 330, 250, 0.2, 1, 0.01, 0.06);
    return b;
  },
  ai() {
    const b = buffer(0.42);
    for (let i = 0; i < 6; i += 1) bell(b, i * 0.05, note(84 + i * 2), 0.18, 0.35, 18);
    return b;
  },
  fanfare() {
    const b = buffer(1.5);
    [72, 76, 79].forEach((n, i) => bell(b, i * 0.12, note(n), 0.5, 0.75, 6));
    bell(b, 0.38, note(84), 1.1, 1, 2.6);
    bell(b, 0.38, note(79), 1.1, 0.45, 2.6);
    bell(b, 0.38, note(76), 1.1, 0.35, 2.6);
    return b;
  },
};

function toWav(samples) {
  let peak = 0;
  for (const v of samples) peak = Math.max(peak, Math.abs(v));
  const scale = peak > 0 ? 0.7 / peak : 0;
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((v, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v * scale)) * 32767), i * 2));
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

const outDirs = [join(root, 'glasses', 'assets', 'sounds'), join(root, 'stage', 'sounds')];
for (const dir of outDirs) mkdirSync(dir, { recursive: true });
let total = 0;
for (const [name, make] of Object.entries(SOUNDS)) {
  const wav = toWav(make());
  total += wav.length;
  for (const dir of outDirs) writeFileSync(join(dir, `${name}.wav`), wav);
  console.log(`[sounds] ${name}.wav ${(wav.length / 1024).toFixed(1)} KB`);
}
console.log(`[sounds] total ${(total / 1024).toFixed(1)} KB per copy`);
