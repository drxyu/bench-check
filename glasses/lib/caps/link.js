// glasses/lib/caps/link.js
// Optional live link to the laptop stage: posts each state snapshot (with the recent debug log) and receives operator commands.
// Off by default; the stage works without it (operator or autopilot drives it).

import { clearTimer } from '../core/timers.js';

const POST_DEBOUNCE_MS = 120;
const POLL_MS = 1200;
const TIMEOUT_MS = 4000;
const LOG_LINES = 40;

export function createLink({ settings, log, url, onCommand, logs = null, onLog = null }) {
  const base = String(url || '').replace(/\/+$/, '');
  let status = { mode: 'off', ok: false, detail: base ? '' : 'no link URL in this build' };
  let pending = null;
  let postTimer = null;
  let posting = false;
  let source = null;
  let pollTimer = null;
  let lastCommand = 0;
  let last = null;
  let reachable = false;
  let generation = 0;

  const enabled = () => Boolean(base) && settings.get('link') === 'on';
  const setStatus = (mode, ok, detail = '') => {
    if (status.mode !== mode || status.ok !== ok) log('link', `${mode} ${ok ? 'ok' : 'down'} ${detail}`.trim());
    status = { mode, ok, detail };
  };

  /** After the laptop comes back (relay restart, Wi-Fi blip) it has no screen until the next change: send it now. */
  function reached(reason) {
    if (reachable) return;
    reachable = true;
    if (!last || !enabled()) return;
    log('link', `re-sending the current screen (${reason})`);
    pending = last;
    if (!postTimer && !posting) postTimer = setTimeout(flush, POST_DEBOUNCE_MS);
  }

  async function flush() {
    postTimer = null;
    if (posting || !pending || !enabled()) return;
    const snapshot = logs ? { ...pending, logs: logs(LOG_LINES) } : pending;
    const body = JSON.stringify({ from: 'glasses', snapshot });
    pending = null;
    posting = true;
    try {
      const res = await fetch(`${base}/link/state`, { method: 'POST', headers: { 'content-type': 'application/json' }, body, timeout: TIMEOUT_MS });
      setStatus('real', res.ok, res.ok ? 'live' : `HTTP ${res.status}`);
      reachable = res.ok;
    } catch (err) {
      reachable = false;
      setStatus('real', false, String(err?.message || err));
    } finally {
      posting = false;
      if (pending) postTimer = setTimeout(flush, POST_DEBOUNCE_MS);
    }
  }

  if (onLog) {
    onLog(() => {
      if (!reachable || !enabled()) return;
      pending = last;
      if (!postTimer && !posting) postTimer = setTimeout(flush, POST_DEBOUNCE_MS);
    });
  }

  function handle(raw) {
    try {
      const msg = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (!msg || typeof msg.id !== 'number' || msg.id <= lastCommand) return;
      lastCommand = msg.id;
      onCommand(msg.command);
    } catch (err) {
      log('link', `bad command: ${String(err?.message || err)}`);
    }
  }

  async function poll() {
    pollTimer = null;
    const gen = generation;
    if (!enabled()) return;
    try {
      const res = await fetch(`${base}/link/poll?after=${lastCommand}`, { timeout: TIMEOUT_MS });
      if (gen !== generation) return;
      if (res.ok) {
        reached('poll answered');
        const list = await res.json();
        if (gen !== generation) return;
        for (const m of list) handle(m);
      }
    } catch (err) {
      if (gen !== generation) return;
      reachable = false;
      setStatus('real', false, String(err?.message || err));
    }
    pollTimer = setTimeout(poll, POLL_MS);
  }

  function listen() {
    if (typeof EventSource !== 'undefined') {
      try {
        const gen = generation;
        source = new EventSource(`${base}/link/commands`);
        source.onopen = () => reached('command stream open');
        source.onmessage = (e) => handle(e.data);
        source.onerror = () => {
          if (gen !== generation) return;
          reachable = false;
          setStatus('real', false, 'command stream error');
          try {
            source.close();
          } catch {
            // ignore
          }
          source = null;
          if (!pollTimer) pollTimer = setTimeout(poll, POLL_MS);
        };
        return;
      } catch (err) {
        log('link', `EventSource failed: ${String(err?.message || err)}`);
      }
    }
    pollTimer = setTimeout(poll, POLL_MS);
  }

  function stopListening() {
    generation += 1;
    reachable = false;
    try {
      if (source) source.close();
    } catch {
      // ignore
    }
    source = null;
    clearTimer(pollTimer);
    pollTimer = null;
  }

  return {
    status: () => (enabled() ? status : { mode: 'off', ok: false, detail: status.detail }),
    publish(snapshot) {
      last = snapshot;
      if (!enabled()) return;
      pending = snapshot;
      if (!postTimer && !posting) postTimer = setTimeout(flush, POST_DEBOUNCE_MS);
    },
    sync() {
      stopListening();
      if (enabled()) {
        setStatus('real', false, 'connecting');
        listen();
      }
    },
    stop: stopListening,
  };
}
