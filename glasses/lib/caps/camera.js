// glasses/lib/caps/camera.js
// Reads the tube barcode from video frames, look after look, until a code is found or the read's 5 s run out;
// a miss leaves the camera on for the next check. "real" reports a failed read as a failure; "mock" hands out
// the scripted tube queue.

import { MOCK_TUBE_ORDER, scriptStep } from '../core/script.js';
import { readCodes } from '../core/codes.js';
import { findTube } from '../core/scenario.js';
import { clearTimer } from '../core/timers.js';

const MOCK_DELAY_MS = 700;
const STREAM_SIZE = { width: 1280, height: 720 };
const OPEN_TIMEOUT_MS = 4000;
export const READ_TIMEOUT_MS = 5000;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function withTimeout(promise, ms, label) {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimer(timer));
}

function stopTracks(stream) {
  try {
    for (const t of stream.getTracks()) t.stop();
  } catch {
    // ignore
  }
}

export function createMockTubes({ log }) {
  let index = 0;
  let forced = null;
  let generation = 0;
  return {
    /** Bumped by reset; a read that started before a reset does not move the script. */
    generation: () => generation,
    peek: () => forced ?? MOCK_TUBE_ORDER[index % MOCK_TUBE_ORDER.length],
    setNext(tag) {
      forced = findTube(tag) ? tag : null;
      log('mock', `next tube ${forced ?? '(script order)'}`);
    },
    reset() {
      index = 0;
      forced = null;
      generation += 1;
    },
    /** A real read of the tube the script expects next counts, so a later fallback carries on from there. */
    observe(codes, startedIn = generation) {
      if (startedIn !== generation) return;
      const r = readCodes(codes);
      if (r.kind === 'one' && r.parsed.ok && r.parsed.tag) index = scriptStep(index, r.parsed.tag);
    },
    /** startedIn is when the check began; a stale read (a reset came since) leaves the script and the next tube alone. */
    async read(startedIn = generation, delayMs = MOCK_DELAY_MS) {
      if (delayMs > 0) await wait(delayMs);
      const tag = forced ?? MOCK_TUBE_ORDER[index % MOCK_TUBE_ORDER.length];
      if (startedIn === generation) {
        forced = null;
        index = scriptStep(index, tag);
      }
      const tube = findTube(tag);
      log('mock', `camera returns ${tube.code}`);
      return { codes: [tube.code], source: 'mock', photo: null, tube: tag };
    },
  };
}

function detectorClass() {
  return typeof BarcodeDetector !== 'undefined' ? BarcodeDetector : null;
}

export function createCamera({ settings, log }) {
  const mock = createMockTubes({ log });
  let stream = null;
  let capture = null;
  let detector = null;
  let status = { mode: settings.get('camera') === 'mock' ? 'mock' : 'idle', ok: true, detail: '' };
  const inProgress = new Set();
  let suspended = false;
  /** Hidden with no read or photo running: anything still asking for the camera was given up on. */
  const hiddenAndIdle = () => suspended && inProgress.size === 0;
  let opening = null;

  const setStatus = (mode, ok, detail = '') => {
    status = { mode, ok, detail };
  };

  /** One open at a time: the warm-up and a check that follows it share the same open. */
  async function ensure() {
    if (capture && stream) return;
    if (hiddenAndIdle()) throw new Error('app hidden');
    if (!opening) {
      opening = open().finally(() => {
        opening = null;
      });
    }
    await opening;
  }

  async function open() {
    const Detector = detectorClass();
    if (!Detector) throw new Error('BarcodeDetector unavailable');
    if (!detector) {
      // The container labels are QR codes; each extra format slows every look.
      detector = new Detector({ formats: ['qr_code'] });
      try {
        const formats = typeof Detector.getSupportedFormats === 'function' ? await Detector.getSupportedFormats() : null;
        log('camera', `barcode formats ${JSON.stringify(formats)}`);
        log('camera', `on-device text reader (TextDetector) ${typeof TextDetector === 'undefined' ? 'not available' : 'available'}`);
      } catch {
        // informational only
      }
    }
    const devices = typeof navigator !== 'undefined' ? navigator.mediaDevices : null;
    if (!devices || typeof devices.getUserMedia !== 'function') throw new Error('getUserMedia unavailable');
    if (typeof ImageCapture === 'undefined') throw new Error('ImageCapture unavailable');
    const opening = devices.getUserMedia({ audio: false, video: { facingMode: 'environment', ...STREAM_SIZE } });
    try {
      stream = await withTimeout(opening, OPEN_TIMEOUT_MS, 'camera open');
    } catch (err) {
      opening.then(stopTracks).catch(() => {});
      throw err;
    }
    if (hiddenAndIdle()) {
      log('camera', 'opened after the app was hidden and nothing needs it; closing');
      release();
      throw new Error('app hidden');
    }
    const track = stream.getVideoTracks()[0];
    if (!track) throw new Error('no video track');
    capture = new ImageCapture(track);
    try {
      log('camera', `stream ${JSON.stringify(track.getSettings ? track.getSettings() : {})}`);
    } catch {
      // informational only
    }
  }

  async function detectInput(input) {
    const results = await detector.detect(input);
    return (results || []).map((r) => String(r.rawValue ?? '')).filter(Boolean);
  }

  /** Starts another look only while the last look's own time still fits before the deadline. */
  async function readFrames(deadline) {
    const started = Date.now();
    let looks = 0;
    let last = 0;
    while (Date.now() + last < deadline) {
      const lookStarted = Date.now();
      const frame = await capture.grabFrame();
      const grabbed = Date.now();
      let codes;
      try {
        codes = await detectInput(frame);
      } finally {
        try {
          frame.close();
        } catch {
          // already released
        }
      }
      looks += 1;
      last = Date.now() - lookStarted;
      log('camera', `look ${looks}: grab ${grabbed - lookStarted} ms, read ${Date.now() - grabbed} ms, ${codes.length} code(s)`);
      if (codes.length) return { codes, source: 'frame', photo: null };
    }
    log('camera', `no code in ${looks} looks over ${Date.now() - started} ms`);
    return { codes: [], source: 'frame', photo: null };
  }

  async function photo(mode = 'wide') {
    await ensure();
    const started = Date.now();
    const blob = await capture.takePhoto({ mode, quality: 'high', enableSystemPreview: false });
    log('camera', `photo ${mode} ${blob?.type} ${blob?.size} bytes in ${Date.now() - started} ms`);
    return blob;
  }

  async function readReal(deadline) {
    await ensure();
    return readFrames(deadline);
  }

  function release() {
    if (stream) stopTracks(stream);
    stream = null;
    capture = null;
  }

  /** Counts as running until it settles or times out, whichever is first; while hidden, the camera closes after the last. */
  async function using(work, ms, label) {
    const token = {};
    inProgress.add(token);
    try {
      return await withTimeout(work(), ms, label);
    } finally {
      inProgress.delete(token);
      if (hiddenAndIdle() && stream) {
        log('camera', `off after the ${label} (app hidden)`);
        release();
      }
    }
  }

  return {
    mock,
    status: () => status,
    previewStream: async () => {
      await ensure();
      return stream;
    },
    async read() {
      const mode = settings.get('camera');
      const startedIn = mock.generation();
      if (mode === 'mock') {
        setStatus('mock', true, 'scripted tubes');
        return mock.read(startedIn);
      }
      const deadline = Date.now() + READ_TIMEOUT_MS;
      try {
        const r = await using(() => readReal(deadline), READ_TIMEOUT_MS, 'camera read');
        setStatus('real', true, r.source);
        mock.observe(r.codes, startedIn);
        return r;
      } catch (err) {
        const detail = String(err?.message || err);
        log('camera', `real read failed: ${detail}`);
        release();
        setStatus('real', false, detail);
        throw err;
      }
    },
    photo: (mode) => using(() => photo(mode), READ_TIMEOUT_MS, 'camera photo'),
    /** Opens the camera when a run starts, so the first check does not spend its time budget on the open. */
    warm() {
      const mode = settings.get('camera');
      if (mode === 'mock') return;
      using(ensure, OPEN_TIMEOUT_MS, 'camera warm-up').then(
        () => log('camera', 'warm-up: camera open for the first check'),
        (err) => {
          const detail = String(err?.message || err);
          log('camera', `warm-up failed: ${detail}`);
        },
      );
    },
    resetMock: () => mock.reset(),
    release,
    suspend() {
      suspended = true;
      if (hiddenAndIdle()) release();
      log('camera', inProgress.size ? 'app hidden: off after the read in progress' : 'app hidden: off');
    },
    resume() {
      suspended = false;
    },
  };
}
