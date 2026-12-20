// stage/js/bench-tool.js
// The bench tool: turns the photo upright and to at most 1920 px, reads every code in it with the
// browser's barcode reader, keeps an editable list of tubes (code and box), shows each tube's verdict
// through the run's own rule, previews the big-screen scan, and saves through the stage server.

import { createState, reduce } from '../core/rules.js';
import { benchVerdict } from '../core/view.js';
import { createBenchView } from './bench-view.js';

const SOURCE = '/bench/source.jpg';
const MAX_SIDE = 1920;
const BOX_PAD = 0.3;
const MIN_DRAG_PX = 12;
const FORMATS = ['qr_code', 'data_matrix', 'code_128'];

const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';
const log = (tag, text) => console.log(`[bench-tool] ${tag}: ${text}`);
const canvas = $('photo');
const boxes = $('boxes');
let size = null;
let tubes = [];
let selected = -1;
let drag = null;
let preview = null;

function status(text, tone = '') {
  $('status').textContent = text;
  $('status').className = `status ${tone}`.trim();
  log('status', text);
}

const leftToRight = () => tubes.sort((a, b) => a.box[0] + a.box[2] / 2 - (b.box[0] + b.box[2] / 2));

/** The same rule the run uses, on a fresh run: what each tube will be shown as. */
function verdicts() {
  const { state } = reduce(createState(), { type: 'benchScan', scanId: 'tool', codes: tubes.map((t) => t.code), at: Date.now() });
  return state;
}

function render() {
  leftToRight();
  const [W, H] = size;
  boxes.setAttribute('viewBox', `0 0 ${W} ${H}`);
  boxes.innerHTML = '';
  tubes.forEach((t, n) => {
    const [x, y, w, h] = [t.box[0] * W, t.box[1] * H, t.box[2] * W, t.box[3] * H];
    const rect = document.createElementNS(SVG, 'rect');
    for (const [k, v] of Object.entries({ x, y, width: w, height: h, rx: 6, 'stroke-width': 3 })) rect.setAttribute(k, v);
    rect.setAttribute('class', `box${t.code ? '' : ' empty'}${n === selected ? ' sel' : ''}`);
    rect.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      selected = n;
      render();
    });
    boxes.appendChild(rect);
    const num = document.createElementNS(SVG, 'text');
    for (const [k, v] of Object.entries({ x: x + 6, y: y + 28, 'font-size': 26, 'stroke-width': 4, class: 'num' })) num.setAttribute(k, v);
    num.textContent = String(n + 1);
    boxes.appendChild(num);
  });
  if (drag?.rect) boxes.appendChild(drag.rect);
  const state = verdicts();
  $('rows').innerHTML = '';
  tubes.forEach((t, n) => {
    const v = benchVerdict(state.bench.tubes[n], state.runId);
    const tr = document.createElement('tr');
    if (n === selected) tr.className = 'sel';
    tr.innerHTML = `<td>${n + 1}</td><td><input spellcheck="false" placeholder="type the code on this label"></td><td><span class="say ${v.ok ? 'ok' : 'flag'}"></span></td><td><button>REMOVE</button></td>`;
    const input = tr.querySelector('input');
    input.value = t.code;
    input.classList.toggle('empty', !t.code);
    input.addEventListener('change', () => {
      t.code = input.value.trim();
      log('edit', `tube ${n + 1} code "${t.code}"`);
      render();
    });
    tr.querySelector('.say').textContent = t.code ? v.long : 'NO CODE YET';
    tr.querySelector('button').addEventListener('click', () => {
      log('edit', `removed tube ${n + 1} "${t.code}"`);
      tubes.splice(n, 1);
      selected = -1;
      render();
    });
    $('rows').appendChild(tr);
  });
  $('save').disabled = !size;
}

/** Upright (the photo's own orientation applied) and at most MAX_SIDE, so boxes and the saved photo agree. */
async function loadPhoto() {
  const res = await fetch(`${SOURCE}?t=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`no bench photo (${res.status}): run npm run bench first, and open this page on the laptop`);
  const bitmap = await createImageBitmap(await res.blob(), { imageOrientation: 'from-image' });
  const k = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.round(bitmap.width * k);
  canvas.height = Math.round(bitmap.height * k);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  size = [canvas.width, canvas.height];
  log('photo', `source ${bitmap.width}x${bitmap.height} -> ${size.join('x')}`);
  bitmap.close?.();
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** A code's box, padded so the brackets sit around the label, kept inside the photo. */
function boxFor(bb) {
  const [W, H] = size;
  const x0 = clamp01((bb.x - bb.width * BOX_PAD) / W);
  const y0 = clamp01((bb.y - bb.height * BOX_PAD) / H);
  const x1 = clamp01((bb.x + bb.width * (1 + BOX_PAD)) / W);
  const y1 = clamp01((bb.y + bb.height * (1 + BOX_PAD)) / H);
  const r = (v) => Math.round(v * 10000) / 10000;
  return [r(x0), r(y0), r(x1 - x0), r(y1 - y0)];
}

async function readCodes() {
  if (typeof BarcodeDetector === 'undefined') {
    status('This browser has no barcode reader. Use Chrome on the Mac, or drag boxes by hand and type the codes.', 'bad');
    return;
  }
  const supported = await BarcodeDetector.getSupportedFormats();
  const detector = new BarcodeDetector({ formats: FORMATS.filter((f) => supported.includes(f)) });
  const started = performance.now();
  const found = await detector.detect(canvas);
  log('read', `${found.length} codes in ${Math.round(performance.now() - started)} ms: ${found.map((f) => f.rawValue).join(', ')}`);
  tubes = found.filter((f) => f.rawValue).map((f) => ({ code: String(f.rawValue).trim(), box: boxFor(f.boundingBox) }));
  selected = -1;
  render();
  const state = verdicts();
  const unreadable = state.bench.tubes.filter((t) => t.kind === 'unreadable').length;
  status(`${tubes.length} code${tubes.length === 1 ? '' : 's'} read${unreadable ? `, ${unreadable} not a sample label` : ''}. Check the boxes, add any tube the reader missed.`, tubes.length ? (unreadable ? 'warn' : 'ok') : 'warn');
}

function toPhoto(e) {
  const r = boxes.getBoundingClientRect();
  return [clamp01((e.clientX - r.left) / r.width), clamp01((e.clientY - r.top) / r.height)];
}

boxes.addEventListener('pointerdown', (e) => {
  if (!size) return;
  boxes.setPointerCapture(e.pointerId);
  const rect = document.createElementNS(SVG, 'rect');
  rect.setAttribute('class', 'drag');
  rect.setAttribute('stroke-width', 3);
  drag = { from: toPhoto(e), rect };
  boxes.appendChild(rect);
});

boxes.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const [x, y] = toPhoto(e);
  const [W, H] = size;
  const [fx, fy] = drag.from;
  drag.to = [x, y];
  for (const [k, v] of Object.entries({ x: Math.min(fx, x) * W, y: Math.min(fy, y) * H, width: Math.abs(x - fx) * W, height: Math.abs(y - fy) * H })) drag.rect.setAttribute(k, v);
});

boxes.addEventListener('pointerup', () => {
  if (!drag) return;
  const { from, to } = drag;
  drag.rect.remove();
  drag = null;
  if (!to) return;
  const [W, H] = size;
  const w = Math.abs(to[0] - from[0]);
  const h = Math.abs(to[1] - from[1]);
  if (w * W < MIN_DRAG_PX || h * H < MIN_DRAG_PX) return;
  const r = (v) => Math.round(v * 10000) / 10000;
  const added = { code: '', box: [r(Math.min(from[0], to[0])), r(Math.min(from[1], to[1])), r(w), r(h)] };
  tubes.push(added);
  log('edit', `added a box ${JSON.stringify(added.box)}`);
  render();
  selected = tubes.indexOf(added);
  render();
  $('rows').children[selected]?.querySelector('input')?.focus();
  status('Box added: type the code on that label in the list.', 'warn');
});

function showPreview() {
  if (tubes.some((t) => !t.code)) return status('Every box needs a code before the preview.', 'bad');
  const photo = canvas.toDataURL('image/jpeg', 0.85);
  const scan = { id: 'preview', photo, size, tubes: tubes.map((t) => ({ code: t.code, box: t.box })) };
  const { state } = reduce(createState(), { type: 'benchScan', scanId: 'preview', codes: scan.tubes.map((t) => t.code), at: Date.now() });
  preview?.hide();
  preview = createBenchView({ root: $('bench-overlay'), scan, log });
  preview.reveal(state.bench, state.runId);
  $('bench-overlay').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function save() {
  if (!tubes.length) return status('No tubes yet: read the codes or drag boxes first.', 'bad');
  if (tubes.some((t) => !t.code)) return status('Every box needs a code before saving.', 'bad');
  $('save').disabled = true;
  try {
    const photo = canvas.toDataURL('image/jpeg', 0.88);
    const res = await fetch('/bench/save', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ size, tubes: tubes.map((t) => ({ code: t.code, box: t.box })), photo }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);
    if (!out.synced) status(`Saved ${out.id} (${out.tubes} tubes) but copying it to the glasses and the stage failed: run npm run sync. ${out.syncError ?? ''}`, 'warn');
    else status(`Saved ${out.id}: ${out.tubes} tubes. Reload the stage, and repack the glasses (npm run pack) so they hold the same scan.`, 'ok');
  } catch (err) {
    status(`Not saved: ${err.message}`, 'bad');
  } finally {
    $('save').disabled = false;
  }
}

$('read').addEventListener('click', () => readCodes().catch((err) => status(`Read failed: ${err.message}`, 'bad')));
$('preview').addEventListener('click', showPreview);
$('save').addEventListener('click', save);

loadPhoto()
  .then(() => {
    render();
    status('Photo loaded. Read the codes.', 'ok');
  })
  .catch((err) => status(err.message, 'bad'));
