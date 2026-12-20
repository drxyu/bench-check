// stage/js/bench-view.js
// The bench scan on the big screen: the bench photo with a beam sweeping across it. Each tube the beam passes
// gets brackets, its label decoded letter by letter and its verdict colour; tubes sharing one sample ID are
// joined by an arc. It folds into the tube list on the next command. Boxes come from the prepared scan;
// verdicts come from the run's own record of the scan, so the big screen never decides anything itself.

import { benchVerdict } from '../core/view.js';
import { LAB } from '../core/scenario.js';

const SVG = 'http://www.w3.org/2000/svg';
const SWEEP_MS = 1700;
const DECODE_MS = 460;
const VERDICT_DELAY_MS = 300;
const COUNT_MS = 700;
const LIST_MAX = 4;
const MIN_CHIP_SCALE = 0.5;
const FOLD_MS = 700;
const GLYPHS = 'ABCDEFGHJKLMNPRSTUVWXYZ0123456789';

const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const toneOf = (t) => (t.kind === 'ok' ? 'ok' : t.kind === 'same-id' ? 'amber' : 'red');

const STAMP = /^bench-\d{8}-\d{6}$/;

/** Which side is behind when the glasses and this page hold different bench scans; ids are save times. */
export function mismatchAdvice(glassesId, stageId) {
  if (glassesId !== stageId && STAMP.test(glassesId ?? '') && STAMP.test(stageId ?? '')) return glassesId > stageId ? 'RELOAD THE STAGE' : 'REPACK THE GLASSES';
  return 'RELOAD THE STAGE AND REPACK THE GLASSES';
}

function el(name, attrs = {}, parent = null) {
  const node = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (parent) parent.appendChild(node);
  return node;
}

/** Corner brackets around a box, each arm a quarter of the shorter side. */
function bracketPath(x, y, w, h) {
  const l = Math.min(w, h) * 0.26;
  return [
    `M${x} ${y + l}V${y}H${x + l}`,
    `M${x + w - l} ${y}H${x + w}V${y + l}`,
    `M${x + w} ${y + h - l}V${y + h}H${x + w - l}`,
    `M${x + l} ${y + h}H${x}V${y + h - l}`,
  ].join('');
}

export function createBenchView({ root, scan, log = () => {}, sound = () => {}, toast = () => {}, onHide = () => {}, now = () => performance.now() }) {
  const [W, H] = scan.size || [1920, 1080];
  const unit = Math.min(W, H);
  let open = false;
  let parts = null;
  let pass = 0;
  const timers = new Set();

  function later(fn, ms) {
    const id = setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
  }

  function cancel() {
    pass += 1;
    for (const id of timers) clearTimeout(id);
    timers.clear();
  }

  function skeleton(runId) {
    root.className = 'bench-overlay';
    root.innerHTML = `<div class="bv-head">
        <div class="bv-title"><span class="bv-dot"></span>BENCH SCAN<span class="bv-sub">PRACTICAL ${esc(runId)} · ${esc(LAB.bench.toUpperCase())} · GLASSES CAMERA</span></div>
        <div class="bv-status" data-status>SCANNING BENCH</div>
      </div>
      <div class="bv-frame">
        <svg class="bv-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-label="Bench photo with the containers the scan found"></svg>
        <i class="bv-c tl"></i><i class="bv-c tr"></i><i class="bv-c bl"></i><i class="bv-c br"></i>
      </div>
      <div class="bv-sum">
        <div class="bv-stat"><b data-n="found">0</b><span>FOUND</span></div>
        <div class="bv-stat ok"><b data-n="ok">0</b><span>FOR PRACTICAL ${esc(runId)}</span></div>
        <div class="bv-stat flag"><b data-n="flag">0</b><span>TO CHECK</span></div>
        <div class="bv-check"><div class="bv-check-title">TO CHECK BY HAND</div><ul class="bv-list" data-list></ul></div>
      </div>
      <div class="bv-note">From one photo of the bench. Nothing is used or set aside: each container is still checked when it is picked up.</div>`;
    const svg = root.querySelector('svg');
    const defs = el('defs', {}, svg);
    const mask = el('mask', { id: 'bv-mask', maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: W, height: H }, defs);
    el('rect', { width: W, height: H, fill: 'white' }, mask);
    const holes = el('g', {}, mask);
    const beamGrad = el('linearGradient', { id: 'bv-beam-grad', x1: 0, x2: 1, y1: 0, y2: 0 }, defs);
    el('stop', { offset: '0', 'stop-color': '#40ff5e', 'stop-opacity': 0 }, beamGrad);
    el('stop', { offset: '0.82', 'stop-color': '#40ff5e', 'stop-opacity': 0.28 }, beamGrad);
    el('stop', { offset: '1', 'stop-color': '#b9ffc6', 'stop-opacity': 0.75 }, beamGrad);
    const cell = Math.round(unit / 12);
    const grid = el('pattern', { id: 'bv-grid', width: cell, height: cell, patternUnits: 'userSpaceOnUse' }, defs);
    el('path', { d: `M${cell} 0L0 0 0 ${cell}`, fill: 'none', stroke: 'rgba(64,255,94,0.16)', 'stroke-width': unit / 900 }, grid);

    const image = el('image', { width: W, height: H, preserveAspectRatio: 'none' }, svg);
    image.addEventListener('error', () => log('bench', `photo ${scan.photo} did not load`));
    image.setAttribute('href', scan.photo);
    el('rect', { class: 'bv-dim', width: W, height: H, mask: 'url(#bv-mask)' }, svg);
    el('rect', { class: 'bv-grid', width: W, height: H, fill: 'url(#bv-grid)' }, svg);
    const links = el('g', { class: 'bv-links' }, svg);
    const tubes = el('g', { class: 'bv-tubes' }, svg);
    const tags = el('g', { class: 'bv-link-tags' }, svg);
    const beamW = W * 0.16;
    root.style.setProperty('--bv-run', `${W + beamW}px`);
    const idle = el('g', { class: 'bv-idle' }, svg);
    el('rect', { x: -beamW, y: 0, width: beamW, height: H, fill: 'url(#bv-beam-grad)', opacity: 0.55 }, idle);
    const beam = el('g', { class: 'bv-beam', transform: `translate(${-beamW} 0)` }, svg);
    el('rect', { x: -beamW, y: 0, width: beamW, height: H, fill: 'url(#bv-beam-grad)' }, beam);
    el('line', { class: 'bv-beam-core', x1: 0, x2: 0, y1: 0, y2: H, 'stroke-width': unit / 260 }, beam);
    parts = { svg, holes, links, tubes, tags, idle, beam, beamW, status: root.querySelector('[data-status]') };
  }

  function show(runId) {
    cancel();
    skeleton(runId);
    root.hidden = false;
    open = true;
  }

  function status(text) {
    if (parts) parts.status.textContent = text;
  }

  function decode(node, finalText, mine) {
    const started = now();
    const tick = () => {
      if (mine !== pass) return;
      const k = Math.min(1, (now() - started) / DECODE_MS);
      const fixed = Math.floor(k * finalText.length);
      node.textContent = [...finalText].map((ch, i) => (i < fixed || ch === '-' ? ch : GLYPHS[Math.floor(Math.random() * GLYPHS.length)])).join('');
      if (k < 1) later(tick, 40);
      else node.textContent = finalText;
    };
    tick();
  }

  function countUp(key, to, mine) {
    const node = root.querySelector(`[data-n="${key}"]`);
    const started = now();
    const tick = () => {
      if (mine !== pass) return;
      const k = Math.min(1, (now() - started) / COUNT_MS);
      node.textContent = String(Math.round(ease(k) * to));
      if (k < 1) later(tick, 30);
    };
    tick();
  }

  /** One group per tube: box flash, brackets, a leader and a chip with the sample ID and verdict. */
  function drawTube(t, box, runId, side) {
    const [bx, by, bw, bh] = [box[0] * W, box[1] * H, box[2] * W, box[3] * H];
    const v = benchVerdict(t, runId);
    const g = el('g', { class: `bv-tube bv-${toneOf(t)}` }, parts.tubes);
    const hole = el('rect', { class: 'bv-hole', x: bx, y: by, width: bw, height: bh, rx: unit / 120, fill: 'black' }, parts.holes);
    el('rect', { class: 'bv-box', x: bx, y: by, width: bw, height: bh, rx: unit / 120 }, g);
    el('path', { class: 'bv-brk', d: bracketPath(bx, by, bw, bh), 'stroke-width': unit / 220 }, g);
    const idSize = unit * 0.05;
    const verdictSize = unit * 0.03;
    const pad = unit * 0.014;
    const chipH = idSize * 1.1 + verdictSize * 1.35 + pad * 2;
    const gap = unit * 0.03;
    const below = side === 'below' ? by + bh + gap + chipH <= H : !(by - gap - chipH >= 0);
    const chipY = below ? Math.min(H - chipH, by + bh + gap) : Math.max(0, by - gap - chipH);
    const cx = Math.min(Math.max(bx + bw / 2, unit * 0.12), W - unit * 0.12);
    el('line', { class: 'bv-lead', x1: bx + bw / 2, y1: below ? by + bh : by, x2: cx, y2: below ? chipY : chipY + chipH, 'stroke-width': unit / 500 }, g);
    const place = el('g', { transform: `translate(${cx} ${chipY})` }, g);
    const chip = el('g', { class: 'bv-chip' }, place);
    const bg = el('rect', { class: 'bv-chip-bg', y: 0, height: chipH, rx: unit / 90, 'stroke-width': unit / 450 }, chip);
    const id = el('text', { class: 'bv-id', x: 0, y: pad + idSize * 0.9, 'font-size': idSize }, chip);
    id.textContent = t.sampleId ?? '?';
    const verdict = el('text', { class: 'bv-verdict', x: 0, y: pad + idSize * 1.1 + verdictSize * 1.05, 'font-size': verdictSize }, chip);
    verdict.textContent = v.ok ? `WELL ${v.short}` : v.short;
    const width = Math.max(id.getBBox().width, verdict.getBBox().width) + pad * 2.4;
    bg.setAttribute('x', -width / 2);
    bg.setAttribute('width', width);
    return { t, g, hole, id, place, cx: bx + bw / 2, chipX: cx, by, bottom: by + bh, below, chipY, chipH, width };
  }

  /** Tubes close together: shrink every chip by one factor so chips on the same side never overlap. */
  function fitChips(drawn) {
    const margin = unit * 0.015;
    let k = 1;
    for (const below of [true, false]) {
      const row = drawn.filter((d) => d.below === below).sort((a, b) => a.chipX - b.chipX);
      for (let i = 1; i < row.length; i += 1) k = Math.min(k, (row[i].chipX - row[i - 1].chipX) / ((row[i - 1].width + row[i].width) / 2 + margin));
    }
    k = Math.max(MIN_CHIP_SCALE, k);
    for (const d of drawn) {
      const y = d.below ? d.chipY : d.chipY + d.chipH * (1 - k);
      if (k < 1) d.place.setAttribute('transform', `translate(${d.chipX} ${y}) scale(${k})`);
      d.edge = d.below ? y + d.chipH * k : d.bottom;
      d.top = d.below ? d.by : y;
    }
    if (k < 1) log('bench', `big screen: chips at ${k.toFixed(2)} of full size to fit tubes this close together`);
  }

  /** Tubes that share a sample ID drop to a lane under every chip and are joined along it, one lane per ID. */
  function drawLinks(drawn) {
    const groups = new Map();
    for (const d of drawn) {
      if (d.t.kind !== 'same-id' || !d.t.sampleId) continue;
      if (!groups.has(d.t.sampleId)) groups.set(d.t.sampleId, []);
      groups.get(d.t.sampleId).push(d);
    }
    const floor = Math.max(...drawn.map((d) => d.edge));
    const ceiling = Math.min(...drawn.map((d) => d.top));
    const r = unit * 0.02;
    const pad = unit * 0.05;
    let lane = 0;
    for (const [sampleId, list] of groups) {
      if (list.length < 2) continue;
      list.sort((a, b) => a.cx - b.cx);
      const step = unit * 0.06 + lane * unit * 0.07;
      lane += 1;
      const under = floor + step <= H - pad || ceiling - step < pad;
      const y = under ? Math.min(H - pad, floor + step) : ceiling - step;
      const dir = under ? 1 : -1;
      const from = (d) => (under ? d.edge : d.top);
      const [first, last] = [list[0], list.at(-1)];
      const drops = list.slice(1, -1).map((d) => `M${d.cx} ${from(d)}V${y}`).join('');
      const d = `M${first.cx} ${from(first)}V${y - dir * r}Q${first.cx} ${y} ${first.cx + r} ${y}H${last.cx - r}Q${last.cx} ${y} ${last.cx} ${y - dir * r}V${from(last)}${drops}`;
      el('path', { class: 'bv-link', d, 'stroke-width': unit / 260, 'stroke-dasharray': `${unit / 60} ${unit / 90}` }, parts.links);
      const tagSize = unit * 0.026;
      const label = el('g', { class: 'bv-link-label', transform: `translate(${(first.cx + last.cx) / 2} ${y})` }, parts.tags);
      const bg = el('rect', { y: -tagSize * 0.95, height: tagSize * 1.8, rx: unit / 120 }, label);
      const text = el('text', { x: 0, y: tagSize * 0.38, 'font-size': tagSize }, label);
      text.textContent = `SAME ID · ${sampleId} · ${list.length} CONTAINERS`;
      const w = text.getBBox().width + tagSize * 1.2;
      bg.setAttribute('x', -w / 2);
      bg.setAttribute('width', w);
      log('bench', `big screen: ${sampleId} joined across ${list.length} tubes`);
    }
  }

  /** The flagged tubes with their full reason, one line per sample ID. */
  function drawList(bench, runId, mine) {
    const box = root.querySelector('[data-list]');
    const seen = new Set();
    const lines = [];
    for (const t of bench.tubes) {
      const v = benchVerdict(t, runId);
      if (v.ok) continue;
      const key = t.sampleId ? `${t.kind}|${t.sampleId}` : `i${t.i}`;
      if (seen.has(key)) continue;
      seen.add(key);
      lines.push(`<li class="bv-${toneOf(t)}"><b>${esc(t.sampleId ?? 'NO READ')}</b><span>${esc(v.long)}</span></li>`);
    }
    const shown = lines.slice(0, LIST_MAX);
    if (lines.length > LIST_MAX) shown.push(`<li class="bv-more"><span>+${lines.length - LIST_MAX} MORE</span></li>`);
    if (!lines.length) {
      shown.push(bench.tubes.length ? `<li class="bv-ok"><b>NONE</b><span>EVERY CONTAINER IS FOR PRACTICAL ${esc(runId)}</span></li>` : '<li class="bv-amber"><b>ALL</b><span>NOTHING READ · CHECK EACH ONE</span></li>');
    }
    box.innerHTML = shown.join('');
    box.querySelectorAll('li').forEach((li, n) => later(() => mine === pass && li.classList.add('on'), n * 110));
  }

  return {
    get open() {
      return open;
    },

    /** The glasses started scanning: the photo, dimmed, with a beam idling across it. */
    scanning(runId) {
      show(runId);
      root.classList.add('bv-scanning');
      log('bench', 'big screen: scanning');
    },

    /** The scan is recorded in the run: sweep across the photo and light each tube as the beam passes it. */
    reveal(bench, runId) {
      if (!bench) return;
      const scanningNow = open && parts && root.classList.contains('bv-scanning') && !root.classList.contains('bv-fold');
      if (scanningNow) cancel();
      else show(runId);
      const mine = pass;
      root.classList.remove('bv-scanning');
      const matches = bench.scanId === scan.id && bench.tubes.every((t) => scan.tubes[t.i]);
      if (!matches) {
        const why = bench.scanId === scan.id ? 'has tubes this photo does not' : `is ${bench.scanId}, this photo's is ${scan.id}`;
        log('bench', `the glasses' bench scan ${why}: showing the counts only`);
        toast(`BENCH SCANS DIFFER · ${mismatchAdvice(bench.scanId, scan.id)}`);
        status('SCAN DIFFERS FROM THIS PHOTO');
        countUp('found', bench.tubes.length, mine);
        countUp('ok', bench.forRun, mine);
        countUp('flag', bench.toCheck, mine);
        return;
      }
      status(`READING ${bench.tubes.length} LABEL${bench.tubes.length === 1 ? '' : 'S'}`);
      const sides = [...bench.tubes].sort((a, b) => scan.tubes[a.i].box[0] - scan.tubes[b.i].box[0]);
      const drawn = sides.map((t, k) => drawTube(t, scan.tubes[t.i].box, runId, k % 2 === 0 ? 'below' : 'above'));
      fitChips(drawn);
      log('bench', `big screen: revealing ${drawn.length} tubes, ${bench.forRun} for run ${runId}, ${bench.toCheck} to check`);
      let next = 0;
      const light = (d) => {
        d.g.classList.add('on');
        d.hole.classList.add('on');
        decode(d.id, d.t.sampleId ?? '?', mine);
        later(() => d.g.classList.add('said'), VERDICT_DELAY_MS);
        sound('tick');
      };
      const started = now();
      const finish = () => {
        while (next < drawn.length) light(drawn[next++]);
        parts.beam.classList.add('gone');
        drawLinks(drawn);
        drawList(bench, runId, mine);
        root.classList.add('bv-done');
        countUp('found', bench.tubes.length, mine);
        countUp('ok', bench.forRun, mine);
        countUp('flag', bench.toCheck, mine);
        status(bench.tubes.length ? `${bench.tubes.length} TUBES · ${bench.toCheck} TO CHECK` : 'NO TUBES FOUND');
      };
      const step = () => {
        if (mine !== pass) return;
        const k = Math.min(1, (now() - started) / SWEEP_MS);
        const x = -parts.beamW / 2 + ease(k) * (W + parts.beamW);
        parts.beam.setAttribute('transform', `translate(${x} 0)`);
        while (next < drawn.length && drawn[next].cx <= x) light(drawn[next++]);
        if (k < 1) requestAnimationFrame(step);
        else finish();
      };
      requestAnimationFrame(step);
    },

    /** The next command came: fold the panel toward the tube list, which now carries each verdict. */
    fold() {
      if (!open) return;
      cancel();
      const mine = pass;
      root.classList.add('bv-fold');
      log('bench', 'big screen: folding into the tube list');
      later(() => {
        if (mine === pass) this.hide();
      }, FOLD_MS);
    },

    hide() {
      cancel();
      if (!open) return;
      open = false;
      parts = null;
      root.hidden = true;
      root.innerHTML = '';
      root.className = 'bench-overlay';
      log('bench', 'big screen: closed');
      onHide();
    },
  };
}
