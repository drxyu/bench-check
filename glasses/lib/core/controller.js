// GENERATED from core/controller.js by tools/sync-core.js. Edit core/controller.js, not this copy.
// core/controller.js
// The glasses app brain: owns the run state, turns voice, taps, nods and operator commands into
// rule actions, drives the camera and AI label check, and plays the sound and speech for each outcome.
// Capabilities are injected, so this file runs the same against real devices, mocks or test fakes.

import { createState, reduce } from './rules.js';
import { present, HELP_LINE } from './present.js';
import { lensView, plateView } from './view.js';
import { parseUtterance } from './intent.js';
import { timers as defaultTimers } from './timers.js';
import { BENCH_SCAN } from './bench-scan.js';

/** From "check" to the well on the lens; the AI label check gets whatever the camera read left of it. */
export const STEP_BUDGET_MS = 8000;
export const NOTICE_MS = 2600;
export const FLASH_MS = 1500;
export const HEARD_MS = 4000;
/** The prepared scan loads at once; the lens and the big screen play this long a scan first. */
export const BENCH_SCAN_MS = 1800;

const LABEL_CODES = new Set(['label-ok', 'label-unsure', 'label-conflict', 'label-skipped']);

export function createController({ caps, settings, log = () => {}, clock = () => Date.now(), timers = defaultTimers, onChange = () => {}, benchScan = BENCH_SCAN }) {
  let state = createState();
  let epoch = 0;
  let busy = null;
  let notice = null;
  let flash = null;
  let heard = null;
  let effect = null;
  let effectSeq = 0;
  let labelJob = null;
  const timer = { notice: null, flash: null, heard: null };

  const on = (key) => settings.get(key) !== 'off';

  function inputs() {
    return { voice: caps.voice.isListening(), nod: on('nod') && (caps.nod?.active?.() ?? true) };
  }

  function capsStatus() {
    return {
      voice: caps.voice.status(),
      camera: caps.camera.status(),
      vision: caps.vision.status(),
      link: caps.link.status(),
    };
  }

  function snapshot() {
    const active = inputs();
    return {
      at: clock(),
      state,
      inputs: active,
      view: lensView(state, { inputs: active }),
      plate: plateView(state),
      busy,
      notice,
      flash,
      heard: on('heard') ? heard : null,
      effect,
      caps: capsStatus(),
      switches: { voice: settings.get('voice'), vision: settings.get('vision') },
    };
  }

  function emit() {
    const snap = snapshot();
    onChange(snap);
    caps.link.publish(snap);
  }

  function later(key, ms, fn) {
    if (timer[key]) timers.clearTimeout(timer[key]);
    timer[key] = timers.setTimeout(() => {
      timer[key] = null;
      fn();
      emit();
    }, ms);
  }

  function setNotice(text, tone) {
    notice = { text, tone };
    later('notice', NOTICE_MS, () => {
      notice = null;
    });
  }

  function clearNotice() {
    notice = null;
    if (timer.notice) timers.clearTimeout(timer.notice);
    timer.notice = null;
  }

  function setFlash(kind, extra = {}) {
    flash = { kind, ...extra, seq: effectSeq };
    later('flash', FLASH_MS, () => {
      flash = null;
    });
  }

  /** A confirm while another tube is being read would load the tube shown before it. */
  function refuseWhileScanning() {
    if (busy !== 'scan') return false;
    log('confirm', 'refused: a tube is being read');
    setNotice('READING LABEL · WAIT', 'warn');
    if (on('sound')) caps.speaker.sound('low');
    emit();
    return true;
  }

  function cancelLabelJob() {
    if (!labelJob) return;
    labelJob.done = true;
    timers.clearTimeout(labelJob.timer);
    labelJob = null;
  }

  function apply(action, source = null) {
    const { state: next, outcome } = reduce(state, { at: clock(), ...action });
    state = next;
    const p = present(outcome, state, inputs());
    effectSeq += 1;
    effect = { seq: effectSeq, outcome, presentation: p, source };
    log('outcome', `${outcome.code} <- ${action.type}${source ? ` (${source})` : ''}`, JSON.stringify(outcome));

    if (p.sound && on('sound')) caps.speaker.sound(p.sound);
    if (p.speak && on('speech')) caps.speaker.say(p.speak, p.tone === 'stop');

    if (p.notice) setNotice(p.notice, p.tone);
    else if (p.tone === 'stop' || ['target', 'confirmed', 'set-aside', 'verified', 'run-locked', 'bench-scanned'].includes(outcome.code)) clearNotice();

    if (outcome.code === 'confirmed') setFlash('confirmed', { well: outcome.well, done: outcome.done, total: outcome.total, allDone: outcome.allDone });
    else if (outcome.code === 'run-locked') setFlash('locked');
    else if (outcome.code === 'set-aside') setFlash('set-aside', { sampleId: outcome.sampleId });
    else if (outcome.code === 'label-ok') setFlash('label-ok', { sampleId: outcome.sampleId });
    if (outcome.code === 'run-locked') {
      caps.camera.warm?.();
      caps.vision.warm?.();
    }

    if (LABEL_CODES.has(outcome.code) || outcome.code === 'verified') cancelLabelJob();
    emit();
    return outcome;
  }

  function startLabelCheck(o, read, startedAt) {
    cancelLabelJob();
    const job = { sampleId: o.sampleId, tag: o.tag, done: false, timer: null };
    labelJob = job;
    const finish = (handwriting, source, failed = false) => {
      if (job.done) {
        log('vision', `late result for ${job.sampleId} dropped`);
        return;
      }
      job.done = true;
      timers.clearTimeout(job.timer);
      if (labelJob === job) labelJob = null;
      apply(
        failed ? { type: 'labelTimeout', sampleId: job.sampleId, tag: job.tag, why: 'error' } : { type: 'label', sampleId: job.sampleId, tag: job.tag, handwriting },
        source,
      );
    };
    const left = Math.max(0, STEP_BUDGET_MS - (clock() - startedAt));
    job.timer = timers.setTimeout(() => {
      if (job.done) return;
      const fallback = caps.vision.fallbackFor?.(job.tag);
      if (fallback !== undefined) {
        log('vision', `no answer for ${job.sampleId} within the ${STEP_BUDGET_MS} ms check budget; using the fallback answer`);
        finish(fallback, 'ai-mock');
        return;
      }
      job.done = true;
      if (labelJob === job) labelJob = null;
      log('vision', `timeout for ${job.sampleId}: no answer within the ${STEP_BUDGET_MS} ms check budget`);
      apply({ type: 'labelTimeout', sampleId: job.sampleId, tag: job.tag }, 'timer');
    }, left);
    if (on('sound')) caps.speaker.sound('ai');
    log('vision', `label check started for ${job.sampleId}|${job.tag} with ${left} ms left of the check budget`);
    Promise.resolve()
      .then(() => caps.vision.readHandwriting({ sampleId: job.sampleId, tag: job.tag, photo: read?.photo ?? null }))
      .then((hw) => finish(hw ?? null, caps.vision.status().mode === 'mock' ? 'ai-mock' : 'ai'))
      .catch((err) => {
        log('vision', 'error', String(err?.message || err));
        finish(null, 'ai-error', true);
      });
  }

  async function check(source = 'voice', injectedCodes = null) {
    try {
      return await checkOnce(source, injectedCodes);
    } catch (err) {
      busy = null;
      log('check', `failed: ${String(err?.stack || err?.message || err)}`);
      emit();
      return null;
    }
  }

  async function checkOnce(source, injectedCodes) {
    if (busy) {
      log('check', `ignored while ${busy}`);
      return null;
    }
    if (!state.locked || state.verified || state.stop) return apply({ type: 'check', codes: [], ai: false }, source);
    const myEpoch = epoch;
    const started = clock();
    let read;
    if (injectedCodes) {
      read = { codes: injectedCodes, source: 'operator', photo: null };
    } else {
      busy = 'scan';
      emit();
      if (on('sound')) caps.speaker.sound('scan');
      try {
        read = await caps.camera.read();
      } catch (err) {
        log('camera', 'error', String(err?.message || err));
        read = { codes: [], source: 'error', photo: null };
      }
      log('camera', `read ${JSON.stringify(read.codes)} via ${read.source} in ${clock() - started} ms`);
      if (myEpoch !== epoch) {
        log('check', 'run was reset during the scan; result dropped');
        return null;
      }
      busy = null;
    }
    const o = apply({ type: 'check', codes: read.codes, ai: caps.vision.enabled() }, read.source || source);
    if (o.code === 'target' && o.labelCheck === 'pending' && !o.repeat) startLabelCheck(o, read, started);
    return o;
  }

  /** Plays a short scan, then records the prepared scan of the bench photo; the run itself is untouched. */
  async function scanBench(source = 'voice') {
    if (busy) {
      log('bench', `ignored while ${busy}`);
      return null;
    }
    if (state.verified || state.stop || state.target) return apply({ type: 'benchScan', codes: [] }, source);
    const myEpoch = epoch;
    busy = 'bench';
    emit();
    if (on('sound')) caps.speaker.sound('scan');
    log('bench', `scanning: prepared scan ${benchScan.id} of ${benchScan.photo}, ${benchScan.tubes.length} tubes`);
    await new Promise((resolve) => timers.setTimeout(resolve, BENCH_SCAN_MS));
    if (myEpoch !== epoch) {
      log('bench', 'run was reset during the bench scan; result dropped');
      return null;
    }
    busy = null;
    return apply({ type: 'benchScan', scanId: benchScan.id, codes: benchScan.tubes.map((t) => t.code) }, source);
  }

  function handleIntent(intent, source) {
    switch (intent.type) {
      case 'start':
        return apply({ type: 'lock' }, source);
      case 'check':
        return check(source);
      case 'benchScan':
        return scanBench(source);
      case 'confirm':
        if (refuseWhileScanning()) return null;
        return apply({ type: 'confirm', well: intent.well, via: source === 'operator' ? 'operator' : 'voice' }, source);
      case 'setAside':
        return apply({ type: 'setAside' }, source);
      case 'finish':
        return apply({ type: 'finish' }, source);
      case 'repeat':
        return apply({ type: 'repeat' }, source);
      case 'help':
        if (on('speech')) caps.speaker.say(HELP_LINE, false);
        setNotice('CHECK · DONE · SET ASIDE · FINISH RUN', 'info');
        emit();
        return null;
      default:
        return null;
    }
  }

  function hear(text, source = 'voice') {
    const intent = parseUtterance(text);
    const said = String(text ?? '').trim();
    log('heard', `"${said}" -> ${intent ? JSON.stringify(intent) : 'ignored'}`);
    if (!intent) return null;
    heard = { text: said, source };
    later('heard', HEARD_MS, () => {
      heard = null;
    });
    return handleIntent(intent, source);
  }

  function nod(confidence = 1) {
    if (!on('nod')) return null;
    if (state.target && !state.stop && !state.verified) {
      if (refuseWhileScanning()) return null;
      return apply({ type: 'confirm', well: null, via: 'nod' }, `nod ${confidence.toFixed ? confidence.toFixed(2) : confidence}`);
    }
    log('nod', 'ignored: no checked tube');
    return null;
  }

  function tap(source = 'tap') {
    const { screen, allLoaded } = lensView(state);
    log('tap', `on ${screen}${allLoaded ? ' (all loaded)' : ''}`);
    if (screen === 'standby') return apply({ type: 'lock' }, source);
    if (screen === 'ready' && allLoaded) return apply({ type: 'finish' }, source);
    if (screen === 'ready') return check(source);
    if (screen === 'target') return refuseWhileScanning() ? null : apply({ type: 'confirm', well: null, via: 'tap' }, source);
    if (screen === 'stop') return apply({ type: 'setAside' }, source);
    return null;
  }

  function reset() {
    cancelLabelJob();
    epoch += 1;
    busy = null;
    state = createState();
    effect = null;
    heard = null;
    flash = null;
    clearNotice();
    caps.camera.resetMock?.();
    log('run', 'reset');
    emit();
  }

  function command(cmd) {
    log('command', JSON.stringify(cmd));
    switch (cmd?.type) {
      case 'say':
        return hear(cmd.text, 'operator');
      case 'tap':
        return tap('operator');
      case 'nod':
        return nod(1);
      case 'check':
        return check('operator', Array.isArray(cmd.codes) ? cmd.codes : null);
      case 'reset':
        return reset();
      case 'benchScan':
        return scanBench('operator');
      case 'setting':
        settings.set(cmd.key, cmd.value);
        emit();
        return null;
      default:
        log('command', 'unknown');
        return null;
    }
  }

  return {
    snapshot,
    emit,
    hear,
    nod,
    tap,
    check,
    scanBench,
    reset,
    command,
    help: () => handleIntent({ type: 'help' }, 'tap'),
    notify(text, tone = 'info') {
      setNotice(text, tone);
      emit();
    },
    get state() {
      return state;
    },
  };
}
