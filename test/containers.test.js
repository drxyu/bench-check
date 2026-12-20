// test/containers.test.js
// The bench containers drawn as outlines with their number: which outline each tube tag gets, how the lens,
// its stage mirror and the tube list draw it, and the one-page label sheet for the four containers.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SHAPES, LENS_ICON_VARIANTS, shapeFor, numberFor, containerSvg, lensIconSvg } from '../core/containers.js';
import { TUBES, plannedTagFor } from '../core/scenario.js';
import { lensModel } from '../core/lens-model.js';
import { createState, reduce } from '../core/rules.js';
import { lensView, plateView } from '../core/view.js';
import { screenKey, createMirror } from '../stage/js/mirror.js';
import { pageContainers } from '../tools/make-labels.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const UI = { panel: 'main', sysFocus: 0, settings: {}, logs: [], build: 'dev', runtime: '0.21.1' };

function snap(actions, extra = {}) {
  let s = createState();
  actions.forEach((a, i) => {
    s = reduce(s, { at: 1000 + i * 1000, ...a }).state;
  });
  return { at: 1000, state: s, view: lensView(s), plate: plateView(s), busy: null, notice: null, flash: null, heard: null, effect: null, caps: {}, ...extra };
}

test('containers 1 to 4 are the amber bottle, the glass bottle, the beaker and the flask; any other tag is a plain tube', () => {
  assert.deepEqual(['T1', 'T2', 'T3', 'T4'].map(shapeFor), ['amber-bottle', 'glass-bottle', 'beaker', 'flask']);
  for (const tag of ['T5', 'T7', null, undefined, '', 'X1']) assert.equal(shapeFor(tag), 'tube', String(tag));
  assert.deepEqual(['T1', 'T4', 'T12'].map(numberFor), ['1', '4', '12']);
  for (const tag of [null, undefined, '', 'X1', 'T', 'T123', 't1']) assert.equal(numberFor(tag), '', String(tag));
});

test('an outline carries its number and shape class; an unknown shape is drawn as a tube; text is escaped', () => {
  const beaker = containerSvg('beaker', { number: '3', cls: 'cicon' });
  assert.match(beaker, /^<svg class="cicon cshape-beaker" viewBox="0 0 48 64"/);
  assert.match(beaker, />3<\/text><\/svg>$/);
  assert.doesNotMatch(containerSvg('flask'), /<text/);
  assert.match(containerSvg('bucket', { number: '9' }), /cshape-tube/);
  assert.match(containerSvg('tube', { number: '<b>' }), />&lt;b&gt;<\/text>/);
});

test('every outline has its plain, filled and thin lens icon files, written by the sync from the same drawing', () => {
  assert.deepEqual(Object.keys(LENS_ICON_VARIANTS), ['', '-fill', '-big']);
  for (const shape of Object.keys(SHAPES)) {
    for (const variant of Object.keys(LENS_ICON_VARIANTS)) {
      const name = `c-${shape}${variant}.svg`;
      const file = join(root, 'glasses', 'assets', 'icons', name);
      assert.equal(readFileSync(file, 'utf8'), lensIconSvg(shape, variant), `${file} is stale: run npm run sync`);
      assert.ok(existsSync(join(root, 'stage', 'core', 'icons', name)), `stage copy of ${name}`);
    }
  }
  assert.match(lensIconSvg('flask', '-fill'), /fill="#0f3d17" stroke="#40ff5e" stroke-width="2"/);
  assert.match(lensIconSvg('flask', '-big'), /fill="none" stroke="#40ff5e" stroke-width="0.8"/);
});

test('the lens page has an image branch for every outline: the rack, the STOP, the big outline and both well strips', () => {
  const ink = readFileSync(join(root, 'glasses', 'pages', 'run', 'index.ink'), 'utf8');
  const branch = (expr, file) => `="{{ ${expr} }}" src="/assets/icons/${file}"`;
  for (const item of ['t', 'stop']) {
    assert.ok(ink.includes(`<view class="{{ ${item}.boxCls }}">`), `${item} box`);
    assert.ok(ink.includes(`<text class="cnum">{{ ${item}.num }}</text>`), `${item} number`);
    for (const shape of Object.keys(SHAPES)) assert.ok(ink.includes(branch(`${item}.shape === '${shape}'`, `c-${shape}.svg`)), `${item} ${shape}`);
  }
  assert.ok(ink.includes('<text class="cnum">{{ target.well }}</text>'), 'well name inside the big outline');
  for (const shape of Object.keys(SHAPES)) assert.ok(ink.includes(branch(`target.shape === '${shape}'`, `c-${shape}-big.svg`)), `big ${shape}`);
  assert.equal(ink.split('<text class="cnum">{{ w.id }}</text>').length - 1, 2, 'well name inside each strip outline');
  for (const shape of Object.keys(SHAPES)) {
    assert.equal(ink.split(branch(`w.icon === '${shape}'`, `c-${shape}.svg`)).length - 1, 2, `well ${shape}`);
    assert.equal(ink.split(branch(`w.icon === '${shape}-fill'`, `c-${shape}-fill.svg`)).length - 1, 2, `loaded well ${shape}`);
  }
  assert.doesNotMatch(ink, /big-well|well-id|class="ripple"/);
});

test('a sample is planned for the normal tube whose barcode names it, never a look-alike', () => {
  assert.deepEqual(['S-101', 'S-102'].map(plannedTagFor), ['T1', 'T2']);
  for (const id of ['S-207', 'S-999', 'S-108', 'S-103', null]) assert.equal(plannedTagFor(id), null, String(id));
});

test('each well shows the container planned for it, then the one in hand, then the one loaded, filled', () => {
  const wells = (actions) => lensModel(snap(actions), UI).wells.map((w) => [w.id, w.icon, w.boxCls]);
  assert.deepEqual(wells([{ type: 'lock' }]), [
    ['A1', 'amber-bottle', 'cbox cbox-well cshape-amber-bottle'],
    ['A2', 'glass-bottle', 'cbox cbox-well cshape-glass-bottle'],
  ]);
  const loadedA1 = [{ type: 'lock' }, { type: 'check', codes: ['S-101|T1'] }, { type: 'confirm', well: 'A1' }];
  assert.deepEqual(wells(loadedA1).map((w) => w[1]), ['amber-bottle-fill', 'glass-bottle']);
  const lookAlikeInHand = [...loadedA1, { type: 'check', codes: ['S-102|T4'] }];
  assert.deepEqual(wells(lookAlikeInHand).map((w) => w[1]), ['amber-bottle-fill', 'flask']);
  const untaggedLoaded = [{ type: 'lock' }, { type: 'check', codes: ['S-101'] }, { type: 'confirm', well: 'A1' }];
  assert.deepEqual(wells(untaggedLoaded).map((w) => w[1]), ['tube-fill', 'glass-bottle']);
  const untaggedInHand = [{ type: 'lock' }, { type: 'check', codes: ['S-102'] }];
  assert.deepEqual(wells(untaggedInHand).map((w) => w[1]), ['amber-bottle', 'tube']);
});

test('the rack draws each scanned container by its tag, in photo order', () => {
  const codes = ['S-101|T1', 'S-102|T2', 'S-207|T3', 'S-102|T4', 'S-103'];
  const m = lensModel(snap([{ type: 'benchScan', scanId: 'x', codes }], { effect: { seq: 1, outcome: { code: 'bench-scanned' } } }), UI);
  assert.deepEqual(m.bench.tubes.map((t) => [t.shape, t.num, t.boxCls]), [
    ['amber-bottle', '1', 'cbox cbox-rack cshape-amber-bottle'],
    ['glass-bottle', '2', 'cbox cbox-rack cshape-glass-bottle'],
    ['beaker', '3', 'cbox cbox-rack cshape-beaker'],
    ['flask', '4', 'cbox cbox-rack cshape-flask'],
    ['tube', '', 'cbox cbox-rack cshape-tube'],
  ]);
});

test('the big outline and the STOP show the container held, even when two containers share a sample ID', () => {
  const held = (code) => lensModel(snap([{ type: 'lock' }, { type: 'check', codes: [code] }]), UI);
  assert.deepEqual(['shape', 'well', 'boxCls'].map((k) => held('S-102|T2').target[k]), ['glass-bottle', 'A2', 'cbox cbox-big cshape-glass-bottle']);
  assert.deepEqual(['shape', 'well'].map((k) => held('S-102|T4').target[k]), ['flask', 'A2']);
  assert.deepEqual(['shape', 'well'].map((k) => held('S-101').target[k]), ['tube', 'A1']);
  const stop = held('S-207|T3');
  assert.equal(stop.screen, 'stop');
  assert.deepEqual(['shape', 'num', 'boxCls'].map((k) => stop.stop[k]), ['beaker', '3', 'cbox cbox-mid cshape-beaker']);
});

test('the stage mirror redraws the tube in hand when only the container changes', () => {
  const afterT2 = lensModel(snap([{ type: 'lock' }, { type: 'check', codes: ['S-102|T2'] }]), UI);
  const afterT4 = lensModel(snap([{ type: 'lock' }, { type: 'check', codes: ['S-102|T2'] }, { type: 'check', codes: ['S-102|T4'] }]), UI);
  assert.equal(afterT4.target.sample, afterT2.target.sample);
  assert.notEqual(screenKey(afterT4), screenKey(afterT2));
});

test('the stage mirror draws the well name inside the big outline and each well as its container', () => {
  const m = lensModel(snap([{ type: 'lock' }, { type: 'check', codes: ['S-101|T1'] }, { type: 'confirm', well: 'A1' }, { type: 'check', codes: ['S-102|T2'] }]), UI);
  const slots = {};
  const node = () => ({ innerHTML: '', querySelector: (sel) => (slots[/data-slot="(\w+)"/.exec(sel)?.[1]] ??= node()) });
  createMirror(node()).render(m);
  const html = slots.body.innerHTML;
  assert.match(html, /<div class="cbox cbox-big cshape-glass-bottle"><img class="cimg" src="core\/icons\/c-glass-bottle-big.svg" alt=""><div class="cnum-row"><div class="cnum">A2<\/div>/);
  assert.match(html, /2 DROPS FROM THIS CONTAINER INTO/);
  assert.match(html, /<div class="on-run">BARIUM CHLORIDE<\/div>/);
  assert.match(html, /<div class="well well-done"><div class="cbox cbox-well cshape-amber-bottle"><img class="cimg" src="core\/icons\/c-amber-bottle-fill.svg" alt=""><div class="cnum-row"><div class="cnum">A1<\/div>/);
  assert.match(html, /<div class="well well-target"><div class="cbox cbox-well cshape-glass-bottle"><img class="cimg" src="core\/icons\/c-glass-bottle.svg"/);
  assert.match(html, /<div class="target-head"><div class="target-id">/);
});

test('the label sheet holds one QR code per container, in bench order, with what to write on each', () => {
  const html = pageContainers();
  const payloads = [...html.matchAll(/class="code" data-kind="qrcode" data-text="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(payloads, ['S-101|T1', 'S-102|T2', 'S-207|T3', 'S-102|T4']);
  assert.deepEqual(payloads, TUBES.map((c) => c.code));
  for (const shape of ['amber-bottle', 'glass-bottle', 'beaker', 'flask']) assert.match(html, new RegExp(`cshape-${shape}`));
  assert.match(html, /<b>4 · Red flask<\/b>: write <b>S-108<\/b> \(not S-102: this is the AI trap\)/);
  assert.match(html, /<b>3 · Yellow beaker<\/b>: write <b>S-207<\/b> \(it belongs to the next practical\)/);
  const cutPieces = html.split('<div class="clabel">').slice(1).map((rest) => {
    let depth = 1;
    const tags = /<div\b|<\/div>/g;
    let m;
    while (depth > 0 && (m = tags.exec(rest))) depth += m[0] === '</div>' ? -1 : 1;
    return rest.slice(0, m.index);
  });
  assert.equal(cutPieces.length, 4);
  for (const piece of cutPieces) assert.match(piece, /data-kind="qrcode"[\s\S]*class="pid"[\s\S]*class="sub"[\s\S]*class="hand"/, 'QR, ID and write-in box in one cut piece');
  assert.deepEqual(cutPieces.map((p) => /class="lab-num">(\d)</.exec(p)?.[1]), ['1', '2', '3', '4']);
});
