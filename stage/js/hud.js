// stage/js/hud.js
// The readouts around the lens on the capture view: run header, event log, inputs, the containers on the bench,
// run figures, the current assessment and the practical's steps. Every value comes from the snapshot the lens is
// drawn from (or the page's own link counters); nothing on it is made up.

import { LAB, LIVE_STEP, RUN_WORD, STEPS, TUBES, findSample } from '../core/scenario.js';
import { REASON_TEXT, clock, present } from '../core/present.js';
import { benchVerdict } from '../core/view.js';
import { STOP_REASONS } from '../core/rules.js';
import { parseCode } from '../core/codes.js';
import { containerSvg } from '../core/containers.js';

const LOG_KEEP = 30;
const RUN = RUN_WORD.toUpperCase();
const CHECK_CODES = new Set(['target', ...STOP_REASONS.filter((r) => r !== 'label-conflict')]);
const LINK_VALUE = {
  sim: { text: 'SIMULATION', tone: 'warn' },
  live: { text: 'LIVE', tone: 'on' },
  waiting: { text: 'WAITING', tone: 'warn' },
  down: { text: 'DOWN', tone: 'bad' },
};

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const reasonText = (reason) => (REASON_TEXT[reason] ?? String(reason ?? '')).toUpperCase();
const pad2 = (n) => String(n).padStart(2, '0');

function stamp(ms) {
  if (typeof ms !== 'number') return '--:--:--.-';
  return `${clock(ms)}.${Math.floor((((ms % 1000) + 1000) % 1000) / 100)}`;
}

export function runTime(state, now) {
  if (typeof state.lockedAt !== 'number') return '--:--';
  const end = typeof state.verified?.at === 'number' ? state.verified.at : now;
  const s = Math.max(0, Math.floor((end - state.lockedAt) / 1000));
  return `${pad2(Math.floor(s / 60))}:${pad2(s % 60)}`;
}

function capValue(status, okText) {
  const mode = status?.mode ?? 'off';
  if (mode === 'off') return { text: 'OFF', tone: 'off' };
  if (mode === 'idle') return { text: 'READY', tone: 'on' };
  if (mode === 'mock') return { text: status.ok ? 'SCRIPTED' : 'FALLBACK', tone: 'warn' };
  return status.ok ? { text: okText, tone: 'on' } : { text: 'OFFLINE', tone: 'bad' };
}

export function frameAge(lastFrameAt, wall) {
  return typeof lastFrameAt === 'number' ? `${(Math.max(0, wall - lastFrameAt) / 1000).toFixed(1)} S AGO` : 'NONE YET';
}

function inputsModel(snap, ctx) {
  const inputs = snap.inputs ?? {};
  const caps = snap.caps ?? {};
  const voiceOff = (caps.voice?.mode ?? 'off') === 'off';
  return [
    { key: 'voice', label: 'VOICE', ...(inputs.voice ? { text: 'LISTENING', tone: 'on' } : { text: 'OFF', tone: voiceOff ? 'off' : 'warn' }) },
    { key: 'heard', label: 'HEARD', text: snap.heard?.text ? `"${snap.heard.text}"` : '-', tone: snap.heard?.text ? 'hi' : 'off' },
    { key: 'nod', label: 'NOD TO CONFIRM', ...(inputs.nod ? { text: 'ARMED', tone: 'on' } : { text: 'OFF', tone: 'off' }) },
    { key: 'camera', label: 'CAMERA', ...capValue(caps.camera, 'LIVE') },
    { key: 'vision', label: 'AI LABEL CHECK', ...capValue(caps.vision, 'ONLINE') },
    { key: 'link', label: 'LINK', ...(LINK_VALUE[ctx.link] ?? LINK_VALUE.waiting) },
    { key: 'frames', label: `FRAMES ${ctx.frames ?? 0}`, text: frameAge(ctx.lastFrameAt, ctx.wall), tone: 'dim' },
  ];
}

function tubeStatus(state, tag, scan) {
  if (state.stop?.tag === tag) return { status: `STOP · ${reasonText(state.stop.reason)}`, tone: 'bad' };
  if (state.target?.tag === tag) {
    return state.target.labelCheck === 'pending' ? { status: 'READING LABEL', tone: 'warn', live: true } : { status: `IN HAND · ${state.target.well}`, tone: 'hi', live: true };
  }
  const done = (state.wells ?? []).find((w) => w.status === 'done' && w.tag === tag);
  const aside = (state.setAside ?? []).filter((a) => a.tag === tag).pop();
  if (done) return { status: aside ? `${done.well} DONE · SET ASIDE` : `${done.well} DONE`, tone: 'on' };
  if (aside) return { status: 'SET ASIDE', tone: 'warn' };
  if (scan) {
    const v = benchVerdict(scan, state.runId);
    return { status: v.ok ? `FOR ${v.short}` : v.short, tone: v.ok ? 'on' : 'warn' };
  }
  return { status: 'NOT SCANNED', tone: 'off' };
}

function benchModel(state) {
  const scanned = new Map((state.bench?.tubes ?? []).filter((t) => t.tag).map((t) => [t.tag, t]));
  return TUBES.map((tube) => {
    const printed = parseCode(tube.code).sampleId;
    const sample = findSample(printed);
    return { tag: tube.tag, shape: tube.shape, number: tube.tag.slice(1), id: printed, name: sample ? sample.name.toUpperCase() : 'NO RECORD', ...tubeStatus(state, tube.tag, scanned.get(tube.tag)) };
  });
}

function figuresModel(state, view, now) {
  const log = state.log ?? [];
  const count = (codes) => log.filter((o) => codes.includes(o.code)).length;
  const drops = (wells) => wells.reduce((n, w) => n + (findSample(w.sampleId)?.drops ?? 0), 0);
  const wells = state.wells ?? [];
  return [
    { key: 'wells', label: 'WELLS DONE', value: `${view.progress.done} / ${view.progress.total}` },
    { key: 'drops', label: 'DROPS IN', value: `${drops(wells.filter((w) => w.status === 'done'))} / ${drops(wells)}` },
    { key: 'checks', label: 'CONTAINERS CHECKED', value: String(log.filter((o) => CHECK_CODES.has(o.code)).length) },
    { key: 'stops', label: 'STOPS', value: String(count(STOP_REASONS)) },
    { key: 'aside', label: 'SET ASIDE', value: String((state.setAside ?? []).length) },
    { key: 'match', label: 'AI LABEL MATCHES', value: String(count(['label-ok'])) },
    { key: 'conflict', label: 'AI LABEL CONFLICTS', value: String(count(['label-conflict'])) },
    { key: 'unchecked', label: 'LABELS NOT CHECKED', value: String(count(['label-skipped', 'label-unsure'])) },
    { key: 'time', label: 'RUN TIME', value: runTime(state, now) },
  ];
}

function assessmentModel(state, view) {
  if (view.verified) return { tone: 'on', lines: [view.verified.title, `${view.verified.wells} · ${view.verified.stopped}`, view.verified.sent] };
  if (view.stop) return { tone: 'bad', lines: [`STOP · ${view.stop.reason}`, view.stop.detail, view.stop.warn] };
  if (view.target) {
    const t = view.target;
    const pending = t.labelCheck === 'pending';
    return { tone: pending ? 'warn' : 'hi', lines: [`TARGET · ${t.line}`, pending ? 'AI READING THE HANDWRITING' : `${t.drops ? `${t.drops} DROPS ` : ''}INTO WELL ${t.well}`, view.prompt] };
  }
  if (view.screen === 'ready') {
    const next = view.wells.find((w) => w.status !== 'done');
    return { tone: 'on', lines: [view.allLoaded ? 'ALL WELLS LOADED' : 'AWAITING CONTAINER', view.allLoaded ? `${view.progress.text} WELLS` : `NEXT WELL ${next?.id ?? '-'}`, view.prompt] };
  }
  const b = state.bench;
  return { tone: 'dim', lines: ['STANDBY', b ? `BENCH · ${b.tubes.length} CONTAINERS · ${b.toCheck} TO CHECK` : 'BENCH NOT SCANNED', view.prompt] };
}

function stepsModel(state, view) {
  return STEPS.map((s) => {
    let st = 'todo';
    if (s.n < LIVE_STEP) st = 'done';
    else if (s.n === LIVE_STEP) st = view.allLoaded ? 'done' : state.locked ? 'live' : 'next';
    else if (state.verified) st = 'next';
    const note = { done: 'DONE', live: `${view.progress.text} WELLS`, next: 'NEXT', todo: '' }[st];
    return { n: s.n, title: s.title.toUpperCase(), wells: s.wells, state: st, note };
  });
}

function logModel(state) {
  const all = Array.isArray(state.log) ? state.log : [];
  const from = Math.max(0, all.length - LOG_KEEP);
  return all.slice(from).map((o, i) => {
    const p = present(o, state);
    return { n: from + i + 1, time: stamp(o.at), text: p.log, tone: p.tone };
  });
}

/** Everything the readouts show for one snapshot; ctx: now (run clock), wall (Date.now), mode, link, frames, lastFrameAt. */
export function hudModel(snap, ctx) {
  const state = snap.state;
  const view = snap.view;
  return {
    run: [`${RUN} ${state.runId}`, LAB.assay.toUpperCase(), `PLATE ${state.plate}`, LAB.bench.toUpperCase()],
    lensNote: `PLATE ${state.plate} · ${view.progress.text} WELLS`,
    log: logModel(state),
    inputs: inputsModel(snap, ctx),
    bench: benchModel(state),
    figures: figuresModel(state, view, ctx.now),
    assessment: assessmentModel(state, view),
    steps: stepsModel(state, view),
  };
}

const MODE_TONE = { 'LIVE FROM GLASSES': 'on', 'LINK DOWN': 'bad' };

function rowHtml(r, valueKey) {
  const value = r[valueKey];
  return `<div class="hud-row" data-key="${r.key}"><span class="hud-k">${esc(r.label)}</span><span class="hud-v tone-${r.tone ?? 'hi'}">${esc(value)}</span></div>`;
}

function benchHtml(t) {
  const svg = containerSvg(t.shape, { number: t.number, cls: 'hud-glyph' });
  return `<li class="hud-tube tone-${t.tone}${t.live ? ' live' : ''}">${svg}<div class="hud-tube-body"><div class="hud-tube-top"><b>${esc(t.id)}</b><span class="hud-tube-status">${esc(t.status)}</span></div><div class="hud-tube-name">${esc(t.name)}</div></div></li>`;
}

function stepHtml(s) {
  const badge = s.state === 'done' ? 'OK' : String(s.n);
  return `<div class="hud-step ${s.state}"><span class="hud-step-n">${badge}</span><div><div class="hud-step-title">${esc(s.title)}</div><div class="hud-step-note">${esc(s.wells)}${s.note ? ` · ${esc(s.note)}` : ''}</div></div></div>`;
}

/** Replaces only the children whose markup changed, so running animations on the others are not restarted. */
function patch(el, htmls, cache) {
  while (el.children.length > htmls.length) el.lastElementChild.remove();
  htmls.forEach((html, i) => {
    if (cache[i] === html && el.children[i]) return;
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    const node = tpl.content.firstElementChild;
    if (el.children[i]) el.replaceChild(node, el.children[i]);
    else el.appendChild(node);
  });
  cache.length = 0;
  cache.push(...htmls);
}

export function createHud(root, { log = () => {} } = {}) {
  const q = (sel) => root.querySelector(sel);
  const els = {
    run: q('#hud-run'),
    mode: q('#hud-mode'),
    clock: q('#hud-clock'),
    lensNote: q('#hud-lens-note'),
    log: q('#hud-log'),
    inputs: q('#hud-inputs'),
    bench: q('#hud-bench'),
    figures: q('#hud-figures'),
    assess: q('#hud-assess'),
    steps: q('#hud-steps'),
  };
  const caches = { inputs: [], bench: [], figures: [], steps: [] };
  let snap = null;
  let logKey = null;
  let logCount = 0;
  let figureValues = new Map();
  let failed = false;

  function renderLog(entries, state) {
    const first = state.log?.[0];
    const key = first ? `${first.at}:${first.code}` : 'empty';
    const total = state.log?.length ?? 0;
    const rebuilt = logKey === null || (key !== logKey && logKey !== 'empty') || total < logCount;
    logKey = key;
    if (rebuilt) {
      els.log.textContent = '';
      logCount = Math.max(0, total - entries.length);
    }
    for (const e of entries) {
      if (e.n <= logCount) continue;
      const li = document.createElement('li');
      li.className = `tone-${e.tone}${rebuilt ? '' : ' fresh'}`;
      li.innerHTML = `<div class="hud-log-meta">${String(e.n).padStart(4, '0')}  ${esc(e.time)}</div><div class="hud-log-text">${esc(e.text)}</div>`;
      els.log.appendChild(li);
      logCount = e.n;
    }
    while (els.log.children.length > LOG_KEEP) els.log.firstElementChild.remove();
    els.log.querySelector('.cursor')?.remove();
    const cursor = document.createElement('span');
    cursor.className = 'cursor';
    (els.log.lastElementChild?.querySelector('.hud-log-text') ?? els.log).appendChild(cursor);
  }

  function renderFigures(figures) {
    const next = new Map(figures.map((f) => [f.key, f.value]));
    const htmls = figures.map((f) => {
      const bumped = figureValues.size && figureValues.get(f.key) !== f.value && f.key !== 'time';
      return rowHtml({ ...f, tone: 'hi' }, 'value').replace('class="hud-row"', `class="hud-row${bumped ? ' bump' : ''}"`);
    });
    patch(els.figures, htmls, caches.figures);
    figureValues = next;
  }

  function tick(ctx) {
    els.clock.textContent = clock(ctx.now);
    els.mode.textContent = ctx.mode;
    els.mode.className = `hud-mode tone-${MODE_TONE[ctx.mode] ?? 'warn'}`;
    if (!snap?.state) return;
    const time = els.figures.querySelector('[data-key="time"] .hud-v');
    if (time) time.textContent = runTime(snap.state, ctx.now);
    const frames = els.inputs.querySelector('[data-key="frames"]');
    if (frames) {
      frames.querySelector('.hud-k').textContent = `FRAMES ${ctx.frames ?? 0}`;
      frames.querySelector('.hud-v').textContent = frameAge(ctx.lastFrameAt, ctx.wall);
    }
  }

  function render(next, ctx) {
    snap = next;
    try {
      const m = hudModel(next, ctx);
      els.run.innerHTML = m.run.map((p, i) => `<span${i ? '' : ' class="hi"'}>${esc(p)}</span>`).join('<i>·</i>');
      els.lensNote.textContent = m.lensNote;
      renderLog(m.log, next.state);
      patch(els.inputs, m.inputs.map((r) => rowHtml(r, 'text')), caches.inputs);
      patch(els.bench, m.bench.map(benchHtml), caches.bench);
      renderFigures(m.figures);
      els.assess.className = `hud-assess tone-${m.assessment.tone}`;
      els.assess.innerHTML = m.assessment.lines.map((l) => `<div>${esc(l)}</div>`).join('');
      patch(els.steps, m.steps.map(stepHtml), caches.steps);
      if (failed) log('hud', 'readouts drawing again');
      failed = false;
    } catch (err) {
      if (!failed) log('hud', `snapshot not drawn on the readouts: ${err.message}`);
      failed = true;
    }
    tick(ctx);
  }

  return { render, tick };
}
