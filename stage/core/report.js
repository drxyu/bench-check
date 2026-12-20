// GENERATED from core/report.js by tools/sync-core.js. Edit core/report.js, not this copy.
// core/report.js
// Packs a run record into a short URL-safe string for the report QR, and unpacks it for the report page.
// No server: the whole record travels in the link.

import { findRun, findSample, liveWellsFor, preloadedFor } from './scenario.js';

const VERSION = 1;
const VIA = { voice: 'v', nod: 'n', tap: 't', operator: 'o' };
const LABEL = { match: 'm', unsure: 'u', skipped: 's', off: 'o' };
const REASON = { 'wrong-run': 'w', 'no-record': 'r', duplicate: 'd', 'label-conflict': 'c' };
const invert = (map) => Object.fromEntries(Object.entries(map).map(([k, v]) => [v, k]));
const VIA_BACK = invert(VIA);
const LABEL_BACK = invert(LABEL);
const REASON_BACK = invert(REASON);

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function toBase64Url(ascii) {
  let out = '';
  for (let i = 0; i < ascii.length; i += 3) {
    const a = ascii.charCodeAt(i);
    const b = i + 1 < ascii.length ? ascii.charCodeAt(i + 1) : NaN;
    const c = i + 2 < ascii.length ? ascii.charCodeAt(i + 2) : NaN;
    const n = (a << 16) | ((b || 0) << 8) | (c || 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    if (!Number.isNaN(b)) out += B64[(n >> 6) & 63];
    if (!Number.isNaN(c)) out += B64[n & 63];
  }
  return out;
}

function fromBase64Url(text) {
  if (!/^[A-Za-z0-9_-]+$/.test(text) || text.length % 4 === 1) return null;
  let out = '';
  for (let i = 0; i < text.length; i += 4) {
    const chunk = text.slice(i, i + 4);
    const v = [...chunk].map((ch) => B64.indexOf(ch));
    const n = (v[0] << 18) | (v[1] << 12) | ((v[2] ?? 0) << 6) | (v[3] ?? 0);
    out += String.fromCharCode((n >> 16) & 255);
    if (chunk.length > 2) out += String.fromCharCode((n >> 8) & 255);
    if (chunk.length > 3) out += String.fromCharCode(n & 255);
  }
  return out;
}

const sec = (ms) => Math.floor(ms / 1000);
const ascii = (text) => String(text ?? '').replace(/[^\x20-\x7e]/g, '?');

export function encodeReport(state) {
  const base = sec(state.lockedAt ?? 0);
  const off = (ms) => (typeof ms === 'number' ? sec(ms) - base : -1);
  const wells = state.wells.map((w) => [off(w.at), VIA[w.via] ?? '', LABEL[w.labelCheck] ?? '']);
  const stops = state.setAside.map((x) => {
    const extra = x.reason === 'wrong-run' ? x.run : x.reason === 'duplicate' ? x.well : x.reason === 'label-conflict' ? x.handwriting : '';
    return [x.sampleId, x.tag ?? '', REASON[x.reason] ?? '', off(x.at), extra ?? ''];
  });
  const verified = state.verified ? [off(state.verified.at), state.verified.by] : 0;
  return toBase64Url(ascii(JSON.stringify([VERSION, state.runId, base, wells, stops, verified])));
}

const isInt = (n) => Number.isInteger(n);
const isStr = (s) => typeof s === 'string';

function parse(text) {
  const json = fromBase64Url(String(text ?? ''));
  if (json === null) return null;
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

/** The link's z value: minutes behind UTC (Date#getTimezoneOffset), a whole number within 14 hours, else null. */
export function zoneFromLink(raw) {
  if (typeof raw !== 'string' || !/^-?\d{1,3}$/.test(raw)) return null;
  const z = Number(raw);
  return Math.abs(z) <= 840 ? z : null;
}

export function decodeReport(text) {
  const data = parse(text);
  if (!Array.isArray(data) || data.length !== 6) return null;
  const [version, runId, base, wells, stops, verified] = data;
  if (version !== VERSION || !findRun(runId) || !isInt(base) || base <= 0) return null;
  const planned = liveWellsFor(runId);
  if (!Array.isArray(wells) || wells.length !== planned.length || !Array.isArray(stops)) return null;
  const at = (o) => (o === -1 ? null : (base + o) * 1000);

  const outWells = [];
  for (let i = 0; i < planned.length; i += 1) {
    const e = wells[i];
    if (!Array.isArray(e) || e.length !== 3 || !isInt(e[0]) || e[0] < -1 || !isStr(e[1]) || !isStr(e[2])) return null;
    const sample = findSample(planned[i].sampleId);
    outWells.push({
      well: planned[i].well,
      sampleId: planned[i].sampleId,
      name: sample.name,
      detail: sample.detail,
      drops: sample.drops,
      at: at(e[0]),
      via: VIA_BACK[e[1]] ?? null,
      labelCheck: LABEL_BACK[e[2]] ?? null,
    });
  }

  const outStops = [];
  for (const e of stops) {
    if (!Array.isArray(e) || e.length !== 5 || !isStr(e[0]) || !isStr(e[1]) || !REASON_BACK[e[2]] || !isInt(e[3])) return null;
    const reason = REASON_BACK[e[2]];
    const stop = { sampleId: e[0], tag: e[1] || null, reason, at: at(e[3]) };
    if (reason === 'wrong-run') stop.run = e[4];
    if (reason === 'duplicate') stop.well = e[4];
    if (reason === 'label-conflict') {
      stop.printed = e[0];
      stop.handwriting = e[4];
    }
    outStops.push(stop);
  }

  let outVerified = null;
  if (verified !== 0) {
    if (!Array.isArray(verified) || verified.length !== 2 || !isInt(verified[0]) || !isStr(verified[1])) return null;
    outVerified = { at: at(verified[0]), by: verified[1] };
  }

  const run = findRun(runId);
  return {
    runId,
    plate: run.plate,
    lockedAt: base * 1000,
    wells: outWells,
    controls: preloadedFor(runId).map((p) => ({ well: p.well, sampleId: p.sampleId, time: p.at, by: p.by, name: findSample(p.sampleId)?.name ?? '' })),
    stops: outStops,
    verified: outVerified,
  };
}
