// stage/js/sources.js
// Where the stage's snapshots come from. "sim" runs the glasses' own controller in the browser with
// scripted tubes and a simulated AI read. "follow" receives the real glasses' snapshots through the
// stage server and sends operator commands back. Both take the same command vocabulary as the glasses.
// The loud-room and AI-offline switches are simulated in "sim" and sent to the glasses as settings in
// "follow" (voice mock/auto, AI label check off/auto).

import { createController } from '../core/controller.js';
import { MOCK_TUBE_ORDER, LABEL_DELAY_MS, scriptStep } from '../core/script.js';
import { findTube } from '../core/scenario.js';

const SCAN_MS = 700;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function createSim({ log, clock, onSnapshot }) {
  const values = { voice: 'auto', camera: 'mock', vision: 'auto', nod: 'on', sound: 'on', speech: 'on', heard: 'on', link: 'off' };
  const settings = { get: (k) => values[k], set: (k, v) => (values[k] = v) };
  let index = 0;
  let forced = null;
  let generation = 0;
  let loudRoom = false;
  let aiOffline = false;

  const camera = {
    async read() {
      const startedIn = generation;
      await wait(SCAN_MS);
      const tag = forced ?? MOCK_TUBE_ORDER[index % MOCK_TUBE_ORDER.length];
      if (startedIn === generation) {
        forced = null;
        index = scriptStep(index, tag);
      }
      const tube = findTube(tag);
      log('sim', `camera reads ${tube.code}`);
      return { codes: [tube.code], source: 'mock', photo: null };
    },
    status: () => ({ mode: 'mock', ok: true, detail: 'scripted tubes' }),
    resetMock() {
      index = 0;
      forced = null;
      generation += 1;
    },
  };
  const vision = {
    enabled: () => values.vision !== 'off',
    status: () => (values.vision === 'off' ? { mode: 'off', ok: false } : { mode: 'real', ok: !aiOffline, detail: aiOffline ? 'offline (simulated)' : 'simulated read' }),
    async readHandwriting({ tag }) {
      await wait(LABEL_DELAY_MS);
      if (aiOffline) throw new Error('AI offline (simulated)');
      return findTube(tag)?.handwriting ?? null;
    },
  };
  const voice = {
    isListening: () => !loudRoom,
    status: () => ({ mode: 'real', ok: !loudRoom, detail: loudRoom ? 'loud room (simulated)' : 'listening' }),
  };
  const speaker = { sound() {}, say() {} };
  const link = { publish() {}, status: () => ({ mode: 'off', ok: false }) };
  const controller = createController({ caps: { camera, vision, voice, speaker, link }, settings, log, clock, onChange: onSnapshot });

  return {
    kind: 'sim',
    start: () => controller.emit(),
    stop() {},
    command(cmd) {
      if (cmd?.type === 'mockNext') {
        forced = findTube(cmd.tag) ? cmd.tag : null;
        log('sim', `next tube ${forced ?? '(script order)'}`);
        return null;
      }
      return controller.command(cmd);
    },
    wearerSays: (text) => controller.hear(text, 'voice'),
    toggles: {
      loudRoom: () => loudRoom,
      aiOffline: () => aiOffline,
    },
    setLoudRoom(on) {
      loudRoom = Boolean(on);
      controller.emit();
    },
    setAiOffline(on) {
      aiOffline = Boolean(on);
      controller.emit();
    },
  };
}

export function createFollow({ log, onSnapshot, onLink }) {
  let source = null;
  let switches = null;
  let gotSnapshot = false;

  async function command(cmd) {
    try {
      const res = await fetch('/link/command', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ command: cmd }) });
      if (!res.ok) log('follow', `command refused: HTTP ${res.status}`);
      else log('follow', `sent ${JSON.stringify(cmd)}`);
    } catch (err) {
      log('follow', `command failed: ${err.message}`);
    }
  }

  return {
    kind: 'follow',
    start() {
      source = new EventSource('/link/stream');
      source.onopen = () => {
        log('follow', 'stream open');
        onLink('waiting');
      };
      source.onmessage = (e) => {
        try {
          const msg = JSON.parse(e.data);
          if (msg && msg.presence) onLink(msg.presence.glasses && gotSnapshot ? 'live' : 'waiting');
          if (msg && msg.snapshot && msg.snapshot.state) {
            gotSnapshot = true;
            switches = msg.snapshot.switches || null;
            onLink('live');
            onSnapshot(msg.snapshot);
          }
        } catch (err) {
          log('follow', `bad message: ${err.message}`);
        }
      };
      source.onerror = () => {
        log('follow', 'stream error');
        gotSnapshot = false;
        onLink('down');
      };
    },
    stop() {
      source?.close();
      source = null;
    },
    command,
    wearerSays: (text) => command({ type: 'say', text }),
    /** What the glasses last reported, so a reload or a lost command never leaves the stage guessing. */
    toggles: {
      loudRoom: () => switches?.voice === 'mock',
      aiOffline: () => switches?.vision === 'off',
    },
    setLoudRoom(on) {
      command({ type: 'setting', key: 'voice', value: on ? 'mock' : 'auto' });
    },
    setAiOffline(on) {
      command({ type: 'setting', key: 'vision', value: on ? 'off' : 'auto' });
    },
  };
}
