// stage/js/report-page.js
// Renders the run record from the link's #r= value. The value is untrusted text from a URL: it is
// decoded strictly (core/report.js returns null on any problem) and every string is escaped.

import { decodeReport, zoneFromLink } from '../core/report.js';
import { LAB } from '../core/scenario.js';
import { clock } from '../core/present.js';

const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const VIA = { voice: 'confirmed by voice', nod: 'confirmed by nod', tap: 'confirmed by tap', operator: 'confirmed by operator' };
const LABEL = {
  match: ['ok', 'AI label check: handwriting matches'],
  unsure: ['', 'AI label check: unreadable, not used'],
  skipped: ['', 'AI label check: no answer, not used'],
  off: ['', 'AI label check off'],
};
const REASON = {
  'wrong-run': (s) => `Wrong practical: for Practical ${esc(s.run)}`,
  'no-record': () => 'No record in any practical',
  duplicate: (s) => `Already used in ${esc(s.well)}`,
  'label-conflict': (s) => `Label conflict: barcode ${esc(s.printed)}, handwriting reads ${esc(s.handwriting)}`,
};

function render(root, r, zone) {
  const at = (ms) => clock(ms, zone);
  const loaded = r.wells.filter((w) => w.at !== null).length;
  const status = r.verified
    ? `<div class="status">VERIFIED · ${esc(r.verified.by)} · ${at(r.verified.at)}</div>`
    : '<div class="status open">NOT SIGNED OFF</div>';
  const wells = r.wells
    .map((w) => {
      const label = LABEL[w.labelCheck];
      const tags = [
        w.at !== null ? `<span class="tag ok">${esc(VIA[w.via] || 'confirmed')} · ${at(w.at)}</span>` : '<span class="tag">not done</span>',
        label ? `<span class="tag ${label[0] ? 'ok' : ''} ai">${esc(label[1])}</span>` : '',
      ].join('');
      return `<div class="card"><div class="well${w.at === null ? ' empty' : ''}">${esc(w.well)}</div><div class="main">
        <div class="id">${esc(w.sampleId)}</div><div class="sub">${esc(w.name)} · ${esc(w.detail)}${w.drops ? ` · ${esc(w.drops)} drops` : ''}</div>
        <div class="tags">${tags}</div></div></div>`;
    })
    .join('');
  const controls = r.controls
    .map((c) => `<div class="card"><div class="well">${esc(c.well)}</div><div class="main"><div class="id">${esc(c.sampleId)}</div><div class="sub">${esc(c.name)} · added ${esc(c.time)} by ${esc(c.by)}</div></div></div>`)
    .join('');
  const stops = r.stops.length
    ? r.stops
        .map((s) => `<div class="card stop"><div class="well">STOP</div><div class="main"><div class="id">${esc(s.sampleId)}${s.tag ? ` · ${esc(s.tag)}` : ''}</div>
          <div class="sub">${(REASON[s.reason] || (() => esc(s.reason)))(s)} · ${at(s.at)} · set aside, not used</div></div></div>`)
        .join('')
    : '<p class="sub">No container was stopped.</p>';
  root.innerHTML = `
    <div class="brand"><i></i>BENCH CHECK · PRACTICAL RECORD</div>
    <h1>Practical ${esc(r.runId)} · ${esc(LAB.assay)}</h1>
    <div class="meta">Plate ${esc(r.plate)} · ${esc(LAB.name)} · ${esc(LAB.bench)} · TA ${esc(LAB.reviewer.name)}<br>Practical locked on the glasses at ${at(r.lockedAt)} · ${loaded} of ${r.wells.length} reagents added</div>
    ${status}
    <h2>REAGENTS</h2>${wells}
    <h2>REFERENCES</h2>${controls}
    <h2>STOPPED CONTAINERS</h2>${stops}
    <div class="note">Made-up demo data for a hackathon. Not a real class or real students. The whole record travels inside this link; nothing is stored on a server.</div>`;
}

const root = document.getElementById('root');
const link = new URLSearchParams(location.hash.slice(1));
const value = link.get('r');
const record = value ? decodeReport(value) : null;
const zone = zoneFromLink(link.get('z'));
console.log(`[report] ${record ? `run ${record.runId}, ${record.wells.length} wells, ${record.stops.length} stops` : 'no valid record in the link'}, clock ${zone === null ? 'this phone' : `UTC offset ${-zone} min`}`);
if (record) render(root, record, zone);
else root.innerHTML = '<div class="brand"><i></i>BENCH CHECK · PRACTICAL RECORD</div><p class="bad">This practical record link is incomplete or damaged. Scan the code on the stage again.</p>';
