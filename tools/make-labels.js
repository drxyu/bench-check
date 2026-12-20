// tools/make-labels.js
// Writes print/labels.html: the printed props for filming. Flag labels for the four containers, a barcode size test
// strip for the glasses camera, a 96-well plate map at true size, the Practical 12 sheet and a presenter card.
// Also writes print/container-labels.html: one page with a label for each of the four bench containers.
// Every barcode is an inline SVG made here, so the pages print offline. Made-up demo data.
// Usage: node tools/make-labels.js

import bwipjs from 'bwip-js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LAB, PLATE_ROWS, PLATE_COLS, STEPS, TUBES, DEMO_RUN_ID, findSample, findRun, liveWellsFor, preloadedFor } from '../core/scenario.js';
import { containerSvg, numberFor } from '../core/containers.js';
import { DEMO_BEATS, beatAction } from '../core/script.js';
import { parseCode } from '../core/codes.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(root, 'print', 'labels.html');
const CONTAINER_OUT = join(root, 'print', 'container-labels.html');
const log = (text) => console.log(`[labels] ${text}`);

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** An SVG barcode sized by CSS (mm), tagged with its payload so the page can self-check it. */
export function barcode(kind, text, widthMm, heightMm = widthMm) {
  const opts = { bcid: kind, text, paddingwidth: kind === 'code128' ? 6 : 2, paddingheight: 2 };
  if (kind === 'qrcode') opts.eclevel = 'M';
  if (kind === 'code128') opts.height = 10;
  const svg = bwipjs.toSVG(opts).replace(/<svg([^>]*)>/, (_, attrs) => {
    const viewBox = /viewBox="([^"]+)"/.exec(attrs)[1];
    return `<svg viewBox="${viewBox}" xmlns="http://www.w3.org/2000/svg" class="code" data-kind="${kind}" data-text="${esc(text)}" style="width:${widthMm}mm;height:${heightMm}mm" preserveAspectRatio="none">`;
  });
  return svg;
}

function tubeLabel(tube) {
  const { sampleId } = parseCode(tube.code);
  const run = findSample(sampleId)?.run;
  return `<div class="flag">
    <div class="qr">${barcode('qrcode', tube.code, 30)}</div>
    <div class="txt">
      <div class="pid">${esc(sampleId)}</div>
      <div class="sub">${esc(tube.tag)}${run ? ` · PRAC ${esc(run)}` : ''}</div>
      <div class="hand"></div>
    </div>
  </div>`;
}

function writeList() {
  return TUBES.map((t) => {
    const what = t.handwriting ? `write <b>${esc(t.handwriting)}</b>` : 'leave blank';
    const printed = parseCode(t.code).sampleId;
    const role = { normal: '', 'wrong-run': ` (for Practical ${findSample(printed)?.run}: STOP)`, 'label-conflict': ` (barcode ${printed}, handwriting ${t.handwriting}: STOP)`, 'no-record': ' (in no practical: STOP)' }[t.role];
    return `<li><b>${esc(t.tag)}</b>: ${what}${esc(role)}</li>`;
  }).join('');
}

function pageLabels() {
  return `<section class="page">
    <h1>Flag labels · Practical ${DEMO_RUN_ID} demo</h1>
    <p class="note">Spare flag labels; the container sheet is the main one. Cut along the dashed lines and tape each card to its container as a flag, code facing out. Write in the box with a dark marker, in capitals:</p>
    <ul class="writes">${writeList()}</ul>
    <div class="flags">${TUBES.map(tubeLabel).join('')}</div>
    <p class="fine">Made-up demo data for a hackathon. Not a real class.</p>
  </section>`;
}

function pageSizeTest() {
  const payload = TUBES[0].code;
  const cell = (kind, w, h, label) => `<div class="cell">${barcode(kind, payload, w, h)}<div class="cap">${label}</div></div>`;
  return `<section class="page">
    <h1>Camera size test</h1>
    <p class="note">Set System &gt; Camera to real and start a run. Cover every code but one (fold the sheet), hold it at working distance (about 40 cm) and say "check": a read shows well A1, a miss says NO READ. Work down from the largest size. Use the smallest size that reads every time, then print labels at least one size bigger. All codes hold <code>${esc(payload)}</code>.</p>
    <h2>QR</h2><div class="row">${[12, 18, 24, 30, 40].map((w) => cell('qrcode', w, w, `QR ${w} mm`)).join('')}</div>
    <h2>Data Matrix</h2><div class="row">${[10, 14, 18, 24].map((w) => cell('datamatrix', w, w, `Data Matrix ${w} mm`)).join('')}</div>
    <h2>Code 128</h2><div class="row">${[[40, 10], [60, 14], [80, 18]].map(([w, h]) => cell('code128', w, h, `Code 128 ${w} mm`)).join('')}</div>
  </section>`;
}

function pagePlate() {
  const run = findRun(DEMO_RUN_ID);
  const live = new Map(liveWellsFor(DEMO_RUN_ID).map((w) => [w.well, w.sampleId]));
  const pre = new Map(preloadedFor(DEMO_RUN_ID).map((p) => [p.well, p.sampleId]));
  // SBS footprint: 127.76 x 85.48 mm, A1 centre at 14.38 / 11.24 mm, 9 mm pitch, wells drawn 6.9 mm wide.
  let wells = '';
  PLATE_ROWS.forEach((r, ri) => {
    PLATE_COLS.forEach((c, ci) => {
      const id = `${r}${c}`;
      const cx = 14.38 + ci * 9;
      const cy = 11.24 + ri * 9;
      const cls = live.has(id) ? 'live' : pre.has(id) ? 'pre' : '';
      wells += `<circle cx="${cx}" cy="${cy}" r="3.45" class="${cls}"/>`;
      if (cls) wells += `<text x="${cx}" y="${cy + 0.9}" class="wid">${id}</text>`;
    });
  });
  const heads =
    PLATE_COLS.map((c, ci) => `<text x="${14.38 + ci * 9}" y="5.4" class="axis">${c}</text>`).join('') +
    PLATE_ROWS.map((r, ri) => `<text x="5.6" y="${11.24 + ri * 9 + 1}" class="axis">${r}</text>`).join('');
  const legend = [...live].map(([w, s]) => `<li><b>${w}</b> ${esc(s)}</li>`).join('') + [...pre].map(([w, s]) => `<li><b>${w}</b> ${esc(s)} (loaded)</li>`).join('');
  return `<section class="page">
    <h1>Plate map · ${esc(run.plate)} · Practical ${DEMO_RUN_ID}</h1>
    <p class="note">True size (127.76 x 85.48 mm, standard 96-well footprint). Print at 100% with no scaling, then lay a clear plate on top, or use the sheet itself as the plate.</p>
    <svg class="plate" viewBox="0 0 127.76 85.48" style="width:127.76mm;height:85.48mm">
      <rect x="0.3" y="0.3" width="127.16" height="84.88" rx="3" class="body"/>${heads}${wells}
    </svg>
    <ul class="legend">${legend}</ul>
  </section>`;
}

function pageRunSheet() {
  const run = findRun(DEMO_RUN_ID);
  const rows = liveWellsFor(DEMO_RUN_ID)
    .map((w) => findSample(w.sampleId))
    .map((s) => `<tr><td>${s.well}</td><td>${esc(s.id)}</td><td>${esc(s.name)}</td><td>${esc(s.detail)}</td><td>${esc(s.drops)}</td><td class="box"></td></tr>`)
    .join('');
  const controls = preloadedFor(DEMO_RUN_ID)
    .map((p) => `<tr><td>${p.well}</td><td>${esc(p.sampleId)}</td><td>${esc(findSample(p.sampleId).name)}</td><td>${esc(findSample(p.sampleId).detail)}</td><td></td><td class="done">${esc(p.by)} ${esc(p.at)}</td></tr>`)
    .join('');
  const steps = STEPS.map((s) => `<li>${esc(s.title)} <span class="dim">(${esc(s.wells)})</span></li>`).join('');
  return `<section class="page">
    <h1>Practical sheet · Practical ${DEMO_RUN_ID}</h1>
    <p class="meta">${esc(LAB.assay)} · Plate ${esc(run.plate)} · ${esc(LAB.name)} · ${esc(LAB.bench)}<br>
    Student ${esc(LAB.technician.name)} · TA ${esc(LAB.reviewer.name)} · drops from each bottle as listed, no real dropping in the demo</p>
    <ol class="steps">${steps}</ol>
    <table><thead><tr><th>Well</th><th>Bottle</th><th>Reagent</th><th>Detail</th><th>Drops</th><th>Done</th></tr></thead><tbody>${rows}${controls}</tbody></table>
    <p class="fine">Made-up demo data for a hackathon. Not a real class.</p>
  </section>`;
}

function pagePresenter() {
  let elapsed = 0;
  const beats = DEMO_BEATS.map((b) => {
    const mark = `${Math.floor(elapsed / 60000)}:${String(Math.floor((elapsed % 60000) / 1000)).padStart(2, '0')}`;
    elapsed += b.holdMs;
    return `<tr><td>${mark}</td><td>${esc(beatAction(b))}</td><td>${esc(b.caption ?? (elapsed === b.holdMs ? 'Title card: the problem in three numbers' : 'Closing title card'))}</td></tr>`;
  }).join('');
  const keys = [
    ['1-4', 'check container 1-4'], ['Space', 'nod'], ['Enter', 'tap'], ['L / C / D / S / F / H', 'say start run / check / done / set aside / finish run / help'],
    ['N', 'camera reads nothing'], ['M', 'two codes in view'], ['R', 'reset the practical'], ['A', 'autopilot'], ['K', 'seeded 10:40 clock'],
    ['T', 'title card'], ['Q', 'practical record QR'], ['V', 'stage sound'], ['G', 'simulation / follow the glasses'], ['X', 'AI offline (glasses: AI label check off)'],
    ['Z', 'loud room (glasses: voice off)'], ['O', 'operator panel'], ['Esc', 'close overlays'],
  ].map(([k, v]) => `<tr><td class="k">${esc(k)}</td><td>${esc(v)}</td></tr>`).join('');
  return `<section class="page">
    <h1>Presenter card</h1>
    <h2>On the glasses</h2>
    <ul class="tight">
      <li><b>Tap</b> the touchpad: start the practical, check the container in view, confirm the drops are in, set a stopped container aside, finish once every well is done.</li>
      <li><b>Pick up</b> the container, read the drop count on the lens, pretend to add the drops, then <b>nod</b> or say <b>"done"</b>. <b>Voice</b>: "start run", "check", "done", "set aside", "finish run", "repeat", "help".</li>
      <li><b>Swipe</b> to the System panel for switches: mock camera, mock AI, laptop link, mock next, reset (tap twice).</li>
      <li>If the camera fails it falls back to the scripted containers; if the AI fails the check runs on the barcode alone.</li>
      <li>Back during a run asks again before leaving. Do not long-press the touchpad (opens the system assistant), and do not say the glasses' wake word on stage.</li>
    </ul>
    <h2>Script</h2>
    <table class="beats"><thead><tr><th></th><th>Do</th><th>The audience sees</th></tr></thead><tbody>${beats}</tbody></table>
    <h2>Stage keys (laptop)</h2>
    <table class="keys"><tbody>${keys}</tbody></table>
  </section>`;
}

const CONTAINER_QR_MM = 21;

function containerCard(c) {
  const { sampleId } = parseCode(c.code);
  const run = findSample(sampleId)?.run;
  const outline = containerSvg(c.shape, { number: numberFor(c.tag), cls: 'outline', stroke: '#111', strokeWidth: 1.6, font: 'Helvetica, Arial, sans-serif' });
  return `<div class="ccard">
    <div class="cid">${outline}<div class="cname">${esc(c.name)}</div></div>
    <div class="clabel"><div class="lab">
      <div class="lab-head"><div class="lab-brand">BENCH CHECK</div><div class="lab-num">${esc(numberFor(c.tag))}</div></div>
      <div class="cqr">${barcode('qrcode', c.code, CONTAINER_QR_MM)}</div>
      <div class="pid">${esc(sampleId)}</div>
      <div class="sub">${run ? `PRAC ${esc(run)} · ` : ''}${esc(c.tag)}</div>
      <div class="hand-cap">HANDWRITTEN ID</div>
      <div class="hand"></div>
    </div></div>
  </div>`;
}

function containerWrites() {
  const why = { normal: '', 'wrong-run': ' (it belongs to the next practical)', 'label-conflict': ` (not ${esc(parseCode(TUBES.find((c) => c.role === 'label-conflict')?.code ?? '').sampleId ?? '')}: this is the AI trap)` };
  return TUBES.map((c) => `<li><b>${esc(numberFor(c.tag))} · ${esc(c.name)}</b>: write <b>${esc(c.handwriting)}</b>${why[c.role] ?? ''}</li>`).join('');
}

export function pageContainers() {
  return `<section class="page">
    <h1>Container labels · 4 on one page</h1>
    <p class="note">Print at 100% (no fit to page), on sticker paper or card stock. Write in each box first, with a fine dark marker, in capitals. Then cut on the dashed line, keeping the QR code, the ID and the handwriting in one piece (the AI compares the handwriting with the code). Stick it on the container drawn above it, code facing out; with card stock, tape only the top edge so it hangs flat, since a code bent around a bottle reads badly.</p>
    <ul class="writes">${containerWrites()}</ul>
    <div class="ccards">${TUBES.map(containerCard).join('')}</div>
    <p class="fine">Made-up demo data for a hackathon. Not a real class.</p>
  </section>`;
}

const CONTAINER_CSS = `
.ccards { display: grid; grid-template-columns: repeat(4, 44mm); gap: 4mm; justify-content: center; margin-top: 5mm; }
.ccard { width: 44mm; border: 0.2mm solid #e2e2e2; border-radius: 2mm; padding: 3mm 2mm; display: flex; flex-direction: column; align-items: center; gap: 2.5mm; }
.cid { display: flex; flex-direction: column; align-items: center; }
.cid .outline { height: 16mm; width: auto; }
.cname { font: 700 8pt/1.15 -apple-system, "Helvetica Neue", Arial, sans-serif; text-align: center; margin-top: 1mm; }
.clabel { border: 0.25mm dashed #999; padding: 1.5mm; }
.lab { width: 25mm; border: 0.35mm solid #111; border-radius: 1.5mm; padding: 1.1mm 1.4mm 1.4mm; display: flex; flex-direction: column; align-items: center; }
.lab-head { align-self: stretch; display: flex; align-items: center; justify-content: space-between; padding-bottom: 0.5mm; border-bottom: 0.2mm solid #111; }
.lab-brand { font: 700 4.2pt/1 -apple-system, "Helvetica Neue", Arial, sans-serif; letter-spacing: 0.1em; }
.lab-num { width: 3.2mm; height: 3.2mm; border-radius: 50%; background: #111; color: #fff; font: 700 5.5pt/3.2mm -apple-system, "Helvetica Neue", Arial, sans-serif; text-align: center; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.lab .cqr { margin-top: 1mm; line-height: 0; }
.lab .pid { font: 700 9.5pt/1 Menlo, monospace; margin-top: 0.4mm; }
.lab .sub { font: 4.8pt/1.2 Menlo, monospace; color: #444; letter-spacing: 0.03em; margin-top: 0.3mm; }
.lab .hand-cap { align-self: flex-start; font: 700 3.8pt/1 -apple-system, "Helvetica Neue", Arial, sans-serif; letter-spacing: 0.08em; color: #666; margin-top: 0.9mm; }
.lab .hand { width: 22mm; height: 5.6mm; border: 0.25mm solid #111; border-radius: 0.6mm; margin-top: 0.35mm; }
`;

const CSS = `
@page { size: letter; margin: 10mm; }
* { box-sizing: border-box; }
body { margin: 0; font: 10.5pt/1.35 -apple-system, "Helvetica Neue", Arial, sans-serif; color: #111; background: #ddd; }
.page { background: #fff; width: 195.9mm; min-height: 259.4mm; margin: 8mm auto; padding: 4mm; page-break-after: always; break-after: page; }
@media print { body { background: none; } .page { margin: 0; width: auto; min-height: 0; padding: 0; } .noprint { display: none; } }
h1 { font-size: 16pt; margin: 0 0 3mm; } h2 { font-size: 11pt; margin: 5mm 0 2mm; letter-spacing: 0.04em; }
.note, .meta { margin: 0 0 3mm; } .fine { font-size: 8pt; color: #666; margin-top: 4mm; } .dim { color: #777; }
.writes { columns: 2; margin: 0 0 4mm; padding-left: 5mm; }
.flags { display: grid; grid-template-columns: repeat(2, 92mm); gap: 4mm; }
.flag { width: 92mm; height: 38mm; border: 0.3mm dashed #999; display: flex; align-items: center; gap: 3mm; padding: 2mm 3mm; }
.flag .qr { flex: none; }
.flag .pid { font: 700 17pt/1 Menlo, monospace; }
.flag .sub { font: 9pt Menlo, monospace; color: #444; margin: 1mm 0 2mm; }
.flag .hand { width: 46mm; height: 13mm; border: 0.25mm solid #bbb; border-radius: 1mm; }
.row { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 7mm; }
.cell { text-align: center; } .cap { font-size: 8pt; color: #444; margin-top: 1mm; }
.plate .body { fill: #fafafa; stroke: #333; stroke-width: 0.3; }
.plate circle { fill: #fff; stroke: #888; stroke-width: 0.2; }
.plate circle.live { fill: #e7ffe9; stroke: #0a8a2a; stroke-width: 0.45; }
.plate circle.pre { fill: #ddd; stroke: #555; stroke-width: 0.35; }
.plate .axis { font: 2.6px Menlo, monospace; text-anchor: middle; fill: #555; }
.plate .wid { font: 700 2.1px Menlo, monospace; text-anchor: middle; fill: #063; }
.legend { columns: 3; margin-top: 4mm; padding-left: 5mm; }
table { border-collapse: collapse; width: 100%; margin-top: 2mm; }
th, td { border-bottom: 0.2mm solid #ccc; padding: 1.4mm 2mm; text-align: left; vertical-align: top; font-size: 9.5pt; }
th { font-size: 8.5pt; letter-spacing: 0.05em; color: #555; }
td.box { width: 18mm; } td.box::before { content: ""; display: inline-block; width: 4mm; height: 4mm; border: 0.3mm solid #333; }
td.done { color: #555; font-size: 8.5pt; }
.steps { margin: 0 0 3mm; padding-left: 6mm; }
.tight { padding-left: 5mm; margin: 0; } .tight li { margin-bottom: 1mm; }
.beats td:first-child { font: 700 9pt Menlo, monospace; width: 12mm; }
.keys td.k { font: 700 9pt Menlo, monospace; width: 52mm; white-space: nowrap; }
#selfcheck { font: 9pt Menlo, monospace; margin: 4mm auto; width: 195.9mm; }
`;

// Opened in a browser with BarcodeDetector, the page decodes every code it shows and reports any mismatch.
const SELF_CHECK = `
(async () => {
  const out = document.getElementById('selfcheck');
  if (!('BarcodeDetector' in window)) { out.textContent = 'self-check: BarcodeDetector not available in this browser'; return; }
  const det = new BarcodeDetector({ formats: ['qr_code', 'data_matrix', 'code_128'] });
  const want = { qrcode: 'qr_code', datamatrix: 'data_matrix', code128: 'code_128' };
  let ok = 0; const bad = [];
  for (const svg of document.querySelectorAll('svg.code')) {
    const xml = new XMLSerializer().serializeToString(svg).replace(/style="[^"]*"/, '');
    const vb = svg.viewBox.baseVal; const scale = Math.max(4, Math.ceil(600 / vb.width));
    const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml); await img.decode();
    const c = document.createElement('canvas'); c.width = vb.width * scale + 80; c.height = vb.height * scale + 80;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingEnabled = false;
    g.drawImage(img, 40, 40, vb.width * scale, vb.height * scale);
    const found = await det.detect(c);
    const hit = found.find((f) => f.rawValue === svg.dataset.text && f.format === want[svg.dataset.kind]);
    if (hit) ok += 1; else bad.push(svg.dataset.kind + ' ' + svg.dataset.text + ' -> ' + JSON.stringify(found.map((f) => [f.format, f.rawValue])));
  }
  out.textContent = 'self-check: ' + ok + ' decoded, ' + bad.length + ' failed' + (bad.length ? ': ' + bad.join(' | ') : '');
  console.log('[labels] ' + out.textContent);
})();
`;

function main() {
  const html = `<!DOCTYPE html>
<!-- print/labels.html: generated by tools/make-labels.js; edit that file, not this one. Made-up demo data. -->
<html lang="en"><head><meta charset="utf-8"><title>Bench Check · Printables</title><link rel="icon" href="../stage/favicon-32.png" sizes="32x32"><link rel="icon" href="../stage/favicon.svg" type="image/svg+xml"><style>${CSS}</style></head>
<body>
<div id="selfcheck" class="noprint">self-check: running...</div>
${pageLabels()}${pageSizeTest()}${pagePlate()}${pageRunSheet()}${pagePresenter()}
<script>${SELF_CHECK}</script>
</body></html>
`;
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, html);
  const codes = (html.match(/class="code"/g) || []).length;
  log(`wrote ${OUT.replace(root + '/', '')} (${(html.length / 1024).toFixed(0)} KiB, ${codes} barcodes, 5 pages)`);

  const sheet = `<!DOCTYPE html>
<!-- print/container-labels.html: generated by tools/make-labels.js; edit that file, not this one. Made-up demo data. -->
<html lang="en"><head><meta charset="utf-8"><title>Bench Check · Container labels</title><link rel="icon" href="../stage/favicon-32.png" sizes="32x32"><link rel="icon" href="../stage/favicon.svg" type="image/svg+xml"><style>${CSS}${CONTAINER_CSS}</style></head>
<body>
<div id="selfcheck" class="noprint">self-check: running...</div>
${pageContainers()}
<script>${SELF_CHECK}</script>
</body></html>
`;
  writeFileSync(CONTAINER_OUT, sheet);
  log(`wrote ${CONTAINER_OUT.replace(root + '/', '')} (${TUBES.length} containers: ${TUBES.map((c) => `${numberFor(c.tag)} ${c.shape} ${c.code}`).join(', ')})`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
