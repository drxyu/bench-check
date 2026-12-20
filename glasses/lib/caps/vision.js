// glasses/lib/caps/vision.js
// AI label check: asks the glasses' vision model to read only the handwriting on the tube.
// It returns the text it read (or null); the run rules compare it with the barcode, so the model never decides.
// Mock mode answers from the made-up tube list, keyed on the tube tag printed in the barcode.

import { findTube } from '../core/scenario.js';

/** The scripted handwriting read; it must fit the check budget after the slowest camera read. */
export const SCRIPTED_READ_MS = 1300;
const MAX_SIDE = 1024;
const SYSTEM = [
  'You read handwriting on laboratory sample tubes.',
  'Ignore every barcode, QR code and printed text. Report only what is written by hand with a pen or marker.',
  'Answer with JSON only, in this form: {"handwritten": "S-108"}.',
  'If there is no handwriting, or you cannot read it with certainty, answer {"handwritten": null}.',
].join(' ');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function parseHandwritingAnswer(answer) {
  const text = String(answer ?? '').trim();
  if (!text) return null;
  const json = /\{[\s\S]*\}/.exec(text);
  if (json) {
    try {
      const value = JSON.parse(json[0]).handwritten;
      return typeof value === 'string' && value.trim() ? value.trim() : null;
    } catch {
      return null;
    }
  }
  return null;
}

async function blobToDataUrl(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return `data:${blob.type || 'image/jpeg'};base64,${btoa(binary)}`;
}

async function shrink(blob, log) {
  if (typeof createImageBitmap !== 'function' || typeof Canvas === 'undefined') return blob;
  const started = Date.now();
  try {
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);
    const canvas = new Canvas(w, h);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h);
    bitmap.close?.();
    const out = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
    log('vision', `image ${blob.size} -> ${out.size} bytes (${w}x${h}) in ${Date.now() - started} ms`);
    return out;
  } catch (err) {
    log('vision', `resize skipped: ${String(err?.message || err)}`);
    return blob;
  }
}

export function createVision({ settings, log, camera }) {
  let status = { mode: settings.get('vision') === 'mock' ? 'mock' : 'idle', ok: true, detail: '' };
  const setStatus = (mode, ok, detail = '') => {
    status = { mode, ok, detail };
  };

  const scriptedHandwriting = (tag) => (tag ? findTube(tag)?.handwriting ?? null : null);

  async function mockRead(tag) {
    await wait(SCRIPTED_READ_MS);
    const hw = scriptedHandwriting(tag);
    log('vision', `mock read ${tag ?? '(no tag)'} -> ${hw}`);
    return hw;
  }

  let modelReady = false;
  let ahead = null;

  async function ensureModel() {
    if (modelReady) return;
    if (typeof LanguageModel === 'undefined') throw new Error('LanguageModel unavailable');
    const availability = typeof LanguageModel.availability === 'function' ? await LanguageModel.availability() : 'unknown';
    log('vision', `model availability ${availability}`);
    if (availability === 'unavailable') throw new Error('model unavailable');
    modelReady = true;
  }

  const newSession = () => LanguageModel.create({ initialPrompts: [{ role: 'system', content: SYSTEM }] });

  const destroy = (session) => {
    try {
      session.destroy();
    } catch {
      // ignore
    }
  };

  /** Makes the next check's session now, so the check does not wait for it. */
  function warm() {
    const mode = settings.get('vision');
    if (ahead || mode === 'mock' || mode === 'off') return;
    const started = Date.now();
    const made = ensureModel().then(newSession);
    ahead = made;
    made.then(
      () => log('vision', `model session made ahead in ${Date.now() - started} ms`),
      (err) => {
        if (ahead === made) ahead = null;
        log('vision', `model session not made ahead: ${String(err?.message || err)}`);
      },
    );
  }

  function release() {
    const made = ahead;
    ahead = null;
    made?.then(destroy, () => {});
  }

  async function ask(session, url) {
    try {
      return await session.prompt([
        {
          role: 'user',
          content: [
            { type: 'text', text: 'What is handwritten on this tube label?' },
            { type: 'image_url', image_url: { url } },
          ],
        },
      ]);
    } finally {
      destroy(session);
    }
  }

  async function realRead(photo) {
    const started = Date.now();
    try {
      await ensureModel();
      const image = await shrink(photo || (await camera.photo('telephoto')), log);
      const url = await blobToDataUrl(image);
      const made = ahead;
      ahead = null;
      const ready = made ? await made.catch(() => null) : null;
      let answer;
      let sessionMs = null;
      const asked = Date.now();
      if (ready) {
        try {
          answer = await ask(ready, url);
        } catch (err) {
          log('vision', `made-ahead session failed (${String(err?.message || err)}); asking a fresh one`);
        }
      }
      if (answer === undefined) {
        const t = Date.now();
        const session = await newSession();
        sessionMs = Date.now() - t;
        answer = await ask(session, url);
      }
      const session = sessionMs === null ? 'session made ahead' : `session ${sessionMs} ms`;
      log('vision', `answer in ${Date.now() - asked} ms (${session}, total ${Date.now() - started} ms): ${String(answer).slice(0, 160)}`);
      return parseHandwritingAnswer(answer);
    } catch (err) {
      modelReady = false;
      throw err;
    } finally {
      warm();
    }
  }

  return {
    warm,
    release,
    enabled: () => settings.get('vision') !== 'off',
    status: () => (settings.get('vision') === 'off' ? { mode: 'off', ok: false, detail: 'switched off' } : status),
    /** The answer for a check the model did not answer in time: scripted while the AI is on, otherwise none. */
    fallbackFor(tag) {
      if (settings.get('vision') !== 'auto') return undefined;
      const hw = scriptedHandwriting(tag);
      setStatus('mock', false, 'fallback: no answer within the check budget');
      log('vision', `no answer in time; scripted read ${tag ?? '(no tag)'} -> ${hw}`);
      return hw;
    },
    async readHandwriting({ tag, photo }) {
      const mode = settings.get('vision');
      if (mode === 'mock') {
        setStatus('mock', true, 'scripted');
        return mockRead(tag);
      }
      try {
        const hw = await realRead(photo);
        setStatus('real', true, 'model');
        return hw;
      } catch (err) {
        const detail = String(err?.message || err);
        log('vision', `real read failed: ${detail}`);
        if (mode === 'auto') {
          setStatus('mock', false, `fallback: ${detail}`);
          return mockRead(tag);
        }
        setStatus('real', false, detail);
        throw err;
      }
    },
  };
}
