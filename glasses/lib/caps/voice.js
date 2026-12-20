// glasses/lib/caps/voice.js
// Always-listening voice commands: Rokid's streaming recognizer with VAD first, the Web SpeechRecognition
// API second, and "not listening" (tap and nod prompts) when neither works. Restarts after each session ends.
// Only one recognizer exists at a time, and only the current one is heard.

import { createRecognizer } from './asr.js';
import { BOOST_PHRASES, VOICE_CONTEXT } from '../core/intent.js';
import { clearTimer } from '../core/timers.js';

const RESTART_MS = 600;
const MAX_FAILURES = 4;
const START_TIMEOUT_MS = 8000;
const STABLE_MS = 5000;
export const GIVE_UP_COOLDOWN_MS = 30000;

export function createVoice({ settings, log, onUtterance, onChange = () => {}, now = () => Date.now() }) {
  let wanted = false;
  let listening = false;
  let engine = null;
  let failures = 0;
  let restartTimer = null;
  let gaveUpAt = null;
  let startedByGesture = false;
  let status = { mode: settings.get('voice') === 'mock' ? 'mock' : 'off', ok: false, detail: '' };

  const setStatus = (mode, ok, detail = '') => {
    status = { mode, ok, detail };
    listening = ok;
    log('voice', `${mode} ${ok ? 'listening' : 'not listening'} ${detail}`.trim());
    onChange(status);
  };

  function giveUp(detail) {
    if (startedByGesture) gaveUpAt = now();
    setStatus(settings.get('voice') === 'auto' ? 'mock' : 'real', false, detail);
  }

  function scheduleRestart(reason) {
    if (!wanted) return;
    failures += 1;
    if (failures > MAX_FAILURES) {
      giveUp(`gave up: ${reason}`);
      return;
    }
    clearTimer(restartTimer);
    restartTimer = setTimeout(() => {
      restartTimer = null;
      startEngine();
    }, RESTART_MS * failures);
  }

  function dropEngine() {
    const e = engine;
    engine = null;
    listening = false;
    if (!e) return;
    clearTimer(e.watchdog);
    e.watchdog = null;
    try {
      e.recognizer.abort();
    } catch {
      // already stopped
    }
  }

  /** Makes `recognizer` the current engine (callers drop the old one); a start that never comes is abandoned and retried. */
  function begin(kind, recognizer) {
    const e = { kind, recognizer, started: false, startedAt: 0, watchdog: null };
    engine = e;
    e.watchdog = setTimeout(() => {
      e.watchdog = null;
      if (engine !== e || e.started) return;
      log('voice', `${kind} recognizer did not start in ${START_TIMEOUT_MS} ms`);
      dropEngine();
      onChange(status);
      scheduleRestart(`${kind} start timed out`);
    }, START_TIMEOUT_MS);
    return e;
  }

  function started(e, detail) {
    if (engine !== e) return;
    clearTimer(e.watchdog);
    e.watchdog = null;
    e.started = true;
    e.startedAt = now();
    setStatus('real', true, detail);
  }

  function heard(e, text) {
    if (engine !== e) {
      log('voice', `dropped "${text}" from a replaced recognizer`);
      return;
    }
    failures = 0;
    onUtterance(text, 'voice');
  }

  /** A session that heard something or stayed up a while does not count toward giving up. */
  function ended(e, reason) {
    engine = null;
    clearTimer(e.watchdog);
    e.watchdog = null;
    setStatus(status.mode, false, `restarting: ${reason}`);
    if (e.started && now() - e.startedAt >= STABLE_MS) failures = 0;
    scheduleRestart(reason);
  }

  function startStreaming() {
    const Session = typeof SpeechRecognitionSession !== 'undefined' ? SpeechRecognitionSession : null;
    if (!Session) return false;
    const recognizer = createRecognizer({
      SpeechRecognitionSession: Session,
      captureMode: 'wearer',
      vad: true,
      phrases: BOOST_PHRASES,
      context: VOICE_CONTEXT,
      log: (text) => log('voice', text),
    });
    const e = begin('stream', recognizer);
    recognizer.onstart = () => started(e, 'streaming');
    recognizer.onsegment = ({ text }) => heard(e, text);
    recognizer.oninterim = ({ text }) => {
      if (text && engine === e) log('voice', `interim "${text}"`);
    };
    recognizer.onerror = ({ key, message }) => log('voice', `stream error ${key} ${message || ''}`);
    recognizer.onend = () => {
      if (engine !== e) return;
      if (e.started) {
        ended(e, 'stream ended');
        return;
      }
      log('voice', 'streaming recognizer never started; trying web speech');
      dropEngine();
      onChange(status);
      let ok = false;
      try {
        ok = startWeb();
      } catch (err) {
        dropEngine();
        log('voice', `web speech failed: ${String(err?.message || err)}`);
      }
      if (!ok) giveUp('no speech recognition on this device');
    };
    recognizer.start();
    return true;
  }

  function startWeb() {
    const Rec = typeof SpeechRecognition !== 'undefined' ? SpeechRecognition : null;
    if (!Rec) return false;
    const r = new Rec();
    r.lang = 'en-US';
    r.continuous = true;
    r.interimResults = false;
    r.maxAlternatives = 1;
    const e = begin('web', r);
    r.onstart = () => started(e, 'web speech');
    r.onresult = (event) => {
      const results = event?.results || [];
      const index = typeof event?.resultIndex === 'number' ? event.resultIndex : results.length - 1;
      for (let i = Math.max(0, index); i < results.length; i += 1) {
        const alt = results[i] && results[i][0];
        if (alt && alt.transcript && results[i].isFinal !== false) heard(e, alt.transcript);
      }
    };
    r.onerror = (event) => log('voice', `web error ${event?.error || ''} ${event?.message || ''}`);
    r.onend = () => {
      if (engine === e) ended(e, e.started ? 'web ended' : 'web ended before starting');
    };
    r.start();
    return true;
  }

  function startEngine() {
    const mode = settings.get('voice');
    if (mode === 'mock') {
      setStatus('mock', false, 'tap, nod or operator');
      return;
    }
    try {
      if (startStreaming()) return;
    } catch (err) {
      dropEngine();
      log('voice', `streaming failed: ${String(err?.message || err)}`);
    }
    try {
      if (startWeb()) return;
    } catch (err) {
      dropEngine();
      log('voice', `web speech failed: ${String(err?.message || err)}`);
    }
    giveUp('no speech recognition on this device');
  }

  function stopEngine() {
    clearTimer(restartTimer);
    restartTimer = null;
    dropEngine();
  }

  return {
    status: () => status,
    isListening: () => listening,
    /** Web speech only starts inside a user interaction (tap, wake word); pass gesture:false from anywhere else. */
    ensure({ gesture = true } = {}) {
      wanted = true;
      if (engine || restartTimer) return;
      if (gaveUpAt !== null && now() - gaveUpAt < GIVE_UP_COOLDOWN_MS) return;
      gaveUpAt = null;
      startedByGesture = gesture;
      failures = 0;
      startEngine();
    },
    restart() {
      stopEngine();
      gaveUpAt = null;
      failures = 0;
      setStatus(status.mode, false, 'restarting');
      if (wanted) startEngine();
    },
    stop() {
      wanted = false;
      stopEngine();
      setStatus(status.mode, false, 'stopped');
    },
  };
}
