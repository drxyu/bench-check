// GENERATED from core/codes.js by tools/sync-core.js. Edit core/codes.js, not this copy.
// core/codes.js
// Reads barcode payloads from tube labels: "<sampleId>" or "<sampleId>|<tube tag>". Exact format only.

const SAMPLE_ID = /^[A-Z]{1,4}-\d{2,4}$/;
const TUBE_TAG = /^T\d{1,2}$/;

function clean(raw) {
  if (raw === null || raw === undefined) return '';
  return String(raw).replace(/[\u0000-\u001f\u007f]/g, '').trim().toUpperCase();
}

export function parseCode(raw) {
  const text = clean(raw);
  if (!text) return { ok: false, reason: 'empty' };
  const parts = text.split('|');
  if (parts.length > 2) return { ok: false, reason: 'malformed' };
  const [sampleId, tag = null] = parts;
  if (!SAMPLE_ID.test(sampleId)) return { ok: false, reason: 'malformed' };
  if (tag !== null && !TUBE_TAG.test(tag)) return { ok: false, reason: 'malformed' };
  return { ok: true, sampleId, tag };
}

/** One camera read can report several codes; a decision needs exactly one distinct code. */
export function readCodes(rawValues) {
  const seen = new Map();
  for (const raw of rawValues || []) {
    const text = clean(raw);
    if (text && !seen.has(text)) seen.set(text, String(raw).trim());
  }
  if (seen.size === 0) return { kind: 'none' };
  if (seen.size > 1) return { kind: 'many', values: [...seen.values()] };
  const [text] = seen.keys();
  return { kind: 'one', parsed: parseCode(text) };
}
