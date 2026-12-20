// tools/sync-core.js
// Copies the shared core modules into the glasses app and the stage (each must be self-contained),
// writes the container outline icons for the lens from core/containers.js, and, for the stage: the vendored
// QR encoder, the lens icons, and the lens page's own CSS scoped under .mirror so the stage's lens mirror
// always matches the glasses. Run after any change in core/.

import { readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scopeLensCss } from './lens-css.js';
import { SHAPES, LENS_ICON_VARIANTS, lensIconSvg } from '../core/containers.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const coreDir = join(root, 'core');
const stageCore = join(root, 'stage', 'core');
const targets = [join(root, 'glasses', 'lib', 'core'), stageCore];

const files = readdirSync(coreDir).filter((f) => f.endsWith('.js'));
for (const target of targets) {
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  for (const f of files) {
    const body = readFileSync(join(coreDir, f), 'utf8');
    writeFileSync(join(target, f), `// GENERATED from core/${f} by tools/sync-core.js. Edit core/${f}, not this copy.\n${body}`);
  }
  console.log(`[sync] ${files.length} core files -> ${target.replace(root + '/', '')}`);
}

const vendor = join(root, 'stage', 'vendor');
mkdirSync(vendor, { recursive: true });
copyFileSync(join(root, 'node_modules', 'qrcode-generator', 'dist', 'qrcode.mjs'), join(vendor, 'qrcode.mjs'));
console.log('[sync] qrcode-generator (MIT) -> stage/vendor/qrcode.mjs');

const icons = join(root, 'glasses', 'assets', 'icons');
for (const shape of Object.keys(SHAPES)) {
  for (const variant of Object.keys(LENS_ICON_VARIANTS)) writeFileSync(join(icons, `c-${shape}${variant}.svg`), lensIconSvg(shape, variant));
}
console.log(`[sync] ${Object.keys(SHAPES).length} container outlines x ${Object.keys(LENS_ICON_VARIANTS).length} -> glasses/assets/icons/c-*.svg`);
mkdirSync(join(stageCore, 'icons'), { recursive: true });
for (const f of readdirSync(icons).filter((n) => n.endsWith('.svg'))) copyFileSync(join(icons, f), join(stageCore, 'icons', f));
console.log('[sync] lens icons -> stage/core/icons');

const ink = readFileSync(join(root, 'glasses', 'pages', 'run', 'index.ink'), 'utf8');
const style = /<style>([\s\S]*?)<\/style>/.exec(ink);
if (!style) throw new Error('no <style> block in glasses/pages/run/index.ink');
writeFileSync(
  join(stageCore, 'lens-mirror.css'),
  `/* GENERATED from glasses/pages/run/index.ink by tools/sync-core.js: the lens CSS scoped under .mirror. */\n${scopeLensCss(style[1])}\n`,
);
console.log('[sync] lens CSS -> stage/core/lens-mirror.css');
