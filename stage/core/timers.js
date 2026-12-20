// GENERATED from core/timers.js by tools/sync-core.js. Edit core/timers.js, not this copy.
// core/timers.js
// Timer helpers. On the glasses runtime clearTimeout(null) throws, so every clear goes through clearTimer.

export function clearTimer(id) {
  if (id !== null && id !== undefined) clearTimeout(id);
}

export const timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: clearTimer,
};
