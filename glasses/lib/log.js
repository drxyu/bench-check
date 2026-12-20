// glasses/lib/log.js
// Debug log: console output plus a ring buffer the lens can show (no device logs without the dev cable).

const LIMIT = 80;
const lines = [];
const listeners = new Set();

function text(part) {
  if (typeof part === 'string') return part;
  try {
    return JSON.stringify(part);
  } catch {
    return String(part);
  }
}

export function log(tag, ...parts) {
  const entry = { t: Date.now(), tag, text: parts.map(text).join(' ') };
  lines.push(entry);
  if (lines.length > LIMIT) lines.shift();
  try {
    console.log(`[bench] ${tag}: ${entry.text}`);
  } catch {
    // console may be missing on some hosts
  }
  for (const fn of listeners) {
    try {
      fn(entry);
    } catch {
      // a broken listener must not break logging
    }
  }
}

export function recentLogs(n = 10) {
  return lines.slice(-n);
}

export function onLog(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
