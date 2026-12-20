// GENERATED from core/lens-model.js by tools/sync-core.js. Edit core/lens-model.js, not this copy.
// core/lens-model.js
// Maps a controller snapshot plus local UI state (panel, focus) to the flat data the lens template binds.

import { clock } from './present.js';
import { SETTING_ITEMS } from './settings.js';
import { benchVerdict } from './view.js';
import { shapeFor, numberFor } from './containers.js';
import { RUN_WORD, plannedTagFor } from './scenario.js';

export const PANELS = Object.freeze(['main', 'plate', 'log', 'system']);

const AI_BADGE = {
  pending: { text: 'AI LABEL CHECK', cls: 'ai ai-pending' },
  match: { text: 'LABEL MATCHES', cls: 'ai ai-ok' },
  unsure: { text: 'LABEL UNREADABLE', cls: 'ai ai-dashed' },
  skipped: { text: 'LABEL NOT CHECKED', cls: 'ai ai-dashed' },
};

function chipCls(status) {
  if (!status || status.mode === 'off') return 'chip chip-off';
  if (status.mode === 'idle') return 'chip chip-idle';
  if (status.mode === 'mock') return 'chip chip-mock';
  return status.ok ? 'chip chip-on' : 'chip chip-off';
}

const BENCH_COLUMNS = 8;

/** The outline and number drawn for a tube tag, at one of the lens sizes (rack, well, mid, big). */
function container(tag, size) {
  const shape = shapeFor(tag);
  return { shape, num: numberFor(tag), boxCls: `cbox cbox-${size} cshape-${shape}` };
}

/** The container a well shows: the one loaded into it, the one in hand for it, or the one it is planned for. */
function wellTag(state, wellId) {
  const w = state.wells.find((x) => x.well === wellId);
  if (!w) return null;
  if (w.status === 'done') return w.tag;
  if (state.target?.well === wellId) return state.target.tag;
  return plannedTagFor(w.sampleId);
}

/** The wells a locked run fills, in one line: "2 REAGENTS · WELLS A1 AND A2". */
function lockedLine(wells) {
  const ids = wells.map((w) => w.id);
  if (!ids.length) return '';
  const span = ids.length === 1 ? ids[0] : ids.length === 2 ? `${ids[0]} AND ${ids[1]}` : `${ids[0]} TO ${ids.at(-1)}`;
  return `${ids.length} REAGENT${ids.length === 1 ? '' : 'S'} · WELL${ids.length === 1 ? '' : 'S'} ${span}`;
}

function screenFor(snap) {
  const base = snap.view.screen;
  if (base === 'stop' || base === 'verified') return base;
  const calm = base === 'standby' || base === 'ready';
  if (calm && snap.busy === 'bench') return 'benchscan';
  if (base !== 'standby' && snap.busy === 'scan') return 'scan';
  if (calm && snap.state.bench && snap.effect?.outcome?.code === 'bench-scanned') return 'bench';
  if (base === 'standby') return base;
  if (base === 'ready' && snap.flash?.kind === 'locked') return 'locked';
  if (base === 'ready' && snap.flash?.kind === 'confirmed') return 'confirmed';
  return base;
}

/** The bench as the scan saw it, left to right; flagged containers blink. */
function benchModel(state) {
  const b = state.bench;
  const total = b.tubes.length;
  const run = `${RUN_WORD.toUpperCase()} ${state.runId}`;
  let summary = `${b.forRun} FOR ${run} · ${b.toCheck} TO CHECK`;
  if (!total) summary = 'NOTHING READ · CHECK EACH ONE';
  else if (!b.toCheck) summary = `ALL ${total} FOR ${run}`;
  return {
    title: total ? `BENCH SCAN · ${total} CONTAINER${total === 1 ? '' : 'S'}` : 'BENCH SCAN · NOTHING FOUND',
    summary,
    summaryCls: total && !b.toCheck ? 'bench-sum' : 'bench-sum bench-sum-warn',
    tubes: b.tubes.slice(0, BENCH_COLUMNS).map((t, n) => {
      const v = benchVerdict(t, state.runId);
      return { id: String(t.i), sample: t.sampleId ?? '?', verdict: v.short, cls: `btube ${v.ok ? 'btube-ok' : 'btube-flag'} bd${n}`, ...container(t.tag, 'rack') };
    }),
    more: total > BENCH_COLUMNS ? `+${total - BENCH_COLUMNS} MORE` : '',
  };
}

const LOG_CHARS = 58;

function systemValue(setting, status) {
  const chosen = String(setting ?? '').toUpperCase();
  let live;
  if (!status) live = '';
  else if (status.mode === 'off') live = 'OFF';
  else if (status.mode === 'idle') live = 'IDLE';
  else if (status.mode === 'mock') live = setting === 'mock' ? '' : 'MOCK FALLBACK';
  else live = `${setting === status.mode ? '' : `${status.mode.toUpperCase()} `}${status.ok ? 'OK' : 'DOWN'}`;
  return live && live !== chosen ? `${chosen} · ${live}` : chosen;
}

export function lensModel(snap, ui) {
  const v = snap.view;
  const screen = screenFor(snap);
  const caps = snap.caps || {};
  const chips = [
    { id: 'MIC', cls: chipCls(caps.voice) },
    { id: 'CAM', cls: chipCls(caps.camera) },
    { id: 'AI', cls: chipCls(caps.vision) },
  ];
  if (caps.link && caps.link.mode !== 'off') chips.push({ id: 'LINK', cls: chipCls(caps.link) });

  const reading = v.target?.labelCheck === 'pending';
  const target = v.target
    ? {
        sample: v.target.sampleId,
        name: v.target.name.toUpperCase(),
        well: v.target.well,
        heading: reading ? 'CHECKING HANDWRITING' : v.target.drops ? `${v.target.drops} DROPS FROM THIS CONTAINER INTO` : 'ADD TO WELL',
        ...container(snap.state.target?.tag, reading ? 'big cbox-wait' : 'big'),
      }
    : null;
  const aiBadge = v.target && AI_BADGE[v.target.labelCheck] ? { ...AI_BADGE[v.target.labelCheck] } : null;

  const model = {
    screen,
    panel: ui.panel,
    run: `${v.header.run} · ${v.header.assay}`,
    locked: v.header.locked,
    progress: `${v.progress.done}/${v.progress.total}`,
    lockedTitle: `${v.header.run} LOCKED`,
    lockedSub: lockedLine(v.wells),
    standbyLine: `${v.header.run} READY · ${v.wells.length} REAGENTS · PLATE ${v.header.plate}`,
    plateTitle: `PLATE ${v.header.plate} · ${v.header.run}`,
    step: v.step,
    chips,
    wells: v.wells.map((w) => {
      const c = container(wellTag(snap.state, w.id), 'well');
      return { id: w.id, cls: w.status === 'pending' ? 'well' : `well well-${w.status}`, shape: c.shape, boxCls: c.boxCls, icon: w.status === 'done' ? `${c.shape}-fill` : c.shape };
    }),
    controls: v.controls.map((c) => ({ id: c.id })),
    prompt: v.prompt,
    target,
    aiBadge,
    bench: screen === 'bench' ? benchModel(snap.state) : null,
    stop: v.stop ? { ...v.stop, ...container(snap.state.stop?.tag, 'mid') } : null,
    verified: v.verified
      ? { ...v.verified, footer: `${v.verified.sent} · ${clock(v.verified.at, ui.tzOffset)} · ${v.verified.by}`, line: `${v.verified.wells} · ${v.verified.stopped}` }
      : null,
    notice: snap.notice ? { text: snap.notice.text, cls: `notice notice-${snap.notice.tone}` } : null,
    heard: snap.heard
      ? { text: `${snap.heard.source === 'operator' ? 'OPERATOR' : 'HEARD'} "${snap.heard.text}"`, cls: 'heard' }
      : null,
    flashWell: snap.flash?.well ?? '',
    flashText: snap.flash?.kind === 'confirmed' ? `DONE · ${snap.flash.done} OF ${snap.flash.total}` : '',
    panelDots: PANELS.map((p) => ({ id: p, cls: p === ui.panel ? 'dot dot-on' : 'dot' })),
    plateRows: [],
    logLines: [],
    sysItems: [],
    buildLine: '',
  };

  if (ui.panel === 'plate') {
    model.plateRows = snap.plate.rows.map((r) => ({
      id: r.id,
      wells: r.wells.map((w) => ({ id: w.id, cls: w.status === 'empty' ? 'pw' : `pw pw-${w.status}` })),
    }));
  } else if (ui.panel === 'log') {
    model.logLines = (ui.logs || []).slice(-9).map((e, i) => ({ id: `${e.t}-${i}`, time: clock(e.t, ui.tzOffset), text: `${e.tag}: ${e.text}`.slice(0, LOG_CHARS) }));
  } else if (ui.panel === 'system') {
    const capFor = { voice: caps.voice, camera: caps.camera, vision: caps.vision, link: caps.link };
    const items = SETTING_ITEMS.map((item) => {
      return { key: item.key, label: item.label, value: systemValue(ui.settings?.[item.key], capFor[item.key]) };
    });
    items.push({ key: 'mockNext', label: 'MOCK NEXT', value: ui.mockNext ?? '' });
    items.push({ key: 'reset', label: 'RESET RUN', value: ui.resetArmed ? 'TAP AGAIN' : '' });
    model.sysItems = items.map((it, i) => ({ ...it, cls: i === ui.sysFocus ? 'sys sys-focus' : 'sys' }));
    model.buildLine = `BUILD ${ui.build} · INK ${ui.runtime || '?'}`;
  }
  return model;
}
