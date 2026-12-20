// GENERATED from core/containers.js by tools/sync-core.js. Edit core/containers.js, not this copy.
// core/containers.js
// The bench containers drawn as outlines with their number inside: one shape per tube tag, from TUBES.
// One drawing feeds the stage (inline SVG), the lens icon files (tools/sync-core.js) and the printed labels.

import { TUBES } from './scenario.js';

export const SHAPE_HEIGHT = 64;
export const SHAPE_BOX = 48;
export const NUMBER_Y = 50;
export const NUMBER_EM = 17;

/**
 * Every drawing spans the same height (y = 3 to 62) in a SHAPE_HEIGHT-tall viewBox and is centred in a
 * SHAPE_BOX-wide box, so the containers read at one scale. The label (a tube number or a well name such as "A3")
 * is centred at (SHAPE_BOX / 2, NUMBER_Y) at NUMBER_EM units; every body but the tube's is wide enough there for two characters.
 */
export const SHAPES = Object.freeze({
  'amber-bottle': Object.freeze({
    width: 44,
    paths: [
      'M15.5 15 V17 C9 17.5 6 21 6 28 V57.5 Q6 62 10.5 62 H33.5 Q38 62 38 57.5 V28 C38 21 35 17.5 28.5 17 V15',
      'M13 4.5 Q13 3 14.5 3 H29.5 Q31 3 31 4.5 V15 H13 Z',
      'M17.5 6 V12.5 M22 6 V12.5 M26.5 6 V12.5',
    ],
  }),
  'glass-bottle': Object.freeze({
    width: 36,
    paths: [
      'M14.5 3 V12 C14.5 15 5 14.5 5 19 V58 Q5 62 9 62 H27 Q31 62 31 58 V19 C31 14.5 21.5 15 21.5 12 V3 Z',
      'M13.5 5.5 H22.5 M13.5 8.5 H22.5',
    ],
  }),
  beaker: Object.freeze({
    width: 46,
    paths: [
      'M2 4 Q5.5 4.5 6 8.5 V58 Q6 62 10 62 H36 Q40 62 40 58 V7.5 Q40 4.5 44 4 Z',
      'M33 17 H40 M36 24 H40 M33 31 H40 M36 38 H40',
    ],
  }),
  flask: Object.freeze({
    width: 48,
    paths: [
      'M16 3 Q18 3.5 18 6.5 V24 L7.5 55.5 Q5.5 62 12 62 H36 Q42.5 62 40.5 55.5 L30 24 V6.5 Q30 3.5 32 3 Z',
      'M29.5 34 H33.3 M31 40 H35.3',
    ],
  }),
  tube: Object.freeze({
    width: 22,
    paths: ['M2 4.5 Q2 3 3.5 3 H18.5 Q20 3 20 4.5 V9 H2 Z', 'M4 9 V53 Q4 55 5.2 56.4 L9.6 61 Q11 62.4 12.4 61 L16.8 56.4 Q18 55 18 53 V9'],
  }),
});

const BY_TAG = new Map(TUBES.map((c) => [c.tag, c]));

/** The container drawn for a tube tag; a tag that is not one of the bench containers is drawn as a plain tube. */
export function shapeFor(tag) {
  return BY_TAG.get(tag)?.shape ?? 'tube';
}

/** The number written inside the outline: the digits of the tube tag ("T3" -> "3"). */
export function numberFor(tag) {
  const m = /^T(\d{1,2})$/.exec(String(tag ?? ''));
  return m ? m[1] : '';
}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const shift = (s) => (SHAPE_BOX - s.width) / 2;

/**
 * The outline as an SVG string, sized by CSS through `cls`. The number is drawn inside unless `number` is ''.
 * Strokes keep their width at any size (non-scaling), so small and large icons read alike.
 */
export function containerSvg(shape, { number = '', cls = 'cshape', stroke = 'currentColor', strokeWidth = 2, numberColor = stroke, font = 'inherit' } = {}) {
  const key = shape in SHAPES ? shape : 'tube';
  const s = SHAPES[key];
  const paths = s.paths
    .map((d) => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`)
    .join('');
  const num = number
    ? `<text x="${SHAPE_BOX / 2}" y="${NUMBER_Y}" text-anchor="middle" dominant-baseline="central" font-family="${esc(font)}" font-size="${NUMBER_EM}" font-weight="700" fill="${numberColor}">${esc(number)}</text>`
    : '';
  return `<svg class="${esc(cls)} cshape-${key}" viewBox="0 0 ${SHAPE_BOX} ${SHAPE_HEIGHT}" aria-hidden="true"><g transform="translate(${shift(s)} 0)">${paths}</g>${num}</svg>`;
}

/**
 * The lens icon files per shape, by file suffix: the plain outline, the filled one for a loaded well, and a thin
 * stroke for the large outline (lens strokes scale with the icon). The fill is lens green at 24% over black.
 */
export const LENS_ICON_VARIANTS = Object.freeze({
  '': Object.freeze({ fill: 'none', strokeWidth: 2 }),
  '-fill': Object.freeze({ fill: '#0f3d17', strokeWidth: 2 }),
  '-big': Object.freeze({ fill: 'none', strokeWidth: 0.8 }),
});

/** A lens icon file: the outline alone in lens green, in the shared box; the lens draws the label on top as text. */
export function lensIconSvg(shape, variant = '') {
  const s = SHAPES[shape];
  const { fill, strokeWidth } = LENS_ICON_VARIANTS[variant];
  const paths = s.paths
    .map((d) => `<path d="${d}" fill="${fill}" stroke="#40ff5e" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SHAPE_BOX}" height="${SHAPE_HEIGHT}" viewBox="0 0 ${SHAPE_BOX} ${SHAPE_HEIGHT}"><g transform="translate(${shift(s)} 0)">${paths}</g></svg>\n`;
}
