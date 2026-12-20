// tools/make-voice.js
// Records every line in core/voice-lines.js with the Kokoro text-to-speech model (voice af_heart) as 16 kHz mono 16-bit WAV
// (small enough for the 2 MB app limit) into glasses/assets/voice and stage/voice. Only missing clips are made
// (--all remakes every one), and clips no line uses any more are removed.
// One-time setup of the voice model (about 200 MB, kept outside the project), on macOS:
//   brew install python@3.13
//   D=~/Library/Caches/bench-check-voice; mkdir -p $D; /opt/homebrew/bin/python3.13 -m venv $D/venv
//   $D/venv/bin/pip install kokoro-onnx soundfile
//   curl -L -o $D/kokoro-v1.0.fp16.onnx https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/kokoro-v1.0.fp16.onnx
//   curl -L -o $D/voices-v1.0.bin https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/voices-v1.0.bin

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, copyFileSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { homedir, tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VOICE_LINES, clipName } from '../core/voice-lines.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(homedir(), 'Library', 'Caches', 'bench-check-voice');
const PYTHON = join(CACHE, 'venv', 'bin', 'python');
const VOICE = 'af_heart';
const glassesDir = join(root, 'glasses', 'assets', 'voice');
const stageDir = join(root, 'stage', 'voice');

let tmp = null;

function fail(message) {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
  console.error(`[voice] ${message}`);
  process.exit(1);
}

const wanted = VOICE_LINES.map((text) => ({ name: clipName(text), text }));
if (new Set(wanted.map((c) => c.name)).size !== wanted.length) fail('two lines share a clip name; reword one of them');

for (const dir of [glassesDir, stageDir]) mkdirSync(dir, { recursive: true });
const file = (dir, c) => join(dir, `${c.name}.wav`);
const todo = process.argv.includes('--all') ? wanted : wanted.filter((c) => !existsSync(file(glassesDir, c)));

if (todo.length) {
  for (const need of [PYTHON, join(CACHE, 'kokoro-v1.0.fp16.onnx'), join(CACHE, 'voices-v1.0.bin')]) {
    if (!existsSync(need)) fail(`missing ${need}; see the setup steps at the top of tools/make-voice.js`);
  }
  tmp = mkdtempSync(join(tmpdir(), 'bench-voice-'));
  console.log(`[voice] recording ${todo.length} of ${wanted.length} lines with ${VOICE}`);
  const run = spawnSync(PYTHON, ['-I', join(root, 'tools', 'voice-tts.py'), CACHE, tmp, VOICE], {
    input: JSON.stringify(todo),
    encoding: 'utf8',
  });
  if (run.status !== 0) fail(`voice model failed (exit ${run.status}):\n${run.stderr}`);
  process.stdout.write(`${run.stdout.trimEnd().replace(/^/gm, '[voice] ')}\n`);
  for (const c of todo) {
    const conv = spawnSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', join(tmp, `${c.name}.wav`), file(glassesDir, c)], { encoding: 'utf8' });
    if (conv.status !== 0) fail(`afconvert failed for "${c.text}": ${conv.stderr}`);
  }
  rmSync(tmp, { recursive: true, force: true });
}

for (const c of wanted) {
  const src = file(glassesDir, c);
  const dst = file(stageDir, c);
  if (!existsSync(dst) || !readFileSync(dst).equals(readFileSync(src))) copyFileSync(src, dst);
}

const keep = new Set(wanted.map((c) => `${c.name}.wav`));
for (const dir of [glassesDir, stageDir]) {
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.wav') && !keep.has(n))) {
    rmSync(join(dir, f));
    console.log(`[voice] removed unused ${f}`);
  }
}

const bytes = wanted.reduce((sum, c) => sum + statSync(file(glassesDir, c)).size, 0);
console.log(`[voice] ${wanted.length} clips, ${(bytes / 1024).toFixed(0)} KB -> glasses/assets/voice and stage/voice`);
